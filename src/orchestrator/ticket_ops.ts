/**
 * Structured ticket_ops — deterministic board updates from agent text.
 * Every mode shares this bus; policy limits which ops apply.
 */
import type { ConversationPlan, PlanTicket, TicketStatus } from "../types.js";
import type { TicketMutationPolicy } from "./modes.js";

export type TicketOp =
  | {
      op: "upsert";
      ticket: Partial<PlanTicket> & { id?: string; title?: string };
    }
  | { op: "set_status"; id: string; status: TicketStatus; activity?: string }
  | { op: "remove"; id: string }
  | { op: "set_active"; id: string | null };

export interface TicketOpsResult {
  plan: ConversationPlan;
  applied: number;
  skipped: number;
  notes: string[];
}

const STATUSES: TicketStatus[] = [
  "queued",
  "in_progress",
  "review",
  "done",
  "blocked",
];

/** Extract ticket_ops array and/or full tickets replace from agent text. */
export function extractTicketOps(text: string): {
  ops: TicketOp[];
  fullTickets: unknown[] | null;
  goals?: string[];
  risks?: string[];
} {
  const json = extractJsonObject(text);
  const ops: TicketOp[] = [];
  let fullTickets: unknown[] | null = null;
  let goals: string[] | undefined;
  let risks: string[] | undefined;

  if (json) {
    if (Array.isArray(json.ticket_ops)) {
      for (const raw of json.ticket_ops) {
        const op = normalizeOp(raw);
        if (op) ops.push(op);
      }
    }
    if (Array.isArray(json.tickets)) {
      fullTickets = json.tickets as unknown[];
    }
    if (Array.isArray(json.goals)) goals = json.goals.map(String);
    if (Array.isArray(json.risks)) risks = json.risks.map(String);
  }

  return { ops, fullTickets, goals, risks };
}

function normalizeOp(raw: unknown): TicketOp | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const op = String(o.op ?? o.action ?? "").toLowerCase();
  if (op === "upsert" || op === "update" || op === "add" || op === "create") {
    const ticket = (o.ticket ?? o) as Record<string, unknown>;
    const description = ticket.description ?? ticket.detail ?? ticket.acceptance;
    const executionRaw =
      ticket.execution ?? ticket.execution_spec ?? ticket.executionSpec;
    return {
      op: "upsert",
      ticket: {
        id: ticket.id != null ? String(ticket.id) : undefined,
        title: ticket.title != null ? String(ticket.title) : undefined,
        description: description != null ? String(description) : undefined,
        status: normalizeStatus(ticket.status),
        dependsOn: asStringArray(ticket.depends_on ?? ticket.dependsOn),
        yields: ticket.yields != null ? String(ticket.yields) : undefined,
        activity: ticket.activity != null ? String(ticket.activity) : undefined,
        execution:
          executionRaw && typeof executionRaw === "object"
            ? (executionRaw as PlanTicket["execution"])
            : undefined,
      },
    };
  }
  if (op === "set_status" || op === "status") {
    const id = String(o.id ?? o.ticket_id ?? "");
    if (!id) return null;
    return {
      op: "set_status",
      id,
      status: normalizeStatus(o.status) ?? "queued",
      activity: o.activity != null ? String(o.activity) : undefined,
    };
  }
  if (op === "remove" || op === "delete") {
    const id = String(o.id ?? o.ticket_id ?? "");
    if (!id) return null;
    return { op: "remove", id };
  }
  if (op === "set_active") {
    const id = o.id == null || o.id === "" ? null : String(o.id);
    return { op: "set_active", id };
  }
  return null;
}

function normalizeStatus(s: unknown): TicketStatus | undefined {
  const v = String(s ?? "").toLowerCase().replace(/\s+/g, "_");
  if (STATUSES.includes(v as TicketStatus)) return v as TicketStatus;
  return undefined;
}

function asStringArray(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.map(String).filter(Boolean).slice(0, 12);
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fence?.[1], text].filter(Boolean) as string[];
  for (const c of candidates) {
    const start = c.indexOf("{");
    const end = c.lastIndexOf("}");
    if (start < 0 || end <= start) continue;
    try {
      return JSON.parse(c.slice(start, end + 1)) as Record<string, unknown>;
    } catch {
      /* */
    }
  }
  return null;
}

export function emptyPlan(rawText = ""): ConversationPlan {
  const now = new Date().toISOString();
  return {
    goals: [],
    risks: [],
    steps: [],
    openQuestions: [],
    tickets: [],
    rawText,
    createdAt: now,
    updatedAt: now,
    approvalStatus: "draft",
  };
}

