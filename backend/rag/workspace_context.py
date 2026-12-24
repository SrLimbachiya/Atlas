"""
Live RBAC-Scoped Atlas Workspace Snapshot for Self-Aware System/Inventory Answers.

Allows users to accurately ask Atlas about:
  - Total ingested documents, filenames, chunks, tags, and breakdown by Knowledge Space (strictly RBAC-filtered)
  - Their own roles, permissions, and accessible Knowledge Spaces
  - Active chat model/provider (and for Admin 'sagar' only: full Model Router config, downloaded local models,
    smart retrieval & governance settings, user/role counts, storage size, and recent background jobs)

Zero secrets or API keys are ever exposed. Non-admin users never see documents, counts, or metadata from
unauthorized spaces or admin-only telemetry.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

import auth
import documents_meta
import governance
import telemetry
from config import settings
from rag import local_models, model_router
from rag.vector_store import get_vector_store

_META_PATTERNS = [
    re.compile(r"\b(how many|total|count|number of|list|show|what)\b.{0,40}\b(doc|document|documents|file|files|chunk|chunks|ingested|uploaded|indexed|space|spaces)\b", re.I),
    re.compile(r"\b(in atlas|about atlas|atlas settings|atlas config|system info|system status|server health|storage|vectordb|chroma)\b", re.I),
    re.compile(r"\b(which|what|active|current|configured|downloaded)\b.{0,35}\b(model|models|embedding|reranker|re-arranger|provider|llm|vision|parser|retrieval|setting|settings|guardrail|governance)\b", re.I),
    re.compile(r"\b(my role|my roles|my permission|my permissions|who am i|what spaces|which spaces|access to|how many users|total users|recent jobs|background jobs)\b", re.I),
]


def is_atlas_meta_question(query: str) -> bool:
    """Return True when the user is asking about Atlas's own live state, inventory, models, or settings."""
    q = (query or "").strip()
    if not q:
        return False
    return any(p.search(q) for p in _META_PATTERNS)


