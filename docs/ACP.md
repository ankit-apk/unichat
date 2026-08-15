# ACP integration notes

Agent Client Protocol (ACP) is the wire protocol between UniChat (client) and coding agents. Spec: https://agentclientprotocol.com/

UniChat pins **ACP v1** for MVP. v2 is draft — do not depend on it yet.

---

## 1. Architecture

```
UniChat (ACP Client)
  ├── spawn + supervise agent processes
  ├── initialize / authenticate / session/*
  ├── handle agent→client: fs/*, terminal/*, request_permission
  └── stream session/update into reducers + telemetry

Agent processes (stdio JSON-RPC)
  ├── grok [--no-auto-update] agent stdio
  ├── <pinned> codex-acp  →  Codex CLI / App Server
  └── other configured ACP agents
```

Multiple concurrent ACP sessions are allowed by the protocol; UniChat assigns **seats** (proposer vs reviewer) and **different isolation policies** at launch. Agent profiles are not permanently tied to one seat.

---

## 2. Core lifecycle

1. Spawn subprocess (stdio)  
2. **`initialize`** — negotiate `protocolVersion`, exchange capabilities  
3. **`authenticate`** — **only if** required by advertised methods + current state  
4. **`session/new`** — `cwd`, `mcpServers`, optional `additionalDirectories`  
5. **`session/set_config_option`** — apply selected model/reasoning only when `session/new` / load advertises matching config options
6. **`session/prompt`** — content blocks (text, resources, images per caps)
7. Stream **`session/update`** until prompt result `stopReason`
8. Optional: `session/cancel`, `session/close`, `session/load`, `session/resume`

### Capability gating (mandatory)

Do **not** call optional methods unless advertised. Gate at least:

- `loadSession` / `session/load`  
- `sessionCapabilities.resume` / `session/resume`  
- `sessionCapabilities.close` / `session/close`  
- `sessionCapabilities.additionalDirectories`  
- Session config options returned by new/load before `session/set_config_option`
- Prompt content types  
- MCP HTTP/SSE transports  
- Session config options  

Persist negotiated **protocol version** and agent **implementation metadata** on the connection/run.

Unsupported version → **hard fail** with clear error.

---

## 3. Methods UniChat cares about

### Client → Agent

| Method | Use |
|--------|-----|
| `initialize` | Version + caps |
| `authenticate` | Conditional |
| `session/new` | New compatible seat/model/access binding on isolation cwd |
| `session/set_config_option` | Apply an advertised model/reasoning/config selection before the first prompt |
| `session/prompt` | User/orchestrator turns |
| `session/cancel` | User cancel / timeout |
| `session/load` | Replay history (rebuild agent projection) |
| `session/resume` | Reconnect without replay |
| `session/close` | Free resources when supported |

### Agent → Client (UniChat must implement or safely stub)

| Method | UniChat behavior |
|--------|------------------|
| `fs/read_text_file` | Allow if path canonicalized inside allowed roots for that role |
| `fs/write_text_file` | RW proposer: isolation roots only. RO proposer/reviewer: **always deny** |
| `terminal/*` | Policy + sandbox; prefer isolation cwd |
| `session/request_permission` | UI or policy engine |

### Notifications

| Notification | Use |
|--------------|-----|
| `session/update` | Stream: message chunks, thoughts, tool_call, tool_call_update, plan, usage, … |
| `session/cancel` (client→agent) | Abort turn |

### Session update reduction

| Update | Reduction |
|--------|-----------|
| `agent_message_chunk` + `messageId` | Append to message entity with that id (message ≠ single chunk) |
| chunks without id | Buffer in turn order into entities carefully |
| `tool_call` / `tool_call_update` | Merge by `toolCallId` |
| `plan`, usage, etc. | Attach to turn |

**Never** store “last chunk only” under `messageId`.

### Sticky binding identity

UniChat keys a reusable ACP binding by conversation, internal seat, agent launch/model fingerprint, filesystem access, and isolation cwd. This deliberately creates separate sessions for:

- proposer vs reviewer, even when the same agent/model fills both;
- one model/reasoning variant vs another;
- read-only proposer chat vs read-write proposer editing.

Compatible variants may coexist so switching back does not throw away cache/session context. Apply, reset, folder/baseline/cwd change, or a missing isolation ends the epoch. After a server restart, UniChat attempts capability-gated `session/load` and atomically replaces only the agent transcript projection after a complete replay.

