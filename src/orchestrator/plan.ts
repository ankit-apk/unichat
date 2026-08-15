/**
 * Plan-mode parsing, ticket queue helpers, and agent prompt builders.
 * Converts free-form plan replies into ConversationPlan + execute prompts.
 * Ticket board context + ticket_ops live in ticket_ops.ts.
 */
import type {
  ConversationPlan,
  PlanTicket,
  TicketExecutionSpec,
  TicketFileInstruction,
  TicketValidationStep,
} from "../types.js";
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
 * Pass `{ inventTickets: false }` for prose-first Plan so bullets are not
 * turned into an implementation board.
 */
export function parsePlanFromText(
  text: string,
  opts: { inventTickets?: boolean } = {},
): ConversationPlan {
  const inventTickets = opts.inventTickets !== false;
  const now = new Date().toISOString();
  const json = extractJson(text);
  if (json) {
    const tickets = normalizeTickets(
      json.tickets ?? (inventTickets ? json.steps : undefined),
    );
    const fallbackTickets = inventTickets
      ? asStringArray(json.steps).map((s, i) => ({
          id: `t${i + 1}`,
          title: s.slice(0, 80),
          description: s,
          status: "queued" as const,
        }))
      : [];
    return {
      goals: asStringArray(json.goals),
      risks: asStringArray(json.risks),
      steps: asStringArray(json.steps),
      openQuestions: asStringArray(json.open_questions ?? json.openQuestions),
      tickets: tickets.length > 0 ? tickets : fallbackTickets,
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
  const invented: PlanTicket[] = (steps.length ? steps : bulletLines(text)).map(
    (s, i) => ({
      id: `t${i + 1}`,
      title: s.replace(/^\d+[\).\s]+/, "").slice(0, 100),
      description: s,
      status: "queued" as const,
    }),
  );
  const tickets = inventTickets
    ? invented.length > 0
      ? invented
      : [
          {
            id: "t1",
            title: "Implement plan",
            description: text.slice(0, 500),
            status: "queued" as const,
          },
        ]
    : [];

  return {
    goals: goals.length ? goals : [text.slice(0, 200)],
    risks,
    steps: steps.length ? steps : tickets.map((t) => t.title),
    openQuestions: questions,
    tickets,
    rawText: text,
    createdAt: now,
    updatedAt: now,
    approvalStatus: "draft",
  };
}

export function ticketHasExecutionPacket(ticket: PlanTicket): boolean {
  const exec = ticket.execution;
  const changes = exec?.fileChanges;
  return Boolean(
    exec &&
      Array.isArray(changes) &&
      changes.length > 0 &&
      (exec.researchComplete || changes.some((c) => c.path?.trim())),
  );
}

export function planHasExecutorTickets(plan: ConversationPlan | null | undefined): boolean {
  return Boolean(plan?.tickets?.some(ticketHasExecutionPacket));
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
        execution: normalizeExecutionSpec(
          o.execution ?? o.execution_spec ?? o.executionSpec,
        ),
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

function normalizeExecutionSpec(raw: unknown): TicketExecutionSpec | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const fileChanges = normalizeFileInstructions(
    o.file_changes ?? o.fileChanges ?? o.files,
  );
  const tests = normalizeValidationSteps(o.tests ?? o.validation);
  return {
    baselineId: String(o.baseline_id ?? o.baselineId ?? "").trim(),
    objective: String(o.objective ?? "").trim(),
    context: asStringArray(o.context),
    fileChanges,
    acceptanceCriteria: asStringArray(
      o.acceptance_criteria ?? o.acceptanceCriteria,
    ),
    tests,
    outOfScope: asStringArray(o.out_of_scope ?? o.outOfScope),
    researchComplete:
      o.research_complete === true || o.researchComplete === true,
  };
}

function normalizeFileInstructions(raw: unknown): TicketFileInstruction[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> =>
      Boolean(item && typeof item === "object"),
    )
    .map((o) => {
      const operation = String(o.operation ?? "modify");
      const instructions = Array.isArray(o.instructions)
        ? asStringArray(o.instructions)
        : o.instructions != null
          ? [String(o.instructions)]
          : o.change != null
            ? [String(o.change)]
            : [];
      const startLine = toPositiveInt(o.start_line ?? o.startLine);
      const endLine = toPositiveInt(o.end_line ?? o.endLine);
      return {
        path: String(o.path ?? "").trim(),
        operation:
          operation === "create" || operation === "delete"
            ? operation
            : "modify",
        startLine,
        endLine,
        symbol: o.symbol != null ? String(o.symbol).trim() : undefined,
        instructions,
        anchor: o.anchor != null ? String(o.anchor) : undefined,
        anchorHash:
          o.anchor_hash != null
            ? String(o.anchor_hash)
            : o.anchorHash != null
              ? String(o.anchorHash)
              : undefined,
      };
    });
}

