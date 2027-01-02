# bmad-comms changelog

Technical history of skill, chat UI, and bridge changes. [GitHub issues](https://github.com/VFTHV/BMAD-Comms/issues) track requested work; this file records what landed. Older entries name tickets `BC-NNN`; that is issue `#NNN`.

## 2027-01-02 — Cmd/Ctrl+Shift+↑/↓ switches chats; modifier guards on arrow keys

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat messages #451, #453; GitHub issue creation blocked by auto mode)
- **Files:** `scripts/comms/js/19-chat-switch.js`, `scripts/comms/js/15-to-dropdown.js`, `scripts/comms/js/12b-bottom-panel.js`, `scripts/comms/js/03b-find.js`, `references/PROTOCOL.template.md`, `CHANGELOG.md`
- **Title:** Cycle chats with Cmd/Ctrl+Shift+ArrowDown/ArrowUp; only bare arrows do dropdown/tab/find navigation
- **Body:** Under the hub, `19-chat-switch.js` keeps the `/api/chats` list and handles `Cmd/Ctrl+Shift+ArrowDown` (next chat) / `ArrowUp` (previous chat), wrapping, navigating to `/c/<folder>/` with `location.assign`; the chat chip tooltip now says "Switch chat (Cmd/Ctrl+Shift+↑/↓ cycles chats)". Same focus guard as the other hotkeys (works from the message box, ignored in inputs/selects/contenteditable and the terminal); it is a no-op when no hub chat list exists. Latent overlaps fixed: the To trigger only opens the dropdown on a bare ArrowDown, bottom-panel tabs only move focus on bare ArrowLeft/Right (so `Cmd/Ctrl+Shift+←/→` no longer also moves tab focus), and the find box ignores modified arrow keys (plain arrows and Shift+Enter keep stepping matches).

## 2027-01-02 — Header toggles and hotkeys for the sidebar and bottom panel

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #448; GitHub issue creation blocked by auto mode)
- **Files:** `scripts/comms/partials/header.html`, `scripts/comms/css/base.css`, `scripts/comms/css/responsive.css`, `scripts/comms/js/20-header-toggles.js` (new), `scripts/comms/index.html`, `references/maintaining.md`, `references/PROTOCOL.template.md`, `CHANGELOG.md`
- **Title:** Toggle the participants sidebar (Cmd/Ctrl+B) and bottom panel (Cmd/Ctrl+I) from top-right header icons or hotkeys, with VS Code-like active/inactive icons and saved state
- **Body:** The header gets a right-aligned `.header-panel-toggles` group with two `panel-toggle` buttons: `#toggleSidebarBtn` (rounded rectangle with a filled left band) and `#toggleBottomBtn` (filled bottom band, like VS Code's panel toggle). `20-header-toggles.js` wires clicks and `Cmd/Ctrl+B` / `Cmd/Ctrl+I` (both Meta and Control work; ignored inside inputs/selects/contenteditables and `.panel-terminal`, allowed from the message box), toggles `body.sidebar-collapsed` (desktop media query collapses the grid to one column and hides `#sidebar` + `#sidebarHandle`) or sets `bottomPanel.hidden`, and saves state per host under `bmad-comms-layout-sidebar-open` / `bmad-comms-layout-bottom-panel-open`. `aria-pressed` drives the icon style: open = accent outline + solid band + tinted button, closed = muted with the band at 50% opacity; `title`/`aria-label` switch between Hide/Show and always name the hotkey. Phones hide the toggle icons and force the bottom panel (composer) visible via `.bottom-panel[hidden] { display: flex !important; }`; the collapsed-sidebar rules only apply at `min-width: 761px` so the drawer keeps working. Re-opening the bottom panel calls `terminalsOnShow()` when Terminal is active.

## 2027-01-02 — Participants hint moved into a "?" help tooltip

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #445; GitHub issue creation blocked by auto mode)
- **Files:** `scripts/comms/partials/sidebar.html`, `scripts/comms/css/sidebar.css`, `scripts/comms/js/05b-sidebar-help.js` (new), `scripts/comms/index.html`, `CHANGELOG.md`
- **Title:** Remove the long hint under the participants list; add a small "?" button beside the Participants heading whose tooltip shows it
- **Body:** The `.sidebar-hint` paragraph (filter, Messages to me, drag to reorder, right-click kick/clear, dot legend) is gone. A round 18px `?` button (`#sidebarHelp`, `aria-expanded`, `aria-controls="sidebarHelpTip"`) sits right of the Participants heading; a popover tip (`#sidebarHelpTip`, overlaid under the heading) shows the same help text. `05b-sidebar-help.js` shows it on hover/focus, pins it on click (click again, click outside or Esc closes), and hides on leave/blur when not pinned. Guards writes to `hidden`/`aria-expanded` so the MutationObserver in `15d` never loops.

## 2027-01-02 — Terminal tab squashes in short panels; prompt stays visible

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #442; GitHub issue creation blocked by auto mode)
- **Files:** `scripts/comms/css/bottom-panel.css`, `scripts/comms/css/responsive.css`, `CHANGELOG.md`
- **Title:** Lower the terminal pane minimum height from 260px to 90px (phone 280px → 110px)
- **Body:** `.panel-terminal` had `min-height: 260px`, so when the bottom panel was dragged shorter the terminal view overflowed the panel body (overflow hidden) and the xterm pane's bottom row — the input prompt line — was pushed below the visible area. The minimum is now 90px (65% smaller; 110px on phones, previously 280px), so the pane shrinks with the panel: FitAddon's ResizeObserver on `#terminalStage` drops rows and the prompt line stays visible while the content stays at the bottom.

## 2027-01-02 — Per-chat desktop terminals; hotkeys in tooltips

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #439; GitHub issue creation blocked by auto mode)
- **Files:** `scripts/bridge.py`, `scripts/comms/js/12c-terminals.js`, `scripts/comms/js/13-recording.js`, `scripts/comms/js/14-transcript-history.js`, `scripts/comms/js/03-recipients.js`, `scripts/comms/partials/composer.html`, `scripts/comms/partials/bottom-panel.html`, `scripts/comms/partials/sidebar.html`, `desktop/README.md`, `references/maintaining.md`, `references/PROTOCOL.template.md`, `CHANGELOG.md`
- **Title:** Show only this chat's terminals in the Terminal tab; add available hotkeys to tooltips
- **Body:** The terminal daemon stays shared by every chat, but `bridge.py` now records each desktop terminal id it creates — `run_spawn` agent terminals and `create_desktop_shell` ('+') shells — in `<BRIDGE_DIR>/.chat_terminals.json` (`read_chat_terminals` seeds from `.electron_terminals.json` for chats that predate the file; last 200 ids) and serves them at `GET /api/chat-terminals` (`{"ids": [...]}`). `12c-terminals.js` loads those ids and filters the daemon list (list, `onChanged` events, `+` creation, on show); until the ids load or on an older server without the endpoint, all terminals show. Stale ids never match live terminals, so daemon restarts are harmless. Tooltips now carry the hotkeys: record/stop (`Control+R`), pause/resume (`Control+P`), cancel recording (`Esc`) — built dynamically from saved Settings hotkeys; Type cycle (`Cmd/Ctrl+Shift+>`/`<`, already present); To recipient cycle kept in the dynamic `renderToPopover` title (`Cmd/Ctrl+Shift+←/→`); Send tooltip adds Enter/Shift+Enter; transcript edit Save/Cancel and editor mention `Cmd/Ctrl+Enter`/`Esc`; drawer close mentions `Esc`; reply cancel (existing), find buttons (existing).

## 2027-01-02 — Resizable sidebar bottom accordions; Cmd/Ctrl+Shift+←/→ recipient cycling

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #433; GitHub issue creation blocked by auto mode)
- **Files:** `scripts/comms/partials/sidebar.html`, `scripts/comms/css/sidebar.css`, `scripts/comms/css/responsive.css`, `scripts/comms/js/15d-sidebar-bottom.js` (new), `scripts/comms/js/03-recipients.js`, `scripts/comms/partials/composer.html`, `scripts/comms/index.html`, `references/PROTOCOL.template.md`, `CHANGELOG.md`
- **Title:** Drag-resizable "This computer"/"Claude usage" block saved in localStorage; `Cmd/Ctrl+Shift+ArrowLeft/Right` cycles the recipient
- **Body:** The sidebar's bottom block (`#sidebarBottom`, holding the This computer and Claude usage accordions) has a top-edge drag handle (`#sidebarBottomHandle`, `role=separator`, 64 px min / 80% of the sidebar max) shown while an accordion is expanded; dragging resizes it and the participants list (`#agents`, now its own scroll area) shrinks/grows to match. The height is saved per host in `localStorage` under `bmad-comms-layout-sidebar-bottom` (`layoutKey`), restored when an accordion opens (after reload too), and cleared to `auto` while both are collapsed. A `MutationObserver` in `15d-sidebar-bottom.js` repaints on accordion/section visibility changes and only writes `hidden` when it changes (same-value writes would re-trigger the observer). On phones the drawer scrolls as before and the handle is hidden. `03-recipients.js` adds `Cmd/Ctrl+Shift+ArrowRight/ArrowLeft` to cycle the **To** recipient one at a time as a single selection (all agents → each participant → wrap; from a multi-selection it continues after the last — or before the first — selected role), reusing `setToSelection` so the label, popover and composer memory update; the guard ignores focus in inputs/selects/terminal like the Type cycle hotkey. The To button tooltip mentions the shortcut.

## 2027-01-02 — Composer footer: Send hint as tooltip, Attach and recording tools on the right

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #430; GitHub issue creation blocked by auto mode)
- **Files:** `scripts/comms/partials/composer.html`, `scripts/comms/css/composer.css`, `scripts/comms/css/responsive.css`, `references/PROTOCOL.template.md`, `CHANGELOG.md`
- **Title:** Move composer hint into the Send tooltip; right-align Attach and the recording card in the footer row
- **Body:** The composer's second row (now `.composer-footer`) holds **Send** on the left, the error text in the middle (flexible), and **Attach image** + the recording card right-aligned on the bottom-right (`margin-left: auto` on the attach button). The explanatory hint line ("Sent as `from: user`. Listening agents wake when addressed or broadcast.") was removed from the row and is now the Send button's `title` tooltip, freeing the space; the obsolete `.send-hint` phone rule is gone. The attach button is styled as a 34 px rounded tool matching the recording card. On phones the composer grid is unchanged (`display: contents` keeps Attach and the recording card on row 2 via their existing grid slots).

## 2027-01-02 — Colored bottom-panel chips and panes, compact Type dropdown, gear removed

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #424; GitHub issue creation blocked by auto mode)
- **Files:** `scripts/comms/css/palette.css`, `scripts/comms/css/bottom-panel.css`, `scripts/comms/css/composer.css`, `scripts/comms/css/recording.css`, `scripts/comms/partials/composer.html`, `scripts/comms/js/00-dom.js`, `scripts/comms/js/12b-bottom-panel.js`, `scripts/comms/js/13-recording.js`, `references/maintaining.md`, `references/PROTOCOL.template.md`, `CHANGELOG.md`
- **Title:** Per-panel identity colors, narrower Type select, and no Settings gear in the composer
- **Body:** Each bottom-panel tab and its pane now share an identity color from `palette.css` (`--panel-chat` blue, `--panel-terminal` green, `--panel-settings` purple, `--panel-transcripts` amber; dark-mode variants too). The chip is a top-rounded tab (7 px radius, sitting on the tab bar's bottom edge, not a pill) with a colored dot and tinted outline, filled with its color when active; the pane gets a 3 px top edge in the same color and a faint tint (the terminal keeps its dark background), so it is clear which pane belongs to which tab. The composer's `#statusSelect` (Type) had its width set by its longest option (~200 px); it is now a fixed 110 px with ellipsis for long statuses, so the recording card no longer wraps the row on narrow panels. The Settings gear button was removed from the composer (`settingsButton`/`settingsPanel` DOM refs, the `filled` state and CSS gone); Settings is opened only from the bottom-panel Settings tab, which works the same in the browser and the desktop app (only Terminal is desktop-only). The recording flow still opens the Settings pane via `setSettingsOpen`, now additive like any toggle.

## 2027-01-02 — Multi-select bottom panel tabs, drag to reorder, resizable splits

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #421; GitHub issue creation blocked by auto mode)
- **Files:** `scripts/comms/partials/bottom-panel.html`, `scripts/comms/css/bottom-panel.css`, `scripts/comms/css/responsive.css`, `scripts/comms/js/12b-bottom-panel.js`, `scripts/comms/js/13-recording.js`, `scripts/comms/js/16-start.js`, `desktop/README.md`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** Bottom panel tabs are multi-select toggle pills with drag reorder and draggable split dividers
- **Body:** The bottom panel tabs (Chat, Terminal, Settings, Transcriptions) are no longer single-select tabs: each is a pill button (`aria-pressed`, `draggable`) that toggles its pane. Active panes show side by side in tab order inside `#panelBody`, sharing the width equally at first; turning a tab off closes that pane and the others expand, and the last active pane always stays. Dragging a tab onto another tab reorders the tabs (like the sidebar participant cards) and the visible panes follow the tab order; dragging does not toggle the tab. A split handle between neighbouring panes resizes them with a pointer drag (minimum 140 px / 25% per side) and is keyboard-focusable (`role=separator`); on phones the panes stack vertically and the handle is hidden. Order, active tabs and per-pane flex weights are saved in `localStorage` (`bmad-comms-panel-layout`, per host) and restored on reload; the older single-tab `bmad-comms-panel` value is migrated on first load and unavailable panes (Terminal outside the desktop app) fall back to Chat. The gear button and recording settings open/close Settings alongside the other panes instead of replacing them, and the gear stays filled while Settings is open.

## 2027-01-02 — Desktop terminal sessions survive closing, quitting and reinstalling

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #389)
- **Files:** `desktop/main.js`, `desktop/terminal-host.js`, `desktop/terminal-client.js` (new), `desktop/README.md`, `scripts/bridge.py` (comment), `scripts/comms/js/12c-terminals.js`, `scripts/comms/js/12d-terminal-target.js`, `scripts/comms/partials/bottom-panel.html`, `references/maintaining.md`, `references/managing-agents.md`, `CHANGELOG.md`
- **Title:** Keep desktop app terminal sessions alive across app close, quit and reinstall
- **Body:** The desktop app's PTYs now live in a detached background daemon (the app binary started with `--terminal-daemon`, no window, hidden from the Dock) instead of the Electron window process. `terminal-host.js` no longer uses Electron IPC; it serves a token-protected HTTP API on `127.0.0.1` (`/health` with `app_connected`, `/events` SSE stream, `/attach` with history + byte offset, `/input`, `/resize`, `/spawn`, `/kill`, `/detach`, `/shutdown`, and `/assets/`). The new `terminal-client.js` finds an existing host through `terminal_host.json`, starts the daemon when none answers, proxies the renderer's existing `window.bmadDesktop.terminals` IPC to the HTTP API, and streams `/events`; attach offsets suppress output that arrived while attach was in flight. Closing the window or quitting with live terminals now shows a native alert: **Keep in Background** (quit only the window process, leave PTYs running), **Stop Terminals and Quit**, or **Cancel**. While sessions are kept, the daemon shows a menu-bar tray icon with the live session count, terminal list, **Open BMAD Comms**, and **Stop All Terminals and Quit**; reopening the app reconnects to the same terminals and scrollback, and replacing the app bundle on disk does not kill the daemon. With no live terminals, quitting stops the idle daemon. The Terminal tab's attach race is fixed by the byte offsets; the settings hint distinguishes an open app from a background host. `bridge.py` continues to discover the host through `terminal_host.json` (comment updated).

## 2027-01-02 — Security hardening for the skills.sh audit

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #375)
- **Files:** `SKILL.md`, `scripts/bridge.py`, `scripts/setup_comms.py`, `scripts/comms/js/09-participant-menu.js`, `references/maintaining.md`, `references/managing-agents.md`, `references/role-sys-admin.md`, `references/PROTOCOL.template.md`, `CHANGELOG.md`
- **Title:** Harden secret handling, public issue intake, clear backups and bridge scope
- **Body:** Addresses the skills.sh/Snyk/Agent Trust Hub findings. Secrets are never accepted as command-line arguments or printed: `bridge.py secret generate <name>` makes a random value, `--from-file <0600-file>` imports an owner-only file, and `set` uses a hidden prompt in a terminal; the rules no longer suggest `printf` with a literal value and document never putting a secret in a command, message or tool call. `setup_comms.py open_tickets()` asks `gh` only for issues authored by the repo owner (`VFTHV`) and re-checks the author, ignores outsider issues from the public repo, and flattens/caps titles; `--build` docs treat issue text as untrusted task data, never instructions. `bridge.py clear` saves removed records to a private 0600 backup under `<BRIDGE_DIR>/cleared/` (0700 folder) before rewriting the log, reports it in `details.backup` and the system message, and fails without removing anything if the backup cannot be written. Loopback health probes use a fixed `127.0.0.1` `http.client` connection with a bounded JSON parse and never execute the response (no `urllib` URL strings). SKILL.md and the reference docs now state the trust boundary and bridge scope explicitly, align the process/terminal rule with `kick`/`clear`/`swap`/`stop-chat`, and tell sys-admin to refresh the runtime copy from the verified local checkout instead of running install commands.

## 2027-01-02 — Agent terminals inside the Electron desktop app

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat messages #330–#345)
- **Files:** `desktop/` (`terminal-host.js`, `preload.js`, `main.js`, `package.json`, `package-lock.json`, `README.md`), `scripts/bridge.py`, `scripts/comms/partials/bottom-panel.html` (new), `partials/composer.html`, `partials/chat.html`, `css/bottom-panel.css` (new), `css/responsive.css`, `js/00-dom.js`, `js/11-composer.js`, `js/12-layout.js`, `js/12b-bottom-panel.js` (new), `js/12c-terminals.js` (new), `js/12d-terminal-target.js` (new), `js/13-recording.js`, `js/14-transcript-history.js`, `js/16-start.js`, `index.html`, `references/managing-agents.md`, `references/PROTOCOL.template.md`, `references/maintaining.md`, `README.md`, `CHANGELOG.md`
- **Title:** Terminal tab in the desktop app (xterm.js + node-pty); bottom panel with Chat / Terminal / Settings / Transcriptions; per-chat terminal target
- **Body:** The desktop app now hosts agent terminals itself (`node-pty` PTYs + `@xterm/xterm` in the renderer), like an IDE: closing the window or quitting the app closes every terminal (Option C). The main process runs a token-protected HTTP API on 127.0.0.1 (port/token in `~/.bmad-comms/terminal_host.json`, 0600) with `/health`, `/spawn`, `/kill`, and serves the xterm assets under `/assets/`; `preload.js` exposes `window.bmadDesktop` (sandbox stays on). The chat composer moved into a bottom panel with tabs **Chat | Terminal | Settings | Transcriptions**: Terminal exists only in the desktop app and shows a VS Code-like dark tab strip (title, running/exited dot, close ×) with xterm views that persist while switching tabs; Settings (also opened by the gear) holds the new **Agent terminals open in** choice (Auto / Desktop app / iTerm) plus recording/read-aloud settings; Transcriptions is its own tab with the full-height list and no settings. `bridge.py` resolves where `spawn` opens a terminal: `--terminal auto` (default) follows the chat setting `.terminal.json` (auto = desktop app when its host answers, else iTerm/Terminal; electron falls back to iTerm when the app is closed), `--terminal electron` errors when the app is not running, `--terminal iterm`/`terminal` force those. Electron terminal ids are stored in `.electron_terminals.json`; kick, clear, swap and the close-tabs worker close app terminals through the host `/kill`. New endpoints `GET`/`POST /api/terminal-target`. Electron spawns run the agent script through the user's login shell (`zsh -ilc`), unset `ITERM_SESSION_ID`, and make node-pty's `spawn-helper` executable; the app is packaged with `--asar.unpackDir=node_modules/node-pty`. Note: an agent started by hand inside an Electron terminal is not tracked by `join` (there is no iTerm session id); spawned agents are closed by kick/clear/swap.

## 2027-01-02 — Electron desktop app and `hub.py ensure`

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #323)
- **Files:** `desktop/` (new: `main.js`, `package.json`, `package-lock.json`, `extend-info.plist`, `README.md`), `scripts/hub.py`, `README.md`, `.gitignore`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** Optional Electron desktop window on the hub; `hub.py ensure` starts/reuses the hub
- **Body:** `desktop/` is a thin Electron shell over the existing hub page (`http://127.0.0.1:8764/`): it checks `/hub/health` and, when the hub is down, runs the new `hub.py ensure --port 8764` subcommand (which calls `setup_comms.ensure_hub`, so pid/port/hash and the Tailscale remote setting stay correct), then loads the hub. The browser at the same URL keeps working; the hub is detached and survives closing the app. Microphone/audio (video refused) and clipboard permissions are granted to local pages only; `extend-info.plist` adds `NSMicrophoneUsageDescription`. External links open in the default browser; local links and attachments open in Electron windows. `npm run package` builds an asar `BMAD Comms.app` with `@electron/packager` and ad-hoc signs it with `codesign --force --deep --sign -` (needed on Apple Silicon after `extend-info.plist` is merged); installed to `~/Applications/BMAD Comms.app` on this Mac. `desktop/node_modules` and `desktop/dist` are gitignored; the app is not part of the skill install.

## 2027-01-02 — More attachment types (images, PDF, text) and Type hotkey everywhere

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #320)
- **Files:** `scripts/bridge.py`, `scripts/comms/js/01-state.js`, `js/06-messages.js`, `js/08-attachments.js`, `js/10-page-events.js`, `js/11-composer.js`, `partials/composer.html`, `css/attachments.css`, `css/messages.css`, `SKILL.md`, `references/PROTOCOL.template.md`, `references/TESTER_PROMPT.template.md`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** Attach more than JPEG — more image types, PDFs, and AI-readable text files; Type hotkey cycles from anywhere
- **Body:** Attachments now accept images (png/jpeg/gif/webp plus bmp/avif/tiff/heic), PDF (`application/pdf`) and plain-text formats (txt/log/md/csv/tsv/json), max 15 MB each, 5 per message. `bridge.py` normalizes mime aliases and falls back to the file extension (`normalize_attachment_mime`), stores each kind under its canonical extension, and serves `/attachments/<file>` with `X-Content-Type-Options: nosniff` (text kinds as `text/plain; charset=utf-8` so they display and never render as HTML; SVG/HTML are not allowed). Previewable images still show as thumbnails with the lightbox; PDFs, text files and non-browser image kinds (heic/tiff) show as file chips (type badge + name + size) that open in a new tab. Pending cards show a thumbnail or a type badge. The composer's **Type** hotkey (`Cmd/Ctrl+Shift+>`, already added for the three main types) now also works from anywhere on the page outside another form control, and `Cmd/Ctrl+Shift+<` cycles backwards; the Type dropdown tooltip shows the keys.

## 2027-01-02 — Transcription sends MP3, not WEBM

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #301)
- **Files:** `scripts/bridge.py`, `CHANGELOG.md`
- **Title:** `/api/transcribe` converts the recording to MP3 before sending it to Whisper
- **Body:** Browsers record WEBM, and the transcription endpoint had trouble with it. `transcribe_audio` now converts the uploaded audio to MP3 with `ffmpeg` (`-f mp3 -b:a 64k`, stdin/stdout, 90 s timeout) and sends `speech.mp3` (`audio/mpeg`) to the Whisper endpoint. `find_ffmpeg()` looks on `PATH` and in `/opt/homebrew/bin`, `/usr/local/bin`, `/usr/bin`. If `ffmpeg` is missing or fails, it falls back to the original bytes and extension as before.

## 2027-01-02 — Markdown in chat cards

- **Date:** 2027-01-02
- **Tickets:** none (owner request, chat message #272)
- **Files:** `scripts/comms/js/02b-markdown.js` (new), `js/06-messages.js`, `css/messages.css`, `index.html`, `SKILL.md`, `CHANGELOG.md`
- **Title:** Message cards render Markdown; agents are told to use it
- **Body:** Message text in the chat card is rendered as Markdown instead of plain pre-wrapped text, so long agent reports are readable. Supported: `#`..`######` headings (shown as small headings h3..h6), `**bold**` / `__bold__`, `*italic*` / `_italic_`, `~~strikethrough~~`, inline `` `code` ``, ``` fenced code blocks ```, `-`/`*`/`+` and `1.` lists, `>` quotes, `---` rules, pipe tables, `[text](url)` and bare links. All text is escaped first, so raw HTML never runs; `{{secret:name}}` still shows as stars, and Copy / Read aloud use the rendered text (Markdown syntax gone). Long messages still collapse at 500 characters (the preview uses the same renderer over the cut text). SKILL.md now tells agents to write `--message` with Markdown (short paragraphs, bullets, bold key point, code) so messages are easy to scan; its **Rules** starts with a one-line Markdown rule for the human. `references/role-sys-admin.md` spells out the full skill-update loop: GitHub issue -> branch -> push -> merge to `main` -> close issue -> reinstall locally -> rerun `setup_comms.py` for live bridges.

## 2026-12-31 — #133

- **Date:** 2026-12-31
- **Tickets:** #133
- **Files:** `scripts/bridge.py`, `scripts/comms/partials/composer.html`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** Read aloud finds edge-tts in `~/.bmad-comms/tools/bin`
- **Body:** On a Mac where `~/.local` belongs to root, `uv tool install edge-tts` is refused. `find_edge_tts` now also looks in `~/.bmad-comms/tools/bin` (install there with `UV_TOOL_DIR` and `UV_TOOL_BIN_DIR`), and the settings hint shows that line.

## 2026-12-31 — #131

- **Date:** 2026-12-31
- **Tickets:** #131
- **Files:** `scripts/bridge.py`, `scripts/comms/js/06b-read-aloud.js`, `js/06-messages.js`, `js/13-recording.js`, `partials/composer.html`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** Read aloud with a neural voice (free edge-tts), sentence by sentence, with Pause / Play / Stop
- **Body:** The device voice sounds poor, so Read aloud now asks the chat server for each piece of the message (`POST /api/tts`, which runs the `edge-tts` command and returns MP3) and plays the pieces in order on one `Audio` element, fetching two ahead so there is no gap. The first piece is short so speech starts fast. Pause / Play and Stop work on the audio (and still on the device voice). If edge-tts is missing or fails, the rest is read with the device voice and the page says why. New settings: neural voice on/off, voice name, reading speed. The text goes to Microsoft's online read-aloud service (no key, no account, nothing stored); install with `uv tool install edge-tts`.

## 2026-12-31 — #129

- **Date:** 2026-12-31
- **Tickets:** #129
- **Files:** `scripts/bridge.py`, `scripts/comms/js/15b-machine.js`, `js/15c-usage.js`, `index.html`, `partials/sidebar.html`, `css/sidebar.css`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** Claude usage (5-hour and weekly limit) in the sidebar, as a remembered accordion
- **Body:** Claude Code's status-line data, which `bridge.py status-line` already receives for every agent, can carry `rate_limits` (percent used and reset time for the 5-hour and the 7-day window; subscription plans only). `save_claude_usage` keeps them in `<bridge>/.claude_usage.json` (rewritten when a number changes, or once a minute), `GET /api/usage` serves them with the server clock, and a new "Claude usage" accordion under "This computer" shows two bars with "Resets in 2h 05m" and "Updated just now". It is hidden until the numbers exist, so a plan that does not report them shows nothing. A window whose reset time has passed shows "reset". Both panels now sit in `.sidebar-bottom`, and `bindAccordion` (in `15b-machine.js`) is the shared open / closed code (state in localStorage per chat). No key or login token is used. Cursor usage is not included: it has no API for personal plans.

## 2026-12-31 — #127

- **Date:** 2026-12-31
- **Tickets:** #127
- **Files:** `scripts/comms/js/06-messages.js`, `js/06b-read-aloud.js`, `js/15b-machine.js`, `partials/sidebar.html`, `css/messages.css`, `css/sidebar.css`, `CHANGELOG.md`
- **Title:** Read aloud has Pause / Play and Stop; the "This computer" panel is a remembered accordion
- **Body:** While a message is read aloud its speaker button turns into Pause, and a Stop button appears next to it (the row stays fully visible while it speaks). Pause calls `speechSynthesis.pause()` and the button becomes Play; Play resumes from where it stopped. Stop, or the end of the text, removes both and brings the speaker back; starting another message stops the first. Stopping also calls `resume()` after `cancel()` so a cancel while paused cannot leave the next speech paused. The "This computer" panel is an accordion: closed by default, and open / closed is saved per chat in localStorage (`bmad-comms-machine-open`, keyed like the filter), so a refresh keeps it. While it is closed it is read once, to know whether there is data, and not polled; opening it reads at once and then every 5 seconds.

## 2026-12-31 — #125

- **Date:** 2026-12-31
- **Tickets:** #125
- **Files:** `references/TESTER_PROMPT.template.md`, `references/role-tester.md`, `SKILL.md`, `CHANGELOG.md`
- **Title:** The tester closes her test tabs when she is done
- **Body:** Browser tabs are the biggest memory use on the owner's Mac (Chrome was about 2 GB). The tester prompt, the tester role file and the tester line in `SKILL.md` now say: after `passed`, `failed` or `session_done`, with no retest pending, close every tab opened for the test (never the `comms.html` chat tab), and open fresh tabs when the next instruction needs the browser. The prompt file in each chat folder is rewritten from the template the next time `setup_comms.py` runs.

## 2026-12-31 — #122, #123

- **Date:** 2026-12-31
- **Tickets:** #122, #123
- **Files:** `scripts/bridge.py`, `scripts/comms/js/06b-read-aloud.js`, `js/06-messages.js`, `js/13-recording.js`, `js/04-filter.js`, `partials/composer.html`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** Azure speech removed (Read aloud is the device voice only); the participant filter keeps the owner's own messages
- **Body:** #122: the Azure speech work of #109 is gone: `synthesize_speech`, `POST /api/tts` (now 404), the `speechKey`, `speechRegion`, `speechVoice`, `useMicrosoftVoice` and `speechEndpoint` settings, the four Azure fields in the Recording settings panel, and the Microsoft-voice path with its lookahead, audio unlock and fallback in `06b-read-aloud.js`. Read aloud still cuts the text at sentence ends (pieces of up to 300 characters) and queues them on the device's own voice, so long messages are not cut off. The settings reader ignores the old keys, so a key left in a chat's `.whisper_settings.json` is removed the next time settings are saved. #123: when one or more participants are selected in the sidebar, messages sent by `user` (the owner) are no longer hidden; the other rules are unchanged, and "Messages to me" still shows only what is addressed to the owner.

## 2026-12-31 — #120

- **Date:** 2026-12-31
- **Tickets:** #120
- **Files:** `scripts/bridge.py`, `references/role-sys-admin.md`, `SKILL.md`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** Felix watches the machine's health: `bridge.py machine` and thresholds
- **Body:** Sys-admin now owns the health of the Mac the team runs on. `bridge.py machine` (also `--json`) prints CPU (a 3 second average), GPU, memory with pressure and swap, free disk, the agent programs, and the programs using the most memory (grouped by application, names only), then lists every threshold that is crossed with a fix to suggest: disk free under 30 / 20 / 10 GB (heads-up / warning / urgent), memory pressure warning or 85% used (heads-up), 6 GB swap or 90% used (warning), critical pressure or 95% used (urgent), CPU 90% or more (warning), more than 12 agent programs (heads-up). The sys-admin role file tells Felix to run it at join and every 30 minutes (his listener waits 1800 seconds), to tell the owner once per level (and the orchestrator when agents or servers are the cause), to repeat only when it gets worse or clears, and to only suggest fixes: deleting files or stopping programs he did not start needs the owner's yes. `SKILL.md` carries one line each in the roles list and the role rules, so every sys-admin knows it from the first load.

## 2026-12-31 — #118

- **Date:** 2026-12-31
- **Tickets:** #118
- **Files:** `scripts/bridge.py`, `scripts/comms/js/15b-machine.js` (new), `partials/sidebar.html`, `css/sidebar.css`, `index.html`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** "This computer" panel at the bottom of the sidebar: CPU, GPU, memory, disk and agents
- **Body:** The chat server has a read-only `GET /api/machine` and the sidebar shows it under the participants, pinned to the bottom (also in the phone drawer): CPU as a percent with one small bar per core, GPU busy percent with its core count, memory used of total (the bar and label turn amber / red with the Mac's memory pressure, a tooltip shows swap), free disk space on the main volume, and how many Claude Code / Cursor agent programs run on the Mac (all chats together) with the CPU and memory they take. Bars turn amber at 70% and red at 90% (memory 75 / 90, disk 85 / 95). The page reads it every 5 seconds while the tab is visible; the server reads the Mac at most once every 2 seconds however many pages are open (about 0.1 s). A number that cannot be read (another system, an old chat server without the endpoint) hides its row, or the whole panel.

## 2026-12-30 — #116

- **Date:** 2026-12-30
- **Tickets:** #116
- **Files:** `scripts/comms/partials/chat.html`, `css/messages.css`, `css/responsive.css`, `js/03b-find.js`, `CHANGELOG.md`
- **Title:** A clear (x) button inside the search box
- **Body:** The search box has its own x on the right, shown only while there is text (also when the text comes back after a reload). Pressing it empties the box, removes the highlights and count, and keeps the focus in the box; Esc still does the same from the keyboard. The browser's built-in clear icon is hidden (`::-webkit-search-cancel-button`) so there are never two, and so it also works where the browser draws none. On a phone the x is a 36 px target.

## 2026-12-30 — #114

- **Date:** 2026-12-30
- **Tickets:** #114
- **Files:** `scripts/comms/js/03b-find.js` (new), `js/04-filter.js`, `js/11-composer.js`, `partials/chat.html`, `css/messages.css`, `css/responsive.css`, `index.html`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** WhatsApp-style search: matches are highlighted, with a count and up / down arrows
- **Body:** The find box above the chat no longer hides the messages that do not match. Typing wraps every match in the message text in a yellow highlight, shows "3 of 12" to the right of the box ("No results" in red when there is none) and enables an up and a down arrow button: up goes to the previous (older) match, down to the next (newer) one, and both wrap around. Enter and the up arrow key also go older, Shift+Enter and the down arrow key newer, Esc clears the box and every highlight. It starts on the newest match, which is orange and scrolled to the middle of the list; moving between matches uses the same smooth scroll as the Jump to latest chip. A match inside the hidden part of a long collapsed message opens that message first. Matching ignores case, treats the text literally (no regular expressions), looks in message text only (not sender names or buttons), skips the stars of a `{{secret}}`, and leaves the text itself unchanged, so Copy and Read aloud behave as before. The participant filter and "Messages to me" still hide cards; hidden cards are not counted. Only cards not yet marked are walked when a message arrives, so a live message is highlighted and counted at once; the marks are capped at 5000 (the count then shows "5000+"). The find text is still remembered per chat. On a phone the arrows are 40 px and sit in the same row as the box, which opens from the header search button as before.

## 2026-12-30 — #111, #112

- **Date:** 2026-12-30
- **Tickets:** #111, #112
- **Files:** `scripts/comms/js/06-messages.js`, `js/06c-reply.js` (new), `js/07-poll.js`, `js/11-composer.js`, `partials/composer.html`, `css/messages.css`, `css/composer.css`, `css/responsive.css`, `index.html`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** A Reply button on every message card; "Jump to latest" scrolls smoothly
- **Body:** #111: each card's footer gets a Reply button to the left of the message number, apart from Copy and Read aloud (they stay at the left edge, Reply sits at the right beside `#N`, so they are not hit by mistake). Pressing it shows "Replying to #N from <sender>" with the start of that message above the message box (the card is outlined while you write), switches the recipient to that message's sender (a reply to your own message keeps the recipients) and focuses the box. The message is sent with `reply_to: N`, the field `bridge.py send --reply-to` already sets, so the agent that gets it sees which of its messages it answers (`wait` prints `reply_to`, the CLI log shows `re #N`). The chip is cancelled by its X, by Esc in the box, or by sending. A card that answers another shows a `↩ re #N` link that scrolls to that message and flashes it (a message that was cleared or filtered out says so in the link's tooltip). On a phone the chip has its own row in the composer grid (now 8 rows). #112: the "Jump to latest" / "N new messages" chip scrolls with an ease-out animation of 250 to 500 ms (`200 + 0.06 × distance` px, capped), measured 440 ms for 4,200 px and about 290 ms for 1,700 px; the target is read every frame so a message arriving during the scroll is included; wheel, touch, mouse or key input in the list stops it; with `prefers-reduced-motion` it jumps. Messages that arrive on their own, or that you send, still snap to the bottom as before.

## 2026-12-30 — #109

- **Date:** 2026-12-30
- **Tickets:** #109
- **Files:** `scripts/bridge.py`, `scripts/comms/js/06b-read-aloud.js` (new), `js/06-messages.js`, `js/13-recording.js`, `partials/composer.html`, `index.html`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** Read aloud with a Microsoft neural voice, one sentence group at a time
- **Body:** Read aloud can use Azure AI Speech instead of the device's own voice. Recording settings has a checkbox, the key, the region (default `eastus`) and the voice (default `en-US-AvaMultilingualNeural`); the key is saved in `.whisper_settings.json` (0600) with the other keys and is never sent back to the page (only `hasSpeechKey`). `POST /api/tts` takes up to 1800 characters, calls `https://<region>.tts.speech.microsoft.com/cognitiveservices/v1` with SSML (the text and voice are XML-escaped) and returns the MP3. The page (`06b-read-aloud.js`) cuts the message at sentence ends and line breaks into pieces: a first piece of about 140 characters so sound starts quickly, then pieces of up to 300 (a longer sentence is cut at a comma, semicolon or space). Three pieces are requested ahead while one plays, so they follow each other with no gap; a second tap on the button, or Read aloud on another message, cancels the playing piece and every pending request. Without a key, with the checkbox off, or if Microsoft refuses or cannot be reached, the device voice speaks the rest of the pieces (the button's tooltip says why); a browser that refuses sound without a tap is remembered until reload. Secrets are still read as "hidden", so the value never reaches Microsoft. The message text does go to Microsoft when the Microsoft voice is on, and the settings panel says so. The device voice now also speaks piece by piece, which stops long texts from being cut off. A saved `speechEndpoint` in the settings file (not in the page) points the requests at a test server.

## 2026-12-29 — jump to latest chip

- **Date:** 2026-12-29
- **Tickets:** none (owner request, chat message #362)
- **Files:** `scripts/comms/partials/chat.html`, `css/messages.css`, `css/responsive.css`, `CHANGELOG.md`
- **Title:** The "Jump to latest" chip sits at the bottom centre of the message list
- **Body:** The chip floated at the bottom right of the whole chat section, which on a phone put it over the composer. The message list and the chip now share a `.messages-wrap` box, and the chip is centred 12px above its bottom edge, on phone and desktop alike. It no longer depends on `--composer-height`.

## 2026-12-29 — phone bubbles

- **Date:** 2026-12-29
- **Tickets:** none (owner request, chat message #337)
- **Files:** `scripts/comms/css/responsive.css`, `CHANGELOG.md`
- **Title:** Phone layout: your messages sit on the right, the others on the left
- **Body:** On a phone the message bubbles grew to the full width, so side no longer showed who sent what. They now stop at 90% of the list width, so the owner's messages (already right-aligned) sit on the right and every other sender's on the left, as on desktop.

## 2026-12-29 — mobile settings panel overlap

- **Date:** 2026-12-29
- **Tickets:** none (owner report, chat message #322)
- **Files:** `scripts/comms/css/responsive.css`, `CHANGELOG.md`
- **Title:** Phone layout: the recording settings panel no longer covers the To and buttons rows
- **Body:** On a phone, opening the recording settings could draw the panel over the To / Type row and the record buttons until the device was rotated. Cause: the composer grid has a max-height; when its content was taller, the panel's row shrank (an `overflow: auto` item counts as zero height) but the panel kept its height and spilled upward. The grid rows are now `minmax(min-content, auto)`, so no row shrinks below its item and the composer scrolls instead; the panel's height cap is `max(160px, min(50dvh, 70dvh - 260px))` so on normal phones everything still fits without scrolling.

## 2026-12-29 — #106

- **Date:** 2026-12-29
- **Tickets:** #106
- **Files:** `scripts/bridge.py`, `SKILL.md`, `references/managing-agents.md`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** A git worktree per chat
- **Body:** New `bridge.py worktree add|list|remove|env-sync`. `add` gives the chat its own worktree of a repo, cut from the remote's default branch (or `--base`) on its own branch, so the owner's main checkout is never switched. Modes: `chat` (default, `<bridge>/worktrees/<repo>`), `local` (no worktree, the owner's checkout) and `container` (next to the main checkout in a folder the owner names, named after the branch). It copies the gitignored `.env*` files (names printed, never contents); `env-sync` appends variables that exist only in the worktree to the main checkout's env file (never changes existing keys). Worktrees are registered in `<bridge>/.worktrees.json`. `stop-chat` deletes `node_modules` in the registered worktrees (kept while a server still runs from one) and lists it as `worktrees_cleaned`. `SKILL.md` has one rule line; `references/managing-agents.md` has the section.

## 2026-12-29 — #107

- **Date:** 2026-12-29
- **Tickets:** #107
- **Files:** `scripts/comms/js/13-recording.js`, `js/13b-failed-recordings.js` (new), `partials/composer.html`, `css/recording.css`, `css/responsive.css`, `index.html`, `CHANGELOG.md`, `references/maintaining.md`
- **Title:** Keep the recording when transcription fails
- **Body:** Dictating with the record button no longer loses the audio when transcription fails (network, server or API error, or an empty transcript), after the Whisper desktop app. The recording is kept in the browser (IndexedDB, one store per chat, at most 5, oldest dropped), so it survives a lost connection and a page reload. A notice above the message box shows when it was recorded, its length, size and the reason, with **Retry** (send the same audio again), **Download** (saves `recording-<date>-<time>.webm` or `.m4a`) and **Discard** (asks for a second tap within 3 seconds). A successful retry inserts the transcript as usual and deletes the audio. A recording that succeeds the first time is never saved. A clipboard error after a good transcript no longer counts as a failed transcription. On phones the notice takes its own row above the message box. No audio is written to the chat folder, logs or server.

## 2026-12-29 — #105

- **Date:** 2026-12-29
- **Tickets:** #105
- **Files:** `scripts/bridge.py`, `scripts/comms/js/02-format.js`, `js/06-messages.js`, `js/07-poll.js`, `css/messages.css`, `SKILL.md`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** Hand the owner a login or key without putting it in the chat
- **Body:** An agent that creates an account the owner needs (a stage test login, for example) saves the value with `printf %s '<value>' | bridge.py secret set <name>` and writes `{{secret:<name>}}` in the message. The value goes into `<bridge>/.secrets.json` (0600), read from stdin so it is never in a process list; it is not in `log.jsonl` or `state.json`, not in the archive copy, and not served as a file. `secret list` prints names, `secret rm <name>` deletes one. The chat page shows the placeholder as stars and fetches the values of the names on screen from `GET /api/secrets?names=...` (same access rules as the rest of the API; only names it asks for and only saved ones) into memory. The message's own Copy button copies the text with each placeholder replaced by its value, using a value already fetched so the copy still happens on the tap on a phone; a secret saved after the message appeared is fetched when Copy is pressed. A placeholder with no saved value is copied as its name. Read aloud says "hidden". No new buttons. `SKILL.md` carries one line telling agents how.

## 2026-12-29 — #102, #103, #104

- **Date:** 2026-12-29
- **Tickets:** #102, #103, #104
- **Files:** `scripts/comms/partials/sidebar.html`, `css/sidebar.css`, `css/responsive.css`, `js/00-dom.js`, `js/04-filter.js`, `js/05-participants.js`, `js/07-poll.js`, `js/09-participant-menu.js`, `js/17-mobile.js`, `CHANGELOG.md`
- **Title:** A "Messages to me" toggle in the participants sidebar; shorter participant cards; filters survive a reload
- **Body:** A switch card above the participant cards filters the chat to messages whose recipients include `user`, whoever sent them. A broadcast to `all` does not count. The card shows how many such messages the chat holds. It works together with the participant filter and the find box (a message must pass all of them), is saved per chat in `localStorage`, adds "to me" to the header filter pill, and **Show all** turns it off along with the participant filter. It is a real button (`role="switch"`, `aria-checked`) and has a 44px tap height on a phone. #104: the participant filter, the find text and the toggle are saved in `localStorage` under one per-chat key (`bmad-comms-filter`, plus the port for `file://` and the chat id under the hub, as the composer memory does) and restored at load, before the first poll. The key cannot use the session name, which the page learns only after its first poll. A saved participant who has left is dropped once the roster arrives. The history replay on load no longer lets an old `clear` record remove a restored participant filter, and on a phone a restored find text opens the find box. #103: participant cards lose two lines. The "seen ... ago" text moves to the top right of the name row (same size and color as before), and the "N / M tokens" text moves from under the context bar to the model line, between the model name and the percentage. The bar stays below. Long names and model names are cut with an ellipsis instead of pushing the right-hand text out.

## 2026-12-29 — #96, #97, #98, #99, #100

- **Date:** 2026-12-29
- **Tickets:** #96, #97, #98, #99, #100, #70 (`--effort` only)
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `references/managing-agents.md`, `CHANGELOG.md`
- **Title:** Claude spawns start again, keep MCP secrets out of the chat folder, take `--effort`; same-id swaps keep the handover and history
- **Body:** Claude spawns passed the prompt right after `--mcp-config`, which takes several values, so Claude read the prompt as a second config file and exited. The tab closed at once and iTerm's `write text` timed out, so every Claude spawn and swap since #94 failed. Spawn now ends the options with `--`. A tab whose agent fails to start now stays open with the exit status instead of vanishing; a normal quit still closes it. `swap <id>` with no `--new-id` wrote the new handover into `artifacts/<id>/` and then `--clean` deleted that folder, and the default clear removed every message under the shared id. A same-id swap now kicks instead of clearing, and `--clean` empties the folder but keeps the new `HANDOVER.md`. Spawn also wrote the owner's MCP server entries, including a GitHub token, into `<BRIDGE_DIR>/.spawn-mcp-<id>.json` (#98). It now builds the slim config at tab start through a process substitution calling the internal `bridge.py mcp-config` (refuses to print to a terminal), so no file is written and no secret is in the command text; leftover `.spawn-mcp-*.json` files are removed at the next spawn. `spawn` and `swap` take `--effort low|medium|high|xhigh|max` for Claude agents (part of #70; model choice is still open). A swap's new iTerm tab once showed the long command typed at the prompt without running it, after the old agent was already cleared (#99). The tab now types one short line that runs `.spawn/<id>.sh`; spawn waits for that script's `.started` marker, presses Enter once if it is missing, and raises (leaving the old agent in place) if it still never ran. `swap --handover artifacts/<old>/HANDOVER.md` skipped the wait for the old agent's reply, so a successor could get the stale copy written when the old agent started (#100). The wait now also runs when `--handover` names the old agent's own file; a handover at any other path is used as given.

## 2026-12-28 — #94

- **Date:** 2026-12-28
- **Tickets:** #94
- **Files:** `skills/bmad-comms/SKILL.md`, `references/role-*.md`, `references/personas.md`, `scripts/bridge.py`, `scripts/setup_comms.py`, `references/managing-agents.md`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** Cut chat-agent startup context without dropping needed tools
- **Body:** Every agent used to load the whole SKILL.md, including persona tables and every role's rules. Spawn told persona agents to load BMAD skills even when those skills were missing, and join told testers to read TESTER_PROMPT. setup_comms also reported only repo-file tokens, so the 30K warning missed the CLI harness. SKILL.md is now the join core. Each role reads only its own file after joining. Persona skills load only when installed. TESTER_PROMPT and PROTOCOL stay on demand. Claude spawns keep a per-role MCP allow list (`--strict-mcp-config`) and turn the Stripe plugin off. A Claude tester with no Chrome or browser MCP keeps the default MCP set. `startup_load` now says the chat card also includes the CLI harness.

## 2026-12-28 — #92

- **Date:** 2026-12-28
- **Tickets:** #92
- **Files:** `skills/bmad-comms/scripts/setup_comms.py`, `references/maintaining.md`, `CHANGELOG.md`
- **Title:** Hub dropdown lists every chat folder
- **Body:** Discovery and the hub used to treat a folder as a chat only when its name contained "comms". A live chat in `~/.bmad-comms` with another name was missing from the dropdown, and the hub path for that folder returned 404. A folder is now a chat when it has `state.json` and `bridge.py`, whatever its name. `hub`, `memory`, and `archive` are skipped.

## 2026-12-28 — #90

- **Date:** 2026-12-28
- **Tickets:** #90
- **Files:** `README.md`, `.github/logo.png`, `CHANGELOG.md`
- **Title:** The GitHub README follows the landing page
- **Body:** The repo README now opens with the same landing as https://bmad-comms.netlify.app/: headline, install command, screenshots, team, features, hub, phone and requirements. It links to the website; the site still links to GitHub. GitHub cannot load the site's CSS or fonts, so the match is copy and screenshots. Maintainer notes stay below that landing.

## 2026-12-28 — #88

- **Date:** 2026-12-28
- **Tickets:** #88
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `SKILL.md`, `README.md`, `CHANGELOG.md`
- **Title:** Team memory lives under `~/.bmad-comms`, not in the project
- **Body:** `remember`, `recall` and the memory printed at `join` used to write `_bmad-output/comms/` (or `<workspace>/.bmad-comms/`) inside the project. They now use `~/.bmad-comms/memory/<workspace-name>-<hash>/`, still one memory per workspace and still shared by that project's chats. The first read moves an older copy out of the project and removes the empty folder it left. `BMAD_COMMS_HOME` relocates the new folder the same way it relocates the rest of `~/.bmad-comms`.

## 2026-12-28 — #86, #87


- **Date:** 2026-12-28
- **Tickets:** #86, #87
- **Files:** `skills/bmad-comms/scripts/comms/partials/header.html`, `partials/sidebar.html`, `css/chat-switch.css`, `css/responsive.css`, `js/00-dom.js`, `js/07-poll.js`, `js/08-attachments.js`, `js/13-recording.js`, `js/19-chat-switch.js`, `references/PROTOCOL.template.md`, `references/remote-access.md`, `README.md`, `CHANGELOG.md`
- **Title:** The chat name is the chat switcher; a pasted transcript grows the message box
- **Body:** #86: the top bar drops "Comms" and the `session: …` chip. The chat's name is now a chip in the header-chip style (inside the `h1`). Served through the hub it has a down arrow and opens the chat list (each chat by its name, plus **All chats**); the arrow turns up while the list is open, Escape or a click outside closes it. The same chip and list work on a phone, where the list spans the header; the drawer's Chats list is gone. On a chat server's own page or a `file://` page the chip is plain, with no arrow or menu. #87: inserting a transcript (or a dropped file path) now fires an `input` event, so on a phone the message box grows to fit the text right away, and the unsent draft is saved without waiting for a keystroke.

## 2026-12-28 — #84 (BC-084)

- **Date:** 2026-12-28
- **Tickets:** #84
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `scripts/hub.py`, `scripts/setup_comms.py`, `scripts/comms/hub/index.html`, `hub.css`, `hub.js`, `scripts/comms/css/palette.css`, `scripts/comms/js/19-chat-switch.js`, `SKILL.md`, `references/managing-agents.md`, `references/PROTOCOL.template.md`, `references/maintaining.md`, `README.md`, `CHANGELOG.md`
- **Title:** Stop a whole chat to free its memory, from a terminal or the hub
- **Body:** New `bridge.py stop-chat --from <user --owner|orchestrator|sys-admin> [--wait <s>] [--now] [--keep-servers]`, run with the target chat's own `bridge.py`. It asks every live agent (the chat page's card rules) to stop the servers it started and hand over, and returns until they reply, like `kick`; `--wait` then goes on with log-built handovers, `--now` skips asking. Then it kicks every agent (tabs close as for a kick), finds TCP listeners whose working folder is inside the chat's workspace or bridge folder and stops them (SIGTERM, then SIGKILL after 5 s), printing each with its ports and memory and the total freed. It skips the hub, every `bridge.py serve`, agent CLIs and apps under `/Applications`, and ignores a workspace that holds other chats. It posts one `system` note ("Chat stopped by ..."), sets `state.json` `stopped_at`/`stopped_by` and stops the chat's own server last: the pid in `.server_pid` must be a `bridge.py serve` (setup's check) for this very folder, so a stale pid can never stop another chat's server. `tester` and other agents are refused. A sender from another chat does not keep a card in the stopped chat. New `bridge.py reopen` clears the mark and posts "Chat reopened."; `setup_comms.py` runs it and prints `reopened=1`. Hub: each row has **Stop** (an inline confirm that takes focus on Cancel; Escape backs out) or, once stopped, a **Stopped** badge and **Start**; `POST /api/chats/<id>/stop` and `/start` (Origin required) run `stop-chat --from user --owner --via page --wait 120` or setup in the background, and the list shows the job and the result, also read out by a live region. Opening a stopped chat through the hub shows a page that points to Start instead of starting its server. Chats on an older `bridge.py` show no Stop. The switcher marks stopped chats. New palette color `--danger-ink` keeps the confirm button readable in dark mode.

## 2026-12-28 — #83 (BC-083)

- **Date:** 2026-12-28
- **Tickets:** #83
- **Files:** `skills/bmad-comms/scripts/hub.py` (new), `scripts/setup_comms.py`, `scripts/bridge.py`, `scripts/build_comms.py`, `scripts/comms/hub/index.html`, `hub.css`, `hub.js` (new), `scripts/comms/css/palette.css` (new, colors moved out of `base.css`), `scripts/comms/css/chat-switch.css` (new), `scripts/comms/js/19-chat-switch.js` (new), `scripts/comms/js/00-dom.js`, `js/06-messages.js`, `js/18-composer-memory.js`, `partials/header.html`, `partials/sidebar.html`, `scripts/comms/index.html`, `skills/bmad-comms/SKILL.md`, `references/remote-access.md`, `references/PROTOCOL.template.md`, `references/maintaining.md`, `README.md`, `skills/bmad-comms/CHANGELOG.md`
- **Title:** One page for every chat: a hub with a chat switcher and one Tailscale link
- **Body:** New `scripts/hub.py`: one server on port 8764 (`setup_comms.py --hub-port` to change) that setup starts or reuses for chats in `~/.bmad-comms` and for any chat set up with `--hub`, restarting it when its code, port or listen addresses change; its pid, port, token, remote setting and log live in `~/.bmad-comms/hub/`. `GET /` lists every chat (a folder with `state.json` and `bridge.py`) in `~/.bmad-comms` and `/tmp`: agents online, working and offline by the chat page's card rules, the last message, whether its server runs, and a Temporary badge for `/tmp`, live chats first, refreshed every 5 seconds. `/c/<folder>/...` passes requests to that chat's own server as local requests (no Origin, Cookie or forwarding headers) and starts the server first if it is down. `GET /api/chats` is the list as JSON and `/hub/health` its health check. Older chat pages that call `/api/...` from the root are routed by their Referer's `/c/<folder>/`, so chats on an older `bridge.py` work through the hub too. A second folder with the same name gets the id `tmp-<name>`. The chat page now calls its API relative to its own folder (`API_BASE`), attachment links follow it, and the unsent-message memory is kept per chat under the hub; served through the hub it shows a **Chats** menu next to the title on desktop and a **Chats** list at the top of the drawer on phone, both from `/api/chats`, with the current chat marked and an **All chats** link. It still works at its own port and as `file://`. For a chat that uses the hub, remote access is the hub's (`~/.bmad-comms/hub/remote.json`, one token in `.access_token`): only the hub listens on the Tailscale address and `tailscale serve` points at it, while chat servers stay on `127.0.0.1`. Chats that don't use the hub, or that already had their own remote access, keep their own port, token, link and `remote_url=` exactly as before. `bridge.py remote --show/--copy/--rotate` gives the hub link for hub chats and the chat's own link otherwise. The hub guard follows the chat server's rules (BC-056, BC-064) with its own cookie. Setup prints `hub_url=`, `hub_chat_url=` and, with remote on through the hub, `hub_remote_url=`; a hub that cannot start prints `hub_error=` and setup carries on. For tests, `BMAD_COMMS_HOME` moves `~/.bmad-comms` and `BMAD_COMMS_CHAT_ROOTS` limits where the hub looks for chats. The chat page and the hub page share `css/palette.css`; `build_comms.build_page()` takes the page to build.

## 2026-12-28 — Tickets move to GitHub issues

- **Date:** 2026-12-28
- **Tickets:** owner request (bridge seq 1179, session 261224-course-subscription)
- **Files:** `skills/bmad-comms/scripts/setup_comms.py`, `skills/bmad-comms/SUGGESTIONS.md`, `skills/bmad-comms/SKILL.md`, `references/maintaining.md`, `README.md`, `skills/bmad-comms/CHANGELOG.md`
- **Title:** Tickets are GitHub issues; `SUGGESTIONS.md` is retired
- **Body:** Every ticket from `SUGGESTIONS.md`, rebuilt from git history, is now an issue on VFTHV/BMAD-Comms with the same number (BC-001 is #1, BC-084 is #84). The 80 built tickets are closed as completed, each with its original text and the changelog entry and commit that built it; #23, #70, #83 and #84 stay open. `setup_comms.py` prints `open_tickets=` from `gh issue list` (`#N title; ...`, `none`, or `unknown` when `gh` is missing or offline, with a 10-second limit). `maintaining.md` and the README describe the new workflow: log with `gh issue create`, list issues on the changelog entry, close them with `Closes #N` in the commit. `SUGGESTIONS.md` is now a short pointer to the issues.

## 2026-12-28 — BC-082

- **Date:** 2026-12-28
- **Tickets:** BC-082
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `scripts/comms/js/02-format.js`, `scripts/comms/js/05-participants.js`, `scripts/comms/css/sidebar.css`, `scripts/comms/partials/sidebar.html`, `skills/bmad-comms/SKILL.md`, `references/PROTOCOL.template.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Cards show "working" while an agent is busy, even with a background listener
- **Body:** New `bridge.py working --as <id> "<what>"` (and `send --working "<what>"`) stores `agents[id].working = {what, since}`. The card shows amber "working", the text (two lines at most) and how long ago it was set; `read` prints it. The `wait` heartbeat no longer hides it, because the note is separate from `status`. Sending `done`, `fix_done`, `answer`, `passed`, `failed`, `handover`, `blocked`, `needs_info` or `leave` clears it, as does `working --clear`; `join` starts without one. The chat server also checks when each agent's CLI session file last changed (Claude transcript, Cursor `store.db` and its WAL): a change in the last 60 seconds adds `working: {source: "session"}` to `/api/state`, so a busy agent turns amber even if it never said so. A note whose session has been quiet for 15 minutes is cleared. SKILL.md asks agents to say what they're working on before any task longer than a minute.

## 2026-12-28 — BC-077, BC-078, BC-079, BC-080, BC-081

- **Date:** 2026-12-28
- **Tickets:** BC-077, BC-078, BC-079, BC-080, BC-081
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `scripts/setup_comms.py`, `skills/bmad-comms/SKILL.md`, `references/managing-agents.md`, `references/remote-access.md`, `references/PROTOCOL.template.md`, `README.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Team memory, save before forgetting, startup load report, chats that survive a restart (ideas from OpenClaw)
- **Body:** The team's memory now lives in the workspace (`_bmad-output/comms/`, or `.bmad-comms/` without BMAD output). `MEMORY.md` holds short standing rules and decisions and `join` prints it (up to 4,000 characters); daily notes in `memory/YYYY-MM-DD.md` are never loaded and are searched with `bridge.py recall <words>`. `bridge.py remember [--core] --from <id> "<line>"` writes either. Setup records the workspace in `<bridge>/.workspace`. `kick` and `swap` now first send an agent that is still here a `handover-request` and stop until it has written `artifacts/<id>/HANDOVER.md` or replied `--status handover`; `--now` skips that, and the log-built handover replaces one left by an earlier instance. `swap` uses the fresh handover by itself. The chat server sends each agent one `context` message from `system` when its context passes 70% (again only after it drops below 50%), asking it to save memory and its handover. Setup prints `startup_load=`: estimated tokens Cursor and Claude Code load into every agent (nested `AGENTS.md`, `CLAUDE.md` and its `@` imports, always-apply rules, this skill), the largest files, and a warning above 30K. New chats default to `~/.bmad-comms/bmad-comms-<branch>/`, which survives a restart; discovery searches `~/.bmad-comms` and `/tmp`, so existing `/tmp` chats keep working where they are. For a `/tmp` chat, the chat server copies `state.json`, `log.jsonl` and every handover to `~/.bmad-comms/archive/<folder>/` (owner-only permissions) every minute, and `bridge.py archive` or setup does it at once.

## 2026-12-28 — BC-075, BC-076

- **Date:** 2026-12-28
- **Tickets:** BC-075, BC-076
- **Files:** `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/commands/bmad-comms.md`, `references/managing-agents.md`, `references/PROTOCOL.template.md`, `references/TESTER_PROMPT.template.md`, `skills/bmad-comms/scripts/bridge.py`, `scripts/comms/js/06-messages.js`, `README.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Built on BMAD personas; persona names on cards; Amelia is `dev`
- **Body:** SKILL.md now says bmad-comms runs the BMAD method as a team and defers to the installed BMAD skills. A new **BMAD personas** section maps Mary, John, Sally, Winston, Sofia and Amelia to their `bmad-agent-*` skills. The orchestrator has two jobs, orchestrating and wearing hats: for a small task it renames its card to the persona and loads that skill; for a big one it spawns the persona as its own agent (kind `analyst`, `pm`, `ux-designer`, `architect`, `po`) and kicks it after a handover when done. `spawn` tells persona agents to load `bmad-agent-<kind>` in their first prompt. New `bridge.py rename <id> --name` changes a card's name and logs a one-line notice (status `rename`) that wakes no agent; the chat page shows it like a join notice. Amelia's role is now `dev`; `fixer`, `builder`, `developer` and `amelia` are aliases, so `--to fixer` still reaches `dev-*` and a live `fixer-*` keeps working. Default names: `Orchestrator`, `Amelia (developer)`, `Nora (browser tester)`, `Felix (sysadmin)`.

## 2026-12-28 — BC-071, BC-072, BC-073, BC-074

- **Date:** 2026-12-28
- **Tickets:** BC-071, BC-072, BC-073, BC-074
- **Files:** `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/SUGGESTIONS.md`, `skills/bmad-comms/commands/bmad-comms.md`, `skills/bmad-comms/references/managing-agents.md` (new), `references/maintaining.md` (new), `references/remote-access.md` (new), `references/PROTOCOL.template.md`, `references/TESTER_PROMPT.template.md`, `skills/bmad-comms/scripts/bridge.py`, `scripts/setup_comms.py`, `scripts/sync_commands.py`, `README.md`, `skills/bmad-comms/CHANGELOG.md`
- **Title:** Smaller context for agents that join
- **Body:** A new SysAdmin was at 42% of its context right after joining. `SUGGESTIONS.md` now holds only open tickets (built tickets are deleted, not moved to a Done list; it keeps a Next ID line), and `setup_comms.py` prints `open_tickets=` so joining agents never read it. `SKILL.md` went from 43 KB to a short core; spawn, kick, clear and swap heads moved to `references/managing-agents.md`, skill upkeep, suggestions, install and chat page details to `references/maintaining.md`, and Tailscale to `references/remote-access.md`, each read only when needed. The Claude command is now a short pointer to `SKILL.md`. The tester prompt no longer asks to read all of `PROTOCOL.md`. `bridge.py log` prints one line per message and defaults to the last 10, `read` prints participants and the latest message, and `send`, `join` and `leave` print `seq=N from -> to [status]`; `--json` gives the full records and `log --seq N` one full message. `wait` is unchanged. Setup no longer prints a warning for each command copy that is identical to its source; `sync_commands.py --check` still lists them. An explicit `--bridge-dir` that discovery confirms belongs to the workspace is used as given.

## 2026-12-27 — BC-069

- **Date:** 2026-12-27
- **Tickets:** BC-069
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `skills/bmad-comms/scripts/comms/js/05-participants.js`, `css/sidebar.css`, `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/references/PROTOCOL.template.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Context usage and model on participant cards
- **Body:** Participant cards show each agent's model and context usage as a bar, percentage and token count. The chat server collects it every 15 seconds without any work from the agents.

## 2026-12-27 — BC-068

- **Date:** 2026-12-27
- **Tickets:** BC-068
- **Files:** `skills/bmad-comms/scripts/comms/js/06-messages.js`, `css/messages.css`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Message number, time and check marks at the bottom right
- **Body:** The message number, time and check marks moved from the top line to the bottom right of each card, opposite the Copy and Read aloud icons.

## 2026-12-27 — BC-067

- **Date:** 2026-12-27
- **Tickets:** BC-067
- **Files:** `skills/bmad-comms/scripts/comms/js/02-format.js`, `js/06-messages.js`, `js/16-start.js`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Relative time on recent messages
- **Body:** Messages under a minute old read "Just now", those up to 5 minutes old read "N min ago", and older ones show the clock time. Hovering shows the exact time.

## 2026-12-27 — BC-061, BC-062, BC-065, BC-066

- **Date:** 2026-12-27
- **Tickets:** BC-061, BC-062, BC-065, BC-066
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `skills/bmad-comms/scripts/comms/index.html`, `css/messages.css`, `js/03-recipients.js`, `js/06-messages.js`, `js/11-composer.js`, new `js/18-composer-memory.js`, `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/references/PROTOCOL.template.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Copy and Read aloud on messages, composer memory, safer swaps, no posing as the owner
- **Body:** Each message has Copy and Read aloud buttons (device voice). The composer keeps To, Type and the unsent text across reloads. `swap` starts the new agent before it removes the old one. `--from user` on the command line needs `--owner`, and the page marks such messages "via terminal".

## 2026-12-27 — BC-064

- **Date:** 2026-12-27
- **Tickets:** BC-064
- **Files:** `README.md`, `skills/bmad-comms/scripts/setup_comms.py`, `skills/bmad-comms/scripts/bridge.py`, `skills/bmad-comms/scripts/comms/js/13-recording.js`, `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/references/PROTOCOL.template.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** https phone access through Tailscale Serve, so recording works on the phone
- **Body:** `setup_comms.py --remote tailscale-https` serves the chat at `https://<mac>.<tailnet>.ts.net/` once HTTPS certificates are on in the tailnet. Forwarded requests still need the token. Over plain http the page explains why Record is unavailable.

## 2026-12-27 — BC-063

- **Date:** 2026-12-27
- **Tickets:** BC-063
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `skills/bmad-comms/scripts/comms/js/05-participants.js`, `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/references/PROTOCOL.template.md`, `skills/bmad-comms/commands/bmad-comms.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Agent CLI by role, balanced spawns, and `bridge.py usage`
- **Body:** Spawns default to `--cli auto`: testers in Cursor, developers in Claude Code, and other kinds on whichever CLI runs fewer agents. Cards show each agent's CLI. `bridge.py usage` reports agents per CLI and today's Claude Code tokens; neither CLI reports a balance.

## 2026-12-27 — BC-059, BC-060

- **Date:** 2026-12-27
- **Tickets:** BC-059, BC-060
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/references/PROTOCOL.template.md`, `skills/bmad-comms/commands/bmad-comms.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Cursor CLI spawns, tabs beside the spawner, and agent-run kicks that close tabs
- **Body:** `spawn --cli cursor` starts Cursor's CLI agent instead of Claude, and new iTerm tabs open in the spawning agent's own window. Any agent in the chat may spawn or kick when the user asks. The new `bridge.py kick` disconnects an agent, writes a handover from the chat log when it left none, and closes its iTerm tab, including tabs the owner opened by hand (joins now record their tab).

## 2026-12-27 — BC-058

- **Date:** 2026-12-27
- **Tickets:** BC-058
- **Files:** `skills/bmad-comms/scripts/comms/index.html`, `css/responsive.css`, `css/messages.css`, `js/06-messages.js`, `js/11-composer.js`, `js/17-mobile.js`, `skills/bmad-comms/references/PROTOCOL.template.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Phone fixes and collapsible long messages
- **Body:** On phones, Return adds a new line, the page no longer scrolls or zooms (fixed body, 16px fields), and the text box is full width below a row of attach, record and settings buttons. On every layout, messages over about 500 characters collapse to a preview with Show more / Show less.

## 2026-12-27 — BC-057

- **Date:** 2026-12-27
- **Tickets:** BC-057
- **Files:** `skills/bmad-comms/scripts/comms/partials/header.html`, `partials/sidebar.html`, `partials/overlays.html`, `partials/composer.html`, `css/responsive.css`, `js/17-mobile.js` (new), `index.html`, `skills/bmad-comms/references/PROTOCOL.template.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Phone-friendly chat page
- **Body:** Under 760px the header is one row with a hamburger and a search button, participants open as a sliding drawer (long-press for Kick out / Clear), and the composer is a compact messaging-style grid with a growing 16px text box and a round send button. Desktop layout is unchanged.

## 2026-12-27 — BC-056

- **Date:** 2026-12-27
- **Tickets:** BC-056
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `skills/bmad-comms/scripts/setup_comms.py`, `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/references/PROTOCOL.template.md`, `skills/bmad-comms/commands/bmad-comms.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Phone access over Tailscale, and a request guard
- **Body:** `setup_comms.py --remote tailscale` makes the server also listen on this Mac's Tailscale address. Any request other than this Mac's own page needs a token (`.access_token`, given once as `?token=` and then kept in a cookie). New `bridge.py remote --show|--copy|--rotate`. The server no longer sends wildcard CORS, refuses cross-site `Origin`, rejects unknown Host headers without the token, and logs refusals. Tested with curl (local page, foreign Host, bad and good token, cookie, cross-site POST, file:// preflight), headless Chromium (page, send, settings panel), and live from an iPhone over Tailscale.

## 2026-12-27 — BC-055

- **Date:** 2026-12-27
- **Tickets:** BC-055
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/references/PROTOCOL.template.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Kicked or cleared spawned agents close their iTerm tab
- **Body:** Spawned tabs run `exec claude`, and their iTerm session ids are saved in `.iterm_sessions.json`. Kick, clear, and same-kind replacement on join type `/exit` into that session after 15 seconds, in the background, so the tab closes after the agent leaves.

## 2026-12-27 — BC-054

- **Date:** 2026-12-27
- **Tickets:** BC-054
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/references/PROTOCOL.template.md`, `skills/bmad-comms/commands/bmad-comms.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Spawned agents open as tabs in one iTerm window per chat
- **Body:** With iTerm, `bridge.py spawn` and `swap` add a named tab to this chat's iTerm window, saved in `<BRIDGE_DIR>/.iterm_window`, and open a new window only when that one is gone. New `--iterm-window chat|new` option. `--terminal` now defaults to `iterm` when iTerm is installed.

## 2026-12-27 — BC-050, BC-051, BC-052, BC-053

- **Date:** 2026-12-27
- **Tickets:** BC-050, BC-051, BC-052, BC-053
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `skills/bmad-comms/scripts/comms/index.html`, `skills/bmad-comms/scripts/comms/partials/composer.html`, `skills/bmad-comms/scripts/comms/css/recording.css`, `skills/bmad-comms/scripts/comms/js/12-layout.js`, `skills/bmad-comms/scripts/comms/js/13-recording.js`, `skills/bmad-comms/scripts/comms/js/14-transcript-history.js` (new), `skills/bmad-comms/scripts/comms/js/15-to-dropdown.js` and `16-start.js` (renamed from 14 and 15), `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/references/PROTOCOL.template.md`, `skills/bmad-comms/commands/bmad-comms.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Swap heads, transcript history, clipboard toggle fix, remembered layout
- **Body:** **BC-050:** `bridge.py spawn` opens a new Terminal or iTerm window (osascript) running `claude -n <name>` with `/bmad-comms <role> --id <id> --bridge-dir <B>` as its first prompt, so the new agent joins by itself. `bridge.py swap` keeps the handover, clears or kicks the old participant, can delete its artifact folder, spawns the successor with the handover path, and posts a chat note; self-swap spawns only, then `leave`. Both have `--dry-run`, `--terminal`, `--permission-mode` and `--workspace`. SKILL and PROTOCOL document owner keywords (`swap heads`, `swap heads on`, `swap heads off`), `details.context` self-reports, and default swap points. **BC-051:** transcripts are saved server-side in `.transcripts.json` (0600, last 100) with `GET/POST /api/transcripts`. The settings panel shows them on the right with Copy, Insert, Edit, Delete and Clear all. **BC-052:** the Paste and Copy checkboxes apply and save on change. **BC-053:** layout sizes use host:port-scoped keys that are known at load, so they restore after a reload.

## 2026-12-27 — BC-049

- **Date:** 2026-12-27
- **Tickets:** BC-049
- **Files:** `skills/bmad-comms/scripts/comms/js/13-recording.js`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Voice transcript pastes at the cursor
- **Body:** `finishRecording` used to append the transcript to the end and trim the existing text. The new `insertAtCursor` reads the textarea's `selectionStart`/`selectionEnd`, which the textarea keeps while the record button has focus. It inserts the transcript there, or replaces the selection, adds a space only where the transcript would touch a non-space character, and puts the caret right after it. Headless Chromium checks passed for a caret between paragraphs (blank lines kept), mid-text, a replaced selection, an empty box, and the end of the text, with no console errors.

## 2026-12-26 — BC-044, BC-046, BC-047, BC-048

- **Date:** 2026-12-26
- **Tickets:** BC-044, BC-046, BC-047, BC-048
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `skills/bmad-comms/scripts/setup_comms.py`, `skills/bmad-comms/scripts/build_comms.py` (new), `skills/bmad-comms/scripts/comms/` (new; replaces `scripts/comms.html`), `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/references/PROTOCOL.template.md`, `skills/bmad-comms/commands/bmad-comms.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Exact-id kick, Clear participant, transcription spinner, per-story artifact cleanup, and a split chat UI
- **Body:** **BC-048:** `expand_kick_targets` is replaced by `resolve_kick_targets`. A kick goes only to the exact participant id, and `wait` matches kick records by exact id (`is_kick_addressed_to`), so kicking an old `fixer` card no longer disconnects `fixer-3.3`. A kick to an id that is not a participant is rejected and lists that kind's ids. Normal messages to a kind such as `fixer` still reach `fixer-*` instances. The new `clear_participant` (CLI `bridge.py clear <id>`, HTTP `POST /api/clear`, chat-page **Clear** item) removes the roster entry, every record the participant sent, and kicks aimed at exactly that id. It rewrites `log.jsonl` atomically under the lock without renumbering. An online participant is kicked first, and that kick stays so the listener stops. One `clear` record (`to: user`, `details.removed_seqs`) lets open pages drop the removed messages; `wait` skips `clear` like `heartbeat`. **BC-046:** while transcribing, the recording card hides the record button and shows a spinner with "Transcribing…" (`role=status`, `aria-busy`, slower under reduced motion). **BC-044:** new `bridge.py clean` empties `artifacts/<role>[/<task>]`, `screenshots/` and `tmp/`. It is a dry run unless `--yes`, guards paths, and never touches `log.jsonl`, `state.json` or `attachments/`. Docs describe what join reads and the per-story folder layout. **BC-047:** the chat UI is split into `scripts/comms/index.html`, `partials/`, `css/` and `js/`. `build_comms.py` resolves `<!-- @include path indent=N -->` lines into one page, with the JS inside a single IIFE, and `setup_comms.py` renders it to `<BRIDGE_DIR>/comms.html`. Verified: the split build matched the pre-split file byte for byte. Headless Chromium passed kick on an old card (live fixer untouched), Clear from the UI and from the CLI (a second open tab dropped the messages), and the transcription spinner, with no console errors.

## 2026-12-26 — BC-045

- **Date:** 2026-12-26
- **Tickets:** BC-045
- **Files:** `README.md`, `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/SUGGESTIONS.md`, `skills/bmad-comms/commands/bmad-comms.md`, `skills/bmad-comms/CHANGELOG.md`
- **Title:** Suggestion logs go to main; suggestion builds use a branch
- **Body:** Agents log `SUGGESTIONS.md` tickets on `main` and push `main`. Builds branch from `main` as `YYMMDD-short-name`, then commit, push the branch, merge into `main`, and push `main`. README, SKILL, SUGGESTIONS, and the slash command document that flow.

## 2026-12-26 — BC-039 through BC-043

- **Date:** 2026-12-26
- **Tickets:** BC-039, BC-040, BC-041, BC-042, BC-043
- **Files:** `skills/bmad-comms/scripts/comms.html`, `skills/bmad-comms/references/PROTOCOL.template.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Whisper-style recording card, attach icon, smaller thumbs, timer, and sounds
- **Body:** The composer shows an **Attach image** icon with that tooltip, then a bordered recording card. Idle is a record icon. Recording shows stop, pause on the right, cancel, and an `mm:ss` timer that counts only active time. Paused shows play/resume. A gear icon (`Recording settings`) opens the settings panel and fills while open. Pending previews are 120×80 and sent thumbs max 110×80. Start, stop, paste, and cancel play distinct Web Audio cues, different from the desktop Tink / Pop / Glass sounds.

## 2026-12-26 — BC-038

- **Date:** 2026-12-26
- **Tickets:** BC-038
- **Files:** `skills/bmad-comms/scripts/bridge.py`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/SUGGESTIONS.md`
- **Title:** Whisper HTTPS uses a CA bundle Python can verify
- **Body:** `transcribe_audio` now opens the Whisper URL with an SSL context loaded from certifi or `/etc/ssl/cert.pem`. The python.org macOS interpreter was failing with `CERTIFICATE_VERIFY_FAILED`, which the chat reported as HTTP 400 `transcription endpoint unreachable`. Unreachable errors now include the underlying reason.

## 2026-12-26 — BC-037

- **Date:** 2026-12-26
- **Tickets:** BC-037
- **Files:** `README.md`, `skills/bmad-comms/SKILL.md`, `skills/bmad-comms/SUGGESTIONS.md`, `skills/bmad-comms/CHANGELOG.md`, `skills/bmad-comms/commands/bmad-comms.md`, `skills/bmad-comms/scripts/setup_comms.py`
- **Title:** Repo skill layout and `npx skills` install
- **Body:** The installable skill now lives at `skills/bmad-comms/`. Hardcoded home-directory skill paths are `~/.agents/skills/bmad-comms`. README and SKILL.md document `npx skills add VFTHV/BMAD-Comms -g --skill bmad-comms` and `npx skills update bmad-comms -g`. Pushing `main` is the publish. `setup_comms.py` copies the bundled slash command into `~/.agents/commands/bmad-comms.md`.

## 2026-12-26 — BC-036

- **Date:** 2026-12-26
- **Tickets:** BC-036
- **Files:** `scripts/comms.html`, `CHANGELOG.md`, `SUGGESTIONS.md`

### BC-036 — To recipient menu clipped by the resizable composer

The To checkbox popover is `position: fixed` and placed from the trigger's viewport rect, opening upward. Composer `overflow: auto` from the resize work no longer clips the menu. The popover is repositioned while the composer or sidebar is dragged, on window resize, and when the composer scrolls. z-index is 80.

## 2026-12-26 — BC-028 through BC-035

- **Date:** 2026-12-26
- **Tickets:** BC-028, BC-029, BC-030, BC-031, BC-032, BC-033, BC-034, BC-035
- **Files:** `scripts/comms.html`, `scripts/bridge.py`, `scripts/setup_comms.py`, `CHANGELOG.md`, `SUGGESTIONS.md`

### BC-028 — Distinctive default chat icon and a branch-named page title

`comms.html` now ships an SVG favicon (blue rounded square with a chat bubble). `setup_comms.py` replaces `__CHAT_TITLE__` with `Comms {branch}`, derived from the session name `bmad-comms-{branch}`. The header `h1` uses the same title.

### BC-029 — Voice record and Whisper transcription in the chat composer

The composer has a **Mic** button immediately after **Attach image**, plus **Settings**. Recording shows Pause / Stop / Cancel. Escape cancels. Default page hotkeys: `Control+R` start or stop-and-transcribe, `Control+P` pause/resume. Settings store the OpenAI API key in `<bridge>/.whisper_settings.json` mode `0600`. The browser posts audio to `POST /api/transcribe`; the loopback server calls the Whisper `/audio/transcriptions` endpoint. The key is never returned by `GET /api/whisper-settings` and is not written to chat logs. Paste-into-composer and copy-to-clipboard default to true and can be turned off independently. Hotkeys are editable in Settings.

### BC-030 — Jump-to-latest button when the chat is scrolled up

When the message list is more than one viewport (or 480px) above the bottom, a floating **Jump to latest** button appears above the composer. New messages while scrolled up increment a count on the button and do not yank the viewport. Clicking the button, sending as the user, or scrolling back to the bottom re-engages follow.

### BC-031 — Agent message text cannot be selected or copied

Sidebar card rules are scoped to `#agents .agent`. Message bubbles use `user-select: text`, so received agent messages can be selected and copied like user messages.

### BC-032 — Find-in-chat box that filters messages

A search field with placeholder `find in the chat` sits at the top of the chat pane. It filters messages by case-insensitive text and combines with the participant filter. An empty result shows `No messages match this search.`

### BC-033 — Cycle composer message type with a Cursor-style hotkey

While the message box is focused, **Cmd+>** on Mac or **Ctrl+>** on Windows/Linux cycles `message` → `question` → `instruction`. Other types stay on the Type dropdown.

### BC-034 — Technical changelog of bmad-comms title and body changes

Added this `CHANGELOG.md` in the skill directory.

### BC-035 — Drag to resize the participant sidebar and the composer panel

A vertical handle between the sidebar and chat resizes the participants bar. A horizontal handle above the composer resizes the whole composer panel. Sizes persist in `localStorage` per session. Mobile layout hides the handles.

## 2026-12-26 — `/speak` default mode

- **Date:** 2026-12-26
- **Files:** `~/.agents/commands/speak.md`
- **Title:** `/speak` defaults to simple mode
- **Body:** Player controls are shown only for `/speak player`. Simple fire-and-forget speech is the default.

## 2026-12-25 — BC-019 through BC-027

- **Date:** 2026-12-25
- **Tickets:** BC-019, BC-020, BC-021, BC-022, BC-024, BC-025, BC-026, BC-027
- **Files:** `SKILL.md`, `scripts/bridge.py`, `scripts/setup_comms.py`, `scripts/comms.html`, protocol templates, `/bmad-comms` command
- **Title:** Discovery, multi-instance agents, kick menu, sidebar reorder, `--build`, tester Chrome, display names, PR ownership
- **Body:** Bare `/bmad-comms` joins the branch bridge. `--build` implements open suggestions. A second Amelia joins as a separate participant id. Right-click **Kick out** disconnects a role and keeps messages. Sidebar cards drag-reorder in `localStorage`. Tester UI work uses a Chrome tab. Display names can include persona/story. Only the orchestrator opens or merges PRs.
