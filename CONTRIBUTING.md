# Contributing to UniChat

Thanks for helping improve UniChat. This project orchestrates multi-agent coding workflows over **ACP v1** with strong safety invariants. Please read the hard rules before changing isolation, apply, or review behavior.

## Before you start

1. Read **[AGENTS.md](AGENTS.md)** and the DRAFT decision skills under `.cursor/skills/`. Mechanical invariants are enforced by `npm run lint`, `npm run typecheck`, `npm test`, and `npm run test:invariants`.
2. Skim **[docs/DESIGN.md](docs/DESIGN.md)** for the full model.
3. Check **[docs/DECISIONS.md](docs/DECISIONS.md)** so you do not reintroduce rejected approaches.
4. Use **[docs/AGENTIC_PLAN.md](docs/AGENTIC_PLAN.md)** and **[docs/WISHLIST.md](docs/WISHLIST.md)** for planned work.

Do **not** implement orchestrator logic that contradicts `DESIGN.md` or the invariants in `AGENTS.md`.

## Development setup

**Requirements**

- Node.js **≥ 20**
- npm (lockfile is committed; use `npm ci` in CI)
- Optional for live agents: `grok` on `PATH` (authenticated), Codex CLI + the pinned `@agentclientprotocol/codex-acp` package

```bash
git clone <repo-url> unichat
cd unichat
npm ci
npm test
npm run build
```

Run the CLI without building:

```bash
npx tsx src/cli.ts --help
npx tsx src/cli.ts serve --port 8787
```

Or after build:

```bash
node dist/cli.js serve --port 8787
```

Data lives under `~/.unichat` by default (`UNICHAT_DATA` or `--data` to override).

## Tests

```bash
npm test              # vitest, offline unit + contract tests
npm run typecheck     # tsc --noEmit
npm run lint          # oxlint
npm run test:invariants
npm run build         # tsc + copy UI assets
```

Offline tests cover isolation, patch bundles, journaled apply, gates, auth, and run contracts **without** calling live models. Live smoke (`probe` / `chat`) needs local Grok/Codex auth and is optional for most PRs.

## Pull request expectations

- **Small, focused PRs** — one concern per change when possible.
- **Tests** for behavior changes (especially isolation, apply, gates, auth, path safety).
- **No secrets** in commits: API tokens, `.env`, keys, PEM files, personal auth dumps, private session debug notes.
- **Respect invariants** — if a PR weakens sandbox, hardlink rules, before/after patches, or journaled apply, explain why and update design docs in the same PR.
- **Design changes** must update `docs/DESIGN.md` and `docs/DECISIONS.md`, and refresh `docs/MEMORY.md` / `AGENTS.md` when status or invariants change.
- Keep production agent launch **pinned** (no `npx -y` for production paths).

### Suggested commit style

[Conventional Commits](https://www.conventionalcommits.org/) are **optional** but welcome:

```
feat: selective apply empty selection rejects
fix: restore rename source on journal rollback
docs: clarify Auto mode routing
test: auth middleware Host/Origin guard
```

## Code layout

| Area | Path |
|------|------|
| ACP client / process / registry | `src/acp/` |
| Isolation, baseline, inventory | `src/workspace/` |
| Patch bundles | `src/patch/` |
| Journaled apply | `src/apply/` |
| Align pipeline, gates, modes | `src/orchestrator/` |
| OS sandbox spawn | `src/sandbox/` |
| SQLite store | `src/store/` |
| HTTP API + auth | `src/server.ts`, `src/server/` |
| Web UI (Flutter) | `apps/unichat_desktop/` (`flutter build web`) |
| Legacy JS UI | `src/ui/` |
| CLI | `src/cli.ts` |

## Security reports

Do **not** open public issues for vulnerabilities. See [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
