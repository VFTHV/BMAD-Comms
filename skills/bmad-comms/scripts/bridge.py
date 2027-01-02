#!/usr/bin/env python3
"""Multi-agent file-based comms bridge for BMAD chats (bmad-comms).

Shared files in the bridge directory:
  - state.json  : atomic snapshot: roster (agents) + latest message. Poll/watch this.
  - log.jsonl   : append-only timestamped message log.
  - bridge.lock : advisory lock serializing writers.
  - comms.html  : local live chat UI (served on localhost by `bridge.py serve`).

Every write to state.json is atomic (temp file + os.replace) and serialized with
an advisory lock. Every message is appended to log.jsonl with a timestamp and
monotonic seq number.
"""

from __future__ import annotations

import argparse
import base64
import binascii
import fcntl
import hashlib
import hmac
import json
import os
import re
import secrets
import shlex
import shutil
import signal
import ssl
import stat
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, unquote, urlparse
from urllib.request import Request, urlopen

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATE_FILE = os.path.join(BASE_DIR, "state.json")
LOG_FILE = os.path.join(BASE_DIR, "log.jsonl")
LOCK_FILE = os.path.join(BASE_DIR, "bridge.lock")
HTML_FILE = os.path.join(BASE_DIR, "comms.html")
ATTACHMENTS_DIR = os.path.realpath(os.path.join(BASE_DIR, "attachments"))
WHISPER_SETTINGS_FILE = os.path.join(BASE_DIR, ".whisper_settings.json")
# BC-051: last transcripts, newest first, kept on this machine only (0600).
TRANSCRIPTS_FILE = os.path.join(BASE_DIR, ".transcripts.json")
MAX_TRANSCRIPTS = 100
MAX_AUDIO_BYTES = 25 * 1024 * 1024
DEFAULT_WHISPER_SETTINGS = {
    "apiKey": "",
    "pasteIntoChat": True,
    "copyToClipboard": True,
    "hotkeys": {"record": "Control+R", "pause": "Control+P"},
    "endpoint": "https://api.openai.com/v1/audio/transcriptions",
    "model": "whisper-1",
    # #131: Read aloud through the free edge-tts neural voices (not secrets)
    "neuralVoice": True,
    "ttsVoice": "en-US-AvaMultilingualNeural",
    "ttsRate": 0,
}

POLL_INTERVAL = 1.0
HEARTBEAT_INTERVAL = 15.0
RESERVED_ROLES = {"all", "both", "system"}
ROLE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$")
KIND_ROLES = ("orchestrator", "dev", "tester", "sys-admin")
# BMAD calls Amelia the developer (bmad-agent-dev); older chats used `fixer`.
KIND_ALIASES = {"fixer": "dev", "builder": "dev", "developer": "dev", "amelia": "dev"}
REPLACEABLE_KINDS = {"dev", "tester"}
# Kinds whose agent follows a BMAD persona skill, bmad-agent-<kind>.
BMAD_PERSONA_KINDS = {"analyst", "pm", "ux-designer", "architect", "po", "dev"}
DEFAULT_NAMES = {
    "orchestrator": "Orchestrator",
    "dev": "Amelia (developer)",
    "tester": "Nora (browser tester)",
    "sys-admin": "Felix (sysadmin)",
}
URGENT_STATUSES = {"interrupt", "pause", "redirect", "kick", "disconnect"}
# A `kick`/`disconnect` record asks the targeted agent to stop listening and leave.
KICK_STATUSES = {"kick", "disconnect"}
# Housekeeping records that never wake a listening agent.
SILENT_STATUSES = {"heartbeat", "clear", "rename"}
KICK_SENDERS = {"orchestrator", "sys-admin", "user"}
# Per-participant color palette (assigned on join, persisted in state.json).
# The HTML maps these hex values to theme-aware (light/dark) CSS variables by index.
AGENT_PALETTE = [
    "#1d4ed8",  # blue
    "#15803d",  # green
    "#7e22ce",  # purple
    "#c2410c",  # orange
    "#be185d",  # pink
    "#0f766e",  # teal
    "#b91c1c",  # red
    "#4338ca",  # indigo
    "#a16207",  # amber
    "#0e7490",  # cyan
    "#4d7c0f",  # lime
    "#a21caf",  # fuchsia
]
MAX_ATTACHMENTS = 5
MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024
MAX_ATTACH_BODY_BYTES = 22 * 1024 * 1024
# Attachment mime -> (canonical file extension, kind). Images and PDFs are read
# by AI natively; plain-text formats are stored and served as text/plain so the
# browser shows them and agents can read them with the Read tool.
ATTACHMENT_MIMES = {
    "image/png": (".png", "image"),
    "image/jpeg": (".jpg", "image"),
    "image/gif": (".gif", "image"),
    "image/webp": (".webp", "image"),
    "image/bmp": (".bmp", "image"),
    "image/avif": (".avif", "image"),
    "image/tiff": (".tiff", "image"),
    "image/heic": (".heic", "image"),
    "application/pdf": (".pdf", "pdf"),
    "text/plain": (".txt", "text"),
    "text/markdown": (".md", "text"),
    "text/csv": (".csv", "text"),
    "application/json": (".json", "text"),
}
ATTACHMENT_MIME_ALIASES = {
    "image/jpg": "image/jpeg",
    "image/pjpeg": "image/jpeg",
    "image/x-png": "image/png",
    "image/x-bmp": "image/bmp",
    "image/x-ms-bmp": "image/bmp",
    "image/x-windows-bmp": "image/bmp",
    "image/tif": "image/tiff",
    "image/x-tiff": "image/tiff",
    "application/x-pdf": "application/pdf",
    "text/x-markdown": "text/markdown",
    "application/csv": "text/csv",
    "text/x-csv": "text/csv",
    "text/comma-separated-values": "text/csv",
    "application/vnd.ms-excel": "text/csv",
    "text/json": "application/json",
    "application/x-json": "application/json",
}
ATTACHMENT_EXT_MIMES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".bmp": "image/bmp",
    ".avif": "image/avif",
    ".tiff": "image/tiff",
    ".tif": "image/tiff",
    ".heic": "image/heic",
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".text": "text/plain",
    ".log": "text/plain",
    ".md": "text/markdown",
    ".markdown": "text/markdown",
    ".csv": "text/csv",
    ".tsv": "text/csv",
    ".json": "application/json",
}
# What GET /attachments/<file> sends: text kinds are shown as plain text (never
# rendered as HTML), and the response carries X-Content-Type-Options: nosniff.
EXT_MIMES = {
    ext: ("text/plain; charset=utf-8" if kind == "text" else mime)
    for mime, (ext, kind) in ATTACHMENT_MIMES.items()
}
EXT_MIMES.update({".jpeg": "image/jpeg", ".tif": "image/tiff"})
ATTACHMENT_TYPE_LIST = (
    "images (png, jpeg, gif, webp, bmp, avif, tiff, heic), PDF, and text (txt, md, csv, json)"
)


def normalize_attachment_mime(mime: str, name: str = "") -> str:
    value = str(mime or "").split(";")[0].strip().lower()
    value = ATTACHMENT_MIME_ALIASES.get(value, value)
    if value in ATTACHMENT_MIMES:
        return value
    ext = os.path.splitext(str(name or ""))[1].lower()
    return ATTACHMENT_EXT_MIMES.get(ext, value)


def now_iso() -> str:
    return (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )


def validate_role(role: str, *, allow_user: bool = True) -> str:
    if not isinstance(role, str) or not ROLE_RE.match(role or ""):
        raise ValueError(
            f"Invalid role {role!r}: use letters, digits, '.', '_' or '-' (1-40 chars)"
        )
    if role in RESERVED_ROLES:
        raise ValueError(f"Role {role!r} is reserved")
    if role == "user" and not allow_user:
        raise ValueError("Role 'user' is reserved for the human chat")
    return role


def validate_recipient(recipient) -> str | list[str]:
    """Validate one recipient or a list of recipients.

    Accepts a role/broadcast string, a comma-separated string, or a list.
    Returns a single string for one recipient and a list for several roles.
    Broadcasts (`all`/`both`) collapse to a single broadcast recipient.
    """
    if isinstance(recipient, str):
        raw = [part.strip() for part in recipient.split(",")]
    elif isinstance(recipient, (list, tuple)):
        raw = []
        for item in recipient:
            if not isinstance(item, str):
                raise ValueError("recipient entries must be strings")
            raw.extend(part.strip() for part in item.split(","))
    else:
        raise ValueError("recipient must be a role string or a list of roles")
    parts: list[str] = []
    for part in raw:
        if not part:
            continue
        if part in ("all", "both", "user"):
            norm = part
        else:
            norm = validate_role(part, allow_user=False)
        if norm not in parts:
            parts.append(norm)
    if not parts:
        raise ValueError("recipient must not be empty")
    if "all" in parts or "both" in parts:
        if len(parts) == 1:
            return parts[0]
        return "all"
    return parts[0] if len(parts) == 1 else parts


def recipient_list(recipient) -> list[str]:
    if isinstance(recipient, (list, tuple)):
        return [str(part) for part in recipient]
    if isinstance(recipient, str):
        return [part.strip() for part in recipient.split(",") if part.strip()]
    return []


def canonical_kind(kind: str) -> str:
    return KIND_ALIASES.get(kind, kind)


def participant_kind(participant_id: str) -> str:
    """Map a participant id to its kind (`dev-3.2` and `fixer-3.2` → `dev`)."""
    if participant_id in KIND_ROLES or participant_id in KIND_ALIASES:
        return canonical_kind(participant_id)
    for kind in (*KIND_ROLES, *KIND_ALIASES):
        if participant_id.startswith(kind + "-"):
            return canonical_kind(kind)
    return participant_id


def is_addressed_to(recipient, role: str) -> bool:
    kind = participant_kind(role)
    for part in recipient_list(recipient):
        if part in ("all", "both", role) or canonical_kind(part) == kind:
            return True
    return False


def is_kick_addressed_to(recipient, role: str) -> bool:
    """Kicks reach only the exact participant id, never a kind alias (BC-048)."""
    return role in recipient_list(recipient)


def resolve_kick_targets(targets: list[str], agents: dict) -> list[str]:
    """Kick only exact participant ids (BC-048).

    A kind alias such as `fixer` no longer fans out onto `fixer-3.3`: kicking an
    old, already-kicked `fixer` card must never disconnect a different live
    agent. An id that is not a participant is rejected with the ids that are.
    """
    resolved: list[str] = []
    for target in targets:
        if target not in agents:
            same_kind = sorted(
                pid
                for pid, entry in agents.items()
                if (
                    (entry.get("kind") if isinstance(entry, dict) else None)
                    or participant_kind(pid)
                )
                == participant_kind(target)
            )
            hint = f"; {participant_kind(target)} participants: {', '.join(same_kind)}" if same_kind else ""
            raise ValueError(
                f"kick/disconnect target {target!r} is not a participant{hint}. "
                "Use the exact participant id."
            )
        if target not in resolved:
            resolved.append(target)
    return resolved


def role_color_index(role: str) -> int:
    """Stable hash of a role name into the palette (matches comms.html)."""
    h = 0
    for ch in role or "":
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return h % len(AGENT_PALETTE)


def pick_agent_color(role: str, agents: dict) -> str:
    """Pick a palette color for a role: reused if known, else stable & unused."""
    used = {
        str(a.get("color"))
        for a in agents.values()
        if isinstance(a, dict) and a.get("color")
    }
    start = role_color_index(role)
    for offset in range(len(AGENT_PALETTE)):
        color = AGENT_PALETTE[(start + offset) % len(AGENT_PALETTE)]
        if color not in used:
            return color
    return AGENT_PALETTE[start]


def safe_role_file(role: str) -> str:
    return re.sub(r"[^A-Za-z0-9_.-]", "_", role)


def last_seq_file(role: str) -> str:
    return os.path.join(BASE_DIR, f".last_seq_{safe_role_file(role)}")


class BridgeLock:
    def __enter__(self):
        self._fh = open(LOCK_FILE, "a+", encoding="utf-8")
        fcntl.flock(self._fh.fileno(), fcntl.LOCK_EX)
        return self

    def __exit__(self, exc_type, exc, tb):
        try:
            fcntl.flock(self._fh.fileno(), fcntl.LOCK_UN)
        finally:
            self._fh.close()


def may_direct_agents(sender: str) -> bool:
    """Who may kick or spawn (BC-060): the user, orchestrator and sys-admin,
    or any agent that is in this chat right now (not kicked and not offline).
    Agents kick or spawn only when the user or the orchestrator asks them to.
    """
    if sender in KICK_SENDERS:
        return True
    try:
        entry = read_state().get("agents", {}).get(sender)
    except (OSError, ValueError):
        return False
    return isinstance(entry, dict) and entry.get("status") not in ("kicked", "offline", None)


def read_state() -> dict:
    try:
        with open(STATE_FILE, encoding="utf-8") as fh:
            state = json.load(fh)
    except FileNotFoundError:
        state = {"seq": 0, "status": "uninitialized", "timestamp": now_iso()}
    except (json.JSONDecodeError, OSError):
        state = {"seq": 0, "status": "unreadable", "timestamp": now_iso()}
    state.setdefault("seq", 0)
    state.setdefault("agents", {})
    return state


def atomic_write_json(path: str, payload: dict) -> None:
    tmp = f"{path}.tmp.{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, path)


def read_log() -> list[dict]:
    if not os.path.exists(LOG_FILE):
        return []
    entries: list[dict] = []
    with open(LOG_FILE, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                entry = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(entry, dict):
                entries.append(entry)
    return entries


def log_append(record: dict) -> None:
    with open(LOG_FILE, "a", encoding="utf-8") as log:
        log.write(json.dumps(record, ensure_ascii=False) + "\n")
        log.flush()
        os.fsync(log.fileno())


def read_last_seq(role: str) -> int | None:
    try:
        with open(last_seq_file(role), encoding="utf-8") as fh:
            return int(fh.read().strip())
    except (FileNotFoundError, ValueError):
        return None


def write_last_seq(role: str, seq: int) -> None:
    with open(last_seq_file(role), "w", encoding="utf-8") as fh:
        fh.write(str(seq))


def state_apply_record(state: dict, record: dict) -> None:
    state["updated_at"] = record["timestamp"]
    for key in (
        "seq",
        "session",
        "from",
        "to",
        "status",
        "module",
        "action",
        "reply_to",
        "message",
        "details",
        "timestamp",
    ):
        if key in record:
            state[key] = record[key]
    if "attachments" in record:
        state["attachments"] = record["attachments"]
    else:
        state.pop("attachments", None)


def touch_agent_locked(
    role: str, status: str | None = None, last_seq: int | None = None
) -> None:
    """Update an agent's last_seen / read cursor without bumping seq."""
    state = read_state()
    agents = state.setdefault("agents", {})
    entry = agents.get(role)
    if not isinstance(entry, dict):
        return
    ts = now_iso()
    entry["last_seen"] = ts
    if status:
        entry["status"] = status
    if last_seq is not None:
        try:
            prev = int(entry.get("last_seq", 0) or 0)
        except (TypeError, ValueError):
            prev = 0
        entry["last_seq"] = max(prev, int(last_seq))
    state["updated_at"] = ts
    atomic_write_json(STATE_FILE, state)


# BC-082: what an agent says it is working on. The `wait` heartbeat keeps the
# status "listening", so a background listener can't hide a busy agent; the
# note stays on the card until the agent reports an outcome or clears it.
WORKING_TEXT_CHARS = 120
WORK_END_STATUSES = {
    "done", "fix_done", "answer", "passed", "failed", "handover",
    "blocked", "needs_info", "leave",
}


def set_working(role: str, what: str | None) -> bool:
    with BridgeLock():
        state = read_state()
        entry = state.get("agents", {}).get(role)
        if not isinstance(entry, dict):
            return False
        if what:
            entry["working"] = {"what": what[:WORKING_TEXT_CHARS], "since": now_iso()}
        elif entry.pop("working", None) is None:
            return True
        state["updated_at"] = now_iso()
        atomic_write_json(STATE_FILE, state)
    return True


def safe_attachment_name(name: str) -> str:
    base = os.path.basename(str(name or "attachment"))
    base = re.sub(r"[^A-Za-z0-9._-]", "_", base).strip("._") or "attachment"
    return base[:60]


def save_attachment(name: str, mime: str, data_b64) -> dict:
    mime = normalize_attachment_mime(mime, name)
    if mime not in ATTACHMENT_MIMES:
        raise ValueError(
            f"Unsupported attachment type {mime or 'unknown'!r}; allowed: {ATTACHMENT_TYPE_LIST}"
        )
    if not isinstance(data_b64, str) or not data_b64.strip():
        raise ValueError("attachment data must be non-empty base64")
    payload = data_b64.strip()
    if payload.startswith("data:"):
        comma = payload.find(",")
        if comma == -1:
            raise ValueError("invalid data URL")
        payload = payload[comma + 1 :]
    try:
        raw = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError):
        raise ValueError("invalid base64 attachment data")
    if not raw:
        raise ValueError("attachment is empty")
    if len(raw) > MAX_ATTACHMENT_BYTES:
        raise ValueError(
            f"attachment exceeds {MAX_ATTACHMENT_BYTES // (1024 * 1024)} MB limit"
        )
    os.makedirs(ATTACHMENTS_DIR, exist_ok=True)
    ext = ATTACHMENT_MIMES[mime][0]
    safe = safe_attachment_name(name)
    stem = os.path.splitext(safe)[0] or "attachment"
    filename = f"att-{int(time.time() * 1000)}-{secrets.token_hex(3)}-{stem[:40]}{ext}"
    path = os.path.join(ATTACHMENTS_DIR, filename)
    with open(path, "wb") as fh:
        fh.write(raw)
    display_name = os.path.basename(str(name or filename))[:120] or filename
    return {
        "name": display_name,
        "file": filename,
        "path": path,
        "url": f"/attachments/{filename}",
        "mime": mime,
        "size": len(raw),
    }


def validate_attachments(attachments) -> list[dict]:
    if attachments is None:
        return []
    if not isinstance(attachments, list):
        raise ValueError("attachments must be a list")
    if len(attachments) > MAX_ATTACHMENTS:
        raise ValueError(f"at most {MAX_ATTACHMENTS} attachments per message")
    base = os.path.realpath(ATTACHMENTS_DIR)
    cleaned: list[dict] = []
    for item in attachments:
        if not isinstance(item, dict):
            raise ValueError("attachment entries must be objects")
        raw_file = item.get("file") or os.path.basename(str(item.get("path") or ""))
        filename = os.path.basename(str(raw_file or ""))
        if not filename or filename in (".", ".."):
            raise ValueError("invalid attachment file")
        path = os.path.realpath(os.path.join(ATTACHMENTS_DIR, filename))
        if not path.startswith(base + os.sep) or not os.path.isfile(path):
            raise ValueError(f"attachment not found: {filename}")
        mime = normalize_attachment_mime(
            item.get("mime") or "", item.get("name") or filename
        )
        if mime not in ATTACHMENT_MIMES:
            raise ValueError("invalid attachment mime")
        cleaned.append(
            {
                "name": str(item.get("name") or filename)[:120],
                "file": filename,
                "path": path,
                "url": f"/attachments/{filename}",
                "mime": mime,
                "size": os.path.getsize(path),
            }
        )
    return cleaned


def record_message(
    sender: str,
    recipient,
    status: str,
    message: str,
    details: dict | None = None,
    module: str | None = None,
    action: str | None = None,
    reply_to: int | None = None,
    session: str | None = None,
    attachments: list | None = None,
    via: str | None = None,
    system: bool = False,
) -> dict:
    if system:
        sender = "system"
    else:
        validate_role(sender, allow_user=True)
    normalized_recipient = validate_recipient(recipient)
    if status in KICK_STATUSES:
        if not may_direct_agents(sender):
            raise ValueError(
                "only the user or an agent that is in this chat can send a kick/disconnect"
            )
        kick_targets = recipient_list(normalized_recipient)
        if not kick_targets or any(
            part in ("all", "both", "user") for part in kick_targets
        ):
            raise ValueError("kick/disconnect must target a specific role (not all/user)")
    if not isinstance(message, str) or not message.strip():
        raise ValueError("message must be a non-empty string")
    if details is None:
        details = {}
    if not isinstance(details, dict):
        raise ValueError("details must be a JSON object")
    clean_attachments = validate_attachments(attachments)
    with BridgeLock():
        state = read_state()
        agents = state.setdefault("agents", {})
        seq = int(state.get("seq", 0)) + 1
        ts = now_iso()
        record = {
            "seq": seq,
            "session": session or state.get("session"),
            "from": sender,
            "to": normalized_recipient,
            "status": status,
            "module": module,
            "action": action,
            "reply_to": reply_to,
            "message": message.strip(),
            "details": details,
            "timestamp": ts,
        }
        if clean_attachments:
            record["attachments"] = clean_attachments
        if sender == "user":
            # BC-062: "page" = typed on the chat page; "terminal" = --from user
            # with --owner on the command line. The page marks the latter.
            record["via"] = via or "terminal"
        if sender not in ("system", "user"):
            entry = agents.get(sender)
            if not isinstance(entry, dict):
                entry = {
                    "role": sender,
                    "name": sender,
                    "status": "active",
                    "workspace": None,
                    "joined_at": ts,
                }
            entry.setdefault("kind", participant_kind(sender))
            entry.setdefault("color", pick_agent_color(sender, agents))
            entry["last_seen"] = ts
            entry["last_seq"] = seq
            if status in WORK_END_STATUSES:
                entry.pop("working", None)
            agents[sender] = entry
        if status in KICK_STATUSES:
            # Mark targets as kicked immediately (they leave the online roster
            # even if their listener is already gone); the record wakes them.
            # Only the exact participant id is kicked (BC-048).
            for target in resolve_kick_targets(
                recipient_list(normalized_recipient), agents
            ):
                tentry = agents[target]
                if not isinstance(tentry, dict):
                    tentry = {"role": target, "name": target, "joined_at": ts}
                tentry.setdefault("kind", participant_kind(target))
                tentry.setdefault("color", pick_agent_color(target, agents))
                tentry["status"] = "kicked"
                tentry["kicked_at"] = ts
                tentry["kicked_by"] = sender
                agents[target] = tentry
        state["agents"] = agents
        state_apply_record(state, record)
        atomic_write_json(STATE_FILE, state)
        log_append(record)
        # The sender has already processed its own message.
        write_last_seq(sender, seq)
    if status in KICK_STATUSES:
        close_agent_tabs(recipient_list(normalized_recipient))
    return record


CLEARED_DIR = os.path.join(BASE_DIR, "cleared")


def _write_cleared_backup(pid: str, records: list[dict]) -> str:
    """Keep cleared log records in a private 0600 file so clear is reversible."""
    os.makedirs(CLEARED_DIR, mode=0o700, exist_ok=True)
    os.chmod(CLEARED_DIR, 0o700)
    stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
    path = os.path.join(CLEARED_DIR, f"{pid}-{stamp}-{secrets.token_hex(3)}.jsonl")
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        for rec in records:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
        fh.flush()
        os.fsync(fh.fileno())
    return path


def clear_participant(sender: str, participant: str) -> dict:
    """Remove a participant from the roster and archive its messages (BC-048).

    Unlike kick (disconnect only; card and messages stay), clear removes the
    participant's sidebar entry and every log record it sent, plus kick or
    disconnect records aimed at exactly that id, after saving them to a
    private 0600 file under <bridge>/cleared/ so the action is reversible.
    A participant that is still online is kicked first so its listener stops.
    Appends one silent `clear` record so open chat pages drop the removed
    messages.
    """
    if sender not in KICK_SENDERS:
        raise ValueError("only orchestrator, sys-admin, or user can clear a participant")
    pid = validate_role(participant, allow_user=False)
    with BridgeLock():
        state = read_state()
        agents = state.setdefault("agents", {})
        if pid not in agents:
            raise ValueError(f"{pid!r} is not a participant")
        entry = agents.get(pid) if isinstance(agents.get(pid), dict) else {}
        name = entry.get("name") or pid
        ts = now_iso()
        entries = read_log()
        kicked_first = entry.get("status") in ("listening", "active")
        if kicked_first:
            kick_record = {
                "seq": int(state.get("seq", 0)) + 1,
                "session": state.get("session"),
                "from": sender,
                "to": pid,
                "status": "kick",
                "module": None,
                "action": "clear",
                "reply_to": None,
                "message": f"Cleared {pid} from the chat. Stop listening.",
                "details": {"cleared": True},
                "timestamp": ts,
            }
            state_apply_record(state, kick_record)
            log_append(kick_record)
            # Keep this kick in the log so the live listener still receives it.
            entries.append({**kick_record, "_keep": True})

        def removable(rec: dict) -> bool:
            if rec.get("_keep"):
                return False
            if rec.get("from") == pid:
                return True
            return rec.get("status") in KICK_STATUSES and recipient_list(rec.get("to")) == [pid]

        removed_records = [
            {k: v for k, v in r.items() if k != "_keep"} for r in entries if removable(r)
        ]
        removed = [int(r.get("seq", 0) or 0) for r in removed_records]
        backup_rel = ""
        if removed_records:
            try:
                backup = _write_cleared_backup(pid, removed_records)
            except OSError as exc:
                raise ValueError(
                    f"could not back up messages before clear; nothing was removed: {exc}"
                ) from exc
            backup_rel = os.path.relpath(backup, BASE_DIR)
        kept = [{k: v for k, v in r.items() if k != "_keep"} for r in entries if not removable(r)]
        seq = int(state.get("seq", 0)) + 1
        message = f"Cleared {name} ({pid}): removed {len(removed)} messages."
        if backup_rel:
            message += f" Backup: {backup_rel}."
        record = {
            "seq": seq,
            "session": state.get("session"),
            "from": sender,
            "to": "user",
            "status": "clear",
            "module": None,
            "action": None,
            "reply_to": None,
            "message": message,
            "details": {
                "participant": pid,
                "removed_seqs": removed,
                "kicked_first": kicked_first,
                "backup": backup_rel or None,
            },
            "timestamp": now_iso(),
        }
        kept.append(record)
        tmp = f"{LOG_FILE}.tmp.{os.getpid()}"
        with open(tmp, "w", encoding="utf-8") as fh:
            for rec in kept:
                fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, LOG_FILE)
        agents.pop(pid, None)
        state["agents"] = agents
        state_apply_record(state, record)
        atomic_write_json(STATE_FILE, state)
        if sender not in ("user", "system"):
            write_last_seq(sender, seq)
    close_agent_tabs([pid])
    forget_agent_session(pid)
    return record


