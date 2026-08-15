/**
 * ACP v1 JSON-RPC client over agent stdio.
 * Gates fs/* to declared roots; capability-gates optional methods.
 * Invariant: messageId is the whole message (replay reduces then atomic-replaces).
 */
import { EventEmitter } from "node:events";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { existsSync } from "node:fs";
import { AgentProcess } from "./process.js";
import type { AcpCapabilities, AgentConfig, AgentRole } from "../types.js";
import { assertInsideRoot, PathEscapeError } from "../util/paths.js";
import { v4 as uuid } from "uuid";

export interface SessionConfigResolution {
  supported: boolean;
  request?: {
    configId: string;
    value: string | boolean;
    type?: "boolean";
  };
  error?: string;
}

/** Resolve a desired value against the ACP v1 options returned by new/load. */
export function resolveSessionConfigRequest(
  rawOptions: unknown,
  configId: string,
  value: unknown,
): SessionConfigResolution {
  const options = Array.isArray(rawOptions) ? rawOptions : [];
  const candidates = options.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === "object",
  );
  const desiredCategory =
    configId === "model"
      ? "model"
      : configId === "thought_level" || configId.includes("reason")
        ? "thought_level"
        : undefined;
  const option =
    candidates.find((item) => item.id === configId) ??
    (desiredCategory
      ? candidates.find((item) => item.category === desiredCategory)
      : undefined);
  if (!option) return { supported: false };

  const matchedId = String(option.id ?? configId);
  const type = option.type === "boolean" ? "boolean" : "select";
  if (type === "boolean") {
    if (typeof value !== "boolean") {
      return {
        supported: true,
        error: `Session option "${matchedId}" requires a boolean value`,
      };
    }
    if (option.currentValue === value) return { supported: true };
    return {
      supported: true,
      request: { configId: matchedId, value, type: "boolean" },
    };
  }
  if (typeof value !== "string") {
    return {
      supported: true,
      error: `Session option "${matchedId}" requires a string value`,
    };
  }
  if (option.currentValue === value) return { supported: true };
  return {
    supported: true,
    request: { configId: matchedId, value },
  };
}

export interface AcpClientOptions {
  agent: AgentConfig;
  /** Filesystem roots allowed for this session (absolute) */
  roots: Array<{ path: string; access: "read-only" | "read-write" }>;
  /** Primary cwd for session/new */
  cwd: string;
  requestTimeoutMs?: number;
  /** Auto-approve permissions (dev / ask=false still prompts when handler set) */
  autoApprovePermissions?: boolean;
  /**
   * Interactive permission handler. When set and autoApprove is false,
   * called for each session/request_permission. Return optionId or null to deny.
   */
  onPermissionRequest?: (req: {
    title: string;
    detail?: string;
    options: Array<{ optionId: string; name?: string; kind?: string }>;
  }) => Promise<string | null>;
  /** Collect raw events */
  onRawEvent?: (ev: unknown) => void;
  /** Sandbox */
  isolationPath?: string;
  sandboxMode?: "editor" | "reviewer" | "tests";
  dataRoot?: string;
  disableSandbox?: boolean;
  runId?: string;
  conversationId?: string;
}

export interface PromptResult {
  stopReason?: string;
  text: string;
  thoughts: string;
  toolCalls: Array<{ id: string; title?: string; status?: string; raw?: unknown }>;
  updates: unknown[];
  sessionId: string;
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Minimal ACP v1 JSON-RPC client over stdio.
 */
export class AcpClient extends EventEmitter {
  private proc: AgentProcess;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private sessionId: string | null = null;
  private caps: AcpCapabilities | null = null;
  private readonly timeoutMs: number;
  private closed = false;
  private sessionConfigOptions: unknown[] = [];

  /** Live message reduction for current turn */
  private messageBuffers = new Map<string, string>();
  private anonymousText = "";
  private thoughts = "";
  private toolCalls = new Map<string, { id: string; title?: string; status?: string; raw?: unknown }>();
  private turnUpdates: unknown[] = [];

  constructor(private opts: AcpClientOptions) {
    super();
    this.timeoutMs = opts.requestTimeoutMs ?? 600_000;
    // Prefer explicit sandboxMode from pool; do not force reviewer seatbelt
    // solely from agent.role (Ask sets role=reviewer for ACP RO only).
    const sandboxMode = opts.sandboxMode ?? "editor";
    this.proc = new AgentProcess({
      command: opts.agent.command,
      args: opts.agent.args,
      env: opts.agent.env,
      cwd: opts.agent.cwd ?? opts.cwd,
      isolationPath: opts.isolationPath ?? opts.cwd,
      sandboxMode,
      dataRoot: opts.dataRoot,
      disableSandbox: opts.disableSandbox,
    });
    this.proc.on("line", (line) => this.onLine(line));
    this.proc.on("error", (err) => this.emit("error", err));
    this.proc.on("exit", (info) => {
      this.closed = true;
      for (const [, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error(`Agent exited: ${JSON.stringify(info)}`));
      }
      this.pending.clear();
      this.emit("exit", info);
    });
  }

