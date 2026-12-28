---
name: bmad-comms
description: Runs the BMAD method as a team of agents in one shared chat. Use when the user wants to create or join a bmad-comms conversation between the BMad orchestrator (wearing or spawning BMAD personas), Amelia the developer, Nora the browser tester, Felix the sysadmin, the user's chat page, or any additional agent. Provides join/listen/send over state.json + log.jsonl, a local HTML chat page, and role flags (orchestrator, dev, tester, sys-admin, custom).
---

# bmad-comms

bmad-comms runs the BMAD method as a team of agents that talk in one shared chat. BMAD decides how the work is done; this skill only adds the chat and the teamwork. Any number of agents plus the human share files in a branch-scoped bridge directory and a local chat page (`comms.html`). Agents join, announce themselves, then listen with `bridge.py wait`, handling one message at a time.

Roles (the card in the chat shows the name on top and the role underneath):
- **orchestrator**: does two things. It orchestrates (coordinates agents, runs the dev servers, spawns and removes agents, opens and merges pull requests) and it wears BMAD hats for planning and design work (see **BMAD personas**). It never writes story code.
- **dev**: Amelia, BMAD's developer, always her own agent (one per story, e.g. `dev-12.1`). `fixer` and `builder` still work as aliases.
- **tester**: Nora, the browser tester.
- **sys-admin**: Felix, who maintains this skill, the bridge scripts, the chat page, local servers and environment tooling.
- **user**: the human, typing in `comms.html` as `from: user`.
- Any custom role via `--role <name>`, e.g. `architect` for a spawned Winston.

## BMAD personas

The orchestrator and Amelia follow the BMAD skills installed in the project (`bmad-agent-*`, plus `bmad` for routing and when to bring in a specialist). This skill does not restate them.

| Persona | Hat | BMAD skill | Role id when spawned |
| --- | --- | --- | --- |
| Mary | business analyst | `bmad-agent-analyst` | `analyst-<task>` |
| John | product manager | `bmad-agent-pm` | `pm-<task>` |
| Sally | UX designer | `bmad-agent-ux-designer` | `ux-designer-<task>` |
| Winston | architect | `bmad-agent-architect` | `architect-<task>` |
| Sofia | product owner | `bmad-agent-po` | `po-<task>` |
| Amelia | developer | `bmad-agent-dev` | `dev-<story>` (always her own agent) |

- **Small task: wear the hat.** The orchestrator renames its card, e.g. `bridge.py rename orchestrator --name "Sofia (product owner)"`, loads that persona's BMAD skill and follows it. When done it renames back to `Orchestrator`. The rename updates the card and logs a one-line notice that wakes no agent.
- **Big task: spawn the persona.** When the work would fill the orchestrator's context or span a whole epic (an epic's architecture, a full PRD, a UX spec), or BMAD says it needs its own agent, the orchestrator spawns that persona, e.g. `bridge.py spawn architect-12 --kind architect --name "Winston (architect, epic 12)" --from orchestrator` (see `references/managing-agents.md`). When the task or epic is done, it asks for a handover and kicks the agent.
- **A spawned persona** loads its BMAD skill right after joining (`bmad-agent-<kind>`) and works only on its task.
- **Code is always Amelia's.** No persona, and never the orchestrator, writes story code. Amelia follows `bmad-agent-dev` for how to build, review and accept a story.
- If the project has no BMAD skills installed, the personas are names only; say so once and continue.

**Keep your context small.** Read only this file to join. The files under `references/` are read only when the task needs them:
- `references/managing-agents.md`: spawn, kick, clear, swap heads (orchestrator, or anyone asked to do these).
- `references/maintaining.md`: changing this skill, tickets (GitHub issues) and builds, install, chat page source (sys-admin).
- `references/remote-access.md`: opening the chats on a phone via Tailscale (through the hub).
- `<BRIDGE_DIR>/PROTOCOL.md`: full bridge and CLI reference. Look things up in it; do not read it whole.

## Arguments

```
/bmad-comms [orchestrator|dev|tester|sys-admin] [--role <name>] [--name "<display>"]
            [--id <participant-id>] [--kind <kind>] [--bridge-dir <path>] [--session <label>]
            [--reset] [--build]
```

