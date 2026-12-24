"""
Multi-Provider, Task-Specific Model Router & Smart Retrieval Engine for ATLAS.

Allows independent Provider + Model + Base URL + API Key selection for every RAG task:
  - chat       : Answer generation / synthesis
  - embedding  : Document & query vectorization
  - retrieval  : Query rewriting, HyDE expansion, and LightRAG KG extraction
  - reranker   : Re-arranging retrieved chunks (Local CrossEncoder / Cohere / Jina / LLM / None)
  - vision     : Multimodal image/chart VLM analysis

Persisted locally in backend/data/atlas.db (zero external services).
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
import urllib.error
import urllib.request
from typing import Any, AsyncGenerator, Dict, List, Optional, Tuple

from openai import AsyncOpenAI, OpenAI

from auth import get_db
from config import settings
from rag.embeddings import cache as embedding_cache, get_embedding_cache_key
from rag.reranker import rerank_results as local_cross_encoder_rerank
import telemetry

logger = logging.getLogger(__name__)

TASK_TYPES = ("chat", "embedding", "retrieval", "reranker", "vision")

LOCAL_NO_KEY_PROVIDERS = {"local", "ollama", "lmstudio", "vllm", "none", "llm"}

PROVIDER_DEFAULT_URLS: Dict[str, str] = {
    "openai": "https://api.openai.com/v1",
    "anthropic": "https://api.anthropic.com/v1",
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai/",
    "ollama": "http://localhost:11434/v1",
    "lmstudio": "http://localhost:1234/v1",
    "vllm": "http://localhost:8001/v1",
    "nvidia": "https://integrate.api.nvidia.com/v1",
    "groq": "https://api.groq.com/openai/v1",
    "openrouter": "https://openrouter.ai/api/v1",
    "deepseek": "https://api.deepseek.com/v1",
    "mistral": "https://api.mistral.ai/v1",
    "together": "https://api.together.xyz/v1",
    "fireworks": "https://api.fireworks.ai/inference/v1",
    "xai": "https://api.x.ai/v1",
    "perplexity": "https://api.perplexity.ai",
    "cerebras": "https://api.cerebras.ai/v1",
    "sambanova": "https://api.sambanova.ai/v1",
    "cohere": "https://api.cohere.com/v2",
    "jina": "https://api.jina.ai/v1",
    "voyage": "https://api.voyageai.com/v1",
}

PROVIDER_CATALOG: Dict[str, Dict[str, Any]] = {
    "chat": {
        "providers": [
            {"id": "openai", "label": "OpenAI", "models": ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1", "o3-mini"]},
            {"id": "anthropic", "label": "Anthropic Claude", "models": ["claude-3-5-sonnet-latest", "claude-3-5-haiku-latest", "claude-3-7-sonnet-latest"]},
            {"id": "gemini", "label": "Google Gemini", "models": ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"]},
            {"id": "ollama", "label": "Ollama (Local)", "models": ["llama3.2", "qwen2.5:7b", "mistral", "deepseek-r1:8b", "gemma3:4b"]},
            {"id": "lmstudio", "label": "LM Studio (Local)", "models": ["local-model", "qwen2.5-7b-instruct", "llama-3.2-3b-instruct", "deepseek-r1-distill-qwen-7b"]},
            {"id": "nvidia", "label": "NVIDIA NIM", "models": ["meta/llama-3.3-70b-instruct", "nvidia/llama-3.1-nemotron-70b-instruct", "deepseek-ai/deepseek-r1", "qwen/qwen2.5-72b-instruct", "mistralai/mistral-large-2-instruct"]},
            {"id": "groq", "label": "Groq (Ultra-Fast)", "models": ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "meta-llama/llama-4-scout-17b-16e-instruct", "qwen-qwq-32b", "deepseek-r1-distill-llama-70b"]},
            {"id": "openrouter", "label": "OpenRouter", "models": ["openai/gpt-4o-mini", "anthropic/claude-3.5-sonnet", "google/gemini-2.5-flash", "deepseek/deepseek-r1", "meta-llama/llama-3.3-70b-instruct"]},
            {"id": "deepseek", "label": "DeepSeek", "models": ["deepseek-chat", "deepseek-reasoner"]},
            {"id": "mistral", "label": "Mistral AI", "models": ["mistral-large-latest", "mistral-small-latest", "codestral-latest"]},
            {"id": "together", "label": "Together AI", "models": ["meta-llama/Llama-3.3-70B-Instruct-Turbo", "Qwen/Qwen2.5-72B-Instruct-Turbo", "deepseek-ai/DeepSeek-R1"]},
            {"id": "fireworks", "label": "Fireworks AI", "models": ["accounts/fireworks/models/llama-v3p3-70b-instruct", "accounts/fireworks/models/deepseek-r1", "accounts/fireworks/models/qwen2p5-72b-instruct"]},
            {"id": "xai", "label": "xAI (Grok)", "models": ["grok-3", "grok-3-mini", "grok-2-latest"]},
            {"id": "perplexity", "label": "Perplexity", "models": ["sonar", "sonar-pro", "sonar-reasoning-pro"]},
            {"id": "cerebras", "label": "Cerebras (Ultra-Fast)", "models": ["llama-3.3-70b", "llama3.1-8b", "qwen-3-32b"]},
            {"id": "sambanova", "label": "SambaNova", "models": ["Meta-Llama-3.3-70B-Instruct", "DeepSeek-R1", "Qwen2.5-72B-Instruct"]},
            {"id": "vllm", "label": "vLLM / Local OpenAI Server", "models": ["default"]},
            {"id": "custom", "label": "Custom OpenAI-Compatible", "models": []},
        ]
    },
    "embedding": {
        "providers": [
            {"id": "local", "label": "Local SentenceTransformers (Free)", "models": ["intfloat/multilingual-e5-base", "intfloat/multilingual-e5-small", "BAAI/bge-m3", "intfloat/multilingual-e5-large", "BAAI/bge-base-en-v1.5", "Snowflake/snowflake-arctic-embed-m-v1.5", "BAAI/bge-large-en-v1.5", "BAAI/bge-small-en-v1.5", "all-MiniLM-L6-v2"]},
            {"id": "openai", "label": "OpenAI", "models": ["text-embedding-3-small", "text-embedding-3-large", "text-embedding-ada-002"]},
            {"id": "ollama", "label": "Ollama (Local)", "models": ["nomic-embed-text", "mxbai-embed-large", "bge-m3", "snowflake-arctic-embed"]},
            {"id": "lmstudio", "label": "LM Studio (Local)", "models": ["text-embedding-nomic-embed-text-v1.5", "text-embedding-bge-small-en-v1.5"]},
            {"id": "nvidia", "label": "NVIDIA NIM", "models": ["nvidia/nv-embedqa-e5-v5", "nvidia/llama-3.2-nv-embedqa-1b-v2", "baai/bge-m3"]},
            {"id": "gemini", "label": "Google Gemini", "models": ["text-embedding-004"]},
            {"id": "mistral", "label": "Mistral AI", "models": ["mistral-embed"]},
            {"id": "voyage", "label": "Voyage AI", "models": ["voyage-3.5", "voyage-3-large", "voyage-code-3", "voyage-finance-2"]},
            {"id": "jina", "label": "Jina AI", "models": ["jina-embeddings-v3", "jina-embeddings-v2-base-en"]},
            {"id": "cohere", "label": "Cohere", "models": ["embed-v4.0", "embed-english-v3.0", "embed-multilingual-v3.0"]},
            {"id": "together", "label": "Together AI", "models": ["BAAI/bge-large-en-v1.5", "togethercomputer/m2-bert-80M-8k-retrieval"]},
            {"id": "fireworks", "label": "Fireworks AI", "models": ["nomic-ai/nomic-embed-text-v1.5"]},
            {"id": "openrouter", "label": "OpenRouter", "models": ["openai/text-embedding-3-small", "openai/text-embedding-3-large"]},
            {"id": "vllm", "label": "vLLM / Local OpenAI Server", "models": ["BAAI/bge-small-en-v1.5"]},
            {"id": "custom", "label": "Custom OpenAI-Compatible", "models": []},
        ]
    },
    "retrieval": {
        "providers": [
            {"id": "openai", "label": "OpenAI", "models": ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4o"]},
            {"id": "gemini", "label": "Google Gemini", "models": ["gemini-2.5-flash", "gemini-2.0-flash"]},
            {"id": "anthropic", "label": "Anthropic Claude", "models": ["claude-3-5-haiku-latest", "claude-3-5-sonnet-latest"]},
            {"id": "ollama", "label": "Ollama (Local)", "models": ["qwen2.5:7b", "llama3.2", "phi4-mini"]},
            {"id": "lmstudio", "label": "LM Studio (Local)", "models": ["local-model", "qwen2.5-7b-instruct", "llama-3.2-3b-instruct"]},
            {"id": "nvidia", "label": "NVIDIA NIM", "models": ["meta/llama-3.3-70b-instruct", "meta/llama-3.1-8b-instruct", "qwen/qwen2.5-7b-instruct"]},
            {"id": "groq", "label": "Groq (Ultra-Fast)", "models": ["llama-3.1-8b-instant", "llama-3.3-70b-versatile"]},
            {"id": "openrouter", "label": "OpenRouter", "models": ["openai/gpt-4o-mini", "google/gemini-2.5-flash", "meta-llama/llama-3.3-70b-instruct"]},
            {"id": "deepseek", "label": "DeepSeek", "models": ["deepseek-chat"]},
            {"id": "mistral", "label": "Mistral AI", "models": ["mistral-small-latest", "mistral-large-latest"]},
            {"id": "together", "label": "Together AI", "models": ["meta-llama/Llama-3.3-70B-Instruct-Turbo", "meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo"]},
            {"id": "fireworks", "label": "Fireworks AI", "models": ["accounts/fireworks/models/llama-v3p1-8b-instruct", "accounts/fireworks/models/llama-v3p3-70b-instruct"]},
            {"id": "xai", "label": "xAI (Grok)", "models": ["grok-3-mini", "grok-2-latest"]},
            {"id": "cerebras", "label": "Cerebras (Ultra-Fast)", "models": ["llama3.1-8b", "llama-3.3-70b"]},
            {"id": "sambanova", "label": "SambaNova", "models": ["Meta-Llama-3.3-70B-Instruct", "Meta-Llama-3.1-8B-Instruct"]},
            {"id": "vllm", "label": "vLLM / Local OpenAI Server", "models": ["default"]},
            {"id": "custom", "label": "Custom OpenAI-Compatible", "models": []},
        ]
    },
    "reranker": {
        "providers": [
            {"id": "local", "label": "Local Cross-Encoder (Free)", "models": ["jinaai/jina-reranker-v2-base-multilingual", "BAAI/bge-reranker-v2-m3", "BAAI/bge-reranker-base", "BAAI/bge-reranker-large", "cross-encoder/ms-marco-MiniLM-L-12-v2", "cross-encoder/ms-marco-MiniLM-L-6-v2"]},
            {"id": "cohere", "label": "Cohere Rerank API", "models": ["rerank-v3.5", "rerank-english-v3.0", "rerank-multilingual-v3.0"]},
            {"id": "jina", "label": "Jina Reranker API", "models": ["jina-reranker-v2-base-multilingual", "jina-reranker-v1-base-en"]},
            {"id": "voyage", "label": "Voyage AI Rerank", "models": ["rerank-2", "rerank-2-lite"]},
            {"id": "nvidia", "label": "NVIDIA NIM Rerank", "models": ["nvidia/llama-3.2-nv-rerankqa-1b-v2", "nvidia/nv-rerankqa-mistral-4b-v3"]},
            {"id": "together", "label": "Together AI Rerank", "models": ["Salesforce/Llama-Rank-V1"]},
            {"id": "llm", "label": "LLM Re-arranger (uses Retrieval model)", "models": ["retrieval-llm"]},
            {"id": "none", "label": "Disabled (Hybrid RRF only)", "models": ["none"]},
        ]
    },
    "vision": {
        "providers": [
            {"id": "openai", "label": "OpenAI Vision", "models": ["gpt-4o", "gpt-4o-mini", "gpt-4.1"]},
            {"id": "gemini", "label": "Google Gemini Vision", "models": ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"]},
            {"id": "anthropic", "label": "Anthropic Vision", "models": ["claude-3-5-sonnet-latest", "claude-3-7-sonnet-latest"]},
            {"id": "ollama", "label": "Ollama Vision (Local)", "models": ["qwen2.5vl", "llama3.2-vision", "llava"]},
            {"id": "lmstudio", "label": "LM Studio Vision (Local)", "models": ["local-model", "qwen2.5-vl-7b-instruct", "llava-v1.6-mistral-7b"]},
            {"id": "nvidia", "label": "NVIDIA NIM Vision", "models": ["meta/llama-3.2-90b-vision-instruct", "meta/llama-3.2-11b-vision-instruct", "nvidia/neva-22b"]},
            {"id": "groq", "label": "Groq Vision", "models": ["meta-llama/llama-4-scout-17b-16e-instruct", "llama-3.2-90b-vision-preview"]},
            {"id": "openrouter", "label": "OpenRouter Vision", "models": ["openai/gpt-4o", "google/gemini-2.5-flash", "anthropic/claude-3.5-sonnet"]},
            {"id": "mistral", "label": "Mistral Pixtral", "models": ["pixtral-large-latest", "pixtral-12b-2409"]},
            {"id": "together", "label": "Together AI Vision", "models": ["meta-llama/Llama-3.2-90B-Vision-Instruct-Turbo", "Qwen/Qwen2-VL-72B-Instruct"]},
            {"id": "fireworks", "label": "Fireworks Vision", "models": ["accounts/fireworks/models/llama-v3p2-90b-vision-instruct"]},
            {"id": "xai", "label": "xAI Grok Vision", "models": ["grok-2-vision-latest"]},
            {"id": "sambanova", "label": "SambaNova Vision", "models": ["Llama-3.2-90B-Vision-Instruct"]},
            {"id": "vllm", "label": "vLLM Vision (Local)", "models": ["default"]},
            {"id": "custom", "label": "Custom OpenAI-Compatible", "models": []},
        ]
    },
}


def init_model_router_db() -> None:
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS model_routing (
                task_type TEXT PRIMARY KEY,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                base_url TEXT NOT NULL DEFAULT '',
                api_key TEXT NOT NULL DEFAULT '',
                temperature REAL NOT NULL DEFAULT 0.1,
                max_tokens INTEGER NOT NULL DEFAULT 1000,
                dimensions INTEGER NOT NULL DEFAULT 1536,
                extra_json TEXT NOT NULL DEFAULT '{}'
            );

            CREATE TABLE IF NOT EXISTS smart_retrieval_settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                enable_query_rewrite INTEGER NOT NULL DEFAULT 0,
                enable_hyde INTEGER NOT NULL DEFAULT 0,
                enable_reranking INTEGER NOT NULL DEFAULT 1,
                enable_hybrid_search INTEGER NOT NULL DEFAULT 1,
                hybrid_alpha REAL NOT NULL DEFAULT 0.7,
                enable_diversity INTEGER NOT NULL DEFAULT 1,
                diversity_lambda REAL NOT NULL DEFAULT 0.72,
                min_rerank_score REAL NOT NULL DEFAULT 0.15,
                max_chunks_per_doc INTEGER NOT NULL DEFAULT 3,
                top_k INTEGER NOT NULL DEFAULT 12,
                rerank_top_k INTEGER NOT NULL DEFAULT 5,
                similarity_threshold REAL NOT NULL DEFAULT 0.0
            );

            CREATE TABLE IF NOT EXISTS fetched_provider_models (
                provider TEXT NOT NULL,
                task_type TEXT NOT NULL,
                models_json TEXT NOT NULL DEFAULT '[]',
                updated_at TEXT NOT NULL DEFAULT '',
                PRIMARY KEY (provider, task_type)
            );
            """
        )

        # Safe column migration for existing databases
        sr_cols = {row["name"] for row in conn.execute("PRAGMA table_info(smart_retrieval_settings)").fetchall()}
        migrations = [
            ("enable_hybrid_search", "INTEGER NOT NULL DEFAULT 1"),
            ("hybrid_alpha", "REAL NOT NULL DEFAULT 0.7"),
            ("enable_diversity", "INTEGER NOT NULL DEFAULT 1"),
            ("diversity_lambda", "REAL NOT NULL DEFAULT 0.72"),
            ("min_rerank_score", "REAL NOT NULL DEFAULT 0.15"),
            ("max_chunks_per_doc", "INTEGER NOT NULL DEFAULT 3"),
        ]
        for col_name, col_def in migrations:
            if col_name not in sr_cols:
                conn.execute(f"ALTER TABLE smart_retrieval_settings ADD COLUMN {col_name} {col_def}")

        # Seed defaults from current Settings if empty
        has_openai = bool(settings.OPENAI_API_KEY and settings.OPENAI_API_KEY != "sk-your-key-here")
        default_tasks = [
            ("chat", "openai", settings.GENERATION_MODEL, "", "", settings.TEMPERATURE, settings.MAX_TOKENS, 0),
            (
                "embedding",
                "openai" if has_openai else "local",
                settings.EMBEDDING_MODEL if has_openai else settings.LOCAL_EMBEDDING_MODEL,
                "",
                "",
                0.0,
                0,
                1536 if has_openai else settings.LOCAL_EMBEDDING_DIMENSIONS,
            ),
            ("retrieval", "openai", settings.GENERATION_MODEL, "", "", 0.0, 600, 0),
            ("reranker", "local", settings.RERANKER_MODEL, "", "", 0.0, 0, 0),
            ("vision", "openai", "gpt-4o", "", "", 0.1, 1200, 0),
        ]
        for row in default_tasks:
            conn.execute(
                """
                INSERT OR IGNORE INTO model_routing
                  (task_type, provider, model, base_url, api_key, temperature, max_tokens, dimensions)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                row,
            )

        conn.execute(
            """
            INSERT OR IGNORE INTO smart_retrieval_settings
              (id, enable_query_rewrite, enable_hyde, enable_reranking, top_k, rerank_top_k, similarity_threshold)
            VALUES (1, 0, 0, 1, ?, ?, ?)
            """,
            (settings.TOP_K, settings.RERANK_TOP_K, settings.SIMILARITY_THRESHOLD),
        )


def _resolve_api_key(row_key: str, provider: str) -> str:
    if row_key and row_key.strip():
        return row_key.strip()
    if provider == "openai":
        env_key = (settings.OPENAI_API_KEY or "").strip()
        return "" if env_key == "sk-your-key-here" else env_key
    if provider in ("ollama", "lmstudio", "vllm"):
        return provider
    return ""


def get_task_config_raw(task_type: str) -> Dict[str, Any]:
    with get_db() as conn:
        r = conn.execute("SELECT * FROM model_routing WHERE task_type = ?", (task_type,)).fetchone()
        if not r:
            return {
                "taskType": task_type,
                "provider": "openai",
                "model": settings.GENERATION_MODEL,
                "baseUrl": "",
                "apiKey": _resolve_api_key("", "openai"),
                "temperature": 0.1,
                "maxTokens": 1000,
                "dimensions": 1536,
            }
        return {
            "taskType": r["task_type"],
            "provider": r["provider"],
            "model": r["model"],
            "baseUrl": r["base_url"] or PROVIDER_DEFAULT_URLS.get(r["provider"], ""),
            "apiKey": _resolve_api_key(r["api_key"], r["provider"]),
            "hasCustomKey": bool(r["api_key"] and r["api_key"].strip()),
            "temperature": float(r["temperature"]),
            "maxTokens": int(r["max_tokens"]),
            "dimensions": int(r["dimensions"]),
        }


def get_smart_retrieval_config() -> Dict[str, Any]:
    with get_db() as conn:
        r = conn.execute("SELECT * FROM smart_retrieval_settings WHERE id = 1").fetchone()
        if not r:
            return {
                "enableQueryRewrite": False,
                "enableHyde": False,
                "enableReranking": True,
                "enableHybridSearch": True,
                "hybridAlpha": 0.7,
                "enableDiversity": True,
                "diversityLambda": 0.72,
                "minRerankScore": 0.15,
                "maxChunksPerDoc": 3,
                "topK": settings.TOP_K,
                "rerankTopK": settings.RERANK_TOP_K,
                "similarityThreshold": settings.SIMILARITY_THRESHOLD,
            }
        return {
            "enableQueryRewrite": bool(r["enable_query_rewrite"]),
            "enableHyde": bool(r["enable_hyde"]),
            "enableReranking": bool(r["enable_reranking"]),
            "enableHybridSearch": bool(r["enable_hybrid_search"]),
            "hybridAlpha": float(r["hybrid_alpha"]),
            "enableDiversity": bool(r["enable_diversity"]),
            "diversityLambda": float(r["diversity_lambda"]),
            "minRerankScore": float(r["min_rerank_score"]),
            "maxChunksPerDoc": int(r["max_chunks_per_doc"]),
            "topK": int(r["top_k"]),
            "rerankTopK": int(r["rerank_top_k"]),
            "similarityThreshold": float(r["similarity_threshold"]),
        }


def _parse_models_payload(payload: Any) -> List[Dict[str, Any]]:
    """Normalize provider /models JSON responses (OpenAI {data:[...]}, Gemini {models:[...]}, Together [...])."""
    items: List[Any] = []
    if isinstance(payload, list):
        items = payload
    elif isinstance(payload, dict):
        if isinstance(payload.get("data"), list):
            items = payload["data"]
        elif isinstance(payload.get("models"), list):
            items = payload["models"]
    out: List[Dict[str, Any]] = []
    seen = set()
    for item in items:
        if isinstance(item, str):
            mid = item.strip()
            meta: Dict[str, Any] = {}
        elif isinstance(item, dict):
            mid = str(item.get("id") or item.get("name") or "").strip()
            if mid.startswith("models/"):
                mid = mid[len("models/"):]
            meta = item
        else:
            continue
        if mid and mid not in seen:
            seen.add(mid)
            out.append({"id": mid, "meta": meta})
    return out


def _filter_models_for_task(
    entries: List[Dict[str, Any]],
    task_type: str,
    provider: str,
) -> List[Dict[str, Any]]:
    """Filter fetched live models to match the selected task without hiding everything if none match."""
    if not entries:
        return []

    def _is_embed(mid: str, meta: Dict[str, Any]) -> bool:
        low = mid.lower()
        methods = [str(m).lower() for m in (meta.get("supportedGenerationMethods") or meta.get("endpoints") or [])]
        if any("embed" in m for m in methods):
            return True
        if str(meta.get("type", "")).lower() == "embedding":
            return True
        return any(k in low for k in ("embed", "bge-", "bge_", "e5-", "nomic", "mxbai", "arctic-embed", "minilm", "voyage"))

    def _is_rerank(mid: str, meta: Dict[str, Any]) -> bool:
        low = mid.lower()
        endpoints = [str(m).lower() for m in (meta.get("endpoints") or [])]
        if any("rerank" in e for e in endpoints):
            return True
        if str(meta.get("type", "")).lower() == "rerank":
            return True
        return any(k in low for k in ("rerank", "rank", "cross-encoder"))

    def _is_non_chat_utility(mid: str) -> bool:
        low = mid.lower()
        return any(
            k in low
            for k in (
                "embed", "rerank", "tts", "whisper", "dall-e", "moderation",
                "transcribe", "realtime", "audio", "sora", "babbage", "davinci",
                "imagen", "veo", "aqa", "gecko",
            )
        )

    if task_type == "embedding":
        filtered = [e for e in entries if _is_embed(e["id"], e["meta"])]
        return filtered or entries

    if task_type == "reranker":
        filtered = [e for e in entries if _is_rerank(e["id"], e["meta"])]
        return filtered or entries

    if task_type in ("chat", "retrieval", "vision"):
        # For Gemini, require generateContent if metadata specifies supportedGenerationMethods
        if provider == "gemini":
            gen = [
                e for e in entries
                if not e["meta"].get("supportedGenerationMethods")
                or "generateContent" in e["meta"].get("supportedGenerationMethods", [])
            ]
            entries = gen or entries
        filtered = [e for e in entries if not _is_non_chat_utility(e["id"])]
        return filtered or entries

    return entries


def _resolve_key_for_fetch(provider: str, task_type: str, incoming_key: Optional[str]) -> str:
    if incoming_key and incoming_key.strip():
        return incoming_key.strip()
    # Check saved key on the same task first, then any other task using this provider
    task_cfg = get_task_config_raw(task_type)
    if task_cfg.get("provider") == provider and task_cfg.get("apiKey"):
        return task_cfg["apiKey"]
    for t in TASK_TYPES:
        cfg = get_task_config_raw(t)
        if cfg.get("provider") == provider and cfg.get("apiKey"):
            return cfg["apiKey"]
    if provider == "openai":
        env_key = (settings.OPENAI_API_KEY or "").strip()
        return "" if env_key == "sk-your-key-here" else env_key
    return ""


def fetch_provider_models_sync(
    provider: str,
    task_type: str = "chat",
    api_key: Optional[str] = None,
    base_url: Optional[str] = None,
) -> Dict[str, Any]:
    """Fetch live available models directly from the provider API (zero hardcoded guesses)."""
    prov = (provider or "").strip().lower()
    t0 = time.time()

    if prov == "none":
        return {"success": True, "provider": prov, "models": [{"id": "none", "label": "Disabled (Hybrid RRF + BM25)"}], "message": "Reranking disabled"}

    if prov == "llm":
        return {"success": True, "provider": prov, "models": [{"id": "retrieval-llm", "label": "Use configured Retrieval LLM"}], "message": "Uses your Retrieval LLM"}

    if prov == "local":
        from rag import local_models
        all_local = local_models.list_local_models()
        downloaded = [
            {
                "id": m["id"],
                "label": f"{m['id']} ({m['diskSizeMb']} MB · {m['languages']})",
                "dimensions": m.get("dimensions", 0),
            }
            for m in all_local
            if m["taskType"] == task_type and m["status"] == "downloaded"
        ]
        if not downloaded:
            return {
                "success": True,
                "provider": prov,
                "models": [],
                "message": f"No local {task_type} models downloaded yet. Download one in Local Model Manager below.",
            }
        return {
            "success": True,
            "provider": prov,
            "models": downloaded,
            "message": f"Found {len(downloaded)} downloaded local {task_type} model(s)",
        }

    resolved_key = _resolve_key_for_fetch(prov, task_type, api_key)
    needs_key = prov not in LOCAL_NO_KEY_PROVIDERS
    if needs_key and not resolved_key:
        return {
            "success": False,
            "provider": prov,
            "models": [],
            "error": "Enter your API key first, then click Fetch Models.",
        }

    resolved_base = (base_url or "").strip().rstrip("/") or PROVIDER_DEFAULT_URLS.get(prov, "").rstrip("/")

    try:
        if prov == "ollama":
            tags_url = (resolved_base[:-3] if resolved_base.endswith("/v1") else resolved_base) + "/api/tags"
            req = urllib.request.Request(tags_url, headers={"Accept": "application/json"}, method="GET")
            with urllib.request.urlopen(req, timeout=8) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            raw_entries = [
                {"id": m["name"], "meta": m}
                for m in (data.get("models") or [])
                if isinstance(m, dict) and m.get("name")
            ]
            filtered = _filter_models_for_task(raw_entries, task_type, prov)
            models = [{"id": e["id"], "label": e["id"]} for e in sorted(filtered, key=lambda x: x["id"].lower())]
            return {
                "success": True,
                "provider": prov,
                "models": models,
                "latencyMs": int((time.time() - t0) * 1000),
                "message": f"Fetched {len(models)} installed Ollama model(s)",
            }

        if prov == "gemini":
            url = f"https://generativelanguage.googleapis.com/v1beta/models?key={resolved_key}&pageSize=200"
            req = urllib.request.Request(url, headers={"Accept": "application/json"}, method="GET")
            with urllib.request.urlopen(req, timeout=12) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            raw_entries = _parse_models_payload(data)
            filtered = _filter_models_for_task(raw_entries, task_type, prov)
            models = [{"id": e["id"], "label": e["id"]} for e in sorted(filtered, key=lambda x: x["id"].lower())]
            return {
                "success": True,
                "provider": prov,
                "models": models,
                "latencyMs": int((time.time() - t0) * 1000),
                "message": f"Fetched {len(models)} Gemini model(s)",
            }

        if prov == "anthropic":
            url = (resolved_base or "https://api.anthropic.com/v1") + "/models?limit=100"
            req = urllib.request.Request(
                url,
                headers={
                    "x-api-key": resolved_key,
                    "anthropic-version": "2023-06-01",
                    "Accept": "application/json",
                },
                method="GET",
            )
            with urllib.request.urlopen(req, timeout=12) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            raw_entries = _parse_models_payload(data)
            models = [{"id": e["id"], "label": e["id"]} for e in sorted(raw_entries, key=lambda x: x["id"].lower())]
            return {
                "success": True,
                "provider": prov,
                "models": models,
                "latencyMs": int((time.time() - t0) * 1000),
                "message": f"Fetched {len(models)} Anthropic model(s)",
            }

        if prov == "cohere":
            url = "https://api.cohere.com/v1/models?page_size=200"
            req = urllib.request.Request(
                url,
                headers={"Authorization": f"Bearer {resolved_key}", "Accept": "application/json"},
                method="GET",
            )
            with urllib.request.urlopen(req, timeout=12) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            raw_entries = _parse_models_payload(data)
            filtered = _filter_models_for_task(raw_entries, task_type, prov)
            models = [{"id": e["id"], "label": e["id"]} for e in sorted(filtered, key=lambda x: x["id"].lower())]
            return {
                "success": True,
                "provider": prov,
                "models": models,
                "latencyMs": int((time.time() - t0) * 1000),
                "message": f"Fetched {len(models)} Cohere model(s)",
            }

        # Standard OpenAI-compatible GET <base_url>/models
        if not resolved_base:
            return {
                "success": False,
                "provider": prov,
                "models": [],
                "error": "Enter a Base URL first, then click Fetch Models.",
            }
        url = resolved_base if resolved_base.endswith("/models") else f"{resolved_base}/models"
        headers = {"Accept": "application/json", "User-Agent": "Atlas/1.3"}
        if resolved_key:
            headers["Authorization"] = f"Bearer {resolved_key}"
        req = urllib.request.Request(url, headers=headers, method="GET")
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        raw_entries = _parse_models_payload(data)
        filtered = _filter_models_for_task(raw_entries, task_type, prov)
        models = [{"id": e["id"], "label": e["id"]} for e in sorted(filtered, key=lambda x: x["id"].lower())]
        if models:
            save_cached_provider_models(prov, task_type, models)
        return {
            "success": True,
            "provider": prov,
            "models": models,
            "latencyMs": int((time.time() - t0) * 1000),
            "message": f"Fetched {len(models)} live model(s) from {prov}",
        }
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            err_msg = f"Authentication failed (HTTP {e.code}). Check your API key."
        elif e.code == 404:
            err_msg = f"'{prov}' does not expose a /models listing endpoint (HTTP 404) — type your model ID directly."
        else:
            err_msg = f"Provider returned HTTP {e.code}: {e.reason}"
        return {"success": False, "provider": prov, "models": [], "error": err_msg}
    except Exception as e:
        return {"success": False, "provider": prov, "models": [], "error": str(e)}


async def fetch_provider_models(
    provider: str,
    task_type: str = "chat",
    api_key: Optional[str] = None,
    base_url: Optional[str] = None,
) -> Dict[str, Any]:
    return await asyncio.to_thread(fetch_provider_models_sync, provider, task_type, api_key, base_url)


def get_model_routing_public() -> Dict[str, Any]:
    """Return full model routing configuration with secrets masked (provider list only, zero hardcoded model guesses)."""
    tasks: Dict[str, Any] = {}
    for t in TASK_TYPES:
        raw = get_task_config_raw(t)
        tasks[t] = {
            "taskType": raw["taskType"],
            "provider": raw["provider"],
            "model": raw["model"],
            "baseUrl": raw["baseUrl"],
            "apiKeyConfigured": bool(raw["apiKey"]) or raw["provider"] in LOCAL_NO_KEY_PROVIDERS,
            "temperature": raw["temperature"],
            "maxTokens": raw["maxTokens"],
            "dimensions": raw["dimensions"],
        }
    clean_catalog = {
        task: {
            "providers": [
                {"id": p["id"], "label": p["label"], "models": []}
                for p in info.get("providers", [])
            ]
        }
        for task, info in PROVIDER_CATALOG.items()
    }
    return {
        "tasks": tasks,
        "smartRetrieval": get_smart_retrieval_config(),
        "catalog": clean_catalog,
        "defaultUrls": PROVIDER_DEFAULT_URLS,
    }


def _extract_model_id(item: Any) -> str:
    """Extract a clean string model ID from either a dict ({'id': ...}) or a raw string."""
    if isinstance(item, dict):
        return str(item.get("id") or item.get("model") or item.get("name") or "").strip()
    return str(item or "").strip()


def save_cached_provider_models(provider: str, task_type: str, models: List[Any]) -> None:
    """Persist live-fetched model IDs per (provider, task_type) in SQLite."""
    clean_ids: List[str] = []
    for item in models or []:
        mid = _extract_model_id(item)
        if mid and mid not in clean_ids:
            clean_ids.append(mid)
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    try:
        with get_db() as conn:
            conn.execute(
                """
                INSERT INTO fetched_provider_models (provider, task_type, models_json, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(provider, task_type) DO UPDATE SET
                    models_json = excluded.models_json,
                    updated_at = excluded.updated_at
                """,
                (provider, task_type, json.dumps(clean_ids), now),
            )
    except Exception:
        pass


def get_cached_provider_models(provider: str, task_type: str = "chat") -> Tuple[List[str], Optional[str]]:
    """Load persisted fetched model IDs and last-fetched timestamp for (provider, task_type)."""
    try:
        with get_db() as conn:
            row = conn.execute(
                "SELECT models_json, updated_at FROM fetched_provider_models WHERE provider = ? AND task_type = ?",
                (provider, task_type),
            ).fetchone()
            if not row:
                return [], None
            parsed = json.loads(row["models_json"] or "[]")
            if isinstance(parsed, list):
                clean: List[str] = []
                for item in parsed:
                    mid = _extract_model_id(item)
                    if mid and mid not in clean:
                        clean.append(mid)
                return clean, (row["updated_at"] or None)
    except Exception:
        pass
    return [], None


def get_available_chat_models() -> Dict[str, Any]:
    """Return safe, secret-free chat model choices for the currently active chat provider."""
    cfg = get_task_config_raw("chat")
    provider = cfg["provider"]
    default_model = cfg["model"]

    provider_entry = next(
        (p for p in PROVIDER_CATALOG.get("chat", {}).get("providers", []) if p["id"] == provider),
        None,
    )
    provider_label = provider_entry["label"] if provider_entry else provider.title()
    cached_models, last_fetched_at = get_cached_provider_models(provider, "chat")

    discovered: List[str] = []
    if provider == "ollama":
        try:
            base = (cfg.get("baseUrl") or PROVIDER_DEFAULT_URLS["ollama"]).rstrip("/")
            tags_url = base[:-3] + "/api/tags" if base.endswith("/v1") else base + "/api/tags"
            req = urllib.request.Request(tags_url, method="GET")
            with urllib.request.urlopen(req, timeout=0.5) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                for m in data.get("models") or []:
                    name = m.get("name")
                    if name:
                        discovered.append(name)
        except Exception:
            pass
    elif provider in ("lmstudio", "vllm"):
        try:
            base = (cfg.get("baseUrl") or PROVIDER_DEFAULT_URLS.get(provider, "")).rstrip("/")
            if base:
                req = urllib.request.Request(f"{base}/models", method="GET")
                with urllib.request.urlopen(req, timeout=0.5) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                    for m in data.get("data") or []:
                        mid = m.get("id")
                        if mid:
                            discovered.append(mid)
        except Exception:
            pass

    models: List[str] = []
    for candidate in [default_model, *cached_models, *discovered]:
        if candidate and candidate not in models:
            models.append(candidate)

    return {
        "provider": provider,
        "providerLabel": provider_label,
        "defaultModel": default_model,
        "models": models,
        "lastFetchedAt": last_fetched_at,
    }


async def refresh_available_chat_models() -> Dict[str, Any]:
    """Live re-fetch models for the active chat provider using server-stored credentials."""
    cfg = get_task_config_raw("chat")
    res = await fetch_provider_models(
        provider=cfg["provider"],
        task_type="chat",
        api_key=cfg.get("apiKey") or None,
        base_url=cfg.get("baseUrl") or None,
    )
    if not res.get("success"):
        return {
            "success": False,
            "error": res.get("error") or "Failed to fetch models from provider",
            **get_available_chat_models(),
        }
    return {
        "success": True,
        "message": res.get("message") or f"Fetched {len(res.get('models') or [])} models",
        "latencyMs": res.get("latencyMs", 0),
        **get_available_chat_models(),
    }


def update_model_routing(
    tasks: Optional[Dict[str, Dict[str, Any]]] = None,
    smart_retrieval: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    with get_db() as conn:
        for task_type, cfg in (tasks or {}).items():
            if task_type not in TASK_TYPES:
                continue
            existing = conn.execute("SELECT * FROM model_routing WHERE task_type = ?", (task_type,)).fetchone()
            provider = cfg.get("provider", existing["provider"] if existing else "openai")
            model = cfg.get("model", existing["model"] if existing else "")
            base_url = cfg.get("baseUrl", existing["base_url"] if existing else "")
            # Only overwrite api_key if explicitly provided non-empty
            incoming_key = cfg.get("apiKey")
            api_key = incoming_key.strip() if isinstance(incoming_key, str) and incoming_key.strip() else (existing["api_key"] if existing else "")
            temperature = float(cfg.get("temperature", existing["temperature"] if existing else 0.1))
            max_tokens = int(cfg.get("maxTokens", existing["max_tokens"] if existing else 1000))
            dimensions = int(cfg.get("dimensions", existing["dimensions"] if existing else 1536))

            conn.execute(
                """
                INSERT INTO model_routing (task_type, provider, model, base_url, api_key, temperature, max_tokens, dimensions)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(task_type) DO UPDATE SET
                  provider=excluded.provider,
                  model=excluded.model,
                  base_url=excluded.base_url,
                  api_key=excluded.api_key,
                  temperature=excluded.temperature,
                  max_tokens=excluded.max_tokens,
                  dimensions=excluded.dimensions
                """,
                (task_type, provider, model, base_url, api_key, temperature, max_tokens, dimensions),
            )

        if smart_retrieval:
            cur = get_smart_retrieval_config()
            conn.execute(
                """
                UPDATE smart_retrieval_settings
                SET enable_query_rewrite = ?,
                    enable_hyde = ?,
                    enable_reranking = ?,
                    enable_hybrid_search = ?,
                    hybrid_alpha = ?,
                    enable_diversity = ?,
                    diversity_lambda = ?,
                    min_rerank_score = ?,
                    max_chunks_per_doc = ?,
                    top_k = ?,
                    rerank_top_k = ?,
                    similarity_threshold = ?
                WHERE id = 1
                """,
                (
                    1 if smart_retrieval.get("enableQueryRewrite", cur["enableQueryRewrite"]) else 0,
                    1 if smart_retrieval.get("enableHyde", cur["enableHyde"]) else 0,
                    1 if smart_retrieval.get("enableReranking", cur["enableReranking"]) else 0,
                    1 if smart_retrieval.get("enableHybridSearch", cur["enableHybridSearch"]) else 0,
                    float(smart_retrieval.get("hybridAlpha", cur["hybridAlpha"])),
                    1 if smart_retrieval.get("enableDiversity", cur["enableDiversity"]) else 0,
                    float(smart_retrieval.get("diversityLambda", cur["diversityLambda"])),
                    float(smart_retrieval.get("minRerankScore", cur["minRerankScore"])),
                    int(smart_retrieval.get("maxChunksPerDoc", cur["maxChunksPerDoc"])),
                    int(smart_retrieval.get("topK", cur["topK"])),
                    int(smart_retrieval.get("rerankTopK", cur["rerankTopK"])),
                    float(smart_retrieval.get("similarityThreshold", cur["similarityThreshold"])),
                ),
            )

    return get_model_routing_public()


# ─── Unified Multi-Provider Execution ────────────────────────────────────
def _convert_messages_for_anthropic(messages: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Convert OpenAI-style multimodal content blocks (data URI image_url) into Anthropic native blocks."""
    out: List[Dict[str, Any]] = []
    for m in messages:
        if m.get("role") == "system":
            continue
        content = m.get("content")
        if isinstance(content, list):
            blocks: List[Dict[str, Any]] = []
            for b in content:
                if b.get("type") == "text":
                    blocks.append({"type": "text", "text": b.get("text", "")})
                elif b.get("type") == "image_url":
                    url = (b.get("image_url") or {}).get("url", "")
                    if url.startswith("data:") and ";base64," in url:
                        header, b64_data = url.split(";base64,", 1)
                        media_type = header.replace("data:", "", 1) or "image/jpeg"
                        blocks.append(
                            {
                                "type": "image",
                                "source": {
                                    "type": "base64",
                                    "media_type": media_type,
                                    "data": b64_data,
                                },
                            }
                        )
            out.append({"role": m.get("role", "user"), "content": blocks})
        else:
            out.append({"role": m.get("role", "user"), "content": content})
    return out


def _anthropic_chat_sync(
    api_key: str,
    base_url: str,
    model: str,
    messages: List[Dict[str, Any]],
    temperature: float,
    max_tokens: int,
) -> Dict[str, Any]:
    url = (base_url.rstrip("/") or "https://api.anthropic.com/v1") + "/messages"
    system_parts = [m["content"] for m in messages if m.get("role") == "system" and isinstance(m.get("content"), str)]
    user_msgs = _convert_messages_for_anthropic(messages)
    body: Dict[str, Any] = {
        "model": model,
        "max_tokens": max_tokens or 1024,
        "temperature": temperature,
        "messages": user_msgs,
    }
    if system_parts:
        body["system"] = "\n".join(system_parts)

    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    text = "".join(b.get("text", "") for b in data.get("content", []) if b.get("type") == "text")
    usage = data.get("usage") or {}
    return {
        "content": text,
        "prompt_tokens": int(usage.get("input_tokens", 0)),
        "completion_tokens": int(usage.get("output_tokens", 0)),
    }


def _effective_max_tokens(model: str, requested: Optional[int], configured: Optional[int]) -> int:
    """Ensure reasoning/thinking models (Nemotron, DeepSeek-R1, QwQ, o1/o3, etc.) have enough tokens to finish thinking and still emit an answer."""
    base = int(requested or configured or 1200)
    m = (model or "").lower()
    is_reasoning = any(
        kw in m
        for kw in ("nemotron", "deepseek-r1", "qwq", "reason", "thinking", "kimi", "/o1", "/o3", "o1-", "o3-", "r1-")
    )
    if is_reasoning and base < 4096:
        return 4096
    return base


async def call_llm_task(
    task_type: str,
    messages: List[Dict[str, Any]],
    *,
    user_id: str = "system",
    username: str = "system",
    space_id: str = "general",
    temperature: Optional[float] = None,
    max_tokens: Optional[int] = None,
    model_override: Optional[str] = None,
) -> Dict[str, Any]:
    """Execute a non-streaming LLM call routed by task_type and log telemetry."""
    cfg = get_task_config_raw(task_type)
    provider = cfg["provider"]
    model = model_override or cfg["model"]
    api_key = cfg["apiKey"]
    base_url = cfg["baseUrl"] or PROVIDER_DEFAULT_URLS.get(provider, "")
    temp = temperature if temperature is not None else cfg["temperature"]
    max_tok = _effective_max_tokens(model, max_tokens, cfg.get("maxTokens"))

    t0 = time.time()
    try:
        if provider == "anthropic":
            if not api_key:
                raise RuntimeError(f"Anthropic API key not configured for '{task_type}' model.")
            res = await asyncio.to_thread(_anthropic_chat_sync, api_key, base_url, model, messages, temp, max_tok)
            content = res["content"]
            p_tok, c_tok = res["prompt_tokens"], res["completion_tokens"]
        else:
            if not api_key and provider not in LOCAL_NO_KEY_PROVIDERS:
                raise RuntimeError(f"API key not configured for '{task_type}' provider '{provider}'. Configure in Settings -> Model Router.")
            client = AsyncOpenAI(api_key=api_key or provider, base_url=base_url or None)
            resp = await client.chat.completions.create(
                model=model,
                messages=messages,  # type: ignore[arg-type]
                temperature=temp,
                max_tokens=max_tok,
                stream=False,
            )
            content = resp.choices[0].message.content or ""
            p_tok = int(resp.usage.prompt_tokens) if resp.usage else 0
            c_tok = int(resp.usage.completion_tokens) if resp.usage else len(content.split())

        latency_ms = int((time.time() - t0) * 1000)
        telemetry.record_usage(
            user_id=user_id,
            username=username,
            task_type=task_type,
            provider=provider,
            model=model,
            prompt_tokens=p_tok,
            completion_tokens=c_tok,
            latency_ms=latency_ms,
            space_id=space_id,
            status="success",
        )
        return {
            "content": content,
            "model": model,
            "provider": provider,
            "tokens": p_tok + c_tok,
            "latencyMs": latency_ms,
        }
    except Exception as e:
        latency_ms = int((time.time() - t0) * 1000)
        telemetry.record_usage(
            user_id=user_id,
            username=username,
            task_type=task_type,
            provider=provider,
            model=model,
            latency_ms=latency_ms,
            space_id=space_id,
            status="error",
        )
        raise


async def stream_llm_task(
    task_type: str,
    messages: List[Dict[str, Any]],
    *,
    user_id: str = "system",
    username: str = "system",
    space_id: str = "general",
    temperature: Optional[float] = None,
    max_tokens: Optional[int] = None,
    model_override: Optional[str] = None,
) -> AsyncGenerator[Dict[str, Any], None]:
    """Stream LLM tokens routed by task_type (OpenAI-compatible native stream, Anthropic chunked fallback)."""
    cfg = get_task_config_raw(task_type)
    provider = cfg["provider"]
    model = model_override or cfg["model"]
    api_key = cfg["apiKey"]
    base_url = cfg["baseUrl"] or PROVIDER_DEFAULT_URLS.get(provider, "")
    temp = temperature if temperature is not None else cfg["temperature"]
    max_tok = _effective_max_tokens(model, max_tokens, cfg.get("maxTokens"))

    t0 = time.time()
    token_chunks = 0
    reasoning_parts: List[str] = []
    reasoning_signaled = False

    try:
        if provider == "anthropic":
            res = await call_llm_task(
                task_type, messages, user_id=user_id, username=username,
                space_id=space_id, temperature=temp, max_tokens=max_tok, model_override=model,
            )
            text = res["content"]
            for i in range(0, len(text), 24):
                yield {"type": "content", "content": text[i:i+24]}
                await asyncio.sleep(0.01)
            yield {"type": "metadata", "metadata": {"model": model, "provider": provider, "tokens": res["tokens"], "latencyMs": res["latencyMs"]}}
            yield {"type": "done"}
            return

        if not api_key and provider not in LOCAL_NO_KEY_PROVIDERS:
            yield {"type": "error", "error": f"API key not configured for '{task_type}' provider '{provider}'."}
            return

        client = AsyncOpenAI(api_key=api_key or provider, base_url=base_url or None)
        stream = await client.chat.completions.create(
            model=model,
            messages=messages,  # type: ignore[arg-type]
            temperature=temp,
            max_tokens=max_tok,
            stream=True,
        )
        async for chunk in stream:
            if not chunk.choices:
                continue
            delta = chunk.choices[0].delta
            rc = getattr(delta, "reasoning_content", None) or getattr(delta, "reasoning", None)
            if rc:
                reasoning_parts.append(str(rc))
                if not reasoning_signaled and token_chunks == 0:
                    reasoning_signaled = True
                    yield {
                        "type": "status",
                        "stage": "thinking",
                        "label": "Reasoning through sources...",
                        "detail": model.split("/")[-1],
                    }
            if delta.content:
                token_chunks += 1
                yield {"type": "content", "content": delta.content}

        # Never leave an empty bubble if a reasoning model spent its whole budget in reasoning_content
        if token_chunks == 0:
            if reasoning_parts:
                fallback = (
                    "The model spent its token budget on internal reasoning before writing a final answer. "
                    "Try increasing **Max Tokens** in **Settings -> Model Router** or asking a more concise question."
                )
            else:
                fallback = "The model returned an empty response. Please try again or switch models in the chat picker."
            yield {"type": "content", "content": fallback}
            token_chunks = len(fallback.split())

        latency_ms = int((time.time() - t0) * 1000)
        telemetry.record_usage(
            user_id=user_id,
            username=username,
            task_type=task_type,
            provider=provider,
            model=model,
            completion_tokens=token_chunks,
            latency_ms=latency_ms,
            space_id=space_id,
            status="success",
        )
        yield {"type": "metadata", "metadata": {"model": model, "provider": provider, "tokens": token_chunks, "latencyMs": latency_ms}}
        yield {"type": "done"}
    except Exception as e:
        telemetry.record_usage(
            user_id=user_id,
            username=username,
            task_type=task_type,
            provider=provider,
            model=model,
            latency_ms=int((time.time() - t0) * 1000),
            space_id=space_id,
            status="error",
        )
        yield {"type": "error", "error": str(e)}


# ─── Multi-Provider Embedding Task ───────────────────────────────────────
_local_embedders: Dict[str, Any] = {}


def evict_local_embedder(model_id: str) -> None:
    _local_embedders.pop(model_id, None)


def format_texts_for_embedding_model(
    texts: List[str],
    model_name: str,
    input_type: str = "passage",
) -> List[str]:
    """
    Apply official retrieval instruction prefixes required by asymmetric embedding families:
    - intfloat/multilingual-e5-* / intfloat/e5-*: 'query: ' vs 'passage: '
    - BAAI/bge-*-en-v1.5 & Snowflake/snowflake-arctic-embed-*: query retrieval prompt only
    - BAAI/bge-m3 & MiniLM: no prefix required
    """
    m = (model_name or "").lower()
    if "e5-" in m or m.endswith("-e5") or "/e5" in m:
        prefix = "query: " if input_type == "query" else "passage: "
        return [t if t.startswith(prefix) else f"{prefix}{t}" for t in texts]
    if input_type == "query" and (
        ("bge-" in m and "-en-v1.5" in m)
        or "snowflake-arctic-embed" in m
    ):
        prefix = "Represent this sentence for searching relevant passages: "
        return [t if t.startswith(prefix) else f"{prefix}{t}" for t in texts]
    return texts


def embed_texts_task_sync(
    texts: List[str],
    *,
    input_type: str = "passage",
    user_id: str = "system",
    username: str = "system",
    space_id: str = "general",
) -> List[List[float]]:
    if not texts:
        return []
    cfg = get_task_config_raw("embedding")
    provider = cfg["provider"]
    model = cfg["model"]
    api_key = cfg["apiKey"]
    base_url = cfg["baseUrl"] or PROVIDER_DEFAULT_URLS.get(provider, "")

    t0 = time.time()
    formatted_texts = format_texts_for_embedding_model(texts, model, input_type=input_type) if provider == "local" else texts
    cache_model_key = f"{provider}:{model}:{input_type}"
    results: List[Optional[List[float]]] = []
    uncached_texts: List[str] = []
    uncached_indices: List[int] = []

    for i, text in enumerate(formatted_texts):
        ck = get_embedding_cache_key(text, cache_model_key)
        cached = embedding_cache.get(ck)
        if cached is not None:
            results.append(cached)
        else:
            results.append(None)
            uncached_texts.append(text)
            uncached_indices.append(i)

    if uncached_texts:
        if provider == "local":
            if model not in _local_embedders:
                from sentence_transformers import SentenceTransformer
                from rag.local_models import require_downloaded_local_model
                source = require_downloaded_local_model(model, task_type="embedding")
                needs_remote = any(k in model.lower() for k in ("jina", "nomic"))
                _local_embedders[model] = SentenceTransformer(
                    source,
                    trust_remote_code=needs_remote,
                    local_files_only=True,
                )
            vecs = _local_embedders[model].encode(
                uncached_texts,
                convert_to_numpy=True,
                normalize_embeddings=True,
            ).tolist()
        else:
            if not api_key and provider not in LOCAL_NO_KEY_PROVIDERS:
                # Try an already-downloaded local embedder if available, never auto-download
                fallback = settings.LOCAL_EMBEDDING_MODEL
                if fallback not in _local_embedders:
                    from sentence_transformers import SentenceTransformer
                    from rag.local_models import require_downloaded_local_model
                    fb_source = require_downloaded_local_model(fallback, task_type="embedding")
                    _local_embedders[fallback] = SentenceTransformer(fb_source, local_files_only=True)
                fb_texts = format_texts_for_embedding_model(uncached_texts, fallback, input_type=input_type)
                vecs = _local_embedders[fallback].encode(
                    fb_texts,
                    convert_to_numpy=True,
                    normalize_embeddings=True,
                ).tolist()
            else:
                client = OpenAI(api_key=api_key or provider, base_url=base_url or None)
                extra: Dict[str, Any] = {}
                if provider == "nvidia":
                    extra["extra_body"] = {
                        "input_type": "query" if input_type == "query" or len(uncached_texts) == 1 else "passage",
                        "truncate": "END",
                    }
                resp = client.embeddings.create(model=model, input=uncached_texts, **extra)
                vecs = [d.embedding for d in resp.data]

        for idx, vec in zip(uncached_indices, vecs):
            ck = get_embedding_cache_key(formatted_texts[idx], cache_model_key)
            embedding_cache.set(ck, vec)
            results[idx] = vec

        telemetry.record_usage(
            user_id=user_id,
            username=username,
            task_type="embedding",
            provider=provider,
            model=model,
            total_tokens=sum(len(t.split()) for t in uncached_texts),
            latency_ms=int((time.time() - t0) * 1000),
            space_id=space_id,
            status="success",
        )

    return [r for r in results if r is not None]


# ─── Multi-Provider Reranker / Re-arranger Task ──────────────────────────
def _api_rerank_sync(
    provider: str,
    api_key: str,
    base_url: str,
    model: str,
    query: str,
    results: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    from rag.reranker import sigmoid

    if provider == "nvidia":
        # NVIDIA NIM Rerank endpoint & schema
        if base_url and "reranking" in base_url:
            url = base_url
        else:
            slug = model.replace("/", "/")
            url = f"https://ai.api.nvidia.com/v1/retrieval/{slug}/reranking"
        payload: Dict[str, Any] = {
            "model": model,
            "query": {"text": query},
            "passages": [{"text": r["content"]} for r in results],
            "truncate": "END",
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        ranked = []
        for item in data.get("rankings", []):
            idx = item.get("index", 0)
            if 0 <= idx < len(results):
                r = dict(results[idx])
                logit = float(item.get("logit", 0.0))
                r["rerank_score"] = round(sigmoid(logit), 4)
                r["reranker_used"] = True
                r["reranker_provider"] = f"nvidia:{model}"
                ranked.append(r)
        return ranked

    url = (base_url.rstrip("/") or PROVIDER_DEFAULT_URLS.get(provider, "")) + "/rerank"
    payload = {
        "model": model,
        "query": query,
        "documents": [r["content"] for r in results],
        "top_n": len(results),
    }
    if provider == "voyage":
        payload["top_k"] = payload.pop("top_n")
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    ranked = []
    items = data.get("results") or data.get("data") or []
    for item in items:
        idx = item.get("index", 0)
        if 0 <= idx < len(results):
            r = dict(results[idx])
            r["rerank_score"] = round(float(item.get("relevance_score", 0.0)), 4)
            r["reranker_used"] = True
            r["reranker_provider"] = f"{provider}:{model}"
            ranked.append(r)
    return ranked


async def rerank_with_diagnostics(
    query: str,
    results: List[Dict[str, Any]],
    top_k: int = 5,
    *,
    user_id: str = "system",
    username: str = "system",
    space_id: str = "general",
) -> Dict[str, Any]:
    """
    Intelligent multi-provider reranker with calibrated scoring, MMR diversity,
    per-doc chunk cap, confidence thresholding, and resilient fallback chain.
    """
    from rag.reranker import apply_intelligent_selection

    t0 = time.time()
    smart = get_smart_retrieval_config()
    cfg = get_task_config_raw("reranker")
    provider = cfg["provider"]
    model = cfg["model"]

    if not results:
        return {
            "results": [],
            "provider": provider,
            "model": model,
            "fallbackUsed": False,
            "latencyMs": 0,
            "filterStats": {"inputCandidates": 0},
        }

    # If reranking disabled or provider == none, still apply intelligent diversity + per-doc cap!
    if not smart["enableReranking"] or provider == "none":
        selected, stats = apply_intelligent_selection(
            query,
            results,
            top_k=top_k,
            min_rerank_score=0.0,
            enable_diversity=smart["enableDiversity"],
            diversity_lambda=smart["diversityLambda"],
            max_chunks_per_doc=smart["maxChunksPerDoc"],
        )
        return {
            "results": selected,
            "provider": "none",
            "model": "hybrid-rrf-only",
            "fallbackUsed": False,
            "latencyMs": int((time.time() - t0) * 1000),
            "filterStats": stats,
        }

    fallback_used = False
    active_provider = provider
    active_model = model
    selected: List[Dict[str, Any]] = []
    stats: Dict[str, Any] = {}

    try:
        if provider == "local":
            selected, stats = await asyncio.to_thread(
                local_cross_encoder_rerank,
                query,
                results,
                top_k,
                model,
                min_rerank_score=smart["minRerankScore"],
                enable_diversity=smart["enableDiversity"],
                diversity_lambda=smart["diversityLambda"],
                max_chunks_per_doc=smart["maxChunksPerDoc"],
                return_stats=True,
            )
        elif provider in ("cohere", "jina", "voyage", "nvidia", "together"):
            if not cfg["apiKey"]:
                raise RuntimeError(f"{provider} API key not configured")
            scored = await asyncio.to_thread(
                _api_rerank_sync, provider, cfg["apiKey"], cfg["baseUrl"], model, query, results
            )
            selected, stats = apply_intelligent_selection(
                query,
                scored,
                top_k=top_k,
                min_rerank_score=smart["minRerankScore"],
                enable_diversity=smart["enableDiversity"],
                diversity_lambda=smart["diversityLambda"],
                max_chunks_per_doc=smart["maxChunksPerDoc"],
            )
        elif provider == "llm":
            # Structured pointwise 0-10 LLM reranker (much more accurate & calibrated than raw index lists)
            numbered = "\n\n".join(f"[{i}] {r['content'][:320]}" for i, r in enumerate(results))
            prompt = (
                f"Score each passage from 0.0 to 10.0 on how accurately it answers the query.\n"
                f"Query: {query}\n"
                f'Return ONLY a JSON array of objects: [{{"index": 0, "score": 8.5}}, ...].\n\n{numbered}'
            )
            res = await call_llm_task(
                "retrieval",
                [{"role": "user", "content": prompt}],
                user_id=user_id,
                username=username,
                space_id=space_id,
                temperature=0.0,
                max_tokens=300,
            )
            raw = res["content"]
            start, end = raw.find("["), raw.rfind("]") + 1
            parsed = json.loads(raw[start:end]) if start != -1 and end > start else []
            score_map = {
                int(p["index"]): min(max(float(p["score"]) / 10.0, 0.0), 1.0)
                for p in parsed
                if isinstance(p, dict) and "index" in p and "score" in p
            }
            scored = []
            for idx, r in enumerate(results):
                entry = dict(r)
                entry["rerank_score"] = round(score_map.get(idx, 0.0), 4)
                entry["reranker_used"] = True
                entry["reranker_provider"] = f"llm:{res['model']}"
                scored.append(entry)
            selected, stats = apply_intelligent_selection(
                query,
                scored,
                top_k=top_k,
                min_rerank_score=smart["minRerankScore"],
                enable_diversity=smart["enableDiversity"],
                diversity_lambda=smart["diversityLambda"],
                max_chunks_per_doc=smart["maxChunksPerDoc"],
            )
        else:
            selected, stats = apply_intelligent_selection(
                query,
                results,
                top_k=top_k,
                min_rerank_score=0.0,
                enable_diversity=smart["enableDiversity"],
                diversity_lambda=smart["diversityLambda"],
                max_chunks_per_doc=smart["maxChunksPerDoc"],
            )
    except Exception as e:
        logger.warning(f"Primary reranker '{provider}:{model}' unavailable ({e}); checking already-downloaded local fallback or using Hybrid RRF")
        fallback_used = True
        from rag.local_models import inspect_model_location
        fb_path, _, _ = inspect_model_location(settings.RERANKER_MODEL)
        if fb_path is not None and not (provider == "local" and model == settings.RERANKER_MODEL):
            try:
                active_provider = "local (fallback)"
                active_model = settings.RERANKER_MODEL
                selected, stats = await asyncio.to_thread(
                    local_cross_encoder_rerank,
                    query,
                    results,
                    top_k,
                    settings.RERANKER_MODEL,
                    min_rerank_score=smart["minRerankScore"],
                    enable_diversity=smart["enableDiversity"],
                    diversity_lambda=smart["diversityLambda"],
                    max_chunks_per_doc=smart["maxChunksPerDoc"],
                    return_stats=True,
                )
            except Exception as e2:
                logger.warning(f"Local fallback reranker failed ({e2}); using Hybrid RRF + BM25")
                active_provider = "rrf (fallback)"
                active_model = "hybrid-rrf"
                selected, stats = apply_intelligent_selection(
                    query,
                    results,
                    top_k=top_k,
                    min_rerank_score=0.0,
                    enable_diversity=smart["enableDiversity"],
                    diversity_lambda=smart["diversityLambda"],
                    max_chunks_per_doc=smart["maxChunksPerDoc"],
                )
        else:
            active_provider = "rrf (fallback)"
            active_model = "hybrid-rrf"
            selected, stats = apply_intelligent_selection(
                query,
                results,
                top_k=top_k,
                min_rerank_score=0.0,
                enable_diversity=smart["enableDiversity"],
                diversity_lambda=smart["diversityLambda"],
                max_chunks_per_doc=smart["maxChunksPerDoc"],
            )

    latency_ms = int((time.time() - t0) * 1000)
    telemetry.record_usage(
        user_id=user_id,
        username=username,
        task_type="reranker",
        provider=active_provider,
        model=active_model,
        total_tokens=len(results),
        latency_ms=latency_ms,
        space_id=space_id,
        status="success",
    )
    return {
        "results": selected,
        "provider": active_provider,
        "model": active_model,
        "fallbackUsed": fallback_used,
        "latencyMs": latency_ms,
        "filterStats": stats,
    }


async def rerank_task(
    query: str,
    results: List[Dict[str, Any]],
    top_k: int = 5,
    *,
    user_id: str = "system",
    username: str = "system",
    space_id: str = "general",
) -> List[Dict[str, Any]]:
    diag = await rerank_with_diagnostics(
        query, results, top_k=top_k, user_id=user_id, username=username, space_id=space_id
    )
    return diag["results"]


# ─── Smart Retrieval Query Enhancement (Rewrite / HyDE) ──────────────────
async def enhance_query_for_retrieval(
    query: str,
    *,
    user_id: str = "system",
    username: str = "system",
    space_id: str = "general",
) -> str:
    """Optionally apply Query Rewrite or HyDE using the dedicated Retrieval model."""
    smart = get_smart_retrieval_config()
    if not smart["enableQueryRewrite"] and not smart["enableHyde"]:
        return query

    try:
        if smart["enableHyde"]:
            prompt = (
                "Write a concise, factual 2-3 sentence passage that would directly answer the following question "
                "from an internal knowledge base. Preserve the exact language and script of the question "
                "(e.g., Hindi, Gujarati, Bengali, Assamese, English, etc.) and do not add preamble:\n\n"
                f"Question: {query}"
            )
        else:
            prompt = (
                "Rewrite the user's question into a clear, keyword-rich search query for multilingual semantic document retrieval. "
                "Preserve the original language/script, proper nouns, numbers, and dates (you may keep key terms in both the "
                "original language and English if helpful for cross-lingual matching). Return ONLY the rewritten query:\n\n"
                f"Original: {query}"
            )
        res = await call_llm_task(
            "retrieval",
            [{"role": "user", "content": prompt}],
            user_id=user_id,
            username=username,
            space_id=space_id,
            temperature=0.0,
            max_tokens=160,
        )
        enhanced = (res.get("content") or "").strip()
        return f"{query}\n{enhanced}" if (smart["enableHyde"] and enhanced) else (enhanced or query)
    except Exception as e:
        logger.warning(f"Smart query enhancement skipped: {e}")
        return query


async def test_task_connection(task_type: str) -> Dict[str, Any]:
    """Run a live connectivity test for a specific task's configured provider & model."""
    cfg = get_task_config_raw(task_type)
    provider = cfg["provider"]
    model = cfg["model"]
    t0 = time.time()
    try:
        if task_type == "embedding":
            vecs = await asyncio.to_thread(embed_texts_task_sync, ["ATLAS connectivity test"])
            dim = len(vecs[0]) if vecs else 0
            return {"success": True, "provider": provider, "model": model, "message": f"Embedding OK ({dim} dims, {int((time.time()-t0)*1000)}ms)"}
        if task_type == "reranker":
            if provider == "none":
                return {"success": True, "provider": provider, "model": model, "message": "Reranking disabled"}
            ranked = await rerank_task("test query", [{"content": "relevant test document", "similarity": 0.9}], top_k=1)
            return {"success": True, "provider": provider, "model": model, "message": f"Reranker OK ({len(ranked)} result, {int((time.time()-t0)*1000)}ms)"}
        # chat, retrieval, vision
        res = await call_llm_task(task_type, [{"role": "user", "content": "Reply with OK"}], max_tokens=10, temperature=0.0)
        return {"success": True, "provider": provider, "model": model, "message": f"Connected ({res['latencyMs']}ms): {res['content'][:40]}"}
    except Exception as e:
        return {"success": False, "provider": provider, "model": model, "error": str(e)}
