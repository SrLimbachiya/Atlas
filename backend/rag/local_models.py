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
import platform
import re
import shutil
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from config import settings
import telemetry

logger = logging.getLogger(__name__)

DEFAULT_LOCAL_EMBEDDING_MODEL = "intfloat/multilingual-e5-base"
DEFAULT_LOCAL_EMBEDDING_DIMENSIONS = 768
DEFAULT_LOCAL_RERANKER_MODEL = "jinaai/jina-reranker-v2-base-multilingual"

# System-tier presets so users can choose the best stack for their laptop/server hardware.
# Default suggested stack is Balanced Multilingual (E5-base 768d + Jina Reranker v2 Multilingual).
LOCAL_MODEL_PRESETS: List[Dict[str, Any]] = [
    {
        "id": "balanced_multilingual",
        "name": "Balanced Multilingual",
        "badge": "Default Recommended",
        "isDefault": True,
        "minRamGb": 8,
        "approxTotalSize": "~1.67 GB",
        "languages": "100+ Languages (Hindi, Gujarati, Bengali, Assamese, English & Global)",
        "embeddingModel": "intfloat/multilingual-e5-base",
        "embeddingDimensions": 768,
        "rerankerModel": "jinaai/jina-reranker-v2-base-multilingual",
        "description": "Best everyday balance of accuracy, speed, and memory across all world languages & cross-lingual RAG.",
    },
    {
        "id": "compact_multilingual",
        "name": "Compact Multilingual",
        "badge": "Low RAM / Fast Laptop",
        "isDefault": False,
        "minRamGb": 4,
        "approxTotalSize": "~1.03 GB",
        "languages": "100+ Languages (Indic & Global)",
        "embeddingModel": "intfloat/multilingual-e5-small",
        "embeddingDimensions": 384,
        "rerankerModel": "jinaai/jina-reranker-v2-base-multilingual",
        "description": "Lighter 384d multilingual embeddings for 8 GB laptops or older CPUs while keeping 100+ language support.",
    },
    {
        "id": "flagship_multilingual",
        "name": "Flagship Multilingual (8K Context)",
        "badge": "Max Accuracy · 16–32 GB+ RAM",
        "isDefault": False,
        "minRamGb": 16,
        "approxTotalSize": "~4.54 GB",
        "languages": "100+ Languages (Indic & Global)",
        "embeddingModel": "BAAI/bge-m3",
        "embeddingDimensions": 1024,
        "rerankerModel": "BAAI/bge-reranker-v2-m3",
        "description": "Maximum open-weights accuracy with 8,192-token long-context retrieval. Ideal for Apple Silicon 16–32 GB+ or GPU workstations.",
    },
    {
        "id": "english_specialist",
        "name": "English-Only Specialist",
        "badge": "English Only · Fast",
        "isDefault": False,
        "minRamGb": 8,
        "approxTotalSize": "~572 MB",
        "languages": "English Only",
        "embeddingModel": "BAAI/bge-base-en-v1.5",
        "embeddingDimensions": 768,
        "rerankerModel": "cross-encoder/ms-marco-MiniLM-L-12-v2",
        "description": "Fast, high-precision English-only stack if you never ingest Hindi, Gujarati, Bengali, Assamese, or other scripts.",
    },
]

