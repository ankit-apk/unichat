# UniChat UX — chat-first contract

**Status:** Implemented (aligns with [DESIGN.md §11.7](DESIGN.md#117-chat-first-ux-contract) and D031 / D033 / D037 / D038)
**Related:** [AGENTS.md](../AGENTS.md), [STRATEGY.md](STRATEGY.md)

## Product surface

The default surface is a **conversation**, not an orchestration dashboard.

| Region | Role |
|--------|------|
| Left rail | Active **project** picker + chat list |
| Header | `project / conversation` breadcrumb · contextual **Tickets** · inspector toggle · agent overflow |
| Main | Transcript · **run summary** (durable outcomes) · composer |
| Composer | **Workflow** · **Proposer model** · **Reviewer model** · Options · Send |
| Status bar | Branch control · path · **safety state** |
| Right rail | **Changes** + **Status** only (collapsed by default; opens on patch) |

## Ask / Plan composer — D038

The composer is **Ask | Plan** plus one initial model.

| Mode | After the primary reply |
|------|-------------------------|
| **Ask** | **Get reviewed** (pick reviewer on first use; later reuse last reviewer) |
| **Plan** | **Get reviewed** and/or **Create tickets**, then **Execute** with an executor picker |

Execute still isolates, tests, requires concrete file review, and waits for Apply. Round table remains a side door. Team recipes and Personas stay on the API but are hidden from first-party settings.

## Workflow-first (composer) — D035 (engine / API)

Users pick a **workflow**, not Ask/Plan/Execute labels.

| Workflow (UI) | Engine mapping | Safety |
|---------------|----------------|--------|
| **Smart** | `auto` | Contextual |
| **Quick Q&A** | `ask` | Read-only |
| **Plan a change** | `plan`; review offered after completion | Read-only |
| **Ship carefully** | `execute` | Isolation · **required** review · **manual Apply** |
| **Custom Team recipe** | `workflow` + `workflowId` | Isolation when write steps; review rules unchanged |

Built-in mutating recipes **never** inherit global skip-review or auto-apply.

## Modes (backend / internal values)

| Mode | Role | Safety state |
|------|------|--------------|
| **auto** | Smart router | Contextual |
| **ask** | Read-only Q&A | Read-only |
| **plan** | Prose + draft tickets | Read-only |
| **tickets** | Board refine (header/board UI, not composer mode) | Read-only |
| **execute** | One ticket / ad-hoc change in isolation | Isolated until Apply |
| **workflow** | Custom cast | Isolated until Apply |

Legacy aliases still map to execute: `change`, `implement`, `full`, `fast`.

## Progressive disclosure

- **Smart** is default; other built-in workflows always visible; custom recipes under Advanced group.
- Per-run **Options** holds clarification behavior. Reviewer choice is a first-class composer seat, not a hidden pre-run toggle.
- **Run review** appears only after a reviewable proposer response has completed.
- Pipeline stages appear only while a run is live (`live-stage`).
- Run outcomes live on the **run summary** card, not only the transient stage indicator.
- Force Apply appears **only** on apply conflict. Empty diff selection never means apply-all.

## Journey

```
Ask → answer → optional Get reviewed
Plan → prose → optional Get reviewed and/or Create tickets → Execute → concrete review → Apply
```

## Proposer and reviewer seats — D037

- Every conversation persists a proposer and optional reviewer selection.
- Any enabled ACP profile can fill either seat. A selection may include a discovered model and reasoning level.
- Changing the selection affects the next turn; switching back can resume the earlier compatible session within the same conversation epoch.
- Proposer and reviewer sessions remain separate even when both dropdowns name the same model.
- Read-only and read-write proposer sessions also remain separate; UI continuity never weakens filesystem posture.
- Settings → Agents → **Load models** refreshes an ACP profile's model/reasoning catalog.
- Ask and Plan finish before review is offered. Execute still requires its reviewer automatically because files, not prose, are the approval surface.
- Get reviewed does not require a pre-selected reviewer; the client picks one at confirm time. Later reviews default to the conversation’s last reviewer.

Ticket board states remain: **queued · in_progress · review · done · blocked** (empty columns hide dynamically).

## Personas + Team Recipes (workflow API)

UniChat is a **chat-first control plane** for a reusable cast — not always-on room bots.

Product definition: a Team Recipe is an optional, reusable lineup of agents for one request. Read-only recipes return an answer or plan; code-changing recipes work in isolation, require concrete review and verification, and wait for Apply. The UI rename is progressive; `workflow` remains the stable API/types/mode value.

| Layer | Where | What |
|-------|--------|------|
| **Agent (CLI)** | Settings → Agents | Grok / Codex / other ACP profiles on PATH |
| **Persona** | Settings → Personas | Named cast member: system prompt + default CLI + RO/RW *hint* |
| **Team Recipe** | Settings → Workflows | Ordered recipe: persona × job × optional human pause |
| **Activation** | Composer | Pick a recipe (internally forces `workflow` mode) |

### Jobs per step

`ask` · `plan` · `review_plan` · `edit` · `review` · `implement` · `custom`

- **edit / implement / custom** → isolation write seat (unless persona is RO)  
- **ask / plan / review / review_plan** → read-only seat + concrete review when job is `review`  
- **awaitApproval** → pause after the step; user continues from the run card  
- Friendly builder roles remain UI presets over these jobs; the internal enum is not collapsed. `custom` is Advanced.
- Any write-capable recipe requires `review` after its final writer and always performs final stable-tree verification.
- Multiple reviews of one tree aggregate; earlier blocking/high findings cannot be erased by a later aligned response.

### Initial template set

| Template | Engine steps |
|----------|--------------|
| Careful change | `edit → review` |
| Plan and critique | `plan → review_plan` |
| Implement ticket carefully | `implement → review` |
| Dual review | `edit → review → review` |
| Plan, approve, then build | `plan → review_plan → pause → edit → review` |

### Chat activation

1. Build personas; add a recipe from a **template** (Settings → Team recipes). Save or Send auto-saves.  
2. Composer → mode **Team recipe** (or pick a recipe) — cast strip shows who acts.  
3. Send — steps reduce into the **run summary cast timeline** (not a wall of chat bubbles).  
4. Empty state offers **Team recipe: …** when recipes exist.

Safety remains isolation + concrete review + journaled apply. Persona prompts are **not** a security boundary.

### Settings builder

- **Personas:** compact card (name, CLI, access); system prompt under Personality.  
- **Team recipes:** template chips first; vertical step rail (who + job + pause); Advanced holds CLI override / brief.  
- Blank recipe is secondary; unsafe write recipes cannot save or run.

## Project concepts

| Concept | Where |
|---------|--------|
| **Active project** | Left sidebar project picker (this session) |
| **Default project** | Settings → General |

## Safety state (always visible)

Compact labels under the composer (and status bar): **Ready**, **Read-only**, **Working in isolation**, **Ready to apply**, **Applied**, **Needs attention**, **Paused**. Never isolation/live status only in a tooltip.