  getSandboxInfo() {
    return this.proc.sandboxInfo;
  }

  getSessionId(): string | null {
    return this.sessionId;
  }

  getCapabilities(): AcpCapabilities | null {
    return this.caps;
  }

  getRole(): AgentRole {
    return this.opts.agent.role;
  }

  /** Sticky sessions may start interactive, then a later RO turn should not block. */
  setAutoApprovePermissions(value: boolean): void {
    this.opts.autoApprovePermissions = value;
  }

  private onLine(line: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(line) as Record<string, unknown>;
    } catch {
      this.emit("parse_error", line);
      return;
    }
    this.opts.onRawEvent?.(msg);

    // Responses
    if (typeof msg.id === "number" && (msg.result !== undefined || msg.error)) {
      const p = this.pending.get(msg.id);
      if (p) {
        clearTimeout(p.timer);
        this.pending.delete(msg.id);
        if (msg.error) {
          p.reject(
            new Error(
              typeof msg.error === "object"
                ? JSON.stringify(msg.error)
                : String(msg.error),
            ),
          );
        } else {
          p.resolve(msg.result);
        }
      }
      return;
    }

    // Server requests (agent → client)
    if (typeof msg.method === "string" && msg.id !== undefined) {
      void this.handleServerRequest(msg);
      return;
    }

    // Notifications
    if (typeof msg.method === "string") {
      this.handleNotification(msg);
    }
  }

