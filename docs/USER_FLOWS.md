# User-flow verification map

UniChat has a web UI. Default webapp is Flutter (`apps/unichat_desktop`); `src/ui` is the fallback when Flutter web is not built. Playwright smoke currently drives the fallback shell that CI can serve without a Flutter SDK.

| Flow | Surface | How to verify | Automated |
|------|---------|---------------|-----------|
| Open app | `/` | Brand UNICHAT, composer visible | `e2e/smoke.spec.ts` |
| Health | `GET /api/health` | `ok` + `name=unichat` | `e2e/smoke.spec.ts` |
| Ask | Composer Ask | Send read-only prompt; no Apply | Manual / live agents |
| Plan | Composer Plan | Plan reply; Create tickets offered | Manual / live agents |
| Get reviewed | After Ask/Plan | Reviewer picker; second opinion | Manual / live agents |
| Execute / Ship carefully | API or recipe | Isolation, tests, concrete review, manual Apply | Offline contracts + live smoke |
| Apply | Run card | Journaled apply; live tree updates | `src/apply/journal.test.ts` |
| Settings | Gear | Agents, pipeline, workspace | Manual |
| Folder pick | Project switcher | Sets conversation folder | Manual |
| Factory split | CLI | Two isolations, no apply | `factory-split` + unit tests |

Flutter desktop flows (diff, tickets, git, tray) stay on the Flutter test suite under `apps/unichat_desktop/test/` and are outside the Node CI smoke.
