# Debug: UniChat Shopify work vs live zixflow-integrations

**Date:** 2026-08-04  
**Conversation:** `fac3e42e-ac4e-42a7-bfcf-1dd175651c46` (project = zixflow-integrations)

---

## Why Shopify code did not land in the live repo

### 1. Large implementation run failed the review loop (not apply)

| Field | Value |
|-------|--------|
| Run id | `3a773de8-2ccd-4883-ab28-120eb560ad99` |
| Prompt | Connections list + marketplace + topics + backfill API |
| Outcome | **`failed`**: `Max rounds (5) reached. Last review: needs_attention` |
| Patch size | **24 → 33 files** under isolation (shopify handlers, gateway, openapi, …) |
| Applied to live? | **No** |

Timeline shows every round:

- Codex `needs_attention` + handoff `request_revision iterate=true`
- Grok revised (rounds 1–5)
- After round 5 still not approved → hard fail (old behavior)

**Root cause:** Reviewer never approved; UniChat hit the **ceiling** and stopped. Isolation kept the 33-file tree, but **Apply never ran**.

### 2. What *did* apply

| Run | Result | Live effect |
|-----|--------|-------------|
| `75309be3-…` | `completed` + apply journal **committed** | **Only** `shopify-integration-tickets.md` |
| Earlier doc runs | Q&A / docs | Some only in isolation; gap analysis file **not** on live disk |
| `efb40a3c-…` apply | **quarantined** | Blob ENOENT under wrong run `blobs/` path when epoch isolation reused |

### 3. Session continuity on that conversation

Timeline on the big run:

- `isolation_reused` + Grok session **(reused)** + Codex **(reused)**  
  → sticky sessions **were** working mid-conversation.

After tickets apply:

- Session bindings closed with `user_reset` / epoch cleared  
  → next message would cold-start isolation (by design after apply epoch clear).

---

## Session continuity policy (after fixes)

| Situation | Behavior |
|-----------|----------|
| Same conv, same folder/mode, no `/reset`, epoch intact | **Reuse isolation + sticky ACP sessions** (same cwd) |
| Within one run, multi-round revise | **Same** editor/reviewer sessions |
| `/reset` | Drop sessions + epoch; next message new sessions |
| Successful **apply** | Clear epoch (live tree changed); **next** message new isolation → **new session cwd** (unavoidable for correct tools cwd) |
| Server process restart | In-memory pool lost; new process creates new sessions (bindings marked closed) |

**Honest answer:** Sessions **continue for a conversation epoch**, not “forever after first message including post-apply.” Post-apply must re-isolate from live tree, which changes ACP cwd.

---

## Max rounds → ask user (after fixes)

Old: hard `failed` at max rounds.  
New:

1. State **`awaiting_more_cycles`**
2. Chat-visible **`awaiting_more_cycles`** message + optional **draft_reply**
3. User: **Approve more cycles** button or `/continue 3`
4. Continues **same run**, same isolation, sticky sessions (`forceNewSessions: false`)

---

## Related code

- `src/orchestrator/run.ts` — epoch reuse, pauseForMoreCycles, approveMoreCycles  
- `src/orchestrator/session_pool.ts` — sticky sessions  
- `docs/PIPELINE_STRATEGY.md` — decision table  
