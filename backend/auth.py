"""
Local SQLite 2-Tier RBAC, Conflict Enforcement, Active Sessions, Spaces & MCP API Keys.

Role Architecture (Strict 2-Tier):
  1. 'admin'    -> Single built-in Super Admin role ('sagar'). No additional admin roles may be created.
  2. 'consumer' -> Multiple configurable user/consumer roles (employee, hr, finance, custom...).
                   Supports explicit role conflict rules so mutually exclusive roles can NEVER
                   be assigned together, and admin/consumer roles cannot be mixed.

100% file-based inside backend/data/atlas.db (zero external services).
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

from fastapi import Depends, HTTPException, Request, status

from config import settings

SUPER_ADMIN_ROLE = "sagar"
ROLE_TYPE_ADMIN = "admin"
ROLE_TYPE_CONSUMER = "consumer"
TOKEN_TTL_SECONDS = 60 * 60 * 24 * 14  # 14 days

SYSTEM_PERMISSIONS = [
    "manage_users",
    "manage_roles",
    "manage_spaces",
    "manage_settings",
    "manage_api_keys",
]


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _db_path() -> Path:
    return settings.data_path / "atlas.db"


def _secret_key() -> bytes:
    secret_file = settings.data_path / ".atlas_secret"
    if secret_file.exists():
        raw = secret_file.read_text(encoding="utf-8").strip()
        if raw:
            return raw.encode("utf-8")
    new_secret = secrets.token_hex(32)
    secret_file.write_text(new_secret, encoding="utf-8")
    try:
        os.chmod(secret_file, 0o600)
    except OSError:
        pass
    return new_secret.encode("utf-8")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 200_000)
    return f"pbkdf2_sha256${base64.b64encode(salt).decode()}${base64.b64encode(dk).decode()}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, salt_b64, dk_b64 = stored.split("$", 2)
        if algo != "pbkdf2_sha256":
            return False
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(dk_b64)
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 200_000)
        return hmac.compare_digest(actual, expected)
    except Exception:
        return False


def create_access_token(user_id: str, username: str, session_id: Optional[str] = None) -> str:
    sid = session_id or f"ses_{uuid.uuid4().hex[:12]}"
    payload = {
        "sub": user_id,
        "usr": username,
        "sid": sid,
        "iat": int(time.time()),
        "exp": int(time.time()) + TOKEN_TTL_SECONDS,
    }
    payload_b64 = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode()).decode().rstrip("=")
    sig = hmac.new(_secret_key(), payload_b64.encode(), hashlib.sha256).digest()
    sig_b64 = base64.urlsafe_b64encode(sig).decode().rstrip("=")
    return f"{payload_b64}.{sig_b64}"


def verify_access_token(token: str) -> Optional[Dict[str, Any]]:
    try:
        parts = token.split(".")
        if len(parts) != 2:
            return None
        payload_b64, sig_b64 = parts
        expected_sig = hmac.new(_secret_key(), payload_b64.encode(), hashlib.sha256).digest()
        expected_b64 = base64.urlsafe_b64encode(expected_sig).decode().rstrip("=")
        if not hmac.compare_digest(sig_b64, expected_b64):
            return None
        pad = "=" * (-len(payload_b64) % 4)
        payload = json.loads(base64.urlsafe_b64decode(payload_b64 + pad).decode("utf-8"))
        if payload.get("exp", 0) < int(time.time()):
            return None
        return payload
    except Exception:
        return None


def _hash_api_key(raw_key: str) -> str:
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()


@contextmanager
def get_db():
    conn = sqlite3.connect(str(_db_path()), timeout=10)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_auth_db() -> None:
    """Create 2-tier RBAC, role_conflicts, active_sessions, spaces, and api_keys tables."""
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                username TEXT UNIQUE NOT NULL,
                email TEXT UNIQUE,
                display_name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS roles (
                id TEXT PRIMARY KEY,
                name TEXT UNIQUE NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                role_type TEXT NOT NULL DEFAULT 'consumer',
                is_system INTEGER NOT NULL DEFAULT 0,
                system_permissions TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS user_roles (
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
                PRIMARY KEY (user_id, role_id)
            );

            CREATE TABLE IF NOT EXISTS role_conflicts (
                role_a_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
                role_b_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
                reason TEXT NOT NULL DEFAULT 'Mutually exclusive consumer roles',
                created_at TEXT NOT NULL,
                PRIMARY KEY (role_a_id, role_b_id)
            );

            CREATE TABLE IF NOT EXISTS spaces (
                id TEXT PRIMARY KEY,
                slug TEXT UNIQUE NOT NULL,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                is_default INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS role_space_permissions (
                role_id TEXT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
                space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
                can_read INTEGER NOT NULL DEFAULT 0,
                can_upload INTEGER NOT NULL DEFAULT 0,
                can_delete INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (role_id, space_id)
            );

            CREATE TABLE IF NOT EXISTS api_keys (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                key_prefix TEXT NOT NULL,
                key_hash TEXT UNIQUE NOT NULL,
                created_at TEXT NOT NULL,
                last_used_at TEXT
            );

            CREATE TABLE IF NOT EXISTS active_sessions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                ip_address TEXT NOT NULL DEFAULT '',
                user_agent TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                last_seen_at TEXT NOT NULL,
                revoked INTEGER NOT NULL DEFAULT 0
            );
            """
        )

        # Safe migration for existing databases missing role_type column
        cols = {row["name"] for row in conn.execute("PRAGMA table_info(roles)").fetchall()}
        if "role_type" not in cols:
            conn.execute("ALTER TABLE roles ADD COLUMN role_type TEXT NOT NULL DEFAULT 'consumer'")
        conn.execute("UPDATE roles SET role_type = 'admin', is_system = 1 WHERE name = ?", (SUPER_ADMIN_ROLE,))
        conn.execute("UPDATE roles SET role_type = 'consumer' WHERE name != ?", (SUPER_ADMIN_ROLE,))

        now = _utc_now()

        # Seed default Knowledge Spaces
        default_spaces = [
            ("general", "general", "General", "Company-wide handbooks, docs, and public references", 1),
            ("hr-payroll", "hr-payroll", "HR & Payroll", "Confidential salary sheets, HR records, and compensation", 0),
            ("admin-only", "admin-only", "Admin Vault", "Restricted executive & admin-only documents", 0),
        ]
        for sid, slug, name, desc, is_def in default_spaces:
            conn.execute(
                "INSERT OR IGNORE INTO spaces (id, slug, name, description, is_default, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (sid, slug, name, desc, is_def, now),
            )

        # Seed 2-tier roles: single Admin ('sagar') + Consumer roles ('hr', 'employee', 'contractor')
        default_roles = [
            (
                "role_sagar",
                SUPER_ADMIN_ROLE,
                "Sole Super Administrator role (analytics, model routing, RBAC, full access)",
                ROLE_TYPE_ADMIN,
                1,
                json.dumps(SYSTEM_PERMISSIONS),
            ),
            (
                "role_hr",
                "hr",
                "Consumer role: Human Resources access to General and HR & Payroll",
                ROLE_TYPE_CONSUMER,
                0,
                json.dumps([]),
            ),
            (
                "role_employee",
                "employee",
                "Consumer role: Standard employee with read access to General space",
                ROLE_TYPE_CONSUMER,
                0,
                json.dumps([]),
            ),
            (
                "role_contractor",
                "contractor",
                "Consumer role: External contractor (conflicts with HR & Payroll roles)",
                ROLE_TYPE_CONSUMER,
                0,
                json.dumps([]),
            ),
        ]
        for rid, name, desc, rtype, is_sys, sys_perms in default_roles:
            conn.execute(
                """
                INSERT OR IGNORE INTO roles (id, name, description, role_type, is_system, system_permissions, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (rid, name, desc, rtype, is_sys, sys_perms, now),
            )

        # Seed default space permissions
        default_perms = [
            ("role_sagar", "general", 1, 1, 1),
            ("role_sagar", "hr-payroll", 1, 1, 1),
            ("role_sagar", "admin-only", 1, 1, 1),
            ("role_hr", "general", 1, 1, 0),
            ("role_hr", "hr-payroll", 1, 1, 1),
            ("role_employee", "general", 1, 0, 0),
            ("role_contractor", "general", 1, 0, 0),
        ]
        for rid, sid, r, u, d in default_perms:
            conn.execute(
                """
                INSERT OR IGNORE INTO role_space_permissions (role_id, space_id, can_read, can_upload, can_delete)
                VALUES (?, ?, ?, ?, ?)
                """,
                (rid, sid, r, u, d),
            )

        # Seed default conflict: contractor <-> hr (external contractor cannot hold HR payroll role)
        a_id, b_id = sorted(["role_contractor", "role_hr"])
        conn.execute(
            "INSERT OR IGNORE INTO role_conflicts (role_a_id, role_b_id, reason, created_at) VALUES (?, ?, ?, ?)",
            (a_id, b_id, "External contractors cannot hold confidential HR/Payroll access", now),
        )


# ─── Conflict Validation ─────────────────────────────────────────────────
class RoleConflictError(ValueError):
    """Raised when attempting to assign mutually exclusive or mixed admin/consumer roles."""


def _validate_role_combination(conn: sqlite3.Connection, role_rows: List[sqlite3.Row]) -> None:
    """
    Enforce two-tier RBAC conflict rules:
      1. Admin role ('sagar') cannot be combined with consumer roles.
      2. No two consumer roles with a recorded conflict pair may be assigned together.
    """
    if len(role_rows) <= 1:
        return

    admin_roles = [r for r in role_rows if r["role_type"] == ROLE_TYPE_ADMIN]
    consumer_roles = [r for r in role_rows if r["role_type"] != ROLE_TYPE_ADMIN]

    if admin_roles and consumer_roles:
        c_names = ", ".join(r["name"] for r in consumer_roles)
        raise RoleConflictError(
            f"Role conflict: Admin role '{admin_roles[0]['name']}' cannot be combined with consumer role(s): {c_names}"
        )

    role_ids = [r["id"] for r in role_rows]
    id_to_name = {r["id"]: r["name"] for r in role_rows}
    placeholders = ",".join("?" for _ in role_ids)
    conflicts = conn.execute(
        f"""
        SELECT role_a_id, role_b_id, reason
        FROM role_conflicts
        WHERE role_a_id IN ({placeholders}) AND role_b_id IN ({placeholders})
        """,
        role_ids + role_ids,
    ).fetchall()

    if conflicts:
        c = conflicts[0]
        ra = id_to_name.get(c["role_a_id"], c["role_a_id"])
        rb = id_to_name.get(c["role_b_id"], c["role_b_id"])
        raise RoleConflictError(f"Conflicting roles '{ra}' and '{rb}' cannot be assigned together ({c['reason']})")


# ─── Active Sessions ─────────────────────────────────────────────────────
def record_session(user_id: str, ip_address: str = "", user_agent: str = "") -> str:
    sid = f"ses_{uuid.uuid4().hex[:12]}"
    now = _utc_now()
    with get_db() as conn:
        conn.execute(
            """
            INSERT INTO active_sessions (id, user_id, ip_address, user_agent, created_at, last_seen_at, revoked)
            VALUES (?, ?, ?, ?, ?, ?, 0)
            """,
            (sid, user_id, ip_address[:64], user_agent[:200], now, now),
        )
    return sid


def touch_session(session_id: str) -> bool:
    """Return True if session is valid (not revoked); updates last_seen_at."""
    with get_db() as conn:
        row = conn.execute("SELECT revoked FROM active_sessions WHERE id = ?", (session_id,)).fetchone()
        if row is None:
            # Backward compatibility for tokens issued before active_sessions table
            return True
        if row["revoked"]:
            return False
        conn.execute("UPDATE active_sessions SET last_seen_at = ? WHERE id = ?", (_utc_now(), session_id))
        return True


def list_active_sessions() -> List[Dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT s.id, s.user_id, u.username, u.display_name, s.ip_address, s.user_agent,
                   s.created_at, s.last_seen_at
            FROM active_sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.revoked = 0
            ORDER BY s.last_seen_at DESC
            LIMIT 100
            """
        ).fetchall()
        out = []
        for r in rows:
            role_rows = conn.execute(
                "SELECT r.name, r.role_type FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = ?",
                (r["user_id"],),
            ).fetchall()
            out.append(
                {
                    "id": r["id"],
                    "userId": r["user_id"],
                    "username": r["username"],
                    "displayName": r["display_name"],
                    "roles": [rr["name"] for rr in role_rows],
                    "accountType": ROLE_TYPE_ADMIN if any(rr["role_type"] == ROLE_TYPE_ADMIN for rr in role_rows) else ROLE_TYPE_CONSUMER,
                    "ipAddress": r["ip_address"],
                    "userAgent": r["user_agent"],
                    "createdAt": r["created_at"],
                    "lastSeenAt": r["last_seen_at"],
                }
            )
        return out


