# bmad-comms — Suggestions & Self-Healing Backlog

This file lives inside the `/bmad-comms` skill. Author it in the repo at `/Users/vadimfattakhov/Coding/BMAD-Comms/skills/bmad-comms/SUGGESTIONS.md`. The installed runtime copy is `~/.agents/skills/bmad-comms/SUGGESTIONS.md`.
It is the self-healing backlog for the command itself: flaws, gaps, confusing behavior, and improvement ideas found by any agent or by the owner while using `/bmad-comms`.

It holds **only open tickets**. A ticket is deleted when it is built. What was built is in `CHANGELOG.md` and git history, so this file stays small. Joining agents do not read it: `setup_comms.py` prints `open_tickets=` with each open ticket's id and title.

**Next ID: BC-082.** Use it for the next ticket, then raise this number by one.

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

- [ ] **BC-077** — Team memory file loaded when an agent joins
  - **Date:** 2026-12-28
  - **Source:** user, after comparing with OpenClaw (bridge seq 1088–1093, session 261224-course-subscription)
  - **Area:** bridge.py | setup_comms.py | SKILL.md | PROTOCOL.template.md
  - **Problem:** BMAD keeps the project's memory (stories, plans, `.memlog.md`), but the team's own memory — the owner's standing rules, decisions and lessons — lives only in the chat log and handovers, so every handover repeats it and a new chat starts without it.
  - **Suggestion:** Keep a short, curated `MEMORY.md` in the workspace (`_bmad-output/comms/` when BMAD output exists, else `.bmad-comms/`). `join` prints it, capped at a few KB. `bridge.py remember --core "<fact>"` adds a line.
  - **Evidence / context:** OpenClaw's MEMORY.md tier (curated core loaded at session start, kept small).

- [ ] **BC-078** — Daily notes searched on demand (`remember` / `recall`)
  - **Date:** 2026-12-28
  - **Source:** user (bridge seq 1088–1093)
  - **Area:** bridge.py | SKILL.md | PROTOCOL.template.md
  - **Problem:** Details worth keeping either bloat handovers or are lost; nothing is searchable later without reading the whole log.
  - **Suggestion:** `bridge.py remember "<note>"` appends a timestamped line to `memory/YYYY-MM-DD.md` next to MEMORY.md. Nothing loads it automatically; `bridge.py recall <word>` searches MEMORY.md and the daily notes.
  - **Evidence / context:** OpenClaw's episodic tier (daily notes found by search, not injected).

- [ ] **BC-079** — Save before forgetting: handover before kick/swap, nudge at 70% context
  - **Date:** 2026-12-28
  - **Source:** user (bridge seq 1088–1093)
  - **Area:** bridge.py | SKILL.md | references/managing-agents.md
  - **Problem:** `kick` and `swap` remove an agent at once; when it left no handover the bridge builds one from the log, which misses what the agent knew. Nothing warns an agent before its context fills up.
  - **Suggestion:** `kick` and `swap` first ask the agent for a handover (status `handover`) and only act when it has one, unless `--now`. The chat server sends an agent one reminder when its context passes 70%: save lasting facts with `remember` and refresh its handover.
  - **Evidence / context:** OpenClaw's automatic memory flush before compaction.

- [ ] **BC-080** — Setup reports what every agent loads at start
  - **Date:** 2026-12-28
  - **Source:** user (bridge seq 1088–1093); found in seq 1065–1068 that WarriorWL's nested AGENTS.md guides cost about 33K tokens per agent
  - **Area:** setup_comms.py
  - **Problem:** Large always-loaded files (nested AGENTS.md, always-apply rules, CLAUDE.md imports) cost every agent context, and nobody sees it until an agent reports a full context.
  - **Suggestion:** Setup prints the estimated tokens of the always-loaded files in the workspace, the largest ones first, and warns above a budget.
  - **Evidence / context:** OpenClaw's bootstrap size caps and `/context list`.

- [ ] **BC-081** — Chats survive a restart: permanent bridge folder, archive for /tmp chats
  - **Date:** 2026-12-28
  - **Source:** user (bridge seq 1088–1093)
  - **Area:** setup_comms.py | bridge.py | SKILL.md | references/remote-access.md
  - **Problem:** Bridges live in `/tmp`, which macOS empties on restart, so the chat history and every handover are lost.
  - **Suggestion:** New chats default to `~/.bmad-comms/bmad-comms-<branch>/`. Discovery searches both `/tmp` and `~/.bmad-comms`, so existing `/tmp` chats keep working where they are. For a chat still in `/tmp`, the chat server copies `log.jsonl` and the handovers to `~/.bmad-comms/archive/<session>/` every minute; `bridge.py archive` does it on demand.
  - **Evidence / context:** Owner asked to keep this chat in `/tmp` and only archive its history (seq 1093).
