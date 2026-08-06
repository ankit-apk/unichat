/**
 * Interactive permission broker for ACP session/request_permission.
 * When auto-approve is off, requests wait for UI/API resolution.
 *
 * Resilience:
 * - Soft timeout re-notifies the UI and keeps waiting (does not deny the agent).
 * - Hard timeout only after a long max wait, or explicit cancel/deny.
 * - Late user resolve still works as long as status is pending.
 */
import { v4 as uuid } from "uuid";
import { EventEmitter } from "node:events";

export interface PermissionOption {
  optionId: string;
  name?: string;
  kind?: string;
}

export interface PermissionRequest {
  id: string;
  runId?: string;
  conversationId?: string;
  agentId?: string;
  sessionId?: string;
  title: string;
  detail?: string;
  options: PermissionOption[];
  createdAt: string;
  status: "pending" | "resolved" | "expired";
  selectedOptionId?: string;
  /** How many soft-timeout renotifies have fired */
  softTimeouts?: number;
  expireReason?: "timeout" | "cancel" | "deny";
}

export type PermissionOutcome = {
  optionId: string | null;
  reason: "selected" | "denied" | "timeout" | "cancel";
};

type Resolver = (outcome: PermissionOutcome) => void;

interface Pending {
  req: PermissionRequest;
  resolve: Resolver;
  softTimer: NodeJS.Timeout | null;
  hardTimer: NodeJS.Timeout | null;
  softMs: number;
  hardMs: number;
}

/** Re-show modal / re-notify (does not cancel the agent wait). */
const DEFAULT_SOFT_MS = 90_000;
/**
 * Hard expire. Default 0 = wait until user Allow/Deny or run cancel —
 * never silently kill a stage. Soft renotifies keep the UI alive.
 */
const DEFAULT_HARD_MS = 0;

class PermissionBroker extends EventEmitter {
  private pending = new Map<string, Pending>();

  listPending(conversationId?: string): PermissionRequest[] {
    return [...this.pending.values()]
      .map((p) => p.req)
      .filter(
        (r) =>
          r.status === "pending" &&
          (!conversationId || r.conversationId === conversationId),
      );
  }

  get(id: string): PermissionRequest | undefined {
    return this.pending.get(id)?.req;
  }

  /**
   * Queue a permission request.
   * Resolves with selected optionId, or null if denied/timeout/cancel.
   * Prefer the structured requestWithReason for new call sites.
   */
  request(
    opts: {
      runId?: string;
      conversationId?: string;
      agentId?: string;
      sessionId?: string;
      title: string;
      detail?: string;
      options: PermissionOption[];
      /** Soft renotify interval (default 90s). 0 = no soft timer. */
      timeoutMs?: number;
      /** Hard expire (default 30m). 0 = wait until resolve/cancel only. */
      hardTimeoutMs?: number;
    },
  ): Promise<string | null> {
    return this.requestWithReason(opts).then((o) => o.optionId);
  }

  requestWithReason(opts: {
    runId?: string;
    conversationId?: string;
    agentId?: string;
    sessionId?: string;
    title: string;
    detail?: string;
    options: PermissionOption[];
    timeoutMs?: number;
    hardTimeoutMs?: number;
  }): Promise<PermissionOutcome> {
    const id = uuid();
    const req: PermissionRequest = {
      id,
      runId: opts.runId,
      conversationId: opts.conversationId,
      agentId: opts.agentId,
      sessionId: opts.sessionId,
      title: opts.title,
      detail: opts.detail,
      options: opts.options.length
        ? opts.options
        : [
            { optionId: "allow", name: "Allow", kind: "allow_once" },
            { optionId: "deny", name: "Deny", kind: "reject" },
          ],
      createdAt: new Date().toISOString(),
      status: "pending",
      softTimeouts: 0,
    };

    const softMs =
      opts.timeoutMs === undefined ? DEFAULT_SOFT_MS : opts.timeoutMs;
    const hardMs =
      opts.hardTimeoutMs === undefined ? DEFAULT_HARD_MS : opts.hardTimeoutMs;

    return new Promise<PermissionOutcome>((resolve) => {
      const entry: Pending = {
        req,
        resolve,
        softTimer: null,
        hardTimer: null,
        softMs,
        hardMs,
      };
      this.pending.set(id, entry);

      const armSoft = () => {
        if (softMs <= 0) return;
        entry.softTimer = setTimeout(() => {
          const p = this.pending.get(id);
          if (!p || p.req.status !== "pending") return;
          p.req.softTimeouts = (p.req.softTimeouts ?? 0) + 1;
          // Soft: re-notify UI so user can still act — do NOT deny agent yet
          this.emit("soft_expired", p.req);
          this.emit("request", p.req); // re-open modal in UI streams
          armSoft();
        }, softMs);
      };

      if (hardMs > 0) {
        entry.hardTimer = setTimeout(() => {
          const p = this.pending.get(id);
          if (!p || p.req.status !== "pending") return;
          p.req.status = "expired";
          p.req.expireReason = "timeout";
          if (p.softTimer) clearTimeout(p.softTimer);
          this.pending.delete(id);
          this.emit("expired", p.req);
          p.resolve({ optionId: null, reason: "timeout" });
        }, hardMs);
      }

      armSoft();
      this.emit("request", req);
    });
  }

  /** User selects an option (or null to deny). */
  resolve(id: string, optionId: string | null): boolean {
    const p = this.pending.get(id);
    if (!p || p.req.status !== "pending") return false;
    p.req.status = "resolved";
    p.req.selectedOptionId = optionId ?? undefined;
    if (optionId === null) p.req.expireReason = "deny";
    if (p.softTimer) clearTimeout(p.softTimer);
    if (p.hardTimer) clearTimeout(p.hardTimer);
    this.pending.delete(id);
    p.resolve({
      optionId,
      reason: optionId === null ? "denied" : "selected",
    });
    this.emit("resolved", p.req);
    return true;
  }

  /** Cancel all pending for a run (e.g. stop). */
  cancelForRun(runId: string): void {
    for (const [id, p] of [...this.pending.entries()]) {
      if (p.req.runId === runId && p.req.status === "pending") {
        p.req.status = "expired";
        p.req.expireReason = "cancel";
        if (p.softTimer) clearTimeout(p.softTimer);
        if (p.hardTimer) clearTimeout(p.hardTimer);
        this.pending.delete(id);
        p.resolve({ optionId: null, reason: "cancel" });
        this.emit("expired", p.req);
      }
    }
  }
}

export const permissionBroker = new PermissionBroker();

export function isPermissionTimeoutError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return (
    /permission.*timeout|timeout.*permission|PERMISSION_TIMEOUT|awaiting_permission/i.test(
      msg,
    ) || /permission denied.*timeout/i.test(msg)
  );
}
