"""Document ingestion pipeline: parse, chunk, embed, and store documents."""
import hashlib
import logging
import os
import unicodedata
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import pypdf
from pydantic import BaseModel

from config import settings
from rag.embeddings import get_embedding_provider
from rag.vector_store import get_vector_store

logger = logging.getLogger(__name__)


class IngestionResult(BaseModel):
    """Result of document ingestion."""
    files_processed: int = 0
    chunks_created: int = 0
    errors: List[str] = []


class DocumentChunk(BaseModel):
    """A chunk of a document with metadata."""
    content: str
    metadata: Dict[str, Any]


def clean_multilingual_text(text: str) -> str:
    """
    Normalize extracted document text to Unicode NFC for consistent Indic/CJK/Arabic/Latin handling.
    Strips BOM, null bytes, and soft hyphens while strictly preserving ZWJ/ZWNJ (essential for Indic ligatures).
    """
    if not text:
        return ""
    text = text.replace("\ufeff", "").replace("\x00", "").replace("\u00ad", "")
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    return unicodedata.normalize("NFC", text)


def _extract_pdf_with_pypdfium2(file_path: Path) -> Tuple[str, int]:
    """Extract UTF-8 text via PDFium (superior ToUnicode CMap support for Indic/CJK PDFs)."""
    try:
        import pypdfium2 as pdfium

        pdf = pdfium.PdfDocument(str(file_path))
        pages_text: List[str] = []
        n_pages = len(pdf)
        for i in range(n_pages):
            page = pdf[i]
            textpage = page.get_textpage()
            pages_text.append(textpage.get_text_range() or "")
            textpage.close()
            page.close()
        pdf.close()
        return "\n".join(pages_text), n_pages
    except Exception:
        return "", 0


def extract_text_from_file(file_path: Path) -> Tuple[str, Dict[str, Any]]:
    """Extract Unicode-normalized text content from a file based on extension."""
    suffix = file_path.suffix.lower()
    metadata: Dict[str, Any] = {"extension": suffix}

    try:
        if suffix in [".txt", ".md", ".py", ".js", ".ts", ".json", ".yaml", ".yml", ".csv", ".tsv"]:
            with open(file_path, "r", encoding="utf-8", errors="replace") as f:
                content = f.read()

        elif suffix == ".pdf":
            pdfium_text, pdfium_pages = _extract_pdf_with_pypdfium2(file_path)
            pypdf_text = ""
            pypdf_pages = 0
            try:
                with open(file_path, "rb") as f:
                    reader = pypdf.PdfReader(f)
                    pypdf_text = "\n".join(page.extract_text() or "" for page in reader.pages)
                    pypdf_pages = len(reader.pages)
            except Exception:
                pass

            # Prefer PDFium when it yields richer text (especially Indic/CJK CMaps); fallback to pypdf
            if len(pdfium_text.strip()) >= len(pypdf_text.strip()) * 0.9 and pdfium_text.strip():
                content = pdfium_text
                metadata["pages"] = pdfium_pages or pypdf_pages
                metadata["pdf_extractor"] = "pypdfium2"
            else:
                content = pypdf_text or pdfium_text
                metadata["pages"] = pypdf_pages or pdfium_pages
                metadata["pdf_extractor"] = "pypdf"

        else:
            # Try as UTF-8 text
            with open(file_path, "r", encoding="utf-8", errors="replace") as f:
                content = f.read()

        content = clean_multilingual_text(content)
        metadata["file_size"] = file_path.stat().st_size
        return content, metadata

    except Exception as e:
        logger.error(f"Error extracting text from {file_path}: {e}")
        raise


def _snap_overlap_boundary(text: str, overlap: int) -> str:
    """Take a trailing overlap slice without splitting a Unicode combining mark (Indic matra) from its base letter."""
    if overlap <= 0 or not text:
        return ""
    if len(text) <= overlap:
        return text
    start = len(text) - overlap
    # Step forward past any leading combining marks (M*) or ZWJ/ZWNJ so we never start with a dangling matra
    while start < len(text) and (
        unicodedata.category(text[start]).startswith("M")
        or text[start] in ("\u200c", "\u200d")
    ):
        start += 1
    return text[start:]


def chunk_text(
    text: str,
    chunk_size: int = 500,
    chunk_overlap: int = 50,
) -> List[str]:
    """
    Recursively split multilingual text into overlapping chunks respecting paragraph and
    sentence boundaries across Latin, Indic (Hindi/Bengali/Assamese Purnaviram । / ॥),
    Gujarati, Arabic/Urdu (؟ / ۔), and CJK (。 / ！ / ？) scripts.
    """
    cleaned = clean_multilingual_text(text)
    if not cleaned.strip():
        return []

    separators = [
        "\n\n",
        "\n",
        "। ", "।", "॥",       # Devanagari, Bengali, Assamese sentence terminators
        "。", "！", "？",       # CJK sentence terminators
        "؟", "۔",              # Arabic / Urdu sentence terminators
        ". ", "! ", "? ", "; ",
        " ",
        "",
    ]

    def _split_recursive(segment: str, seps: List[str]) -> List[str]:
        if len(segment) <= chunk_size:
            return [segment] if segment.strip() else []
        if not seps:
            # Hard character slice as last resort (respecting combining marks)
            out: List[str] = []
            pos = 0
            while pos < len(segment):
                end = min(pos + chunk_size, len(segment))
                while end < len(segment) and (
                    unicodedata.category(segment[end]).startswith("M")
                    or segment[end] in ("\u200c", "\u200d")
                ):
                    end += 1
                piece = segment[pos:end].strip()
                if piece:
                    out.append(piece)
                pos = end
            return out

        sep = seps[0]
        next_seps = seps[1:]

        if sep == "":
            return _split_recursive(segment, [])
        if sep not in segment:
            return _split_recursive(segment, next_seps)

        raw_parts = segment.split(sep)
        # Re-attach sentence-ending punctuation to the left part so sentences stay readable
        keep_sep = sep not in ("\n\n", "\n", " ")
        parts: List[str] = []
        for idx, p in enumerate(raw_parts):
            if keep_sep and idx < len(raw_parts) - 1:
                parts.append(p + sep)
            else:
                parts.append(p)

        joiner = "" if keep_sep else sep
        chunks: List[str] = []
        current = ""

        for part in parts:
            if not part:
                continue
            if len(part) > chunk_size:
                if current.strip():
                    chunks.append(current.strip())
                    current = ""
                chunks.extend(_split_recursive(part, next_seps))
                continue

            candidate = (current + joiner + part) if current else part
            if len(candidate) <= chunk_size:
                current = candidate
            else:
                if current.strip():
                    chunks.append(current.strip())
                current = part

        if current.strip():
            chunks.append(current.strip())

        return chunks

    base_chunks = _split_recursive(cleaned, separators)
    if chunk_overlap > 0 and len(base_chunks) > 1:
        overlapped = [base_chunks[0]]
        for i in range(1, len(base_chunks)):
            prev_tail = _snap_overlap_boundary(base_chunks[i - 1], chunk_overlap).strip()
            combined = f"{prev_tail} {base_chunks[i]}".strip() if prev_tail else base_chunks[i]
            overlapped.append(combined)
        return overlapped

    return base_chunks


