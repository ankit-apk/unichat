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

## Run

```bash
# Terminal 1 — UniChat server
npx tsx src/cli.ts serve --port 8787

# Terminal 2 — desktop
cd apps/unichat_desktop
flutter run -d macos   # or windows / linux
```

Default base URL: `http://127.0.0.1:8787` (override in Settings / env).
