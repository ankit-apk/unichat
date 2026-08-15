# UniChat — closed design

Status: **implementation-ready**  
Supersedes informal chat proposals. Conflicts with this doc are bugs unless `DECISIONS.md` is updated first.

---

## 1. Product

### 1.1 Vision

UniChat is a **global chat application** for software work where:

- Users talk in a persistent conversation UI  
- Each conversation selects enabled ACP **proposer** and **reviewer** models
- Grok Build and Codex are built-in defaults, not hard-coded seats
- For file changes, the reviewer **reviews concrete artifacts**
- Users import one or more folders  
- Final output is **text + a journaled apply** of accepted file changes  

### 1.2 Roles

| Component | Role |
|-----------|------|
| UniChat | ACP **client**, orchestrator, isolation, gates, apply, history, UI |
| Selected proposer | Any enabled ACP agent/model; read-only for chat/plan, isolation RW for edits |
| Selected reviewer | Any enabled ACP agent/model; always read-only for its review seat |
| Grok Build | Built-in ACP profile; default proposer |
| Codex via codex-acp | Built-in ACP profile; default reviewer |
| Other agents | Registry profiles with command/args and discovered model options |

### 1.3 What ACP is (and is not)

- ACP = JSON-RPC client↔agent (like LSP for coding agents)  
- Transport: local **stdio** subprocesses (MVP); remote HTTP/WS later  
- ACP does **not** define multi-agent debate — UniChat owns the loop  
- See [ACP.md](ACP.md) for methods and wiring  

---

## 2. End-to-end run contract

```
capture exact baseline
  → isolate
  → edit (selected proposer)
  → test (same isolation + OS sandbox)
  → review concrete state (selected reviewer, OS/FS read-only)
  → revise… (bounded rounds)
  → verify unchanged review surface (REQUIRED)
  → journaled, locked, recoverable apply
  → verify destination
  → quarantine on ambiguity
```

**Invariant:** A file-changing run is never approved from a plan or prose alone. Its selected reviewer checks the concrete tree, and final verification is never optional. A read-only answer or plan may finish first and offer a user-triggered second opinion.

---

## 3. Baseline

### 3.1 Modes

| Mode | Meaning |
|------|---------|
| `include_local` | Exact **policy-filtered** workspace at run start (tracked dirt + untracked non-ignored, etc.) |
| `from_head` | Git `HEAD` only (ignore local dirt) |
| `from_ref` (later) | Named commit/branch/tag |

UI and run record **must** store which mode was used.

### 3.2 Dirty Git warning

A **worktree at HEAD does not include** staged, unstaged, or untracked files.  
`include_local` requires **materialization** of the visible workspace under policy, not worktree-only.

### 3.3 Inclusion policy (shared with tree-id and patch)

| Default | Category |
|---------|----------|
| Include | Tracked files at current worktree content |
| Include | Untracked **non-ignored** files |
| Exclude | gitignore / exclude patterns |
| Exclude | Secret globs (`.env`, keys, etc.) |
| Exclude | Generated/heavy dirs (`node_modules`, build outs) unless allowlisted |
| Configurable | “Include ignored” (warn; still apply secret deny-list) |

**Review surface** uses the same policy so test artifacts do not thrash hashes.

### 3.4 Baseline identity

`baseline_id` = deterministic hash of sorted inventory:

- relative path  
- file type (`file` \| `symlink` \| …)  
- mode  
- content hash (or symlink target)  
- policy version  
- optional `git_head` when applicable  

Store **baseline blobs** (or content-addressed objects) needed for apply preconditions and three-way merge — do not rely only on live Git objects.

---

## 4. Isolation

### 4.1 Rules

| Rule | Detail |
|------|--------|
| Per **run** isolation | Not “forever shared agent cwd on user tree” |
| No hardlinks of writable project files | Agent write must not mutate live files via shared inode |
| CoW/reflink preferred | APFS clonefile / `cp --reflink=auto` / etc.; else full copy |
| Never copy live `.git` | Disposable **worktree** + dirty overlay, **or** scratch repo from snapshot |
| Parallel agents (later) | **Separate** isolations only |
| Cancel/crash | Quarantine or discard isolation; do not leave half-applied live edits |

### 4.2 Materialization strategies

**`from_head` (Git):** disposable worktree at HEAD (or ref); clean tree.  

**`include_local`:**  

1. Record baseline inventory + blobs  
2. Create isolation directory  
3. Populate via CoW/copy of included files  
4. If Git metadata needed inside isolation: worktree base + **overlay** dirty/untracked from live tree, **or** scratch repo from snapshot — never share the live `.git` directory by recursive copy  

