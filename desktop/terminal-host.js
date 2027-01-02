// Terminal host for the BMAD Comms desktop app.
//
// Runs inside the Electron main process. It owns a set of real PTYs (one per
// agent spawned into the desktop app), streams their output to the chat page's
// Terminal tab over IPC, and exposes a small token-protected HTTP API on
// 127.0.0.1 so bridge.py can spawn and close terminals:
//
//   GET  /health   -> {"ok": true, "terminals": [...]}
//   POST /spawn    -> {"id": "t-..."}   {script_path, cwd, title, ...}
//   POST /kill     -> {"ok": true}      {id}
//
// The port and token are written to ~/.bmad-comms/terminal_host.json (0600).
// The same server also serves the xterm.js assets to the chat page
// (GET /assets/xterm.js etc, no token needed). Closing the app closes every
// terminal (Option C, like an IDE).

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { BrowserWindow, ipcMain } = require("electron");
const pty = require("node-pty");

const HOST_FILE = path.join(os.homedir(), ".bmad-comms", "terminal_host.json");
const BUFFER_LIMIT = 512 * 1024;
const DEFAULT_COLS = 120;
const DEFAULT_ROWS = 30;
const MAX_BODY_BYTES = 1024 * 1024;

const ASSET_FILES = {
  "xterm.js": ["@xterm", "xterm", "lib", "xterm.js"],
  "xterm.css": ["@xterm", "xterm", "css", "xterm.css"],
  "addon-fit.js": ["@xterm", "addon-fit", "lib", "addon-fit.js"],
};

/** @type {Map<string, any>} */
const terminals = new Map();
let server = null;
let port = 0;
let token = "";
let assetsBase = "";
let rootDir = "";
let ipcReady = false;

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

function notifyChanged() {
  const payload = { terminals: listTerminals() };
  for (const win of BrowserWindow.getAllWindows()) {
    const wc = win.webContents;
    if (!wc.isDestroyed()) wc.send("bmad-term-changed", payload);
  }
}

function sendData(term, data) {
  const payload = { id: term.id, data };
  for (const wc of [...term.subscribers]) {
    if (wc.isDestroyed()) {
      term.subscribers.delete(wc);
      continue;
    }
    wc.send("bmad-term-data", payload);
  }
}

function appendBuffer(term, data) {
  term.buffer += data;
  if (term.buffer.length > BUFFER_LIMIT) {
    const cut = term.buffer.length - BUFFER_LIMIT;
    let start = term.buffer.indexOf("\n", cut);
    if (start === -1) start = cut;
    term.buffer = term.buffer.slice(start + 1);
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
    cols,
    rows,
    exited: false,
    exitCode: null,
    subscribers: new Set(),
    createdAt: Date.now(),
  };
  terminals.set(term.id, term);

  ptyProcess.onData((data) => {
    appendBuffer(term, data);
    sendData(term, data);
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
  for (const wc of term.subscribers) {
    if (!wc.isDestroyed()) wc.send("bmad-term-data", { id, data: "\r\n[terminal closed]\r\n" });
  }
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
    sendJson(res, 200, { ok: true, terminals: listTerminals() });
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
  sendJson(res, 404, { error: "not found" });
}

function writeHostFile() {
  fs.mkdirSync(path.dirname(HOST_FILE), { recursive: true, mode: 0o700 });
  const info = { port, token, pid: process.pid, app: "bmad-comms-desktop" };
  fs.writeFileSync(HOST_FILE, JSON.stringify(info), { mode: 0o600 });
  try {
    fs.chmodSync(HOST_FILE, 0o600);
  } catch {
    // best effort
  }
}

function removeHostFile() {
  try {
    const raw = fs.readFileSync(HOST_FILE, "utf8");
    const info = JSON.parse(raw);
    if (info.pid === process.pid) fs.unlinkSync(HOST_FILE);
  } catch {
    // already gone
  }
}

function setupIpc() {
  if (ipcReady) return;
  ipcReady = true;
  ipcMain.on("bmad-term-config", (event) => {
    event.returnValue = { assetsBase };
  });
  ipcMain.handle("bmad-term-list", () => listTerminals());
  ipcMain.handle("bmad-term-attach", (event, id) => {
    const term = terminals.get(id);
    if (!term) return null;
    term.subscribers.add(event.sender);
    return { id: term.id, history: term.buffer, exited: term.exited };
  });
  ipcMain.handle("bmad-term-detach", (event, id) => {
    const term = terminals.get(id);
    if (term) term.subscribers.delete(event.sender);
    return true;
  });
  ipcMain.handle("bmad-term-kill", (_event, id) => closeTerminal(String(id)));
  ipcMain.on("bmad-term-input", (_event, id, data) => {
    const term = terminals.get(id);
    if (term && !term.exited) {
      try {
        term.pty.write(String(data));
      } catch {
        // process already gone
      }
    }
  });
  ipcMain.on("bmad-term-resize", (_event, id, cols, rows) => {
    const term = terminals.get(id);
    if (!term || term.exited) return;
    const safeCols = Math.max(2, Math.min(500, Number(cols) || 0));
    const safeRows = Math.max(1, Math.min(300, Number(rows) || 0));
    if (!safeCols || !safeRows) return;
    term.cols = safeCols;
    term.rows = safeRows;
    try {
      term.pty.resize(safeCols, safeRows);
    } catch {
      // process already gone
    }
  });
}

function startTerminalHost(options = {}) {
  rootDir = options.rootDir || path.join(__dirname);
  token = crypto.randomBytes(24).toString("hex");
  setupIpc();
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
      writeHostFile();
      resolve({ port, assetsBase });
    });
  });
}

function stopTerminalHost() {
  closeAllTerminals();
  removeHostFile();
  if (server) {
    try {
      server.close();
    } catch {
      // ignore
    }
    server = null;
  }
}

module.exports = {
  startTerminalHost,
  stopTerminalHost,
  closeAllTerminals,
  listTerminals,
};
