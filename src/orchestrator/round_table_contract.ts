import { createHash } from "node:crypto";
import path from "node:path";
import { lstat, readFile } from "node:fs/promises";
import type {
  ConversationPlan,
  PlanTicket,
  TicketExecutionSpec,
} from "../types.js";
import { wrapProductPrompt } from "./agent_context/index.js";

export interface RoundTableProposal {
  summary: string;
  goals: string[];
  constraints: string[];
  approach: string[];
  risks: string[];
  acceptanceCriteria: string[];
  openQuestions: string[];
  rawText: string;
  version: number;
}

export interface ConsensusDecision {
  decision: "agree" | "revise";
  summary: string;
  requiredChanges: string[];
}

export interface TicketReadiness {
  ok: boolean;
  baselineId: string;
  errors: string[];
  certifiedAt?: string;
  auditedByGroupIds: string[];
}

export interface CertifiedPlanResult {
  plan: ConversationPlan;
  readiness: TicketReadiness;
}

const PROPOSAL_SHAPE = `{
  "proposal": {
    "summary": "single authoritative solution summary",
    "goals": ["..."],
    "constraints": ["..."],
    "approach": ["ordered implementation decisions"],
    "risks": ["..."],
    "acceptance_criteria": ["observable outcome"],
    "open_questions": []
  }
}`;

const DECISION_SHAPE = `{
  "decision": "agree" | "revise",
  "summary": "short verdict",
  "required_changes": ["specific change needed before agreement"]
}`;

export function buildProposalPrompt(input: {
  requirement: string;
  groupName: string;
  groupIndex: number;
  groupCount: number;
  round: number;
  incoming: RoundTableProposal | null;
  feedback: string[];
}): string {
  const incoming = input.incoming
    ? JSON.stringify(proposalPayload(input.incoming), null, 2)
    : "No earlier proposal. Build the first evidence-backed proposal from the project snapshot.";
  const feedback = input.feedback.length
    ? input.feedback.map((item) => `- ${item}`).join("\n")
    : "- None yet";
  return wrapProductPrompt({
    mode: "plan",
    userIntent: input.requirement,
    taskBody: `You are the lead model in consensus group ${input.groupIndex + 1}/${input.groupCount}: ${input.groupName}.
This is a READ-ONLY planning session. Inspect the codebase deeply now so later executors do not need to research architecture or target locations.

Requirement:
${input.requirement}

Incoming canonical proposal:
${incoming}

Partner or deterministic-gate feedback for dialogue round ${input.round}:
${feedback}

Produce one improved canonical proposal. Resolve questions from repository evidence; do not leave choices for an executor. Do not create tickets yet — ticket compilation happens only after every group ratifies the final proposal.

Return concise reasoning followed by exactly one JSON object shaped like:
${PROPOSAL_SHAPE}`,
  });
}

export function buildPartnerReviewPrompt(input: {
  requirement: string;
  groupName: string;
  round: number;
  proposal: RoundTableProposal;
  proposalErrors: string[];
}): string {
  return wrapProductPrompt({
    mode: "plan",
    job: "review_plan",
    userIntent: input.requirement,
    planSlice: JSON.stringify(proposalPayload(input.proposal)),
    taskBody: `You are the review partner in group ${input.groupName}, dialogue round ${input.round}.
This is read-only. Check the proposal against the actual repository, the user's requirement, architecture, edge cases, migration impact, and testability.

Candidate proposal:
${JSON.stringify(proposalPayload(input.proposal), null, 2)}

Deterministic proposal checks:
${input.proposalErrors.length ? input.proposalErrors.map((e) => `- ${e}`).join("\n") : "- Passed"}

Choose "agree" only if this exact proposal is implementable and complete. Otherwise choose "revise" and give concrete changes the lead can apply in the next turn. Model agreement never overrides deterministic failures.

Return exactly one JSON object:
${DECISION_SHAPE}`,
  });
}

export function buildRatificationPrompt(input: {
  requirement: string;
  groupName: string;
  seatName: string;
  round: number;
  proposal: RoundTableProposal;
}): string {
  return wrapProductPrompt({
    mode: "plan",
    job: "review_plan",
    userIntent: input.requirement,
    planSlice: JSON.stringify(proposalPayload(input.proposal)),
    taskBody: `Final ratification round ${input.round}. You are ${input.seatName} from ${input.groupName}.
Later groups may have changed the proposal you previously saw. Re-check this exact final version against the repository and original requirement.

Final proposal candidate:
${JSON.stringify(proposalPayload(input.proposal), null, 2)}

Return "agree" only if your group can give this exact version a green sign. Otherwise return a minimal, concrete revision list.

${DECISION_SHAPE}`,
  });
}

