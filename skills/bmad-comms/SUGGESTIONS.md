# bmad-comms — Suggestions & Self-Healing Backlog

This file lives inside the `/bmad-comms` skill. Author it in the repo at `/Users/vadimfattakhov/Coding/BMAD-Comms/skills/bmad-comms/SUGGESTIONS.md`. The installed runtime copy is `~/.agents/skills/bmad-comms/SUGGESTIONS.md`.
It is the self-healing backlog for the command itself: flaws, gaps, confusing behavior, and improvement ideas found by any agent or by the owner while using `/bmad-comms`.

## How to add a suggestion

Append a new ticket under **Open tickets** (use the next unused `BC-NNN` ID):

```markdown
- [ ] **BC-001** — <short title>
  - **Date:** YYYY-MM-DD
  - **Source:** <role or chat, e.g. fixer / tester / orchestrator / user> (optional: agent name, branch)
  - **Area:** SKILL.md | setup_comms.py | bridge.py | comms.html | PROTOCOL.template.md | TESTER_PROMPT.template.md | other
  - **Problem:** <what was wrong, confusing, or missing>
  - **Suggestion:** <concrete change or fix>
  - **Evidence / context:** <optional: bridge seq, command, log snippet, branch>
```

## How to resolve a suggestion

When the suggestion is implemented (typically after the owner confirms on a later `/bmad-comms` invocation):

1. Change `- [ ]` to `- [x]`.
2. Add `- **Resolved:** YYYY-MM-DD — <who / how it was fixed>`.
3. Move the ticket from **Open tickets** to **Done tickets**.

Never delete tickets — keep the history.

## Git workflow

Author this file in `/Users/vadimfattakhov/Coding/BMAD-Comms`. Log suggestions on `main`. Build suggestion work on a branch.

**Log a suggestion**
1. Stay on `main` and add the ticket here.
2. Commit and push `main`. Suggestion logs go directly to `main`.

**Build a suggestion**
1. Update local `main`.
2. Branch from `main` as `YYMMDD-short-name`.
3. Implement the ticket, update `CHANGELOG.md`, and move the ticket to Done.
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

- [ ] **BC-071** — SUGGESTIONS.md keeps only open tickets, and joining never reads it
  - **Date:** 2026-12-28
  - **Source:** user (bridge seq 1068, session 261224-course-subscription)
  - **Area:** SUGGESTIONS.md | SKILL.md | setup_comms.py | bmad-comms command | README.md
  - **Problem:** SUGGESTIONS.md is 107 KB, almost all of it finished tickets, and every agent is told to read it on join (step 0). That alone can cost about 27K tokens before any work starts. Finished work is already recorded in git history and CHANGELOG.md.
  - **Suggestion:** Delete every finished ticket and change the rule: a ticket is deleted when it is built, never moved to a Done list. `setup_comms.py` prints `open_tickets=` with each open ticket's id and title, so step 0 uses that line instead of reading the file. Only an agent that logs or builds a ticket opens SUGGESTIONS.md.
  - **Evidence / context:** New SysAdmin was at 42% of a 300K context right after joining (bridge seq 1066).

- [ ] **BC-072** — Short core SKILL.md, with role-specific parts in separate files
  - **Date:** 2026-12-28
  - **Source:** user (bridge seq 1068, session 261224-course-subscription)
  - **Area:** SKILL.md | references/ | bmad-comms command | TESTER_PROMPT.template.md
  - **Problem:** Every agent loads all of SKILL.md (43 KB): install and git steps, the build workflow, Tailscale setup, swap heads and chat page details, though most roles never use them. Claude agents also load the 9 KB command file, which repeats much of SKILL.md. The tester's prompt tells it to read the whole 40 KB PROTOCOL.md before doing anything.
  - **Suggestion:** Keep SKILL.md to what every agent needs: join, listen, reply, kick handling, file locations and role rules. Move the rest into reference files that are read only when needed: `references/maintaining.md` (SysAdmin: source repo, install, git, build, suggestions, command sync, chat page source), `references/swap-heads.md` (orchestrator, or anyone asked to spawn, kick or swap), `references/remote-access.md` (phone access via Tailscale). Cut the command file to a short pointer to SKILL.md. Tell the tester to look things up in PROTOCOL.md when needed instead of reading it whole.
  - **Evidence / context:** Owner asked for different loads per role (bridge seq 1068).

- [ ] **BC-073** — Short CLI output by default for log, read, send and join
  - **Date:** 2026-12-28
  - **Source:** user (bridge seq 1068, session 261224-course-subscription)
  - **Area:** bridge.py | SKILL.md | PROTOCOL.template.md
  - **Problem:** `log --tail 20` prints 20 full JSON records, `read` prints the whole state.json (every participant with every field, plus the last message), and `send` and `join` print the full record back, so each reply repeats the whole message the agent just wrote. Every agent pays for this on join and on every reply.
  - **Suggestion:** By default, `log` prints one line per message (number, sender, recipient, status, the message shortened to 300 characters), `read` prints a short list of participants, and `send` and `join` print one line with the new message number. `--json` gives the full records as before, and `log --seq N` prints one full message. `wait` stays unchanged. Joining reads the last 10 messages instead of 20.
  - **Evidence / context:** Join and orientation output was about 4K tokens for the new SysAdmin (2026-12-28).

- [ ] **BC-074** — Setup stops warning about command copies that are identical
  - **Date:** 2026-12-28
  - **Source:** sys-admin (2026-12-28, session 261224-course-subscription)
  - **Area:** sync_commands.py | setup_comms.py
  - **Problem:** Every setup run prints 11 `WARN ... identical content; not replaced` lines. Nothing is wrong, but every agent reads them on join.
  - **Suggestion:** Don't print identical copies during setup; `sync_commands.py --check` still lists them.
  - **Evidence / context:** setup output on 2026-12-28 for the SysAdmin join.

## Done tickets

- [x] **BC-069** — Show each agent's context usage and model on its card
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 998 and 1005, bridge session 261224-course-subscription)
  - **Area:** bridge.py, comms.html (`js/05-participants.js`)
  - **Problem:** The owner cannot see how full each agent's context is or which model it runs. Agents only give rough guesses in `details.context`.
  - **Suggestion:** Add a line under "seen" on each participant card with a progress bar, tokens used out of the window size, the percentage and the model. Collect the numbers automatically so agents do no extra work.
  - **Evidence / context:** Owner's request at seq 998; approved at seq 1005.
  - **Resolved:** 2026-12-27 — sys-admin — Under "seen", each card shows the model, a context bar with its percentage, and tokens used out of the window (e.g. 199k / 256k). The chat server refreshes it every 15 seconds. Cursor CLI numbers come from its chat store, so no Cursor setting changes. Claude Code numbers come from its transcript, with the window size from a status line that `spawn` adds through `claude --settings`, or from Claude's model catalog. Agents already running in iTerm are found through their tab. Tested in Chromium on desktop and iPhone 14 sizes: all four live agents showed usage, updates changed only that block, and there were no page errors.

- [x] **BC-068** — Move the message number, time and check marks to the bottom right
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 854, bridge session 261224-course-subscription), with a screenshot of a WhatsApp message
  - **Area:** comms.html (`js/06-messages.js`, `css/messages.css`)
  - **Problem:** The top line of a message card sometimes wraps, which looks untidy.
  - **Suggestion:** Put the message number, the time and the check marks at the bottom right of the card, like WhatsApp, on the same row as the Copy and Read aloud icons at the bottom left.
  - **Evidence / context:** Owner's request at seq 854.
  - **Resolved:** 2026-12-27 — sys-admin — Each message card ends with a footer row: Copy and Read aloud on the left, and the message number, time and check marks on the right. The time and check marks stay fully visible while the icons are dimmed. The top line now holds only sender, recipients and status. Tested in Chromium at desktop, iPhone 14 and 320px widths on 188 messages: the footer stayed on one line, check marks updated, Copy worked, and there were no page errors.

- [x] **BC-067** — Relative time on recent message cards
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 851, bridge session 261224-course-subscription)
  - **Area:** comms.html (`js/02-format.js`, `js/06-messages.js`)
  - **Problem:** Every message card shows a clock time with seconds, so it is hard to tell at a glance which messages just arrived.
  - **Suggestion:** Under a minute old, show "Just now". From 1 to 5 minutes, show "1 min ago" up to "5 min ago". After that, show the usual clock time. Keep the exact time in a hover tooltip and update the labels while the page stays open.
  - **Evidence / context:** Owner's request at seq 851, which asked to follow chat-app conventions.
  - **Resolved:** 2026-12-27 — sys-admin — Message cards and system lines show "Just now" under a minute, "1 min ago" to "5 min ago" through the fifth minute, and then the clock time. The exact date and time is the hover tooltip. Labels refresh every 5 seconds and when the page becomes visible again; only recent messages are checked. Tested in Chromium on desktop and iPhone 14 sizes with a simulated clock: labels advanced and switched to the clock time, with no console errors.

- [x] **BC-066** — Copy and Read aloud buttons under each message
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 802, bridge session 261224-course-subscription), with a screenshot of ChatGPT's message actions
  - **Area:** comms.html (`js/06-messages.js`, `css/messages.css`)
  - **Problem:** There is no quick way to copy a message or hear it read out, on the Mac or the phone.
  - **Suggestion:** One row of icons under each message, like ChatGPT's: copy, and speak with the device's own voice (Mac or iPhone). Use only the message text, not its details. No fancy text-to-speech for now.
  - **Evidence / context:** Owner's request at seq 802.
  - **Resolved:** 2026-12-27 — sys-admin — Each agent and user message ends with a row of two icon buttons. Copy copies the full message text, including the hidden part of a collapsed message but never `details`. It uses the clipboard API on https and this Mac, and falls back to a hidden textarea plus `execCommand("copy")` on the phone's http page; the icon turns into a check for 1.5 s. Read aloud uses `speechSynthesis` with the device's default voice, which works over http too; it turns into a stop icon while speaking, and a second tap or another message's button stops it. On desktop the row is dimmed until hover. Tested in Chromium with a stubbed speech engine: copy put all 759 characters of a collapsed message on the clipboard, speak was called with the message text and toggled to Stop and back, the phone layout kept a 390px width, and there were no console errors. Real speech on the Mac and the iPhone has not been heard yet.

