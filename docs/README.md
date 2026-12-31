# UniChat documentation

Canonical product and engineering docs for UniChat. Start with [`../AGENTS.md`](../AGENTS.md) if you are an automated agent or new contributor.

## Contents

| Document | Description |
|----------|-------------|
| [MEMORY.md](MEMORY.md) | Working memory: current status, compact chronology pointer, open items |
| [STRATEGY.md](STRATEGY.md) | Production OSS north star, freeze list, competitive map, 0.2 DoD |
| [PRODUCT_IMPROVEMENTS.md](PRODUCT_IMPROVEMENTS.md) | Prioritized next opportunities from operator readiness through scale |
| [UX.md](UX.md) | Mode spine: Ask → Plan → Approve → Tickets → Execute |
| [DESIGN.md](DESIGN.md) | Closed design: isolation, patch, apply, gates, persistence, security |
| [ACP.md](ACP.md) | Agent Client Protocol integration (Grok, Codex, others) |
| [AGENTIC_PLAN.md](AGENTIC_PLAN.md) | Phased implementation plan and exit criteria |
| [DECISIONS.md](DECISIONS.md) | Decision log: rejected approaches and why |
| [PIPELINE_STRATEGY.md](PIPELINE_STRATEGY.md) | Checkpoints, retry, sticky sessions, agent handoff |
| [STABILIZATION.md](STABILIZATION.md) | Product stabilization: auth, sandbox, recovery, E2E contracts |
| [WISHLIST.md](WISHLIST.md) | Product wishlist (personas + workflows shipped; residual polish) |
| [OPEN_SOURCE.md](OPEN_SOURCE.md) | OSS hygiene scan, publish notes, residual risks |
| [FACTORY.md](FACTORY.md) | Software factory: decide, enforce, split, land, improve |
| [FACTORY_DAILY.md](FACTORY_DAILY.md) | Daily improve loop |
| [USER_FLOWS.md](USER_FLOWS.md) | UI verification map |

Also at repo root: [COMPAT.md](../COMPAT.md), [SECURITY.md](../SECURITY.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [CHANGELOG.md](../CHANGELOG.md), [LICENSE](../LICENSE).

> **Note:** Private session/debug notes (e.g. one-off shop or partner debug dumps) must not ship in OSS docs. Do not add them under `docs/`.

## Product one-liner

**UniChat** is a multi-agent chat client: users select ACP proposer/reviewer models, then an orchestrator preserves their sessions, isolates edits, reviews **actual diffs**, enforces deterministic gates, and applies changes with journaled recovery.

## Reading order for contributors

1. [`AGENTS.md`](../AGENTS.md) — hard invariants (do not violate)  
2. [DESIGN.md](DESIGN.md) — full model  
3. [STRATEGY.md](STRATEGY.md) — production wedge vs Super / peers, 0.2 DoD  
4. [STABILIZATION.md](STABILIZATION.md) — what is implemented for local-safe operation  
5. [PIPELINE_STRATEGY.md](PIPELINE_STRATEGY.md) — checkpoints / retry / sessions  
6. [AGENTIC_PLAN.md](AGENTIC_PLAN.md) — phases and remaining work  
7. [ACP.md](ACP.md) — protocol details  
8. [DECISIONS.md](DECISIONS.md) — history of corrections  
9. [PRODUCT_IMPROVEMENTS.md](PRODUCT_IMPROVEMENTS.md) — prioritized next product work
10. [WISHLIST.md](WISHLIST.md) — historical / optional product ideas
11. [MEMORY.md](MEMORY.md) — current snapshot / open items

## Status

Design is **closed**. Core implementation covers phases **0–9**. Personas/workflows and D037 configurable model seats/post-response review shipped. **0.2 control-plane pack** (synthesis, evidence, stock gates on workflow, reliability) is in tree — see [STRATEGY.md](STRATEGY.md). Operator readiness and registry/parallel multi-isolation remain open.
