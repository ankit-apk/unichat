# AGENTS.md — UniChat agent on-ramp

Read this first. Consult the decision skills before asking Ankit a question.

## Decision skills (DRAFT until Ankit interviews)

| Skill | Path |
|-------|------|
| Design principles | [.cursor/skills/design-principles/SKILL.md](.cursor/skills/design-principles/SKILL.md) |
| Project goals | [.cursor/skills/project-goals/SKILL.md](.cursor/skills/project-goals/SKILL.md) |
| Empirical research | [.cursor/skills/empirical-research/SKILL.md](.cursor/skills/empirical-research/SKILL.md) |

Vendored MIT skills: start with [.cursor/skills/poteto-mode/SKILL.md](.cursor/skills/poteto-mode/SKILL.md) and [.cursor/skills/how/SKILL.md](.cursor/skills/how/SKILL.md). Other pstack skills live beside them. License notice: [third_party/NOTICE.md](third_party/NOTICE.md).

## What UniChat is

ACP v1 client and control plane. Agents are subprocesses. UniChat orchestrates, isolates, gates, and applies. Design is closed: [docs/DESIGN.md](docs/DESIGN.md), [docs/DECISIONS.md](docs/DECISIONS.md).

## Checks that replaced prose rules

| Former prose rule | Check |
|-------------------|--------|
| No production `npx -y` | `src/invariants/source_rules.test.ts` |
| Loopback bind | same |
| ACP `protocolVersion: 1` | same |
| Grok `--no-auto-update` | same |
| No hardlink APIs / no live `.git` copy | same + `src/workspace/isolation.test.ts` |
| Manual apply / review not skipped by default | `defaultSettings()` assertions |
| Patch before/after | `src/patch/bundle.test.ts` |
| Review concrete state, fail closed | `src/orchestrator/gates.test.ts` |
| Parallel writers need separate isolations | `src/orchestrator/reliability.ts` |
| Factory: 2 rounds, anonymized candidates, repro-only blocks | `src/orchestrator/factory_split.test.ts` |
| Types | `npm run typecheck` |
| Fast lint | `npm run lint` (oxlint) |
| Mutation of safety modules | `npm run test:mutation` |

## Remaining rules that checks cannot fully own

1. Reviewer checks the isolation tree and patch hashes. Final verification stays required.
2. Authoritative diff is the inventory/patch bundle, not ACP `fs/write` telemetry.
3. Apply stays journaled and recoverable. Quarantine on ambiguity.
4. ACP roots are not a security boundary. Canonicalize paths; sandbox direct tools.
5. Replay: `messageId` is the whole message. Do not rebuild the UniChat timeline from agent replay.
6. Do not implement orchestrator logic that contradicts DESIGN.md. Update DESIGN.md and DECISIONS.md first.

## Factory workflow

See [docs/FACTORY.md](docs/FACTORY.md): decide → enforce → split → land → improve.

## Doc map

| Doc | Purpose |
|-----|---------|
| [docs/README.md](docs/README.md) | Index |
| [docs/FACTORY.md](docs/FACTORY.md) | Software factory |
| [docs/USER_FLOWS.md](docs/USER_FLOWS.md) | UI verification map |
| [docs/DESIGN.md](docs/DESIGN.md) | Closed design |
| [docs/STRATEGY.md](docs/STRATEGY.md) | North star |
