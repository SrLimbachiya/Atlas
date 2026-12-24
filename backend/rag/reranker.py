"""
Intelligent Multi-Stage Retrieval & Re-Ranking Engine for ATLAS.

Combines:
1. Local BM25 lexical scoring (zero external dependencies) for exact names, dates, codes, IDs.
2. Reciprocal Rank Fusion (RRF) blending Dense Vector + BM25 lexical rankings.
3. Multi-model Cross-Encoder cache (supports switching models dynamically without restart).
4. Logistic sigmoid calibration normalizing raw Cross-Encoder logits into clean [0.0, 1.0] scores.
5. Composite relevance fusion (calibrated reranker + hybrid RRF + exact phrase boost).
6. Confidence thresholding (`min_rerank_score`) to suppress irrelevant noise chunks.
7. Diversity & deduplication via token-Jaccard MMR + per-document chunk cap (`max_chunks_per_doc`).
"""

from __future__ import annotations

import logging
import math
import re
from collections import Counter
from typing import Any, Dict, List, Optional, Set, Tuple

from config import settings

logger = logging.getLogger(__name__)

# Cache Cross-Encoder models keyed by model_name so switching models works dynamically
_reranker_models: Dict[str, Any] = {}

_TOKEN_RE = re.compile(r"[a-z0-9]+")
_STOPWORDS: Set[str] = {
    "a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "has", "he",
    "in", "is", "it", "its", "of", "on", "or", "that", "the", "to", "was", "were",
    "will", "with", "what", "who", "when", "where", "why", "how", "show", "me", "all",
}


def tokenize(text: str, drop_stopwords: bool = True) -> List[str]:
    tokens = _TOKEN_RE.findall((text or "").lower())
    if drop_stopwords:
        filtered = [t for t in tokens if t not in _STOPWORDS and len(t) > 1]
        return filtered or tokens
    return tokens


def sigmoid(x: float) -> float:
    """Numerically stable logistic sigmoid mapping raw logits (-inf, +inf) -> (0.0, 1.0)."""
    if x >= 0:
        z = math.exp(-min(x, 60.0))
        return 1.0 / (1.0 + z)
    z = math.exp(max(x, -60.0))
    return z / (1.0 + z)


# ─── BM25 Lexical Scorer ─────────────────────────────────────────────────
def score_bm25(
    query: str,
    candidates: List[Dict[str, Any]],
    k1: float = 1.5,
    b: float = 0.75,
) -> List[float]:
    """Compute BM25+ lexical relevance scores across candidate documents."""
    if not candidates:
        return []

    q_tokens = tokenize(query)
    if not q_tokens:
        return [0.0] * len(candidates)

    doc_tokens = [tokenize(c.get("content", "")) for c in candidates]
    n_docs = len(doc_tokens)
    avgdl = sum(len(dt) for dt in doc_tokens) / max(n_docs, 1)
    if avgdl <= 0:
        return [0.0] * n_docs

    # Document frequency for query terms
    df: Dict[str, int] = {}
    unique_q = set(q_tokens)
    for dt in doc_tokens:
        dt_set = set(dt)
        for term in unique_q:
            if term in dt_set:
                df[term] = df.get(term, 0) + 1

    scores: List[float] = []
    for dt in doc_tokens:
        dl = len(dt)
        if dl == 0:
            scores.append(0.0)
            continue
        tf_map = Counter(dt)
        score = 0.0
        for term in q_tokens:
            tf = tf_map.get(term, 0)
            if tf == 0:
                continue
            n_q = df.get(term, 0)
            idf = math.log(1.0 + (n_docs - n_q + 0.5) / (n_q + 0.5))
            denom = tf + k1 * (1.0 - b + b * (dl / avgdl))
            score += idf * ((tf * (k1 + 1.0)) / max(denom, 1e-9))
        scores.append(score)

    return scores


