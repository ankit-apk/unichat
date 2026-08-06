# UniChat documentation

Canonical product and engineering docs for UniChat. Start with [`../AGENTS.md`](../AGENTS.md) if you are an automated agent or new contributor.

## Contents

| Document | Description |
|----------|-------------|
| [MEMORY.md](MEMORY.md) | Working memory: current status, compact chronology pointer, open items |
| [DESIGN.md](DESIGN.md) | Closed design: isolation, patch, apply, gates, persistence, security |
| [ACP.md](ACP.md) | Agent Client Protocol integration (Grok, Codex, others) |
| [AGENTIC_PLAN.md](AGENTIC_PLAN.md) | Phased implementation plan and exit criteria |
| [DECISIONS.md](DECISIONS.md) | Decision log: rejected approaches and why |
| [PIPELINE_STRATEGY.md](PIPELINE_STRATEGY.md) | Checkpoints, retry, sticky sessions, agent handoff |
| [STABILIZATION.md](STABILIZATION.md) | Product stabilization: auth, sandbox, recovery, E2E contracts |
| [WISHLIST.md](WISHLIST.md) | Product wishlist (remaining: personas + workflows #15) |
| [OPEN_SOURCE.md](OPEN_SOURCE.md) | OSS hygiene scan, publish notes, residual risks |
| [STABILIZATION.md](STABILIZATION.md) | (also above) product stabilization audit |

Also at repo root: [COMPAT.md](../COMPAT.md), [SECURITY.md](../SECURITY.md), [CONTRIBUTING.md](../CONTRIBUTING.md), [CHANGELOG.md](../CHANGELOG.md), [LICENSE](../LICENSE).

> **Note:** Private session/debug notes (e.g. one-off shop or partner debug dumps) must not ship in OSS docs. Do not add them under `docs/`.

## Product one-liner

**UniChat** is a multi-agent chat client: Grok Build and Codex (and other ACP agents) collaborate under an orchestrator that isolates work, reviews **actual diffs**, enforces deterministic gates, and applies changes with journaled recovery.

## Reading order for contributors

1. [`AGENTS.md`](../AGENTS.md) — hard invariants (do not violate)  
2. [DESIGN.md](DESIGN.md) — full model  
3. [STABILIZATION.md](STABILIZATION.md) — what is implemented for local-safe operation  
4. [PIPELINE_STRATEGY.md](PIPELINE_STRATEGY.md) — checkpoints / retry / sessions  
5. [AGENTIC_PLAN.md](AGENTIC_PLAN.md) — phases and remaining work  
6. [ACP.md](ACP.md) — protocol details  
7. [DECISIONS.md](DECISIONS.md) — history of corrections  
8. [WISHLIST.md](WISHLIST.md) — optional product ideas  
9. [MEMORY.md](MEMORY.md) — current snapshot / open items  

## Status

Design is **closed**. Core implementation covers phases **0–9** (harness through UI timeline). Wishlist UX 1–14 largely shipped; remaining product wishlist centers on **personas + custom workflows** (#15). Registry/parallel multi-isolation still open. See [MEMORY.md](MEMORY.md) and [WISHLIST.md](WISHLIST.md).
