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
from typing import Any, AsyncGenerator, Dict, List, Optional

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
            {"id": "local", "label": "Local SentenceTransformers (Free)", "models": ["all-MiniLM-L6-v2", "BAAI/bge-small-en-v1.5", "BAAI/bge-base-en-v1.5", "Snowflake/snowflake-arctic-embed-m-v1.5", "BAAI/bge-large-en-v1.5", "intfloat/multilingual-e5-small", "intfloat/multilingual-e5-base", "intfloat/multilingual-e5-large", "BAAI/bge-m3"]},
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
            {"id": "local", "label": "Local Cross-Encoder (Free)", "models": ["cross-encoder/ms-marco-MiniLM-L-6-v2", "cross-encoder/ms-marco-MiniLM-L-12-v2", "BAAI/bge-reranker-base", "BAAI/bge-reranker-large", "jinaai/jina-reranker-v2-base-multilingual", "BAAI/bge-reranker-v2-m3"]},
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
        default_tasks = [
            ("chat", "openai", settings.GENERATION_MODEL, "", "", settings.TEMPERATURE, settings.MAX_TOKENS, 0),
            ("embedding", "openai" if (settings.OPENAI_API_KEY and settings.OPENAI_API_KEY != "sk-your-key-here") else "local",
             settings.EMBEDDING_MODEL if (settings.OPENAI_API_KEY and settings.OPENAI_API_KEY != "sk-your-key-here") else "all-MiniLM-L6-v2",
             "", "", 0.0, 0, 1536 if (settings.OPENAI_API_KEY and settings.OPENAI_API_KEY != "sk-your-key-here") else 384),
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


def get_model_routing_public() -> Dict[str, Any]:
    """Return full model routing configuration with secrets masked (apiKeyConfigured only)."""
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
    return {
        "tasks": tasks,
        "smartRetrieval": get_smart_retrieval_config(),
        "catalog": PROVIDER_CATALOG,
        "defaultUrls": PROVIDER_DEFAULT_URLS,
    }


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
    preset_models = list(provider_entry.get("models", [])) if provider_entry else []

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
    for candidate in [default_model, *discovered, *preset_models]:
        if candidate and candidate not in models:
            models.append(candidate)

    return {
        "provider": provider,
        "providerLabel": provider_label,
        "defaultModel": default_model,
        "models": models,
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
    user_msgs = [m for m in messages if m.get("role") != "system"]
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
    max_tok = max_tokens or cfg["maxTokens"] or 1000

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
    max_tok = max_tokens or cfg["maxTokens"] or 1000

    t0 = time.time()
    token_chunks = 0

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
            if chunk.choices and chunk.choices[0].delta.content:
                token_chunks += 1
                yield {"type": "content", "content": chunk.choices[0].delta.content}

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
                from rag.local_models import resolve_local_model_source
                needs_remote = any(k in model.lower() for k in ("jina", "nomic"))
                _local_embedders[model] = SentenceTransformer(
                    resolve_local_model_source(model),
                    trust_remote_code=needs_remote,
                )
            vecs = _local_embedders[model].encode(
                uncached_texts,
                convert_to_numpy=True,
                normalize_embeddings=True,
            ).tolist()
        else:
            if not api_key and provider not in LOCAL_NO_KEY_PROVIDERS:
                # Graceful fallback to local MiniLM if cloud key missing
                fallback = "all-MiniLM-L6-v2"
                if fallback not in _local_embedders:
                    from sentence_transformers import SentenceTransformer
                    _local_embedders[fallback] = SentenceTransformer(fallback)
                vecs = _local_embedders[fallback].encode(
                    uncached_texts,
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
        logger.warning(f"Primary reranker '{provider}:{model}' failed ({e}); falling back to local Cross-Encoder")
        fallback_used = True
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
            logger.error(f"Local fallback reranker failed ({e2}); using hybrid RRF order")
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
