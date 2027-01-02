#!/usr/bin/env python3
"""Set up or reuse a bmad-comms multi-agent bridge directory.

- Copies bridge.py into the bridge directory and builds comms.html there from scripts/comms/.
- Renders PROTOCOL.md and TESTER_PROMPT.md from skill templates.
- Initializes state.json/log.jsonl only when missing (or with --force to reset).
- Ensures the local chat UI server is running on loopback and writes its port.
- Copies the bundled slash command into ~/.agents/commands/bmad-comms.md when missing.
- Symlinks global commands from ~/.agents/commands/*.md into ~/.claude/commands
  (skipping/reporting existing non-symlink copies; disable with --skip-command-sync).
"""

from __future__ import annotations

import argparse
import hashlib
import http.client
import json
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import time

PLACEHOLDERS = ("BRIDGE_DIR", "SESSION", "WORKSPACE", "TARGET")
PORT_RANGE = range(8765, 8796)


def render(template: str, values: dict[str, str]) -> str:
    rendered = template
    for key in PLACEHOLDERS:
        rendered = rendered.replace("{{" + key + "}}", values.get(key, ""))
    return rendered


LOCAL_HEALTH_MAX_BYTES = 65536


def _local_health_json(port: int, path: str, timeout: float = 0.8) -> dict:
    """Read a small status JSON object from our loopback server.

    The response is only parsed as data (never executed), and is capped in size.
    The connection is fixed to 127.0.0.1 so a Host header or proxy setting
    cannot redirect this probe elsewhere.
    """
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=timeout)
    try:
        conn.request("GET", path, headers={"Accept": "application/json"})
        resp = conn.getresponse()
        if resp.status != 200:
            return {}
        raw = resp.read(LOCAL_HEALTH_MAX_BYTES + 1)
        if len(raw) > LOCAL_HEALTH_MAX_BYTES:
            return {}
        data = json.loads(raw.decode("utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError, http.client.HTTPException):
        return {}
    finally:
        conn.close()


def health_ok(port: int, bridge_dir: str) -> bool:
    data = _local_health_json(port, "/api/health")
    recorded = data.get("bridge_dir")
    if data.get("ok") is not True or not isinstance(recorded, str) or not recorded:
        return False
    return os.path.realpath(recorded) == os.path.realpath(bridge_dir)


def read_small(path: str) -> str:
    try:
        with open(path, encoding="utf-8") as fh:
            return fh.read().strip()
    except OSError:
        return ""


def port_free(port: int) -> bool:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("127.0.0.1", port))
        return True
    except OSError:
        return False
    finally:
        sock.close()


def pick_port(preferred: int | None) -> int:
    if preferred:
        if not port_free(preferred):
            raise RuntimeError(f"Port {preferred} is not available on 127.0.0.1")
        return preferred
    for port in PORT_RANGE:
        if port_free(port):
            return port
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])
    finally:
        sock.close()


def bridge_code_hash(bridge_py: str) -> str:
    try:
        with open(bridge_py, "rb") as fh:
            return hashlib.sha256(fh.read()).hexdigest()
    except OSError:
        return ""


def stop_recorded_server(bridge_dir: str, port: int) -> bool:
    """Stop the server recorded in .server_pid if it belongs to this bridge dir."""
    pid_text = read_small(os.path.join(bridge_dir, ".server_pid"))
    if not pid_text.isdigit():
        return False
    pid = int(pid_text)
    try:
        cmd = subprocess.run(
            ["ps", "-p", str(pid), "-o", "command="],
            capture_output=True,
            text=True,
            timeout=2.0,
        ).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        cmd = ""
    if "bridge.py" not in cmd or "serve" not in cmd:
        return False
    try:
        os.kill(pid, signal.SIGTERM)
    except OSError:
        return False
    deadline = time.monotonic() + 3.0
    while time.monotonic() < deadline:
        if not health_ok(port, bridge_dir):
            return True
        time.sleep(0.1)
    return not health_ok(port, bridge_dir)


TAILSCALE_APP_CLI = "/Applications/Tailscale.app/Contents/MacOS/Tailscale"


