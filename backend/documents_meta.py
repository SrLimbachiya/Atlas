"""
Local SQLite Document Metadata, Custom Tags, AI Summary Cache & Space-Isolated Original File Archive.

100% file-based inside backend/data/ (zero external services).
"""

from __future__ import annotations

import json
import mimetypes
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from auth import get_db
from config import settings


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def init_documents_meta_db() -> None:
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS document_meta (
                document_id TEXT PRIMARY KEY,
                space_id TEXT NOT NULL DEFAULT 'general',
                document_name TEXT NOT NULL DEFAULT '',
                original_file_path TEXT NOT NULL DEFAULT '',
                mime_type TEXT NOT NULL DEFAULT '',
                tags_json TEXT NOT NULL DEFAULT '[]',
                summary TEXT NOT NULL DEFAULT '',
                key_points_json TEXT NOT NULL DEFAULT '[]',
                suggested_questions_json TEXT NOT NULL DEFAULT '[]',
                summary_model TEXT NOT NULL DEFAULT '',
                summarized_at TEXT,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_doc_meta_space ON document_meta(space_id);
            """
        )


def normalize_tags(tags: List[str]) -> List[str]:
    seen = set()
    cleaned: List[str] = []
    for raw in tags or []:
        t = re.sub(r"\s+", "-", str(raw).strip().lstrip("#")).lower()[:32]
        if t and t not in seen:
            seen.add(t)
            cleaned.append(t)
    return cleaned[:15]


def _originals_dir(space_id: str) -> Path:
    safe_space = re.sub(r"[^a-zA-Z0-9_-]+", "_", space_id or "general")
    d = settings.data_path / "spaces" / safe_space / "originals"
    d.mkdir(parents=True, exist_ok=True)
    return d


def archive_original_file(space_id: str, filename: str, raw_bytes: bytes) -> Tuple[str, str]:
    """Persist an uploaded file inside backend/data/spaces/<space_id>/originals/ for in-app viewing."""
    safe_name = Path(filename or "document.bin").name
    safe_name = re.sub(r"[^\w.\- ()]+", "_", safe_name) or "document.bin"
    target_dir = _originals_dir(space_id)
    target = target_dir / safe_name
    target.write_bytes(raw_bytes)
    mime_type, _ = mimetypes.guess_type(safe_name)
    return str(target), (mime_type or "application/octet-stream")


def upsert_document_meta(
    document_id: str,
    space_id: str,
    document_name: str,
    *,
    original_file_path: Optional[str] = None,
    mime_type: Optional[str] = None,
    tags: Optional[List[str]] = None,
) -> Dict[str, Any]:
    now = _utc_now()
    existing = get_document_meta(document_id)
    final_path = original_file_path if original_file_path is not None else (existing["originalFilePath"] if existing else "")
    final_mime = mime_type if mime_type is not None else (existing["mimeType"] if existing else "")
    if not final_mime and document_name:
        final_mime = mimetypes.guess_type(document_name)[0] or "application/octet-stream"
    final_tags = normalize_tags(tags) if tags is not None else (existing["tags"] if existing else [])

    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO document_meta
              (document_id, space_id, document_name, original_file_path, mime_type, tags_json, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(document_id) DO UPDATE SET
              space_id = excluded.space_id,
              document_name = CASE WHEN excluded.document_name != '' THEN excluded.document_name ELSE document_meta.document_name END,
              original_file_path = CASE WHEN excluded.original_file_path != '' THEN excluded.original_file_path ELSE document_meta.original_file_path END,
              mime_type = CASE WHEN excluded.mime_type != '' THEN excluded.mime_type ELSE document_meta.mime_type END,
              tags_json = excluded.tags_json,
              updated_at = excluded.updated_at
            """,
            (document_id, space_id, document_name, final_path, final_mime, json.dumps(final_tags), now),
        )
    return get_document_meta(document_id) or {}


def save_document_summary(
    document_id: str,
    space_id: str,
    document_name: str,
    *,
    summary: str,
    key_points: List[str],
    suggested_questions: List[str],
    model: str,
    suggested_tags: Optional[List[str]] = None,
) -> Dict[str, Any]:
    now = _utc_now()
    existing = get_document_meta(document_id)
    if not existing:
        upsert_document_meta(document_id, space_id, document_name)
        existing = get_document_meta(document_id)

    tags = list(existing["tags"]) if existing else []
    if not tags and suggested_tags:
        tags = normalize_tags(suggested_tags)

    with get_db() as conn:
        conn.execute(
            """
            UPDATE document_meta
            SET summary = ?,
                key_points_json = ?,
                suggested_questions_json = ?,
                summary_model = ?,
                summarized_at = ?,
                tags_json = ?,
                updated_at = ?
            WHERE document_id = ?
            """,
            (
                summary.strip(),
                json.dumps([str(p).strip() for p in (key_points or []) if str(p).strip()][:8]),
                json.dumps([str(q).strip() for q in (suggested_questions or []) if str(q).strip()][:5]),
                model or "",
                now,
                json.dumps(tags),
                now,
                document_id,
            ),
        )
    return get_document_meta(document_id) or {}


