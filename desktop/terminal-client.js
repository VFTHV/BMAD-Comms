// Client for the detached BMAD Comms terminal host.
//
// The Electron window process never owns PTYs. A separate background daemon
// (the app started with --terminal-daemon) runs terminal-host.js and survives
// closing or reinstalling the app window. This module:
//
//   - finds the existing host through ~/.bmad-comms/terminal_host.json,
//   - starts the daemon when no host is running,
//   - streams its /events SSE feed to subscribers (main.js forwards to the
//     renderer over IPC),
//   - proxies list/attach/input/resize/kill over the host's token API.

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const REQUEST_TIMEOUT_MS = 5000;
const HEALTH_TIMEOUT_MS = 800;
const START_TIMEOUT_MS = 12000;
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });

let hostInfo = null;
let assetsBase = "";
let closed = false;
let eventRequest = null;
let eventResponse = null;
let reconnectTimer = null;
let eventGeneration = 0;
let sseBuffer = "";
const dataListeners = new Set();
const changedListeners = new Set();

function hostFile() {
  return process.env.BMAD_TERMINAL_HOST_FILE || path.join(os.homedir(), ".bmad-comms", "terminal_host.json");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readHostInfo() {
  try {
    const data = JSON.parse(fs.readFileSync(hostFile(), "utf8"));
    if (!data || typeof data !== "object") return null;
    if (!Number.isInteger(data.port) || data.port <= 0 || data.port > 65535) return null;
    if (typeof data.token !== "string" || !data.token) return null;
    return data;
  } catch {
    return null;
  }
}

function rawRequest(info, method, reqPath, payload, timeoutMs = REQUEST_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    if (!info) {
      reject(new Error("no terminal host"));
      return;
    }
    const body = payload === undefined ? null : Buffer.from(JSON.stringify(payload), "utf8");
    const headers = { "X-Bmad-Token": info.token };
    if (body) {
      headers["Content-Type"] = "application/json";
      headers["Content-Length"] = body.length;
    }
    const req = http.request(
      {
        host: "127.0.0.1",
        port: info.port,
        path: reqPath,
        method,
        headers,
        agent,
        timeout: timeoutMs,
      },
      (res) => {
        let size = 0;
        const chunks = [];
        res.on("data", (chunk) => {
          size += chunk.length;
          if (size > MAX_RESPONSE_BYTES) {
            req.destroy(new Error("terminal host response too large"));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          let json = null;
          try {
            json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode, json });
        });
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("terminal host request timed out")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function healthCheck(info, timeoutMs = HEALTH_TIMEOUT_MS) {
  try {
    const res = await rawRequest(info, "GET", "/health", undefined, timeoutMs);
    return res.status === 200 && res.json && res.json.ok === true ? res.json : null;
  } catch {
    return null;
  }
}

function startEvents() {
  stopEvents();
  if (!hostInfo || closed) return;
  const gen = ++eventGeneration;
  const info = hostInfo;
  sseBuffer = "";
  const req = http.get(
    {
      host: "127.0.0.1",
      port: info.port,
      path: "/events",
      headers: { "X-Bmad-Token": info.token, Accept: "text/event-stream" },
    },
    (res) => {
      if (gen !== eventGeneration) {
        res.resume();
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        scheduleReconnect(gen);
        return;
      }
      eventResponse = res;
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        if (gen !== eventGeneration) return;
        sseBuffer += chunk;
        let boundary = sseBuffer.indexOf("\n\n");
        while (boundary !== -1) {
          const block = sseBuffer.slice(0, boundary);
          sseBuffer = sseBuffer.slice(boundary + 2);
          handleSseBlock(block, gen);
          boundary = sseBuffer.indexOf("\n\n");
        }
      });
      res.on("end", () => scheduleReconnect(gen));
      res.on("close", () => scheduleReconnect(gen));
      res.on("error", () => scheduleReconnect(gen));
    },
  );
  eventRequest = req;
  req.on("error", () => scheduleReconnect(gen));
}

function stopEvents() {
  eventGeneration += 1;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (eventRequest) {
    try {
      eventRequest.destroy();
    } catch {
      // already done
    }
    eventRequest = null;
  }
  if (eventResponse) {
    try {
      eventResponse.destroy();
    } catch {
      // already done
    }
    eventResponse = null;
  }
  sseBuffer = "";
}

function scheduleReconnect(gen) {
  if (gen !== eventGeneration || closed || !hostInfo) return;
  if (eventRequest) {
    try {
      eventRequest.destroy();
    } catch {
      // already gone
    }
  }
  eventRequest = null;
  eventResponse = null;
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (gen === eventGeneration && !closed && hostInfo) startEvents();
  }, 1000);
}