### 4.3 Additional roots

Each root has explicit access:

- `read-write` | `read-only`  

Primary project: typically RW in isolation. Docs/shared-lib: typically RO.  
Enforce in client-mediated FS **and** OS sandbox. RO roots must not be writable overlays.

### 4.4 Path safety (isolation and apply)

Beyond rejecting `..`:

- Resolve and validate **parent symlinks** (escape via linked parents)  
- Canonical path must stay inside allowed roots  
- Detect **case** and **Unicode** normalization collisions on case-insensitive / normalizing filesystems  
- Renames: validate **source and destination** paths  

---

## 5. Patch bundle (authoritative change log)

### 5.1 Role

| Source | Role |
|--------|------|
| ACP tool_call / `fs/write_text_file` | Timeline **telemetry** only |
| Inventory diff → **Patch Bundle** | **Source of truth** for review and apply |

Agents may write via shell without ACP write events; inventory still catches changes.

### 5.2 Bundle structure (conceptual)

```
PatchBundle {
  schema_version
  baseline_id
  result_tree_id      // inventory hash after edit+test (review surface policy)
  run_id, round_id
  policy
  entries[]
  git_meta?           // optional rename hints, submodule pins
}
```

### 5.3 Self-contained entries

Each affected path:

```
PatchEntry {
  path                 // primary path identity
  from_path?           // rename source
  before: FileState | absent
  after:  FileState | absent
}

FileState {
  present
  type                 // file | symlink | …
  mode
  content_hash
  blob_ref?            // content-addressed
  symlink_target?
}
```

| Op | before | after |
|----|--------|-------|
| add | absent | state |
| modify | baseline state | new state |
| delete | state | absent |
| rename | state at from_path (+ dest before preconditions) | state at path |

**Apply** checks live filesystem against **`before`** (and rename source) before writing **`after`**.  
Human-readable unified diffs are **UI only**; apply uses entries + blobs.  
Binaries: full blob (e.g. base64 or object store), not broken text diffs.  
Submodules: default pin commit only; no huge recurse unless opted in.

---

## 6. Agents in the loop

### 6.1 Grok (editor)

- Session `cwd` = isolation root  
- RW only within allowed RW roots  
- May run tools/shell under OS sandbox  
- Produces tree changes; UniChat builds patch bundle  

Launch (automated): pin binary; include **`--no-auto-update`** (and/or config `auto_update = false`).

### 6.2 Codex (reviewer)

- Same isolation tree as **read-only** at **OS/FS level** (not only advertised mode)  
- Client **denies** `fs/write_text_file` for reviewer role  
- Writable scratch **outside** project if required; never applied  
- Input: task context + patch summary + `baseline_id` / `result_tree_id` + RO tree  
- Output: structured findings (blocking/high/…) + optional JSON trailer  

### 6.3 Soft role prompts

Application-level instructions (“you are the reviewer…”) are **not** an ACP system-message primitive. Useful but soft; gates are hard.

### 6.4 Auth

- Conditional on **advertised methods** and current auth state  
- Secrets via **Keychain/credential store** references — not raw keys in agent registry files  

---

## 7. Tests

- Run **inside isolation** and **same OS sandbox** as agent work  
- Network/write policy explicit (default conservative)  
- Order: edit → **test** → freeze `result_tree_id` for review  
- **Final verify** may re-run tests; if tests mutate review surface → hash mismatch → fail or re-review  
- Prefer hermetic tests; exclude known artifact paths via shared ignore policy  

---

## 8. Deterministic gates (consensus)

Model JSON trailer is **one signal**, not the decider.

A round may complete only if required gates pass:

| Gate | Rule |
|------|------|
| Review schema | Findings/trailer validate; malformed ≠ aligned |
| Findings | No open **blocking/high** (policy-defined) |
| Tests | Required command(s) exit 0 |
| Diff identity | Review recorded for **current** `result_tree_id` |
| Final verify | After review_ok: hash **unchanged**, tests still pass, no blocking findings |
| Terminal outcomes | timeout, crash, cancel, max_rounds, auth failure — all explicit |

“Both models said aligned” is **insufficient**.

---

## 9. Apply (journaled and recoverable)

### 9.1 Not atomic

Multi-file updates on normal filesystems are **not** truly atomic. Do not claim ACID. Claim:

**locked + write-ahead journal + rollback bundle + idempotent recovery + quarantine**

### 9.2 Protocol

