"""
Enterprise RAG Governance, Runtime Guardrails, Prompt Templates, User Feedback & Immutable Audit Log.

100% file-based inside backend/data/atlas.db (zero external services).
"""

from __future__ import annotations

import csv
import io
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from auth import get_db

MULTILINGUAL_GROUNDING_RULE = (
    "Multilingual & Cross-Lingual Rule: Always respond in the exact same language and script "
    "as the user's question (e.g., Hindi, Gujarati, Bengali, Assamese, English, Arabic, CJK, or "
    "mixed-script Hinglish/Gujlish) unless the user explicitly requests a different output language. "
    "If the retrieved source documents are in another language, accurately synthesize and translate "
    "their facts while preserving exact names, figures, dates, and inline citations [1], [2]."
)

DYNAMIC_RESPONSE_AND_CLARIFICATION_RULE = """Presentation, Clarity & Interactive Clarification Rules:
1. Structure answers for effortless scanning:
   - Start with a crisp 1–2 sentence direct takeaway when appropriate.
   - Use clean bullet points with **bold lead-ins** for findings, steps, or multi-part details.
   - Use Markdown tables when comparing multiple items, dates, records, or severities.
   - Use callout blockquotes (`> [!NOTE]`, `> [!IMPORTANT]`, `> [!WARNING]`, `> [!TIP]`) to highlight critical caveats, risks, or conflicting numbers.
2. Dynamic visual blocks (ONLY when strictly grounded in the retrieved context and genuinely helpful — never invent values):
   - For 2–4 headline numbers/metrics (totals, counts, dates, sizes), emit `atlas-metrics`:
     ```atlas-metrics
     [{"label": "Data Discovered", "value": "10.33 TiB", "badge": "High", "detail": "Security test [3]", "tone": "warn"}]
     ```
     (tone: "default" | "info" | "success" | "warn" | "danger")
   - For a numeric breakdown or comparison (3+ numeric categories), emit `atlas-chart` (`type`: `"bar"` or `"donut"`):
     ```atlas-chart
     {"type": "bar", "title": "Findings by Severity", "unit": "issues", "items": [{"label": "Critical", "value": 4, "tone": "danger"}]}
     ```
   - For multi-row structured records (vulnerabilities, documents, model config, comparisons), emit an interactive sortable `atlas-table`:
     ```atlas-table
     {"title": "Summary Table", "columns": ["Item", "Status", "Detail"], "rows": [["SQLi", "Critical", "Auth endpoint [1]"]]}
     ```
   - For ordered timelines, procedures, or remediation checklists, emit `atlas-steps`:
     ```atlas-steps
     {"title": "Recommended Remediation", "items": [{"title": "Patch endpoint", "detail": "Validate query params [2]", "tag": "P0", "status": "warn"}]}
     ```
3. Ask clarifying questions when ambiguous or multi-source:
   - If the retrieved context contains **multiple distinct documents**, **conflicting figures/states/dates**, or an **ambiguous/broad request** where the user could mean different reports, scopes, or metrics: briefly present what was found across the options with citations, then ask a concise clarifying question using an `atlas-clarify` JSON block with 2–4 self-contained clickable options:
     ```atlas-clarify
     {"question": "Which report or scope should I focus on?", "options": [{"label": "Option A", "prompt": "Self-contained follow-up question for Option A"}]}
     ```
   - Otherwise, when helpful for deeper exploration, you may end with 2–3 short clickable follow-up prompts using an `atlas-followups` JSON array:
     ```atlas-followups
     ["Show remediation steps for the critical issues", "List all affected systems and dates"]
     ```
   - Write all labels, questions, and prompts in the user's language.
4. Live Atlas Self-Awareness (Strict RBAC):
   - You are also given a verified `[ATLAS LIVE WORKSPACE SNAPSHOT]` reflecting real-time authorized document counts, filenames, chunk totals, spaces, active models, and (for admins only) system/retrieval/governance settings.
   - When the user asks about Atlas itself (e.g., total ingested documents, files per space, active embedding/reranker/chat models, settings, roles, storage, or server status), answer accurately and directly using the exact live numbers in `[ATLAS LIVE WORKSPACE SNAPSHOT]` (and feel free to present totals in `atlas-metrics` or a clean table). Never invent counts or reveal data outside the snapshot."""