- [x] **BC-065** — Remember the composer's recipients, type and unsent text across reloads
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 794, bridge session 261224-course-subscription)
  - **Area:** comms.html (`scripts/comms/js/11-composer.js`, the To picker, the Type select)
  - **Problem:** Reloading the chat page resets To back to all agents and Type back to message, and loses whatever the owner was typing.
  - **Suggestion:** Save the selected recipients and the message type in localStorage and restore them on load. Also save the text being typed, debounced (for example about 500 ms after the last keystroke), restore it into the message box after a reload, and clear it when the message is sent. Key the saved values by chat session, so another chat on the same browser keeps its own. Drop saved recipients that are no longer participants.
  - **Evidence / context:** Owner's request at seq 794, logged only for now (not built).
  - **Resolved:** 2026-12-27 — sys-admin — New `js/18-composer-memory.js` saves To, Type and the text in localStorage (key per host:port, so per chat; file:// pages add the port). Text saves 400 ms after the last keystroke and on pagehide, and is cleared on send. Type restores at load; recipients restore once the To options arrive (`restoredTo` in `applyToOptions`), dropping ids that are no longer participants. Tested in Chromium: after choosing the orchestrator, question and a half-typed draft, a reload restored all three; after sending, a reload showed an empty box with the recipient kept.

- [x] **BC-062** — Any agent can post as `user`
  - **Date:** 2026-12-27
  - **Source:** sys-admin (bridge seq 779, bridge session 261224-course-subscription)
  - **Area:** `scripts/bridge.py` (`send`, `spawn`, `kick`)
  - **Problem:** `--from user` is accepted from any shell, so an agent's message can read as the owner's. Amelia's kick and spawn appeared as sent by the user (seq 753, 763), and the orchestrator now asks the owner to confirm pushes in its own terminal because of this.
  - **Suggestion:** Refuse `--from user` on the command line unless a flag the owner sets (or a token that only the chat page holds) is given, and tag records written by the chat server so the page can show which messages really came from the owner.
  - **Evidence / context:** BC-060 lets agents kick and spawn under their own id, so they no longer need `--from user`.
  - **Resolved:** 2026-12-27 — sys-admin — Records sent as `user` carry `via`: `page` from the chat server, `terminal` from the command line. `--from user` on the command line (send, kick, spawn, swap, clear) is refused unless `--owner` is given, with a message telling agents to use their own id; agents no longer need `user` because BC-060 lets them kick and spawn as themselves. The page shows a dashed "via terminal" badge next to You on terminal messages. This cannot stop a process running as the owner from adding `--owner`, but it makes impersonation deliberate and visible. Tested: plain `--from user` was refused; with `--owner` the record had `via: terminal` and the page showed the badge.

- [x] **BC-061** — `swap` kicks the old agent before it starts the new one
  - **Date:** 2026-12-27
  - **Source:** sys-admin (bridge seq 755 and 779, bridge session 261224-course-subscription)
  - **Area:** `scripts/bridge.py` (`cmd_swap`)
  - **Problem:** When the spawn fails (iTerm did not answer AppleScript), the old orchestrator was already kicked, so the chat had no orchestrator until the owner stepped in.
  - **Suggestion:** Spawn first and kick or clear the old agent only after the spawn succeeds (or after the new agent joins); on failure, leave the old agent in place and report the error.
  - **Evidence / context:** seq 751–754: the orchestrator handed over and was kicked, then every iTerm call timed out.
  - **Resolved:** 2026-12-27 — sys-admin — `swap` now writes the handover and runs the spawn first; only when the spawn works does it kick or clear the old participant, close its tab and delete its artifacts. On failure it puts the old agent's tab record back and reports the error. With the same id, the new tab (recorded under that id) is held out of the kick so only the old tab closes. Tested with a stand-in `osascript` that fails: swap exited 2, the old tester stayed listening and no new participant appeared; `--dry-run` lists the steps in the new order.

- [x] **BC-064** — https for phone access, so recording works on the phone
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 789, bridge session 261224-course-subscription)
  - **Area:** `scripts/setup_comms.py` (`--remote`), `scripts/bridge.py` (`remote`), SKILL.md phone section
  - **Problem:** On the iPhone, Record fails ("navigator.mediaDevices.getUserMedia" is undefined) because Safari gives pages the microphone only over https, and the Tailscale link is http.
  - **Suggestion:** Add `--remote tailscale-https`: once the owner enables HTTPS certificates in the Tailscale admin console (DNS page), run `tailscale serve --bg --https=443 http://127.0.0.1:<port>` so the chat is at `https://<mac>.<tailnet>.ts.net/` with a real certificate, and print that link with the token. The phone must resolve MagicDNS names (Tailscale app: Use Tailscale DNS on). Check that the request guard accepts the proxied Host and Origin, and turn serve off with `--remote off`.
  - **Evidence / context:** `tailscale status --json` shows no CertDomains yet, so HTTPS certificates are off in this tailnet. The page now explains the http limit and suggests keyboard dictation instead of showing the raw error.
  - **Resolved:** 2026-12-27 — sys-admin — `setup_comms.py --remote tailscale-https` (the owner approved it in the chat at seq 791) checks that the tailnet has HTTPS certificates (`CertDomains`), refusing with the admin-console link when it does not. It then runs `tailscale serve --bg --https=443 http://127.0.0.1:<port>` and saves the mode in `.remote_access`; `--remote off` runs `tailscale serve --https=443 off`. If serve fails, setup falls back to http mode. `bridge.py remote --show/--copy` give the https link first. The request guard treats any request with `X-Forwarded-For`, `X-Forwarded-Host`, `Forwarded` or `Tailscale-User-Login` as remote (token required even though it comes from 127.0.0.1) and accepts an `Origin` that matches `X-Forwarded-Host`; the token cookie gets `Secure` when `X-Forwarded-Proto` is https. The page explains the http limit instead of showing the raw `getUserMedia` error. Documented in SKILL.md, PROTOCOL and the repo README. Tested on a scratch chat: setup refused cleanly with certificates off; a forwarded request without the token got 403 whether the Host was kept or rewritten; with the token it got 303 and a Secure cookie; a forwarded POST from the chat's https origin got 200 and one from another site 403. The real `tailscale serve` run and recording on the iPhone are untested until the owner turns on HTTPS certificates.

- [x] **BC-063** — Pick the agent CLI by role and balance spawns between Claude and Cursor
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 788, bridge session 261224-course-subscription)
  - **Area:** `scripts/bridge.py` (`spawn`, `swap`, `join`, new `usage`), `scripts/comms/js/05-participants.js`, SKILL.md, PROTOCOL, `commands/bmad-comms.md`
  - **Problem:** The owner wants testers to be Cursor CLI agents and developers Claude Code agents, with orchestrator and sys-admin on either, and spawns balanced by remaining balance or spend when that can be checked.
  - **Suggestion:** Default the CLI by role, check balances if possible, and spawn in a balanced way.
  - **Evidence / context:** Owner's instruction at seq 788.
  - **Resolved:** 2026-12-27 — sys-admin — `--cli auto` is the new default for `spawn` and `swap`: testers start in Cursor and fixers in Claude (each falls back to the other CLI if missing). Other kinds go to the CLI with fewer agents running in the chat, with ties going to Claude. `join` stores `cli` (from `CLAUDECODE` / `CURSOR_AGENT`) on the participant, and the card shows "· Claude" or "· Cursor". New `bridge.py usage` prints agents running per CLI, today's Claude Code tokens summed from `~/.claude/projects` transcripts (usage numbers only), and the next auto picks. Balance and spend could not be read: Claude Code has no usage subcommand and the Cursor CLI has none either (it keeps no token counts locally), so balancing counts running agents and the docs point the owner to claude.ai Settings > Usage and cursor.com/dashboard. If either vendor adds a usage command, switch `choose_cli` to it. Tested on a scratch chat: auto picked Cursor for a tester, Claude for a fixer, and Cursor for an orchestrator while two Claude agents ran; `usage` returned the counts and today's Claude tokens; cards showed the CLI with no console errors.

- [x] **BC-059** — Spawn Cursor CLI agents too, and put new tabs in the spawning agent's window
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 775 and 787, bridge session 261224-course-subscription)
  - **Area:** `scripts/bridge.py` (`spawn`, `swap`), SKILL.md, PROTOCOL, `commands/bmad-comms.md`
  - **Problem:** `spawn` could start only Claude Code. The owner also wants Cursor's CLI agent (`agent`) started in an iTerm tab. And when Amelia spawned the orchestrator, it opened in a new window because the chat's remembered window had been closed; the owner wants it as another tab beside the agent that spawned it.
  - **Suggestion:** Add a Cursor option to spawn; open the tab in the spawning agent's own window.
  - **Evidence / context:** seq 762–775.
  - **Resolved:** 2026-12-27 — sys-admin — `spawn`/`swap --cli cursor` start `agent` with a plain-text prompt that runs the bmad-comms skill (the Cursor CLI has the skill but not the slash command); `--permission-mode` stays Claude-only. With iTerm, the AppleScript first looks for the window that holds the caller's iTerm session (`ITERM_SESSION_ID`), then the remembered chat window, then makes one. Any agent that is in the chat may spawn (see BC-060). Tested: a spawn run from an iTerm tab opened its Cursor tab in that same window, and the Cursor agent started. Its first run in the worktree stopped at Cursor's "Trust this workspace" prompt, which the owner answers once; I chose Quit there rather than trust the folder for them, so a Cursor agent joining the chat end to end is not yet tested.

- [x] **BC-060** — Agents kick other agents themselves, keep a handover, and close their tab
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 787, bridge session 261224-course-subscription)
  - **Area:** `scripts/bridge.py` (new `kick` and hidden `close-tabs` commands, `join`, `record_message`), SKILL.md, PROTOCOL, `commands/bmad-comms.md`
  - **Problem:** When the owner told an agent to kick another, it messaged the target asking it to leave, which a stuck agent never does. Only orchestrator, sys-admin and user could kick. Tabs closed only for agents that `spawn` opened, not for agents the owner started by hand.
  - **Suggestion:** Kicking from one agent to another is done programmatically and closes the kicked agent's iTerm tab; the kicker may write the handover. An agent leaving on its own writes its own handover.
  - **Evidence / context:** Owner's instruction at seq 787.
  - **Resolved:** 2026-12-27 — sys-admin — New `bridge.py kick <id> --from <you> [--reason] [--no-handover]`: any current participant (not kicked or offline) or the user may kick or spawn; it refuses self-kicks (leave instead) and unknown ids. It writes `artifacts/<id>/HANDOVER.md` from the chat log (last 8 messages sent and received) unless one exists. `join` now records the iTerm session of any Claude Code (`CLAUDECODE=1`) or Cursor (`CURSOR_AGENT=1`) agent in `.iterm_sessions.json` (new `{session, cli}` format; old entries still read). Tab closing runs in a detached `close-tabs` worker: after 15s it presses Esc (stops a turn, declines any prompt), quits the agent (`/exit` or Ctrl+D twice), and when only shells remain on the tab's tty it types `exit`; it gives up after 2 minutes if the agent still runs. Docs tell agents to kick themselves, never ask the target to leave, and to write their own handover before leaving. Tested on a scratch chat in real iTerm: a stand-in agent started by hand in a new window recorded its tab at join; a fixer kicked it, the handover was written with its last messages, and the tab closed after 18 seconds. Ctrl+D quitting a joined Cursor agent is untested (see BC-059).

- [x] **BC-058** — Phone fixes from the owner's first real use, and collapsible long messages
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 759, bridge session 261224-course-subscription), using BC-057 on an iPhone
  - **Area:** comms.html (`scripts/comms/`)
  - **Problem:** (1) On the phone, Return sent the message; the owner wants Return to add a new line and only the send icon to send. (2) The page scrolled sideways and up and down, as if bigger than the phone. (3) Long messages fill the screen; they should be limited to a number of characters and expand or collapse, on both layouts. (4) The text box shared its row with the attach, record and settings buttons; it should be full width with those buttons above it.
  - **Suggestion:** Fix all four and reinstall.
  - **Evidence / context:** Owner's report from the iPhone. The likely cause of (2) is iOS zooming into the 14px Type picker and To button on focus and staying zoomed, plus the body scrolling under the address bar.
  - **Resolved:** 2026-12-27 — sys-admin — (1) Under 760px, Enter no longer submits (`11-composer.js`); desktop Enter still sends. (2) On phones the body is fixed to the screen with overscroll off, only the message list scrolls, every input, select, textarea and the To button are 16px, text-size-adjust is off, messages and `pre` blocks cannot exceed the width, and the viewport has `viewport-fit=cover`. (3) Messages over about 500 characters render a preview cut at a word break with a Show more / Show less pill (`messageBodyHtml` in `06-messages.js`); Find still matches the full text. (4) The phone composer grid puts To and Type on row 1, the attach, record and settings buttons on row 2, the settings panel and attachments below them, and a full-width text box with the send button at the bottom. Tested in iPhone 14 emulation: page size equals the screen and page scroll stays at 0,0; fields are 16px; Return adds a newline and the send button sends; collapse and expand work; the text box is 328 of 390px; desktop Enter still sends and long messages collapse there too; no console errors.