def revoke_session(session_id: str) -> bool:
    with get_db() as conn:
        cur = conn.execute("UPDATE active_sessions SET revoked = 1 WHERE id = ?", (session_id,))
        return cur.rowcount > 0


# ─── Query Helpers ───────────────────────────────────────────────────────
def has_any_users() -> bool:
    with get_db() as conn:
        row = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()
        return int(row["cnt"]) > 0


def _build_user_context(conn: sqlite3.Connection, user_row: sqlite3.Row) -> Dict[str, Any]:
    user_id = user_row["id"]
    role_rows = conn.execute(
        """
        SELECT r.id, r.name, r.description, r.role_type, r.is_system, r.system_permissions
        FROM roles r
        JOIN user_roles ur ON ur.role_id = r.id
        WHERE ur.user_id = ?
        ORDER BY r.is_system DESC, r.name ASC
        """,
        (user_id,),
    ).fetchall()

    role_names = [r["name"] for r in role_rows]
    role_ids = [r["id"] for r in role_rows]
    is_super_admin = any(r["role_type"] == ROLE_TYPE_ADMIN or r["name"] == SUPER_ADMIN_ROLE for r in role_rows)

    sys_perms: Set[str] = set(SYSTEM_PERMISSIONS) if is_super_admin else set()

    all_spaces = conn.execute(
        "SELECT id, slug, name, description, is_default FROM spaces ORDER BY is_default DESC, name ASC"
    ).fetchall()
    space_perms: Dict[str, Dict[str, bool]] = {}

    if is_super_admin:
        for sp in all_spaces:
            space_perms[sp["id"]] = {"read": True, "upload": True, "delete": True}
    elif role_ids:
        placeholders = ",".join("?" for _ in role_ids)
        perm_rows = conn.execute(
            f"""
            SELECT space_id, MAX(can_read) AS r, MAX(can_upload) AS u, MAX(can_delete) AS d
            FROM role_space_permissions
            WHERE role_id IN ({placeholders})
            GROUP BY space_id
            """,
            role_ids,
        ).fetchall()
        for pr in perm_rows:
            space_perms[pr["space_id"]] = {
                "read": bool(pr["r"]),
                "upload": bool(pr["u"]),
                "delete": bool(pr["d"]),
            }

    accessible_spaces = []
    for sp in all_spaces:
        p = space_perms.get(sp["id"], {"read": False, "upload": False, "delete": False})
        if p["read"] or p["upload"] or p["delete"]:
            accessible_spaces.append(
                {
                    "id": sp["id"],
                    "slug": sp["slug"],
                    "name": sp["name"],
                    "description": sp["description"],
                    "isDefault": bool(sp["is_default"]),
                    "permissions": p,
                }
            )

    return {
        "id": user_id,
        "username": user_row["username"],
        "email": user_row["email"],
        "displayName": user_row["display_name"],
        "isActive": bool(user_row["is_active"]),
        "isSuperAdmin": is_super_admin,
        "accountType": ROLE_TYPE_ADMIN if is_super_admin else ROLE_TYPE_CONSUMER,
        "roles": role_names,
        "roleIds": role_ids,
        "systemPermissions": sorted(sys_perms),
        "spacePermissions": space_perms,
        "spaces": accessible_spaces,
        "createdAt": user_row["created_at"],
    }