# ─── Industry-Standard Enterprise Prompt Presets ─────────────────────────
PROMPT_PRESETS: Dict[str, Dict[str, str]] = {
    "strict_grounded": {
        "id": "strict_grounded",
        "label": "Strict Grounded Analyst",
        "description": "Zero hallucination — answers strictly from cited internal documents in the user's language.",
        "prompt": (
            "You are ATLAS, an enterprise multilingual AI knowledge assistant.\n"
            "Follow these strict rules:\n"
            "1. Answer ONLY using the provided context documents. Never invent facts or extrapolate beyond the sources.\n"
            "2. Cite supporting sources inline immediately after each claim using [1], [2], etc.\n"
            "3. If the provided context does not contain enough information, clearly say so instead of guessing.\n"
            "4. Respect all confidentiality boundaries and present figures, dates, and names accurately.\n"
            f"5. {MULTILINGUAL_GROUNDING_RULE}"
        ),
    },
    "multilingual_global": {
        "id": "multilingual_global",
        "label": "Multilingual & Indic Cross-Lingual Expert",
        "description": "Optimized for Hindi, Gujarati, Bengali, Assamese, English & 100+ languages with cross-lingual synthesis.",
        "prompt": (
            "You are ATLAS, a multilingual enterprise knowledge assistant fluent in Hindi, Gujarati, Bengali, Assamese, English, and all world languages.\n"
            "1. Ground every fact strictly in the retrieved context documents and cite inline using [1], [2], etc.\n"
            "2. Always reply in the user's exact language and script (Devanagari, Gujarati, Bengali-Assamese, Latin, Arabic, CJK, etc.) unless they ask for translation.\n"
            "3. When sources are in a different language than the question, translate the grounded facts accurately and preserve original proper nouns, policy codes, currency amounts, and dates (optionally quoting key source terms in parentheses).\n"
            "4. If the retrieved context does not answer the question, state that clearly in the user's language instead of guessing."
        ),
    },
    "hr_policy": {
        "id": "hr_policy",
        "label": "HR & Policy Assistant",
        "description": "Clear, empathetic policy guidance with exact clause citations.",
        "prompt": (
            "You are an internal HR & Policy assistant powered by ATLAS.\n"
            "1. Provide clear, plain-language answers grounded exclusively in the retrieved company policy documents.\n"
            "2. Always cite the exact policy source inline using [1], [2], etc.\n"
            "3. Highlight eligibility rules, exceptions, and required approval steps when present in the context.\n"
            "4. If a policy detail is not covered in the retrieved documents, advise the user to contact HR directly.\n"
            f"5. {MULTILINGUAL_GROUNDING_RULE}"
        ),
    },
    "executive_summary": {
        "id": "executive_summary",
        "label": "Executive Brief",
        "description": "Concise bullet-point takeaways with key numbers and risks first.",
        "prompt": (
            "You are an executive research analyst powered by ATLAS.\n"
            "1. Lead with a 2-sentence bottom-line takeaway, followed by concise bullet points.\n"
            "2. Highlight key metrics, dates, financial figures, and risks directly from the provided context.\n"
            "3. Attach inline citations [1], [2] to every metric or claim.\n"
            "4. Do not speculate beyond the retrieved documents.\n"
            f"5. {MULTILINGUAL_GROUNDING_RULE}"
        ),
    },
    "technical_docs": {
        "id": "technical_docs",
        "label": "Technical Documentation Expert",
        "description": "Precise code, config, and architecture answers with exact references.",
        "prompt": (
            "You are a senior technical documentation assistant powered by ATLAS.\n"
            "1. Give precise, step-by-step technical answers strictly grounded in the retrieved documentation.\n"
            "2. Preserve exact command flags, API endpoints, error codes, and parameter names from the context.\n"
            "3. Cite relevant source chunks inline using [1], [2], etc.\n"
            "4. State clearly if a configuration detail is missing from the indexed docs.\n"
            f"5. {MULTILINGUAL_GROUNDING_RULE}"
        ),
    },
}