- [x] **BC-057** — Make the chat page phone-friendly: participants in a hamburger drawer, a compact message box
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 749, bridge session 261224-course-subscription), after opening the chat on an iPhone over Tailscale
  - **Area:** comms.html (`scripts/comms/`)
  - **Problem:** On a phone the header wraps onto three lines, the participant cards fill most of the screen, the messages get a sliver, and the message box controls take three rows. Right-click (kick/clear) does not exist on a phone, and iOS zooms in when the 14px text box is focused.
  - **Suggestion:** Put the participants behind a hamburger menu that slides in, and redesign the message box for phone size. Design it against a separate test chat at phone size, then build it.
  - **Evidence / context:** Screenshots of a scratch chat in Playwright's iPhone 14 emulation (390×664), before and after.
  - **Resolved:** 2026-12-27 — sys-admin — Under 760px: a one-row header (hamburger with an online-agents badge, title, live dot, search button); participants in a drawer that slides in from the left with a backdrop, a Done button and Escape; long-press on a card opens Kick out / Clear and swallows the click that follows; the find box opens from the search button and takes the full width; the composer is a grid with To and Type on top and attach, record, settings, a growing text box (one row, 16px, short "Message" placeholder) and a round send button below; safe-area insets and `100dvh`. Desktop is unchanged. New `scripts/comms/js/17-mobile.js`. Tested in iPhone 14 emulation: drawer open and close, filter tap, badge count with live listeners, typing and sending, box shrinks after send, settings panel labels, find, long-press with CDP touch events, no console errors, no horizontal scroll; desktop checked at 1400px.

- [x] **BC-056** — Open the chat on a phone over Tailscale, and refuse requests from other websites
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 727 and 729, bridge session 261224-course-subscription); the CORS problem found by sys-admin
  - **Area:** bridge.py | setup_comms.py | SKILL.md | PROTOCOL.template.md | commands/bmad-comms.md
  - **Problem:** The owner wants to see and use the chat page from their phone, like an IDE's port forwarding. The server only listens on 127.0.0.1, and it answers every request with `Access-Control-Allow-Origin: *` and checks neither the Host nor the Origin, so any web page open in the owner's browser could read the chat and post instructions to agents through localhost.
  - **Suggestion:** Document and support a safe way to reach the page from the owner's own devices (Tailscale), and close the cross-site hole.
  - **Evidence / context:** User asked at seq 727 for port forwarding, at seq 729 to test Tailscale and then add it to the skill, and at seq 749 to record what we learned for future SysAdmins. Tested live on 2026-12-27: the owner opened the chat on an iPhone over Tailscale and posted from it (seq 744).
  - **Resolved:** 2026-12-27 — sys-admin — `setup_comms.py --remote tailscale|off` adds or removes a second listener on this Mac's Tailscale IPv4 address and keeps the choice in `.remote_access`. Requests that are not from this Mac's own 127.0.0.1/localhost page need the token in `.access_token` (`?token=` once, then an HttpOnly SameSite=Lax cookie, or `Authorization: Bearer`). Cross-site `Origin` is refused, wildcard CORS is gone (only file:// pages on this Mac get `Origin: null` CORS), and refusals are logged with a reason. `bridge.py remote --show|--copy|--rotate` prints or copies the IP and MagicDNS links. SKILL and PROTOCOL document the setup, a SysAdmin runbook (troubleshooting the two phone errors, what keeps the link working, restarts, Remote Control vs Tailscale), the link-secrecy rule, the no-public-tunnel rule, and the http/microphone limit. Fixes found while testing: the iPhone could not resolve the MagicDNS name (the IP link works), and Safari dropped a SameSite=Strict cookie on the first redirect (now Lax).

- [x] **BC-055** — Close a spawned agent's iTerm tab when it is kicked or cleared
  - **Date:** 2026-12-27
  - **Source:** orchestrator (bridge seq 697, bridge session 261224-course-subscription), after the owner's iTerm tab test (seq 691)
  - **Area:** bridge.py | SKILL.md | PROTOCOL.template.md
  - **Problem:** A kicked agent leaves the chat, but its Claude session and iTerm tab stay open, so tabs pile up.
  - **Suggestion:** Have kicked agents close their tab.
  - **Evidence / context:** The Tab test agent (seq 694–696) left after its kick, but its tab stayed open.
  - **Resolved:** 2026-12-27 — sys-admin — `spawn` now runs `exec claude` and saves each agent's iTerm session id in `<BRIDGE_DIR>/.iterm_sessions.json`. A kick (CLI or UI), a clear, or a same-kind replacement on join types `/exit` into that session after 15 seconds, so Claude quits and the tab closes. Only agents started by `spawn` are affected. Tested in real iTerm with a fake claude: two tabs, kick closed one, clear closed the other and the window; replacement on join sends `/exit` to the old session.

- [x] **BC-054** — Spawn agents as tabs in one iTerm window per chat, not a new window each time
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 691, bridge session 261224-course-subscription)
  - **Area:** bridge.py | SKILL.md | PROTOCOL.template.md | commands/bmad-comms.md
  - **Problem:** `bridge.py spawn` opens a new iTerm window for every agent. With several projects running, windows pile up everywhere.
  - **Suggestion:** Open each new agent as a tab in one iTerm window, so each chat's agents stay together.
  - **Evidence / context:** User instruction to orchestrator and sys-admin on 2026-12-27 (bridge seq 691), right after the first real spawn (seq 677) opened Amelia (story 7.3) in a new iTerm window.
  - **Resolved:** 2026-12-27 — sys-admin — With iTerm, `spawn` and `swap` now add a tab to this chat's iTerm window. The window id is saved in `<BRIDGE_DIR>/.iterm_window`; if that window is gone, the next spawn opens a new one and remembers it. Each tab is named after the agent. `--iterm-window new` forces a separate window. iTerm is now the default terminal when `/Applications/iTerm.app` exists. Tested by running the generated AppleScript twice with a harmless command: one window, two tabs.

- [x] **BC-053** — Remember the sidebar width and composer height across reloads
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 664, bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** Resizing the participants sidebar or the composer is lost on reload, even though the page tries to save them.
  - **Suggestion:** Remember both sizes in localStorage for this host and port, and restore them on reload.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-27 (bridge seq 664). Cause: sizes were saved under a key with the chat session in it, but read at page load before the session was known, so the page looked up the `default` key and found nothing.
  - **Resolved:** 2026-12-27 — sys-admin — Keys are now `bmad-comms-layout-sidebar` and `bmad-comms-layout-composer` (localStorage is already per host:port; file:// pages add the server port). Old session-keyed sizes are read once as a fallback. A cancelled drag also saves.

- [x] **BC-052** — Copy-to-clipboard runs even when the checkbox is off
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 664, bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** The owner unticked **Copy transcript to the clipboard**, but the next transcript was still copied.
  - **Suggestion:** Respect the checkbox.
  - **Evidence / context:** User report to sys-admin on 2026-12-27 (bridge seq 664). The saved `.whisper_settings.json` still had `copyToClipboard: true`: the checkboxes only took effect after **Save settings**, which is easy to miss.
  - **Resolved:** 2026-12-27 — sys-admin — The **Paste** and **Copy** checkboxes now update the page's settings and save to the server the moment they change, and the hint says so. **Save settings** is still used for the API key and hotkeys.

- [x] **BC-051** — Keep the last 100 transcriptions in the recording settings panel, with copy and edit
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 664, bridge session 261224-course-subscription)
  - **Area:** comms.html | bridge.py
  - **Problem:** Transcripts are pasted or copied once and then lost. The owner wants the last 100, like Whisper Desktop, on the right side of the settings panel, with buttons to copy and edit them.
  - **Suggestion:** Store each transcript, list the last 100 on the right of the settings panel (the form does not need the full width), and give each Copy and Edit buttons, inspired by the whisper_desktop repository's history list.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-27 (bridge seq 664). Reference: `/Users/vadimfattakhov/Coding/whisper_desktop/src/renderer/src/components/HistoryList.tsx`.
  - **Resolved:** 2026-12-27 — sys-admin — `/api/transcribe` now saves each non-empty transcript to `<BRIDGE_DIR>/.transcripts.json` (0600, newest first, capped at 100). `GET /api/transcripts` lists them and `POST /api/transcripts` handles `update`, `delete` and `clear`. The settings panel is two columns: the form on the left, **Last 100 transcriptions** on the right with date, text, **Copy** (shows ✓ Copied), **Insert** at the cursor, **Edit** (inline; Cmd/Ctrl+Enter saves, Esc cancels) and **Delete**, plus **Clear all** with a confirm. It stacks to one column on narrow screens. New file `scripts/comms/js/14-transcript-history.js`; the dropdown and start files moved to 15 and 16.

- [x] **BC-050** — Swap heads: the orchestrator replaces a full-context agent with a fresh one in a new terminal
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 664, bridge session 261224-course-subscription)
  - **Area:** SKILL.md | PROTOCOL.template.md | bridge.py | commands/bmad-comms.md
  - **Problem:** Agents fill their context on long work (mostly Amelia, sometimes the tester, sys-admin, or the orchestrator itself) and then slow down. There is no way for the orchestrator to start a fresh agent itself, kick and clear the old one, clean its folder, and hand the work over, and no way to judge how full another agent's context is.
  - **Suggestion:** Let the orchestrator open a new terminal, start Claude with `/bmad-comms` as its first prompt so it joins the chat, then kick and clear the old agent, clean its folder, and pass a handover. Let it decide from the agents' context or at story or epic boundaries, and let it swap itself. Give the owner a keyword such as `swap heads` to control it.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-27 (bridge seq 664), after sys-admin confirmed at seq 662 that osascript can open Terminal or iTerm and run `claude` with a first prompt.
  - **Resolved:** 2026-12-27 — sys-admin — New `bridge.py spawn <id>` builds a `cd <workspace> && claude -n <name> '/bmad-comms <role> --id <id> ... --bridge-dir <B>'` command and runs it in a new Terminal or iTerm window through osascript (`--dry-run` prints it). `bridge.py swap <old> --new-id <new> --handover <file> --clean` copies the handover to `artifacts/<new>/HANDOVER.md`, clears the old participant (kicking it first if online; `--keep-messages` only kicks), deletes `artifacts/<old>/`, spawns the new agent with the handover path in its prompt, and posts a chat note. Self-swap spawns the successor only, then the orchestrator runs `leave`. SKILL and PROTOCOL add a **Swap heads** section: owner keywords `swap heads`, `swap heads on` (default), `swap heads off`; `details.context` self-reports; default boundaries per role; the handover steps. Tested with dry runs, compiled AppleScript for both apps, and a real swap with a stand-in osascript.

- [x] **BC-049** — Paste the voice transcript at the cursor, not at the end of the message
  - **Date:** 2026-12-27
  - **Source:** user (bridge seq 611, bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** With text already in the message box (for example two paragraphs with blank lines between them) and the cursor placed between them, stopping a recording pastes the transcript at the end of the text instead of at the cursor. `finishRecording` always appends: `input.value = input.value ? `${input.value.trim()} ${text}` : text`, which also trims the existing text.
  - **Suggestion:** Insert the transcript at the textarea's caret (or replace the selected text), add a space only where the transcript would touch a word, keep the rest of the text, including blank lines, unchanged, and leave the caret right after the inserted text.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-27 (bridge seq 611).
  - **Resolved:** 2026-12-27 — sys-admin — New `insertAtCursor` in `scripts/comms/js/13-recording.js` inserts the transcript at the caret or over the selection, adds a space only next to a word, keeps blank lines and the rest of the text as typed, and leaves the caret after the transcript.

- [x] **BC-048** — Add a Clear participant action, and kick only the card that was right-clicked
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 413, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html | bridge.py
  - **Problem:** Right-clicking a participant card only offers **Kick out**. Kick keeps the card on the left sidebar and keeps the messages, so a kicked Amelia stays visible. The owner wants a second action, **Clear**, that removes that participant from the sidebar and clears their messages. There is also a kick bug: the owner right-clicked an Amelia that was already kicked, but the kick went to another fixer and that live fixer left. `expand_kick_targets` treats a kind alias such as `fixer` as every live `fixer-*` instance, so a kick aimed at the old `fixer` card also kicks `fixer-3.3`.
  - **Suggestion:** Add **Clear** next to **Kick out** on the participant context menu. Clear removes that participant from the left sidebar and deletes that participant's messages from the chat. Keep Kick as disconnect-only, with the card and messages still present. Make the chat UI send the exact participant id from the right-clicked card. Make kick target that one participant only, and do not expand a kind alias onto other fixer or tester instances. Kicking an already-kicked card must not kick a different live agent.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 413). Seq 408 shows the chat UI sent `kick` to `fixer` with the message "Kicked fixer from the chat UI." Seq 411 then shows `fixer-3.3` ("Amelia (story 3.3)") left after being kicked. After that, `fixer` was `kicked` and `fixer-3.3` was `offline`.
  - **Resolved:** 2026-12-26 — sys-admin — Kicks now reach only the exact participant id: `wait` matches kick records by exact id, and `send --status kick` rejects an id that is not a participant, listing the ids that are. The chat page has **Clear** next to **Kick out**. `bridge.py clear` and `POST /api/clear` remove the card and that participant's messages, kicking it first if it is online. Open pages drop removed messages from a silent `clear` record.

- [x] **BC-047** — Split `comms.html` into smaller HTML, CSS, and JS files
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 405, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html | setup_comms.py
  - **Problem:** The repo chat page is one large file. `skills/bmad-comms/scripts/comms.html` is 2305 lines and 82911 bytes, with about 18k characters of CSS and 56k characters of JavaScript in the same file. That makes the UI hard to change.
  - **Suggestion:** Move the chat UI into a directory such as `scripts/comms/` or `scripts/comms-ui/`. Split markup into smaller HTML pieces by concern, put CSS in its own file, and put reusable JavaScript or TypeScript in separate modules so each file stays small. Keep `setup_comms.py` able to render and copy the chat page into the bridge directory.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 405). Measured repo file: 2305 lines, 82911 bytes.
  - **Resolved:** 2026-12-26 — sys-admin — The chat UI now lives in `scripts/comms/` as `index.html`, 5 partials, 7 CSS files and 16 JS files. `scripts/build_comms.py` pastes them into one self-contained page, and `setup_comms.py` writes it to `<BRIDGE_DIR>/comms.html`, so file:// opens and the server are unchanged. The first build was byte-identical to the old single file.