export function buildTicketSynthesisPrompt(input: {
  requirement: string;
  proposal: RoundTableProposal;
  baselineId: string;
  round: number;
  feedback: string[];
  priorPlan?: ConversationPlan | null;
}): string {
  const prior = input.priorPlan?.tickets?.length
    ? `\nPrior ticket board to repair:\n${JSON.stringify(input.priorPlan.tickets, null, 2)}`
    : "";
  return wrapProductPrompt({
    mode: "plan",
    userIntent: input.requirement,
    planSlice: JSON.stringify(proposalPayload(input.proposal)),
    taskBody: `The complete proposal is unanimously ratified. Now compile executor-ready tickets in read-only mode.
Research and inspect every target now. The executor must not need architectural discovery, target-file research, or product decisions.

Captured baseline id: ${input.baselineId}
Original requirement:
${input.requirement}

Ratified proposal:
${JSON.stringify(proposalPayload(input.proposal), null, 2)}

Certification/audit feedback for ticket round ${input.round}:
${input.feedback.length ? input.feedback.map((e) => `- ${e}`).join("\n") : "- None"}
${prior}

Return a plan JSON object with goals, risks, steps, open_questions (must be []), and ordered tickets. Each ticket must contain:
- id, title, a self-contained description, status="queued", depends_on, and yields
- execution.baseline_id exactly "${input.baselineId}"
- execution.objective and all necessary context facts
- execution.research_complete=true
- execution.file_changes: every file operation with repository-relative path; operation=modify|create|delete; exact 1-based start_line/end_line plus symbol for existing files; and step-by-step instructions. Omit line fields only for create.
- execution.acceptance_criteria: observable, ticket-local outcomes
- execution.tests: exact command and expected result
- execution.out_of_scope: explicit boundaries

Do not create separate research, review, or verification tickets. UniChat supplies review and gates after execution. Do not use placeholders such as TBD/TODO, "find the file", or "determine later".`,
  });
}

export function buildTicketAuditPrompt(input: {
  requirement: string;
  groupName: string;
  proposal: RoundTableProposal;
  plan: ConversationPlan;
  readiness: TicketReadiness;
}): string {
  return wrapProductPrompt({
    mode: "plan",
    job: "review_plan",
    userIntent: input.requirement,
    planSlice: JSON.stringify(input.plan.tickets),
    taskBody: `You are the ticket auditor for ${input.groupName}. The proposal is already ratified; do not reopen unrelated scope.
Confirm that the ticket board faithfully and completely implements it, is dependency-ordered, and gives an executor enough concrete context to act without research.

Ratified proposal:
${JSON.stringify(proposalPayload(input.proposal), null, 2)}

Certified ticket board:
${JSON.stringify(input.plan.tickets, null, 2)}

Deterministic readiness: ${input.readiness.ok ? "passed" : "failed"}
${input.readiness.errors.map((e) => `- ${e}`).join("\n")}

Return exactly one JSON object:
${DECISION_SHAPE}`,
  });
}

export function parseRoundTableProposal(
  text: string,
  fallback: RoundTableProposal | null = null,
): RoundTableProposal {
  const json = extractJsonObject(text);
  const raw = json && typeof json.proposal === "object" && json.proposal
    ? (json.proposal as Record<string, unknown>)
    : json;
  const version = (fallback?.version ?? 0) + 1;
  if (!raw) {
    return {
      summary: fallback?.summary || text.trim().slice(0, 1200),
      goals: fallback?.goals || [],
      constraints: fallback?.constraints || [],
      approach: fallback?.approach || [],
      risks: fallback?.risks || [],
      acceptanceCriteria: fallback?.acceptanceCriteria || [],
      openQuestions: fallback?.openQuestions || [],
      rawText: text,
      version,
    };
  }
  return {
    summary: stringValue(raw.summary) || fallback?.summary || "",
    goals: stringArray(raw.goals).length
      ? stringArray(raw.goals)
      : fallback?.goals || [],
    constraints: stringArray(raw.constraints).length
      ? stringArray(raw.constraints)
      : fallback?.constraints || [],
    approach: stringArray(raw.approach ?? raw.steps).length
      ? stringArray(raw.approach ?? raw.steps)
      : fallback?.approach || [],
    risks: stringArray(raw.risks),
    acceptanceCriteria: stringArray(
      raw.acceptance_criteria ?? raw.acceptanceCriteria,
    ).length
      ? stringArray(raw.acceptance_criteria ?? raw.acceptanceCriteria)
      : fallback?.acceptanceCriteria || [],
    openQuestions: stringArray(raw.open_questions ?? raw.openQuestions),
    rawText: text,
    version,
  };
}