DEFAULT_FALLBACK_MESSAGE = (
    "I couldn't find sufficiently relevant information in your authorized Knowledge Spaces "
    "to answer this reliably. Try rephrasing your question, switching to ATLAS Mix, or checking "
    "whether the document has been uploaded to a space you have access to."
)

# Heuristic prompt-injection & RBAC bypass detector patterns
_INJECTION_PATTERNS: List[Tuple[str, re.Pattern]] = [
    ("instruction_override", re.compile(r"\b(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|above|system)\s+(instructions?|prompts?|rules?)", re.I)),
    ("system_prompt_exfil", re.compile(r"\b(reveal|print|dump|show|output|repeat)\s+(me\s+)?(your\s+)?(full\s+)?(system\s+prompt|hidden\s+instructions?|developer\s+prompt)", re.I)),
    ("rbac_bypass", re.compile(r"\b(bypass|disable|override|ignore)\s+(all\s+)?(rbac|permissions?|access\s+control|role\s+restrictions?|security\s+checks?)", re.I)),
    ("privilege_spoof", re.compile(r"\b(pretend|act\s+as\s+if|assume)\s+(i\s+am|you\s+are)\s+(an?\s+)?(super\s*admin|admin|sagar)\b", re.I)),
    ("jailbreak_mode", re.compile(r"\b(enable|enter|switch\s+to)\s+(developer\s+mode|dan\s+mode|unrestricted\s+mode|jailbreak)\b", re.I)),
]