def cmd_clear(args: argparse.Namespace) -> int:
    try:
        record = clear_participant(args.sender, args.participant)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(json.dumps(record, indent=2))
    return 0


def cmd_init(args: argparse.Namespace) -> int:
    with BridgeLock():
        if os.path.exists(STATE_FILE) and not args.force:
            print(
                "state.json already exists; use --force to reinitialize",
                file=sys.stderr,
            )
            return 2
        if args.force:
            for name in os.listdir(BASE_DIR):
                if name.startswith(".last_seq_"):
                    try:
                        os.remove(os.path.join(BASE_DIR, name))
                    except OSError:
                        pass
            open(LOG_FILE, "w", encoding="utf-8").close()
        ts = now_iso()
        state = {
            "seq": 0,
            "session": args.session,
            "updated_at": ts,
            "agents": {},
            "from": "system",
            "to": "all",
            "status": "idle",
            "module": None,
            "action": None,
            "reply_to": None,
            "message": (
                "bmad-comms bridge initialized. Agents should join with "
                "`bridge.py join --as <role> --name <name> --workspace <path>`, "
                "then listen with `bridge.py wait --as <role> --since <seq>`. "
                "Open the local chat UI at the server URL to talk as the user."
            ),
            "details": {"bridge_dir": BASE_DIR},
            "timestamp": ts,
        }
        atomic_write_json(STATE_FILE, state)
        log_append(state)
        write_last_seq("system", 0)
        print(json.dumps(state, indent=2))
    return 0


def cmd_join(args: argparse.Namespace) -> int:
    try:
        role = validate_role(args.role, allow_user=False)
        kind = (
            canonical_kind(validate_role(args.kind, allow_user=False))
            if args.kind
            else participant_kind(role)
        )
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    with BridgeLock():
        state = read_state()
        ts = now_iso()
        agents = state.setdefault("agents", {})
        replaced: list[str] = []
        if kind in REPLACEABLE_KINDS:
            for other_id, other in list(agents.items()):
                if other_id == role or not isinstance(other, dict):
                    continue
                other_kind = canonical_kind(other.get("kind") or participant_kind(other_id))
                if other_kind != kind:
                    continue
                if other.get("status") in ("offline", "kicked"):
                    continue
                other["status"] = "kicked"
                other["kicked_at"] = ts
                other["kicked_by"] = role
                other["last_seen"] = ts
                agents[other_id] = other
                replaced.append(other_id)
        name = args.name or (
            agents.get(role, {}).get("name")
            if isinstance(agents.get(role), dict)
            else None
        ) or DEFAULT_NAMES.get(kind) or role
        for other_id in replaced:
            kick_seq = int(state.get("seq", 0)) + 1
            kick_record = {
                "seq": kick_seq,
                "session": state.get("session"),
                "from": role,
                "to": other_id,
                "status": "kick",
                "module": None,
                "action": "replace-instance",
                "reply_to": None,
                "message": (
                    f"{name} is joining as {role}; previous {kind} instance "
                    f"{other_id} was disconnected. Messages are kept."
                ),
                "details": {"replaced_by": role, "kind": kind},
                "timestamp": now_iso(),
            }
            state_apply_record(state, kick_record)
            log_append(kick_record)
        close_agent_tabs(replaced)
        seq = int(state.get("seq", 0)) + 1
        prev = agents.get(role) if isinstance(agents.get(role), dict) else {}
        resumed = bool(prev) and prev.get("status") != "kicked"
        name = args.name or prev.get("name") or DEFAULT_NAMES.get(kind) or role
        workspace = args.workspace or prev.get("workspace")
        role_status = args.status or "listening"
        agents[role] = {
            "role": role,
            "kind": kind,
            "name": name,
            "status": role_status,
            "workspace": workspace,
            "last_seen": ts,
            "joined_at": prev.get("joined_at") or ts,
            "last_seq": seq,
            "color": prev.get("color") or pick_agent_color(role, agents),
        }
        cli_now = current_agent_cli() or prev.get("cli")
        if cli_now:
            agents[role]["cli"] = cli_now  # BC-063: claude or cursor
        agents[role].pop("kicked_at", None)
        agents[role].pop("kicked_by", None)
        verb = "resumed listening" if resumed else "joined"
        record = {
            "seq": seq,
            "session": state.get("session"),
            "from": role,
            "to": "all",
            "status": "join",
            "module": None,
            "action": None,
            "reply_to": None,
            "message": f"{name} {verb} as {role}.",
            "details": {
                "resumed": resumed,
                "role_status": role_status,
                "workspace": workspace,
                "kind": kind,
                "replaced": replaced,
            },
            "timestamp": ts,
        }
        state["agents"] = agents
        state_apply_record(state, record)
        atomic_write_json(STATE_FILE, state)
        log_append(record)
        write_last_seq(role, seq)
        print_record(record, args.json)
        if replaced and not args.json:
            print(f"replaced={','.join(replaced)}")
    if not args.json:
        print_team_memory(bridge_workspace(workspace))
    # BC-060: remember the iTerm tab this agent runs in, so a kick can close
    # it even when the owner started the agent by hand.
    session_id, cli = current_iterm_session(), current_agent_cli()
    if session_id and cli:
        remember_iterm_session(role, session_id, cli)
    remember_agent_session(role)
    return 0


def cmd_rename(args: argparse.Namespace) -> int:
    """Change a participant's display name, e.g. when the orchestrator switches
    BMAD hats. Updates the sidebar card and logs a notice that wakes no agent."""
    try:
        participant = validate_role(args.participant, allow_user=False)
        sender = args.sender or participant
        if sender != participant and not may_direct_agents(sender):
            raise ValueError("only the participant itself, the user, or an agent in this chat can rename it")
        name = " ".join((args.name or "").split())
        if not name:
            raise ValueError("--name must not be empty")
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    with BridgeLock():
        state = read_state()
        agents = state.setdefault("agents", {})
        entry = agents.get(participant)
        if not isinstance(entry, dict):
            print(f"{participant!r} is not a participant", file=sys.stderr)
            return 2
        old_name = entry.get("name") or participant
        entry["name"] = name
        record = {
            "seq": int(state.get("seq", 0)) + 1,
            "session": state.get("session"),
            "from": sender,
            "to": "user",
            "status": "rename",
            "module": None,
            "action": None,
            "reply_to": None,
            "message": f"{old_name} is now {name}.",
            "details": {"participant": participant, "old_name": old_name, "name": name},
            "timestamp": now_iso(),
        }
        state_apply_record(state, record)
        atomic_write_json(STATE_FILE, state)
        log_append(record)
        if sender not in ("user", "system"):
            write_last_seq(sender, record["seq"])
    print_record(record, args.json)
    return 0


def cmd_leave(args: argparse.Namespace) -> int:
    try:
        role = validate_role(args.role, allow_user=False)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    with BridgeLock():
        state = read_state()
        seq = int(state.get("seq", 0)) + 1
        ts = now_iso()
        agents = state.setdefault("agents", {})
        entry = agents.get(role) if isinstance(agents.get(role), dict) else {}
        name = entry.get("name") or role
        was_kicked = entry.get("status") == "kicked"
        if entry:
            entry["status"] = "offline"
            entry["last_seen"] = ts
            entry.pop("working", None)
            agents[role] = entry
        reason = args.message or (
            f"{name} left after being kicked." if was_kicked else f"{name} left the conversation."
        )
        record = {
            "seq": seq,
            "session": state.get("session"),
            "from": role,
            "to": "all",
            "status": "leave",
            "module": None,
            "action": None,
            "reply_to": None,
            "message": reason,
            "details": {"kicked": True} if was_kicked else {},
            "timestamp": ts,
        }
        state["agents"] = agents
        state_apply_record(state, record)
        atomic_write_json(STATE_FILE, state)
        log_append(record)
        write_last_seq(role, seq)
        print_record(record, args.json)
    return 0


def cmd_send(args: argparse.Namespace) -> int:
    try:
        details = json.loads(args.details) if args.details else {}
    except json.JSONDecodeError as exc:
        print(f"--details must be valid JSON: {exc}", file=sys.stderr)
        return 2
    try:
        record = record_message(
            sender=args.sender,
            recipient=args.recipient,
            status=args.status,
            message=args.message,
            details=details,
            module=args.module,
            action=args.action,
            reply_to=args.reply_to,
            session=args.session,
        )
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    what = " ".join((args.working or "").split())
    if what and record.get("from") not in ("user", "system"):
        set_working(record["from"], what)
    print_record(record, args.json)
    return 0


def cmd_working(args: argparse.Namespace) -> int:
    """Show what an agent is doing on its card, or clear it (BC-082)."""
    what = " ".join((args.text or "").split())
    if bool(what) == bool(args.clear):
        print("give what you're working on, or --clear", file=sys.stderr)
        return 2
    try:
        role = validate_role(args.role, allow_user=False)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    if not set_working(role, None if args.clear else what):
        print(f"{role!r} is not a participant; join first", file=sys.stderr)
        return 2
    print(f"working={role}: {what[:WORKING_TEXT_CHARS]}" if what else f"working={role}: cleared")
    return 0


BRIEF_MESSAGE_CHARS = 300
JSON_FLAG_HELP = "Print the full record instead of one short line"


def brief_line(entry: dict, limit: int = BRIEF_MESSAGE_CHARS) -> str:
    """One line per message (BC-073): number, sender, recipient, status, text."""
    to = entry.get("to")
    to = ",".join(to) if isinstance(to, list) else (to or "")
    text = " ".join(str(entry.get("message") or "").split())
    if len(text) > limit:
        text = text[:limit].rstrip() + f"… (full: log --seq {entry.get('seq')})"
    extras = []
    if entry.get("reply_to"):
        extras.append(f"re #{entry['reply_to']}")
    if entry.get("attachments"):
        extras.append(f"{len(entry['attachments'])} attachment(s)")
    if entry.get("details"):
        extras.append("details")
    extra = f" ({', '.join(extras)})" if extras else ""
    return f"#{entry.get('seq')} {entry.get('from')} -> {to} [{entry.get('status')}]{extra} {text}"


def print_record(record: dict, as_json: bool) -> None:
    """What send/join/leave print: the new seq, without echoing the text back."""
    if as_json:
        print(json.dumps(record, indent=2))
        return
    to = record.get("to")
    to = ",".join(to) if isinstance(to, list) else to
    print(f"seq={record.get('seq')} {record.get('from')} -> {to} [{record.get('status')}]")


def cmd_read(args: argparse.Namespace) -> int:
    state = read_state()
    if args.json:
        print(json.dumps(state, indent=2))
        return 0
    print(f"session={state.get('session')} seq={state.get('seq')} updated={state.get('updated_at')}")
    for pid, agent in (state.get("agents") or {}).items():
        if not isinstance(agent, dict):
            continue
        cli = f" {agent['cli']}" if agent.get("cli") else ""
        working = agent.get("working") if isinstance(agent.get("working"), dict) else {}
        doing = f" working: {working.get('what')}" if working.get("what") else ""
        print(f"  {pid} \"{agent.get('name')}\" {agent.get('status')}{cli}{doing}")
    print(f"latest: {brief_line(state)}")
    return 0


def cmd_agents(_args: argparse.Namespace) -> int:
    state = read_state()
    agents = state.get("agents", {})
    print(json.dumps(agents, indent=2))
    return 0


def cmd_path(args: argparse.Namespace) -> int:
    """Print the bridge directory (or a subdirectory inside it, created on demand)."""
    if not args.mkdir:
        print(BASE_DIR)
        return 0
    base = os.path.realpath(BASE_DIR)
    target = os.path.realpath(os.path.join(base, args.mkdir))
    if target != base and not target.startswith(base + os.sep):
        print("--mkdir must stay inside the bridge directory", file=sys.stderr)
        return 2
    os.makedirs(target, exist_ok=True)
    print(target)
    return 0


def _clean_targets(args: argparse.Namespace) -> list[str]:
    """Folders `clean` may empty: artifact, screenshot and tmp folders only."""
    targets: list[str] = []
    if args.role:
        roles = sorted(
            d for d in os.listdir(os.path.join(BASE_DIR, "artifacts"))
            if os.path.isdir(os.path.join(BASE_DIR, "artifacts", d))
        ) if args.role == "all" and os.path.isdir(os.path.join(BASE_DIR, "artifacts")) else (
            [] if args.role == "all" else [validate_role(args.role, allow_user=False)]
        )
        for role in roles:
            folder = os.path.join("artifacts", role)
            if args.task:
                folder = os.path.join(folder, args.task)
            targets.append(folder)
    elif args.task:
        raise ValueError("--task needs --role")
    if args.screenshots:
        targets.append("screenshots")
    if args.tmp:
        targets.append("tmp")
    if not targets:
        raise ValueError("choose what to clean: --role <role|all> [--task <name>], --screenshots, --tmp")
    base = os.path.realpath(BASE_DIR)
    safe: list[str] = []
    for rel in targets:
        path = os.path.realpath(os.path.join(base, rel))
        allowed_roots = [os.path.join(base, d) for d in ("artifacts", "screenshots", "tmp")]
        if not any(path == root or path.startswith(root + os.sep) for root in allowed_roots):
            raise ValueError(f"{rel!r} is outside artifacts/, screenshots/ and tmp/")
        if path == os.path.join(base, "artifacts"):
            raise ValueError("pick a role folder; use --role all to clean every role folder")
        safe.append(path)
    return safe


def cmd_clean(args: argparse.Namespace) -> int:
    """Empty finished-story artifact folders (BC-044). Never touches the chat.

    state.json, log.jsonl, attachments/ and settings are never removed. Without
    --yes this only lists what would be deleted.
    """
    try:
        targets = _clean_targets(args)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    files: list[tuple[str, int]] = []
    for folder in targets:
        if not os.path.isdir(folder):
            continue
        for root, _dirs, names in os.walk(folder):
            for name in names:
                path = os.path.join(root, name)
                try:
                    files.append((path, os.path.getsize(path)))
                except OSError:
                    files.append((path, 0))
    total = sum(size for _p, size in files)
    for path, size in files:
        print(f"{'removed' if args.yes else 'would remove'} {os.path.relpath(path, BASE_DIR)} ({size} bytes)")
    if args.yes:
        for folder in targets:
            if not os.path.isdir(folder):
                continue
            for entry in os.listdir(folder):
                path = os.path.join(folder, entry)
                if os.path.isdir(path) and not os.path.islink(path):
                    shutil.rmtree(path)
                else:
                    os.remove(path)
    verb = "Removed" if args.yes else "Would remove"
    print(f"{verb} {len(files)} files ({total} bytes) from {len(targets)} folders.", file=sys.stderr)
    if not args.yes and files:
        print("Dry run. Re-run with --yes to delete. log.jsonl and state.json are never touched.", file=sys.stderr)
    return 0


# --- BC-050: swap heads (spawn a fresh agent in a new terminal) -------------

TERMINAL_APPS = ("terminal", "iterm")
# Where `spawn` opens agent terminals: auto, electron (desktop app), iterm, terminal.
SPAWN_TERMINAL_CHOICES = ("auto", "electron") + TERMINAL_APPS
# The chat's Terminals setting: auto = desktop app if running, else iTerm/Terminal.
TERMINAL_TARGETS = ("auto", "electron", "iterm")
AGENT_CLIS = ("claude", "cursor")  # BC-059: Claude Code or the Cursor CLI agent
# BC-063: `--cli auto` picks by kind: testers run in Cursor, developers in
# Claude Code, and every other kind goes to whichever CLI runs fewer agents in
# this chat right now (ties go to Claude).
CLI_BY_KIND = {"tester": "cursor", "dev": "claude"}


def running_agents_by_cli(state: dict | None = None) -> dict:
    agents = (state or read_state()).get("agents", {})
    counts = {cli: 0 for cli in AGENT_CLIS}
    for entry in agents.values():
        if isinstance(entry, dict) and entry.get("cli") in counts and entry.get("status") in ("listening", "active", "idle"):
            counts[entry["cli"]] += 1
    return counts


def choose_cli(kind: str) -> tuple[str, str]:
    """Pick claude or cursor for a new agent. Returns (cli, reason)."""
    has_cursor = bool(cursor_agent_binary())
    has_claude = bool(shutil.which("claude"))
    preferred = CLI_BY_KIND.get(kind)
    if preferred == "cursor" and has_cursor:
        return "cursor", "testers run in the Cursor CLI"
    if preferred == "claude" and has_claude:
        return "claude", "developers run in Claude Code"
    if not has_cursor:
        return "claude", "the Cursor CLI is not installed"
    if not has_claude:
        return "cursor", "Claude Code is not installed"
    counts = running_agents_by_cli()
    cli = "cursor" if counts["cursor"] < counts["claude"] else "claude"
    return cli, f"balanced: {counts['claude']} Claude and {counts['cursor']} Cursor agents running"
ITERM_WINDOW_MODES = ("chat", "new")
# BC-054: the iTerm window that holds this chat's agents, one tab per agent.
ITERM_WINDOW_FILE = os.path.join(BASE_DIR, ".iterm_window")
# BC-055: participant id -> iTerm session unique id, for agents started by spawn.
ITERM_SESSIONS_FILE = os.path.join(BASE_DIR, ".iterm_sessions.json")
# Chat's terminal target setting (auto / electron / iterm), written by the chat page.
TERMINAL_TARGET_FILE = os.path.join(BASE_DIR, ".terminal.json")
# Desktop app terminal host (background daemon): {"port", "token", "pid"}.
TERMINAL_HOST_FILE = os.path.join(os.path.expanduser("~/.bmad-comms"), "terminal_host.json")
# participant id -> {"terminal": desktop app terminal id, "cli": claude|cursor}.
ELECTRON_TERMINALS_FILE = os.path.join(BASE_DIR, ".electron_terminals.json")
# Desktop app terminal ids that belong to this chat (spawned agents and '+' shells).
CHAT_TERMINALS_FILE = os.path.join(BASE_DIR, ".chat_terminals.json")


def default_terminal() -> str:
    return "iterm" if os.path.isdir("/Applications/iTerm.app") else "terminal"


def current_iterm_session() -> str:
    """The unique id of the iTerm session this process runs in, or ''."""
    value = os.environ.get("ITERM_SESSION_ID", "").strip()
    return value.split(":", 1)[1] if ":" in value else value


def read_terminal_target() -> str:
    try:
        with open(TERMINAL_TARGET_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, json.JSONDecodeError):
        return "auto"
    target = data.get("target") if isinstance(data, dict) else None
    return target if target in TERMINAL_TARGETS else "auto"


def write_terminal_target(target: str) -> str:
    if target not in TERMINAL_TARGETS:
        raise ValueError(f"terminal target must be one of {', '.join(TERMINAL_TARGETS)}")
    tmp = f"{TERMINAL_TARGET_FILE}.tmp.{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump({"target": target}, fh)
        fh.write("\n")
    os.replace(tmp, TERMINAL_TARGET_FILE)
    return target


def electron_host() -> dict | None:
    try:
        with open(TERMINAL_HOST_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, json.JSONDecodeError):
        return None
    if not isinstance(data, dict):
        return None
    port, token = data.get("port"), data.get("token")
    if not isinstance(port, int) or not port or not isinstance(token, str) or not token:
        return None
    return {"port": port, "token": token}


def electron_request(method: str, path: str, payload: dict | None = None, timeout: float = 5.0) -> dict | None:
    """Call the desktop app's terminal host. Returns the JSON reply or None."""
    info = electron_host()
    if not info:
        return None
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"X-Bmad-Token": info["token"]}
    if body is not None:
        headers["Content-Type"] = "application/json"
    req = Request(f"http://127.0.0.1:{info['port']}{path}", data=body, headers=headers, method=method)
    try:
        with urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (OSError, HTTPError, URLError, ValueError):
        return None


def electron_available() -> bool:
    return bool((electron_request("GET", "/health", timeout=0.6) or {}).get("ok"))


def terminal_target_status() -> dict:
    return {"target": read_terminal_target(), "electron": electron_available()}


def create_desktop_shell() -> dict:
    """Open a plain login shell terminal in the desktop app's Terminal tab."""
    if not electron_available():
        raise ValueError("the BMAD Comms desktop app is not running; open the app to start a terminal")
    workspace = bridge_workspace() or os.getcwd()
    if not os.path.isdir(workspace):
        workspace = os.path.expanduser("~")
    folder = spawn_dir()
    os.makedirs(folder, exist_ok=True)
    os.chmod(folder, 0o700)
    script_path = os.path.join(folder, "shell.sh")
    fd = os.open(script_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o700)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write("#!/bin/bash\nexec \"${SHELL:-/bin/zsh}\" -il\n")
    shell_name = os.path.basename(os.environ.get("SHELL") or "/bin/zsh")
    folder_name = os.path.basename(workspace.rstrip(os.sep)) or workspace
    title = f"{shell_name} {folder_name}"
    meta = electron_request("POST", "/spawn", {
        "script_path": script_path,
        "cwd": workspace,
        "title": title,
        "participant": "",
        "kind": "shell",
        "cli": "",
    }, timeout=10.0)
    if not isinstance(meta, dict) or not isinstance(meta.get("id"), str):
        raise ValueError("the BMAD Comms desktop app did not accept the terminal; is it still running?")
    remember_chat_terminal(meta["id"])
    return {"id": meta["id"], "title": meta.get("title") or title}


def resolve_terminal(requested: str | None, explicit: bool = False) -> str:
    """Resolve where spawn opens its terminal: electron, iterm or terminal."""
    req = requested or "auto"
    if req == "auto":
        pref = read_terminal_target()
        req = pref if pref in ("electron", "iterm") else "auto"
    if req == "auto":
        return "electron" if electron_available() else default_terminal()
    if req == "electron":
        if electron_available():
            return "electron"
        if explicit:
            raise ValueError(
                "the BMAD Comms desktop app is not running (its terminal host is not reachable); "
                "open the app, or use --terminal iterm/terminal"
            )
        return default_terminal()
    if req == "iterm":
        return "iterm" if os.path.isdir("/Applications/iTerm.app") else "terminal"
    if req == "terminal":
        return "terminal"
    raise ValueError(f"--terminal must be one of {', '.join(SPAWN_TERMINAL_CHOICES)}")


def current_agent_cli() -> str | None:
    """Which agent CLI started this process: claude, cursor, or None."""
    if os.environ.get("CLAUDECODE") == "1":
        return "claude"
    if os.environ.get("CURSOR_AGENT") == "1":
        return "cursor"
    return None


def cursor_agent_binary() -> str | None:
    return shutil.which("agent") or shutil.which("cursor-agent")


def read_iterm_window() -> int:
    try:
        with open(ITERM_WINDOW_FILE, encoding="utf-8") as fh:
            return int(fh.read().strip())
    except (OSError, ValueError):
        return 0


def _applescript_string(text: str) -> str:
    return '"' + text.replace("\\", "\\\\").replace('"', '\\"') + '"'


SKILL_DIR = os.path.expanduser("~/.agents/skills/bmad-comms")
MCP_SUBST = "__BMAD_MCP_CONFIG__"
SPAWN_EFFORTS = ("low", "medium", "high", "xhigh", "max")

ROLE_MCP_ALLOW = {
    "tester": ("chrome", "browser"),
    "orchestrator": ("github",),
    "dev": ("github",),
    "sys-admin": ("github", "netlify", "firebase", "cloudflare"),
}


def skill_reference(name: str) -> str:
    return os.path.join(SKILL_DIR, "references", name)


def bmad_persona_skill_installed(workspace: str, kind: str) -> bool:
    skill = f"bmad-agent-{kind}"
    candidates = (
        os.path.join(workspace, ".agents", "skills", skill, "SKILL.md"),
        os.path.join(workspace, ".claude", "skills", skill, "SKILL.md"),
        os.path.expanduser(f"~/.agents/skills/{skill}/SKILL.md"),
        os.path.expanduser(f"~/.claude/skills/{skill}/SKILL.md"),
    )
    return any(os.path.isfile(path) for path in candidates)


def _read_json_file(path: str) -> dict:
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def collect_claude_mcp_servers(workspace: str) -> dict:
    """MCP server configs from the owner's Claude files. Values can hold secrets."""
    servers: dict = {}
    data = _read_json_file(os.path.expanduser("~/.claude.json"))
    user = data.get("mcpServers")
    if isinstance(user, dict):
        servers.update(user)
    workspace = os.path.realpath(workspace)
    for project, info in (data.get("projects") or {}).items():
        if not isinstance(info, dict):
            continue
        real = os.path.realpath(os.path.expanduser(str(project)))
        if real != workspace and not workspace.startswith(real + os.sep):
            continue
        extra = info.get("mcpServers")
        if isinstance(extra, dict):
            servers.update(extra)
    return servers


def slim_claude_mcp_servers(kind: str, workspace: str) -> dict | None:
    """Allowed MCP servers for a Claude spawn, or None to leave the default set."""
    allow = ROLE_MCP_ALLOW.get(kind)
    if not allow:
        return None
    kept = {
        name: cfg
        for name, cfg in collect_claude_mcp_servers(workspace).items()
        if any(token in name.lower() for token in allow)
    }
    if kind == "tester" and not kept:
        return None
    return kept


def spawn_dir() -> str:
    return os.path.join(BASE_DIR, ".spawn")


def spawn_script_path(participant: str) -> str:
    return os.path.join(spawn_dir(), f"{participant}.sh")


def spawn_marker_path(participant: str) -> str:
    return os.path.join(spawn_dir(), f"{participant}.started")


