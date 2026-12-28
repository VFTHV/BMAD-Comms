# BMAD-Comms

Runs the BMAD method as a team of agents in one shared chat: a branch-scoped file bridge (`bridge.py`), a loopback chat UI (`comms.html`), and Claude Code and Cursor skill/command wiring for the `orchestrator` (who wears or spawns BMAD personas), `dev` (Amelia), `tester` (Nora), `sys-admin` (Felix), and `user` roles. BMAD decides how the work is done; this skill adds the chat and the teamwork.

## Contents

The installable skill is `skills/bmad-comms/`:

- `SKILL.md` — short core instructions every agent loads to join and talk
- `CHANGELOG.md` — technical history of skill and chat changes
- `commands/bmad-comms.md` — global slash-command definition (a short pointer to `SKILL.md`)
- `references/` — read only when needed: `managing-agents.md`, `maintaining.md`, `remote-access.md`, and the `PROTOCOL.md` and `TESTER_PROMPT.md` templates
- `scripts/` — `bridge.py`, `setup_comms.py`, `sync_commands.py`, `build_comms.py`, `hub.py` (one page for every chat), and `comms/` (chat UI source: `index.html`, `partials/`, `css/`, `js/`; built into one `comms.html` in each bridge dir; the hub page in `comms/hub/`)

The landing page (https://bmad-comms.netlify.app) lives in `site/`, a small React + Vite app with its own `package.json`. The skills installer copies only `skills/bmad-comms/`, so `site/` never reaches an install; never put a file named `SKILL.md` in it.

## Source of truth

This repo is the single source of truth. Tickets are [GitHub issues](https://github.com/VFTHV/BMAD-Comms/issues); builds happen in `skills/bmad-comms/`. Installed copies under `~/.agents/skills/bmad-comms` are runtime installs.

Pushing `main` is the publish. There is no separate deploy.

## Git workflow

Tickets are GitHub issues; the issue number is the ticket id (#1 to #84 are the old BC-001 to BC-084 from the retired `SUGGESTIONS.md`). Build on a branch.

**Log a ticket:** `gh issue create -R VFTHV/BMAD-Comms --title "..." --body "..."` (Source, Area, Problem, Suggestion, Evidence). The repo is public, so no secrets.

**Build a ticket**
1. Update local `main`.
2. Branch from `main` as `YYMMDD-short-name`.
3. Implement it in `skills/bmad-comms/` and add a `CHANGELOG.md` entry listing the issues (`#83`).
4. Commit with `Closes #N` and push the branch.
5. Merge the branch into `main` and push `main`; GitHub closes the issues.
6. Refresh the install with `npx skills update bmad-comms -g`.

## Install

```bash
npx skills add VFTHV/BMAD-Comms -g --skill bmad-comms -a cursor -a claude-code
npx skills update bmad-comms -g
```

From this checkout before a push:

```bash
npx skills add . -g --skill bmad-comms -a cursor -a claude-code
```

### Where chats and memory live

Each chat lives in `~/.bmad-comms/bmad-comms-<branch>/`, which survives a restart. Older chats in `/tmp` keep working, and their chat server copies the log, roster and handovers to `~/.bmad-comms/archive/` every minute. The team's memory lives outside the project, in `~/.bmad-comms/memory/` (`MEMORY.md` plus daily notes), written with `bridge.py remember` and searched with `bridge.py recall`. `MEMORY.md` is printed to every agent that joins.

### Every chat in one page

For chats in `~/.bmad-comms` (and any set up with `--hub`), `setup_comms.py` also starts one hub at http://127.0.0.1:8764/ that lists every chat (in `~/.bmad-comms` and `/tmp`), shows which have agents online, and opens each one at `/c/<folder>/`. On a chat page opened through the hub, the chat's name in the top bar is a chip that opens a list of every chat to switch to (desktop and phone). Each chat's own `server_url` keeps working. To free memory, **Stop** on a chat's row asks its agents to hand over, kicks them, and stops the servers still running in its folders and the chat server; **Start** reopens it (same as rerunning setup). From a terminal: `bridge.py stop-chat --from <id>`.

### Phone and other devices (optional)

Chat pages listen only on this Mac. To use them from your phone, install [Tailscale](https://tailscale.com) on the Mac and the phone, then rerun `setup_comms.py` with `--remote tailscale` (http, token-protected) or `--remote tailscale-https` (https, needed for voice recording on the phone; first turn on HTTPS Certificates in the Tailscale admin console and Use Tailscale DNS on the phone). For chats that use the hub, only the hub listens on the Tailscale address, with one token for every chat; an older chat with its own remote access keeps its own link. `bridge.py remote --copy` puts this chat's access link on your clipboard. Never use a public tunnel: the page has no login of its own. Details: `skills/bmad-comms/references/remote-access.md`.

`setup_comms.py` copies the slash command into `~/.agents/commands/bmad-comms.md` when missing and symlinks `~/.claude/commands/bmad-comms.md` to that file.
