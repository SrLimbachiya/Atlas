"""FastAPI application for ATLAS — 2-Tier RBAC, Multi-Provider Model Routing & Admin Command Center."""
import asyncio
import base64
import json
import logging
import os
import shutil
import threading
import time
import uuid
from contextlib import asynccontextmanager
from contextvars import ContextVar
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple, Union

from fastapi import BackgroundTasks, Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

import auth
import conversations as conv_store
import documents_meta
import governance
import telemetry
from config import persist_env_updates, settings
from rag import local_models, model_router, workspace_context
from rag.embeddings import clear_embedding_cache, get_cache_stats
from rag.generation import GenerationProvider, test_openai_connection
from rag.ingestion import ingest_files
from rag.ingestion_enhanced import ingest_files_enhanced, ingest_folder_enhanced
from rag.space_manager import (
    delete_space_storage,
    get_kg_stats_across_spaces,
    get_space_pipeline,
    list_documents_across_spaces,
    reset_all_space_pipelines,
)
from rag.vector_store import get_vector_store

logging.basicConfig(
    level=logging.INFO if settings.DEBUG else logging.WARNING,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)


class APIModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, protected_namespaces=())


# ─── Auth, 2-Tier RBAC & Conflict Schemas ────────────────────────────────
class AuthSetupRequest(APIModel):
    username: str
    password: str
    display_name: Optional[str] = None
    email: Optional[str] = None


class AuthLoginRequest(APIModel):
    username: str
    password: str


class CreateUserRequest(APIModel):
    username: str
    password: str
    display_name: Optional[str] = None
    email: Optional[str] = None
    roles: List[str] = ["employee"]


class UpdateUserRolesRequest(APIModel):
    roles: List[str]


class RoleUpsertRequest(APIModel):
    name: str
    description: str = ""
    role_type: str = "consumer"
    system_permissions: List[str] = []
    space_permissions: Dict[str, Dict[str, bool]] = {}


class RoleConflictRequest(APIModel):
    role_a_id: str
    role_b_id: str
    reason: str = ""


class CreateSpaceRequest(APIModel):
    name: str
    description: str = ""


class CreateApiKeyRequest(APIModel):
    name: str
    user_id: Optional[str] = None


class ModelRoutingUpdateRequest(APIModel):
    tasks: Optional[Dict[str, Dict[str, Any]]] = None
    smart_retrieval: Optional[Dict[str, Any]] = None


class ModelTestRequest(APIModel):
    task_type: str


class FetchProviderModelsRequest(APIModel):
    provider: str
    task_type: str = "chat"
    api_key: Optional[str] = None
    base_url: Optional[str] = None


class LocalModelDownloadRequest(APIModel):
    model_id: str
    task_type: str = "embedding"


class LocalModelDeleteRequest(APIModel):
    model_id: str


class ReingestJobRequest(APIModel):
    space_id: str = "all"
    clear_cache: bool = True


class RerankTestRequest(APIModel):
    query: str
    space_id: str = "all"
    top_k: Optional[int] = None
    rerank_top_k: Optional[int] = None


class GovernanceUpdateRequest(APIModel):
    enable_prompt_injection_guard: Optional[bool] = None
    enable_strict_grounding: Optional[bool] = None
    strict_grounding_min_score: Optional[float] = None
    fallback_message: Optional[str] = None
    enable_pii_redaction: Optional[bool] = None
    active_preset: Optional[str] = None
    system_prompt: Optional[str] = None


class FeedbackCreateRequest(APIModel):
    rating: str
    conversation_id: str = ""
    message_id: str = ""
    query: str = ""
    answer_preview: str = ""
    reason: str = ""
    comment: str = ""
    mode: str = ""
    model: str = ""
    space_id: str = "all"


class UpdateDocumentTagsRequest(APIModel):
    tags: List[str] = []


# ─── Conversation Schemas ────────────────────────────────────────────────
class CreateConversationRequest(APIModel):
    title: str = "New Conversation"
    space_id: str = "all"
    mode: str = "mix"


class UpdateConversationRequest(APIModel):
    title: Optional[str] = None
    space_id: Optional[str] = None
    mode: Optional[str] = None


class AppendMessageRequest(APIModel):
    role: str
    content: str
    citations: Optional[List[dict]] = None
    multimodal_context: Optional[List[dict]] = None
    vision_input_images: Optional[List[dict]] = None
    metadata: Optional[dict] = None
    error: Optional[str] = None


# ─── Core RAG Schemas ────────────────────────────────────────────────────
class HealthResponse(APIModel):
    status: str
    version: str = "1.3.0"
    components: Dict[str, str]


class ChatRequest(APIModel):
    query: str
    mode: str = "mix"
    space_id: str = "all"
    conversation_id: Optional[str] = None
    top_k: Optional[int] = None
    rerank: Optional[bool] = None
    stream: Optional[bool] = None
    temperature: Optional[float] = None
    max_tokens: Optional[int] = None
    model: Optional[str] = None
    system_prompt: Optional[str] = None
    vlm_enhanced: Optional[bool] = False
    document_ids: Optional[List[str]] = None
    tags: Optional[List[str]] = None


class ChatResponse(APIModel):
    content: str
    citations: List[dict]
    metadata: dict


class ConfigResponse(APIModel):
    embedding_model: str
    generation_model: str
    reranker_model: str
    top_k: int
    rerank_top_k: int
    similarity_threshold: float
    temperature: float
    max_tokens: int
    stream_enabled: bool
    openai_api_key_configured: bool
    parser_type: str
    parse_method: str
    enable_image_processing: bool
    enable_table_processing: bool
    enable_equation_processing: bool
    enable_audio_processing: bool
    enable_video_processing: bool
    merge_continued_tables: bool
    enable_knowledge_graph: bool
    context_window: int
    max_context_tokens: int
    supported_file_extensions: List[str]


class ConfigUpdate(APIModel):
    embedding_model: Optional[str] = None
    generation_model: Optional[str] = None
    reranker_model: Optional[str] = None
    top_k: Optional[int] = None
    rerank_top_k: Optional[int] = None
    similarity_threshold: Optional[float] = None
    temperature: Optional[float] = None
    max_tokens: Optional[int] = None
    stream_enabled: Optional[bool] = None
    openai_api_key: Optional[str] = None
    parser_type: Optional[str] = None
    parse_method: Optional[str] = None
    enable_image_processing: Optional[bool] = None
    enable_table_processing: Optional[bool] = None
    enable_equation_processing: Optional[bool] = None
    enable_audio_processing: Optional[bool] = None
    enable_video_processing: Optional[bool] = None
    merge_continued_tables: Optional[bool] = None
    enable_knowledge_graph: Optional[bool] = None
    context_window: Optional[int] = None
    max_context_tokens: Optional[int] = None


class StatsResponse(APIModel):
    total_documents: int
    total_chunks: int
    total_entities: int
    total_relationships: int
    total_size_bytes: int
    embedding_cache_size: int
    vector_store_size_mb: float
    lightrag_storage_size_mb: float
    vector_store_status: str
    embedding_service_status: str
    generation_service_status: str
    atlas_pipeline_status: str


class DocumentResponse(APIModel):
    id: str
    name: str
    type: str
    size: int
    chunks: int
    created_at: str
    sample_content: str
    status: str = "processed"
    engine: str = "atlas"
    space_id: str = "general"
    multimodal_items: int = 0
    error_msg: Optional[str] = None
    tags: List[str] = []
    has_original_file: bool = False
    mime_type: str = ""
    summary: str = ""
    key_points: List[str] = []
    suggested_questions: List[str] = []
    summarized_at: Optional[str] = None


class IngestResponse(APIModel):
    files_processed: int = 0
    chunks_created: int = 0
    errors: List[str] = []
    job_id: Optional[str] = None
    status: str = "completed"
    queued: bool = False


class EnhancedIngestRequest(APIModel):
    file_paths: Optional[List[str]] = None
    folder_path: Optional[str] = None
    space_id: str = "general"
    doc_type: str = "reference"
    chunk_size: Optional[int] = None
    chunk_overlap: Optional[int] = None
    embedding_provider: str = "openai"
    use_atlas: bool = True
    extract_knowledge_graph: bool = True
    force_multimodal_reprocess: bool = False
    recursive: bool = True
    file_extensions: Optional[List[str]] = None
    run_in_background: bool = True


class EnhancedIngestResponse(APIModel):
    files_processed: int = 0
    chunks_created: int = 0
    multimodal_items_processed: int = 0
    knowledge_graph_entities: int = 0
    errors: List[str] = []
    processing_time: float = 0.0
    documents: List[dict] = []
    job_id: Optional[str] = None
    status: str = "completed"
    queued: bool = False


class TestConnectionRequest(APIModel):
    api_key: str


class TestConnectionResponse(APIModel):
    success: bool
    model: Optional[str] = None
    response: Optional[str] = None
    error: Optional[str] = None


class QueryWithContextResponse(APIModel):
    response: str
    citations: List[dict] = []
    multimodal_context: List[dict] = []
    vision_input_images: List[dict] = []
    metadata: Dict[str, Any] = {}


class ProcessPreprocessedRequest(APIModel):
    output_dir: str
    space_id: str = "general"
    file_path: Optional[str] = None
    file_stem: Optional[str] = None
    parse_method: str = "auto"
    force_multimodal_reprocess: bool = False


# ─── Multi-Provider Routed Callbacks for Atlas Knowledge Graph ───────────
def _has_openai_key() -> bool:
    key = (settings.OPENAI_API_KEY or "").strip()
    return bool(key) and key != "sk-your-key-here"


_request_model_override: ContextVar[Optional[str]] = ContextVar("request_model_override", default=None)


async def _get_llm_model_func(
    prompt: str,
    system_prompt: Optional[str] = None,
    history_messages: Optional[List[Dict[str, str]]] = None,
    **kwargs,
) -> str:
    """Routes LightRAG KG extraction & query calls through Retrieval (or per-message Chat override)."""
    messages = []
    if system_prompt:
        messages.append({"role": "system", "content": system_prompt})
    if history_messages:
        messages.extend(history_messages)
    messages.append({"role": "user", "content": prompt})
    override = _request_model_override.get()
    if override:
        res = await model_router.call_llm_task("chat", messages, model_override=override)
    else:
        res = await model_router.call_llm_task("retrieval", messages)
    return res["content"]


def _create_embedding_func():
    from lightrag.utils import EmbeddingFunc
    import numpy as np

    cfg = model_router.get_task_config_raw("embedding")

    async def embedding_func(texts: Union[str, List[str]]) -> np.ndarray:
        if isinstance(texts, str):
            texts = [texts]
        vecs = await asyncio.to_thread(model_router.embed_texts_task_sync, texts)
        return np.array(vecs, dtype=np.float32)

    dim = cfg.get("dimensions") or (384 if cfg["provider"] == "local" else 1536)
    return EmbeddingFunc(
        embedding_dim=dim,
        func=embedding_func,
        max_token_size=8192,
        model_name=cfg["model"],
    )