export function proposalValidationErrors(
  proposal: RoundTableProposal,
): string[] {
  const errors: string[] = [];
  if (proposal.summary.trim().length < 20) {
    errors.push("Proposal needs a concrete summary (at least 20 characters)");
  }
  if (!proposal.goals.length) errors.push("Proposal has no goals");
  if (!proposal.approach.length) errors.push("Proposal has no ordered approach");
  if (!proposal.acceptanceCriteria.length) {
    errors.push("Proposal has no observable acceptance criteria");
  }
  if (proposal.openQuestions.length) {
    errors.push(
      `Proposal still has unresolved questions: ${proposal.openQuestions.join("; ")}`,
    );
  }
  return errors;
}

export function parseConsensusDecision(text: string): ConsensusDecision {
  const json = extractJsonObject(text);
  const rawDecision = stringValue(json?.decision ?? json?.status).toLowerCase();
  // Fail closed: agreement must be explicit structured output.
  const decision: ConsensusDecision["decision"] =
    rawDecision === "agree" || rawDecision === "aligned"
      ? "agree"
      : "revise";
  return {
    decision,
    summary: stringValue(json?.summary) || text.trim().slice(0, 800),
    requiredChanges: stringArray(
      json?.required_changes ?? json?.requiredChanges ?? json?.findings,
    ),
  };
}

export async function certifyExecutorReadyPlan(input: {
  plan: ConversationPlan;
  isolationRoot: string;
  baselineId: string;
  auditedByGroupIds?: string[];
}): Promise<CertifiedPlanResult> {
  const plan = structuredClone(input.plan);
  const errors: string[] = [];
  const tickets = plan.tickets ?? [];
  if (!tickets.length) errors.push("Ticket board is empty");
  if (plan.openQuestions?.length) {
    errors.push("Ticket board contains unresolved open questions");
  }

  const ids = new Set<string>();
  for (const ticket of tickets) {
    if (!ticket.id.trim()) errors.push("A ticket has no id");
    if (ids.has(ticket.id)) errors.push(`Duplicate ticket id: ${ticket.id}`);
    ids.add(ticket.id);
  }
  for (const ticket of tickets) {
    for (const dep of ticket.dependsOn ?? []) {
      if (!ids.has(dep)) errors.push(`${ticket.id}: unknown dependency ${dep}`);
      if (dep === ticket.id) errors.push(`${ticket.id}: cannot depend on itself`);
    }
  }
  errors.push(...dependencyCycleErrors(tickets));

  for (const ticket of tickets) {
    await certifyTicket(ticket, input.isolationRoot, input.baselineId, errors);
  }

  const ok = errors.length === 0;
  return {
    plan,
    readiness: {
      ok,
      baselineId: input.baselineId,
      errors,
      certifiedAt: ok ? new Date().toISOString() : undefined,
      auditedByGroupIds: input.auditedByGroupIds ?? [],
    },
  };
}

async function certifyTicket(
  ticket: PlanTicket,
  root: string,
  baselineId: string,
  errors: string[],
): Promise<void> {
  const prefix = ticket.id || "ticket";
  if (ticket.title.trim().length < 3) errors.push(`${prefix}: title is too short`);
  if (ticket.description.trim().length < 40) {
    errors.push(`${prefix}: description is not self-contained`);
  }
  const spec = ticket.execution;
  if (!spec) {
    errors.push(`${prefix}: missing execution packet`);
    return;
  }
  if (spec.baselineId !== baselineId) {
    errors.push(`${prefix}: execution baseline_id must equal ${baselineId}`);
  }
  if (!spec.researchComplete) {
    errors.push(`${prefix}: research_complete must be true`);
  }
  if (!spec.objective.trim()) errors.push(`${prefix}: missing objective`);
  if (!spec.context.length) errors.push(`${prefix}: missing context facts`);
  if (!spec.fileChanges.length) errors.push(`${prefix}: no file changes specified`);
  if (!spec.acceptanceCriteria.length) {
    errors.push(`${prefix}: missing acceptance criteria`);
  }
  if (!spec.tests.length) errors.push(`${prefix}: missing validation commands`);
  for (const test of spec.tests) {
    if (!test.command.trim() || !test.expected.trim()) {
      errors.push(`${prefix}: every test needs command and expected result`);
    }
  }
  for (let i = 0; i < spec.fileChanges.length; i++) {
    await certifyFileInstruction(
      spec,
      i,
      root,
      `${prefix}.file_changes[${i}]`,
      errors,
    );
  }
}

