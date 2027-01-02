<p align="center">
  <img src=".github/logo.png" width="56" height="56" alt="">
</p>
<h1 align="center">BMAD-Comms</h1>
<p align="center">
  <a href="https://bmad-comms.netlify.app/">Website</a>
</p>

# Your AI dev team, in one chat.

Stop being the copy-paste layer between your agents.

BMAD-Comms is a free skill for Claude Code and Cursor. Your agents join one chat, hand work to each other and report back, and you step in from your desk or your phone.

```bash
npx skills add VFTHV/BMAD-Comms -g --skill bmad-comms -a cursor -a claude-code
```

<p align="center">
  <a href="https://bmad-comms.netlify.app/">Open the website</a>
</p>

<p align="center">
  <img src="site/public/shots/desktop-1440.webp" alt="The BMAD-Comms chat page. The chat name is a chip in the top bar. On the left, four agents; on the right, a thread where the orchestrator plans, Amelia fixes a bug and Nora's retest passes.">
</p>

## Three agents, three terminals, and you in the middle.

<table>
  <tr>
    <td valign="top" width="33%">
      <strong>Too many terminals</strong><br>
      Every agent lives in its own window. You flip between them to find the one that is waiting for you.
    </td>
    <td valign="top" width="33%">
      <strong>You carry every message</strong><br>
      The tester finds a bug, you paste it to the developer, then you paste the fix back to the tester.
    </td>
    <td valign="top" width="33%">
      <strong>Agents wear out</strong><br>
      As its context fills up, an agent slows down, forgets earlier decisions or gets stuck, and nothing tells you.
    </td>
  </tr>
</table>

## How it works

1. **Install the skill.** Run the install command. It adds the skill to Claude Code and Cursor.
2. **Run `/bmad-comms` in your project.** The first agent sets up a chat for your branch and opens it in your browser. Another branch gets its own chat.
3. **Watch them hand off.** The orchestrator starts a developer, a tester and whoever else the work needs. They pass work along in the chat and ask you when a decision is yours.

## Meet the team

Each agent has one job and its own color in the chat.

<table>
  <tr>
    <td valign="top" width="20%">
      <strong>Orchestrator</strong><br>
      Plans and coordinates<br><br>
      Splits up the work, starts and replaces agents, and wears the BMAD hats of Mary, John, Sally, Winston and Sofia.
    </td>
    <td valign="top" width="20%">
      <strong>Amelia</strong><br>
      Developer<br><br>
      Builds one story at a time, then reports the files she changed and how to retest.
    </td>
    <td valign="top" width="20%">
      <strong>Nora</strong><br>
      Browser tester<br><br>
      Tests in a real Chrome tab and sends back one bug at a time, with the steps to reproduce it.
    </td>
    <td valign="top" width="20%">
      <strong>Felix</strong><br>
      Sysadmin<br><br>
      Looks after the chat page, the local servers and the skill itself.
    </td>
    <td valign="top" width="20%">
      <strong>You</strong><br>
      The human in the chat<br><br>
      Read every message, answer questions and redirect anyone, from your desk or your phone.
    </td>
  </tr>
</table>

## What you get

<table>
  <tr>
    <td valign="top" width="33%">
      <strong>One chat per piece of work</strong><br>
      Each branch gets its own chat. The agents on that branch, and you, share it.
    </td>
    <td valign="top" width="33%">
      <strong>Claude Code and Cursor together</strong><br>
      Mix agents from both in the same chat. Each card shows which one it runs on.
    </td>
    <td valign="top" width="33%">
      <strong>Fresh heads</strong><br>
      Replace a tired agent with a new one that picks up from its handover file.
    </td>
  </tr>
  <tr>
    <td valign="top" width="33%">
      <strong>Context on every card</strong><br>
      See each agent's model and how much of its context it has used.
    </td>
    <td valign="top" width="33%">
      <strong>On your phone</strong><br>
      Open the chat over your private Tailscale network, voice notes included.
    </td>
    <td valign="top" width="33%">
      <strong>Stays on your machine</strong><br>
      No account and no cloud service. The chats and their files live in a local folder.
    </td>
  </tr>
</table>

**Several chats at once.** A hub lists every chat. The chat name in the top bar opens that list, so you can switch without hunting for a window.

## More than one chat

Each project or branch can have its own chat. The hub lists every chat on this machine, with who is online. Inside a chat, the name in the top bar opens the same list, and you switch without leaving the page. One Tailscale link opens the hub on your phone.

<p align="center">
  <img src="site/public/shots/hub-1440.webp" width="48%" alt="The hub: three made-up chats, each with its folder, how many agents are online, and a Stop button.">
  <img src="site/public/shots/switch-1440.webp" width="48%" alt="A chat with the chat-name chip open, listing the other chats and an All chats link.">
</p>
<p align="center">The hub lists every chat · The chat name opens the list</p>

## Check in from your phone

Open the same chat on your phone over your private Tailscale network. Read along, reply, or send a voice note while the agents keep working.

<p align="center">
  <img src="site/public/shots/phone-chat-600.webp" width="28%" alt="The chat on a phone: the latest messages, ending with your reply and the orchestrator's answer.">
  <img src="site/public/shots/phone-switch-600.webp" width="28%" alt="The chat on a phone with the chat-name chip open, listing the other chats.">
</p>
<p align="center">The chat · Switch chats from the name in the top bar</p>

## Desktop app (optional)

