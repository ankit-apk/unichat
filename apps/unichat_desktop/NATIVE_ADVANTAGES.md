# UniChat Desktop — native advantages & package deep dive

**Status:** Research plan (implementation backlog)  
**Audience:** product + Flutter desktop  
**Principle:** Keep **isolation / ACP / gates / journaled apply** on the Node control plane. Use Flutter for **native UX** that the browser cannot match.

---

## 1. What we already have (desktop)

| Area | Today |
|------|--------|
| Shell | Left rail / center / right inspector (web-parity layout) |
| Theme | Dark + light tokens + toggle (persisted) |
| Chat | Conversations, NDJSON stream, modes, Team recipes |
| Server | Auto-spawn Node `serve`, health wait, quit teardown |
| Settings | Base URL, token, personas/recipes list (basic) |

**Gaps vs web (and vs “pro desktop”):** typed project path, weak/no diff UI, no tickets board, thin git chrome, plain-text agent replies, no OS notifications, no drag-drop, no multi-window.

---

## 2. Feature → package map (all product surfaces)

### P0 — Must-have for a real desktop app

#### 2.1 Project folder selection (replace typed path)

| Item | Detail |
|------|--------|
| **Web pain** | Absolute path text field |
| **Native win** | OS folder dialog; recent projects; drop folder on window |
| **Packages** | **`file_picker`** — `FilePicker.platform.getDirectoryPath()` (macOS/Windows/Linux) |
| **Also** | **`desktop_drop`** — drag folders/files onto the app |
| **Also** | **`shared_preferences` / `hive`** — recent projects list |
| **Also** | **`path_provider`** — app support dir for recents JSON |
| **API** | Keep posting absolute path to `POST /api/conversations` / settings `defaultFolder` |
| **macOS** | Entitlement: sandbox + user-selected file read (already need client network) |
| **Effort** | S · **Impact** | XL |

```dart
// Example
final dir = await FilePicker.platform.getDirectoryPath(
  dialogTitle: 'Choose project folder',
);
if (dir != null) settingsCubit.setDefaultFolder(dir);
```

---

#### 2.2 Patch / git diff viewer (right rail + full-screen)

| Item | Detail |
|------|--------|
| **Web pain** | Diff modal is workable but not “IDE-grade” |
| **Native win** | Side-by-side, syntax highlight, file tree, keyboard nav, virtualized long diffs |
| **Data** | `GET /api/runs/:id/diff` already returns structured before/after |
| **Packages** | |
| | **`flutter_highlight` + `highlight`** — language-aware coloring of before/after blocks |
| | **`diff`** (Dart) or **`pretty_diff_text`** — compute line/word diffs client-side from before/after text |
| | **`two_dimensional_scrollables`** or custom `CustomScrollView` + `SliverList` — virtualize multi-file diffs |
| | **`split_view`** / **`multi_split_view`** — file list \| unified/split panes |
| | Optional: **`re_editor`** or **`code_text_field`** — read-only code surface with gutters |
| **Avoid** | Shipping a full VS Code; keep review of **concrete patch bundle**, not arbitrary workspace git |
| **Effort** | M–L · **Impact** | XL |

**Recommended stack for UniChat diffs**

1. Parse API diff entries → per-file `before` / `after` strings  
2. Line diff with package `diff` (Myers)  
3. Render with custom widgets + `flutter_highlight` for language by extension  
4. Split: file tree (left) · hunk list (right); toggle unified vs side-by-side  

---

#### 2.3 Markdown + code in agent replies

| Item | Detail |
|------|--------|
| **Web pain** | Mostly plain text / light formatting |
| **Native win** | Readable plans, fenced code, tables, links |
| **Packages** | **`flutter_markdown_plus`** (or community `gpt_markdown` for streaming) |
| | **`flutter_highlight`** inside markdown code builders |
| | **`url_launcher`** — open links externally |
| **Streaming** | Prefer packages that support incremental markdown if we stream chunks; else re-render on each `final_reply` / step text |
| **Effort** | S–M · **Impact** | L |

---

#### 2.4 OS notifications & tray

| Item | Detail |
|------|--------|
| **When** | Run ready to apply / failed / permission needed / long run finished (app unfocused) |
| **Packages** | **`local_notifications`** (desktop support varies — verify macOS/Windows) |
| | **`tray_manager` + `window_manager`** — tray icon, “Show UniChat”, quit |
| | **`flutter_local_notifications`** — check current desktop matrix |
| **Sound** | Optional `audioplayers` or system beep for “Ready to apply” |
| **Effort** | M · **Impact** | L |

---

#### 2.5 Window chrome (desktop-native)

| Item | Detail |
|------|--------|
| **Packages** | **`window_manager`** — title, size, min size, remember bounds, close → hide to tray |
| | **`bitsdojo_window`** or **`macos_window_utils`** — custom title bar if we want brand flush with traffic lights |
| **Persist** | Save window size/position via `shared_preferences` or `hive` |
| **Effort** | S · **Impact** | M |

