# UniChat Desktop (Flutter) — architecture

**Role:** Native Mac/Windows (and Linux) **client** for UniChat.  
**Backend:** Existing Node control plane (`npx tsx src/cli.ts serve`). Flutter does **not** reimplement isolation/ACP/apply.

```
┌──────────────────────────────┐
│  Presentation (Flutter UI)   │  BLoC + go_router
├──────────────────────────────┤
│  Domain (pure Dart)          │  entities, use cases, repo ports
├──────────────────────────────┤
│  Data                        │  Dio HTTP + NDJSON stream → domain
├──────────────────────────────┤
│  UniChat server :8787        │  ACP orchestrator (TypeScript)
└──────────────────────────────┘
```

## Layers

| Path | Responsibility |
|------|----------------|
| `lib/core/` | Theme, Dio client, failures, constants, DI helpers |
| `lib/domain/` | Entities, repository **interfaces**, use cases |
| `lib/data/` | DTOs, remote data source, repository **implementations** |
| `lib/presentation/` | BLoCs, pages, widgets, router |

## Key APIs (server)

- `GET /api/health`, `GET /api/auth/status`
- `GET/PATCH /api/settings` (personas, team recipes / workflows)
- `GET/POST /api/conversations`, timeline, plan approve
- `POST /api/runs` → **NDJSON** event stream
- `POST /api/runs/:id/apply|cancel|retry|more-cycles`
- `GET /api/runs/:id/diff`, report, git/*

## Embedded server (single ship)

On launch the app **auto-starts** the UniChat control plane as a child process
(`UnichatServerProcess`), waits for `/api/health`, then connects the UI.

```
Flutter app start
  → locate server root (UNICHAT_ROOT | server_bundle | monorepo)
  → if :8787 already healthy → reuse
  → else spawn `node dist/cli.js serve` (or `npx tsx src/cli.ts serve`)
  → poll health → ConnectionCubit.bootstrap()
  → on quit → SIGTERM child
```

### Run (one command)

```bash
cd apps/unichat_desktop
flutter run -d macos   # starts UI + server together
```

### Ship bundle

```bash
# from repo root
./scripts/bundle-server-for-desktop.sh
# → apps/unichat_desktop/server_bundle

# macOS release: copy to Contents/Resources/unichat_server
# Windows: place next to the .exe as unichat_server/
```

Still requires **Node ≥ 20** on the machine (or a future native binary). Default base URL: `http://127.0.0.1:8787`.
