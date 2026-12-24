"""
Enhanced document ingestion pipeline with ATLAS integration.

Provides:
- MinerU parser for PDF, images, Office documents
- Multimodal processing (images, tables, equations, audio, video)
- LightRAG knowledge graph integration
- Async batch processing with progress callbacks
- Context extraction for multimodal content
- Token budgeting for multimodal content
"""

import asyncio
import hashlib
import logging
import os
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Callable, Union
from dataclasses import dataclass, field
from enum import Enum

from config import settings
from rag.embeddings import get_embedding_provider
from rag.vector_store import get_vector_store
from rag.atlas_integration import (
    create_atlas_pipeline,
    ATLAspipeline,
    ProcessingProgress,
    ProcessingStage,
    DocumentProcessingResult,
    MultimodalItem,
    MultimodalContentType,
    ProgressCallback,
    QueryResult,
)

logger = logging.getLogger(__name__)


class IngestionStage(str, Enum):
    """Stages of the ingestion pipeline"""
    PARSING = "parsing"
    TEXT_PROCESSING = "text_processing"
    MULTIMODAL_PROCESSING = "multimodal_processing"
    EMBEDDING = "embedding"
    STORING = "storing"
    COMPLETE = "complete"
    ERROR = "error"


@dataclass
class IngestionProgress:
    """Progress information for ingestion"""
    stage: IngestionStage
    file_path: str
    doc_id: Optional[str] = None
    progress: float = 0.0  # 0.0 to 1.0
    message: str = ""
    details: Dict[str, Any] = field(default_factory=dict)
    error: Optional[str] = None


class EnhancedProgressCallback(ProgressCallback):
    """Enhanced progress callback that converts ATLAS progress to ingestion progress"""

    def __init__(self, callback: Optional[Callable[[IngestionProgress], None]] = None):
        self.callback = callback
        self._stage_map = {
            ProcessingStage.PARSE: IngestionStage.PARSING,
            ProcessingStage.TEXT_INSERT: IngestionStage.TEXT_PROCESSING,
            ProcessingStage.MULTIMODAL: IngestionStage.MULTIMODAL_PROCESSING,
            ProcessingStage.COMPLETE: IngestionStage.COMPLETE,
            ProcessingStage.ERROR: IngestionStage.ERROR,
            ProcessingStage.BATCH_START: IngestionStage.PARSING,
            ProcessingStage.BATCH_COMPLETE: IngestionStage.COMPLETE,
        }

    def on_progress(self, progress: ProcessingProgress) -> None:
        if self.callback:
            ingestion_progress = IngestionProgress(
                stage=self._stage_map.get(progress.stage, IngestionStage.PARSING),
                file_path=progress.file_path,
                doc_id=progress.doc_id,
                progress=progress.progress,
                message=progress.message,
                details=progress.details,
                error=progress.error,
            )
            self.callback(ingestion_progress)

    def on_stage_start(self, stage: ProcessingStage, file_path: str, **kwargs) -> None:
        if self.callback:
            self.callback(IngestionProgress(
                stage=self._stage_map.get(stage, IngestionStage.PARSING),
                file_path=file_path,
                doc_id=kwargs.get("doc_id"),
                progress=0.0,
                message=f"Starting {stage.value}...",
            ))

    def on_stage_complete(self, stage: ProcessingStage, file_path: str, **kwargs) -> None:
        if self.callback:
            self.callback(IngestionProgress(
                stage=self._stage_map.get(stage, IngestionStage.COMPLETE),
                file_path=file_path,
                doc_id=kwargs.get("doc_id"),
                progress=1.0,
                message=f"Completed {stage.value}",
            ))

    def on_error(self, file_path: str, error: Exception, stage: ProcessingStage) -> None:
        if self.callback:
            self.callback(IngestionProgress(
                stage=IngestionStage.ERROR,
                file_path=file_path,
                progress=0.0,
                message=f"Error in {stage.value}: {str(error)}",
                error=str(error),
            ))


