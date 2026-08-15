# UniChat production strategy (open source)

**Status:** Accepted for implementation (milestone **0.2** in progress)  
**Audience:** maintainers, contributors, and agents  
**Related:** [AGENTS.md](../AGENTS.md), [DESIGN.md](DESIGN.md), [PIPELINE_STRATEGY.md](PIPELINE_STRATEGY.md), [STABILIZATION.md](STABILIZATION.md)

---

## 1. Competitive map

| Product class | Examples | Strength | Gap vs UniChat |
|---------------|----------|----------|----------------|
| Parallel worktree cockpit | [super.engineering](https://super.engineering) | Multi-agent IDE UX, concurrent worktrees | Not a gated apply control plane |
| Agent fleets / squads | Claude Squad, Conductor-style tools | Parallel sessions, casting | Weak concrete-state review + journaled apply |
| Agent coding platforms | OpenHands, similar | Strong agent loops | Often rewrite agents or soft-trust workspace |

**UniChat is not a Super clone.** Super optimizes *parallel agent cockpit*. UniChat optimizes *trusted gated multi-agent change*: isolation → edit → test → **review concrete state** → deterministic gates → **journaled apply**.

Open-source wedge: **auditable control plane** (hashes, gates, evidence, recoverable apply) under ACP v1 — not prettier parallel chrome.

---

## 2. Jobs to be done

1. **Trusted gated apply** — change only in isolation; review files + hashes; apply recoverably.  
2. **Plan → tickets → implement** — structured board, not chat soup.  
3. **Reusable ACP crew** — conversation-selected proposer/reviewer models with sticky sessions under one safety contract.

---

## 3. North star

> Open-source **control plane** for multi-agent coding: isolation, concrete review, deterministic gates, journaled apply, and **evidence you can audit**.

### Freeze list (do not prioritize next)

- Persona chrome without reliability  
- Super-style parallel-as-brand  
- Auto-apply as default  
- Fancy workflow graphs until stock + workflow share one safety path  

### Explicit non-goals (pre-1.0)

- Multi-tenant SaaS / remote bind  
- Parallel multi-writer on **one** isolation  
- Production `npx -y` agent launch  
- Soft “trust workspace” = unrestricted host access  

---

## 4. Honest maturity

| Tier | Reality |
|------|---------|
| Useful now | Configurable proposer/reviewer chat, opt-in prose review, and careful stock Ask/Ship flows with isolation + apply discipline |
| Emerging | Plan + tickets + workflow linear steps with structured handoff |
| Not yet | Unattended multi-agent factory |
| Workflow v1 | Linear steps + handoff — **not** a full workflow platform |

---

## 4.1 Team Recipe product boundary

The user-facing product term is **Team Recipe**: an optional reusable lineup for one request. `workflow` remains the stable engine/API term. Recipes are linear and template-first; stock Auto/Execute remains the default path.

File-changing recipes are not a weaker safety lane: they require concrete review after the final writer, deterministic aggregation across reviewers, final stable-tree verification, evidence, and the normal journaled Apply checkpoint. Read-only answer/plan recipes do not require code review. See [D034](DECISIONS.md#d034--team-recipes-ui-presets-over-workflow-jobs-concrete-review-is-mandatory-for-file-changes).

---

## 5. Architecture additions (0.2)

| Module | Role |
|--------|------|
| **Artifact bus** | First-class plan / step / review / patch / gates objects between stages |
| **Synthesis** | Multi-step / multi-round → **one** user-facing outcome |
| **Evidence report** | Durable run report: tree ids, gates, review, apply journal pointer |
| **Control plan stages** | Shared mission labels + checkpoint vocabulary for stock + workflow |
| **Stock gates on workflow** | Same `evaluateGates` + final verify (+ tests when configured) before apply |
| **Reliability pack** | Offline contracts + expanded smoke checklist |

Parallel work remains **separate isolations only** (AGENTS.md invariant).

---

## 6. Milestones

### 0.2 — Trust apply (definition of done)

- [x] Strategy documented (this file)  
- [x] Artifact bus + synthesis + evidence report modules  
- [x] Workflow uses stock-style gates / final verify before `changes_ready`  
- [x] UI surfaces synthesis + evidence in Checks / run summary  
- [x] Reliability offline pack (`npm run reliability`)  
- [x] Evidence on stock ask/plan/change terminals + apply refresh  
- [ ] Operator **live** smoke green when agents installed (`npm run smoke` with auth)  
- [ ] Manual soak: no silent ticket / apply lies on real repos  

### 1.0 — Safety contracts freeze

- Contracts frozen (patch, apply, gates, replay)  
- Months of eval on real repos  
- OSS default for “careful multi-agent change”  

---

## 7. Action backlog

### P0 (landed in tree)

1. ~~Synthesis layer (one outcome)~~  
2. ~~Reliability pack + offline smoke~~ (live agent smoke = operator)  
3. ~~Evidence / run report~~  
4. ~~Merge workflow into stock gates~~  

### P1 (landed in tree)

5. ~~Stage resume UX (mission labels + continue)~~  
6. ~~Control-plan vocabulary (stock + workflow)~~ — full single executor still open  
7. ~~Parallel only as separate isolations (guardrails)~~  
8. ~~Artifact bus between steps~~  

### Still open

- Single ControlPlan executor entrypoint (stock + workflow share one runner)  
- Phase 10 parallel multi-isolation fleet UX  
- Live multi-agent soak + sandbox harden + optional 3-way merge  

---

## 8. Contributor guidance

1. Read **AGENTS.md** invariants first.  
2. Prefer extending stock gates/apply over inventing a second safety path.  
3. Every multi-agent feature must leave **evidence** (report + timeline).  
4. UI may look Super-inspired; product truth is gated apply, not parallel IDE.

When changing strategy: update this file, [MEMORY.md](MEMORY.md), and [DECISIONS.md](DECISIONS.md) if design tradeoffs change.
