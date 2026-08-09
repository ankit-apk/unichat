# UniChat Desktop (Flutter)

Native **macOS / Windows / Linux** client for [UniChat](../../README.md).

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
- UniChat server running on `http://127.0.0.1:8787`

## Run

```bash
cd apps/unichat_desktop
flutter pub get
flutter run -d macos
# flutter run -d windows
# flutter run -d linux
```

### API token

On first connection the client reads `GET /api/auth/status` and stores the token (same as the web UI). Override base URL in Settings.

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
