---
name: design-principles
description: DRAFT UniChat design principles, tradeoffs, defaults, and never-events drawn from the repo. Consult before asking Ankit a design question.
---

# Design principles (DRAFT)

**Status: DRAFT.** Ankit has not been interviewed. Every point below is taken from code, README, AGENTS.md, or `docs/`. Do not treat this as confirmed preference. If a question is not answered here, check `docs/DECISIONS.md` next, then ask.

## What this product is

UniChat is an ACP v1 **client** and control plane. Agents stay subprocesses. UniChat orchestrates, isolates, gates, and applies. It is not an agent rewrite and not a Super.engineering clone (`README.md`, `docs/STRATEGY.md`, D001).

## Defaults encoded in the tree

| Choice | Default in repo | Evidence |
|--------|-----------------|----------|
| Baseline | `include_local` | `defaultSettings()`, DESIGN.md §3 |
| Apply | Manual | `autoApplyDefault: false`; Ship carefully never inherits auto-apply |
| Review of file changes | Required concrete review | Ship carefully, D034, D038 |
| Ask/Plan review | User-triggered after the primary reply | D038 |
| Bind address | `127.0.0.1` | `src/server.ts` |
| Isolation copy | CoW/reflink or full copy | `copyFileNoHardlink` |
| Product composer | Ask \| Plan + one model | D038 |
| Engine recipes | Still on the API | D038 |

## Tradeoffs the repo already made

- **Trust apply over parallel cockpit.** Parallel work is allowed only in separate isolations (`docs/STRATEGY.md` freeze list, `assertSeparateIsolationsForParallel`).
- **Concrete state over plans.** Review binds to the isolation tree and patch hashes (D003).
- **Deterministic gates over model consensus.** “Both models said aligned” is not done (AGENTS.md invariant 7, `evaluateGates`).
- **Journaled recoverable apply over pretending filesystem atomicity.** Lock, WAL journal, rollback, quarantine (`src/apply/journal.ts`).
- **Pinned launch over floating `npx -y`.** D014, `src/acp/registry.ts`.
- **Chat-first UI over a permanent orchestration dashboard.** D031, `docs/UX.md`.
- **Fail closed** on malformed review JSON, missing `reviewed_tree_id`, and `from_head` archive failure.

## Must never happen

These are recorded as hard invariants or rejected approaches. Checks live in tests listed in AGENTS.md.

- Two writers on the user’s live tree, or two writers on one isolation
- Hardlink of writable project files
- Copy of the live `.git` into isolation
- Apply from a plan or prose-only review
- Recursive directory wipe during apply
- Production agent launch via `npx -y`
- Treating ACP roots or “trust workspace” as a security boundary
- Binding the control plane off loopback by default
- Auto-apply as the product default
- On-demand prose review used as approval for file changes

## How to use this file

1. Read this skill before asking Ankit a design question.
2. Prefer the closed design in `docs/DESIGN.md` when this draft and DESIGN disagree. DESIGN wins until DECISIONS.md changes.
3. If you need a tradeoff this file does not record, write the question down. Do not invent a preference.

## Open questions for Ankit

1. After D038, should Team Recipes stay API-only, or return to first-party settings?
2. Is manual Apply still the long-term default, including for factory/unattended runs?
3. Should factory dual-builder mode ever auto-pick a winner, or always wait for a human Apply?
4. Which never-event is allowed to soften for local debug (`UNICHAT_DISABLE_SANDBOX`, `UNICHAT_ALLOW_INSECURE`)?
5. Is Flutter the only supported UI going forward, with `src/ui` kept only as fallback?