function normalizeValidationSteps(raw: unknown): TicketValidationStep[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === "string") {
        return { command: item.trim(), expected: "Command exits successfully" };
      }
      if (!item || typeof item !== "object") return null;
      const o = item as Record<string, unknown>;
      return {
        command: String(o.command ?? "").trim(),
        expected: String(o.expected ?? o.result ?? "").trim(),
      };
    })
    .filter((item): item is TicketValidationStep => Boolean(item));
}

function toPositiveInt(value: unknown): number | undefined {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : undefined;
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
Do not run write tools. Only inspect the codebase and produce a human plan.

User request:
${user}

${board}

Respond with a clear prose plan for a human:
- Goals
- Approach (what you would change and why)
- Risks
- Open questions

Do NOT emit an implementation ticket board or executor packets yet.
The user will click Create tickets separately if they want executable work items.
Optional JSON may include goals/risks/open_questions only.`;
}

export function planPrompt(
  user: string,
  plan?: ConversationPlan | null,
): string {
  return wrapProductPrompt({
    mode: "plan",
    userIntent: user,
    taskBody: planTaskBody(user, plan),
    contract: "answer.v1",
  });
}

/** Raw plan-review task (no envelope). */
export function planReviewTaskBody(
  planText: string,
  user: string,
  plan?: ConversationPlan | null,
): string {
  const board = ticketBoardPromptBlock(plan ?? null, "plan_draft");
  return `You are giving a SECOND OPINION on a human PLAN (read-only — do not edit project files).

User request:
${user}

PLAN TO REVIEW:
${planText}

${board}

Write a review the user can read in chat:
- What is sound
- Gaps, risks, missing acceptance criteria, bad sequencing
- What you would change before Create tickets / Execute

Do NOT reply with JSON alone. Do not mint an executor ticket board in this turn.
Optional short JSON trailer only:
{ "status": "aligned" | "needs_attention", "summary": "...", "findings": [{ "severity": "high"|"medium"|"low", "message": "..." }] }`;
}

export function planReviewPrompt(
  planText: string,
  user: string,
  plan?: ConversationPlan | null,
): string {
  return wrapProductPrompt({
    mode: "plan",
    job: "ask",
    userIntent: user,
    taskBody: planReviewTaskBody(planText, user, plan),
    planSlice: planText.slice(0, 8000),
    contract: "answer.v1",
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

export function createTicketsPrompt(
  user: string,
  planText: string,
  baselineId: string,
  plan?: ConversationPlan | null,
): string {
  const board = ticketBoardPromptBlock(plan ?? null, "plan_draft");
  const taskBody = `You are minting EXECUTOR TICKETS from a prose plan. READ-ONLY — do not edit project files. Finish in this turn.

Baseline: ${baselineId}

Original user request:
${user}

PROSE PLAN:
${planText}

${board}

Inspect only the files you need. Produce a small ordered ticket list (usually 3–8). Each ticket needs a real path the executor will touch.

Write a short human summary, then ONE fenced JSON object:
{
  "goals": ["..."],
  "tickets": [
    {
      "id": "t1",
      "title": "...",
      "description": "acceptance criteria",
      "status": "queued",
      "depends_on": [],
      "execution": {
        "baselineId": "${baselineId}",
        "objective": "...",
        "fileChanges": [
          {
            "path": "relative/path",
            "operation": "modify",
            "instructions": ["what to change"]
          }
        ],
        "acceptanceCriteria": ["..."],
        "researchComplete": true
      }
    }
  ]
}

Rules:
- Prefer code/file work. Do NOT create verify/review tickets.
- Every ticket needs at least one fileChanges.path (repo-relative) and instructions.
- Line numbers are optional. Do not stall on exhaustive research.`;
  return wrapProductPrompt({
    mode: "tickets",
    userIntent: user,
    taskBody,
    planSlice: planText.slice(0, 8000),
    contract: "plan.v1",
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
  const taskBody = `You are giving a SECOND OPINION on an ASK answer (read-only).

User question:
${user}

Primary answer:
${answer}

Write a review the user can read in chat:
- What is correct
- Missing caveats, wrong claims, risky advice
- What you would add or change

Do NOT reply with JSON alone. Optional short JSON trailer only:
{ "status": "aligned" | "needs_attention", "summary": "...", "findings": [{ "severity": "high"|"medium"|"low", "message": "..." }] }`;
  return wrapProductPrompt({
    mode: "ask",
    job: "ask",
    userIntent: user,
    taskBody,
    contract: "answer.v1",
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
${
  ticket.execution
    ? `\n## CERTIFIED EXECUTION PACKET\nSnapshot: ${ticket.execution.baselineId}\n${JSON.stringify(ticket.execution, null, 2)}\n\nUse the supplied paths, symbols, baseline line ranges, and attested anchors. Do not perform open-ended context research. If a dependency shifted a line, relocate only by the supplied symbol/anchor. Stop and report a precondition failure if the anchor cannot be found.`
    : ""
}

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