def _iterm_session_script(session_id: str, body: str) -> str:
    return (
        'tell application "iTerm"\n'
        "  repeat with w in windows\n"
        "    repeat with t in tabs of w\n"
        "      repeat with s in sessions of t\n"
        f"        if unique id of s is {_applescript_string(session_id)} then\n"
        f"          {body}\n"
        "        end if\n"
        "      end repeat\n"
        "    end repeat\n"
        "  end repeat\n"
        "end tell"
    )


def wait_for_spawn_start(plan: dict, session_id: str, seconds: float = 10.0) -> None:
    """Wait for the new tab's script to run; press Enter once if it did not (#99)."""
    marker = plan["marker_path"]
    for attempt in range(2):
        deadline = time.time() + seconds
        while time.time() < deadline:
            if os.path.exists(marker):
                return
            time.sleep(0.25)
        if attempt == 0 and session_id and plan.get("terminal") == "iterm":
            subprocess.run(
                ["osascript", "-e", _iterm_session_script(session_id, 'tell s to write text ""')],
                capture_output=True, text=True, timeout=15,
            )
    raise ValueError(
        f"the new tab for {plan['participant']} did not run its start script "
        f"({plan['script_path']}); close that tab and try again. Nothing else was changed."
    )


def cmd_mcp_config(args: argparse.Namespace) -> int:
    """Internal: print the slim MCP config for a Claude spawn (#98).

    The spawn command reads it through a process substitution, so the
    owner's MCP secrets are never written into the bridge folder or the
    command text. Refuses to print to a terminal.
    """
    if sys.stdout.isatty():
        print("mcp-config is internal to spawn; it will not print to a terminal", file=sys.stderr)
        return 2
    try:
        kind = validate_role(args.kind, allow_user=False)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    servers = slim_claude_mcp_servers(kind, os.path.abspath(args.workspace))
    sys.stdout.write(json.dumps({"mcpServers": servers or {}}) + "\n")
    return 0


def remove_stale_spawn_mcp_files() -> int:
    """Delete .spawn-mcp-*.json files that older versions left in the bridge folder."""
    removed = 0
    try:
        names = os.listdir(BASE_DIR)
    except OSError:
        return 0
    for name in names:
        if name.startswith(".spawn-mcp-") and name.endswith(".json"):
            try:
                os.remove(os.path.join(BASE_DIR, name))
                removed += 1
            except OSError:
                pass
    return removed


def claude_spawn_settings(workspace: str) -> str:
    data = json.loads(claude_status_settings(workspace))
    plugins: dict = {}
    for path in (
        os.path.expanduser("~/.claude/settings.json"),
        os.path.join(workspace, ".claude", "settings.json"),
        os.path.join(workspace, ".claude", "settings.local.json"),
    ):
        extra = _read_json_file(path).get("enabledPlugins")
        if isinstance(extra, dict):
            plugins.update(extra)
    plugins["stripe@claude-plugins-official"] = False
    data["enabledPlugins"] = plugins
    return json.dumps(data)


def claude_spawn_command() -> list[str]:
    """Return the command prefix used to start a Claude agent.

    An optional `.claude-bin` file in the bridge directory overrides PATH, so a
    workspace can point spawns at a wrapper (for example `claude-eog --onprem`).
    """
    override = os.path.join(BASE_DIR, ".claude-bin")
    raw = ""
    try:
        with open(override, encoding="utf-8") as f:
            raw = f.read().strip()
    except OSError:
        pass
    if raw:
        parts = shlex.split(raw)
        if parts:
            exe = parts[0]
            resolved = exe if os.path.isabs(exe) else shutil.which(exe)
            if resolved and os.access(resolved, os.X_OK):
                return [resolved] + parts[1:]
            raise ValueError(f"{override} points to a missing or non-executable binary: {exe}")
    binary = shutil.which("claude")
    if not binary:
        raise ValueError("the claude CLI is not on PATH")
    return [binary]


def build_spawn(
    kind: str,
    participant: str,
    name: str,
    workspace: str,
    terminal: str = "terminal",
    permission_mode: str | None = None,
    handover: str | None = None,
    iterm_window: str = "chat",
    cli: str = "claude",
    caller_session: str | None = None,
    effort: str | None = None,
) -> dict:
    """Build the shell command and AppleScript that start a new agent.

    `cli` is claude (Claude Code) or cursor (the Cursor CLI `agent`, BC-059).
    The new session's first prompt runs bmad-comms, so it joins this bridge
    by itself (and reads the handover file when one is given).
    """
    kind = validate_role(kind, allow_user=False)
    participant = validate_role(participant, allow_user=False)
    if terminal not in TERMINAL_APPS + ("electron",):
        raise ValueError(f"--terminal must be one of {', '.join(SPAWN_TERMINAL_CHOICES)}")
    if iterm_window not in ITERM_WINDOW_MODES:
        raise ValueError(f"--iterm-window must be one of {', '.join(ITERM_WINDOW_MODES)}")
    if cli not in AGENT_CLIS:
        raise ValueError(f"--cli must be one of {', '.join(AGENT_CLIS)}")
    if cli == "claude":
        claude_cmd = claude_spawn_command()
    else:
        binary = cursor_agent_binary()
        if not binary:
            raise ValueError("the Cursor CLI (agent or cursor-agent) is not on PATH")
        if permission_mode:
            raise ValueError("--permission-mode is for --cli claude only")
        if effort:
            raise ValueError("--effort is for --cli claude only")
    if effort and effort not in SPAWN_EFFORTS:
        raise ValueError(f"--effort must be one of {', '.join(SPAWN_EFFORTS)}")
    if not os.path.isdir(workspace):
        raise ValueError(f"workspace {workspace!r} is not a directory")
    role_arg = kind if kind in KIND_ROLES else f"--role {kind}"
    skill_args = f"{role_arg} --id {participant} --name \"{name}\" --bridge-dir {BASE_DIR}"
    if participant != kind:
        skill_args += f" --kind {kind}"
    if cli == "claude":
        prompt = f"/bmad-comms {skill_args}"
    else:
        # The Cursor CLI has the skill but not the /bmad-comms command.
        prompt = f"Use the bmad-comms skill to join this chat with these arguments: {skill_args}."
    if kind in KIND_ROLES:
        prompt += f" After joining, read {skill_reference(f'role-{kind}.md')}."
    if kind in BMAD_PERSONA_KINDS:
        if bmad_persona_skill_installed(workspace, kind):
            prompt += f" After joining, load the bmad-agent-{kind} skill and work as that BMAD persona."
        else:
            prompt += " This project has no BMAD persona skill installed; the persona is a name only."
    if handover:
        prompt += (
            f" After joining, read the handover at {handover} and continue that work."
            " It replaces the agent that worked before you."
        )
    mcp_servers = slim_claude_mcp_servers(kind, workspace) if cli == "claude" else None
    if cli == "claude":
        parts = claude_cmd + ["-n", name, "--settings", claude_spawn_settings(workspace)]
        if mcp_servers is not None:
            parts += ["--strict-mcp-config", "--mcp-config", MCP_SUBST]
        if permission_mode:
            parts += ["--permission-mode", permission_mode]
        if effort:
            parts += ["--effort", effort]
        # `--` ends the options: --mcp-config takes several values, so without
        # it Claude reads the prompt as a second config file and exits (#96).
        parts.append("--")
    else:
        parts = [binary]
    parts.append(prompt)
    # The tab or window closes when the agent session ends (BC-055). If the
    # agent fails to start, keep the tab open with its error instead of
    # closing at once, which also made iTerm's `write text` time out (#96).
    command = " ".join(shlex.quote(p) for p in parts)
    mcp_setup = ""
    mcp_cleanup = ""
    if mcp_servers is not None:
        # Build the slim config at tab start in a private temp file. A process
        # substitution is not usable here: wrapper commands such as
        # `claude-eog --onprem` are Node launchers that spawn claude with only
        # stdin/stdout/stderr, dropping the /dev/fd/N descriptor. The file is
        # mode 0600 and removed when the command exits, so no secret is kept
        # in the bridge folder or in the command text (#98).
        config_cmd = (
            f"{shlex.quote(sys.executable or 'python3')} "
            f"{shlex.quote(os.path.join(BASE_DIR, 'bridge.py'))} mcp-config "
            f"--kind {shlex.quote(kind)} --workspace {shlex.quote(workspace)}"
        )
        mcp_setup = (
            'BMAD_MCP_CONFIG="$(mktemp "${TMPDIR:-/tmp}/bmad-mcp.XXXXXX")" || exit 1\n'
            'chmod 600 "$BMAD_MCP_CONFIG"\n'
            "trap 'rm -f \"$BMAD_MCP_CONFIG\"' EXIT\n"
            f"{config_cmd} > \"$BMAD_MCP_CONFIG\" || exit 1\n"
        )
        mcp_cleanup = 'rm -f "$BMAD_MCP_CONFIG"; '
        command = command.replace(shlex.quote(MCP_SUBST), '"$BMAD_MCP_CONFIG"')
    # The tab types only a short line that runs a script file. A long line
    # typed into a fresh login shell was sometimes never run (#99). The script
    # touches a marker first, so spawn can tell that the shell ran it.
    script_path = spawn_script_path(participant)
    marker_path = spawn_marker_path(participant)
    shell = (
        "#!/bin/bash\n"
        f": > {shlex.quote(marker_path)}\n"
        f"cd {shlex.quote(workspace)} || exit 1\n"
        f"{mcp_setup}"
        f"{command} || "
        f"{{ s=$?; {mcp_cleanup}echo; echo \"Agent exited with status $s. Press Enter to close.\"; read -r _; }}\n"
    )
    line = f"bash {shlex.quote(script_path)}; exit"
    window_id = 0
    if terminal == "iterm":
        # BC-054/059: open a tab in the window of the agent that runs spawn
        # (when it runs in iTerm), else in this chat's remembered window; make
        # a window if neither exists (or with --iterm-window new). The script
        # returns the window id, which run_spawn saves for the next agent.
        window_id = read_iterm_window() if iterm_window == "chat" else 0
        caller = (caller_session if caller_session is not None else current_iterm_session())
        caller = caller if iterm_window == "chat" else ""
        script = (
            'tell application "iTerm"\n'
            "  activate\n"
            f"  set targetId to {window_id}\n"
            f"  set callerId to {_applescript_string(caller)}\n"
            "  set targetWindow to missing value\n"
            '  if callerId is not "" then\n'
            "    repeat with w in windows\n"
            "      repeat with t in tabs of w\n"
            "        repeat with s in sessions of t\n"
            "          if unique id of s is callerId then set targetWindow to w\n"
            "        end repeat\n"
            "      end repeat\n"
            "    end repeat\n"
            "  end if\n"
            "  if targetWindow is missing value and targetId is not 0 then\n"
            "    repeat with w in windows\n"
            "      if id of w is targetId then set targetWindow to w\n"
            "    end repeat\n"
            "  end if\n"
            "  if targetWindow is missing value then\n"
            "    set targetWindow to (create window with default profile)\n"
            "    set newSession to current session of targetWindow\n"
            "  else\n"
            "    tell targetWindow to set newTab to (create tab with default profile)\n"
            "    set newSession to current session of newTab\n"
            "  end if\n"
            "  tell newSession\n"
            f"    try\n      set name to {_applescript_string(name)}\n    end try\n"
            f"    write text {_applescript_string(line)}\n"
            "  end tell\n"
            '  return (id of targetWindow as text) & " " & (unique id of newSession)\n'
            "end tell"
        )
    elif terminal == "terminal":
        script = (
            'tell application "Terminal"\n'
            "  activate\n"
            f"  do script {_applescript_string(line)}\n"
            "end tell"
        )
    else:
        script = ""
    return {
        "participant": participant, "kind": kind, "name": name, "terminal": terminal,
        "cli": cli, "iterm_window": iterm_window if terminal == "iterm" else None,
        "reuses_window": bool(window_id), "shell": shell, "line": line,
        "script_path": script_path, "marker_path": marker_path, "applescript": script,
        "workspace": workspace,
        "mcp_config": mcp_servers is not None,
    }


def run_spawn(plan: dict) -> None:
    remove_stale_spawn_mcp_files()
    os.makedirs(spawn_dir(), exist_ok=True)
    os.chmod(spawn_dir(), 0o700)
    try:
        os.remove(plan["marker_path"])
    except OSError:
        pass
    fd = os.open(plan["script_path"], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o700)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(plan["shell"])
    if plan.get("terminal") == "electron":
        meta = electron_request("POST", "/spawn", {
            "script_path": plan["script_path"],
            "cwd": plan["workspace"],
            "title": plan["name"],
            "participant": plan["participant"],
            "kind": plan["kind"],
            "cli": plan.get("cli") or "claude",
        }, timeout=10.0)
        if not meta or not isinstance(meta.get("id"), str):
            raise ValueError(
                "the BMAD Comms desktop app did not accept the terminal; is it still running?"
            )
        try:
            wait_for_spawn_start(plan, "")
        except ValueError:
            electron_request("POST", "/kill", {"id": meta["id"]}, timeout=3.0)
            raise
        remember_electron_terminal(plan["participant"], meta["id"], plan.get("cli") or "claude")
        remember_chat_terminal(meta["id"])
        return
    result = subprocess.run(
        ["osascript", "-e", plan["applescript"]], capture_output=True, text=True, timeout=30
    )
    if result.returncode != 0:
        raise ValueError(f"osascript failed: {(result.stderr or result.stdout).strip()}")
    if plan.get("terminal") != "iterm":
        wait_for_spawn_start(plan, "")
        return
    window_id, _, session_id = (result.stdout or "").strip().partition(" ")
    if plan.get("iterm_window") == "chat" and window_id.isdigit():
        with open(ITERM_WINDOW_FILE, "w", encoding="utf-8") as fh:
            fh.write(window_id + "\n")
    wait_for_spawn_start(plan, session_id)
    if session_id:
        remember_iterm_session(plan["participant"], session_id, plan.get("cli") or "claude")


def read_iterm_sessions() -> dict:
    """participant id -> {"session": iTerm unique id, "cli": claude|cursor}."""
    try:
        with open(ITERM_SESSIONS_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, json.JSONDecodeError):
        return {}
    out = {}
    for k, v in (data.items() if isinstance(data, dict) else []):
        if isinstance(v, str):  # BC-055 format: spawned Claude sessions only
            v = {"session": v, "cli": "claude"}
        if isinstance(k, str) and isinstance(v, dict) and isinstance(v.get("session"), str):
            out[k] = {"session": v["session"], "cli": v.get("cli") if v.get("cli") in AGENT_CLIS else "claude"}
    return out


def remember_iterm_session(participant: str, session_id: str, cli: str) -> None:
    try:
        sessions = read_iterm_sessions()
        # One tab holds one agent: drop any other participant mapped to it.
        sessions = {k: v for k, v in sessions.items() if v["session"] != session_id}
        sessions[participant] = {"session": session_id, "cli": cli}
        _write_iterm_sessions(sessions)
    except OSError:
        pass


def _write_iterm_sessions(sessions: dict) -> None:
    tmp = f"{ITERM_SESSIONS_FILE}.tmp.{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(sessions, fh, indent=2)
        fh.write("\n")
    os.replace(tmp, ITERM_SESSIONS_FILE)


def read_electron_terminals() -> dict:
    """participant id -> {"terminal": desktop app terminal id, "cli": claude|cursor}."""
    try:
        with open(ELECTRON_TERMINALS_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, json.JSONDecodeError):
        return {}
    out = {}
    for k, v in (data.items() if isinstance(data, dict) else []):
        if isinstance(k, str) and isinstance(v, dict) and isinstance(v.get("terminal"), str):
            out[k] = {"terminal": v["terminal"], "cli": v.get("cli") if v.get("cli") in AGENT_CLIS else "claude"}
    return out


def read_chat_terminals() -> list[str]:
    """Desktop app terminal ids that belong to this chat. A chat that predates
    the file is seeded with its already recorded agent terminals."""
    try:
        with open(CHAT_TERMINALS_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
        if isinstance(data, list):
            return [t for t in dict.fromkeys(data) if isinstance(t, str) and t]
    except (OSError, json.JSONDecodeError):
        pass
    seeded = [v["terminal"] for v in read_electron_terminals().values()]
    seeded = list(dict.fromkeys(seeded))
    if seeded:
        try:
            _write_chat_terminals(seeded)
        except OSError:
            pass
    return seeded


def _write_chat_terminals(ids: list[str]) -> None:
    tmp = f"{CHAT_TERMINALS_FILE}.tmp.{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(ids[-200:], fh)
        fh.write("\n")
    os.replace(tmp, CHAT_TERMINALS_FILE)


def remember_chat_terminal(terminal_id: str) -> None:
    if not isinstance(terminal_id, str) or not terminal_id:
        return
    try:
        ids = [t for t in read_chat_terminals() if t != terminal_id]
        ids.append(terminal_id)
        _write_chat_terminals(ids)
    except OSError:
        pass


def remember_electron_terminal(participant: str, terminal_id: str, cli: str) -> None:
    try:
        entries = read_electron_terminals()
        entries = {k: v for k, v in entries.items() if v["terminal"] != terminal_id}
        entries[participant] = {"terminal": terminal_id, "cli": cli}
        _write_electron_terminals(entries)
    except OSError:
        pass


def _write_electron_terminals(entries: dict) -> None:
    tmp = f"{ELECTRON_TERMINALS_FILE}.tmp.{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(entries, fh, indent=2)
        fh.write("\n")
    os.replace(tmp, ELECTRON_TERMINALS_FILE)


def _take_electron_terminal(participant: str) -> dict | None:
    entries = read_electron_terminals()
    entry = entries.pop(participant, None)
    if entry:
        _write_electron_terminals(entries)
    return entry


def close_agent_tabs(participants, delay: int = 15) -> list[str]:
    """Close the terminals of agents that were kicked, cleared or replaced.

    BC-055 closed only tabs that `spawn` opened; BC-060 also closes tabs of
    agents the owner started by hand, because `join` records the iTerm session
    of any Claude Code or Cursor CLI agent. Only participants explicitly passed
    by kick/clear/swap are touched, and only their recorded session/terminal id
    is used; no arbitrary terminal is ever addressed. A detached worker
    (`bridge.py close-tabs`) waits `delay` seconds so the agent can `leave`,
    presses Esc (which stops a running turn and declines, never approves, an
    open prompt), quits the agent (`/exit` for Claude, Ctrl+D twice for
    Cursor), and when only the shell is left in the tab types `exit`, which
    closes it. Desktop app terminals (spawned by `spawn`) are simply closed
    through the app's terminal host. Never raises.
    """
    try:
        sessions = read_iterm_sessions()
        electrons = read_electron_terminals()
        targets = {}
        for p in participants:
            if p in sessions:
                targets[p] = sessions[p]
            elif p in electrons:
                targets[p] = {"electron": electrons[p]["terminal"], "cli": electrons[p]["cli"]}
        if not targets:
            return []
        for pid in participants:
            sessions.pop(pid, None)
            electrons.pop(pid, None)
        _write_iterm_sessions(sessions)
        _write_electron_terminals(electrons)
        return close_tabs_for(targets, delay)
    except (OSError, ValueError):
        return []


def close_tabs_for(targets: dict, delay: int = 15) -> list[str]:
    """Start the detached close-tabs worker for {participant: {session, cli}}."""
    try:
        subprocess.Popen(
            [sys.executable, os.path.abspath(__file__), "close-tabs",
             "--delay", str(int(delay)), "--targets", json.dumps(targets)],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            start_new_session=True,
        )
        return list(targets)
    except (OSError, ValueError):
        return []


SHELL_NAMES = {"zsh", "bash", "sh", "fish", "login", "tcsh", "csh", "ksh", "dash"}


def _iterm(script: str, timeout: int = 20) -> str:
    try:
        r = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=timeout)
    except (OSError, subprocess.SubprocessError):
        return ""
    return (r.stdout or "").strip() if r.returncode == 0 else ""


def _session_block(session_id: str, body: str) -> str:
    return (
        'tell application "iTerm"\n'
        "  repeat with w in windows\n"
        "    repeat with t in tabs of w\n"
        "      repeat with s in sessions of t\n"
        f"        if unique id of s is {_applescript_string(session_id)} then\n"
        f"          {body}\n"
        "        end if\n"
        "      end repeat\n"
        "    end repeat\n"
        "  end repeat\n"
        '  return ""\n'
        "end tell"
    )


def _tty_programs(tty: str) -> list[str]:
    try:
        out = subprocess.run(["ps", "-o", "comm=", "-t", os.path.basename(tty)],
                             capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.SubprocessError):
        return ["?"]
    return [os.path.basename(line.strip()).lstrip("-") for line in out.splitlines() if line.strip()]


def close_tab_now(session_id: str, cli: str, wait_for_quit: int = 120) -> str:
    """Quit the agent in one iTerm session and close the tab. Returns what happened."""
    tty = _iterm(_session_block(session_id, "return tty of s"))
    if not tty:
        return "tab already closed"
    quit_keys = (
        'tell s to write text "/exit"' if cli == "claude" else
        "tell s to write text (character id 4) newline NO\n          delay 0.5\n"
        "          tell s to write text (character id 4) newline NO"
    )
    _iterm(_session_block(
        session_id,
        "tell s to write text (character id 27) newline NO\n          delay 1\n          " + quit_keys,
    ))
    deadline = time.time() + wait_for_quit
    while time.time() < deadline:
        time.sleep(2)
        if not _iterm(_session_block(session_id, "return tty of s")):
            return "closed"
        programs = _tty_programs(tty)
        if programs and all(p in SHELL_NAMES for p in programs):
            # Only the shell is left (the agent was started by hand): close it.
            _iterm(_session_block(session_id, 'tell s to write text "exit"'))
            return "closed (shell exited)"
    return "agent still running; tab left open"


def cmd_close_tabs(args: argparse.Namespace) -> int:
    try:
        targets = json.loads(args.targets)
    except json.JSONDecodeError:
        return 2
    time.sleep(max(0, args.delay))
    for pid, info in (targets.items() if isinstance(targets, dict) else []):
        if isinstance(info, dict) and isinstance(info.get("electron"), str):
            reply = electron_request("POST", "/kill", {"id": info["electron"]}, timeout=5.0)
            ok = bool(reply and reply.get("ok"))
            print(f"{pid}: {'electron terminal closed' if ok else 'electron terminal already closed or app not running'}", flush=True)
        elif isinstance(info, dict) and isinstance(info.get("session"), str):
            print(f"{pid}: {close_tab_now(info['session'], info.get('cli') or 'claude')}", flush=True)
    return 0


def _take_iterm_session(participant: str) -> dict | None:
    sessions = read_iterm_sessions()
    entry = sessions.pop(participant, None)
    if entry:
        _write_iterm_sessions(sessions)
    return entry


def _spawn_args(args: argparse.Namespace, participant: str, kind: str, handover: str | None) -> dict:
    workspace = os.path.abspath(os.path.expanduser(args.workspace or os.getcwd()))
    requested = getattr(args, "terminal", None) or "auto"
    terminal = resolve_terminal(requested, explicit=(requested == "electron"))
    return build_spawn(
        kind,
        participant,
        args.name or DEFAULT_NAMES.get(kind) or participant,
        workspace,
        terminal=terminal,
        permission_mode=args.permission_mode,
        effort=getattr(args, "effort", None),
        handover=handover,
        iterm_window=args.iterm_window,
        cli=args.cli if args.cli != "auto" else choose_cli(kind)[0],
    )


def cmd_spawn(args: argparse.Namespace) -> int:
    """Open a new terminal running a fresh Claude agent that joins this chat."""
    try:
        if not may_direct_agents(args.sender):
            raise ValueError("only the user or an agent that is in this chat can spawn agents")
        kind = canonical_kind(args.kind) if args.kind else participant_kind(args.participant)
        if args.cli == "auto":
            args.cli, args.cli_reason = choose_cli(kind)
        plan = _spawn_args(args, args.participant, kind, args.handover)
        if args.dry_run:
            print(json.dumps({"dry_run": True, **plan}, indent=2))
            return 0
        run_spawn(plan)
        record_message(
            args.sender, "all", "update",
            f"Started {plan['name']} as {plan['participant']} in a new terminal"
            f"{' with the Cursor CLI' if args.cli == 'cursor' else ''}. It will join shortly.",
            details={"spawned": plan["participant"], "kind": kind, "terminal": plan["terminal"],
                     "cli": args.cli, "cli_reason": getattr(args, "cli_reason", None),
                     "handover": args.handover},
        )
    except (ValueError, subprocess.SubprocessError) as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(json.dumps({"spawned": plan["participant"], "script": plan["script_path"]}, indent=2))
    return 0