# ─── Reciprocal Rank Fusion (Dense + BM25) ───────────────────────────────
def fuse_hybrid_rrf(
    dense_results: List[Dict[str, Any]],
    bm25_results: List[Dict[str, Any]],
    alpha: float = 0.7,
    rrf_k: int = 60,
    top_k: int = 20,
) -> List[Dict[str, Any]]:
    """
    Combine dense vector hits and BM25 lexical hits via weighted Reciprocal Rank Fusion.
    `alpha` in [0, 1]: weight for dense vector rank (1 - alpha for BM25 lexical rank).
    """
    alpha = min(max(alpha, 0.0), 1.0)
    merged: Dict[str, Dict[str, Any]] = {}

    def _key(item: Dict[str, Any]) -> str:
        meta = item.get("metadata") or {}
        if item.get("id"):
            return str(item["id"])
        return f"{meta.get('source_id', '')}:{meta.get('chunk_index', '')}:{hash(item.get('content', '')[:120])}"

    for rank, item in enumerate(dense_results, start=1):
        k = _key(item)
        entry = dict(item)
        entry["dense_rank"] = rank
        entry["bm25_rank"] = None
        entry["bm25_score"] = entry.get("bm25_score", 0.0)
        entry["rrf_score"] = alpha / (rrf_k + rank)
        merged[k] = entry

    max_bm25 = max((float(x.get("bm25_score", 0.0)) for x in bm25_results), default=0.0)
    for rank, item in enumerate(bm25_results, start=1):
        k = _key(item)
        norm_bm25 = (float(item.get("bm25_score", 0.0)) / max_bm25) if max_bm25 > 0 else 0.0
        if k in merged:
            merged[k]["bm25_rank"] = rank
            merged[k]["bm25_score"] = round(norm_bm25, 4)
            merged[k]["rrf_score"] += (1.0 - alpha) / (rrf_k + rank)
        else:
            entry = dict(item)
            entry["dense_rank"] = None
            entry["bm25_rank"] = rank
            entry["bm25_score"] = round(norm_bm25, 4)
            entry["similarity"] = float(entry.get("similarity", 0.0))
            entry["rrf_score"] = (1.0 - alpha) / (rrf_k + rank)
            merged[k] = entry

    fused = list(merged.values())
    max_rrf = max((x["rrf_score"] for x in fused), default=1.0) or 1.0
    for item in fused:
        item["rrf_norm"] = round(item["rrf_score"] / max_rrf, 4)
        item["rrf_score"] = round(item["rrf_score"], 6)

    fused.sort(key=lambda x: x["rrf_score"], reverse=True)
    return fused[:top_k]


# ─── Cross-Encoder Model Management ──────────────────────────────────────
def get_reranker_model(model_name: Optional[str] = None):
    """Get or lazily load a CrossEncoder cached by exact model_name."""
    target = model_name or settings.RERANKER_MODEL
    if target not in _reranker_models:
        from sentence_transformers import CrossEncoder

        logger.info(f"Loading Cross-Encoder reranker model: {target}")
        _reranker_models[target] = CrossEncoder(target)
    return _reranker_models[target]


def _exact_match_boost(query: str, content: str, metadata: Dict[str, Any]) -> float:
    """Small precision boost (up to +0.08) when exact quoted phrases, numbers, or filename match."""
    q_low = (query or "").lower().strip()
    c_low = (content or "").lower()
    src_low = str((metadata or {}).get("source_name", "")).lower()
    boost = 0.0

    # Quoted exact phrases in query
    for phrase in re.findall(r'"([^"]{3,})"', q_low):
        if phrase in c_low:
            boost += 0.05

    # Years / IDs / numeric codes (e.g., 2026, Q4, EMP-104)
    codes = re.findall(r"\b(?:[a-z]+[-_]?\d+|\d{4})\b", q_low)
    if codes:
        hits = sum(1 for code in set(codes) if code in c_low or code in src_low)
        boost += min(0.05, 0.025 * hits)

    # Filename hint match
    if src_low:
        src_stem = re.sub(r"\.[a-z0-9]+$", "", src_low)
        src_tokens = [t for t in tokenize(src_stem) if len(t) >= 3]
        q_tokens = set(tokenize(q_low))
        if src_tokens and any(t in q_tokens for t in src_tokens):
            boost += 0.03

    return min(boost, 0.08)