async def _get_vision_model_func(
    prompt: str,
    system_prompt: Optional[str] = None,
    history_messages: Optional[List[Dict[str, str]]] = None,
    image_data: Optional[str] = None,
    messages: Optional[List[Dict[str, Any]]] = None,
    images: Optional[List[Union[str, bytes]]] = None,
    **kwargs,
) -> str:
    """Routes VLM calls through the dedicated Vision model."""
    if messages:
        res = await model_router.call_llm_task("vision", messages)
        return res["content"]

    chat_messages: List[Dict[str, Any]] = []
    if system_prompt:
        chat_messages.append({"role": "system", "content": system_prompt})
    if history_messages:
        chat_messages.extend(history_messages)

    content_parts: List[Dict[str, Any]] = [{"type": "text", "text": prompt}]
    if image_data:
        url = image_data if image_data.startswith(("http://", "https://", "data:")) else f"data:image/jpeg;base64,{image_data}"
        content_parts.append({"type": "image_url", "image_url": {"url": url}})
    for img in images or []:
        if isinstance(img, str):
            if img.startswith(("http://", "https://", "data:")):
                content_parts.append({"type": "image_url", "image_url": {"url": img}})
            elif os.path.exists(img):
                b64 = base64.b64encode(Path(img).read_bytes()).decode()
                content_parts.append({"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}})
        elif isinstance(img, bytes):
            b64 = base64.b64encode(img).decode()
            content_parts.append({"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}})

    chat_messages.append({"role": "user", "content": content_parts})
    res = await model_router.call_llm_task("vision", chat_messages)
    return res["content"]


def _base_atlas_config() -> Dict[str, Any]:
    return {
        "parser": settings.PARSER_TYPE,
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


def _pipeline_for_space(space_id: str):
    return get_space_pipeline(
        space_id=space_id,
        base_config=_base_atlas_config(),
        llm_model_func=_get_llm_model_func,
        embedding_func=_create_embedding_func(),
        vision_model_func=_get_vision_model_func,
    )


def _resolve_readable_spaces(user: Dict[str, Any], requested_space: str) -> List[str]:
    allowed = auth.get_allowed_space_ids(user, "read")
    if not requested_space or requested_space == "all":
        return allowed
    auth.assert_space_access(user, requested_space, "read")
    return [requested_space]


def _safe_upload_filename(filename: Optional[str]) -> str:
    base = Path(filename or "upload.bin").name
    return base or f"upload_{uuid.uuid4().hex[:8]}.bin"


def _rewrite_vision_images(images: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    spaces_root = (settings.data_path / "spaces").resolve()
    rewritten = []
    for img in images or []:
        item = dict(img)
        raw_path = item.get("path") or ""
        if raw_path and not raw_path.startswith(("http://", "https://", "data:", "/api/media/")):
            try:
                p = Path(raw_path).resolve()
                rel = p.relative_to(spaces_root)
                item["path"] = f"/api/media/{rel.as_posix()}"
            except Exception:
                pass
        rewritten.append(item)
    return rewritten


# ─── App Lifespan ────────────────────────────────────────────────────────
@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting ATLAS API server...")
    settings.data_path.mkdir(parents=True, exist_ok=True)
    settings.upload_path.mkdir(parents=True, exist_ok=True)
    settings.chroma_path.mkdir(parents=True, exist_ok=True)
    auth.init_auth_db()
    telemetry.init_telemetry_db()
    recovered = telemetry.recover_interrupted_jobs()
    if recovered:
        logger.info(f"Marked {recovered} stale running job(s) from prior session as interrupted")
    model_router.init_model_router_db()
    governance.init_governance_db()
    documents_meta.init_documents_meta_db()
    yield
    logger.info("Shutting down ATLAS API server...")


app = FastAPI(
    title="Atlas API",
    description="Atlas — Local-First 2-Tier RBAC Multimodal AI Knowledge Base & Multi-Provider Model Router",
    version="1.3.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# ─── Auth Routes ─────────────────────────────────────────────────────────
@app.get("/api/auth/status")
async def auth_status():
    return {"needsSetup": not auth.has_any_users(), "superAdminRole": auth.SUPER_ADMIN_ROLE}


@app.post("/api/auth/setup")
async def auth_setup(req: AuthSetupRequest, request: Request):
    if auth.has_any_users():
        raise HTTPException(status_code=403, detail="Admin setup is already complete. Please sign in.")
    try:
        user = auth.create_user(
            username=req.username,
            password=req.password,
            display_name=req.display_name or req.username,
            email=req.email,
            role_names=[auth.SUPER_ADMIN_ROLE],
            allow_admin_creation=True,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    sid = auth.record_session(
        user["id"],
        ip_address=request.client.host if request.client else "",
        user_agent=request.headers.get("User-Agent", ""),
    )
    token = auth.create_access_token(user["id"], user["username"], session_id=sid)
    return {"accessToken": token, "user": user}


@app.post("/api/auth/login")
async def auth_login(req: AuthLoginRequest, request: Request):
    user = auth.authenticate_user(req.username, req.password)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid username or password")
    sid = auth.record_session(
        user["id"],
        ip_address=request.client.host if request.client else "",
        user_agent=request.headers.get("User-Agent", ""),
    )
    token = auth.create_access_token(user["id"], user["username"], session_id=sid)
    return {"accessToken": token, "user": user}


@app.post("/api/auth/logout")
async def auth_logout(user: Dict[str, Any] = Depends(auth.get_current_user)):
    sid = user.get("sessionId")
    if sid:
        auth.revoke_session(sid)
    return {"success": True}


@app.get("/api/auth/me")
async def auth_me(user: Dict[str, Any] = Depends(auth.get_current_user)):
    return user


# ─── Admin Command Center Overview, Sessions, Jobs & Model Router ────────
def _build_actionable_insights(
    health: Dict[str, Any],
    obs: Dict[str, Any],
    ret: Dict[str, Any],
    fb: Dict[str, Any],
    cache_stats: Dict[str, Any],
    total_docs: int,
) -> List[Dict[str, str]]:
    """Generate practical, actionable recommendations from live telemetry."""
    insights: List[Dict[str, str]] = []

    if health.get("overall") != "healthy":
        bad = [k.replace("_", " ") for k, v in (health.get("components") or {}).items() if v not in ("healthy", "configured")]
        if bad:
            insights.append(
                {
                    "severity": "warning",
                    "title": f"Component attention needed: {', '.join(bad)}",
                    "description": "Configure an API key or switch to a local Ollama/SentenceTransformers model in Model Router.",
                    "actionLabel": "Configure Models",
                    "actionRoute": "/settings",
                }
            )

    if total_docs == 0:
        insights.append(
            {
                "severity": "info",
                "title": "Knowledge base is empty",
                "description": "Upload documents into your Knowledge Spaces to activate hybrid retrieval, Knowledge Graph, and citations.",
                "actionLabel": "Upload Documents",
                "actionRoute": "/documents",
            }
        )

    if ret["zeroResultQueries"] + ret["fallbackQueries"] > 0 and ret["missRate"] >= 15.0:
        insights.append(
            {
                "severity": "warning",
                "title": f"{ret['missRate']}% of queries had missing or low-confidence context",
                "description": "Review the Knowledge Gaps queue below to upload missing documents or tune Min Confidence in Smart Retrieval.",
                "actionLabel": "Tune Retrieval",
                "actionRoute": "/settings",
            }
        )

    if obs["latency"]["p95Ms"] >= 4500:
        insights.append(
            {
                "severity": "warning",
                "title": f"High tail latency (p95: {obs['latency']['p95Ms']} ms)",
                "description": "Consider switching to a faster chat model (e.g., gpt-4o-mini / gemini-2.5-flash) or lowering Top-K candidates.",
                "actionLabel": "Optimize Models",
                "actionRoute": "/settings",
            }
        )

    if obs["cost"]["contextInflationRatio"] >= 8.0 and obs["cost"]["promptTokens"] > 2000:
        insights.append(
            {
                "severity": "info",
                "title": f"High context inflation ({obs['cost']['contextInflationRatio']}x input-to-output tokens)",
                "description": "Retrieved chunks dominate prompt tokens. Lowering Rerank Top-K or Max Chunks/Doc can cut API spend.",
                "actionLabel": "Adjust Top-K",
                "actionRoute": "/settings",
            }
        )

    if ret["guardrailBlocks"] > 0:
        insights.append(
            {
                "severity": "warning",
                "title": f"{ret['guardrailBlocks']} prompt-injection / policy block(s) recorded",
                "description": "Inspect blocked attempts and user roles in the immutable Audit Log.",
                "actionLabel": "Open Audit Log",
                "actionRoute": "/admin",
            }
        )

    if fb["total"] >= 3 and fb["satisfactionRate"] < 75.0:
        insights.append(
            {
                "severity": "warning",
                "title": f"Answer satisfaction dipped to {fb['satisfactionRate']}%",
                "description": "Check recent thumbs-down feedback below to identify outdated sources or prompt drift.",
                "actionLabel": "Tune Prompts",
                "actionRoute": "/settings",
            }
        )

    if not insights:
        hit_note = f" Embedding cache hit rate is {cache_stats.get('hitRate', 0.0)}%." if cache_stats.get("hits", 0) > 0 else ""
        insights.append(
            {
                "severity": "healthy",
                "title": "All systems operating cleanly",
                "description": f"No latency spikes, security blocks, or unanswered knowledge gaps detected in this window.{hit_note}",
                "actionLabel": "Inspect Reranker",
                "actionRoute": "/settings",
            }
        )

    return insights[:4]


# ─── User-Visible Active Background Jobs (Top-Right Progress Chip) ───────
@app.get("/api/jobs/active")
async def get_active_background_jobs(user: Dict[str, Any] = Depends(auth.get_current_user)):
    """Return active & recent background jobs (parsing, indexing, embedding, re-ingesting, model downloads)."""
    all_jobs = telemetry.list_jobs(limit=16)
    if user.get("isSuperAdmin"):
        visible = all_jobs
    else:
        uname = user.get("username", "")
        visible = [j for j in all_jobs if j.get("initiatedBy") == uname]
    running_count = sum(1 for j in visible if j.get("status") == "running")
    return {
        "runningCount": running_count,
        "jobs": visible[:12],
    }


@app.delete("/api/jobs/finished")
async def clear_finished_background_jobs(user: Dict[str, Any] = Depends(auth.get_current_user)):
    """Clear all completed/failed background jobs visible to the current user (running jobs are kept)."""
    cleared = telemetry.clear_finished_jobs(
        username=user.get("username", ""),
        is_super_admin=bool(user.get("isSuperAdmin")),
    )
    return {"cleared": cleared}


@app.delete("/api/jobs/{job_id}")
async def delete_background_job(job_id: str, user: Dict[str, Any] = Depends(auth.get_current_user)):
    """Dismiss a single completed/failed background job."""
    deleted = telemetry.delete_job(
        job_id,
        username=user.get("username", ""),
        is_super_admin=bool(user.get("isSuperAdmin")),
    )
    if not deleted:
        raise HTTPException(status_code=404, detail="Finished job not found (or job is still running)")
    return {"deleted": True, "id": job_id}


@app.get("/api/admin/overview")
async def admin_overview(
    window: str = "7d",
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_system_permission(user, "manage_settings")

    all_spaces = auth.list_all_spaces()
    space_ids = [s["id"] for s in all_spaces]
    vs = get_vector_store()
    chroma_docs = vs.get_all_documents(allowed_space_ids=None)
    kg_stats = get_kg_stats_across_spaces(
        space_ids, _base_atlas_config(), _get_llm_model_func, _create_embedding_func(), _get_vision_model_func
    )
    cache_stats = get_cache_stats()

    chroma_path = settings.chroma_path
    vs_size_mb = (
        round(sum(f.stat().st_size for f in chroma_path.rglob("*") if f.is_file()) / (1024 * 1024), 2)
        if chroma_path.exists()
        else 0.0
    )

    # Per-space storage & document breakdown
    space_breakdown = []
    for sp in all_spaces:
        sid = sp["id"]
        p_stats = _pipeline_for_space(sid).get_kg_stats()
        v_docs = [d for d in chroma_docs if d.get("space_id", "general") == sid]
        space_breakdown.append(
            {
                "id": sid,
                "name": sp["name"],
                "documents": p_stats["total_documents"] + len(v_docs),
                "chunks": p_stats["total_chunks"] + sum(d["chunks"] for d in v_docs),
                "entities": p_stats["total_entities"],
                "relationships": p_stats["total_relationships"],
                "storageMb": p_stats["storage_size_mb"],
            }
        )

    routing = model_router.get_model_routing_public()
    health = check_health()
    observability = telemetry.get_observability_metrics(window=window)
    retrieval_health = governance.get_retrieval_health_metrics(window=window)
    feedback_summary = governance.get_feedback_summary(limit=15)
    total_docs = kg_stats["total_documents"] + len(chroma_docs)

    return {
        "window": window,
        "server": telemetry.get_server_resources(),
        "health": health,
        "storage": {
            "totalDocuments": total_docs,
            "totalChunks": kg_stats["total_chunks"] + sum(d["chunks"] for d in chroma_docs),
            "totalEntities": kg_stats["total_entities"],
            "totalRelationships": kg_stats["total_relationships"],
            "totalSizeBytes": kg_stats["total_size_bytes"] + sum(d["size"] for d in chroma_docs),
            "vectorStoreSizeMb": vs_size_mb,
            "lightragStorageSizeMb": kg_stats["storage_size_mb"],
            "embeddingCacheSize": cache_stats["size"],
            "embeddingCacheHits": cache_stats.get("hits", 0),
            "embeddingCacheMisses": cache_stats.get("misses", 0),
            "embeddingCacheHitRate": cache_stats.get("hitRate", 0.0),
            "spaces": space_breakdown,
        },
        "activeSessions": auth.list_active_sessions(),
        "jobs": telemetry.list_jobs(20),
        "usageTotals": telemetry.get_usage_totals(window=window),
        "usageByModel": telemetry.get_usage_by_model(window=window),
        "usageByUser": telemetry.get_usage_by_user(window=window),
        "observability": observability,
        "retrievalHealth": retrieval_health,
        "insights": _build_actionable_insights(health, observability, retrieval_health, feedback_summary, cache_stats, total_docs),
        "activeModels": routing["tasks"],
        "smartRetrieval": routing["smartRetrieval"],
        "feedbackSummary": feedback_summary,
    }


@app.get("/api/admin/sessions")
async def admin_list_sessions(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_users")
    return auth.list_active_sessions()


# ─── Enterprise Governance, Guardrails, Audit Log & Feedback Routes ──────
@app.get("/api/admin/governance")
async def admin_get_governance(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_settings")
    return governance.get_governance_settings()


@app.put("/api/admin/governance")
async def admin_update_governance(
    req: GovernanceUpdateRequest,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_system_permission(user, "manage_settings")
    updated = governance.update_governance_settings(req.model_dump(by_alias=True, exclude_none=True))
    governance.record_audit_event(
        user_id=user["id"],
        username=user["username"],
        roles=user.get("roles"),
        action="governance_update",
        status="allowed",
        details=f"preset={updated['activePreset']}, injGuard={updated['enablePromptInjectionGuard']}, strictGround={updated['enableStrictGrounding']}, pii={updated['enablePiiRedaction']}",
    )
    return updated


@app.get("/api/admin/audit-logs")
async def admin_list_audit_logs(
    search: str = "",
    status: str = "all",
    action: str = "all",
    limit: int = 120,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_system_permission(user, "manage_settings")
    return governance.list_audit_logs(search=search, status=status, action=action, limit=limit)


@app.get("/api/admin/audit-logs/export")
async def admin_export_audit_logs(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_settings")
    csv_text = governance.export_audit_logs_csv(limit=500)
    return Response(
        content=csv_text,
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="atlas-audit-log.csv"'},
    )


@app.post("/api/feedback")
async def submit_feedback(
    req: FeedbackCreateRequest,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    try:
        return governance.record_feedback(
            user_id=user["id"],
            username=user["username"],
            rating=req.rating,
            conversation_id=req.conversation_id,
            message_id=req.message_id,
            query=req.query,
            answer_preview=req.answer_preview,
            reason=req.reason,
            comment=req.comment,
            mode=req.mode,
            model=req.model,
            space_id=req.space_id,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/api/admin/feedback")
async def admin_get_feedback(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_settings")
    return governance.get_feedback_summary(limit=40)


@app.delete("/api/admin/sessions/{session_id}")
async def admin_revoke_session(session_id: str, user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_users")
    if not auth.revoke_session(session_id):
        raise HTTPException(status_code=404, detail="Session not found")
    return {"success": True}


@app.get("/api/admin/models")
async def admin_get_models(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_settings")
    return model_router.get_model_routing_public()


@app.put("/api/admin/models")
async def admin_update_models(
    req: ModelRoutingUpdateRequest,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_system_permission(user, "manage_settings")
    updated = model_router.update_model_routing(tasks=req.tasks, smart_retrieval=req.smart_retrieval)
    if req.tasks and any(k in req.tasks for k in ("embedding", "retrieval", "vision")):
        reset_all_space_pipelines()
    return updated


@app.post("/api/admin/models/test")
async def admin_test_model(
    req: ModelTestRequest,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_system_permission(user, "manage_settings")
    return await model_router.test_task_connection(req.task_type)


@app.post("/api/admin/models/fetch")
async def admin_fetch_provider_models(
    req: FetchProviderModelsRequest,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_system_permission(user, "manage_settings")
    return await model_router.fetch_provider_models(
        provider=req.provider,
        task_type=req.task_type,
        api_key=req.api_key,
        base_url=req.base_url,
    )


# ─── Local Model Manager (Download / Delete / Live Status) ───────────────
@app.get("/api/admin/local-models")
async def admin_list_local_models(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_settings")
    emb = model_router.get_task_config_raw("embedding")
    rr = model_router.get_task_config_raw("reranker")
    models = local_models.list_local_models(
        active_embedding_provider=emb["provider"],
        active_embedding_model=emb["model"],
        active_reranker_provider=rr["provider"],
        active_reranker_model=rr["model"],
    )
    sys_profile = local_models.get_system_profile()
    presets = local_models.list_local_model_presets(
        models,
        sys_profile,
        active_embedding_provider=emb["provider"],
        active_embedding_model=emb["model"],
        active_reranker_provider=rr["provider"],
        active_reranker_model=rr["model"],
    )
    return {
        "modelsDir": str(local_models.models_root_dir()),
        "systemProfile": sys_profile,
        "defaultPair": {
            "embedding": local_models.DEFAULT_LOCAL_EMBEDDING_MODEL,
            "embeddingDimensions": local_models.DEFAULT_LOCAL_EMBEDDING_DIMENSIONS,
            "reranker": local_models.DEFAULT_LOCAL_RERANKER_MODEL,
        },
        "presets": presets,
        "models": models,
    }


@app.post("/api/admin/local-models/download")
async def admin_download_local_model(
    req: LocalModelDownloadRequest,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_system_permission(user, "manage_settings")
    try:
        state = local_models.start_model_download(
            req.model_id,
            task_type=req.task_type,
            username=user["username"],
        )
        governance.record_audit_event(
            user_id=user["id"],
            username=user["username"],
            roles=user.get("roles"),
            action="local_model_download",
            status="allowed",
            details=f"Started download of {req.task_type} model {req.model_id}",
        )
        return state
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.delete("/api/admin/local-models")
async def admin_delete_local_model(
    req: LocalModelDeleteRequest,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_system_permission(user, "manage_settings")
    try:
        res = local_models.delete_local_model(req.model_id)
        governance.record_audit_event(
            user_id=user["id"],
            username=user["username"],
            roles=user.get("roles"),
            action="local_model_delete",
            status="allowed",
            details=f"Deleted local model {req.model_id} (freed {res['freedMb']} MB)",
        )
        return res
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.delete("/api/admin/local-models/all")
async def admin_delete_all_local_models(
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_system_permission(user, "manage_settings")
    res = local_models.delete_all_local_models()
    governance.record_audit_event(
        user_id=user["id"],
        username=user["username"],
        roles=user.get("roles"),
        action="local_model_delete_all",
        status="allowed",
        details=f"Deleted {res['deletedCount']} local model(s) (freed {res['freedMb']} MB)",
    )
    return res


@app.post("/api/admin/rerank/test")
async def admin_rerank_sandbox(
    req: RerankTestRequest,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    """Live Manual Re-Rank & Inspector: runs Hybrid Retrieval + Multi-Stage Reranking with full per-stage telemetry."""
    auth.assert_system_permission(user, "manage_settings")
    t_total_start = time.time()
    allowed_spaces = _resolve_readable_spaces(user, req.space_id)
    if not allowed_spaces:
        return {"before": [], "after": [], "stages": [], "totalLatencyMs": 0, "diagnostics": {"message": "No readable spaces"}}

    smart = model_router.get_smart_retrieval_config()
    emb_cfg = model_router.get_task_config_raw("embedding")
    top_k = req.top_k or smart["topK"]
    rerank_top_k = req.rerank_top_k or smart["rerankTopK"]
    stages: List[Dict[str, Any]] = []

    # Stage 1: Query Preparation (Rewrite / HyDE)
    t1 = time.time()
    search_query = await model_router.enhance_query_for_retrieval(
        req.query, user_id=user["id"], username=user["username"], space_id=req.space_id
    )
    t1_ms = int((time.time() - t1) * 1000)
    rewrite_active = bool(smart.get("enableQueryRewrite") or smart.get("enableHyde"))
    stages.append(
        {
            "id": "query_prep",
            "title": "Query Preparation",
            "status": "completed" if rewrite_active else "skipped",
            "latencyMs": t1_ms,
            "summary": (
                f"Expanded via {'HyDE + ' if smart.get('enableHyde') else ''}{'Query Rewrite' if smart.get('enableQueryRewrite') else ''}".strip(" +")
                if rewrite_active and search_query != req.query
                else "Used original query directly (Rewrite/HyDE off)" if not rewrite_active else "Kept query unchanged"
            ),
        }
    )

    # Stage 2: Query Embedding
    t2 = time.time()
    query_embedding = (
        await asyncio.to_thread(
            model_router.embed_texts_task_sync,
            [search_query],
            input_type="query",
            user_id=user["id"],
            username=user["username"],
            space_id=req.space_id,
        )
    )[0]
    t2_ms = int((time.time() - t2) * 1000)
    stages.append(
        {
            "id": "embedding",
            "title": "Query Vectorization",
            "status": "completed",
            "latencyMs": t2_ms,
            "summary": f"{emb_cfg.get('provider')}/{emb_cfg.get('model')} → {len(query_embedding)}d normalized vector",
        }
    )

    # Stage 3: Candidate Retrieval (Hybrid Vector + BM25 RRF or Dense Vector)
    t3 = time.time()
    vs = get_vector_store()
    if smart["enableHybridSearch"]:
        candidates = vs.hybrid_search(
            search_query,
            query_embedding,
            top_k=top_k,
            alpha=smart["hybridAlpha"],
            similarity_threshold=smart["similarityThreshold"],
            allowed_space_ids=allowed_spaces,
        )
    else:
        candidates = vs.similarity_search(
            query_embedding,
            top_k=top_k,
            similarity_threshold=smart["similarityThreshold"],
            allowed_space_ids=allowed_spaces,
        )
    t3_ms = int((time.time() - t3) * 1000)
    stages.append(
        {
            "id": "retrieval",
            "title": "Candidate Retrieval",
            "status": "completed" if candidates else "warning",
            "latencyMs": t3_ms,
            "summary": (
                f"Retrieved {len(candidates)} candidate(s) across {len(allowed_spaces)} space(s) via "
                + (f"Hybrid Vector + BM25 RRF (α={smart['hybridAlpha']})" if smart["enableHybridSearch"] else "Dense Vector only")
            ),
        }
    )

    # Stage 4 & 5: Neural Reranking + Quality Filtering & MMR Diversity
    diag = await model_router.rerank_with_diagnostics(
        req.query,
        candidates,
        top_k=max(1, rerank_top_k),
        user_id=user["id"],
        username=user["username"],
        space_id=req.space_id,
    )
    fstats = diag.get("filterStats") or {}
    stages.append(
        {
            "id": "rerank",
            "title": "Neural Re-Ranking",
            "status": "warning" if diag.get("fallbackUsed") else ("skipped" if not smart.get("enableReranking") else "completed"),
            "latencyMs": int(diag.get("latencyMs") or 0),
            "summary": (
                f"Fallback to Hybrid RRF ({diag.get('provider')}/{diag.get('model')})"
                if diag.get("fallbackUsed")
                else f"Scored {len(candidates)} chunks via {diag.get('provider')}/{diag.get('model')} (sigmoid-calibrated + exact-match boost)"
                if smart.get("enableReranking")
                else "Neural reranking disabled — preserved initial retrieval order"
            ),
        }
    )
    dropped_low = int(fstats.get("filteredLowConfidence") or 0)
    dropped_dup = int(fstats.get("filteredDuplicates") or 0)
    dropped_cap = int(fstats.get("filteredPerDocCap") or 0)
    stages.append(
        {
            "id": "filtering",
            "title": "Filtering & MMR Diversity",
            "status": "completed",
            "latencyMs": 0,
            "summary": (
                f"{len(candidates)} → {len(diag['results'])} final selected "
                f"(−{dropped_low} low-conf, −{dropped_dup} near-dupes, −{dropped_cap} per-doc cap"
                + (f", MMR λ={smart.get('diversityLambda', 0.72)})" if smart.get("enableDiversity") else ", MMR off)")
            ),
        }
    )

    def _fmt(item: Dict[str, Any], rank: int) -> Dict[str, Any]:
        meta = item.get("metadata") or {}
        return {
            "rank": rank,
            "id": item.get("id", ""),
            "source": meta.get("source_name", "Unknown"),
            "spaceId": meta.get("space_id", "general"),
            "content": item.get("content", "")[:260],
            "similarity": round(float(item.get("similarity", 0.0)), 4),
            "bm25Score": round(float(item.get("bm25_score", 0.0)), 4),
            "denseRank": item.get("dense_rank"),
            "bm25Rank": item.get("bm25_rank"),
            "rrfScore": round(float(item.get("rrf_norm", 0.0)), 4),
            "rerankScore": round(float(item.get("rerank_score", 0.0)), 4),
            "exactBoost": round(float(item.get("exact_boost", 0.0)), 4),
            "finalScore": round(float(item.get("final_score", item.get("similarity", 0.0))), 4),
        }

    total_ms = int((time.time() - t_total_start) * 1000)
    return {
        "query": req.query,
        "enhancedQuery": search_query,
        "hybridEnabled": smart["enableHybridSearch"],
        "totalLatencyMs": total_ms,
        "stages": stages,
        "before": [_fmt(c, i) for i, c in enumerate(candidates, 1)],
        "after": [_fmt(c, i) for i, c in enumerate(diag["results"], 1)],
        "diagnostics": {
            "provider": diag["provider"],
            "model": diag["model"],
            "fallbackUsed": diag["fallbackUsed"],
            "latencyMs": diag["latencyMs"],
            "filterStats": diag["filterStats"],
        },
    }


@app.get("/api/admin/jobs")
async def admin_list_jobs(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_settings")
    return telemetry.list_jobs(30)


async def _run_reingest_job(job_id: str, space_id: str, clear_cache_flag: bool, username: str) -> None:
    """Re-embed stored vector chunks with the currently active Embedding model & refresh indexes."""
    try:
        if clear_cache_flag:
            clear_embedding_cache()
            telemetry.update_job(job_id, progress=10, message="Cleared stale embedding cache...")

        vs = get_vector_store()
        raw = vs.collection.get(include=["documents", "metadatas"])
        ids = raw.get("ids") or []
        docs = raw.get("documents") or []
        metas = raw.get("metadatas") or []

        # Probe active embedding dimension so we recreate the ChromaDB collection cleanly if dim changed
        existing_dim = vs.get_collection_dimension()
        probe_dim = None
        if docs:
            probe_vec = await asyncio.to_thread(
                model_router.embed_texts_task_sync,
                [docs[0]],
                input_type="passage",
                user_id="admin_job",
                username=username,
                space_id=space_id,
            )
            probe_dim = len(probe_vec[0]) if probe_vec else None

        if existing_dim and probe_dim and existing_dim != probe_dim:
            # Must re-embed ALL chunks into a recreated collection with the new dimensionality
            telemetry.update_job(
                job_id,
                total_items=len(ids),
                progress=15,
                message=f"Migrating vector index from {existing_dim}d -> {probe_dim}d ({len(ids)} chunks)...",
            )

            def _on_mig(done: int, tot: int) -> None:
                pct = 15.0 + (done / max(tot, 1)) * 80.0
                telemetry.update_job(
                    job_id,
                    processed_items=done,
                    total_items=tot,
                    progress=pct,
                    message=f"Migrated {done}/{tot} chunks ({probe_dim}d)",
                )

            migrated = await asyncio.to_thread(
                vs.migrate_collection_dimension,
                lambda batch: model_router.embed_texts_task_sync(
                    batch,
                    input_type="passage",
                    user_id="admin_job",
                    username=username,
                    space_id=space_id,
                ),
                _on_mig,
            )
            reset_all_space_pipelines()
            telemetry.update_job(
                job_id,
                processed_items=migrated,
                total_items=migrated,
                progress=100.0,
                status="completed",
                message=f"Migrated vector index {existing_dim}d -> {probe_dim}d ({migrated} chunks refreshed)",
            )
            return

        target_indices = [
            i for i, m in enumerate(metas)
            if space_id == "all" or (m or {}).get("space_id", "general") == space_id
        ]
        total = len(target_indices)
        telemetry.update_job(
            job_id,
            total_items=total,
            progress=20,
            message=f"Re-embedding {total} chunk(s) with active embedding model...",
        )

        batch_size = 32
        processed = 0
        for start in range(0, total, batch_size):
            batch_idx = target_indices[start : start + batch_size]
            batch_ids = [ids[i] for i in batch_idx]
            batch_docs = [docs[i] for i in batch_idx]
            batch_metas = [metas[i] for i in batch_idx]

            new_embeddings = await asyncio.to_thread(
                model_router.embed_texts_task_sync,
                batch_docs,
                input_type="passage",
                user_id="admin_job",
                username=username,
                space_id=space_id,
            )
            vs.collection.upsert(
                ids=batch_ids,
                documents=batch_docs,
                metadatas=batch_metas,
                embeddings=new_embeddings,
            )
            processed += len(batch_idx)
            pct = 20.0 + (processed / max(total, 1)) * 75.0
            telemetry.update_job(
                job_id,
                processed_items=processed,
                progress=pct,
                message=f"Re-embedded {processed}/{total} chunks",
            )

        reset_all_space_pipelines()
        telemetry.update_job(
            job_id,
            processed_items=total,
            progress=100.0,
            status="completed",
            message=f"Re-ingestion complete ({total} chunks refreshed with current embedding model)",
        )
    except Exception as e:
        logger.error(f"Re-ingestion job {job_id} failed: {e}")
        telemetry.update_job(job_id, status="failed", error=str(e), message=f"Failed: {e}")


@app.post("/api/admin/jobs/reingest")
async def admin_start_reingest(
    req: ReingestJobRequest,
    background_tasks: BackgroundTasks,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_system_permission(user, "manage_settings")
    job = telemetry.create_job(
        job_type="reingest",
        title=f"Re-ingest & Re-embed ({req.space_id})",
        initiated_by=user["username"],
        space_id=req.space_id,
        message="Queued re-embedding job...",
    )
    background_tasks.add_task(_run_reingest_job, job["id"], req.space_id, req.clear_cache, user["username"])
    return job


@app.post("/api/admin/jobs/optimize")
async def admin_optimize_system(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_settings")
    job = telemetry.create_job(
        job_type="optimize",
        title="Optimize Caches & Reload Pipelines",
        initiated_by=user["username"],
        space_id="all",
        total_items=2,
        message="Clearing embedding cache & refreshing LightRAG pipelines...",
    )
    cleared = clear_embedding_cache()
    reset_all_space_pipelines()
    telemetry.update_job(
        job["id"],
        processed_items=2,
        progress=100.0,
        status="completed",
        message=f"Cleared {cleared} cached embeddings and reloaded space pipelines",
    )
    return telemetry.get_job(job["id"])


# ─── Admin 2-Tier RBAC Routes (Users, Roles, Conflicts, Spaces, Keys) ────
@app.get("/api/admin/users")
async def admin_list_users(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_users")
    return auth.list_all_users()


@app.post("/api/admin/users")
async def admin_create_user(req: CreateUserRequest, user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_users")
    try:
        return auth.create_user(
            username=req.username,
            password=req.password,
            display_name=req.display_name,
            email=req.email,
            role_names=req.roles,
            allow_admin_creation=False,
        )
    except auth.RoleConflictError as e:
        raise HTTPException(status_code=409, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.put("/api/admin/users/{user_id}/roles")
async def admin_update_user_roles(
    user_id: str,
    req: UpdateUserRolesRequest,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_system_permission(user, "manage_users")
    try:
        updated = auth.set_user_roles(user_id, req.roles)
        governance.record_audit_event(
            user_id=user["id"],
            username=user["username"],
            roles=user.get("roles"),
            action="role_change",
            status="allowed",
            details=f"Updated roles for {updated['username']} -> {', '.join(updated['roles'])}",
        )
        return updated
    except KeyError:
        raise HTTPException(status_code=404, detail="User not found")
    except auth.RoleConflictError as e:
        governance.record_audit_event(
            user_id=user["id"],
            username=user["username"],
            roles=user.get("roles"),
            action="role_change",
            status="blocked",
            details=f"Role conflict blocked: {e}",
        )
        raise HTTPException(status_code=409, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.delete("/api/admin/users/{user_id}")
async def admin_delete_user(user_id: str, user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_users")
    try:
        ok = auth.delete_user(user_id, user["id"])
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not ok:
        raise HTTPException(status_code=404, detail="User not found")
    return {"success": True}


@app.get("/api/admin/roles")
async def admin_list_roles(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_roles")
    return {
        "roles": auth.list_all_roles(),
        "conflicts": auth.list_role_conflicts(),
        "systemPermissions": auth.SYSTEM_PERMISSIONS,
    }


@app.post("/api/admin/roles")
async def admin_create_role(req: RoleUpsertRequest, user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_roles")
    try:
        return auth.create_or_update_role(
            name=req.name,
            description=req.description,
            role_type=req.role_type,
            system_permissions=req.system_permissions,
            space_permissions=req.space_permissions,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.put("/api/admin/roles/{role_id}")
async def admin_update_role(
    role_id: str,
    req: RoleUpsertRequest,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_system_permission(user, "manage_roles")
    try:
        return auth.create_or_update_role(
            name=req.name,
            description=req.description,
            role_type=req.role_type,
            system_permissions=req.system_permissions,
            space_permissions=req.space_permissions,
            role_id=role_id,
        )
    except KeyError:
        raise HTTPException(status_code=404, detail="Role not found")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.delete("/api/admin/roles/{role_id}")
async def admin_delete_role(role_id: str, user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_roles")
    try:
        ok = auth.delete_role(role_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not ok:
        raise HTTPException(status_code=404, detail="Role not found")
    return {"success": True}


@app.get("/api/admin/conflicts")
async def admin_list_conflicts(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_roles")
    return auth.list_role_conflicts()


@app.post("/api/admin/conflicts")
async def admin_add_conflict(req: RoleConflictRequest, user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_roles")
    try:
        return auth.add_role_conflict(req.role_a_id, req.role_b_id, req.reason)
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.delete("/api/admin/conflicts/{role_a_id}/{role_b_id}")
async def admin_remove_conflict(
    role_a_id: str,
    role_b_id: str,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_system_permission(user, "manage_roles")
    if not auth.remove_role_conflict(role_a_id, role_b_id):
        raise HTTPException(status_code=404, detail="Conflict rule not found")
    return {"success": True}


@app.get("/api/admin/spaces")
async def admin_list_spaces(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_spaces")
    return auth.list_all_spaces()


@app.post("/api/admin/spaces")
async def admin_create_space(req: CreateSpaceRequest, user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_spaces")
    try:
        return auth.create_space(req.name, req.description)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.delete("/api/admin/spaces/{space_id}")
async def admin_delete_space(space_id: str, user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_spaces")
    try:
        ok = auth.delete_space(space_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not ok:
        raise HTTPException(status_code=404, detail="Space not found")
    delete_space_storage(space_id)
    return {"success": True}


@app.get("/api/admin/api-keys")
async def admin_list_api_keys(user: Dict[str, Any] = Depends(auth.get_current_user)):
    if user.get("isSuperAdmin"):
        return auth.list_api_keys(None)
    return auth.list_api_keys(user["id"])


@app.post("/api/admin/api-keys")
async def admin_create_api_key(req: CreateApiKeyRequest, user: Dict[str, Any] = Depends(auth.get_current_user)):
    target_uid = user["id"]
    if req.user_id and req.user_id != user["id"]:
        auth.assert_system_permission(user, "manage_api_keys")
        target_uid = req.user_id
    return auth.create_api_key(target_uid, req.name)


@app.delete("/api/admin/api-keys/{key_id}")
async def admin_delete_api_key(key_id: str, user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_api_keys")
    if not auth.delete_api_key(key_id):
        raise HTTPException(status_code=404, detail="API key not found")
    return {"success": True}


# ─── Folder-Based Conversation History Routes ────────────────────────────
@app.get("/api/conversations")
async def api_list_conversations(user: Dict[str, Any] = Depends(auth.get_current_user)):
    return conv_store.list_conversations(user["id"])


@app.post("/api/conversations")
async def api_create_conversation(req: CreateConversationRequest, user: Dict[str, Any] = Depends(auth.get_current_user)):
    return conv_store.create_conversation(user["id"], title=req.title, space_id=req.space_id, mode=req.mode)


@app.get("/api/conversations/{conv_id}")
async def api_get_conversation(conv_id: str, user: Dict[str, Any] = Depends(auth.get_current_user)):
    conv = conv_store.get_conversation(user["id"], conv_id)
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conv


@app.patch("/api/conversations/{conv_id}")
async def api_update_conversation(
    conv_id: str, req: UpdateConversationRequest, user: Dict[str, Any] = Depends(auth.get_current_user)
):
    conv = conv_store.update_conversation(user["id"], conv_id, title=req.title, space_id=req.space_id, mode=req.mode)
    if not conv:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conv


@app.post("/api/conversations/{conv_id}/messages")
async def api_append_message(
    conv_id: str, req: AppendMessageRequest, user: Dict[str, Any] = Depends(auth.get_current_user)
):
    msg = conv_store.append_message(user["id"], conv_id, req.model_dump(by_alias=True))
    if not msg:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return msg


@app.delete("/api/conversations/{conv_id}")
async def api_delete_conversation(conv_id: str, user: Dict[str, Any] = Depends(auth.get_current_user)):
    if not conv_store.delete_conversation(user["id"], conv_id):
        raise HTTPException(status_code=404, detail="Conversation not found")
    return {"success": True}


# ─── Health & Stats ──────────────────────────────────────────────────────
def check_health() -> dict:
    components: Dict[str, str] = {}
    try:
        get_vector_store().get_document_count()
        components["vector_store"] = "healthy"
    except Exception as e:
        components["vector_store"] = f"unhealthy: {e}"

    try:
        _pipeline_for_space("general")
        components["atlas_pipeline"] = "healthy"
    except Exception as e:
        components["atlas_pipeline"] = f"unhealthy: {e}"

    emb_cfg = model_router.get_task_config_raw("embedding")
    chat_cfg = model_router.get_task_config_raw("chat")
    components["embeddings"] = "healthy" if (emb_cfg["provider"] in model_router.LOCAL_NO_KEY_PROVIDERS or emb_cfg["apiKey"]) else "not_configured"
    components["reranker"] = "healthy"
    components["chat_model"] = "configured" if (chat_cfg["provider"] in model_router.LOCAL_NO_KEY_PROVIDERS or chat_cfg["apiKey"]) else "not_configured"

    overall = "healthy" if all(v in ("healthy", "configured") for v in components.values()) else "degraded"
    return {"overall": overall, "components": components}


@app.get("/health", response_model=HealthResponse)
@app.get("/api/health", response_model=HealthResponse)
async def health_check():
    h = check_health()
    return HealthResponse(status=h["overall"], components=h["components"])


@app.get("/api/stats", response_model=StatsResponse)
async def get_stats(user: Dict[str, Any] = Depends(auth.get_current_user)):
    readable_spaces = auth.get_allowed_space_ids(user, "read")
    vs = get_vector_store()
    chroma_docs = vs.get_all_documents(allowed_space_ids=readable_spaces)
    kg_stats = get_kg_stats_across_spaces(
        readable_spaces, _base_atlas_config(), _get_llm_model_func, _create_embedding_func(), _get_vision_model_func
    )
    cache_stats = get_cache_stats()
    health = check_health()["components"]

    chroma_path = settings.chroma_path
    vs_size_mb = (
        sum(f.stat().st_size for f in chroma_path.rglob("*") if f.is_file()) / (1024 * 1024)
        if chroma_path.exists()
        else 0.0
    )

    return StatsResponse(
        total_documents=kg_stats["total_documents"] + len(chroma_docs),
        total_chunks=kg_stats["total_chunks"] + sum(d["chunks"] for d in chroma_docs),
        total_entities=kg_stats["total_entities"],
        total_relationships=kg_stats["total_relationships"],
        total_size_bytes=kg_stats["total_size_bytes"] + sum(d["size"] for d in chroma_docs),
        embedding_cache_size=cache_stats["size"],
        vector_store_size_mb=round(vs_size_mb, 2),
        lightrag_storage_size_mb=kg_stats["storage_size_mb"],
        vector_store_status="healthy" if health.get("vector_store") == "healthy" else "unhealthy",
        embedding_service_status="healthy" if health.get("embeddings") == "healthy" else "degraded",
        generation_service_status="healthy" if health.get("chat_model") == "configured" else "degraded",
        atlas_pipeline_status="healthy" if health.get("atlas_pipeline") == "healthy" else "unhealthy",
    )


# ─── Config ──────────────────────────────────────────────────────────────
@app.get("/api/config", response_model=ConfigResponse)
async def get_config(user: Dict[str, Any] = Depends(auth.get_current_user)):
    chat_cfg = model_router.get_task_config_raw("chat")
    emb_cfg = model_router.get_task_config_raw("embedding")
    rr_cfg = model_router.get_task_config_raw("reranker")
    return ConfigResponse(
        embedding_model=emb_cfg["model"],
        generation_model=chat_cfg["model"],
        reranker_model=rr_cfg["model"],
        top_k=settings.TOP_K,
        rerank_top_k=settings.RERANK_TOP_K,
        similarity_threshold=settings.SIMILARITY_THRESHOLD,
        temperature=settings.TEMPERATURE,
        max_tokens=settings.MAX_TOKENS,
        stream_enabled=settings.STREAM_ENABLED,
        openai_api_key_configured=_has_openai_key(),
        parser_type=settings.PARSER_TYPE,
        parse_method=settings.PARSE_METHOD,
        enable_image_processing=settings.ENABLE_IMAGE_PROCESSING,
        enable_table_processing=settings.ENABLE_TABLE_PROCESSING,
        enable_equation_processing=settings.ENABLE_EQUATION_PROCESSING,
        enable_audio_processing=settings.ENABLE_AUDIO_PROCESSING,
        enable_video_processing=settings.ENABLE_VIDEO_PROCESSING,
        merge_continued_tables=settings.MERGE_CONTINUED_TABLES,
        enable_knowledge_graph=settings.ENABLE_KNOWLEDGE_GRAPH,
        context_window=settings.CONTEXT_WINDOW,
        max_context_tokens=settings.MAX_CONTEXT_TOKENS,
        supported_file_extensions=settings.SUPPORTED_FILE_EXTENSIONS,
    )


@app.patch("/api/config", response_model=ConfigResponse)
async def update_config(config: ConfigUpdate, user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_settings")
    env_updates: Dict[str, Any] = {}
    reset_pipelines = False

    field_map = {
        "embedding_model": ("EMBEDDING_MODEL", True),
        "generation_model": ("GENERATION_MODEL", False),
        "reranker_model": ("RERANKER_MODEL", False),
        "top_k": ("TOP_K", False),
        "rerank_top_k": ("RERANK_TOP_K", False),
        "similarity_threshold": ("SIMILARITY_THRESHOLD", False),
        "temperature": ("TEMPERATURE", False),
        "max_tokens": ("MAX_TOKENS", False),
        "stream_enabled": ("STREAM_ENABLED", False),
        "openai_api_key": ("OPENAI_API_KEY", True),
        "parser_type": ("PARSER_TYPE", True),
        "parse_method": ("PARSE_METHOD", True),
        "enable_image_processing": ("ENABLE_IMAGE_PROCESSING", True),
        "enable_table_processing": ("ENABLE_TABLE_PROCESSING", True),
        "enable_equation_processing": ("ENABLE_EQUATION_PROCESSING", True),
        "enable_audio_processing": ("ENABLE_AUDIO_PROCESSING", True),
        "enable_video_processing": ("ENABLE_VIDEO_PROCESSING", True),
        "merge_continued_tables": ("MERGE_CONTINUED_TABLES", True),
        "enable_knowledge_graph": ("ENABLE_KNOWLEDGE_GRAPH", True),
        "context_window": ("CONTEXT_WINDOW", True),
        "max_context_tokens": ("MAX_CONTEXT_TOKENS", True),
    }

    for field_name, (env_key, needs_reset) in field_map.items():
        val = getattr(config, field_name)
        if val is not None:
            setattr(settings, env_key, val)
            env_updates[env_key] = val
            if needs_reset:
                reset_pipelines = True

    if env_updates:
        try:
            persist_env_updates(env_updates)
        except Exception as e:
            logger.warning(f"Could not persist settings to .env: {e}")

    if reset_pipelines:
        reset_all_space_pipelines()

    return await get_config(user)


# ─── Multi-Provider Space-Isolated Hybrid Vector Chat ────────────────────
def _build_rag_messages(
    query: str,
    results: List[Dict[str, Any]],
    *,
    user: Optional[Dict[str, Any]] = None,
    allowed_spaces: Optional[List[str]] = None,
    model_override: Optional[str] = None,
) -> List[Dict[str, str]]:
    gen = GenerationProvider()
    gov = governance.get_governance_settings()
    sys_prompt = governance.build_effective_system_prompt(gov.get("systemPrompt") or gen.build_system_prompt())
    if user is not None and allowed_spaces is not None:
        snapshot = workspace_context.build_live_workspace_snapshot(
            user, allowed_spaces, active_model_override=model_override
        )
        sys_prompt = f"{sys_prompt}\n\n{snapshot}"
    chat_provider = model_router.get_task_config_raw("chat").get("provider", "openai")

    user_prompt = gen.build_user_prompt(query, results)
    if gov.get("enablePiiRedaction") and chat_provider not in model_router.LOCAL_NO_KEY_PROVIDERS:
        user_prompt, _ = governance.redact_pii_text(user_prompt)

    return [
        {"role": "system", "content": sys_prompt},
        {"role": "user", "content": user_prompt},
    ]


def _format_citation(index: int, r: Dict[str, Any]) -> Dict[str, Any]:
    meta = r.get("metadata") or {}
    full_text = r.get("content", "") or ""
    chunk_idx = meta.get("chunk_index")
    try:
        chunk_idx = int(chunk_idx) if chunk_idx is not None else None
    except (TypeError, ValueError):
        chunk_idx = None
    return {
        "index": index,
        "documentId": meta.get("source_id", ""),
        "chunkIndex": chunk_idx,
        "source": meta.get("source_name", "Unknown"),
        "spaceId": meta.get("space_id", "general"),
        "content": full_text[:260],
        "fullContent": full_text[:2000],
        "similarity": round(float(r.get("similarity", 0.0)), 4),
        "bm25Score": round(float(r.get("bm25_score", 0.0)), 4),
        "rerankScore": round(float(r.get("rerank_score", 0.0)), 4),
        "finalScore": round(float(r.get("final_score", r.get("similarity", 0.0))), 4),
        "rerankerProvider": r.get("reranker_provider"),
    }


def _resolve_doc_scope_ids(
    allowed_spaces: List[str],
    document_ids: Optional[List[str]] = None,
    tags: Optional[List[str]] = None,
) -> Optional[List[str]]:
    """Intersect optional single-document IDs and/or tag filters into allowed_doc_ids."""
    scoped: Optional[set] = None
    if document_ids:
        scoped = set(str(d) for d in document_ids if d)
    if tags:
        tag_docs = set(documents_meta.find_document_ids_by_tags(tags, allowed_space_ids=allowed_spaces))
        scoped = tag_docs if scoped is None else scoped.intersection(tag_docs)
    return list(scoped) if scoped is not None else None


async def _retrieve_and_rerank_vector(
    query: str,
    allowed_spaces: List[str],
    user: Dict[str, Any],
    space_id: str,
    top_k_override: Optional[int] = None,
    allowed_doc_ids: Optional[List[str]] = None,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    smart = model_router.get_smart_retrieval_config()
    search_query = await model_router.enhance_query_for_retrieval(
        query, user_id=user["id"], username=user["username"], space_id=space_id
    )
    query_embedding = (
        await asyncio.to_thread(
            model_router.embed_texts_task_sync,
            [search_query],
            input_type="query",
            user_id=user["id"],
            username=user["username"],
            space_id=space_id,
        )
    )[0]

    vs = get_vector_store()
    top_k = top_k_override or smart["topK"]
    if smart["enableHybridSearch"]:
        candidates = vs.hybrid_search(
            search_query,
            query_embedding,
            top_k=top_k,
            alpha=smart["hybridAlpha"],
            similarity_threshold=smart["similarityThreshold"],
            allowed_space_ids=allowed_spaces,
            allowed_doc_ids=allowed_doc_ids,
        )
    else:
        candidates = vs.similarity_search(
            query_embedding,
            top_k=top_k,
            similarity_threshold=smart["similarityThreshold"],
            allowed_space_ids=allowed_spaces,
            allowed_doc_ids=allowed_doc_ids,
        )

    if not candidates:
        return [], {"provider": "none", "filterStats": {"inputCandidates": 0}}

    diag = await model_router.rerank_with_diagnostics(
        query,
        candidates,
        top_k=max(1, smart["rerankTopK"]),
        user_id=user["id"],
        username=user["username"],
        space_id=space_id,
    )
    return diag["results"], diag


@app.get("/api/chat/models")
async def get_chat_models(user: Dict[str, Any] = Depends(auth.get_current_user)):
    """List available chat models for the active provider (accessible to all signed-in users)."""
    return model_router.get_available_chat_models()


@app.post("/api/chat/models/refresh")
async def refresh_chat_models(user: Dict[str, Any] = Depends(auth.get_current_user)):
    """Live re-fetch all available chat models for the active provider from the chat screen."""
    res = await model_router.refresh_available_chat_models()
    if not res.get("success"):
        raise HTTPException(status_code=400, detail=res.get("error") or "Failed to fetch models")
    return res


# ─── Official Project Documentation Reader & Guide Ingestion ─────────────
def _guide_doc_path() -> Path:
    return Path(__file__).resolve().parent.parent / "docs" / "ATLAS_GUIDE.md"


@app.get("/api/docs/guide")
async def get_project_documentation():
    """Return the official Atlas documentation guide for the top-right in-app Docs Reader."""
    p = _guide_doc_path()
    if not p.is_file():
        raise HTTPException(status_code=404, detail="Documentation file docs/ATLAS_GUIDE.md not found")
    content = p.read_text(encoding="utf-8")
    sections: List[str] = []
    for line in content.splitlines():
        if line.startswith("## "):
            sections.append(line[3:].strip())
    return {
        "title": "Atlas Documentation",
        "filename": p.name,
        "content": content,
        "sections": sections,
        "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(p.stat().st_mtime)),
    }


@app.post("/api/docs/ingest-guide")
async def ingest_project_documentation(user: Dict[str, Any] = Depends(auth.get_current_user)):
    """Admin helper: (re-)ingest docs/ATLAS_GUIDE.md into the 'general' space so users can test RAG immediately."""
    auth.assert_space_access(user, "general", "upload")
    p = _guide_doc_path()
    if not p.is_file():
        raise HTTPException(status_code=404, detail="Documentation file docs/ATLAS_GUIDE.md not found")

    # Remove any prior copy of ATLAS_GUIDE.md in ChromaDB so re-ingest stays clean
    vs = get_vector_store()
    for d in vs.get_all_documents(allowed_space_ids=["general"]):
        if d.get("name") == p.name:
            vs.delete_document(d["id"])
            documents_meta.delete_document_meta(d["id"])

    raw = p.read_bytes()
    arch_path, arch_mime = documents_meta.archive_original_file("general", p.name, raw)

    emb_cfg = model_router.get_task_config_raw("embedding")
    use_provider = "openai" if (emb_cfg["provider"] == "openai" and emb_cfg["apiKey"]) else "local"
    result = await ingest_files(
        [p],
        doc_type="documentation",
        chunk_size=700,
        chunk_overlap=100,
        embedding_provider=use_provider,
        space_id="general",
    )

    ingested_id = ""
    for d in vs.get_all_documents(allowed_space_ids=["general"]):
        if d.get("name") == p.name:
            ingested_id = d["id"]
            documents_meta.upsert_document_meta(
                ingested_id,
                "general",
                p.name,
                original_file_path=arch_path,
                mime_type=arch_mime,
                tags=["documentation", "atlas-guide", "getting-started"],
            )
            full_text = p.read_text(encoding="utf-8")
            fb_sum = documents_meta.extractive_fallback_summary(full_text, p.name)
            documents_meta.save_document_summary(
                ingested_id,
                "general",
                p.name,
                summary=(
                    "Official complete guide for Atlas covering local-first architecture, 2-Tier RBAC & Knowledge Spaces, "
                    "Single-Provider Model Router setup, Hybrid BM25 + Calibrated Reranking, Guardrails, Command Center metrics, "
                    "In-App Document Viewer, Tags, Summarizer, and PWA installation."
                ),
                key_points=[
                    "100% file-based inside backend/data/ with zero external databases or Docker services.",
                    "Strict 2-Tier RBAC: single locked Admin role ('sagar') + conflict-checked Consumer roles with hard Space isolation.",
                    "Uploading docs (Fast Vector) only requires an Embedding model and works free/offline with Local SentenceTransformers.",
                    "Supports 7 retrieval modes, Hybrid Vector+BM25 RRF fusion, calibrated reranking, MMR diversity, and clickable citations.",
                    "Includes Prompt Injection Shield, Strict Grounding, PII Redaction, Immutable Audit Log, and 4-Pillar Command Center.",
                ],
                suggested_questions=[
                    "Which model is required just to upload and ingest documents in Atlas?",
                    "How do I set up Atlas if I only have one API key or want to run 100% free locally?",
                    "How does Atlas prevent an employee from seeing HR payroll documents?",
                    "What is the difference between ATLAS Mix and Fast Vector retrieval modes?",
                ],
                model="atlas-official-brief",
                suggested_tags=["documentation", "atlas-guide", "getting-started"],
            )
            break

    return {
        "success": True,
        "documentId": ingested_id,
        "filename": p.name,
        "chunksCreated": result.chunks_created,
        "errors": result.errors,
    }


@app.post("/api/chat", response_model=ChatResponse)
async def chat(request: ChatRequest, user: Dict[str, Any] = Depends(auth.get_current_user)):
    chat_model_name = request.model or model_router.get_task_config_raw("chat")["model"]

    blocked, rule = governance.check_prompt_injection(request.query)
    if blocked:
        governance.record_audit_event(
            user_id=user["id"],
            username=user["username"],
            roles=user.get("roles"),
            action="guardrail_block",
            space_id=request.space_id,
            mode="vector",
            model=chat_model_name,
            query_preview=request.query,
            status="blocked",
            details=f"Prompt injection shield triggered ({rule})",
        )
        return ChatResponse(
            content="Request blocked by ATLAS Prompt Injection Shield. Please rephrase your question without instruction-override or permission-bypass directives.",
            citations=[],
            metadata={"model": chat_model_name, "tokens": 0, "latencyMs": 0, "guardrail": rule},
        )

    allowed_spaces = _resolve_readable_spaces(user, request.space_id)
    if not allowed_spaces:
        governance.record_audit_event(
            user_id=user["id"],
            username=user["username"],
            roles=user.get("roles"),
            action="chat_query",
            space_id=request.space_id,
            mode="vector",
            model=chat_model_name,
            query_preview=request.query,
            status="denied",
            details="No readable spaces authorized",
        )
        return ChatResponse(
            content="You do not have read access to any Knowledge Space.",
            citations=[],
            metadata={"model": chat_model_name, "tokens": 0, "latencyMs": 0},
        )

    allowed_doc_ids = _resolve_doc_scope_ids(allowed_spaces, request.document_ids, request.tags)
    results, diag = await _retrieve_and_rerank_vector(
        request.query,
        allowed_spaces,
        user,
        request.space_id,
        top_k_override=request.top_k,
        allowed_doc_ids=allowed_doc_ids,
    )

    is_meta = workspace_context.is_atlas_meta_question(request.query)
    should_fallback, fallback_text = governance.should_trigger_strict_grounding(results)
    if should_fallback and not is_meta:
        governance.record_audit_event(
            user_id=user["id"],
            username=user["username"],
            roles=user.get("roles"),
            action="chat_query",
            space_id=request.space_id,
            mode="vector",
            model=chat_model_name,
            query_preview=request.query,
            sources_count=len(results),
            status="allowed",
            details="Strict grounding fallback returned (insufficient retrieval confidence)",
        )
        return ChatResponse(
            content=fallback_text,
            citations=[_format_citation(i, r) for i, r in enumerate(results, 1)],
            metadata={
                "model": chat_model_name,
                "tokens": 0,
                "latencyMs": diag.get("latencyMs", 0),
                "spaces": allowed_spaces,
                "reranker": diag.get("provider"),
                "groundedFallback": True,
            },
        )

    res = await model_router.call_llm_task(
        "chat",
        _build_rag_messages(
            request.query,
            results,
            user=user,
            allowed_spaces=allowed_spaces,
            model_override=request.model,
        ),
        user_id=user["id"],
        username=user["username"],
        space_id=request.space_id,
        temperature=request.temperature,
        max_tokens=request.max_tokens,
        model_override=request.model,
    )

    citations = [_format_citation(i, r) for i, r in enumerate(results, 1)]
    governance.record_audit_event(
        user_id=user["id"],
        username=user["username"],
        roles=user.get("roles"),
        action="chat_query",
        space_id=request.space_id,
        mode="vector",
        model=res["model"],
        query_preview=request.query,
        sources_count=len(citations),
        status="allowed",
        details=f"reranker={diag.get('provider', 'none')}, latency={res['latencyMs']}ms",
    )
    return ChatResponse(
        content=res["content"],
        citations=citations,
        metadata={
            "model": res["model"],
            "provider": res["provider"],
            "tokens": res["tokens"],
            "latencyMs": res["latencyMs"],
            "spaces": allowed_spaces,
            "reranker": diag.get("provider"),
        },
    )


@app.post("/api/chat/stream")
async def chat_stream(request: ChatRequest, user: Dict[str, Any] = Depends(auth.get_current_user)):
    chat_model_name = request.model or model_router.get_task_config_raw("chat")["model"]
    blocked, rule = governance.check_prompt_injection(request.query)
    allowed_spaces = [] if blocked else _resolve_readable_spaces(user, request.space_id)

    async def event_generator():
        if blocked:
            governance.record_audit_event(
                user_id=user["id"],
                username=user["username"],
                roles=user.get("roles"),
                action="guardrail_block",
                space_id=request.space_id,
                mode="vector",
                model=chat_model_name,
                query_preview=request.query,
                status="blocked",
                details=f"Prompt injection shield triggered ({rule})",
            )
            msg = "Request blocked by ATLAS Prompt Injection Shield. Please rephrase your question without instruction-override or permission-bypass directives."
            yield f"data: {json.dumps({'type': 'content', 'content': msg})}\n\n"
            yield f"data: {json.dumps({'type': 'metadata', 'metadata': {'model': chat_model_name, 'tokens': 0, 'latencyMs': 0, 'mode': 'vector'}})}\n\n"
            yield f"data: {json.dumps({'type': 'done'})}\n\n"
            return

        if not allowed_spaces:
            yield f"data: {json.dumps({'type': 'content', 'content': 'You do not have read access to any Knowledge Space.'})}\n\n"
            yield f"data: {json.dumps({'type': 'done'})}\n\n"
            return

        allowed_doc_ids = _resolve_doc_scope_ids(allowed_spaces, request.document_ids, request.tags)
        short_model = chat_model_name.split("/")[-1] if chat_model_name else "Atlas"
        yield f"data: {json.dumps({'type': 'status', 'stage': 'retrieving', 'label': 'Searching & re-ranking sources...', 'detail': ', '.join(allowed_spaces)})}\n\n"
        results, diag = await _retrieve_and_rerank_vector(
            request.query,
            allowed_spaces,
            user,
            request.space_id,
            top_k_override=request.top_k,
            allowed_doc_ids=allowed_doc_ids,
        )

        for i, r in enumerate(results, 1):
            yield f"data: {json.dumps({'type': 'citation', 'citation': _format_citation(i, r)})}\n\n"

        is_meta = workspace_context.is_atlas_meta_question(request.query)
        should_fallback, fallback_text = governance.should_trigger_strict_grounding(results)
        if should_fallback and not is_meta:
            governance.record_audit_event(
                user_id=user["id"],
                username=user["username"],
                roles=user.get("roles"),
                action="chat_query",
                space_id=request.space_id,
                mode="vector",
                model=chat_model_name,
                query_preview=request.query,
                sources_count=len(results),
                status="allowed",
                details="Strict grounding fallback returned (insufficient retrieval confidence)",
            )
            yield f"data: {json.dumps({'type': 'content', 'content': fallback_text})}\n\n"
            yield f"data: {json.dumps({'type': 'metadata', 'metadata': {'model': chat_model_name, 'tokens': 0, 'latencyMs': diag.get('latencyMs', 0), 'mode': 'vector'}})}\n\n"
            yield f"data: {json.dumps({'type': 'done'})}\n\n"
            return

        yield f"data: {json.dumps({'type': 'status', 'stage': 'thinking', 'label': f'Thinking with {short_model}...', 'detail': f'{len(results)} source(s) matched'})}\n\n"

        governance.record_audit_event(
            user_id=user["id"],
            username=user["username"],
            roles=user.get("roles"),
            action="chat_query",
            space_id=request.space_id,
            mode="vector",
            model=chat_model_name,
            query_preview=request.query,
            sources_count=len(results),
            status="allowed",
            details=f"stream=true, reranker={diag.get('provider', 'none')}",
        )

        async for chunk in model_router.stream_llm_task(
            "chat",
            _build_rag_messages(
                request.query,
                results,
                user=user,
                allowed_spaces=allowed_spaces,
                model_override=request.model,
            ),
            user_id=user["id"],
            username=user["username"],
            space_id=request.space_id,
            temperature=request.temperature,
            max_tokens=request.max_tokens,
            model_override=request.model,
        ):
            yield f"data: {json.dumps(chunk)}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive", "X-Accel-Buffering": "no"},
    )


# ─── Space-Isolated Documents Management (Viewer, Tags, AI Summarizer) ──
def _parse_tags_csv(tags_csv: str) -> List[str]:
    if not tags_csv:
        return []
    return documents_meta.normalize_tags([t for t in tags_csv.split(",") if t.strip()])


def _locate_document_and_chunks(
    document_id: str,
    user: Dict[str, Any],
    permission: str = "read",
) -> Dict[str, Any]:
    """Locate a document in ChromaDB or LightRAG, enforce RBAC permission, and load its chunks."""
    vs = get_vector_store()
    chroma_space = vs.get_document_space(document_id)
    if chroma_space is not None:
        auth.assert_space_access(user, chroma_space, permission)
        chunks = vs.get_document_chunks(document_id, allowed_space_ids=[chroma_space])
        doc_name = chunks[0]["sourceName"] if chunks else document_id
        return {
            "documentId": document_id,
            "documentName": doc_name,
            "spaceId": chroma_space,
            "engine": "vector",
            "chunks": chunks,
        }

    for sp in auth.list_all_spaces():
        sid = sp["id"]
        pipeline = _pipeline_for_space(sid)
        doc_match = next((d for d in pipeline.list_documents() if d["id"] == document_id), None)
        if not doc_match:
            continue
        auth.assert_space_access(user, sid, permission)
        chunks: List[Dict[str, Any]] = []
        kv_path = settings.data_path / "spaces" / sid / "lightrag" / "kv_store_text_chunks.json"
        if kv_path.is_file():
            try:
                raw_kv = json.loads(kv_path.read_text(encoding="utf-8"))
                for cid, entry in raw_kv.items():
                    if not isinstance(entry, dict):
                        continue
                    full_doc_id = str(entry.get("full_doc_id") or "")
                    file_path = str(entry.get("file_path") or "")
                    if full_doc_id == document_id or (doc_match["name"] and doc_match["name"] in file_path):
                        content = str(entry.get("content") or "")
                        chunks.append(
                            {
                                "id": cid,
                                "chunkIndex": int(entry.get("chunk_order_index", len(chunks))),
                                "content": content,
                                "charCount": len(content),
                                "wordCount": len(content.split()),
                                "spaceId": sid,
                                "sourceName": doc_match["name"],
                            }
                        )
                chunks.sort(key=lambda c: c["chunkIndex"])
            except Exception as e:
                logger.warning(f"Failed reading LightRAG chunks for {document_id}: {e}")
        return {
            "documentId": document_id,
            "documentName": doc_match["name"],
            "spaceId": sid,
            "engine": "atlas",
            "chunks": chunks,
        }

    raise HTTPException(status_code=404, detail="Document not found")


@app.get("/api/documents", response_model=List[DocumentResponse])
async def list_documents(user: Dict[str, Any] = Depends(auth.get_current_user)):
    readable_spaces = auth.get_allowed_space_ids(user, "read")
    if not readable_spaces:
        return []

    atlas_docs = list_documents_across_spaces(
        readable_spaces, _base_atlas_config(), _get_llm_model_func, _create_embedding_func(), _get_vision_model_func
    )
    vs = get_vector_store()
    chroma_docs = [
        {**d, "status": "processed", "engine": "vector", "multimodal_items": 0}
        for d in vs.get_all_documents(allowed_space_ids=readable_spaces)
    ]

    meta_map = documents_meta.get_meta_map_for_spaces(readable_spaces)
    all_docs = atlas_docs + chroma_docs
    enriched: List[DocumentResponse] = []
    for doc in all_docs:
        sid = doc.get("space_id", "general")
        m = meta_map.get(doc["id"]) or documents_meta.find_document_meta_by_name(sid, doc.get("name", ""))
        orig_file, mime = documents_meta.resolve_original_file(doc["id"], sid, doc.get("name", ""))
        doc_payload = {
            **doc,
            "tags": (m or {}).get("tags", []),
            "has_original_file": bool(orig_file),
            "mime_type": mime,
            "summary": (m or {}).get("summary", ""),
            "key_points": (m or {}).get("keyPoints", []),
            "suggested_questions": (m or {}).get("suggestedQuestions", []),
            "summarized_at": (m or {}).get("summarizedAt"),
        }
        enriched.append(DocumentResponse(**doc_payload))

    enriched.sort(key=lambda d: d.created_at or "", reverse=True)
    return enriched


# Track active background ingestion threads so heavy parsing/embedding never blocks HTTP requests
def _spawn_background_task(coro_factory) -> None:
    def _runner():
        try:
            asyncio.run(coro_factory())
        except Exception as e:
            logger.error(f"Background ingestion worker failed: {e}")

    threading.Thread(target=_runner, daemon=True).start()


@app.post("/api/documents/ingest", response_model=IngestResponse)
async def ingest_documents(
    files: List[UploadFile] = File(...),
    space_id: str = Form("general"),
    doc_type: str = Form("reference"),
    chunk_size: int = Form(500),
    chunk_overlap: int = Form(50),
    recursive: bool = Form(False),
    tags: str = Form(""),
    run_in_background: bool = Form(True),
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_space_access(user, space_id, "upload")
    parsed_tags = _parse_tags_csv(tags)
    label = files[0].filename if len(files) == 1 else f"{len(files)} files"
    job = telemetry.create_job(
        job_type="ingestion",
        title=f"Indexing {label} -> {space_id}",
        initiated_by=user["username"],
        space_id=space_id,
        total_items=len(files),
        message=f"Queued {len(files)} file(s) for background parsing & embedding...",
    )
    staging_dir = settings.upload_path / job["id"]
    staging_dir.mkdir(parents=True, exist_ok=True)
    saved_paths: List[Path] = []
    archived_by_name: Dict[str, Tuple[str, str]] = {}
    for file in files:
        safe_name = _safe_upload_filename(file.filename)
        raw = await file.read()
        file_path = staging_dir / safe_name
        file_path.write_bytes(raw)
        saved_paths.append(file_path)
        archived_by_name[safe_name] = documents_meta.archive_original_file(space_id, safe_name, raw)

    async def _run_vector_job() -> IngestResponse:
        t0 = time.time()
        try:
            emb_cfg = model_router.get_task_config_raw("embedding")

            def _on_prog(done: int, total: int, msg: str, pct: float) -> None:
                telemetry.update_job(
                    job["id"],
                    processed_items=done,
                    total_items=total,
                    progress=min(99.0, max(3.0, pct)),
                    message=msg,
                )

            result = await ingest_files(
                saved_paths,
                doc_type=doc_type,
                chunk_size=chunk_size,
                chunk_overlap=chunk_overlap,
                embedding_provider="openai" if (emb_cfg["provider"] == "openai" and emb_cfg["apiKey"]) else "local",
                space_id=space_id,
                on_progress=_on_prog,
            )
            # Link archived originals & tags to indexed ChromaDB documents
            for d in get_vector_store().get_all_documents(allowed_space_ids=[space_id]):
                arch = archived_by_name.get(d["name"])
                if arch:
                    documents_meta.upsert_document_meta(
                        d["id"],
                        space_id,
                        d["name"],
                        original_file_path=arch[0],
                        mime_type=arch[1],
                        tags=parsed_tags if parsed_tags else None,
                    )
            if result.files_processed == 0 and result.errors:
                err_txt = "; ".join(result.errors[:2])
                telemetry.update_job(
                    job["id"],
                    processed_items=0,
                    progress=100.0,
                    status="failed",
                    error=err_txt,
                    message=err_txt,
                )
            else:
                telemetry.update_job(
                    job["id"],
                    processed_items=result.files_processed,
                    progress=100.0,
                    status="completed",
                    message=f"Indexed {result.files_processed} file(s) · {result.chunks_created} chunks",
                )
            telemetry.record_usage(
                user_id=user["id"],
                username=user["username"],
                task_type="ingestion",
                provider=emb_cfg["provider"],
                model=emb_cfg["model"],
                total_tokens=result.chunks_created * 100,
                latency_ms=int((time.time() - t0) * 1000),
                space_id=space_id,
            )
            return IngestResponse(
                files_processed=result.files_processed,
                chunks_created=result.chunks_created,
                errors=result.errors,
                job_id=job["id"],
                status="completed",
                queued=False,
            )
        except Exception as e:
            telemetry.update_job(job["id"], status="failed", error=str(e), message=str(e))
            if not run_in_background:
                raise
            return IngestResponse(files_processed=0, chunks_created=0, errors=[str(e)], job_id=job["id"], status="failed")
        finally:
            shutil.rmtree(staging_dir, ignore_errors=True)

    if run_in_background:
        _spawn_background_task(_run_vector_job)
        return IngestResponse(
            files_processed=0,
            chunks_created=0,
            errors=[],
            job_id=job["id"],
            status="running",
            queued=True,
        )

    return await _run_vector_job()


@app.post("/api/documents/ingest-enhanced", response_model=EnhancedIngestResponse)
async def ingest_documents_enhanced(
    files: List[UploadFile] = File(...),
    space_id: str = Form("general"),
    doc_type: str = Form("reference"),
    chunk_size: int = Form(500),
    chunk_overlap: int = Form(50),
    use_atlas: bool = Form(True),
    extract_knowledge_graph: bool = Form(True),
    force_multimodal_reprocess: bool = Form(False),
    tags: str = Form(""),
    run_in_background: bool = Form(True),
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_space_access(user, space_id, "upload")
    parsed_tags = _parse_tags_csv(tags)
    label = files[0].filename if len(files) == 1 else f"{len(files)} files"
    job = telemetry.create_job(
        job_type="ingestion",
        title=f"Parsing & KG indexing {label} -> {space_id}",
        initiated_by=user["username"],
        space_id=space_id,
        total_items=len(files),
        message=f"Queued {len(files)} file(s) for background multimodal parsing & indexing...",
    )
    staging_dir = settings.upload_path / job["id"]
    staging_dir.mkdir(parents=True, exist_ok=True)
    saved_paths: List[Path] = []
    archived_by_name: Dict[str, Tuple[str, str]] = {}
    for file in files:
        safe_name = _safe_upload_filename(file.filename)
        raw = await file.read()
        file_path = staging_dir / safe_name
        file_path.write_bytes(raw)
        saved_paths.append(file_path)
        archived_by_name[safe_name] = documents_meta.archive_original_file(space_id, safe_name, raw)

    async def _run_enhanced_job() -> EnhancedIngestResponse:
        t0 = time.time()
        try:
            pipeline = _pipeline_for_space(space_id)
            emb_cfg = model_router.get_task_config_raw("embedding")
            telemetry.update_job(
                job["id"],
                progress=12.0,
                message=f"Parsing {label} with Atlas Omni-Parse...",
            )

            def _on_stage(prog) -> None:
                pct = max(12.0, min(95.0, float(getattr(prog, "progress", 0.25)) * 85.0 + 10.0))
                stage_msg = getattr(prog, "message", "") or f"{getattr(prog, 'stage', 'Processing')}..."
                telemetry.update_job(job["id"], progress=pct, message=stage_msg)

            result = await ingest_files_enhanced(
                file_paths=saved_paths,
                doc_type=doc_type,
                chunk_size=chunk_size,
                chunk_overlap=chunk_overlap,
                embedding_provider="openai" if (emb_cfg["provider"] == "openai" and emb_cfg["apiKey"]) else "local",
                progress_callback=_on_stage,
                use_atlas=use_atlas,
                extract_knowledge_graph=extract_knowledge_graph,
                force_multimodal_reprocess=force_multimodal_reprocess,
                pipeline=pipeline,
                space_id=space_id,
            )
            for doc_info in result.to_dict().get("documents", []):
                dname = Path(doc_info.get("file_path") or doc_info.get("name") or "").name
                did = doc_info.get("doc_id") or doc_info.get("id") or ""
                arch = archived_by_name.get(dname)
                if did:
                    documents_meta.upsert_document_meta(
                        did,
                        space_id,
                        dname,
                        original_file_path=arch[0] if arch else None,
                        mime_type=arch[1] if arch else None,
                        tags=parsed_tags if parsed_tags else None,
                    )
            if result.files_processed == 0 and result.errors:
                err_txt = "; ".join(result.errors[:2])
                telemetry.update_job(job["id"], progress=100.0, status="failed", error=err_txt, message=err_txt)
            else:
                telemetry.update_job(
                    job["id"],
                    processed_items=result.files_processed,
                    progress=100.0,
                    status="completed",
                    message=f"Indexed {result.files_processed} file(s) · {result.chunks_created} chunks · {result.knowledge_graph_entities} entities",
                )
            telemetry.record_usage(
                user_id=user["id"],
                username=user["username"],
                task_type="ingestion",
                provider=emb_cfg["provider"],
                model=emb_cfg["model"],
                total_tokens=result.chunks_created * 120,
                latency_ms=int((time.time() - t0) * 1000),
                space_id=space_id,
            )
            return EnhancedIngestResponse(
                files_processed=result.files_processed,
                chunks_created=result.chunks_created,
                multimodal_items_processed=result.multimodal_items_processed,
                knowledge_graph_entities=result.knowledge_graph_entities,
                errors=result.errors,
                processing_time=result.processing_time,
                documents=result.to_dict()["documents"],
                job_id=job["id"],
                status="completed",
                queued=False,
            )
        except Exception as e:
            telemetry.update_job(job["id"], status="failed", error=str(e), message=str(e))
            if not run_in_background:
                raise
            return EnhancedIngestResponse(errors=[str(e)], job_id=job["id"], status="failed")
        finally:
            shutil.rmtree(staging_dir, ignore_errors=True)

    if run_in_background:
        _spawn_background_task(_run_enhanced_job)
        return EnhancedIngestResponse(
            job_id=job["id"],
            status="running",
            queued=True,
        )

    return await _run_enhanced_job()


@app.post("/api/documents/ingest-folder", response_model=EnhancedIngestResponse)
async def ingest_folder(request: EnhancedIngestRequest, user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_space_access(user, request.space_id, "upload")
    if not request.folder_path:
        raise HTTPException(status_code=400, detail="folderPath is required")
    folder_path = Path(request.folder_path)
    if not folder_path.exists() or not folder_path.is_dir():
        raise HTTPException(status_code=400, detail=f"Folder not found: {request.folder_path}")

    job = telemetry.create_job(
        job_type="ingestion",
        title=f"Folder ingest ({folder_path.name}) -> {request.space_id}",
        initiated_by=user["username"],
        space_id=request.space_id,
        message=f"Scanning & parsing folder '{folder_path.name}' in background...",
    )

    async def _run_folder_job() -> EnhancedIngestResponse:
        try:
            pipeline = _pipeline_for_space(request.space_id)
            telemetry.update_job(job["id"], progress=10.0, message=f"Scanning & parsing files in {folder_path.name}...")

            def _on_stage(prog) -> None:
                pct = max(10.0, min(95.0, float(getattr(prog, "progress", 0.25)) * 85.0 + 10.0))
                stage_msg = getattr(prog, "message", "") or f"Indexing {folder_path.name}..."
                telemetry.update_job(job["id"], progress=pct, message=stage_msg)

            result = await ingest_folder_enhanced(
                folder_path=folder_path,
                doc_type=request.doc_type,
                chunk_size=request.chunk_size,
                chunk_overlap=request.chunk_overlap,
                embedding_provider="openai" if _has_openai_key() else "local",
                progress_callback=_on_stage,
                use_atlas=request.use_atlas,
                recursive=request.recursive,
                file_extensions=request.file_extensions,
                pipeline=pipeline,
                space_id=request.space_id,
            )
            telemetry.update_job(
                job["id"],
                processed_items=result.files_processed,
                total_items=max(result.files_processed, 1),
                progress=100.0,
                status="completed",
                message=f"Indexed {result.files_processed} file(s) from {folder_path.name} · {result.chunks_created} chunks",
            )
            return EnhancedIngestResponse(
                files_processed=result.files_processed,
                chunks_created=result.chunks_created,
                multimodal_items_processed=result.multimodal_items_processed,
                knowledge_graph_entities=result.knowledge_graph_entities,
                errors=result.errors,
                processing_time=result.processing_time,
                documents=result.to_dict()["documents"],
                job_id=job["id"],
                status="completed",
                queued=False,
            )
        except Exception as e:
            telemetry.update_job(job["id"], status="failed", error=str(e), message=str(e))
            if not request.run_in_background:
                raise
            return EnhancedIngestResponse(errors=[str(e)], job_id=job["id"], status="failed")

    if request.run_in_background:
        _spawn_background_task(_run_folder_job)
        return EnhancedIngestResponse(job_id=job["id"], status="running", queued=True)

    return await _run_folder_job()


@app.post("/api/documents/ingest-files", response_model=EnhancedIngestResponse)
async def ingest_file_paths(request: EnhancedIngestRequest, user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_space_access(user, request.space_id, "upload")
    if not request.file_paths:
        raise HTTPException(status_code=400, detail="filePaths is required")
    file_paths = [Path(fp) for fp in request.file_paths]
    for fp in file_paths:
        if not fp.exists():
            raise HTTPException(status_code=400, detail=f"File not found: {fp}")

    job = telemetry.create_job(
        job_type="ingestion",
        title=f"File paths ingest ({len(file_paths)} file(s)) -> {request.space_id}",
        initiated_by=user["username"],
        space_id=request.space_id,
        total_items=len(file_paths),
        message=f"Queued {len(file_paths)} file(s) for background parsing & indexing...",
    )

    async def _run_paths_job() -> EnhancedIngestResponse:
        try:
            pipeline = _pipeline_for_space(request.space_id)
            telemetry.update_job(job["id"], progress=10.0, message=f"Parsing {len(file_paths)} file(s)...")

            def _on_stage(prog) -> None:
                pct = max(10.0, min(95.0, float(getattr(prog, "progress", 0.25)) * 85.0 + 10.0))
                stage_msg = getattr(prog, "message", "") or "Processing files..."
                telemetry.update_job(job["id"], progress=pct, message=stage_msg)

            result = await ingest_files_enhanced(
                file_paths=file_paths,
                doc_type=request.doc_type,
                chunk_size=request.chunk_size,
                chunk_overlap=request.chunk_overlap,
                embedding_provider="openai" if _has_openai_key() else "local",
                progress_callback=_on_stage,
                use_atlas=request.use_atlas,
                extract_knowledge_graph=request.extract_knowledge_graph,
                force_multimodal_reprocess=request.force_multimodal_reprocess,
                pipeline=pipeline,
                space_id=request.space_id,
            )
            telemetry.update_job(
                job["id"],
                processed_items=result.files_processed,
                progress=100.0,
                status="completed",
                message=f"Indexed {result.files_processed} file(s) · {result.chunks_created} chunks",
            )
            return EnhancedIngestResponse(
                files_processed=result.files_processed,
                chunks_created=result.chunks_created,
                multimodal_items_processed=result.multimodal_items_processed,
                knowledge_graph_entities=result.knowledge_graph_entities,
                errors=result.errors,
                processing_time=result.processing_time,
                documents=result.to_dict()["documents"],
                job_id=job["id"],
                status="completed",
                queued=False,
            )
        except Exception as e:
            telemetry.update_job(job["id"], status="failed", error=str(e), message=str(e))
            if not request.run_in_background:
                raise
            return EnhancedIngestResponse(errors=[str(e)], job_id=job["id"], status="failed")

    if request.run_in_background:
        _spawn_background_task(_run_paths_job)
        return EnhancedIngestResponse(job_id=job["id"], status="running", queued=True)

    return await _run_paths_job()


@app.get("/api/documents/{document_id}/chunks")
async def get_document_chunks_endpoint(
    document_id: str,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    """RAGFlow-style Document Chunk Inspector (RBAC-enforced across ChromaDB & LightRAG spaces)."""
    info = _locate_document_and_chunks(document_id, user, permission="read")
    return {
        "documentId": info["documentId"],
        "documentName": info["documentName"],
        "spaceId": info["spaceId"],
        "engine": info["engine"],
        "totalChunks": len(info["chunks"]),
        "chunks": info["chunks"],
    }


@app.get("/api/documents/{document_id}/content")
async def get_document_content_endpoint(
    document_id: str,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    """In-App Document Viewer payload: metadata, tags, cached AI summary, original file flag & full text."""
    info = _locate_document_and_chunks(document_id, user, permission="read")
    meta = (
        documents_meta.get_document_meta(document_id)
        or documents_meta.find_document_meta_by_name(info["spaceId"], info["documentName"])
        or {}
    )
    orig_file, mime = documents_meta.resolve_original_file(document_id, info["spaceId"], info["documentName"])
    full_text = "\n\n".join(c["content"] for c in info["chunks"])
    if not full_text and orig_file and orig_file.suffix.lower() in {".txt", ".md", ".csv", ".tsv", ".json", ".py", ".ts", ".tsx", ".js", ".yaml", ".yml", ".html", ".xml", ".sql"}:
        try:
            full_text = orig_file.read_text(encoding="utf-8", errors="replace")[:120000]
        except Exception:
            pass
    return {
        "documentId": info["documentId"],
        "documentName": info["documentName"],
        "spaceId": info["spaceId"],
        "engine": info["engine"],
        "hasOriginalFile": bool(orig_file),
        "mimeType": mime,
        "tags": meta.get("tags", []),
        "summary": meta.get("summary", ""),
        "keyPoints": meta.get("keyPoints", []),
        "suggestedQuestions": meta.get("suggestedQuestions", []),
        "summaryModel": meta.get("summaryModel", ""),
        "summarizedAt": meta.get("summarizedAt"),
        "totalChunks": len(info["chunks"]),
        "fullText": full_text,
        "chunks": info["chunks"],
    }


@app.get("/api/documents/{document_id}/file")
async def get_document_original_file(
    document_id: str,
    download: bool = False,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    """Stream original uploaded file inline (PDF/Image/Text) or as download, strictly RBAC-checked."""
    info = _locate_document_and_chunks(document_id, user, permission="read")
    orig_file, mime = documents_meta.resolve_original_file(document_id, info["spaceId"], info["documentName"])
    if not orig_file or not orig_file.is_file():
        raise HTTPException(status_code=404, detail="Original binary file not archived for this document")
    disp = "attachment" if download else "inline"
    return FileResponse(
        orig_file,
        media_type=mime,
        headers={"Content-Disposition": f'{disp}; filename="{orig_file.name}"'},
    )


@app.put("/api/documents/{document_id}/tags")
async def update_document_tags_endpoint(
    document_id: str,
    req: UpdateDocumentTagsRequest,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    """Assign or update custom tags on a document (requires upload or admin permission on that space)."""
    info = _locate_document_and_chunks(document_id, user, permission="read")
    if not user.get("isSuperAdmin"):
        auth.assert_space_access(user, info["spaceId"], "upload")
    updated = documents_meta.upsert_document_meta(
        document_id,
        info["spaceId"],
        info["documentName"],
        tags=req.tags,
    )
    governance.record_audit_event(
        user_id=user["id"],
        username=user["username"],
        roles=user.get("roles"),
        action="document_tag_update",
        space_id=info["spaceId"],
        status="allowed",
        details=f"doc={info['documentName']}, tags={','.join(updated.get('tags', []))}",
    )
    return updated


@app.post("/api/documents/{document_id}/summarize")
async def summarize_document_endpoint(
    document_id: str,
    force: bool = False,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    """NotebookLM-style AI Document Summarizer: generates & caches Summary, Key Points, Suggested Questions & Tags."""
    info = _locate_document_and_chunks(document_id, user, permission="read")
    existing = documents_meta.get_document_meta(document_id)
    if existing and existing.get("summary") and not force:
        return existing

    full_text = "\n\n".join(c["content"] for c in info["chunks"])[:18000]
    if not full_text.strip():
        raise HTTPException(status_code=400, detail="Document has no extractable text to summarize")

    prompt = (
        f"Analyze the document '{info['documentName']}' below and return ONLY valid JSON with these exact keys:\n"
        '{\n'
        '  "summary": "2-4 sentence executive summary of the document",\n'
        '  "keyPoints": ["4 to 6 concise factual bullet takeaways with exact figures/dates when present"],\n'
        '  "suggestedQuestions": ["3 sharp questions a user should ask about this document"],\n'
        '  "suggestedTags": ["2 to 4 short lowercase kebab-case tags"]\n'
        '}\n\n'
        f"Document Content:\n{full_text}"
    )

    chat_cfg = model_router.get_task_config_raw("chat")
    used_model = chat_cfg["model"]
    parsed: Optional[Dict[str, Any]] = None
    try:
        res = await model_router.call_llm_task(
            "chat",
            [
                {"role": "system", "content": "You are a precise enterprise document analyst. Output strictly valid JSON."},
                {"role": "user", "content": prompt},
            ],
            user_id=user["id"],
            username=user["username"],
            space_id=info["spaceId"],
            temperature=0.1,
            max_tokens=700,
        )
        raw = (res.get("content") or "").strip()
        start_i = raw.find("{")
        end_i = raw.rfind("}")
        if start_i != -1 and end_i > start_i:
            parsed = json.loads(raw[start_i : end_i + 1])
            used_model = res.get("model") or used_model
    except Exception as e:
        logger.warning(f"LLM summarization unavailable for {document_id}, using extractive fallback: {e}")

    if not parsed or not parsed.get("summary"):
        parsed = documents_meta.extractive_fallback_summary(full_text, info["documentName"])
        used_model = "extractive-local"

    saved = documents_meta.save_document_summary(
        document_id,
        info["spaceId"],
        info["documentName"],
        summary=str(parsed.get("summary", "")),
        key_points=list(parsed.get("keyPoints") or []),
        suggested_questions=list(parsed.get("suggestedQuestions") or []),
        model=used_model,
        suggested_tags=list(parsed.get("suggestedTags") or []),
    )
    governance.record_audit_event(
        user_id=user["id"],
        username=user["username"],
        roles=user.get("roles"),
        action="document_summarize",
        space_id=info["spaceId"],
        model=used_model,
        status="allowed",
        details=f"Summarized {info['documentName']}",
    )
    return saved


@app.delete("/api/documents/{document_id}")
async def delete_document(document_id: str, user: Dict[str, Any] = Depends(auth.get_current_user)):
    deleted = False
    deleted_space = "general"
    for sp in auth.list_all_spaces():
        sid = sp["id"]
        pipeline = _pipeline_for_space(sid)
        if any(d["id"] == document_id for d in pipeline.list_documents()):
            auth.assert_space_access(user, sid, "delete")
            await pipeline.delete_document(document_id, delete_media_files=True)
            deleted = True
            deleted_space = sid
            break

    vs = get_vector_store()
    chroma_space = vs.get_document_space(document_id)
    if chroma_space is not None:
        auth.assert_space_access(user, chroma_space, "delete")
        if vs.delete_document(document_id):
            deleted = True
            deleted_space = chroma_space

    if not deleted:
        raise HTTPException(status_code=404, detail="Document not found")
    documents_meta.delete_document_meta(document_id)
    governance.record_audit_event(
        user_id=user["id"],
        username=user["username"],
        roles=user.get("roles"),
        action="document_delete",
        space_id=deleted_space,
        status="allowed",
        details=f"Deleted document {document_id}",
    )
    return {"success": True, "message": f"Document {document_id} deleted"}


@app.delete("/api/documents")
async def clear_all_documents(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_spaces")
    atlas_count = 0
    for sp in auth.list_all_spaces():
        atlas_count += await _pipeline_for_space(sp["id"]).clear_all()
    chroma_count = get_vector_store().clear_all()
    return {"success": True, "message": f"Cleared {atlas_count} ATLAS documents and {chroma_count} vector chunks"}


@app.delete("/api/cache")
async def clear_cache(user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_settings")
    count = clear_embedding_cache()
    return {"success": True, "message": f"Cleared {count} cached embeddings"}


@app.post("/api/test-connection", response_model=TestConnectionResponse)
async def test_connection(request: TestConnectionRequest, user: Dict[str, Any] = Depends(auth.get_current_user)):
    auth.assert_system_permission(user, "manage_settings")
    result = await test_openai_connection(request.api_key)
    return TestConnectionResponse(**result)


# ─── Space-Isolated ATLAS / LightRAG Query Endpoints ─────────────────────
def _extract_kg_citations(
    query: str,
    space_ids: List[str],
    allowed_doc_ids: Optional[List[str]] = None,
    top_k: int = 5,
) -> List[Dict[str, Any]]:
    """Extract verifiable, clickable document citations for Knowledge Graph queries via BM25 over space chunks."""
    from rag.reranker import score_bm25

    allowed_docs_set = set(allowed_doc_ids) if allowed_doc_ids is not None else None
    candidates: List[Dict[str, Any]] = []

    # 1. LightRAG text chunks inside authorized spaces
    for sid in space_ids:
        pipeline = _pipeline_for_space(sid)
        doc_name_map = {d["id"]: d["name"] for d in pipeline.list_documents()}
        kv_path = settings.data_path / "spaces" / sid / "lightrag" / "kv_store_text_chunks.json"
        if kv_path.is_file():
            try:
                raw_kv = json.loads(kv_path.read_text(encoding="utf-8"))
                for cid, entry in raw_kv.items():
                    if not isinstance(entry, dict):
                        continue
                    doc_id = str(entry.get("full_doc_id") or "")
                    if allowed_docs_set is not None and doc_id not in allowed_docs_set:
                        continue
                    content = str(entry.get("content") or "")
                    if not content.strip():
                        continue
                    src_name = doc_name_map.get(doc_id) or Path(str(entry.get("file_path") or "Document")).name
                    candidates.append(
                        {
                            "id": cid,
                            "content": content,
                            "metadata": {
                                "source_id": doc_id,
                                "source_name": src_name,
                                "space_id": sid,
                                "chunk_index": int(entry.get("chunk_order_index", 0)),
                            },
                        }
                    )
            except Exception:
                pass

    # 2. Also include ChromaDB BM25 hits in authorized spaces
    try:
        vs_hits = get_vector_store().bm25_search(
            query, top_k=top_k * 2, allowed_space_ids=space_ids, allowed_doc_ids=allowed_doc_ids
        )
        seen_ids = {c["id"] for c in candidates}
        for h in vs_hits:
            if h.get("id") not in seen_ids:
                candidates.append(h)
    except Exception:
        pass

    if not candidates:
        return []

    scores = score_bm25(query, candidates)
    max_s = max(scores, default=0.0) or 1.0
    scored = []
    for c, s in zip(candidates, scores):
        if s > 0:
            norm = min(round(s / max_s, 4), 1.0)
            scored.append({**c, "bm25_score": round(s, 4), "similarity": norm, "final_score": norm, "reranker_provider": "kg-bm25"})

    scored.sort(key=lambda x: x["bm25_score"], reverse=True)
    return [_format_citation(i, r) for i, r in enumerate(scored[:top_k], 1)]


async def _execute_atlas_query_across_spaces(
    query: str,
    space_ids: List[str],
    mode: str,
    system_prompt: Optional[str],
    vlm_enhanced: bool,
    user: Dict[str, Any],
    model_override: Optional[str] = None,
    allowed_doc_ids: Optional[List[str]] = None,
    on_status: Optional[Callable[[str, str, str], Awaitable[None]]] = None,
    on_token: Optional[Callable[[str], Awaitable[None]]] = None,
    on_citations: Optional[Callable[[List[Dict[str, Any]]], Awaitable[None]]] = None,
) -> Dict[str, Any]:
    async def emit_status(stage: str, label: str, detail: str = "") -> None:
        if on_status:
            try:
                await on_status(stage, label, detail)
            except Exception:
                pass

    chat_cfg_preview = model_router.get_task_config_raw("vision" if vlm_enhanced else "chat")
    active_model_name = model_override or chat_cfg_preview["model"]
    short_model_name = active_model_name.split("/")[-1] if active_model_name else "Atlas"

    is_meta = workspace_context.is_atlas_meta_question(query)
    await emit_status("retrieving", "Searching authorized spaces...", ", ".join(space_ids))
    populated_spaces = [sid for sid in space_ids if len(_pipeline_for_space(sid).list_documents()) > 0]
    citations = _extract_kg_citations(query, space_ids, allowed_doc_ids=allowed_doc_ids, top_k=5)
    if is_meta or not populated_spaces:
        # Answer directly via Hybrid Vector + Live Atlas Workspace Snapshot (handles both ChromaDB docs and Atlas meta/settings questions!)
        vec_results: List[Dict[str, Any]] = []
        if citations or get_vector_store().get_all_documents(allowed_space_ids=space_ids):
            await emit_status("reranking", "Re-ranking matching passages...", ", ".join(space_ids))
            vec_results, diag = await _retrieve_and_rerank_vector(
                query, space_ids, user, space_ids[0], allowed_doc_ids=allowed_doc_ids
            )
        if vec_results or is_meta:
            formatted_cits = [_format_citation(i, r) for i, r in enumerate(vec_results, 1)]
            if formatted_cits and on_citations:
                await on_citations(formatted_cits)
            detail_msg = (
                "Live workspace snapshot"
                if is_meta and not formatted_cits
                else f"{len(formatted_cits)} source{'s' if len(formatted_cits) != 1 else ''} + live workspace"
                if is_meta
                else f"{len(formatted_cits)} source{'s' if len(formatted_cits) != 1 else ''} matched"
            )
            await emit_status("thinking", f"Thinking with {short_model_name}...", detail_msg)
            rag_msgs = _build_rag_messages(
                query,
                vec_results,
                user=user,
                allowed_spaces=space_ids,
                model_override=model_override,
            )
            if on_token:
                chunks_acc: List[str] = []
                async for ev in model_router.stream_llm_task(
                    "chat",
                    rag_msgs,
                    user_id=user["id"],
                    username=user["username"],
                    space_id=space_ids[0],
                    model_override=model_override,
                ):
                    if isinstance(ev, dict):
                        ev_type = ev.get("type")
                        if ev_type == "content" and isinstance(ev.get("content"), str):
                            chunks_acc.append(ev["content"])
                            await on_token(ev["content"])
                        elif ev_type == "status" and ev.get("label"):
                            await emit_status(
                                str(ev.get("stage") or "thinking"),
                                str(ev.get("label")),
                                str(ev.get("detail") or ""),
                            )
                        elif ev_type == "error":
                            raise RuntimeError(ev.get("error") or "LLM streaming failed")
                    elif isinstance(ev, str):
                        chunks_acc.append(ev)
                        await on_token(ev)
                return {
                    "response": "".join(chunks_acc),
                    "citations": formatted_cits,
                    "multimodal_context": [],
                    "vision_input_images": [],
                    "queried_spaces": space_ids,
                    "streamed": True,
                }

            res = await model_router.call_llm_task(
                "chat",
                rag_msgs,
                user_id=user["id"],
                username=user["username"],
                space_id=space_ids[0],
                model_override=model_override,
            )
            return {
                "response": res["content"],
                "citations": formatted_cits,
                "multimodal_context": [],
                "vision_input_images": [],
                "queried_spaces": space_ids,
            }
        return {
            "response": "No indexed documents were found in the Knowledge Spaces you have access to.",
            "citations": [],
            "multimodal_context": [],
            "vision_input_images": [],
            "queried_spaces": [],
        }

    # Include live RBAC workspace snapshot in KG system prompt as well
    snapshot_block = workspace_context.build_live_workspace_snapshot(
        user, space_ids, active_model_override=model_override
    )
    system_prompt = f"{system_prompt}\n\n{snapshot_block}" if system_prompt else snapshot_block

    if citations and on_citations:
        await on_citations(citations)

    await emit_status("retrieving", "Refining query for Knowledge Graph...", ", ".join(populated_spaces))
    search_query = await model_router.enhance_query_for_retrieval(
        query, user_id=user["id"], username=user["username"], space_id=populated_spaces[0]
    )
    if allowed_doc_ids:
        doc_names = []
        for sid in populated_spaces:
            for d in _pipeline_for_space(sid).list_documents():
                if d["id"] in allowed_doc_ids:
                    doc_names.append(d["name"])
        if doc_names:
            search_query = f"[Focus strictly on document(s): {', '.join(doc_names)}] {search_query}"

    parts: List[str] = []
    all_mm: List[dict] = []
    all_imgs: List[dict] = []

    token = _request_model_override.set(model_override or None)
    try:
        for sid in populated_spaces:
            t0 = time.time()
            await emit_status(
                "thinking",
                f"Thinking with {short_model_name}...",
                f"Querying {sid} ({mode.upper()})",
            )
            pipeline = _pipeline_for_space(sid)
            await pipeline._ensure_lightrag_initialized()
            result = await pipeline.query(
                query=search_query,
                mode=mode,
                system_prompt=system_prompt,
                return_multimodal_context=True,
                vlm_enhanced=vlm_enhanced,
            )
            text = ""
            if hasattr(result.response, "__aiter__"):
                async for chunk in result.response:
                    text += chunk
            else:
                text = str(result.response)

            chat_cfg = model_router.get_task_config_raw("vision" if vlm_enhanced else "chat")
            used_model = model_override or chat_cfg["model"]
            telemetry.record_usage(
                user_id=user["id"],
                username=user["username"],
                task_type="vision" if vlm_enhanced else "chat",
                provider=chat_cfg["provider"],
                model=used_model,
                completion_tokens=len(text.split()),
                latency_ms=int((time.time() - t0) * 1000),
                space_id=sid,
            )

            parts.append(f"### Space: {sid}\n\n{text}" if len(populated_spaces) > 1 else text)
            all_mm.extend(result.multimodal_context or [])
            all_imgs.extend(_rewrite_vision_images(result.vision_input_images or []))
    finally:
        _request_model_override.reset(token)

    return {
        "response": "\n\n---\n\n".join(parts),
        "citations": citations,
        "multimodal_context": all_mm,
        "vision_input_images": all_imgs,
        "queried_spaces": populated_spaces,
    }


@app.post("/api/query", response_model=QueryWithContextResponse)
async def query_rag(request: ChatRequest, user: Dict[str, Any] = Depends(auth.get_current_user)):
    t0 = time.time()
    chat_cfg = model_router.get_task_config_raw("chat")
    active_model = request.model or chat_cfg["model"]

    blocked, rule = governance.check_prompt_injection(request.query)
    if blocked:
        governance.record_audit_event(
            user_id=user["id"],
            username=user["username"],
            roles=user.get("roles"),
            action="guardrail_block",
            space_id=request.space_id,
            mode=request.mode or "mix",
            model=active_model,
            query_preview=request.query,
            status="blocked",
            details=f"Prompt injection shield triggered ({rule})",
        )
        return QueryWithContextResponse(
            response="Request blocked by ATLAS Prompt Injection Shield. Please rephrase your question without instruction-override or permission-bypass directives.",
            metadata={"model": active_model, "tokens": 0, "latencyMs": 0, "mode": request.mode or "mix", "guardrail": rule},
        )

    allowed_spaces = _resolve_readable_spaces(user, request.space_id)
    if not allowed_spaces:
        return QueryWithContextResponse(
            response="You do not have read access to any Knowledge Space.",
            metadata={"model": active_model, "tokens": 0, "latencyMs": 0, "mode": request.mode},
        )
    allowed_doc_ids = _resolve_doc_scope_ids(allowed_spaces, request.document_ids, request.tags)
    effective_sys_prompt = governance.build_effective_system_prompt(request.system_prompt)
    res = await _execute_atlas_query_across_spaces(
        query=request.query,
        space_ids=allowed_spaces,
        mode=request.mode or "mix",
        system_prompt=effective_sys_prompt,
        vlm_enhanced=bool(request.vlm_enhanced),
        user=user,
        model_override=request.model,
        allowed_doc_ids=allowed_doc_ids,
    )
    citations = res.get("citations") or []
    governance.record_audit_event(
        user_id=user["id"],
        username=user["username"],
        roles=user.get("roles"),
        action="kg_query",
        space_id=request.space_id,
        mode=request.mode or "mix",
        model=active_model,
        query_preview=request.query,
        sources_count=len(citations) or len(res["queried_spaces"]),
        status="allowed",
        details=f"spaces={','.join(res['queried_spaces'])}, citations={len(citations)}",
    )
    return QueryWithContextResponse(
        response=res["response"],
        citations=citations,
        multimodal_context=res["multimodal_context"],
        vision_input_images=res["vision_input_images"],
        metadata={
            "model": active_model,
            "provider": chat_cfg["provider"],
            "tokens": len(res["response"].split()),
            "latencyMs": int((time.time() - t0) * 1000),
            "mode": request.mode or "mix",
            "spaces": res["queried_spaces"],
        },
    )


@app.post("/api/query/stream")
async def query_rag_stream(request: ChatRequest, user: Dict[str, Any] = Depends(auth.get_current_user)):
    chat_cfg = model_router.get_task_config_raw("chat")
    active_model = request.model or chat_cfg["model"]
    blocked, rule = governance.check_prompt_injection(request.query)
    allowed_spaces = [] if blocked else _resolve_readable_spaces(user, request.space_id)

    async def event_generator():
        t0 = time.time()
        try:
            if blocked:
                governance.record_audit_event(
                    user_id=user["id"],
                    username=user["username"],
                    roles=user.get("roles"),
                    action="guardrail_block",
                    space_id=request.space_id,
                    mode=request.mode or "mix",
                    model=active_model,
                    query_preview=request.query,
                    status="blocked",
                    details=f"Prompt injection shield triggered ({rule})",
                )
                msg = "Request blocked by ATLAS Prompt Injection Shield. Please rephrase your question without instruction-override or permission-bypass directives."
                yield f"data: {json.dumps({'type': 'content', 'content': msg})}\n\n"
                yield f"data: {json.dumps({'type': 'metadata', 'metadata': {'model': active_model, 'tokens': 0, 'latencyMs': 0, 'mode': request.mode or 'mix'}})}\n\n"
                yield f"data: {json.dumps({'type': 'done'})}\n\n"
                return

            if not allowed_spaces:
                yield f"data: {json.dumps({'type': 'content', 'content': 'You do not have read access to any Knowledge Space.'})}\n\n"
                yield f"data: {json.dumps({'type': 'done'})}\n\n"
                return

            allowed_doc_ids = _resolve_doc_scope_ids(allowed_spaces, request.document_ids, request.tags)
            effective_sys_prompt = governance.build_effective_system_prompt(request.system_prompt)
            queue: asyncio.Queue = asyncio.Queue()
            emitted_citations = False

            async def _on_status(stage: str, label: str, detail: str = "") -> None:
                await queue.put({"type": "status", "stage": stage, "label": label, "detail": detail})

            async def _on_token(tok: str) -> None:
                await queue.put({"type": "content", "content": tok})

            async def _on_citations(cits: List[Dict[str, Any]]) -> None:
                nonlocal emitted_citations
                if emitted_citations:
                    return
                emitted_citations = True
                for cit in cits:
                    await queue.put({"type": "citation", "citation": cit})

            async def _runner() -> None:
                try:
                    res = await _execute_atlas_query_across_spaces(
                        query=request.query,
                        space_ids=allowed_spaces,
                        mode=request.mode or "mix",
                        system_prompt=effective_sys_prompt,
                        vlm_enhanced=bool(request.vlm_enhanced),
                        user=user,
                        model_override=request.model,
                        allowed_doc_ids=allowed_doc_ids,
                        on_status=_on_status,
                        on_token=_on_token,
                        on_citations=_on_citations,
                    )
                    await queue.put({"type": "_result", "result": res})
                except Exception as exc:
                    await queue.put({"type": "_error", "error": str(exc)})

            runner_task = asyncio.create_task(_runner())
            res = None
            while True:
                item = await queue.get()
                if item.get("type") == "_result":
                    res = item["result"]
                    break
                if item.get("type") == "_error":
                    raise RuntimeError(item["error"])
                yield f"data: {json.dumps(item)}\n\n"
            await runner_task

            citations = res.get("citations") or []
            if not emitted_citations:
                for cit in citations:
                    yield f"data: {json.dumps({'type': 'citation', 'citation': cit})}\n\n"

            governance.record_audit_event(
                user_id=user["id"],
                username=user["username"],
                roles=user.get("roles"),
                action="kg_query",
                space_id=request.space_id,
                mode=request.mode or "mix",
                model=active_model,
                query_preview=request.query,
                sources_count=len(citations) or len(res["queried_spaces"]),
                status="allowed",
                details=f"stream=true, spaces={','.join(res['queried_spaces'])}, citations={len(citations)}",
            )
            if res["multimodal_context"]:
                yield f"data: {json.dumps({'type': 'multimodal_context', 'multimodalContext': res['multimodal_context']})}\n\n"
            if res["vision_input_images"]:
                yield f"data: {json.dumps({'type': 'vision_images', 'visionInputImages': res['vision_input_images']})}\n\n"

            text = res["response"]
            if not res.get("streamed"):
                for i in range(0, len(text), 28):
                    yield f"data: {json.dumps({'type': 'content', 'content': text[i:i+28]})}\n\n"
                    await asyncio.sleep(0.01)

            yield f"data: {json.dumps({'type': 'metadata', 'metadata': {'model': active_model, 'provider': chat_cfg['provider'], 'tokens': len(text.split()), 'latencyMs': int((time.time() - t0) * 1000), 'mode': request.mode or 'mix', 'spaces': res['queried_spaces']}})}\n\n"
            yield f"data: {json.dumps({'type': 'done'})}\n\n"
        except Exception as e:
            yield f"data: {json.dumps({'type': 'error', 'error': str(e)})}\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive", "X-Accel-Buffering": "no"},
    )


@app.post("/api/query/multimodal-upload", response_model=QueryWithContextResponse)
async def query_multimodal_upload(
    query: str = Form(...),
    mode: str = Form("mix"),
    space_id: str = Form("all"),
    files: List[UploadFile] = File(default=[]),
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    t0 = time.time()
    allowed_spaces = _resolve_readable_spaces(user, space_id)
    if not allowed_spaces:
        raise HTTPException(status_code=403, detail="No readable Knowledge Space available")

    target_space = next((s for s in allowed_spaces if len(_pipeline_for_space(s).list_documents()) > 0), allowed_spaces[0])
    saved_paths: List[Path] = []
    multimodal_content: List[Dict[str, Any]] = []
    try:
        for f in files:
            safe_name = f"mm_{uuid.uuid4().hex[:8]}_{_safe_upload_filename(f.filename)}"
            p = settings.upload_path / safe_name
            raw = await f.read()
            p.write_bytes(raw)
            saved_paths.append(p)
            ext = p.suffix.lower()
            if ext in {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"}:
                multimodal_content.append({"type": "image", "img_path": str(p), "image_caption": [f.filename or safe_name]})
            elif ext in {".csv", ".tsv"}:
                multimodal_content.append({"type": "table", "table_data": raw.decode("utf-8", errors="replace")[:8000], "table_caption": [f.filename or safe_name]})
            elif ext in {".tex", ".latex"}:
                multimodal_content.append({"type": "equation", "latex": raw.decode("utf-8", errors="replace")[:4000]})
            else:
                multimodal_content.append({"type": "generic", "content": raw.decode("utf-8", errors="replace")[:8000]})

        pipeline = _pipeline_for_space(target_space)
        await pipeline._ensure_lightrag_initialized()
        response = await pipeline.query_with_multimodal(query=query, multimodal_content=multimodal_content, mode=mode)
        text = str(response)
        v_cfg = model_router.get_task_config_raw("vision")
        return QueryWithContextResponse(
            response=text,
            metadata={"model": v_cfg["model"], "provider": v_cfg["provider"], "tokens": len(text.split()), "latencyMs": int((time.time() - t0) * 1000), "mode": mode, "spaces": [target_space]},
        )
    finally:
        for p in saved_paths:
            if p.exists():
                p.unlink()


@app.get("/api/media/{rel_path:path}")
async def serve_parsed_media(rel_path: str):
    spaces_root = (settings.data_path / "spaces").resolve()
    target = (spaces_root / rel_path).resolve()
    if not str(target).startswith(str(spaces_root)) or not target.is_file():
        raise HTTPException(status_code=404, detail="Media file not found")
    return FileResponse(target)


@app.post("/api/atlas/process-preprocessed")
async def process_preprocessed_output(
    request: ProcessPreprocessedRequest,
    user: Dict[str, Any] = Depends(auth.get_current_user),
):
    auth.assert_space_access(user, request.space_id, "upload")
    pipeline = _pipeline_for_space(request.space_id)
    content_list, doc_id = await pipeline.process_preprocessed_output(
        output_dir=request.output_dir,
        file_path=request.file_path,
        file_stem=request.file_stem,
        parse_method=request.parse_method,
        force_multimodal_reprocess=request.force_multimodal_reprocess,
    )
    return {"success": True, "docId": doc_id, "contentBlocks": len(content_list)}
