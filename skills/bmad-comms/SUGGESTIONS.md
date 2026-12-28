# bmad-comms — Suggestions & Self-Healing Backlog

This file lives inside the `/bmad-comms` skill. Author it in the repo at `/Users/vadimfattakhov/Coding/BMAD-Comms/skills/bmad-comms/SUGGESTIONS.md`. The installed runtime copy is `~/.agents/skills/bmad-comms/SUGGESTIONS.md`.
It is the self-healing backlog for the command itself: flaws, gaps, confusing behavior, and improvement ideas found by any agent or by the owner while using `/bmad-comms`.

It holds **only open tickets**. A ticket is deleted when it is built. What was built is in `CHANGELOG.md` and git history, so this file stays small. Joining agents do not read it: `setup_comms.py` prints `open_tickets=` with each open ticket's id and title.

**Next ID: BC-083.** Use it for the next ticket, then raise this number by one.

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

- [ ] **BC-082** — Card says "listening" while the agent is busy, when its `wait` runs in the background
  - **Date:** 2026-12-28
  - **Source:** orchestrator, after the owner asked whether the new landing-page agent was really working (bridge seq 1137–1139), plus the owner's request at seq 1141 (session 261224-course-subscription)
  - **Area:** bridge.py | comms.html
  - **Problem:** Presence comes only from the bridge: an agent is "listening" while a `bridge.py wait` runs and "active" otherwise. An agent that keeps its `wait` running in the background while it works (Claude Code `run_in_background`, or a Cursor background shell) therefore shows a green "listening, seen now" card for its whole turn. The owner can't tell a busy agent from an idle one, and has to ask the orchestrator to look at the terminal.
  - **Suggestion:** Two parts. (1) The owner's request (bridge seq 1141): an agent says what it's doing before it starts, and the card shows it. Add `bridge.py working --as <id> "<what>"` (or treat a sent `fixing`/`update` with `--working`) to set the card to amber "working: <what>", and have the `wait` heartbeat keep that status instead of resetting it to "listening" (today the heartbeat in `cmd_wait` calls `touch_agent_locked(status="listening")` every interval, so any self-reported state is lost within seconds). The agent clears it by sending `done`/`fix_done`/`answer`/`passed`/`failed`, or with `bridge.py working --as <id> --clear`; the card then returns to "listening". Make this a protocol rule in SKILL.md and PROTOCOL: say "working: …" before a task longer than a minute, clear it when done. (2) A safety net for agents that forget: also show "working" (amber) when the agent's CLI session shows an active turn, even if a `wait` is running. The server already maps each participant to its CLI session (`.agent_sessions.json`) and reads that session for the context bar, so it can also check the turn state there: for Claude, whether the session transcript's last entry is from an unfinished assistant turn or the file changed in the last ~30 s; for Cursor, the same freshness check on the chat store. As a fallback when no session is known, show "working" when the agent's last bridge message (or last tool activity the bridge can see) is newer than the start of its current `wait`. Keep "listening" for an idle agent with a `wait` running, and document the three states in SKILL.md and the sidebar help text.
  - **Evidence / context:** dev-landing at 16:55 on 2026-12-28 was 4+ minutes into one turn (12% context used, converting screenshots and choosing fonts) while its card said "listening, seen now". The orchestrator confirmed the work only by reading her iTerm tab (bridge seq 1138).
