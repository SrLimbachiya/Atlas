"""
ATLAS Integration Module

Provides advanced document processing capabilities:
- MinerU parser for PDF/image/office documents
- Multimodal processors for images, tables, equations, audio, video
- LightRAG knowledge graph integration
- Async batch processing with progress callbacks
- Context extraction for multimodal content
- Token budgeting for multimodal content
- VLM-enhanced queries with citations
"""

from __future__ import annotations

import asyncio
import logging
import os
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Callable, Union, AsyncIterator
from dataclasses import dataclass, field
from enum import Enum

logger = logging.getLogger(__name__)


class ProcessingStage(str, Enum):
    """Document processing stages for progress tracking"""
    PARSE = "parse"
    TEXT_INSERT = "text_insert"
    MULTIMODAL = "multimodal"
    COMPLETE = "complete"
    ERROR = "error"
    BATCH_START = "batch_start"
    BATCH_COMPLETE = "batch_complete"


@dataclass
class ProcessingProgress:
    """Progress information for document processing"""
    stage: ProcessingStage
    file_path: str
    doc_id: Optional[str] = None
    progress: float = 0.0  # 0.0 to 1.0
    message: str = ""
    details: Dict[str, Any] = field(default_factory=dict)
    error: Optional[str] = None


@dataclass
class DocumentProcessingResult:
    """Result of document processing"""
    doc_id: str
    file_path: str
    success: bool
    content_blocks: int = 0
    multimodal_items: int = 0
    text_length: int = 0
    processing_time: float = 0.0
    error: Optional[str] = None
    metadata: Dict[str, Any] = field(default_factory=dict)


class MultimodalContentType(str, Enum):
    """Types of multimodal content"""
    IMAGE = "image"
    TABLE = "table"
    EQUATION = "equation"
    AUDIO = "audio"
    VIDEO = "video"
    CHART = "chart"
    CODE = "code"
    GENERIC = "generic"


@dataclass
class MultimodalItem:
    """Represents a multimodal content item extracted from a document"""
    type: MultimodalContentType
    page_idx: int
    content: Dict[str, Any]
    description: Optional[str] = None
    entities: List[Dict[str, Any]] = field(default_factory=list)
    metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass
class QueryResult:
    """Result of a query operation"""
    response: Union[str, AsyncIterator[str]]
    citations: List[Dict[str, Any]] = field(default_factory=list)
    multimodal_context: List[Dict[str, Any]] = field(default_factory=list)
    vision_input_images: List[Dict[str, Any]] = field(default_factory=list)


class ProgressCallback:
    """Callback interface for processing progress updates"""

    def on_progress(self, progress: ProcessingProgress) -> None:
        """Called when processing progress updates"""
        pass

    def on_stage_start(self, stage: ProcessingStage, file_path: str, **kwargs) -> None:
        """Called when a processing stage starts"""
        pass

    def on_stage_complete(self, stage: ProcessingStage, file_path: str, **kwargs) -> None:
        """Called when a processing stage completes"""
        pass

    def on_error(self, file_path: str, error: Exception, stage: ProcessingStage) -> None:
        """Called when an error occurs during processing"""
        pass


