#!/usr/bin/env python3
"""One page for every bmad-comms chat (BC-083).

The hub is one small server on a fixed port (8764) that lists every chat
(the folders discovery finds in ~/.bmad-comms and /tmp) and serves each
chat's own page under /c/<folder>/ by proxying to that chat's server,
starting the server first if it is down. With remote access on, only the
hub listens on this Mac's Tailscale address, with one token; chat servers
stay on 127.0.0.1. setup_comms.py starts the hub and reuses it.

    python3 hub.py serve [--port 8764] [--also-host <tailscale ip>]
    python3 hub.py chats          # print the chat list
    python3 hub.py ensure [--port 8764]   # reuse or start the hub (used by setup and the desktop app)

Routes:
    GET  /                      the hub page (list of chats)
    GET  /api/chats             the chat list as JSON ({"hub": true, "chats": [...]})
    GET  /hub/health            {"ok": true, "hub": true, ...} (setup checks it)
    *    /c/<folder>/<path>     that chat's page and API (proxied)
    *    /api/..., /attachments/...
                                older chat pages call these from the root;
                                the Referer's /c/<folder>/ picks the chat
"""

from __future__ import annotations

import argparse
import hashlib
import hmac
import http.client
import json
import os
import secrets
import subprocess
import sys
import threading
import time
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, quote, unquote, urlparse

SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, SCRIPTS_DIR)

import setup_comms as sc  # noqa: E402  discovery and chat-server start live there

DEFAULT_PORT = 8764
HUB_HOME = os.path.join(sc.PERSISTENT_ROOT, "hub")
HUB_PAGE = os.path.join(SCRIPTS_DIR, "comms", "hub", "index.html")
TOKEN_COOKIE = "bmad_comms_hub_token"
LOCAL_HOSTNAMES = ("127.0.0.1", "localhost", "::1")
FORWARD_HEADERS = ("X-Forwarded-For", "X-Forwarded-Host", "Forwarded", "Tailscale-User-Login")
ONLINE_SECONDS = 45  # the chat page's isOnline
BUSY_SECONDS = 300  # the chat page's isBusy
GONE_STATUSES = ("offline", "kicked")
PROXY_TIMEOUT = 180  # transcription can take a while
MAX_BODY = 60 * 1024 * 1024
STATE_TIMEOUT = 0.8
LEGACY_PREFIXES = ("/api/", "/attachments/")


# ---------------------------------------------------------------- chats


def default_roots() -> list[str]:
    """~/.bmad-comms and /tmp, or the folders in BMAD_COMMS_CHAT_ROOTS
    (separated by ":"), e.g. to try the hub on scratch chats only."""
    env = [p for p in os.environ.get("BMAD_COMMS_CHAT_ROOTS", "").split(os.pathsep) if p]
    return [os.path.abspath(os.path.expanduser(p)) for p in env] or [sc.PERSISTENT_ROOT, "/tmp"]


def find_chats(roots: list[str] | None = None) -> list[dict]:
    """Every chat folder (state.json and bridge.py) with a unique id: its folder name, or for a second
    folder of the same name (an older /tmp chat), `<root>-<name>`."""
    chats: list[dict] = []
    ids: set[str] = set()
    seen: set[str] = set()
    for root in roots or default_roots():
        for path in sorted(sc.iter_bridge_dirs([root])):
            if not os.path.isfile(os.path.join(path, "bridge.py")):
                continue
            real = os.path.realpath(path)
            if real in seen:
                continue
            seen.add(real)
            name = os.path.basename(path)
            cid = name
            if cid in ids:
                cid = f"{os.path.basename(root.rstrip('/')).lstrip('.') or 'root'}-{name}"
            n = 2
            base = cid
            while cid in ids:
                cid = f"{base}-{n}"
                n += 1
            ids.add(cid)
            chats.append({"id": cid, "bridge_dir": path})
    return chats


