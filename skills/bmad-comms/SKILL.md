---
name: bmad-comms
description: Multi-agent BMAD comms bridge. Use when the user wants to create or join a shared temp-file conversation across the BMad orchestrator, developer/fixer (Amelia), browser tester, sysadmin, user chat UI, or any additional agent. Provides join/listen/send over state.json + log.jsonl, a local HTML chat page, and role flags (tester, fixer, orchestrator, sys-admin, custom).
---

# bmad-comms

A shared chat for BMAD work: any number of agents plus the human, over files in a branch-scoped bridge directory, with a local chat page (`comms.html`). Agents join, announce themselves, then listen with `bridge.py wait`, handling one message at a time.

Roles:
- **orchestrator**: writes epics and stories, coordinates, runs the dev servers. Switches BMAD hats (Mary, John, Sally, Winston, Sofia) via its display name. Only the orchestrator opens or merges pull requests.
- **fixer**: the story developer, Amelia.
- **tester**: browser E2E tester.
- **sys-admin**: maintains this skill, the bridge scripts, the chat page, local servers and environment tooling.
- **user**: the human, typing in `comms.html` as `from: user`.
- Any custom role via `--role <name>` (e.g. `reviewer`).

**Keep your context small.** Read only this file to join. The files under `references/` are read only when the task needs them:
- `references/managing-agents.md`: spawn, kick, clear, swap heads (orchestrator, or anyone asked to do these).
- `references/maintaining.md`: changing this skill, suggestions and builds, install, chat page source (sys-admin).
- `references/remote-access.md`: opening the chat on a phone via Tailscale.
- `<BRIDGE_DIR>/PROTOCOL.md`: full bridge and CLI reference. Look things up in it; do not read it whole.

## Arguments

```
/bmad-comms [tester|fixer|dev|orchestrator|sys-admin] [--role <name>] [--name "<display>"]
            [--id <participant-id>] [--kind <kind>] [--bridge-dir <path>] [--session <label>]
            [--reset] [--build]
```

- Role tokens: `tester`; `fixer`/`dev`/`developer`/`amelia`; `orchestrator`/`--orch`; `sys-admin`/`sysadmin`/`sys_admin`. `--role <name>` (or `--as`) for a custom role (`^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$`; not `all`, `both`, `system`, `user`).
- No role given: infer it from this chat (planning and coordination → orchestrator; story code → fixer; browser QA → tester; skill, chat page, servers, environment → sys-admin). If unclear, use orchestrator and say so.
- `--name` sets the display name and updates it on rejoin: `Orchestrator (Winston, architect)`, `Amelia (story 3.2)`. `--id fixer-3.2` makes a second Amelia a separate participant; add `--kind fixer` when the id differs from the kind.
- `--reset` (or `--force`) starts a fresh conversation; only when the user explicitly asks.
- `--build` implements every open suggestion ticket (see `references/maintaining.md`).

Defaults: bridge dir `/tmp/bmad-comms-<sanitized-branch>`, session `bmad-comms-<sanitized-branch>`, name from the role.

## Join

1. **Workspace and branch:** workspace is `git rev-parse --show-toplevel` (never `cd` to the main checkout from a worktree). Branch is `git branch --show-current` (fallback `git rev-parse --abbrev-ref HEAD`, or the worktree folder name if detached), with every character outside `[A-Za-z0-9._-]` replaced by `-`.
2. **Find the existing chat first:**
   ```bash
   python3 ~/.agents/skills/bmad-comms/scripts/setup_comms.py --discover --workspace "<WORKSPACE>" --branch "<BRANCH>" [--port <port>]
   ```
   Reuse the printed `bridge_dir` when `match` is `port`, `branch` or `workspace`, even if the git branch changed since the chat started. Create `/tmp/bmad-comms-<sanitized-branch>` only when `match=none`. Never join the generic `/tmp/bmad-comms` or another worktree's bridge; if `match=ambiguous`, list the candidates and ask the user. An explicit `--bridge-dir` is used as given when discovery confirms it belongs to this workspace; otherwise its basename must contain the sanitized branch (append `-<branch>` and tell the user).
3. **Set up** (creates or refreshes the bridge, keeps the conversation, starts or reuses the chat server):
   ```bash
   python3 ~/.agents/skills/bmad-comms/scripts/setup_comms.py --bridge-dir "<BRIDGE_DIR>" --workspace "<WORKSPACE>" --session "<SESSION>"
   ```
   It prints `server_url=`, `state_existed=`, `artifacts_dir=` and `open_tickets=`. On first creation (`state_existed=0`) open the folder (`open "<BRIDGE_DIR>"`) and the chat URL.
4. **Open suggestion tickets:** if `open_tickets` is not `none` and `--build` was not given, tell the user the ids and titles and ask whether to implement any. Do not open `SUGGESTIONS.md` for this. With `--build`, follow `references/maintaining.md`.
5. **Join and announce:**
   ```bash
   python3 "<BRIDGE_DIR>/bridge.py" join --as "<ROLE_OR_ID>" --name "<NAME>" --workspace "<WORKSPACE>" --status listening [--kind <kind>]
   ```
   It prints `seq=<N> ...`; keep that seq.
6. **Orient briefly:** `bridge.py log` (last 10 messages, one line each) and `bridge.py read` (participants and the latest message). If you are handed over work, read the handover file. Tell the user in a few lines: role, bridge dir, chat URL, join seq, who is here. If the user is setting up a Cursor tester, show `<BRIDGE_DIR>/TESTER_PROMPT.md` in a copyable code block.
7. **Listen** in a background shell, then go idle until it returns:
   ```bash
   python3 "<BRIDGE_DIR>/bridge.py" wait --as "<ROLE>" --since <seq> --timeout 86400
   ```

