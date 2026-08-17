# UniChat wishlist

Captured product ideas — not scheduled. When picking one up, turn it into a short decision/spec before coding.

**Status (2026-08-17):** Items **1–15** largely shipped. **#16** (structured agent clarification + quote-back + main/side thread) is open. D037 adds conversation-level proposer/reviewer model selection, sticky model/access session variants, and explicit post-response review. See [PRODUCT_IMPROVEMENTS.md](PRODUCT_IMPROVEMENTS.md) for the prioritized next roadmap; this file remains the historical idea ledger.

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

## Implementation status (2026-08-06)

| # | Feature | Status |
|---|---------|--------|
| 1 | Mode select (full / fast / plan / implement) | **Done** — composer + settings default; orchestrator paths |
| 2 | Show CLI / model / thinking | **Done** — `agent-context` chips + `/api/agent-context` |
| 3 | Diff viewer + tap-to-explain | **Done** — full-screen modal + explain file (Ask) |
| 4 | Plan mode (RO) | **Done** — RO FS role, plan JSON parse, tickets stored |
| 5 | Plan → implement ticket board | **Done** — spacious board + Implement next |
| 6 | Full-screen diff viewer | **Done** — modal, filter, j/k, selective apply |
| 7 | Tickets page UI redesign | **Done** — roomy columns + tabs |
| 8 | Detailed live progress view | **Done** — header live-stage + step chips |
| 9 | Requirement clarity (ask back) | **Done** — Settings/composer “Clarify first” |
| 10 | Optional second-agent plan review | **Superseded / improved** — plan finishes first, then the run card offers the selected reviewer |
| 11 | Tickets: git-tree / yields view | **Done** — Roadmap tab (`depends_on` / `yields`) |
| 12 | “Do not ask permissions” option | **Done** — named Pipeline setting |
| 13 | Notification tones | **Done** — soft WebAudio cues + toggle |
| 14 | Git branch: show, create, switch, sync | **Done** — branch chip + `/api/git/*` |
| 15 | Personas + custom multi-agent workflows | **Done** — Settings Personas/Workflows + composer picker + `executeWorkflowRun` |
| 16 | Tagged clarification UI + quote-back + thread routing | **Open** — unique tags → input boxes; select reply lines; send to main or side thread |

---

## 15. Personas + workflow builder (Settings) — **Done (2026-08-06)**

**Implemented:** Settings → Personas / Workflows; composer workflow select; `src/orchestrator/personas.ts` + `workflow.ts`; settings persistence; example cast (David/Lucy/Luke/Drake) seeded on first run.

**Problem:** Pipeline slots are fixed (editor / reviewer) and agent identity is the CLI profile (Grok, Codex), not a named role with its own system prompt. Users want castable “people” (David, Lucy, Luke, Drake) and explicit multi-step handoffs beyond the stock edit→review loop.

**Want**

### Personas (new Settings section)

- **Create / edit / delete personas** in Settings (e.g. **Personas** sidebar section)
- Each persona has:
  - **Display name** (e.g. David, Lucy, Luke, Drake)
  - **Backing agent** — which connected ACP CLI/profile runs it (Grok Build, Codex, …)
  - **System prompt / persona instructions** (tone, expertise, what they must/must not do)
  - Optional: default model / thinking level overrides when the agent supports them
  - Optional: default FS role hint (`editor` RW vs `reviewer` RO) for orchestration safety
- Personas are first-class config (persist in settings / data dir), listable and reusable across conversations
- Example: *David* → Grok + proposer system prompt; *Lucy* → Codex + strict review system prompt

### Workflows (compose personas into pipelines)

- **Create a workflow** that defines an ordered (or lightly branched) multi-step process using personas
- Each step declares:
  - **Persona** (who acts)
  - **Role / job** (e.g. propose change, review concrete diff, draft plan, review plan, implement ticket, QA)
  - **Inputs** (user prompt, prior step output, isolation/patch bundle, plan tickets)
  - **Outputs** (text, plan, patch, review findings)
  - **Gates** (optional: must pass deterministic gates / human approval before next step)
- Example workflow narrative:
  1. **David** proposes / edits in isolation  
  2. **Lucy** reviews the concrete patch  
  3. **Luke** reads review findings and produces a plan / tickets  
  4. **Drake** reviews the plan  
  5. (later) implement / apply under existing UniChat isolation + journaled apply rules  
- UX: Settings → Workflows list + editor (steps as a vertical list or simple graph); pick workflow from composer (alongside Auto / Ask / Change / Plan)
- Default stock workflow remains current UniChat pipeline; custom workflows are opt-in

### Hard constraints (do not regress)

- Still **orchestrate** ACP agents — no agent rewrite  
- Isolation, concrete-state review, deterministic gates, journaled apply stay mandatory for any step that mutates files or applies  
- Persona system prompts are **prompt-layer**; security still from FS mediation + OS sandbox + apply journal  
- Workflows must capability-gate optional ACP methods and respect RO seats for review-only personas  

**Success:** user can cast a multi-agent “team” by name, write how they collaborate as a reusable workflow, and run that workflow from chat without hard-coding Grok=editor / Codex=reviewer only.

**Related:** current pipeline editor/reviewer slots, plan → implement tickets, sticky sessions, `PIPELINE_STRATEGY.md`.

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

---

**Updated:** 2026-08-06 — added #15 Personas + custom multi-agent workflows.

---

## 16. Structured clarification: tagged prompts, quote-back, main vs side thread

**Problem:** When Grok (or another ACP agent) needs clarification, it currently dumps questions into ordinary chat text. UniChat does not recognize them as a first-class ask-back, so the user has no dedicated answer fields, no way to attach selected lines from the agent’s reply, and no choice of whether answers stay on the main conversation or go to a side thread.

**Want**

- When the agent needs clarification, it emits a **unique tag** (stable, machine-readable; not free-form prose alone) that UniChat’s UI understands.
- The UI renders that tag as **input controls** — one box (or a small set of boxes) for the user to answer, not another undifferentiated chat bubble.
- From the agent’s reply, the user can **select any line or multiple lines** and send those excerpts back **with** their questions/answers (quote-back / cite the unclear bits).
- When submitting, offer **where to send**:
  - **Main thread** — answers join the primary conversation turn
  - **Side thread** — a parallel clarification thread that does not clutter the main transcript until (optionally) merged or summarized back
- Tags must be unique per clarification round so multiple outstanding asks do not collide.
- Works for Grok first; same protocol should apply to other ACP proposers later.

**Out of scope until specified:** inventing a new ACP method; changing isolation/apply; auto-answering on behalf of the user.

**Success:** user sees a clarification form instead of guessing how to reply; they can quote exact lines and choose main vs side thread.

**Related:** #9 requirement clarity (“Clarify first”) is a pre-run toggle; this is in-turn, agent-initiated, UI-protocol clarification.

**Captured:** 2026-08-17.