def _list_kg_docs_fast(allowed_spaces: List[str]) -> List[Dict[str, Any]]:
    """Fast, zero-init read of LightRAG doc status JSON files inside allowed spaces."""
    docs: List[Dict[str, Any]] = []
    for sid in allowed_spaces:
        safe_sid = re.sub(r"[^a-zA-Z0-9_-]+", "_", sid or "general")
        status_file = settings.data_path / "spaces" / safe_sid / "lightrag" / "kv_store_doc_status.json"
        if not status_file.is_file():
            continue
        try:
            raw = json.loads(status_file.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                for doc_id, info in raw.items():
                    if not isinstance(info, dict):
                        continue
                    fp = info.get("file_path") or ""
                    name = Path(fp).name if fp else str(doc_id)
                    docs.append(
                        {
                            "id": str(doc_id),
                            "name": name,
                            "space_id": sid,
                            "chunks": int(info.get("chunks_count") or 0),
                        }
                    )
        except Exception:
            pass
    return docs


def _collect_authorized_inventory(allowed_spaces: List[str]) -> Dict[str, Any]:
    """Build exact deduplicated document inventory restricted strictly to allowed_spaces."""
    if not allowed_spaces:
        return {"totalDocuments": 0, "totalChunks": 0, "bySpace": {}, "documents": []}

    vs = get_vector_store()
    chroma_docs = vs.get_all_documents(allowed_space_ids=allowed_spaces)
    kg_docs = _list_kg_docs_fast(allowed_spaces)
    meta_map = documents_meta.get_meta_map_for_spaces(allowed_space_ids=allowed_spaces)

    seen_keys: Dict[str, Dict[str, Any]] = {}

    for d in chroma_docs:
        sid = d.get("space_id") or "general"
        if sid not in allowed_spaces:
            continue
        doc_id = str(d.get("id") or "")
        name = str(d.get("name") or doc_id)
        key = f"{sid}::{name.lower()}"
        meta = meta_map.get(doc_id) or {}
        seen_keys[key] = {
            "id": doc_id,
            "name": name,
            "spaceId": sid,
            "chunks": int(d.get("chunks") or 0),
            "engine": "vector",
            "tags": meta.get("tags") or [],
        }

    for d in kg_docs:
        sid = d.get("spaceId") or d.get("space_id") or "general"
        if sid not in allowed_spaces:
            continue
        doc_id = str(d.get("id") or "")
        name = str(d.get("name") or doc_id)
        key = f"{sid}::{name.lower()}"
        meta = meta_map.get(doc_id) or {}
        if key in seen_keys:
            seen_keys[key]["engine"] = "atlas+vector"
            seen_keys[key]["chunks"] = max(seen_keys[key]["chunks"], int(d.get("chunks") or 0))
        else:
            seen_keys[key] = {
                "id": doc_id,
                "name": name,
                "spaceId": sid,
                "chunks": int(d.get("chunks") or 0),
                "engine": "atlas",
                "tags": meta.get("tags") or [],
            }

    docs = sorted(seen_keys.values(), key=lambda x: (x["spaceId"], x["name"].lower()))
    by_space: Dict[str, Dict[str, Any]] = {sid: {"documents": 0, "chunks": 0, "files": []} for sid in allowed_spaces}
    total_chunks = 0
    for d in docs:
        sid = d["spaceId"]
        if sid not in by_space:
            by_space[sid] = {"documents": 0, "chunks": 0, "files": []}
        by_space[sid]["documents"] += 1
        by_space[sid]["chunks"] += d["chunks"]
        by_space[sid]["files"].append(d["name"])
        total_chunks += d["chunks"]

    return {
        "totalDocuments": len(docs),
        "totalChunks": total_chunks,
        "bySpace": by_space,
        "documents": docs,
    }


def build_live_workspace_snapshot(
    user: Dict[str, Any],
    allowed_spaces: List[str],
    active_model_override: Optional[str] = None,
) -> str:
    """
    Generate a concise, factual, strictly RBAC-filtered live snapshot of Atlas state.
    Never exposes API keys, secrets, or unauthorized spaces.
    """
    is_admin = bool(user.get("isSuperAdmin"))
    inv = _collect_authorized_inventory(allowed_spaces)

    space_lookup = {s["id"]: s for s in (user.get("spaces") or [])}
    lines: List[str] = [
        "[ATLAS LIVE WORKSPACE SNAPSHOT — Verified Real-Time Facts]",
        f"Current User: {user.get('displayName') or user.get('username')} (@{user.get('username')}) | Role(s): {', '.join(user.get('roles') or []) or 'consumer'} | Account Tier: {'Admin' if is_admin else 'Consumer'}",
        f"Scoped Authorized Knowledge Spaces ({len(allowed_spaces)}): "
        + ", ".join(
            f"{space_lookup.get(sid, {}).get('name', sid)} ({sid})"
            for sid in allowed_spaces
        ),
        f"Total Ingested Documents in Authorized Scope: {inv['totalDocuments']} document(s) across {inv['totalChunks']} indexed chunk(s)",
    ]

    for sid in allowed_spaces:
        info = inv["bySpace"].get(sid, {"documents": 0, "chunks": 0, "files": []})
        sname = space_lookup.get(sid, {}).get("name", sid)
        files_preview = ", ".join(info["files"][:15]) if info["files"] else "none"
        if len(info["files"]) > 15:
            files_preview += f" (+{len(info['files']) - 15} more)"
        lines.append(
            f"  - Space '{sname}' ({sid}): {info['documents']} doc(s), {info['chunks']} chunk(s) | Files: {files_preview}"
        )

    chat_cfg = model_router.get_task_config_raw("chat")
    active_chat_model = active_model_override or chat_cfg.get("model", "")
    lines.append(
        f"Active Chat Model: {active_chat_model} (Provider: {chat_cfg.get('provider', '')})"
    )

    # Admin-only full system, model routing, retrieval, governance & telemetry snapshot
    if is_admin:
        try:
            routing = model_router.get_model_routing_public()
            tasks = routing.get("tasks") or {}
            lines.append("Configured Model Routing (Admin View, secrets redacted):")
            for tname in ("chat", "embedding", "retrieval", "reranker", "vision"):
                t = tasks.get(tname) or {}
                extra = f", {t.get('dimensions')}d" if tname == "embedding" and t.get("dimensions") else ""
                lines.append(
                    f"  - {tname}: provider={t.get('provider')} | model={t.get('model')}{extra} | key_configured={t.get('apiKeyConfigured')}"
                )

            sr = routing.get("smartRetrieval") or {}
            lines.append(
                "Smart Retrieval Settings: "
                f"hybrid_search={sr.get('enableHybridSearch')} (alpha={sr.get('hybridAlpha')}), "
                f"reranking={sr.get('enableReranking')} (top_k={sr.get('topK')} -> rerank_top_k={sr.get('rerankTopK')}, min_score={sr.get('minRerankScore')}), "
                f"diversity_mmr={sr.get('enableDiversity')} (max_chunks_per_doc={sr.get('maxChunksPerDoc')}), "
                f"query_rewrite={sr.get('enableQueryRewrite')}, hyde={sr.get('enableHyde')}"
            )
        except Exception:
            pass

        try:
            lm_list = local_models.list_local_models()
            downloaded = [m for m in lm_list if m.get("status") == "downloaded"]
            if downloaded:
                dl_str = ", ".join(
                    f"{m.get('hfRepo') or m.get('id')} ({m.get('taskType')}, {m.get('diskSizeMb')} MB)"
                    for m in downloaded[:10]
                )
            else:
                dl_str = "none downloaded"
            lines.append(f"Downloaded Local Models ({len(downloaded)}): {dl_str}")
        except Exception:
            pass

        try:
            gov = governance.get_governance_settings()
            lines.append(
                "Governance & Guardrails: "
                f"prompt_injection_shield={gov.get('enablePromptInjectionGuard')}, "
                f"strict_grounding={gov.get('enableStrictGrounding')} (min_score={gov.get('strictGroundingMinScore')}), "
                f"pii_redaction={gov.get('enablePiiRedaction')}, preset={gov.get('activePreset')}"
            )
        except Exception:
            pass

        try:
            users_count = len(auth.list_all_users())
            roles_count = len(auth.list_all_roles())
            sessions_count = len(auth.list_active_sessions())
            srv = telemetry.get_server_resources()
            jobs = telemetry.list_jobs(limit=5)
            running_jobs = sum(1 for j in jobs if j.get("status") == "running")
            lines.append(
                f"System & RBAC Stats: users={users_count}, roles={roles_count}, active_sessions={sessions_count}, "
                f"running_jobs={running_jobs}, cpu={srv.get('cpuPercent')}%, mem={srv.get('memoryPercent')}%, disk={srv.get('diskPercent')}%"
            )
        except Exception:
            pass

    lines.append("[END ATLAS LIVE WORKSPACE SNAPSHOT]")
    return "\n".join(lines)
