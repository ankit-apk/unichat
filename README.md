# UniChat

Multi-agent coding chat over **ACP v1**: **Grok Build** edits in an isolated workspace, tests run, **Codex** reviews the **concrete** tree/diff, deterministic gates enforce alignment, then a **journaled apply** merges changes into the live project.

Design docs: [`docs/`](docs/) · Agent memory: [`AGENTS.md`](AGENTS.md) · Compat: [`COMPAT.md`](COMPAT.md)

## Pipeline

```
baseline → isolate → edit (Grok) → test → review concrete state (Codex RO)
  → revise… → verify unchanged → journaled apply → verify destination
```

## Setup

```bash
npm install
npm test
npm run build
```

Requires:

- Node ≥ 20  
- `grok` on PATH (authenticated) for live Grok runs  
- Codex CLI + pinned `@agentclientprotocol/codex-acp` for live review  

## CLI

```bash
# Probe agents
npx tsx src/cli.ts probe grok "say hi"
npx tsx src/cli.ts probe codex "say hi"
npx tsx src/cli.ts probe-matrix

# Isolate a folder (no agents)
npx tsx src/cli.ts isolate /path/to/project --mode include_local

# Full align pipeline
npx tsx src/cli.ts chat --folder /path/to/project --test "npm test" "Add a hello function"

# Approve apply
npx tsx src/cli.ts apply <runId>
npx tsx src/cli.ts timeline <conversationId>
npx tsx src/cli.ts list

# Web UI
npx tsx src/cli.ts serve --port 8787
# open http://127.0.0.1:8787
```

Data directory: `~/.unichat` (override with `--data` or `UNICHAT_DATA`).

## Architecture (code map)

| Path | Responsibility |
|------|----------------|
| `src/acp/` | Process supervision + ACP v1 client + agent registry |
| `src/workspace/` | Policy, inventory, blobs, isolation (no hardlinks, no live `.git` copy) |
| `src/patch/` | Self-contained before/after patch bundles |
| `src/apply/` | Journaled, locked, recoverable apply |
| `src/orchestrator/` | Align loop, gates, tests |
| `src/store/` | SQLite timeline, runs, transcripts |
| `src/ui/` + `src/server.ts` | Web timeline UI + API |
| `src/cli.ts` | CLI entry |

## Status

Implemented per closed design (phases 0–9 core). Live multi-agent runs depend on local Grok/Codex auth. Offline unit tests cover isolation, patch, apply, and gates without calling models.
