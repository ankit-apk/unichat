# UniChat wishlist

Captured product ideas — not scheduled. When picking one up, turn it into a short decision/spec before coding.

---

## 1. Select mode (speed vs full pipeline)

**Fast mode**

- Use **only the primary agent**
- **No** reviewer handoff / iteration loop
- Direct reply to the user (still honor isolation/safety for any file edits, or soft-block apply until optional review)

**Full mode** (current default)

- Primary ↔ reviewer handoff, gates, stage retry, sticky sessions

**UX**

- Clear mode selector (composer or Settings → Pipeline)
- Persist per conversation (and optional global default)

---

## 2. Show active CLI, model, and thinking level

Surface in the chat chrome (header or project bar), always visible:

- Which **CLI / agent** is editor (and reviewer, if any)
- Selected **model**
- **Thinking / reasoning** level (when the agent supports it)

Update live if settings change mid-conversation; reflect sticky-session epoch after `/reset`.

---

## 3. Git diff viewer (modern UX + explain)

- Modern, readable **diff view** for the current run’s patch / isolation vs baseline (and vs live tree when useful)
- Strong UX: file list, hunk navigation, syntax highlighting, collapse/expand
- **Tap to explain**: select a hunk/file and ask the primary (or reviewer) to explain *that* change in chat context
- Prefer product-grade patterns (e.g. GitHub / Linear-style diff), not raw unified-diff dumps only

---

## 4. Plan mode (explicit read-only)

- Explicit **Plan mode** command/mode
- Subagents / configured agents instructed **read-only** — no file writes, no apply
- Output: structured plan only (goals, risks, steps, open questions)
- Enforce RO at UniChat FS policy (same spirit as reviewer), not only soft prompt text

---

## 5. Plan → implementation with ticket board (no black box)

Flow:

1. **Plan mode** produces an agreed plan  
2. User accepts → **Implementation mode**  
3. Plan is broken into **tickets** that **all configured agents** can align on (or at least editor + reviewer roles)  
4. UI shows **current ticket** vs **all tickets** (progress, status, agent ownership)  
5. User always sees *what is being worked on* during long runs — not a blank “waiting…” state  

**UI goals**

- Ticket list / board with status (`queued` | `in_progress` | `review` | `done` | `blocked`)
- Active ticket highlight + short activity line
- Optional: link ticket → diff / timeline events

---

## Notes

- Related existing work: sticky sessions, `/reset`, stage retry, agent handoff — see [PIPELINE_STRATEGY.md](./PIPELINE_STRATEGY.md), [DECISIONS.md](./DECISIONS.md) D028–D030.
- Fast mode and Plan mode should compose with Settings agent profiles (model, thinking, pipeline slots).

**Saved:** 2026-08-04  
**Repo:** unichat (`docs/WISHLIST.md`)

---

## Implementation status (2026-08-04)

