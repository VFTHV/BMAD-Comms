// Terminal host for the BMAD Comms desktop app.
//
// Runs in the background terminal daemon (a detached copy of the app started
// with --terminal-daemon) and owns a set of real PTYs (one per agent spawned
// into the desktop app or shell opened from the Terminal tab). It exposes a
// small token-protected HTTP API on 127.0.0.1:
//
//   GET  /health    -> {"ok": true, "terminals": [...], "app_connected": bool}
//   GET  /events    -> Server-Sent Events: "changed" (terminal list) and
//                      "data" ({id, data, offset}) for terminal output
//   POST /attach    -> {"id", "history", "offset", "exited"}  {id}
//   POST /input     -> {"ok": true}   {id, data}
//   POST /resize    -> {"ok": true}   {id, cols, rows}
//   POST /spawn     -> {"id": "t-..."}   {script_path, cwd, title, ...}
//   POST /kill      -> {"ok": true}      {id}
//   POST /detach    -> {"ok": true}      {id}
//   POST /shutdown  -> {"ok": true}      closes every terminal and exits
//
// The port and token are written to ~/.bmad-comms/terminal_host.json (0600).
// The same server also serves the xterm.js assets to the chat page
// (GET /assets/xterm.js etc, no token needed). Because the host runs outside
// the Electron window process, terminals survive closing the app window or
// quitting the app: reopen the app and it reconnects to the same host.

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const pty = require("node-pty");

const BUFFER_LIMIT = 512 * 1024;
const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 30;
const MAX_BODY_BYTES = 1024 * 1024;
const SSE_HEARTBEAT_MS = 15000;

const ASSET_FILES = {
  "xterm.js": ["@xterm", "xterm", "lib", "xterm.js"],
  "xterm.css": ["@xterm", "xterm", "css", "xterm.css"],
  "addon-fit.js": ["@xterm", "addon-fit", "lib", "addon-fit.js"],
};

/** @type {Map<string, any>} */
const terminals = new Map();
/** @type {Set<import("node:http").ServerResponse>} */
const sseClients = new Set();
let server = null;
let port = 0;
let token = "";
let assetsBase = "";
let rootDir = "";
let heartbeatTimer = null;
let onChange = null;
let onShutdown = null;
let shuttingDown = false;

function hostFile() {
  return process.env.BMAD_TERMINAL_HOST_FILE || path.join(os.homedir(), ".bmad-comms", "terminal_host.json");
}

function userShell() {
  if (process.env.SHELL && fs.existsSync(process.env.SHELL)) return process.env.SHELL;
  try {
    const shell = os.userInfo().shell;
    if (shell && fs.existsSync(shell)) return shell;
  } catch {
    // fall through
  }
  return "/bin/zsh";
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

function ptyEnv() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ITERM_SESSION_ID;
  delete env.TERM_SESSION_ID;
  // When the desktop app was launched from another Claude Code session, its
  // env carries that session's markers. Strip them so terminals started here
  // are fresh, independent sessions (nested markers make Claude exit at once).
  for (const key of Object.keys(env)) {
    if (
      key === "CLAUDECODE" ||
      key === "CLAUDE_PID" ||
      key === "CLAUDE_EFFORT" ||
      key.startsWith("CLAUDE_CODE_") ||
      key.startsWith("ANTHROPIC_")
    ) {
      delete env[key];
    }
  }
  env.TERM = "xterm-256color";
  env.COLORTERM = "truecolor";
  env.LANG = env.LANG || "en_US.UTF-8";
  return env;
}

