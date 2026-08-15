# AGENTS.md — UniChat agent memory

**Read this first** before any design change or implementation. This file is the on-ramp; detailed specs live under `docs/`.

## What UniChat is

UniChat is a **global multi-agent chat app** that:

- Speaks **ACP (Agent Client Protocol) v1** as a **client**
- Connects **Grok Build** (`grok agent stdio`) and **Codex** (via pinned `@agentclientprotocol/codex-acp`)
- Lets each conversation start with any enabled ACP **model** (Grok/Codex remain the defaults)
- Lets users **import folders**, keep **conversation/run history**, and optionally connect **other ACP agents**
- **Ask** and **Plan** return a primary reply first; **Get reviewed**, **Create tickets**, and **Execute** are explicit follow-ups. Execute still runs **selected proposer edits → test → selected reviewer checks concrete state → revise → verify → journaled apply**

UniChat is **not** an agent rewrite. Agents are subprocesses. UniChat **orchestrates**, **isolates**, **gates**, and **applies**.

## Status

| Item | State |
|------|--------|
| Design | **Closed** (implementation-ready) |
| Code / scaffold | **Implemented** — CLI, orchestrator, isolation, patch, apply, SQLite, web UI |
| Open-source polish | **Done** — LICENSE, CONTRIBUTING, SECURITY, CODE_OF_CONDUCT, CI, README |
| Product strategy | [docs/STRATEGY.md](docs/STRATEGY.md) — control plane (not Super clone); 0.2 pack in tree |
| Next build step | Operator live smoke, sandbox harden, unified ControlPlan executor, phase 10 parallel isolations |

## Hard invariants (do not violate)

1. **Review concrete state, not plans.** For file changes, the selected reviewer checks the isolation tree + patch bundle hashes. Final verification is **required**. Answers/plans may instead offer an explicit, user-triggered read-only second opinion.
2. **Isolated workspace per run.** Never two writers on the user’s live tree. CoW/reflink or **full copy** only — **never hardlink** writable project files. **Never copy** the live `.git`; use disposable worktree + overlay or scratch repo from snapshot.
3. **ACP roots ≠ security.** Canonicalize paths; gate client FS; OS-sandbox direct agent tools; per-root `read-only` | `read-write`.
4. **Authoritative diff = inventory/patch bundle**, not ACP `fs/write` telemetry.
5. **Patch entries are self-contained:** each path has **`before` and `after`** (presence, type, mode, hash, blob). Renames need source **and** destination preconditions.
6. **Apply is journaled and recoverable**, not filesystem-atomic. Lock, WAL journal, rollback bundle, destination verify, quarantine on ambiguity. No recursive dir wipe.
7. **Consensus = deterministic gates**, not model-written JSON alone.
8. **ACP v1 only** for MVP; capability-gate every optional method; pin SDK/adapter/CLI versions; no production `npx -y`; Grok automated: `--no-auto-update`.
9. **Replay:** `messageId` = whole message, not a chunk. On successful `session/load`: buffer full replay → reduce to entities → **atomic replace** agent transcript. Mid-load failure → keep previous projection. UniChat run timeline is **never** rebuilt from agent replay.
10. **Tests run in the same OS sandbox** as the agent work; post-review tree drift fails the stable-hash gate (or forces re-review).

## Locked pipeline

```
capture exact baseline
  → isolate (CoW/copy; no project hardlinks; no live .git copy)
  → edit (selected proposer, RW isolation)
  → test (same isolation + sandbox)
  → review concrete state (selected reviewer, OS/FS read-only)
  → revise… (loop under max_rounds)
  → verify unchanged review surface (required)
  → journaled, locked, recoverable apply
  → verify destination
  → quarantine on ambiguity
```

Baseline modes: **`include_local`** (default) | **`from_head`**. Dirty worktree-at-HEAD alone is **not** include_local — materialize exact policy-filtered workspace.

## Doc map

| Doc | Purpose |
|-----|---------|
| [docs/README.md](docs/README.md) | Index of all documentation |
| [docs/MEMORY.md](docs/MEMORY.md) | Session history, environment, open items |
| [docs/DESIGN.md](docs/DESIGN.md) | Full closed product/technical design |
| [docs/ACP.md](docs/ACP.md) | ACP roles, methods, Grok/Codex wiring |
| [docs/AGENTIC_PLAN.md](docs/AGENTIC_PLAN.md) | Phased implementation plan |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Decision log (what we rejected and why) |
| [docs/PIPELINE_STRATEGY.md](docs/PIPELINE_STRATEGY.md) | Checkpoints, retry, sticky sessions |
| [docs/STABILIZATION.md](docs/STABILIZATION.md) | Auth, sandbox, recovery, contracts |
| [docs/PRODUCT_IMPROVEMENTS.md](docs/PRODUCT_IMPROVEMENTS.md) | Prioritized next product and reliability opportunities |
| [docs/WISHLIST.md](docs/WISHLIST.md) | Product wishlist |

## Implementation order (do not skip ahead)

0. Foundations (pins, COMPAT matrix)  
1. Headless ACP harness + process supervision  
2. Baseline + isolation  
3. Patch bundle + tree ids  
4. Single-agent Grok run  
5. Journaled apply  
6. Codex RO review of concrete state  
7. Alignment loop + gates  
8. Persistence / replay  
9. UI timeline  
10. Registry / parallel (separate isolations only)

## Anti-patterns (reject in review)

- Grok proposes → Codex approves plan → Grok applies later from memory  
- Shared live working tree for agents  
- Hardlink isolation of user files  
- `rm -rf` based on inferred directories  
- Upserting stream **chunks** by `messageId` as if each chunk were the full message  
- Treating “both models said aligned” as done without gates  
- `npx -y` as production agent launch  
- Equating “trust workspace” with unrestricted host access  

## When changing design

1. Update `docs/DESIGN.md` and `docs/DECISIONS.md`  
2. Update this invariants list if anything hardens/softens  
3. Update `docs/MEMORY.md` with date + summary  
4. Do **not** implement orchestrator logic that contradicts DESIGN.md  

## Subagent brief (copy into task prompts)

> UniChat: ACP v1 client. Isolate with CoW/copy (no hardlinks, no .git copy). The selected proposer edits isolation; tests run in sandbox; the selected reviewer checks the concrete patch bundle (before/after) read-only; deterministic gates; journaled apply with path/symlink/case safety. Read AGENTS.md + docs/DESIGN.md + docs/AGENTIC_PLAN.md. Do not scaffold past the assigned phase.