---

### P1 — Strong native upgrades for existing UniChat features

#### 2.6 Git status / branch UI (status bar + branch menu)

| Item | Detail |
|------|--------|
| **Web** | Branch chip, dirty indicator, create/checkout via API |
| **API** | `GET /api/git/status`, branches, create, checkout, sync |
| **Packages** | UI only: **`flutter_fancy_tree_view`** not required — use simple menu |
| | Optional local git: **`git`** CLI via `Process` (already pattern for server) — only if we want offline status without API |
| **Native win** | Faster polling, menubar branch switcher, dirty badge in dock/tray |
| **Packages** | **`process_run`** — cleaner Process wrappers |
| **Effort** | S–M · **Impact** | M |

Prefer **server API** for git ops so auth/sandbox stay consistent; use Process only for display-only `git status --porcelain` if needed offline.

---

#### 2.7 Tickets board (plan tickets)

| Item | Detail |
|------|--------|
| **Web** | Board modal, columns, approve plan, execute next |
| **Native win** | Full-screen board, drag reorder (visual), multi-select, keyboard |
| **Packages** | **`appflowy_board`** or **`kanban_board`** / custom with **`flutter_animate`** |
| | **`pluto_grid`** if table view preferred for tickets |
| **Data** | Plan from conversation; `ticket_ops` still server-side |
| **Effort** | M · **Impact** | L |

---

#### 2.8 Permissions dialog (ACP)

| Item | Detail |
|------|--------|
| **Web** | Modal Allow/Deny |
| **Native win** | Always-on-top modal via `window_manager`; optional system notification |
| **Packages** | **`awesome_dialog`** or Material 3 dialogs (enough) |
| | **`hotkey_manager`** — Esc deny, Enter allow |
| **Effort** | S · **Impact** | M |

---

#### 2.9 Selective apply / file checklist

| Item | Detail |
|------|--------|
| **Web** | Checkbox list in diff panel |
| **Native win** | Multi-select list with shift-click, select-all, open file in OS |
| **Packages** | **`two_dimensional_scrollables`**, custom |
| | **`open_filex` / `open_file`** — reveal in Finder/Explorer |
| | **`url_launcher`** with `file://` carefully on desktop |
| **Effort** | S–M · **Impact** | L |

---

#### 2.10 Team recipes & personas editor

| Item | Detail |
|------|--------|
| **Web** | Settings forms, template chips, vertical steps |
| **Native win** | Reorder steps with drag; richer text fields |
| **Packages** | **`flutter_reorderable_list` / ReorderableListView** (built-in) |
| | **`flutter_form_builder`** — validation |
| | **`file_picker`** — attach recipe JSON import/export |
| **Effort** | M · **Impact** | M |

---

#### 2.11 Settings / secure secrets

| Item | Detail |
|------|--------|
| **Token storage** | **`flutter_secure_storage`** (Keychain / Credential Manager) instead of prefs |
| **Server bundle path** | **`file_picker`** for `UNICHAT_ROOT` override |
| **Logs** | **`logger`** + file log under app support dir |
| **Effort** | S · **Impact** | M (security) |

---

### P2 — Desktop-only product features

#### 2.12 Multi-window

| Idea | Packages |
|------|----------|
| Diff in second window | `desktop_multi_window` / `window_manager` multi |
| Detached tickets board | same |
| **Effort** | L · **Impact** | M |

#### 2.13 Global hotkeys

| Idea | Packages |
|------|----------|
| ⌘⇧U focus UniChat / new chat | **`hotkey_manager`** |
| ⌘Enter send (global when focused) | already in-app |
| **Effort** | S · **Impact** | M |

#### 2.14 Deep links / open project from Finder

| Idea | Packages |
|------|----------|
| `unichat://project?path=` | **`app_links` / `protocol_handler`** |
| “Open with UniChat” | platform packaging |
| **Effort** | M · **Impact** | M |

#### 2.15 Process / activity log

| Idea | Packages |
|------|----------|
| Virtualized process log | **`flutter_list_view`** / **`very_good_infinite_list`** |
| Search log | **`substring_highlight`** |
| **Effort** | S · **Impact** | S |

#### 2.16 Evidence / run report

| Idea | Packages |
|------|----------|
| Open `run-report.json` | **`file_picker` save**, **`open_filex`** |
| Pretty JSON | **`flutter_json_view`** |
| **Effort** | S · **Impact** | S |

#### 2.17 Auto-update

| Idea | Packages |
|------|----------|
| Ship updates for desktop binary | **`auto_updater`** / Sparkle (macOS) / Squirrel |
| Server bundle version check | custom against GitHub releases |
| **Effort** | L · **Impact** | L for distribution |

#### 2.18 Embed Node less painfully

| Idea | Approach |
|------|----------|
| Bundle Node + server_bundle | `scripts/bundle-server-for-desktop.sh` (exists) |
| Detect missing Node | dialog + `url_launcher` to nodejs.org |
| Sidecar binary later | compile server with Node SEA or rewrite critical path |
| **Packages** | **`process_run`**, custom install UI |
| **Effort** | M–XL · **Impact** | XL for “it just works” |

