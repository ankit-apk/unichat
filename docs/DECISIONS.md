# Decision log

Record of architectural decisions and rejected approaches. Newest first within each section.

---

## D038 — Ask/Plan composer; review and tickets are post-response actions

**Decision:** First-party chat is **Ask** or **Plan** plus **one initial model**. Smart, Ship carefully, Team recipes, Personas, and always-on Proposer+Reviewer seats leave the composer. Round table stays as a side door.

- **Ask** returns the primary answer, then **Get reviewed**. The first review picks a model; later reviews reuse the conversation’s last reviewer with an option to change before confirm. The same answer can be reviewed again.
- **Plan** returns prose only (goals, approach, risks, open questions) — not an implementation ticket board. The user may **Get reviewed** and/or **Create tickets**. Tickets are executor packets (`TicketExecutionSpec`: path, line ranges, intended edit, reasoning, acceptance, tests). Ticket review is optional. **Execute** picks an executor (and a concrete-state reviewer); the file pipeline is unchanged: isolate → edit → test → required concrete review → journaled Apply.
- Settings hides Personas and Team recipes. Agents remains a quiet CLI/catalog list. Engine `workflow` / `auto` / recipe ids remain on the API.
- Auto second-harness on Ask/Plan is off unless an API client explicitly sets `reviewAskWithSecondAgent` / `reviewPlanWithSecondAgent`. `reviewAvailable` is true whenever a completed Ask/Plan/Tickets run still has `lastEditorText`, even if no reviewer was pre-selected.

**Why:** Dual seats and recipe chrome made UniChat look like an orchestration dashboard. Review and ticketing are expensive and should be user-triggered. Execute still must not skip concrete file review.

**Status:** Accepted (2026-08-15).

---

## D037 — Conversation-selected proposer/reviewer models with post-response review and sticky seat sessions

**Decision:** Each chat conversation persists independent **Proposer** and **Reviewer** selections as `{ agentId, model?, reasoning? }`. Any enabled ACP profile may fill either seat; Grok/Codex remain defaults. Ask, Plan, and Tickets return the proposer response first, then expose an explicit **Run review** action. File-changing runs retain automatic, mandatory concrete-state review and final verification; the on-demand prose review does not replace that path. The API permits no reviewer for read-only compatibility, while first-party clients choose one whenever an enabled agent exists.

ACP sessions are sticky per `conversation + internal seat + agent/model launch fingerprint + filesystem access + isolation cwd`. Proposer and reviewer sessions are always distinct, as are read-only and read-write proposer sessions. Compatible model variants remain reusable within a stable conversation epoch; apply, reset, folder/baseline/cwd changes, or a lost isolation are hard boundaries. Persisted bindings use capability-gated `session/load` after restart and store only a configuration hash, not launcher secrets.

**Why:** Users should be able to pair models based on the task and control when a second opinion spends time/tokens. Stable sessions preserve conversational context and provider-side prompt caching, while role/access separation prevents a cached read-only reviewer from becoming a writer. Capturing the exact selections on the run also makes retry and audit deterministic.

**Status:** Accepted and implemented (2026-08-12) in the API/orchestrator, SQLite migration, web composer, and Flutter desktop client. Model lists come from saved/discovered ACP catalogs; Settings → Agents can refresh them. Third-party ACP selections use the option id advertised by `session/new` / load and `session/set_config_option`, failing clearly instead of silently falling back.

---

## D034 — Team Recipes: UI presets over workflow jobs; concrete review is mandatory for file changes

**Decision:** Present optional linear workflows as **Team Recipes** in user-facing UI while keeping `workflow` in API, types, persistence, and mode values. A recipe is a reusable lineup of agents for one request. Friendly roles are UI presets over the existing job enum; `ask`, `plan`, `review_plan`, `edit`, `implement`, `review`, and advanced `custom` retain their distinct engine semantics.

Read-only recipes may complete without code review. Any recipe containing `edit`, `implement`, or `custom` must include a concrete `review` step **after its final write-capable step**; settings validation and run-time validation both enforce this. File-changing recipes always run final stable-tree verification. Multiple reviews of one tree aggregate deterministically: all reviews bind to the same tree, blocking/high findings survive later approvals, and “last reviewer aligned” is not consensus.

The initial template set is: Careful change (`edit → review`), Plan and critique (`plan → review_plan`), Implement ticket carefully (`implement → review`), Dual review (`edit → review → review`), and Plan, approve, then build (`plan → review_plan → pause → edit → review`). The cast narrative belongs in one run-summary card with optional details, not as permanent chat-event spam.