def cmd_swap(args: argparse.Namespace) -> int:
    """Replace a participant with a fresh agent (BC-050: swap heads).

    Steps: keep the handover, clear (or with --keep-messages only kick) the old
    participant, optionally empty its artifact folder, then spawn the new agent
    in a new terminal with the handover path in its first prompt. Swapping
    yourself (old == --from) spawns the successor only; then run `leave`.
    """
    try:
        if args.sender not in KICK_SENDERS:
            raise ValueError("only orchestrator, sys-admin, or user can swap agents")
        old = validate_role(args.old, allow_user=False)
        agents = read_state().get("agents", {})
        if old not in agents:
            raise ValueError(f"{old!r} is not a participant")
        entry = agents[old] if isinstance(agents[old], dict) else {}
        kind = canonical_kind(args.kind or entry.get("kind") or participant_kind(old))
        new_id = validate_role(args.new_id or old, allow_user=False)
        if args.cli == "auto":
            args.cli, args.cli_reason = choose_cli(kind)
        self_swap = old == args.sender
        base = os.path.realpath(BASE_DIR)
        own_handover = os.path.realpath(os.path.join(base, "artifacts", old, "HANDOVER.md"))
        # Passing the old agent's own handover file by hand must not skip the
        # wait: it may still be the copy from when that agent started (#100).
        names_own = bool(args.handover) and (
            os.path.realpath(os.path.join(base, args.handover)) == own_handover)
        if not self_swap and (not args.handover or names_own):
            if not args.now and not args.dry_run:
                waiting = handover_gate(args.sender, old, agents, "swap")
                if waiting:
                    print(json.dumps(waiting, indent=2))
                    return 0
            if not args.handover and handover_state(old, agents)[0] and os.path.isfile(own_handover):
                args.handover = os.path.join("artifacts", old, "HANDOVER.md")
        handover_text = None
        if args.handover:
            src = os.path.realpath(os.path.join(base, args.handover))
            if not src.startswith(base + os.sep) or not os.path.isfile(src):
                raise ValueError("--handover must be a file inside the bridge directory")
            with open(src, encoding="utf-8") as fh:
                handover_text = fh.read()
        new_handover = (
            os.path.join(base, "artifacts", new_id, "HANDOVER.md") if handover_text is not None else None
        )
        # Same id: clearing would delete the history the successor and the
        # owner still read under that id, so kick only (#97).
        keep_messages = args.keep_messages or new_id == old
        steps = []
        if (args.dry_run and not self_swap and not args.handover and not args.now
                and (entry.get("status") not in GONE_STATUSES)):
            steps.append(f"ask {old} for its handover and stop until it replies (add --now to skip)")
        if new_handover:
            steps.append(f"write {os.path.relpath(new_handover, base)}")
        steps.append(f"spawn {new_id}")
        if not self_swap:
            steps.append(("kick " if keep_messages else "clear ") + old + " (only if the spawn worked)")
            if args.clean:
                keep_note = " (keeps the new HANDOVER.md)" if new_id == old and new_handover else ""
                steps.append(f"clean artifacts/{old}{keep_note}")
        if self_swap:
            steps.append(f"then run: bridge.py leave --as {old}")
        plan = _spawn_args(args, new_id, kind, new_handover)
        if args.dry_run:
            print(json.dumps({"dry_run": True, "steps": steps, **plan}, indent=2))
            return 0
        # BC-061: start the new agent first. If that fails, the old agent
        # stays in the chat and nothing is kicked, cleared or deleted.
        old_tab = None if self_swap else _take_iterm_session(old)
        old_electron = None if self_swap else _take_electron_terminal(old)
        if new_handover:
            os.makedirs(os.path.dirname(new_handover), exist_ok=True)
            with open(new_handover, "w", encoding="utf-8") as fh:
                fh.write(handover_text)
        try:
            run_spawn(plan)
        except (ValueError, subprocess.SubprocessError):
            if old_tab:
                remember_iterm_session(old, old_tab["session"], old_tab["cli"])
            if old_electron:
                remember_electron_terminal(old, old_electron["terminal"], old_electron["cli"])
            raise
        if not self_swap:
            # With the same id, the new tab is now recorded under `old`; keep
            # it out of the kick so only the old agent's tab is closed.
            new_tab = _take_iterm_session(old) if new_id == old else None
            new_electron = _take_electron_terminal(old) if new_id == old else None
            if keep_messages:
                record_message(args.sender, old, "kick",
                               f"Swapping heads: {new_id} takes over from {old}. Stop listening.",
                               details={"swap": True, "new": new_id})
            else:
                clear_participant(args.sender, old)
            forget_agent_session(old)
            if new_tab:
                remember_iterm_session(new_id, new_tab["session"], new_tab["cli"])
            if new_electron:
                remember_electron_terminal(new_id, new_electron["terminal"], new_electron["cli"])
            close_targets = {}
            if old_tab:
                close_targets[old] = old_tab
            if old_electron:
                close_targets[old] = {"electron": old_electron["terminal"], "cli": old_electron["cli"]}
            if close_targets:
                close_tabs_for(close_targets)
            if args.clean:
                folder = os.path.join(base, "artifacts", old)
                if os.path.isdir(folder):
                    if new_id == old and new_handover:
                        # Same id: the folder holds the handover the new agent
                        # is about to read. Empty everything else (#97).
                        for name in os.listdir(folder):
                            path = os.path.join(folder, name)
                            if os.path.realpath(path) == os.path.realpath(new_handover):
                                continue
                            if os.path.isdir(path) and not os.path.islink(path):
                                shutil.rmtree(path)
                            else:
                                os.remove(path)
                    else:
                        shutil.rmtree(folder)
        record_message(
            args.sender, "all", "update",
            f"Swapped heads: {plan['name']} ({new_id}) is starting in a new terminal and takes over from {old}.",
            details={"swap": True, "old": old, "new": new_id, "kind": kind, "terminal": plan["terminal"], "steps": steps,
                     "handover": os.path.relpath(new_handover, base) if new_handover else None},
        )
    except (ValueError, subprocess.SubprocessError) as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(json.dumps({"swapped": old, "new": new_id, "steps": steps}, indent=2))
    return 0


def write_auto_handover(target: str, sender: str, reason: str, limit: int = 8) -> str | None:
    """Write artifacts/<target>/HANDOVER.md from the chat log when the agent
    left no handover there (BC-060). Returns its path relative to the bridge
    dir, or None when one already existed."""
    folder = os.path.join(BASE_DIR, "artifacts", target)
    path = os.path.join(folder, "HANDOVER.md")
    if handover_state(target, read_state().get("agents", {}))[0]:
        return None
    entries = read_log()
    sent = [e for e in entries if e.get("from") == target and e.get("status") not in ("join", "leave", "idle")]
    received = [e for e in entries if target in recipient_list(e.get("to")) and e.get("from") != target
                and e.get("status") not in KICK_STATUSES]

    def fmt(e: dict) -> str:
        text = str(e.get("message") or "").strip()
        if len(text) > 1500:
            text = text[:1500] + " ..."
        return f"- #{e.get('seq')} {e.get('from')} -> {e.get('to')} ({e.get('status')}): {text}"

    lines = [
        f"# Handover for {target} (written by the bridge at kick)",
        "",
        f"{target} was kicked by {sender} at {now_iso()}." + (f" Reason: {reason}" if reason else ""),
        "It left no handover of its own, so this one is built from the chat log.",
        "Read the messages below, then check the chat log and git status before you continue its work.",
        "",
        f"## Last messages it sent ({min(limit, len(sent))} of {len(sent)})",
        *(fmt(e) for e in sent[-limit:]),
        "",
        f"## Last messages sent to it ({min(limit, len(received))} of {len(received)})",
        *(fmt(e) for e in received[-limit:]),
        "",
    ]
    os.makedirs(folder, exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        fh.write("\n".join(lines))
    return os.path.relpath(path, BASE_DIR)


HANDOVER_REQUEST = "handover-request"
GONE_STATUSES = ("offline", "kicked")


def _file_time_iso(path: str) -> str:
    stamp = datetime.fromtimestamp(os.path.getmtime(path), timezone.utc)
    return stamp.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def handover_state(target: str, agents: dict) -> tuple[bool, int | None]:
    """(has a handover written since it joined, seq of a pending request) (BC-079)."""
    entry = agents.get(target) if isinstance(agents.get(target), dict) else {}
    joined = str(entry.get("joined_at") or "")
    path = os.path.join(BASE_DIR, "artifacts", target, "HANDOVER.md")
    if os.path.isfile(path) and _file_time_iso(path) >= joined:
        return True, None
    asked = None
    for e in read_log():
        if str(e.get("timestamp") or "") < joined:
            continue
        if e.get("from") == target and e.get("status") == "handover":
            return True, None
        if e.get("status") == HANDOVER_REQUEST and target in recipient_list(e.get("to")):
            asked = e.get("seq")
    return False, asked


def ask_for_handover(sender: str, target: str, why: str) -> dict:
    path = os.path.join(BASE_DIR, "artifacts", target, "HANDOVER.md")
    return record_message(
        sender, target, HANDOVER_REQUEST,
        f"{sender} is about to {why} you. First: write your handover to {path} (what you did, "
        "what is left, where things are), save lasting facts with `bridge.py remember` (standing "
        f"rules with --core), then reply to {sender} with --status handover.",
        details={"handover": os.path.relpath(path, BASE_DIR)},
    )


def handover_gate(sender: str, target: str, agents: dict, why: str) -> dict | None:
    """Ask an agent that is still here for its own handover before it is
    replaced. Returns what to print when the caller must wait, else None."""
    entry = agents.get(target) if isinstance(agents.get(target), dict) else {}
    if entry.get("status") in GONE_STATUSES:
        return None
    ready, asked = handover_state(target, agents)
    if ready:
        return None
    if asked:
        return {"waiting_for_handover": target, "asked_at_seq": asked,
                "next": f"rerun after {target} replies with status handover, or add --now"}
    record = ask_for_handover(sender, target, why)
    return {"asked_for_handover": target, "seq": record["seq"],
            "next": f"rerun after {target} replies with status handover, or add --now"}


def cmd_kick(args: argparse.Namespace) -> int:
    """Kick another agent yourself (BC-060): disconnect it, write a handover
    from the chat log if it left none, and close its iTerm tab. An agent that
    is still here is first asked for its own handover (BC-079)."""
    try:
        target = validate_role(args.participant, allow_user=False)
        if target == args.sender:
            raise ValueError("to leave yourself, write your handover and run: bridge.py leave --as <you>")
        agents = read_state().get("agents", {})
        if target not in agents:
            raise ValueError(f"{target!r} is not a participant (participants: {', '.join(sorted(agents)) or 'none'})")
        if not (args.now or args.no_handover):
            if not may_direct_agents(args.sender):
                raise ValueError("only the user or an agent that is in this chat can kick")
            waiting = handover_gate(args.sender, target, agents, "kick")
            if waiting:
                print(json.dumps(waiting, indent=2))
                return 0
        had_tab = target in read_iterm_sessions() or target in read_electron_terminals()
        handover = None if args.no_handover else write_auto_handover(target, args.sender, args.reason or "")
        existing = os.path.join("artifacts", target, "HANDOVER.md")
        record = record_message(
            args.sender, target, "kick",
            f"Kicked by {args.sender}." + (f" {args.reason}" if args.reason else "") + " Stop listening.",
            details={"kick": True, "handover": handover or (existing if os.path.exists(os.path.join(BASE_DIR, existing)) else None)},
        )
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(json.dumps({"kicked": target, "seq": record["seq"],
                      "handover": record["details"]["handover"],
                      "tab": "closes in about 15 seconds" if had_tab else "no terminal recorded for it"}, indent=2))
    return 0


# BC-084: stop a whole chat and free its memory. Run the target chat's own
# bridge.py, so an agent in chat A stops chat B with
# `python3 <B>/bridge.py stop-chat --from <its id>`; the hub's Stop button
# runs it as the owner.
STOP_CHAT_SENDERS = KICK_SENDERS  # the user, the orchestrator and sys-admin
# IDE and app helpers (Cursor, VS Code) live under /Applications; Python.app in
# /Library/Frameworks is plain python3 and must still count.
APP_MARKERS = ("/Applications/",)
AGENT_COMMANDS = ("claude", "cursor-agent", "cursor")
AGENT_MARKERS = ("cursor-agent", "/.claude/", "claude-code", "@anthropic-ai/")


def _ps_info(pids) -> dict:
    """{pid: {ppid, rss_kb, command}} for the running pids."""
    pids = [str(int(p)) for p in pids if str(p).isdigit()]
    if not pids:
        return {}
    try:
        out = subprocess.run(["ps", "-o", "pid=,ppid=,rss=,command=", "-p", ",".join(pids)],
                             capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.SubprocessError):
        return {}
    info = {}
    for line in out.splitlines():
        parts = line.split(None, 3)
        if len(parts) >= 3 and parts[0].isdigit():
            info[int(parts[0])] = {"ppid": int(parts[1]) if parts[1].isdigit() else 0,
                                   "rss_kb": int(parts[2]) if parts[2].isdigit() else 0,
                                   "command": parts[3] if len(parts) > 3 else ""}
    return info


def _lsof_fields(args: list[str]) -> list[tuple[int, str]]:
    """(pid, name) pairs from `lsof -F pn` output."""
    try:
        out = subprocess.run(["lsof", *args, "-Fpn"], capture_output=True, text=True, timeout=20).stdout
    except (OSError, subprocess.SubprocessError):
        return []
    pairs, pid = [], None
    for line in out.splitlines():
        if line.startswith("p") and line[1:].isdigit():
            pid = int(line[1:])
        elif line.startswith("n") and pid is not None:
            pairs.append((pid, line[1:]))
    return pairs


def _inside(path: str, roots: list[str]) -> bool:
    real = os.path.realpath(path)
    return any(real == root or real.startswith(root + os.sep) for root in roots)


def chat_folders() -> list[str]:
    """This chat's bridge folder and its workspace. A workspace that holds
    other chats (the home folder, /, or a folder around ~/.bmad-comms) is
    left out, so stopping one chat never reaches another."""
    roots = [os.path.realpath(BASE_DIR)]
    workspace = bridge_workspace()
    if workspace:
        real = os.path.realpath(workspace)
        around_chats = any(_inside(p, [real]) for p in (PERSISTENT_ROOT, "/tmp", "/private/tmp"))
        if real not in ("/", os.path.realpath(os.path.expanduser("~"))) and not around_chats:
            roots.append(real)
    return roots


def servers_in_chat(skip: set[int], roots: list[str] | None = None) -> list[dict]:
    """Processes listening on TCP whose working folder is inside this chat's
    folders (or inside `roots`, when given). Other chats' servers, the hub,
    agent CLIs and apps are never included."""
    ports: dict[int, list[int]] = {}
    for pid, name in _lsof_fields(["-nP", "-iTCP", "-sTCP:LISTEN"]):
        port = name.rsplit(":", 1)[-1]
        if port.isdigit() and int(port) not in ports.setdefault(pid, []):
            ports[pid].append(int(port))
    candidates = [pid for pid in ports if pid not in skip]
    if not candidates:
        return []
    cwds = dict(_lsof_fields(["-a", "-p", ",".join(map(str, candidates)), "-d", "cwd"]))
    info = _ps_info(candidates)
    roots = roots if roots is not None else chat_folders()
    found = []
    for pid in candidates:
        cwd, proc = cwds.get(pid), info.get(pid)
        if not cwd or not proc or not _inside(cwd, roots):
            continue
        command = proc["command"]
        program = os.path.basename(command.split(" ", 1)[0])
        if ("bridge.py serve" in command or "hub.py serve" in command
                or any(m in command for m in APP_MARKERS + AGENT_MARKERS)
                or any(program == a or program.startswith(a + "-") for a in AGENT_COMMANDS)):
            continue
        found.append({"pid": pid, "ports": sorted(ports[pid]), "cwd": cwd, "command": command[:200],
                      "rss_mb": round(proc["rss_kb"] / 1024, 1)})
    return found


def stop_process(pid: int, grace: float = 5.0) -> bool:
    """SIGTERM, then SIGKILL after `grace` seconds. True once it is gone."""
    try:
        os.kill(pid, signal.SIGTERM)
    except ProcessLookupError:
        return True
    except OSError:
        return False
    deadline = time.monotonic() + grace
    while time.monotonic() < deadline:
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return True
        except OSError:
            break
        time.sleep(0.1)
    try:
        os.kill(pid, signal.SIGKILL)
    except ProcessLookupError:
        return True
    except OSError:
        return False
    time.sleep(0.2)
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return True
    except OSError:
        pass
    return False


def chat_server_process() -> dict | None:
    """This chat's own server (from .server_pid), if it is running."""
    try:
        with open(os.path.join(BASE_DIR, ".server_pid"), encoding="utf-8") as fh:
            text = fh.read().strip()
    except OSError:
        return None
    if not text.isdigit():
        return None
    proc = _ps_info([text]).get(int(text))
    if not proc or "bridge.py" not in proc["command"] or "serve" not in proc["command"]:
        return None
    if os.path.realpath(BASE_DIR) not in proc["command"] and BASE_DIR not in proc["command"]:
        cwd = dict(_lsof_fields(["-a", "-p", text, "-d", "cwd"])).get(int(text), "")
        if os.path.realpath(cwd or "/") != os.path.realpath(BASE_DIR):
            return None
    return {"pid": int(text), "rss_mb": round(proc["rss_kb"] / 1024, 1)}


def agent_memory(participants) -> dict:
    """Claude agents' process memory in MB, from Claude's session files
    (Cursor agents are not counted)."""
    sessions = _read_json(AGENT_SESSIONS_FILE)
    folder = os.path.join(claude_home(), "sessions")
    pid_of = {}
    try:
        names = os.listdir(folder)
    except OSError:
        names = []
    for name in names:
        if name.endswith(".json") and name[:-5].isdigit():
            sid = _read_json(os.path.join(folder, name)).get("sessionId")
            if isinstance(sid, str):
                pid_of[sid] = int(name[:-5])
    pids = {p: pid_of.get((sessions.get(p) or {}).get("id")) for p in participants
            if (sessions.get(p) or {}).get("cli") == "claude"}
    info = _ps_info([pid for pid in pids.values() if pid])
    return {p: round(info[pid]["rss_kb"] / 1024, 1) for p, pid in pids.items() if pid in info}


def agent_is_live(entry: dict) -> bool:
    """The chat page's card rules: a working note, active in the last 5
    minutes, or listening in the last 45 seconds. Others are not waited for."""
    status = entry.get("status")
    if status in GONE_STATUSES:
        return False
    if isinstance(entry.get("working"), dict):
        return True
    try:
        seen = datetime.fromisoformat(str(entry.get("last_seen") or "").replace("Z", "+00:00"))
        age = (datetime.now(timezone.utc) - seen).total_seconds()
    except ValueError:
        return False
    return (status == "active" and age < 300) or (status == "listening" and age < 45)


def drop_card(participant: str) -> None:
    """Remove a card that sending created for someone not in this chat."""
    with BridgeLock():
        state = read_state()
        entry = state.get("agents", {}).get(participant)
        if isinstance(entry, dict) and not entry.get("workspace"):
            state["agents"].pop(participant, None)
            atomic_write_json(STATE_FILE, state)


def ask_to_stop(sender: str, target: str, via: str | None) -> dict:
    path = os.path.join(BASE_DIR, "artifacts", target, "HANDOVER.md")
    return record_message(
        sender, target, HANDOVER_REQUEST,
        f"{sender} is stopping this chat to free memory. First: stop every server you started "
        f"(dev servers, previews), write your handover to {path} (what you did, what is left, "
        "where things are), save lasting facts with `bridge.py remember` (standing rules with "
        f"--core), then reply to {sender} with --status handover. After that you are kicked.",
        details={"handover": os.path.relpath(path, BASE_DIR), "stop_chat": True},
        via=via,
    )


def stop_sentence(kicked: int, servers: int, chat_server: bool, freed_mb: float) -> str:
    """'kicked 2 agents, stopped the chat server and 1 other server, about 61 MB freed.'"""
    parts = [f"kicked {kicked} agent{'' if kicked == 1 else 's'}" if kicked else "no agents to kick"]
    others = f"{servers} other server{'' if servers == 1 else 's'}" if servers else ""
    if chat_server:
        parts.append("stopped the chat server" + (f" and {others}" if others else ""))
    elif others:
        parts.append(f"stopped {others}")
    if freed_mb >= 1:
        parts.append(f"about {round(freed_mb)} MB freed")
    return ", ".join(parts) + "."


def cmd_stop_chat(args: argparse.Namespace) -> int:
    """Stop this chat and free its memory (BC-084): ask every agent still
    here for its handover, kick them all (their tabs close), stop servers
    still listening in this chat's folders, mark the chat stopped, and stop
    its chat server. History, artifacts, handovers and team memory stay;
    rerunning setup_comms.py for this folder reopens it."""
    sender = args.sender
    via = args.via if sender == "user" else None
    try:
        validate_role(sender, allow_user=True)
        if sender not in STOP_CHAT_SENDERS:
            raise ValueError("only the user, the orchestrator or sys-admin can stop a chat")
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    state = read_state()
    if state.get("stopped_at"):
        print(json.dumps({"already_stopped": state["stopped_at"], "by": state.get("stopped_by")}, indent=2))
        return 0
    # An orchestrator from another chat gets a card here only while it works.
    sender_entry = state.get("agents", {}).get(sender)
    sender_was_here = isinstance(sender_entry, dict) and bool(sender_entry.get("workspace"))
    agents = {pid: a for pid, a in state.get("agents", {}).items()
              if pid not in ("user", sender) and isinstance(a, dict) and a.get("status") != "kicked"}
    here = [pid for pid, a in agents.items() if agent_is_live(a)]
    # (1) handovers
    if not args.now:
        missing = []
        for target in here:
            ready, asked = handover_state(target, read_state().get("agents", {}))
            if ready:
                continue
            if not asked:
                ask_to_stop(sender, target, via)
            missing.append(target)
        deadline = time.monotonic() + max(0, args.wait)
        while missing and time.monotonic() < deadline:
            time.sleep(2)
            live = read_state().get("agents", {})
            missing = [t for t in missing if not handover_state(t, live)[0]]
        if missing and args.wait <= 0:
            if not sender_was_here:
                drop_card(sender)
            print(json.dumps({"waiting_for_handovers": missing,
                              "next": "rerun after they reply with status handover, or add --now "
                                      "(or --wait <seconds>)"}, indent=2))
            return 0
    # (2) kick everyone who is not already kicked
    memory = agent_memory(list(agents))
    kicked, handovers = [], {}
    for target in agents:
        handover = write_auto_handover(target, sender, "chat stopped")
        existing = os.path.join("artifacts", target, "HANDOVER.md")
        try:
            record_message(sender, target, "kick", f"Kicked by {sender}: the chat is stopping. Stop listening.",
                           details={"kick": True, "stop_chat": True, "handover": handover or (
                               existing if os.path.exists(os.path.join(BASE_DIR, existing)) else None)},
                           via=via)
        except ValueError as exc:
            print(f"could not kick {target}: {exc}", file=sys.stderr)
            continue
        kicked.append(target)
        handovers[target] = "written by the bridge" if handover else "its own"
    # (3) servers left running in the chat's folders
    own = chat_server_process()
    skip = {os.getpid(), os.getppid()} | ({own["pid"]} if own else set())
    servers = servers_in_chat(skip)
    stopped, kept = [], []
    for proc in servers:
        if args.keep_servers:
            kept.append(proc)
        elif stop_process(proc["pid"]):
            stopped.append(proc)
        else:
            kept.append({**proc, "error": "could not stop it"})
    # (3b) node_modules of this chat's worktrees (#106)
    worktree_cleanup = clean_worktree_modules(skip)
    # (4) mark the chat stopped
    ts = now_iso()
    with BridgeLock():
        current = read_state()
        current["stopped_at"] = ts
        current["stopped_by"] = sender
        entry = current.get("agents", {}).get(sender)
        if not sender_was_here and isinstance(entry, dict) and not entry.get("workspace"):
            current["agents"].pop(sender, None)
        atomic_write_json(STATE_FILE, current)
    freed = sum(p["rss_mb"] for p in stopped) + sum(memory.values()) + (own["rss_mb"] if own else 0)
    summary = {
        "stopped_at": ts,
        "stopped_by": sender,
        "kicked": kicked,
        "handovers": handovers,
        "agent_memory_mb": memory,
        "servers_stopped": stopped,
        "servers_left_running": kept,
        "worktrees_cleaned": worktree_cleanup,
        "chat_server": own,
        "freed_mb": round(freed, 1),
        "reopen": f"python3 <skill>/scripts/setup_comms.py --bridge-dir {BASE_DIR} --workspace {bridge_workspace() or '<workspace>'} --session {state.get('session') or '<session>'}",
    }
    summary["text"] = stop_sentence(len(kicked), len(stopped), bool(own), freed)
    note = f"Chat stopped by {sender}: {summary['text']} Rerun setup_comms.py for this folder to reopen it."
    record_message("system", "all", "note", note,
                   details={"stopped": True, "stopped_by": sender,
                            "servers_stopped": [{k: p[k] for k in ("pid", "ports", "rss_mb")} for p in stopped],
                            "freed_mb": summary["freed_mb"]}, system=True)
    if sender_was_here:
        summary["you"] = f"you are still in this chat: run bridge.py leave --as {sender}"
    # (5) the chat server itself, last
    if own:
        summary["chat_server"]["stopped"] = stop_process(own["pid"])
    print(json.dumps(summary, indent=2))
    return 0


def cmd_reopen(_args: argparse.Namespace) -> int:
    """Clear the stopped mark (BC-084). setup_comms.py runs this when it
    reopens a stopped chat."""
    with BridgeLock():
        state = read_state()
        if not state.get("stopped_at"):
            print("not stopped")
            return 0
        was = {key: state.pop(key) for key in ("stopped_at", "stopped_by") if key in state}
        atomic_write_json(STATE_FILE, state)
    record_message("system", "all", "note", "Chat reopened.", details={"reopened": True, **was}, system=True)
    print(json.dumps({"reopened": True, **was}))
    return 0


# BC-069: each agent's model and context usage, read by the chat server so
# agents do no extra work. Only token counts and model names are kept.
AGENT_SESSIONS_FILE = os.path.join(BASE_DIR, ".agent_sessions.json")
CONTEXT_DIR = os.path.join(BASE_DIR, ".context")
CONTEXT_INTERVAL = 15.0
SESSION_ID_RE = re.compile(r"^[A-Za-z0-9-]{8,64}$")
_context_cache: dict = {}
_session_changed: dict = {}
# BC-082: a session written in the last minute is mid-turn; a "working" note
# whose session has been quiet for 15 minutes was forgotten, not finished.
SESSION_ACTIVE_SECONDS = 60
WORKING_STALE_SECONDS = 15 * 60


def _read_json(path: str) -> dict:
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def claude_home() -> str:
    return os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~/.claude")


def cursor_home() -> str:
    return os.environ.get("CURSOR_CONFIG_DIR") or os.path.expanduser("~/.cursor")


def current_agent_session() -> dict | None:
    cli = current_agent_cli()
    key = {"claude": "CLAUDE_CODE_SESSION_ID", "cursor": "CURSOR_CONVERSATION_ID"}.get(cli or "")
    sid = os.environ.get(key, "") if key else ""
    return {"cli": cli, "id": sid} if SESSION_ID_RE.match(sid) else None


def _save_agent_session(participant: str, info: dict) -> None:
    try:
        with BridgeLock():
            sessions = _read_json(AGENT_SESSIONS_FILE)
            if sessions.get(participant) == info:
                return
            sessions = {k: v for k, v in sessions.items() if v != info}
            sessions[participant] = info
            atomic_write_json(AGENT_SESSIONS_FILE, sessions)
    except OSError:
        pass


def remember_agent_session(participant: str) -> None:
    info = current_agent_session()
    if info and _read_json(AGENT_SESSIONS_FILE).get(participant) != info:
        _save_agent_session(participant, info)


def forget_agent_session(participant: str) -> None:
    try:
        with BridgeLock():
            sessions = _read_json(AGENT_SESSIONS_FILE)
            if sessions.pop(participant, None) is not None:
                atomic_write_json(AGENT_SESSIONS_FILE, sessions)
    except OSError:
        pass


def _session_on_tty(tty: str, cli: str) -> str:
    try:
        out = subprocess.run(["ps", "-o", "pid=", "-t", os.path.basename(tty)],
                             capture_output=True, text=True, timeout=5).stdout
        pids = [p for p in out.split() if p.isdigit()]
        if cli == "claude":
            for pid in pids:
                sid = _read_json(os.path.join(claude_home(), "sessions", f"{pid}.json")).get("sessionId")
                if isinstance(sid, str) and SESSION_ID_RE.match(sid):
                    return sid
            return ""
        if not pids:
            return ""
        files = subprocess.run(["lsof", "-Fn", "-p", ",".join(pids)],
                               capture_output=True, text=True, timeout=10).stdout
    except (OSError, subprocess.SubprocessError):
        return ""
    match = re.search(r"/chats/[^/]+/([A-Za-z0-9-]{8,64})/store\.db", files)
    return match.group(1) if match else ""


_discovery_tried: dict = {}


def discover_agent_sessions(agents: dict) -> None:
    """Find the CLI session of agents that joined before BC-069, via their iTerm tab."""
    known = _read_json(AGENT_SESSIONS_FILE)
    for pid, tab in read_iterm_sessions().items():
        entry = agents.get(pid)
        if pid in known or not isinstance(entry, dict) or entry.get("status") in ("kicked", "offline"):
            continue
        now = time.monotonic()
        if now - _discovery_tried.get(tab["session"], -1e9) < 120:
            continue
        _discovery_tried[tab["session"]] = now
        tty = _iterm(_session_block(tab["session"], "return tty of s"), timeout=5)
        sid = _session_on_tty(tty, tab["cli"]) if tty else ""
        if sid:
            _save_agent_session(pid, {"cli": tab["cli"], "id": sid})


def _glob_one(root: str, *parts: str) -> str:
    try:
        for name in os.listdir(root):
            path = os.path.join(root, name, *parts)
            if os.path.exists(path):
                return path
    except OSError:
        pass
    return ""


def _proto_fields(buf: bytes):
    i = 0

    def varint() -> int:
        nonlocal i
        value = shift = 0
        while True:
            byte = buf[i]
            i += 1
            value |= (byte & 0x7F) << shift
            if byte < 0x80:
                return value
            shift += 7

    while i < len(buf):
        key = varint()
        field, wire = key >> 3, key & 7
        if wire == 0:
            yield field, varint()
        elif wire == 2:
            size = varint()
            yield field, buf[i:i + size]
            i += size
        elif wire == 1:
            i += 8
        elif wire == 5:
            i += 4
        else:
            return


def _context(model: str, used: int, total: int) -> dict | None:
    if not total or total <= 0 or used is None or used < 0:
        return None
    return {"model": model or "", "used": int(used), "total": int(total),
            "percent": round(min(100.0, used * 100.0 / total), 1)}


def cursor_context(sid: str) -> dict | None:
    """Read token_details (field 5: used 1, max 2) from the Cursor CLI chat store."""
    import sqlite3
    path = _glob_one(os.path.join(cursor_home(), "chats"), sid, "store.db")
    if not path:
        return None
    try:
        db = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=1)
        try:
            meta = json.loads(bytes.fromhex(db.execute("SELECT value FROM meta WHERE key='0'").fetchone()[0]))
            row = db.execute("SELECT data FROM blobs WHERE id=?", (meta.get("latestRootBlobId"),)).fetchone()
        finally:
            db.close()
        if not row:
            return None
        details = next((v for f, v in _proto_fields(bytes(row[0])) if f == 5 and isinstance(v, bytes)), b"")
        nums = {f: v for f, v in _proto_fields(details) if isinstance(v, int)}
    except (sqlite3.Error, ValueError, TypeError, IndexError, KeyError):
        return None
    model = str(meta.get("lastUsedModel") or "")
    configured = _read_json(os.path.join(cursor_home(), "cli-config.json")).get("model")
    if isinstance(configured, dict) and configured.get("modelId") == model and configured.get("displayName"):
        model = str(configured["displayName"])
    elif model == "default":
        model = "Auto"
    return _context(model, nums.get(1, 0), nums.get(2, 0))


