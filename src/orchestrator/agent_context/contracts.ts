/**
 * Output contracts for product turns — prompt snippets + ids.
 * Parsers remain in plan.ts / ticket_ops.ts / gates.ts; this is the agent-facing reminder.
 */
import type { AgentSeat, AgentSeatSpec, OutputContractId, OutputContractSpec } from "./types.js";

export function seatSpec(seat: AgentSeat): AgentSeatSpec {
  switch (seat) {
    case "read_only_answer":
      return {
        seat,
        posture: "READ-ONLY answer seat",
        allowed: "Inspect code, explain, suggest. Optional draft ticket_ops if useful.",
        forbidden: "Do not edit project files. Do not claim Apply or live-tree writes.",
      };
    case "read_only_planner":
      return {
        seat,
        posture: "READ-ONLY planner seat",
        allowed: "Inspect code; produce plan prose + structured tickets JSON.",
        forbidden: "Do not edit project files. Do not implement.",
      };
    case "isolation_writer":
      return {
        seat,
        posture: "ISOLATION WRITER seat",
        allowed: "Edit files only under the isolation workspace cwd for this run.",
        forbidden:
          "Do not push remotes, rewrite live .git, or assume Apply already happened.",
      };
    case "concrete_reviewer":
      return {
        seat,
        posture: "CONCRETE REVIEWER seat (read-only)",
        allowed: "Review the isolation tree + patch summary; emit review JSON.",
        forbidden: "Do not modify files. Do not approve from memory of a plan alone.",
      };
    case "plan_reviewer":
      return {
        seat,
        posture: "PLAN REVIEWER seat (read-only)",
        allowed: "Critique plan/tickets; return updated tickets JSON if needed.",
        forbidden: "Do not edit project files.",
      };
  }
}

export function contractSpec(id: OutputContractId): OutputContractSpec {
  switch (id) {
    case "none":
    case "answer.v1":
      return {
        id: id === "none" ? "none" : "answer.v1",
        version: "1",
        schemaReminder:
          "Respond in clear prose for the user. Optional fenced JSON with ticket_ops only if suggesting work items.",
      };
    case "plan.v1":
      return {
        id: "plan.v1",
        version: "1",
        schemaReminder: `End with ONE fenced JSON object:
{
  "goals": ["..."],
  "risks": ["..."],
  "tickets": [
    { "id": "t1", "title": "...", "description": "acceptance criteria", "status": "queued", "depends_on": [], "yields": "..." }
  ],
  "ticket_ops": []
}
Do not create separate verify/review tickets — UniChat runs tests + review after Execute.`,
      };
    case "plan_review.v1":
      return {
        id: "plan_review.v1",
        version: "1",
        schemaReminder: `Respond with ONE fenced JSON object:
{
  "status": "aligned" | "needs_attention",
  "summary": "...",
  "findings": [{ "severity": "high"|"medium"|"low", "message": "..." }],
  "tickets": [ /* full updated list if scope changes */ ],
  "ticket_ops": []
}`,
      };
    case "ticket_ops.v1":
      return {
        id: "ticket_ops.v1",
        version: "1",
        schemaReminder: `Prose for the user + optional ONE fenced JSON:
{
  "ticket_ops": [
    { "op": "upsert", "ticket": { "id": "t1", "title": "...", "description": "...", "status": "queued" } },
    { "op": "set_status", "id": "t1", "status": "review", "activity": "..." }
  ]
}
Statuses: queued | in_progress | review | done | blocked.`,
      };
    case "review.v1":
      return {
        id: "review.v1",
        version: "1",
        schemaReminder: `Respond with ONE fenced JSON object (required for gating):
{
  "status": "aligned" | "needs_attention" | "blocked",
  "decision": "approve" | "request_revision" | "block",
  "iterate": true | false,
  "feedback_for_editor": "...",
  "summary": "...",
  "reviewed_tree_id": "<exact result_tree_id from the prompt>",
  "findings": [{ "severity": "blocking"|"high"|"medium"|"low"|"info", "path": "optional", "message": "..." }]
}
Prose-only "aligned" is NOT accepted — JSON is required.`,
      };
  }
}

/** Map stock mode / workflow job → seat + contract. */
export function seatAndContractForMode(
  mode: string,
  job?: string,
): { seat: AgentSeat; contract: OutputContractId } {
  const m = mode.toLowerCase();
  const j = (job || "").toLowerCase();

  if (j === "review" || m === "review") {
    return { seat: "concrete_reviewer", contract: "review.v1" };
  }
  if (j === "review_plan") {
    return { seat: "plan_reviewer", contract: "plan_review.v1" };
  }
  if (j === "plan" || m === "plan") {
    return { seat: "read_only_planner", contract: "plan.v1" };
  }
  if (j === "ask" || m === "ask") {
    return { seat: "read_only_answer", contract: "answer.v1" };
  }
  if (j === "tickets" || m === "tickets") {
    return { seat: "read_only_planner", contract: "ticket_ops.v1" };
  }
  if (
    j === "edit" ||
    j === "implement" ||
    j === "custom" ||
    m === "execute" ||
    m === "change" ||
    m === "implement"
  ) {
    return { seat: "isolation_writer", contract: "ticket_ops.v1" };
  }
  // auto / unknown — generic answer posture; concrete mode resolves later in runner
  return { seat: "read_only_answer", contract: "answer.v1" };
}