class EnhancedIngestionResult:
    """Enhanced result with multimodal information"""

    def __init__(self):
        self.files_processed = 0
        self.chunks_created = 0
        self.multimodal_items_processed = 0
        self.knowledge_graph_entities = 0
        self.errors: List[str] = []
        self.document_results: List[DocumentProcessingResult] = []
        self.processing_time: float = 0.0

    def to_dict(self) -> Dict[str, Any]:
        return {
            "files_processed": self.files_processed,
            "chunks_created": self.chunks_created,
            "multimodal_items_processed": self.multimodal_items_processed,
            "knowledge_graph_entities": self.knowledge_graph_entities,
            "errors": self.errors,
            "processing_time": self.processing_time,
            "documents": [
                {
                    "doc_id": r.doc_id,
                    "file_path": r.file_path,
                    "success": r.success,
                    "content_blocks": r.content_blocks,
                    "multimodal_items": r.multimodal_items,
                    "text_length": r.text_length,
                    "processing_time": r.processing_time,
                    "error": r.error,
                }
                for r in self.document_results
            ],
        }


async def ingest_files_enhanced(
    file_paths: List[Path],
    doc_type: str = "reference",
    chunk_size: Optional[int] = None,
    chunk_overlap: Optional[int] = None,
    embedding_provider: str = "openai",
    progress_callback: Optional[Callable[[IngestionProgress], None]] = None,
    use_atlas: bool = True,
    extract_knowledge_graph: bool = True,
    force_multimodal_reprocess: bool = False,
    llm_model_func: Optional[Callable] = None,
    embedding_func: Optional[Callable] = None,
    vision_model_func: Optional[Callable] = None,
    pipeline: Optional[ATLAspipeline] = None,
    space_id: str = "general",
) -> EnhancedIngestionResult:
    """
    Ingest multiple files using enhanced ATLAS pipeline.

    Args:
        file_paths: List of file paths to ingest
        doc_type: Document type classification
        chunk_size: Chunk size for text splitting
        chunk_overlap: Chunk overlap for text splitting
        embedding_provider: Embedding provider to use
        progress_callback: Optional callback for progress updates
        use_atlas: Whether to use ATLAS advanced processing
        extract_knowledge_graph: Whether to extract knowledge graph entities
        force_multimodal_reprocess: Force reprocessing of multimodal content

    Returns:
        EnhancedIngestionResult with detailed processing information
    """
    import time
    start_time = time.time()

    result = EnhancedIngestionResult()
    chunk_size = chunk_size or settings.CHUNK_SIZE
    chunk_overlap = chunk_overlap or settings.CHUNK_OVERLAP

    # Create enhanced progress callback
    enhanced_callback = EnhancedProgressCallback(progress_callback)

    if use_atlas and settings.ENABLE_KNOWLEDGE_GRAPH:
        # Use ATLAS pipeline (reuse global if available)
        try:
            if pipeline is None:
                pipeline = create_atlas_pipeline(
                    config=_get_atlas_config(),
                    progress_callback=enhanced_callback,
                    llm_model_func=llm_model_func,
                    embedding_func=embedding_func,
                    vision_model_func=vision_model_func,
                )

            # Use Atlas Omni-Parse directly for universal parsing (images, screenshots, scanned PDFs,
            # Office, MD, HTML, CSV, code) when PARSER_TYPE == "omni" OR for direct text/code files.
            from rag.omni_parser import parse_any_file
            plain_text_exts = {".txt", ".md", ".json", ".yaml", ".yml", ".py", ".js", ".ts", ".jsx", ".tsx", ".csv", ".tsv", ".html", ".htm"}
            use_omni_all = (settings.PARSER_TYPE or "omni").lower() == "omni"
            doc_results: List[DocumentProcessingResult] = []
            rich_files: List[str] = []

            for fp in file_paths:
                if use_omni_all or fp.suffix.lower() in plain_text_exts:
                    t0 = time.time()
                    try:
                        text, parse_meta = await parse_any_file(fp, parse_method=settings.PARSE_METHOD)
                        if not text.strip():
                            doc_results.append(DocumentProcessingResult(
                                doc_id="",
                                file_path=str(fp),
                                success=False,
                                error="No text content extracted",
                            ))
                            continue
                        doc_id = hashlib.md5(f"{fp.name}:{text[:2000]}".encode()).hexdigest()[:16]
                        await pipeline.insert_content_list(
                            content_list=[{"type": "text", "text": text, "page_idx": 0}],
                            file_path=fp.name,
                            doc_id=doc_id,
                            force_multimodal_reprocess=force_multimodal_reprocess,
                            extract_knowledge_graph=extract_knowledge_graph,
                        )
                        doc_results.append(DocumentProcessingResult(
                            doc_id=doc_id,
                            file_path=str(fp),
                            success=True,
                            content_blocks=max(1, int(parse_meta.get("pages", 1) or 1)),
                            multimodal_items=int(parse_meta.get("visual_pages", 0) or 0),
                            text_length=len(text),
                            processing_time=time.time() - t0,
                        ))
                    except Exception as e:
                        logger.error(f"Omni-Parse error on {fp}: {e}")
                        if use_omni_all and fp.suffix.lower() not in plain_text_exts:
                            rich_files.append(str(fp))
                        else:
                            doc_results.append(DocumentProcessingResult(
                                doc_id="",
                                file_path=str(fp),
                                success=False,
                                processing_time=time.time() - t0,
                                error=str(e),
                            ))
                else:
                    rich_files.append(str(fp))

            if rich_files:
                rich_results = await pipeline.process_batch(
                    file_paths=rich_files,
                    extract_knowledge_graph=extract_knowledge_graph,
                    force_multimodal_reprocess=force_multimodal_reprocess,
                )
                doc_results.extend(rich_results)

            # Aggregate results
            for doc_result in doc_results:
                result.document_results.append(doc_result)
                if doc_result.success:
                    result.files_processed += 1
                    result.chunks_created += max(1, doc_result.content_blocks or _estimate_chunks(doc_result.text_length, chunk_size, chunk_overlap))
                    result.multimodal_items_processed += doc_result.multimodal_items
                else:
                    result.errors.append(f"{Path(doc_result.file_path).name}: {doc_result.error}")

            kg_stats = pipeline.get_kg_stats()
            result.knowledge_graph_entities = kg_stats.get("total_entities", 0)
            result.processing_time = time.time() - start_time
            return result

        except Exception as e:
            logger.error(f"ATLAS pipeline failed: {e}, falling back to standard ingestion")

    # Fallback to standard ingestion
    return await _ingest_files_standard(
        file_paths, doc_type, chunk_size, chunk_overlap, embedding_provider,
        enhanced_callback, result, start_time, space_id=space_id
    )


