---
name: empirical-research
description: DRAFT method for testing a UniChat idea before building it, using the repo's offline contracts, probes, and reliability pack.
---

# Empirical research (DRAFT)

**Status: DRAFT.** Ankit has not been interviewed. This is how the repo already tests ideas: offline contracts first, live agents only when the question needs them.

## Rule

Do not build a factory, UI, or orchestrator change on a hunch if a cheap check can settle it. Prefer a failing test, a reliability assertion, or a local probe over a design debate.

## Order of evidence

1. **Read the closed design.** `docs/DESIGN.md` and `docs/DECISIONS.md`. A conflict is a bug unless DECISIONS.md is updated first.
2. **Write or run an offline check.** `npm test` does not call models. Isolation, patch, apply, gates, auth, and recipes already have contract tests.
3. **Run the reliability pack.** `npm run reliability` covers gates, synthesis, evidence, and the parallel-isolation guard.
4. **Typecheck and lint.** `npm run typecheck`, `npm run lint`.
5. **UI smoke without models.** Playwright smoke against the local server (`npm run test:ui`).
6. **Live ACP only when the question is about real agents.** `probe`, `probe-matrix`, `npm run smoke`. CONTRIBUTING treats live smoke as optional for most PRs.
7. **Mutation / planted bugs** when changing a gate, parser, or safety check. `npm run test:mutation` and `node scripts/planted-bugs.mjs`.

## How to test a product idea

- State the observable outcome (file on disk, gate name, HTTP status, UI control).
- Reproduce on the current tree first.
- Change one lever.
- Re-run the same check.
- Keep the change only if the check wins and no safety invariant test fails.

For instruction or skill edits, use `evals/promptfoo/promptfooconfig.yaml`: same tasks, two prompt variants, blind judge. Keep the edit only if it wins.

## What not to treat as evidence

- Model prose that says “aligned” without structured review JSON
- ACP `fs/write` telemetry as the authoritative diff
- A UI screenshot without exercising the flow
- Live-agent success on one machine as proof of a safety invariant

## Open questions for Ankit

1. Should live agent probes become a required CI job once credentials exist?
2. Is there a golden set of real repos for soak tests?
3. Which UI is the smoke-test source of truth: Flutter web or the legacy `src/ui` fallback?
4. What false-positive rate is acceptable for reviewer blocks in factory mode?
5. Do you want mutation score gated in CI, or reported only?