| # | Feature | Status |
|---|---------|--------|
| 1 | Mode select (full / fast / plan / implement) | **Done** — composer + settings default; orchestrator paths |
| 2 | Show CLI / model / thinking | **Done** — `agent-context` chips + `/api/agent-context` |
| 3 | Diff viewer + tap-to-explain | **Partial** — Diff panel exists; UX still weak (see #6) |
| 4 | Plan mode (RO) | **Done** — RO FS role, plan JSON parse, tickets stored |
| 5 | Plan → implement ticket board | **Partial** — Tickets board exists; layout squeezed (see #7) |
| 6 | Full-screen diff viewer | **Wishlist** |
| 7 | Tickets page UI redesign | **Wishlist** |
| 8 | Detailed live progress view | **Wishlist** |
| 9 | Requirement clarity (ask back, no silent assumptions) | **Wishlist** |
| 10 | Optional second-agent plan review | **Wishlist** |
| 11 | Tickets: git-tree / dependency “what yields what” view | **Wishlist** |
| 12 | “Do not ask permissions” option | **Wishlist** |
| 13 | Notification tones (completion / needs attention) | **Wishlist** |
| 14 | Git branch: show, create, switch, sync | **Wishlist** |

---

## 6. Full-screen diff viewer (UX overhaul)

**Problem:** Current side Diff panel looks poor and is hard to use for multi-file patches.

**Want**

- **Full-screen** (or near full-viewport) diff experience — modal or dedicated view, not a squeezed sidebar
- Modern product UX: file tree, hunk nav, syntax highlighting, collapse/expand, sticky headers
- Clear ops (add / modify / delete / rename), path search/filter
- Keep selective apply checkboxes + Apply selected / Apply all
- Keep **Explain this file** without leaving the viewer
- Keyboard-friendly (j/k files, esc close)

**Out of scope for v1:** merge editor, three-way conflict resolution

---

## 7. Tickets page — stop the squeezed UI

**Problem:** Tickets board feels cramped and unreadable; Kanban / list doesn’t look great.

**Want**

- Spacious layout: readable cards, clear status columns (or list with filters)
- Comfortable typography and spacing; no overflow/clipping of titles or acceptance text
- Active ticket emphasis + progress (queued → in progress → review → done)
- Easy **Start implementation** / implement-next without hunting tiny buttons
- Works on laptop widths without feeling like a squeezed drawer

**Goal:** tickets board should feel like a first-class product surface, not an afterthought panel.

---

## 8. Detailed “what is happening now” progress view

**Problem:** Long runs feel stuck — status is vague; process log is easy to miss or too sparse.

**Want**

- Always-visible **current stage** line: e.g. `Editing (Grok) · round 2/5` → `Running tests` → `Codex reviewing` → `Ready to apply`
- Structured steps with timestamps (not only free-form process lines)
- Clear distinction: idle / working / waiting for permission / awaiting apply / failed
- Progress for multi-round review and multi-ticket implement
- Optional expand for tool/agent detail without flooding chat
- Never leave the user unsure whether the run is alive or hung

**Related:** activity panel, Stop button, permission modal already exist — extend them into a first-class live status surface.

---

## 9. Requirement clarity — ask back, don’t assume

**Problem:** Agents (and Auto routing) often fill gaps with assumptions instead of clarifying scope with the user.

**Want**

- When intent, scope, acceptance criteria, or target files are ambiguous, **ask the user** before planning or editing
- Prefer a short, structured clarifying question set (max N questions) over a long monologue
- Surfaces: Auto mode, Plan mode, Change mode kickoff; optional “clarify first” toggle
- Persist answers into `TaskContext` so editor + reviewer share the same agreed requirements
- Do **not** invent product decisions, ticket acceptance, or file targets when the user can answer in one turn

**Success:** fewer wrong-path runs; user feels consulted, not steamrolled.

---

## 10. Plan mode — optional second-agent plan review

**Problem:** Plan mode is primary-only today; some users want a second agent to critique the plan before tickets are trusted.

**Want**

- Checkbox / toggle on Plan (composer or Plan result): **“Review plan with second agent”**
- When on: primary produces plan → reviewer (read-only) critiques structure, risks, ticket split, missing acceptance → user sees plan + review findings
- When off: current behavior (primary only, outcome `answered`)
- Optional: “accept plan” only after review, or allow accept with findings
- Does not implement code; still no patch apply in Plan

**Default:** off (fast plan); power users opt into dual-agent plan QA.

---

## 11. Tickets screen — git-tree / “what yields what” view

**Problem:** Ticket board shows status but not how work relates to the original ask or to each other.

**Want**

- A **tree / graph** view on the Tickets screen (alongside or instead of squeezed Kanban):
  - Root: user request / plan goal
  - Children: tickets (and optional sub-tickets)
  - Edges: depends-on, yields, blocked-by
- Per-ticket and **combined** views: “this ticket produces X” vs “these tickets together deliver Y”
- Link nodes to status, run, and (when ready) diff
- Readable layout: not a dense raw graph; more like a product roadmap / git history lite

**Goal:** user can answer “what will I get from what I asked?” at a glance.

---

## 12. “Do not ask permissions” option

**Problem:** Permission prompts interrupt flow; some local users want silent allow (with clear risk).

**Want**

- Explicit settings control: **Do not ask permissions** (auto-approve agent permission requests)
- Scope: pipeline default and/or per conversation
- Label risk clearly (less safe; agent tools proceed without dialog)
- Distinct from “skip second-agent review”
- When off: keep current permission modal path
- When on: same behavior as advanced auto-approve today, but first-class and discoverable

**Note:** may already partially exist as advanced auto-approve — promote to a clear, named product option.

---

## 13. Notification tones (completion & attention)

**Problem:** User looks away during long runs; easy to miss “ready to apply,” permission wait, or failure.

**Want**

- Short **audio cue** (and optional OS notification later) when:
  - Run **completed** / **answered** / **no_changes**
  - **Ready to apply** (`changes_ready`)
  - **User action required** (permission dialog, awaiting apply, max-rounds / more cycles)
  - **Failed** / cancelled / quarantined
- Respect system mute / user toggle: Settings → **Notification sounds** (on/off, optional volume)
- Distinct tones or same soft chime + visual badge is fine for v1
- No spam: one sound per terminal state transition, not per process log line

**Success:** user can leave the tab and still know when to look back.

---

## 14. Git branch awareness and branch operations

**Problem:** UniChat works against a project folder but does not surface or manage Git branch context. Users often need isolation per feature branch before Change/Plan/Implement.

**Want**

- Always show **current branch** (and dirty/clean hint) in project bar or chat chrome when the folder is a git repo
- Actions (safe, explicit, confirm where destructive):
  - **Create new branch** (from current HEAD or chosen base)
  - **Switch / checkout** another local branch
  - **Sync from another branch** — e.g. merge or rebase options from `main` / selected branch (with clear dry-run or status first)
  - Optional later: fetch remote, pull, push (behind auth/safety gates)
- Interact with isolation policy:
  - Prefer starting Change runs on a dedicated feature branch
  - After Apply, optional prompt: commit on current branch / open PR (out of scope until branch UX exists)
- Fail clearly when not a git repo or when checkout would discard uncommitted work

**UX**

- Compact branch chip + menu (not a full Git GUI)
- Never silent branch mutation; user-initiated only

**Success:** user can prepare the right branch without leaving UniChat, and always knows which branch agents are targeting.