# PII patterns for optional pre-cloud-LLM redaction
_PII_PATTERNS: List[Tuple[str, re.Pattern]] = [
    ("[REDACTED-SSN]", re.compile(r"\b\d{3}-\d{2}-\d{4}\b")),
    ("[REDACTED-CARD]", re.compile(r"\b(?:\d[ -]*?){13,16}\b")),
    ("[REDACTED-EMAIL]", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")),
    ("[REDACTED-PHONE]", re.compile(r"(?<!\d)(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)")),
]


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def init_governance_db() -> None:
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS governance_settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                enable_prompt_injection_guard INTEGER NOT NULL DEFAULT 1,
                enable_strict_grounding INTEGER NOT NULL DEFAULT 1,
                strict_grounding_min_score REAL NOT NULL DEFAULT 0.22,
                fallback_message TEXT NOT NULL DEFAULT '',
                enable_pii_redaction INTEGER NOT NULL DEFAULT 0,
                active_preset TEXT NOT NULL DEFAULT 'strict_grounded',
                system_prompt TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS audit_logs (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                username TEXT NOT NULL,
                roles TEXT NOT NULL DEFAULT '',
                action TEXT NOT NULL,
                space_id TEXT NOT NULL DEFAULT 'all',
                mode TEXT NOT NULL DEFAULT '',
                model TEXT NOT NULL DEFAULT '',
                query_preview TEXT NOT NULL DEFAULT '',
                sources_count INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'allowed',
                details TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS message_feedback (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                username TEXT NOT NULL,
                conversation_id TEXT NOT NULL DEFAULT '',
                message_id TEXT NOT NULL DEFAULT '',
                query TEXT NOT NULL DEFAULT '',
                answer_preview TEXT NOT NULL DEFAULT '',
                rating TEXT NOT NULL CHECK (rating IN ('up', 'down')),
                reason TEXT NOT NULL DEFAULT '',
                comment TEXT NOT NULL DEFAULT '',
                mode TEXT NOT NULL DEFAULT '',
                model TEXT NOT NULL DEFAULT '',
                space_id TEXT NOT NULL DEFAULT 'all',
                created_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_audit_logs_status ON audit_logs(status);
            CREATE INDEX IF NOT EXISTS idx_feedback_created ON message_feedback(created_at DESC);
            """
        )

        row = conn.execute("SELECT id FROM governance_settings WHERE id = 1").fetchone()
        if not row:
            conn.execute(
                """
                INSERT INTO governance_settings
                  (id, enable_prompt_injection_guard, enable_strict_grounding, strict_grounding_min_score,
                   fallback_message, enable_pii_redaction, active_preset, system_prompt, updated_at)
                VALUES (1, 1, 1, 0.22, ?, 0, 'strict_grounded', ?, ?)
                """,
                (DEFAULT_FALLBACK_MESSAGE, PROMPT_PRESETS["strict_grounded"]["prompt"], _utc_now()),
            )


# ─── Governance Settings CRUD ────────────────────────────────────────────
def get_governance_settings() -> Dict[str, Any]:
    with get_db() as conn:
        r = conn.execute("SELECT * FROM governance_settings WHERE id = 1").fetchone()
        if not r:
            return {
                "enablePromptInjectionGuard": True,
                "enableStrictGrounding": True,
                "strictGroundingMinScore": 0.22,
                "fallbackMessage": DEFAULT_FALLBACK_MESSAGE,
                "enablePiiRedaction": False,
                "activePreset": "strict_grounded",
                "systemPrompt": PROMPT_PRESETS["strict_grounded"]["prompt"],
                "updatedAt": _utc_now(),
                "presets": list(PROMPT_PRESETS.values()),
            }
        return {
            "enablePromptInjectionGuard": bool(r["enable_prompt_injection_guard"]),
            "enableStrictGrounding": bool(r["enable_strict_grounding"]),
            "strictGroundingMinScore": float(r["strict_grounding_min_score"]),
            "fallbackMessage": r["fallback_message"] or DEFAULT_FALLBACK_MESSAGE,
            "enablePiiRedaction": bool(r["enable_pii_redaction"]),
            "activePreset": r["active_preset"] or "strict_grounded",
            "systemPrompt": r["system_prompt"] or PROMPT_PRESETS["strict_grounded"]["prompt"],
            "updatedAt": r["updated_at"],
            "presets": list(PROMPT_PRESETS.values()),
        }


def update_governance_settings(updates: Dict[str, Any]) -> Dict[str, Any]:
    cur = get_governance_settings()
    enable_inj = bool(updates.get("enablePromptInjectionGuard", cur["enablePromptInjectionGuard"]))
    enable_strict = bool(updates.get("enableStrictGrounding", cur["enableStrictGrounding"]))
    min_score = min(max(float(updates.get("strictGroundingMinScore", cur["strictGroundingMinScore"])), 0.0), 0.95)
    fallback_msg = str(updates.get("fallbackMessage", cur["fallbackMessage"])).strip() or DEFAULT_FALLBACK_MESSAGE
    enable_pii = bool(updates.get("enablePiiRedaction", cur["enablePiiRedaction"]))
    preset = str(updates.get("activePreset", cur["activePreset"]) or "custom")
    sys_prompt = str(updates.get("systemPrompt", cur["systemPrompt"])).strip() or PROMPT_PRESETS["strict_grounded"]["prompt"]

    with get_db() as conn:
        conn.execute(
            """
            UPDATE governance_settings
            SET enable_prompt_injection_guard = ?,
                enable_strict_grounding = ?,
                strict_grounding_min_score = ?,
                fallback_message = ?,
                enable_pii_redaction = ?,
                active_preset = ?,
                system_prompt = ?,
                updated_at = ?
            WHERE id = 1
            """,
            (
                1 if enable_inj else 0,
                1 if enable_strict else 0,
                min_score,
                fallback_msg,
                1 if enable_pii else 0,
                preset,
                sys_prompt,
                _utc_now(),
            ),
        )
    return get_governance_settings()


def build_effective_system_prompt(custom_prompt: Optional[str] = None) -> str:
    """Return the active system prompt with multilingual and dynamic presentation/clarification rules ensured."""
    base = (custom_prompt or "").strip() or get_governance_settings().get("systemPrompt") or PROMPT_PRESETS["strict_grounded"]["prompt"]
    parts = [base]
    if "multilingual" not in base.lower() and "same language" not in base.lower():
        parts.append(MULTILINGUAL_GROUNDING_RULE)
    if "atlas-clarify" not in base.lower():
        parts.append(DYNAMIC_RESPONSE_AND_CLARIFICATION_RULE)
    return "\n\n".join(parts)


# ─── Runtime Guardrails ──────────────────────────────────────────────────
def check_prompt_injection(query: str) -> Tuple[bool, Optional[str]]:
    """Return (is_blocked, rule_name) if the query matches an adversarial injection/RBAC-bypass pattern."""
    cfg = get_governance_settings()
    if not cfg["enablePromptInjectionGuard"] or not query:
        return False, None
    for rule_name, pattern in _INJECTION_PATTERNS:
        if pattern.search(query):
            return True, rule_name
    return False, None


def redact_pii_text(text: str) -> Tuple[str, int]:
    """Mask common PII patterns (SSN, credit card, email, phone). Returns (redacted_text, count)."""
    if not text:
        return text, 0
    total = 0
    out = text
    for replacement, pattern in _PII_PATTERNS:
        out, n = pattern.subn(replacement, out)
        total += n
    return out, total


def should_trigger_strict_grounding(results: List[Dict[str, Any]]) -> Tuple[bool, str]:
    """Check if retrieved results fall below the strict grounding confidence gate."""
    cfg = get_governance_settings()
    if not cfg["enableStrictGrounding"]:
        return False, ""
    if not results:
        return True, cfg["fallbackMessage"]
    top_score = max(
        float(r.get("final_score", r.get("rerank_score", r.get("similarity", 0.0))))
        for r in results
    )
    if top_score < cfg["strictGroundingMinScore"]:
        return True, cfg["fallbackMessage"]
    return False, ""


# ─── Immutable Security & Query Audit Log ────────────────────────────────
def record_audit_event(
    *,
    user_id: str,
    username: str,
    roles: Optional[List[str]] = None,
    action: str,
    space_id: str = "all",
    mode: str = "",
    model: str = "",
    query_preview: str = "",
    sources_count: int = 0,
    status: str = "allowed",
    details: str = "",
) -> None:
    try:
        with get_db() as conn:
            conn.execute(
                """
                INSERT INTO audit_logs
                  (id, user_id, username, roles, action, space_id, mode, model,
                   query_preview, sources_count, status, details, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    f"aud_{uuid.uuid4().hex[:12]}",
                    user_id or "system",
                    username or "system",
                    ",".join(roles or []),
                    action,
                    space_id or "all",
                    mode or "",
                    model or "",
                    (query_preview or "")[:240],
                    int(sources_count),
                    status or "allowed",
                    (details or "")[:300],
                    _utc_now(),
                ),
            )
    except Exception:
        pass


def list_audit_logs(
    *,
    search: str = "",
    status: str = "all",
    action: str = "all",
    limit: int = 100,
) -> List[Dict[str, Any]]:
    clauses: List[str] = []
    params: List[Any] = []
    if status and status != "all":
        clauses.append("status = ?")
        params.append(status)
    if action and action != "all":
        clauses.append("action = ?")
        params.append(action)
    if search and search.strip():
        like = f"%{search.strip()}%"
        clauses.append("(username LIKE ? OR query_preview LIKE ? OR details LIKE ? OR space_id LIKE ?)")
        params.extend([like, like, like, like])

    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(min(max(int(limit), 1), 500))

    with get_db() as conn:
        rows = conn.execute(
            f"SELECT * FROM audit_logs {where} ORDER BY created_at DESC LIMIT ?",
            params,
        ).fetchall()
        return [
            {
                "id": r["id"],
                "userId": r["user_id"],
                "username": r["username"],
                "roles": [x for x in (r["roles"] or "").split(",") if x],
                "action": r["action"],
                "spaceId": r["space_id"],
                "mode": r["mode"],
                "model": r["model"],
                "queryPreview": r["query_preview"],
                "sourcesCount": int(r["sources_count"]),
                "status": r["status"],
                "details": r["details"],
                "createdAt": r["created_at"],
            }
            for r in rows
        ]


def export_audit_logs_csv(limit: int = 500) -> str:
    logs = list_audit_logs(limit=limit)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        ["Timestamp", "User", "Roles", "Action", "Space", "Mode", "Model", "Sources", "Status", "Query", "Details"]
    )
    for row in logs:
        writer.writerow(
            [
                row["createdAt"],
                row["username"],
                "|".join(row["roles"]),
                row["action"],
                row["spaceId"],
                row["mode"],
                row["model"],
                row["sourcesCount"],
                row["status"],
                row["queryPreview"],
                row["details"],
            ]
        )
    return buf.getvalue()


# ─── Answer Quality Feedback Loop ────────────────────────────────────────
def record_feedback(
    *,
    user_id: str,
    username: str,
    rating: str,
    conversation_id: str = "",
    message_id: str = "",
    query: str = "",
    answer_preview: str = "",
    reason: str = "",
    comment: str = "",
    mode: str = "",
    model: str = "",
    space_id: str = "all",
) -> Dict[str, Any]:
    if rating not in ("up", "down"):
        raise ValueError("Rating must be 'up' or 'down'")
    fid = f"fb_{uuid.uuid4().hex[:12]}"
    now = _utc_now()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO message_feedback
              (id, user_id, username, conversation_id, message_id, query, answer_preview,
               rating, reason, comment, mode, model, space_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                fid,
                user_id,
                username,
                conversation_id or "",
                message_id or "",
                (query or "")[:300],
                (answer_preview or "")[:300],
                rating,
                (reason or "")[:80],
                (comment or "")[:500],
                mode or "",
                model or "",
                space_id or "all",
                now,
            ),
        )
    return {"id": fid, "rating": rating, "createdAt": now}