Grok/Codex selections are also encoded in their pinned launch arguments. For other ACP agents, UniChat maps the semantic model/reasoning choice to the actual advertised config id and uses `session/set_config_option`; an explicit selection fails clearly if that option is no longer advertised rather than silently running the agent's default model.

---

## 4. Grok Build

| Item | Detail |
|------|--------|
| Binary | `grok` (local: `~/.grok/bin/grok`) |
| ACP command | `grok agent stdio` |
| Automated | Add `--no-auto-update`; consider config `auto_update = false` |
| Auth | Cached login and/or `XAI_API_KEY` / advertised methods (`xai.api_key`, `cached_token`, …) |
| Also available | Headless `grok -p` / streaming-json — useful for scripts, **not** a substitute for full ACP product path |
| Docs | https://docs.x.ai/build/overview , headless/ACP scripting docs |

Example mental model (from xAI docs): initialize → authenticate → session/new → session/prompt; text arrives as `agent_message_chunk` updates.

---

## 5. Codex via codex-acp

| Item | Detail |
|------|--------|
| Adapter | `@agentclientprotocol/codex-acp` (**ACP project** adapter; not “OpenAI-official” branding) |
| Repo | https://github.com/agentclientprotocol/codex-acp |
| Launch | **Pinned** install in UniChat app — **not** production `npx -y` |
| Behavior | Starts Codex App Server; translates ACP ↔ Codex events |
| Auth | ChatGPT login, `CODEX_API_KEY` / `OPENAI_API_KEY`, gateway options per adapter docs |
| Modes | Adapter documents modes such as `read-only`, `agent`, `agent-full-access` — UniChat still enforces **OS/FS RO** for reviewer |
| Features | Tools, permissions, plans, terminals, MCP, slash commands, etc. |

Env notes (adapter): `CODEX_PATH`, `CODEX_CONFIG`, `INITIAL_AGENT_MODE`, `NO_BROWSER`, …

---

## 6. Workspace roots in ACP

`session/new` / load / resume:

```json
{
  "cwd": "/absolute/isolation/or/primary",
  "additionalDirectories": ["/abs/extra"],
  "mcpServers": []
}
```

- `cwd` = primary working directory  
- `additionalDirectories` = extra roots when capability advertised  
- **Not a security boundary** — still canonicalize + sandbox  

UniChat maps UI “imported folders” → roots **inside isolation** (or RO mounts of extra roots), with explicit access levels.

---

## 7. Prompt content for orchestration

Orchestrator turns may include:

- Text instructions (role contract, hashes, round number)  
- Resource blocks for key files when useful  
- Patch summary (paths, ops, baseline_id, result_tree_id)  

There is **no** standard ACP “system message” type for roles — prefixes are application prompting.

---

## 8. SDK

Preferred client implementation:

- TypeScript: `@agentclientprotocol/sdk` (`client()` API)  
- Also: Rust/Python/etc. per ACP site  

Pin SDK version in lockfile. Record agent CLI versions in COMPAT matrix.

---

## 9. Process supervision (client responsibility)

- Crash detection  
- Request timeouts + `session/cancel`  
- Stderr capture with size limits  
- Output size limits  
- Orphan cleanup on exit  
- No background self-update mid-run (Grok `--no-auto-update`)  

---

## 10. Other agents

Any agent that speaks ACP can be registered:

- command, args, env (secret refs), role, pinned version  
- Capability matrix probed at connect time  

Examples in ecosystem: Gemini CLI, Claude via adapter, Goose, OpenCode, etc. (see agentclientprotocol.com agents list). Product support order is Grok + Codex first.

---

## 11. References

- Introduction: https://agentclientprotocol.com/get-started/introduction  
- Architecture: https://agentclientprotocol.com/get-started/architecture  
- Session setup: https://agentclientprotocol.com/protocol/v1/session-setup  
- Prompt turn: https://agentclientprotocol.com/protocol/v1/prompt-turn  
- Initialization / capabilities: https://agentclientprotocol.com/protocol/v1/initialization  
- Additional directories RFD/docs: additional workspace roots stabilized  
- v2 draft announcement: do not implement as default  
- Grok: https://docs.x.ai/build/overview  
- codex-acp: https://github.com/agentclientprotocol/codex-acp  
