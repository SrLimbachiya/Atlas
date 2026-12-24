"""Embedding generation with OpenAI and local models, with diskcache for performance."""
import hashlib
import logging
import os
from pathlib import Path
from typing import List, Optional

import diskcache
from openai import OpenAI

from config import settings

logger = logging.getLogger(__name__)

# Cache directory for embeddings
CACHE_DIR = Path(settings.data_path) / "embedding_cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)

# Initialize diskcache with hit/miss statistics enabled
cache = diskcache.Cache(str(CACHE_DIR), statistics=True)


def get_embedding_cache_key(text: str, model: str) -> str:
    """Generate cache key for text + model combination."""
    content = f"{model}:{text}"
    return hashlib.sha256(content.encode()).hexdigest()[:32]


class EmbeddingProvider:
    """Base class for embedding providers."""

    def embed(self, texts: List[str]) -> List[List[float]]:
        raise NotImplementedError

    def embed_single(self, text: str) -> List[float]:
        return self.embed([text])[0]


class OpenAIEmbeddingProvider(EmbeddingProvider):
    """OpenAI embedding provider with caching."""

    def __init__(self, api_key: Optional[str] = None, model: Optional[str] = None):
        self.api_key = api_key or settings.OPENAI_API_KEY
        self.model = model or settings.EMBEDDING_MODEL
        self.client = OpenAI(api_key=self.api_key) if self.api_key else None

    def embed(self, texts: List[str]) -> List[List[float]]:
        if not self.client:
            raise ValueError("OpenAI API key not configured")

        # Check cache for each text
        embeddings = []
        uncached_texts = []
        uncached_indices = []

        for i, text in enumerate(texts):
            cache_key = get_embedding_cache_key(text, self.model)
            cached = cache.get(cache_key)
            if cached is not None:
                embeddings.append(cached)
            else:
                embeddings.append(None)  # placeholder
                uncached_texts.append(text)
                uncached_indices.append(i)

        # Batch embed uncached texts
        if uncached_texts:
            try:
                response = self.client.embeddings.create(
                    model=self.model,
                    input=uncached_texts,
                )
                new_embeddings = [data.embedding for data in response.data]

                # Cache and fill in placeholders
                for idx, embedding in zip(uncached_indices, new_embeddings):
                    cache_key = get_embedding_cache_key(texts[idx], self.model)
                    cache.set(cache_key, embedding)
                    embeddings[idx] = embedding

            except Exception as e:
                logger.error(f"OpenAI embedding error: {e}")
                raise

        return embeddings


class LocalEmbeddingProvider(EmbeddingProvider):
    """Local sentence-transformers embedding provider."""

    def __init__(self, model_name: Optional[str] = None):
        self.model_name = model_name or settings.LOCAL_EMBEDDING_MODEL
        self._model = None

    @property
    def model(self):
        if self._model is None:
            from sentence_transformers import SentenceTransformer
            from rag.local_models import require_downloaded_local_model
            source = require_downloaded_local_model(self.model_name, task_type="embedding")
            needs_remote = any(k in self.model_name.lower() for k in ("jina", "nomic"))
            self._model = SentenceTransformer(
                source,
                trust_remote_code=needs_remote,
                local_files_only=True,
            )
        return self._model

    def embed(self, texts: List[str], input_type: str = "passage") -> List[List[float]]:
        from rag.model_router import format_texts_for_embedding_model
        formatted = format_texts_for_embedding_model(texts, self.model_name, input_type=input_type)
        embeddings = self.model.encode(formatted, convert_to_numpy=True, normalize_embeddings=True)
        return embeddings.tolist()


def get_embedding_provider(provider: str = "openai", **kwargs) -> EmbeddingProvider:
    """Factory function to get embedding provider."""
    if provider == "openai":
        return OpenAIEmbeddingProvider(**kwargs)
    elif provider == "local":
        return LocalEmbeddingProvider(**kwargs)
    else:
        raise ValueError(f"Unknown embedding provider: {provider}")


def clear_embedding_cache() -> int:
    """Clear all cached embeddings. Returns number of cleared entries."""
    count = len(cache)
    cache.clear()
    logger.info(f"Cleared {count} cached embeddings")
    return count


def get_cache_stats() -> dict:
    """Get embedding cache statistics including persistent hit rate."""
    hits, misses = 0, 0
    try:
        hits, misses = cache.stats(enable=True, reset=False)
    except Exception:
        pass
    total = hits + misses
    hit_rate = round((hits / total) * 100.0, 1) if total > 0 else 0.0
    return {
        "size": len(cache),
        "hits": int(hits),
        "misses": int(misses),
        "hitRate": hit_rate,
        "directory": str(CACHE_DIR),
    }