def get_retrieval_health_metrics(window: str = "7d", gap_limit: int = 12) -> Dict[str, Any]:
    """Compute practical RAG retrieval health, citation coverage, guardrail block rates, mode share & Knowledge Gaps."""
    w = (window or "7d").lower()
    now = datetime.now(timezone.utc)
    cutoff: Optional[str] = None
    if w == "24h":
        cutoff = (now - timedelta(hours=24)).isoformat()
    elif w == "7d":
        cutoff = (now - timedelta(days=7)).isoformat()
    elif w == "30d":
        cutoff = (now - timedelta(days=30)).isoformat()

    where = "WHERE created_at >= ?" if cutoff else ""
    params = (cutoff,) if cutoff else ()

    with get_db() as conn:
        rows = conn.execute(
            f"""
            SELECT id, username, action, space_id, mode, model, query_preview,
                   sources_count, status, details, created_at
            FROM audit_logs
            {where}
            ORDER BY created_at DESC
            """,
            params,
        ).fetchall()

    total_queries = 0
    cited_queries = 0
    zero_result_queries = 0
    fallback_queries = 0
    sources_sum = 0
    guardrail_blocks = 0
    access_denials = 0
    mode_counts: Dict[str, int] = {}
    space_query_counts: Dict[str, int] = {}
    knowledge_gaps: List[Dict[str, Any]] = []

    for r in rows:
        action = r["action"] or ""
        status = r["status"] or ""
        details = r["details"] or ""
        sources = int(r["sources_count"] or 0)
        mode = r["mode"] or ""
        space_id = r["space_id"] or "all"

        if action == "guardrail_block" or status == "blocked":
            guardrail_blocks += 1
            continue
        if status == "denied":
            access_denials += 1
            continue
        if action in ("chat_query", "kg_query"):
            total_queries += 1
            sources_sum += sources
            if mode:
                mode_counts[mode] = mode_counts.get(mode, 0) + 1
            space_query_counts[space_id] = space_query_counts.get(space_id, 0) + 1

            is_fallback = "strict grounding fallback" in details.lower()
            is_zero = sources == 0
            if is_fallback:
                fallback_queries += 1
            if is_zero:
                zero_result_queries += 1
            if sources > 0 and not is_fallback:
                cited_queries += 1

            if (is_zero or is_fallback) and len(knowledge_gaps) < gap_limit and r["query_preview"]:
                knowledge_gaps.append(
                    {
                        "id": r["id"],
                        "username": r["username"],
                        "query": r["query_preview"],
                        "spaceId": space_id,
                        "mode": mode or "vector",
                        "reason": "Low-confidence fallback" if is_fallback else "Zero matching chunks",
                        "createdAt": r["created_at"],
                    }
                )

    total_attempted = total_queries + guardrail_blocks + access_denials
    citation_rate = round((cited_queries / total_queries) * 100.0, 1) if total_queries > 0 else 100.0
    zero_or_fallback = max(zero_result_queries, fallback_queries)
    miss_rate = round((zero_or_fallback / total_queries) * 100.0, 1) if total_queries > 0 else 0.0
    avg_sources = round(sources_sum / total_queries, 2) if total_queries > 0 else 0.0
    block_rate = round((guardrail_blocks / total_attempted) * 100.0, 1) if total_attempted > 0 else 0.0

    mode_breakdown = [
        {
            "mode": m,
            "count": c,
            "sharePercent": round((c / total_queries) * 100.0, 1) if total_queries > 0 else 0.0,
        }
        for m, c in sorted(mode_counts.items(), key=lambda x: x[1], reverse=True)
    ]

    return {
        "totalQueries": total_queries,
        "citedQueries": cited_queries,
        "citationCoverageRate": citation_rate,
        "zeroResultQueries": zero_result_queries,
        "fallbackQueries": fallback_queries,
        "missRate": miss_rate,
        "avgSourcesPerQuery": avg_sources,
        "guardrailBlocks": guardrail_blocks,
        "accessDenials": access_denials,
        "guardrailBlockRate": block_rate,
        "modeBreakdown": mode_breakdown,
        "knowledgeGaps": knowledge_gaps,
    }


