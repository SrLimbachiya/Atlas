"""Document ingestion pipeline: parse, chunk, embed, and store documents."""
import hashlib
import logging
import os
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


def extract_text_from_file(file_path: Path) -> Tuple[str, Dict[str, Any]]:
    """Extract text content from a file based on extension."""
    suffix = file_path.suffix.lower()
    metadata = {"extension": suffix}

    try:
        if suffix in [".txt", ".md", ".py", ".js", ".ts", ".json", ".yaml", ".yml"]:
            with open(file_path, "r", encoding="utf-8") as f:
                content = f.read()

        elif suffix == ".pdf":
            with open(file_path, "rb") as f:
                reader = pypdf.PdfReader(f)
                content = "\n".join(page.extract_text() or "" for page in reader.pages)
                metadata["pages"] = len(reader.pages)

        else:
            # Try as text
            with open(file_path, "r", encoding="utf-8") as f:
                content = f.read()

        metadata["file_size"] = file_path.stat().st_size
        return content, metadata

    except Exception as e:
        logger.error(f"Error extracting text from {file_path}: {e}")
        raise


def chunk_text(
    text: str,
    chunk_size: int = 500,
    chunk_overlap: int = 50,
) -> List[str]:
    """Split text into overlapping chunks using recursive character splitting."""
    if not text.strip():
        return []

    # Simple recursive character splitting
    separators = ["\n\n", "\n", ". ", " ", ""]

    def _split(text: str, separators: List[str]) -> List[str]:
        if not separators:
            return [text]

        sep = separators[0]
        if sep == "":
            return list(text)

        parts = text.split(sep)
        chunks = []
        current = ""

        for part in parts:
            if len(current) + len(part) + len(sep) <= chunk_size:
                current += (sep if current else "") + part
            else:
                if current:
                    chunks.append(current)
                current = part

        if current:
            chunks.append(current)

        # Handle overlap
        if chunk_overlap > 0 and len(chunks) > 1:
            overlapped = [chunks[0]]
            for i in range(1, len(chunks)):
                prev_end = chunks[i - 1][-chunk_overlap:] if len(chunks[i - 1]) > chunk_overlap else chunks[i - 1]
                overlapped.append(prev_end + chunks[i])
            return overlapped

        return chunks

    return _split(text, separators)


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