# Open-source hygiene

Checklist and residual risks for publishing UniChat as open source.
Scan date: **2026-08-06**. NOTICE not used (MIT).

## What was scrubbed / fixed

| Item | Action |
|------|--------|
| Absolute home path in `docs/MEMORY.md` (`/Users/…`) | Replaced with `<repo root>` placeholder |
| Machine-local `npx` path in `docs/MEMORY.md` | Generalized |
| `docs/SHOPIFY_UNICHAT_DEBUG.md` (private product debug: Shopify/zixflow, conversation UUIDs) | **Deleted** from tree |
| `package.json` publish surface | `"files"` allowlist + `"license": "MIT"` |
| Root `LICENSE` | MIT text present |
| `dist/` | Already in `.gitignore` (rebuild via `npm run build`) |
| `package-lock.json` | Kept (reproducible OSS CI) |

## Scan results (clean)

| Check | Result |
|-------|--------|
| Hardcoded API keys / tokens / passwords | **None** found in source or docs |
| Live credential env values | Code only **reads** `XAI_API_KEY` / `OPENAI_API_KEY` / `UNICHAT_API_TOKEN` / etc.; no embedded secrets |
| `console.log` spam | **OK** — CLI/server startup and probe output only; not library debug spam |
| `.env` committed | **No** (`.env` gitignored) |
| `node_modules` publish | Excluded by npm defaults + not in `"files"` |

## Publish config

`package.json` uses an explicit **`"files"`** allowlist (preferred over `.npmignore`):

```json
"files": ["dist", "docs", "AGENTS.md", "COMPAT.md", "README.md"]
```

Notes:

- **`dist/` is gitignored** but **must be built before `npm publish`** so the allowlist can pack it. CI/release should run `npm run build` then publish.
- Source (`src/`), tests, and `scripts/` are **not** published; consumers get compiled `dist/`.
- Always-included by npm: `package.json`, `LICENSE` (when present), README.

## Residual risks (before first public release)

1. **Git history** — If private debug docs with UUIDs were ever committed, they remain in old commits unless history is rewritten. Current tree is clean.

2. **`docs/MEMORY.md` is working memory** — Re-scan after sessions for home paths, usernames, or private project names.

3. **Runtime secrets live outside the repo (by design)**  
   - `~/.unichat/api-token` (auto-created, mode `0600`)  
   - Agent credentials (`XAI_API_KEY`, Codex/OpenAI login, Keychain)  
   Do not copy data dirs into the tree or into sample fixtures.

4. **UI stores API token in `localStorage` / cookie**  
   Intended for loopback-only serve (`127.0.0.1`). Do not reverse-proxy the UI to the public internet without a real auth model.

5. **Built `dist/` on disk** — gitignored; rebuild before `npm publish`.

6. **Native / platform deps** — `better-sqlite3` and `@agentclientprotocol/codex-acp` pin versions; avoid `npx -y` in production launch paths.

7. **No public `repository` URL yet** — set `package.json` `repository` / GitHub remote when the public remote exists.

## Pre-publish checklist

- [x] Root `LICENSE` (MIT)
- [x] Delete private Shopify debug doc
- [x] Scrub absolute home paths from docs
- [ ] `npm run build && npm test` (run in CI / pre-tag)
- [ ] `npm pack --dry-run` — confirm only intended paths; **dist present**
- [ ] Set `repository` field when GitHub URL is known
- [ ] Tag + publish only after auth smoke on a clean machine if claiming live agents work

## Intentionally not published (or not needed)

| Artifact | Why |
|----------|-----|
| NOTICE | Not required for plain MIT |
| `.npmignore` | `"files"` allowlist is sufficient and clearer |
| Source maps alone | Shipped under `dist/` for debuggability of the CLI; acceptable for OSS |
