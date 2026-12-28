---
description: Create or join the bmad-comms chat that runs BMAD as a team (orchestrator with BMAD personas, Amelia the developer, Nora the browser tester, Felix the sysadmin, user chat UI, any added agent)
argument-hint: "[orchestrator|dev|tester|sys-admin] [--role name] [--id participant] [--kind kind] [--name display] [--bridge-dir path] [--session label] [--reset] [--build]"
---

Read `~/.agents/skills/bmad-comms/SKILL.md` and follow it exactly for the request below. Read files under its `references/` folder only when the task needs them.

Request / arguments: `$ARGUMENTS`

In short: find this workspace's existing chat with `setup_comms.py --discover` before creating one, run setup, mention any `open_tickets` to the user, join with `bridge.py join`, orient with `bridge.py log` and `bridge.py read`, then listen with `bridge.py wait` in the background and handle one message at a time, re-arming after each.
