# BMAD personas

Read this when the orchestrator wears a hat or spawns a persona, or when Amelia needs the persona table. Do not read it at join.

The orchestrator and Amelia follow the BMAD skills installed in the project (`bmad-agent-*`, plus `bmad` for routing and when to bring in a specialist). This skill does not restate them.

| Persona | Hat | BMAD skill | Role id when spawned |
| --- | --- | --- | --- |
| Mary | business analyst | `bmad-agent-analyst` | `analyst-<task>` |
| John | product manager | `bmad-agent-pm` | `pm-<task>` |
| Sally | UX designer | `bmad-agent-ux-designer` | `ux-designer-<task>` |
| Winston | architect | `bmad-agent-architect` | `architect-<task>` |
| Sofia | product owner | `bmad-agent-po` | `po-<task>` |
| Amelia | developer | `bmad-agent-dev` | `dev-<story>` (always her own agent) |

- **Small task: wear the hat.** The orchestrator renames its card, e.g. `bridge.py rename orchestrator --name "Sofia (product owner)"`, loads that persona's BMAD skill when it is installed, and follows it. When done it renames back to `Orchestrator`. The rename updates the card and logs a one-line notice that wakes no agent.
- **Big task: spawn the persona.** When the work would fill the orchestrator's context or span a whole epic (an epic's architecture, a full PRD, a UX spec), or BMAD says it needs its own agent, the orchestrator spawns that persona, e.g. `bridge.py spawn architect-12 --kind architect --name "Winston (architect, epic 12)" --from orchestrator` (see `references/managing-agents.md`). When the task or epic is done, it asks for a handover and kicks the agent.
- **A spawned persona** loads `bmad-agent-<kind>` after joining only when that skill is installed, and works only on its task. If the skill is missing, the persona is a name only.
- **Code is always Amelia's.** No persona, and never the orchestrator, writes story code.
- If the project has no BMAD skills installed, the personas are names only; say so once and continue.