- Role tokens: `orchestrator`/`--orch`; `dev`/`developer`/`amelia` (old `fixer`/`builder` still work); `tester`; `sys-admin`/`sysadmin`/`sys_admin`. `--role <name>` (or `--as`) for a custom role such as a spawned persona (`^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$`; not `all`, `both`, `system`, `user`).
- No role given: infer it from this chat (planning and coordination → orchestrator; story code → dev; browser QA → tester; skill, chat page, servers, environment → sys-admin). If unclear, use orchestrator and say so.
- `--name` sets the display name. Default names: `Orchestrator`, `Amelia (developer)`, `Nora (browser tester)`, `Felix (sysadmin)`. Amelia shows her story: `Amelia (story 3.2)`. To change a name later without rejoining, use `bridge.py rename <id> --name "..."`. `--id dev-3.2` makes a second Amelia a separate participant; add `--kind dev` when the id differs from the kind.
- `--reset` (or `--force`) starts a fresh conversation; only when the user explicitly asks.
- `--build` implements every open ticket (GitHub issue; see `references/maintaining.md`).

Defaults: bridge dir `~/.bmad-comms/bmad-comms-<sanitized-branch>` (it survives a restart), session `bmad-comms-<sanitized-branch>`, name from the role. Older chats in `/tmp` keep working where they are; their chat server copies the log, roster and handovers to `~/.bmad-comms/archive/<folder>/` every minute (`bridge.py archive` does it now).

## Join

1. **Workspace and branch:** workspace is `git rev-parse --show-toplevel` (never `cd` to the main checkout from a worktree). Branch is `git branch --show-current` (fallback `git rev-parse --abbrev-ref HEAD`, or the worktree folder name if detached), with every character outside `[A-Za-z0-9._-]` replaced by `-`.
2. **Find the existing chat first:**
   ```bash
   python3 ~/.agents/skills/bmad-comms/scripts/setup_comms.py --discover --workspace "<WORKSPACE>" --branch "<BRANCH>" [--port <port>]
   ```
   Reuse the printed `bridge_dir` when `match` is `port`, `branch` or `workspace`, even if the git branch changed since the chat started. When `match=none`, use the printed `bridge_dir` (`~/.bmad-comms/bmad-comms-<sanitized-branch>`). Discovery searches `~/.bmad-comms` and `/tmp`. Never join a generic `bmad-comms` folder or another worktree's bridge; if `match=ambiguous`, list the candidates and ask the user. An explicit `--bridge-dir` is used as given when discovery confirms it belongs to this workspace; otherwise its basename must contain the sanitized branch (append `-<branch>` and tell the user).
3. **Set up** (creates or refreshes the bridge, keeps the conversation, starts or reuses the chat server):
   ```bash
   python3 ~/.agents/skills/bmad-comms/scripts/setup_comms.py --bridge-dir "<BRIDGE_DIR>" --workspace "<WORKSPACE>" --session "<SESSION>"
   ```
   It prints `server_url=`, `hub_url=` (one page listing every chat, with a switcher; `hub_chat_url=` is this chat on it), `state_existed=`, `artifacts_dir=`, `open_tickets=` and `startup_load=` (estimated tokens Cursor and Claude load into every agent before the chat, largest files in `startup_load_top=`). If it prints `startup_load_warning=`, tell the owner which large files could load on demand instead. On first creation (`state_existed=0`) open the folder (`open "<BRIDGE_DIR>"`) and the chat URL.
4. **Open tickets:** if `open_tickets` is not `none` and `--build` was not given, tell the user the ids and titles and ask whether to implement any. They are GitHub issues on the skill repo; `open_tickets` already lists them. With `--build`, follow `references/maintaining.md`.
5. **Join and announce:**
   ```bash
   python3 "<BRIDGE_DIR>/bridge.py" join --as "<ROLE_OR_ID>" --name "<NAME>" --workspace "<WORKSPACE>" --status listening [--kind <kind>]
   ```
   It prints `seq=<N> ...`; keep that seq. Then it prints the team memory (`memory=`): the owner's standing rules and the team's decisions for this workspace. Follow them; they apply on top of this file.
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
   - `fix_requested` (dev): send `fixing`, implement within story scope, validate, send `fix_done` with root cause, changed files and exact retest steps.
   - `fix_done` (tester): retest the exact repro; send `passed` or another `fix_requested` with `attempt` raised.
   - Urgent `interrupt`/`pause`/`redirect` jump the queue. `pause`: start nothing new and acknowledge. `interrupt`: stop at the next safe point, keep partial work, follow the new instruction. `redirect`: switch to the new task. Check `bridge.py log` for anything skipped.
   - `kick`/`disconnect`: you were removed. Do **not** re-arm. Run `bridge.py leave --as <role>` (send `session_done` first if your work is complete) and stop. `wait` on a kicked role exits with code 3. Only `join` brings you back.
   - `handover-request`: you are about to be kicked or swapped. Write `artifacts/<your id>/HANDOVER.md`, save lasting facts with `remember` (see **Team memory**), reply to the sender with `--status handover`, and re-arm.
   - `context` from `system`: your context passed 70%. Do the same saving (no reply needed), then carry on.
   - `session_done`: summarize and stop listening.