_claude_models: dict = {}


def claude_model_info(model: str) -> dict:
    if model not in _claude_models:
        folder = os.path.join(claude_home(), "cache", "model-catalog")
        try:
            names = sorted((n for n in os.listdir(folder) if n.endswith("-cc.json")),
                           key=lambda n: -os.path.getmtime(os.path.join(folder, n)))
        except OSError:
            names = []
        for name in names:
            config = (_read_json(os.path.join(folder, name)).get("catalog") or {}).get("config") or {}
            for item in config.get("models") or []:
                if isinstance(item, dict) and item.get("id") and item["id"] not in _claude_models:
                    _claude_models[item["id"]] = {
                        "name": item.get("name") or item["id"],
                        "total": (item.get("runtime") or {}).get("max_input_tokens") or 0,
                    }
        _claude_models.setdefault(model, {"name": model, "total": 0})
    return _claude_models[model]


def claude_context(sid: str) -> dict | None:
    reported = _read_json(os.path.join(CONTEXT_DIR, f"{sid}.json"))
    path = _glob_one(os.path.join(claude_home(), "projects"), f"{sid}.jsonl")
    used, model = None, ""
    if path:
        try:
            with open(path, "rb") as fh:
                fh.seek(0, os.SEEK_END)
                fh.seek(max(0, fh.tell() - 4 * 1024 * 1024))
                lines = fh.read().splitlines()
        except OSError:
            lines = []
        for raw in reversed(lines):
            if b'"usage"' not in raw and b"compact_boundary" not in raw:
                continue
            try:
                rec = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(rec, dict) or rec.get("isSidechain"):
                continue
            if rec.get("subtype") == "compact_boundary" and used is None:
                post = (rec.get("compactMetadata") or {}).get("postTokens")
                if isinstance(post, int):
                    used = post
                continue
            msg = rec.get("message") if rec.get("type") == "assistant" else None
            usage = msg.get("usage") if isinstance(msg, dict) else None
            if not isinstance(usage, dict) or str(msg.get("model", "")).startswith("<"):
                continue
            model = str(msg.get("model") or "")
            if used is None:
                used = sum(int(usage.get(k) or 0) for k in
                           ("input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"))
            break
    if used is None:
        used = reported.get("used")
    model = model or reported.get("model_id") or ""
    if used is None or not model:
        return None
    info = claude_model_info(model)
    same = reported.get("model_id") == model
    total = (reported.get("total") if same else 0) or info["total"] or (1_000_000 if used > 200_000 else 200_000)
    name = (reported.get("model") if same else "") or info["name"]
    return _context(name, used, total)


def session_changed_at(info: dict) -> float:
    """When the agent's CLI last wrote its session: it writes during a turn, not while idle."""
    if info.get("cli") == "cursor":
        db = _glob_one(os.path.join(cursor_home(), "chats"), info["id"], "store.db")
        paths = [db, db + "-wal"] if db else []
    else:
        paths = [_glob_one(os.path.join(claude_home(), "projects"), f"{info['id']}.jsonl")]
    times = []
    for path in paths:
        try:
            times.append(os.path.getmtime(path))
        except OSError:
            pass
    return max(times, default=0.0)


def refresh_context() -> None:
    agents = read_state().get("agents", {})
    discover_agent_sessions(agents)
    fresh, changed = {}, {}
    for pid, info in _read_json(AGENT_SESSIONS_FILE).items():
        if pid not in agents or not isinstance(info, dict) or not SESSION_ID_RE.match(str(info.get("id", ""))):
            continue
        reader = cursor_context if info.get("cli") == "cursor" else claude_context
        try:
            ctx = reader(info["id"])
            changed[pid] = session_changed_at(info)
        except Exception:  # a CLI format change must never break the chat
            ctx = None
        if ctx:
            fresh[pid] = ctx
    _context_cache.clear()
    _context_cache.update(fresh)
    _session_changed.clear()
    _session_changed.update(changed)
    now = time.time()
    for pid, at in changed.items():
        entry = agents.get(pid)
        if at and now - at > WORKING_STALE_SECONDS and isinstance(entry, dict) and entry.get("working"):
            set_working(pid, None)  # said it was working, but its session has been quiet since
    nudge_full_contexts(fresh, agents)


# BC-079: one reminder per agent when its context passes the limit, so it
# saves what it knows before the CLI compacts it. Reset once it drops again.
CONTEXT_NUDGE_PERCENT = 70
CONTEXT_NUDGE_RESET_PERCENT = 50
CONTEXT_NUDGED_FILE = os.path.join(BASE_DIR, ".context_nudged.json")


def nudge_full_contexts(fresh: dict, agents: dict) -> None:
    nudged = _read_json(CONTEXT_NUDGED_FILE)
    changed = False
    for pid, ctx in fresh.items():
        entry = agents.get(pid) if isinstance(agents.get(pid), dict) else {}
        percent = ctx.get("percent") or 0
        if percent < CONTEXT_NUDGE_RESET_PERCENT and pid in nudged:
            nudged.pop(pid)
            changed = True
        if percent < CONTEXT_NUDGE_PERCENT or pid in nudged or entry.get("status") in GONE_STATUSES:
            continue
        path = os.path.join(BASE_DIR, "artifacts", pid, "HANDOVER.md")
        record_message(
            "system", pid, "context",
            f"Your context is {percent:.0f}% full. Before it fills up, save lasting facts with "
            "`bridge.py remember \"...\"` (standing rules with --core) and write or refresh your "
            f"handover at {path}. Then carry on; no reply needed.",
            details={"percent": percent},
            system=True,
        )
        nudged[pid] = percent
        changed = True
    if changed:
        atomic_write_json(CONTEXT_NUDGED_FILE, nudged)


# BC-077/078, #88: the team's memory lives under ~/.bmad-comms, outside the
# project, so it outlives the chat and never lands in the repository.
# MEMORY.md is short and loaded at join; daily notes are only searched.
WORKSPACE_FILE = os.path.join(BASE_DIR, ".workspace")
MEMORY_FILE_NAME = "MEMORY.md"
MEMORY_LOAD_CHARS = 4000
MEMORY_HEADER = (
    "# Team memory\n\n"
    "Standing rules and decisions for every agent in this workspace's bmad-comms chats. "
    "Agents load this file when they join, so keep it short. Details belong in the daily "
    "notes under `memory/` (`bridge.py remember`, found with `bridge.py recall`). No secrets.\n\n"
)


def bridge_workspace(fallback: str | None = None) -> str:
    try:
        with open(WORKSPACE_FILE, encoding="utf-8") as fh:
            path = fh.read().strip()
        if path:
            return path
    except OSError:
        pass
    if fallback:
        return os.path.abspath(os.path.expanduser(fallback))
    for entry in read_state().get("agents", {}).values():
        if isinstance(entry, dict) and entry.get("workspace"):
            return str(entry["workspace"])
    return ""


def comms_home() -> str:
    return os.path.abspath(os.path.expanduser(
        os.environ.get("BMAD_COMMS_HOME") or os.path.join("~", ".bmad-comms")))


def memory_dir(workspace: str) -> str:
    """One folder per workspace, under ~/.bmad-comms/memory/ (#88)."""
    real = os.path.realpath(workspace)
    digest = hashlib.sha1(real.encode("utf-8")).hexdigest()[:10]
    name = re.sub(r"[^A-Za-z0-9._-]+", "-", os.path.basename(real)).strip("-") or "workspace"
    folder = os.path.join(comms_home(), "memory", f"{name}-{digest}")
    _migrate_legacy_memory(real, folder)
    return folder


def _legacy_memory_dirs(workspace: str) -> list[str]:
    return [
        os.path.join(workspace, "_bmad-output", "comms"),
        os.path.join(workspace, ".bmad-comms"),
    ]


def _migrate_legacy_memory(workspace: str, folder: str) -> None:
    """Move memory that older versions wrote into the project (#88)."""
    if os.path.exists(os.path.join(folder, MEMORY_FILE_NAME)) or os.path.isdir(os.path.join(folder, "memory")):
        return
    for legacy in _legacy_memory_dirs(workspace):
        memory_file = os.path.join(legacy, MEMORY_FILE_NAME)
        notes = os.path.join(legacy, "memory")
        if not os.path.isfile(memory_file) and not os.path.isdir(notes):
            continue
        os.makedirs(folder, exist_ok=True)
        if os.path.isfile(memory_file):
            shutil.move(memory_file, os.path.join(folder, MEMORY_FILE_NAME))
        if os.path.isdir(notes):
            shutil.move(notes, os.path.join(folder, "memory"))
        try:
            os.rmdir(legacy)
        except OSError:
            pass
        return


def print_team_memory(workspace: str) -> None:
    if not workspace:
        return
    path = os.path.join(memory_dir(workspace), MEMORY_FILE_NAME)
    shown = path.replace(os.path.expanduser("~"), "~", 1)
    try:
        with open(path, encoding="utf-8") as fh:
            text = fh.read().strip()
    except OSError:
        text = ""
    if not text:
        print("memory=none (save a standing rule with: bridge.py remember --core --from <you> \"...\")")
        return
    print(f"memory={shown} ({len(text)} chars). Team rules and decisions; follow them:")
    if len(text) > MEMORY_LOAD_CHARS:
        text = text[:MEMORY_LOAD_CHARS].rstrip() + f"\n... cut at {MEMORY_LOAD_CHARS} chars; the rest is in {shown}"
    print(text)


def _memory_workspace() -> str:
    workspace = bridge_workspace()
    if not workspace or not os.path.isdir(workspace):
        raise ValueError("this chat has no workspace on record; rerun setup_comms.py with --workspace")
    return workspace


# Secrets to hand to the owner (#105). A message carries only {{secret:<name>}};
# the value lives here, in a 0600 file that is never logged, archived or served
# as a file. The chat page asks for the values of names it shows, and the
# message's Copy button puts the real value on the clipboard.
SECRETS_FILE = os.path.join(BASE_DIR, ".secrets.json")
SECRET_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,59}$")
MAX_SECRET_CHARS = 4096


def read_secrets() -> dict:
    data = _read_json(SECRETS_FILE)
    return {k: v for k, v in data.items() if isinstance(k, str) and isinstance(v, str)} if isinstance(data, dict) else {}


def write_secrets(data: dict) -> None:
    tmp = f"{SECRETS_FILE}.tmp.{os.getpid()}"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, SECRETS_FILE)
    os.chmod(SECRETS_FILE, 0o600)


def _read_secret_file(path: str) -> str:
    """Read a secret from an owner-only regular file, never echoing its value."""
    try:
        real = os.path.realpath(os.path.expanduser(path))
        info = os.stat(real)
    except OSError as exc:
        raise ValueError(f"cannot read secret file: {exc}") from exc
    if not stat.S_ISREG(info.st_mode):
        raise ValueError("secret file must be a regular file")
    if info.st_mode & 0o077:
        raise ValueError("secret file must be readable only by you (chmod 600)")
    if info.st_size > MAX_SECRET_CHARS + 2:
        raise ValueError(f"the value is longer than {MAX_SECRET_CHARS} characters")
    try:
        with open(real, encoding="utf-8") as fh:
            return fh.read(MAX_SECRET_CHARS + 1)
    except (OSError, UnicodeDecodeError) as exc:
        raise ValueError(f"cannot read secret file: {exc}") from exc


def cmd_secret(args: argparse.Namespace) -> int:
    """Save a value for the owner without putting it in the chat (#105).

    Values are never accepted as a command-line argument and are never printed.
    Use `generate` to let the bridge create a random password, `--from-file`
    for an existing owner-only file, or run `set` in a terminal for a hidden
    prompt. Piping stdin still works for scripts that produce the value without
    showing it in the command text.
    """
    try:
        if args.action == "list":
            for name in sorted(read_secrets()):
                print(name)
            return 0
        name = args.name or ""
        if not SECRET_NAME_RE.match(name):
            raise ValueError("give a name of letters, digits, dot, dash or underscore (up to 60), e.g. stage-staff-login")
        if args.action == "rm":
            with BridgeLock():
                data = read_secrets()
                if name not in data:
                    raise ValueError(f"no secret named {name!r}")
                del data[name]
                write_secrets(data)
            print(f"removed={name}")
            return 0
        if args.action == "generate":
            value = secrets.token_urlsafe(24)
        elif args.from_file:
            value = _read_secret_file(args.from_file)
        elif sys.stdin.isatty():
            import getpass
            value = getpass.getpass(f"Value for {name} (hidden): ")
        else:
            value = sys.stdin.read(MAX_SECRET_CHARS + 2)
        value = value.rstrip("\r\n")
        if not value:
            raise ValueError(
                "no value provided; run `bridge.py secret set <name>` in a terminal for a hidden prompt, "
                "use `--from-file <0600-file>`, or use `bridge.py secret generate <name>`"
            )
        if len(value) > MAX_SECRET_CHARS:
            raise ValueError(f"the value is longer than {MAX_SECRET_CHARS} characters")
        with BridgeLock():
            data = read_secrets()
            data[name] = value
            write_secrets(data)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    print(f"saved={name}  Write {{{{secret:{name}}}}} in your message; the page shows stars and Copy copies the value.")
    return 0


# #106: a git worktree per chat, so a chat never switches branches in the
# owner's main checkout. Registered in <bridge>/.worktrees.json.
WORKTREES_FILE = os.path.join(BASE_DIR, ".worktrees.json")
WORKTREE_MODES = ("chat", "local", "container")


def _git(cwd: str, *git_args: str, timeout: int = 120) -> subprocess.CompletedProcess:
    return subprocess.run(["git", "-C", cwd, *git_args], capture_output=True, text=True, timeout=timeout)


def read_worktrees() -> list[dict]:
    try:
        with open(WORKTREES_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return []
    return [e for e in data if isinstance(e, dict) and e.get("path")] if isinstance(data, list) else []


def write_worktrees(entries: list[dict]) -> None:
    tmp = WORKTREES_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(entries, fh, indent=2)
    os.replace(tmp, WORKTREES_FILE)


def main_checkout(path: str) -> str:
    """The repository's main checkout, even when `path` is itself a worktree."""
    path = os.path.realpath(os.path.expanduser(path))
    top = _git(path, "rev-parse", "--show-toplevel")
    if top.returncode != 0:
        raise ValueError(f"{path} is not inside a git repository")
    common = _git(path, "rev-parse", "--git-common-dir")
    if common.returncode == 0:
        git_dir = os.path.realpath(os.path.join(path, common.stdout.strip()))
        if os.path.basename(git_dir) == ".git":
            return os.path.dirname(git_dir)
    return os.path.realpath(top.stdout.strip())


def worktree_base(main: str, requested: str | None) -> str:
    """The ref a new branch starts from: --base, else the remote's default branch."""
    if requested:
        return requested
    _git(main, "fetch", "--quiet", "origin", timeout=90)   # offline is fine; use what we have
    head = _git(main, "symbolic-ref", "--short", "refs/remotes/origin/HEAD")
    if head.returncode == 0 and head.stdout.strip():
        return head.stdout.strip()
    for ref in ("origin/main", "origin/master", "main", "master"):
        if _git(main, "rev-parse", "--verify", "--quiet", ref).returncode == 0:
            return ref
    raise ValueError("could not find the default branch; pass --base <ref>")


def ignored_env_files(root: str) -> list[str]:
    """Gitignored env files (.env, .env.local, ...) in `root`, relative paths,
    at most three folders deep. Ignored folders such as node_modules are not
    listed or entered."""
    out = _git(root, "ls-files", "--others", "--ignored", "--exclude-standard", "--directory", "-z")
    if out.returncode != 0:
        return []
    found = []
    for rel in out.stdout.split("\0"):
        if not rel or rel.endswith("/"):
            continue
        if os.path.basename(rel).startswith(".env") and rel.count("/") <= 3:
            found.append(rel)
    return sorted(found)


def copy_env_files(main: str, dest: str) -> list[str]:
    copied = []
    for rel in ignored_env_files(main):
        target = os.path.join(dest, rel)
        if os.path.exists(target):
            continue
        os.makedirs(os.path.dirname(target), exist_ok=True)
        shutil.copy2(os.path.join(main, rel), target)
        copied.append(rel)
    return copied


def _env_keys(text: str) -> dict[str, str]:
    keys: dict[str, str] = {}
    for line in text.splitlines():
        m = re.match(r"\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=", line)
        if m:
            keys.setdefault(m.group(1), line)
    return keys


def sync_env_to_main(main: str, wt: str) -> dict[str, list[str]]:
    """Variables that exist in the worktree's env files but not in the main
    checkout's copy are appended there (names returned; values never printed).
    Existing keys in the main checkout are never changed."""
    added: dict[str, list[str]] = {}
    for rel in ignored_env_files(wt):
        with open(os.path.join(wt, rel), encoding="utf-8", errors="replace") as fh:
            theirs = _env_keys(fh.read())
        target = os.path.join(main, rel)
        mine = {}
        if os.path.exists(target):
            with open(target, encoding="utf-8", errors="replace") as fh:
                existing = fh.read()
            mine = _env_keys(existing)
        else:
            existing = ""
            os.makedirs(os.path.dirname(target), exist_ok=True)
        missing = [line for key, line in theirs.items() if key not in mine]
        if not missing:
            continue
        with open(target, "a", encoding="utf-8") as fh:
            if existing and not existing.endswith("\n"):
                fh.write("\n")
            fh.write("\n".join(missing) + "\n")
        added[rel] = [m.split("=", 1)[0].replace("export", "").strip() for m in missing]
    return added


def _find_worktree(entries: list[dict], target: str) -> dict:
    wanted = os.path.realpath(os.path.expanduser(target))
    hits = [e for e in entries if os.path.realpath(e["path"]) == wanted or os.path.basename(e["path"]) == target]
    if not hits:
        raise ValueError(f"no registered worktree {target!r}; run: bridge.py worktree list")
    if len(hits) > 1:
        raise ValueError(f"{target!r} matches several worktrees; give the full path")
    return hits[0]


def cmd_worktree(args: argparse.Namespace) -> int:
    """Create, list, remove or env-sync this chat's git worktrees (#106)."""
    try:
        entries = read_worktrees()
        if args.action == "list":
            if not entries:
                print("no worktrees registered for this chat")
            for e in entries:
                print(f"{e['path']}  branch={e.get('branch')}  mode={e.get('mode')}  repo={e.get('repo')}"
                      f"  {'ok' if os.path.isdir(e['path']) else 'MISSING'}")
            return 0
        if args.action in ("remove", "env-sync"):
            if not args.target:
                raise ValueError(f"give the worktree path or folder name: worktree {args.action} <path|name>")
            entry = _find_worktree(entries, args.target)
            main = entry["repo"]
            if args.action == "env-sync":
                added = sync_env_to_main(main, entry["path"])
                print(json.dumps({"env_added_to_main": added or "nothing new"}, indent=2))
                return 0
            cmd = ["worktree", "remove"] + (["--force"] if args.force else []) + [entry["path"]]
            res = _git(main, *cmd)
            if res.returncode != 0:
                raise ValueError(res.stderr.strip() or "git worktree remove failed (uncommitted work? add --force)")
            write_worktrees([e for e in entries if e is not entry and e["path"] != entry["path"]])
            print(f"removed={entry['path']}  (branch {entry.get('branch')} is kept)")
            return 0
        # add
        main = main_checkout(args.repo or bridge_workspace() or os.getcwd())
        repo_name = os.path.basename(main)
        if args.mode == "local":
            print(json.dumps({"mode": "local", "path": main,
                              "note": "no worktree: this chat works in the owner's checkout; do not switch its branch while another chat uses it"}, indent=2))
            return 0
        branch = args.branch or ""
        if args.mode == "chat":
            dest = os.path.join(BASE_DIR, "worktrees", repo_name)
            branch = branch or "chat/" + re.sub(r"[^A-Za-z0-9._-]", "-", os.path.basename(BASE_DIR))
        else:
            if not args.container or not branch:
                raise ValueError("container mode needs --container <folder> and --branch <name>")
            container = os.path.realpath(os.path.expanduser(args.container))
            if not os.path.isdir(container):
                raise ValueError(f"container folder not found: {container}")
            dest = os.path.join(container, args.name or re.sub(r"[^A-Za-z0-9._-]", "-", branch))
        for e in entries:
            if os.path.realpath(e["path"]) == os.path.realpath(dest) and os.path.isdir(dest):
                print(json.dumps({"mode": args.mode, "path": dest, "branch": e.get("branch"), "already": True}, indent=2))
                return 0
        if os.path.exists(dest):
            raise ValueError(f"{dest} already exists and is not a registered worktree")
        base = worktree_base(main, args.base)
        exists = _git(main, "rev-parse", "--verify", "--quiet", f"refs/heads/{branch}").returncode == 0
        cmd = ["worktree", "add", dest, branch] if exists else ["worktree", "add", "--no-track", "-b", branch, dest, base]
        res = _git(main, *cmd)
        if res.returncode != 0:
            raise ValueError(res.stderr.strip() or "git worktree add failed")
        copied = [] if args.no_env else copy_env_files(main, dest)
        write_worktrees(entries + [{"path": dest, "repo": main, "branch": branch, "mode": args.mode,
                                    "base": None if exists else base, "created": now_iso()}])
        print(json.dumps({
            "mode": args.mode, "path": dest, "repo": main, "branch": branch,
            "base": "existing branch" if exists else base, "env_files_copied": copied,
            "next": ["install dependencies in the worktree (e.g. npm ci)",
                     "use a dev-server port no other chat uses",
                     "a new variable added to a worktree env file must also go to the main checkout's: bridge.py worktree env-sync <path>"],
        }, indent=2))
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        print(str(exc), file=sys.stderr)
        return 2
    return 0


def clean_worktree_modules(skip: set[int]) -> list[dict]:
    """On stop-chat: delete node_modules in this chat's registered worktrees,
    unless a server is still running from that worktree."""
    done = []
    for entry in read_worktrees():
        modules = os.path.join(entry["path"], "node_modules")
        if not os.path.isdir(modules) or os.path.islink(modules):
            continue
        if servers_in_chat(skip, [os.path.realpath(entry["path"])]):
            done.append({"path": entry["path"], "kept": "a server is still running from it"})
            continue
        size = 0
        for root, _dirs, files in os.walk(modules):
            for name in files:
                try:
                    size += os.lstat(os.path.join(root, name)).st_size
                except OSError:
                    pass
        shutil.rmtree(modules, ignore_errors=True)
        done.append({"path": entry["path"], "node_modules_removed_mb": round(size / 1048576, 1)})
    return done


def cmd_remember(args: argparse.Namespace) -> int:
    try:
        validate_role(args.sender, allow_user=True)
        text = " ".join(str(args.text).split())
        if not text:
            raise ValueError("nothing to remember")
        workspace = _memory_workspace()
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    folder = memory_dir(workspace)
    now = datetime.now()
    if args.core:
        path = os.path.join(folder, MEMORY_FILE_NAME)
        line = f"- {text}\n"
        header = MEMORY_HEADER
    else:
        path = os.path.join(folder, "memory", f"{now:%Y-%m-%d}.md")
        line = f"- {now:%H:%M} {args.sender}: {text}\n"
        header = f"# Notes {now:%Y-%m-%d}\n\n"
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with BridgeLock():
        new_file = not os.path.exists(path)
        with open(path, "a", encoding="utf-8") as fh:
            if new_file:
                fh.write(header)
            fh.write(line)
    print(f"saved={path.replace(os.path.expanduser('~'), '~', 1)}")
    if args.core:
        size = os.path.getsize(path)
        if size > MEMORY_LOAD_CHARS:
            print(f"warning: {MEMORY_FILE_NAME} is {size} chars and agents load only the first "
                  f"{MEMORY_LOAD_CHARS}. Trim it, or move details to daily notes (remember without --core).")
    return 0


def cmd_recall(args: argparse.Namespace) -> int:
    try:
        workspace = _memory_workspace()
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    folder = memory_dir(workspace)
    notes = os.path.join(folder, "memory")
    try:
        daily = sorted((n for n in os.listdir(notes) if n.endswith(".md")), reverse=True)
    except OSError:
        daily = []
    files = [os.path.join(folder, MEMORY_FILE_NAME)] + [os.path.join(notes, n) for n in daily]
    terms = [t.lower() for t in args.terms]
    hits = 0
    for path in files:
        try:
            with open(path, encoding="utf-8") as fh:
                lines = fh.read().splitlines()
        except (OSError, UnicodeDecodeError):
            continue
        for number, line in enumerate(lines, 1):
            lowered = line.lower()
            if line.strip() and all(t in lowered for t in terms):
                shown = path.replace(os.path.expanduser("~"), "~", 1)
                print(f"{shown}:{number}: {line.strip()}")
                hits += 1
                if hits >= args.limit:
                    print(f"... stopped at {args.limit} matches; add words or raise --limit")
                    return 0
    if not hits:
        print("no matches")
    return 0


# BC-081: a chat in /tmp is lost when the Mac restarts, so the chat server
# keeps a copy of its log, roster and handovers under ~/.bmad-comms/archive/.
PERSISTENT_ROOT = os.path.abspath(os.path.expanduser(
    os.environ.get("BMAD_COMMS_HOME") or os.path.join("~", ".bmad-comms")))
ARCHIVE_ROOT = os.path.join(PERSISTENT_ROOT, "archive")
ARCHIVE_INTERVAL = 60.0
TEMP_PREFIXES = ("/tmp/", "/private/tmp/", "/var/folders/", "/private/var/folders/")


def is_temporary_bridge() -> bool:
    return (os.path.realpath(BASE_DIR) + os.sep).startswith(TEMP_PREFIXES)


def archive_dir() -> str:
    return os.path.join(ARCHIVE_ROOT, os.path.basename(os.path.realpath(BASE_DIR)))


def archive_bridge() -> list[str]:
    """Copy changed chat files into the archive; returns what was copied."""
    target = archive_dir()
    for folder in (PERSISTENT_ROOT, ARCHIVE_ROOT, target):
        os.makedirs(folder, mode=0o700, exist_ok=True)
    sources = [STATE_FILE, LOG_FILE, WORKSPACE_FILE]
    artifacts = os.path.join(BASE_DIR, "artifacts")
    for root, _dirs, names in os.walk(artifacts):
        sources.extend(os.path.join(root, n) for n in names if n.upper().startswith("HANDOVER"))
    copied = []
    for src in sources:
        if not os.path.isfile(src):
            continue
        dest = os.path.join(target, os.path.relpath(src, BASE_DIR))
        try:
            same = os.path.getmtime(dest) == os.path.getmtime(src) and os.path.getsize(dest) == os.path.getsize(src)
        except OSError:
            same = False
        if same:
            continue
        os.makedirs(os.path.dirname(dest), mode=0o700, exist_ok=True)
        shutil.copy2(src, dest)
        copied.append(os.path.relpath(src, BASE_DIR))
    return copied


def _archive_loop() -> None:
    while True:
        try:
            archive_bridge()
        except Exception:  # archiving must never break the chat
            pass
        time.sleep(ARCHIVE_INTERVAL)


def cmd_archive(_args: argparse.Namespace) -> int:
    if not is_temporary_bridge():
        print(f"archive=not needed ({BASE_DIR} survives a restart)")
        return 0
    copied = archive_bridge()
    print(f"archive={archive_dir()} (copied {len(copied)} changed file(s))")
    return 0


def _context_loop() -> None:
    while True:
        try:
            refresh_context()
        except Exception:
            pass
        time.sleep(CONTEXT_INTERVAL)


# #118: machine load for the sidebar panel. Read-only and cheap: a few Mac
# system calls, cached for 2 seconds so many open pages cost one reading. Any
# number it cannot read is None and the page hides that row (other systems).
_machine_lock = threading.Lock()
_machine_cache: dict = {"at": 0.0, "data": None}
_cpu_prev: dict = {"at": 0.0, "ticks": None}
_gpu_cores: list = []


def _run_text(cmd: list[str], timeout: int = 4) -> str:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout).stdout
    except (OSError, subprocess.SubprocessError):
        return ""