def create_chunks(
    content: str,
    metadata: Dict[str, Any],
    chunk_size: int = 500,
    chunk_overlap: int = 50,
) -> List[DocumentChunk]:
    """Create document chunks with metadata."""
    chunks = chunk_text(content, chunk_size, chunk_overlap)

    doc_chunks = []
    for i, chunk_content in enumerate(chunks):
        chunk_metadata = {
            **metadata,
            "chunk_index": i,
            "total_chunks": len(chunks),
        }
        doc_chunks.append(DocumentChunk(
            content=chunk_content,
            metadata=chunk_metadata,
        ))

    return doc_chunks


def generate_source_id(file_path: Path, content: str) -> str:
    """Generate unique source ID from file path and content hash."""
    content_hash = hashlib.md5(content.encode()).hexdigest()[:8]
    return f"{file_path.stem}_{content_hash}"


async def ingest_files(
    file_paths: List[Path],
    doc_type: str = "reference",
    chunk_size: Optional[int] = None,
    chunk_overlap: Optional[int] = None,
    embedding_provider: str = "openai",
    space_id: str = "general",
) -> IngestionResult:
    """Ingest multiple files into the vector store."""
    result = IngestionResult()

    chunk_size = chunk_size or settings.CHUNK_SIZE
    chunk_overlap = chunk_overlap or settings.CHUNK_OVERLAP

    embedder = get_embedding_provider(embedding_provider)
    vector_store = get_vector_store()

    for file_path in file_paths:
        try:
            logger.info(f"Processing {file_path}")

            # Extract text
            content, file_metadata = extract_text_from_file(file_path)

            if not content.strip():
                result.errors.append(f"{file_path.name}: No text content extracted")
                continue

            # Generate source ID
            source_id = generate_source_id(file_path, content)

            # Create chunks
            chunks = create_chunks(
                content,
                {
                    **file_metadata,
                    "source_id": source_id,
                    "source_name": file_path.name,
                    "doc_type": doc_type,
                    "space_id": space_id,
                    "created_at": datetime.utcnow().isoformat(),
                },
                chunk_size,
                chunk_overlap,
            )

            if not chunks:
                result.errors.append(f"{file_path.name}: No chunks created")
                continue

            # Generate embeddings
            texts = [c.content for c in chunks]
            embeddings = embedder.embed(texts)

            # Prepare for vector store
            ids = [f"{source_id}_chunk_{i}" for i in range(len(chunks))]
            metadatas = [c.metadata for c in chunks]

            # Store in vector DB
            vector_store.add_documents(texts, embeddings, metadatas, ids)

            result.files_processed += 1
            result.chunks_created += len(chunks)

        except Exception as e:
            logger.error(f"Error ingesting {file_path}: {e}")
            result.errors.append(f"{file_path.name}: {str(e)}")

    return result


def ingest_text(
    text: str,
    source_name: str,
    doc_type: str = "reference",
    chunk_size: Optional[int] = None,
    chunk_overlap: Optional[int] = None,
    embedding_provider: str = "openai",
) -> IngestionResult:
    """Ingest raw text content."""
    result = IngestionResult()

    chunk_size = chunk_size or settings.CHUNK_SIZE
    chunk_overlap = chunk_overlap or settings.CHUNK_OVERLAP

    embedder = get_embedding_provider(embedding_provider)
    vector_store = get_vector_store()

    if not text.strip():
        result.errors.append("Empty text content")
        return result

    source_id = generate_source_id(Path(source_name), text)

    chunks = create_chunks(
        text,
        {
            "source_id": source_id,
            "source_name": source_name,
            "doc_type": doc_type,
            "file_size": len(text),
            "created_at": datetime.utcnow().isoformat(),
        },
        chunk_size,
        chunk_overlap,
    )

    if not chunks:
        result.errors.append("No chunks created")
        return result

    texts = [c.content for c in chunks]
    embeddings = embedder.embed(texts)

    ids = [f"{source_id}_chunk_{i}" for i in range(len(chunks))]
    metadatas = [c.metadata for c in chunks]

    vector_store.add_documents(texts, embeddings, metadatas, ids)

    result.files_processed = 1
    result.chunks_created = len(chunks)

    return result