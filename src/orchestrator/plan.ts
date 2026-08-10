/**
 * Plan-mode parsing, ticket queue helpers, and agent prompt builders.
 * Converts free-form plan replies into ConversationPlan + execute prompts.
 * Ticket board context + ticket_ops live in ticket_ops.ts.
 */
import type { ConversationPlan, PlanTicket } from "../types.js";
import { nextRunnableTicket, ticketBoardPromptBlock } from "./ticket_ops.js";
import {
  ticketPolicyForMode,
  type TicketMutationPolicy,
} from "./modes.js";
import type { ConversationMode } from "../types.js";
import { wrapProductPrompt } from "./agent_context/index.js";

/**
 * Parse a plan-mode agent reply into structured goals/steps/tickets.
 * Accepts JSON trailer or markdown heuristics.
 */
export function parsePlanFromText(text: string): ConversationPlan {
  const now = new Date().toISOString();
  const json = extractJson(text);
  if (json) {
    const tickets = normalizeTickets(json.tickets ?? json.steps);
    return {
      goals: asStringArray(json.goals),
      risks: asStringArray(json.risks),
      steps: asStringArray(json.steps),
      openQuestions: asStringArray(json.open_questions ?? json.openQuestions),
      tickets:
        tickets.length > 0
          ? tickets
          : asStringArray(json.steps).map((s, i) => ({
              id: `t${i + 1}`,
              title: s.slice(0, 80),
              description: s,
              status: "queued" as const,
            })),
      rawText: text,
      createdAt: now,
      updatedAt: now,
      approvalStatus: "draft",
    };
  }

  const goals = extractSection(text, /goals?/i);
  const risks = extractSection(text, /risks?/i);
  const steps = extractSection(text, /steps?|plan|implementation/i);
  const questions = extractSection(text, /open questions?|questions?/i);
  const tickets: PlanTicket[] = (steps.length ? steps : bulletLines(text)).map(
    (s, i) => ({
      id: `t${i + 1}`,
      title: s.replace(/^\d+[\).\s]+/, "").slice(0, 100),
      description: s,
      status: "queued" as const,
    }),
  );

  return {
    goals: goals.length ? goals : [text.slice(0, 200)],
    risks,
    steps: steps.length ? steps : tickets.map((t) => t.title),
    openQuestions: questions,
    tickets:
      tickets.length > 0
        ? tickets
        : [
            {
              id: "t1",
              title: "Implement plan",
              description: text.slice(0, 500),
              status: "queued",
            },
          ],
    rawText: text,
    createdAt: now,
    updatedAt: now,
    approvalStatus: "draft",
  };
}

function normalizeTickets(raw: unknown): PlanTicket[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, i) => {
    if (typeof item === "string") {
      return {
        id: `t${i + 1}`,
        title: item.slice(0, 100),
        description: item,
        status: "queued" as const,
      };
    }
    if (item && typeof item === "object") {
      const o = item as Record<string, unknown>;
      return {
        id: String(o.id ?? `t${i + 1}`),
        title: String(o.title ?? o.name ?? `Ticket ${i + 1}`).slice(0, 120),
        description: String(o.description ?? o.detail ?? o.title ?? ""),
        status: (["queued", "in_progress", "review", "done", "blocked"].includes(
          String(o.status),
        )
          ? String(o.status)
          : "queued") as PlanTicket["status"],
        owner:
          o.owner === "reviewer" || o.owner === "editor"
            ? o.owner
            : undefined,
        dependsOn: asStringArray(o.depends_on ?? o.dependsOn).slice(0, 12),
        yields:
          o.yields != null
            ? String(o.yields).slice(0, 200)
            : o.delivers != null
              ? String(o.delivers).slice(0, 200)
              : undefined,
      };
    }
    return {
      id: `t${i + 1}`,
      title: `Ticket ${i + 1}`,
      description: String(item),
      status: "queued" as const,
    };
  });
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x)).filter(Boolean);
}

function extractJson(text: string): Record<string, unknown> | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fence?.[1], text].filter(Boolean) as string[];
  for (const c of candidates) {
    const start = c.indexOf("{");
    const end = c.lastIndexOf("}");
    if (start < 0 || end <= start) continue;
    try {
      const obj = JSON.parse(c.slice(start, end + 1)) as Record<string, unknown>;
      if (obj.goals || obj.steps || obj.tickets || obj.plan) return obj;
    } catch {
      /* */
    }
  }
  return null;
}

