"""
Local Model Manager for Atlas (Embeddings & Re-arrangers / Rerankers).

Features:
- Curated catalog of top open-weights local Embedding & Reranker models with quality tiers.
- Bring-Your-Own-Model (BYOM): download or delete any HuggingFace model ID.
- Downloads into backend/data/models/<safe_id> (100% in-folder) while also detecting
  already-cached models in the standard HuggingFace Hub cache.
- Live background download status (not_downloaded | downloading | downloaded | error)
  with real progress tracking & Command Center job telemetry.
"""

from __future__ import annotations

import logging
import os
import re
import shutil
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from config import settings
import telemetry

logger = logging.getLogger(__name__)

# Curated benchmark-backed local models across speed vs accuracy tiers
LOCAL_MODEL_CATALOG: List[Dict[str, Any]] = [
    # ─── Local Embedding Models ──────────────────────────────────────────
    {
        "id": "all-MiniLM-L6-v2",
        "hfRepo": "sentence-transformers/all-MiniLM-L6-v2",
        "taskType": "embedding",
        "tier": "Fast Starter",
        "approxSize": "~90 MB",
        "dimensions": 384,
        "languages": "English",
        "description": "Ultra-fast CPU starter default. Great for instant ingestion on low-RAM laptops.",
    },
    {
        "id": "BAAI/bge-small-en-v1.5",
        "hfRepo": "BAAI/bge-small-en-v1.5",
        "taskType": "embedding",
        "tier": "Recommended",
        "approxSize": "~133 MB",
        "dimensions": 384,
        "languages": "English",
        "description": "Best speed-to-accuracy sweet spot for English RAG while staying very lightweight.",
    },
    {
        "id": "BAAI/bge-base-en-v1.5",
        "hfRepo": "BAAI/bge-base-en-v1.5",
        "taskType": "embedding",
        "tier": "High Accuracy",
        "approxSize": "~438 MB",
        "dimensions": 768,
        "languages": "English",
        "description": "Strong semantic precision for technical docs, policies, and enterprise search.",
    },
    {
        "id": "Snowflake/snowflake-arctic-embed-m-v1.5",
        "hfRepo": "Snowflake/snowflake-arctic-embed-m-v1.5",
        "taskType": "embedding",
        "tier": "High Accuracy",
        "approxSize": "~436 MB",
        "dimensions": 768,
        "languages": "English",
        "description": "Top MTEB retrieval specialist optimized specifically for enterprise RAG precision.",
    },
    {
        "id": "BAAI/bge-large-en-v1.5",
        "hfRepo": "BAAI/bge-large-en-v1.5",
        "taskType": "embedding",
        "tier": "Top English",
        "approxSize": "~1.34 GB",
        "dimensions": 1024,
        "languages": "English",
        "description": "Flagship English retrieval accuracy for dense financial, legal, and research corpora.",
    },
    {
        "id": "intfloat/multilingual-e5-small",
        "hfRepo": "intfloat/multilingual-e5-small",
        "taskType": "embedding",
        "tier": "Fast Multilingual",
        "approxSize": "~470 MB",
        "dimensions": 384,
        "languages": "100+ Languages",
        "description": "Lightweight multilingual model covering Hindi, Gujarati, Bengali, Assamese, English & 100+ languages with automatic query/passage prefixes.",
    },
    {
        "id": "intfloat/multilingual-e5-base",
        "hfRepo": "intfloat/multilingual-e5-base",
        "taskType": "embedding",
        "tier": "Recommended Multilingual",
        "approxSize": "~1.11 GB",
        "dimensions": 768,
        "languages": "100+ Languages",
        "description": "Balanced cross-lingual accuracy for Indic (Hindi, Gujarati, Bengali, Assamese), English, Arabic & CJK documents.",
    },
    {
        "id": "intfloat/multilingual-e5-large",
        "hfRepo": "intfloat/multilingual-e5-large",
        "taskType": "embedding",
        "tier": "Top Multilingual",
        "approxSize": "~2.24 GB",
        "dimensions": 1024,
        "languages": "100+ Languages",
        "description": "High-precision multilingual & cross-lingual embedding model strong on Indic scripts and mixed-language search.",
    },
    {
        "id": "BAAI/bge-m3",
        "hfRepo": "BAAI/bge-m3",
        "taskType": "embedding",
        "tier": "Best Multilingual",
        "approxSize": "~2.27 GB",
        "dimensions": 1024,
        "languages": "100+ Languages",
        "description": "SOTA open-weights multilingual & cross-lingual RAG model (8,192 tokens) — excels on Hindi, Gujarati, Bengali, Assamese, English & 100+ languages.",
    },
    # ─── Local Re-arranger (Reranker) Models ─────────────────────────────
    {
        "id": "cross-encoder/ms-marco-MiniLM-L-6-v2",
        "hfRepo": "cross-encoder/ms-marco-MiniLM-L-6-v2",
        "taskType": "reranker",
        "tier": "Fast Starter",
        "approxSize": "~90 MB",
        "dimensions": 0,
        "languages": "English",
        "description": "Fastest CPU cross-encoder default. Low latency for real-time interactive chat.",
    },
    {
        "id": "cross-encoder/ms-marco-MiniLM-L-12-v2",
        "hfRepo": "cross-encoder/ms-marco-MiniLM-L-12-v2",
        "taskType": "reranker",
        "tier": "Recommended",
        "approxSize": "~134 MB",
        "dimensions": 0,
        "languages": "English",
        "description": "Deeper 12-layer cross-encoder — noticeable English accuracy jump with minimal latency cost.",
    },
    {
        "id": "BAAI/bge-reranker-base",
        "hfRepo": "BAAI/bge-reranker-base",
        "taskType": "reranker",
        "tier": "High Accuracy",
        "approxSize": "~1.11 GB",
        "dimensions": 0,
        "languages": "EN / ZH",
        "description": "Strong neural reranker for English & Chinese enterprise documents.",
    },
    {
        "id": "BAAI/bge-reranker-large",
        "hfRepo": "BAAI/bge-reranker-large",
        "taskType": "reranker",
        "tier": "Top Accuracy",
        "approxSize": "~2.24 GB",
        "dimensions": 0,
        "languages": "EN / ZH",
        "description": "High-precision large reranker for maximum English/Chinese retrieval accuracy.",
    },
    {
        "id": "jinaai/jina-reranker-v2-base-multilingual",
        "hfRepo": "jinaai/jina-reranker-v2-base-multilingual",
        "taskType": "reranker",
        "tier": "Fast Multilingual",
        "approxSize": "~560 MB",
        "dimensions": 0,
        "languages": "100+ Languages",
        "description": "Fast 278M multilingual reranker supporting Hindi, Gujarati, Bengali, Assamese, English & 100+ languages.",
    },
    {
        "id": "BAAI/bge-reranker-v2-m3",
        "hfRepo": "BAAI/bge-reranker-v2-m3",
        "taskType": "reranker",
        "tier": "Best Multilingual",
        "approxSize": "~2.27 GB",
        "dimensions": 0,
        "languages": "100+ Languages",
        "description": "SOTA open-weights multilingual & cross-lingual reranker (8,192 tokens) — ideal pair with BAAI/bge-m3 for Indic & global languages.",
    },
]

