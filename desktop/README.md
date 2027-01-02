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
`node-pty` in the main process), like an IDE. The chat page gets a bottom
panel with **Chat | Terminal | Settings | Transcriptions** tabs; the
Terminal tab is shown only inside the desktop app. Closing the window or
quitting the app closes every terminal it opened.

- `terminal-host.js` owns the PTYs and serves a token-protected API on
  `127.0.0.1` (ephemeral port). While the app runs, `~/.bmad-comms/terminal_host.json`
  holds `{"port", "token", "pid"}` with mode 0600; the same server serves the
  xterm JS/CSS at `/assets/` (no token, local only). Endpoints: `GET /health`,
  `POST /spawn` (`script_path`, `cwd`, `title`, ...), `POST /kill` (`id`).
- `preload.js` exposes `window.bmadDesktop.terminals` (list, attach, detach,
  write, resize, kill, onData, onChanged) and `terminalAssetsBase`; the renderer
  stays sandboxed with no Node access.
- `bridge.py spawn` picks the target from the chat's `.terminal.json` setting
  (`auto` = desktop app when the host answers, else iTerm/Terminal):
  `--terminal auto` (default), `--terminal electron` (fails if the app is not
  running), `--terminal iterm`, `--terminal terminal`. Spawned electron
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
