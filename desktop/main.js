// BMAD Comms desktop shell.
//
// A thin Electron window on the bmad-comms hub (http://127.0.0.1:8764/): the
// same page the browser opens, so the chat page, the chat cards, attachments
// and recording all come from the skill as installed under
// ~/.agents/skills/bmad-comms/scripts. Closing the browser tab does not affect
// this window and closing this window does not affect the browser: the hub
// keeps running on its own.
//
// On launch the app checks the hub's health and, when it is not running,
// starts it with `hub.py ensure` (the same ensure_hub path setup_comms uses,
// so the hub's pid/port files, code hash and Tailscale remote setting stay
// consistent).
//
// The app also hosts agent terminals (xterm.js + node-pty; see
// terminal-host.js). bridge.py spawns into them when the chat's terminal
// target says so; closing the window or quitting the app closes every
// terminal.

const { app, BrowserWindow, Menu, session, shell, systemPreferences } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const terminalHost = require("./terminal-host");

const HUB_PORT = Number(process.env.BMAD_COMMS_HUB_PORT) || 8764;
const HUB_ORIGIN = `http://127.0.0.1:${HUB_PORT}`;
const HUB_URL = `${HUB_ORIGIN}/`;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const APP_NAME = "BMAD Comms";

let mainWindow = null;

function scriptsCandidates() {
  return [
    process.env.BMAD_COMMS_SCRIPTS,
    path.join(os.homedir(), ".agents", "skills", "bmad-comms", "scripts"),
    path.join(os.homedir(), ".claude", "skills", "bmad-comms", "scripts"),
  ].filter(Boolean);
}

function findScriptsDir() {
  for (const dir of scriptsCandidates()) {
    if (fs.existsSync(path.join(dir, "hub.py"))) return dir;
  }
  return null;
}

function isLocalUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (!LOCAL_HOSTS.has(url.hostname)) return false;
    return !url.port || url.port === String(HUB_PORT);
  } catch {
    return false;
  }
}

function hubHealthy(timeoutMs = 800) {
  return new Promise((resolve) => {
    const req = http.get(`${HUB_ORIGIN}/hub/health`, { timeout: timeoutMs }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => {
        try {
          resolve(res.statusCode === 200 && JSON.parse(body).hub === true);
        } catch {
          resolve(false);
        }
      });
    });
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
  });
}

function runEnsureHub(scriptsDir) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "python3",
      [path.join(scriptsDir, "hub.py"), "ensure", "--port", String(HUB_PORT)],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
    });
    child.stderr.on("data", (chunk) => {
      err += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(out.trim());
      else reject(new Error(err.trim() || `hub.py ensure exited with code ${code}`));
    });
  });
}

async function ensureHub() {
  if (await hubHealthy()) return;
  const scriptsDir = findScriptsDir();
  if (!scriptsDir) {
    throw new Error(
      "The bmad-comms skill scripts were not found. Install the skill first " +
        "(~/.agents/skills/bmad-comms/scripts/hub.py), or set BMAD_COMMS_SCRIPTS.",
    );
  }
  await runEnsureHub(scriptsDir);
  for (let i = 0; i < 60; i += 1) {
    if (await hubHealthy()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`The hub did not answer on ${HUB_ORIGIN} after starting it.`);
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[ch]);
}