function newId() {
  return `t-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
}

// node-pty's prebuilt spawn-helper sometimes lands without its executable bit
// (npm tarballs and asar unpacking both drop it); posix_spawnp then fails.
function ensureSpawnHelperExecutable() {
  const unpacked = rootDir.replace(/app\.asar$/, "app.asar.unpacked");
  const rel = path.join("node_modules", "node-pty", "prebuilds", `${process.platform}-${process.arch}`, "spawn-helper");
  const candidates = [
    path.join(unpacked, rel),
    path.join(rootDir, rel),
    path.join(unpacked, "node_modules", "node-pty", "build", "Release", "spawn-helper"),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) fs.chmodSync(candidate, 0o755);
    } catch {
      // best effort
    }
  }
}

function listTerminals() {
  return [...terminals.values()].map((term) => ({
    id: term.id,
    title: term.title,
    participant: term.participant,
    kind: term.kind,
    cli: term.cli,
    exited: term.exited,
    exitCode: term.exitCode,
  }));
}

function writeSse(res, event, payload) {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    return true;
  } catch {
    return false;
  }
}

function broadcast(event, payload) {
  for (const res of [...sseClients]) {
    if (!writeSse(res, event, payload)) sseClients.delete(res);
  }
}

function notifyChanged() {
  const terminalsList = listTerminals();
  broadcast("changed", { terminals: terminalsList });
  if (typeof onChange === "function") {
    try {
      onChange(terminalsList);
    } catch {
      // status display failures must not break terminals
    }
  }
}

function sendData(term, data, offset) {
  broadcast("data", { id: term.id, data, offset });
}

function appendBuffer(term, data) {
  term.buffer += data;
  if (term.buffer.length > BUFFER_LIMIT) {
    const cut = term.buffer.length - BUFFER_LIMIT;
    let start = term.buffer.indexOf("\n", cut);
    if (start === -1) start = cut;
    const drop = start + 1;
    term.buffer = term.buffer.slice(drop);
    term.bufferStart += drop;
  }
}

function spawnTerminal(options = {}) {
  const scriptPath = options.script_path;
  if (typeof scriptPath !== "string" || !path.isAbsolute(scriptPath)) {
    throw new Error("script_path must be an absolute path");
  }
  if (!fs.existsSync(scriptPath)) {
    throw new Error(`script not found: ${scriptPath}`);
  }
  const cols = Number.isInteger(options.cols) && options.cols > 0 ? options.cols : DEFAULT_COLS;
  const rows = Number.isInteger(options.rows) && options.rows > 0 ? options.rows : DEFAULT_ROWS;
  const cwd = typeof options.cwd === "string" && fs.existsSync(options.cwd) ? options.cwd : os.homedir();
  const shell = userShell();
  ensureSpawnHelperExecutable();
  const ptyProcess = pty.spawn(shell, ["-ilc", `bash ${shellQuote(scriptPath)}`], {
    name: "xterm-256color",
    cols,
    rows,
    cwd,
    env: ptyEnv(),
  });
  const term = {
    id: newId(),
    title: String(options.title || options.participant || path.basename(scriptPath)),
    participant: String(options.participant || ""),
    kind: String(options.kind || ""),
    cli: String(options.cli || ""),
    pty: ptyProcess,
    buffer: "",
    bufferStart: 0,
    outputTotal: 0,
    cols,
    rows,
    exited: false,
    exitCode: null,
    createdAt: Date.now(),
  };
  terminals.set(term.id, term);

  ptyProcess.onData((data) => {
    const offset = term.outputTotal;
    term.outputTotal += data.length;
    appendBuffer(term, data);
    sendData(term, data, offset);
  });
  ptyProcess.onExit(({ exitCode }) => {
    term.exited = true;
    term.exitCode = typeof exitCode === "number" ? exitCode : null;
    notifyChanged();
  });

  notifyChanged();
  return term;
}

function signalTree(term, signal) {
  const pid = term.pty.pid;
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    try {
      term.pty.kill(signal);
      return true;
    } catch {
      return false;
    }
  }
}

function closeTerminal(id) {
  const term = terminals.get(id);
  if (!term) return false;
  terminals.delete(id);
  if (!term.exited) {
    signalTree(term, "SIGHUP");
    const timer = setTimeout(() => {
      if (!term.exited) signalTree(term, "SIGKILL");
    }, 800);
    if (typeof timer.unref === "function") timer.unref();
  }
  sendData(term, "\r\n[terminal closed]\r\n", term.outputTotal);
  notifyChanged();
  return true;
}

function closeAllTerminals() {
  for (const id of [...terminals.keys()]) closeTerminal(id);
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function serveAsset(res, name) {
  const parts = ASSET_FILES[name];
  if (!parts) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("not found");
    return;
  }
  const filePath = path.join(rootDir, "node_modules", ...parts);
  let data;
  try {
    data = fs.readFileSync(filePath);
  } catch {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("asset missing");
    return;
  }
  const contentType = name.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8";
  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": data.length,
    "Cache-Control": "public, max-age=3600",
  });
  res.end(data);
}

function handleEvents(req, res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write("retry: 1000\n\n");
  sseClients.add(res);
  writeSse(res, "changed", { terminals: listTerminals() });
  req.on("close", () => {
    sseClients.delete(res);
  });
}

function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(num)));
}

async function handleRequest(req, res) {
  let url;
  try {
    url = new URL(req.url || "/", "http://127.0.0.1");
  } catch {
    sendJson(res, 400, { error: "bad request" });
    return;
  }
  if (req.method === "GET" && url.pathname.startsWith("/assets/")) {
    serveAsset(res, url.pathname.slice("/assets/".length));
    return;
  }
  if (req.headers["x-bmad-token"] !== token) {
    sendJson(res, 401, { error: "unauthorized" });
    return;
  }
  if (req.method === "GET" && url.pathname === "/health") {
    sendJson(res, 200, {
      ok: true,
      terminals: listTerminals(),
      app_connected: sseClients.size > 0,
      daemon: true,
    });
    return;
  }
  if (req.method === "GET" && url.pathname === "/events") {
    handleEvents(req, res);
    return;
  }
  if (req.method === "POST" && url.pathname === "/attach") {
    try {
      const body = await readJsonBody(req);
      const term = typeof body.id === "string" ? terminals.get(body.id) : null;
      if (!term) {
        sendJson(res, 404, { error: "not found" });
        return;
      }
      sendJson(res, 200, {
        id: term.id,
        history: term.buffer,
        offset: term.outputTotal,
        bufferStart: term.bufferStart,
        exited: term.exited,
      });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return;
  }
  if (req.method === "POST" && url.pathname === "/detach") {
    try {
      await readJsonBody(req);
    } catch {
      // ignore malformed body
    }
    sendJson(res, 200, { ok: true });
    return;
  }
  if (req.method === "POST" && url.pathname === "/input") {
    try {
      const body = await readJsonBody(req);
      const term = typeof body.id === "string" ? terminals.get(body.id) : null;
      if (!term) {
        sendJson(res, 404, { ok: false });
        return;
      }
      if (!term.exited) {
        try {
          term.pty.write(String(body.data ?? ""));
        } catch {
          // process already gone
        }
      }
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return;
  }
  if (req.method === "POST" && url.pathname === "/resize") {
    try {
      const body = await readJsonBody(req);
      const term = typeof body.id === "string" ? terminals.get(body.id) : null;
      if (!term) {
        sendJson(res, 404, { ok: false });
        return;
      }
      if (!term.exited) {
        const safeCols = clampInt(body.cols, 2, 500, 0);
        const safeRows = clampInt(body.rows, 1, 300, 0);
        if (safeCols && safeRows) {
          term.cols = safeCols;
          term.rows = safeRows;
          try {
            term.pty.resize(safeCols, safeRows);
          } catch {
            // process already gone
          }
        }
      }
      sendJson(res, 200, { ok: true });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return;
  }
  if (req.method === "POST" && url.pathname === "/spawn") {
    try {
      const body = await readJsonBody(req);
      const term = spawnTerminal(body);
      sendJson(res, 200, { id: term.id, title: term.title, participant: term.participant });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return;
  }
  if (req.method === "POST" && url.pathname === "/kill") {
    try {
      const body = await readJsonBody(req);
      const closed = typeof body.id === "string" ? closeTerminal(body.id) : false;
      sendJson(res, closed ? 200 : 404, { ok: closed });
    } catch (err) {
      sendJson(res, 400, { error: err?.message || String(err) });
    }
    return;
  }
  if (req.method === "POST" && url.pathname === "/shutdown") {
    sendJson(res, 200, { ok: true });
    if (!shuttingDown) {
      shuttingDown = true;
      setTimeout(() => {
        try {
          if (typeof onShutdown === "function") onShutdown();
          else stopTerminalHost();
        } catch {
          // shutting down anyway
        }
      }, 25);
    }
    return;
  }
  sendJson(res, 404, { error: "not found" });
}

function writeHostFile() {
  const file = hostFile();
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const info = {
    port,
    token,
    pid: process.pid,
    app: "bmad-comms-desktop",
    daemon: true,
    started_at: Date.now(),
  };
  fs.writeFileSync(file, JSON.stringify(info), { mode: 0o600 });
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // best effort
  }
}

function removeHostFile() {
  const file = hostFile();
  try {
    const raw = fs.readFileSync(file, "utf8");
    const info = JSON.parse(raw);
    if (info.pid === process.pid) fs.unlinkSync(file);
  } catch {
    // already gone
  }
}

function startTerminalHost(options = {}) {
  rootDir = options.rootDir || path.join(__dirname);
  onChange = typeof options.onChange === "function" ? options.onChange : null;
  onShutdown = typeof options.onShutdown === "function" ? options.onShutdown : null;
  shuttingDown = false;
  token = crypto.randomBytes(24).toString("hex");
  return new Promise((resolve, reject) => {
    server = http.createServer((req, res) => {
      handleRequest(req, res).catch((err) => {
        try {
          sendJson(res, 500, { error: err?.message || String(err) });
        } catch {
          // headers already sent
        }
      });
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      port = server.address().port;
      assetsBase = `http://127.0.0.1:${port}/assets/`;
      heartbeatTimer = setInterval(() => {
        for (const res of [...sseClients]) {
          try {
            res.write(": ping\n\n");
          } catch {
            sseClients.delete(res);
          }
        }
      }, SSE_HEARTBEAT_MS);
      if (typeof heartbeatTimer.unref === "function") heartbeatTimer.unref();
      writeHostFile();
      notifyChanged();
      resolve({ port, assetsBase, pid: process.pid });
    });
  });
}

function stopTerminalHost() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  for (const res of [...sseClients]) {
    try {
      res.end();
    } catch {
      // already closed
    }
  }
  sseClients.clear();
  closeAllTerminals();
  removeHostFile();
  if (server) {
    const current = server;
    server = null;
    try {
      current.close();
    } catch {
      // ignore
    }
    try {
      if (typeof current.closeAllConnections === "function") current.closeAllConnections();
    } catch {
      // ignore
    }
  }
  port = 0;
  assetsBase = "";
}

module.exports = {
  startTerminalHost,
  stopTerminalHost,
  closeAllTerminals,
  listTerminals,
};