_lock = threading.Lock()
# Live download status map keyed by canonical model_id
_download_states: Dict[str, Dict[str, Any]] = {}


def models_root_dir() -> Path:
    d = settings.data_path / "models"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _canonical_hf_repo(model_id: str) -> str:
    clean = (model_id or "").strip()
    for item in LOCAL_MODEL_CATALOG:
        if item["id"] == clean or item["hfRepo"] == clean:
            return item["hfRepo"]
    if "/" not in clean and clean:
        return f"sentence-transformers/{clean}"
    return clean


def _safe_dir_name(model_id: str) -> str:
    return re.sub(r"[^a-zA-Z0-9._-]+", "--", model_id.strip()).strip("-")


def _in_folder_model_dir(model_id: str) -> Path:
    return models_root_dir() / _safe_dir_name(_canonical_hf_repo(model_id))


def _hf_cache_model_dir(model_id: str) -> Path:
    hf_home = Path(os.environ.get("HF_HOME") or (Path.home() / ".cache" / "huggingface"))
    repo = _canonical_hf_repo(model_id)
    return hf_home / "hub" / f"models--{repo.replace('/', '--')}"


def _dir_size_bytes(path: Path) -> int:
    if not path.exists():
        return 0
    total = 0
    for f in path.rglob("*"):
        if f.is_file() and not f.is_symlink():
            try:
                total += f.stat().st_size
            except OSError:
                pass
    return total


def _has_model_weights(path: Path) -> bool:
    if not path.is_dir():
        return False
    weight_exts = {".safetensors", ".bin", ".onnx", ".pt"}
    for f in path.rglob("*"):
        if f.is_file() and f.suffix.lower() in weight_exts and f.stat().st_size > 1024:
            return True
    return False


