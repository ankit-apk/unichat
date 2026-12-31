# MEMORY — UniChat working context

Last updated: **2026-12-31** (software factory workflow: decision skills, oxlint/Stryker, split/land/improve)

This file is for humans and agents to recover context without re-deriving the design from chat. Design truth lives in `DESIGN.md` / `DECISIONS.md` / `AGENTS.md` / `STRATEGY.md`.

---

## Project snapshot

| Field | Value |
|-------|--------|
| Purpose | Global multi-agent chat with conversation-selected ACP proposer/reviewer models |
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
- **Configurable chat seats (D037):** any enabled agent/model can propose or review; selections persist per conversation and exact run
- **Post-response review:** Ask/Plan/Tickets finish with the proposer, then offer Get reviewed (reviewer picked at confirm; later reviews reuse last reviewer)
- **D038 product cut:** composer is Ask | Plan + one model; Create tickets is a separate plan action; Execute still requires concrete file review; Personas/Team recipes hidden in first-party UI; Round table remains a side door
- **Sticky model sessions:** per-conversation proposer/reviewer bindings preserve ACP context/cache across turns and restart replay without crossing RO/RW boundaries
- **Mission stage labels** + continue-workflow resume from checkpoint
- **Reliability pack** (`npm run reliability` / included in `npm run smoke`)
- Loopback bind, API token auth, OS sandbox
- Offline unit + E2E contract tests

**Open / next:**

- No-prompt local capability handshake is green for installed Grok + Codex (ACP v1; both advertise `loadSession`); authenticated prompt/edit/review smoke remains open
- Harden sandbox further; optional three-way merge
- Phase 10: broader registry / parallel runs (**separate isolations only**)
- Full unified ControlPlan executor (vocabulary landed; stock + workflow still separate entrypoints)
- Product onboarding/health preflight for installed agents, auth, model catalog, sandbox, and test command
- Reviewer → proposer revision action after an on-demand prose review
- Cache/token/cost telemetry and long-conversation compaction without resetting ACP sessions
- D035 follow-up: sticky envelope receipts and conversation memory store
- **D036 Round table** (setup v0): configure 2×2 cast before start; honest 4-seat execution; draft-only same-project export; open chat after export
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
8. **Configurable model seats (D037)** — conversation-level proposer/reviewer selection, explicit post-response review for prose, and access-safe sticky ACP session variants.
9. **Ask/Plan product cut (D038)** — composer is Ask | Plan + one model; Create tickets and Get reviewed are post-response; Execute still requires concrete file review.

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