def _jaccard_similarity(tokens_a: Set[str], tokens_b: Set[str]) -> float:
    if not tokens_a or not tokens_b:
        return 0.0
    inter = len(tokens_a & tokens_b)
    if inter == 0:
        return 0.0
    return inter / len(tokens_a | tokens_b)


# ─── Diversity (MMR) + Per-Doc Cap + Threshold Post-Processing ───────────
def apply_intelligent_selection(
    query: str,
    scored_results: List[Dict[str, Any]],
    *,
    top_k: int = 5,
    min_rerank_score: float = 0.15,
    enable_diversity: bool = True,
    diversity_lambda: float = 0.72,
    max_chunks_per_doc: int = 3,
    dedup_threshold: float = 0.82,
) -> Tuple[List[Dict[str, Any]], Dict[str, int]]:
    """
    Select top_k results applying:
      1. Composite score blending (calibrated rerank + RRF/similarity + exact match boost).
      2. Confidence threshold filtering (always keeps at least 1 top hit if candidates exist).
      3. Near-duplicate suppression (Jaccard >= dedup_threshold).
      4. Per-document chunk cap (`max_chunks_per_doc`).
      5. Maximal Marginal Relevance (MMR) diversity selection.
    Returns (selected_results, filter_stats).
    """
    stats = {
        "inputCandidates": len(scored_results),
        "filteredLowConfidence": 0,
        "filteredDuplicates": 0,
        "filteredPerDocCap": 0,
    }
    if not scored_results:
        return [], stats

    enriched: List[Dict[str, Any]] = []
    for item in scored_results:
        entry = dict(item)
        rr = float(entry.get("rerank_score", 0.0))
        rrf_norm = float(entry.get("rrf_norm", entry.get("similarity", 0.0)))
        boost = _exact_match_boost(query, entry.get("content", ""), entry.get("metadata") or {})

        # Blend calibrated reranker (75%) + hybrid RRF/vector signal (25%) + exact boost
        if entry.get("reranker_used"):
            final_score = min(1.0, 0.75 * rr + 0.25 * max(0.0, min(1.0, rrf_norm)) + boost)
        else:
            final_score = min(1.0, max(0.0, min(1.0, rrf_norm)) + boost)

        entry["exact_boost"] = round(boost, 4)
        entry["final_score"] = round(final_score, 4)
        entry["_tokens"] = set(tokenize(entry.get("content", "")))
        enriched.append(entry)

    enriched.sort(key=lambda x: x["final_score"], reverse=True)

    # Confidence threshold filtering (never drop ALL results if we had at least one decent match)
    if min_rerank_score > 0:
        passing = [x for x in enriched if x["final_score"] >= min_rerank_score]
        stats["filteredLowConfidence"] = len(enriched) - len(passing)
        pool = passing if passing else enriched[:1]
    else:
        pool = enriched

    if not enable_diversity:
        selected = []
        doc_counts: Dict[str, int] = {}
        for cand in pool:
            src = str((cand.get("metadata") or {}).get("source_id", cand.get("id", "")))
            if max_chunks_per_doc > 0 and src and doc_counts.get(src, 0) >= max_chunks_per_doc:
                stats["filteredPerDocCap"] += 1
                continue
            doc_counts[src] = doc_counts.get(src, 0) + 1
            cand.pop("_tokens", None)
            selected.append(cand)
            if len(selected) >= top_k:
                break
        return selected, stats

    # Greedy MMR + near-duplicate suppression + per-document cap
    lam = min(max(diversity_lambda, 0.1), 1.0)
    selected: List[Dict[str, Any]] = []
    selected_token_sets: List[Set[str]] = []
    doc_counts: Dict[str, int] = {}
    remaining = list(pool)

    while remaining and len(selected) < top_k:
        best_idx = -1
        best_mmr = -1e9
        to_remove: List[int] = []

        for idx, cand in enumerate(remaining):
            src = str((cand.get("metadata") or {}).get("source_id", ""))
            if max_chunks_per_doc > 0 and src and doc_counts.get(src, 0) >= max_chunks_per_doc:
                stats["filteredPerDocCap"] += 1
                to_remove.append(idx)
                continue

            max_sim = max(
                (_jaccard_similarity(cand["_tokens"], s_toks) for s_toks in selected_token_sets),
                default=0.0,
            )
            if max_sim >= dedup_threshold:
                stats["filteredDuplicates"] += 1
                to_remove.append(idx)
                continue

            mmr_score = lam * cand["final_score"] - (1.0 - lam) * max_sim
            if mmr_score > best_mmr:
                best_mmr = mmr_score
                best_idx = idx

        # Drop rejected candidates from pool
        if to_remove:
            for r_idx in reversed(to_remove):
                if r_idx == best_idx:
                    best_idx = -1
                elif r_idx < best_idx:
                    best_idx -= 1
                remaining.pop(r_idx)

        if best_idx < 0:
            break

        chosen = remaining.pop(best_idx)
        chosen_tokens = chosen.pop("_tokens", set())
        src = str((chosen.get("metadata") or {}).get("source_id", ""))
        if src:
            doc_counts[src] = doc_counts.get(src, 0) + 1
        selected_token_sets.append(chosen_tokens)
        selected.append(chosen)

    return selected, stats


