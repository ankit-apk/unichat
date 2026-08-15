# UniChat

**Multi-agent coding chat over ACP v1** — choose any enabled ACP model as proposer and reviewer, keep both conversation sessions warm, and request a second opinion after a response. When files change, UniChat isolates the work, reviews the **concrete** tree, enforces deterministic gates, then performs a **journaled apply**.

> **Status:** experimental / pre-1.0. Design is closed; core pipeline (phases 0–9) is implemented. Live runs need at least one installed/authenticated ACP agent. Offline unit tests do not call models.

UniChat is **not** an agent rewrite. Agents are subprocesses. UniChat **orchestrates**, **isolates**, **gates**, and **applies**.

## Features

- **ACP v1 client** for Grok Build (`grok agent stdio`) and Codex (pinned `@agentclientprotocol/codex-acp`)
- **Conversation model seats** — choose proposer + reviewer agent/model independently; any enabled ACP profile can fill either seat
- **Post-response review** — Ask, Plan, and Tickets answer first, then offer the selected reviewer only when requested
- **Sticky ACP sessions** — compatible proposer/reviewer model sessions persist across turns and can replay after restart for context/cache reuse
- **Isolated workspaces** per run (CoW/copy — never hardlink writable project files; never copy live `.git`)
- **Self-contained patch bundles** (`before` / `after` per path, hashes, blobs)
- **Concrete-state review** — the selected reviewer checks the real isolation tree + patch, not a plan-only narrative
- **Deterministic gates** (stable hash, tests, verify) — not “both models said OK”
- **Journaled, recoverable apply** with lock, rollback bundle, destination verify, quarantine on ambiguity
- **Modes:** Auto, Ask, Change, Plan, Implement, **Workflow** (multi-persona steps)
- **Synthesis + evidence** — multi-step runs collapse to one outcome; durable `run-report.json` (gates, tree ids, artifacts)
- **Web UI + CLI** with conversation history (SQLite), selective apply, permissions, cancel
- **Local-first safety:** loopback bind, API token, optional OS sandbox (macOS seatbelt / Linux bwrap)
- **Not a Super.engineering clone** — parallel IDE UX is optional chrome; product truth is gated apply ([docs/STRATEGY.md](docs/STRATEGY.md))

## Architecture

```
capture exact baseline
  → isolate (CoW/copy; no project hardlinks; no live .git copy)
  → edit (selected proposer, RW isolation)
  → test (same isolation + sandbox)
  → review concrete state (selected reviewer, OS/FS read-only)
  → revise… (loop under max_rounds)
  → verify unchanged review surface (required)
  → journaled, locked, recoverable apply
  → verify destination
  → quarantine on ambiguity
```

Baseline modes: **`include_local`** (default) | **`from_head`**.

## Requirements

| Requirement | Notes |
|-------------|--------|
| **Node.js ≥ 20** | TypeScript ESM project |
| **npm** | Use lockfile (`npm ci` in CI) |
| **Grok Build** (built-in profile) | `grok` on `PATH`, authenticated; automated runs use `--no-auto-update` |
| **Codex + codex-acp** (built-in profile) | Codex CLI + pinned `@agentclientprotocol/codex-acp` (no production `npx -y`) |
| **Other ACP agents** (optional) | Add an enabled profile in Settings → Agents; refresh its model catalog there |

## Quick start

```bash
npm ci
npm test
npm run build
```

### Probe agents (live auth)

```bash
npx tsx src/cli.ts probe grok "say hi"
npx tsx src/cli.ts probe codex "say hi"
npm run probe:matrix
```

### Isolate only (no agents)

```bash
npx tsx src/cli.ts isolate /path/to/project --mode include_local
```

### Full align pipeline (CLI)

```bash
npx tsx src/cli.ts chat --folder /path/to/project --test "npm test" "Add a hello function"
npx tsx src/cli.ts apply <runId>
npx tsx src/cli.ts timeline <conversationId>
npx tsx src/cli.ts list
```

### Web UI (Flutter)

The browser app is the same Flutter client as desktop. Build it, then serve:

```bash
npm run build:ui          # flutter build web → apps/unichat_desktop/build/web
npx tsx src/cli.ts serve --port 8787
# open http://127.0.0.1:8787
```

`npm run build` copies that Flutter output to `dist/ui` when present (otherwise falls back to the legacy `src/ui` JS app). Dev without a release build: `npm run ui:flutter` (Chrome on port 8888) against a running server on 8787.

After `npm run build`: `node dist/cli.js serve --port 8787`.

In Chat:

1. Pick a project folder.
2. Choose **Ask** or **Plan** and one initial model.
3. After a reply, use **Get reviewed**, **Create tickets**, then **Execute** (executor + concrete reviewer).
4. File changes stay isolated until **Apply**.

Use `/reset`, `/reset proposer`, or `/reset reviewer` for an intentional cold session start.

### Desktop (Flutter — macOS / Windows / Linux)

Native client that **auto-starts** the UniChat control plane on launch (one app):

```bash
cd apps/unichat_desktop
flutter pub get
flutter run -d macos    # or: windows | linux
# Server is spawned automatically; no separate serve terminal needed.
```

Ship bundle (Node + `dist` next to the app):

```bash
./scripts/bundle-server-for-desktop.sh
```

Clean architecture: `apps/unichat_desktop/ARCHITECTURE.md`. Requires Node ≥ 20 on PATH.

### Reliability (offline, no models)

```bash
npm run reliability   # gates, synthesis, evidence, parallel-isolation guard
npm run smoke         # reliability + unit tests + typecheck (+ live probes if installed)
```

Evidence for a finished run:

```bash
# via API while serve is up
curl -H "Authorization: Bearer $(cat ~/.unichat/api-token)" \
  http://127.0.0.1:8787/api/runs/<runId>/report
```