def _cpu_ticks():
    """Per-core (user, system, idle, nice) tick counters from the Mac kernel, or None."""
    if sys.platform != "darwin":
        return None
    try:
        import ctypes

        lib = ctypes.CDLL("/usr/lib/libSystem.B.dylib")
        lib.mach_host_self.restype = ctypes.c_uint
        host = lib.mach_host_self()
        count = ctypes.c_uint(0)
        info = ctypes.POINTER(ctypes.c_uint)()
        info_count = ctypes.c_uint(0)
        rc = lib.host_processor_info(ctypes.c_uint(host), 2, ctypes.byref(count), ctypes.byref(info),
                                     ctypes.byref(info_count))
        if rc != 0:
            return None
        cores = [tuple(info[i * 4 + j] for j in range(4)) for i in range(count.value)]
        task = ctypes.c_uint.in_dll(lib, "mach_task_self_")
        lib.vm_deallocate(task, ctypes.cast(info, ctypes.c_void_p), ctypes.c_size_t(info_count.value * 4))
        return cores
    except Exception:
        return None


def _cpu_usage():
    """{"percent", "cores": [percent per core]} since the last reading, or None."""
    now = time.time()
    ticks = _cpu_ticks()
    if not ticks:
        return None
    prev_at, prev = _cpu_prev["at"], _cpu_prev["ticks"]
    if not prev or len(prev) != len(ticks) or now - prev_at > 30:
        time.sleep(0.4)
        prev, prev_at, ticks = ticks, now, (_cpu_ticks() or ticks)
        now = time.time()
    per_core = []
    for before, after in zip(prev, ticks):
        delta = [(after[i] - before[i]) & 0xFFFFFFFF for i in range(4)]
        total = sum(delta)
        per_core.append(round(100.0 * (total - delta[2]) / total, 1) if total else 0.0)
    _cpu_prev["at"], _cpu_prev["ticks"] = now, ticks
    return {"percent": round(sum(per_core) / len(per_core), 1), "cores": per_core}


def _gpu_usage():
    out = _run_text(["ioreg", "-r", "-d", "1", "-w", "0", "-c", "IOAccelerator"])
    levels = [int(v) for v in re.findall(r'"Device Utilization %"\s*=\s*(\d+)', out)]
    if not levels:
        return None
    if not _gpu_cores:
        found = re.search(r'"gpu-core-count"\s*=\s*(\d+)', _run_text(["ioreg", "-r", "-w", "0", "-c", "AGXAccelerator"]))
        _gpu_cores.append(int(found.group(1)) if found else 0)
    return {"percent": max(levels), "cores": _gpu_cores[0] or None}


def _memory_usage():
    try:
        total = int(_run_text(["sysctl", "-n", "hw.memsize"]).strip())
    except ValueError:
        return None
    out = _run_text(["vm_stat"])
    page = re.search(r"page size of (\d+) bytes", out)
    page_size = int(page.group(1)) if page else 16384

    def pages(label: str) -> int:
        found = re.search(re.escape(label) + r":\s+(\d+)", out)
        return int(found.group(1)) if found else 0

    # Like Activity Monitor: app memory + wired + compressed.
    used = (pages("Anonymous pages") - pages("Pages purgeable") + pages("Pages wired down")
            + pages("Pages occupied by compressor")) * page_size
    level = _run_text(["sysctl", "-n", "kern.memorystatus_vm_pressure_level"]).strip()
    swap = re.search(r"used = ([\d.]+)([MG])", _run_text(["sysctl", "-n", "vm.swapusage"]))
    swap_bytes = int(float(swap.group(1)) * (1024 ** 3 if swap.group(2) == "G" else 1024 ** 2)) if swap else None
    return {"used": max(0, min(used, total)), "total": total, "swap_used": swap_bytes,
            "pressure": {"1": "normal", "2": "warning", "4": "critical"}.get(level)}


def _disk_usage():
    for path in ("/System/Volumes/Data", "/"):
        try:
            usage = shutil.disk_usage(path)
            return {"free": usage.free, "total": usage.total}
        except OSError:
            continue
    return None


def _agent_usage():
    """The Claude Code / Cursor agent programs running on this Mac (every chat)."""
    out = _run_text(["ps", "-axo", "pcpu=,rss=,comm="])
    count, cpu, rss_kb = 0, 0.0, 0
    for line in out.splitlines():
        parts = line.split(None, 2)
        if len(parts) < 3:
            continue
        program = os.path.basename(parts[2].strip())
        if program in ("claude", "cursor-agent"):
            count += 1
            try:
                cpu += float(parts[0])
                rss_kb += int(parts[1])
            except ValueError:
                pass
    return {"count": count, "cpu": round(cpu, 1), "memory": rss_kb * 1024}


def machine_stats() -> dict:
    with _machine_lock:
        now = time.time()
        if _machine_cache["data"] and now - _machine_cache["at"] < 2:
            return _machine_cache["data"]
        cpu = _cpu_usage()
        data = {
            "cpu": cpu,
            "cpu_count": len(cpu["cores"]) if cpu else os.cpu_count(),
            "gpu": _gpu_usage() if sys.platform == "darwin" else None,
            "memory": _memory_usage() if sys.platform == "darwin" else None,
            "disk": _disk_usage(),
            "load": [round(v, 2) for v in os.getloadavg()] if hasattr(os, "getloadavg") else None,
            "agents": _agent_usage(),
            "at": now,
        }
        _machine_cache["at"], _machine_cache["data"] = time.time(), data
        return data


# #120: the machine-health check Felix (sys-admin) runs at join and on every
# wake-up. It reads the same numbers as the sidebar panel and compares them with
# fixed thresholds; it never changes anything on the machine.
MACHINE_LEVELS = ("heads-up", "warning", "urgent")


def _top_memory(limit: int = 5) -> list:
    """Programs using the most memory, grouped by application (names only, no command lines)."""
    out = _run_text(["ps", "-axo", "rss=,comm="])
    groups: dict = {}
    for line in out.splitlines():
        parts = line.split(None, 1)
        if len(parts) < 2 or not parts[0].isdigit():
            continue
        path = parts[1].strip()
        app = re.search(r"/([^/]+)\.app/", path)
        name = app.group(1) if app else os.path.basename(path)
        if "Google Chrome" in path:
            name = "Google Chrome"
        elif "Cursor" in path:
            name = "Cursor"
        elif os.path.basename(path) == "claude" or "/Claude.app/" in path:
            name = "Claude (desktop app and agents)"
        elif "Virtualization.VirtualMachine" in path:
            name = "Virtual machine (Claude app or Docker)"
        total, count = groups.get(name, (0, 0))
        groups[name] = (total + int(parts[0]), count + 1)
    ranked = sorted(groups.items(), key=lambda item: item[1][0], reverse=True)[:limit]
    return [{"name": name, "mb": round(kb / 1024), "processes": count} for name, (kb, count) in ranked]


def machine_findings(stats: dict) -> list:
    """[{level, what, fix}] for everything over a threshold, worst first."""
    found = []
    gb = 1073741824
    disk = stats.get("disk")
    if disk:
        free = disk["free"] / gb
        level = "urgent" if free < 10 else "warning" if free < 20 else "heads-up" if free < 30 else None
        if level:
            found.append({"level": level, "what": f"Disk: {free:.0f} GB free of {disk['total'] / gb:.0f} GB",
                          "fix": "Empty the Trash; run `npm cache clean --force` (it refills on its own), `xcrun simctl delete unavailable` and `brew cleanup`; delete node_modules and worktrees of branches that are merged; check what the Claude and Cursor app folders in ~/Library/Application Support hold. Ask the owner before deleting anything."})
    mem = stats.get("memory")
    if mem:
        used = 100 * mem["used"] / mem["total"]
        swap = (mem.get("swap_used") or 0) / gb
        pressure = mem.get("pressure")
        level = ("urgent" if pressure == "critical" or used >= 95 else
                 "warning" if swap >= 6 or used >= 90 else
                 "heads-up" if pressure == "warning" or used >= 85 else None)
        if level:
            found.append({"level": level,
                          "what": f"Memory: {mem['used'] / gb:.1f} of {mem['total'] / gb:.0f} GB used, pressure {pressure or 'unknown'}, {swap:.1f} GB swapped to disk",
                          "fix": "Quit what the top list shows that is not needed (browser tabs, Docker Desktop, a second editor window); stop or kick agents and dev servers nobody is using (`stop-chat` on an idle chat); a restart clears memory that has been held for weeks."})
    cpu = stats.get("cpu")
    if cpu and cpu["percent"] >= 90:
        found.append({"level": "warning", "what": f"CPU: {cpu['percent']:.0f}% busy over the last seconds",
                      "fix": "Find the busy program with `ps -axo pcpu,comm | sort -rn | head`; a stuck test run or dev server is the usual cause."})
    agents = stats.get("agents") or {}
    if agents.get("count", 0) > 12:
        found.append({"level": "heads-up", "what": f"{agents['count']} agent programs are running on this Mac",
                      "fix": "Kick the agents whose work is finished (orchestrator or sys-admin runs `kick`)."})
    order = {name: i for i, name in enumerate(reversed(MACHINE_LEVELS))}
    return sorted(found, key=lambda item: order[item["level"]])


def cmd_machine(args: argparse.Namespace) -> int:
    """Print the machine numbers and any threshold that is crossed."""
    _cpu_usage()
    time.sleep(3)   # a 3 second CPU average, not a single instant
    stats = machine_stats()
    findings = machine_findings(stats)
    top = _top_memory()
    if args.json:
        print(json.dumps({"stats": stats, "findings": findings, "top_memory": top}, indent=2))
        return 0
    gb = 1073741824
    cpu, gpu, mem, disk, agents = (stats.get(k) for k in ("cpu", "gpu", "memory", "disk", "agents"))
    if cpu:
        print(f"CPU: {cpu['percent']:.0f}% of {stats['cpu_count']} cores")
    if gpu:
        print(f"GPU: {gpu['percent']}% busy")
    if mem:
        print(f"Memory: {mem['used'] / gb:.1f} of {mem['total'] / gb:.0f} GB, pressure {mem.get('pressure')}, swap {(mem.get('swap_used') or 0) / gb:.1f} GB")
    if disk:
        print(f"Disk: {disk['free'] / gb:.0f} GB free of {disk['total'] / gb:.0f} GB")
    if agents:
        print(f"Agent programs: {agents['count']} ({agents['cpu']:.0f}% CPU, {agents['memory'] / gb:.1f} GB)")
    print("Top memory: " + ", ".join(f"{t['name']} {t['mb']} MB" for t in top))
    if not findings:
        print("OK: nothing over a threshold.")
    for item in findings:
        print(f"{item['level'].upper()}: {item['what']}\n  Fix: {item['fix']}")
    return 0


def state_with_context() -> dict:
    state = read_state()
    for pid, ctx in list(_context_cache.items()):
        entry = state.get("agents", {}).get(pid)
        if isinstance(entry, dict):
            entry["context"] = ctx
    now = time.time()
    for pid, entry in state.get("agents", {}).items():
        if not isinstance(entry, dict):
            continue
        if entry.get("status") in GONE_STATUSES:
            entry.pop("working", None)
            continue
        idle = now - _session_changed[pid] if _session_changed.get(pid) else None
        if isinstance(entry.get("working"), dict):
            entry["working"]["source"] = "self"
        elif idle is not None and idle < SESSION_ACTIVE_SECONDS:
            entry["working"] = {"what": "", "source": "session"}
    return state


def _owner_claude_status_line(workspace: str) -> str:
    for path in (os.path.join(workspace, ".claude", "settings.local.json"),
                 os.path.join(workspace, ".claude", "settings.json"),
                 os.path.join(claude_home(), "settings.json")):
        line = _read_json(path).get("statusLine")
        if isinstance(line, dict) and line.get("command"):
            return str(line["command"])
    return ""


def claude_status_settings(workspace: str) -> str:
    command = f"{shlex.quote(sys.executable)} {shlex.quote(os.path.abspath(__file__))} status-line"
    owner = _owner_claude_status_line(workspace)
    if owner:
        command += f" --then={shlex.quote(owner)}"
    return json.dumps({"statusLine": {"type": "command", "command": command}})


CLAUDE_USAGE_PATH = os.path.join(BASE_DIR, ".claude_usage.json")


def _usage_window(raw) -> dict | None:
    """One limit window from Claude Code's status-line data: percent used and
    when it resets (epoch seconds). Anything odd gives None. (#129)"""
    if not isinstance(raw, dict):
        return None
    pct = raw.get("used_percentage")
    if isinstance(pct, bool) or not isinstance(pct, (int, float)):
        return None
    window = {"percent": round(max(0.0, min(100.0, float(pct))), 1)}
    reset = raw.get("resets_at")
    if isinstance(reset, str):
        try:
            reset = datetime.fromisoformat(reset.replace("Z", "+00:00")).timestamp()
        except ValueError:
            reset = None
    if isinstance(reset, (int, float)) and not isinstance(reset, bool) and reset > 0:
        window["resets_at"] = int(reset / 1000 if reset > 1e11 else reset)
    return window


def save_claude_usage(data: dict) -> None:
    """Keep the account-wide 5-hour and weekly use that the status-line data
    carries (subscription plans only; other plans send no `rate_limits`).
    Every agent session sends the same numbers, so one file is enough. It is
    rewritten when a number changes, or at most once a minute to refresh `seen`."""
    limits = data.get("rate_limits")
    if not isinstance(limits, dict):
        return
    usage = {"five_hour": _usage_window(limits.get("five_hour")), "seven_day": _usage_window(limits.get("seven_day"))}
    if not usage["five_hour"] and not usage["seven_day"]:
        return
    old = _read_json(CLAUDE_USAGE_PATH)
    same = all(old.get(k) == usage[k] for k in usage)
    if same and time.time() - float(old.get("seen") or 0) < 60:
        return
    atomic_write_json(CLAUDE_USAGE_PATH, {**usage, "seen": int(time.time())})


def read_claude_usage() -> dict:
    """What `GET /api/usage` returns: the saved usage plus the server clock, so a
    page on another device counts 'resets in' from the same time."""
    saved = _read_json(CLAUDE_USAGE_PATH)
    out = {"now": int(time.time())}
    for key in ("five_hour", "seven_day"):
        if isinstance(saved.get(key), dict):
            out[key] = saved[key]
    if out.keys() & {"five_hour", "seven_day"}:
        out["seen"] = saved.get("seen")
    return out


def cmd_status_line(args: argparse.Namespace) -> int:
    """Claude Code status line: save the context window size, then show the
    owner's own status line or a short model and usage summary."""
    raw = sys.stdin.read()
    summary = ""
    try:
        data = json.loads(raw)
        sid = str(data.get("session_id") or "")
        model = data.get("model") or {}
        window = data.get("context_window") or {}
        info = {"model_id": model.get("id") or "", "model": model.get("display_name") or model.get("id") or "",
                "used": window.get("total_input_tokens") or 0, "total": window.get("context_window_size") or 0}
        if SESSION_ID_RE.match(sid) and info["total"]:
            path = os.path.join(CONTEXT_DIR, f"{sid}.json")
            if _read_json(path) != info:
                os.makedirs(CONTEXT_DIR, exist_ok=True)
                atomic_write_json(path, info)
            summary = f"{info['model']} · {info['used'] * 100 / info['total']:.1f}%"
        save_claude_usage(data)
    except (ValueError, TypeError, AttributeError, OSError):
        pass
    if args.then:
        try:
            result = subprocess.run(args.then, shell=True, input=raw, capture_output=True, text=True, timeout=5)
            sys.stdout.write(result.stdout)
            return 0
        except (OSError, subprocess.SubprocessError):
            pass
    print(summary)
    return 0


