# Agentic development plan

Phased build order for UniChat. **Do not skip phase exit criteria** to chase UI or multi-agent demos.

Source design: [DESIGN.md](DESIGN.md). Agent on-ramp: [../AGENTS.md](../AGENTS.md).

---

## Guiding rules

1. Concrete state review only (no plan-only approval)  
2. Isolation first (CoW/copy; no project hardlinks; no live `.git` copy)  
3. Authoritative patch bundle  
4. Journaled apply  
5. Deterministic gates  
6. ACP v1 + capability gates + pinned versions  
7. UniChat timeline ≠ agent transcript  

---

## Phase 0 — Foundations

**Goal:** Reproducible toolchain contract.

| Work | Exit criteria |
|------|----------------|
| Init package/repo structure, lint/test skeleton | Basic test command green |
| Pin `@agentclientprotocol/sdk`, `@agentclientprotocol/codex-acp` | Lockfile |
| Document Grok/Codex CLI versions | `COMPAT.md` or matrix artifact |
| Grok automated flags (`--no-auto-update`) | Documented in launcher config |
| Capability probe script for both agents | JSON matrix of caps/auth methods |
| Secret storage interface (Keychain refs) | Stub + design note |

**Not in scope:** Orchestrator, UI, apply.

---

## Phase 1 — Headless ACP harness

**Goal:** Reliable client I/O + process supervision.

| Work | Exit criteria |
|------|----------------|
| Spawn/supervise (crash, timeout, stderr limits, orphans) | Tests pass |
| JSON-RPC stdio framing | Round-trip |
| initialize → capability store → conditional auth | Grok + Codex |
| session/new + session/prompt + session/update stream | Final text + stopReason |
| Permission hook (default safe) | Policy injectable |
| Persist raw events (ids, versions, payloads) | On-disk log |

**Exit demo:** `unichat probe grok "…"` / `unichat probe codex "…"`.

---

## Phase 2 — Baseline & isolation

**Goal:** Correct workspace capture without touching live tree via links.

| Work | Exit criteria |
|------|----------------|
| Inclusion + secret + ignore policy | Shared module |
| Modes `include_local` \| `from_head` | Both tested |
| Inventory + `baseline_id` | Deterministic |
| CoW/reflink or full copy; **no hardlinks** of project files | Mutation test: isolation write ≠ live |
| No live `.git` copy; worktree+overlay or scratch repo | Proven |
| Per-root RO/RW | Enforced |
| Path canonicalize: symlink parents, case/Unicode | Escape tests fail closed |

**Exit demo:** `unichat isolate <path> --mode include_local`.

---

## Phase 3 — Patch bundle & tree identity

**Goal:** Self-contained authoritative changes.

| Work | Exit criteria |
|------|----------------|
| Inventory diff → Patch Bundle | Fixture suite |
| Entries with **before + after** | Schema validation |
| Untracked, binary, mode, symlink, rename | Covered |
| Shared ignore policy with review surface | Test dirt excluded when configured |
| `result_tree_id` | Stable re-hash |
| Blob store | Rehydrate bundle |

---

## Phase 4 — Single-agent run (Grok)

**Goal:** edit → test → bundle without Codex.

| Work | Exit criteria |
|------|----------------|
| Run state machine persisted | Restart knows state |
| Grok on isolation cwd | Edits only isolation |
| Sandbox + client FS boundaries | Tests |
| Configurable test command | Non-zero fails run |
| Bundle after edit+test | Attached to run |
| Approval gate hook | CLI auto-approve only for tests |

---

## Phase 5 — Journaled apply

**Goal:** Safe live-tree update.

| Work | Exit criteria |
|------|----------------|
| Destination lock | Concurrent apply blocked |
| WAL journal + rollback bundle | Crash recovery |
| Verify live == `before` then write `after` | Drift → conflict |
| Rename source+dest path safety | Tests |
| No recursive dir wipe; explicit paths; empty rmdir only | Safety tests |
| Destination verify | Mismatch → rollback/quarantine |
| Idempotent recovery in `applying` | Crash-point matrix |

---

## Phase 6 — Codex concrete review

**Goal:** Read-only second agent on real tree + bundle.

| Work | Exit criteria |
|------|----------------|
| OS/FS RO isolation for Codex | Writes fail |
| Client denies reviewer writes | Always |
| Prompt with hashes + RO tree + summary | Review uses paths |
| Structured findings + validator | Malformed ≠ aligned |
| Record reviewed `result_tree_id` | Must match current |

---

## Phase 7 — Alignment loop + gates

**Goal:** Bounded multi-round orchestration.

```
edit → test → freeze tree id → review → revise | final verify → approval → apply
```

| Work | Exit criteria |
|------|----------------|
| max_rounds, cancel, timeout | Explicit terminal states |
| All deterministic gates | Integration tests |
| Post-review dirt fails hash / re-review | Test |
| Required final verification | Cannot skip in prod path |

---

## Phase 8 — Persistence & replay

**Goal:** Correct history across restarts.

| Work | Exit criteria |
|------|----------------|
| UniChat timeline vs agent projection | Separated |
| Live reduce chunks by messageId (full text) | No last-chunk-only bug |
| session/load: buffer → reduce → atomic replace | Mid-fail keeps prior |
| session/resume: no rebuild | Documented + tested |
| Raw payloads retained | Debug export optional |

---

## Phase 9 — Product UI

**Goal:** Timeline-first chat without new protocol semantics.

| Work | Exit criteria |
|------|----------------|
| Conversation + run timeline | Multi-round readable |
| Import folder + baseline mode + root access | Wired to Phase 2 |
| Diff panel from patch bundle | Not telemetry-only |
| Permissions, cancel, quarantine UX | Wired |
| History restore | Restart-safe |

---

## Phase 10 — Extensibility

| Work | Exit criteria |
|------|----------------|
| Agent registry | Third ACP agent without core rewrite |
| Pipeline templates | Config-driven |
| Parallel | Separate isolations only |
| Optional three-way merge | Text only; else conflict UI |

---

## Recommended early vertical slice

Order for a correct demo (CLI-first):

1. Phase 1 probe  
2. Phase 2 isolate + no live mutation  
3. Phase 4 Grok edit + test  
4. Phase 3 bundle (can overlap 4)  
5. Phase 5 apply + conflict  
6. Phases 6–7 Codex + loop  
7. Phase 8 then 9  

---

## Using agents on UniChat itself

| Phase band | Implement | Review focus |
|------------|-----------|--------------|
| 0–1 | Harness | Process safety, pins |
| 2–3 | Isolation + bundle | Mutation/escape fixtures |
| 4–5 | Run + apply | Crash/conflict matrix |
| 6–7 | Loop + gates | Integration golden paths |
| 8 | Persistence | Load/replay tests |
| 9 | UI | E2E smoke |

Prefer feature branches/worktrees for UniChat development (same isolation discipline).

---

## Explicit non-goals until Phase 10+

- Plan-only multi-agent approval  
- Shared live tree multi-writer  
- Production `npx -y`  
- ACP v2 default  
- UI before harness + isolation + apply correctness  

---

## Definition of MVP shipped

See DESIGN.md §14. Short form: isolate → Grok → test → Codex on concrete diff → gates → journaled apply → durable timeline.