async def _ingest_files_standard(
    file_paths: List[Path],
    doc_type: str,
    chunk_size: int,
    chunk_overlap: int,
    embedding_provider: str,
    callback: Optional[EnhancedProgressCallback],
    result: EnhancedIngestionResult,
    start_time: float,
    space_id: str = "general",
) -> EnhancedIngestionResult:
    """Standard ingestion pipeline (fallback)"""
    import time
    from rag import model_router
    vector_store = get_vector_store()

    total_files = len(file_paths)

    def report_progress(stage: IngestionStage, file_path: str, doc_id: str, progress: float, message: str):
        if callback:
            callback.on_progress(IngestionProgress(
                stage=stage,
                file_path=file_path,
                doc_id=doc_id,
                progress=progress,
                message=message,
            ))

    for i, file_path in enumerate(file_paths):
        try:
            file_name = file_path.name
            doc_id = hashlib.md5(str(file_path.resolve()).encode()).hexdigest()[:16]

            # Report progress
            report_progress(IngestionStage.PARSING, str(file_path), doc_id, i / total_files,
                f"Processing {file_name} ({i+1}/{total_files})")

            logger.info(f"Processing {file_path}")

            # Extract text using enhanced parser if available
            content, file_metadata = await _extract_text_enhanced(file_path)

            if not content.strip():
                result.errors.append(f"{file_name}: No text content extracted")
                continue

            # Report text processing
            report_progress(IngestionStage.TEXT_PROCESSING, str(file_path), doc_id, (i + 0.3) / total_files,
                f"Chunking text for {file_name}")

            # Create chunks
            from rag.ingestion import create_chunks, generate_source_id

            source_id = generate_source_id(file_path, content)
            chunks = create_chunks(
                content,
                {
                    **file_metadata,
                    "source_id": source_id,
                    "source_name": file_name,
                    "doc_type": doc_type,
                    "space_id": space_id,
                    "created_at": datetime.utcnow().isoformat(),
                },
                chunk_size,
                chunk_overlap,
            )

            if not chunks:
                result.errors.append(f"{file_name}: No chunks created")
                continue

            # Report embedding
            report_progress(IngestionStage.EMBEDDING, str(file_path), doc_id, (i + 0.6) / total_files,
                f"Generating embeddings for {file_name}")

            # Generate embeddings via active ModelRouter embedding slot
            texts = [c.content for c in chunks]
            embeddings = model_router.embed_texts_task_sync(texts, input_type="passage")

            # Report storing
            report_progress(IngestionStage.STORING, str(file_path), doc_id, (i + 0.9) / total_files,
                f"Storing {file_name} in vector database")

            # Store in vector DB
            ids = [f"{chunks[0].metadata['source_id']}_chunk_{j}" for j in range(len(chunks))]
            metadatas = [c.metadata for c in chunks]
            vector_store.add_documents(texts, embeddings, metadatas, ids)

            result.files_processed += 1
            result.chunks_created += len(chunks)

            # Add to document results (use Chroma source_id so metadata/original-file links match)
            result.document_results.append(DocumentProcessingResult(
                doc_id=source_id,
                file_path=str(file_path),
                success=True,
                content_blocks=len(chunks),
                text_length=len(content),
            ))

        except Exception as e:
            logger.error(f"Error ingesting {file_path}: {e}")
            result.errors.append(f"{file_path.name}: {str(e)}")
            result.document_results.append(DocumentProcessingResult(
                doc_id="",
                file_path=str(file_path),
                success=False,
                error=str(e),
            ))

    result.processing_time = time.time() - start_time

    if callback:
        callback.on_progress(IngestionProgress(
            stage=IngestionStage.COMPLETE,
            file_path="batch",
            progress=1.0,
            message=f"Completed: {result.files_processed}/{total_files} files processed",
        ))

    return result


