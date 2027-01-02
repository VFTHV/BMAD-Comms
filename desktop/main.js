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
// Agent terminals (xterm.js + node-pty; see terminal-host.js and
// terminal-client.js) live in a detached background daemon, so they survive
// closing the app, quitting it or reinstalling the bundle. Closing the window
// or quitting asks whether to keep live sessions in the background; while
// sessions are kept, the daemon shows a menu-bar icon with the session count
// and an "Open BMAD Comms" action. Reopening the app reconnects to the same
// terminals and their scrollback.

const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  dialog,
  ipcMain,
  nativeImage,
  session,
  shell,
  systemPreferences,
} = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const terminalHost = require("./terminal-host");
const terminalClient = require("./terminal-client");

const HUB_PORT = Number(process.env.BMAD_COMMS_HUB_PORT) || 8764;
const HUB_ORIGIN = `http://127.0.0.1:${HUB_PORT}`;
const HUB_URL = `${HUB_ORIGIN}/`;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);
const APP_NAME = "BMAD Comms";
const IS_DAEMON = process.argv.includes("--terminal-daemon");
// 16x16 template terminal icon: rounded window with ">_" prompt (black alpha).
const TRAY_ICON_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAALElEQVR42mNgGGzgP5EYp2ZSLBrkBvynhgv+D7gLsEXtEIoFsgygOCkPDAAAHQQt05YPYxcAAAAASUVORK5CYII=";

let mainWindow = null;
let tray = null;
let trayTerminals = [];
let allowQuit = false;
let quitDialogOpen = false;
let daemonStopping = false;

function cleanEnv() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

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

  win.on("close", (event) => {
    if (!allowQuit) {
      // Closing the window behaves like quitting the app: terminal sessions
      // are in the background daemon, so ask whether to keep or stop them.
      event.preventDefault();
      app.quit();
    }
  });

  win.loadURL(url).catch(() => {});
  return win;
}

function broadcastRenderer(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    const wc = win.webContents;
    if (!wc.isDestroyed()) wc.send(channel, payload);
  }
}

function setupTerminalBridge() {
  ipcMain.on("bmad-term-config", (event) => {
    event.returnValue = { assetsBase: terminalClient.getAssetsBase() };
  });
  ipcMain.handle("bmad-term-list", () => terminalClient.list());
  ipcMain.handle("bmad-term-attach", (_event, id) => terminalClient.attach(String(id)));
  ipcMain.handle("bmad-term-detach", (_event, id) => terminalClient.detach(String(id)));
  ipcMain.handle("bmad-term-kill", (_event, id) => terminalClient.kill(String(id)));
  ipcMain.on("bmad-term-input", (_event, id, data) => {
    terminalClient.write(String(id), String(data ?? ""));
  });
  ipcMain.on("bmad-term-resize", (_event, id, cols, rows) => {
    terminalClient.resize(String(id), cols, rows);
  });
  terminalClient.onData((payload) => broadcastRenderer("bmad-term-data", payload));
  terminalClient.onChanged((payload) => broadcastRenderer("bmad-term-changed", payload));
}

function launchDaemon() {
  // Give the background daemon its own Electron profile so it can run beside
  // the window process (same default userData would collide on Chromium's
  // profile lock).
  const profile = path.join(os.homedir(), ".bmad-comms", "terminal-daemon-profile");
  try {
    fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
  } catch {
    // best effort; Electron will create it
  }
  const args = process.defaultApp ? [app.getAppPath(), "--terminal-daemon"] : ["--terminal-daemon"];
  args.push(`--user-data-dir=${profile}`);
  const child = spawn(process.execPath, args, {
    detached: true,
    stdio: "ignore",
    env: cleanEnv(),
  });
  child.on("error", (err) => console.error("terminal daemon failed to launch:", err));
  child.unref();
}

function appBundlePath() {
  try {
    const exe = fs.realpathSync(process.execPath);
    const bundle = path.dirname(path.dirname(path.dirname(exe)));
    if (bundle.endsWith(".app")) return bundle;
  } catch {
    // not a packaged app bundle
  }
  return null;
}