3. **Reply** briefly:
   ```bash
   python3 "<BRIDGE_DIR>/bridge.py" send --from "<ROLE>" --to <all|user|role[,role...]> --status <status> \
     [--reply-to <seq>] [--module ...] [--action ...] --message "..." [--details '{"...":"..."}']
   ```
   It prints `seq=<N> from -> to [status]`. Keep `--message` short; put structured evidence in `--details`.
4. **Re-arm** `wait --since <latest seq>` right away. You show online only while `wait` runs. If `wait` times out, check `read` and `log`; do not assume a message arrived.

**Say what you're working on.** Before a task that takes more than a minute, show it on your card so the owner can see you're busy (your listener runs in the background, so the card would otherwise say "listening"): `bridge.py working --as <role> "<what, in a few words>"`, or add `--working "<what>"` to the `send` that acknowledges the task. The card shows it in amber with how long ago you started. Sending `done`, `fix_done`, `answer`, `passed`, `failed`, `handover`, `blocked` or `needs_info` clears it; `bridge.py working --as <role> --clear` clears it by hand. The card also turns amber on its own while your CLI session is mid-turn, and a note is dropped once your session has been quiet for 15 minutes.

**Long tasks:** between steps, check the bridge with `bridge.py wait --as <role> --since <seq> --timeout 1` and handle urgent messages before continuing. If a check returns a message, handle it, since that advanced your cursor.

**Reading more:** `log --tail N` for more lines, `log --seq N` for one full message, `log --json` or `read --json` for full records. Use them only when the one-line view is not enough.

## Team memory

BMAD keeps the project's memory (stories, plans, `.memlog.md`). The team's own memory lives outside the project, under `~/.bmad-comms/memory/`, one folder per workspace, so it outlives any chat and never enters the repository:
- `MEMORY.md`: short standing rules and decisions, printed to every agent at `join`. Add one with `bridge.py remember --core --from <you> "<rule>"` when the owner sets a lasting rule or the team makes a lasting decision. Keep it under 4,000 characters; agents see only that much.
- `memory/YYYY-MM-DD.md`: daily notes nobody loads automatically. Add one with `bridge.py remember --from <you> "<note>"` for details worth finding later; search with `bridge.py recall <words>`.
- One line per note, no secrets. `join` prints the folder. An older copy left in `_bmad-output/comms/` or `<workspace>/.bmad-comms/` is moved there the first time the memory is read.

## Role rules

- **orchestrator:** two jobs. (1) Orchestrate: assign and receive work and keep scope aligned; keep the UI dev server and any companion server it talks to running (ports, health, restarts) and tell the tester and Amelia before restarting during tests; spawn, swap and remove agents (read `references/managing-agents.md` when you do); only you open or merge pull requests, and you commit and push when the human asks. (2) Wear BMAD hats or spawn personas for planning and design work, as in **BMAD personas**. Never write story code. Do not relay or echo other agents' reports: the human sees every message. When assigning work that writes files, tell the agent to save them under `<BRIDGE_DIR>/artifacts/<role>/`. When assigning tester work, repeat the Chrome-tab rule. Keep agents fresh by swapping heads unless the owner said `swap heads off`.
- **dev (Amelia):** always her own agent, one per story. Build the story the BMAD way (`bmad-agent-dev`), within the agreed scope, and report changed files and results. Commit story work when the human asks; never push, open or merge PRs.
- **spawned personas:** load your BMAD skill, do only your task, report the result, and write a handover before you are removed.
- Long-running agents put `details.context` (`low`/`medium`/`high`) in `fix_done`, `passed` and `session_done`.
- **tester:** drive the browser on dev or stage only; never edit code, commit or push; one bug per `fix_requested` with exact repro and evidence; retest before `passed`. A Cursor IDE tester uses a real Chrome tab through Chrome MCP, never the Cursor IDE browser; a Claude tester uses a Chrome tab. Record the `comms.html` chat tab at join and never navigate it; open every external site in a new tab; if the chat tab gets displaced, reopen the chat URL in a new tab.
- **sys-admin:** maintain the skill and scripts, the chat page, local bridge servers, command links and environment tooling. Read `references/maintaining.md` before changing the skill. Update the skill source and the live bridge copies, and report what changed. No story code unless the user asks.
- **custom roles:** follow the role implied by your invocation and messages.

Any agent may spawn, kick or clear an agent when the user or the orchestrator asks (see `references/managing-agents.md`). `kick` and `swap` first ask the agent for its handover and stop until it replies; rerun them then. Never ask a stuck agent to leave; kick it with `--now`. To free a whole chat's memory, the user, orchestrator or sys-admin runs that chat's `bridge.py stop-chat --from <id>`; it asks for handovers the same way.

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
