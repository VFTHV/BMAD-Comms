# Maintaining bmad-comms (SysAdmin)

Read this when you change the skill itself, log or build a ticket (a GitHub issue), or fix the chat page, install or command links.

## Source of truth and install

The git repo is the single source of truth: [VFTHV/BMAD-Comms](https://github.com/VFTHV/BMAD-Comms), local checkout `/Users/vadimfattakhov/Coding/BMAD-Comms`. The installable skill lives at `skills/bmad-comms/`. Tickets are [GitHub issues](https://github.com/VFTHV/BMAD-Comms/issues) on that repo; builds, commits, and pushes happen in it. Installed copies under `~/.agents/skills/bmad-comms` are the runtime install.

Pushing `main` is the publish. There is no separate deploy. Install or refresh the user-wide copy with the Skills CLI:

```bash
npx skills add VFTHV/BMAD-Comms -g --skill bmad-comms -a cursor -a claude-code
npx skills update bmad-comms -g
```

From the local checkout before a push:

```bash
npx skills add /Users/vadimfattakhov/Coding/BMAD-Comms -g --skill bmad-comms -a cursor -a claude-code
```

Use `-g` so the skill lands in `~/.agents/skills/` for every project. After installing, rerun `setup_comms.py` for each live bridge so it gets the new `bridge.py`, `comms.html` and `PROTOCOL.md` (the chat server restarts for a few seconds; the conversation is kept).

## Skill layout

- `SKILL.md`: what every agent needs to join and talk. Keep it short: every agent loads all of it.
- `references/`: read only when needed. After join, each agent reads only its role file (`role-orchestrator.md`, `role-dev.md`, `role-tester.md`, `role-sys-admin.md`). `personas.md` is for hats and spawned personas. `managing-agents.md` (spawn, kick, clear, swap heads), `remote-access.md` (phone access), this file, and the `PROTOCOL.template.md` and `TESTER_PROMPT.template.md` that setup renders into each bridge. Claude spawns use `--strict-mcp-config` with a per-role allow list written to `<BRIDGE_DIR>/.spawn-mcp-<id>.json` (mode 0600; it can hold MCP secrets, so never print it). A Claude tester with no Chrome or browser MCP keeps the default MCP set. Spawn settings turn the Stripe plugin off.
- `commands/bmad-comms.md`: the Claude slash command, a short pointer to SKILL.md.
- `CHANGELOG.md`: what landed. Tickets are GitHub issues; `SUGGESTIONS.md` is retired.
- `scripts/`: `bridge.py`, `setup_comms.py`, `sync_commands.py`, `build_comms.py`, `hub.py` (the hub, BC-083), and `comms/` (chat page and hub page source).

**Chat page source:** the chat UI is authored as small files in `scripts/comms/`: `index.html` (page shell), `partials/*.html` (markup by area), `css/*.css` (styles by area) and `js/*.js` (script by concern, in load order). `scripts/build_comms.py` pastes them into one self-contained page, and `setup_comms.py` writes it to `<BRIDGE_DIR>/comms.html`. Edit the small files, never a bridge copy. The JS files share one scope inside a single IIFE, so a new file goes into the `@include` list in `index.html` at the right point in the load order. The hub page is `comms/hub/` (`index.html`, `hub.css`, `hub.js`), built the same way with `build_page(<its index.html>)`; it shares the colors in `css/palette.css` with the chat page. The chat page calls its API relative to its own folder (`API_BASE`), so it works at its chat server's root and under the hub's `/c/<folder>/`; never write a root-absolute `/api/...` URL in it.

## Git workflow

Tickets are GitHub issues on `VFTHV/BMAD-Comms`; the issue number is the ticket id (issues #1 to #84 are the old BC-001 to BC-084). Build on a branch.

**Log a ticket**
```bash
gh issue create -R VFTHV/BMAD-Comms --title "<short title>" --body "<body>"
```
Body sections, each one short: **Source** (role or chat, bridge seq), **Area** (SKILL.md, setup_comms.py, bridge.py, chat page, PROTOCOL, other), **Problem**, **Suggestion**, **Evidence / context**. No secrets, tokens or private project details: the repo is public.

**Build a ticket**
1. Update local `main`.
2. Branch from `main` as `YYMMDD-short-name`.
3. Implement it in `skills/bmad-comms/` and add a `CHANGELOG.md` entry whose **Tickets:** line lists the issues (`#83, #84`).
4. Commit with `Closes #N` in the message (one per issue), and push the branch.
5. Merge the branch into `main` and push `main`; GitHub closes the issues. Close any it missed with `gh issue close -R VFTHV/BMAD-Comms N --reason completed`.
6. Refresh the install with `npx skills update bmad-comms -g`, then rerun setup for live bridges.

## Self-healing backlog

`setup_comms.py` prints `open_tickets=` with each open issue's number and title (`none` when there are none, `unknown` when `gh` is missing or offline), so joining agents never browse GitHub.

- **On `/bmad-comms`:** if `open_tickets` is not `none`, tell the user, e.g. *"There are open tickets for `/bmad-comms`: #23 <title>. Do you want me to implement any of them?"* Wait for the user's decision; do not implement automatically.
- **With `--build`:** implement every open issue in the repo skill, asking instead of guessing incomplete ones, refresh the live bridge copies, and follow the git workflow above.
- **Logging:** any agent (or the owner) who finds a flaw, bug, gap, outdated instruction, or worthwhile improvement in this command logs an issue as above. Log owner suggestions made in chat too. Mention the issue number in your reply. Only record issues about `/bmad-comms` itself, not project bugs. Without `gh` access to the repo, tell the owner instead.
- **Resolving:** the merge closes the issue; the `CHANGELOG.md` entry and git history keep the rest.

## Global slash commands

Global commands live in `~/.agents/commands/*.md`. Claude Code discovers slash commands under `~/.claude/commands/`, so `setup_comms.py` copies `commands/bmad-comms.md` into `~/.agents/commands/` and symlinks every `~/.agents/commands/*.md` into `~/.claude/commands/<name>.md`. It never overwrites existing non-symlink files; differing copies and dangling links are reported as warnings, identical copies are reported only by `--check`. Inspect or dry-run the state with:

```bash
python3 ~/.agents/skills/bmad-comms/scripts/sync_commands.py --check
python3 ~/.agents/skills/bmad-comms/scripts/sync_commands.py --dry-run
python3 ~/.agents/skills/bmad-comms/scripts/sync_commands.py   # link missing commands
```

## Chat page behavior worth knowing

- **Worktrees (#106):** `cmd_worktree` in `bridge.py` shells out to `git worktree`; the registry is `<bridge>/.worktrees.json`. `stop-chat` only deletes `node_modules` there (`clean_worktree_modules`); never make it delete a worktree or branch, and never print env file contents.
- **Machine health (#120):** `machine_findings()` in `bridge.py` holds the thresholds and the fix text; change a threshold there and in the list in `role-sys-admin.md` together. `cmd_machine` only reads. `_top_memory` prints application names, never command lines (they can hold secrets).
- **This computer panel (#118):** `machine_stats()` in `bridge.py` is macOS-only for CPU per core (`host_processor_info` through ctypes: two readings are diffed, so the first call after 30 idle seconds sleeps 0.4 s), GPU (`ioreg` "Device Utilization %"), memory (`vm_stat`, `sysctl`) and agents (`ps`, programs named `claude` or `cursor-agent`); disk and load use the standard library. Anything unreadable is `None` and `15b-machine.js` hides that row. It only reads: never add a call that needs `sudo` (power or temperature would) or that writes. The sidebar is a flex column so `.machine` can sit at the bottom (`margin-top: auto`, plus `position: sticky` when the list is long).
- **Claude usage panel (#129):** `save_claude_usage` in `bridge.py` reads `rate_limits.five_hour` / `seven_day` (`used_percentage`, `resets_at`, number or ISO text) from the status-line data and keeps them in `<bridge>/.claude_usage.json`; `GET /api/usage` returns them with `now`. Only subscription plans send `rate_limits`, and a Claude Code version can leave it out: then the panel simply stays hidden, which is correct. The field names come from Claude Code's status-line documentation; if a Claude Code update renames them, fix `_usage_window` and `save_claude_usage` only. Do not read credentials or the owner's login to get usage (Cursor has no personal-plan API; the unofficial dashboard route needs a session token and is not used). Add another sidebar panel inside `.sidebar-bottom` and open it with `bindAccordion`.
- **Search (#114):** `03b-find.js` must load before `04-filter.js`, because `04-filter.js` calls `applyFilter()` (which calls `updateFind()`) as it loads. The find text only highlights: `applyFilter` no longer hides cards for it. Marks are `<mark class="find-hit">` inside `.msg-body` (a collapsed message's preview copy is `find-dup` and not counted); each card remembers the text it is marked for in `data-find-q`, so a new message costs one card. Anything that rewrites a card's body HTML must clear its marks first (`unmarkFind`) or they are lost silently.
- **Reply and smooth scroll (#111, #112):** `06c-reply.js` keeps `replyTo` ({seq, from, text}); the composer sends it as `reply_to` (the server already stores it) and clears it after a send. The chip row is a grid row of its own on phones (`responsive.css` lists the composer rows: add a row there, not a new overlapping item). `07-poll.js` has `animateScroll(getTarget)`; the chip, and the "re #N" link, use it, while `scrollToLatest` still snaps (new messages, your own sends) and cancels any animation. A test tab that is in the background throttles timers and animation frames, so time the scroll inside the page (samples per frame) rather than with outside waits.
- **Read aloud (#109, #122, #127, #131):** `06b-read-aloud.js` cuts the text at sentence ends (`splitForSpeech`; `splitForNeural` makes pieces up to 220 characters with a short first piece so speech starts fast). **Neural voice (default, #131):** each piece is sent to `POST /api/tts` (`{text, voice, rate}`), which runs the free `edge-tts` command (`uv tool install edge-tts`; found by `find_edge_tts` on PATH, in `~/.local/bin`, in the uv tools folder, or in `~/.bmad-comms/tools/bin`, which is where it goes when `~/.local` is owned by root: `UV_TOOL_DIR=~/.bmad-comms/tools/uv UV_TOOL_BIN_DIR=~/.bmad-comms/tools/bin uv tool install edge-tts`, #133) and returns MP3. The text goes to the command through a temp file (never the command line), `BoundedSemaphore(3)` limits parallel calls, a 48-piece in-memory cache avoids repeat calls, and error bodies never echo the text (400 bad input, 503 not installed, 502 the service failed). The text is sent to Microsoft's online read-aloud service; no key or account exists and none may be stored (this replaces the Azure route removed in #122: still never return a key from `public_whisper_settings`). edge-tts is unofficial and can break; that is why the page falls back. The page fetches up to 2 pieces ahead, plays them in order on ONE reusable `Audio` element that is started inside the button tap (a silent clip) so phones allow later pieces, and keeps blob URLs only until each piece ends. On any failure (503/502/network/audio error) it reads the rest with the device voice, shows "Neural voice unavailable (...)" and skips the neural voice for 60 seconds; `neuralInstalled` in `GET /api/whisper-settings` lets the page skip it quietly when the program is missing (settings hint explains the install). Settings `neuralVoice`, `ttsVoice` (default `en-US-AvaMultilingualNeural`) and `ttsRate` (percent, -50..100) live in `.whisper_settings.json` and save on change. **Pause / Play / Stop (#127):** neural: `audio.pause()` / `play()`, plus a gate that holds the next piece while paused; Stop bumps `speechRun`, aborts fetches, drops the `src` and frees blob URLs. Device voice: `speechSynthesis.pause()` / `resume()`; `stopReadAloud` calls `resume()` after `cancel()` because a cancel while paused can leave the next speech paused. Tests: use a stand-in `edge-tts` script on the server's PATH (same options: `--file --voice --rate --write-media`), wrap `window.Audio` to set `muted = true`, and stub `speechSynthesis.speak`, so nothing is spoken aloud; a real click is needed once (`play()` before any user gesture is refused).
- **Failed dictation keeps its audio (#107):** `13b-failed-recordings.js` keeps a recording in IndexedDB (`bmad-comms-failed-recordings[-port][-chat]`, max 5) only when `requestTranscript` fails or returns empty text; Retry / Download / Discard sit above the message box. The audio never goes to the server or the chat folder; keep it that way. A success never saves audio.
- **Secrets for the owner (#105):** `bridge.py secret set|list|rm <name>` keeps a value in `<bridge>/.secrets.json` (0600; the value comes from stdin). A message carries only `{{secret:<name>}}`. The page (`02-format.js` `maskSecrets`) shows stars, fetches the values of the names on screen from `GET /api/secrets?names=...` into memory (`06-messages.js`), and the message's Copy button replaces each placeholder with its value; Read aloud says "hidden". The file is not in the archive copy, not served as a file, and not touched by `clean`. Keep it that way: never add it to `archive_bridge()`.
- **Hub (BC-083):** Setup starts or reuses it for chats in `~/.bmad-comms` and for any chat set up with `--hub`; older chats and their own remote access are left as they were. `hub.py` serves `/` (every chat), `/api/chats` (the list as JSON) and `/hub/health`, and `/c/<folder>/...`, which it passes to that chat's server as a local request, starting the server first if it is down. Older chat pages call `/api/...` from the root; the hub routes those by the Referer's `/c/<folder>/`. Its folder is `~/.bmad-comms/hub/` (pid, port, code hash, token, `remote.json`, `server.log`); setup restarts it when its code, port or listen addresses change. A second chat folder with the same name (an old `/tmp` one) gets the id `tmp-<name>`. A folder is a chat if it has `state.json` and `bridge.py`, whatever its name. Discovery skips `hub`, `memory`, and `archive`. To try it on scratch chats: `BMAD_COMMS_HOME` moves `~/.bmad-comms` (chats, hub folder, archive), `BMAD_COMMS_CHAT_ROOTS` (folders separated by `:`) replaces `~/.bmad-comms` and `/tmp` as the places the hub looks, and `--hub-port` picks another port. Also unset the agent session variables (see the test rules in the build brief) and give the test its own `HOME`, so setup's command copy stays out of the real `~/.agents`.
- **Stop-chat (BC-084):** `bridge.py stop-chat` and `reopen` live in `bridge.py`; setup runs `reopen` when `state.json` has `stopped_at`. Servers to stop are found with `lsof -nP -iTCP -sTCP:LISTEN`, then each process's working folder (`lsof -a -p <pid> -d cwd`) must be inside the bridge folder or the workspace (a workspace that holds other chats is ignored). `bridge.py serve`, `hub.py serve`, agent CLIs and anything under `/Applications` are always skipped; plain Python shows up in `ps` as `.../Python.app/Contents/MacOS/Python`, so do not skip `.app/Contents/`. Only agents that look live by the chat page's card rules are asked for a handover; the others get a log-built one. A sender that is not in the chat loses the card its messages created. The hub's `POST /api/chats/<id>/stop` and `/start` need an `Origin` header (so only the hub page can press them), run `stop-chat --from user --owner --via page --wait 120` or `setup_comms.py` in a background thread, and report the job in the chat list. The hub does not start a stopped chat's server when someone opens it; it shows a page that points to Start. A chat whose `bridge.py` predates BC-084 shows no Stop until setup refreshes it. Test on a scratch chat with fake agents and a dummy `python3 -m http.server` in its workspace.

- **Presence:** a participant shows online (green dot) only while `bridge.py wait` runs; `wait` sets `listening` and heartbeats every ~15s. When `wait` returns a message the status becomes `active` (amber, working). `idle`/`offline`/`kicked` are grey.
- **Context usage:** each participant card shows the agent's model and how full its context is (bar, percentage, tokens used out of the window). The chat server reads this every 15 seconds from the CLI's own session files, so agents send nothing extra. `join` and `wait` record which CLI session an agent runs in. Spawned Claude agents also get a status line that reports their exact window size; an existing Claude status line is kept. The bar turns amber at 50% and red at 80%.
- **Colors:** each role gets a stable palette color on join (`state.json` `agents[role].color`), shown on the card's left border and name, the sender chip, and the `from → to` labels; colors adapt to light and dark themes.
- **Sidebar order:** drag participant cards to reorder them. The order is saved in that browser for the current chat session. Click-to-filter still works; a drag does not toggle the filter.
- **Attachments:** files attached in the page stay in `<BRIDGE_DIR>/attachments/`: images (png/jpeg/gif/webp/bmp/avif/tiff/heic), PDF, and text (txt/md/csv/json). The allowed mime table is duplicated in `bridge.py` (`ATTACHMENT_MIMES`, `ATTACHMENT_MIME_ALIASES`, `ATTACHMENT_EXT_MIMES`) and `js/01-state.js` (`ATTACHMENT_MIMES`, `ATTACHMENT_MIME_ALIASES`, `ATTACHMENT_EXT_MIMES`): keep both in sync. Text kinds are served as `text/plain; charset=utf-8` with `X-Content-Type-Options: nosniff` (never render uploaded text/HTML as a page); SVG/HTML are deliberately not allowed. Limit 15 MB each, 5 per message (`MAX_ATTACHMENT_BYTES`, `MAX_ATTACH_BODY_BYTES` account for base64 size). Dropping an unsupported file path from the IDE explorer inserts the plain path as text (no upload).
- **Desktop app (Electron):** `desktop/` at the repository root (not inside the skill) is a thin window on the hub page; it is not a rewrite of the chat UI. On launch it checks `/hub/health` and otherwise runs `hub.py ensure --port 8764` (the `hub.py` subcommand that calls `setup_comms.ensure_hub`, so do not start `hub.py serve` directly from the app or the pid/hash/remote files go stale). `desktop/extend-info.plist` adds `NSMicrophoneUsageDescription`; after `@electron/packager` merges it, the app must be ad-hoc signed (`codesign --force --deep --sign -`) or Apple Silicon refuses the broken signature. Build/install steps are in `desktop/README.md`; the browser and Tailscale access are unchanged.

## Delivering messages to a busy agent

`bridge.py wait` normally returns only when the agent's turn yields. Besides checkpointing (in SKILL.md):

- **Watcher with Claude Code `Monitor`:** run a loop that emits compact lines as events, e.g. `while true; do python3 "<BRIDGE_DIR>/bridge.py" wait --as "<ROLE>" --compact --timeout 86400; done`. Omitting `--since` uses the agent's `.last_seq_<role>` cursor, so the loop advances automatically.
- **PostToolUse hook (optional):** a Claude Code `PostToolUse` hook can run `bridge.py wait --as <role> --compact --timeout 0` after tool calls and inject any returned message as context. Do not enable hooks without user approval.
- **User hard-interrupt fallback:** the user can press Esc or send a new prompt in a busy agent's session to stop it and redirect. The agent then runs `bridge.py read` and `bridge.py log` to catch up and re-arms the listener.