function errorPageUrl(message) {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${APP_NAME}</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #0f172a; color: #e2e8f0; }
  main { max-width: 560px; padding: 32px; }
  h1 { font-size: 18px; margin: 0 0 12px; }
  p { margin: 0 0 12px; color: #cbd5e1; }
  pre { white-space: pre-wrap; word-break: break-word; background: rgba(148, 163, 184, 0.15); padding: 12px; border-radius: 8px; }
  button { margin-top: 8px; padding: 8px 14px; border: 1px solid #475569; border-radius: 8px; background: #1e293b; color: #e2e8f0; font: inherit; cursor: pointer; }
  button:hover { border-color: #94a3b8; }
</style>
</head>
<body>
<main>
  <h1>Could not reach the bmad-comms hub</h1>
  <p>The desktop app could not start or reach the hub at <code>${escapeHtml(HUB_ORIGIN)}</code>.</p>
  <pre>${escapeHtml(message)}</pre>
  <p>Open the hub once with <code>setup_comms.py</code>, or check that Python 3 is on PATH, then retry.</p>
  <button type="button" onclick="location.href='${escapeHtml(HUB_URL)}'">Retry</button>
</main>
</body>
</html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function configurePermissions() {
  const ses = session.defaultSession;
  const allowedPermissions = new Set([
    "media",
    "clipboard-read",
    "clipboard-sanitized-write",
    "fullscreen",
    "notifications",
  ]);
  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const url = details?.requestingUrl || webContents?.getURL() || "";
    if (!isLocalUrl(url) || !allowedPermissions.has(permission)) {
      callback(false);
      return;
    }
    if (permission === "media") {
      const types = Array.isArray(details?.mediaTypes) ? details.mediaTypes : [];
      if (types.includes("video")) {
        callback(false);
        return;
      }
      if (process.platform === "darwin" && systemPreferences?.askForMediaAccess) {
        systemPreferences
          .askForMediaAccess("microphone")
          .then((granted) => callback(Boolean(granted)))
          .catch(() => callback(false));
        return;
      }
    }
    callback(true);
  });
  ses.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    const origin = requestingOrigin || webContents?.getURL() || "";
    return isLocalUrl(origin) && allowedPermissions.has(permission);
  });
}

function buildMenu() {
  const isMac = process.platform === "darwin";
  const template = [
    ...(isMac
      ? [
          {
            label: APP_NAME,
            submenu: [
              { role: "about" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "pasteAndMatchStyle" },
        { role: "delete" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { role: "reload" },
        { role: "forceReload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        { role: "toggleDevTools" },
      ],
    },
    {
      label: "Window",
      submenu: [
        { role: "minimize" },
        { role: "zoom" },
        { type: "separator" },
        { role: "front" },
        ...(isMac ? [{ type: "separator" }, { role: "window" }] : []),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(url = HUB_URL) {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 860,
    minHeight: 560,
    title: APP_NAME,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      plugins: true,
      spellcheck: true,
    },
  });

  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (isLocalUrl(target)) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 1100,
          height: 800,
          title: APP_NAME,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            plugins: true,
          },
        },
      };
    }
    if (/^(https?:|mailto:)/i.test(target)) shell.openExternal(target);
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, target) => {
    if (isLocalUrl(target)) return;
    event.preventDefault();
    if (/^(https?:|mailto:)/i.test(target)) shell.openExternal(target);
  });

  win.webContents.on("will-attach-webview", (event) => event.preventDefault());

  win.loadURL(url).catch(() => {});
  return win;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.setName(APP_NAME);
  app.on("second-instance", () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    configurePermissions();
    buildMenu();
    try {
      await terminalHost.startTerminalHost({ rootDir: app.getAppPath() });
    } catch (err) {
      console.error("terminal host failed to start:", err);
    }
    let url = HUB_URL;
    try {
      await ensureHub();
    } catch (err) {
      url = errorPageUrl(err?.message || String(err));
    }
    mainWindow = createWindow(url);
    app.on("activate", async () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        try {
          await terminalHost.startTerminalHost({ rootDir: app.getAppPath() });
        } catch (err) {
          console.error("terminal host failed to start:", err);
        }
        mainWindow = createWindow(HUB_URL);
      }
    });
  });

  app.on("before-quit", () => {
    terminalHost.stopTerminalHost();
  });

  app.on("window-all-closed", () => {
    terminalHost.stopTerminalHost();
    if (process.platform !== "darwin") app.quit();
  });
}
