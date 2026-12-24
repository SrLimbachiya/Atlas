"""
Per-Space Isolated ATLAS / LightRAG Pipeline Manager.

Guarantees hard, storage-level RBAC isolation:
each Knowledge Space has its own LightRAG working directory and parser output:
    backend/data/spaces/<space_id>/lightrag/
    backend/data/spaces/<space_id>/parser_output/
"""

from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from config import settings
from rag.atlas_integration import ATLAspipeline, create_atlas_pipeline

_space_pipelines: Dict[str, ATLAspipeline] = {}


def _safe_space_id(space_id: str) -> str:
    clean = "".join(c for c in space_id.strip().lower() if c.isalnum() or c in "-_")
    return clean or "general"


def space_lightrag_dir(space_id: str) -> Path:
    sid = _safe_space_id(space_id)
    p = settings.data_path / "spaces" / sid / "lightrag"
    p.mkdir(parents=True, exist_ok=True)
    return p


def space_parser_output_dir(space_id: str) -> Path:
    sid = _safe_space_id(space_id)
    p = settings.data_path / "spaces" / sid / "parser_output"
    p.mkdir(parents=True, exist_ok=True)
    return p


def get_space_pipeline(
    space_id: str,
    base_config: Dict[str, Any],
    llm_model_func: Callable,
    embedding_func: Any,
    vision_model_func: Callable,
) -> ATLAspipeline:
    sid = _safe_space_id(space_id)
    if sid not in _space_pipelines:
        cfg = {
            **base_config,
            "working_dir": str(space_lightrag_dir(sid)),
            "parser_output_dir": str(space_parser_output_dir(sid)),
        }
        _space_pipelines[sid] = create_atlas_pipeline(
            config=cfg,
            llm_model_func=llm_model_func,
            embedding_func=embedding_func,
            vision_model_func=vision_model_func,
        )
    return _space_pipelines[sid]


def reset_all_space_pipelines() -> None:
    _space_pipelines.clear()


def delete_space_storage(space_id: str) -> None:
    sid = _safe_space_id(space_id)
    _space_pipelines.pop(sid, None)
    space_root = settings.data_path / "spaces" / sid
    if space_root.exists():
        shutil.rmtree(space_root)


def list_documents_across_spaces(
    space_ids: List[str],
    base_config: Dict[str, Any],
    llm_model_func: Callable,
    embedding_func: Any,
    vision_model_func: Callable,
) -> List[Dict[str, Any]]:
    docs: List[Dict[str, Any]] = []
    for sid in space_ids:
        pipeline = get_space_pipeline(sid, base_config, llm_model_func, embedding_func, vision_model_func)
        for d in pipeline.list_documents():
            d["space_id"] = sid
            docs.append(d)
    docs.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return docs


def get_kg_stats_across_spaces(
    space_ids: List[str],
    base_config: Dict[str, Any],
    llm_model_func: Callable,
    embedding_func: Any,
    vision_model_func: Callable,
) -> Dict[str, Any]:
    totals = {
        "total_documents": 0,
        "total_chunks": 0,
        "total_entities": 0,
        "total_relationships": 0,
        "total_size_bytes": 0,
        "storage_size_mb": 0.0,
    }
    for sid in space_ids:
        pipeline = get_space_pipeline(sid, base_config, llm_model_func, embedding_func, vision_model_func)
        st = pipeline.get_kg_stats()
        totals["total_documents"] += st["total_documents"]
        totals["total_chunks"] += st["total_chunks"]
        totals["total_entities"] += st["total_entities"]
        totals["total_relationships"] += st["total_relationships"]
        totals["total_size_bytes"] += st["total_size_bytes"]
        totals["storage_size_mb"] = round(totals["storage_size_mb"] + st["storage_size_mb"], 2)
    return totals