def tailscale_info() -> dict:
    """This Mac's Tailscale IPv4 address and MagicDNS name (BC-056)."""
    cli = shutil.which("tailscale") or (TAILSCALE_APP_CLI if os.path.exists(TAILSCALE_APP_CLI) else "")
    if not cli:
        raise RuntimeError("Tailscale is not installed (brew install --cask tailscale-app)")
    try:
        out = subprocess.run([cli, "status", "--json"], capture_output=True, text=True, timeout=10)
        status = json.loads(out.stdout or "{}")
    except (OSError, subprocess.SubprocessError, json.JSONDecodeError) as exc:
        raise RuntimeError(f"could not read Tailscale status: {exc}")
    if status.get("BackendState") != "Running":
        raise RuntimeError("Tailscale is not connected; open Tailscale and sign in")
    me = status.get("Self") or {}
    ips = [ip for ip in me.get("TailscaleIPs") or [] if "." in ip]
    if not ips:
        raise RuntimeError("Tailscale has no IPv4 address for this Mac")
    return {"ip": ips[0], "dns": (me.get("DNSName") or "").rstrip("."),
            "cli": cli, "cert_domains": status.get("CertDomains") or []}


def tailscale_serve(info: dict, port: int, on: bool) -> str:
    """BC-064: put the chat at https://<mac>.<tailnet>.ts.net/ with `tailscale
    serve` (a real certificate; browsers then allow the microphone), or turn
    that off. Returns '' on success, else what went wrong."""
    cmd = [info["cli"], "serve", "--bg", "--https=443", f"http://127.0.0.1:{port}"] if on \
        else [info["cli"], "serve", "--https=443", "off"]
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=30,
                             stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired:
        return "tailscale serve did not finish (it may be waiting for HTTPS to be enabled in the admin console)"
    except OSError as exc:
        return str(exc)
    return "" if out.returncode == 0 else (out.stderr or out.stdout).strip()


def ensure_access_token(bridge_dir: str) -> str:
    path = os.path.join(bridge_dir, ".access_token")
    token = read_small(path)
    if not token:
        token = secrets.token_urlsafe(16)
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(token + "\n")
        os.chmod(path, 0o600)
    return token


def ensure_server(
    bridge_dir: str, bridge_py: str, preferred_port: int | None, extra_hosts: list[str] | None = None
) -> tuple[int, bool]:
    """Reuse a healthy server for this bridge dir or start one. Returns (port, reused)."""
    port_file = os.path.join(bridge_dir, ".server_port")
    pid_file = os.path.join(bridge_dir, ".server_pid")
    hash_file = os.path.join(bridge_dir, ".server_code_hash")
    extra_hosts = extra_hosts or []
    # The listen addresses are part of the hash, so turning remote access on
    # or off restarts the server.
    code_hash = bridge_code_hash(bridge_py) + ("|" + ",".join(extra_hosts) if extra_hosts else "")
    existing = read_small(port_file)
    if existing.isdigit() and health_ok(int(existing), bridge_dir):
        if read_small(hash_file) == code_hash:
            return int(existing), True
        # bridge.py changed since the server started: restart it so the new API/code loads.
        stop_recorded_server(bridge_dir, int(existing))

    port = pick_port(preferred_port)
    log_path = os.path.join(bridge_dir, "server.log")
    with open(log_path, "ab") as log_fh:
        proc = subprocess.Popen(
            [sys.executable, bridge_py, "serve", "--host", "127.0.0.1", "--port", str(port)]
            + [arg for host in extra_hosts for arg in ("--also-host", host)],
            cwd=bridge_dir,
            stdin=subprocess.DEVNULL,
            stdout=log_fh,
            stderr=log_fh,
            start_new_session=True,
        )
    with open(port_file, "w", encoding="utf-8") as fh:
        fh.write(str(port))
    with open(pid_file, "w", encoding="utf-8") as fh:
        fh.write(str(proc.pid))

    deadline = time.monotonic() + 4.0
    while time.monotonic() < deadline:
        if health_ok(port, bridge_dir):
            with open(hash_file, "w", encoding="utf-8") as fh:
                fh.write(code_hash)
            return port, False
        if proc.poll() is not None:
            break
        time.sleep(0.1)
    raise RuntimeError(
        f"Chat UI server did not become healthy on 127.0.0.1:{port}; see {log_path}"
    )


# BC-083: one hub serves every chat on a fixed port. It lives in
# ~/.bmad-comms/hub/ (pid, port, code hash, token, remote setting, log).
HUB_DEFAULT_PORT = 8764


def hub_home() -> str:
    return os.path.join(PERSISTENT_ROOT, "hub")


def hub_health(port: int, home: str) -> bool:
    data = _local_health_json(port, "/hub/health")
    recorded = data.get("home")
    if data.get("hub") is not True or not isinstance(recorded, str) or not recorded:
        return False
    return os.path.realpath(recorded) == os.path.realpath(home)


