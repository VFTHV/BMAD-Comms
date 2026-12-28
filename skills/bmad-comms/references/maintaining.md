# Maintaining bmad-comms (SysAdmin)

Read this when you change the skill itself, log or build a suggestion, or fix the chat page, install or command links.

## Source of truth and install

The git repo is the single source of truth: [VFTHV/BMAD-Comms](https://github.com/VFTHV/BMAD-Comms), local checkout `/Users/vadimfattakhov/Coding/BMAD-Comms`. The installable skill lives at `skills/bmad-comms/`. Suggestions, builds, commits, and pushes happen in that repo. Installed copies under `~/.agents/skills/bmad-comms` are the runtime install.

Pushing `main` is the publish. There is no separate deploy. Install or refresh the user-wide copy with the Skills CLI:

```bash
npx skills add VFTHV/BMAD-Comms -g --skill bmad-comms -a cursor -a claude-code
npx skills update bmad-comms -g
```

From the local checkout before a push:

```bash
npx skills add /Users/vadimfattakhov/Coding/BMAD-Comms -g --skill bmad-comms -a cursor -a claude-code
```

Use `-g` so the skill lands in `~/.agents/skills/` for every project. After installing, rerun `setup_comms.py` for each live bridge so it gets the new `bridge.py`, `comms.html` and `PROTOCOL.md` (the chat server restarts for a few seconds; the conversation is kept).

## Skill layout

- `SKILL.md`: what every agent needs to join and talk. Keep it short: every agent loads all of it.
- `references/`: read only when needed. `managing-agents.md` (spawn, kick, clear, swap heads), `remote-access.md` (phone access), this file, and the `PROTOCOL.template.md` and `TESTER_PROMPT.template.md` that setup renders into each bridge.
- `commands/bmad-comms.md`: the Claude slash command, a short pointer to SKILL.md.
- `SUGGESTIONS.md`: open tickets only. `CHANGELOG.md`: what landed.
- `scripts/`: `bridge.py`, `setup_comms.py`, `sync_commands.py`, `build_comms.py`, and `comms/` (chat page source).

**Chat page source:** the chat UI is authored as small files in `scripts/comms/`: `index.html` (page shell), `partials/*.html` (markup by area), `css/*.css` (styles by area) and `js/*.js` (script by concern, in load order). `scripts/build_comms.py` pastes them into one self-contained page, and `setup_comms.py` writes it to `<BRIDGE_DIR>/comms.html`. Edit the small files, never a bridge copy. The JS files share one scope inside a single IIFE, so a new file goes into the `@include` list in `index.html` at the right point in the load order.

## Git workflow

Log suggestions on `main`. Build suggestion work on a branch.

**Log a suggestion**
1. Stay on `main` and edit `skills/bmad-comms/SUGGESTIONS.md`.
2. Commit and push `main`. Suggestion logs go directly to `main`.

**Build a suggestion**
1. Update local `main`.
2. Branch from `main` as `YYMMDD-short-name`.
3. Implement the ticket in `skills/bmad-comms/`, add a `CHANGELOG.md` entry, and delete the ticket from `SUGGESTIONS.md`.
4. Commit and push the branch.
5. Merge the branch into `main` and push `main`.
6. Refresh the install with `npx skills update bmad-comms -g`, then rerun setup for live bridges.

## Self-healing suggestions backlog

`SUGGESTIONS.md` holds only open tickets. `setup_comms.py` prints `open_tickets=` (id and title of each, or `none`), so joining agents never read the file.

- **On `/bmad-comms`:** if `open_tickets` is not `none`, tell the user, e.g. *"There are unfinished tickets for `/bmad-comms`: BC-023 — <title>. Do you want me to implement any of them?"* Wait for the user's decision; do not implement automatically.
- **With `--build`:** implement every open ticket in the repo skill, asking instead of guessing incomplete ones, refresh the live bridge copies, and follow the git workflow above.
- **Logging:** any agent (or the owner) who finds a flaw, bug, gap, outdated instruction, or worthwhile improvement in this command adds it under **Open tickets** using the template and the **Next ID** at the top of the file, then raises the Next ID. Log owner suggestions made in chat too. Mention in your reply that you logged it. Only record issues about `/bmad-comms` itself, not project bugs.
- **Resolving:** when a ticket is built, add a `CHANGELOG.md` entry and delete the ticket. Git history keeps the rest.

## Global slash commands

Global commands live in `~/.agents/commands/*.md`. Claude Code discovers slash commands under `~/.claude/commands/`, so `setup_comms.py` copies `commands/bmad-comms.md` into `~/.agents/commands/` and symlinks every `~/.agents/commands/*.md` into `~/.claude/commands/<name>.md`. It never overwrites existing non-symlink files; differing copies and dangling links are reported as warnings, identical copies are reported only by `--check`. Inspect or dry-run the state with:

```bash
python3 ~/.agents/skills/bmad-comms/scripts/sync_commands.py --check
python3 ~/.agents/skills/bmad-comms/scripts/sync_commands.py --dry-run
python3 ~/.agents/skills/bmad-comms/scripts/sync_commands.py   # link missing commands
```

## Chat page behavior worth knowing

- **Presence:** a participant shows online (green dot) only while `bridge.py wait` runs; `wait` sets `listening` and heartbeats every ~15s. When `wait` returns a message the status becomes `active` (amber, working). `idle`/`offline`/`kicked` are grey.
- **Context usage:** each participant card shows the agent's model and how full its context is (bar, percentage, tokens used out of the window). The chat server reads this every 15 seconds from the CLI's own session files, so agents send nothing extra. `join` and `wait` record which CLI session an agent runs in. Spawned Claude agents also get a status line that reports their exact window size; an existing Claude status line is kept. The bar turns amber at 50% and red at 80%.
- **Colors:** each role gets a stable palette color on join (`state.json` `agents[role].color`), shown on the card's left border and name, the sender chip, and the `from → to` labels; colors adapt to light and dark themes.
- **Sidebar order:** drag participant cards to reorder them. The order is saved in that browser for the current chat session. Click-to-filter still works; a drag does not toggle the filter.
- **Attachments:** images attached in the page stay in `<BRIDGE_DIR>/attachments/`. Dropping a file path from the IDE explorer inserts the plain path as text (no upload).

## Delivering messages to a busy agent

`bridge.py wait` normally returns only when the agent's turn yields. Besides checkpointing (in SKILL.md):

- **Watcher with Claude Code `Monitor`:** run a loop that emits compact lines as events, e.g. `while true; do python3 "<BRIDGE_DIR>/bridge.py" wait --as "<ROLE>" --compact --timeout 86400; done`. Omitting `--since` uses the agent's `.last_seq_<role>` cursor, so the loop advances automatically.
- **PostToolUse hook (optional):** a Claude Code `PostToolUse` hook can run `bridge.py wait --as <role> --compact --timeout 0` after tool calls and inject any returned message as context. Do not enable hooks without user approval.
- **User hard-interrupt fallback:** the user can press Esc or send a new prompt in a busy agent's session to stop it and redirect. The agent then runs `bridge.py read` and `bridge.py log` to catch up and re-arms the listener.
