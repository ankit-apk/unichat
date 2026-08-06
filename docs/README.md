# UniChat documentation

Canonical product and engineering docs for UniChat. Start with [`../AGENTS.md`](../AGENTS.md) if you are an automated agent.

## Contents

| Document | Description |
|----------|-------------|
| [MEMORY.md](MEMORY.md) | Working memory: env, chronology of design sessions, open items |
| [DESIGN.md](DESIGN.md) | Closed design: isolation, patch, apply, gates, persistence, security |
| [ACP.md](ACP.md) | Agent Client Protocol integration (Grok, Codex, others) |
| [AGENTIC_PLAN.md](AGENTIC_PLAN.md) | Phased implementation plan and exit criteria |
| [DECISIONS.md](DECISIONS.md) | Decision log: rejected approaches and why |
| [PIPELINE_STRATEGY.md](PIPELINE_STRATEGY.md) | Checkpoints, retry, sticky sessions, agent handoff |
| [WISHLIST.md](WISHLIST.md) | Product wishlist (modes, diff UX, plan → tickets) |

## Product one-liner

**UniChat** is a multi-agent chat client: Grok Build and Codex (and other ACP agents) collaborate under an orchestrator that isolates work, reviews **actual diffs**, enforces deterministic gates, and applies changes with journaled recovery.

## Reading order for new contributors

1. `AGENTS.md` (invariants)  
2. `DESIGN.md` (full model)  
3. `AGENTIC_PLAN.md` (what to build next)  
4. `ACP.md` (protocol details)  
5. `DECISIONS.md` (history of corrections)  
6. `MEMORY.md` (current snapshot)