def _row_to_dict(r: Any) -> Dict[str, Any]:
    orig_path = r["original_file_path"] or ""
    has_file = bool(orig_path and Path(orig_path).is_file())
    try:
        tags = json.loads(r["tags_json"] or "[]")
    except Exception:
        tags = []
    try:
        key_points = json.loads(r["key_points_json"] or "[]")
    except Exception:
        key_points = []
    try:
        questions = json.loads(r["suggested_questions_json"] or "[]")
    except Exception:
        questions = []

    return {
        "documentId": r["document_id"],
        "spaceId": r["space_id"],
        "documentName": r["document_name"],
        "originalFilePath": orig_path,
        "hasOriginalFile": has_file,
        "mimeType": r["mime_type"] or mimetypes.guess_type(r["document_name"] or "")[0] or "application/octet-stream",
        "tags": tags,
        "summary": r["summary"] or "",
        "keyPoints": key_points,
        "suggestedQuestions": questions,
        "summaryModel": r["summary_model"] or "",
        "summarizedAt": r["summarized_at"],
        "updatedAt": r["updated_at"],
    }


def get_document_meta(document_id: str) -> Optional[Dict[str, Any]]:
    with get_db() as conn:
        r = conn.execute("SELECT * FROM document_meta WHERE document_id = ?", (document_id,)).fetchone()
        return _row_to_dict(r) if r else None


def find_document_meta_by_name(space_id: str, document_name: str) -> Optional[Dict[str, Any]]:
    with get_db() as conn:
        r = conn.execute(
            "SELECT * FROM document_meta WHERE space_id = ? AND document_name = ? ORDER BY updated_at DESC LIMIT 1",
            (space_id, document_name),
        ).fetchone()
        return _row_to_dict(r) if r else None


def get_meta_map_for_spaces(allowed_space_ids: Optional[List[str]] = None) -> Dict[str, Dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM document_meta").fetchall()
    allowed = set(allowed_space_ids) if allowed_space_ids is not None else None
    out: Dict[str, Dict[str, Any]] = {}
    for r in rows:
        if allowed is not None and r["space_id"] not in allowed:
            continue
        d = _row_to_dict(r)
        out[d["documentId"]] = d
    return out


def find_document_ids_by_tags(tags: List[str], allowed_space_ids: Optional[List[str]] = None) -> List[str]:
    target = set(normalize_tags(tags))
    if not target:
        return []
    meta_map = get_meta_map_for_spaces(allowed_space_ids)
    return [doc_id for doc_id, m in meta_map.items() if target.intersection(m.get("tags") or [])]


def resolve_original_file(document_id: str, space_id: str, document_name: str) -> Tuple[Optional[Path], str]:
    """Locate the original archived file on disk (checking exact meta first, then space originals dir)."""
    meta = get_document_meta(document_id)
    if meta and meta["hasOriginalFile"]:
        return Path(meta["originalFilePath"]), meta["mimeType"]

    if document_name:
        by_name = find_document_meta_by_name(space_id, document_name)
        if by_name and by_name["hasOriginalFile"]:
            return Path(by_name["originalFilePath"]), by_name["mimeType"]

        candidate = _originals_dir(space_id) / Path(document_name).name
        if candidate.is_file():
            mime, _ = mimetypes.guess_type(candidate.name)
            return candidate, (mime or "application/octet-stream")

    return None, "application/octet-stream"


def delete_document_meta(document_id: str) -> None:
    meta = get_document_meta(document_id)
    if meta and meta.get("originalFilePath"):
        try:
            p = Path(meta["originalFilePath"]).resolve()
            spaces_root = (settings.data_path / "spaces").resolve()
            if str(p).startswith(str(spaces_root)) and p.is_file():
                p.unlink()
        except Exception:
            pass
    with get_db() as conn:
        conn.execute("DELETE FROM document_meta WHERE document_id = ?", (document_id,))


def extractive_fallback_summary(text: str, document_name: str) -> Dict[str, Any]:
    """Deterministic zero-API fallback summary when no cloud/local LLM key is configured."""
    clean = re.sub(r"\s+", " ", (text or "")).strip()
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+", clean) if len(s.strip()) > 25]
    summary = " ".join(sentences[:3])[:520] if sentences else (clean[:400] or f"Indexed content from {document_name}.")
    key_points = [s[:180] for s in sentences[1:5]] if len(sentences) > 1 else [summary[:180]]
    return {
        "summary": summary,
        "keyPoints": key_points,
        "suggestedQuestions": [
            f"What are the main conclusions in {document_name}?",
            f"List all key numbers, dates, or policies mentioned in {document_name}.",
            f"Summarize any risks or action items in {document_name}.",
        ],
        "suggestedTags": [],
    }
