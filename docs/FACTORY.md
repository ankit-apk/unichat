# UniChat software factory

Process for changing this repo. Product runtime stays UniChat: proposer/reviewer seats, isolated workspaces, deterministic gates, journaled apply.

## 1. Decide

Before asking Ankit, read:

- `.cursor/skills/design-principles/SKILL.md` (DRAFT)
- `.cursor/skills/project-goals/SKILL.md` (DRAFT)
- `.cursor/skills/empirical-research/SKILL.md` (DRAFT)

Then `docs/DECISIONS.md`. Ask only if those files do not answer.

## 2. Enforce

```bash
npm run lint
npm run typecheck
npm test
npm run test:invariants
npm run test:mutation
```

Planted-bug drill (scratch copy, restores itself):

```bash
npm run factory:planted-bugs
```

Last local drill (scratch copy, tree restored): 10/10 planted bugs caught.

| Planted bug | Caught by |
|-------------|-----------|
| Prose-only review treated as aligned | `npm test` |
| Production `npx -y` launch | invariant scan |
| Bind `0.0.0.0` | invariant scan |
| `autoApplyDefault: true` | invariant scan |
| Copy live `.git` into isolation | invariant scan |
| Hardlink isolation copy | invariant scan |
| Patch entry drops distinct `before` | `npm test` |
| `debugger` statement | oxlint |
| Type error | `tsc --noEmit` |
| Factory max rounds raised to 3 | `npm test` |

Stryker on `gates.ts`, `factory_split.ts`, `source_rules.ts`, and `paths.ts` reported a 38.78% mutation score locally. The break threshold is unset until Ankit chooses one.

## 3. Split

UniChat already has proposer and reviewer seats, dual review (`edit → review → review`), and a parallel-isolation guard. Factory split reuses those pieces:

1. Two builders get the same task and **separate isolations** (`createBlindBuilderIsolations`). They do not see each other's trees.
2. Outputs are anonymized as Candidate A / Candidate B.
3. Two reviewers on **different models** review both candidates.
4. Only a **reproduced** bug (failing command/test recorded on the finding) may block.
5. At most **two** review rounds (`FACTORY_MAX_REVIEW_ROUNDS`).
6. Apply stays manual.

Prepare isolations without live agents:

```bash
npx tsx src/cli.ts factory-split --folder /path/to/project
```

Live dual-model review needs installed ACP agents and, for two vendors, the matching API keys or local CLIs. See the PR manual steps.

UI flows: [USER_FLOWS.md](USER_FLOWS.md). Smoke: `npm run test:ui`.

## 4. Land

`.github/workflows/lander.yml` is the merge-queue Lander.

- Batches at most 3 green PRs
- CI on Linux, macOS, and Windows (`.github/workflows/ci.yml`)
- Failing batch is bisected; broken PR is returned; the rest land
- Default is dry-run. `LANDER_APPLY=1` pushes `main`

Required branch protection (manual, not changed by this PR):

1. Protect `main`
2. Require a pull request before merging
3. Require status checks: `build-test` (ubuntu, macos, windows), `ui-smoke`, `mutation`
4. Restrict who can push to `main` to the Lander identity / GitHub Actions
5. Do not allow force-push or deletion of `main`
6. Keep "Do not allow bypassing the above settings" on

## 5. Improve

Daily loop: `.github/workflows/improve.yml` and [FACTORY_DAILY.md](FACTORY_DAILY.md).

A/B a single skill or instruction edit:

```bash
npm run eval:skills
```

Keep the edit only if the blind judge prefers it on the same tasks.
