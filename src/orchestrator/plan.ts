/**
 * Plan-mode parsing, ticket queue helpers, and agent prompt builders.
 * Converts free-form plan replies into ConversationPlan + implement prompts.
 */
import type { ConversationPlan, PlanTicket } from "../types.js";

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
  return plan.tickets.find((t) => t.status === "queued" || t.status === "blocked");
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

export function planPrompt(user: string): string {
  return `You are in PLAN MODE. READ-ONLY — you MUST NOT create, edit, or delete any files.
Do not run write tools. Only inspect the codebase and produce a plan.

User request:
${user}

Respond with a JSON object (fenced code block preferred):
{
  "goals": ["..."],
  "risks": ["..."],
  "steps": ["high-level step"],
  "open_questions": ["..."],
  "tickets": [
    {
      "id": "t1",
      "title": "Short title",
      "description": "What to implement",
      "status": "queued",
      "depends_on": [],
      "yields": "What this ticket delivers"
    }
  ]
}

Tickets should be small, ordered implementation units suitable for multi-agent handoff.
Use depends_on for ordering (ticket ids). yields = short user-facing deliverable.
After the JSON, you may add a short human summary.`;
}

export function planReviewPrompt(planText: string, user: string): string {
  return `You are reviewing a PLAN produced by a previous agent (read-only — do not edit project files).

User request:
${user}

STRUCTURED PLAN (authoritative — improve it, do not ignore it):
${planText}

Your job:
1) Critique structure, risks, ticket split, missing acceptance criteria, dependencies.
2) If tickets should change, return an UPDATED full ticket list (not only comments).

Respond with JSON (fenced block preferred):
{
  "status": "aligned" | "needs_attention",
  "summary": "short verdict",
  "findings": [{ "severity": "high"|"medium"|"low", "message": "..." }],
  "goals": ["...optional updated goals..."],
  "risks": ["...optional updated risks..."],
  "tickets": [
    { "id": "t1", "title": "...", "description": "...", "status": "queued", "depends_on": [], "yields": "..." }
  ],
  "suggested_ticket_fixes": ["..."]
}

If status is "aligned" and tickets need no change, you may omit "tickets" or repeat them unchanged.
If you change scope, ALWAYS include the full updated "tickets" array.`;
}

export function clarifyPrompt(user: string, mode: string): string {
  return `You are in CLARIFY mode (read-only). The user request may be ambiguous.

Mode context: ${mode}
User request:
${user}

If scope, acceptance criteria, target files, or success metrics are unclear, ask up to 5 short clarifying questions.
Do NOT invent product decisions. Do NOT edit files.
Prefer a numbered list of questions. If already clear enough to proceed, say so and restate the assumed scope in 2–3 bullets.`;
}

export function implementTicketPrompt(
  user: string,
  ticket: PlanTicket,
  plan: ConversationPlan,
): string {
  return `You are implementing ONE ticket from an approved plan. Stay within the isolation cwd.

Overall goals:
${plan.goals.map((g) => `- ${g}`).join("\n")}

Current ticket (${ticket.id}):
Title: ${ticket.title}
Description: ${ticket.description}

Original user intent:
${user}

Implement ONLY this ticket. Do not start other tickets.
When done, summarize what you changed for this ticket.`;
}
