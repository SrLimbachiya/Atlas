"""
Local SQLite Telemetry, Per-Model & Per-User Usage Analytics, Background Jobs & Server Health.

100% file-based inside backend/data/atlas.db (zero external services).
"""

from __future__ import annotations

import platform
import shutil
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from auth import get_db
from config import settings

SERVER_START_TIME = time.time()

# Approximate USD cost per 1M tokens (input, output) for practical financial governance.
# Local / Ollama models automatically price at $0.00.
MODEL_PRICING_PER_1M: Dict[str, Tuple[float, float]] = {
    "gpt-4o-mini": (0.15, 0.60),
    "gpt-4o": (2.50, 10.00),
    "gpt-4.1-mini": (0.40, 1.60),
    "gpt-4.1": (2.00, 8.00),
    "o3-mini": (1.10, 4.40),
    "text-embedding-3-small": (0.02, 0.0),
    "text-embedding-3-large": (0.13, 0.0),
    "text-embedding-ada-002": (0.10, 0.0),
    "claude-3-5-haiku": (0.80, 4.00),
    "claude-3-5-sonnet": (3.00, 15.00),
    "claude-3-7-sonnet": (3.00, 15.00),
    "gemini-2.0-flash": (0.10, 0.40),
    "gemini-2.5-flash": (0.15, 0.60),
    "gemini-2.5-pro": (1.25, 10.00),
    "text-embedding-004": (0.01, 0.0),
    "deepseek-chat": (0.27, 1.10),
    "deepseek-reasoner": (0.55, 2.19),
    "llama-3.3-70b": (0.59, 0.79),
    "llama-3.1-8b": (0.05, 0.08),
    "mistral-large": (2.00, 6.00),
    "mistral-small": (0.20, 0.60),
    "grok-3-mini": (0.30, 0.50),
    "grok-3": (3.00, 15.00),
    "sonar-pro": (3.00, 15.00),
    "sonar": (1.00, 1.00),
    "voyage-3": (0.06, 0.0),
    "rerank-v3.5": (0.20, 0.0),
    "rerank-2": (0.05, 0.0),
    "jina-reranker": (0.05, 0.0),
}


def estimate_cost_usd(provider: str, model: str, prompt_tokens: int, completion_tokens: int) -> float:
    """Estimate USD spend from provider/model token usage ($0.00 for local servers)."""
    prov = (provider or "").lower()
    if prov in ("local", "ollama", "lmstudio", "vllm", "none"):
        return 0.0
    m = (model or "").lower()
    in_rate, out_rate = 0.0, 0.0
    for key, rates in MODEL_PRICING_PER_1M.items():
        if key in m:
            in_rate, out_rate = rates
            break
    if in_rate == 0.0 and out_rate == 0.0:
        in_rate, out_rate = (0.50, 1.50)
    return ((prompt_tokens / 1_000_000.0) * in_rate) + ((completion_tokens / 1_000_000.0) * out_rate)


def _window_cutoff_iso(window: str) -> Optional[str]:
    w = (window or "7d").lower()
    now = datetime.now(timezone.utc)
    if w == "24h":
        return (now - timedelta(hours=24)).isoformat()
    if w == "7d":
        return (now - timedelta(days=7)).isoformat()
    if w == "30d":
        return (now - timedelta(days=30)).isoformat()
    return None


