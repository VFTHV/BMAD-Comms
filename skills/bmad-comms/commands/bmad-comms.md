---
description: Create or join the bmad-comms multi-agent bridge (orchestrator, fixer/Amelia, browser tester, sys-admin, user chat UI, any added agent)
argument-hint: "[tester|fixer|dev|orchestrator|sys-admin] [--role name] [--id participant] [--kind kind] [--name display] [--bridge-dir path] [--session label] [--reset] [--build]"
---

Read `~/.agents/skills/bmad-comms/SKILL.md` and follow it exactly for the request below. Read files under its `references/` folder only when the task needs them.

Request / arguments: `$ARGUMENTS`

In short: find this workspace's existing chat with `setup_comms.py --discover` before creating one, run setup, mention any `open_tickets` to the user, join with `bridge.py join`, orient with `bridge.py log` and `bridge.py read`, then listen with `bridge.py wait` in the background and handle one message at a time, re-arming after each.
