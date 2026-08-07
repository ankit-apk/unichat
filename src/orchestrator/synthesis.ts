/**
 * Synthesis layer — collapse multi-step / multi-round work into one user outcome.
 * Chat remains a timeline; synthesis is the authoritative “what happened” card.
 */
import type { ConversationPlan, RunOutcome } from "../types.js";
import type { ArtifactBus, ArtifactRef } from "./artifacts.js";

export interface RunSynthesis {
  title: string;
  summary: string;
  outcome: RunOutcome | string;
  ticketCount: number;
  changeCount: number;
  reviewStatus?: string;
  stepCount: number;
  highlights: string[];
  nextActions: string[];
  /** Compact markdown suitable for final_reply body */
  markdown: string;
}

export function synthesizeRun(input: {
  userPrompt: string;
  outcome: RunOutcome | string;
  changeCount: number;
  plan?: ConversationPlan | null;
  lastText?: string;
  reviewStatus?: string;
  reviewSummary?: string;
  gatesOk?: boolean;
  stepCount?: number;
  artifacts?: ArtifactRef[];
  mode?: string;
  workflowName?: string;
}): RunSynthesis {
  const tickets = input.plan?.tickets ?? [];
  const ticketCount = tickets.length;
  const done = tickets.filter((t) => t.status === "done").length;
  const open = tickets.filter((t) => t.status !== "done").length;
  const stepCount =
    input.stepCount ??
    input.artifacts?.filter((a) => a.kind === "step_text").length ??
    0;

  const highlights: string[] = [];
  if (input.workflowName) {
    highlights.push(`Workflow: ${input.workflowName}`);
  }
  if (stepCount > 0) {
    highlights.push(`${stepCount} agent step(s) completed`);
  }
  if (ticketCount > 0) {
    highlights.push(
      `${ticketCount} ticket(s) on the board (${done} done, ${open} open)`,
    );
  }
  if (input.changeCount > 0) {
    highlights.push(
      `${input.changeCount} file change(s) in isolation (not applied unless you approve)`,
    );
  } else {
    highlights.push("No file changes in the isolated workspace");
  }
  if (input.reviewStatus) {
    highlights.push(
      `Review: ${input.reviewStatus}${input.reviewSummary ? ` — ${truncate(input.reviewSummary, 120)}` : ""}`,
    );
  }
  if (input.gatesOk === true) {
    highlights.push("Deterministic gates passed");
  } else if (input.gatesOk === false) {
    highlights.push("Gates need attention — see evidence report");
  }

  const nextActions: string[] = [];
  if (input.outcome === "changes_ready" || input.changeCount > 0) {
    nextActions.push("Open the full diff and apply when ready");
  }
  if (open > 0 && input.outcome !== "changes_ready") {
    nextActions.push("Start the next queued ticket from the board");
  }
  if (input.outcome === "awaiting_more_cycles") {
    nextActions.push("Continue review / more cycles when ready");
  }
  if (input.outcome === "failed" || input.outcome === "quarantined") {
    nextActions.push("Inspect error, then Retry stage or Force apply");
  }
  if (nextActions.length === 0) {
    nextActions.push("Send another message or start a new run");
  }

  const title = titleFor(input.outcome, input.changeCount, ticketCount, input.mode);
  const summary = buildSummary(input, ticketCount, open);

  const markdown = [
    `## ${title}`,
    "",
    summary,
    "",
    ...highlights.map((h) => `- ${h}`),
    "",
    "**Next**",
    ...nextActions.map((a) => `- ${a}`),
    input.lastText?.trim()
      ? `\n### Latest agent output\n\n${truncate(input.lastText.trim(), 2500)}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  return {
    title,
    summary,
    outcome: input.outcome,
    ticketCount,
    changeCount: input.changeCount,
    reviewStatus: input.reviewStatus,
    stepCount,
    highlights,
    nextActions,
    markdown,
  };
}

export function synthesizeFromBus(
  bus: ArtifactBus,
  input: Omit<Parameters<typeof synthesizeRun>[0], "artifacts" | "stepCount"> & {
    stepCount?: number;
  },
): RunSynthesis {
  return synthesizeRun({
    ...input,
    artifacts: bus.list(),
    stepCount:
      input.stepCount ??
      bus.list().filter((a) => a.kind === "step_text").length,
  });
}

function titleFor(
  outcome: string,
  changeCount: number,
  ticketCount: number,
  mode?: string,
): string {
  if (outcome === "changes_ready") {
    return changeCount === 1
      ? "1 change ready to apply"
      : `${changeCount} changes ready to apply`;
  }
  if (outcome === "applied") return "Changes applied to project";
  if (outcome === "answered") return "Answered (read-only)";
  if (outcome === "no_changes") return "Completed — no file changes";
  if (outcome === "awaiting_more_cycles") return "Paused — continue when ready";
  if (outcome === "failed") return "Run failed";
  if (outcome === "quarantined") return "Apply quarantined";
  if (outcome === "cancelled") return "Run cancelled";
  if (ticketCount > 0 && mode === "plan") return "Plan ready";
  if (ticketCount > 0) return `Workflow complete · ${ticketCount} ticket(s)`;
  return "Run complete";
}

function buildSummary(
  input: {
    userPrompt: string;
    outcome: string;
    changeCount: number;
    reviewStatus?: string;
    workflowName?: string;
  },
  ticketCount: number,
  openTickets: number,
): string {
  const intent = truncate(input.userPrompt.replace(/\s+/g, " ").trim(), 160);
  const parts = [`Request: “${intent}”.`];
  if (input.workflowName) {
    parts.push(`Ran workflow “${input.workflowName}”.`);
  }
  if (ticketCount > 0) {
    parts.push(
      openTickets > 0
        ? `${ticketCount} ticket(s) on the board (${openTickets} still open).`
        : `${ticketCount} ticket(s) on the board (all done).`,
    );
  }
  if (input.changeCount > 0) {
    parts.push(
      `${input.changeCount} file change(s) remain isolated until you apply.`,
    );
  }
  if (input.reviewStatus) {
    parts.push(`Latest review status: ${input.reviewStatus}.`);
  }
  parts.push(`Outcome: ${input.outcome}.`);
  return parts.join(" ");
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + "…";
}