def rerank_results(
    query: str,
    results: List[Dict[str, Any]],
    top_k: int = 5,
    model_name: Optional[str] = None,
    *,
    min_rerank_score: float = 0.0,
    enable_diversity: bool = True,
    diversity_lambda: float = 0.72,
    max_chunks_per_doc: int = 3,
    return_stats: bool = False,
) -> Any:
    """Rerank search results with calibrated Cross-Encoder logits + MMR diversity."""
    if not results:
        return ([], {"inputCandidates": 0}) if return_stats else []

    model = get_reranker_model(model_name)
    pairs = [(query, r.get("content", "")) for r in results]

    try:
        raw_scores = model.predict(pairs)
        scored: List[Dict[str, Any]] = []
        for r, raw_s in zip(results, raw_scores):
            entry = dict(r)
            logit = float(raw_s)
            # Some rerankers (e.g., BGE/STS-B) already output [0, 1]; MS MARCO outputs unbounded logits
            calibrated = logit if (0.0 <= logit <= 1.0 and "stsb" in (model_name or settings.RERANKER_MODEL).lower()) else sigmoid(logit)
            entry["raw_rerank_logit"] = round(logit, 4)
            entry["rerank_score"] = round(calibrated, 4)
            entry["reranker_used"] = True
            entry["reranker_provider"] = f"local:{model_name or settings.RERANKER_MODEL}"
            scored.append(entry)

        selected, stats = apply_intelligent_selection(
            query,
            scored,
            top_k=top_k,
            min_rerank_score=min_rerank_score,
            enable_diversity=enable_diversity,
            diversity_lambda=diversity_lambda,
            max_chunks_per_doc=max_chunks_per_doc,
        )
        return (selected, stats) if return_stats else selected

    except Exception as e:
        logger.error(f"Cross-Encoder reranking error: {e}")
        fallback = results[:top_k]
        return (fallback, {"inputCandidates": len(results), "fallback": True}) if return_stats else fallback


def get_reranker_info() -> Dict[str, Any]:
    return {
        "model": settings.RERANKER_MODEL,
        "enabled": True,
        "top_k": settings.RERANK_TOP_K,
        "loaded_models": list(_reranker_models.keys()),
    }