/**
 * Apply ops under policy. Preserves runId/activity on status transitions when possible.
 */
export function applyTicketOps(
  existing: ConversationPlan | null,
  text: string,
  policy: TicketMutationPolicy,
  opts?: { activeTicketId?: string },
): TicketOpsResult {
  const base = existing ? { ...existing, tickets: [...existing.tickets] } : emptyPlan(text);
  const { ops, fullTickets, goals, risks } = extractTicketOps(text);
  const notes: string[] = [];
  let applied = 0;
  let skipped = 0;

  // Full tickets replace — allowed for plan_draft, board_edit, workflow, propose (as draft)
  if (fullTickets && fullTickets.length > 0) {
    if (
      policy === "plan_draft" ||
      policy === "board_edit" ||
      policy === "workflow" ||
      policy === "propose_only"
    ) {
      const prevById = new Map(base.tickets.map((t) => [t.id, t]));
      base.tickets = normalizeTicketList(fullTickets).map((t) => {
        const prev = prevById.get(t.id);
        if (
          prev &&
          (prev.status === "done" ||
            prev.status === "in_progress" ||
            prev.status === "review")
        ) {
          // Preserve in-flight statuses unless explicit set_status later
          return {
            ...t,
            status: prev.status,
            runId: prev.runId,
            activity: prev.activity,
          };
        }
        return t;
      });
      if (goals?.length) base.goals = goals;
      if (risks?.length) base.risks = risks;
      if (policy === "plan_draft" || policy === "propose_only") {
        base.approvalStatus = "draft";
      }
      applied += base.tickets.length;
      notes.push(`Replaced ticket list (${base.tickets.length})`);
    } else {
      skipped += fullTickets.length;
      notes.push("Full tickets replace skipped (execute policy)");
    }
  }

  for (const op of ops) {
    const ok = applyOneOp(base, op, policy, opts?.activeTicketId);
    if (ok) applied++;
    else {
      skipped++;
      notes.push(`Skipped op ${op.op}`);
    }
  }

  base.rawText = `${base.rawText || ""}\n\n--- ticket_ops ---\n${text.slice(0, 4000)}`.trim();
  base.updatedAt = new Date().toISOString();
  return { plan: base, applied, skipped, notes };
}

function applyOneOp(
  plan: ConversationPlan,
  op: TicketOp,
  policy: TicketMutationPolicy,
  activeTicketId?: string,
): boolean {
  if (op.op === "upsert") {
    if (policy === "execute_active") {
      const id = op.ticket.id;
      // Allow follow-up upsert only as new queued tickets
      if (id && plan.tickets.some((t) => t.id === id)) {
        // Only allow description/title tweak on active ticket
        if (id !== activeTicketId && id !== plan.activeTicketId) return false;
      }
    }
    if (policy === "propose_only") {
      // treat as draft board edits (user still sees board as draft)
      plan.approvalStatus = plan.approvalStatus ?? "draft";
    }
    const id =
      op.ticket.id ||
      `t${plan.tickets.length + 1}_${Math.random().toString(36).slice(2, 6)}`;
    const idx = plan.tickets.findIndex((t) => t.id === id);
    const prev = idx >= 0 ? plan.tickets[idx] : undefined;
    const next: PlanTicket = {
      id,
      title: (op.ticket.title || `Ticket ${id}`).slice(0, 120),
      description: op.ticket.description ?? prev?.description ?? "",
      status: op.ticket.status ?? "queued",
      dependsOn: op.ticket.dependsOn ?? prev?.dependsOn,
      yields: op.ticket.yields ?? prev?.yields,
      activity: op.ticket.activity ?? prev?.activity,
      runId: prev?.runId,
      owner: prev?.owner,
      execution: op.ticket.execution ?? prev?.execution,
    };
    if (idx >= 0) {
      plan.tickets[idx] = {
        ...prev!,
        ...next,
        runId: prev!.runId,
        execution: next.execution ?? prev!.execution,
        status:
          prev!.status === "done" || prev!.status === "in_progress"
            ? prev!.status
            : next.status,
      };
    } else {
      plan.tickets.push(next);
    }
    return true;
  }

  if (op.op === "set_status") {
    if (policy === "execute_active") {
      const aid = activeTicketId || plan.activeTicketId;
      if (op.id !== aid) return false;
    }
    if (policy === "propose_only") return false;
    const idx = plan.tickets.findIndex((t) => t.id === op.id);
    if (idx < 0) return false;
    plan.tickets[idx] = {
      ...plan.tickets[idx]!,
      status: op.status,
      activity: op.activity ?? plan.tickets[idx]!.activity,
    };
    if (op.status === "in_progress") plan.activeTicketId = op.id;
    else if (plan.activeTicketId === op.id) plan.activeTicketId = undefined;
    return true;
  }

  if (op.op === "remove") {
    if (policy === "execute_active" || policy === "propose_only") return false;
    const before = plan.tickets.length;
    plan.tickets = plan.tickets.filter((t) => t.id !== op.id);
    if (plan.activeTicketId === op.id) plan.activeTicketId = undefined;
    return plan.tickets.length < before;
  }

  if (op.op === "set_active") {
    if (policy === "propose_only") return false;
    plan.activeTicketId = op.id ?? undefined;
    return true;
  }

  return false;
}

