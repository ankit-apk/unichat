import { existsSync } from "node:fs";
import { v4 as uuid } from "uuid";
import type { AgentSelection, RunRecord, TimelineEvent } from "../types.js";
import type { UniChatStore } from "../store/db.js";
import { loadSettings } from "../settings/store.js";
import {
  normalizeAgentSelection,
  resolveAgentSelection,
} from "../agents/selection.js";
import { getSessionPool } from "./session_pool.js";
import { attachClient } from "./run_control.js";
import {
  createTicketsPrompt,
  parsePlanFromText,
  planHasExecutorTickets,
  ticketHasExecutionPacket,
} from "./plan.js";
import { stripStructuredPayload } from "./chat_body.js";

function actorFor(agentId: string): TimelineEvent["actor"] {
  if (agentId === "codex") return "codex";
  if (agentId === "grok") return "grok";
  return "agent";
}

export function isCreateTicketsRun(run: RunRecord): boolean {
  const mode = run.taskContext?.mode;
  return (
    run.state === "completed" &&
    (run.outcome === "answered" || run.outcome === "no_changes") &&
    mode === "plan" &&
    Boolean(run.checkpoint?.lastEditorText?.trim())
  );
}

/**
 * Turn a completed prose plan into executor packets on the conversation board.
 * Reuses the sticky read-only proposer session in the same isolation.
 */
export async function createTicketsFromPlan(opts: {
  store: UniChatStore;
  dataRoot: string;
  runId: string;
  proposerSelection?: AgentSelection | null;
  onEvent?: (event: TimelineEvent) => void;
}): Promise<RunRecord> {
  const run = opts.store.getRun(opts.runId);
  if (!run) throw new Error(`Run not found: ${opts.runId}`);
  if (!isCreateTicketsRun(run)) {
    throw new Error(
      `Run cannot mint tickets (state=${run.state}, mode=${run.taskContext?.mode ?? "none"})`,
    );
  }
  if (!run.isolationPath || !existsSync(run.isolationPath)) {
    throw new Error(
      "The plan workspace is no longer available. Re-run Plan to create a fresh isolation.",
    );
  }

  const settings = loadSettings(opts.dataRoot);
  const conversation = opts.store.getConversation(run.conversationId);
  const selection = normalizeAgentSelection(
    settings,
    opts.proposerSelection !== undefined
      ? opts.proposerSelection
      : run.taskContext?.proposer !== undefined
        ? run.taskContext.proposer
        : conversation?.proposer,
    "proposer",
  );
  if (!selection) {
    throw new Error("Choose a model before creating tickets");
  }
  const proposer = resolveAgentSelection(settings, selection, "primary");
  const emit = (
    kind: string,
    actor: TimelineEvent["actor"],
    summary: string,
    payload?: unknown,
  ) => {
    const event: TimelineEvent = {
      id: uuid(),
      conversationId: run.conversationId,
      runId: run.id,
      roundId: run.currentRound || undefined,
      kind,
      actor,
      summary,
      payload,
      createdAt: new Date().toISOString(),
    };
    opts.store.addTimeline(event);
    opts.onEvent?.(event);
  };

  emit("ticket_progress", "orchestrator", `${proposer.name} is creating tickets`, {
    chatVisible: true,
    agentId: proposer.id,
    agentName: proposer.name,
    selection,
  });

  const binding = await getSessionPool(opts.store).getOrCreate({
    conversationId: run.conversationId,
    role: "editor",
    agent: proposer,
    cwd: run.isolationPath,
    autoApprovePermissions: true,
    runId: run.id,
    dataRoot: opts.dataRoot,
    sandboxMode: "reviewer",
    workspaceAccess: "read-only",
  });
  attachClient(run.id, binding.client);
  emit(
    "agent_session",
    actorFor(proposer.id),
    `${proposer.name} ticket session${binding.reused ? " reused" : " started"}`,
    {
      chatVisible: false,
      agentId: proposer.id,
      agentName: proposer.name,
      selection,
      role: "editor",
      reused: binding.reused,
      replayed: binding.replayed,
      sessionId: binding.sessionId,
    },
  );

  const planText = run.checkpoint!.lastEditorText!.trim();
  const baselineId = run.resultTreeId || run.baselineId || "read-only";
  const prompt = createTicketsPrompt(
    run.prompt,
    planText,
    baselineId,
    conversation?.plan ?? null,
  );
  const output = await binding.client.prompt(prompt);
  const parsed = parsePlanFromText(output.text);
  const tickets = parsed.tickets.map((ticket) => {
    const execution = ticket.execution;
    if (!execution) return ticket;
    const fileChanges = execution.fileChanges ?? [];
    return {
      ...ticket,
      execution: {
        ...execution,
        baselineId: execution.baselineId || baselineId,
        researchComplete:
          execution.researchComplete || fileChanges.length > 0,
      },
    };
  });
  if (!tickets.some(ticketHasExecutionPacket)) {
    throw new Error(
      "Ticket creation did not produce executor packets (path + intended edit). Try Create tickets again.",
    );
  }

  const now = new Date().toISOString();
  const existing = conversation?.plan;
  const plan = {
    goals: parsed.goals.length ? parsed.goals : existing?.goals ?? [],
    risks: parsed.risks.length ? parsed.risks : existing?.risks ?? [],
    steps: parsed.steps.length ? parsed.steps : existing?.steps ?? [],
    openQuestions:
      parsed.openQuestions.length
        ? parsed.openQuestions
        : existing?.openQuestions ?? [],
    tickets,
    rawText: output.text,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    approvalStatus: "draft" as const,
  };

  opts.store.updateConversationMeta(run.conversationId, { plan });
  run.checkpoint = {
    ...(run.checkpoint ?? { stage: "c7_outcome" }),
    stage: "c7_outcome",
    lastEditorText: planText,
    reviewAvailable: true,
    ticketsAvailable: true,
    ticketsReady: planHasExecutorTickets(plan),
    taskContext: run.taskContext,
  };
  opts.store.updateRun(run);

  const chatBody =
    stripStructuredPayload(output.text) ||
    `Created ${tickets.length} ticket${tickets.length === 1 ? "" : "s"}. Open Tickets, then Execute when you are ready.`;
  emit(
    "plan_ready",
    "system",
    `Tickets ready · ${tickets.length} packet(s) — Execute when you want isolation work`,
    { chatVisible: true, plan, needsApproval: false },
  );
  emit(
    "final_reply",
    actorFor(proposer.id),
    chatBody.slice(0, 2000) || "Tickets created",
    {
      chatVisible: true,
      agentId: proposer.id,
      agentName: proposer.name,
      selection,
      fullText: chatBody,
      plan,
    },
  );
  return run;
}