async def _extract_text_enhanced(file_path: Path) -> tuple[str, Dict[str, Any]]:
    """Extract text using fallback text/PDF extractor."""
    from rag.ingestion import extract_text_from_file
    return extract_text_from_file(file_path)


def _estimate_chunks(text_length: int, chunk_size: int, chunk_overlap: int) -> int:
    """Estimate number of chunks from text length"""
    if text_length <= 0:
        return 0
    effective_chunk_size = chunk_size - chunk_overlap
    if effective_chunk_size <= 0:
        return 1
    return max(1, (text_length + effective_chunk_size - 1) // effective_chunk_size)


def _get_atlas_config() -> Dict[str, Any]:
    """Get ATLAS configuration from settings"""
    return {
        "working_dir": settings.LIGHTRAG_WORKING_DIR,
        "parser_output_dir": settings.PARSER_OUTPUT_DIR,
        "parse_method": settings.PARSE_METHOD,
        "mineru_backend": settings.MINERU_BACKEND,
        "mineru_vlm_url": settings.MINERU_VLM_URL,
        "mineru_source": settings.MINERU_SOURCE,
        "display_content_stats": settings.DISPLAY_CONTENT_STATS,
        "enable_image_processing": settings.ENABLE_IMAGE_PROCESSING,
        "enable_table_processing": settings.ENABLE_TABLE_PROCESSING,
        "enable_equation_processing": settings.ENABLE_EQUATION_PROCESSING,
        "enable_audio_processing": settings.ENABLE_AUDIO_PROCESSING,
        "enable_video_processing": settings.ENABLE_VIDEO_PROCESSING,
        "merge_continued_tables": settings.MERGE_CONTINUED_TABLES,
        "multimodal_kg_extraction_mode": settings.MULTIMODAL_KG_EXTRACTION_MODE,
        "max_parallel_modal_items": settings.MAX_PARALLEL_MODAL_ITEMS,
        "context_window": settings.CONTEXT_WINDOW,
        "context_mode": settings.CONTEXT_MODE,
        "max_context_tokens": settings.MAX_CONTEXT_TOKENS,
        "max_table_tokens": settings.MAX_TABLE_TOKENS,
        "max_modal_content_tokens": settings.MAX_MODAL_CONTENT_TOKENS,
        "include_headers": settings.INCLUDE_HEADERS,
        "include_captions": settings.INCLUDE_CAPTIONS,
        "max_concurrent_files": settings.MAX_CONCURRENT_FILES,
        "supported_file_extensions": settings.SUPPORTED_FILE_EXTENSIONS,
        "recursive_folder_processing": settings.RECURSIVE_FOLDER_PROCESSING,
        "asr_mode": settings.ASR_MODE,
        "asr_model": settings.ASR_MODEL,
        "asr_api_key": settings.ASR_API_KEY,
        "asr_base_url": settings.ASR_BASE_URL,
        "asr_language": settings.ASR_LANGUAGE,
        "prompt_language": settings.PROMPT_LANGUAGE,
        "custom_prompts": settings.CUSTOM_PROMPTS,
        "entity_types": settings.ENTITY_TYPES,
    }


async def ingest_folder_enhanced(
    folder_path: Path,
    doc_type: str = "reference",
    chunk_size: Optional[int] = None,
    chunk_overlap: Optional[int] = None,
    embedding_provider: str = "openai",
    progress_callback: Optional[Callable[[IngestionProgress], None]] = None,
    use_atlas: bool = True,
    recursive: bool = True,
    file_extensions: Optional[List[str]] = None,
    llm_model_func: Optional[Callable] = None,
    embedding_func: Optional[Callable] = None,
    vision_model_func: Optional[Callable] = None,
    pipeline: Optional[ATLAspipeline] = None,
    space_id: str = "general",
) -> EnhancedIngestionResult:
    """
    Ingest all supported files from a folder.

    Args:
        folder_path: Path to folder containing files
        doc_type: Document type classification
        chunk_size: Chunk size for text splitting
        chunk_overlap: Chunk overlap for text splitting
        embedding_provider: Embedding provider to use
        progress_callback: Optional callback for progress updates
        use_atlas: Whether to use ATLAS advanced processing
        recursive: Whether to recursively process subfolders
        file_extensions: List of file extensions to process (None = all supported)

    Returns:
        EnhancedIngestionResult with detailed processing information
    """
    if not folder_path.exists() or not folder_path.is_dir():
        raise ValueError(f"Folder not found: {folder_path}")

    # Get supported extensions
    if file_extensions is None:
        file_extensions = settings.SUPPORTED_FILE_EXTENSIONS

    # Normalize extensions
    normalized_extensions = {
        ext.lower() if ext.startswith(".") else f".{ext.lower()}"
        for ext in file_extensions
    }

    # Find files
    if recursive:
        candidates = folder_path.rglob("*")
    else:
        candidates = folder_path.glob("*")

    file_paths = [
        path for path in candidates
        if path.is_file() and path.suffix.lower() in normalized_extensions
    ]

    if not file_paths:
        logger.warning(f"No supported files found in {folder_path}")
        return EnhancedIngestionResult()

    logger.info(f"Found {len(file_paths)} files to process in {folder_path}")

    return await ingest_files_enhanced(
        file_paths=file_paths,
        doc_type=doc_type,
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        embedding_provider=embedding_provider,
        progress_callback=progress_callback,
        use_atlas=use_atlas,
        llm_model_func=llm_model_func,
        embedding_func=embedding_func,
        vision_model_func=vision_model_func,
        pipeline=pipeline,
        space_id=space_id,
    )


async def process_document_with_multimodal(
    file_path: Path,
    lightrag: Any,
    config: Optional[Dict[str, Any]] = None,
    progress_callback: Optional[Callable[[IngestionProgress], None]] = None,
) -> DocumentProcessingResult:
    """
    Process a single document with full multimodal support.

    Args:
        file_path: Path to document
        lightrag: LightRAG instance
        config: Optional configuration overrides
        progress_callback: Optional progress callback

    Returns:
        DocumentProcessingResult with detailed information
    """
    config = config or _get_atlas_config()
    enhanced_callback = EnhancedProgressCallback(progress_callback)

    pipeline = create_atlas_pipeline(
        config=config,
        progress_callback=enhanced_callback,
    )

    return await pipeline.process_document(
        file_path=file_path,
        extract_knowledge_graph=config.get("extract_knowledge_graph", True),
    )