  private async handleServerRequest(msg: Record<string, unknown>): Promise<void> {
    const id = msg.id;
    const method = msg.method as string;
    const params = (msg.params ?? {}) as Record<string, unknown>;

    try {
      if (method === "fs/read_text_file" || method === "fs/read_text_file") {
        const result = await this.fsRead(params);
        this.proc.writeLine({ jsonrpc: "2.0", id, result });
        return;
      }
      if (method === "fs/write_text_file") {
        const result = await this.fsWrite(params);
        this.proc.writeLine({ jsonrpc: "2.0", id, result });
        return;
      }
      if (method === "session/request_permission") {
        const rawOpts = (params.options ??
          (params.permission as { options?: unknown })?.options ??
          []) as Array<{
          optionId?: string;
          id?: string;
          name?: string;
          kind?: string;
        }>;
        const options = rawOpts.map((o) => ({
          optionId: String(o.optionId ?? o.id ?? "allow"),
          name: o.name,
          kind: o.kind,
        }));
        const title = String(
          params.title ??
            (params.toolCall as { title?: string })?.title ??
            "Agent requests permission",
        );
        const detail =
          typeof params.description === "string"
            ? params.description
            : JSON.stringify(params).slice(0, 500);

        let optionId: string | undefined;
        let selected = false;

        // Only auto-approve when explicitly enabled (undefined = interactive/deny)
        if (this.opts.autoApprovePermissions === true) {
          const prefer = options.find((o) =>
            /allow|approve|yes|accept/i.test(
              String(o.optionId ?? o.name ?? o.kind ?? ""),
            ),
          );
          optionId = prefer?.optionId ?? options[0]?.optionId ?? "allow";
          selected = true;
        } else if (this.opts.onPermissionRequest) {
          try {
            const chosen = await this.opts.onPermissionRequest({
              title,
              detail,
              options: options.length
                ? options
                : [
                    { optionId: "allow", name: "Allow" },
                    { optionId: "deny", name: "Deny" },
                  ],
            });
            if (chosen) {
              optionId = chosen;
              selected = true;
            }
          } catch (permErr) {
            // Permission timed out / broker error — cancel this request but
            // rethrow so the in-flight prompt fails with a resume-friendly error.
            this.proc.writeLine({
              jsonrpc: "2.0",
              id,
              result: {
                outcome: { outcome: "cancelled", optionId: undefined },
              },
            });
            throw permErr;
          }
        }
        // else: deny (cancelled)

        this.proc.writeLine({
          jsonrpc: "2.0",
          id,
          result: {
            outcome: {
              outcome: selected ? "selected" : "cancelled",
              optionId: selected ? optionId : undefined,
            },
          },
        });
        return;
      }
      // terminal stubs — deny by default for safety in reviewer; allow create with limited support
      if (method.startsWith("terminal/")) {
        this.proc.writeLine({
          jsonrpc: "2.0",
          id,
          error: { code: -32601, message: `Terminal method ${method} not mediated; use agent-local tools` },
        });
        return;
      }

      this.proc.writeLine({
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not supported: ${method}` },
      });
    } catch (e) {
      this.proc.writeLine({
        jsonrpc: "2.0",
        id,
        error: {
          code: -32000,
          message: e instanceof Error ? e.message : String(e),
        },
      });
    }
  }

  private rwRoots(): string[] {
    return this.opts.roots
      .filter((r) => r.access === "read-write")
      .map((r) => path.resolve(r.path));
  }

  private allRoots(): string[] {
    return this.opts.roots.map((r) => path.resolve(r.path));
  }

  private async fsRead(params: Record<string, unknown>): Promise<unknown> {
    const filePath = String(params.path ?? params.uri ?? "");
    const cleaned = filePath.replace(/^file:\/\//, "");
    let abs: string;
    try {
      // find under roots
      abs = path.isAbsolute(cleaned)
        ? cleaned
        : path.resolve(this.opts.cwd, cleaned);
      let ok = false;
      for (const root of this.allRoots()) {
        try {
          assertInsideRoot(abs, root);
          ok = true;
          break;
        } catch {
          /* */
        }
      }
      if (!ok) throw new PathEscapeError(`Read denied: ${abs}`);
    } catch (e) {
      throw e;
    }
    const text = await readFile(abs, "utf8");
    return { content: text };
  }

  private async fsWrite(params: Record<string, unknown>): Promise<unknown> {
    if (this.opts.agent.role === "reviewer") {
      throw new Error("Write denied: reviewer role is read-only");
    }
    const filePath = String(params.path ?? "");
    const content = String(params.content ?? params.text ?? "");
    const cleaned = filePath.replace(/^file:\/\//, "");
    const abs = path.isAbsolute(cleaned)
      ? cleaned
      : path.resolve(this.opts.cwd, cleaned);

    let allowedRoot: string | null = null;
    for (const root of this.rwRoots()) {
      try {
        assertInsideRoot(abs, root);
        allowedRoot = root;
        break;
      } catch {
        /* */
      }
    }
    if (!allowedRoot) {
      throw new PathEscapeError(`Write denied outside RW roots: ${abs}`);
    }
    await mkdir(path.dirname(abs), { recursive: true });
    await writeFile(abs, content, "utf8");
    return {};
  }

  private handleNotification(msg: Record<string, unknown>): void {
    if (msg.method === "session/update") {
      const params = msg.params as Record<string, unknown>;
      const update = params?.update as Record<string, unknown> | undefined;
      this.turnUpdates.push(update ?? params);
      this.emit("update", update ?? params);
      if (!update) return;

      const kind = update.sessionUpdate as string | undefined;
      if (kind === "agent_message_chunk" || kind === "agent_message") {
        const content = update.content as { type?: string; text?: string } | string | undefined;
        const text =
          typeof content === "string"
            ? content
            : content && typeof content === "object"
              ? (content.text ?? "")
              : "";
        const messageId = update.messageId as string | undefined;
        if (messageId) {
          const prev = this.messageBuffers.get(messageId) ?? "";
          this.messageBuffers.set(messageId, prev + text);
        } else {
          this.anonymousText += text;
        }
      }
      if (kind === "thought_message_chunk" || kind === "agent_thought_chunk") {
        const content = update.content as { text?: string } | undefined;
        this.thoughts += content?.text ?? "";
      }
      if (kind === "tool_call") {
        const id = String(update.toolCallId ?? uuid());
        this.toolCalls.set(id, {
          id,
          title: update.title as string | undefined,
          status: update.status as string | undefined,
          raw: update,
        });
      }
      if (kind === "tool_call_update") {
        const id = String(update.toolCallId ?? "");
        const prev = this.toolCalls.get(id) ?? { id };
        this.toolCalls.set(id, {
          ...prev,
          status: (update.status as string) ?? prev.status,
          raw: update,
        });
      }
    }
  }

  /** Reject concurrent prompts on the same client (response mixing risk). */
  private promptInFlight = false;

  request(method: string, params?: unknown, timeoutMs?: number): Promise<unknown> {
    const id = this.nextId++;
    const ms = timeoutMs ?? this.timeoutMs;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        // Best-effort: cancel in-flight session work so a retry does not duplex
        if (method === "session/prompt") {
          void this.cancel();
        }
        reject(new Error(`${method} timed out after ${ms}ms`));
      }, ms);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.proc.writeLine({ jsonrpc: "2.0", id, method, params: params ?? {} });
      } catch (e) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  async initialize(): Promise<AcpCapabilities> {
    const result = (await this.request(
      "initialize",
      {
        protocolVersion: 1,
        clientCapabilities: {
          fs: { readTextFile: true, writeTextFile: true },
          terminal: false,
          session: { configOptions: { boolean: {} } },
        },
        clientInfo: {
          name: "unichat",
          version: "0.1.0",
        },
      },
      60_000,
    )) as Record<string, unknown>;

    this.caps = {
      protocolVersion: (result.protocolVersion as number) ?? 1,
      agentCapabilities: result.agentCapabilities as Record<string, unknown>,
      authMethods: result.authMethods as AcpCapabilities["authMethods"],
      implementation: result.implementation as AcpCapabilities["implementation"],
      raw: result,
    };
    return this.caps;
  }

  async authenticateIfNeeded(): Promise<void> {
    if (!this.caps) throw new Error("initialize first");
    const methods = this.caps.authMethods ?? [];
    if (!methods.length) {
      // try authenticate anyway with common methods — some agents omit list until needed
      return;
    }
    const ids = new Set(methods.map((m) => m.id));
    let methodId: string | null = null;
    if (process.env.XAI_API_KEY && ids.has("xai.api_key")) methodId = "xai.api_key";
    else if (ids.has("cached_token")) methodId = "cached_token";
    else if (process.env.OPENAI_API_KEY && ids.has("openai_api_key"))
      methodId = "openai_api_key";
    else if (process.env.CODEX_API_KEY || process.env.OPENAI_API_KEY) {
      // try api key style
      methodId =
        [...ids].find((id) => id.includes("api") || id.includes("key")) ?? null;
    } else if (ids.has("cached_token")) methodId = "cached_token";
    else methodId = methods[0]?.id ?? null;

    if (!methodId) return;

    try {
      await this.request(
        "authenticate",
        { methodId, _meta: { headless: true } },
        120_000,
      );
    } catch (e) {
      // Some agents already authenticated
      const msg = e instanceof Error ? e.message : String(e);
      if (!/already|not required|unknown method/i.test(msg)) {
        // soft fail — session/new may still work
        this.emit("auth_warning", msg);
      }
    }
  }

  async newSession(mcpServers: unknown[] = []): Promise<string> {
    const result = (await this.request("session/new", {
      cwd: this.opts.cwd,
      mcpServers,
    })) as { sessionId?: string; configOptions?: unknown[] | null };
    if (!result.sessionId) throw new Error("session/new missing sessionId");
    this.sessionId = result.sessionId;
    this.sessionConfigOptions = Array.isArray(result.configOptions)
      ? result.configOptions
      : [];
    await this.applyConfiguredSessionOptions();
    return this.sessionId;
  }

  /**
   * Capability-gated session/load. On success, buffers all updates then
   * caller replaces transcript projection atomically.
   */
  async loadSession(sessionId: string): Promise<unknown[]> {
    const caps = this.caps?.agentCapabilities as Record<string, unknown> | undefined;
    if (!caps?.loadSession) {
      throw new Error("Agent does not advertise loadSession");
    }
    this.resetTurnBuffers();
    const buffered: unknown[] = [];
    const onUp = (u: unknown) => buffered.push(u);
    this.on("update", onUp);
    let result: { configOptions?: unknown[] | null } | undefined;
    try {
      result = (await this.request("session/load", {
        sessionId,
        cwd: this.opts.cwd,
        mcpServers: [],
      })) as { configOptions?: unknown[] | null };
    } catch (e) {
      // mid-load failure: caller keeps previous projection
      throw e;
    } finally {
      this.off("update", onUp);
    }
    this.sessionId = sessionId;
    this.sessionConfigOptions = Array.isArray(result?.configOptions)
      ? result.configOptions
      : [];
    await this.applyConfiguredSessionOptions();
    return buffered;
  }

  private async applyConfiguredSessionOptions(): Promise<void> {
    if (!this.sessionId) return;
    const priority = (id: string) => {
      const options = this.sessionConfigOptions.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === "object",
      );
      const option =
        options.find((item) => item.id === id) ??
        (id === "model"
          ? options.find((item) => item.category === "model")
          : undefined);
      if (id === "model" || option?.category === "model") return 0;
      if (
        id === "thought_level" ||
        id.includes("reason") ||
        option?.category === "thought_level"
      ) {
        return 1;
      }
      return 2;
    };
    const desired = Object.entries(this.opts.agent.sessionConfig ?? {}).sort(
      ([a], [b]) => priority(a) - priority(b),
    );
    const required = new Set(this.opts.agent.requiredSessionConfig ?? []);
    for (const [configId, value] of desired) {
      if (value === null || Array.isArray(value) || typeof value === "number") {
        if (required.has(configId)) {
          throw new Error(
            `Selected session option "${configId}" has an unsupported ACP v1 value`,
          );
        }
        continue;
      }
      const resolved = resolveSessionConfigRequest(
        this.sessionConfigOptions,
        configId,
        value,
      );
      if (!resolved.supported) {
        if (required.has(configId)) {
          throw new Error(
            `Agent did not advertise selected session option "${configId}"`,
          );
        }
        continue;
      }
      required.delete(configId);
      if (resolved.error) throw new Error(resolved.error);
      if (!resolved.request) continue;
      const response = (await this.request("session/set_config_option", {
        sessionId: this.sessionId,
        ...resolved.request,
      })) as { configOptions?: unknown[] };
      if (Array.isArray(response.configOptions)) {
        this.sessionConfigOptions = response.configOptions;
      }
    }
    if (required.size) {
      throw new Error(
        `Agent did not advertise selected session option(s): ${[...required].join(", ")}`,
      );
    }
  }

  async prompt(text: string, timeoutMs?: number): Promise<PromptResult> {
    if (!this.sessionId) throw new Error("No session");
    if (this.promptInFlight) {
      throw new Error(
        "Concurrent session/prompt on the same ACP client is not allowed",
      );
    }
    this.promptInFlight = true;
    this.resetTurnBuffers();
    try {
      const result = (await this.request(
        "session/prompt",
        {
          sessionId: this.sessionId,
          prompt: [{ type: "text", text }],
        },
        timeoutMs,
      )) as { stopReason?: string };

      const textOut =
        [...this.messageBuffers.values()].join("") + this.anonymousText;

      return {
        stopReason: result.stopReason,
        text: textOut,
        thoughts: this.thoughts,
        toolCalls: [...this.toolCalls.values()],
        updates: this.turnUpdates,
        sessionId: this.sessionId,
      };
    } finally {
      this.promptInFlight = false;
    }
  }

  async cancel(): Promise<void> {
    if (!this.sessionId) return;
    try {
      this.proc.writeLine({
        jsonrpc: "2.0",
        method: "session/cancel",
        params: { sessionId: this.sessionId },
      });
    } catch {
      /* */
    }
  }

  private resetTurnBuffers(): void {
    this.messageBuffers.clear();
    this.anonymousText = "";
    this.thoughts = "";
    this.toolCalls.clear();
    this.turnUpdates = [];
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    const caps = this.caps?.agentCapabilities as
      | { sessionCapabilities?: { close?: unknown } }
      | undefined;
    if (this.sessionId && caps?.sessionCapabilities?.close) {
      try {
        await this.request("session/close", { sessionId: this.sessionId }, 10_000);
      } catch {
        /* */
      }
    }
    await this.proc.kill();
  }

  getStderr(): string {
    return this.proc.getStderr();
  }
}

export function reduceReplayToEntities(updates: unknown[]): {
  messages: Array<{ messageId?: string; text: string }>;
  toolCalls: Array<{ id: string; title?: string; status?: string }>;
} {
  const messages = new Map<string, string>();
  let anon = "";
  const tools = new Map<string, { id: string; title?: string; status?: string }>();

  for (const u of updates) {
    const update = u as Record<string, unknown>;
    const kind = update.sessionUpdate as string | undefined;
    if (kind === "agent_message_chunk" || kind === "user_message_chunk") {
      const content = update.content as { text?: string } | undefined;
      const text = content?.text ?? "";
      const id = update.messageId as string | undefined;
      if (id) messages.set(id, (messages.get(id) ?? "") + text);
      else anon += text;
    }
    if (kind === "tool_call") {
      const id = String(update.toolCallId ?? uuid());
      tools.set(id, {
        id,
        title: update.title as string | undefined,
        status: update.status as string | undefined,
      });
    }
    if (kind === "tool_call_update") {
      const id = String(update.toolCallId ?? "");
      const prev = tools.get(id) ?? { id };
      tools.set(id, {
        ...prev,
        status: (update.status as string) ?? prev.status,
      });
    }
  }
  const msgList: Array<{ messageId?: string; text: string }> = [
    ...messages.entries(),
  ].map(([messageId, text]) => ({
    messageId,
    text,
  }));
  if (anon) msgList.push({ text: anon });
  return { messages: msgList, toolCalls: [...tools.values()] };
}
