# UniChat Desktop (Flutter)

Native **macOS / Windows / Linux** client, and the **default browser webapp**, for [UniChat](../../README.md).

This app is a **clean-architecture UI shell**. Isolation, ACP agents, gates, and journaled apply stay in the Node server:

```bash
# from repo root
npx tsx src/cli.ts serve --port 8787
```

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md).

```
lib/
  core/           # Dio, theme, failures, Result
  domain/         # entities, repository ports, use cases
  data/           # API + NDJSON stream + repository impl
  presentation/   # BLoC, pages, widgets, go_router
```

## Prerequisites

- Flutter 3.22+ (`flutter doctor`)
- Desktop enabled: `flutter config --enable-macos-desktop` (and windows/linux as needed)
- **Node.js ≥ 20** on PATH (the app starts the UniChat control plane itself)

## Run (single process UX)

The desktop app **starts the UniChat server automatically** on launch and stops it on quit.
You do **not** need a separate `serve` terminal for normal use.

```bash
cd apps/unichat_desktop
flutter pub get
flutter run -d macos
# flutter run -d windows
# flutter run -d linux
```

Status chip: **Starting server…** → **Local server · ready**.

### How the server is found

1. `UNICHAT_ROOT` env  
2. `server_bundle/` or `unichat_server/` next to the binary / cwd  
3. Walk up from cwd to monorepo (`package.json` name `unichat`)

Launch command: `node dist/cli.js serve --port 8787` if `dist/` exists, else `npx tsx src/cli.ts serve`.

### Ship as one product

```bash
# from monorepo root — builds TS + production node_modules into the app tree
./scripts/bundle-server-for-desktop.sh

# then package Flutter as usual; include server_bundle as:
#   macOS: MyApp.app/Contents/Resources/unichat_server
#   Windows: next to unichat_desktop.exe as unichat_server/
```

### API token

On first connection the client reads `GET /api/auth/status` and stores the token (same as the web UI).

## Codegen (optional)

Models use hand-written `fromJson` by default. If you add freezed/json_serializable types:

```bash
dart run build_runner build --delete-conflicting-outputs
```

## Analyze

```bash
dart analyze
flutter test
```

## Scope

| In Flutter | On server |
|------------|-----------|
| Chat chrome, cast strip, team recipes UI | Orchestrator, isolation, apply |
| Settings editor (personas/recipes) | Persistence `~/.unichat` |
| NDJSON run stream display | Grok/Codex ACP |
