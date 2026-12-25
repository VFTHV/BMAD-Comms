# BMAD-Comms

Shared, multi-agent conversation bridge for BMAD work: a branch-scoped file bridge (`bridge.py`), a loopback chat UI (`comms.html`), and Claude Code skill/command wiring for `orchestrator`, `fixer`, `tester`, `sys-admin`, and `user` roles.

## Contents

- `SKILL.md` — skill instructions for `/bmad-comms`
- `SUGGESTIONS.md` — self-healing backlog of known flaws and improvements
- `commands/bmad-comms.md` — global slash-command definition
- `references/` — rendered `PROTOCOL.md` and `TESTER_PROMPT.md` templates
- `scripts/` — `bridge.py`, `setup_comms.py`, `sync_commands.py`, `comms.html`

## Install (local layout)

Copy or symlink these files into the standard user-level locations:

- Skill: `~/.agents/skills/bmad-comms/` ← `SKILL.md`, `SUGGESTIONS.md`, `references/`, `scripts/`
- Command: `~/.agents/commands/bmad-comms.md` ← `commands/bmad-comms.md`
- Claude Code command link: `~/.claude/commands/bmad-comms.md` → `~/.agents/commands/bmad-comms.md`

`SKILL.md` and `commands/bmad-comms.md` currently reference `/Users/vfattakhov/.agents/skills/bmad-comms`; adjust those paths if installing under a different home directory.