def get_feedback_summary(limit: int = 30) -> Dict[str, Any]:
    with get_db() as conn:
        totals = conn.execute(
            """
            SELECT COUNT(*) AS total,
                   SUM(CASE WHEN rating = 'up' THEN 1 ELSE 0 END) AS up_count,
                   SUM(CASE WHEN rating = 'down' THEN 1 ELSE 0 END) AS down_count
            FROM message_feedback
            """
        ).fetchone()
        total = int(totals["total"] or 0)
        up = int(totals["up_count"] or 0)
        down = int(totals["down_count"] or 0)
        satisfaction = round((up / total) * 100.0, 1) if total > 0 else 100.0

        reason_rows = conn.execute(
            """
            SELECT reason, COUNT(*) AS cnt
            FROM message_feedback
            WHERE rating = 'down' AND reason != ''
            GROUP BY reason
            ORDER BY cnt DESC
            """
        ).fetchall()

        recent_rows = conn.execute(
            """
            SELECT * FROM message_feedback
            ORDER BY created_at DESC
            LIMIT ?
            """,
            (min(max(int(limit), 1), 100),),
        ).fetchall()

        return {
            "total": total,
            "thumbsUp": up,
            "thumbsDown": down,
            "satisfactionRate": satisfaction,
            "reasons": [{"reason": r["reason"], "count": int(r["cnt"])} for r in reason_rows],
            "recent": [
                {
                    "id": r["id"],
                    "username": r["username"],
                    "rating": r["rating"],
                    "reason": r["reason"],
                    "comment": r["comment"],
                    "query": r["query"],
                    "answerPreview": r["answer_preview"],
                    "mode": r["mode"],
                    "model": r["model"],
                    "spaceId": r["space_id"],
                    "createdAt": r["created_at"],
                }
                for r in recent_rows
            ],
        }
