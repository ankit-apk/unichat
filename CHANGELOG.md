# Changelog

All notable changes to this project are documented in this file.
Format inspired by [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

### Mode spine (Ask → Plan → Tickets → Execute)

- Product modes: Auto, Ask, Plan, Tickets, Execute (+ Workflow); legacy change/implement → Execute
- Shared ticket bus (`ticket_ops`) with per-mode mutation policy
- Plan approval API + UI (Approve / Request changes / Execute next)
- Optional second harness on Ask; Plan review default on
- Ad-hoc Execute creates a single auto-approved ticket when no board exists
- Docs: `docs/UX.md`

### Production 0.2 (control plane)

- Strategy doc: `docs/STRATEGY.md` (north star, freeze list, competitive map)
- Artifact bus between workflow / pipeline stages
- Synthesis layer — multi-step work collapses to one user-facing outcome
- Evidence / run report (`run-report.json`, `GET /api/runs/:id/report`, Checks UI)
- Workflow final path uses stock-style gates + isolation tests when configured
- Mission stage labels; continue-workflow resume from checkpoint
- Offline reliability pack: `npm run reliability` (also in `npm run smoke`)
- Workflow no longer force-applies on conflict (quarantine path, stock parity)

### Open-source readiness

- MIT `LICENSE`, `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`
- GitHub Actions CI (Node 20 + 22: test + build)
- Expanded README, docs index, open-source hygiene notes
- Module-level source comments aligned with hard invariants
- Removed private session debug docs from the tree

## [0.1.0] — 2026-08-06

### Added

- ACP v1 client + process supervision (Grok Build, Codex via pinned `codex-acp`)
- Isolated workspaces (CoW/copy; no hardlinks; no live `.git` copy)
- Patch bundles with self-contained before/after states
- Align orchestrator: edit → test → concrete review → gates → journaled apply
- Modes: Auto, Ask, Change, Plan, Implement (tickets)
- SQLite persistence, web UI, CLI
- OS sandbox (macOS seatbelt / Linux bwrap), API token auth, loopback bind
- Selective apply, force apply, resume-apply, permission dialog
- Git branch chip + create/checkout/sync API
- Wishlist UX: full-screen diff, tickets board/roadmap, live stage, notification tones
- Clarify-first and optional second-agent plan review

### Security / correctness

- Ticket lifecycle recovery on failure; block multi-ticket isolation reuse while review pending
- Diff viewer resolves epoch blob roots (not “binary” on missing local blobs)
- Symlink targets constrained on apply; incomplete journal refuse until recover
- Reviewer Linux bwrap isolation RO; refuse worktree fallback that shares live `.git`
