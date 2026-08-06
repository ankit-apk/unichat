# Compatibility matrix

Pinned dependency versions (package.json):

| Package | Version |
|---------|---------|
| `@agentclientprotocol/sdk` | 1.3.0 |
| `@agentclientprotocol/codex-acp` | 1.1.9 |

Local CLI versions observed at design time (2026-08-04):

| Tool | Version |
|------|---------|
| Grok Build | 0.2.118 |
| Codex CLI | 0.145.0 |
| Node | ≥20 (dev: 25.9.0) |

Protocol: **ACP v1** (`protocolVersion: 1` in `initialize`).

Generate a live matrix:

```bash
npm run probe:matrix
# or
npx tsx src/cli.ts probe-matrix
```

Output: `~/.unichat/compat-matrix.json` (or `$UNICHAT_DATA/compat-matrix.json`).

## Launch commands

| Agent | Command |
|-------|---------|
| Grok | `grok --no-auto-update agent stdio` |
| Codex | pinned `codex-acp` from `node_modules` (never production `npx -y`) |

Override via env:

- `UNICHAT_GROK_PATH`
- `UNICHAT_CODEX_ACP_COMMAND` / `UNICHAT_CODEX_ACP_ARGS`
- `UNICHAT_DATA`