**Why:** “Workflow” exposed engine vocabulary before value, but a UI rename cannot overstate safety. The prior workflow runner could soft-align file changes without concrete review and could let a later reviewer erase an earlier blocker. Safety and deterministic evidence must precede templates and polish.

**Status:** Accepted and implemented (2026-08-09): safety validation, multi-review aggregation, D034 templates, Team Recipe chrome, cast strip, vertical editor, run-card cast timeline.

---

## D031 — Chat-first UX with contextual pipeline disclosure

**Decision:** UniChat presents user/assistant conversation as the primary surface. Pipeline events reduce into a contextual run card; review opens on demand; mode, model, path, retry, and apply controls appear only when relevant.

**Why:** A permanent orchestration control panel makes users reason about internal stages, creates disabled-button clutter, and obscures whether edits are isolated, ready, or applied. Progressive disclosure preserves technical evidence without making it the product’s default mental model.

**Status:** Accepted and implemented in the web UI on 2026-08-04. UX contract: [DESIGN.md §11.7](./DESIGN.md#117-chat-first-ux-contract).

---

## D001 — UniChat is an ACP client, not an agent rewrite

**Decision:** Orchestrate Grok/Codex (and others) as ACP subprocesses.  

**Why:** Both ecosystems already speak ACP (Grok natively; Codex via adapter). Reimplementing agents is out of scope.  

**Status:** Accepted.

---

## D002 — Multi-agent loop is UniChat-owned

**Decision:** ACP does not define agent↔agent messaging; UniChat routes turns and owns stop conditions.  

**Why:** Protocol is client↔agent only.  

**Status:** Accepted.

---

## D003 — Reject plan-then-apply multi-agent flow

**Rejected:** Grok describes changes → Codex approves description → Grok applies later.  

**Why:** Applied code can diverge from what was reviewed.  

**Accepted instead:** Grok edits isolation → test → Codex reviews **actual** tree/diff → revise → **required** final verify → apply from patch bundle.  

**Status:** Accepted (critical).

---

## D004 — Isolated workspace per run

**Decision:** Temporary isolation (worktree/snapshot materialization); apply only after approval.  

**Why:** Avoid overwriting user dirt, shell side effects, cancel partials, parallel write races.  

**Status:** Accepted.

---

## D005 — No hardlinks for writable project files; no live `.git` copy

**Decision:** CoW/reflink or full copy only. Disposable worktree + overlay or scratch repo from snapshot.  

**Why:** Hardlinks mutate user files on agent write. Copying `.git` couples/corrupts live Git state.  

**Status:** Accepted (precise correction).

---

## D006 — ACP roots are not a security boundary

**Decision:** Canonicalize, client-gate FS, OS-sandbox direct tools, per-root RO/RW.  

**Why:** Spec scope + agents with direct FS/shell can escape root lists.  

**Status:** Accepted.

---

## D007 — Authoritative diff is inventory/patch bundle

**Decision:** ACP write events are telemetry only.  

**Why:** Shell/other writers bypass ACP FS methods.  

**Status:** Accepted.

---

## D008 — Patch entries self-contained (before + after)

**Decision:** Every entry carries full preconditions and postconditions; renames need source and dest preconditions.  

**Why:** Apply concurrency checks and recovery need exact expected live state.  

**Status:** Accepted.

---

## D009 — Apply is journaled/recoverable, not atomic

**Decision:** WAL journal, rollback bundle, lock, idempotent recovery, quarantine. No recursive directory wipe.  

**Why:** Multi-file FS updates are not generally atomic; overclaiming “atomic” is dangerous.  

**Status:** Accepted.

---

## D010 — Path-scoped concurrency at apply

**Decision:** Conflict when live ≠ `before` on a bundle path; unrelated user edits elsewhere should not block.  

**Why:** Whole-tree freeze is hostile UX.  

**Status:** Accepted (MVP may still abort whole apply if any path conflicts).

---

## D011 — Baseline modes for dirty repos

**Decision:** Explicit `include_local` vs `from_head`.  

**Why:** Worktree-at-HEAD drops staged/unstaged/untracked.  

**Status:** Accepted.

---

## D012 — Policy-filtered “exact” workspace

**Decision:** Include policy + secret denylist + ignore rules; not every byte under the folder.  

**Why:** Size, secrets, noise (`node_modules`).  

**Status:** Accepted.

---

## D013 — ACP v1 pin + capability gates

**Decision:** Negotiate version; gate optional methods; reject unsupported cleanly.  

**Why:** v2 draft changes semantics; optional methods must not be assumed.  

**Status:** Accepted.

---

## D014 — Pin adapter/SDK; no production `npx -y`

**Decision:** Vendor/pin `@agentclientprotocol/codex-acp` and SDK.  

**Why:** Reproducible runtime; npx floats versions.  

**Status:** Accepted.

---

## D015 — codex-acp attribution

**Decision:** Describe as **ACP project’s Codex adapter**, not OpenAI-official.  

**Why:** Accuracy.  

**Status:** Accepted.

---

## D016 — Grok `--no-auto-update` in automated mode

**Decision:** Disable background updates during harness/product agent runs.  

**Why:** Mid-run binary/behavior drift.  

**Status:** Accepted.

---

## D017 — Conditional authentication

**Decision:** Authenticate only when methods/state require it.  

**Why:** Unconditional auth is wrong lifecycle.  

**Status:** Accepted.

---

## D018 — Secrets in credential store

**Decision:** Registry holds references, not raw keys.  

**Why:** Security hygiene.  

**Status:** Accepted.

---

## D019 — Deterministic gates over model JSON consensus

**Decision:** Schema, findings, tests, reviewed tree id, final hash stability, explicit failure modes.  

**Why:** Models omit/malform/prematurely claim aligned.  

**Status:** Accepted.

---

## D020 — Replay: messageId is message; full load replace

**Decision:** Do not upsert chunks by messageId as complete messages. On successful `session/load`, buffer → reduce entities → atomic replace. Mid-load failure keeps previous projection.  

**Why:** Optional ids; chunk streams; sequence renumbering; partial load corruption.  

**Status:** Accepted.

---

## D021 — UniChat timeline independent of agent replay

**Decision:** Orchestrator audit trail never rebuilt from ACP replay.  

**Why:** Gates, bundles, apply are product truth.  

**Status:** Accepted.

---

## D022 — Codex read-only at OS/FS level

**Decision:** Mount/sandbox RO + client write deny; soft mode insufficient.  

**Why:** Reviewer must not mutate state under review.  

**Status:** Accepted.

---

## D023 — Tests in same sandbox; post-review dirt fails gate

**Decision:** Tests are untrusted; hash drift after review fails or re-reviews.  

**Why:** Tests can write files/network.  

**Status:** Accepted.

---

## D024 — Durable run state machine

**Decision:** Persist editing/reviewing/applying/quarantined/etc. for recovery.  

**Why:** Restart mid-apply is dangerous without journal state.  

**Status:** Accepted.

---

## D025 — Implementation order

**Decision:** Harness → isolation → single-agent → apply → Codex → loop → persistence → UI → registry/parallel last.  

**Why:** UI/multi-agent before isolation encodes the wrong model.  

**Status:** Accepted.

---

## D026 — Parallel multi-agent

**Decision:** Deferred; when added, **separate isolations only**.  

**Why:** Shared writers race.  

**Status:** Accepted.

---

## D027 — Documentation before scaffold

**Decision:** Capture full design + memory in-repo before coding orchestrator.  

**Why:** Prevent agents/humans from re-deriving or regressing closed decisions.  

**Status:** Accepted (this doc set).

---

## D028 — Checkpoints + stage retry (no wasted effort)

**Decision:** Runs persist checkpoints (C0–C7). Transient agent failures retry the **same stage** with isolation/patch/editor text preserved. User/API can `retry` a failed run from `review` \| `editor` \| `full`. Full restart is never automatic.

**Why:** Reviewer timeout after a successful edit must not burn isolation + editor cost.

**Status:** Accepted. Spec: [PIPELINE_STRATEGY.md](./PIPELINE_STRATEGY.md).

---

## D029 — Sticky ACP sessions + epoch + `/reset`

**Decision:** Per conversation, keep sticky ACP sessions (proposer/reviewer; internal compatibility name `editor`) within an **epoch** (same folder, baseline mode, isolation generation). Hard boundaries (apply success, folder/baseline/cwd change, missing isolation, `/reset`) invalidate the epoch. Per D037, a model or access change selects a separate compatible binding inside the same epoch instead of contaminating or discarding another variant. Slash `/reset` drops all configured ACP bindings for that conversation.

**Why:** Input-cache pricing and multi-turn quality require continued sessions; `/reset` is the user-facing cold start.

**Status:** Accepted. Spec: [PIPELINE_STRATEGY.md](./PIPELINE_STRATEGY.md).

---

## D030 — Agent-driven iteration; maxRounds is a ceiling

**Decision:** Reviewer (and tests/gates) decide whether to iterate. Happy path is **one** editor→reviewer cycle. `maxRounds` caps revision cycles only. File-changing runs cannot skip reviewer when one is configured. Zero-diff Q&A may soft-fail review and still surface `final_reply`.

**Why:** Forced N-round loops waste cost; agents should signal `approve` vs `request_revision`.

**Status:** Accepted. Spec: [PIPELINE_STRATEGY.md](./PIPELINE_STRATEGY.md).

---

## D032 — Control plane wedge (not Super clone); synthesis + evidence

**Decision:** UniChat competes as an open-source **gated multi-agent control plane** (isolation, concrete review, deterministic gates, journaled apply, durable evidence), not as a parallel worktree IDE (Super.engineering-class). Freeze: persona chrome-as-product, auto-apply default, fancy workflow graphs until reliability. Ship artifact bus, synthesis (one user outcome), run evidence reports, and stock-style gates on the workflow path. Parallel writers only on **separate** isolations.

**Why:** Super-class products win on concurrent cockpit UX; UniChat’s unique trust surface is apply safety + audit. Duplicating parallel IDE without that trust is a dead end for OSS positioning.

**Status:** Accepted. Spec: [STRATEGY.md](./STRATEGY.md).

---

## D033 — Chat-first shell re-alignment (composer modes, contextual chrome)

**Decision:** Remove the permanent mode tab bar in favor of a compact composer mode control. Header is breadcrumb + contextual Tickets + overflow. Right rail is Changes + Status only (no Files tab), collapsed by default. Safety state is always visible text (not marketing copy, not tooltip-only). Branch UI lives on the status bar. UI-only; orchestrator/ACP/apply semantics unchanged.

**Why:** Super-style permanent mode chrome and a fake file tree competed with the chat-first contract in DESIGN.md §11.7 and D031. Progressive disclosure keeps every mode reachable without an orchestration dashboard as the default mental model.

**Status:** Accepted. Spec: [UX.md](./UX.md), [DESIGN.md §11.7](./DESIGN.md#117-chat-first-ux-contract).

---

## D035 — Workflow-first facade + Agent Operating Envelope

**Decision:** Primary composer control is a **Workflow** (recipe) picker, not Ask/Plan/Execute modes. Ship built-ins that map to proven stock routes: Smart (`auto`), Quick Q&A (`ask`), Plan a change (`plan`), Ship carefully (`execute` with **forced** concrete review and **manual Apply**). Custom Team Recipes appear under Advanced. Modes remain internal API/engine values for compatibility.

Every product agent turn receives an **Agent Operating Envelope** (compiled app-owned identity + seat + exactly one output contract + situation), composed in Node (`src/orchestrator/agent_context/`). Prose-only review “aligned” is fail-closed. Flutter/web only render the picker and pass `recipeId`; they do not own safety policy.

**Why:** Mode vocabulary was hand-holding. Users want “pick how agents work, then chat.” Built-in facade reuses stock runners (parity) while mutators cannot inherit skip-review/auto-apply. Envelope reduces cold-start agent confusion without dumping docs or inventing APIs.

**Out of scope (later):** Full ControlPlan unification, live-read-only (no isolation) Q&A, round-table multi-group buses, sticky delta receipts, conversation memory store.

**Status:** Accepted (partial ship). Spec: [UX.md](./UX.md), `src/orchestrator/builtin_recipes.ts`, `src/orchestrator/agent_context/`.

---

## D036 — Round table (separate surface; tickets-only output; export to chat)

**Decision:** Round table is a **new product section**, not a chat mode and not a change to the chat composer. Groups of agents (≥2 groups, ≥2 members each, variable sizes later) collaborate on a typed bus-style event stream with visible discussion UI and green/red settlement ticks.

**Finalize rule:** A room only completes with a **structured ticket board** (same plan/ticket model as Chat). No Apply and no code-write path from the table in v1 (plan-only arena).

**Export to Chat:** Settled tickets can be carried into Chat as:
- **New conversation** — create chat with this plan attached (`approvalStatus: draft` unless user approves at handoff), or
- **Existing conversation** — **replace the current draft board** with the round-table board (**option A**). Do not merge-by-id or append in v1.

**Why:** Keeps chat simple (workflow + execute) while giving a distinctive multi-group planning experience. Tickets are the only machine-checkable finish line; chat remains the place to Ship carefully / Apply. Replace-draft avoids ambiguous board merges.

**Status:** Accepted. v1 implementation: `src/orchestrator/round_table.ts`, Flutter `RoundTablePage` + left-rail entry, export APIs.