def _percentile(sorted_vals: List[int], p: float) -> int:
    if not sorted_vals:
        return 0
    idx = min(max(int(round((p / 100.0) * (len(sorted_vals) - 1))), 0), len(sorted_vals) - 1)
    return int(sorted_vals[idx])


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def init_telemetry_db() -> None:
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS usage_events (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                username TEXT NOT NULL,
                task_type TEXT NOT NULL,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                prompt_tokens INTEGER NOT NULL DEFAULT 0,
                completion_tokens INTEGER NOT NULL DEFAULT 0,
                total_tokens INTEGER NOT NULL DEFAULT 0,
                latency_ms INTEGER NOT NULL DEFAULT 0,
                space_id TEXT NOT NULL DEFAULT 'general',
                status TEXT NOT NULL DEFAULT 'success',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS process_jobs (
                id TEXT PRIMARY KEY,
                job_type TEXT NOT NULL,
                title TEXT NOT NULL,
                space_id TEXT NOT NULL DEFAULT 'all',
                initiated_by TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'running',
                progress REAL NOT NULL DEFAULT 0.0,
                total_items INTEGER NOT NULL DEFAULT 0,
                processed_items INTEGER NOT NULL DEFAULT 0,
                message TEXT NOT NULL DEFAULT '',
                error TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                completed_at TEXT
            );
            """
        )


# ─── Usage Tracking ──────────────────────────────────────────────────────
def record_usage(
    user_id: str,
    username: str,
    task_type: str,
    provider: str,
    model: str,
    prompt_tokens: int = 0,
    completion_tokens: int = 0,
    total_tokens: Optional[int] = None,
    latency_ms: int = 0,
    space_id: str = "general",
    status: str = "success",
) -> None:
    tot = total_tokens if total_tokens is not None else (prompt_tokens + completion_tokens)
    try:
        with get_db() as conn:
            conn.execute(
                """
                INSERT INTO usage_events
                  (id, user_id, username, task_type, provider, model,
                   prompt_tokens, completion_tokens, total_tokens, latency_ms, space_id, status, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    f"use_{uuid.uuid4().hex[:12]}",
                    user_id or "system",
                    username or "system",
                    task_type,
                    provider,
                    model,
                    int(prompt_tokens),
                    int(completion_tokens),
                    int(tot),
                    int(latency_ms),
                    space_id or "general",
                    status,
                    _utc_now(),
                ),
            )
    except Exception:
        pass


def get_usage_by_model(window: str = "all") -> List[Dict[str, Any]]:
    cutoff = _window_cutoff_iso(window)
    where = "WHERE created_at >= ?" if cutoff else ""
    params = (cutoff,) if cutoff else ()
    with get_db() as conn:
        rows = conn.execute(
            f"""
            SELECT task_type, provider, model,
                   COUNT(*) AS calls,
                   COALESCE(SUM(prompt_tokens), 0) AS prompt_tokens,
                   COALESCE(SUM(completion_tokens), 0) AS completion_tokens,
                   COALESCE(SUM(total_tokens), 0) AS total_tokens,
                   ROUND(AVG(latency_ms), 0) AS avg_latency_ms,
                   SUM(CASE WHEN status != 'success' THEN 1 ELSE 0 END) AS errors,
                   MAX(created_at) AS last_used_at
            FROM usage_events
            {where}
            GROUP BY task_type, provider, model
            ORDER BY calls DESC, total_tokens DESC
            """,
            params,
        ).fetchall()
        out: List[Dict[str, Any]] = []
        for r in rows:
            p_tok = int(r["prompt_tokens"] or 0)
            c_tok = int(r["completion_tokens"] or 0)
            est = estimate_cost_usd(r["provider"], r["model"], p_tok, c_tok)
            out.append(
                {
                    "taskType": r["task_type"],
                    "provider": r["provider"],
                    "model": r["model"],
                    "calls": int(r["calls"]),
                    "promptTokens": p_tok,
                    "completionTokens": c_tok,
                    "totalTokens": int(r["total_tokens"]),
                    "estimatedCostUsd": round(est, 5),
                    "avgLatencyMs": int(r["avg_latency_ms"] or 0),
                    "errors": int(r["errors"] or 0),
                    "lastUsedAt": r["last_used_at"],
                }
            )
        return out


def get_usage_by_user(window: str = "all") -> List[Dict[str, Any]]:
    cutoff = _window_cutoff_iso(window)
    where = "WHERE created_at >= ?" if cutoff else ""
    params = (cutoff,) if cutoff else ()
    with get_db() as conn:
        rows = conn.execute(
            f"""
            SELECT user_id, username, task_type, provider, model,
                   prompt_tokens, completion_tokens, total_tokens, latency_ms, created_at
            FROM usage_events
            {where}
            """,
            params,
        ).fetchall()
        by_user: Dict[str, Dict[str, Any]] = {}
        for r in rows:
            uid = r["user_id"]
            if uid not in by_user:
                by_user[uid] = {
                    "userId": uid,
                    "username": r["username"],
                    "totalCalls": 0,
                    "queryCalls": 0,
                    "ingestCalls": 0,
                    "totalTokens": 0,
                    "estimatedCostUsd": 0.0,
                    "_lat_sum": 0,
                    "lastActiveAt": r["created_at"],
                }
            u = by_user[uid]
            u["totalCalls"] += 1
            if r["task_type"] in ("chat", "retrieval", "vision"):
                u["queryCalls"] += 1
            elif r["task_type"] == "ingestion":
                u["ingestCalls"] += 1
            u["totalTokens"] += int(r["total_tokens"] or 0)
            u["estimatedCostUsd"] += estimate_cost_usd(
                r["provider"], r["model"], int(r["prompt_tokens"] or 0), int(r["completion_tokens"] or 0)
            )
            u["_lat_sum"] += int(r["latency_ms"] or 0)
            if r["created_at"] > u["lastActiveAt"]:
                u["lastActiveAt"] = r["created_at"]

        result = []
        for u in by_user.values():
            avg_lat = int(round(u["_lat_sum"] / max(u["totalCalls"], 1)))
            result.append(
                {
                    "userId": u["userId"],
                    "username": u["username"],
                    "totalCalls": u["totalCalls"],
                    "queryCalls": u["queryCalls"],
                    "ingestCalls": u["ingestCalls"],
                    "totalTokens": u["totalTokens"],
                    "estimatedCostUsd": round(u["estimatedCostUsd"], 5),
                    "avgLatencyMs": avg_lat,
                    "lastActiveAt": u["lastActiveAt"],
                }
            )
        result.sort(key=lambda x: (x["totalCalls"], x["totalTokens"]), reverse=True)
        return result


