# UniChat UX — chat-first contract

**Status:** Implemented (aligns with [DESIGN.md §11.7](DESIGN.md#117-chat-first-ux-contract) and D031 / D033)  
**Related:** [AGENTS.md](../AGENTS.md), [STRATEGY.md](STRATEGY.md)

## Product surface

The default surface is a **conversation**, not an orchestration dashboard.

| Region | Role |
|--------|------|
| Left rail | Active **project** picker + chat list |
| Header | `project / conversation` breadcrumb · contextual **Tickets** · inspector toggle · agent overflow |
| Main | Transcript · **run summary** (durable outcomes) · composer |
| Composer | **Mode** select (Auto default) · Options · Send |
| Status bar | Branch control · path · **safety state** |
| Right rail | **Changes** + **Status** only (collapsed by default; opens on patch) |

## Modes (backend values unchanged)

| Mode | When to use | Safety state |
|------|-------------|--------------|
| **auto** | Quiet default; routes Ask vs Execute | Contextual |
| **ask** | Read-only Q&A | Read-only |
| **plan** | Prose + draft tickets | Read-only |
| **tickets** | Refine board (contextual when board exists) | Read-only |
| **execute** | One ticket / ad-hoc change in isolation | Isolated until Apply |
| **workflow** | Custom cast (contextual when workflows exist) | Isolated until Apply |

Legacy aliases still map to execute: `change`, `implement`, `full`, `fast`.

## Progressive disclosure

- **Auto** is default; Ask / Plan / Execute always in composer; Tickets / Workflow options appear when relevant.
- Per-run **Options** (clarify, second-agent reviews) are not global-only; Settings hold defaults.
- Pipeline stages appear only while a run is live (`live-stage`).
- Run outcomes live on the **run summary** card, not only the transient stage indicator.
- Force Apply appears **only** on apply conflict. Empty diff selection never means apply-all.

## Journey

```
Ask → Plan → Approve → Execute (per ticket) → Review diff → Apply
         ↘ optional Workflow recipes
```

Ticket board states remain: **queued · in_progress · review · done · blocked** (empty columns hide dynamically).

## Personas + workflows (cast model)

UniChat is a **chat-first control plane** for a reusable cast — not always-on room bots.

| Layer | Where | What |
|-------|--------|------|
| **Agent (CLI)** | Settings → Agents | Grok / Codex / other ACP profiles on PATH |
| **Persona** | Settings → Personas | Named cast member: system prompt + default CLI + RO/RW *hint* |
| **Workflow** | Settings → Workflows | Ordered recipe: persona × job × optional human pause |
| **Activation** | Composer | Mode **Workflow** + recipe select, or pick recipe (forces workflow mode) |

### Jobs per step

`ask` · `plan` · `review_plan` · `edit` · `review` · `implement` · `custom`

- **edit / implement / custom** → isolation write seat (unless persona is RO)  
- **ask / plan / review / review_plan** → read-only seat + concrete review when job is `review`  
- **awaitApproval** → pause after the step; user continues from the run card  

### Chat activation

1. Build personas and at least one workflow; **Save** (or Send auto-saves dirty settings).  
2. Composer → **Workflow** → choose recipe (picker hidden in Auto unless a recipe is selected).  
3. Send message — orchestrator runs steps with structured handoff; stock gates still apply before Apply.  
4. Empty state offers **Run workflow: …** when recipes exist, or deep-links to Settings to build a cast.

Safety remains isolation + concrete review + journaled apply. Persona prompts are **not** a security boundary.

## Project concepts

| Concept | Where |
|---------|--------|
| **Active project** | Left sidebar project picker (this session) |
| **Default project** | Settings → General |

## Safety state (always visible)

Compact labels under the composer (and status bar): **Ready**, **Read-only**, **Working in isolation**, **Ready to apply**, **Applied**, **Needs attention**, **Paused**. Never isolation/live status only in a tooltip.