---

## 3. Recommended package set (consolidated)

### Core (add next)

```yaml
dependencies:
  file_picker: ^8.x          # folders + files
  desktop_drop: ^0.5.x       # drag project onto window
  window_manager: ^0.4.x     # window bounds, close behavior
  flutter_markdown_plus: ^1.x
  flutter_highlight: ^0.7.x  # or highlight + flutter_highlight
  diff: ^1.x                 # line diffs for patch viewer
  multi_split_view: ^3.x     # diff layout
  flutter_secure_storage: ^9.x
  url_launcher: ^6.x
  open_filex: ^4.x
  logger: ^2.x
  process_run: ^1.x
  tray_manager: ^0.2.x       # optional tray
  hotkey_manager: ^0.2.x     # optional hotkeys
```

### Diff UI building blocks

| Need | Package |
|------|---------|
| Line/word diff algorithm | `diff` |
| Syntax colors | `flutter_highlight` / `highlight` |
| Side-by-side panes | `multi_split_view` |
| Long lists | built-in slivers / `scrollable_positioned_list` |
| Tree of changed files | custom or `flutter_fancy_tree_view` |

### Explicitly *not* recommended (for UniChat)

| Package / approach | Why |
|--------------------|-----|
| Full IDE embeds (code_studio clones) | Out of scope; control plane is the product |
| Browser WebView for whole UI | Defeats native shell |
| Client-side ACP without server | Violates isolation/apply invariants |
| `file_picker_desktop` alone | Archived; use `file_picker` |

---

## 4. Implementation phases (suggested)

### Phase A — “Feels like an app” (1–2 weeks)

1. **`file_picker`** folder select + recent projects  
2. **`desktop_drop`** set project  
3. **`window_manager`** min size + remember geometry  
4. **`flutter_secure_storage`** for API token  
5. **`flutter_markdown_plus` + highlight** for agent messages  

### Phase B — “Better than web for review” (2–3 weeks)

1. Full **diff inspector** (API-driven, package stack above)  
2. Selective apply checkboxes + open-in-OS  
3. OS notifications on `awaiting_approval` / failed  
4. Permission dialog polish + hotkeys  

### Phase C — “Power user” (ongoing)

1. Tickets kanban  
2. Tray + global hotkey  
3. Multi-window diff  
4. Deep links  
5. Auto-update + better Node bundling  

---

## 5. Architecture rules (don’t break)

1. **Server owns truth** — patch bundles, gates, apply journal stay Node.  
2. **Desktop is a client** — packages improve presentation and OS integration only.  
3. **Absolute paths** — folder picker must yield real filesystem paths for isolation.  
4. **Empty selection ≠ apply all** — keep selective-apply invariant in UI.  
5. **Theme** — new widgets use `context.uni` (light/dark).  

```
┌─────────────────────────────────────────┐
│ Flutter (native UX packages)            │
│  picker · diff UI · markdown · tray     │
├─────────────────────────────────────────┤
│ Domain / Data (unchanged ports)         │
│  RunRepository.getDiff / apply / …      │
├─────────────────────────────────────────┤
│ Node UniChat serve (embedded process)   │
│  isolation · ACP · gates · journal      │
└─────────────────────────────────────────┘
```

---

## 6. Quick wins checklist

- [x] Replace every “type path” with **Browse…** (`file_picker`)  
- [x] Recent projects dropdown (last 10)  
- [x] Drag folder onto empty state / project card  
- [x] Markdown agent bubbles  
- [x] Diff pane: file list + line diff + selective apply  
- [x] Notify when Ready to apply / failed / permission  
- [x] Secure token storage  
- [x] Window size persistence  
- [x] Open file in OS from diff  
- [x] Permissions modal + poll  
- [x] Tray menu Show / Quit  
- [x] Hotkey Cmd/Ctrl+Shift+D open diff  
- [x] Git status bar (branch / dirty / checkout)  
- [x] Tickets board page  
- [x] Evidence report dialog  
- [ ] Multi-window detached diff (deferred)  
- [ ] Auto-update binary (deferred — needs distribution)  
- [ ] Deep link protocol handler (deferred)  

---

## 7. Success metrics

| Metric | Target |
|--------|--------|
| Time to open a project | &lt; 3 s (dialog, not typing) |
| Review multi-file patch | Scrollable, syntax-colored, no freezes at 50+ files (virtualize) |
| Apply without browser | 100% of happy path in desktop |
| Unfocused run complete | Notification appears |

---

## 8. Next implementation order (if we build now)

1. `file_picker` + recents + drop  
2. Markdown messages  
3. Diff viewer MVP (`diff` + `flutter_highlight` + split)  
4. `window_manager` + secure storage  
5. Notifications  

This document is the backlog; Phase A can ship without touching the Node orchestrator.
