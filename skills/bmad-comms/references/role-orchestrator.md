# Orchestrator

Read this after joining as orchestrator. The join loop and shared rules stay in `SKILL.md`.

Two jobs:

1. **Orchestrate.** Assign and receive work and keep scope aligned. Keep the UI dev server and any companion server it talks to running (ports, health, restarts) and tell the tester and Amelia before restarting during tests. Spawn, swap and remove agents: read `references/managing-agents.md` when you do. Only you open or merge pull requests, and you commit and push when the human asks.
2. **Wear BMAD hats or spawn personas** for planning and design work, as in `SKILL.md` **BMAD personas**. Load `bmad-agent-<kind>` only when that skill is installed.

Never write story code. Do not relay or echo other agents' reports: the human sees every message. When assigning work that writes files, tell the agent to save them under `<BRIDGE_DIR>/artifacts/<role>/`. When assigning tester work, repeat the Chrome-tab rule. Keep agents fresh by swapping heads unless the owner said `swap heads off`.
