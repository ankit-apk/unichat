# Pipeline strategy — checkpoints, retry, agent-driven iteration

**Status:** Accepted for implementation  
**Related:** [DECISIONS.md](./DECISIONS.md) D024–D026, [DESIGN.md](./DESIGN.md) §6–8

---

## 1. Principles

1. **Checkpoints over all-or-nothing** — never re-pay isolation + editor when only reviewer failed.  
2. **Agents propose; UniChat enforces** — models suggest continue/stop; **gates** remain the hard floor.  
3. **Default is short** — happy path is 1 editor turn → 1 review → final output. Extra rounds only when requested.  
4. **`maxRounds` is a ceiling**, not a target.  
5. **Sticky ACP sessions within an epoch** for cache/cost, keyed by seat + agent/model configuration + access + cwd; **`/reset`** and hard boundaries force new sessions.

---

## 2. Checkpoints

| ID | Name | Artifacts |
|----|------|-----------|
| C0 | Intent | prompt, folder, model settings |
| C1 | Isolation | isolation_path, baseline_id |
| C2 | Editor turn | last_editor_text, tree |
| C3 | Tests | pass/fail detail |
| C4 | Patch frozen | result_tree_id, patch_bundle_path, change_count |
| C5 | Review | review decision, iterate flag |
| C6 | Gates / verify | gate results |
| C7 | Outcome | final_reply, completed \| awaiting_apply \| failed |

---

## 3. Decision table

| Event | Next agent | Session reuse | Checkpoint | Notes |
|-------|------------|---------------|------------|--------|
| User message (same epoch) | Proposer | Compatible sticky proposer binding | C0→C1 reuse if epoch OK | Same agent/model/access/cwd |
| User message (new epoch) | Proposer | `session/new` | C1 new isolation | Folder/baseline/apply/reset/lost isolation |
| Proposer done, read-only response | User decision | Keep proposer; reviewer not started yet | C2→C7 | Offer **Run review** when selected |
| User requests prose review | Reviewer | Compatible sticky RO reviewer binding | C7 review metadata | Reviewer reply; no apply authority |
| Editor done, has changes | Reviewer | Sticky reviewer if live | C4→C5 | Review required |
| Reviewer `approve` + gates OK | — (optional synthesize) | Same editor if synthesize | C6→C7 | Stop; no forced rounds |
| Reviewer `request_revision` | Editor | Sticky editor | C5→C2 | Budget-- |
| Reviewer `block` | — | — | fail at C5 | Keep C1–C4 for retry |
| Tests fail | Editor | Sticky editor | C3→C2 | Content revision |
| Gates fail (hash/schema) | Editor or re-review | Prefer sticky | C6→C2/C5 | Classified |
| Transient editor fail | Editor | Resume/load or new session **same cwd** | retry C2 | Do not re-isolate |
| Transient reviewer fail | Reviewer | Same | retry C5 | Keep C1–C4 |
| Transient fail, 0 diffs | Soft-fail review | — | C7 with final_reply | Do not discard editor text |
| Stage retry (user/API) | From last good stage | Prefer sticky | resume | |
| Full retry from scratch | Editor | New sessions | C0 | Explicit only |
| `/reset` | — | Drop **all** ACP bindings for conv | invalidate epoch | Next message cold |
| Apply success | — | Close/invalidate epoch | new epoch next msg | Workspace changed |
| Idle TTL / process death | — | resume/load or cold | — | |

---

## 4. Failure classes

| Class | Examples | Policy |
|-------|----------|--------|
| Transient | timeout, crash, rate limit | Stage retry (bounded) |
| Content | findings, test fail | Revision loop |
| Permanent | auth, bad path | Fail fast |
| Apply conflict | before mismatch | Quarantine |

---

## 5. Agent handoff (routing)

Reviewer structured fields (parsed from JSON trailer or heuristics):

- `decision`: `approve` \| `request_revision` \| `block`  
- `iterate`: boolean (default true if request_revision)  

Editor may signal `final_without_review` only when **no file changes**; file changes always go through reviewer when configured.

**Budget:** `maxRounds` = max revision cycles (ceiling). Stop early on approve + gates.

---

## 6. Slash commands

| Command | Effect |
|---------|--------|
| `/reset` | Close all ACP sessions for conversation; invalidate epoch |
| `/reset proposer` or `/reset editor` | Proposer bindings only (`editor` is the internal compatibility name) |
| `/reset reviewer` | Reviewer binding only |

Intercepted **before** pipeline run.

---

## 7. Post-response review for read-only runs

Ask, Plan, and Tickets complete after the proposer returns. The C7 checkpoint records `reviewAvailable` when `lastEditorText` is present. A user-triggered review:

1. Reuses or restores the compatible read-only reviewer session.
2. Sends the original user prompt plus the completed proposal.
3. Parses the review without pretending it is bound to a code tree.
4. Emits a reviewer chat reply and records reviewer identity, count, time, and summary.

The review cannot apply files or retroactively hide the proposer answer. A review failure leaves the completed response intact and keeps the action retryable.

Session identity is `conversation + seat + agent/model launch fingerprint + access + cwd`. Switching models creates/selects a separate binding; switching back may reuse the earlier compatible binding. Proposer/reviewer and RO/RW bindings never cross.

## 8. Soft-fail legacy Q&A

For legacy API calls that explicitly request automatic Q&A review, a transient reviewer error still emits `final_reply` from proposer text and completes the run. New clients use the post-response action instead.