class ATLAspipeline:
    """
    High-level wrapper around the ATLAS processing engine.
    Provides simplified async interface for document processing and querying.
    """

    def __init__(
        self,
        working_dir: str = "./rag_storage",
        parser: str = "mineru",
        parse_method: str = "auto",
        parser_output_dir: str = "./output",
        max_concurrent_files: int = 2,
        enable_image_processing: bool = True,
        enable_table_processing: bool = True,
        enable_equation_processing: bool = True,
        enable_audio_processing: bool = False,
        enable_video_processing: bool = False,
        context_window: int = 1,
        context_mode: str = "page",
        max_context_tokens: int = 2000,
        multimodal_kg_extraction_mode: str = "legacy",
        use_full_path: bool = False,
        vision_model_func: Optional[Callable] = None,
        llm_model_func: Optional[Callable] = None,
        embedding_func: Optional[Callable] = None,
        asr_mode: str = "local",
        asr_model: str = "",
        asr_api_key: str = "",
        asr_base_url: str = "",
        asr_language: str = "",
        mineru_backend: Optional[str] = None,
        mineru_vlm_url: Optional[str] = None,
        mineru_source: Optional[str] = None,
        progress_callback: Optional[ProgressCallback] = None,
        custom_prompts: Optional[Dict[str, str]] = None,
        entity_types: Optional[List[str]] = None,
    ):
        self.working_dir = working_dir
        self.parser = parser
        self.parse_method = parse_method
        self.parser_output_dir = parser_output_dir
        self.max_concurrent_files = max_concurrent_files
        self.enable_image_processing = enable_image_processing
        self.enable_table_processing = enable_table_processing
        self.enable_equation_processing = enable_equation_processing
        self.enable_audio_processing = enable_audio_processing
        self.enable_video_processing = enable_video_processing
        self.context_window = context_window
        self.context_mode = context_mode
        self.max_context_tokens = max_context_tokens
        self.multimodal_kg_extraction_mode = multimodal_kg_extraction_mode
        self.use_full_path = use_full_path
        self.vision_model_func = vision_model_func
        self.llm_model_func = llm_model_func
        self.embedding_func = embedding_func
        self.asr_mode = asr_mode
        self.asr_model = asr_model
        self.asr_api_key = asr_api_key
        self.asr_base_url = asr_base_url
        self.asr_language = asr_language
        self.mineru_backend = mineru_backend
        self.mineru_vlm_url = mineru_vlm_url
        self.mineru_source = mineru_source
        self.progress_callback = progress_callback
        self.custom_prompts = custom_prompts
        self.entity_types = entity_types

        self._engine: Optional[Any] = None
        self._initialized = False
        self._init_lock = asyncio.Lock()

    async def _ensure_initialized(self) -> None:
        """Lazy initialize ATLAS engine"""
        if self._initialized and self._engine is not None:
            return

        async with self._init_lock:
            if self._initialized and self._engine is not None:
                return

            try:
                from raganything import RAGAnything, RAGAnythingConfig
                from raganything.callbacks import CallbackManager, MetricsCallback
            except ImportError as e:
                raise RuntimeError(
                    "ATLAS engine not installed. "
                    "Please install the required dependencies."
                ) from e

            # Create config
            config = RAGAnythingConfig(
                working_dir=self.working_dir,
                parse_method=self.parse_method,
                parser_output_dir=self.parser_output_dir,
                parser=self.parser,
                max_concurrent_files=self.max_concurrent_files,
                enable_image_processing=self.enable_image_processing,
                enable_table_processing=self.enable_table_processing,
                enable_equation_processing=self.enable_equation_processing,
                enable_audio_processing=self.enable_audio_processing,
                enable_video_processing=self.enable_video_processing,
                context_window=self.context_window,
                context_mode=self.context_mode,
                max_context_tokens=self.max_context_tokens,
                multimodal_kg_extraction_mode=self.multimodal_kg_extraction_mode,
                use_full_path=self.use_full_path,
                asr_mode=self.asr_mode,
                asr_model=self.asr_model,
                asr_api_key=self.asr_api_key,
                asr_base_url=self.asr_base_url,
                asr_language=self.asr_language,
                mineru_backend=self.mineru_backend,
                mineru_vlm_url=self.mineru_vlm_url,
                mineru_source=self.mineru_source,
                custom_prompts=self.custom_prompts,
                entity_types=self.entity_types,
            )

            # Create engine instance
            self._engine = RAGAnything(
                config=config,
                llm_model_func=self.llm_model_func,
                vision_model_func=self.vision_model_func,
                embedding_func=self.embedding_func,
            )

            # Set up callback manager if progress callback provided
            if self.progress_callback:
                callback_manager = CallbackManager()
                # Wrap our ProgressCallback to match the ProcessingCallback interface
                adapter = _ProgressCallbackAdapter(self.progress_callback)
                callback_manager.register(adapter)
                # Also register metrics callback
                metrics_callback = MetricsCallback()
                callback_manager.register(metrics_callback)
                self._engine.callback_manager = callback_manager

            self._initialized = True
            logger.info("ATLAS pipeline initialized")

    async def _ensure_lightrag_initialized(self) -> dict:
        """Ensure the internal LightRAG instance is initialized."""
        if not self._engine:
            await self._ensure_initialized()

        # Call the internal engine's _ensure_lightrag_initialized method
        if hasattr(self._engine, '_ensure_lightrag_initialized'):
            return await self._engine._ensure_lightrag_initialized()

        return {"success": True}

    async def process_document(
        self,
        file_path: Union[str, Path],
        doc_id: Optional[str] = None,
        extract_knowledge_graph: bool = True,
        force_multimodal_reprocess: bool = False,
        split_by_character: Optional[str] = None,
        split_by_character_only: bool = False,
        display_stats: bool = True,
        **kwargs,
    ) -> DocumentProcessingResult:
        """Process a single document through the complete ATLAS pipeline"""
        import time
        import hashlib

        await self._ensure_initialized()

        file_path = Path(file_path)
        start_time = time.time()

        if not file_path.exists():
            return DocumentProcessingResult(
                doc_id="",
                file_path=str(file_path),
                success=False,
                error=f"File not found: {file_path}",
            )

        # Generate doc_id if not provided
        if not doc_id:
            doc_id = hashlib.md5(str(file_path.resolve()).encode()).hexdigest()[:16]

        try:
            if self.progress_callback:
                self.progress_callback.on_stage_start(ProcessingStage.PARSE, str(file_path))

            # Use engine's complete document processing
            await self._engine.process_document_complete(
                file_path=str(file_path),
                output_dir=self.parser_output_dir,
                parse_method=self.parse_method,
                display_stats=display_stats,
                split_by_character=split_by_character,
                split_by_character_only=split_by_character_only,
                doc_id=doc_id,
                force_multimodal_reprocess=force_multimodal_reprocess,
                extract_knowledge_graph=extract_knowledge_graph,
                **kwargs,
            )

            # Get stats from doc_status
            doc_status = await self._engine.lightrag.doc_status.get_by_id(doc_id)
            content_blocks = 0
            multimodal_items = 0
            text_length = 0

            if doc_status:
                content_blocks = doc_status.get("chunks_count", 0)
                # Try to get multimodal count from metadata or chunks
                multimodal_content = doc_status.get("multimodal_content", {})
                multimodal_items = len(multimodal_content) if isinstance(multimodal_content, dict) else 0
                text_length = doc_status.get("content_length", 0)

            processing_time = time.time() - start_time

            if self.progress_callback:
                self.progress_callback.on_stage_complete(ProcessingStage.COMPLETE, str(file_path), doc_id=doc_id)

            return DocumentProcessingResult(
                doc_id=doc_id,
                file_path=str(file_path),
                success=True,
                content_blocks=content_blocks,
                multimodal_items=multimodal_items,
                text_length=text_length,
                processing_time=processing_time,
                metadata={"doc_status": doc_status},
            )

        except Exception as e:
            logger.error(f"Error processing document {file_path}: {e}")
            if self.progress_callback:
                self.progress_callback.on_error(str(file_path), e, ProcessingStage.ERROR)

            return DocumentProcessingResult(
                doc_id=doc_id,
                file_path=str(file_path),
                success=False,
                processing_time=time.time() - start_time,
                error=str(e),
            )

    async def process_batch(
        self,
        file_paths: List[Union[str, Path]],
        **kwargs,
    ) -> List[DocumentProcessingResult]:
        """Process multiple documents in batch with concurrency control"""
        await self._ensure_initialized()

        semaphore = asyncio.Semaphore(self.max_concurrent_files)

        async def process_with_semaphore(file_path: Union[str, Path]) -> DocumentProcessingResult:
            async with semaphore:
                return await self.process_document(file_path, **kwargs)

        if self.progress_callback:
            self.progress_callback.on_stage_start(ProcessingStage.BATCH_START, "batch")
            self.progress_callback.on_progress(ProcessingProgress(
                stage=ProcessingStage.BATCH_START,
                file_path="batch",
                progress=0.0,
                message=f"Starting batch processing of {len(file_paths)} files",
                details={"total_files": len(file_paths)},
            ))

        tasks = [process_with_semaphore(fp) for fp in file_paths]
        results = await asyncio.gather(*tasks, return_exceptions=True)

        processed_results = []
        for i, result in enumerate(results):
            if isinstance(result, Exception):
                processed_results.append(DocumentProcessingResult(
                    doc_id="",
                    file_path=str(file_paths[i]),
                    success=False,
                    error=str(result),
                ))
            else:
                processed_results.append(result)

        if self.progress_callback:
            successful = sum(1 for r in processed_results if r.success)
            self.progress_callback.on_progress(ProcessingProgress(
                stage=ProcessingStage.BATCH_COMPLETE,
                file_path="batch",
                progress=1.0,
                message=f"Batch processing complete: {successful}/{len(file_paths)} successful",
                details={
                    "total_files": len(file_paths),
                    "successful": successful,
                    "failed": len(file_paths) - successful,
                },
            ))
            self.progress_callback.on_stage_complete(ProcessingStage.BATCH_COMPLETE, "batch")

        return processed_results

    async def process_folder(
        self,
        folder_path: str,
        file_extensions: Optional[List[str]] = None,
        recursive: bool = True,
        **kwargs,
    ) -> List[DocumentProcessingResult]:
        """Process all supported files in a folder"""
        await self._ensure_initialized()

        folder = Path(folder_path)
        if not folder.exists():
            raise FileNotFoundError(f"Folder not found: {folder_path}")

        if file_extensions is None:
            file_extensions = [
                ".pdf", ".jpg", ".jpeg", ".png", ".bmp", ".tiff", ".tif", ".gif", ".webp",
                ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx",
                ".txt", ".md",
                ".mp3", ".wav", ".flac", ".m4a", ".ogg", ".wma", ".aac", ".opus",
                ".mp4", ".mov", ".webm", ".avi", ".mkv", ".flv", ".wmv", ".m4v",
            ]

        normalized_extensions = {ext.lower() if ext.startswith(".") else f".{ext.lower()}" for ext in file_extensions}
        candidates = folder.rglob("*") if recursive else folder.glob("*")
        files_to_process = [
            path for path in candidates
            if path.is_file() and path.suffix.lower() in normalized_extensions
        ]

        if not files_to_process:
            logger.warning(f"No supported files found in {folder_path}")
            return []

        logger.info(f"Found {len(files_to_process)} files to process in {folder_path}")
        return await self.process_batch(files_to_process, **kwargs)

    async def query(
        self,
        query: str,
        mode: str = "mix",
        system_prompt: Optional[str] = None,
        return_multimodal_context: bool = False,
        vlm_enhanced: Optional[bool] = None,
        **kwargs,
    ) -> QueryResult:
        """Execute a pure text query"""
        await self._ensure_initialized()

        if return_multimodal_context:
            result = await self._engine.aquery(
                query,
                mode=mode,
                system_prompt=system_prompt,
                return_multimodal_context=True,
                vlm_enhanced=vlm_enhanced,
                **kwargs,
            )
            # result is QueryResultWithContext dict
            return QueryResult(
                response=result["response"],
                citations=result.get("multimodal_context", []),
                multimodal_context=result.get("multimodal_context", []),
                vision_input_images=result.get("vision_input_images", []),
            )
        else:
            response = await self._engine.aquery(
                query,
                mode=mode,
                system_prompt=system_prompt,
                vlm_enhanced=vlm_enhanced,
                **kwargs,
            )
            return QueryResult(response=response)

    async def query_with_multimodal(
        self,
        query: str,
        multimodal_content: List[Dict[str, Any]],
        mode: str = "mix",
        system_prompt: Optional[str] = None,
        **kwargs,
    ) -> str:
        """Execute a multimodal query with images, tables, equations, etc."""
        await self._ensure_initialized()

        return await self._engine.aquery_with_multimodal(
            query,
            multimodal_content=multimodal_content,
            mode=mode,
            system_prompt=system_prompt,
            **kwargs,
        )

    async def query_vlm_enhanced(
        self,
        query: str,
        mode: str = "mix",
        system_prompt: Optional[str] = None,
        extra_safe_dirs: Optional[List[str]] = None,
        return_multimodal_context: bool = False,
        **kwargs,
    ) -> QueryResult:
        """Execute a VLM-enhanced query that replaces image paths with base64 images"""
        await self._ensure_initialized()

        result = await self._engine.aquery_vlm_enhanced(
            query,
            mode=mode,
            system_prompt=system_prompt,
            extra_safe_dirs=extra_safe_dirs,
            return_multimodal_context=return_multimodal_context,
            **kwargs,
        )

        if return_multimodal_context and isinstance(result, dict):
            return QueryResult(
                response=result["response"],
                citations=result.get("multimodal_context", []),
                multimodal_context=result.get("multimodal_context", []),
                vision_input_images=result.get("vision_input_images", []),
            )
        else:
            return QueryResult(response=result)

    async def insert_content_list(
        self,
        content_list: List[Dict[str, Any]],
        file_path: str = "unknown_document",
        doc_id: Optional[str] = None,
        split_by_character: Optional[str] = None,
        split_by_character_only: bool = False,
        display_stats: bool = True,
        force_multimodal_reprocess: bool = False,
        extract_knowledge_graph: bool = True,
    ) -> str:
        """Insert pre-parsed content list directly"""
        await self._ensure_initialized()

        doc_id = await self._engine.insert_content_list(
            content_list=content_list,
            file_path=file_path,
            split_by_character=split_by_character,
            split_by_character_only=split_by_character_only,
            doc_id=doc_id,
            display_stats=display_stats,
            force_multimodal_reprocess=force_multimodal_reprocess,
            extract_knowledge_graph=extract_knowledge_graph,
        )
        return doc_id

    async def process_preprocessed_output(
        self,
        output_dir: Union[str, Path],
        file_path: Optional[Union[str, Path]] = None,
        file_stem: Optional[str] = None,
        parse_method: str = "auto",
        display_stats: Optional[bool] = None,
        split_by_character: Optional[str] = None,
        split_by_character_only: bool = False,
        doc_id: Optional[str] = None,
        force_multimodal_reprocess: bool = False,
        include_layout_blocks: bool = False,
        **kwargs,
    ) -> tuple[List[Dict[str, Any]], str]:
        """Ingest already-parsed MinerU output files from an output directory"""
        await self._ensure_initialized()

        return await self._engine.process_preprocessed_output(
            output_dir=output_dir,
            file_path=file_path,
            file_stem=file_stem,
            parse_method=parse_method,
            display_stats=display_stats,
            split_by_character=split_by_character,
            split_by_character_only=split_by_character_only,
            doc_id=doc_id,
            force_multimodal_reprocess=force_multimodal_reprocess,
            include_layout_blocks=include_layout_blocks,
            **kwargs,
        )

    async def process_preprocessed_directory(
        self,
        base_dir: Union[str, Path],
        parse_method: str = "auto",
        display_stats: Optional[bool] = None,
        split_by_character: Optional[str] = None,
        split_by_character_only: bool = False,
        force_multimodal_reprocess: bool = False,
        include_layout_blocks: bool = False,
        concurrency: int = 1,
        continue_on_error: bool = False,
        **kwargs,
    ) -> List[tuple[str, tuple[List[Dict[str, Any]], str]]]:
        """Batch-import all preprocessed MinerU document folders from a directory"""
        await self._ensure_initialized()

        return await self._engine.process_preprocessed_directory(
            base_dir=base_dir,
            parse_method=parse_method,
            display_stats=display_stats,
            split_by_character=split_by_character,
            split_by_character_only=split_by_character_only,
            force_multimodal_reprocess=force_multimodal_reprocess,
            include_layout_blocks=include_layout_blocks,
            concurrency=concurrency,
            continue_on_error=continue_on_error,
            **kwargs,
        )

    def get_metrics(self) -> Optional[str]:
        """Get processing metrics summary if MetricsCallback is registered"""
        if not self._engine or not hasattr(self._engine, "callback_manager"):
            return None

        for cb in self._engine.callback_manager._callbacks:
            if hasattr(cb, "summary"):
                return cb.summary()
        return None

    def list_documents(self) -> List[Dict[str, Any]]:
        """Read indexed documents directly from LightRAG's kv_store_doc_status.json."""
        import json

        doc_status_path = Path(self.working_dir) / "kv_store_doc_status.json"
        if not doc_status_path.exists():
            return []

        try:
            raw = json.loads(doc_status_path.read_text(encoding="utf-8"))
        except Exception as e:
            logger.warning(f"Could not read LightRAG doc_status: {e}")
            return []

        docs: List[Dict[str, Any]] = []
        if not isinstance(raw, dict):
            return docs

        for doc_id, rec in raw.items():
            if not isinstance(rec, dict):
                continue
            file_path = rec.get("file_path") or doc_id
            name = Path(str(file_path)).name if file_path else doc_id
            ext = Path(name).suffix.lower()
            meta = rec.get("metadata") if isinstance(rec.get("metadata"), dict) else {}
            multimodal_content = rec.get("multimodal_content")
            mm_count = len(multimodal_content) if isinstance(multimodal_content, (dict, list)) else int(meta.get("multimodal_items", 0) or 0)
            summary = rec.get("content_summary") or ""
            status_val = rec.get("status") or "processed"
            if hasattr(status_val, "value"):
                status_val = status_val.value

            docs.append({
                "id": doc_id,
                "name": name,
                "type": meta.get("doc_type") or (ext.lstrip(".") or "document"),
                "size": int(rec.get("content_length", 0) or 0),
                "chunks": int(rec.get("chunks_count", 0) or len(rec.get("chunks_list") or [])),
                "created_at": rec.get("created_at") or rec.get("updated_at") or "",
                "sample_content": summary[:240] + ("..." if len(summary) > 240 else ""),
                "status": str(status_val),
                "engine": "atlas",
                "multimodal_items": mm_count,
                "error_msg": rec.get("error_msg") or None,
            })

        # Most recent first
        docs.sort(key=lambda d: d.get("created_at", ""), reverse=True)
        return docs

    async def delete_document(self, doc_id: str, delete_media_files: bool = True) -> bool:
        """Delete a document from LightRAG + parsed media files."""
        await self._ensure_initialized()
        await self._ensure_lightrag_initialized()
        if hasattr(self._engine, "adelete_by_doc_id"):
            await self._engine.adelete_by_doc_id(doc_id, delete_media_files=delete_media_files)
            return True
        return False

    async def clear_all(self) -> int:
        """Clear all LightRAG storage and parser outputs."""
        import shutil

        docs = self.list_documents()
        count = len(docs)

        working = Path(self.working_dir)
        if working.exists():
            shutil.rmtree(working)
        working.mkdir(parents=True, exist_ok=True)

        parser_out = Path(self.parser_output_dir)
        if parser_out.exists():
            shutil.rmtree(parser_out)
        parser_out.mkdir(parents=True, exist_ok=True)

        # Reset initialized engine so it cleanly recreates empty stores on next use
        self._engine = None
        self._initialized = False
        return count

    def get_kg_stats(self) -> Dict[str, Any]:
        """Return real document, chunk, entity, relationship, and storage counts from LightRAG files."""
        import json

        working = Path(self.working_dir)
        docs = self.list_documents()

        def _count_vdb(filename: str) -> int:
            p = working / filename
            if not p.exists():
                return 0
            try:
                data = json.loads(p.read_text(encoding="utf-8"))
                if isinstance(data, dict) and isinstance(data.get("data"), list):
                    return len(data["data"])
                if isinstance(data, list):
                    return len(data)
            except Exception:
                pass
            return 0

        entities = _count_vdb("vdb_entities.json")
        relationships = _count_vdb("vdb_relationships.json")
        vdb_chunks = _count_vdb("vdb_chunks.json")
        doc_chunks = sum(d["chunks"] for d in docs)

        storage_bytes = 0
        for folder in (working, Path(self.parser_output_dir)):
            if folder.exists():
                for f in folder.rglob("*"):
                    if f.is_file():
                        storage_bytes += f.stat().st_size

        return {
            "total_documents": len(docs),
            "total_chunks": max(vdb_chunks, doc_chunks),
            "total_entities": entities,
            "total_relationships": relationships,
            "total_size_bytes": sum(d["size"] for d in docs),
            "storage_size_mb": round(storage_bytes / (1024 * 1024), 2),
        }


