# UniChat product stabilization

Milestone driven by the 2026-08-04 audit. Goal: trustworthy coordination around working ACP adapters.

## Status: stabilization complete (dev-local)

All audit repair-order items through enforcement, recovery, retention, and offline E2E contracts are implemented. Live multi-agent smoke against real Grok/Codex CLIs remains an optional operator check (`unichat probe`).

## P0 / P1 fixes landed

| Gap | Fix |
|-----|-----|
| Reviewer lacks full task context | `TaskContext` + full review/revision prompts |
| Baseline from edited isolation | Immutable `baseline-inventory.json` |
| Wrong blob directory on apply | Epoch/checkpoint `blobRoot` |
| Concurrent runs | `withConversationLock` |
| Sticky raw-event wrong runId | Session pool live `runId` ref |
| Incomplete `updateRun` | Full fields + **outcome** column |
| Mode model | **Auto / Ask / Change / Plan** |
| Outcomes | `answered`, `no_changes`, `changes_ready`, `applied`, `cancelled`, … |
| Explain diff write-capable | Forces Ask |
| Loopback bind | `127.0.0.1` only |
| Permission optionId | Agent-advertised option |
| Journal progress + rename rollback | Per-entry journal; source restore |
| Process kill | Process group kill |
| Stop / cancel | UI + `POST /api/runs/:id/cancel` |
| Timeout duplex | Cancel + concurrent prompt guard |
| Ask/Plan RO mediation | Reviewer role + ACP RO roots |
| **OS sandbox** | macOS `sandbox-exec` seatbelt; Linux `bwrap` when present; env-only fallback. Editor/tests write-allowlisted; reviewer write-denied outside tmp |
| **User permission dialog** | `permissionBroker` + modal + stream `permission` events; default **no** auto-approve |
| **API auth + origin** | Token (`~/.unichat/api-token` / `UNICHAT_API_TOKEN`); Host/Origin loopback guard; `UNICHAT_ALLOW_INSECURE=1` opt-out |
| **Journal restart recovery** | Boot + `POST /api/admin/recover-applies` rolls back incomplete journals |
| **session/load replay** | Session pool tries `session/load` + atomic transcript replace when advertised |
| **Retention** | Boot + `POST /api/admin/retention` prunes old run dirs, raw events, sandbox profiles |
| **E2E contract matrix** | Offline tests: ask zero-diff, change apply, reviewer context, baseline immutability, run lock, auth, outcomes |

## Operator notes

```bash
# Auth token (auto-created)
cat ~/.unichat/api-token

# Disable auth only if you accept risk
UNICHAT_ALLOW_INSECURE=1 npx tsx src/cli.ts serve --port 8787

# Disable OS sandbox (debug)
UNICHAT_DISABLE_SANDBOX=1 …

# Manual recovery / GC
curl -H "Authorization: Bearer $(cat ~/.unichat/api-token)" -X POST http://127.0.0.1:8787/api/admin/recover-applies
curl -H "Authorization: Bearer $(cat ~/.unichat/api-token)" -X POST http://127.0.0.1:8787/api/admin/retention
```

## Backlog landed (follow-on)

| Item | Status |
|------|--------|
| Symlink escape on isolate copy | External/abs links dropped or rewritten relative in-tree |
| `from_head` | Prefers `git archive` (no shared worktree); worktree is last resort |
| Gitignore | Last-match + negation + `**` / dir rules (`util/gitignore.ts`) |
| Rename detection | 1:1 hash only (no ambiguous copy→rename) |
| Large diffs | Size/line caps; truncated hunks |
| Selective apply | `paths` on apply API + UI checkboxes |
| Resume apply | `POST /api/runs/:id/resume-apply` finishes pending entries |
| Dep mounts | `node_modules` / `.venv` / … symlinked into isolation |
| Live smoke | `npm run smoke` → `scripts/live-smoke.sh` |
| Retention UI | Settings → Workspace buttons |

## Residual risks (hard limits)

- Seatbelt/bwrap are best-effort; agents still need **network** for LLM APIs
- Agent-local tools that bypass ACP `fs/*` may still touch host paths if sandbox is env-only
- Multi-tenant SaaS / remote bind is out of scope (loopback control plane)

## UX contract

| Intent | Behavior |
|--------|----------|
| **Ask** | RO Q&A, no patch, outcome `answered` |
| **Change** | Isolate → edit → review → `changes_ready` → Apply → `applied` |
| **Auto** | Routes questions → ask; edits → change |
| **Plan** | RO plan + tickets; implement via Tickets board |

Visible: isolation work → Ready to apply (not on disk) → Applied. Permission modal when agents request elevated tools.
