# MEMORY — UniChat working context

Last updated: **2026-08-04** (chat-first UI redesign implemented)

This file is for humans and agents to recover context without re-deriving the design from chat.

---

## Project snapshot

| Field | Value |
|-------|--------|
| Path | `/Users/ankitapk/Documents/unichat` |
| Purpose | Global multi-agent chat (Grok + Codex + ACP extensibility) |
| Design status | **Closed / implementation-ready** |
| Code status | **Implemented** under `src/` — TypeScript CLI + API + UI |
| Scaffolding | Phases 0–9 core landed; live agent smoke depends on auth |

---

## Local environment (last checked 2026-08-04)

| Tool | Version / path |
|------|----------------|
| Grok Build | `0.2.118` (`1e1687c1cf6a`) at `~/.grok/bin/grok` |
| Codex CLI | `0.145.0` at `~/.local/bin/codex` |
| Node | `v25.9.0` |
| npm | `11.12.1` |
| npx | `/opt/homebrew/bin/npx` |
| codex-acp package | **Not** installed globally; must **pin** in app (no production `npx -y`) |
| Git in unichat | **No** `.git` yet |

Grok ACP: `grok agent stdio` (add `--no-auto-update` for automated runs).  
Codex ACP: `@agentclientprotocol/codex-acp` (ACP project adapter; pin version).

---

## Design chronology (what we agreed)

### Round 1 — Initial architecture

- UniChat as **ACP client + orchestrator**
- Grok native ACP; Codex via adapter
- Conversation history, folder import, agent registry
- Early loop sketch: User → Grok → Codex review → back-and-forth → Grok final

### Round 2 — User verdict (major corrections)

Rejected “review the plan then apply later.” Required:

1. Review **actual edits** in isolation; tests; Codex on real diff; required final verify  
2. Isolated worktree/snapshot per run  
3. ACP roots are not a sandbox  
4. Repo-level authoritative diff  
5. Pin ACP v1 + capability gates  
6. Persistence with event identity / idempotency  
7. Deterministic consensus gates  

MVP order: harness → matrix → supervision → isolation → single-agent → Codex review → loop → UI → custom agents last.

### Round 3 — Baseline / patch / apply / replay

1. Dirty Git: `include_local` vs `from_head`; worktree-at-HEAD alone drops dirt  
2. Complete patch capture (untracked, binary, mode, symlink, rename, ignore policy)  
3. Apply concurrency: compare destination to baseline; three-way or conflict; lock; rollback  
4. Replay: optional message IDs; rebuild projection when IDs absent  

Also: sandboxed tests; post-review dirt fails hash gate; Codex RO at OS level; per-root access; durable run state machine.

### Round 4 — Four precise corrections (final)

1. **No hardlink** of writable project files; no copy of live `.git`  
2. Patch entries **self-contained before/after**  
3. Apply is **journaled and recoverable**, not atomic; no recursive dir delete  
4. **`messageId` is message not chunk**; full load buffer → reduce → atomic replace; mid-load keeps prior  

Plus apply-time path checks: parent symlinks, case/Unicode, rename both paths.

### Round 5 — Agentic development plan

Phased plan Phase 0–10 documented in `AGENTIC_PLAN.md`. User asked to **document everything + memory** before scaffolding.

### Round 6 — Full build

User: “Orchestrate it and build it entirely.” Implementation added:

- ACP client + process supervision + registry (pinned codex-acp)
- Isolation (CoW/copy, no hardlinks, no live `.git` copy)
- Patch bundle before/after + journaled apply
- Align orchestrator (Grok → test → Codex RO → gates → apply)
- SQLite store + timeline
- CLI + Express web UI
- Unit tests for policy/isolation/patch/apply/gates/paths

### Round 7 — Reliability closure + chat-first UX

- Auto / Ask / Change intent routing, structured task context, permission prompts, cancellation, selective apply, recovery, sandbox hardening, and expanded contract tests landed.
- UI redesigned around the conversation: repository switcher in app chrome, searchable history without internal IDs, compact Auto override, state-aware run summary, contextual actions, and an on-demand review drawer.
- Pipeline events remain available under Details but no longer appear as permanent chat messages.
- Empty selection in selective apply is rejected instead of being interpreted as “apply all.”
- UI contract locked in `DESIGN.md` §11.7 and decision D031.

---

## Open items (not blocking design)

- Init Git repository when scaffolding starts  
- Choose app stack (TS + `@agentclientprotocol/sdk` strongly implied; UI later Electron/Tauri/web)  
- Exact sandbox technology on macOS (Seatbelt / container / other) — implement in isolation/harness phases  
- Auto three-way merge vs conflict-only for MVP (design allows conflict-stop first)  
- Default test command discovery (user-configured for MVP)  

---

## Explicit non-goals (until late phases)

- ACP v2  
- Parallel multi-writer on one isolation  
- Production launch via `npx -y`  
- Soft “trust workspace” = full machine access  
- Building UI before harness + isolation + apply  

---

## How to update this file

After any design decision or env change:

1. Bump **Last updated**  
2. Add a short chronology bullet  
3. Refresh versions if tools change  
4. Keep invariants in `AGENTS.md` / `DESIGN.md` as source of truth; this file is the **narrative memory**