function extractSection(text: string, heading: RegExp): string[] {
  const lines = text.split("\n");
  let inSection = false;
  const out: string[] = [];
  for (const line of lines) {
    if (/^#{1,3}\s+/.test(line) || /^\*\*[^*]+\*\*/.test(line)) {
      inSection = heading.test(line);
      continue;
    }
    if (inSection) {
      const m = line.match(/^\s*(?:[-*]|\d+[.)])\s+(.+)/);
      if (m) out.push(m[1]!.trim());
      else if (line.trim() === "") {
        /* keep */
      } else if (out.length && !/^#{1,3}/.test(line)) {
        // continuation
      } else if (/^#{1,3}/.test(line)) {
        inSection = false;
      }
    }
  }
  return out;
}

function bulletLines(text: string): string[] {
  return text
    .split("\n")
    .map((l) => l.match(/^\s*(?:[-*]|\d+[.)])\s+(.+)/)?.[1]?.trim())
    .filter((x): x is string => Boolean(x));
}

export function nextQueuedTicket(
  plan: ConversationPlan,
): PlanTicket | undefined {
  // Prefer dependency-aware runnable ticket; fall back to first queued/blocked
  return (
    nextRunnableTicket(plan) ||
    plan.tickets.find((t) => t.status === "queued" || t.status === "blocked")
  );
}

export function markTicket(
  plan: ConversationPlan,
  ticketId: string,
  status: PlanTicket["status"],
  activity?: string,
  runId?: string,
): ConversationPlan {
  const tickets = plan.tickets.map((t) =>
    t.id === ticketId
      ? {
          ...t,
          status,
          activity: activity ?? t.activity,
          runId: runId ?? t.runId,
        }
      : t,
  );
  const nextActive =
    status === "in_progress"
      ? ticketId
      : plan.activeTicketId === ticketId
        ? undefined
        : plan.activeTicketId;
  return {
    ...plan,
    tickets,
    activeTicketId: nextActive,
    updatedAt: new Date().toISOString(),
  };
}

/** Raw plan task (no envelope) — for workflow composition that wraps once. */
export function planTaskBody(
  user: string,
  plan?: ConversationPlan | null,
): string {
  const board = ticketBoardPromptBlock(plan ?? null, "plan_draft");
  return `You are in PLAN MODE. READ-ONLY — you MUST NOT create, edit, or delete any files.
Do not run write tools. Only inspect the codebase and produce a plan + ticket board.

User request:
${user}

${board}

Respond with:
1) Clear prose plan for the user (goals, approach, risks) — write this for a human first.
2) A JSON object (fenced code block preferred) matching plan.v1 (see output contract).

Tickets should be small, ordered **implementation** units for Execute mode (one ticket per run).
Prefer work that changes code/files. Do NOT create separate "verify" / "review" tickets — UniChat runs tests + second-agent review + gates after Execute.
Use depends_on for ordering. yields = short user-facing deliverable.
The board becomes draft until the human Approves.`;
}

export function planPrompt(
  user: string,
  plan?: ConversationPlan | null,
): string {
  return wrapProductPrompt({
    mode: "plan",
    userIntent: user,
    taskBody: planTaskBody(user, plan),
  });
}

/** Raw plan-review task (no envelope). */
export function planReviewTaskBody(
  planText: string,
  user: string,
  plan?: ConversationPlan | null,
): string {
  const board = ticketBoardPromptBlock(plan ?? null, "plan_draft");
  return `You are the SECOND HARNESS reviewing a PLAN (read-only — do not edit project files).

User request:
${user}

STRUCTURED PLAN (authoritative — improve it, do not ignore it):
${planText}

${board}

Your job:
1) Critique structure, risks, ticket split, missing acceptance criteria, dependencies.
2) If tickets should change, return an UPDATED full ticket list (not only comments).

If status is "aligned" and tickets need no change, you may omit "tickets" or repeat them unchanged.
If you change scope, ALWAYS include the full updated "tickets" array.`;
}

