"""
Folder-based persistent conversation history for ATLAS (Antigravity-style).

Stores each conversation in its own folder inside the project directory:
    backend/data/conversations/<user_id>/<conversation_id>/conversation.json

Zero external databases required; strictly isolated per user_id.
"""

from __future__ import annotations

import json
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from config import settings


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _user_conversations_dir(user_id: str) -> Path:
    safe_uid = "".join(c for c in user_id if c.isalnum() or c in "-_")
    path = settings.data_path / "conversations" / safe_uid
    path.mkdir(parents=True, exist_ok=True)
    return path


def _conv_dir(user_id: str, conv_id: str) -> Path:
    safe_cid = "".join(c for c in conv_id if c.isalnum() or c in "-_")
    return _user_conversations_dir(user_id) / safe_cid


def _conv_file(user_id: str, conv_id: str) -> Path:
    return _conv_dir(user_id, conv_id) / "conversation.json"


def list_conversations(user_id: str) -> List[Dict[str, Any]]:
    base = _user_conversations_dir(user_id)
    items: List[Dict[str, Any]] = []
    for folder in base.iterdir():
        if not folder.is_dir():
            continue
        f = folder / "conversation.json"
        if not f.is_file():
            continue
        try:
            data = json.loads(f.read_text(encoding="utf-8"))
            msgs = data.get("messages", [])
            items.append(
                {
                    "id": data["id"],
                    "title": data.get("title", "New Conversation"),
                    "spaceId": data.get("spaceId", "all"),
                    "mode": data.get("mode", "mix"),
                    "messageCount": len(msgs),
                    "createdAt": data.get("createdAt", ""),
                    "updatedAt": data.get("updatedAt", data.get("createdAt", "")),
                    "preview": (msgs[-1].get("content", "")[:120] if msgs else ""),
                }
            )
        except Exception:
            continue

    items.sort(key=lambda x: x.get("updatedAt", ""), reverse=True)
    return items


def create_conversation(
    user_id: str,
    title: str = "New Conversation",
    space_id: str = "all",
    mode: str = "mix",
) -> Dict[str, Any]:
    conv_id = f"conv_{uuid.uuid4().hex[:12]}"
    now = _utc_now()
    cdir = _conv_dir(user_id, conv_id)
    cdir.mkdir(parents=True, exist_ok=True)

    payload = {
        "id": conv_id,
        "userId": user_id,
        "title": title.strip() or "New Conversation",
        "spaceId": space_id,
        "mode": mode,
        "createdAt": now,
        "updatedAt": now,
        "messages": [],
    }
    _conv_file(user_id, conv_id).write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    return payload


def get_conversation(user_id: str, conv_id: str) -> Optional[Dict[str, Any]]:
    f = _conv_file(user_id, conv_id)
    if not f.is_file():
        return None
    try:
        return json.loads(f.read_text(encoding="utf-8"))
    except Exception:
        return None


def update_conversation(
    user_id: str,
    conv_id: str,
    title: Optional[str] = None,
    space_id: Optional[str] = None,
    mode: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    data = get_conversation(user_id, conv_id)
    if data is None:
        return None
    if title is not None:
        data["title"] = title.strip() or "Untitled Conversation"
    if space_id is not None:
        data["spaceId"] = space_id
    if mode is not None:
        data["mode"] = mode
    data["updatedAt"] = _utc_now()
    _conv_file(user_id, conv_id).write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    return data


def append_message(user_id: str, conv_id: str, message: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    data = get_conversation(user_id, conv_id)
    if data is None:
        return None

    now = _utc_now()
    msg_record = {
        "id": message.get("id") or f"msg_{uuid.uuid4().hex[:10]}",
        "role": message["role"],
        "content": message.get("content", ""),
        "citations": message.get("citations") or [],
        "multimodalContext": message.get("multimodalContext") or [],
        "visionInputImages": message.get("visionInputImages") or [],
        "metadata": message.get("metadata"),
        "error": message.get("error"),
        "createdAt": message.get("createdAt") or now,
    }
    data.setdefault("messages", []).append(msg_record)

    # Auto-title from first user message if still default
    if data.get("title") in ("New Conversation", "") and msg_record["role"] == "user" and msg_record["content"]:
        first_line = msg_record["content"].strip().splitlines()[0]
        data["title"] = first_line[:60] + ("..." if len(first_line) > 60 else "")

    data["updatedAt"] = now
    _conv_file(user_id, conv_id).write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    return msg_record


def delete_conversation(user_id: str, conv_id: str) -> bool:
    cdir = _conv_dir(user_id, conv_id)
    if not cdir.exists():
        return False
    shutil.rmtree(cdir)
    return True
