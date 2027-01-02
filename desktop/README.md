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

## Build and install (macOS, arm64)

```bash
cd desktop
npm install
npm run package
```

`npm run package` runs `@electron/packager` (asar bundle, `BMAD Comms.app`,
`extend-info.plist` merged) and ad-hoc signs it (`codesign --force --deep
--sign -`) so Apple Silicon accepts the modified app bundle. Copy the app to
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
attachments and Tailscale remote access are unchanged.