def get_usage_totals(window: str = "all") -> Dict[str, Any]:
    cutoff = _window_cutoff_iso(window)
    where = "WHERE created_at >= ?" if cutoff else ""
    params = (cutoff,) if cutoff else ()
    with get_db() as conn:
        row = conn.execute(
            f"""
            SELECT COUNT(*) AS total_events,
                   COALESCE(SUM(total_tokens), 0) AS total_tokens,
                   ROUND(AVG(latency_ms), 0) AS avg_latency_ms
            FROM usage_events
            {where}
            """,
            params,
        ).fetchone()
        return {
            "totalEvents": int(row["total_events"] or 0),
            "totalTokens": int(row["total_tokens"] or 0),
            "avgLatencyMs": int(row["avg_latency_ms"] or 0),
        }


def get_observability_metrics(window: str = "7d") -> Dict[str, Any]:
    """Compute practical production LLMOps metrics: p50/p95/p99 latency, stage breakdown, unit costs & daily trend."""
    cutoff = _window_cutoff_iso(window)
    where = "WHERE created_at >= ?" if cutoff else ""
    params = (cutoff,) if cutoff else ()

    with get_db() as conn:
        rows = conn.execute(
            f"""
            SELECT task_type, provider, model, prompt_tokens, completion_tokens,
                   total_tokens, latency_ms, status, created_at
            FROM usage_events
            {where}
            ORDER BY created_at ASC
            """,
            params,
        ).fetchall()

    all_latencies: List[int] = []
    chat_latencies: List[int] = []
    stage_latencies: Dict[str, List[int]] = {}
    total_prompt = 0
    total_completion = 0
    total_cost = 0.0
    error_count = 0
    query_calls = 0

    daily_map: Dict[str, Dict[str, Any]] = {}
    days_to_show = 7 if window in ("24h", "7d") else 14
    today = datetime.now(timezone.utc).date()
    for offset in range(days_to_show - 1, -1, -1):
        d_key = (today - timedelta(days=offset)).isoformat()
        daily_map[d_key] = {
            "date": d_key,
            "calls": 0,
            "errors": 0,
            "tokens": 0,
            "costUsd": 0.0,
            "_lat_sum": 0,
        }

    for r in rows:
        task = r["task_type"]
        lat = int(r["latency_ms"] or 0)
        p_tok = int(r["prompt_tokens"] or 0)
        c_tok = int(r["completion_tokens"] or 0)
        tot_tok = int(r["total_tokens"] or 0)
        cost = estimate_cost_usd(r["provider"], r["model"], p_tok, c_tok)
        is_err = (r["status"] or "success") != "success"

        all_latencies.append(lat)
        stage_latencies.setdefault(task, []).append(lat)
        if task in ("chat", "vision"):
            chat_latencies.append(lat)
            query_calls += 1
        total_prompt += p_tok
        total_completion += c_tok
        total_cost += cost
        if is_err:
            error_count += 1

        day_key = str(r["created_at"])[:10]
        if day_key in daily_map:
            bucket = daily_map[day_key]
            bucket["calls"] += 1
            if is_err:
                bucket["errors"] += 1
            bucket["tokens"] += tot_tok
            bucket["costUsd"] += cost
            bucket["_lat_sum"] += lat

    target_lats = sorted(chat_latencies if chat_latencies else all_latencies)
    stage_order = ["embedding", "retrieval", "reranker", "chat", "vision"]
    stage_breakdown = []
    for st in stage_order:
        vals = sorted(stage_latencies.get(st, []))
        if vals:
            stage_breakdown.append(
                {
                    "stage": st,
                    "calls": len(vals),
                    "avgMs": int(round(sum(vals) / len(vals))),
                    "p95Ms": _percentile(vals, 95),
                }
            )

    daily_series = []
    for d in daily_map.values():
        avg_lat = int(round(d["_lat_sum"] / max(d["calls"], 1))) if d["calls"] else 0
        daily_series.append(
            {
                "date": d["date"],
                "calls": d["calls"],
                "errors": d["errors"],
                "tokens": d["tokens"],
                "avgLatencyMs": avg_lat,
                "costUsd": round(d["costUsd"], 5),
            }
        )

    total_events = len(rows)
    error_rate = round((error_count / total_events) * 100.0, 1) if total_events > 0 else 0.0
    inflation_ratio = round(total_prompt / total_completion, 2) if total_completion > 0 else 0.0
    cost_per_query = round(total_cost / query_calls, 5) if query_calls > 0 else 0.0

    return {
        "window": window,
        "totalEvents": total_events,
        "queryCalls": query_calls,
        "errorCount": error_count,
        "errorRate": error_rate,
        "latency": {
            "avgMs": int(round(sum(target_lats) / len(target_lats))) if target_lats else 0,
            "p50Ms": _percentile(target_lats, 50),
            "p95Ms": _percentile(target_lats, 95),
            "p99Ms": _percentile(target_lats, 99),
        },
        "stageBreakdown": stage_breakdown,
        "cost": {
            "estimatedTotalUsd": round(total_cost, 5),
            "costPerQueryUsd": cost_per_query,
            "promptTokens": total_prompt,
            "completionTokens": total_completion,
            "contextInflationRatio": inflation_ratio,
        },
        "dailySeries": daily_series,
    }