function normalizeTicketList(raw: unknown[]): PlanTicket[] {
  return raw.map((item, i) => {
    if (typeof item === "string") {
      return {
        id: `t${i + 1}`,
        title: item.slice(0, 100),
        description: item,
        status: "queued" as const,
      };
    }
    const o = (item || {}) as Record<string, unknown>;
    return {
      id: String(o.id ?? `t${i + 1}`),
      title: String(o.title ?? o.name ?? `Ticket ${i + 1}`).slice(0, 120),
      description: String(o.description ?? o.detail ?? o.title ?? ""),
      status: (normalizeStatus(o.status) ?? "queued") as TicketStatus,
      dependsOn: asStringArray(o.depends_on ?? o.dependsOn),
      yields: o.yields != null ? String(o.yields).slice(0, 200) : undefined,
    };
  });
}

/** Markdown board for agent prompts. */
export function ticketBoardPromptBlock(
  plan: ConversationPlan | null | undefined,
  policy: TicketMutationPolicy,
): string {
  if (!plan?.tickets?.length) {
    return `## Ticket board
(no tickets yet)

Ticket mutation policy: **${policy}**
You may return ticket_ops and/or tickets JSON when the policy allows.`;
  }
  const lines = plan.tickets.map(
    (t) =>
      `- [${t.status}] ${t.id}: ${t.title}` +
      (t.dependsOn?.length ? ` (depends: ${t.dependsOn.join(",")})` : "") +
      (t.id === plan.activeTicketId ? " ← ACTIVE" : "") +
      (t.activity ? ` · ${t.activity}` : ""),
  );
  return `## Ticket board (authoritative — UniChat store)
Approval: ${plan.approvalStatus || "draft"}
Goals: ${(plan.goals || []).join("; ") || "—"}
Active: ${plan.activeTicketId || "—"}

${lines.join("\n")}

Ticket mutation policy: **${policy}**
- propose_only: suggest tickets / ticket_ops (draft)
- plan_draft: full tickets rewrite OK; sets draft
- board_edit: upsert/remove/set_status OK
- execute_active: only status/activity on ACTIVE ticket; optional new follow-up upserts
- workflow: same as plan/implement step intent

Return optional JSON:
{
  "ticket_ops": [
    { "op": "upsert", "ticket": { "id": "t1", "title": "...", "description": "...", "status": "queued" } },
    { "op": "set_status", "id": "t1", "status": "review", "activity": "..." }
  ]
}
Or full "tickets": [ ... ] when policy allows.`;
}

/** Next runnable ticket (queued, deps done). */
export function nextRunnableTicket(
  plan: ConversationPlan,
): PlanTicket | undefined {
  const done = new Set(
    plan.tickets.filter((t) => t.status === "done").map((t) => t.id),
  );
  return plan.tickets.find((t) => {
    if (t.status !== "queued" && t.status !== "blocked") return false;
    const deps = t.dependsOn || [];
    return deps.every((d) => done.has(d));
  });
}

/** Create a single ad-hoc ticket from freeform execute prompt. */
export function adHocTicketPlan(userPrompt: string): ConversationPlan {
  const now = new Date().toISOString();
  const title = userPrompt.replace(/\s+/g, " ").trim().slice(0, 80) || "Ad-hoc work";
  return {
    goals: [title],
    risks: [],
    steps: [title],
    openQuestions: [],
    tickets: [
      {
        id: "t1",
        title,
        description: userPrompt,
        status: "queued",
        yields: "Completed user request",
      },
    ],
    rawText: userPrompt,
    createdAt: now,
    updatedAt: now,
    approvalStatus: "approved",
    approvedAt: now,
  };
}