async function certifyFileInstruction(
  spec: TicketExecutionSpec,
  index: number,
  root: string,
  label: string,
  errors: string[],
): Promise<void> {
  const change = spec.fileChanges[index]!;
  if (!change.path.trim()) {
    errors.push(`${label}: path is required`);
    return;
  }
  const full = resolveInside(root, change.path);
  if (!full) {
    errors.push(`${label}: unsafe or absolute path ${change.path}`);
    return;
  }
  if (!change.instructions.length || change.instructions.some((x) => !x.trim())) {
    errors.push(`${label}: concrete instructions are required`);
  }

  const stat = await lstatOrNull(full);
  if (change.operation === "create") {
    if (stat) errors.push(`${label}: create target already exists`);
    if (change.startLine != null || change.endLine != null) {
      errors.push(`${label}: create must omit baseline line coordinates`);
    }
    return;
  }
  if (!stat?.isFile()) {
    errors.push(`${label}: existing regular file not found`);
    return;
  }
  if (!change.symbol?.trim()) errors.push(`${label}: symbol is required`);
  if (!change.startLine || !change.endLine) {
    errors.push(`${label}: exact start_line and end_line are required`);
    return;
  }
  if (change.startLine > change.endLine) {
    errors.push(`${label}: start_line must be <= end_line`);
    return;
  }
  const content = await readFile(full, "utf8");
  if (content.includes("\0")) {
    errors.push(`${label}: binary files cannot use line-bound instructions`);
    return;
  }
  const lines = content.split(/\r?\n/);
  if (change.endLine > lines.length) {
    errors.push(
      `${label}: line range ${change.startLine}-${change.endLine} exceeds ${lines.length} lines`,
    );
    return;
  }
  const selected = lines.slice(change.startLine - 1, change.endLine).join("\n");
  change.anchor = selected.slice(0, 1200);
  change.anchorHash = createHash("sha256").update(selected).digest("hex");
}

function dependencyCycleErrors(tickets: PlanTicket[]): string[] {
  const deps = new Map(tickets.map((t) => [t.id, t.dependsOn ?? []]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const errors: string[] = [];
  const visit = (id: string): void => {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      errors.push(`Ticket dependency cycle includes ${id}`);
      return;
    }
    visiting.add(id);
    for (const dep of deps.get(id) ?? []) if (deps.has(dep)) visit(dep);
    visiting.delete(id);
    visited.add(id);
  };
  for (const id of deps.keys()) visit(id);
  return [...new Set(errors)];
}

function resolveInside(root: string, relative: string): string | null {
  if (path.isAbsolute(relative)) return null;
  const rootAbs = path.resolve(root);
  const full = path.resolve(rootAbs, relative);
  if (full === rootAbs || !full.startsWith(`${rootAbs}${path.sep}`)) return null;
  return full;
}

async function lstatOrNull(target: string) {
  try {
    return await lstat(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function proposalPayload(proposal: RoundTableProposal) {
  return {
    summary: proposal.summary,
    goals: proposal.goals,
    constraints: proposal.constraints,
    approach: proposal.approach,
    risks: proposal.risks,
    acceptance_criteria: proposal.acceptanceCriteria,
    open_questions: proposal.openQuestions,
    version: proposal.version,
  };
}

function extractJsonObject(text: string): Record<string, unknown> | null {
  const fences = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)].map(
    (match) => match[1]!,
  );
  for (const candidate of [...fences, text]) {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start < 0 || end <= start) continue;
    try {
      const parsed = JSON.parse(candidate.slice(start, end + 1));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      /* try next candidate */
    }
  }
  return null;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return item.trim();
      if (item && typeof item === "object") {
        const o = item as Record<string, unknown>;
        return stringValue(o.message ?? o.text ?? o.summary);
      }
      return String(item ?? "").trim();
    })
    .filter(Boolean);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