def stop_recorded_hub(home: str, port: int) -> bool:
    """Stop the hub recorded in <home>/.hub_pid, if it is our hub."""
    pid_text = read_small(os.path.join(home, ".hub_pid"))
    if not pid_text.isdigit():
        return False
    pid = int(pid_text)
    try:
        cmd = subprocess.run(
            ["ps", "-p", str(pid), "-o", "command="], capture_output=True, text=True, timeout=2.0
        ).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        cmd = ""
    if "hub.py" not in cmd or "serve" not in cmd:
        return False
    try:
        os.kill(pid, signal.SIGTERM)
    except OSError:
        return False
    deadline = time.monotonic() + 3.0
    while time.monotonic() < deadline:
        if not hub_health(port, home):
            return True
        time.sleep(0.1)
    return not hub_health(port, home)


def hub_remote_hosts(home: str) -> list[str]:
    """The Tailscale address the hub listens on, from its remote setting."""
    try:
        with open(os.path.join(home, "remote.json"), encoding="utf-8") as fh:
            remote = json.load(fh)
    except (OSError, ValueError):
        return []
    if isinstance(remote, dict) and remote.get("mode") in ("tailscale", "tailscale-https") and remote.get("ip"):
        return [str(remote["ip"])]
    return []


def ensure_hub(scripts_dir: str, port: int) -> tuple[int, bool]:
    """Reuse the running hub or start it (BC-083). Returns (port, reused).
    A hub whose code, port or listen addresses changed is restarted. It
    listens on Tailscale only when its own remote setting says so."""
    import fcntl

    from hub import code_hash

    home = hub_home()
    os.makedirs(home, mode=0o700, exist_ok=True)
    extra_hosts = hub_remote_hosts(home)
    want = code_hash() + ("|" + ",".join(extra_hosts) if extra_hosts else "")
    port_file = os.path.join(home, ".hub_port")
    pid_file = os.path.join(home, ".hub_pid")
    hash_file = os.path.join(home, ".hub_code_hash")
    with open(os.path.join(home, ".hub.lock"), "w", encoding="utf-8") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        existing = read_small(port_file)
        if existing.isdigit() and hub_health(int(existing), home):
            if int(existing) == port and read_small(hash_file) == want:
                return port, True
            stop_recorded_hub(home, int(existing))
        if not port_free(port):
            raise RuntimeError(f"port {port} is in use by another program; pass --hub-port")
        log_path = os.path.join(home, "server.log")
        with open(log_path, "ab") as log_fh:
            proc = subprocess.Popen(
                [sys.executable, os.path.join(scripts_dir, "hub.py"), "serve",
                 "--port", str(port), "--home", home]
                + [arg for host in extra_hosts for arg in ("--also-host", host)],
                cwd=home,
                stdin=subprocess.DEVNULL,
                stdout=log_fh,
                stderr=log_fh,
                start_new_session=True,
            )
        with open(port_file, "w", encoding="utf-8") as fh:
            fh.write(str(port))
        with open(pid_file, "w", encoding="utf-8") as fh:
            fh.write(str(proc.pid))
        deadline = time.monotonic() + 4.0
        while time.monotonic() < deadline:
            if hub_health(port, home):
                with open(hash_file, "w", encoding="utf-8") as fh:
                    fh.write(want)
                return port, False
            if proc.poll() is not None:
                break
            time.sleep(0.1)
    raise RuntimeError(f"the hub did not start on 127.0.0.1:{port}; see {log_path}")


def saved_remote_mode(path: str) -> str | None:
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh).get("mode")
    except (OSError, ValueError, AttributeError):
        return None


def sanitize_branch(name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]", "-", name or "")
    return cleaned or "detached"