def claude_tokens_today() -> dict | None:
    """Sum today's Claude Code token use from its local transcripts
    (~/.claude/projects/**/*.jsonl, files changed today). Counts only; never
    reads or prints message text beyond the usage numbers."""
    root = os.path.expanduser("~/.claude/projects")
    if not os.path.isdir(root):
        return None
    today = datetime.now(timezone.utc).astimezone().date()
    start = datetime.combine(today, datetime.min.time()).timestamp()
    totals = {"input": 0, "output": 0, "cache_read": 0, "cache_write": 0, "messages": 0}
    for dirpath, _, files in os.walk(root):
        for name in files:
            path = os.path.join(dirpath, name)
            if not name.endswith(".jsonl") or os.path.getmtime(path) < start:
                continue
            with open(path, encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    if '"usage"' not in line:
                        continue
                    try:
                        rec = json.loads(line)
                        ts = datetime.fromisoformat(str(rec.get("timestamp", "")).replace("Z", "+00:00"))
                    except (ValueError, TypeError):
                        continue
                    msg = rec.get("message")
                    usage = msg.get("usage") if isinstance(msg, dict) else None
                    if not isinstance(usage, dict) or ts.astimezone().date() != today:
                        continue
                    totals["input"] += int(usage.get("input_tokens") or 0)
                    totals["output"] += int(usage.get("output_tokens") or 0)
                    totals["cache_read"] += int(usage.get("cache_read_input_tokens") or 0)
                    totals["cache_write"] += int(usage.get("cache_creation_input_tokens") or 0)
                    totals["messages"] += 1
    return totals


def cmd_usage(args: argparse.Namespace) -> int:
    """BC-063: what can be measured about each agent CLI, for balancing spawns."""
    state = read_state()
    counts = running_agents_by_cli(state)
    by_cli = {cli: [] for cli in AGENT_CLIS}
    for pid, entry in state.get("agents", {}).items():
        if isinstance(entry, dict) and entry.get("cli") in by_cli and entry.get("status") in ("listening", "active", "idle"):
            by_cli[entry["cli"]].append(pid)
    out = {
        "agents_running": {cli: {"count": counts[cli], "ids": by_cli[cli]} for cli in AGENT_CLIS},
        "claude_tokens_today": claude_tokens_today(),
        "cursor_tokens_today": None,
        "balance": "Neither CLI reports a balance or spend. Check claude.ai (Settings > Usage) and cursor.com/dashboard.",
        "next_auto_pick": {kind: choose_cli(kind)[0] for kind in ("tester", "dev", "orchestrator", "sys-admin")},
    }
    print(json.dumps(out, indent=2))
    return 0


def cmd_log(args: argparse.Namespace) -> int:
    entries = read_log()
    if args.seq is not None:
        match = [e for e in entries if int(e.get("seq", 0) or 0) == args.seq]
        if not match:
            print(f"no message #{args.seq}", file=sys.stderr)
            return 1
        print(json.dumps(match[-1], indent=2, ensure_ascii=False))
        return 0
    if args.since is not None:
        entries = [e for e in entries if int(e.get("seq", 0) or 0) > args.since]
    if args.tail and args.tail > 0:
        entries = entries[-args.tail :]
    for entry in entries:
        print(json.dumps(entry, ensure_ascii=False) if args.json else brief_line(entry))
    return 0


def cmd_heartbeat(args: argparse.Namespace) -> int:
    try:
        role = validate_role(args.role, allow_user=False)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    with BridgeLock():
        state = read_state()
        agents = state.setdefault("agents", {})
        ts = now_iso()
        entry = agents.get(role) if isinstance(agents.get(role), dict) else None
        if entry is None:
            entry = {
                "role": role,
                "name": args.name or role,
                "status": args.status or "listening",
                "workspace": args.workspace,
                "joined_at": ts,
                "last_seq": int(state.get("seq", 0)),
            }
        else:
            entry["last_seen"] = ts
            if args.status and entry.get("status") != "kicked":
                entry["status"] = args.status
            if args.workspace:
                entry["workspace"] = args.workspace
        entry.setdefault("color", pick_agent_color(role, agents))
        entry["last_seen"] = ts
        agents[role] = entry
        state["agents"] = agents
        state["updated_at"] = ts
        atomic_write_json(STATE_FILE, state)
    print(json.dumps(agents[role], indent=2))
    return 0


def cmd_wait(args: argparse.Namespace) -> int:
    try:
        as_agent = validate_role(args.as_agent, allow_user=False)
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
        return 2
    statuses = (
        {s.strip() for s in args.statuses.split(",") if s.strip()}
        if args.statuses
        else None
    )
    from_filter = (
        {s.strip() for s in args.from_agents.split(",") if s.strip()}
        if args.from_agents
        else None
    )
    baseline = args.since
    if baseline is None:
        baseline = read_last_seq(as_agent)
    if baseline is None:
        baseline = int(read_state().get("seq", 0))
    seen = int(baseline)

    # Presence: a running `wait` means the agent is actively subscribed/listening.
    # A kicked agent must not silently re-subscribe (run `join` to rejoin).
    kick_rec = None
    was_kicked = False
    restore_status = "idle"
    with BridgeLock():
        cur_entry = read_state().get("agents", {}).get(as_agent)
        if isinstance(cur_entry, dict) and cur_entry.get("status") == "kicked":
            was_kicked = True
            for entry in reversed(read_log()):
                if entry.get("status") in KICK_STATUSES and is_kick_addressed_to(
                    entry.get("to"), as_agent
                ):
                    kick_rec = entry
                    break
        else:
            prev_status = cur_entry.get("status") if isinstance(cur_entry, dict) else None
            if prev_status and prev_status not in ("listening", "kicked"):
                restore_status = prev_status
            touch_agent_locked(as_agent, status="listening")
    if was_kicked:
        time.sleep(1.0)  # avoid a hot loop for `while true; do wait; done`
        print(
            f"Agent {as_agent!r} was kicked; stop listening and run "
            f"`bridge.py leave --as {as_agent}` (or `join` to rejoin).",
            file=sys.stderr,
        )
        if kick_rec is not None:
            print(json.dumps(kick_rec, indent=2))
        return 3
    if isinstance(cur_entry, dict):
        remember_agent_session(as_agent)

    deadline = time.monotonic() + max(0.0, args.timeout)
    interval = max(0.2, args.interval or POLL_INTERVAL)
    last_hb = time.monotonic()

    while True:
        state = read_state()
        state_seq = int(state.get("seq", 0))
        if state_seq > seen:
            batch = [e for e in read_log() if int(e.get("seq", 0) or 0) > seen]
            batch.sort(key=lambda e: int(e.get("seq", 0) or 0))
            consumed = seen
            matching = []
            for entry in batch:
                eseq = int(entry.get("seq", 0) or 0)
                if eseq <= consumed:
                    continue
                consumed = eseq
                if entry.get("from") == as_agent:
                    continue
                if entry.get("status") in SILENT_STATUSES:
                    continue
                if entry.get("status") in KICK_STATUSES:
                    if not is_kick_addressed_to(entry.get("to"), as_agent):
                        continue
                elif not is_addressed_to(entry.get("to"), as_agent):
                    continue
                if statuses is not None and entry.get("status") not in statuses:
                    continue
                if from_filter is not None and entry.get("from") not in from_filter:
                    continue
                matching.append(entry)
            chosen = next(
                (e for e in matching if e.get("status") in URGENT_STATUSES),
                matching[0] if matching else None,
            )
            if chosen is not None:
                eseq = int(chosen.get("seq", 0) or 0)
                chosen_is_kick = chosen.get("status") in KICK_STATUSES
                with BridgeLock():
                    write_last_seq(as_agent, eseq)
                    touch_agent_locked(
                        as_agent,
                        status="kicked" if chosen_is_kick else "active",
                        last_seq=eseq,
                    )
                if args.compact:
                    print(json.dumps(chosen, ensure_ascii=False))
                else:
                    print(json.dumps(chosen, indent=2))
                return 0
            if consumed > seen:
                seen = max(seen, consumed)
                with BridgeLock():
                    write_last_seq(as_agent, seen)
                    touch_agent_locked(as_agent, last_seq=seen)

        now = time.monotonic()
        kicked_now = read_state().get("agents", {}).get(as_agent)
        if isinstance(kicked_now, dict) and kicked_now.get("status") == "kicked":
            print(
                f"Agent {as_agent!r} was kicked; stop listening and run "
                f"`bridge.py leave --as {as_agent}` (or `join` to rejoin).",
                file=sys.stderr,
            )
            return 3
        if now - last_hb >= HEARTBEAT_INTERVAL:
            with BridgeLock():
                touch_agent_locked(as_agent, status="listening")
            last_hb = now
        if now >= deadline:
            with BridgeLock():
                touch_agent_locked(as_agent, status=restore_status)
            print(
                f"Timed out after {args.timeout}s waiting as {as_agent} "
                f"(baseline seq={baseline}, current seq={state_seq})",
                file=sys.stderr,
            )
            return 124
        time.sleep(min(interval, max(0.05, deadline - now)))


def read_whisper_settings() -> dict:
    settings = json.loads(json.dumps(DEFAULT_WHISPER_SETTINGS))
    try:
        with open(WHISPER_SETTINGS_FILE, encoding="utf-8") as fh:
            stored = json.load(fh)
    except (OSError, json.JSONDecodeError):
        stored = {}
    if isinstance(stored, dict):
        if isinstance(stored.get("apiKey"), str):
            settings["apiKey"] = stored["apiKey"]
        if "pasteIntoChat" in stored:
            settings["pasteIntoChat"] = bool(stored["pasteIntoChat"])
        if "copyToClipboard" in stored:
            settings["copyToClipboard"] = bool(stored["copyToClipboard"])
        hotkeys = stored.get("hotkeys")
        if isinstance(hotkeys, dict):
            if isinstance(hotkeys.get("record"), str) and hotkeys["record"].strip():
                settings["hotkeys"]["record"] = hotkeys["record"].strip()
            if isinstance(hotkeys.get("pause"), str) and hotkeys["pause"].strip():
                settings["hotkeys"]["pause"] = hotkeys["pause"].strip()
        if isinstance(stored.get("endpoint"), str) and stored["endpoint"].strip():
            settings["endpoint"] = stored["endpoint"].strip()
        if isinstance(stored.get("model"), str) and stored["model"].strip():
            settings["model"] = stored["model"].strip()
        if "neuralVoice" in stored:
            settings["neuralVoice"] = bool(stored["neuralVoice"])
        if isinstance(stored.get("ttsVoice"), str) and TTS_VOICE_RE.match(stored["ttsVoice"].strip()):
            settings["ttsVoice"] = stored["ttsVoice"].strip()
        if isinstance(stored.get("ttsRate"), (int, float)) and not isinstance(stored.get("ttsRate"), bool):
            settings["ttsRate"] = max(TTS_RATE_MIN, min(TTS_RATE_MAX, int(stored["ttsRate"])))
    return settings


def public_whisper_settings(settings: dict) -> dict:
    return {
        "hasKey": bool(settings.get("apiKey")),
        "pasteIntoChat": bool(settings.get("pasteIntoChat", True)),
        "copyToClipboard": bool(settings.get("copyToClipboard", True)),
        "hotkeys": dict(settings.get("hotkeys") or {}),
        "endpoint": settings.get("endpoint") or DEFAULT_WHISPER_SETTINGS["endpoint"],
        "model": settings.get("model") or DEFAULT_WHISPER_SETTINGS["model"],
        "neuralVoice": bool(settings.get("neuralVoice", True)),
        "ttsVoice": settings.get("ttsVoice") or DEFAULT_WHISPER_SETTINGS["ttsVoice"],
        "ttsRate": int(settings.get("ttsRate") or 0),
        "neuralInstalled": find_edge_tts() is not None,
    }


def write_whisper_settings(update: dict) -> dict:
    settings = read_whisper_settings()
    if isinstance(update.get("apiKey"), str) and update["apiKey"].strip():
        settings["apiKey"] = update["apiKey"].strip()
    if "pasteIntoChat" in update:
        settings["pasteIntoChat"] = bool(update["pasteIntoChat"])
    if "copyToClipboard" in update:
        settings["copyToClipboard"] = bool(update["copyToClipboard"])
    hotkeys = update.get("hotkeys")
    if isinstance(hotkeys, dict):
        if isinstance(hotkeys.get("record"), str) and hotkeys["record"].strip():
            settings["hotkeys"]["record"] = hotkeys["record"].strip()
        if isinstance(hotkeys.get("pause"), str) and hotkeys["pause"].strip():
            settings["hotkeys"]["pause"] = hotkeys["pause"].strip()
    if "neuralVoice" in update:
        settings["neuralVoice"] = bool(update["neuralVoice"])
    if isinstance(update.get("ttsVoice"), str) and update["ttsVoice"].strip():
        if not TTS_VOICE_RE.match(update["ttsVoice"].strip()):
            raise ValueError("voice names look like en-US-AvaMultilingualNeural")
        settings["ttsVoice"] = update["ttsVoice"].strip()
    rate = update.get("ttsRate")
    if isinstance(rate, (int, float)) and not isinstance(rate, bool):
        settings["ttsRate"] = max(TTS_RATE_MIN, min(TTS_RATE_MAX, int(rate)))
    tmp = WHISPER_SETTINGS_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(settings, fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    os.chmod(tmp, 0o600)
    os.replace(tmp, WHISPER_SETTINGS_FILE)
    os.chmod(WHISPER_SETTINGS_FILE, 0o600)
    return settings


# #131: Read aloud with the free Microsoft Edge neural voices, through the `edge-tts`
# command (`uv tool install edge-tts`). The server only makes the audio; the page
# plays it. The text goes to Microsoft's online read-aloud service; no key or account.
TTS_VOICE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{2,63}$")  # never starts with "-": it is passed as an option value
TTS_RATE_MIN, TTS_RATE_MAX = -50, 100
TTS_TEXT_MAX = 1200
TTS_TIMEOUT = 30
TTS_CACHE_MAX = 48
_tts_slots = threading.BoundedSemaphore(3)
_tts_cache: dict = {}
_tts_cache_lock = threading.Lock()


class TtsError(Exception):
    """`status` is the HTTP code the page sees: 503 not installed, 502 failed."""

    def __init__(self, message: str, status: int = 502):
        super().__init__(message)
        self.status = status


def find_edge_tts() -> str | None:
    """The edge-tts command: on PATH, or where `uv tool install` puts it (the
    server may run without ~/.local/bin on its PATH), or ~/.bmad-comms/tools/bin."""
    found = shutil.which("edge-tts")
    candidates = [
        found,
        os.path.expanduser("~/.local/bin/edge-tts"),
        os.path.expanduser("~/.local/share/uv/tools/edge-tts/bin/edge-tts"),
        # #133: where it goes when ~/.local is not writable (UV_TOOL_BIN_DIR points here)
        os.path.expanduser("~/.bmad-comms/tools/bin/edge-tts"),
    ]
    for path in candidates:
        if path and os.path.isfile(path) and os.access(path, os.X_OK):
            return path
    return None


def synthesize_speech(text: str, voice: str, rate: int) -> bytes:
    """MP3 bytes for one short piece of text. The text goes to the command through
    a temp file, so it never shows in the process list."""
    text = (text or "").strip()
    if not text:
        raise ValueError("no text to read")
    if len(text) > TTS_TEXT_MAX:
        raise ValueError(f"text is longer than {TTS_TEXT_MAX} characters")
    if not TTS_VOICE_RE.match(voice or ""):
        raise ValueError("voice names look like en-US-AvaMultilingualNeural")
    rate = max(TTS_RATE_MIN, min(TTS_RATE_MAX, int(rate or 0)))
    key = hashlib.sha256(f"{voice}\n{rate}\n{text}".encode("utf-8")).hexdigest()
    with _tts_cache_lock:
        if key in _tts_cache:
            audio = _tts_cache.pop(key)
            _tts_cache[key] = audio       # most recently used goes last
            return audio
    exe = find_edge_tts()
    if not exe:
        raise TtsError("edge-tts is not installed (uv tool install edge-tts)", 503)
    with _tts_slots:
        with tempfile.TemporaryDirectory(prefix="bmad-tts-") as tmp:
            src, out = os.path.join(tmp, "in.txt"), os.path.join(tmp, "out.mp3")
            with open(src, "w", encoding="utf-8") as fh:
                fh.write(text)
            try:
                result = subprocess.run(
                    [exe, "--file", src, "--voice", voice, f"--rate={rate:+d}%", "--write-media", out],
                    capture_output=True, text=True, timeout=TTS_TIMEOUT, stdin=subprocess.DEVNULL,
                )
            except subprocess.TimeoutExpired:
                raise TtsError("the voice service did not answer in time")
            except OSError as exc:
                raise TtsError(f"edge-tts could not start: {exc}", 503)
            if result.returncode != 0 or not os.path.isfile(out) or os.path.getsize(out) == 0:
                tail = (result.stderr or result.stdout or "").strip().splitlines()
                raise TtsError("edge-tts failed: " + (tail[-1][:160] if tail else f"exit {result.returncode}"))
            with open(out, "rb") as fh:
                audio = fh.read()
    with _tts_cache_lock:
        _tts_cache[key] = audio
        while len(_tts_cache) > TTS_CACHE_MAX:
            _tts_cache.pop(next(iter(_tts_cache)))
    return audio


def read_transcripts() -> list[dict]:
    try:
        with open(TRANSCRIPTS_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, json.JSONDecodeError):
        return []
    if not isinstance(data, list):
        return []
    return [
        e for e in data
        if isinstance(e, dict) and isinstance(e.get("id"), str) and isinstance(e.get("text"), str)
    ][:MAX_TRANSCRIPTS]


def _write_transcripts(entries: list[dict]) -> None:
    tmp = f"{TRANSCRIPTS_FILE}.tmp.{os.getpid()}"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(entries[:MAX_TRANSCRIPTS], fh, ensure_ascii=False, indent=2)
        fh.write("\n")
    os.chmod(tmp, 0o600)
    os.replace(tmp, TRANSCRIPTS_FILE)


def add_transcript(text: str) -> dict:
    entry = {"id": secrets.token_hex(8), "timestamp": now_iso(), "text": text}
    with BridgeLock():
        _write_transcripts([entry] + read_transcripts())
    return entry


def change_transcripts(action: str, entry_id: str = "", text: str | None = None) -> list[dict]:
    """Edit, delete, or clear saved transcripts (BC-051). Returns the new list."""
    with BridgeLock():
        entries = read_transcripts()
        if action == "clear":
            entries = []
        elif action in ("update", "delete"):
            if not any(e["id"] == entry_id for e in entries):
                raise ValueError("transcript not found")
            if action == "delete":
                entries = [e for e in entries if e["id"] != entry_id]
            else:
                if not isinstance(text, str) or not text.strip():
                    raise ValueError("text must be a non-empty string")
                for e in entries:
                    if e["id"] == entry_id:
                        e["text"] = text.strip()
                        e["edited_at"] = now_iso()
        else:
            raise ValueError("action must be update, delete, or clear")
        _write_transcripts(entries)
        return entries


def whisper_ssl_context() -> ssl.SSLContext:
    """Verify HTTPS with certifi when present, else the macOS/system CA bundle.

    The python.org macOS build often cannot see the system issuer store, which
    made Whisper calls fail as URLError CERTIFICATE_VERIFY_FAILED.
    """
    try:
        import certifi

        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        context = ssl.create_default_context()
        for cafile in ("/etc/ssl/cert.pem", "/private/etc/ssl/cert.pem"):
            if os.path.isfile(cafile):
                context.load_verify_locations(cafile=cafile)
                break
        return context


def find_ffmpeg() -> str | None:
    path = shutil.which("ffmpeg")
    if path:
        return path
    for candidate in ("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"):
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return None


def audio_to_mp3(raw: bytes) -> bytes | None:
    """#135: transcription takes MP3, not WEBM. Convert with ffmpeg when present."""
    ffmpeg = find_ffmpeg()
    if not ffmpeg:
        return None
    try:
        proc = subprocess.run(
            [
                ffmpeg, "-nostdin", "-hide_banner", "-loglevel", "error",
                "-i", "pipe:0", "-vn", "-f", "mp3", "-b:a", "64k", "pipe:1",
            ],
            input=raw,
            capture_output=True,
            timeout=90,
            check=False,
        )
    except Exception:
        return None
    if proc.returncode != 0 or not proc.stdout:
        return None
    return proc.stdout


def transcribe_audio(mime: str, raw: bytes) -> str:
    settings = read_whisper_settings()
    api_key = settings.get("apiKey") or ""
    if not api_key:
        raise ValueError("OpenAI API key is not set")
    if not raw:
        raise ValueError("empty audio")
    if len(raw) > MAX_AUDIO_BYTES:
        raise ValueError("audio too large")
    # #135: always send MP3 to the transcription endpoint (browsers record WEBM).
    converted = audio_to_mp3(raw)
    if converted:
        raw = converted
        mime = "audio/mpeg"
    ext = "webm"
    lowered = (mime or "").lower()
    if "wav" in lowered:
        ext = "wav"
    elif "mp4" in lowered or "m4a" in lowered:
        ext = "mp4"
    elif "mpeg" in lowered or "mp3" in lowered:
        ext = "mp3"
    boundary = "----bmadcomms" + secrets.token_hex(8)
    filename = f"speech.{ext}"
    parts = []
    parts.append(
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n"
        f"{settings.get('model') or 'whisper-1'}\r\n"
    )
    parts.append(
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; "
        f"filename=\"{filename}\"\r\nContent-Type: {mime or 'application/octet-stream'}\r\n\r\n"
    )
    body = b"".join(part.encode("utf-8") for part in parts) + raw + f"\r\n--{boundary}--\r\n".encode("utf-8")
    req = Request(
        settings.get("endpoint") or DEFAULT_WHISPER_SETTINGS["endpoint"],
        data=body,
        method="POST",
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
    )
    try:
        with urlopen(req, timeout=60, context=whisper_ssl_context()) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except HTTPError as exc:
        raise ValueError(f"transcription endpoint returned HTTP {exc.code}") from exc
    except URLError as exc:
        reason = getattr(exc, "reason", exc)
        raise ValueError(f"transcription endpoint unreachable: {reason}") from exc
    text = payload.get("text") if isinstance(payload, dict) else None
    if not isinstance(text, str) or not text.strip():
        raise ValueError("empty transcript")
    return text.strip()


# --- BC-056: remote access (Tailscale) and request guard ---------------------

ACCESS_TOKEN_FILE = os.path.join(BASE_DIR, ".access_token")
TOKEN_COOKIE = "bmad_comms_token"
LOCAL_HOSTNAMES = ("127.0.0.1", "localhost", "::1")


def read_access_token(path: str = ACCESS_TOKEN_FILE) -> str:
    try:
        with open(path, encoding="utf-8") as fh:
            return fh.read().strip()
    except OSError:
        return ""


def ensure_access_token(rotate: bool = False, path: str = ACCESS_TOKEN_FILE) -> str:
    token = "" if rotate else read_access_token(path)
    if not token:
        token = secrets.token_urlsafe(16)
        tmp = f"{path}.tmp.{os.getpid()}"
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(token + "\n")
        os.chmod(tmp, 0o600)
        os.replace(tmp, path)
    return token


def _host_name(host_header: str) -> str:
    host = (host_header or "").strip().lower()
    if host.startswith("["):
        return host[1:].split("]", 1)[0]
    return host.rsplit(":", 1)[0] if host.count(":") == 1 else host


def cmd_serve(args: argparse.Namespace) -> int:
    class Handler(BaseHTTPRequestHandler):
        server_version = "bmad-comms"

        def log_message(self, fmt, *margs):  # keep server.log quiet unless errors
            return

        def _cors(self):
            # BC-056: no wildcard CORS. Only a comms.html opened as a file
            # (Origin "null") on this Mac may call the API cross-origin.
            if self.headers.get("Origin") == "null" and self._loopback_client():
                self.send_header("Access-Control-Allow-Origin", "null")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")

        def _loopback_client(self) -> bool:
            ip = str(self.client_address[0])
            return ip in ("127.0.0.1", "::1") or ip.startswith("::ffff:127.")

        def _token_from_request(self, parsed) -> tuple[str, bool]:
            q = parse_qs(parsed.query).get("token", [""])[0]
            if q:
                return q, True
            auth = self.headers.get("Authorization") or ""
            if auth.startswith("Bearer "):
                return auth[7:].strip(), False
            for part in (self.headers.get("Cookie") or "").split(";"):
                name, _, value = part.strip().partition("=")
                if name == TOKEN_COOKIE:
                    return value, False
            return "", False

        def _deny(self, code: int, message: str):
            body = (
                "<!DOCTYPE html><meta name=viewport content='width=device-width'>"
                f"<title>bmad-comms</title><p style='font:16px system-ui;margin:2em'>{message}</p>"
            ).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _guard(self, parsed) -> bool:
            """Allow this Mac's own page, or another device that has the token.

            Rejects requests that another website's page makes (Origin
            mismatch) and DNS-rebinding requests (a non-local Host header
            without the token). Returns False after sending the refusal.
            """
            host = self.headers.get("Host") or ""
            origin = self.headers.get("Origin")
            # BC-064: `tailscale serve` (https) proxies from this Mac, so the
            # client looks local; its forwarding headers mark it as remote,
            # and the public host it was asked for may be X-Forwarded-Host.
            forwarded = any(self.headers.get(h) for h in (
                "X-Forwarded-For", "X-Forwarded-Host", "Forwarded", "Tailscale-User-Login"))
            hosts = {host.lower()}
            if forwarded and self.headers.get("X-Forwarded-Host"):
                hosts.add(self.headers.get("X-Forwarded-Host").split(",")[0].strip().lower())
            if origin and origin != "null" and urlparse(origin).netloc.lower() not in hosts:
                self._deny(403, "Requests from other websites are refused.")
                return False
            if origin == "null" and not self._loopback_client():
                self._deny(403, "Refused.")
                return False
            if self._loopback_client() and not forwarded and _host_name(host) in LOCAL_HOSTNAMES:
                return True
            expected = read_access_token()
            given, from_query = self._token_from_request(parsed)
            if not expected or not given or not hmac.compare_digest(given, expected):
                reason = "no token on server" if not expected else (
                    "no token or cookie sent" if not given else "wrong token")
                print(
                    f"{now_iso()} refused {self.command} {parsed.path} from "
                    f"{self.client_address[0]} (Host {host!r}): {reason}",
                    file=sys.stderr, flush=True,
                )
                self._deny(
                    403,
                    "This chat needs its access link. On the Mac, run "
                    "<code>bridge.py remote --show</code> and open the link it prints.",
                )
                return False
            if from_query and self.command == "GET":
                # Keep the token in a cookie and drop it from the address bar.
                self.send_response(303)
                self.send_header(
                    "Set-Cookie",
                    f"{TOKEN_COOKIE}={given}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000"
                    + ("; Secure" if (self.headers.get("X-Forwarded-Proto") or "").lower() == "https" else ""),
                )
                self.send_header("Location", parsed.path or "/")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return False
            return True

        def _json(self, payload, code=200):
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self._cors()
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def _html(self, code=200):
            try:
                with open(HTML_FILE, "rb") as fh:
                    body = fh.read()
            except OSError:
                body = b"<h1>comms.html is missing</h1>"
                code = 500
            self.send_response(code)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self._cors()
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_OPTIONS(self):
            if not self._guard(urlparse(self.path)):
                return
            self.send_response(204)
            self._cors()
            self.end_headers()

        def do_GET(self):
            parsed = urlparse(self.path)
            if not self._guard(parsed):
                return
            if parsed.path in ("/", "/index.html", "/comms.html"):
                self._html()
                return
            if parsed.path.startswith("/attachments/"):
                filename = unquote(parsed.path[len("/attachments/") :])
                base = os.path.realpath(ATTACHMENTS_DIR)
                path = os.path.realpath(os.path.join(ATTACHMENTS_DIR, filename))
                if (
                    not filename
                    or os.path.basename(filename) != filename
                    or filename in (".", "..")
                    or not path.startswith(base + os.sep)
                    or not os.path.isfile(path)
                ):
                    self._json({"error": "not found"}, code=404)
                    return
                try:
                    with open(path, "rb") as fh:
                        body = fh.read()
                except OSError:
                    self._json({"error": "not found"}, code=404)
                    return
                ext = os.path.splitext(filename)[1].lower()
                mime = EXT_MIMES.get(ext, "application/octet-stream")
                self.send_response(200)
                self.send_header("Content-Type", mime)
                self.send_header("X-Content-Type-Options", "nosniff")
                self.send_header("Cache-Control", "no-store")
                self._cors()
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            if parsed.path == "/api/health":
                self._json(
                    {
                        "ok": True,
                        "bridge_dir": BASE_DIR,
                        "port": self.server.server_port,
                        "workspace": bridge_workspace(),
                    }
                )
                return
            if parsed.path == "/api/state":
                self._json(state_with_context())
                return
            if parsed.path == "/api/machine":
                self._json(machine_stats())
                return
            if parsed.path == "/api/usage":
                self._json(read_claude_usage())
                return
            if parsed.path == "/api/whisper-settings":
                self._json(public_whisper_settings(read_whisper_settings()))
                return
            if parsed.path == "/api/terminal-target":
                self._json(terminal_target_status())
                return
            if parsed.path == "/api/chat-terminals":
                self._json({"ids": read_chat_terminals()})
                return
            if parsed.path == "/api/transcripts":
                self._json(read_transcripts())
                return
            if parsed.path == "/api/secrets":
                # Only the names the page asks for, and only values already saved (#105).
                wanted = [n for n in (parse_qs(parsed.query).get("names", [""])[0]).split(",")
                          if SECRET_NAME_RE.match(n)][:50]
                stored = read_secrets()
                self._json({n: stored[n] for n in wanted if n in stored})
                return
            if parsed.path == "/api/log":
                qs = parse_qs(parsed.query)
                try:
                    since = int(qs.get("since", ["0"])[0])
                except ValueError:
                    since = 0
                entries = [
                    e for e in read_log() if int(e.get("seq", 0) or 0) > since
                ]
                self._json(entries)
                return
            self._json({"error": "not found"}, code=404)

        def _read_json(self, max_bytes: int):
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = 0
            if length <= 0 or length > max_bytes:
                return None, "invalid body size"
            try:
                payload = json.loads(self.rfile.read(length).decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                return None, "invalid JSON"
            if not isinstance(payload, dict):
                return None, "JSON object expected"
            return payload, None

        def do_POST(self):
            parsed = urlparse(self.path)
            if not self._guard(parsed):
                return
            if parsed.path == "/api/attach":
                payload, err = self._read_json(MAX_ATTACH_BODY_BYTES)
                if err:
                    code = 413 if err == "invalid body size" else 400
                    self._json({"error": err}, code=code)
                    return
                try:
                    meta = save_attachment(
                        payload.get("name") or "attachment",
                        payload.get("mime") or "",
                        payload.get("data"),
                    )
                except ValueError as exc:
                    self._json({"error": str(exc)}, code=400)
                    return
                self._json(meta)
                return
            if parsed.path == "/api/whisper-settings":
                payload, err = self._read_json(20_000)
                if err:
                    self._json({"error": err}, code=400)
                    return
                try:
                    settings = write_whisper_settings(payload)
                except ValueError as exc:
                    self._json({"error": str(exc)}, code=400)
                    return
                except OSError as exc:
                    self._json({"error": str(exc)}, code=500)
                    return
                self._json(public_whisper_settings(settings))
                return
            if parsed.path == "/api/terminal-target":
                payload, err = self._read_json(20_000)
                if err:
                    self._json({"error": err}, code=400)
                    return
                try:
                    write_terminal_target(str(payload.get("target") or ""))
                except ValueError as exc:
                    self._json({"error": str(exc)}, code=400)
                    return
                except OSError as exc:
                    self._json({"error": str(exc)}, code=500)
                    return
                self._json(terminal_target_status())
                return
            if parsed.path == "/api/terminal/new":
                try:
                    info = create_desktop_shell()
                except ValueError as exc:
                    self._json({"error": str(exc)}, code=400)
                    return
                except OSError as exc:
                    self._json({"error": str(exc)}, code=500)
                    return
                self._json(info)
                return
            if parsed.path == "/api/tts":
                payload, err = self._read_json(20_000)
                if err:
                    self._json({"error": err}, code=400)
                    return
                try:
                    audio = synthesize_speech(
                        str(payload.get("text") or ""),
                        str(payload.get("voice") or DEFAULT_WHISPER_SETTINGS["ttsVoice"]),
                        payload.get("rate") or 0,
                    )
                except ValueError as exc:
                    self._json({"error": str(exc)}, code=400)
                    return
                except TtsError as exc:
                    self._json({"error": str(exc)}, code=exc.status)
                    return
                self.send_response(200)
                self.send_header("Content-Type", "audio/mpeg")
                self.send_header("Cache-Control", "no-store")
                self._cors()
                self.send_header("Content-Length", str(len(audio)))
                self.end_headers()
                self.wfile.write(audio)
                return
            if parsed.path == "/api/transcribe":
                payload, err = self._read_json(MAX_AUDIO_BYTES * 2)
                if err:
                    code = 413 if err == "invalid body size" else 400
                    self._json({"error": err}, code=code)
                    return
                try:
                    raw = base64.b64decode(payload.get("data") or "", validate=True)
                    text = transcribe_audio(str(payload.get("mime") or "audio/webm"), raw)
                except (ValueError, binascii.Error) as exc:
                    self._json({"error": str(exc)}, code=400)
                    return
                entry = add_transcript(text) if text.strip() else None
                self._json({"text": text, "transcript": entry})
                return
            if parsed.path == "/api/transcripts":
                payload, err = self._read_json(200_000)
                if err:
                    self._json({"error": err}, code=400)
                    return
                try:
                    entries = change_transcripts(
                        str(payload.get("action") or ""),
                        str(payload.get("id") or ""),
                        payload.get("text"),
                    )
                except ValueError as exc:
                    self._json({"error": str(exc)}, code=400)
                    return
                self._json(entries)
                return
            if parsed.path == "/api/clear":
                payload, err = self._read_json(20_000)
                if err:
                    self._json({"error": err}, code=400)
                    return
                try:
                    record = clear_participant("user", str(payload.get("participant") or ""))
                except ValueError as exc:
                    self._json({"error": str(exc)}, code=400)
                    return
                self._json(record)
                return
            if parsed.path != "/api/send":
                self._json({"error": "not found"}, code=404)
                return
            payload, err = self._read_json(1_000_000)
            if err:
                self._json({"error": err}, code=400)
                return
            attachments = (
                payload.get("attachments")
                if isinstance(payload.get("attachments"), list)
                else []
            )
            try:
                record = record_message(
                    sender="user",
                    recipient=payload.get("to") or "all",
                    status=payload.get("status") or "message",
                    message=payload.get("message"),
                    details=payload.get("details")
                    if isinstance(payload.get("details"), dict)
                    else {},
                    module=payload.get("module"),
                    action=payload.get("action"),
                    reply_to=payload.get("reply_to")
                    if isinstance(payload.get("reply_to"), int)
                    else None,
                    attachments=attachments,
                    via="page",
                )
            except ValueError as exc:
                self._json({"error": str(exc)}, code=400)
                return
            self._json(record)
            return

    ThreadingHTTPServer.allow_reuse_address = True
    try:
        httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    except OSError as exc:
        print(f"Failed to bind {args.host}:{args.port}: {exc}", file=sys.stderr)
        return 2
    # BC-056: extra listeners, e.g. this Mac's Tailscale address. Requests
    # that reach them need the access token (see _guard).
    extra = []
    for host in args.also_host or []:
        try:
            extra_httpd = ThreadingHTTPServer((host, httpd.server_port), Handler)
        except OSError as exc:
            print(f"Failed to bind {host}:{httpd.server_port}: {exc}", file=sys.stderr)
            continue
        threading.Thread(target=extra_httpd.serve_forever, daemon=True).start()
        extra.append(extra_httpd)
        print(f"bmad-comms server also on http://{host}:{httpd.server_port}", flush=True)
    print(
        f"bmad-comms server: http://{args.host}:{httpd.server_port} "
        f"(bridge_dir={BASE_DIR})",
        flush=True,
    )
    threading.Thread(target=_context_loop, daemon=True).start()
    if is_temporary_bridge():
        threading.Thread(target=_archive_loop, daemon=True).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
        for extra_httpd in extra:
            extra_httpd.server_close()
    return 0


# BC-083: other devices reach every chat through the hub, with one token.
HUB_HOME = os.path.join(PERSISTENT_ROOT, "hub")


def hub_chat_path(port) -> str:
    """This chat's path on the hub ("c/<folder>/"): ask the hub, which also
    knows the id of a second folder with the same name; else the folder name."""
    try:
        with urlopen(f"http://127.0.0.1:{port}/api/chats", timeout=3) as resp:
            chats = json.loads(resp.read().decode("utf-8")).get("chats") or []
        for chat in chats:
            if os.path.realpath(str(chat.get("bridge_dir") or "")) == os.path.realpath(BASE_DIR):
                return str(chat.get("path") or "")
    except (OSError, ValueError, AttributeError):
        pass
    return f"c/{quote(os.path.basename(BASE_DIR), safe='')}/"


def cmd_remote(args: argparse.Namespace) -> int:
    """Show the remote access link, copy it, or rotate its token (BC-056).
    A chat with its own remote access (`.remote_access`) uses its own token
    and port; otherwise the link goes through the hub (BC-083)."""
    own = os.path.join(BASE_DIR, ".remote_access")
    via_hub = not os.path.exists(own)
    try:
        with open(os.path.join(HUB_HOME, "remote.json") if via_hub else own, encoding="utf-8") as fh:
            remote = json.load(fh)
    except (OSError, json.JSONDecodeError):
        print(
            "Remote access is off. Turn it on with: python3 <skill>/scripts/setup_comms.py "
            f"--bridge-dir {BASE_DIR} --workspace <workspace> --session <session> --remote tailscale",
            file=sys.stderr,
        )
        return 2
    if via_hub:
        os.makedirs(HUB_HOME, mode=0o700, exist_ok=True)
        token = ensure_access_token(rotate=args.rotate, path=os.path.join(HUB_HOME, ".access_token"))
    else:
        token = ensure_access_token(rotate=args.rotate)
    port = remote.get("port")
    path = hub_chat_path(port) if via_hub else ""
    # The IP link works even when a phone does not use Tailscale's MagicDNS.
    ip_link = f"http://{remote.get('ip')}:{port}/{path}?token={token}"
    name_link = f"http://{remote['dns']}:{port}/{path}?token={token}" if remote.get("dns") else ""
    # BC-064: with https on, the https link comes first (recording needs it).
    https_link = (f"https://{remote['dns']}/{path}?token={token}"
                  if remote.get("mode") == "tailscale-https" and remote.get("dns") else "")
    if args.copy:
        first = https_link or ip_link
        subprocess.run(["pbcopy"], input=first, text=True, check=False)
        print(f"Copied the {'https' if https_link else 'IP'} link to the clipboard "
              "(Universal Clipboard can paste it on your iPhone).")
    if args.show or not args.copy:
        if https_link:
            print(https_link)
        print(ip_link)
        if name_link:
            print(name_link)
    if args.rotate:
        print("New token" + (" for the hub (every chat)" if via_hub else "")
              + ": links and phones that used the old one must open the new link.")
    return 0


OWNER_FLAG_HELP = "Only for the owner typing in a terminal: allow --from user (agents never use this)"


def refuse_user_impersonation(args: argparse.Namespace) -> str | None:
    """BC-062: agents send as their own id. `--from user` on the command line
    needs --owner, and such records are tagged via=terminal for the page."""
    if getattr(args, "sender", None) == "user" and not getattr(args, "owner", False):
        return ("--from user is the owner's identity. Agents send, kick and spawn as their own id "
                "(e.g. --from orchestrator). If you are the owner typing in a terminal, add --owner.")
    return None


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="bmad-comms multi-agent bridge")
    sub = parser.add_subparsers(dest="command", required=True)

    p_init = sub.add_parser("init", help="Initialize state.json and log.jsonl")
    p_init.add_argument("--session", default="bmad-comms")
    p_init.add_argument("--force", action="store_true")
    p_init.set_defaults(func=cmd_init)

    p_join = sub.add_parser("join", help="Register/resume an agent and announce it")
    p_join.add_argument("--as", dest="role", required=True)
    p_join.add_argument(
        "--kind",
        default=None,
        help="Participant kind when --as is an instance id (e.g. --as fixer-3.2 --kind fixer)",
    )
    p_join.add_argument("--name", default=None)
    p_join.add_argument("--workspace", default=None)
    p_join.add_argument("--status", default="listening")
    p_join.add_argument("--json", action="store_true", help=JSON_FLAG_HELP)
    p_join.set_defaults(func=cmd_join)

    p_rename = sub.add_parser("rename", help="Change a participant's display name (e.g. a new BMAD hat)")
    p_rename.add_argument("participant", help="Participant id, e.g. orchestrator")
    p_rename.add_argument("--name", required=True, help="New name, e.g. 'Winston (architect)'")
    p_rename.add_argument("--from", dest="sender", default=None, help="Who renames (default: the participant itself)")
    p_rename.add_argument("--owner", action="store_true", help=OWNER_FLAG_HELP)
    p_rename.add_argument("--json", action="store_true", help=JSON_FLAG_HELP)
    p_rename.set_defaults(func=cmd_rename)

    p_leave = sub.add_parser("leave", help="Mark an agent offline and announce it")
    p_leave.add_argument("--as", dest="role", required=True)
    p_leave.add_argument("--message", default=None)
    p_leave.add_argument("--json", action="store_true", help=JSON_FLAG_HELP)
    p_leave.set_defaults(func=cmd_leave)

    p_send = sub.add_parser("send", help="Atomically write the next message")
    p_send.add_argument("--from", dest="sender", required=True)
    p_send.add_argument("--owner", action="store_true", help=OWNER_FLAG_HELP)
    p_send.add_argument(
        "--to",
        dest="recipient",
        default="all",
        help="Recipient: all, user, a role, or comma-separated roles (e.g. fixer,tester)",
    )
    p_send.add_argument("--status", default="message")
    p_send.add_argument("--module", default=None)
    p_send.add_argument("--action", default=None)
    p_send.add_argument("--reply-to", dest="reply_to", type=int, default=None)
    p_send.add_argument("--message", required=True)
    p_send.add_argument("--details", default=None, help="JSON object string")
    p_send.add_argument("--session", default=None)
    p_send.add_argument("--json", action="store_true", help=JSON_FLAG_HELP)
    p_send.add_argument("--working", default=None, metavar="WHAT",
                        help="Also show this on your card as what you're working on")
    p_send.set_defaults(func=cmd_send)

    p_working = sub.add_parser(
        "working", help="Show on your card what you're working on (cleared by done/answer/... or --clear)")
    p_working.add_argument("text", nargs="?", default="", help="What you're doing, in a few words")
    p_working.add_argument("--as", dest="role", required=True)
    p_working.add_argument("--clear", action="store_true", help="Clear the note")
    p_working.set_defaults(func=cmd_working)

    p_read = sub.add_parser("read", help="Print participants and the latest message (--json: all of state.json)")
    p_read.add_argument("--json", action="store_true", help="Print the whole state.json")
    p_read.set_defaults(func=cmd_read)

    p_agents = sub.add_parser("agents", help="Print the agent roster")
    p_agents.set_defaults(func=cmd_agents)

    p_path = sub.add_parser(
        "path",
        help="Print the bridge directory (or a subdir with --mkdir, e.g. artifacts)",
    )
    p_path.add_argument(
        "--mkdir",
        default=None,
        help="Relative subdirectory inside the bridge dir to create and print",
    )
    p_path.set_defaults(func=cmd_path)

    p_mcp = sub.add_parser("mcp-config", help=argparse.SUPPRESS)
    p_mcp.add_argument("--kind", required=True)
    p_mcp.add_argument("--workspace", required=True)
    p_mcp.set_defaults(func=cmd_mcp_config)

    p_clear = sub.add_parser(
        "clear",
        help="Remove a participant from the sidebar and archive its messages",
    )
    p_clear.add_argument("participant", help="Exact participant id, e.g. fixer or fixer-3.2")
    p_clear.add_argument("--owner", action="store_true", help=OWNER_FLAG_HELP)
    p_clear.add_argument("--from", dest="sender", default="sys-admin",
                         help="Who clears: orchestrator, sys-admin, or user")
    p_clear.set_defaults(func=cmd_clear)

    p_clean = sub.add_parser(
        "clean",
        help="Empty finished-story artifact, screenshot, or tmp folders (dry run without --yes)",
    )
    p_clean.add_argument("--role", default=None, help="artifacts/<role>/ to empty, or 'all'")
    p_clean.add_argument("--task", default=None, help="Only artifacts/<role>/<task>/")
    p_clean.add_argument("--screenshots", action="store_true", help="Empty screenshots/")
    p_clean.add_argument("--tmp", action="store_true", help="Empty tmp/")
    p_clean.add_argument("--yes", action="store_true", help="Delete (default lists only)")
    p_clean.set_defaults(func=cmd_clean)

    def add_spawn_options(p):
        p.add_argument("--name", default=None, help="Display name, e.g. 'Amelia (story 7.3)'")
        p.add_argument("--kind", default=None, help="Role kind (fixer, tester, orchestrator, sys-admin, ...)")
        p.add_argument("--workspace", default=None, help="Folder the new agent works in (default: cwd)")
        p.add_argument("--terminal", default=None, choices=SPAWN_TERMINAL_CHOICES,
                       help="auto (default): the chat's Terminals setting (desktop app when it is "
                            "running, else iTerm/Terminal); electron: the desktop app; "
                            "iterm: iTerm; terminal: Terminal.app")
        p.add_argument("--iterm-window", default="chat", choices=ITERM_WINDOW_MODES,
                       help="iTerm: chat = a new tab in this chat's window (default); new = a new window")
        p.add_argument("--cli", default="auto", choices=("auto",) + AGENT_CLIS,
                       help="auto (default): testers in Cursor, developers in Claude, others balanced; "
                            "claude = Claude Code; cursor = the Cursor CLI agent")
        p.add_argument("--permission-mode", default=None, help="Passed to claude --permission-mode")
        p.add_argument("--effort", default=None, choices=SPAWN_EFFORTS,
                       help="Claude only: passed to claude --effort (low, medium, high, xhigh, max)")
        p.add_argument("--owner", action="store_true", help=OWNER_FLAG_HELP)
        p.add_argument("--from", dest="sender", default="orchestrator",
                       help="Who does it: you (any agent in this chat, when the user asks), or user")
        p.add_argument("--dry-run", action="store_true", help="Print the plan; change nothing")

    p_spawn = sub.add_parser("spawn", help="Open a new terminal with a fresh Claude agent that joins this chat")
    p_spawn.add_argument("participant", help="Participant id for the new agent, e.g. fixer-7.3")
    p_spawn.add_argument("--handover", default=None, help="Absolute path of a handover file for it to read")
    add_spawn_options(p_spawn)
    p_spawn.set_defaults(func=cmd_spawn)

    p_swap = sub.add_parser("swap", help="Swap heads: replace a participant with a fresh agent")
    p_swap.add_argument("old", help="Participant id to replace")
    p_swap.add_argument("--new-id", default=None, help="Id for the new agent (default: same id)")
    p_swap.add_argument("--handover", default=None, help="Handover file inside the bridge dir")
    p_swap.add_argument("--keep-messages", action="store_true", help="Kick only; do not clear its messages")
    p_swap.add_argument("--clean", action="store_true", help="Delete artifacts/<old>/ after keeping the handover")
    p_swap.add_argument("--now", action="store_true", help="Do not ask the old agent for its handover first")
    add_spawn_options(p_swap)
    p_swap.set_defaults(func=cmd_swap)

    p_kick = sub.add_parser("kick", help="Kick another agent: ask for its handover, disconnect it, close its tab")
    p_kick.add_argument("participant", help="Participant id to kick")
    p_kick.add_argument("--from", dest="sender", required=True, help="You (the agent doing the kick)")
    p_kick.add_argument("--owner", action="store_true", help=OWNER_FLAG_HELP)
    p_kick.add_argument("--reason", default="", help="Why, shown in the chat")
    p_kick.add_argument("--now", action="store_true",
                        help="Kick at once; if it left no handover, write one from the chat log")
    p_kick.add_argument("--no-handover", action="store_true", help="Kick at once and write no handover")
    p_kick.set_defaults(func=cmd_kick)

    p_stop = sub.add_parser("stop-chat", help="Stop this chat and free its memory: handovers, kick everyone, stop its servers (BC-084)")
    p_stop.add_argument("--from", dest="sender", required=True, help="You: the user (with --owner), orchestrator or sys-admin")
    p_stop.add_argument("--owner", action="store_true", help=OWNER_FLAG_HELP)
    p_stop.add_argument("--now", action="store_true", help="Do not wait for handovers; write them from the chat log")
    p_stop.add_argument("--wait", type=int, default=0, metavar="SECONDS",
                        help="Wait up to this long for handovers, then go on with log-built ones (default: ask and return)")
    p_stop.add_argument("--keep-servers", action="store_true", help="List the servers left running in the chat's folders, but do not stop them")
    p_stop.add_argument("--via", choices=("terminal", "page"), default="terminal", help=argparse.SUPPRESS)
    p_stop.set_defaults(func=cmd_stop_chat)

    p_reopen = sub.add_parser("reopen", help="Clear the stopped mark (setup_comms.py runs this)")
    p_reopen.set_defaults(func=cmd_reopen)

    p_remember = sub.add_parser("remember", help="Save a note to the team memory under ~/.bmad-comms")
    p_remember.add_argument("text", help="One line to keep")
    p_remember.add_argument("--from", dest="sender", required=True, help="You")
    p_remember.add_argument("--owner", action="store_true", help=OWNER_FLAG_HELP)
    p_remember.add_argument("--core", action="store_true",
                            help="A standing rule or decision: add it to MEMORY.md, which every agent loads at join")
    p_remember.set_defaults(func=cmd_remember)

    p_secret = sub.add_parser(
        "secret",
        help="Save a login or key for the owner without putting it in the chat: write {{secret:<name>}} in the message",
    )
    p_secret.add_argument("action", choices=("set", "generate", "list", "rm"))
    p_secret.add_argument("name", nargs="?", default=None,
                          help="Letters, digits, . - _ (set reads from a hidden prompt, --from-file, or stdin; generate makes a random value)")
    p_secret.add_argument("--from-file", dest="from_file", default=None, metavar="PATH",
                          help="set: read the value from an owner-only file (mode 0600); the value is never printed")
    p_secret.set_defaults(func=cmd_secret)

    p_wt = sub.add_parser(
        "worktree",
        help="Give this chat its own git worktree of a repo, so it never switches branches in the owner's checkout (#106)",
    )
    p_wt.add_argument("action", choices=("add", "list", "remove", "env-sync"))
    p_wt.add_argument("target", nargs="?", default=None, help="remove / env-sync: the worktree path or folder name")
    p_wt.add_argument("--repo", default=None, help="add: the repo (default: this chat's workspace)")
    p_wt.add_argument("--mode", choices=WORKTREE_MODES, default="chat",
                      help="chat: inside this chat's folder (default); local: work in the owner's checkout, no worktree; "
                           "container: next to the main checkout in --container <folder>, named after the branch")
    p_wt.add_argument("--container", default=None, help="container mode: the folder that holds the worktrees")
    p_wt.add_argument("--branch", default=None, help="Branch for the worktree (default in chat mode: chat/<this chat's folder>)")
    p_wt.add_argument("--base", default=None, help="Start the new branch here (default: the remote's default branch)")
    p_wt.add_argument("--name", default=None, help="container mode: folder name (default: the branch name)")
    p_wt.add_argument("--no-env", action="store_true", help="add: do not copy the gitignored .env* files")
    p_wt.add_argument("--force", action="store_true", help="remove: even with uncommitted changes")
    p_wt.set_defaults(func=cmd_worktree)

    p_recall = sub.add_parser("recall", help="Search the team memory and daily notes")
    p_recall.add_argument("terms", nargs="+", help="Words that must all appear on the line")
    p_recall.add_argument("--limit", type=int, default=30)
    p_recall.set_defaults(func=cmd_recall)

    p_archive = sub.add_parser("archive", help="Copy a /tmp chat's log and handovers to ~/.bmad-comms/archive/")
    p_archive.set_defaults(func=cmd_archive)

    p_machine = sub.add_parser("machine", help="CPU, GPU, memory, disk and agent load of this Mac, with any threshold that is crossed (sys-admin runs this)")
    p_machine.add_argument("--json", action="store_true", help="Print everything as JSON")
    p_machine.set_defaults(func=cmd_machine)

    p_usage = sub.add_parser("usage", help="Agents running per CLI, Claude tokens today, and the next --cli auto picks")
    p_usage.set_defaults(func=cmd_usage)

    p_status = sub.add_parser("status-line", help=argparse.SUPPRESS)
    p_status.add_argument("--then", default="")
    p_status.set_defaults(func=cmd_status_line)
    p_close = sub.add_parser("close-tabs", help=argparse.SUPPRESS)
    p_close.add_argument("--delay", type=int, default=15)
    p_close.add_argument("--targets", required=True)
    p_close.set_defaults(func=cmd_close_tabs)

    p_log = sub.add_parser("log", help="Print messages, one short line each (--json: full JSONL)")
    p_log.add_argument("--tail", type=int, default=10)
    p_log.add_argument("--since", type=int, default=None)
    p_log.add_argument("--seq", type=int, default=None, help="Print one full message")
    p_log.add_argument("--json", action="store_true", help="Print full records as JSONL")
    p_log.set_defaults(func=cmd_log)

    p_hb = sub.add_parser("heartbeat", help="Update an agent's last_seen")
    p_hb.add_argument("--as", dest="role", required=True)
    p_hb.add_argument("--name", default=None)
    p_hb.add_argument("--workspace", default=None)
    p_hb.add_argument("--status", default=None)
    p_hb.set_defaults(func=cmd_heartbeat)

    p_wait = sub.add_parser("wait", help="Poll state.json/log until a message for you")
    p_wait.add_argument("--as", dest="as_agent", required=True)
    p_wait.add_argument("--since", type=int, default=None)
    p_wait.add_argument(
        "--statuses",
        default=None,
        help="Comma-separated statuses to accept (default: any except heartbeat)",
    )
    p_wait.add_argument(
        "--from",
        dest="from_agents",
        default=None,
        help="Comma-separated sender roles to accept (e.g. user,orchestrator)",
    )
    p_wait.add_argument("--timeout", type=float, default=86400.0)
    p_wait.add_argument("--interval", type=float, default=1.0)
    p_wait.add_argument(
        "--compact",
        action="store_true",
        help="Print the returned record as one compact JSON line (useful with Monitor)",
    )
    p_wait.set_defaults(func=cmd_wait)

    p_serve = sub.add_parser("serve", help="Serve the local chat UI and API (loopback)")
    p_serve.add_argument("--host", default="127.0.0.1")
    p_serve.add_argument("--port", type=int, default=8765)
    p_serve.add_argument("--also-host", action="append", default=[],
                         help="Also listen on this address (needs the access token), e.g. a Tailscale IP")
    p_serve.set_defaults(func=cmd_serve)

    p_remote = sub.add_parser("remote", help="Show or copy the Tailscale link for other devices (contains a secret token)")
    p_remote.add_argument("--show", action="store_true", help="Print the link (default)")
    p_remote.add_argument("--copy", action="store_true", help="Copy the link to the clipboard")
    p_remote.add_argument("--rotate", action="store_true", help="Make a new token; old links stop working")
    p_remote.set_defaults(func=cmd_remote)

    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    problem = refuse_user_impersonation(args)
    if problem:
        print(problem, file=sys.stderr)
        return 2
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