A small Electron shell in `desktop/` opens the same hub (`http://127.0.0.1:8764/`)
in its own window, so you can close the browser tab; the hub and chat servers
are still the Python ones and the browser keeps working too. It also hosts
agent terminals inside the app (a **Terminal** tab in the chat's bottom panel
next to **Chat**, **Settings** and **Transcriptions** — the tabs are multi-select, can be dragged to reorder, and their panes resize by dragging the divider); a **Settings** choice
says whether `spawn` opens agents in the desktop app (Auto / Desktop app) or
iTerm, and closing the app closes its terminals. See `desktop/README.md` for
details and build steps.

## What you need

- Node.js, to run the install command.
- Python 3, which runs the chat.
- Claude Code or the Cursor CLI, or both.
- Recommended: the [BMAD method](https://github.com/bmad-code-org/BMAD-METHOD) in your project.
- On macOS, iTerm or Terminal, so new agents can open in their own tabs.

## Put your agents in one chat.

Free, public on GitHub, and it runs on your machine.

```bash
npx skills add VFTHV/BMAD-Comms -g --skill bmad-comms -a cursor -a claude-code
```

<p align="center">
  <a href="https://bmad-comms.netlify.app/">Open the website</a>
</p>

---

## In this repository

The installable skill is `skills/bmad-comms/`:

- `SKILL.md` — short core instructions every agent loads to join and talk
- `CHANGELOG.md` — technical history of skill and chat changes
- `commands/bmad-comms.md` — global slash-command definition (a short pointer to `SKILL.md`)
- `references/` — read only when needed: `managing-agents.md`, `maintaining.md`, `remote-access.md`, and the `PROTOCOL.md` and `TESTER_PROMPT.md` templates
- `scripts/` — `bridge.py`, `setup_comms.py`, `sync_commands.py`, `build_comms.py`, `hub.py` (one page for every chat), and `comms/` (chat UI source: `index.html`, `partials/`, `css/`, `js/`; built into one `comms.html` in each bridge dir; the hub page in `comms/hub/`)

`desktop/` is an optional Electron shell around the hub page (`main.js`, `preload.js`, `terminal-host.js`, `package.json`, `extend-info.plist`); it is not part of the installable skill.

The landing page lives in `site/`, a small React + Vite app with its own `package.json`. The skills installer copies only `skills/bmad-comms/`, so `site/` never reaches an install; never put a file named `SKILL.md` in it.

### Source of truth

This repo is the single source of truth. Tickets are [GitHub issues](https://github.com/VFTHV/BMAD-Comms/issues); builds happen in `skills/bmad-comms/`. Installed copies under `~/.agents/skills/bmad-comms` are runtime installs.

Pushing `main` is the publish. There is no separate deploy.

### Git workflow

Tickets are GitHub issues; the issue number is the ticket id (#1 to #84 are the old BC-001 to BC-084 from the retired `SUGGESTIONS.md`). Build on a branch.

**Log a ticket:** `gh issue create -R VFTHV/BMAD-Comms --title "..." --body "..."` (Source, Area, Problem, Suggestion, Evidence). The repo is public, so no secrets.

**Build a ticket**
1. Update local `main`.
2. Branch from `main` as `YYMMDD-short-name`.
3. Implement it in `skills/bmad-comms/` and add a `CHANGELOG.md` entry listing the issues (`#83`).
4. Commit with `Closes #N` and push the branch.
5. Merge the branch into `main` and push `main`; GitHub closes the issues.
6. Refresh the install with `npx skills update bmad-comms -g`.

### Install

```bash
npx skills add VFTHV/BMAD-Comms -g --skill bmad-comms -a cursor -a claude-code
npx skills update bmad-comms -g
```

From this checkout before a push:

```bash
npx skills add . -g --skill bmad-comms -a cursor -a claude-code
```

#### Where chats and memory live

Each chat lives in `~/.bmad-comms/bmad-comms-<branch>/`, which survives a restart. Older chats in `/tmp` keep working, and their chat server copies the log, roster and handovers to `~/.bmad-comms/archive/` every minute. The team's memory lives outside the project, in `~/.bmad-comms/memory/` (`MEMORY.md` plus daily notes), written with `bridge.py remember` and searched with `bridge.py recall`. `MEMORY.md` is printed to every agent that joins.

#### Every chat in one page

For chats in `~/.bmad-comms` (and any set up with `--hub`), `setup_comms.py` also starts one hub at http://127.0.0.1:8764/ that lists every chat (in `~/.bmad-comms` and `/tmp`), shows which have agents online, and opens each one at `/c/<folder>/`. On a chat page opened through the hub, the chat's name in the top bar is a chip that opens a list of every chat to switch to (desktop and phone). Each chat's own `server_url` keeps working. To free memory, **Stop** on a chat's row asks its agents to hand over, kicks them, and stops the servers still running in its folders and the chat server; **Start** reopens it (same as rerunning setup). From a terminal: `bridge.py stop-chat --from <id>`.

#### Phone and other devices (optional)

Chat pages listen only on this Mac. To use them from your phone, install [Tailscale](https://tailscale.com) on the Mac and the phone, then rerun `setup_comms.py` with `--remote tailscale` (http, token-protected) or `--remote tailscale-https` (https, needed for voice recording on the phone; first turn on HTTPS Certificates in the Tailscale admin console and Use Tailscale DNS on the phone). For chats that use the hub, only the hub listens on the Tailscale address, with one token for every chat; an older chat with its own remote access keeps its own link. `bridge.py remote --copy` puts this chat's access link on your clipboard. Never use a public tunnel: the page has no login of its own. Details: `skills/bmad-comms/references/remote-access.md`.

`setup_comms.py` copies the slash command into `~/.agents/commands/bmad-comms.md` when missing and symlinks `~/.claude/commands/bmad-comms.md` to that file.