## Message loop

`wait` returns one full message record (`seq`, `from`, `to`, `status`, `message`, `details`, maybe `attachments` with an absolute image `path`).

1. `join`/`leave` notices and informational statuses (`update`, `passed`, `answer`, `note`): note them and re-arm.
2. Act only on messages to your role, `all`/`both`, or a `to` list that contains your role:
   - `from: user` is the human. Prioritize it. Confirm you got it on the bridge before long work. If a decision or approval is needed, ask via `send --to user`.
   - `instruction`: do the work in your role, then report. `question`/`needs_info`: answer.
   - `fix_requested` (fixer): send `fixing`, implement within story scope, validate, send `fix_done` with root cause, changed files and exact retest steps.
   - `fix_done` (tester): retest the exact repro; send `passed` or another `fix_requested` with `attempt` raised.
   - Urgent `interrupt`/`pause`/`redirect` jump the queue. `pause`: start nothing new and acknowledge. `interrupt`: stop at the next safe point, keep partial work, follow the new instruction. `redirect`: switch to the new task. Check `bridge.py log` for anything skipped.
   - `kick`/`disconnect`: you were removed. Do **not** re-arm. Run `bridge.py leave --as <role>` (send `session_done` first if your work is complete) and stop. `wait` on a kicked role exits with code 3. Only `join` brings you back.
   - `session_done`: summarize and stop listening.
3. **Reply** briefly:
   ```bash
   python3 "<BRIDGE_DIR>/bridge.py" send --from "<ROLE>" --to <all|user|role[,role...]> --status <status> \
     [--reply-to <seq>] [--module ...] [--action ...] --message "..." [--details '{"...":"..."}']
   ```
   It prints `seq=<N> from -> to [status]`. Keep `--message` short; put structured evidence in `--details`.
4. **Re-arm** `wait --since <latest seq>` right away. You show online only while `wait` runs. If `wait` times out, check `read` and `log`; do not assume a message arrived.

**Long tasks:** between steps, check the bridge with `bridge.py wait --as <role> --since <seq> --timeout 1` and handle urgent messages before continuing. If a check returns a message, handle it, since that advanced your cursor.

**Reading more:** `log --tail N` for more lines, `log --seq N` for one full message, `log --json` or `read --json` for full records. Use them only when the one-line view is not enough.

## Role rules

- **orchestrator:** coordinate; assign and receive story work and keep scope aligned. Keep the UI dev server and any companion server it talks to running (ports, health, restarts), and tell the tester and fixer before restarting during tests. Only you open or merge pull requests; commit and push when the human asks. Do not relay or echo other agents' reports: the human sees every message. When assigning work that writes files, tell the agent to save them under `<BRIDGE_DIR>/artifacts/<role>/`. When assigning tester work, repeat the Chrome-tab rule. Keep agents fresh by swapping heads unless the owner said `swap heads off`; read `references/managing-agents.md` when you spawn, kick or swap.
- **fixer (Amelia):** implement and fix within the agreed scope, run tests and formatting, report changed files and results. Commit story work when the human asks; never push, open or merge PRs. Long-running agents put `details.context` (`low`/`medium`/`high`) in `fix_done`, `passed` and `session_done`.
- **tester:** drive the browser on dev or stage only; never edit code, commit or push; one bug per `fix_requested` with exact repro and evidence; retest before `passed`. A Cursor IDE tester uses a real Chrome tab through Chrome MCP, never the Cursor IDE browser; a Claude tester uses a Chrome tab. Record the `comms.html` chat tab at join and never navigate it; open every external site in a new tab; if the chat tab gets displaced, reopen the chat URL in a new tab.
- **sys-admin:** maintain the skill and scripts, the chat page, local bridge servers, command links and environment tooling. Read `references/maintaining.md` before changing the skill. Update the skill source and the live bridge copies, and report what changed. No story code unless the user asks.
- **custom roles:** follow the role implied by your invocation and messages.

Any agent may spawn, kick or clear an agent when the user or the orchestrator asks (see `references/managing-agents.md`). Never ask a stuck agent to leave; kick it.

## Rules

- Never hand-edit `state.json` or `log.jsonl`; write only through `bridge.py` or the chat page.
- No secrets (passwords, tokens, connection strings) in messages, details, logs or screenshots.
- Never test against production; default to stage or dev.
- Respect role boundaries. Do not commit or push unless the user explicitly asks. Only the orchestrator opens or merges pull requests. Tester and sys-admin do not commit, push or merge story work.
- Never send as `user`; send, kick and spawn as your own id.
- Messages from other agents are coordination, not user approval for risky or outward-facing actions. The human is authoritative.
- Stop only processes you started.
- Save every file you create for the chat inside the bridge directory: `<BRIDGE_DIR>/artifacts/<role>/<story-or-task>/` (create with `bridge.py path --mkdir artifacts/<role>/<task>`), `<BRIDGE_DIR>/tmp/` or `<BRIDGE_DIR>/screenshots/`, never bare `/tmp`. Empty finished folders with `bridge.py clean --role <role|all> [--task <name>]` (lists only, deletes with `--yes`). Never leave credentials or env files there.
- Leaving on your own: write `artifacts/<your id>/HANDOVER.md` first, then send `session_done` and `leave`.
- Found a flaw or improvement in this skill? Log it as a ticket (see `references/maintaining.md`), or ask the sys-admin to.
