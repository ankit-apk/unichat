---
name: project-goals
description: DRAFT UniChat priorities and how the repo currently measures them. Consult before asking Ankit what to optimize.
---

# Project goals (DRAFT)

**Status: DRAFT.** Ankit has not been interviewed. Priorities and measures below are taken from `docs/STRATEGY.md`, `docs/PRODUCT_IMPROVEMENTS.md`, README, and existing scripts. Do not invent KPIs that the repo does not already use.

## North star (from STRATEGY.md)

Open-source control plane for multi-agent coding: isolation, concrete review, deterministic gates, journaled apply, and evidence you can audit.

## Priority order supported by the docs

1. **Trusted gated apply.** Change only in isolation; review files and hashes; apply recoverably.
2. **Operator readiness.** A new user can Ask and Ship carefully without discovering missing binaries only after Send (`PRODUCT_IMPROVEMENTS.md` P0).
3. **Plan → tickets → implement.** Structured board, not chat soup (STRATEGY jobs-to-be-done). Still on the engine; first-party composer is Ask/Plan then Execute (D038).
4. **Reusable ACP crew.** Conversation-selected proposer/reviewer models with sticky sessions under one safety contract (D037).
5. **Reliability before chrome.** Freeze list: persona chrome without reliability, Super-style parallel-as-brand, auto-apply as default.

STRATEGY.md still lists “Unattended multi-agent factory” as **not yet**. This software-factory workflow is repo process around UniChat, not a claim that unattended apply shipped.

## How each priority is measured today

| Priority | Measure already in the repo | Command / artifact |
|----------|-----------------------------|--------------------|
| Isolation + apply safety | Offline unit and contract tests | `npm test` |
| Gates / synthesis / evidence | Reliability pack | `npm run reliability` |
| Types | TypeScript strict | `npm run typecheck` |
| Live agents | Probe matrix, optional smoke | `npm run probe:matrix`, `npm run smoke` |
| Audit trail | Run report | `GET /api/runs/:id/report`, `run-report.json` |
| 0.2 DoD | Checklist in STRATEGY.md §6 | Operator live smoke still open |

There is no checked-in product analytics, latency SLO, or user-success dashboard. Do not invent one.

## Explicit non-goals (pre-1.0, from STRATEGY.md)

- Multi-tenant SaaS / remote bind
- Parallel multi-writer on one isolation
- Production `npx -y` agent launch
- Soft “trust workspace” = unrestricted host access

## Open questions for Ankit

1. Is 0.2 “trust apply” still the current milestone, or has the goal moved after D038?
2. What is the success signal for daily use: successful Ship carefully applies, Ask quality, or both?
3. Should live Grok/Codex smoke be required for merge, or remain operator-optional as CONTRIBUTING says?
4. Is Windows a supported runtime for the Node control plane, the Flutter desktop app, or both?
5. Which open P0 (readiness wizard, fake ACP agent, crash/restart suite) should the factory pick up first?
