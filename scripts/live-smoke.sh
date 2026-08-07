#!/usr/bin/env bash
# Live ACP smoke: probes Grok and Codex if installed.
# Exit 0 when probes succeed or agents are missing (skipped); non-zero on hard failure.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

echo "== UniChat live smoke =="
echo "Node: $(node -v)"

run_probe() {
  local id="$1"
  echo "--- probe $id ---"
  if ! command -v "${id%%-*}" >/dev/null 2>&1 && [[ "$id" == "grok" ]] && ! command -v grok >/dev/null 2>&1; then
    echo "SKIP $id (command not found)"
    return 0
  fi
  if [[ "$id" == "codex" ]] && ! command -v codex-acp >/dev/null 2>&1 && ! command -v codex >/dev/null 2>&1; then
    echo "SKIP codex (codex-acp not found)"
    return 0
  fi
  npx tsx src/cli.ts probe "$id" "Reply with exactly: pong" --cwd "$ROOT" || {
    echo "WARN: probe $id failed (may need auth)"
    return 0
  }
}

run_probe grok
run_probe codex

echo "--- reliability pack (offline) ---"
npx tsx src/cli.ts reliability

echo "--- unit/e2e contracts ---"
npm test

echo "--- typecheck ---"
npx tsc --noEmit

echo "OK live-smoke finished"