Data directory: `~/.unichat` (override with `--data` or `UNICHAT_DATA`).

## Modes

| Mode | Behavior |
|------|----------|
| **Auto** | Infer Ask vs Execute (etc.) from the prompt |
| **Ask** | Read-only Q&A; offers the selected reviewer after the answer |
| **Plan** | Read-only structured plan; offers the selected reviewer after the plan |
| **Tickets** | Refine the work board; offers the selected reviewer after completion |
| **Execute** | Edit → test → concrete review → gates; built-in Ship carefully requires a reviewer and manual Apply |
| **Workflow** | User-defined multi-persona recipes with structured handoff + stock gates |

Legacy aliases remain for API compatibility: `change` / `implement` / `full` / `fast` → execute. New clients should use built-in workflows; Ship carefully cannot skip review.

## Personas + Team recipes (cast)

1. **Settings → Personas** — named specialists (CLI + access; personality optional).  
2. **Settings → Team recipes** — start from a template (Careful change, Dual review, Plan then build, …).  
3. **Chat** — pick a **Team recipe** (optional); cast strip shows the lineup; Send. Dirty settings auto-save.

Code-changing recipes **must** include a concrete review after the last write and always final-verify before Apply. Multiple reviews aggregate (blocking findings are monotonic). Read-only recipes (plan/ask) skip code review. API mode remains `workflow`.

## Safety model

1. **Review concrete state, not plans** — the selected reviewer sees isolation + patch bundle hashes; final verify is required.
2. **One isolated tree per run** — no shared live writers; CoW/copy only; no hardlinks of user files; no live `.git` copy.
3. **ACP roots ≠ security** — paths canonicalized; client FS gated; agents OS-sandboxed when available; per-root RO/RW.
4. **Authoritative diff = inventory/patch bundle**, not ACP `fs/write` telemetry.
5. **Journaled apply** — lock, WAL journal, rollback, destination verify; quarantine when ambiguous; no recursive dir wipe.
6. **Consensus = deterministic gates**, not model-written JSON alone.

Hard invariants are listed in [AGENTS.md](AGENTS.md). Report security issues per [SECURITY.md](SECURITY.md).

## Configuration

| Variable / path | Purpose |
|-----------------|---------|
| `UNICHAT_DATA` | Data root (default `~/.unichat`) |
| `--data <dir>` | CLI override for data root |
| `UNICHAT_API_TOKEN` | API token (else auto-created at `$UNICHAT_DATA/api-token`) |
| `UNICHAT_ALLOW_INSECURE=1` | Disable API auth (explicit opt-out) |
| `UNICHAT_DISABLE_SANDBOX=1` | Disable OS sandbox (debug) |
| `UNICHAT_GROK_PATH` | Override Grok binary |
| `UNICHAT_CODEX_ACP_COMMAND` / `UNICHAT_CODEX_ACP_ARGS` | Override Codex ACP launcher |

Server binds to **127.0.0.1** by default. Token is printed on serve when auth is enabled.

## Project layout

| Path | Responsibility |
|------|----------------|
| `src/acp/` | Process supervision, ACP v1 client, agent registry |
| `src/agents/` | Model / profile helpers |
| `src/workspace/` | Policy, inventory, blobs, baseline, isolation |
| `src/patch/` | Self-contained before/after patch bundles |
| `src/apply/` | Journaled, locked, recoverable apply |
| `src/orchestrator/` | Align loop, modes, gates, handoff, session pool, run control |
| `src/sandbox/` | OS sandbox spawn (seatbelt / bwrap / env-only) |
| `src/permissions/` | Permission queue / broker |
| `src/store/` | SQLite conversations, runs, timeline |
| `src/server.ts` + `src/server/` | HTTP API, auth, loopback guards |
| `src/settings/` | App settings store |
| `apps/unichat_desktop/` | Flutter client (desktop + **default webapp**) |
| `src/ui/` | Legacy vanilla JS UI (fallback if Flutter web is not built) |
| `src/cli.ts` | CLI entry (`unichat` bin → `dist/cli.js`) |
| `src/retention/` | Run dir / event cleanup |
| `COMPAT.md` | Pinned ACP SDK / adapter versions |
| `docs/` | Design, decisions, plan, wishlist |

## Docs

| Doc | Purpose |
|-----|---------|
| [AGENTS.md](AGENTS.md) | Hard invariants (read first for agents) |
| [docs/README.md](docs/README.md) | Documentation index + reading order |
| [docs/DESIGN.md](docs/DESIGN.md) | Closed product/technical design |
| [docs/ACP.md](docs/ACP.md) | ACP roles and wiring |
| [docs/AGENTIC_PLAN.md](docs/AGENTIC_PLAN.md) | Phased implementation plan |
| [docs/DECISIONS.md](docs/DECISIONS.md) | Decision log |
| [docs/PIPELINE_STRATEGY.md](docs/PIPELINE_STRATEGY.md) | Checkpoints, retry, sticky sessions |
| [docs/STABILIZATION.md](docs/STABILIZATION.md) | Auth, sandbox, recovery, contracts |
| [docs/STRATEGY.md](docs/STRATEGY.md) | Production OSS north star, freeze list, 0.2 DoD |
| [docs/PRODUCT_IMPROVEMENTS.md](docs/PRODUCT_IMPROVEMENTS.md) | Prioritized usability, reliability, and product opportunities |
| [docs/WISHLIST.md](docs/WISHLIST.md) | Product wishlist |
| [docs/MEMORY.md](docs/MEMORY.md) | Working memory / chronology |
| [COMPAT.md](COMPAT.md) | Version pins and probe matrix |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). Please respect the invariants in [AGENTS.md](AGENTS.md). Security reports: [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 UniChat contributors
