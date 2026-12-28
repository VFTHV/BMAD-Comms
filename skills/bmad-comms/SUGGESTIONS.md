# bmad-comms — Suggestions & Self-Healing Backlog

This file lives inside the `/bmad-comms` skill. Author it in the repo at `/Users/vadimfattakhov/Coding/BMAD-Comms/skills/bmad-comms/SUGGESTIONS.md`. The installed runtime copy is `~/.agents/skills/bmad-comms/SUGGESTIONS.md`.
It is the self-healing backlog for the command itself: flaws, gaps, confusing behavior, and improvement ideas found by any agent or by the owner while using `/bmad-comms`.

It holds **only open tickets**. A ticket is deleted when it is built. What was built is in `CHANGELOG.md` and git history, so this file stays small. Joining agents do not read it: `setup_comms.py` prints `open_tickets=` with each open ticket's id and title.

**Next ID: BC-085.** Use it for the next ticket, then raise this number by one.

## How to add a suggestion

Add a ticket under **Open tickets** with the next ID:

```markdown
- [ ] **BC-NNN** — <short title>
  - **Date:** YYYY-MM-DD
  - **Source:** <role or chat, e.g. fixer / tester / orchestrator / user> (optional: agent name, branch)
  - **Area:** SKILL.md | setup_comms.py | bridge.py | comms.html | PROTOCOL.template.md | TESTER_PROMPT.template.md | other
  - **Problem:** <what was wrong, confusing, or missing>
  - **Suggestion:** <concrete change or fix>
  - **Evidence / context:** <optional: bridge seq, command, log snippet, branch>
```

## How to resolve a suggestion

When a ticket is built, add its entry to `CHANGELOG.md` and delete the ticket from this file.

## Git workflow

Author this file in `/Users/vadimfattakhov/Coding/BMAD-Comms`. Log suggestions on `main`. Build suggestion work on a branch.

**Log a suggestion**
1. Stay on `main` and add the ticket here.
2. Commit and push `main`. Suggestion logs go directly to `main`.

**Build a suggestion**
1. Update local `main`.
2. Branch from `main` as `YYMMDD-short-name`.
3. Implement the ticket, add a `CHANGELOG.md` entry, and delete the ticket here.
4. Commit and push the branch.
5. Merge the branch into `main` and push `main`.
6. Refresh the install with `npx skills update bmad-comms -g`.

## Open tickets

- [ ] **BC-023** — Incomplete owner note: "if the agent has not been ."
  - **Date:** 2026-12-25
  - **Source:** user (bridge seq 146, branch 261225-coupons / bridge session 261224-course-subscription)
  - **Area:** other
  - **Problem:** After the `--build` request, the owner started another suggestion and the message cut off: "Then another thing is if the agent has not been ." The rest of that request is missing, so the intended change is unknown.
  - **Suggestion:** Ask the owner to finish that sentence, then rewrite this ticket with the real problem and fix. Do not implement a guess.
  - **Evidence / context:** User message on 2026-12-25 (bridge seq 146) contains the truncated line "Then another thing is if the agent has not been ." Logged only; waiting for the rest of the request.

- [ ] **BC-070** — Let `spawn` and `swap` choose the new agent's model (and Claude's effort)
  - **Date:** 2026-12-28
  - **Source:** orchestrator handover for sys-admin, after the owner's request (bridge seq 1056, session 261224-course-subscription)
  - **Area:** bridge.py | SKILL.md | PROTOCOL.template.md
  - **Problem:** `bridge.py spawn` (and `swap`, which calls it) starts `agent` or `claude` with no model option. A Cursor agent therefore runs on the default (Auto), and a Claude agent on its default model and effort. The owner asked to replace SysAdmin with a Cursor agent on a larger-context model, so the orchestrator had to start it by hand with `agent --model`, outside `spawn`, which loses the automatic join prompt and tab bookkeeping that `spawn` gives.
  - **Suggestion:** Add `--model <name>` to `spawn` and `swap`, passed as `agent --model <name>` for `--cli cursor` and `claude --model <name>` for `--cli claude`. For Claude, also add `--effort <level>` if the installed `claude` CLI supports it, and refuse it for Cursor with a clear error (the way `--permission-mode` is refused today). Refuse an unknown model early when the CLI can list models (`agent --list-models` or similar); otherwise pass it through and let the CLI report the error in the new tab. Document the options in SKILL.md (Swap heads) and PROTOCOL, and mention them in `--dry-run` output.
  - **Evidence / context:** `build_spawn_plan` in `scripts/bridge.py` builds `parts = [binary, "-n", name, "--settings", ...]` for Claude and `parts = [binary]` for Cursor, with no model flag. This SysAdmin was started by hand with `agent --model` on 2026-12-28.