def inspect_model_location(model_id: str) -> Tuple[Optional[Path], str, int]:
    """Return (local_path, source_location, size_bytes) if downloaded locally or in HF cache."""
    # 1. Explicit filesystem path (BYOM local directory)
    raw_p = Path(model_id)
    if raw_p.is_dir() and _has_model_weights(raw_p):
        return raw_p, "custom_path", _dir_size_bytes(raw_p)

    # 2. Project-local backend/data/models/<safe_name>
    in_dir = _in_folder_model_dir(model_id)
    if _has_model_weights(in_dir):
        return in_dir, "atlas_folder", _dir_size_bytes(in_dir)

    # 3. Standard HuggingFace Hub cache (~/.cache/huggingface/hub)
    hf_dir = _hf_cache_model_dir(model_id)
    if _has_model_weights(hf_dir):
        return hf_dir, "hf_cache", _dir_size_bytes(hf_dir)

    return None, "", 0


def resolve_local_model_source(model_id: str) -> str:
    """Return the local directory path if stored in backend/data/models/ (offline-ready), else model_id."""
    in_dir = _in_folder_model_dir(model_id)
    if _has_model_weights(in_dir):
        return str(in_dir)
    return model_id


def _discover_custom_in_folder_models() -> List[Dict[str, Any]]:
    """Find any extra user-downloaded models sitting in backend/data/models/ not in the built-in catalog."""
    known_dirs = {_in_folder_model_dir(item["id"]).name for item in LOCAL_MODEL_CATALOG}
    extras: List[Dict[str, Any]] = []
    root = models_root_dir()
    if not root.exists():
        return extras
    for child in sorted(root.iterdir()):
        if not child.is_dir() or child.name in known_dirs:
            continue
        if not _has_model_weights(child):
            continue
        inferred_id = child.name.replace("--", "/")
        task = "reranker" if "rerank" in inferred_id.lower() or "cross-encoder" in inferred_id.lower() else "embedding"
        extras.append(
            {
                "id": inferred_id,
                "hfRepo": inferred_id,
                "taskType": task,
                "tier": "Custom BYOM",
                "approxSize": f"{round(_dir_size_bytes(child) / (1024 * 1024), 1)} MB",
                "dimensions": 0,
                "languages": "Custom",
                "description": "Custom user-downloaded local model stored in backend/data/models/.",
            }
        )
    return extras


def list_local_models(
    active_embedding_provider: str = "",
    active_embedding_model: str = "",
    active_reranker_provider: str = "",
    active_reranker_model: str = "",
) -> List[Dict[str, Any]]:
    """Return full list of catalog + custom local models with live download/disk status."""
    entries = list(LOCAL_MODEL_CATALOG) + _discover_custom_in_folder_models()
    seen_ids = {e["id"] for e in entries}

    # Include any in-flight custom downloads not yet on disk
    with _lock:
        for mid, st in _download_states.items():
            if mid not in seen_ids:
                entries.append(
                    {
                        "id": mid,
                        "hfRepo": _canonical_hf_repo(mid),
                        "taskType": st.get("taskType", "embedding"),
                        "tier": "Custom BYOM",
                        "approxSize": "Custom",
                        "dimensions": 0,
                        "languages": "Custom",
                        "description": "Custom HuggingFace model.",
                    }
                )
                seen_ids.add(mid)

    out: List[Dict[str, Any]] = []
    for item in entries:
        mid = item["id"]
        loc_path, source_loc, size_bytes = inspect_model_location(mid)
        with _lock:
            live = dict(_download_states.get(mid) or {})

        if live.get("status") == "downloading":
            status = "downloading"
            progress = float(live.get("progress", 5.0))
            message = live.get("message", "Downloading weights...")
            error = None
        elif loc_path is not None:
            status = "downloaded"
            progress = 100.0
            message = f"Ready ({'project folder' if source_loc == 'atlas_folder' else 'local HF cache'})"
            error = None
        elif live.get("status") == "error":
            status = "error"
            progress = 0.0
            message = "Download failed"
            error = live.get("error")
        else:
            status = "not_downloaded"
            progress = 0.0
            message = "Not downloaded yet"
            error = None

        is_active = (
            (item["taskType"] == "embedding" and active_embedding_provider == "local" and active_embedding_model == mid)
            or (item["taskType"] == "reranker" and active_reranker_provider == "local" and active_reranker_model == mid)
        )

        out.append(
            {
                **item,
                "status": status,
                "progress": round(progress, 1),
                "message": message,
                "error": error,
                "diskSizeMb": round(size_bytes / (1024 * 1024), 1) if size_bytes else 0.0,
                "location": source_loc,
                "isActive": is_active,
            }
        )
    return out


