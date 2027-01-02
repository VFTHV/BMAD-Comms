# Managing agents: spawn, kick, clear, swap heads

Read this when you start, kick, clear or replace an agent. The orchestrator does this most; any agent does it when the user or the orchestrator asks. `<BRIDGE_DIR>` is the chat's bridge directory.

## Kick and clear

- **Kick / disconnect:** remove an agent with `bridge.py kick <id> --from <your id> --reason "..."`. If the agent is still here and has written no handover since it joined, the first run only sends it a `handover-request` and stops; the agent writes `artifacts/<id>/HANDOVER.md`, saves lasting facts with `remember` and replies `--status handover`. Run the same kick again then (rerunning earlier only reports that you are still waiting). `--now` kicks at once and, when the agent left no handover, writes one from the chat log; `--no-handover` kicks at once with none. Use `--now` for a stuck agent. The kick disconnects the agent and closes its iTerm tab. Never send that agent a message asking it to leave: a stuck agent never reads it. `send --status kick` (alias `disconnect`) still works. The chat page has a right-click **Kick out** on each participant card, including online and offline agents; it asks for confirmation when the agent is online. Kick is urgent, must target one participant (not `all`), marks it `kicked` at once (grey, dashed card) and keeps its past messages. Kick reaches only the exact participant id: `--to dev` kicks the `dev` card and never `dev-3.3`. A target that is not a participant is rejected with the ids that are.
- **Clear:** right-click a participant card and choose **Clear**, or run `bridge.py clear <participant-id> --from <orchestrator|sys-admin|user>`. It removes the card and deletes that participant's messages from `log.jsonl`, plus kicks aimed at exactly that id. A participant that is still online is kicked first. Open chat pages drop the removed messages at once. Use Kick to disconnect and keep history; use Clear to remove a stale participant. Never clear without the owner's approval.
- **Stop a whole chat (BC-084):** to free the memory a chat uses, run that chat's own bridge: `python3 <that BRIDGE_DIR>/bridge.py stop-chat --from <your id>`. Only the user (`--from user --owner` in a terminal), the orchestrator and sys-admin may. Like kick, the first run asks every agent that is still here to stop the servers it started, write its handover and reply `--status handover`, then stops; run it again after they reply. `--wait <seconds>` waits that long and then goes on with handovers written from the chat log for agents that did not reply; `--now` does not ask at all. Then it kicks every agent (their tabs close), stops any program still listening on a TCP port from inside the chat's workspace or bridge folder, posts one "Chat stopped by ..." note, marks `state.json` `stopped_at`/`stopped_by` and stops the chat's own server last. It prints each server it stopped with its port and memory, and about how much memory was freed. `--keep-servers` lists those servers without stopping them. It never stops the hub, another chat's server, an agent CLI or an app under `/Applications`, and it ignores a workspace that holds other chats (your home folder, `/tmp`, `~/.bmad-comms`). History, artifacts, handovers and team memory stay. Rerunning `setup_comms.py` for the folder reopens the chat. The hub page has the same as **Stop** (with a confirm step; it waits up to 2 minutes for handovers) and **Start**.

## Spawn (start a fresh agent)

`bridge.py spawn <new-id> --from <your id> ...` opens a new terminal and starts an agent whose first prompt runs bmad-comms with `<role> --id <new-id> ...`, so it joins this chat by itself. By default (`--terminal auto`) it follows the chat's **Settings → Agent terminals open in** choice: the desktop app's Terminal tab when the app is running, else iTerm (or a new Terminal window when iTerm is not installed). `--terminal electron` forces the desktop app (and fails when it is not running), `--terminal iterm` or `--terminal terminal` force those. It cannot open a terminal inside the Cursor IDE window.

