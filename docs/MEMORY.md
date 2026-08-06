# MEMORY — UniChat working context

Last updated: **2026-08-06** (open-source prep: license, CONTRIBUTING, SECURITY, CI, README)

This file is for humans and agents to recover context without re-deriving the design from chat. Design truth lives in `DESIGN.md` / `DECISIONS.md` / `AGENTS.md`.

---

## Project snapshot

| Field | Value |
|-------|--------|
| Purpose | Global multi-agent chat (Grok + Codex + ACP extensibility) |
| Design status | **Closed / implementation-ready** |
| Code status | **Implemented** under `src/` — TypeScript CLI + API + UI |
| Scaffolding | Phases **0–9** core landed; phase 10 (registry / parallel isolations) open |
| License | MIT (UniChat contributors) |
| Maturity | Experimental / pre-1.0 |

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

**Done (phases 0–9 + stabilization):**

- ACP client, process supervision, registry (pinned SDK / codex-acp)
- Baseline + isolation (CoW/copy; no hardlinks; no live `.git` copy)
- Patch bundles (self-contained before/after) + tree ids
- Align orchestrator: Grok edit → test → Codex RO review → gates → verify
- Journaled apply + restart recovery
- SQLite store, timeline, conversation modes (**Auto / Ask / Change / Plan / Implement**)
- Web UI (chat-first), selective apply, permissions dialog, cancel
- Loopback bind, API token auth, OS sandbox (seatbelt / bwrap / env-only)
- Offline unit + E2E contract tests (no live models required)
- Open-source polish: LICENSE, CONTRIBUTING, SECURITY, CODE_OF_CONDUCT, CI, editorconfig, README

**Open / next:**

- Live auth smoke as operator check (`probe` / `chat`) when agents are installed
- Harden sandbox further; optional three-way merge
- Phase 10: broader registry / parallel runs (separate isolations only)
- Wishlist UX: personas/workflows, richer diff viewer, plan→ticket board polish — see [WISHLIST.md](WISHLIST.md)

Ticket/mode fixes and pipeline strategy details: [STABILIZATION.md](STABILIZATION.md), [PIPELINE_STRATEGY.md](PIPELINE_STRATEGY.md).

---

## Design chronology (compact)

Full rejections and rationales: **[DECISIONS.md](DECISIONS.md)**. Narrative summary:

1. **Orchestrator + ACP client** — not an agent rewrite; Grok native ACP, Codex via adapter.
2. **User corrections** — reject plan-only review then apply later; require isolation, concrete review, gates, pinned ACP v1.
3. **Baseline / patch / apply / replay** — `include_local` vs `from_head`; complete patch capture; journaled apply; messageId = whole message.
4. **Four hard corrections** — no hardlinks; before/after self-contained; journaled not FS-atomic apply; atomic transcript replace on session load.
5. **Phased plan 0–10** — [AGENTIC_PLAN.md](AGENTIC_PLAN.md); full build of 0–9.
6. **Stabilization + chat-first UX** — modes, outcomes, auth, sandbox, recovery, retention, UI contract (D031).

---

## Open items (not blocking design)

- Optional three-way merge vs conflict-stop (design allows conflict-stop first)
- Default test command discovery (user-configured for MVP)
- Sandbox hardening on each OS beyond best-effort seatbelt/bwrap
- Wishlist items in [WISHLIST.md](WISHLIST.md)

---

## Explicit non-goals (until late phases)

- ACP v2  
- Parallel multi-writer on **one** isolation  
- Production launch via `npx -y`  
- Soft “trust workspace” = full machine access  
- Shipping private partner/session debug docs  

---

## How to update this file

After any design decision or major env/status change:

1. Bump **Last updated**  
2. Refresh the snapshot / open items  
3. Keep invariants in `AGENTS.md` / `DESIGN.md` as source of truth; this file is **narrative memory** only  
4. Prefer pointing to `DECISIONS.md` over duplicating long chronology  