function openMainApp() {
  if (process.defaultApp) {
    const child = spawn(process.execPath, [app.getAppPath()], {
      detached: true,
      stdio: "ignore",
      env: cleanEnv(),
    });
    child.on("error", () => {});
    child.unref();
    return;
  }
  const bundle = appBundlePath();
  if (process.platform === "darwin" && bundle) {
    const child = spawn("open", ["-a", bundle], { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
    return;
  }
  const child = spawn(process.execPath, [], { detached: true, stdio: "ignore", env: cleanEnv() });
  child.on("error", () => {});
  child.unref();
}

async function confirmStopDaemon() {
  if (daemonStopping) return;
  const { response } = await dialog.showMessageBox({
    type: "warning",
    buttons: ["Stop All Terminals", "Cancel"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
    message: "Stop all terminal sessions?",
    detail:
      "This closes every terminal running in the background, including agent sessions. BMAD Comms stays open.",
  });
  if (response !== 0) return;
  quitDaemon();
}

function quitDaemon() {
  if (daemonStopping) return;
  daemonStopping = true;
  trayTerminals = [];
  terminalHost.stopTerminalHost();
  if (tray) {
    try {
      tray.destroy();
    } catch {
      // already gone
    }
    tray = null;
  }
  // Give closeTerminal's 800 ms SIGKILL fallback a moment before exiting.
  setTimeout(() => app.quit(), 900);
}

function updateTray(terminals) {
  trayTerminals = Array.isArray(terminals) ? terminals : [];
  if (!tray) return;
  const active = trayTerminals.filter((term) => !term.exited).length;
  if (process.platform === "darwin" && typeof tray.setTitle === "function") {
    tray.setTitle(active > 0 ? ` ${active}` : "");
  }
  tray.setToolTip(
    active > 0
      ? `BMAD Comms — ${active} terminal session${active === 1 ? "" : "s"} running in the background`
      : "BMAD Comms — terminal background host (no live sessions)",
  );
  const items = [
    { label: "Open BMAD Comms", click: () => openMainApp() },
    { type: "separator" },
  ];
  if (!trayTerminals.length) {
    items.push({ label: "No terminal sessions", enabled: false });
  } else {
    trayTerminals.slice(0, 20).forEach((term) => {
      const title = term.title || term.participant || term.id;
      const suffix = term.participant ? ` (${term.participant})` : "";
      items.push({
        label: `${term.exited ? "○" : "●"} ${title}${suffix}${term.exited ? " — exited" : ""}`,
        click: () => openMainApp(),
      });
    });
    if (trayTerminals.length > 20) {
      items.push({ label: `… and ${trayTerminals.length - 20} more`, enabled: false });
    }
  }
  items.push({ type: "separator" });
  items.push({ label: "Stop All Terminals and Quit", click: () => confirmStopDaemon() });
  tray.setContextMenu(Menu.buildFromTemplate(items));
}

function createTray() {
  if (tray) return;
  const icon = nativeImage.createFromDataURL(TRAY_ICON_DATA_URL);
  if (process.platform === "darwin") icon.setTemplateImage(true);
  tray = new Tray(icon);
  tray.on("click", () => openMainApp());
  updateTray(terminalHost.listTerminals());
}

function runDaemon() {
  app.setName(APP_NAME);
  app.whenReady().then(async () => {
    if (process.platform === "darwin" && app.dock) app.dock.hide();
    const existing = terminalClient.readHostInfo();
    if (existing && existing.pid !== process.pid) {
      const health = await terminalClient.healthCheck(existing);
      if (health) {
        app.quit();
        return;
      }
    }
    try {
      await terminalHost.startTerminalHost({
        rootDir: app.getAppPath(),
        onChange: (list) => updateTray(list),
        onShutdown: () => quitDaemon(),
      });
    } catch (err) {
      console.error("terminal daemon failed to start:", err);
      app.quit();
      return;
    }
    createTray();
    updateTray(terminalHost.listTerminals());
  });
  app.on("window-all-closed", () => {
    // The daemon has no windows; keep running until stopped from the tray,
    // from /shutdown, or by a signal.
  });
  app.on("before-quit", () => {
    if (!daemonStopping) {
      daemonStopping = true;
      terminalHost.stopTerminalHost();
    }
  });
  process.on("SIGTERM", () => quitDaemon());
  process.on("SIGINT", () => quitDaemon());
}

function askTerminalDecision(terminals) {
  const active = terminals.filter((term) => !term.exited);
  if (!active.length) return Promise.resolve("stop");
  const count = active.length;
  const options = {
    type: "question",
    buttons: ["Keep in Background", "Stop Terminals and Quit", "Cancel"],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
    message: `Keep ${count} terminal session${count === 1 ? "" : "s"} running in the background?`,
    detail:
      "Keeping them lets agents and shells keep working after BMAD Comms closes. " +
      "Reopen BMAD Comms to see them again, or use the menu-bar icon to stop them. " +
      "Stopping closes every terminal session and its processes.",
  };
  const promise =
    mainWindow && !mainWindow.isDestroyed()
      ? dialog.showMessageBox(mainWindow, options)
      : dialog.showMessageBox(options);
  return promise.then(({ response }) => {
    if (response === 0) return "keep";
    if (response === 1) return "stop";
    return "cancel";
  });
}

async function decideAndQuit() {
  if (quitDialogOpen) return;
  quitDialogOpen = true;
  try {
    const terminals = await terminalClient.list();
    const decision = await askTerminalDecision(terminals);
    if (decision === "cancel") {
      quitDialogOpen = false;
      return;
    }
    if (decision === "keep") {
      // Leave the background daemon and its terminals running; only detach
      // this window process.
      terminalClient.close();
    } else {
      await terminalClient.shutdownHost();
    }
    allowQuit = true;
    quitDialogOpen = false;
    app.quit();
  } catch (err) {
    console.error("terminal quit prompt failed:", err);
    allowQuit = true;
    quitDialogOpen = false;
    terminalClient.close();
    app.quit();
  }
}

function runNormal() {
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
    setupTerminalBridge();
    try {
      await terminalClient.ensureHost({ launchDaemon });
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
        mainWindow = createWindow(HUB_URL);
      }
    });
  });

  app.on("before-quit", (event) => {
    if (allowQuit) return;
    event.preventDefault();
    decideAndQuit();
  });

  app.on("will-quit", () => {
    terminalClient.close();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

if (IS_DAEMON) {
  runDaemon();
} else {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    runNormal();
  }
}