- `--cli claude` starts Claude Code; `--cli cursor` starts the Cursor CLI agent (`agent`). The default, `--cli auto`, starts testers in Cursor and developers (`dev`) in Claude Code. Every other kind goes to whichever CLI runs fewer agents in this chat right now, with ties going to Claude. `join` records each agent's CLI, and its card shows Claude or Cursor. `--effort <low|medium|high|xhigh|max>` sets a Claude agent's effort level (`claude --effort`); it is refused for `--cli cursor`. A Claude spawn gets only the MCP servers its role needs. The config is built when the tab starts into a private mode-0600 temp file that is removed when the command exits, so no MCP secret is kept in the bridge folder or in the command text (#98). If `<BRIDGE_DIR>/.claude-bin` exists, its command (for example `claude-eog --onprem`) starts Claude agents instead of plain `claude`. The new tab types one short line that runs `<bridge>/.spawn/<id>.sh` (no secrets in it) instead of a long command. Spawn waits for the script's `.started` marker, presses Enter once if it is missing, and fails with the old agent left in place if the script still never ran (#99).
- `bridge.py usage` lists the agents running per CLI, today's Claude Code tokens (from local transcripts), and the next `auto` picks. Neither CLI reports a balance or spend, so balancing counts agents, not money; the owner checks claude.ai Settings > Usage and cursor.com/dashboard.
- The first Cursor agent in a folder asks in its tab whether to trust that folder. The owner answers it there, or runs `agent` in the folder once beforehand. Agents never answer it.
- Desktop app terminals live in the app's **Terminal** tab (`xterm.js` + `node-pty`); closing the app closes them. The bridge finds the app through `~/.bmad-comms/terminal_host.json`, records each spawned agent's terminal in `<BRIDGE_DIR>/.electron_terminals.json`, and closes it through the app when the agent is kicked, cleared or swapped. The chat setting is stored per chat in `<BRIDGE_DIR>/.terminal.json` (`auto`, `electron` or `iterm`) and changed in **Settings → Agent terminals open in**. If the setting is `electron` and the app is closed, `spawn` falls back to iTerm/Terminal; an explicit `--terminal electron` fails with a note instead.
- With iTerm, the new tab goes into the window of the agent that runs `spawn`, when that agent runs in iTerm. Otherwise it goes into this chat's window, remembered in `<BRIDGE_DIR>/.iterm_window`; if that window was closed, the spawn makes a new one. `--iterm-window new` forces a separate window and `--terminal terminal` uses Terminal. macOS asks the owner once to let the terminal control Terminal or iTerm.
- `join` records the iTerm tab of every Claude Code or Cursor CLI agent, including agents the owner started by hand, in `<BRIDGE_DIR>/.iterm_sessions.json`. When an agent is kicked, cleared, or replaced by a new agent of the same kind, the bridge waits 15 seconds so the agent can `leave`. It then presses Esc, which stops a running turn and declines (never approves) an open prompt. Next it quits the agent: `/exit` for Claude, Ctrl+D twice for Cursor. When only the shell is left in a tab the owner opened by hand, it types `exit`, which closes the tab. Tabs that `spawn` opened exit their shell when the agent quits, so they close. If the agent fails to start, the tab stays open with its error and exit status until you press Enter. A tab where the agent is still running after two minutes is left open.

**Leaving on your own** (your work is done, or you hand over to a fresh agent): write your handover to `artifacts/<your id>/HANDOVER.md` first, then send `session_done` and `leave`.

## BMAD persona agents

For a big planning or design task (see SKILL.md **BMAD personas**), the orchestrator spawns the persona as its own agent and removes it when the task is done:

1. Spawn with the persona's kind, which names its BMAD skill: `bridge.py spawn architect-12 --kind architect --name "Winston (architect, epic 12)" --from orchestrator`. Kinds: `analyst` (Mary), `pm` (John), `ux-designer` (Sally), `architect` (Winston), `po` (Sofia), `dev` (Amelia). For these kinds the first prompt tells the agent to load `bmad-agent-<kind>` only when that skill is installed.
2. When it joins, send it the task as an `instruction`, with where to save its output.
3. When the task or epic is done, run `bridge.py kick <id> --from orchestrator --reason "Epic 12 design done"`. It asks the persona for its handover first; run it again after the persona replies. Its messages stay in the chat.

## Swap heads (fresh agents in new terminals)

Long sessions fill an agent's context, and a full context makes an agent slow and forgetful. The orchestrator keeps the work moving by replacing a tired agent with a fresh one ("swapping heads").

**Owner keywords** (the owner decides; the orchestrator follows):
- `swap heads` (optionally naming a role, e.g. `swap heads dev`) means swap now.
- `swap heads on` (the default) lets the orchestrator swap on its own at the points below.
- `swap heads off` means never swap without asking the owner first.
Carry the current setting into every orchestrator handover.

**When to swap.** Agents cannot read each other's context, so the orchestrator judges from:
1. The model and context bar on each participant card (filled in by the chat server), and self-reports: every `fix_done`, `passed` and `session_done` from a long-running agent includes `details.context` with its own estimate (`low`, `medium`, `high`, or a percent).
2. Workload: how many stories, retests or long investigations the agent has handled since it joined.
The chat server also sends each agent one `context` reminder when its context passes 70%, so it saves its memory and handover before it is compacted or swapped.
Default boundaries: swap Amelia (dev) between stories, or mid-story when she reports `high`. Swap the tester between epics or when it reports `high`. Swap sys-admin when it reports `high`. Never swap in the middle of an unfinished edit, test run, or merge.

**How to swap another agent:**
1. Run `bridge.py swap <old-id> --new-id <new-id> --name "<Name (task)>" --clean --workspace <worktree>`. If the old agent is still here and has no fresh handover, this only sends it a `handover-request` and stops. It writes `artifacts/<old-id>/HANDOVER.md` and replies `--status handover`.
2. Run the same swap again. It uses `artifacts/<old-id>/HANDOVER.md` (or the file you pass with `--handover`; passing the old agent's own file still waits for its reply, because it may be a stale copy, #100), copies the handover to `artifacts/<new-id>/HANDOVER.md` and spawns the new agent with the handover path in its first prompt. Only when that spawn works does it clear the old participant (kicking it first if it is still online), close the old agent's tab, and delete `artifacts/<old-id>/`. If the spawn fails, the old agent stays and nothing is removed. When the new id is the same as the old one (no `--new-id`), swap kicks instead of clearing, so the messages under that id stay, and `--clean` keeps the new `HANDOVER.md`. Add `--keep-messages` to kick without clearing, `--terminal auto|electron|iterm|terminal` to override the chat's terminal target, `--iterm-window new` for a separate iTerm window, `--permission-mode <mode>` to start the new session in that mode, `--now` to skip asking for a handover, and `--dry-run` to print the plan.
3. When the new agent joins, send it its next `instruction` as usual.

**Swapping the orchestrator itself:** write your own handover (including the swap-heads setting, open PRs, who is doing what, and the owner's pending decisions) to `artifacts/orchestrator/HANDOVER.md`, run `bridge.py swap orchestrator --from orchestrator --handover artifacts/orchestrator/HANDOVER.md --workspace <worktree>`, then immediately run `bridge.py leave --as orchestrator` and stop listening. The successor joins as `orchestrator`.

Use a new participant id per task (`dev-7.3`) so the sidebar shows which Amelia did what.

## Worktrees (#106)

A chat never switches branches in the owner's main checkout, because another chat may be using it. The orchestrator (or whoever starts the work) gives the chat its own git worktree with `bridge.py worktree add --repo <path-to-the-repo>`. Three modes, the owner chooses:

- **`--mode chat` (default):** `<bridge>/worktrees/<repo>/`, on a new branch `chat/<this chat's folder name>` (or `--branch <name>`), cut from the remote's default branch after a `git fetch`. Pass `--base origin/stage` when work flows to another branch.
- **`--mode local`:** no worktree; the chat works in the owner's checkout as it is. Use only when the owner says so.
- **`--mode container --container <folder> --branch <name>`:** the owner keeps the main checkout and one folder per branch side by side in one folder. The worktree goes next to them, named after the branch (`--name` to change it).

What it does and what you do next:
- Copies the gitignored `.env*` files from the main checkout. It prints their names, never their contents.
- Dependencies are not copied: run the install in the worktree (for example `npm ci`). Give its dev server a port no other chat uses.
- A new variable added to a worktree env file must also exist in the main checkout's: run `bridge.py worktree env-sync <path>`. It appends only missing variables there, never changes existing ones, and prints names only.
- Start Amelia with `--workspace <worktree path>` (`spawn`, `swap`). Other agents stay in their own folders and open files in the worktree only when the task needs them.
- `worktree list` shows this chat's worktrees; `worktree remove <path|name>` removes one (it refuses with uncommitted changes unless `--force`, and keeps the branch).
- `stop-chat` deletes `node_modules` in this chat's registered worktrees (skipped while a server still runs from one). Nothing else is deleted.