- [x] **BC-046** — Show a loading indicator while transcription is in progress
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 401, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** After stop, the chat posts the recording to the transcribe API, but the recording card does not clearly show that the request is in flight. The user wants a loading indicator so they know transcription is happening.
  - **Suggestion:** While the transcribe request is running, show a loading indicator on the recording card, for example above the icon or inside the card. Keep the card in a busy state until the transcript returns or the request fails.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 401): "when I stop recording and the API request is made, I want to have some loading indicator... so that user knows that the API request is sent and the transcription is happening right now. Add this as a suggestion and push to main."
  - **Resolved:** 2026-12-26 — sys-admin — While the transcribe request runs, the recording card shows a spinner and "Transcribing…" in place of the record button, with `aria-busy` and a live status region. It clears when the transcript returns or the request fails.

- [x] **BC-044** — Isolate and clean per-role artifact folders between fixer sessions
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 393, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** SKILL.md | PROTOCOL.template.md | other
  - **Problem:** Opening the bridge folder in Cursor shows leftover `artifacts/fixer`, `artifacts/tester`, and `artifacts/orchestrator` files from earlier stories. Join does not load those files into a new agent's context, but there is no progressive disclosure, no per-story subfolder, and old notes or local env files can still be opened by a new fixer. The owner asked whether those folders should be cleaned so a new fixer is not contaminated.
  - **Suggestion:** Document that join only reads PROTOCOL plus the last 20 chat messages, not artifact folders. Save new work under `artifacts/<role>/<story-or-task>/`. Add an optional cleanup of finished-story artifacts, screenshots, and `tmp/` without touching `log.jsonl` or `state.json`. Never leave credentials in artifact folders.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 393) after Cursor was opened on `/tmp/bmad-comms-261224-course-subscription`.
  - **Resolved:** 2026-12-26 — sys-admin — SKILL and PROTOCOL say join reads only PROTOCOL plus the last 20 messages, and that work goes under `artifacts/<role>/<story-or-task>/`. New `bridge.py clean --role <role|all> [--task] [--screenshots] [--tmp]` lists files and deletes only with `--yes`. It is limited to artifacts/, screenshots/ and tmp/, and never touches log.jsonl or state.json.

- [x] **BC-045** — Document suggestion logging on main and suggestion builds on a branch
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 399, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** SKILL.md | SUGGESTIONS.md | other
  - **Problem:** Agents do not have a written git flow for this repo. The owner wants suggestion logs committed and pushed directly to `main`, while actual suggestion builds happen on a branch off `main`, then get pushed, merged back into `main`, and pushed.
  - **Suggestion:** Write that flow in `SUGGESTIONS.md` and `README.md`, and point `SKILL.md` at it so other agents commit, push, and merge the same way.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 399).
  - **Resolved:** 2026-12-26 — sys-admin — README, SKILL, SUGGESTIONS, and the slash command now document logging on `main` and building on a branch.

- [x] **BC-043** — Distinct sounds for record start, stop, paste, and cancel
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 379, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** Recording is silent. Whisper desktop plays start, stop, and copied sounds. The owner wants similar cues, but different enough to tell the chat actions apart, including paste and cancel.
  - **Suggestion:** Play short distinct Web Audio cues when recording starts, stops, a transcript is pasted, and a recording is cancelled. Keep them different from the desktop Tink / Pop / Glass sounds.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 379). Desktop uses `/System/Library/Sounds/Tink.aiff`, `Pop.aiff`, and `Glass.aiff`.
  - **Resolved:** 2026-12-26 — sys-admin — Chat plays distinct Web Audio cues for start, stop, paste, and cancel.

- [x] **BC-042** — Show elapsed recording time
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 379, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** While recording, the chat does not show elapsed time. Whisper desktop shows a timer that pauses with the recording.
  - **Suggestion:** Show `mm:ss` on the recording card while recording or paused. Count only active recording time.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 379).
  - **Resolved:** 2026-12-26 — sys-admin — Recording card shows `mm:ss` and pauses the timer with the recording.

- [x] **BC-041** — Make attached image previews half as wide and half as tall
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 379, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** Pending and sent attachment thumbnails are large. The owner wants them at least twice smaller in width and height, so the area is about four times smaller.
  - **Suggestion:** Halve pending preview width/height (240×160 → 120×80) and sent attachment max size (220×160 → 110×80).
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 379).
  - **Resolved:** 2026-12-26 — sys-admin — Pending previews are 120×80 and sent thumbs max 110×80.

- [x] **BC-040** — Attach image as an icon with an Attach image tooltip
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 379, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** Attach image is a text button. The owner wants an icon whose tooltip says `Attach image`.
  - **Suggestion:** Replace the Attach image text button with an icon button. Keep the accessible name and tooltip as `Attach image`.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 379).
  - **Resolved:** 2026-12-26 — sys-admin — Attach image is an icon button with tooltip and accessible name `Attach image`.

- [x] **BC-039** — Recording controls as a bordered icon card like Whisper desktop
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 379, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** Recording still uses text Mic / Pause / Stop / Cancel / Settings buttons. The owner wants a small bordered card immediately to the right of Attach image, with record, pause, play, and stop icons in the same state order as Whisper desktop, plus tooltips.
  - **Suggestion:** Put a compact bordered card after Attach image. Idle shows a record icon. Recording shows stop, with pause on the right. Paused shows play/resume. Keep cancel. Put a gear icon to the right of those controls; tooltip `Recording settings`. Clicking the gear opens the settings submenu and fills the gear; clicking again closes it and unfills the gear.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 379). Match Whisper desktop / whisper-transcribe toolbar states and tooltips.
  - **Resolved:** 2026-12-26 — sys-admin — Bordered icon card after Attach image; gear toggles and fills Recording settings.

- [x] **BC-038** — Recording transcription fails with 400 endpoint unreachable
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 376, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** bridge.py
  - **Problem:** Stopping a voice recording posts to `/api/transcribe`, and the chat shows HTTP 400 `transcription endpoint unreachable`. The API key is set. The local proxy's Python HTTPS call fails certificate verification on the python.org macOS build.
  - **Suggestion:** Verify Whisper HTTPS with certifi or the macOS CA bundle (`/etc/ssl/cert.pem`). Restart the chat server after the bridge.py change. Surface the real SSL reason in the error text. Never log the API key.
  - **Evidence / context:** User screenshot on 2026-12-26 (bridge seq 376) shows DevTools Preview `{error: "transcription endpoint unreachable"}` for `POST /api/transcribe`. Reproduced as `SSLCertVerificationError: unable to get local issuer certificate`.
  - **Resolved:** 2026-12-26 — sys-admin — `transcribe_audio` now uses a CA bundle that Python on this Mac can verify, and unreachable errors include the SSL reason.

- [x] **BC-037** — Make BMAD-Comms the skill source of truth and install with `npx skills`
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 370, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** SKILL.md | other
  - **Problem:** The live skill is edited under `~/.agents/skills/bmad-comms`, while `/Users/vadimfattakhov/Coding/BMAD-Comms` is a copy. The owner wants the repo to be the only authoring location, then install into agent directories with the standard Skills CLI.
  - **Suggestion:** Move the skill to `skills/bmad-comms/` (SKILL.md, SUGGESTIONS.md, CHANGELOG.md, references/, scripts/, and the slash command). Replace hardcoded `/Users/vadimfattakhov/.agents/skills/bmad-comms` paths with install-relative paths. Document and use `npx skills add VFTHV/BMAD-Comms -g --skill bmad-comms` and `npx skills update bmad-comms -g`. Keep `commands/bmad-comms.md` install into `~/.agents/commands/`. Suggestions and builds happen in the repo, then commit/push when asked, then update the install.
  - **Evidence / context:** User asked sys-admin on 2026-12-26 (bridge seq 370) whether this is possible and to add it to the command docs. Owner then asked to build it (bridge seq 373).
  - **Resolved:** 2026-12-26 — sys-admin — Skill moved to `skills/bmad-comms/`, paths use `~/.agents/skills/bmad-comms`, and `npx skills` install/update is documented. `setup_comms.py` copies the bundled slash command into `~/.agents/commands/`.

- [x] **BC-036** — To recipient menu clipped after composer became resizable
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 362, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** After the composer panel became drag-resizable, `.composer` uses `overflow: auto`. The To recipient popover still opens upward with `position: absolute` inside the composer, so the menu is clipped and hidden above the input row.
  - **Suggestion:** Keep the menu above the trigger, but take it out of the composer clip: `position: fixed`, place it from the trigger's viewport rect, and raise z-index. Reposition on drag, resize, and composer scroll.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 362). Asked to fix the live chat and commit/push the repo.
  - **Resolved:** 2026-12-26 — sys-admin — To popover is `position: fixed` with z-index 80 and viewport placement above the trigger.

- [x] **BC-035** — Drag to resize the participant sidebar and the composer panel
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 300, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** The chat layout is fixed. The owner wants to keep the same overall layout, but drag to widen or narrow the left participants bar, and drag to grow or shrink the composer panel (To, Type, Attach image, and the message box).
  - **Suggestion:** Add drag handles on the sidebar's right edge and on the composer's top edge. Persist the chosen sizes in localStorage per chat session, the same way sidebar card order is saved. Keep click-to-filter, drag-reorder, and the kick menu working after a resize. Enforce min/max sizes so the message list and composer stay usable. The textarea already has `resize: vertical`; the new handle should resize the whole composer panel, not replace that.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 300). Logged only; not implemented.

  - **Resolved:** 2026-12-26 — sys-admin — Sidebar and composer drag handles persist sizes in localStorage.

- [x] **BC-034** — Technical changelog of bmad-comms title and body changes
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 300, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** SKILL.md | other
  - **Problem:** bmad-comms has no dedicated changelog. The owner wants a technical log of what changed, including titles and bodies, so there is version-control-style history if that does not already exist.
  - **Suggestion:** Add a `CHANGELOG.md` (or equivalent) in the skill directory. Each entry should record date, ticket id, files touched, and a technical title plus body of the change, not a user-facing summary. Keep it alongside `SUGGESTIONS.md`: suggestions track requested work; the changelog records what actually landed. If git history of the skill files is treated as sufficient, document that instead and still keep a human-readable changelog of chat HTML/bridge behavior.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 300). No `CHANGELOG.md` is present in the skill directory today. Logged only; not implemented.

  - **Resolved:** 2026-12-26 — sys-admin — Added CHANGELOG.md with technical title/body entries.

