# bmad-comms — Suggestions & Self-Healing Backlog

This file lives inside the `/bmad-comms` skill. Author it in the repo at `/Users/vadimfattakhov/Coding/BMAD-Comms/skills/bmad-comms/SUGGESTIONS.md`. The installed runtime copy is `~/.agents/skills/bmad-comms/SUGGESTIONS.md`.
It is the self-healing backlog for the command itself: flaws, gaps, confusing behavior, and improvement ideas found by any agent or by the owner while using `/bmad-comms`.

It holds **only open tickets**. A ticket is deleted when it is built. What was built is in `CHANGELOG.md` and git history, so this file stays small. Joining agents do not read it: `setup_comms.py` prints `open_tickets=` with each open ticket's id and title.

**Next ID: BC-077.** Use it for the next ticket, then raise this number by one.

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

- [ ] **BC-075** — Build bmad-comms on top of BMAD: the orchestrator wears persona hats or spawns persona agents
  - **Date:** 2026-12-28
  - **Source:** user (bridge seq 1076, 1078, session 261224-course-subscription)
  - **Area:** SKILL.md | references/ | bridge.py | PROTOCOL.template.md
  - **Problem:** Wearing a BMAD hat is only a name change: the orchestrator does not load the persona's real BMAD skill, there is no rule for when a task needs its own persona agent, and no lifecycle for removing that agent. The skill also restates rules that BMAD already defines.
  - **Suggestion:** The orchestrator has two jobs: orchestrate (agents, dev servers, PRs, spawning) and BMAD hats. For a small task it renames its card to the persona (e.g. `Sofia (product owner)`), loads `bmad-agent-<persona>` and follows it. For a big task (an epic's design, a full PRD) it spawns the persona as its own agent (`architect-12`, kind `architect`), whose first prompt loads its BMAD skill, and kicks it after a handover when the task or epic is done. Code is always Amelia's. Reference BMAD for how work is done; keep our own rules only for the orchestrator, Amelia being her own agent, the tester and the sysadmin.
  - **Evidence / context:** Owner's request on 2026-12-28 (bridge seq 1078).

- [ ] **BC-076** — Persona name on the card, Amelia's role is `dev`, human names for the tester and sysadmin
  - **Date:** 2026-12-28
  - **Source:** user (bridge seq 1078, session 261224-course-subscription)
  - **Area:** bridge.py | comms.html | SKILL.md | PROTOCOL.template.md | TESTER_PROMPT.template.md
  - **Problem:** The orchestrator can only change its card name by rejoining, which announces a join to everyone. Amelia's role is `fixer`, which is not BMAD's term (BMAD calls her the developer, `bmad-agent-dev`). The tester and sysadmin have no human names.
  - **Suggestion:** Add `bridge.py rename <id> --name "..."`, which updates the card and logs a one-line notice that wakes no agent; the card shows the persona name on top and the role underneath. Make `dev` Amelia's role and keep `fixer` and `builder` as aliases so live chats keep working. Default names: `Amelia (developer)`, `Nora (browser tester)`, `Felix (sysadmin)`.
  - **Evidence / context:** Owner's request on 2026-12-28 (bridge seq 1078).