def start_model_download(model_id: str, task_type: str = "embedding", username: str = "admin") -> Dict[str, Any]:
    """Kick off a background download of a local HuggingFace model into backend/data/models/."""
    clean_id = (model_id or "").strip()
    if not clean_id or ".." in clean_id or clean_id.startswith("/"):
        raise ValueError("Invalid model ID")

    with _lock:
        cur = _download_states.get(clean_id)
        if cur and cur.get("status") == "downloading":
            return dict(cur)
        _download_states[clean_id] = {
            "modelId": clean_id,
            "taskType": task_type,
            "status": "downloading",
            "progress": 5.0,
            "message": "Fetching model metadata from HuggingFace...",
            "error": None,
            "startedAt": time.time(),
        }

    job = telemetry.create_job(
        job_type="model_download",
        title=f"Download local {task_type}: {clean_id}",
        initiated_by=username,
        space_id="all",
        total_items=100,
        message=f"Starting download for {clean_id}...",
    )

    def _worker():
        repo_id = _canonical_hf_repo(clean_id)
        target_dir = _in_folder_model_dir(clean_id)
        try:
            from huggingface_hub import HfApi, hf_hub_download

            target_dir.mkdir(parents=True, exist_ok=True)
            api = HfApi()
            info = api.model_info(repo_id=repo_id, files_metadata=True)
            siblings = info.siblings or []

            # Skip redundant flax/tf/onnx weights when safetensors/pytorch weights are present
            has_safetensors = any(s.rfilename.endswith(".safetensors") for s in siblings)
            files_to_fetch = []
            for s in siblings:
                fn = s.rfilename
                if fn.startswith(".") or fn.endswith((".h5", ".msgpack", ".ot", ".tflite")):
                    continue
                if has_safetensors and fn.endswith("pytorch_model.bin"):
                    continue
                files_to_fetch.append(s)

            total_bytes = sum(int(getattr(s, "size", 0) or 0) for s in files_to_fetch) or len(files_to_fetch)
            done_bytes = 0

            for idx, s in enumerate(files_to_fetch, 1):
                fn = s.rfilename
                f_size = int(getattr(s, "size", 0) or 0)
                pct = min(95.0, max(8.0, (done_bytes / max(total_bytes, 1)) * 90.0 + 5.0))
                msg = f"Downloading {fn} ({idx}/{len(files_to_fetch)})..."
                with _lock:
                    _download_states[clean_id].update({"progress": pct, "message": msg})
                telemetry.update_job(job["id"], progress=pct, processed_items=int(pct), message=msg)

                hf_hub_download(
                    repo_id=repo_id,
                    filename=fn,
                    local_dir=str(target_dir),
                )
                done_bytes += f_size or 1

            size_mb = round(_dir_size_bytes(target_dir) / (1024 * 1024), 1)
            with _lock:
                _download_states[clean_id].update(
                    {
                        "status": "downloaded",
                        "progress": 100.0,
                        "message": f"Downloaded ({size_mb} MB)",
                        "error": None,
                    }
                )
            telemetry.update_job(
                job["id"],
                progress=100.0,
                processed_items=100,
                status="completed",
                message=f"Downloaded {clean_id} ({size_mb} MB)",
            )
        except Exception as e:
            logger.error(f"Local model download failed for {clean_id}: {e}")
            with _lock:
                _download_states[clean_id].update(
                    {
                        "status": "error",
                        "progress": 0.0,
                        "message": "Download failed",
                        "error": str(e),
                    }
                )
            telemetry.update_job(job["id"], status="failed", error=str(e), message=f"Download failed: {e}")

    threading.Thread(target=_worker, daemon=True).start()
    return dict(_download_states[clean_id])


def delete_local_model(model_id: str) -> Dict[str, Any]:
    """Delete local model files from backend/data/models/ and HF cache, and evict from RAM."""
    clean_id = (model_id or "").strip()
    if not clean_id or ".." in clean_id:
        raise ValueError("Invalid model ID")

    with _lock:
        if _download_states.get(clean_id, {}).get("status") == "downloading":
            raise ValueError("Cannot delete a model while it is actively downloading")

    # Evict cached in-memory model instances so disk space & RAM are actually freed
    try:
        from rag import model_router, reranker
        model_router.evict_local_embedder(clean_id)
        reranker.evict_reranker_model(clean_id)
    except Exception:
        pass

    freed_bytes = 0
    deleted_any = False
    for target in (_in_folder_model_dir(clean_id), _hf_cache_model_dir(clean_id)):
        if target.exists() and target.is_dir():
            freed_bytes += _dir_size_bytes(target)
            shutil.rmtree(target, ignore_errors=True)
            deleted_any = True

    with _lock:
        _download_states.pop(clean_id, None)

    return {
        "success": True,
        "deleted": deleted_any,
        "modelId": clean_id,
        "freedMb": round(freed_bytes / (1024 * 1024), 1),
    }