def get_user_by_id(user_id: str) -> Optional[Dict[str, Any]]:
    with get_db() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row:
            return None
        return _build_user_context(conn, row)


def authenticate_user(username_or_email: str, password: str) -> Optional[Dict[str, Any]]:
    ident = username_or_email.strip().lower()
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?",
            (ident, ident),
        ).fetchone()
        if not row or not row["is_active"]:
            return None
        if not verify_password(password, row["password_hash"]):
            return None
        return _build_user_context(conn, row)


def authenticate_api_key(raw_key: str) -> Optional[Dict[str, Any]]:
    key_hash = _hash_api_key(raw_key)
    with get_db() as conn:
        row = conn.execute("SELECT * FROM api_keys WHERE key_hash = ?", (key_hash,)).fetchone()
        if not row:
            return None
        user_row = conn.execute("SELECT * FROM users WHERE id = ? AND is_active = 1", (row["user_id"],)).fetchone()
        if not user_row:
            return None
        conn.execute("UPDATE api_keys SET last_used_at = ? WHERE id = ?", (_utc_now(), row["id"]))
        return _build_user_context(conn, user_row)


def create_user(
    username: str,
    password: str,
    display_name: Optional[str] = None,
    email: Optional[str] = None,
    role_names: Optional[List[str]] = None,
    allow_admin_creation: bool = False,
) -> Dict[str, Any]:
    uname = username.strip()
    if len(uname) < 2:
        raise ValueError("Username must be at least 2 characters")
    if len(password) < 4:
        raise ValueError("Password must be at least 4 characters")

    uid = f"usr_{uuid.uuid4().hex[:12]}"
    now = _utc_now()
    clean_email = email.strip().lower() if email and email.strip() else None
    assigned = [r.strip().lower() for r in (role_names or ["employee"]) if r.strip()]

    with get_db() as conn:
        # Resolve and validate roles BEFORE inserting user
        resolved_roles: List[sqlite3.Row] = []
        for rname in assigned:
            rrow = conn.execute("SELECT * FROM roles WHERE LOWER(name) = ?", (rname,)).fetchone()
            if not rrow:
                raise ValueError(f"Role not found: {rname}")
            if rrow["role_type"] == ROLE_TYPE_ADMIN and not allow_admin_creation:
                existing_admins = conn.execute(
                    """
                    SELECT COUNT(DISTINCT ur.user_id) AS cnt
                    FROM user_roles ur JOIN roles r ON r.id = ur.role_id
                    WHERE r.role_type = 'admin'
                    """
                ).fetchone()["cnt"]
                if existing_admins >= 1:
                    raise RoleConflictError("Only a single Admin account ('sagar') is allowed.")
            resolved_roles.append(rrow)

        _validate_role_combination(conn, resolved_roles)

        try:
            conn.execute(
                """
                INSERT INTO users (id, username, email, display_name, password_hash, is_active, created_at)
                VALUES (?, ?, ?, ?, ?, 1, ?)
                """,
                (uid, uname, clean_email, (display_name or uname).strip(), hash_password(password), now),
            )
        except sqlite3.IntegrityError:
            raise ValueError("Username or email already exists")

        for rrow in resolved_roles:
            conn.execute("INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", (uid, rrow["id"]))

        row = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
        return _build_user_context(conn, row)