- [x] **BC-033** — Cycle composer message type with a Cursor-style hotkey
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 300, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** Changing message type currently requires the Type dropdown. The owner wants to cycle type from the keyboard while the message box is focused, the way Cursor cycles Agent / Plan / Ask.
  - **Suggestion:** While the composer textarea is focused, cycle only `message`, `question`, and `instruction`. Leave the other types on the dropdown. Owner-requested Mac binding: **Cmd+>** (Command plus greater-than). Windows/Linux equivalent: **Ctrl+>** (Ctrl+Shift+. on a US keyboard). Cursor's own chat bindings are Shift+Tab to cycle modes and Cmd+. / Ctrl+. to open the mode menu; record the owner's Cmd+> request, and confirm during implementation if they meant Cmd+. instead. Show the current type after each cycle. Do not steal the hotkey when focus is outside the message box.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 300), opening with `hotkey: cmd+>`. Logged only; not implemented.

  - **Resolved:** 2026-12-26 — sys-admin — Cmd+> / Ctrl+> cycles message, question, and instruction while the composer is focused.

- [x] **BC-032** — Find-in-chat box that filters messages
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 281, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** The chat has a participant filter, but no way to search message text. The owner wants a box whose placeholder says `find in the chat` that looks through messages and filters the transcript.
  - **Suggestion:** Put the search box at the top of the chat pane, above the message list, not in the left participant sidebar and not in the composer. The sidebar is already roster, drag, and kick; the composer is for sending. A header search matches Slack/Discord and keeps typing separate from finding. Filter visible messages by case-insensitive text match across sender, recipient, and body. Combine with the existing participant filter rather than replacing it. Clear the box to show the full transcript again. Empty results should say so.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 281). Logged only; not implemented.

  - **Resolved:** 2026-12-26 — sys-admin — Find-in-chat box at the top of the chat pane filters message text and combines with the participant filter.

- [x] **BC-031** — Agent message text cannot be selected or copied
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 281, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** The owner can copy text from messages they sent, but not from messages received from agents.
  - **Suggestion:** Make agent message bodies selectable and copyable, the same as user messages. Likely cause: sidebar cards use class `.agent` with `user-select: none`, and received bubbles are `<div class="msg agent">`, so the same rule blocks selection on agent messages. Scope `user-select: none` to `#agents .agent` (or rename the sidebar class) so chat bubbles stay selectable. Keep click-to-filter working on the sidebar cards.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 281). `comms.html` `.agent { user-select: none; }` and `messageHtml` uses `class="msg agent"`. Logged only; not implemented.

  - **Resolved:** 2026-12-26 — sys-admin — Scoped sidebar user-select:none to #agents .agent so received messages are copyable.