function handleSseBlock(block, gen) {
  let eventName = "message";
  const dataLines = [];
  for (const line of block.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("event:")) eventName = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
  }
  if (!dataLines.length) return;
  let payload;
  try {
    payload = JSON.parse(dataLines.join("\n"));
  } catch {
    return;
  }
  if (gen !== eventGeneration) return;
  if (eventName === "data") {
    for (const listener of [...dataListeners]) {
      try {
        listener(payload);
      } catch {
        // listener errors must not break the stream
      }
    }
  } else if (eventName === "changed") {
    for (const listener of [...changedListeners]) {
      try {
        listener(payload);
      } catch {
        // listener errors must not break the stream
      }
    }
  }
}

function adoptHost(info, health) {
  hostInfo = {
    port: info.port,
    token: info.token,
    pid: info.pid,
    app: info.app,
    daemon: true,
  };
  assetsBase = `http://127.0.0.1:${info.port}/assets/`;
  startEvents();
  return health;
}

async function ensureHost({ launchDaemon }) {
  closed = false;
  const existing = readHostInfo();
  if (existing) {
    const health = await healthCheck(existing);
    if (health) return adoptHost(existing, health);
  }
  const oldPid = existing && existing.pid;
  const oldToken = existing && existing.token;
  if (typeof launchDaemon === "function") launchDaemon();
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(100);
    const info = readHostInfo();
    if (!info) continue;
    if (info.pid === oldPid && info.token === oldToken) continue;
    const health = await healthCheck(info);
    if (health) return adoptHost(info, health);
  }
  throw new Error("the terminal background host did not start");
}

function getAssetsBase() {
  return assetsBase;
}

function getHostInfo() {
  return hostInfo;
}

function onData(listener) {
  dataListeners.add(listener);
  return () => dataListeners.delete(listener);
}

function onChanged(listener) {
  changedListeners.add(listener);
  return () => changedListeners.delete(listener);
}

async function api(method, reqPath, payload, timeoutMs = REQUEST_TIMEOUT_MS) {
  if (!hostInfo) return null;
  try {
    return await rawRequest(hostInfo, method, reqPath, payload, timeoutMs);
  } catch {
    return null;
  }
}

async function list() {
  const res = await api("GET", "/health", undefined, 1500);
  return res && res.status === 200 && res.json && Array.isArray(res.json.terminals) ? res.json.terminals : [];
}

async function attach(id) {
  const res = await api("POST", "/attach", { id });
  if (res && res.status === 200 && res.json) return res.json;
  return null;
}

async function detach(id) {
  await api("POST", "/detach", { id }, 1500);
  return true;
}

async function kill(id) {
  const res = await api("POST", "/kill", { id });
  return Boolean(res && res.status === 200 && res.json && res.json.ok === true);
}

function write(id, data) {
  api("POST", "/input", { id, data }, 1500).catch(() => {});
}

function resize(id, cols, rows) {
  api("POST", "/resize", { id, cols, rows }, 1500).catch(() => {});
}

async function shutdownHost() {
  const info = hostInfo || readHostInfo();
  if (!info) {
    close();
    return;
  }
  try {
    await rawRequest(info, "POST", "/shutdown", undefined, 3000);
  } catch {
    // host may already be gone
  }
  hostInfo = null;
  assetsBase = "";
  stopEvents();
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    if (!(await healthCheck(info, 250))) break;
    await sleep(100);
  }
  if (await healthCheck(info, 250)) {
    try {
      if (Number.isInteger(info.pid) && info.pid > 1) process.kill(info.pid, "SIGTERM");
    } catch {
      // already gone
    }
  }
  try {
    const current = readHostInfo();
    if (current && current.pid === info.pid && current.token === info.token) fs.unlinkSync(hostFile());
  } catch {
    // best effort
  }
  close();
}

function close() {
  closed = true;
  stopEvents();
  try {
    agent.destroy();
  } catch {
    // ignore
  }
}

module.exports = {
  readHostInfo,
  healthCheck,
  ensureHost,
  getAssetsBase,
  getHostInfo,
  onData,
  onChanged,
  list,
  attach,
  detach,
  kill,
  write,
  resize,
  shutdownHost,
  close,
};