# ─── Admin CRUD ──────────────────────────────────────────────────────────
def list_all_users() -> List[Dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM users ORDER BY created_at ASC").fetchall()
        return [_build_user_context(conn, r) for r in rows]


def set_user_roles(user_id: str, role_names: List[str]) -> Dict[str, Any]:
    with get_db() as conn:
        user_row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not user_row:
            raise KeyError("User not found")

        current_ctx = _build_user_context(conn, user_row)
        normalized = [r.strip().lower() for r in role_names if r.strip()]

        # Prevent removing 'sagar' from the single admin user
        if current_ctx["isSuperAdmin"] and SUPER_ADMIN_ROLE not in normalized:
            raise ValueError(f"Cannot remove '{SUPER_ADMIN_ROLE}' role from the Admin account")

        # Prevent assigning 'sagar' to a second user
        if not current_ctx["isSuperAdmin"] and SUPER_ADMIN_ROLE in normalized:
            raise RoleConflictError(f"Only one Admin account ('{SUPER_ADMIN_ROLE}') is permitted")

        resolved_roles: List[sqlite3.Row] = []
        for rname in normalized:
            rrow = conn.execute("SELECT * FROM roles WHERE LOWER(name) = ?", (rname,)).fetchone()
            if not rrow:
                raise ValueError(f"Role not found: {rname}")
            resolved_roles.append(rrow)

        _validate_role_combination(conn, resolved_roles)

        conn.execute("DELETE FROM user_roles WHERE user_id = ?", (user_id,))
        for rrow in resolved_roles:
            conn.execute("INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)", (user_id, rrow["id"]))

        refreshed = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        return _build_user_context(conn, refreshed)


def delete_user(user_id: str, acting_user_id: str) -> bool:
    if user_id == acting_user_id:
        raise ValueError("You cannot delete your own account")
    with get_db() as conn:
        cur = conn.execute("DELETE FROM users WHERE id = ?", (user_id,))
        return cur.rowcount > 0


def list_all_roles() -> List[Dict[str, Any]]:
    with get_db() as conn:
        roles = conn.execute("SELECT * FROM roles ORDER BY CASE WHEN role_type='admin' THEN 0 ELSE 1 END, name ASC").fetchall()
        all_conflicts = conn.execute("SELECT role_a_id, role_b_id, reason FROM role_conflicts").fetchall()
        id_to_name = {r["id"]: r["name"] for r in roles}

        result = []
        for r in roles:
            perms_rows = conn.execute(
                "SELECT space_id, can_read, can_upload, can_delete FROM role_space_permissions WHERE role_id = ?",
                (r["id"],),
            ).fetchall()
            sp_map = {
                p["space_id"]: {
                    "read": bool(p["can_read"]),
                    "upload": bool(p["can_upload"]),
                    "delete": bool(p["can_delete"]),
                }
                for p in perms_rows
            }
            user_cnt = conn.execute("SELECT COUNT(*) AS cnt FROM user_roles WHERE role_id = ?", (r["id"],)).fetchone()["cnt"]
            conflicts_with = []
            for c in all_conflicts:
                if c["role_a_id"] == r["id"]:
                    conflicts_with.append({"roleId": c["role_b_id"], "roleName": id_to_name.get(c["role_b_id"], ""), "reason": c["reason"]})
                elif c["role_b_id"] == r["id"]:
                    conflicts_with.append({"roleId": c["role_a_id"], "roleName": id_to_name.get(c["role_a_id"], ""), "reason": c["reason"]})

            result.append(
                {
                    "id": r["id"],
                    "name": r["name"],
                    "description": r["description"],
                    "roleType": r["role_type"],
                    "isSystem": bool(r["is_system"]),
                    "systemPermissions": json.loads(r["system_permissions"] or "[]"),
                    "spacePermissions": sp_map,
                    "conflictsWith": conflicts_with,
                    "userCount": int(user_cnt),
                    "createdAt": r["created_at"],
                }
            )
        return result


def create_or_update_role(
    name: str,
    description: str = "",
    role_type: str = ROLE_TYPE_CONSUMER,
    system_permissions: Optional[List[str]] = None,
    space_permissions: Optional[Dict[str, Dict[str, bool]]] = None,
    role_id: Optional[str] = None,
) -> Dict[str, Any]:
    clean_name = name.strip().lower().replace(" ", "_")
    if len(clean_name) < 2:
        raise ValueError("Role name must be at least 2 characters")

    # Enforce strict 2-tier rule: NO second admin role may be created
    if role_type == ROLE_TYPE_ADMIN and role_id != "role_sagar":
        raise ValueError(f"Cannot create another Admin role. '{SUPER_ADMIN_ROLE}' is the sole Admin role.")

    now = _utc_now()

    with get_db() as conn:
        if role_id:
            existing = conn.execute("SELECT * FROM roles WHERE id = ?", (role_id,)).fetchone()
            if not existing:
                raise KeyError("Role not found")
            if existing["role_type"] == ROLE_TYPE_ADMIN:
                # Sole admin role retains full permissions and name
                valid_sys = list(SYSTEM_PERMISSIONS)
                clean_name = SUPER_ADMIN_ROLE
                final_type = ROLE_TYPE_ADMIN
            else:
                # Consumer roles never receive admin system permissions
                valid_sys = []
                final_type = ROLE_TYPE_CONSUMER
            conn.execute(
                "UPDATE roles SET name = ?, description = ?, role_type = ?, system_permissions = ? WHERE id = ?",
                (clean_name, description.strip(), final_type, json.dumps(valid_sys), role_id),
            )
            rid = role_id
        else:
            if clean_name in (SUPER_ADMIN_ROLE, "admin", "superadmin"):
                raise ValueError(f"Role name '{clean_name}' is reserved for the sole Admin role.")
            if system_permissions:
                raise ValueError("Consumer roles cannot be granted Admin system permissions.")
            rid = f"role_{uuid.uuid4().hex[:10]}"
            try:
                conn.execute(
                    """
                    INSERT INTO roles (id, name, description, role_type, is_system, system_permissions, created_at)
                    VALUES (?, ?, ?, 'consumer', 0, '[]', ?)
                    """,
                    (rid, clean_name, description.strip(), now),
                )
            except sqlite3.IntegrityError:
                raise ValueError(f"Role '{clean_name}' already exists")

        if space_permissions is not None:
            conn.execute("DELETE FROM role_space_permissions WHERE role_id = ?", (rid,))
            for sid, perms in space_permissions.items():
                conn.execute(
                    """
                    INSERT OR IGNORE INTO role_space_permissions (role_id, space_id, can_read, can_upload, can_delete)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (
                        rid,
                        sid,
                        1 if perms.get("read") else 0,
                        1 if perms.get("upload") else 0,
                        1 if perms.get("delete") else 0,
                    ),
                )

    for r in list_all_roles():
        if r["id"] == rid:
            return r
    raise RuntimeError("Role creation failed")


def delete_role(role_id: str) -> bool:
    with get_db() as conn:
        row = conn.execute("SELECT name, role_type, is_system FROM roles WHERE id = ?", (role_id,)).fetchone()
        if not row:
            return False
        if row["role_type"] == ROLE_TYPE_ADMIN or row["is_system"]:
            raise ValueError(f"Cannot delete Admin role '{row['name']}'")
        conn.execute("DELETE FROM roles WHERE id = ?", (role_id,))
        return True


# ─── Role Conflict CRUD ──────────────────────────────────────────────────
def list_role_conflicts() -> List[Dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT c.role_a_id, ra.name AS role_a_name,
                   c.role_b_id, rb.name AS role_b_name,
                   c.reason, c.created_at
            FROM role_conflicts c
            JOIN roles ra ON ra.id = c.role_a_id
            JOIN roles rb ON rb.id = c.role_b_id
            ORDER BY c.created_at DESC
            """
        ).fetchall()
        return [
            {
                "roleAId": r["role_a_id"],
                "roleAName": r["role_a_name"],
                "roleBId": r["role_b_id"],
                "roleBName": r["role_b_name"],
                "reason": r["reason"],
                "createdAt": r["created_at"],
            }
            for r in rows
        ]


def add_role_conflict(role_a_id: str, role_b_id: str, reason: str = "") -> Dict[str, Any]:
    if role_a_id == role_b_id:
        raise ValueError("A role cannot conflict with itself")
    a_id, b_id = sorted([role_a_id, role_b_id])
    now = _utc_now()
    with get_db() as conn:
        ra = conn.execute("SELECT * FROM roles WHERE id = ?", (a_id,)).fetchone()
        rb = conn.execute("SELECT * FROM roles WHERE id = ?", (b_id,)).fetchone()
        if not ra or not rb:
            raise KeyError("One or both roles not found")
        if ra["role_type"] == ROLE_TYPE_ADMIN or rb["role_type"] == ROLE_TYPE_ADMIN:
            raise ValueError("Admin role already conflicts with all consumer roles automatically")
        conn.execute(
            "INSERT OR REPLACE INTO role_conflicts (role_a_id, role_b_id, reason, created_at) VALUES (?, ?, ?, ?)",
            (a_id, b_id, reason.strip() or f"{ra['name']} and {rb['name']} are mutually exclusive", now),
        )
    return {
        "roleAId": a_id,
        "roleAName": ra["name"],
        "roleBId": b_id,
        "roleBName": rb["name"],
        "reason": reason.strip() or f"{ra['name']} and {rb['name']} are mutually exclusive",
        "createdAt": now,
    }


def remove_role_conflict(role_a_id: str, role_b_id: str) -> bool:
    a_id, b_id = sorted([role_a_id, role_b_id])
    with get_db() as conn:
        cur = conn.execute("DELETE FROM role_conflicts WHERE role_a_id = ? AND role_b_id = ?", (a_id, b_id))
        return cur.rowcount > 0


# ─── Spaces & API Keys ───────────────────────────────────────────────────
def list_all_spaces() -> List[Dict[str, Any]]:
    with get_db() as conn:
        rows = conn.execute("SELECT * FROM spaces ORDER BY is_default DESC, name ASC").fetchall()
        return [
            {
                "id": r["id"],
                "slug": r["slug"],
                "name": r["name"],
                "description": r["description"],
                "isDefault": bool(r["is_default"]),
                "createdAt": r["created_at"],
            }
            for r in rows
        ]


def create_space(name: str, description: str = "") -> Dict[str, Any]:
    clean_name = name.strip()
    if len(clean_name) < 2:
        raise ValueError("Space name must be at least 2 characters")
    slug = "".join(c if c.isalnum() or c in "-_" else "-" for c in clean_name.lower()).strip("-")
    if not slug:
        slug = f"space-{uuid.uuid4().hex[:6]}"
    now = _utc_now()

    with get_db() as conn:
        try:
            conn.execute(
                "INSERT INTO spaces (id, slug, name, description, is_default, created_at) VALUES (?, ?, ?, ?, 0, ?)",
                (slug, slug, clean_name, description.strip(), now),
            )
        except sqlite3.IntegrityError:
            raise ValueError(f"Space '{slug}' already exists")

        conn.execute(
            "INSERT OR IGNORE INTO role_space_permissions (role_id, space_id, can_read, can_upload, can_delete) VALUES ('role_sagar', ?, 1, 1, 1)",
            (slug,),
        )

    return {
        "id": slug,
        "slug": slug,
        "name": clean_name,
        "description": description.strip(),
        "isDefault": False,
        "createdAt": now,
    }


def delete_space(space_id: str) -> bool:
    with get_db() as conn:
        row = conn.execute("SELECT is_default FROM spaces WHERE id = ?", (space_id,)).fetchone()
        if not row:
            return False
        if row["is_default"]:
            raise ValueError("Cannot delete the default General space")
        conn.execute("DELETE FROM spaces WHERE id = ?", (space_id,))
        return True


def create_api_key(user_id: str, name: str) -> Dict[str, Any]:
    raw_key = f"atlas_sk_{secrets.token_urlsafe(32)}"
    key_id = f"key_{uuid.uuid4().hex[:10]}"
    now = _utc_now()
    with get_db() as conn:
        conn.execute(
            "INSERT INTO api_keys (id, user_id, name, key_prefix, key_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            (key_id, user_id, name.strip() or "MCP Key", raw_key[:16], _hash_api_key(raw_key), now),
        )
    return {
        "id": key_id,
        "name": name.strip() or "MCP Key",
        "keyPrefix": raw_key[:16],
        "apiKey": raw_key,
        "createdAt": now,
    }


def list_api_keys(user_id: Optional[str] = None) -> List[Dict[str, Any]]:
    with get_db() as conn:
        if user_id:
            rows = conn.execute(
                """
                SELECT k.id, k.user_id, u.username, k.name, k.key_prefix, k.created_at, k.last_used_at
                FROM api_keys k JOIN users u ON u.id = k.user_id
                WHERE k.user_id = ?
                ORDER BY k.created_at DESC
                """,
                (user_id,),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT k.id, k.user_id, u.username, k.name, k.key_prefix, k.created_at, k.last_used_at
                FROM api_keys k JOIN users u ON u.id = k.user_id
                ORDER BY k.created_at DESC
                """
            ).fetchall()
        return [
            {
                "id": r["id"],
                "userId": r["user_id"],
                "username": r["username"],
                "name": r["name"],
                "keyPrefix": r["key_prefix"],
                "createdAt": r["created_at"],
                "lastUsedAt": r["last_used_at"],
            }
            for r in rows
        ]


def delete_api_key(key_id: str) -> bool:
    with get_db() as conn:
        cur = conn.execute("DELETE FROM api_keys WHERE id = ?", (key_id,))
        return cur.rowcount > 0


# ─── FastAPI Dependencies ────────────────────────────────────────────────
def get_allowed_space_ids(user: Dict[str, Any], action: str = "read") -> List[str]:
    perms: Dict[str, Dict[str, bool]] = user.get("spacePermissions", {})
    return [sid for sid, p in perms.items() if p.get(action)]


def assert_space_access(user: Dict[str, Any], space_id: str, action: str = "read") -> None:
    if space_id not in get_allowed_space_ids(user, action):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Permission denied: role does not have '{action}' access to space '{space_id}'",
        )


def assert_system_permission(user: Dict[str, Any], perm: str) -> None:
    if user.get("isSuperAdmin") or perm in user.get("systemPermissions", []):
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=f"Permission denied: Admin ('{SUPER_ADMIN_ROLE}') privileges required",
    )


async def get_current_user(request: Request) -> Dict[str, Any]:
    auth_header = request.headers.get("Authorization", "")
    api_key_header = request.headers.get("X-API-Key", "")

    if api_key_header.startswith("atlas_sk_"):
        user = authenticate_api_key(api_key_header)
        if user:
            return user
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API key")

    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        if token.startswith("atlas_sk_"):
            user = authenticate_api_key(token)
            if user:
                return user
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API key")

        payload = verify_access_token(token)
        if payload and payload.get("sub"):
            sid = payload.get("sid")
            if sid and not touch_session(sid):
                raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has been revoked")
            user = get_user_by_id(payload["sub"])
            if user and user.get("isActive"):
                user["sessionId"] = sid
                return user

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required",
        headers={"WWW-Authenticate": "Bearer"},
    )