# Curated benchmark-backed local models across speed vs accuracy tiers
LOCAL_MODEL_CATALOG: List[Dict[str, Any]] = [
    # ─── Local Embedding Models ──────────────────────────────────────────
    {
        "id": "intfloat/multilingual-e5-base",
        "hfRepo": "intfloat/multilingual-e5-base",
        "taskType": "embedding",
        "tier": "Default Recommended",
        "approxSize": "~1.11 GB",
        "minRamGb": 8,
        "dimensions": 768,
        "languages": "100+ Languages",
        "description": "Default recommended multilingual model — balanced accuracy & speed for Hindi, Gujarati, Bengali, Assamese, English & 100+ languages.",
    },
    {
        "id": "intfloat/multilingual-e5-small",
        "hfRepo": "intfloat/multilingual-e5-small",
        "taskType": "embedding",
        "tier": "Compact Multilingual",
        "approxSize": "~470 MB",
        "minRamGb": 4,
        "dimensions": 384,
        "languages": "100+ Languages",
        "description": "Lightweight 384d multilingual model covering Hindi, Gujarati, Bengali, Assamese, English & 100+ languages on low-RAM machines.",
    },
    {
        "id": "BAAI/bge-m3",
        "hfRepo": "BAAI/bge-m3",
        "taskType": "embedding",
        "tier": "Flagship Multilingual",
        "approxSize": "~2.27 GB",
        "minRamGb": 16,
        "dimensions": 1024,
        "languages": "100+ Languages",
        "description": "SOTA open-weights multilingual & cross-lingual RAG model (8,192 tokens) — ideal on 16–32 GB+ RAM or GPU systems.",
    },
    {
        "id": "intfloat/multilingual-e5-large",
        "hfRepo": "intfloat/multilingual-e5-large",
        "taskType": "embedding",
        "tier": "Top Multilingual",
        "approxSize": "~2.24 GB",
        "minRamGb": 16,
        "dimensions": 1024,
        "languages": "100+ Languages",
        "description": "High-precision 1024d multilingual & cross-lingual embedding model strong on Indic scripts and mixed-language search.",
    },
    {
        "id": "BAAI/bge-base-en-v1.5",
        "hfRepo": "BAAI/bge-base-en-v1.5",
        "taskType": "embedding",
        "tier": "High Accuracy EN",
        "approxSize": "~438 MB",
        "minRamGb": 8,
        "dimensions": 768,
        "languages": "English",
        "description": "Strong English-only semantic precision for technical docs, policies, and enterprise search.",
    },
    {
        "id": "Snowflake/snowflake-arctic-embed-m-v1.5",
        "hfRepo": "Snowflake/snowflake-arctic-embed-m-v1.5",
        "taskType": "embedding",
        "tier": "High Accuracy EN",
        "approxSize": "~436 MB",
        "minRamGb": 8,
        "dimensions": 768,
        "languages": "English",
        "description": "Top English-only MTEB retrieval specialist optimized specifically for enterprise RAG precision.",
    },
    {
        "id": "BAAI/bge-large-en-v1.5",
        "hfRepo": "BAAI/bge-large-en-v1.5",
        "taskType": "embedding",
        "tier": "Top English",
        "approxSize": "~1.34 GB",
        "minRamGb": 16,
        "dimensions": 1024,
        "languages": "English",
        "description": "Flagship English-only retrieval accuracy for dense financial, legal, and research corpora.",
    },
    {
        "id": "BAAI/bge-small-en-v1.5",
        "hfRepo": "BAAI/bge-small-en-v1.5",
        "taskType": "embedding",
        "tier": "Fast English",
        "approxSize": "~133 MB",
        "minRamGb": 4,
        "dimensions": 384,
        "languages": "English",
        "description": "Lightweight English-only model for fast CPU indexing.",
    },
    {
        "id": "all-MiniLM-L6-v2",
        "hfRepo": "sentence-transformers/all-MiniLM-L6-v2",
        "taskType": "embedding",
        "tier": "Minimal Starter",
        "approxSize": "~90 MB",
        "minRamGb": 4,
        "dimensions": 384,
        "languages": "English",
        "description": "Ultra-lightweight English-only starter model for very low-RAM machines.",
    },
    # ─── Local Re-arranger (Reranker) Models ─────────────────────────────
    {
        "id": "jinaai/jina-reranker-v2-base-multilingual",
        "hfRepo": "jinaai/jina-reranker-v2-base-multilingual",
        "taskType": "reranker",
        "tier": "Default Recommended",
        "approxSize": "~560 MB",
        "minRamGb": 8,
        "dimensions": 0,
        "languages": "100+ Languages",
        "description": "Default recommended multilingual reranker (278M) — fast & accurate for Hindi, Gujarati, Bengali, Assamese, English & 100+ languages.",
    },
    {
        "id": "BAAI/bge-reranker-v2-m3",
        "hfRepo": "BAAI/bge-reranker-v2-m3",
        "taskType": "reranker",
        "tier": "Flagship Multilingual",
        "approxSize": "~2.27 GB",
        "minRamGb": 16,
        "dimensions": 0,
        "languages": "100+ Languages",
        "description": "SOTA open-weights multilingual & cross-lingual reranker (8,192 tokens) for 16–32 GB+ RAM or GPU systems.",
    },
    {
        "id": "BAAI/bge-reranker-base",
        "hfRepo": "BAAI/bge-reranker-base",
        "taskType": "reranker",
        "tier": "High Accuracy",
        "approxSize": "~1.11 GB",
        "minRamGb": 8,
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
        "minRamGb": 16,
        "dimensions": 0,
        "languages": "EN / ZH",
        "description": "High-precision large reranker for maximum English/Chinese retrieval accuracy.",
    },
    {
        "id": "cross-encoder/ms-marco-MiniLM-L-12-v2",
        "hfRepo": "cross-encoder/ms-marco-MiniLM-L-12-v2",
        "taskType": "reranker",
        "tier": "Fast English",
        "approxSize": "~134 MB",
        "minRamGb": 4,
        "dimensions": 0,
        "languages": "English",
        "description": "Fast 12-layer English-only cross-encoder with low CPU latency.",
    },
    {
        "id": "cross-encoder/ms-marco-MiniLM-L-6-v2",
        "hfRepo": "cross-encoder/ms-marco-MiniLM-L-6-v2",
        "taskType": "reranker",
        "tier": "Minimal Starter",
        "approxSize": "~90 MB",
        "minRamGb": 4,
        "dimensions": 0,
        "languages": "English",
        "description": "Ultra-lightweight English-only CPU cross-encoder.",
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


def require_downloaded_local_model(model_id: str, task_type: str = "embedding") -> str:
    """
    Strictly enforce zero automatic HuggingFace downloads.
    Returns the local source path if already downloaded on disk, or raises a clear error
    telling the admin to download it explicitly in Settings -> Local Model Manager.
    """
    loc_path, _, _ = inspect_model_location(model_id)
    if loc_path is None:
        raise RuntimeError(
            f"Local {task_type} model '{model_id}' is not downloaded yet. "
            f"Open Settings -> Model Router -> Local Model Manager to download it "
            f"(Atlas never downloads models automatically)."
        )
    return resolve_local_model_source(model_id)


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


def get_system_profile() -> Dict[str, Any]:
    """Detect host RAM, free disk, CPU cores, and accelerator to guide local model selection."""
    total_ram_gb = 8.0
    avail_ram_gb = 4.0
    free_disk_gb = 20.0
    cpu_cores = os.cpu_count() or 4

    try:
        import psutil
        vm = psutil.virtual_memory()
        total_ram_gb = round(vm.total / (1024 ** 3), 1)
        avail_ram_gb = round(vm.available / (1024 ** 3), 1)
        du = psutil.disk_usage(str(models_root_dir()))
        free_disk_gb = round(du.free / (1024 ** 3), 1)
    except Exception:
        try:
            du = shutil.disk_usage(str(models_root_dir()))
            free_disk_gb = round(du.free / (1024 ** 3), 1)
        except Exception:
            pass

    sys_name = platform.system()
    machine = platform.machine().lower()
    if sys_name == "Darwin" and machine in ("arm64", "aarch64"):
        accelerator = "Apple Silicon (MPS)"
    elif shutil.which("nvidia-smi"):
        accelerator = "NVIDIA GPU (CUDA)"
    else:
        accelerator = f"CPU ({machine or 'x86_64'})"

    # Always suggest balanced_multilingual as the default stack for >=8 GB RAM;
    # fall back to compact_multilingual on very tight <8 GB systems.
    recommended_preset = "compact_multilingual" if total_ram_gb < 7.5 else "balanced_multilingual"

    return {
        "totalRamGb": total_ram_gb,
        "availableRamGb": avail_ram_gb,
        "freeDiskGb": free_disk_gb,
        "cpuCores": cpu_cores,
        "accelerator": accelerator,
        "platformLabel": f"{sys_name} {machine}",
        "recommendedPresetId": recommended_preset,
        "defaultPresetId": "balanced_multilingual",
    }


def list_local_model_presets(
    models: List[Dict[str, Any]],
    system_profile: Dict[str, Any],
    active_embedding_provider: str = "",
    active_embedding_model: str = "",
    active_reranker_provider: str = "",
    active_reranker_model: str = "",
) -> List[Dict[str, Any]]:
    """Enrich system-tier presets with live download & active status plus hardware fit."""
    by_id = {m["id"]: m for m in models}
    total_ram = float(system_profile.get("totalRamGb", 8.0))
    out: List[Dict[str, Any]] = []
    for p in LOCAL_MODEL_PRESETS:
        emb = by_id.get(p["embeddingModel"])
        rr = by_id.get(p["rerankerModel"])
        emb_status = emb["status"] if emb else "not_downloaded"
        rr_status = rr["status"] if rr else "not_downloaded"
        is_active_pair = (
            active_embedding_provider == "local"
            and active_embedding_model == p["embeddingModel"]
            and active_reranker_provider == "local"
            and active_reranker_model == p["rerankerModel"]
        )
        out.append(
            {
                **p,
                "embeddingStatus": emb_status,
                "rerankerStatus": rr_status,
                "bothDownloaded": emb_status == "downloaded" and rr_status == "downloaded",
                "anyDownloading": emb_status == "downloading" or rr_status == "downloading",
                "isActivePair": is_active_pair,
                "fitsSystem": total_ram >= float(p.get("minRamGb", 4)) - 0.5,
                "isRecommendedForSystem": p["id"] == system_profile.get("recommendedPresetId"),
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
                if has_safetensors and (fn.endswith("pytorch_model.bin") or fn.startswith("onnx/") or fn.endswith(".onnx")):
                    continue
                files_to_fetch.append(s)

            total_bytes = sum(int(getattr(s, "size", 0) or 0) for s in files_to_fetch) or len(files_to_fetch)
            total_mb = round(total_bytes / (1024 * 1024), 1)
            stop_monitor = threading.Event()
            current_file_label = [""]

            def _progress_monitor():
                """Sample actual bytes written inside target_dir (including .incomplete) for smooth live progress."""
                while not stop_monitor.wait(0.6):
                    if total_bytes <= 1024:
                        continue
                    cur_bytes = _dir_size_bytes(target_dir)
                    cur_mb = round(cur_bytes / (1024 * 1024), 1)
                    pct = min(98.0, max(5.0, (cur_bytes / total_bytes) * 93.0 + 5.0))
                    fn_lbl = current_file_label[0] or "weights"
                    msg = f"Downloading {fn_lbl} · {cur_mb} / {total_mb} MB"
                    with _lock:
                        if clean_id in _download_states and _download_states[clean_id].get("status") == "downloading":
                            _download_states[clean_id].update({"progress": round(pct, 1), "message": msg})
                    telemetry.update_job(job["id"], progress=round(pct, 1), processed_items=int(pct), message=msg)

            mon_thread = threading.Thread(target=_progress_monitor, daemon=True)
            mon_thread.start()

            try:
                for idx, s in enumerate(files_to_fetch, 1):
                    fn = s.rfilename
                    current_file_label[0] = f"{fn} ({idx}/{len(files_to_fetch)})"
                    cur_bytes = _dir_size_bytes(target_dir)
                    cur_mb = round(cur_bytes / (1024 * 1024), 1)
                    pct = min(98.0, max(6.0, (cur_bytes / max(total_bytes, 1)) * 93.0 + 5.0))
                    msg = f"Downloading {fn} ({idx}/{len(files_to_fetch)}) · {cur_mb} / {total_mb} MB"
                    with _lock:
                        _download_states[clean_id].update({"progress": round(pct, 1), "message": msg})
                    telemetry.update_job(job["id"], progress=round(pct, 1), processed_items=int(pct), message=msg)

                    hf_hub_download(
                        repo_id=repo_id,
                        filename=fn,
                        local_dir=str(target_dir),
                    )
            finally:
                stop_monitor.set()
                mon_thread.join(timeout=1.0)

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


def delete_all_local_models() -> Dict[str, Any]:
    """Delete all downloaded Atlas catalog + BYOM local models to reclaim disk space."""
    models = list_local_models()
    deleted_ids: List[str] = []
    total_freed = 0.0
    for m in models:
        if m["status"] == "downloaded":
            res = delete_local_model(m["id"])
            if res.get("deleted"):
                deleted_ids.append(m["id"])
                total_freed += float(res.get("freedMb", 0.0))
    return {
        "success": True,
        "deletedCount": len(deleted_ids),
        "deletedIds": deleted_ids,
        "freedMb": round(total_freed, 1),
    }
