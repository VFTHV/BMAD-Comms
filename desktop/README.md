# BMAD Comms desktop app (Electron)

A thin Electron window on the bmad-comms **hub** (`http://127.0.0.1:8764/`). It
loads the same chat page as the browser, so the browser and the desktop app
can both be open at once, and closing the browser tab does not touch the app
(or the other way round). The hub keeps running on its own after the app
quits.

## How it works

- `main.js` checks `GET http://127.0.0.1:8764/hub/health`. If the hub is not
  running, it runs `python3 ~/.agents/skills/bmad-comms/scripts/hub.py ensure
  --port 8764` (the same `ensure_hub` path `setup_comms.py` uses, so the hub's
  pid/port files, code hash and Tailscale remote setting stay in sync) and
  then loads the hub page.
- The skill scripts are looked up in `$BMAD_COMMS_SCRIPTS`, then
  `~/.agents/skills/bmad-comms/scripts`, then
  `~/.claude/skills/bmad-comms/scripts`. Set `BMAD_COMMS_HUB_PORT` for a hub on
  another port.
- `127.0.0.1`/`localhost` is a secure context, so **Record** works; the app
  grants microphone (`media`, audio only — video is refused) and clipboard
  permissions to local pages only. `NSMicrophoneUsageDescription` is in
  `extend-info.plist` so macOS asks once for microphone access.
- External links open in the default browser; local links (`/c/...`,
  attachments) open in an Electron window.
- Menu: standard Edit (copy/paste), View (reload, zoom, devtools), Window.
  Single-instance: launching the app again focuses the open window.

## Agent terminals

The app can host agent terminals itself (xterm.js in the page, real PTYs via
`node-pty`), like an IDE. The chat page gets a bottom panel with **Chat**,
**Terminal**, **Settings** and **Transcriptions** toggle tabs; the Terminal tab
is shown only inside the desktop app. Tabs are multi-select: click several to
show their panes side by side, drag a tab to reorder them, and drag the
divider between panes to resize. The arrangement is saved per window.
The terminal daemon is shared by every chat, but the Terminal tab lists only
the terminals that belong to the chat being viewed (the chat's bridge records
their ids in `.chat_terminals.json` and serves them at `/api/chat-terminals`).

Terminals are owned by a **detached background daemon**, not by the window
process, so they survive closing the app, quitting it or replacing the app
bundle on disk:

- On launch the window process (`main.js`) checks `~/.bmad-comms/terminal_host.json`
  and `/health`. If no host is running it starts the app binary again with
  `--terminal-daemon` detached. That daemon runs `terminal-host.js` and serves
  the token-protected API on `127.0.0.1` (ephemeral port, token in the 0600
  `terminal_host.json`): `GET /health`, `GET /events` (Server-Sent Events for
  output/list changes), `POST /attach` (snapshot + byte offset), `/input`,
  `/resize`, `/spawn`, `/kill`, `/detach`, `/shutdown`, and `/assets/` for
  xterm JS/CSS (no token, local only).
- `terminal-client.js` (window process) proxies the renderer IPC to that API
  and forwards the `/events` stream; `preload.js` exposes
  `window.bmadDesktop.terminals` (list, attach, detach, write, resize, kill,
  onData, onChanged) and `terminalAssetsBase`. The renderer stays sandboxed
  with no Node access. Attach snapshots carry a byte offset so output that
  arrives while attach is in flight is not written twice.
- **Closing the window or quitting** with live terminals shows a native alert:
  **Keep in Background** / **Stop Terminals and Quit** / **Cancel**. Keeping
  quits only the window process; the daemon and PTYs keep running, and a
  menu-bar tray icon shows the number of live sessions with a terminal list,
  **Open BMAD Comms**, and **Stop All Terminals and Quit**. Choose Stop (or
  reopen the app and quit with Stop) to end the sessions. With no live
  terminals, quitting stops the idle daemon.
- While sessions are kept in the background, reopening BMAD Comms (Dock,
  Spotlight, or the tray icon's **Open BMAD Comms**) reconnects to the same
  daemon, terminal tabs and scrollback. Reinstalling or rebuilding the app
  bundle also leaves a running daemon and its sessions alive; the new window
  attaches to it. The tray icon lives in the daemon, so it stays visible after
  the app window closes and disappears when the daemon stops.
- `bridge.py spawn` picks the target from the chat's `.terminal.json` setting
  (`auto` = desktop terminal host when the host answers, else iTerm/Terminal):
  `--terminal auto` (default), `--terminal electron` (fails if the host is not
  reachable), `--terminal iterm`, `--terminal terminal`. Spawned electron
  terminals are recorded in `.electron_terminals.json` and closed on kick,
  clear or swap through `POST /kill`.
- Terminal scripts run through the user's login shell (`$SHELL -ilc`), so the
  agent sees the same PATH and rc files as in iTerm. `node-pty`'s
  `spawn-helper` is chmod +x at spawn (npm/asar unpacking can drop the bit).

## Build and install (macOS, arm64)

```bash
cd desktop
npm install
npm run package
```

`npm run package` makes `node-pty`'s `spawn-helper` executable, runs
`@electron/packager` (asar bundle with `node_modules/node-pty` unpacked so the
native `.node` and helper load, `BMAD Comms.app`, `extend-info.plist` merged)
and ad-hoc signs it (`codesign --force --deep --sign -`) so Apple Silicon
accepts the modified app bundle. Copy the app to
`~/Applications` (or `/Applications`):

```bash
ditto "dist/BMAD Comms-darwin-arm64/BMAD Comms.app" "$HOME/Applications/BMAD Comms.app"
open "$HOME/Applications/BMAD Comms.app"
```

The build is ad-hoc signed for this machine only; sharing it with other Macs
needs an Apple Developer ID signature and notarization. To run without
packaging: `npm start`.

## What the app is not

It is not a rewrite of the chat in React/other framework: `comms.html` is a
self-contained page served by Python, and the app is a dedicated Chromium
window on it. The hub, chat servers, `bridge.py`, recording, Markdown cards,
attachments and Tailscale remote access are unchanged. The terminal host is an
extra: without the app running, `spawn` still opens iTerm/Terminal as before.