1. Acquire **destination lock** (per live root)  
2. Write **WAL journal** (ordered entries, expected befores, target afters)  
3. Capture **rollback bundle** (current live bytes for paths that will change)  
4. For each entry: verify live matches **`before`** (path-scoped concurrency check); write **`after`**  
5. **Destination verify** against `after` hashes/modes/types  
6. Mark journal committed; retain rollback per policy TTL  
7. Ambiguous crash → recovery: finish if committed+verified; else rollback or **quarantine**  

### 9.3 Concurrency with user edits

- User may edit live tree during the run (isolation is separate)  
- Before apply: for each bundle path, compare live to **`before`**  
- Overlapping drift → **conflict** — never silent overwrite  
- Prefer **path-scoped** conflicts (unrelated user edits elsewhere do not block)  
- MVP may stop entire apply on any conflict; three-way merge is optional later (base=`before`, ours=live, theirs=`after`)  

### 9.4 Directory safety

- **Never** recursive delete of inferred directory trees  
- Delete only **explicit paths** in the bundle  
- Remove directories only if **verified empty** and required by intent  

### 9.5 Concurrent UniChat applies

Serialize applies per destination root via lock.

---

## 10. Run state machine

Persist `state` on the run record for restart recovery:

```
created
baselining
isolating
editing
testing
reviewing
revising
verifying
awaiting_approval
applying
verifying_destination
completed
failed
cancelled
quarantined
```

| State | Restart guidance |
|-------|------------------|
| editing / testing / reviewing / revising / verifying | Resume or safe fail; keep isolation until TTL |
| awaiting_approval | Safe; isolation + bundle intact |
| applying | **Danger** — journal + lock + rollback; never double-apply blindly |
| quarantined / failed | Manual inspect; no auto-apply |

Also store: `run_id`, `round_id`, `baseline_id`, `result_tree_id`, agent session ids, error cause, isolation path, rollback path.

---

## 11. History and persistence

### 11.1 Two projections

| Projection | Source of truth | Replay rules |
|------------|-----------------|--------------|
| **UniChat run timeline** | Orchestrator events (rounds, gates, bundles, apply) | Native IDs only; **never** rebuild from ACP replay |
| **Agent session transcript** | ACP session updates | See below |

### 11.2 What to persist (minimum)

- Agent id + version  
- ACP session id  
- Protocol version negotiated  
- Message / tool-call ids when present  
- Prompt **request** id  
- Sequence within UniChat run (not used as cross-load join key for agent chunks)  
- Run id + round id  
- Diff baseline / result tree ids  
- Stop reason  
- Raw event payloads (forward compatibility)  

### 11.3 Live streaming reduction

- Chunks with same `messageId` belong to **one message** — concatenate/reduce; do **not** upsert “chunk as whole message” by id (would keep only last chunk)  
- Tool updates merge by `toolCallId`  
- Persist entity snapshots at safe points (end of turn/round), not one final-chunk-only row  

### 11.4 `session/load`

1. Buffer **complete** successful replay  
2. Reduce chunks/tool updates into entities  
3. **Atomically replace** agent transcript projection for that session  
4. If load **fails midway** → **keep previous projection** unchanged  

If stable ids absent: still full rebuild from that successful load (never blind append by local sequence).

### 11.5 `session/resume`

No history replay; keep projection; continue live reduction.

### 11.5.1 Sticky seat identity

Conversation continuity and token-cache reuse require stable, role-specific ACP sessions. A binding is identified by:

`conversation + seat + agent launch/model fingerprint + workspace access + isolation cwd`

- The proposer and reviewer never share one ACP session, even when they use the same agent/model.
- A read-only proposer session never becomes a read-write session; changing access selects a separate binding.
- Switching models selects a separate binding. If the user switches back during the same epoch, the prior compatible binding may be reused.
- A stable conversation isolation epoch keeps `cwd` unchanged across turns. Apply, `/reset`, folder/baseline change, missing isolation, or process/session failure creates a hard boundary.
- On server restart, use capability-gated `session/load`; apply the atomic replay rules above. Persist configuration fingerprints, not launcher secrets.

### 11.6 UI implication

Chat list should prefer **UniChat timeline** summaries per round (status, hashes, findings), not N stream chunks as permanent rows that desync from agent replay.

### 11.7 Chat-first UX contract

The default product surface is a conversation, not an orchestration dashboard.