- [ ] **BC-083** — One page for every chat: a hub with a chat switcher and one Tailscale link
  - **Date:** 2026-12-28
  - **Source:** user (bridge seq 1163, 1166, session 261224-course-subscription); for future chats, not this `/tmp` one
  - **Area:** new `scripts/hub.py` | setup_comms.py | comms.html (`scripts/comms/`) | SKILL.md | references/remote-access.md | README.md
  - **Problem:** Every chat has its own server on its own port (8765–8795) and, with remote access on, its own token and Tailscale link. With several chats the owner keeps several links and tabs, and on the phone can't see which chats are live or jump between them.
  - **Suggestion:** Add a hub: one small server on a fixed port (8764, `--port` to change) that `setup_comms.py` starts once (reused like chat servers, pid and port in `~/.bmad-comms/hub/`). (1) `GET /` lists every chat found the way discovery does (`~/.bmad-comms/*` and `/tmp/bmad-comms-*`, skipping `archive/`): title, branch, workspace, last message time, live agents (green/amber/grey counts from `state.json`), and whether its server is up. (2) `/c/<folder>/...` reverse-proxies to that chat's own server on its `.server_port` (GET and POST, including attachments and transcription), starting it with that chat's `bridge.py serve` if it is down. The chat page must then work under a path prefix: make `API_BASE` relative to the page (e.g. `new URL("api/", location.href)` when served over http, keep the file:// fallback) and check every `fetch`, image and attachment URL. (3) The chat page gets a chat switcher (header menu on desktop, in the drawer on phone) fed by the hub's `/api/chats`, shown only when the page is served through the hub. (4) Remote access: `--remote tailscale` puts only the hub on the Tailscale address with one token in `~/.bmad-comms/hub/.access_token` (0600); chat servers stay on 127.0.0.1. Setup prints `hub_url=` and, when remote is on, `hub_remote_url=` (never post the token link in chat). Keep each chat's own URL working as today. Phase 2, optional: serve every chat from the hub process itself instead of proxying; that needs `bridge.py` to stop relying on its module-level `BASE_DIR`, so do it only if proxying proves too slow.
  - **Evidence / context:** Owner uses the chat from the phone over Tailscale and asked for "one single page" to "switch between chats" (seq 1163). Today `API_BASE` is `""` over http (`scripts/comms/js/00-dom.js`), so every call is `/api/...` from the root, which breaks under a `/c/<folder>/` prefix until it is made relative.

- [ ] **BC-084** — Stop a chat and free its memory, from that chat, another chat, or the hub
  - **Date:** 2026-12-28
  - **Source:** user (bridge seq 1163, 1166, session 261224-course-subscription)
  - **Area:** bridge.py | hub.py (BC-083) | comms.html | SKILL.md | references/managing-agents.md
  - **Problem:** An idle chat still holds memory: its chat server is small (about 35 MB), but each Claude or Cursor agent is about 150–300 MB and the dev servers they started add more (a Next.js dev server was 357 MB). There is no one step to take a chat offline; the owner has to kick agents one by one and find their servers by hand.
  - **Suggestion:** Add `bridge.py stop-chat --from <id> [--now] [--keep-servers]`, run with the target chat's own `bridge.py` (so an agent in chat A stops chat B with `python3 <B>/bridge.py stop-chat --from <its id>`; only the user, the orchestrator or sys-admin may use it). Steps: (1) send every live agent a `handover-request` that also says "stop any server you started", and wait for handovers like `kick` does (`--now` skips the wait and writes log-built handovers); (2) kick every agent, which closes their iTerm tabs; (3) list processes still listening on a TCP port whose working folder is inside the chat's workspace or bridge folder, and stop them unless `--keep-servers` (print what was stopped); (4) post one `system` message "Chat stopped by <id>" and mark `state.json` `stopped_at`/`stopped_by`; (5) stop the chat's own server (its `.server_pid`, as setup does). History, artifacts, handovers and team memory stay; rerunning `setup_comms.py` for that folder reopens the chat. The hub page (BC-083) shows a Stop button per live chat that calls this, with a confirm step and owner-only access, and a Start button for a stopped chat. Print the memory freed (sum of RSS of the stopped processes).
  - **Evidence / context:** Measured on 2026-12-28: chat server 35 MB, four agents about 830 MB together, WarriorWL `next dev` on port 3000 357 MB, landing preview on 4317 31 MB still running after its work was done. Handover and kick logic already exists (`handover_gate`, `cmd_kick`, `close_agent_tabs`).