class _ProgressCallbackAdapter:
    """Adapts our ProgressCallback to the engine's ProcessingCallback interface"""

    def __init__(self, progress_callback: ProgressCallback):
        self.progress_callback = progress_callback
        self._stage_mapping = {
            "parse": ProcessingStage.PARSE,
            "text_insert": ProcessingStage.TEXT_INSERT,
            "multimodal": ProcessingStage.MULTIMODAL,
        }

    def on_parse_start(self, file_path: str, parser: str = "", **kwargs):
        self.progress_callback.on_stage_start(ProcessingStage.PARSE, file_path, parser=parser)

    def on_parse_complete(self, file_path: str, content_blocks: int = 0, doc_id: str = "", duration_seconds: float = 0.0, **kwargs):
        self.progress_callback.on_progress(ProcessingProgress(
            stage=ProcessingStage.PARSE,
            file_path=file_path,
            doc_id=doc_id,
            progress=1.0,
            message=f"Parsed {content_blocks} blocks in {duration_seconds:.1f}s",
        ))
        self.progress_callback.on_stage_complete(ProcessingStage.PARSE, file_path, doc_id=doc_id)

    def on_parse_error(self, file_path: str, error: BaseException | str = "", **kwargs):
        self.progress_callback.on_error(file_path, Exception(str(error)), ProcessingStage.PARSE)

    def on_text_insert_start(self, file_path: str, text_length: int = 0, **kwargs):
        self.progress_callback.on_stage_start(ProcessingStage.TEXT_INSERT, file_path, text_length=text_length)

    def on_text_insert_complete(self, file_path: str, duration_seconds: float = 0.0, **kwargs):
        self.progress_callback.on_progress(ProcessingProgress(
            stage=ProcessingStage.TEXT_INSERT,
            file_path=file_path,
            progress=1.0,
            message=f"Text inserted in {duration_seconds:.1f}s",
        ))
        self.progress_callback.on_stage_complete(ProcessingStage.TEXT_INSERT, file_path)

    def on_multimodal_start(self, file_path: str, item_count: int = 0, **kwargs):
        self.progress_callback.on_stage_start(ProcessingStage.MULTIMODAL, file_path, item_count=item_count)

    def on_multimodal_item_complete(self, file_path: str, item_index: int = 0, item_type: str = "", total_items: int = 0, **kwargs):
        progress = (item_index + 1) / total_items if total_items > 0 else 1.0
        self.progress_callback.on_progress(ProcessingProgress(
            stage=ProcessingStage.MULTIMODAL,
            file_path=file_path,
            progress=progress,
            message=f"Processing {item_type} {item_index + 1}/{total_items}",
            details={"item_index": item_index, "item_type": item_type},
        ))

    def on_multimodal_complete(self, file_path: str, processed_count: int = 0, duration_seconds: float = 0.0, **kwargs):
        self.progress_callback.on_progress(ProcessingProgress(
            stage=ProcessingStage.MULTIMODAL,
            file_path=file_path,
            progress=1.0,
            message=f"Multimodal processing complete: {processed_count} items in {duration_seconds:.1f}s",
        ))
        self.progress_callback.on_stage_complete(ProcessingStage.MULTIMODAL, file_path)

    def on_query_start(self, query: str, mode: str = "", **kwargs):
        pass  # Not tracked in our callback

    def on_query_complete(self, query: str, mode: str = "", duration_seconds: float = 0.0, result_length: int = 0, **kwargs):
        pass

    def on_query_error(self, query: str, mode: str = "", error: BaseException | str = "", **kwargs):
        pass

    def on_document_complete(self, file_path: str, doc_id: str = "", duration_seconds: float = 0.0, **kwargs):
        self.progress_callback.on_stage_complete(ProcessingStage.COMPLETE, file_path, doc_id=doc_id)

    def on_document_error(self, file_path: str, error: BaseException | str = "", stage: str = "", **kwargs):
        stage_enum = self._stage_mapping.get(stage, ProcessingStage.ERROR)
        self.progress_callback.on_error(file_path, Exception(str(error)), stage_enum)

    def on_batch_start(self, file_count: int = 0, **kwargs):
        self.progress_callback.on_stage_start(ProcessingStage.BATCH_START, "batch", file_count=file_count)

    def on_batch_complete(self, total_files: int = 0, successful: int = 0, failed: int = 0, duration_seconds: float = 0.0, **kwargs):
        self.progress_callback.on_stage_complete(ProcessingStage.BATCH_COMPLETE, "batch")
        self.progress_callback.on_progress(ProcessingProgress(
            stage=ProcessingStage.BATCH_COMPLETE,
            file_path="batch",
            progress=1.0,
            message=f"Batch complete: {successful}/{total_files} successful, {failed} failed in {duration_seconds:.1f}s",
        ))


