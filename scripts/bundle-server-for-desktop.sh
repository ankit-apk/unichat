#!/usr/bin/env bash
# Build a shippable UniChat server bundle for the Flutter desktop app.
# Output: apps/unichat_desktop/server_bundle  (or Contents/Resources/unichat_server)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="${1:-$ROOT/apps/unichat_desktop/server_bundle}"

echo "→ Building UniChat control plane…"
cd "$ROOT"
npm ci
npm run build

echo "→ Assembling server_bundle at ${DEST}…"
rm -rf "${DEST}"
mkdir -p "${DEST}"
cp "$ROOT/package.json" "$ROOT/package-lock.json" "${DEST}/"
cp -R "$ROOT/dist" "${DEST}/dist"
# Runtime deps only (no devDependencies)
(cd "${DEST}" && npm ci --omit=dev)

# Marker for locator
echo '{"name":"unichat","private":true,"bundled":true}' > "${DEST}/package.bundle.json"
# Ensure package.json still has name unichat (already does)

echo "✓ Server bundle ready: ${DEST}"
echo "  Flutter will auto-start: node dist/cli.js serve --port 8787"
echo "  Dev: flutter run -d macos  (from apps/unichat_desktop)"
echo "  Ship: copy this folder to Contents/Resources/unichat_server (macOS) or next to the .exe (Windows)"
