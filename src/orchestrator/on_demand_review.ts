import { existsSync } from "node:fs";
import { v4 as uuid } from "uuid";
import type {
  AgentSelection,
  ReviewResult,
  RunRecord,
  TimelineEvent,
} from "../types.js";
import type { UniChatStore } from "../store/db.js";
import { loadSettings } from "../settings/store.js";
import {
  normalizeAgentSelection,
  resolveAgentSelection,
} from "../agents/selection.js";
import { getSessionPool } from "./session_pool.js";
import { attachClient } from "./run_control.js";
import { askReviewPrompt, planReviewPrompt } from "./plan.js";
import { parseReviewFromText } from "./gates.js";
import { applyTicketOps } from "./ticket_ops.js";
import { formatSecondOpinionForChat } from "./chat_body.js";

function actorFor(agentId: string): TimelineEvent["actor"] {
  if (agentId === "codex") return "codex";
  if (agentId === "grok") return "grok";
  return "agent";
}

export function isReviewableResponseRun(run: RunRecord): boolean {
  const mode = run.taskContext?.mode;
  return (
    run.state === "completed" &&
    (run.outcome === "answered" || run.outcome === "no_changes") &&
    (mode === "ask" || mode === "plan" || mode === "tickets") &&
    Boolean(run.checkpoint?.lastEditorText?.trim())
  );
}

/**
 * Run the selected reviewer only after the proposer has returned its answer.
 * The reviewer session is sticky for this conversation/model/access posture.
 */
export async function reviewRunResponse(opts: {
  store: UniChatStore;
  dataRoot: string;
  runId: string;
  reviewerSelection?: AgentSelection | null;
  onEvent?: (event: TimelineEvent) => void;
}): Promise<RunRecord> {
  const run = opts.store.getRun(opts.runId);
  if (!run) throw new Error(`Run not found: ${opts.runId}`);
  if (!isReviewableResponseRun(run)) {
    throw new Error(
      `Run does not have a reviewable conversational response (state=${run.state}, outcome=${run.outcome ?? "none"})`,
    );
  }
  if (!run.isolationPath || !existsSync(run.isolationPath)) {
    throw new Error(
      "The review workspace is no longer available. Re-run the question to create a fresh review surface.",
    );
  }

  const settings = loadSettings(opts.dataRoot);
  const conversation = opts.store.getConversation(run.conversationId);
  const selection = normalizeAgentSelection(
    settings,
    opts.reviewerSelection !== undefined
      ? opts.reviewerSelection
      : run.taskContext?.reviewer !== undefined
        ? run.taskContext.reviewer
        : conversation?.reviewer,
    "reviewer",
  );
  if (!selection) {
    throw new Error("Choose a reviewer model before running a review");
  }
  const reviewer = resolveAgentSelection(settings, selection, "reviewer");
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

  emit("review_start", "orchestrator", `${reviewer.name} is reviewing`, {
    chatVisible: false,
    agentId: reviewer.id,
    agentName: reviewer.name,
    selection,
    onDemand: true,
  });

  const binding = await getSessionPool(opts.store).getOrCreate({
    conversationId: run.conversationId,
    role: "reviewer",
    agent: reviewer,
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
    actorFor(reviewer.id),
    `${reviewer.name} reviewer session${binding.reused ? " reused" : " started"}`,
    {
      chatVisible: false,
      agentId: reviewer.id,
      agentName: reviewer.name,
      selection,
      role: "reviewer",
      reused: binding.reused,
      replayed: binding.replayed,
      sessionId: binding.sessionId,
    },
  );

  const proposal = run.checkpoint!.lastEditorText!.trim();
  const mode = run.taskContext?.mode ?? "ask";
  const prompt =
    mode === "plan"
      ? planReviewPrompt(proposal, run.prompt, conversation?.plan ?? null)
      : askReviewPrompt(proposal, run.prompt);
  const output = await binding.client.prompt(prompt);
  const expectedTree = run.resultTreeId || run.baselineId || "read-only";
  const review: ReviewResult = parseReviewFromText(output.text, expectedTree, {
    requireTreeBinding: false,
  });

  if (mode === "plan" && conversation?.plan) {
    const revised = applyTicketOps(conversation.plan, output.text, "plan_draft");
    opts.store.updateConversationMeta(run.conversationId, {
      reviewer: selection,
      plan: {
        ...revised.plan,
        reviewNotes: review.summary || output.text.slice(0, 2000),
        reviewFindings: review.findings,
        approvalStatus: "draft",
        updatedAt: new Date().toISOString(),
      },
    });
  } else {
    opts.store.updateConversationMeta(run.conversationId, {
      reviewer: selection,
    });
  }

  run.taskContext = {
    ...(run.taskContext ?? { userIntent: run.prompt, mode }),
    reviewer: selection,
  };
  const reviewedAt = new Date().toISOString();
  run.checkpoint = {
    ...(run.checkpoint ?? { stage: "c7_outcome" }),
    stage: "c7_outcome",
    taskContext: run.taskContext,
    reviewAvailable: true,
    reviewCount: (run.checkpoint?.reviewCount ?? 0) + 1,
    reviewedAt,
    reviewedBy: selection,
    reviewSummary: review.summary,
  };
  opts.store.updateRun(run);

  const chatBody = formatSecondOpinionForChat(output.text, review);
  emit(
    "review_done",
    actorFor(reviewer.id),
    `${review.status}: ${review.summary || "Review complete"}`,
    {
      chatVisible: false,
      agentId: reviewer.id,
      agentName: reviewer.name,
      selection,
      review,
      fullText: output.text,
      onDemand: true,
    },
  );
  emit(
    "review_reply",
    actorFor(reviewer.id),
    chatBody.slice(0, 500) || "Review complete",
    {
      chatVisible: true,
      agentId: reviewer.id,
      agentName: reviewer.name,
      selection,
      review,
      fullText: chatBody,
      onDemand: true,
    },
  );
  return run;
}