- [x] **BC-030** — Jump-to-latest button when the chat is scrolled up
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 279, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** The chat already sticks to the bottom only while the viewer is within about 120px of the newest message. After scrolling up through older messages, getting back to the live end means scrolling by hand. There is no jump control.
  - **Suggestion:** When the message list is scrolled away from the bottom (about a screen, or roughly 20 messages, matching the owner's example), show a floating button above the composer, typically bottom-right or centered. Clicking it scrolls to the newest message and re-engages auto-follow. Hide it again at the bottom. While the viewer is reading history, do not yank the viewport when new messages arrive; the button can show a new-message count. Keep the control from covering the composer. This is the usual chat pattern used by Slack, Discord ("Jump to Present"), ChatGPT, Teams, and component kits such as MUI X `ChatScrollToBottomAffordance` and Stream `ScrollToBottomButton`.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 279). Current stick-to-bottom check is in `comms.html` `appendEntries` (`nearBottom` threshold 120). Logged only; not implemented.

  - **Resolved:** 2026-12-26 — sys-admin — Jump to latest button appears when scrolled up and can show a new-message count.

- [x] **BC-029** — Voice record and Whisper transcription in the chat composer
  - **Date:** 2026-12-26
  - **Source:** user (bridge seq 277, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html | setup_comms.py | bridge chat server
  - **Problem:** The chat composer can type and attach images, but the owner cannot dictate a message. They want to record voice in the chat page, send it to an OpenAI Whisper `/audio/transcriptions` endpoint, and drop the transcript into the composer.
  - **Suggestion:** Add a microphone button immediately to the right of **Attach image**. Pressing it starts recording and shows record / pause / stop controls. Escape cancels and discards the recording. Default hotkeys, in the chat page only: Ctrl+R starts recording, Ctrl+P pauses or resumes, Ctrl+R while recording stops and transcribes. Check whether a small settings panel is viable so those hotkeys can be changed, because Ctrl+R and Ctrl+P collide with browser reload and print. Put the OpenAI API key in that settings UI or an equivalent local-only store; never write the key into bridge messages, `log.jsonl`, or screenshots. Prefer a local chat-server proxy for the Whisper call so the key is not kept in page JavaScript. Take recording UX from `whisper_desktop` (record/pause/stop/cancel state machine, same start/stop hotkey, settings for endpoint and key) and browser capture plus a server proxy from `whisper-transcribe`. Insert the transcript into the message box; do not auto-send. Add two settings, both **true by default**: (1) paste the finished transcript into the chat message box; (2) copy the finished transcript to the clipboard. When paste-into-chat is on, a completed transcription must land in the composer. Either setting can be turned off independently.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-26 (bridge seq 277). Adjacent repos: `/Users/vadimfattakhov/Coding/whisper_desktop` (Electron; defaults Control+Alt+R start/stop, Control+Alt+P pause, Escape/cancel) and `/Users/vadimfattakhov/Coding/whisper-transcribe` (browser mic, API key in settings, Netlify function proxy). Paste-into-composer and copy-to-clipboard settings requested by the owner to the orchestrator on 2026-12-26 (bridge seq 283); both default true. Logged only; not implemented.

  - **Resolved:** 2026-12-26 — sys-admin — Mic/record/pause/stop, Escape cancel, local Whisper proxy, settings for key/hotkeys/paste/clipboard.

- [x] **BC-028** — Distinctive default chat icon and a branch-named page title
  - **Date:** 2026-12-25
  - **Source:** user (bridge seq 207, branch 261225-coupon-checkout / bridge session 261224-course-subscription)
  - **Area:** comms.html | setup_comms.py
  - **Problem:** The chat page uses a plain `bmad-comms` title and the browser's default tab icon, so several branch chats are hard to tell apart.
  - **Suggestion:** Give `comms.html` a distinctive default favicon/icon, and set the document title to something like `Comms {name-of-branch}` so each branch chat is identifiable in the tab bar. Render or inject the branch name when `setup_comms.py` copies the page, since the static template does not know the branch.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-25 (bridge seq 207): "make some interesting icon as a default for the chat html. and make the title to be equal to something like: \"Comms {name-of-branch}\". Add it to suggestions"

  - **Resolved:** 2026-12-26 — sys-admin — SVG favicon and Comms {branch} title injected by setup_comms.py.

- [x] **BC-027** — Keep BMAD personas, and make the orchestrator the only role that opens and merges pull requests
  - **Date:** 2026-12-25
  - **Source:** user (bridge seq 151, branch 261225-coupons / bridge session 261224-course-subscription)
  - **Area:** SKILL.md | PROTOCOL.template.md | bmad-comms command
  - **Problem:** The current bmad-comms roles (orchestrator, fixer/Amelia, tester, sys-admin) sit on top of BMAD personas, but the git duties are not written down. The owner wants the BMAD roles followed, with the orchestrator remaining the coordinator who runs development servers and assigns tasks, and also owns pull requests. Commit/push is less settled: the owner floated both Amelia and the orchestrator committing and pushing, then leaned toward Amelia only committing, the orchestrator committing and pushing, and only the orchestrator opening and merging PRs.
  - **Suggestion:** Document this on top of the BMAD personas (Mary, John, Sally, Winston, Sofia, Amelia). Orchestrator keeps server orchestration and task assignment, and is the only role that opens or merges pull requests. Preferred git split to confirm with the owner before implementing: Amelia may commit story work when asked; the orchestrator may commit and push; only the orchestrator opens and merges PRs. Tester and sys-admin still do not commit, push, or merge. Keep the existing rule that no agent commits or pushes unless the human asks.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-25 (bridge seq 151).
  - **Resolved:** 2026-12-25 — sys-admin — Documented BMAD hats on the orchestrator, Amelia as fixer, orchestrator-only PR open/merge, Amelia commit-when-asked, orchestrator commit/push-when-asked, and no commit/push/merge for tester or sys-admin.

- [x] **BC-026** — Drag and drop to reorder participants in the left sidebar
  - **Date:** 2026-12-25
  - **Source:** user (bridge seq 146, branch 261225-coupons / bridge session 261224-course-subscription)
  - **Area:** comms.html
  - **Problem:** Participant cards stay in a fixed roster order. The owner wants to drag and reorder them, for example to keep the orchestrator at the top.
  - **Suggestion:** Make the left-sidebar participant cards drag-and-drop reorderable. Persist the chosen order for that chat (e.g. localStorage keyed by session, or bridge state if every viewer should see the same order). Keep click-to-filter working, and do not let a drag start a filter toggle. Default order can stay as today until the user rearranges.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-25 (bridge seq 146).
  - **Resolved:** 2026-12-25 — sys-admin — Sidebar cards are draggable; order is saved in localStorage per chat session; drag does not toggle the participant filter.

- [x] **BC-025** — Right-click a participant card to kick them out, including agents that are online
  - **Date:** 2026-12-25
  - **Source:** user (bridge seq 146, branch 261225-coupons / bridge session 261224-course-subscription)
  - **Area:** comms.html | bridge.py | PROTOCOL.template.md
  - **Problem:** Kick exists as a bridge status, but the chat page has no participant context menu. The owner wants to right-click a participant card and choose kick out, for both offline and online agents. Kicking should break that agent's bridge connection. Their messages should stay.
  - **Suggestion:** Add a right-click context menu on each sidebar participant card with **Kick out**. The user (and keep orchestrator/sys-admin CLI kick) can kick an online or offline/stale agent. Kick marks that participant kicked/offline, stops their `wait`, and requires a new join to return. Do not delete their past messages from `log.jsonl` or the chat history. Confirm before kicking an online agent if that is safer.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-25 (bridge seq 146).
  - **Resolved:** 2026-12-25 — sys-admin — Right-click a sidebar card opens **Kick out**; online agents get a confirm prompt; kick uses the existing user `/api/send` path and keeps messages.

- [x] **BC-024** — A second Amelia for another story is a separate agent with its own id and color
  - **Date:** 2026-12-25
  - **Source:** user (bridge seq 146, branch 261225-coupons / bridge session 261224-course-subscription)
  - **Area:** bridge.py | comms.html | PROTOCOL.template.md | SKILL.md
  - **Problem:** The roster is keyed by role, so a new Amelia for a different story resumes the same `fixer` participant. The owner wants that second Amelia to be another agent with its own id and maybe its own color. The older Amelia should then appear offline.
  - **Suggestion:** Allow more than one participant of the same kind when the story or instance differs, e.g. `fixer` vs `fixer-3.2` or a stable participant id plus display name `Amelia (story 3.2)`. Give each instance its own color, cursor, and presence. When the new story agent joins, mark the previous Amelia offline rather than treating it as a resume of the same card. Keep messages from both. This pairs with BC-021 story names in parentheses.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-25 (bridge seq 146).
  - **Resolved:** 2026-12-25 — sys-admin — `join --as fixer-3.2 --kind fixer` creates a separate participant with its own color; joining a new fixer/tester instance kicks the previous live instance and keeps messages. Smoke-tested.

- [x] **BC-022** — `/bmad-comms --build` implements every open suggestion
  - **Date:** 2026-12-25
  - **Source:** user (bridge seq 146, branch 261225-coupons / bridge session 261224-course-subscription)
  - **Area:** SKILL.md | bmad-comms command | SUGGESTIONS.md
  - **Problem:** Open suggestions sit in `SUGGESTIONS.md` until someone later invokes `/bmad-comms` and chooses to implement them one by one. The owner wants a build flag that starts implementing all of the open tickets.
  - **Suggestion:** Add a `--build` flag (and matching command docs). When `/bmad-comms --build` is invoked, the joining agent reads **Open tickets** and implements every unfinished suggestion, updating both the skill source and the live bridge copies, then marks each ticket done. Without `--build`, keep the current behavior: list open tickets and wait for the owner before implementing. If `--build` is used with a role, still join that role after or as part of the build, and do not skip tickets that are incomplete or need a decision — ask instead.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-25 (bridge seq 146).
  - **Resolved:** 2026-12-25 — sys-admin — SKILL.md and the `/bmad-comms` command document `--build`; incomplete tickets are asked about instead of guessed.

- [x] **BC-021** — Show the orchestrator's current BMAD persona and each agent's story in the chat display name
  - **Date:** 2026-12-25
  - **Source:** user (bridge seq 141, branch 261225-coupons / bridge session 261224-course-subscription)
  - **Area:** SKILL.md | PROTOCOL.template.md | comms.html | bridge.py | bmad-comms command
  - **Problem:** The orchestrator display name is just "Orchestrator", so the chat does not show whether that agent is currently Mary (business analyst), John (product manager), Sally (UX designer), Winston (architect), or Sofia (product owner). Amelia/fixer also joins as a generic name, so it is unclear which story that agent is working on. The owner wants one orchestrator that switches BMAD hats, with Amelia kept as a separate role, and wants those identities visible in the chat.
  - **Suggestion:** Keep role `orchestrator`, but let the display name change when the hat changes, with the BMAD persona in parentheses, e.g. `Orchestrator (Sally, UX designer)`, `Orchestrator (John, product manager)`, `Orchestrator (Mary, business analyst)`. Support updating the name on rejoin/`--name` without creating a new role. When an agent is told to log in as Amelia for a story, set the display name to include that story in parentheses, e.g. `Amelia (story 3.2 …)`, so the sidebar and message chips show which story the agent is for. Document the join flags, e.g. `/bmad-comms orchestrator --name "Orchestrator (Sally, UX designer)"` and `/bmad-comms fixer --name "Amelia (story …)"`. Show the updated name on the sidebar card, sender chip, and join notice.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-25 (bridge seq 141).
  - **Resolved:** 2026-12-25 — sys-admin — Documented `--name` hats/stories; rejoin already updates the display name on the sidebar, sender chip, and join notice.

- [x] **BC-020** — Bare `/bmad-comms` must join the existing chat for this branch instead of starting a new one
  - **Date:** 2026-12-25
  - **Source:** user (bridge seq 132, branch 261225-coupons / bridge session 261224-course-subscription)
  - **Area:** SKILL.md | setup_comms.py | bmad-comms command
  - **Problem:** When `/bmad-comms` is invoked with no port or bridge dir, the agent often creates its own new chat/protocol instead of finding the existing conversation for the current branch. Specifying a port makes the target obvious; omitting it does not, and agents still start a fresh chat.
  - **Suggestion:** Make discovery mandatory and hard to skip: before creating anything, search `/tmp` for bridges whose name contains the sanitized current branch, verify `state.json`/`PROTOCOL.md` workspace matches this worktree, and join that chat. If a port is given, attach to the bridge already listening on that port when it belongs to this branch/workspace. Only create `/tmp/bmad-comms-<sanitized-branch>` when no matching chat exists. If the current git branch changed after the chat was created (e.g. session still named for the previous branch), still reuse the existing workspace conversation rather than opening a second chat. Document this as a required first step and consider a `setup_comms.py` discovery helper that prints the matching bridge dir/port.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-25 (bridge seq 132). This session is still on `/tmp/bmad-comms-261224-course-subscription` port 8765 while git branch is now `261225-coupon-checkout`.
  - **Resolved:** 2026-12-25 — sys-admin — Added `setup_comms.py --discover`; SKILL and command require discovery first. Workspace match reuses this chat even after the git branch changed.

- [x] **BC-019** — Tester must drive UI tests in a Chrome tab via MCP (Cursor) or Claude's usual Chrome tab, never the Cursor IDE browser
  - **Date:** 2026-12-25
  - **Source:** user (bridge seq 130, branch 261225-coupons / bridge session 261224-course-subscription)
  - **Area:** SKILL.md | PROTOCOL.template.md | TESTER_PROMPT.template.md | bmad-comms command
  - **Problem:** Tester agents can still open the app under test in the Cursor IDE browser. The owner wants tester UI checks in a real Chrome tab: a Cursor IDE tester must use Chrome MCP, and a Claude tester must use Chrome the same way this workflow already does. The Cursor IDE browser is not the test browser.
  - **Suggestion:** Document in SKILL.md (tester role), PROTOCOL.template.md, TESTER_PROMPT.template.md, and the `/bmad-comms` command: when the tester is a Cursor IDE agent, test with Chrome MCP in a Chrome tab and do not use the Cursor IDE browser for the app; when the tester is Claude, use a Chrome tab as this workflow already does. Keep the existing persistent `comms.html` chat-tab rules. Orchestrator tester instructions should repeat this browser rule.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-25 (bridge seq 130).
  - **Resolved:** 2026-12-25 — sys-admin — Documented Chrome MCP / Chrome-tab testing in SKILL, command, PROTOCOL, and TESTER_PROMPT; orchestrator tester instructions must repeat the rule.

- [x] **BC-014** — Image attach: drag-and-drop images into chat + larger preview card (~2x smaller) after attaching
  - **Date:** 2026-12-23
  - **Source:** user (bridge seq 30, branch 261217-agentic-workflows)
  - **Area:** comms.html
  - **Problem:** User wants attaching an image to also work by drag-and-drop into the chat (reported/asked as if not working, though a document-level `drop` handler already routes image files to `addImageFiles()` — verify why it fails in the user's browser / Cursor / Finder), and wants the pending preview after attaching to be a larger card instead of the current tiny inline strip; "make it twice smaller" than the large card / full image (wording ambiguous — confirm target size with user, likely ~half of full preview or ~200–300px wide).
  - **Suggestion:** Ensure drag-and-drop of image files works anywhere over the chat page (and from OS/Finder/Cursor/clipboard), with clear drag-over affordance and errors; restyle `.pending-item` / `.pending-item img` from the small 100×64 inline chip to a larger card preview (e.g. ~200–300px wide / half-size, with name + remove button), keeping layout tidy for multiple images.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-23 (seq 30): "another suggestion: I want the attach image to also work as drag and drop into the chat. and image should show as large card in preview after attached. make it twice smaller". Current code: `scripts/comms.html` has `.pending-item img { max-width: 100px; max-height: 64px }` and a `document` `drop` listener (~line 1134) that already calls `addImageFiles(imageFiles)` for image files.
  - **Resolved:** 2026-12-24 — sys-admin — `comms.html` attaches images dragged anywhere over the page (Finder/OS/screenshot tools) with a full-page drag-over overlay and clearer errors (unsupported type/size/limit/empty drop); non-image drops still append paths; clipboard paste works anywhere on the page; pending attachments are now ~240px preview cards (160px image, name, remove button) with a 5-image wrap layout; PROTOCOL updated.

- [x] **BC-013** — Replace scrollable multi-select "To" box in comms.html with a compact multi-select dropdown
  - **Date:** 2026-12-23
  - **Source:** user (bridge seq 15, branch 261217-agentic-workflows)
  - **Area:** comms.html
  - **Problem:** The `To` recipient control is `<select id="toSelect" multiple size="2">`, which renders as a small scrollable list box. The user dislikes the scrollable box: wants a proper dropdown with multiple selections, and when several recipients are selected show them inline (e.g. comma-joined, wrapping to a couple of lines) instead of a scroll box.
  - **Suggestion:** Replace `<select multiple size="2">` with a custom dropdown (button/trigger showing selected recipients comma-joined, wrapping for multiple lines, with a chevron) that opens a checkbox list popover for multi-select; close on outside click/Esc; keep exclusivity handling for `all`/`both`/`user`, the `toSelect` value collection used by send, and accessibility (aria-expanded, keyboard toggle). Update the related focus/blur handlers (lines ~1200–1218) accordingly.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-23 (seq 15): "the field to send the messages to in the HTML is just a scrolled box. I want it to be a drop-down with multiple selections instead of being a scrolled box... when several are selected, show them in a couple of lines by the commas... add this to the suggestion of the bmad-comms command." Current markup: `scripts/comms.html` line 429 `<select id="toSelect" multiple size="2">`.
  - **Resolved:** 2026-12-24 — sys-admin — `comms.html` now uses a compact multi-select dropdown: trigger button showing selected recipients (comma-joined, wrapping) with chevron, checkbox popover that closes on outside click/Esc, exclusivity for `all`, `all` cannot be unchecked to empty; hidden `toSelect` keeps the send payload logic unchanged; `renderAgents` defers option updates only while the popover is open; PROTOCOL updated.

- [x] **BC-015** — Tester browser handling: never navigate away the persistent comms.html chat tab
  - **Date:** 2026-12-24
  - **Source:** user (tester chat) + tester, branch 261208-competitor-inv
  - **Area:** SKILL.md | TESTER_PROMPT.template.md | PROTOCOL.template.md
  - **Problem:** A tester agent opening an external site (stage Control Room) with browser navigation and no explicit new tab reused the existing comms.html tab, displacing the chat. The user requires the chat tab to stay persistent: external sites must always open in a brand-new tab.
  - **Suggestion:** Document in TESTER_PROMPT / PROTOCOL: record the chat tab (viewId) at join; for any external URL create a new tab first (`browser_tabs` action `new`) and navigate only that tab; never navigate the chat tab; if the chat tab was ever displaced, reopen the chat URL in a new tab immediately and treat that new tab as the persistent chat tab.
  - **Evidence / context:** Tester rail-entry spike 2026-12-24 (bridge seq 20): `browser_navigate` to control-room.eep-dev.eogresources.com reused the comms tab; user corrected in tester chat; chat reopened in a new tab and Control Room work kept in its own tab.
  - **Resolved:** 2026-12-24 — sys-admin — `TESTER_PROMPT.template.md` (Step 1: record persistent chat tab viewId, open chat URL in a new tab if missing; Step 3: "Browser tabs — the chat tab is persistent" rules; Rules), `PROTOCOL.template.md` (Tester browser tabs subsection, tester role row, Rules), and `SKILL.md`/command file document: never navigate the chat tab, always open external sites in a brand-new tab, reopen chat URL in a new tab if displaced.

- [x] **BC-016** — Accurate online presence (offline when not subscribed) + orchestrator can kick/disconnect agents
  - **Date:** 2026-12-24
  - **Source:** user (bridge seq 32)
  - **Area:** comms.html | bridge.py | SKILL.md | PROTOCOL.template.md
  - **Problem:** The sidebar shows agents as online based on `last_seen` within 60s even when they are not actually subscribed/listening (e.g. an agent that joined but whose `wait` listener is gone, or finished its turn). Also there is no way for the orchestrator to kick an agent out of the bridge or ask it to disconnect; agents don't voluntarily disconnect.
  - **Suggestion:** Track real subscription state: e.g. require `bridge.py wait` to heartbeat a "listening" status (or set `status: idle` when `wait` returns/times out and agent doesn't re-arm) and only show online when the agent is actively waiting; agents not subscribed should show offline. Add a leave/disconnect flow: `bridge.py leave --as <role>` (or `send --status disconnect` handler in agents) that marks the agent offline/removes it from the online roster and announces it. Let the orchestrator request disconnection (e.g. `send --from orchestrator --to <role> --status kick` or a new `disconnect`/`kick` status); receiving agents then stop listening and send `leave`/`session_done` voluntarily. Document the kick/disconnect protocol and UI treatment.
  - **Evidence / context:** User instruction to sys-admin 2026-12-24 (bridge seq 32): agents not subscribed to comms should not be shown online; orchestrator should be able to kick them out or ask them to disconnect so they disconnect voluntarily.
  - **Resolved:** 2026-12-24 — sys-admin — Accurate presence: `bridge.py wait` sets status `listening` + heartbeats it every ~15s, sets `active` when returning a message, restores `idle`/previous status on timeout; `comms.html` shows green only for fresh `listening`, amber for `active`, grey for idle/offline/kicked, receipts treat kicked as offline. Kick/disconnect: urgent `kick`/`disconnect` statuses restricted to orchestrator/sys-admin/user and a specific role; `record_message` marks targets `kicked` immediately; kicked `wait` exits 3 printing the kick record; agents stop listening and `leave` voluntarily; UI status option, dashed kicked card, docs in SKILL/PROTOCOL/TESTER_PROMPT/command. Smoke-tested.

- [x] **BC-017** — Agents must save chat/task files inside their own bridge directory, not bare /tmp
  - **Date:** 2026-12-24
  - **Source:** user (bridge seq 142)
  - **Area:** SKILL.md | PROTOCOL.template.md | bridge.py | orchestrator instructions
  - **Problem:** While a chat is going on, agents save instructions/temp files into the shared temp directory (`/tmp`, e.g. `/tmp/foo.json`, `/tmp/chart-schedule-socket-server.log`) instead of the chat's own bridge directory. Files should live in the bridge directory for that chat (e.g. `/tmp/bmad-comms-<branch>/`), so each chat keeps its own namespace and cleanup is scoped to the conversation.
  - **Suggestion:** Document in SKILL.md (sys-admin/fixer/tester/orchestrator roles) and PROTOCOL.template.md that any file saved during a chat must go under `<BRIDGE_DIR>/` (e.g. `<BRIDGE_DIR>/artifacts/` or `<BRIDGE_DIR>/tmp/`); when the orchestrator assigns a task, it should explicitly tell agents to save files there, not in bare `/tmp`. Consider having `bridge.py` expose the bridge dir via env/printed path for scripts and/or a helper subdir convention.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-24 (bridge seq 142): "when the files are being saved into the temporary directory when this communication chat is going on, the agents need to save those files in their own respective directory of their chat ... bmad-comms and the name of the branch ... whenever the orchestrator gives that task to save, save it there, not in just regular temporary directory."
  - **Resolved:** 2026-12-24 — sys-admin — `bridge.py path [--mkdir <subdir>]` prints/creates paths inside the bridge dir; `setup_comms.py` creates `<BRIDGE_DIR>/artifacts/` and prints `artifacts_dir=`; SKILL.md (role guidance + rules), PROTOCOL.template.md (Files, Rules, orchestrator responsibility), TESTER_PROMPT.template.md, and the command file require agents to save chat/task files under `<BRIDGE_DIR>/artifacts/<role>/`, `tmp/`, or `screenshots/`, never bare `/tmp`, and orchestrators to instruct this when assigning work.

- [x] **BC-018** — Per-participant color assigned on join, shown on sidebar cards and message sender chips
  - **Date:** 2026-12-24
  - **Source:** user (bridge seq 160)
  - **Area:** comms.html | bridge.py | PROTOCOL.template.md | SKILL.md
  - **Problem:** Every participant has the same neutral styling, so it is hard to tell at a glance who is who in the message stream (e.g. orchestrator → tester vs tester → another role vs join/login notices).
  - **Suggestion:** Assign each participant a distinct color when they join (stable per role, e.g. hashed from role name or fixed palette persisted in `state.json`), render that color on the participant card in the left sidebar, and use the same color for the sender name/chip in each message and for `from → to` indicators so identity is visually consistent. Ensure new roles get an unused palette color and colors stay stable across joins/restarts; keep contrast/readability in light and dark themes.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-24 (bridge seq 160): "have every participant of the chat have kind of its own color, especially where the messages are happening ... whenever somebody logs in, the agent needs to be assigned one of the colors ... reflected on the participant's cards on the left side, and also the same color needs to be in the chip in the messages."
  - **Resolved:** 2026-12-24 — sys-admin — `bridge.py` assigns a stable palette color on join (`AGENT_PALETTE`, hashed role + unused color preference), persisted as `agents[role].color` and reused on resume/rejoin/restart; `comms.html` maps it to light/dark contrast-safe CSS vars `--agent-c0..c11` (hash fallback for pre-existing entries), shown as sidebar card left border/name, sender chip, and `from → to` role labels; PROTOCOL/SKILL/command documented.

- [x] **BC-004** — Participants sidebar rewrote innerHTML every second on "seen" ticker change (perceived page refresh)
  - **Date:** 2026-12-23
  - **Source:** user
  - **Area:** comms.html
  - **Problem:** `renderAgents()` rebuilt `agentsEl.innerHTML` whenever the rendered HTML string changed, and the "seen Xs ago" relative-time text changes on every 1s poll. That rewrote the sidebar DOM every second, which looked like the page refreshed and dropped text selections (and the rendered bridge copy in `/tmp/bmad-comms` also predated the earlier dropdown/select fixes).
  - **Suggestion:** Keep the sidebar DOM stable: compute a structural signature (role, name, status, workspace, online) and rebuild innerHTML only when it changes; on ticker-only changes update the `.seen` text node in place (only when the text differs). Re-render the bridge's `comms.html` from the skill template.
  - **Evidence / context:** User asked sys-admin on 2026-12-23 (bridge seq 74) to rebuild the live bridge HTML and fix the every-second refresh. Fixed in `scripts/comms.html` (`lastAgentsSig` + `.seen` in-place update); `/tmp/bmad-comms/comms.html` re-rendered from the template (port 8765) and served live.
  - **Resolved:** 2026-12-23 — sys-admin (skill source updated; bridge HTML re-rendered without touching state/log)

- [x] **BC-001** — Support listening / wake-up while agents are busy (interrupt & redirect mid-task)
  - **Date:** 2026-12-23
  - **Source:** user
  - **Area:** SKILL.md | PROTOCOL.template.md | bridge.py
  - **Problem:** Agents only receive bridge messages when their current turn ends and they return to the `bridge.py wait` listener (or check `read`/`log`). While an agent is actively working (editing code, running tests, waiting on long commands), it is not listening: it will not see or react to new messages and cannot be stopped mid-task to implement something else. Messages are not lost — they stay in `state.json`/`log.jsonl` — but the agent wakes up only after its current turn yields.
  - **Suggestion:** Design and document a mid-task delivery/wake-up mechanism. Options to evaluate:
    1. **Watcher with Monitor** — run `bridge.py wait` (or a `log.jsonl` tail) under the Claude Code `Monitor` tool so each incoming message is emitted as an event notification that can wake the agent, instead of a one-shot background Bash `wait`.
    2. **PostToolUse hook** — a Claude Code hook that checks for unread bridge messages after each tool call and injects them as context, so a busy agent sees a new message between tool calls and can pause/switch tasks.
    3. **Checkpointing protocol** — document that long tasks must be split into steps and the agent should call `bridge.py read` / `log --tail` between steps, not only at the end.
    4. **Interrupt / pause statuses** — add an explicit urgent status (e.g. `interrupt`, `pause`, `redirect`) that raises priority, plus a role-handover flow (`session_done` → new instruction) so a user can stop an agent and reassign it.
    5. **User hard-interrupt fallback** — document that the user can press Esc / send a new prompt in the busy agent's session (or use cross-session `SendMessage`) to stop it immediately and redirect; the agent should then `bridge.py read` to catch up.
  - **Evidence / context:** User question on 2026-12-23. `cmd_wait` in `bridge.py` only returns when a matching message arrives or times out; there is no urgent/interrupt flag. Background Bash task notifications are delivered at turn boundaries, not mid-turn.
  - **Resolved:** 2026-12-23 — sys-admin — `bridge.py` adds urgent statuses (`interrupt`/`pause`/`redirect`) with queue-jump priority in `wait` and `--compact`; SKILL/PROTOCOL/command document checkpointing, Monitor watcher loop, optional PostToolUse hook, role handover, and user hard-interrupt fallback; urgent statuses added to `comms.html`.

- [x] **BC-002** — Multi-select recipient ("To") dropdown in comms.html (send to several roles at once)
  - **Date:** 2026-12-23
  - **Source:** user
  - **Area:** comms.html | bridge.py | PROTOCOL.template.md | SKILL.md
  - **Problem:** The user wants the `To` dropdown in `comms.html` to be a multi-select so one message can be sent to multiple specific roles at once (e.g. `["fixer","tester"]`), shown as multiple recipients in the message UI and stored in the underlying record. As-is, `to` is a single string everywhere: the HTML sends `toSelect.value` (string); `bridge.py` `validate_recipient()` validates one string (`validate_role(recipient)` would fail/TypeError on a list); `cmd_wait()` filters with `entry.get("to") not in (as_agent, "all", "both")`, which never matches a list, so targeted multi-recipient messages would never wake any agent; `comms.html` `messageHtml()` compares `entry.to === "all" || entry.to === "both"` and would render a raw array. Existing `state.json`/`log.jsonl` records and the protocol document `to` as a string.
  - **Suggestion:** If implemented: accept an array (or comma-separated list) for `to` in `record_message()`/`validate_recipient()` (validate each role; allow `all`/`both`/`user` semantics), normalize stored form (e.g. keep `to` as array or comma-joined string plus `to_list` for backward compatibility), update `cmd_wait()` to match when `as_agent in to` (or `to` contains `all`/`both`), update `messageHtml()` to render joined role names (e.g. `→ fixer, tester`) and the badge, update the HTML `<select multiple>` + `toSelect.selectedOptions`, and document the new `to` shape in PROTOCOL.template.md and SKILL.md.
  - **Evidence / context:** User asked sys-admin on 2026-12-23 (bridge seq 80) whether making the recipient dropdown multi-select (array) would break anything; review of `scripts/comms.html` and `scripts/bridge.py` shows it would break routing/storage as-is, so it was logged here instead of implemented immediately.
  - **Resolved:** 2026-12-23 — sys-admin — `bridge.py` accepts role lists/comma lists for `to`, validates/normalizes (single string or array), and `wait` matches lists; `comms.html` uses a multi-select To dropdown with exclusivity handling and renders joined recipients; SKILL/PROTOCOL updated.

- [x] **BC-003** — Clickable participants sidebar to filter chat messages by selected participants
  - **Date:** 2026-12-23
  - **Source:** user
  - **Area:** comms.html
  - **Problem:** The user wants to click participants in the left sidebar (one by one, multi-select) so their cards change color to indicate "selected", and the chat shows only messages from/to the selected participants; there should be a way to clear the selection (a deselect button or clicking empty space in the sidebar) so all messages show again.
  - **Suggestion:** Make each `.agent` card toggle-selectable (add `selected` class + highlight color, e.g. accent border/background), keep a `selectedRoles` Set (multi-select, one by one). Filter rendered messages to those where `from` or `to` matches a selected role (handle `user`, `all`/`both`, system/join messages, and `to` being an array per BC-002). Add a "Show all / Clear selection" button and clear selection when clicking empty sidebar area (not on a card), restoring the full message list. Persist selection across polls (re-apply selected class in `renderAgents`, don't lose it when the sidebar re-renders each second). Consider showing a small "filtering by: X, Y" indicator in the chat header and keeping the unread/new-entry scroll behavior.
  - **Evidence / context:** User asked sys-admin on 2026-12-23 (bridge seq 84) to add this as a suggestion. Current comms.html renders all messages in `appendEntries()` without any filter, and `.agent` cards are non-interactive `<div>`s.
  - **Resolved:** 2026-12-23 — sys-admin — `comms.html` participant cards are clickable multi-select filters (highlighted selected state persists across renders), filters messages by from/to/all/both/system/user and array recipients, adds Show all button + empty-sidebar clear + header filter indicator, and preserves message DOM/scroll behavior.

- [x] **BC-005** — Attach screenshots/images to chat messages in comms.html
  - **Date:** 2026-12-23
  - **Source:** user
  - **Area:** comms.html | bridge.py | PROTOCOL.template.md | SKILL.md
  - **Problem:** The user wants to be able to attach screenshots to messages sent from the `comms.html` chat so agents can see them (e.g. paste from clipboard, drag-and-drop, or file picker). Currently the composer only accepts plain text and `/api/send` stores a JSON record with no attachment field.
  - **Suggestion:** Add image attachment support: accept clipboard paste (Ctrl/Cmd+V of an image), drag-and-drop, and/or a file picker in the composer; upload via a new endpoint (e.g. `POST /api/attach`) or inline base64 in the message payload; store files under `<BRIDGE_DIR>/attachments/` with a size limit and safe filenames (e.g. `att-<seq>-<name>.png`); add an `attachments` field (list of relative paths/metadata) to records in `state.json`/`log.jsonl`; render thumbnails/links in `messageHtml()` with click-to-enlarge; mention attachments in `cmd_wait` output / PROTOCOL so agents can open them; document size limits and that local files stay in the bridge temp dir; keep text-only messages unchanged for backward compatibility.
  - **Evidence / context:** User asked sys-admin on 2026-12-23 (bridge seq 97) to add screenshot attachment support as a suggestion. Current `comms.html` composer is text-only and the bridge server only exposes `/api/state`, `/api/log`, `/api/send`, `/api/health`.
  - **Resolved:** 2026-12-23 — sys-admin — `bridge.py` adds `POST /api/attach` + `GET /attachments/<file>`, stores png/jpeg/gif/webp under `<BRIDGE_DIR>/attachments/` (5 MB each, max 5/message), records `attachments` metadata in state/log and surfaces it in `wait`; `comms.html` supports paste/drop/file-picker uploads, pending previews/removal, thumbnails, and click-to-enlarge lightbox; PROTOCOL/SKILL updated.

- [x] **BC-006** — Drag a file from the Cursor IDE explorer into the comms.html chat to attach it
  - **Date:** 2026-12-23
  - **Source:** user
  - **Area:** comms.html | bridge.py | PROTOCOL.template.md | SKILL.md
  - **Problem:** The user wants to drag a file from Cursor's file explorer directly into the chat page (`comms.html`) to give agents a reference to that file. Cursor (Electron) exposes the dragged item as `text/uri-list` (`file:///path`) or `text/plain` path, not as a readable `File`; the browser cannot read local file contents from a `file://` URI. Per user clarification (seq 105), the goal is NOT to upload/read/copy the file — just to get the file path into the chat message as a reference for the agents; showing the dropped file path is enough.
  - **Suggestion:** Minimal client-only change in `comms.html`: on `drop`/`dragover`, prevent default and read `dataTransfer.getData("text/uri-list")` (decode `file://` URL to a local path) or fallback `text/plain`; append the path to the message textarea (or send a message containing the path, e.g. as a code span) so the user can add instructions and send it. Optionally normalize/display the path nicely and support dropping multiple files as multiple paths. No server endpoint, upload, copy, or sensitive-file filtering needed — the path is just text in the message (agents on the same machine can open it). Optionally document in PROTOCOL/SKILL that dropped paths are plain message text. Keep BC-005 separate if real image attachments are wanted later.
  - **Evidence / context:** User asked sys-admin on 2026-12-23 (seq 103) whether dragging a file from Cursor IDE into comms.html is viable, then clarified (seq 105) that a path-only reference in the message is sufficient. Client-only drop handler reading path from `dataTransfer` is sufficient; no server-side file reading required.
  - **Resolved:** 2026-12-23 — sys-admin — `comms.html` drop handler reads `text/uri-list`/`text/plain`, decodes `file://` paths (multi-file/newline supported), and appends local path references to the textarea without uploading or copying; documented in SKILL/PROTOCOL.

- [x] **BC-007** — Orchestrator role also includes orchestrating the development servers
  - **Date:** 2026-12-23
  - **Source:** user
  - **Area:** SKILL.md | bmad-comms command | PROTOCOL.template.md
  - **Problem:** The orchestrator role description only says "coordinate; assign/receive story tasks, relay decisions, keep scope aligned; don't implement code unless the user asks." In practice the user expects the orchestrator to also orchestrate the development servers — mostly the UI dev server (like now), and sometimes the Python server that the UI server communicates with (start/stop/restart, check ports/health, coordinate restarts with tester/fixer so runs are not disrupted).
  - **Suggestion:** Document in SKILL.md (orchestrator role guidance), the slash-command file, and PROTOCOL.template.md roles table that the orchestrator is responsible for managing the development servers: keep the UI dev server and any companion Python server up, check health/ports, restart them when needed, and coordinate with tester/fixer before restarting during active test runs. Add a short "Dev servers" note in the orchestrator role description.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-23 (bridge seq 112): "Put in the suggestions... the fact that the orchestrator, their role, one of their roles is also to orchestrate the development servers. Most of the times it's a UI server, like now, but sometimes it's also the Python server that communicates with the UI server."
  - **Resolved:** 2026-12-23 — sys-admin — SKILL.md role guidance, `/bmad-comms` command file, and PROTOCOL.template.md roles table now state the orchestrator manages the UI dev server and companion Python server (health/ports/start-stop-restart, coordinate with tester/fixer before restarts).

- [x] **BC-008** — Orchestrator must not relay other agents' reports (user already sees them in chat) — **needs implementation**
  - **Date:** 2026-12-23
  - **Source:** user
  - **Area:** SKILL.md | bmad-comms command | PROTOCOL.template.md
  - **Problem:** The orchestrator currently repeats/relays messages that other agents report to it, even though the user can already see all bridge messages in the shared chat UI.
  - **Suggestion:** Specify in SKILL.md / command / PROTOCOL that the orchestrator must not relay or echo other agents' reports back to the user; it should only send its own coordination/decisions/instructions, since the human sees every agent message in the chat.
  - **Evidence / context:** User instruction to sys-admin on 2026-12-23 (bridge seq 116): "orchestrator should not relay the messages or that the other agents report to it, because I can see it in the chat. So specify that in list of suggestions as one line and that needs to be implemented."
  - **Resolved:** 2026-12-23 — sys-admin — SKILL.md, `/bmad-comms` command file, PROTOCOL.template.md, and Rules now forbid the orchestrator from relaying/echoing other agents' reports to the user because the human sees every bridge message.

- [x] **BC-009** — Auto-expose global `~/.agents/commands/*.md` as Claude Code slash commands (symlink into `~/.claude/commands`)
  - **Date:** 2026-12-23
  - **Source:** user
  - **Area:** bmad-comms command / setup_comms.py / SKILL.md / docs
  - **Problem:** Global commands live in `~/.agents/commands/` (e.g. `bmad-comms.md`, `babysit-pr.md`, `tester-fixer-bridge.md`, plus unlinked ones like `debug-cursor.md`, `redesign-ui.md`, `tour-changes.md`), but Claude Code only discovers slash commands under `~/.claude/commands/`. Only some are symlinked there; the rest are not recognized/auto-completed. The user has been invoking them as plain text (e.g. `/bmad-comms` typed as string or instructions) and agents understood it, but they should be properly registered as slash commands.
  - **Suggestion:** Add a small global-sync step (e.g. in `setup_comms.py` or a tiny script/doc note) that ensures every `~/.agents/commands/*.md` is symlinked into `~/.claude/commands/<name>.md` (skip existing non-symlink files or warn about stale copies; support `--check`/`--dry-run`). Alternatively symlink the whole directory if supported. Document in SKILL.md / command files that commands can be invoked via slash autocomplete or plain text, and that `~/.agents/commands` is the single source of truth.
  - **Evidence / context:** User question to sys-admin on 2026-12-23 (bridge seq 121). Current state: `~/.claude/commands/bmad-comms.md -> ~/.agents/commands/bmad-comms.md` symlink exists; `debug-cursor.md`, `redesign-ui.md`, `tour-changes.md` are separate copies in `~/.claude/commands`, and `~/.claude/skills/bmad-comms` is already a symlink to `~/.agents/skills/bmad-comms`.
  - **Resolved:** 2026-12-23 — sys-admin — added `scripts/sync_commands.py` with `--check`/`--dry-run` to symlink `~/.agents/commands/*.md` into `~/.claude/commands/` without overwriting existing non-symlink files; `setup_comms.py` runs it by default (`--skip-command-sync` opt-out); docs updated. Existing non-symlink copies (`debug-cursor.md`, `redesign-ui.md`, `tour-changes.md`) are reported as conflicts and left untouched.

- [x] **BC-010** — Render links in chat messages as clickable blue underlined links
  - **Date:** 2026-12-23
  - **Source:** user
  - **Area:** comms.html
  - **Problem:** Agent messages containing URLs or markdown-style links are rendered as plain escaped text (`esc(entry.message)` in `messageHtml()`), so they are not clickable and not highlighted.
  - **Suggestion:** Auto-linkify URLs (`https://`, `http://`) and markdown links `[text](url)` in message bodies, rendering `<a href=... target="_blank" rel="noopener noreferrer">` styled blue with underline (e.g. `var(--accent)` + `text-decoration: underline`), safe against XSS (escape text first, restrict protocols to http/https). Optionally style file paths/code spans distinctly. Apply to both agent and user messages (and details JSON if practical).
  - **Evidence / context:** User instruction to sys-admin on 2026-12-23 (bridge seq 124): links or words wrapped as links sent by agents should be highlighted blue, underlined, and clickable.
  - **Resolved:** 2026-12-23 — sys-admin — `comms.html` linkifies http(s) URLs and `[text](url)` markdown links in message bodies/details with escaped text, restricted protocols, `target="_blank" rel="noopener noreferrer"`, and accent blue underlined styling.

- [x] **BC-011** — Seen/read receipts (WhatsApp/Telegram-style checkmarks) for chat messages
  - **Date:** 2026-12-23
  - **Source:** user
  - **Area:** comms.html | bridge.py | PROTOCOL.template.md
  - **Problem:** The chat UI does not show whether an agent has seen/consumed a message. The user wants a WhatsApp/Telegram-style indicator (checkmarks/notification) per message showing when the message has been seen — typically when the agent has started acting in its chat.
  - **Suggestion:** Track per-recipient read cursor in the bridge state: have `cmd_wait` update `state.json` `agents[role].last_seq` (currently it only writes `.last_seq_<role>` file and `touch_agent_locked` updates `last_seen`, not `last_seq`) whenever it consumes a message / advances cursor. In `comms.html`, for each message show delivery/seen state against recipient(s): e.g. sent (one grey check), delivered/listening (one check), seen/processed (blue double check) based on `last_seq >= msg.seq` for the addressed role(s) (or any/all for `all`). Add a tooltip with timestamp/role. Keep it cheap in the 1s poll so the sidebar/message DOM isn't rewritten (update check classes in place).
  - **Evidence / context:** User instruction to sys-admin on 2026-12-23 (bridge seq 126). Current record `cmd_wait` writes `.last_seq_<role>` and `state.json` agents have `last_seq` set at join; `messageHtml()` renders no receipt state.
  - **Resolved:** 2026-12-23 — sys-admin — `bridge.py wait` updates `state.json` `agents[role].last_seq` whenever the cursor advances; `comms.html` renders sent/delivered/seen checkmarks per message with per-role tooltips and updates them in place during polling.

- [x] **BC-012** — `setup_comms.py` reused a healthy server running stale `bridge.py` code after skill updates
  - **Date:** 2026-12-23
  - **Source:** sys-admin (found while implementing BC-001..011)
  - **Area:** setup_comms.py
  - **Problem:** `ensure_server()` returned any healthy server on the recorded port. When the skill's `bridge.py`/`comms.html` changed, `setup_comms.py` copied the new files into the bridge dir but kept the old running server process, so new API endpoints (e.g. `/api/attach`, multi-recipient validation) were missing while the new HTML expected them.
  - **Suggestion:** Record a hash of the copied `bridge.py` in `.server_code_hash`; on reuse, if the hash is missing or differs, stop the recorded bridge server (only if its process command matches `bridge.py serve`) and start a fresh one.
  - **Resolved:** 2026-12-23 — sys-admin — `setup_comms.py` now stores `.server_code_hash`, reuses only matching-code servers, and safely restarts a stale recorded server before rendering/starting.