export function planReviewPrompt(
  planText: string,
  user: string,
  plan?: ConversationPlan | null,
): string {
  return wrapProductPrompt({
    mode: "plan",
    job: "review_plan",
    userIntent: user,
    taskBody: planReviewTaskBody(planText, user, plan),
    planSlice: planText.slice(0, 8000),
  });
}

export function ticketsModePrompt(
  user: string,
  plan: ConversationPlan | null,
): string {
  const board = ticketBoardPromptBlock(plan, "board_edit");
  const taskBody = `You are in TICKETS MODE. READ-ONLY for project files — you edit the **ticket board** only via JSON.

User request:
${user}

${board}

Refine tickets: acceptance criteria, splits, deps, priorities, blocked reasons.
Respond with prose for the user + JSON ticket_ops and/or full tickets array.
Do not implement code. Do not mark tickets done unless the user explicitly says work is already applied.`;
  return wrapProductPrompt({
    mode: "tickets",
    userIntent: user,
    taskBody,
  });
}

export function askPromptWithBoard(
  user: string,
  baselineId: string,
  plan?: ConversationPlan | null,
): string {
  const board = ticketBoardPromptBlock(plan ?? null, "propose_only");
  const taskBody = `You are in ASK MODE (read-only Q&A). Do NOT edit project files.
Baseline: ${baselineId}

User:
${user}

${board}

Answer thoroughly from the codebase. If the user would benefit from work items, you may suggest tickets via ticket_ops / tickets JSON (draft only — human must approve plan before Execute).`;
  return wrapProductPrompt({
    mode: "ask",
    userIntent: user,
    taskBody,
  });
}

export function askReviewPrompt(answer: string, user: string): string {
  const taskBody = `You are the SECOND HARNESS reviewing an ASK answer (read-only).

User question:
${user}

Primary answer:
${answer}

Critique correctness, missing caveats, and risky advice. Respond with JSON:
{
  "status": "aligned" | "needs_attention",
  "summary": "short verdict",
  "findings": [{ "severity": "high"|"medium"|"low", "message": "..." }],
  "ticket_ops": []
}
Optional ticket suggestions only — do not claim files were changed.`;
  return wrapProductPrompt({
    mode: "ask",
    job: "review_plan",
    userIntent: user,
    taskBody,
    referenceBlocks: [{ label: "primary_answer", body: answer }],
  });
}

export function clarifyPrompt(user: string, mode: string): string {
  const taskBody = `You are in CLARIFY mode (read-only). The user request may be ambiguous.

Mode context: ${mode}
User request:
${user}

If scope, acceptance criteria, target files, or success metrics are unclear, ask up to 5 short clarifying questions.
Do NOT invent product decisions. Do NOT edit files.
Prefer a numbered list of questions. If already clear enough to proceed, say so and restate the assumed scope in 2–3 bullets.`;
  return wrapProductPrompt({
    mode: mode || "auto",
    userIntent: user,
    taskBody,
    seat: "read_only_answer",
    contract: "answer.v1",
  });
}

export function implementTicketPrompt(
  user: string,
  ticket: PlanTicket,
  plan: ConversationPlan,
): string {
  const board = ticketBoardPromptBlock(plan, "execute_active");
  const taskBody = `You are in EXECUTE MODE — implement ONE ticket from the approved board. Stay within the isolation cwd.

Overall goals:
${plan.goals.map((g) => `- ${g}`).join("\n")}

## ACTIVE TICKET (${ticket.id}) — implement only this
Title: ${ticket.title}
Description: ${ticket.description}
Yields: ${ticket.yields || "—"}

Original user intent:
${user}

${board}

Implement ONLY the active ticket. Do not start other tickets.
When done, summarize what you changed. You may emit ticket_ops set_status on the active ticket (e.g. review) — UniChat also updates the board after gates/apply.`;
  return wrapProductPrompt({
    mode: "execute",
    job: "implement",
    userIntent: user,
    taskBody,
    activeTicketLine: `${ticket.id}: ${ticket.title}`,
  });
}

/** Append shared board block to any freeform execute / primary prompt. */
export function withTicketAwareness(
  body: string,
  plan: ConversationPlan | null | undefined,
  mode: ConversationMode,
): string {
  const policy = ticketPolicyForMode(mode) as TicketMutationPolicy;
  return `${body}\n\n${ticketBoardPromptBlock(plan ?? null, policy)}`;
}
