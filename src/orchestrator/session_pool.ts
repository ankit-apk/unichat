/**
 * Sticky ACP sessions per conversation/role/agent for multi-turn continuity.
 * Reuses live clients; resets on /reset or conversation epoch change.
 */
import type { AgentConfig } from "../types.js";
import { createHash } from "node:crypto";
import { AcpClient } from "../acp/client.js";
import type { UniChatStore } from "../store/db.js";
import { permissionBroker } from "../permissions/queue.js";
import { reduceReplayToEntities } from "../acp/client.js";

export type SessionRole = "editor" | "reviewer";

export interface LiveSession {
  key: string;
  conversationId: string;
  role: SessionRole;
  agentId: string;
  configKey: string;
  access: "read-only" | "read-write";
  cwd: string;
  client: AcpClient;
  sessionId: string;
  createdAt: string;
  lastUsedAt: string;
  /** Current run for raw-event attribution (updated on reuse). */
  runId: string;
}

function makeKey(
  conversationId: string,
  role: SessionRole,
  configKey: string,
  access: "read-only" | "read-write",
): string {
  return `${conversationId}::${role}::${access}::${configKey}`;
}

/** Hash launch identity without persisting command env values or secrets. */
export function agentConfigKey(agent: AgentConfig): string {
  const env = Object.fromEntries(
    Object.entries(agent.env ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  );
  const payload = JSON.stringify({
    id: agent.id,
    command: agent.command,
    args: agent.args,
    env,
    sessionConfig: Object.fromEntries(
      Object.entries(agent.sessionConfig ?? {}).sort(([a], [b]) =>
        a.localeCompare(b),
      ),
    ),
    requiredSessionConfig: [...(agent.requiredSessionConfig ?? [])].sort(),
  });
  return createHash("sha256").update(payload).digest("hex");
}

/**
 * Process-local sticky ACP sessions for cost/cache.
 * Invalidated by /reset, apply, cwd change, or process death.
 * Supports session/load replay when the agent advertises loadSession.
 */
export class SessionPool {
  private live = new Map<string, LiveSession>();

  constructor(private store: UniChatStore) {}

  listForConversation(conversationId: string): LiveSession[] {
    return [...this.live.values()].filter(
      (s) => s.conversationId === conversationId,
    );
  }

  async getOrCreate(opts: {
    conversationId: string;
    role: SessionRole;
    agent: AgentConfig;
    cwd: string;
    autoApprovePermissions: boolean;
    runId: string;
    onRawEvent?: (payload: unknown) => void;
    forceNew?: boolean;
    dataRoot?: string;
    /**
     * OS sandbox profile. Read-only proposer and reviewer seats use the
     * reviewer profile; mutating proposer seats use editor.
     */
    sandboxMode?: "editor" | "reviewer" | "tests";
    /** Prefer replaying a prior ACP session id via session/load */
    preferSessionId?: string;
    /** Filesystem posture is part of session identity; never reuse across it. */
    workspaceAccess?: "read-only" | "read-write";
  }): Promise<{
    client: AcpClient;
    sessionId: string;
    reused: boolean;
    replayed: boolean;
  }> {
    const access =
      opts.workspaceAccess ??
      (opts.role === "reviewer" ? "read-only" : "read-write");
    const configKey = agentConfigKey(opts.agent);
    const key = makeKey(opts.conversationId, opts.role, configKey, access);
    const existing = this.live.get(key);

    if (
      !opts.forceNew &&
      existing &&
      existing.cwd === opts.cwd &&
      existing.agentId === opts.agent.id
    ) {
      existing.lastUsedAt = new Date().toISOString();
      existing.runId = opts.runId;
      if (opts.autoApprovePermissions) {
        existing.client.setAutoApprovePermissions(true);
      }
      this.store.upsertSessionBinding({
        conversationId: opts.conversationId,
        role: opts.role,
        agentId: opts.agent.id,
        configKey,
        access,
        acpSessionId: existing.sessionId,
        cwd: opts.cwd,
        status: "live",
      });
      return {
        client: existing.client,
        sessionId: existing.sessionId,
        reused: true,
        replayed: false,
      };
    }

    if (existing) {
      await this.dropKey(key, "cwd_or_agent_changed");
    }

    const liveRef: { runId: string } = { runId: opts.runId };
    const client = new AcpClient({
      agent: opts.agent,
      cwd: opts.cwd,
      roots: [
        {
          path: opts.cwd,
          access,
        },
      ],
      isolationPath: opts.cwd,
      sandboxMode:
        opts.sandboxMode ??
        (opts.role === "reviewer" ? "reviewer" : "editor"),
      dataRoot: opts.dataRoot,
      autoApprovePermissions: opts.autoApprovePermissions,
      runId: opts.runId,
      conversationId: opts.conversationId,
      onPermissionRequest: opts.autoApprovePermissions
        ? undefined
        : async (req) => {
            const outcome = await permissionBroker.requestWithReason({
              runId: liveRef.runId,
              conversationId: opts.conversationId,
              agentId: opts.agent.id,
              title: req.title,
              detail: req.detail,
              options: req.options,
            });
            if (outcome.reason === "timeout") {
              // Surface a typed error so the orchestrator can pause & resume
              // the same stage without discarding isolation work.
              throw new Error(
                `PERMISSION_TIMEOUT: User did not respond to permission "${req.title}" in time. Isolation is preserved — retry the same stage to continue.`,
              );
            }
            return outcome.optionId;
          },
      onRawEvent: (payload) => {
        opts.onRawEvent?.(payload);
        this.store.appendRawEvent({
          runId: liveRef.runId,
          agentId: opts.agent.id,
          payload,
        });
      },
    });

    let sessionId: string;
    let replayed = false;
    try {
      await client.initialize();
      await client.authenticateIfNeeded();

      // Try session/load from binding or explicit preferSessionId
      const binding = this.store
        .listSessionBindings(opts.conversationId)
        .find(
          (b) =>
            b.role === opts.role &&
            b.agentId === opts.agent.id &&
            b.configKey === configKey &&
            b.access === access &&
            b.status === "live" &&
            b.cwd === opts.cwd,
        );
      const loadId = opts.preferSessionId || binding?.acpSessionId;

      if (loadId && !opts.forceNew) {
        try {
          const updates = await client.loadSession(loadId);
          sessionId = loadId;
          replayed = true;
          // Atomic transcript replacement from replay
          const projection = reduceReplayToEntities(updates);
          this.store.replaceAgentTranscript(
            opts.agent.id,
            sessionId,
            projection,
          );
        } catch {
          // Fall through to a fresh session with the same exact config/access.
          sessionId = await client.newSession();
        }
      } else {
        sessionId = await client.newSession();
      }
    } catch (error) {
      await client.close().catch(() => {});
      throw error;
    }

    const now = new Date().toISOString();
    const sess: LiveSession = {
      key,
      conversationId: opts.conversationId,
      role: opts.role,
      agentId: opts.agent.id,
      configKey,
      access,
      cwd: opts.cwd,
      client,
      sessionId,
      createdAt: now,
      lastUsedAt: now,
      runId: opts.runId,
    };
    Object.defineProperty(sess, "runId", {
      get: () => liveRef.runId,
      set: (v: string) => {
        liveRef.runId = v;
      },
      enumerable: true,
      configurable: true,
    });
    this.live.set(key, sess);
    this.store.upsertSessionBinding({
      conversationId: opts.conversationId,
      role: opts.role,
      agentId: opts.agent.id,
      configKey,
      access,
      acpSessionId: sessionId,
      cwd: opts.cwd,
      status: "live",
      meta: replayed ? { replayed: true } : undefined,
    });
    return { client, sessionId, reused: false, replayed };
  }

  async resetConversation(
    conversationId: string,
    roles?: SessionRole[],
  ): Promise<{ closed: string[] }> {
    const closed: string[] = [];
    for (const [key, sess] of [...this.live.entries()]) {
      if (sess.conversationId !== conversationId) continue;
      if (roles && !roles.includes(sess.role)) continue;
      await this.dropKey(key, "user_reset");
      closed.push(`${sess.role}:${sess.agentId}`);
    }
    this.store.clearSessionBindings(conversationId, roles);
    this.store.clearConversationEpoch(conversationId);
    return { closed };
  }

  async invalidateCwd(conversationId: string, cwd: string): Promise<void> {
    for (const [key, sess] of [...this.live.entries()]) {
      if (sess.conversationId === conversationId && sess.cwd === cwd) {
        await this.dropKey(key, "cwd_invalidated");
      }
    }
  }

  private async dropKey(key: string, reason: string): Promise<void> {
    const sess = this.live.get(key);
    if (!sess) return;
    this.live.delete(key);
    try {
      await sess.client.close();
    } catch {
      /* */
    }
    this.store.upsertSessionBinding({
      conversationId: sess.conversationId,
      role: sess.role,
      agentId: sess.agentId,
      configKey: sess.configKey,
      access: sess.access,
      acpSessionId: sess.sessionId,
      cwd: sess.cwd,
      status: "closed",
      meta: { reason },
    });
  }
}

/** Singleton pool per server process */
let pool: SessionPool | null = null;

export function getSessionPool(store: UniChatStore): SessionPool {
  if (!pool) pool = new SessionPool(store);
  return pool;
}

/** Test helper */
export function _resetSessionPoolForTests(): void {
  pool = null;
}