def chat_id(bridge_dir: str, roots: list[str] | None = None) -> str:
    real = os.path.realpath(bridge_dir)
    for chat in find_chats(roots):
        if os.path.realpath(chat["bridge_dir"]) == real:
            return chat["id"]
    return os.path.basename(bridge_dir.rstrip("/"))


def _read_json(path: str) -> dict:
    try:
        with open(path, encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _fetch_json(port: int, path: str) -> dict | None:
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=STATE_TIMEOUT)
    try:
        conn.request("GET", path, headers={"Host": f"127.0.0.1:{port}"})
        resp = conn.getresponse()
        if resp.status != 200:
            return None
        data = json.loads(resp.read().decode("utf-8"))
        return data if isinstance(data, dict) else None
    except (OSError, ValueError, http.client.HTTPException):
        return None
    finally:
        conn.close()


def _age(iso: str, now: float) -> float:
    try:
        return now - datetime.fromisoformat(str(iso).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return float("inf")


def agent_counts(state: dict) -> dict:
    """Online, working and offline agents, by the chat page's card rules."""
    now = time.time()
    counts = {"online": 0, "working": 0, "offline": 0}
    for role, agent in (state.get("agents") or {}).items():
        if role == "user" or not isinstance(agent, dict) or agent.get("status") == "kicked":
            continue
        status = agent.get("status")
        age = _age(agent.get("last_seen") or "", now)
        note = agent.get("working") if status not in GONE_STATUSES else None
        if isinstance(note, dict) or (status == "active" and age < BUSY_SECONDS):
            counts["working"] += 1
        elif status == "listening" and age < ONLINE_SECONDS:
            counts["online"] += 1
        else:
            counts["offline"] += 1
    return counts


def server_port(bridge_dir: str) -> int | None:
    text = sc.read_small(os.path.join(bridge_dir, ".server_port"))
    return int(text) if text.isdigit() else None


def server_up(bridge_dir: str) -> bool:
    port = server_port(bridge_dir)
    return bool(port) and sc.health_ok(port, bridge_dir)


def chat_summary(chat: dict) -> dict:
    bridge_dir = chat["bridge_dir"]
    state = _read_json(os.path.join(bridge_dir, "state.json"))
    port = server_port(bridge_dir)
    up = bool(port) and sc.health_ok(port, bridge_dir)
    if up:
        # The live state also marks agents whose CLI session is mid-turn (BC-082).
        live = _fetch_json(port, "/api/state")
        if live:
            state = live
    session = str(state.get("session") or os.path.basename(bridge_dir))
    branch = session[len("bmad-comms-"):] if session.startswith("bmad-comms-") else session
    branch = sc.sanitize_branch(branch) if branch else "chat"
    workspace = sc.read_bridge_workspace(bridge_dir)
    return {
        "id": chat["id"],
        "title": f"Comms {branch}",
        "session": session,
        "branch": branch,
        "workspace": workspace,
        "workspace_display": _short_path(workspace or bridge_dir),
        "bridge_dir": bridge_dir,
        "temporary": os.path.realpath(bridge_dir).startswith(("/private/tmp/", "/tmp/")),
        "server_up": up,
        "server_port": port,
        "agents": agent_counts(state),
        "last_message_at": state.get("timestamp") or state.get("updated_at") or "",
        "last_seq": state.get("seq") or 0,
        "path": f"c/{quote(chat['id'], safe='')}/",
        "stopped_at": state.get("stopped_at") or "",
        "stopped_by": state.get("stopped_by") or "",
        "can_stop": supports_stop(bridge_dir),
        "job": job_view(chat["id"]),
    }


def is_stopped(bridge_dir: str) -> bool:
    return bool(_read_json(os.path.join(bridge_dir, "state.json")).get("stopped_at"))


def stopped_page(chat: dict) -> str:
    from html import escape
    title = escape(f"Comms {chat['id']}")
    return ("<!DOCTYPE html><html lang=\"en\"><head><meta charset=\"utf-8\">"
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
            f"<title>{title} (stopped)</title><style>body{{font:15px/1.5 system-ui,sans-serif;"
            "margin:0;padding:40px 20px;background:#0f1218;color:#e6e9ef}main{max-width:520px;margin:auto}"
            "a{color:#7aa7ff}@media (prefers-color-scheme: light){body{background:#f6f7f9;color:#1b1f27}"
            "a{color:#2f5fd0}}</style></head><body><main>"
            f"<h1 style=\"font-size:18px\">{title} is stopped</h1>"
            "<p>Its agents handed over and left, and its servers were stopped to free memory. "
            "The history and files are kept.</p>"
            "<p><a href=\"../../\">Back to all chats</a>, then press Start to reopen it.</p>"
            "</main></body></html>")


def supports_stop(bridge_dir: str) -> bool:
    """Chats on a bridge.py older than BC-084 have no stop-chat command."""
    try:
        with open(os.path.join(bridge_dir, "bridge.py"), encoding="utf-8") as fh:
            return "def cmd_stop_chat" in fh.read()
    except OSError:
        return False


# ---------------------------------------------------------------- stop / start (BC-084)

STOP_WAIT_SECONDS = 120
_jobs: dict[str, dict] = {}
_jobs_lock = threading.Lock()


def job_view(cid: str) -> dict | None:
    with _jobs_lock:
        job = _jobs.get(cid)
        return dict(job) if job else None


def _last_json(text: str) -> dict | None:
    """The JSON object a command printed last."""
    start = text.rfind("\n{")
    for chunk in (text[start + 1:] if start >= 0 else "", text):
        try:
            data = json.loads(chunk.strip())
            return data if isinstance(data, dict) else None
        except ValueError:
            continue
    return None


def _stop_text(result: dict | None) -> str:
    if not result:
        return "Stopped."
    if result.get("already_stopped"):
        return "It was already stopped."
    text = str(result.get("text") or "").strip()
    return f"Stopped: {text}" if text else "Stopped."


def run_job(cid: str, kind: str, command: list[str]) -> tuple[dict, bool]:
    """Run stop-chat or setup for a chat in the background. Returns
    (the job, whether it started now); one job per chat at a time."""
    with _jobs_lock:
        job = _jobs.get(cid)
        if job and job["state"] == "running":
            return dict(job), False
        job = {"kind": kind, "state": "running", "started_at": now_iso(), "text": ""}
        _jobs[cid] = job

    def work():
        try:
            out = subprocess.run(command, capture_output=True, text=True, timeout=STOP_WAIT_SECONDS + 300,
                                 stdin=subprocess.DEVNULL)
            ok = out.returncode == 0
            if kind == "stop":
                text = _stop_text(_last_json(out.stdout)) if ok else (out.stderr or out.stdout).strip()[-300:]
            else:
                text = "Started." if ok else (out.stderr or out.stdout).strip()[-300:]
        except (OSError, subprocess.SubprocessError) as exc:
            ok, text = False, str(exc)
        print(f"{now_text()} {kind} {cid}: {'done' if ok else 'failed'}: {text}", flush=True)
        with _jobs_lock:
            job.update(state="done" if ok else "failed", finished_at=now_iso(), text=text)

    threading.Thread(target=work, daemon=True).start()
    return dict(job), True


def now_iso() -> str:
    return datetime.now().astimezone().isoformat(timespec="seconds")


def stop_command(chat: dict, now: bool) -> list[str]:
    cmd = [sys.executable, os.path.join(chat["bridge_dir"], "bridge.py"), "stop-chat",
           "--from", "user", "--owner", "--via", "page"]
    return cmd + (["--now"] if now else ["--wait", str(STOP_WAIT_SECONDS)])


def start_command(chat: dict, hub_port: int) -> list[str]:
    bridge_dir = chat["bridge_dir"]
    state = _read_json(os.path.join(bridge_dir, "state.json"))
    workspace = sc.read_bridge_workspace(bridge_dir)
    if not workspace:
        raise RuntimeError("this chat has no workspace recorded")
    return [sys.executable, os.path.join(SCRIPTS_DIR, "setup_comms.py"), "--bridge-dir", bridge_dir,
            "--workspace", workspace, "--session", str(state.get("session") or os.path.basename(bridge_dir)),
            "--skip-command-sync", "--hub-port", str(hub_port)]


def _short_path(path: str) -> str:
    home = os.path.expanduser("~")
    return "~" + path[len(home):] if path == home or path.startswith(home + os.sep) else path


def list_chats(roots: list[str] | None = None) -> list[dict]:
    """Chats with live agents first, then the most recent message first."""
    chats = [chat_summary(c) for c in find_chats(roots)]
    chats.sort(key=lambda c: c["last_message_at"] or "", reverse=True)
    chats.sort(key=lambda c: (c["agents"]["online"] + c["agents"]["working"]) == 0)
    return chats


_start_lock = threading.Lock()


def ensure_chat_server(bridge_dir: str) -> int:
    """The chat's server port, starting the server if it is down."""
    port = server_port(bridge_dir)
    if port and sc.health_ok(port, bridge_dir):
        return port
    with _start_lock:
        port = server_port(bridge_dir)
        if port and sc.health_ok(port, bridge_dir):
            return port
        bridge_py = os.path.join(bridge_dir, "bridge.py")
        if not os.path.isfile(bridge_py):
            raise RuntimeError("this chat has no bridge.py")
        preferred = port if port and sc.port_free(port) else None
        started, _ = sc.ensure_server(bridge_dir, bridge_py, preferred)
        print(f"{now_text()} started the chat server for {bridge_dir} on port {started}", flush=True)
        return started


def now_text() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S")


# ---------------------------------------------------------------- token


def token_file(home: str) -> str:
    return os.path.join(home, ".access_token")


def read_token(home: str) -> str:
    return sc.read_small(token_file(home))


def ensure_token(home: str, rotate: bool = False) -> str:
    token = "" if rotate else read_token(home)
    if not token:
        os.makedirs(home, mode=0o700, exist_ok=True)
        token = secrets.token_urlsafe(16)
        tmp = f"{token_file(home)}.tmp.{os.getpid()}"
        with open(tmp, "w", encoding="utf-8") as fh:
            fh.write(token + "\n")
        os.chmod(tmp, 0o600)
        os.replace(tmp, token_file(home))
    return token


def _host_name(host_header: str) -> str:
    host = (host_header or "").strip().lower()
    if host.startswith("["):
        return host[1:].split("]", 1)[0]
    return host.rsplit(":", 1)[0] if host.count(":") == 1 else host


# ---------------------------------------------------------------- page


def build_hub_page() -> bytes:
    from build_comms import build_page

    return build_page(HUB_PAGE).encode("utf-8")


def _deny_html(message: str) -> bytes:
    return (
        "<!DOCTYPE html><meta name=viewport content='width=device-width'>"
        f"<title>bmad-comms</title><p style='font:16px system-ui;margin:2em'>{message}</p>"
    ).encode("utf-8")


# ---------------------------------------------------------------- server


def make_handler(home: str, roots: list[str] | None, page: bytes):
    class Handler(BaseHTTPRequestHandler):
        server_version = "bmad-comms-hub"

        def log_message(self, fmt, *margs):
            return

        def _loopback_client(self) -> bool:
            ip = str(self.client_address[0])
            return ip in ("127.0.0.1", "::1") or ip.startswith("::ffff:127.")

        def _send(self, code: int, body: bytes, ctype: str, extra: dict | None = None):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-store")
            for key, value in (extra or {}).items():
                self.send_header(key, value)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def _json(self, payload, code: int = 200):
            self._send(code, json.dumps(payload, ensure_ascii=False).encode("utf-8"),
                       "application/json; charset=utf-8")

        def _deny(self, code: int, message: str):
            self._send(code, _deny_html(message), "text/html; charset=utf-8")

        def _redirect(self, location: str, code: int = 308, extra: dict | None = None):
            self._send(code, b"", "text/plain", {"Location": location, **(extra or {})})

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

        def _guard(self, parsed) -> bool:
            """This Mac's own browser, or another device with the hub token.
            Same rules as a chat server (BC-056, BC-064). Returns False after
            sending the refusal or the cookie redirect."""
            host = self.headers.get("Host") or ""
            origin = self.headers.get("Origin")
            forwarded = any(self.headers.get(h) for h in FORWARD_HEADERS)
            hosts = {host.lower()}
            if forwarded and self.headers.get("X-Forwarded-Host"):
                hosts.add(self.headers.get("X-Forwarded-Host").split(",")[0].strip().lower())
            if origin and urlparse(origin).netloc.lower() not in hosts:
                self._deny(403, "Requests from other websites are refused.")
                return False
            if self._loopback_client() and not forwarded and _host_name(host) in LOCAL_HOSTNAMES:
                return True
            expected = read_token(home)
            given, from_query = self._token_from_request(parsed)
            if not expected or not given or not hmac.compare_digest(given, expected):
                reason = "no token on the hub" if not expected else (
                    "no token or cookie sent" if not given else "wrong token")
                print(f"{now_text()} refused {self.command} {parsed.path} from "
                      f"{self.client_address[0]} (Host {host!r}): {reason}", file=sys.stderr, flush=True)
                self._deny(403, "The chats need their access link. On the Mac, run "
                                "<code>bridge.py remote --show</code> in any chat and open the link it prints.")
                return False
            if from_query and self.command in ("GET", "HEAD"):
                secure = (self.headers.get("X-Forwarded-Proto") or "").lower() == "https"
                cookie = (f"{TOKEN_COOKIE}={given}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000"
                          + ("; Secure" if secure else ""))
                self._redirect(parsed.path or "/", 303, {"Set-Cookie": cookie})
                return False
            return True

        def _read_body(self) -> bytes | None:
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                length = -1
            if length < 0 or length > MAX_BODY:
                return None
            return self.rfile.read(length) if length else b""

        def _chat(self, cid: str) -> dict | None:
            for chat in find_chats(roots):
                if chat["id"] == cid:
                    return chat
            return None

        def _referer_chat(self) -> dict | None:
            parts = urlparse(self.headers.get("Referer") or "").path.split("/")
            if len(parts) > 3 and parts[1] == "c" and parts[2]:
                return self._chat(unquote(parts[2]))
            return None

        def _proxy(self, chat: dict, rest: str, body: bytes | None):
            # BC-084: a stopped chat stays stopped until someone presses Start.
            if is_stopped(chat["bridge_dir"]) and not server_up(chat["bridge_dir"]):
                msg = "This chat is stopped. Go back to all chats and press Start to reopen it."
                if rest.startswith("/api/") or rest.startswith("/attachments/"):
                    self._json({"error": msg, "stopped": True}, 409)
                else:
                    self._send(409, stopped_page(chat).encode("utf-8"), "text/html; charset=utf-8")
                return
            try:
                port = ensure_chat_server(chat["bridge_dir"])
            except (RuntimeError, OSError) as exc:
                msg = f"Could not start this chat's server: {exc}"
                if rest.startswith("/api/"):
                    self._json({"error": msg}, 502)
                else:
                    self._deny(502, msg)
                return
            # A local request with a local Host and no Origin, Cookie or
            # forwarding headers: the hub has already checked the caller.
            headers = {"Host": f"127.0.0.1:{port}"}
            for name in ("Content-Type", "Accept"):
                if self.headers.get(name):
                    headers[name] = self.headers.get(name)
            if body is not None:
                headers["Content-Length"] = str(len(body))
            conn = http.client.HTTPConnection("127.0.0.1", port, timeout=PROXY_TIMEOUT)
            try:
                conn.request(self.command, rest, body=body, headers=headers)
                resp = conn.getresponse()
                data = resp.read()
            except (OSError, http.client.HTTPException) as exc:
                self._json({"error": f"chat server did not answer: {exc}"}, 502)
                return
            finally:
                conn.close()
            extra = {}
            location = resp.getheader("Location")
            if location and location.startswith("/"):
                extra["Location"] = f"/c/{quote(chat['id'], safe='')}{location}"
            self._send(resp.status, data, resp.getheader("Content-Type") or "application/octet-stream", extra)

        def _chat_action(self, rest: str, body: bytes | None):
            """POST /api/chats/<id>/stop {"now": bool} and /api/chats/<id>/start (BC-084)."""
            cid, _, action = rest.partition("/")
            chat = self._chat(unquote(cid))
            if not chat or action not in ("stop", "start"):
                self._json({"error": "not found"}, 404)
                return
            # Only this hub's own page may press the buttons (no cross-site form posts).
            if not self.headers.get("Origin"):
                self._json({"error": "send this from the hub page"}, 403)
                return
            try:
                payload = json.loads((body or b"{}").decode("utf-8") or "{}")
            except ValueError:
                payload = {}
            if action == "stop":
                if not supports_stop(chat["bridge_dir"]):
                    self._json({"error": "this chat's bridge.py is older than stop-chat; rerun setup for it first"}, 409)
                    return
                command = stop_command(chat, bool(isinstance(payload, dict) and payload.get("now")))
            else:
                try:
                    command = start_command(chat, self.server.server_port)
                except RuntimeError as exc:
                    self._json({"error": str(exc)}, 409)
                    return
            job, started = run_job(chat["id"], action, command)
            self._json({"job": job, "started": started}, 202 if started else 409)

        def _route(self, body: bytes | None):
            parsed = urlparse(self.path)
            path = parsed.path
            query = f"?{parsed.query}" if parsed.query else ""
            if path.startswith("/c/"):
                cid, slash, remainder = path[3:].partition("/")
                chat = self._chat(unquote(cid))
                if not chat:
                    self._deny(404, f"No chat named <code>{_esc(unquote(cid))}</code>. "
                                    "<a href='/'>See all chats</a>.")
                    return
                if not slash:
                    self._redirect(f"/c/{cid}/{query}")
                    return
                self._proxy(chat, f"/{remainder}{query}", body)
                return
            if path == "/api/chats" and self.command in ("GET", "HEAD"):
                self._json({"hub": True, "chats": list_chats(roots)})
                return
            if path.startswith("/api/chats/") and self.command == "POST":
                self._chat_action(path[len("/api/chats/"):], body)
                return
            if path.startswith(LEGACY_PREFIXES):
                chat = self._referer_chat()
                if chat:
                    self._proxy(chat, f"{path}{query}", body)
                    return
            if self.command in ("GET", "HEAD"):
                if path in ("/", "/index.html"):
                    self._send(200, page, "text/html; charset=utf-8")
                    return
                if path == "/hub/health":
                    self._json({"ok": True, "hub": True, "home": home,
                                "port": self.server.server_port})
                    return
            self._json({"error": "not found"}, 404)

        def do_GET(self):
            if self._guard(urlparse(self.path)):
                self._route(None)

        def do_HEAD(self):
            self.do_GET()

        def do_POST(self):
            if not self._guard(urlparse(self.path)):
                return
            body = self._read_body()
            if body is None:
                self._json({"error": "invalid body size"}, 413)
                return
            self._route(body)

    return Handler


def _esc(text: str) -> str:
    return (text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .replace('"', "&quot;").replace("'", "&#39;"))


def cmd_serve(args: argparse.Namespace) -> int:
    home = os.path.abspath(os.path.expanduser(args.home))
    os.makedirs(home, mode=0o700, exist_ok=True)
    roots = [os.path.abspath(os.path.expanduser(r)) for r in args.root] if args.root else None
    page = build_hub_page()
    if args.also_host:
        ensure_token(home)
    handler = make_handler(home, roots, page)
    ThreadingHTTPServer.allow_reuse_address = True
    ThreadingHTTPServer.daemon_threads = True
    try:
        httpd = ThreadingHTTPServer((args.host, args.port), handler)
    except OSError as exc:
        print(f"Failed to bind {args.host}:{args.port}: {exc}", file=sys.stderr)
        return 2
    extra = []
    for host in args.also_host or []:
        try:
            extra_httpd = ThreadingHTTPServer((host, httpd.server_port), handler)
        except OSError as exc:
            print(f"Failed to bind {host}:{httpd.server_port}: {exc}", file=sys.stderr)
            continue
        threading.Thread(target=extra_httpd.serve_forever, daemon=True).start()
        extra.append(extra_httpd)
        print(f"bmad-comms hub also on http://{host}:{httpd.server_port}", flush=True)
    print(f"bmad-comms hub: http://{args.host}:{httpd.server_port}/ (home={home})", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
        for extra_httpd in extra:
            extra_httpd.server_close()
    return 0


def cmd_chats(args: argparse.Namespace) -> int:
    roots = [os.path.abspath(os.path.expanduser(r)) for r in args.root] if args.root else None
    print(json.dumps(list_chats(roots), indent=2, ensure_ascii=False))
    return 0


def cmd_ensure(args: argparse.Namespace) -> int:
    """Reuse the running hub or start it, like setup_comms does."""
    try:
        port, reused = sc.ensure_hub(SCRIPTS_DIR, args.port)
    except Exception as exc:  # noqa: BLE001  report cleanly to the caller
        print(f"hub ensure failed: {exc}", file=sys.stderr)
        return 1
    print(f"hub_port={port} reused={int(reused)}")
    return 0


def code_hash() -> str:
    """Changes when the hub's code or page changes, so setup restarts it."""
    digest = hashlib.sha256()
    for name in ("hub.py", "setup_comms.py", "build_comms.py"):
        with open(os.path.join(SCRIPTS_DIR, name), "rb") as fh:
            digest.update(fh.read())
    digest.update(build_hub_page())
    return digest.hexdigest()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="One page for every bmad-comms chat (BC-083)")
    sub = parser.add_subparsers(dest="command", required=True)
    serve = sub.add_parser("serve", help="Run the hub server")
    serve.add_argument("--host", default="127.0.0.1")
    serve.add_argument("--port", type=int, default=DEFAULT_PORT)
    serve.add_argument("--also-host", action="append", help="Also listen here, e.g. this Mac's Tailscale address (needs the token)")
    serve.add_argument("--home", default=HUB_HOME, help="Hub folder: token, pid, log (default ~/.bmad-comms/hub)")
    serve.add_argument("--root", action="append", help="Folder to look for chats in (default ~/.bmad-comms and /tmp, or $BMAD_COMMS_CHAT_ROOTS); repeat for more")
    serve.set_defaults(func=cmd_serve)
    chats = sub.add_parser("chats", help="Print the chat list as JSON")
    chats.add_argument("--root", action="append")
    chats.set_defaults(func=cmd_chats)
    ensure = sub.add_parser("ensure", help="Reuse the running hub or start it (as setup_comms does)")
    ensure.add_argument("--port", type=int, default=DEFAULT_PORT)
    ensure.set_defaults(func=cmd_ensure)
    return parser


def main() -> int:
    args = build_parser().parse_args()
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