# ─── Background Process / Job Tracking ───────────────────────────────────
def create_job(
    job_type: str,
    title: str,
    initiated_by: str,
    space_id: str = "all",
    total_items: int = 0,
    message: str = "Starting...",
) -> Dict[str, Any]:
    jid = f"job_{uuid.uuid4().hex[:10]}"
    now = _utc_now()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO process_jobs
              (id, job_type, title, space_id, initiated_by, status, progress, total_items, processed_items, message, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 'running', 0.0, ?, 0, ?, ?, ?)
            """,
            (jid, job_type, title, space_id, initiated_by, total_items, message, now, now),
        )
    prune_old_jobs()
    return get_job(jid) or {"id": jid}


def update_job(
    job_id: str,
    progress: Optional[float] = None,
    processed_items: Optional[int] = None,
    total_items: Optional[int] = None,
    message: Optional[str] = None,
    status: Optional[str] = None,
    error: Optional[str] = None,
) -> None:
    now = _utc_now()
    fields = ["updated_at = ?"]
    vals: List[Any] = [now]
    if progress is not None:
        fields.append("progress = ?")
        vals.append(min(max(float(progress), 0.0), 100.0))
    if processed_items is not None:
        fields.append("processed_items = ?")
        vals.append(int(processed_items))
    if total_items is not None:
        fields.append("total_items = ?")
        vals.append(int(total_items))
    if message is not None:
        fields.append("message = ?")
        vals.append(message)
    if status is not None:
        fields.append("status = ?")
        vals.append(status)
        if status in ("completed", "failed"):
            fields.append("completed_at = ?")
            vals.append(now)
    if error is not None:
        fields.append("error = ?")
        vals.append(error)
    vals.append(job_id)

    with get_db() as conn:
        conn.execute(f"UPDATE process_jobs SET {', '.join(fields)} WHERE id = ?", vals)


def get_job(job_id: str) -> Optional[Dict[str, Any]]:
    with get_db() as conn:
        r = conn.execute("SELECT * FROM process_jobs WHERE id = ?", (job_id,)).fetchone()
        if not r:
            return None
        return _format_job(r)


def recover_interrupted_jobs() -> int:
    """Mark any leftover 'running' jobs from a prior server shutdown/restart as interrupted."""
    now = _utc_now()
    with get_db() as conn:
        cur = conn.execute(
            """
            UPDATE process_jobs
            SET status = 'failed',
                message = 'Interrupted by server restart',
                error = COALESCE(error, 'Interrupted by server restart'),
                updated_at = ?,
                completed_at = ?
            WHERE status = 'running'
            """,
            (now, now),
        )
        recovered = int(cur.rowcount or 0)
    prune_old_jobs()
    return recovered


def prune_old_jobs(keep_finished: int = 50, max_age_days: int = 7) -> int:
    """Auto-prune old finished jobs so process_jobs never piles up unboundedly."""
    cutoff = (datetime.now(timezone.utc) - timedelta(days=max_age_days)).isoformat()
    with get_db() as conn:
        cur1 = conn.execute(
            "DELETE FROM process_jobs WHERE status != 'running' AND updated_at < ?",
            (cutoff,),
        )
        cur2 = conn.execute(
            """
            DELETE FROM process_jobs
            WHERE status != 'running'
              AND id NOT IN (
                  SELECT id FROM process_jobs
                  WHERE status != 'running'
                  ORDER BY updated_at DESC
                  LIMIT ?
              )
            """,
            (max(1, int(keep_finished)),),
        )
        return int((cur1.rowcount or 0) + (cur2.rowcount or 0))


def delete_job(job_id: str, username: Optional[str] = None, is_super_admin: bool = False) -> bool:
    """Delete a single finished (completed/failed) job respecting user ownership."""
    with get_db() as conn:
        if is_super_admin:
            cur = conn.execute(
                "DELETE FROM process_jobs WHERE id = ? AND status != 'running'",
                (job_id,),
            )
        else:
            cur = conn.execute(
                "DELETE FROM process_jobs WHERE id = ? AND status != 'running' AND initiated_by = ?",
                (job_id, username or ""),
            )
        return bool(cur.rowcount and cur.rowcount > 0)


def clear_finished_jobs(username: Optional[str] = None, is_super_admin: bool = False) -> int:
    """Clear all finished (completed/failed) jobs visible to the user (leaves running jobs intact)."""
    with get_db() as conn:
        if is_super_admin:
            cur = conn.execute("DELETE FROM process_jobs WHERE status != 'running'")
        else:
            cur = conn.execute(
                "DELETE FROM process_jobs WHERE status != 'running' AND initiated_by = ?",
                (username or "",),
            )
        return int(cur.rowcount or 0)


def list_jobs(limit: int = 25) -> List[Dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM process_jobs ORDER BY CASE WHEN status='running' THEN 0 ELSE 1 END, created_at DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [_format_job(r) for r in rows]


def _format_job(r: Any) -> Dict[str, Any]:
    return {
        "id": r["id"],
        "jobType": r["job_type"],
        "title": r["title"],
        "spaceId": r["space_id"],
        "initiatedBy": r["initiated_by"],
        "status": r["status"],
        "progress": round(float(r["progress"] or 0.0), 1),
        "totalItems": int(r["total_items"] or 0),
        "processedItems": int(r["processed_items"] or 0),
        "message": r["message"],
        "error": r["error"],
        "createdAt": r["created_at"],
        "updatedAt": r["updated_at"],
        "completedAt": r["completed_at"],
    }


# ─── Live Server Health & System Resources ───────────────────────────────
def get_server_resources() -> Dict[str, Any]:
    uptime_seconds = int(time.time() - SERVER_START_TIME)
    du = shutil.disk_usage(str(settings.data_path))
    disk_used_gb = round(du.used / (1024 ** 3), 2)
    disk_total_gb = round(du.total / (1024 ** 3), 2)
    disk_percent = round((du.used / du.total) * 100.0, 1) if du.total else 0.0

    cpu_percent = 0.0
    mem_percent = 0.0
    mem_used_gb = 0.0
    mem_total_gb = 0.0
    try:
        import psutil

        cpu_percent = round(psutil.cpu_percent(interval=None), 1)
        vm = psutil.virtual_memory()
        mem_percent = round(vm.percent, 1)
        mem_used_gb = round(vm.used / (1024 ** 3), 2)
        mem_total_gb = round(vm.total / (1024 ** 3), 2)
    except Exception:
        pass

    return {
        "platform": f"{platform.system()} {platform.machine()}",
        "pythonVersion": platform.python_version(),
        "uptimeSeconds": uptime_seconds,
        "cpuPercent": cpu_percent,
        "memoryPercent": mem_percent,
        "memoryUsedGb": mem_used_gb,
        "memoryTotalGb": mem_total_gb,
        "diskPercent": disk_percent,
        "diskUsedGb": disk_used_gb,
        "diskTotalGb": disk_total_gb,
    }