- **Ask** is the quiet default. Plan is the other composer mode. Execute is reached from tickets, not as a third everyday mode.
- The main transcript shows user messages and useful final answers. Editor, reviewer, test, gate, retry, and apply events reduce into one **run summary card** with optional details.
- Controls are contextual: Stop appears only while running; Retry only after a retryable failure; Continue only at the review ceiling; Review / Apply only when a non-empty patch exists.
- Plan is represented as a task card / plan surface with an explicit implementation action. Raw plan JSON and ticket state transitions do not pollute the conversation.
- The project picker lives in persistent app chrome and shows the repository name. Absolute paths and agent/model details are progressive disclosure.
- Changes remain closed until requested. The review drawer shows files, diff, selection, explanation, and the single apply checkpoint. An empty selection never means “apply all.”
- User-facing outcomes distinguish **answered**, **no changes**, **changes ready**, **applied**, **failed**, and **quarantined**.
- The interface always states whether work is isolated or has reached the live project.

### 11.8 Team Recipe contract

**Team Recipe** is the user-facing name for an optional, reusable lineup of agents for one request. Internal/API vocabulary remains `workflow`, and engine jobs retain their distinct semantics; friendly roles are presentation presets, not a collapsed execution model.

- Read-only recipes (`ask`, `plan`, `review_plan`) may finish without a concrete code review.
- A recipe with `edit`, `implement`, or `custom` must have a concrete `review` after the final write-capable step. Validate on settings save and again at run start.
- Every file-changing recipe performs required final stable-tree verification before `changes_ready` or apply.
- Multiple concrete reviews bind to the same review surface and aggregate deterministically. Blocking/high findings are monotonic until a new write creates a new review surface; a later aligned response cannot erase them.
- Human pause/resume preserves the accumulated reviews and evidence for that review surface.
- Recipe progress reduces into the durable run summary with optional process details; it does not become a wall of permanent chat bubbles.

Initial templates: Careful change; Plan and critique; Implement ticket carefully; Dual review; Plan, approve, then build. Recipes remain linear in v1—no graphs, branching, or shared-isolation parallel writers.

### 11.9 Proposer/reviewer chat contract

- The composer exposes one **initial model**. Reviewer and executor are chosen when the user starts Get reviewed or Execute.
- Selections persist on the conversation and are copied into each run's task context so retry/resume uses the exact same seats.
- Ask, Plan, and Tickets complete after the proposer response. The completed run exposes **Get reviewed** whenever the answer text is still available; UniChat does not spend reviewer tokens before the user chooses it.
- An on-demand review runs in the conversation's sticky read-only reviewer session, appears as a reviewer chat reply, and records reviewer identity/count/summary on the run checkpoint.
- Changing the reviewer after the proposer finishes is allowed; the chosen reviewer is persisted when review starts.
- File-changing runs are different: they automatically enter concrete-state review and deterministic gates. The post-response button never replaces or weakens that review.
- The API may omit a reviewer for read-only chat, but first-party clients select one when an enabled agent exists. **Ship carefully** refuses to start without one.

---

## 12. Security summary

| Control | Requirement |
|---------|-------------|
| Roots | Canonicalize; symlink-safe; per-root RO/RW |
| Client FS | Enforce boundaries on every `fs/*` |
| Direct agent tools | OS/runtime sandbox |
| Reviewer | OS/FS read-only + client write deny |
| Tests | Same sandbox |
| Secrets | Credential store; deny-list in baseline/bundle |
| Trust UX | Never means unrestricted host access |

---

## 13. Extensibility

Agent registry (conceptual):

```json
{
  "id": "grok",
  "command": "grok",
  "args": ["--no-auto-update", "agent", "stdio"],
  "role": "primary",
  "pinnedVersion": "…"
}
```

Pipelines: `single`, `align-loop`, later custom sequences.  
Parallel: only with **separate isolations**.

---

## 14. MVP definition of done

User can:

1. Import folder with baseline mode  
2. Choose proposer/reviewer models and keep their conversation sessions warm
3. Ask or plan, then explicitly request a reviewer second opinion
4. Run proposer → test → reviewer checks concrete diff → revise until gates → final verify
5. Approve self-contained patch bundle
6. Journaled apply with conflict/quarantine behavior
7. Timeline/history survives restart without transcript corruption
8. Add ACP agents via registry without core rewrite

---

## 15. Related docs

- [ACP.md](ACP.md) — protocol  
- [AGENTIC_PLAN.md](AGENTIC_PLAN.md) — build phases  
- [DECISIONS.md](DECISIONS.md) — rejected alternatives  
- [MEMORY.md](MEMORY.md) — session memory  
- [../AGENTS.md](../AGENTS.md) — agent on-ramp  