# Factory function for easy integration
def create_atlas_pipeline(
    config: Optional[Dict[str, Any]] = None,
    lightrag: Any = None,  # Deprecated, kept for backward compatibility
    progress_callback: Optional[ProgressCallback] = None,
    **kwargs,
) -> ATLAspipeline:
    """
    Create a complete ATLAS processing pipeline.

    Args:
        config: Configuration dictionary
        lightrag: Deprecated - LightRAG instance (no longer needed, engine manages it)
        progress_callback: Optional callback for progress updates
        **kwargs: Additional configuration options

    Returns:
        Configured ATLAspipeline instance
    """
    config = config or {}

    # Merge config and kwargs
    merged_config = {**config, **kwargs}

    return ATLAspipeline(
        working_dir=merged_config.get("working_dir", "./rag_storage"),
        parser=merged_config.get("parser", "mineru"),
        parse_method=merged_config.get("parse_method", "auto"),
        parser_output_dir=merged_config.get("parser_output_dir", "./output"),
        max_concurrent_files=merged_config.get("max_concurrent_files", 2),
        enable_image_processing=merged_config.get("enable_image_processing", True),
        enable_table_processing=merged_config.get("enable_table_processing", True),
        enable_equation_processing=merged_config.get("enable_equation_processing", True),
        enable_audio_processing=merged_config.get("enable_audio_processing", False),
        enable_video_processing=merged_config.get("enable_video_processing", False),
        context_window=merged_config.get("context_window", 1),
        context_mode=merged_config.get("context_mode", "page"),
        max_context_tokens=merged_config.get("max_context_tokens", 2000),
        multimodal_kg_extraction_mode=merged_config.get("multimodal_kg_extraction_mode", "legacy"),
        use_full_path=merged_config.get("use_full_path", False),
        vision_model_func=merged_config.get("vision_model_func"),
        llm_model_func=merged_config.get("llm_model_func"),
        embedding_func=merged_config.get("embedding_func"),
        asr_mode=merged_config.get("asr_mode", "local"),
        asr_model=merged_config.get("asr_model", ""),
        asr_api_key=merged_config.get("asr_api_key", ""),
        asr_base_url=merged_config.get("asr_base_url", ""),
        asr_language=merged_config.get("asr_language", ""),
        mineru_backend=merged_config.get("mineru_backend"),
        mineru_vlm_url=merged_config.get("mineru_vlm_url"),
        mineru_source=merged_config.get("mineru_source"),
        progress_callback=progress_callback,
        custom_prompts=merged_config.get("custom_prompts"),
        entity_types=merged_config.get("entity_types"),
    )