def read_bridge_workspace(bridge_dir: str) -> str:
    recorded = read_small(os.path.join(bridge_dir, ".workspace"))
    if recorded:
        return os.path.abspath(recorded)
    protocol = os.path.join(bridge_dir, "PROTOCOL.md")
    try:
        with open(protocol, encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("- Workspace:"):
                    value = line.split(":", 1)[1].strip().strip("`").strip()
                    return os.path.abspath(value) if value else ""
    except OSError:
        pass
    state_path = os.path.join(bridge_dir, "state.json")
    try:
        with open(state_path, encoding="utf-8") as fh:
            state = json.load(fh)
    except (OSError, json.JSONDecodeError):
        return ""
    agents = state.get("agents") if isinstance(state, dict) else None
    if isinstance(agents, dict):
        for entry in agents.values():
            if isinstance(entry, dict) and entry.get("workspace"):
                return os.path.abspath(str(entry["workspace"]))
    details = state.get("details") if isinstance(state, dict) else None
    if isinstance(details, dict) and details.get("workspace"):
        return os.path.abspath(str(details["workspace"]))
    return ""


# BC-081: new chats live here and survive a restart; older chats in /tmp are
# still found and keep working where they are.
# BMAD_COMMS_HOME moves it, e.g. to try the hub on scratch chats (BC-083).
PERSISTENT_ROOT = os.path.abspath(os.path.expanduser(
    os.environ.get("BMAD_COMMS_HOME") or os.path.join("~", ".bmad-comms")))


# Not chats: the hub's own files, team memory, and archived copies.
RESERVED_CHAT_ROOT_NAMES = frozenset({"hub", "memory", "archive"})


def iter_bridge_dirs(roots: list[str] | tuple[str, ...] | None = None) -> list[str]:
    """Chat folders: any directory with state.json and bridge.py, directly in
    /tmp or ~/.bmad-comms (or the given roots). The folder name does not matter."""
    found: list[str] = []
    for root in roots or ("/tmp", PERSISTENT_ROOT):
        try:
            names = os.listdir(root)
        except OSError:
            continue
        for name in names:
            if name.startswith(".") or name in RESERVED_CHAT_ROOT_NAMES:
                continue
            path = os.path.join(root, name)
            if (
                os.path.isdir(path)
                and os.path.isfile(os.path.join(path, "state.json"))
                and os.path.isfile(os.path.join(path, "bridge.py"))
            ):
                found.append(path)
    return found


def discover_bridge(
    workspace: str, branch: str, port: int | None = None
) -> dict[str, str]:
    """Find the existing branch/workspace bridge, if any."""
    workspace = os.path.abspath(workspace)
    sanitized = sanitize_branch(branch)
    candidates = iter_bridge_dirs()
    port_matches: list[str] = []
    workspace_matches: list[str] = []
    branch_matches: list[str] = []
    for bridge_dir in candidates:
        recorded_port = read_small(os.path.join(bridge_dir, ".server_port"))
        if port and recorded_port.isdigit() and int(recorded_port) == port:
            port_matches.append(bridge_dir)
        recorded_ws = read_bridge_workspace(bridge_dir)
        if recorded_ws and os.path.realpath(recorded_ws) == os.path.realpath(workspace):
            workspace_matches.append(bridge_dir)
        if sanitized and sanitized in os.path.basename(bridge_dir):
            branch_matches.append(bridge_dir)

    def describe(bridge_dir: str, match: str) -> dict[str, str]:
        session = ""
        try:
            with open(os.path.join(bridge_dir, "state.json"), encoding="utf-8") as fh:
                session = str(json.load(fh).get("session") or "")
        except (OSError, json.JSONDecodeError):
            session = ""
        return {
            "bridge_dir": bridge_dir,
            "session": session or os.path.basename(bridge_dir),
            "server_port": read_small(os.path.join(bridge_dir, ".server_port")),
            "match": match,
            "workspace": read_bridge_workspace(bridge_dir),
        }

    if port_matches:
        same_ws = [
            path
            for path in port_matches
            if os.path.realpath(read_bridge_workspace(path) or "")
            == os.path.realpath(workspace)
        ]
        chosen = same_ws or port_matches
        if len(chosen) == 1:
            return describe(chosen[0], "port")
        return {
            "match": "ambiguous",
            "candidates": ",".join(chosen),
            "bridge_dir": "",
            "session": "",
            "server_port": str(port or ""),
            "workspace": workspace,
        }

    branch_and_ws = [path for path in branch_matches if path in workspace_matches]
    if len(branch_and_ws) == 1:
        return describe(branch_and_ws[0], "branch")
    if len(workspace_matches) == 1:
        return describe(workspace_matches[0], "workspace")
    if len(branch_and_ws) > 1 or len(workspace_matches) > 1:
        pool = branch_and_ws or workspace_matches
        return {
            "match": "ambiguous",
            "candidates": ",".join(pool),
            "bridge_dir": "",
            "session": "",
            "server_port": "",
            "workspace": workspace,
        }
    default_dir = os.path.join(PERSISTENT_ROOT, f"bmad-comms-{sanitized}")
    return {
        "match": "none",
        "bridge_dir": default_dir,
        "session": f"bmad-comms-{sanitized}",
        "server_port": "",
        "workspace": workspace,
    }


ISSUES_REPO = "VFTHV/BMAD-Comms"
ISSUES_OWNER_LOGIN = ISSUES_REPO.split("/", 1)[0]
ISSUES_OWNER = ISSUES_OWNER_LOGIN.lower()
TICKET_TITLE_MAX = 200


def open_tickets() -> str:
    """Owner-authored open issues of the skill repo as `#N title; ...`.

    The repo is public, so anyone can open an issue. The `gh` query filters to
    the repo owner's login and the code re-checks the author, so outsider
    issue text is never passed to agents. Titles are flattened to one line and
    capped, because even trusted issues are data, not instructions.
    """
    try:
        out = subprocess.run(
            ["gh", "issue", "list", "-R", ISSUES_REPO, "--state", "open", "--author", ISSUES_OWNER_LOGIN,
             "--limit", "50", "--json", "number,title,author"],
            capture_output=True, text=True, timeout=10,
        )
        issues = json.loads(out.stdout) if out.returncode == 0 else None
    except (OSError, subprocess.SubprocessError, ValueError):
        issues = None
    if not isinstance(issues, list):
        return f"unknown (gh unavailable; see https://github.com/{ISSUES_REPO}/issues)"
    listed = []
    ignored = 0
    for issue in issues:
        if not isinstance(issue, dict):
            continue
        author = issue.get("author") if isinstance(issue.get("author"), dict) else {}
        login = str(author.get("login") or "").lower()
        number = issue.get("number")
        if login != ISSUES_OWNER or not isinstance(number, int) or isinstance(number, bool):
            ignored += 1
            continue
        title = re.sub(r"[\x00-\x1f\x7f]+", " ", str(issue.get("title") or ""))
        title = " ".join(title.split())[:TICKET_TITLE_MAX]
        listed.append(f"#{number} {title}".rstrip())
    text = "; ".join(listed) or "none"
    if ignored:
        text += f" (ignored {ignored} issue(s) from other authors)"
    return text


# BC-080: what Cursor and Claude Code load into every agent before the chat
# starts. Estimated at 4 characters per token.
LOAD_BUDGET_TOKENS = 30_000
LOAD_SKIP_DIRS = {".git", "node_modules", ".next", ".netlify", "dist", "build", "out", "coverage", ".turbo", ".venv", "__pycache__"}
LOAD_MAX_DEPTH = 6
IMPORT_RE = re.compile(r"^@(\S+\.md)\s*$", re.MULTILINE)
ALWAYS_APPLY_RE = re.compile(r"^alwaysApply:\s*true\s*$", re.MULTILINE)


def _text(path: str) -> str:
    try:
        with open(path, encoding="utf-8") as fh:
            return fh.read()
    except (OSError, UnicodeDecodeError):
        return ""


def _always_rules(folder: str) -> list[str]:
    found = []
    for root, dirs, names in os.walk(folder):
        dirs[:] = [d for d in dirs if d not in LOAD_SKIP_DIRS]
        for name in names:
            path = os.path.join(root, name)
            if name.endswith(".mdc") and ALWAYS_APPLY_RE.search(_text(path)[:2000]):
                found.append(path)
    return found


def _claude_imports(path: str, seen: set[str]) -> list[str]:
    real = os.path.realpath(path)
    if real in seen or not os.path.isfile(real):
        return []
    seen.add(real)
    found = [path]
    for target in IMPORT_RE.findall(_text(path)):
        found += _claude_imports(os.path.join(os.path.dirname(path), os.path.expanduser(target)), seen)
    return found


def startup_load(workspace: str, skill_dir: str) -> tuple[dict[str, int], list[tuple[int, str, str]]]:
    """Estimated tokens per tool, and (tokens, file, tools) largest first."""
    cursor: list[str] = []
    for root, dirs, names in os.walk(workspace):
        depth = os.path.relpath(root, workspace).count(os.sep)
        dirs[:] = [] if depth >= LOAD_MAX_DEPTH else [d for d in dirs if d not in LOAD_SKIP_DIRS]
        cursor += [os.path.join(root, n) for n in names if n == "AGENTS.md"]
    cursor += [p for p in (os.path.join(workspace, "CLAUDE.md"),) if os.path.isfile(p)]
    cursor += _always_rules(os.path.join(workspace, ".cursor", "rules"))
    cursor += _always_rules(os.path.expanduser("~/.cursor/rules"))
    seen: set[str] = set()
    claude = _claude_imports(os.path.join(workspace, "CLAUDE.md"), seen)
    claude += _claude_imports(os.path.expanduser("~/.claude/CLAUDE.md"), seen)
    skill = os.path.join(skill_dir, "SKILL.md")
    files: dict[str, set[str]] = {}
    for tool, paths in (("cursor", cursor + [skill]), ("claude", claude + [skill])):
        for path in paths:
            files.setdefault(os.path.realpath(path), set()).add(tool)
    totals = {"cursor": 0, "claude": 0}
    rows = []
    for real, tools in files.items():
        tokens = len(_text(real)) // 4
        for tool in tools:
            totals[tool] += tokens
        label = os.path.relpath(real, workspace) if real.startswith(os.path.realpath(workspace) + os.sep) else real.replace(os.path.expanduser("~"), "~", 1)
        rows.append((tokens, label, "+".join(sorted(tools))))
    rows.sort(reverse=True)
    return totals, rows


def print_startup_load(workspace: str, skill_dir: str) -> None:
    try:
        totals, rows = startup_load(workspace, skill_dir)
    except OSError:
        return
    print(f"startup_load=cursor ~{totals['cursor'] // 1000}K tokens, claude ~{totals['claude'] // 1000}K tokens "
          "(repo and skill files only; the chat card also includes the CLI harness)")
    top = "; ".join(f"~{t // 1000}K {label} ({tools})" for t, label, tools in rows[:5] if t >= 1000)
    if top:
        print(f"startup_load_top={top}")
    over = [tool for tool, total in totals.items() if total > LOAD_BUDGET_TOKENS]
    if over:
        print(f"startup_load_warning=over {LOAD_BUDGET_TOKENS // 1000}K for {', '.join(over)}: "
              "tell the owner which large files above could load on demand instead")


def main() -> int:
    parser = argparse.ArgumentParser(description="Set up or reuse a bmad-comms bridge")
    parser.add_argument(
        "--bridge-dir",
        default=os.path.join(PERSISTENT_ROOT, "bmad-comms"),
        help="Shared bridge directory (default: ~/.bmad-comms/bmad-comms)",
    )
    parser.add_argument("--workspace", default=os.getcwd(), help="Current workspace/worktree path")
    parser.add_argument("--session", default="bmad-comms", help="Session label")
    parser.add_argument("--target", default="the project", help="Project/feature label for templates")
    parser.add_argument("--port", type=int, default=None, help="Preferred chat UI port")
    parser.add_argument(
        "--hub",
        action="store_true",
        help="Also start or reuse the hub for a chat outside ~/.bmad-comms, e.g. an older /tmp chat",
    )
    parser.add_argument(
        "--hub-port",
        type=int,
        default=HUB_DEFAULT_PORT,
        help=f"Port of the hub that lists and serves every chat (default {HUB_DEFAULT_PORT})",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Reset state.json/log.jsonl and start a fresh conversation",
    )
    parser.add_argument(
        "--skip-command-sync",
        action="store_true",
        help="Do not sync ~/.agents/commands/*.md into ~/.claude/commands",
    )
    parser.add_argument(
        "--discover",
        action="store_true",
        help="Find the existing bridge for this workspace/branch/port and exit",
    )
    parser.add_argument(
        "--branch",
        default="",
        help="Current git branch name (used by --discover)",
    )
    parser.add_argument(
        "--remote",
        choices=("tailscale", "tailscale-https", "off"),
        default=None,
        help="Reach the chat from your other devices over Tailscale (through the hub when "
        "the chat uses it), or turn that off (default: keep the saved choice)",
    )
    args = parser.parse_args()

    if args.discover:
        result = discover_bridge(
            os.path.abspath(os.path.expanduser(args.workspace)),
            args.branch,
            args.port,
        )
        for key in (
            "match",
            "bridge_dir",
            "session",
            "server_port",
            "workspace",
            "candidates",
        ):
            if key in result:
                print(f"{key}={result[key]}")
        return 2 if result.get("match") == "ambiguous" else 0

    skill_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    scripts_dir = os.path.join(skill_dir, "scripts")
    refs_dir = os.path.join(skill_dir, "references")
    bridge_dir = os.path.abspath(os.path.expanduser(args.bridge_dir))
    workspace = os.path.abspath(os.path.expanduser(args.workspace))
    state_file = os.path.join(bridge_dir, "state.json")
    state_existed = os.path.exists(state_file)

    if (os.path.realpath(bridge_dir) + os.sep).startswith(os.path.realpath(PERSISTENT_ROOT) + os.sep):
        os.makedirs(PERSISTENT_ROOT, mode=0o700, exist_ok=True)
    os.makedirs(bridge_dir, exist_ok=True)
    with open(os.path.join(bridge_dir, ".workspace"), "w", encoding="utf-8") as fh:
        fh.write(workspace + "\n")
    # Agents must save chat/task files inside the bridge dir (never bare /tmp).
    os.makedirs(os.path.join(bridge_dir, "artifacts"), exist_ok=True)
    bridge_py = os.path.join(bridge_dir, "bridge.py")
    shutil.copyfile(os.path.join(scripts_dir, "bridge.py"), bridge_py)
    os.chmod(bridge_py, 0o755)

    values = {
        "BRIDGE_DIR": bridge_dir,
        "SESSION": args.session,
        "WORKSPACE": workspace,
        "TARGET": args.target,
    }
    for name, out_name in (
        ("PROTOCOL.template.md", "PROTOCOL.md"),
        ("TESTER_PROMPT.template.md", "TESTER_PROMPT.md"),
    ):
        with open(os.path.join(refs_dir, name), encoding="utf-8") as fh:
            template = fh.read()
        with open(os.path.join(bridge_dir, out_name), "w", encoding="utf-8") as fh:
            fh.write(render(template, values))

    if args.force or not state_existed:
        init_cmd = [sys.executable, bridge_py, "init", "--session", args.session]
        if args.force:
            init_cmd.append("--force")
        result = subprocess.run(init_cmd, capture_output=True, text=True)
        if result.returncode != 0:
            print(result.stderr.strip() or result.stdout.strip(), file=sys.stderr)
            return result.returncode
        state_existed = False

    # Resolve the chat server port before rendering the HTML, so file:// opens
    # can still reach the loopback API.
    existing_port = read_small(os.path.join(bridge_dir, ".server_port"))
    if not existing_port.isdigit() or not health_ok(int(existing_port), bridge_dir):
        chosen_port = pick_port(args.port)
    else:
        chosen_port = int(existing_port)

    session = args.session or ""
    branch = session[len("bmad-comms-") :] if session.startswith("bmad-comms-") else session
    branch = sanitize_branch(branch) if branch else "chat"
    chat_title = f"Comms {branch}"

    # The chat UI is authored as small files in scripts/comms/ (BC-047) and
    # built into one self-contained page, so file:// opens still work.
    if scripts_dir not in sys.path:
        sys.path.insert(0, scripts_dir)
    from build_comms import build_page

    html_template = build_page()
    html = (
        html_template.replace("__DEFAULT_PORT__", str(chosen_port))
        .replace("__CHAT_TITLE__", chat_title)
        .replace("__BRANCH_NAME__", branch)
    )
    with open(os.path.join(bridge_dir, "comms.html"), "w", encoding="utf-8") as fh:
        fh.write(html)

    # BC-083: chats under ~/.bmad-comms (or with --hub) also get the hub,
    # one server for every chat. Their remote access is the hub's: only the
    # hub listens on this Mac's Tailscale address, with one token, and chat
    # servers stay on 127.0.0.1. A chat that already has its own remote
    # access (`.remote_access`) keeps it exactly as it was.
    home = hub_home()
    in_home = (os.path.realpath(bridge_dir) + os.sep).startswith(os.path.realpath(PERSISTENT_ROOT) + os.sep)
    use_hub = args.hub or in_home
    chat_remote_file = os.path.join(bridge_dir, ".remote_access")
    via_hub = use_hub and saved_remote_mode(chat_remote_file) is None
    remote_file = os.path.join(home, "remote.json") if via_hub else chat_remote_file
    remote = None
    saved_mode = saved_remote_mode(remote_file)
    mode = args.remote or saved_mode
    if mode == "off":
        if saved_mode == "tailscale-https":
            try:
                problem = tailscale_serve(tailscale_info(), 0, on=False)
                if problem:
                    print(f"could not turn off tailscale serve: {problem}", file=sys.stderr)
            except RuntimeError as exc:
                print(f"could not turn off tailscale serve: {exc}", file=sys.stderr)
        if os.path.exists(remote_file):
            os.remove(remote_file)
    elif mode in ("tailscale", "tailscale-https"):
        try:
            info = tailscale_info()
            if mode == "tailscale-https" and not info["cert_domains"]:
                raise RuntimeError(
                    "HTTPS certificates are off in this tailnet. Turn on HTTPS Certificates at "
                    "https://login.tailscale.com/admin/dns, then rerun with --remote tailscale-https"
                )
            remote = {"mode": mode, "ip": info["ip"], "dns": info["dns"]}
        except RuntimeError as exc:
            if args.remote:
                print(f"remote access not enabled: {exc}", file=sys.stderr)
                return 2
            print(f"remote access paused: {exc}", file=sys.stderr)
    chat_hosts = [remote["ip"]] if remote and not via_hub else []
    port, reused = ensure_server(bridge_dir, bridge_py, args.port or chosen_port, chat_hosts)
    # BC-084: setup reopens a chat that `bridge.py stop-chat` stopped.
    try:
        with open(state_file, encoding="utf-8") as fh:
            was_stopped = bool(json.load(fh).get("stopped_at"))
    except (OSError, ValueError, AttributeError):
        was_stopped = False
    if was_stopped:
        subprocess.run([sys.executable, bridge_py, "reopen"], capture_output=True, text=True)
    if remote and not via_hub:
        ensure_access_token(bridge_dir)
        remote["port"] = port
        if remote["mode"] == "tailscale-https":
            problem = tailscale_serve(info, port, on=True)
            if problem:
                print(f"https not enabled: {problem}", file=sys.stderr)
                remote["mode"] = "tailscale"
        with open(remote_file, "w", encoding="utf-8") as fh:
            json.dump(remote, fh)
    hub_port = None
    if use_hub:
        if remote and via_hub:
            # Saved before the hub starts: the hub's listen addresses come from it.
            os.makedirs(home, mode=0o700, exist_ok=True)
            remote["port"] = args.hub_port
            with open(remote_file, "w", encoding="utf-8") as fh:
                json.dump(remote, fh)
        try:
            hub_port, _ = ensure_hub(scripts_dir, args.hub_port)
        except Exception as exc:  # noqa: BLE001  never fail setup because of the hub
            print(f"hub_error={exc}")
    if remote and via_hub:
        if hub_port:
            from hub import ensure_token

            ensure_token(home)
            if remote["mode"] == "tailscale-https":
                problem = tailscale_serve(info, hub_port, on=True)
                if problem:
                    print(f"https not enabled: {problem}", file=sys.stderr)
                    remote["mode"] = "tailscale"
                    with open(remote_file, "w", encoding="utf-8") as fh:
                        json.dump(remote, fh)
        else:
            print("remote access paused: it goes through the hub, which is not running", file=sys.stderr)
            remote = None

    bundled_command = os.path.join(skill_dir, "commands", "bmad-comms.md")
    agents_command = os.path.expanduser("~/.agents/commands/bmad-comms.md")
    if os.path.isfile(bundled_command):
        os.makedirs(os.path.dirname(agents_command), exist_ok=True)
        shutil.copyfile(bundled_command, agents_command)
        print(f"command_installed={agents_command}")

    if not args.skip_command_sync:
        try:
            if scripts_dir not in sys.path:
                sys.path.insert(0, scripts_dir)
            from sync_commands import print_report, sync_commands

            sync_result = sync_commands()
            print_report(sync_result, show_identical=False)
        except Exception as exc:  # never fail bridge setup because of command sync
            print(f"command sync skipped: {exc}", file=sys.stderr)

    print(f"bridge_dir={bridge_dir}")
    print(f"state_existed={'1' if state_existed else '0'}")
    print(f"protocol={os.path.join(bridge_dir, 'PROTOCOL.md')}")
    print(f"tester_prompt={os.path.join(bridge_dir, 'TESTER_PROMPT.md')}")
    print(f"comms_html={os.path.join(bridge_dir, 'comms.html')}")
    print(f"bridge_py={bridge_py}")
    print(f"artifacts_dir={os.path.join(bridge_dir, 'artifacts')}")
    print(f"session={args.session}")
    print(f"workspace={workspace}")
    print(f"server_url=http://127.0.0.1:{port}")
    print(f"server_port={port}")
    print(f"server_reused={'1' if reused else '0'}")
    if was_stopped:
        print("reopened=1")
    print(f"open_tickets={open_tickets()}")
    print_startup_load(workspace, skill_dir)
    archived = subprocess.run([sys.executable, bridge_py, "archive"], capture_output=True, text=True)
    if archived.stdout.strip():
        print(archived.stdout.strip())
    if hub_port:
        from urllib.parse import quote

        from hub import chat_id

        print(f"hub_url=http://127.0.0.1:{hub_port}/")
        print(f"hub_chat_url=http://127.0.0.1:{hub_port}/c/{quote(chat_id(bridge_dir), safe='')}/")
    if remote:
        host = remote["dns"] or remote["ip"]
        key = "hub_remote_url" if via_hub else "remote_url"
        # The full link carries the access token: never post it to the chat.
        if remote["mode"] == "tailscale-https":
            print(f"{key}=https://{remote['dns']}/")
        else:
            print(f"{key}=http://{host}:{remote['port']}/")
        print("remote_link=run: python3 \"" + bridge_py + "\" remote --show (prints the link with its token)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
