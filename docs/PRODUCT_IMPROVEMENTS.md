# Product improvement opportunities

**Status:** Prioritized on 2026-08-15 after D038
**Goal:** Turn the implemented local control plane into a dependable daily-use product without weakening concrete review or journaled Apply.

## What is usable now

- Web and Flutter chat clients select a proposer and reviewer agent/model per conversation.
- Ask, Plan, and Tickets return the proposer response first and offer an explicit reviewer action.
- File-changing Ship carefully runs still require concrete-state review, gates, final verification, and manual Apply.
- Compatible proposer/reviewer ACP sessions remain sticky across turns; model and RO/RW variants do not cross-contaminate.
- Conversation history, run checkpoints, review metadata, and session bindings survive restart.

## P0 — operator readiness

| Opportunity | Why it matters | Concrete next slice | Success signal |
|-------------|----------------|---------------------|----------------|
| First-run readiness wizard | A working engine is not a usable product if users discover missing binaries/auth only after Send | Check Node, ACP agents, authentication, model catalog, folder access, sandbox, and test command; offer one-click probe/fix guidance | A new user reaches a successful Ask and Ship carefully smoke without reading setup docs |
| Deterministic ACP test agent + optional live matrix | Unit tests cannot expose real lifecycle, replay, permissions, stream-shape, or adapter drift | Add an in-repo fake ACP agent for full API/UI E2E; run opt-in Grok/Codex live smoke with versioned results | New/load/reuse/review/cancel/apply/restart contracts are exercised end to end |
| Review → revise for prose | The reviewer currently gives a second opinion, but the user must manually restate its feedback | Add **Ask proposer to revise** on a review reply; reuse the original proposer session and attach reviewer feedback without overwriting the original answer | One click produces a revised answer with both turns auditable |
| Fail-closed sandbox readiness | macOS/Linux/Windows protection differs and an unavailable sandbox can look deceptively safe | Expose effective controls per seat; block Ship carefully by default when required isolation/sandbox guarantees are unavailable, with an explicit diagnostic override for development | Every mutating run reports the actual enforced sandbox, not intended policy |
| Crash/restart acceptance suite | Sticky sessions and journaled apply matter most during failure | Kill the server at each checkpoint, restart, and assert safe recovery, preserved review action, and no duplicate apply | Every durable state has a tested restart outcome |

## P1 — cost, quality, and workflow depth

| Opportunity | Product value | Guardrail |
|-------------|---------------|-----------|
| Session/cache telemetry | Show session reused/restored/new, input/output/cached tokens when the agent reports them, latency, and estimated cost by proposer/reviewer | Never invent cached-token numbers; label unavailable provider usage clearly |
| Long-conversation compaction | Preserve task memory while preventing unbounded context/cost | Store app-owned summaries as artifacts; never corrupt ACP replay or silently reset a seat |
| Reviewer follow-ups and rubric | Let users ask “why?”, focus a file/claim, or choose correctness/security/performance review | Prose rubrics cannot waive deterministic code gates |
| Unified ControlPlan executor | Remove parity drift between stock runs and Team Recipes | One executor must retain isolation, post-write concrete review, stable-tree verification, and pause/retry semantics |
| Apply conflict assistance | Make path conflicts recoverable without asking users to decipher bundles | Offer safe refresh/rebase or optional three-way merge; keep exact before-preconditions and quarantine ambiguity |
| Model-catalog lifecycle | Model availability changes over time and profiles can be misconfigured | Refresh with TTL, show last probe/error/default, validate saved selections, and fall back only with explicit notice |
| Evidence-aware review history | Users need to compare what changed between proposal, review, revision, and apply | Link replies/findings to immutable run/tree/report ids; do not rebuild the UniChat timeline from ACP replay |

## P2 — expansion after reliability

| Opportunity | Scope |
|-------------|-------|
| Multiple reviewers | Sequential or parallel reviewers on the same immutable surface with deterministic aggregation; separate read-only sessions |
| Parallel tasks | Multiple runs only in separate isolations, with queue/budget controls and an explicit merge/apply order |
| ACP provider onboarding | Import/export agent profiles, remote transports when supported, credential references, and compatibility badges |
| Shareable evidence bundles | Redacted export of prompts, artifacts, findings, gates, tree ids, and apply result for team review |
| Accessibility and localization | Keyboard-complete composer/review/apply, screen-reader stage announcements, contrast audit, scalable text, locale-ready copy |
| Desktop packaging | Signed/notarized macOS, Windows, and Linux bundles with bundled compatible Node runtime and upgrade-safe data migration |

## Recommended order

1. Readiness wizard + deterministic ACP E2E agent.
2. Crash/restart acceptance suite + effective sandbox diagnostics.
3. Reviewer-to-proposer revision action.
4. Cache/token telemetry and model-catalog lifecycle.
5. Unified ControlPlan executor, then multi-reviewer/parallel-isolation work.

## Do not trade away

- Do not use on-demand prose review as approval for file changes.
- Do not reuse one ACP session across proposer/reviewer or read-only/read-write boundaries.
- Do not add shared-isolation parallel writers.
- Do not default to auto-apply or hide live-tree vs isolation state.
- Do not treat static/cloud hosting as a drop-in replacement for the local control plane; local ACP subprocesses, filesystem access, SQLite, and OS sandboxing are core runtime requirements.
