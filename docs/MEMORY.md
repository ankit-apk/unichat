# MEMORY — UniChat working context

Last updated: **2026-08-09** (D034 Team recipes complete: safety + multi-review + templates + cast strip + vertical editor + run-card timeline)

This file is for humans and agents to recover context without re-deriving the design from chat. Design truth lives in `DESIGN.md` / `DECISIONS.md` / `AGENTS.md` / `STRATEGY.md`.

---

## Project snapshot

| Field | Value |
|-------|--------|
| Purpose | Global multi-agent chat (Grok + Codex + ACP extensibility) |
| Design status | **Closed / implementation-ready** |
| Code status | **Implemented** under `src/` — TypeScript CLI + API + UI |
| Scaffolding | Phases **0–9** core landed; phase 10 (registry / parallel isolations) open |
| License | MIT (UniChat contributors) |
| Maturity | Experimental / pre-1.0 — **0.2 trust-apply path in progress** |
| North star | Open-source **control plane**: isolation, concrete review, gates, journaled apply, **evidence** |

---

## Local environment (typical)

| Tool | Notes |
|------|--------|
| Node | ≥ 20 (see `package.json` engines) |
| Grok Build | `grok` on PATH; automated: `--no-auto-update` |
| Codex CLI | Local install; ACP via **pinned** `@agentclientprotocol/codex-acp` |
| codex-acp | **Not** production-launched via `npx -y` |
| Data dir | `~/.unichat` or `UNICHAT_DATA` |

Exact CLI versions drift; generate a live matrix with `npm run probe:matrix` (writes `$UNICHAT_DATA/compat-matrix.json`). Pins: [COMPAT.md](../COMPAT.md).

Grok ACP: `grok agent stdio` (plus `--no-auto-update` for automated runs).  
Codex ACP: pinned package entry from `node_modules`.

---

## Current status (implementation)

**Done (phases 0–9 + stabilization + OSS + 0.2 control-plane pack):**

- ACP client, process supervision, registry (pinned SDK / codex-acp)
- Baseline + isolation (CoW/copy; no hardlinks; no live `.git` copy)
- Patch bundles (self-contained before/after) + tree ids
- Align orchestrator: Grok edit → test → Codex RO review → gates → verify
- Journaled apply + restart recovery
- SQLite store, timeline, conversation modes (**Auto / Ask / Change / Plan / Implement / Workflow**)
- Web UI (Super-inspired shell), selective apply, permissions, cancel
- Personas + custom multi-step workflows (session reuse + structured handoff)
- **Artifact bus** (`orchestrator/artifacts.ts`)
- **Synthesis layer** (one user-facing outcome card)
- **Evidence / run report** (`run-report.json`, `GET /api/runs/:id/report`)
- **Workflow final path uses stock-style gates** (+ isolation tests when configured)
- **Team Recipe safety (D034):** file-changing workflows require concrete review after the final writer; multi-review blockers aggregate and survive pause/resume; final stable-tree verification is mandatory
- **Mission stage labels** + continue-workflow resume from checkpoint
- **Reliability pack** (`npm run reliability` / included in `npm run smoke`)
- Loopback bind, API token auth, OS sandbox
- Offline unit + E2E contract tests

**Open / next:**

- Operator live smoke green when agents installed (`probe` / `chat`)
- Harden sandbox further; optional three-way merge
- Phase 10: broader registry / parallel runs (**separate isolations only**)
- Full unified ControlPlan executor (vocabulary landed; stock + workflow still separate entrypoints)
- Team Recipe UX follow-up: UI-only rename, template-first creation, composer cast strip, run-card cast timeline, progressive persona/step editor
- 1.0: freeze safety contracts + months of eval

Strategy detail: [STRATEGY.md](STRATEGY.md). Pipeline checkpoints: [PIPELINE_STRATEGY.md](PIPELINE_STRATEGY.md). Stabilization: [STABILIZATION.md](STABILIZATION.md).

---

## Design chronology (compact)

Full rejections and rationales: **[DECISIONS.md](DECISIONS.md)**. Narrative summary:

1. **Orchestrator + ACP client** — not an agent rewrite; Grok native ACP, Codex via adapter.
2. **User corrections** — reject plan-only review then apply later; require isolation, concrete review, gates, pinned ACP v1.
3. **Baseline / patch / apply / replay** — `include_local` vs `from_head`; complete patch capture; journaled apply; messageId = whole message.
4. **Four hard corrections** — no hardlinks; before/after self-contained; journaled not FS-atomic apply; atomic transcript replace on session load.
5. **Phased plan 0–10** — [AGENTIC_PLAN.md](AGENTIC_PLAN.md); full build of 0–9.
6. **Stabilization + chat-first UX** — modes, outcomes, auth, sandbox, recovery, retention, UI contract (D031).
7. **Production strategy 0.2** — control-plane wedge vs Super parallel cockpit; freeze persona chrome / auto-apply default / fancy graphs until reliability; synthesis + evidence + stock gates on workflow.

---

## Open items (not blocking design)

- Optional three-way merge vs conflict-stop (design allows conflict-stop first)
- Default test command discovery (user-configured for MVP)
- Sandbox hardening on each OS beyond best-effort seatbelt/bwrap
- Parallel multi-isolation UX (guardrails exist; full fleet UI open)

---

## Explicit non-goals (until late phases)

- ACP v2  
- Parallel multi-writer on **one** isolation  
- Production launch via `npx -y`  
- Soft “trust workspace” = full machine access  
- Shipping private partner/session debug docs  
- Competing as Super.engineering clone (parallel IDE brand)

---

## How to update this file

After any design decision or major env/status change:

1. Bump **Last updated**  
2. Refresh the snapshot / open items  
3. Keep invariants in `AGENTS.md` / `DESIGN.md` as source of truth; this file is **narrative memory** only  
4. Prefer pointing to `DECISIONS.md` / `STRATEGY.md` over duplicating long chronology  
