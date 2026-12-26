# BMAD-Comms

Shared, multi-agent conversation bridge for BMAD work: a branch-scoped file bridge (`bridge.py`), a loopback chat UI (`comms.html`), and Claude Code skill/command wiring for `orchestrator`, `fixer`, `tester`, `sys-admin`, and `user` roles.

## Contents

The installable skill is `skills/bmad-comms/`:

- `SKILL.md` — skill instructions for `/bmad-comms`
- `SUGGESTIONS.md` — self-healing backlog of known flaws and improvements
- `CHANGELOG.md` — technical history of skill and chat changes
- `commands/bmad-comms.md` — global slash-command definition
- `references/` — rendered `PROTOCOL.md` and `TESTER_PROMPT.md` templates
- `scripts/` — `bridge.py`, `setup_comms.py`, `sync_commands.py`, `comms.html`

## Source of truth

This repo is the single source of truth. Author suggestions and builds in `skills/bmad-comms/`, then commit and push. Installed copies under `~/.agents/skills/bmad-comms` are runtime installs.

Pushing `main` is the publish. There is no separate deploy.

## Install

```bash
npx skills add VFTHV/BMAD-Comms -g --skill bmad-comms -a cursor -a claude-code
npx skills update bmad-comms -g
```

From this checkout before a push:

```bash
npx skills add . -g --skill bmad-comms -a cursor -a claude-code
```

`setup_comms.py` copies the slash command into `~/.agents/commands/bmad-comms.md` when missing and symlinks `~/.claude/commands/bmad-comms.md` to that file.
