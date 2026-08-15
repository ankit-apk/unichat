/**
 * Align pipeline orchestrator: isolate → edit → test → Codex RO review →
 * revise loop → verify → await approval → journaled apply.
 * Invariant: review concrete isolation state + patch hashes, not plans.
 */
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { v4 as uuid } from "uuid";
import type {
  AgentConfig,
  AgentSelection,
  BaselineMode,
  ConversationMode,
  ReviewResult,
  RunCheckpoint,
  RunRecord,
  TimelineEvent,
  WorkspaceRoot,
} from "../types.js";
import { UniChatStore } from "../store/db.js";
import { createIsolation } from "../workspace/isolation.js";
import { scanInventory, computeTreeId } from "../workspace/inventory.js";
import { loadPolicy } from "../workspace/policy.js";
import {
  buildPatchBundle,
  writePatchBundle,
  summarizeBundle,
} from "../patch/bundle.js";
import { applyPatchBundle } from "../apply/journal.js";
import { AcpClient, reduceReplayToEntities } from "../acp/client.js";
import { getAgent } from "../acp/registry.js";
import { evaluateGates, needsRevision, parseReviewFromText } from "./gates.js";
import { runTestsInIsolation } from "./tests.js";
import { loadSettings, resolvePipelineAgents } from "../settings/store.js";
import {
  defaultAgentSelection,
  normalizeAgentSelection,
  resolveAgentSelection,
} from "../agents/selection.js";
import { decideReviewHandoff, isTransientAgentError } from "./handoff.js";
import { getSessionPool } from "./session_pool.js";
import { BlobStore } from "../workspace/blobs.js";
import {
  askPromptWithBoard,
  askReviewPrompt,
  clarifyPrompt,
  implementTicketPrompt,
  markTicket,
  nextQueuedTicket,
  parsePlanFromText,
  planPrompt,
  planReviewPrompt,
  ticketsModePrompt,
  withTicketAwareness,
} from "./plan.js";
import {
  describeModeForTimeline,
  inferSpineMode,
  isReadOnlyMode,
  normalizeConversationMode,
  planIsApproved,
  ticketPolicyForMode,
} from "./modes.js";
import {
  adHocTicketPlan,
  applyTicketOps,
} from "./ticket_ops.js";
import {
  baselinePathForWorkDir,
  loadBaselineInventory,
  saveBaselineInventory,
} from "../workspace/baseline_persist.js";
import {
  attachClient,
  isCancelled,
  registerActiveRun,
  unregisterActiveRun,
} from "./run_control.js";
import { isPermissionTimeoutError } from "../permissions/queue.js";
import { ArtifactBus } from "./artifacts.js";
import { synthesizeRun } from "./synthesis.js";
import { buildEvidenceReport, writeEvidenceReport } from "./evidence.js";
import { wrapProductPrompt } from "./agent_context/index.js";
import {
  describeControlPlan,
  missionStageFromRunState,
  missionLabel,
} from "./control_plan.js";

function agentTimelineActor(agentId: string): TimelineEvent["actor"] {
  if (agentId === "codex") return "codex";
  if (agentId === "grok") return "grok";
  return "agent";
}

function resetTicket(
  store: UniChatStore,
  conversationId: string,
  ticketId: string | undefined,
  status: import("../types.js").PlanTicket["status"],
  activity: string,
): void {
  if (!ticketId) return;
  const conv = store.getConversation(conversationId);
  const plan = conv?.plan;
  if (!plan) return;
  const existing = plan.tickets.find((t) => t.id === ticketId);
  if (!existing) return;
  if (existing.status !== "in_progress" && existing.status !== "review") return;
  const updated = markTicket(plan, ticketId, status, activity);
  store.updateConversationMeta(conversationId, { plan: updated });
}

function promoteTicketToDone(
  store: UniChatStore,
  conversationId: string,
  ticketId: string | undefined,
  runId: string,
): void {
  if (!ticketId) return;
  const conv = store.getConversation(conversationId);
  const plan = conv?.plan;
  if (!plan) return;
  const t = plan.tickets.find((x) => x.id === ticketId);
  if (!t) return;
  if (t.status === "done") return;
  const updated = markTicket(plan, ticketId, "done", "Applied", runId);
  store.updateConversationMeta(conversationId, { plan: updated });
}

/**
 * Shared success path for full-bundle apply: outcome, ticket → done, clear epoch.
 * Selective apply should pass fullBundle=false (keep ticket in review + epoch).
 */
export function finalizeSuccessfulApply(
  store: UniChatStore,
  run: RunRecord,
  opts?: { fullBundle?: boolean },
): void {
  const fullBundle = opts?.fullBundle !== false;
  run.state = "completed";
  run.outcome = "applied";
  run.error = undefined;
  store.updateRun(run);
  if (!fullBundle) return;
  const tid =
    run.taskContext?.ticketId || run.checkpoint?.taskContext?.ticketId;
  if (tid) promoteTicketToDone(store, run.conversationId, tid, run.id);
  store.clearConversationEpoch(run.conversationId);
}

export interface RunOptions {
  store: UniChatStore;
  dataRoot: string;
  conversationId: string;
  destinationRoot: string;
  roots?: WorkspaceRoot[];
  baselineMode?: BaselineMode;
  prompt: string;
  testCommand?: string;
  maxRounds?: number;
  autoApply?: boolean;
  autoApprovePermissions?: boolean;
  editorAgent?: AgentConfig;
  reviewerAgent?: AgentConfig | null;
  /** Conversation-level proposer/model selection. */
  proposerSelection?: AgentSelection;
  /** Conversation-level reviewer/model selection; null disables optional review. */
  reviewerSelection?: AgentSelection | null;
  /** auto | ask | plan | tickets | execute | workflow (+ legacy change/implement/full/fast) */
  mode?: ConversationMode;
  /** Skip second-agent review (advanced; was "fast") */
  skipReview?: boolean;
  /** When mode=execute, optional specific ticket id. */
  ticketId?: string;
  /** Ask clarifying questions before edit/plan when request is ambiguous. */
  clarifyFirst?: boolean;
  /** After plan draft, run second agent RO critique. */
  reviewPlanWithSecondAgent?: boolean;
  /** After ask answer, run second agent RO critique. */
  reviewAskWithSecondAgent?: boolean;
  /** Skip live agents — for offline unit tests */
  dryRun?: boolean;
  /** Force new ACP sessions (e.g. after /reset already cleared pool). */
  forceNewSessions?: boolean;
  /**
   * Resume a failed run from a stage instead of starting over.
   * When set, reuses isolation/patch from the prior run when possible.
   */
  resumeFrom?: {
    runId: string;
    stage: "editor" | "review" | "full";
  };
  onEvent?: (ev: TimelineEvent) => void;
}

type IsoBundle = Awaited<ReturnType<typeof createIsolation>>;

export async function executeAlignRun(opts: RunOptions): Promise<RunRecord> {
  const runId = opts.resumeFrom?.runId ?? uuid();
  const now = new Date().toISOString();
  const maxRounds = opts.maxRounds ?? 5;
  const workDir = path.join(opts.dataRoot, "runs", runId);
  await mkdir(workDir, { recursive: true });

  let run = opts.resumeFrom
    ? opts.store.getRun(opts.resumeFrom.runId)
    : null;

  if (opts.resumeFrom && !run) {
    throw new Error(`Resume run not found: ${opts.resumeFrom.runId}`);
  }

  if (!run) {
    run = {
      id: runId,
      conversationId: opts.conversationId,
      state: "created",
      baselineMode: opts.baselineMode ?? "include_local",
      destinationRoot: path.resolve(opts.destinationRoot),
      prompt: opts.prompt,
      testCommand: opts.testCommand,
      maxRounds,
      currentRound: 0,
      autoApply: opts.autoApply ?? false,
      createdAt: now,
      updatedAt: now,
    };
    opts.store.createRun(run);
  } else {
    // Resume: refresh prompt/state
    run.prompt = opts.prompt || run.prompt;
    run.state = "created";
    run.error = undefined;
    run.maxRounds = maxRounds;
    opts.store.updateRun(run);
  }

  const emit = (
    kind: string,
    actor: TimelineEvent["actor"],
    summary: string,
    payload?: unknown,
  ) => {
    const ev: TimelineEvent = {
      id: uuid(),
      conversationId: opts.conversationId,
      runId: run!.id,
      roundId: run!.currentRound || undefined,
      kind,
      actor,
      summary,
      payload,
      createdAt: new Date().toISOString(),
    };
    opts.store.addTimeline(ev);
    opts.onEvent?.(ev);
  };

  const setCheckpoint = (cp: Partial<RunCheckpoint> & { stage: RunCheckpoint["stage"] }) => {
    run!.checkpoint = {
      ...(run!.checkpoint ?? { stage: cp.stage }),
      ...cp,
      workDir,
      isolationPath: cp.isolationPath ?? run!.isolationPath,
      baselineId: cp.baselineId ?? run!.baselineId,
      resultTreeId: cp.resultTreeId ?? run!.resultTreeId,
      patchBundlePath: cp.patchBundlePath ?? run!.patchBundlePath,
    };
    opts.store.updateRun(run!);
  };

  if (!opts.resumeFrom) {
    emit("user_prompt", "user", opts.prompt);
  } else {
    emit(
      "retry_start",
      "system",
      `Retrying from stage=${opts.resumeFrom.stage}`,
      { stage: opts.resumeFrom.stage, priorRunId: opts.resumeFrom.runId },
    );
  }

  let lastReviewSummary = run.checkpoint?.lastReviewSummary ?? "";
  let lastGrokText = run.checkpoint?.lastEditorText ?? "";
  const stageStart =
    opts.resumeFrom?.stage === "review"
      ? "review"
      : opts.resumeFrom?.stage === "editor"
        ? "editor"
        : "full";

  registerActiveRun(run.id, opts.conversationId);
  try {
    // --- Agents ---
    const settingsEarly = loadSettings(opts.dataRoot);
    let runMode: ConversationMode = normalizeConversationMode(
      opts.mode ||
        opts.store.getConversation(opts.conversationId)?.mode ||
        settingsEarly.pipeline.defaultMode ||
        "auto",
    );
    // Fast path: execute without second harness
    if (opts.mode === "fast" || String(opts.mode).toLowerCase() === "fast") {
      runMode = "execute";
      opts.skipReview = true;
    }
    if (runMode === "auto") {
      runMode = inferSpineMode(opts.prompt);
      emit("mode", "orchestrator", `Auto routed to ${runMode}`, {
        mode: runMode,
        chatVisible: true,
      });
    }

    let primary: AgentConfig;
    let reviewer: AgentConfig | null;
    let proposerSelection: AgentSelection;
    let reviewerSelection: AgentSelection | null;
    try {
      const conversation = opts.store.getConversation(opts.conversationId);
      proposerSelection =
        normalizeAgentSelection(
          settingsEarly,
          opts.proposerSelection ??
            run.taskContext?.proposer ??
            conversation?.proposer,
          "proposer",
        ) ??
        defaultAgentSelection(settingsEarly, "proposer")!;
      reviewerSelection = normalizeAgentSelection(
        settingsEarly,
        opts.reviewerSelection !== undefined
          ? opts.reviewerSelection
          : run.taskContext?.reviewer !== undefined
            ? run.taskContext.reviewer
            : conversation?.reviewer,
        "reviewer",
      );
      primary =
        opts.editorAgent ??
        resolveAgentSelection(settingsEarly, proposerSelection, "primary");
      reviewer =
        opts.reviewerAgent !== undefined
          ? opts.reviewerAgent
          : reviewerSelection
            ? resolveAgentSelection(
                settingsEarly,
                reviewerSelection,
                "reviewer",
              )
            : null;
    } catch {
      primary = opts.editorAgent ?? getAgent("grok");
      reviewer =
        opts.reviewerAgent !== undefined
          ? opts.reviewerAgent
          : getAgent("codex");
      proposerSelection =
        opts.proposerSelection ?? { agentId: primary.id };
      reviewerSelection = reviewer
        ? opts.reviewerSelection ?? { agentId: reviewer.id }
        : null;
    }

    const useSecond =
      settingsEarly.pipeline.useSecondHarness !== false && Boolean(reviewer);
    const skipReview =
      opts.skipReview === true ||
      settingsEarly.pipeline.skipReviewDefault === true ||
      isReadOnlyMode(runMode);

    emit("mode", "orchestrator", describeModeForTimeline(runMode), {
      mode: runMode,
      chatVisible: true,
    });

    // Execute: optional skip second-agent concrete review
    if (runMode === "execute" && (skipReview || !useSecond)) {
      reviewer = null;
      if (skipReview) {
        emit(
          "mode",
          "orchestrator",
          "Execute without second-harness review",
          { mode: "execute", skipReview: true, chatVisible: false },
        );
      }
    }

    // Execute: one ticket from board (or ad-hoc single ticket)
    let implementTicket = null as
      | import("../types.js").PlanTicket
      | null;
    let conversationPlan =
      opts.store.getConversation(opts.conversationId)?.plan ?? null;
    if (runMode === "execute") {
      // Freeform execute with no board → ad-hoc approved ticket
      if (!conversationPlan?.tickets?.length && !opts.ticketId) {
        conversationPlan = adHocTicketPlan(opts.prompt);
        opts.store.updateConversationMeta(opts.conversationId, {
          plan: conversationPlan,
        });
        emit(
          "plan_ready",
          "system",
          "Ad-hoc ticket created for Execute (auto-approved)",
          { chatVisible: true, plan: conversationPlan, adHoc: true },
        );
      }
      if (!conversationPlan?.tickets?.length) {
        run.state = "failed";
        run.outcome = "failed";
        run.error =
          "No tickets — use Plan to create a board, or describe work in Execute";
        opts.store.updateRun(run);
        emit("failed", "system", run.error, { chatVisible: true });
        return run;
      }
      // Resume: reuse the ticket from the prior run's taskContext if available
      const resumeTicketId =
        opts.resumeFrom && run.taskContext?.ticketId
          ? run.taskContext.ticketId
          : run.checkpoint?.taskContext?.ticketId;
      if (resumeTicketId) {
        implementTicket =
          conversationPlan.tickets.find((t) => t.id === resumeTicketId) || null;
      }
      if (!implementTicket) {
        implementTicket =
          (opts.ticketId
            ? conversationPlan.tickets.find((t) => t.id === opts.ticketId)
            : undefined) ||
          nextQueuedTicket(conversationPlan) ||
          null;
      }
      // Soft warn if multi-ticket draft and not approved — still allow explicit Run
      if (
        conversationPlan.tickets.length > 1 &&
        !planIsApproved(conversationPlan) &&
        !opts.ticketId
      ) {
        emit(
          "mode",
          "orchestrator",
          "Plan is still draft — Approve in Tickets for a clean board, continuing anyway",
          { chatVisible: true, approvalStatus: conversationPlan.approvalStatus },
        );
      }

      // Block starting a *new* ticket while another is awaiting apply (review).
      // Reusing the same isolation for ticket B would make patches cumulative and
      // cause apply conflicts / wrong ticket promotion.
      const reviewTickets = conversationPlan.tickets.filter(
        (t) => t.status === "review",
      );
      if (
        reviewTickets.length &&
        (!implementTicket ||
          !reviewTickets.some((t) => t.id === implementTicket!.id))
      ) {
        const ids = reviewTickets.map((t) => t.id).join(", ");
        run.state = "failed";
        run.outcome = "failed";
        run.error =
          `Ticket(s) ${ids} await apply (status=review). Apply or discard those changes before starting another ticket.`;
        opts.store.updateRun(run);
        emit("failed", "system", run.error, { chatVisible: true });
        return run;
      }

      // Reclaim abandoned in_progress only (never steal review = ready-to-apply)
      if (!implementTicket) {
        const stale = conversationPlan.tickets.find(
          (t) => t.status === "in_progress",
        );
        if (stale) {
          conversationPlan = markTicket(
            conversationPlan,
            stale.id,
            "queued",
            "Reclaimed stale in_progress for retry",
            run.id,
          );
          opts.store.updateConversationMeta(opts.conversationId, {
            plan: conversationPlan,
          });
          implementTicket =
            conversationPlan.tickets.find((t) => t.id === stale.id) || null;
        }
      }
      if (!implementTicket) {
        const anyPending = conversationPlan.tickets.some(
          (t) => t.status !== "done",
        );
        if (anyPending) {
          const pending = conversationPlan.tickets
            .filter((t) => t.status !== "done")
            .map((t) => `${t.id}(${t.status})`)
            .join(", ");
          run.state = "completed";
          run.outcome = "answered";
          opts.store.updateRun(run);
          emit(
            "final_reply",
            "system",
            `Tickets pending but none queued/blocked: ${pending}. Apply review tickets or reset a ticket to queued to continue.`,
            {
              fullText: `Tickets pending but none queued/blocked: ${pending}`,
              chatVisible: true,
              outcome: "answered",
            },
          );
          return run;
        }
        run.state = "completed";
        run.outcome = "answered";
        opts.store.updateRun(run);
        emit("final_reply", "system", "All plan tickets are done.", {
          fullText: "All plan tickets are done.",
          chatVisible: true,
          outcome: "answered",
        });
        return run;
      }
      conversationPlan = markTicket(
        conversationPlan,
        implementTicket.id,
        "in_progress",
        `Starting ticket ${implementTicket.id}`,
        run.id,
      );
      opts.store.updateConversationMeta(opts.conversationId, {
        plan: conversationPlan,
      });
      emit(
        "ticket_progress",
        "orchestrator",
        `Working on ticket ${implementTicket.id}: ${implementTicket.title}`,
        {
          chatVisible: true,
          ticket: implementTicket,
          plan: conversationPlan,
        },
      );
    }

    // Full task context for ALL agent prompts (never pass only "do")
    run.taskContext = {
      ...(run.taskContext ?? {}),
      userIntent: opts.prompt,
      mode: runMode,
      ticketId: implementTicket?.id,
      ticketTitle: implementTicket?.title,
      ticketDescription: implementTicket?.description,
      planGoals: conversationPlan?.goals,
      acceptanceNotes: implementTicket
        ? `Implement ONLY ticket ${implementTicket.id}: ${implementTicket.title}. Acceptance: ${implementTicket.description}`
        : undefined,
      lastReviewFeedback: run.checkpoint?.lastReviewSummary,
      proposer: proposerSelection,
      reviewer: reviewerSelection,
    };
    opts.store.updateRun(run);

    // --- Isolation / epoch reuse ---
    run.state = "isolating";
    opts.store.updateRun(run);

    let iso: IsoBundle;
    const dest = path.resolve(opts.destinationRoot);
    const mode = opts.baselineMode ?? run.baselineMode;
    const epoch = opts.store.getConversationEpoch(opts.conversationId);
    // One stable isolation epoch per conversation keeps ACP cwd/session identity
    // stable across turns. Read-only modes use an RO sandbox and RO ACP root;
    // Execute receives a separate RW session for the same cwd.
    const mutateMode = runMode === "execute";
    const canReuseEpoch =
      !opts.forceNewSessions &&
      !!epoch &&
      epoch.destinationRoot === dest &&
      epoch.baselineMode === mode &&
      existsSync(epoch.isolationPath);

    // Blob store + immutable baseline live under epoch.workDir forever for this epoch.
    const resolveBlobRoot = (wd: string, explicit?: string) =>
      explicit || path.join(wd, "blobs");

    async function loadImmutableBaseline(
      isoPath: string,
      wd: string,
      baselineIdHint?: string,
      invPath?: string,
    ): Promise<import("../types.js").Inventory> {
      const file = invPath || baselinePathForWorkDir(wd);
      const loaded = await loadBaselineInventory(file);
      if (loaded) return loaded;
      // First-time only: scan isolation when it is still pristine (caller guarantees)
      const policy = loadPolicy(isoPath);
      const blobStore = new BlobStore(resolveBlobRoot(wd));
      await blobStore.init();
      const scanned = await scanInventory(isoPath, policy, blobStore, {
        storeBlobs: true,
      });
      if (baselineIdHint) scanned.baselineId = baselineIdHint;
      await saveBaselineInventory(wd, scanned);
      return scanned;
    }

    // Resume review/editor: must have isolation + immutable baseline file
    if (
      (stageStart === "review" || stageStart === "editor") &&
      run.isolationPath &&
      existsSync(run.isolationPath)
    ) {
      const policy = loadPolicy(run.isolationPath);
      const epochWd =
        epoch?.isolationPath === run.isolationPath ? epoch.workDir : undefined;
      const wd = epochWd || run.checkpoint?.workDir || workDir;
      const blobRoot = resolveBlobRoot(
        wd,
        epoch?.blobRoot || run.checkpoint?.blobRoot,
      );
      const blobStore = new BlobStore(blobRoot);
      await blobStore.init();
      const invPath =
        run.checkpoint?.baselineInventoryPath ||
        epoch?.baselineInventoryPath ||
        baselinePathForWorkDir(wd);
      let baseline = await loadBaselineInventory(invPath);
      if (!baseline) {
        // Last resort: if no saved baseline, use empty-of-current only for safety
        // re-scan would zero-diff; refuse and fail clearly
        throw new Error(
          `Missing immutable baseline inventory at ${invPath}; cannot rebuild patch safely`,
        );
      }
      iso = {
        isolationPath: run.isolationPath,
        baseline,
        policy,
        mode,
        destinationRoot: dest,
        blobStore,
        metaPath: path.join(wd, "isolation-meta.json"),
      };
      setCheckpoint({
        stage: "c1_isolation",
        isolationPath: run.isolationPath,
        baselineId: baseline.baselineId,
        baselineInventoryPath: invPath,
        blobRoot,
        workDir: wd,
        retryable: true,
        retryStage: "editor",
        taskContext: run.taskContext,
      });
      emit(
        "isolation_reused",
        "system",
        `Reusing isolation for stage=${stageStart} (immutable baseline)`,
        { isolationPath: run.isolationPath, sessionSticky: true, blobRoot },
      );
    } else if (
      canReuseEpoch &&
      epoch &&
      existsSync(epoch.isolationPath) &&
      stageStart === "full"
    ) {
      const policy = loadPolicy(epoch.isolationPath);
      const blobRoot = resolveBlobRoot(epoch.workDir, epoch.blobRoot);
      const blobStore = new BlobStore(blobRoot);
      await blobStore.init();
      const invPath =
        epoch.baselineInventoryPath || baselinePathForWorkDir(epoch.workDir);
      let baseline = await loadBaselineInventory(invPath);
      if (!baseline) {
        // Never re-scan a possibly dirty isolation as "immutable" baseline
        throw new Error(
          `Missing immutable baseline inventory at ${invPath}; cannot reuse epoch safely. Use /reset or forceNewSessions.`,
        );
      }
      iso = {
        isolationPath: epoch.isolationPath,
        baseline,
        policy,
        mode,
        destinationRoot: dest,
        blobStore,
        metaPath: path.join(epoch.workDir, "isolation-meta.json"),
      };
      run.isolationPath = iso.isolationPath;
      run.baselineId = baseline.baselineId;
      opts.store.updateRun(run);
      setCheckpoint({
        stage: "c1_isolation",
        isolationPath: iso.isolationPath,
        baselineId: baseline.baselineId,
        baselineInventoryPath: invPath,
        blobRoot,
        workDir: epoch.workDir,
        retryable: true,
        retryStage: "full",
        taskContext: run.taskContext,
      });
      emit(
        "isolation_reused",
        "system",
        `Epoch isolation reused gen=${epoch.generation} (sticky + immutable baseline)`,
        {
          isolationPath: iso.isolationPath,
          generation: epoch.generation,
          sessionSticky: true,
          blobRoot,
        },
      );
    } else {
      iso = await createIsolation({
        destinationRoot: dest,
        mode,
        workDir,
      });
      const invPath = await saveBaselineInventory(workDir, iso.baseline);
      const blobRoot = path.join(workDir, "blobs");
      run.isolationPath = iso.isolationPath;
      run.baselineId = iso.baseline.baselineId;
      opts.store.updateRun(run);
      const prevGen = epoch?.generation ?? 0;
      opts.store.setConversationEpoch({
        conversationId: opts.conversationId,
        destinationRoot: dest,
        baselineMode: mode,
        isolationPath: iso.isolationPath,
        baselineId: iso.baseline.baselineId,
        workDir,
        baselineInventoryPath: invPath,
        blobRoot,
        generation: prevGen + 1,
        updatedAt: new Date().toISOString(),
      });
      setCheckpoint({
        stage: "c1_isolation",
        isolationPath: iso.isolationPath,
        baselineId: iso.baseline.baselineId,
        baselineInventoryPath: invPath,
        blobRoot,
        workDir,
        retryable: true,
        retryStage: "full",
        taskContext: run.taskContext,
      });
      emit(
        "isolated",
        "system",
        `Isolation ready baseline=${iso.baseline.baselineId.slice(0, 12)} mode=${mode}`,
        {
          isolationPath: iso.isolationPath,
          baselineId: iso.baseline.baselineId,
          blobRoot,
          stickyEpoch: true,
          readOnlySeat: !mutateMode,
        },
      );
    }

    if (opts.dryRun) {
      run.state = "completed";
      run.resultTreeId = iso.baseline.baselineId;
      opts.store.updateRun(run);
      emit("dry_run", "system", "Dry run: isolation only");
      return run;
    }

    const pool = getSessionPool(opts.store);
    const forceNew = Boolean(opts.forceNewSessions);

    const primaryReadOnly = isReadOnlyMode(runMode);
    const primaryRole = "editor" as const;

    // Editor session (sticky within cwd)
    const editorBind = await pool.getOrCreate({
      conversationId: opts.conversationId,
      role: primaryRole,
      agent: primary,
      cwd: iso.isolationPath,
      autoApprovePermissions: opts.autoApprovePermissions ?? false,
      runId: run.id,
      forceNew,
      dataRoot: opts.dataRoot,
      sandboxMode: primaryReadOnly ? "reviewer" : "editor",
      workspaceAccess: primaryReadOnly ? "read-only" : "read-write",
    });
    const editorClient = editorBind.client;
    attachClient(run.id, editorClient);
    emit(
      "agent_session",
      agentTimelineActor(primary.id),
      `${primary.name} session ${editorBind.sessionId}${editorBind.reused ? " (reused)" : ""}`,
      {
        reused: editorBind.reused,
        replayed: editorBind.replayed,
        agentId: primary.id,
        role: "proposer",
        access: primaryReadOnly ? "read-only" : "read-write",
        selection: proposerSelection,
      },
    );

    let reviewerClient: AcpClient | null = null;
    const startRound =
      stageStart === "review" && run.currentRound > 0 ? run.currentRound : 1;

    for (let round = startRound; round <= maxRounds; round++) {
      if (isCancelled(run.id)) {
        run.state = "cancelled";
        run.outcome = "cancelled";
        run.error = "Cancelled by user";
        opts.store.updateRun(run);
        emit("cancelled", "system", "Run cancelled", {
          chatVisible: true,
          outcome: "cancelled",
        });
        if (runMode === "execute") {
          resetTicket(opts.store, opts.conversationId, implementTicket?.id, "queued", "Cancelled — re-queued");
        }
        return run;
      }
      run.currentRound = round;
      run.state = round === 1 ? "editing" : "revising";
      opts.store.updateRun(run);

      // --- Editor (skip if resuming review only on first entry) ---
      const skipEditor =
        stageStart === "review" &&
        round === startRound &&
        Boolean(lastGrokText) &&
        Boolean(run.patchBundlePath);

      let clarifyTurn = false;
      if (!skipEditor) {
        let editPrompt: string;
        const settingsPipe = loadSettings(opts.dataRoot).pipeline;
        const wantClarify =
          (opts.clarifyFirst ?? settingsPipe.clarifyFirst) &&
          round === 1 &&
          stageStart === "full" &&
          (runMode === "execute" || runMode === "plan") &&
          !run.taskContext?.clarifications &&
          !looksAlreadyClarified(opts.prompt);

        if (wantClarify) {
          clarifyTurn = true;
          editPrompt = clarifyPrompt(opts.prompt, runMode);
        } else if (runMode === "plan" && round === 1) {
          editPrompt = planPrompt(opts.prompt, conversationPlan);
        } else if (runMode === "tickets" && round === 1) {
          editPrompt = ticketsModePrompt(opts.prompt, conversationPlan);
        } else if (runMode === "ask" && round === 1) {
          editPrompt = askPromptWithBoard(
            opts.prompt,
            iso.baseline.baselineId,
            conversationPlan,
          );
        } else if (runMode === "execute" && implementTicket && round === 1) {
          editPrompt = implementTicketPrompt(
            opts.prompt,
            implementTicket,
            conversationPlan!,
          );
        } else if (round === 1 && stageStart !== "editor") {
          editPrompt = withTicketAwareness(
            buildPrimaryPrompt(opts.prompt, iso.baseline.baselineId),
            conversationPlan,
            runMode,
          );
        } else {
          const continueHint =
            run.checkpoint?.errorClass === "permission_timeout"
              ? "A previous permission request timed out or was delayed. The isolation workspace is PRESERVED with any work already done. Continue from the current files — do NOT restart the task from scratch or undo completed work. Re-request any tools you still need."
              : lastReviewSummary ||
                run.taskContext?.lastReviewFeedback ||
                "Continue the task from the current isolation workspace.";
          editPrompt = withTicketAwareness(
            buildRevisionPrompt(
              opts.prompt,
              continueHint,
              run.taskContext,
            ),
            conversationPlan,
            runMode,
          );
        }

        const startVerb =
          runMode === "ask"
            ? "answering"
            : runMode === "plan"
              ? "planning"
              : runMode === "tickets"
                ? "updating board"
                : "editing";
        emit(
          "edit_start",
          "orchestrator",
          `Round ${round}: ${primary.name} ${startVerb}`,
          {
            mode: runMode,
            verb: startVerb,
            agentName: primary.name,
            chatVisible: false,
          },
        );

        let editResult: { text: string; stopReason?: string };
        try {
          editResult = await withTransientRetry(
            () => editorClient.prompt(editPrompt),
            2,
            (n) =>
              emit(
                "stage_retry",
                "system",
                `Transient editor error — retry ${n}`,
                { stage: "editor", attempt: n },
              ),
          );
        } catch (e) {
          if (isPermissionTimeoutError(e) || /PERMISSION_TIMEOUT/i.test(String(e))) {
            // Pause — keep isolation + sticky sessions; user retries same stage
            setCheckpoint({
              stage: "c2_editor",
              lastEditorText: lastGrokText,
              retryable: true,
              retryStage: "editor",
              errorClass: "permission_timeout",
            });
            run.state = "awaiting_permission";
            run.outcome = "awaiting_permission";
            run.error =
              e instanceof Error
                ? e.message
                : "Permission timed out — isolation preserved; retry stage to continue";
            opts.store.updateRun(run);
            emit(
              "awaiting_permission",
              "system",
              "Permission timed out. Isolation and sessions are kept — use Retry stage (or allow the next permission promptly) to continue without restarting from scratch.",
              {
                chatVisible: true,
                retryable: true,
                retryStage: "editor",
                outcome: "awaiting_permission",
              },
            );
            // Keep ticket in_progress for retry; do not requeue yet — retry reuses same ticket via resumeTicketId
            return run;
          }
          const transient = isTransientAgentError(e);
          setCheckpoint({
            stage: "c2_editor",
            lastEditorText: lastGrokText,
            retryable: transient,
            retryStage: "editor",
            errorClass: transient ? "transient" : "permanent",
          });
          run.state = "failed";
          run.error = e instanceof Error ? e.message : String(e);
          opts.store.updateRun(run);
          emit("failed", "system", run.error, {
            retryable: transient,
            retryStage: "editor",
          });
          if (runMode === "execute") {
            resetTicket(opts.store, opts.conversationId, implementTicket?.id, "queued", `Editor failed: ${run.error.slice(0,120)}`);
          }
          return run;
        }

        lastGrokText = editResult.text;
        setCheckpoint({
          stage: "c2_editor",
          lastEditorText: lastGrokText,
          retryable: true,
          retryStage: "editor",
        });
        emit(
          "edit_done",
          agentTimelineActor(primary.id),
          truncate(editResult.text, 400),
          {
            stopReason: editResult.stopReason,
            fullText: editResult.text,
            round,
            agentId: primary.id,
            chatVisible: false,
          },
        );

        // Clarify-first turn: always surface reply; stop if questions, else continue
        const settingsPipe2 = loadSettings(opts.dataRoot).pipeline;
        if (clarifyTurn) {
          if (looksLikeClarifyingQuestions(editResult.text)) {
            run.state = "completed";
            run.outcome = "answered";
            run.taskContext = {
              ...(run.taskContext ?? {
                userIntent: opts.prompt,
                mode: runMode,
              }),
              clarifications: editResult.text,
            };
            opts.store.updateRun(run);
            emit(
              "clarify",
              "system",
              "Clarifying questions — reply with answers, then re-send to continue",
              { chatVisible: true, questions: editResult.text },
            );
            emitFinalReply(
              emit,
              primary,
              editResult.text,
              {
                status: "aligned",
                summary: "Needs clarification",
                findings: [],
                rawText: "",
              },
              round,
              iso.baseline.baselineId,
              0,
              "answered",
            );
            return run;
          }
          // Agent said scope is clear — fold restatement into context and re-prompt
          run.taskContext = {
            ...(run.taskContext ?? {
              userIntent: opts.prompt,
              mode: runMode,
            }),
            clarifications: editResult.text,
            acceptanceNotes: editResult.text.slice(0, 1500),
          };
          opts.store.updateRun(run);
          const followUp =
            runMode === "plan"
              ? planPrompt(opts.prompt, conversationPlan)
              : runMode === "tickets"
                ? ticketsModePrompt(opts.prompt, conversationPlan)
                : withTicketAwareness(
                    buildPrimaryPrompt(opts.prompt, iso.baseline.baselineId),
                    conversationPlan,
                    runMode,
                  );
          emit(
            "clarify_resolved",
            "system",
            "Scope clear — continuing without further questions",
            { chatVisible: false },
          );
          const follow = await withTransientRetry(
            () => editorClient.prompt(followUp),
            2,
          );
          lastGrokText = follow.text;
          editResult = follow;
          clarifyTurn = false;
        }

        // Ask mode: answer only, never patch/apply; optional second harness
        if (runMode === "ask") {
          // Soft ticket suggestions from answer
          const askOps = applyTicketOps(
            conversationPlan,
            editResult.text,
            ticketPolicyForMode("ask"),
          );
          if (askOps.applied > 0) {
            conversationPlan = askOps.plan;
            opts.store.updateConversationMeta(opts.conversationId, {
              plan: conversationPlan,
            });
            emit(
              "ticket_progress",
              "orchestrator",
              `Ask suggested board updates (${askOps.applied})`,
              { chatVisible: true, plan: conversationPlan },
            );
          }

          let askReviewSummary = "Ask complete";
          let askFindings: import("../types.js").Finding[] = [];
          let askReviewed = false;
          const wantAskReview =
            (opts.reviewAskWithSecondAgent ??
              settingsPipe2.reviewAskWithSecondAgent === true) &&
            settingsEarly.pipeline.useSecondHarness !== false;
          let askReviewer = reviewer;
          if (wantAskReview && !askReviewer) {
            try {
              askReviewer = resolvePipelineAgents(settingsEarly).reviewer;
            } catch {
              askReviewer = getAgent("codex");
            }
          }
          if (wantAskReview && askReviewer) {
            emit(
              "plan_review_start",
              "orchestrator",
              `Second harness reviewing answer (${askReviewer.name})`,
              { chatVisible: true },
            );
            try {
              const reviewBind = await pool.getOrCreate({
                conversationId: opts.conversationId,
                role: "reviewer",
                agent: askReviewer,
                cwd: iso.isolationPath,
                autoApprovePermissions: opts.autoApprovePermissions ?? false,
                runId: run.id,
                forceNew,
                dataRoot: opts.dataRoot,
                sandboxMode: "reviewer",
                workspaceAccess: "read-only",
              });
              attachClient(run.id, reviewBind.client);
              const pr = await withTransientRetry(
                () =>
                  reviewBind.client.prompt(
                    askReviewPrompt(editResult.text, opts.prompt),
                  ),
                2,
              );
              const parsed = parseReviewFromText(
                pr.text,
                iso.baseline.baselineId,
                { requireTreeBinding: false },
              );
              askReviewed = true;
              askReviewSummary = parsed.summary || pr.text.slice(0, 500);
              askFindings = parsed.findings;
              emit(
                "plan_review_done",
                agentTimelineActor(askReviewer.id),
                `Answer review: ${parsed.status} — ${truncate(parsed.summary, 200)}`,
                { chatVisible: true, review: parsed, fullText: pr.text },
              );
            } catch (e) {
              emit(
                "plan_review_done",
                "system",
                `Answer review soft-failed: ${e instanceof Error ? e.message : String(e)}`,
                { chatVisible: true },
              );
            }
          }

          run.state = "completed";
          run.outcome = "answered";
          opts.store.updateRun(run);
          const { synthesis, evidencePath } = await attachTerminalEvidence({
            run,
            workDir,
            store: opts.store,
            emit,
            userPrompt: opts.prompt,
            mode: runMode,
            lastText: editResult.text,
            outcome: "answered",
            changeCount: 0,
            reviewStatus: askFindings.length ? "needs_attention" : "aligned",
            reviewSummary: askReviewSummary,
          });
          setCheckpoint({
            stage: "c7_outcome",
            lastEditorText: editResult.text,
            changeCount: 0,
            retryable: false,
            taskContext: run.taskContext,
            evidencePath,
            synthesisTitle: synthesis.title,
            missionStage: "done",
            reviewAvailable: true,
            reviewCount: askReviewed ? 1 : 0,
            reviewedAt: askReviewed ? new Date().toISOString() : undefined,
            reviewedBy: askReviewed
              ? reviewerSelection ?? undefined
              : undefined,
            reviewSummary: askReviewed ? askReviewSummary : undefined,
          });
          // Chat shows agent prose first; synthesis stays in run card / evidence
          emitFinalReply(
            emit,
            primary,
            editResult.text,
            {
              status: "aligned",
              summary: askReviewSummary,
              findings: askFindings,
              rawText: "",
            },
            round,
            iso.baseline.baselineId,
            0,
            "answered",
            { synthesis, evidencePath },
          );
          return run;
        }

        // Tickets mode: board edits only
        if (runMode === "tickets") {
          const ops = applyTicketOps(
            conversationPlan,
            editResult.text,
            "board_edit",
          );
          conversationPlan = ops.plan;
          // Preserve approval if already approved unless tickets fully rewritten empty
          opts.store.updateConversationMeta(opts.conversationId, {
            plan: conversationPlan,
          });
          run.state = "completed";
          run.outcome = "answered";
          opts.store.updateRun(run);
          emit(
            "ticket_progress",
            "orchestrator",
            `Tickets updated · ${conversationPlan.tickets.length} on board (${ops.applied} ops)`,
            { chatVisible: true, plan: conversationPlan },
          );
          emit(
            "plan_ready",
            "system",
            `Board updated · approval=${conversationPlan.approvalStatus || "draft"}`,
            { chatVisible: true, plan: conversationPlan },
          );
          const te = await attachTerminalEvidence({
            run,
            workDir,
            store: opts.store,
            emit,
            userPrompt: opts.prompt,
            mode: runMode,
            lastText: editResult.text,
            outcome: "answered",
            changeCount: 0,
          });
          emitFinalReply(
            emit,
            primary,
            editResult.text,
            {
              status: "aligned",
              summary: "Tickets mode complete",
              findings: [],
              rawText: "",
            },
            round,
            iso.baseline.baselineId,
            0,
            "answered",
            { synthesis: te.synthesis, evidencePath: te.evidencePath },
          );
          setCheckpoint({
            stage: "c7_outcome",
            lastEditorText: editResult.text,
            changeCount: 0,
            retryable: false,
            taskContext: run.taskContext,
            evidencePath: te.evidencePath,
            synthesisTitle: te.synthesis.title,
            missionStage: "done",
            reviewAvailable: true,
            reviewCount: 0,
          });
          return run;
        }

        // Plan mode: prose only; tickets are a separate Create tickets action
        if (runMode === "plan") {
          let plan = parsePlanFromText(editResult.text, { inventTickets: false });
          let planReviewed = false;
          // Merge ticket_ops only when the model actually emitted board ops
          const merged = applyTicketOps(
            conversationPlan,
            editResult.text,
            "plan_draft",
          );
          if (merged.applied > 0 && merged.plan.tickets.length) {
            plan = {
              ...plan,
              ...merged.plan,
              tickets: merged.plan.tickets,
              goals: merged.plan.goals.length ? merged.plan.goals : plan.goals,
              risks: merged.plan.risks.length ? merged.plan.risks : plan.risks,
              approvalStatus: "draft",
            };
          } else {
            plan = {
              ...plan,
              tickets: conversationPlan?.tickets?.length
                ? conversationPlan.tickets
                : plan.tickets,
              approvalStatus: "draft",
            };
          }
          const wantPlanReview =
            (opts.reviewPlanWithSecondAgent ??
              settingsPipe2.reviewPlanWithSecondAgent === true) &&
            useSecond &&
            reviewer;
          // Re-enable reviewer for plan review (was nullified by RO skipReview)
          let planReviewer = reviewer;
          if (wantPlanReview && !planReviewer) {
            try {
              planReviewer = resolvePipelineAgents(settingsEarly).reviewer;
            } catch {
              planReviewer = getAgent("codex");
            }
          }
          if (wantPlanReview && planReviewer) {
            emit(
              "plan_review_start",
              "orchestrator",
              `Plan review with ${planReviewer.name}`,
              { chatVisible: true },
            );
            try {
              const reviewBind = await pool.getOrCreate({
                conversationId: opts.conversationId,
                role: "reviewer",
                agent: planReviewer,
                cwd: iso.isolationPath,
                autoApprovePermissions: opts.autoApprovePermissions ?? false,
                runId: run.id,
                forceNew,
                dataRoot: opts.dataRoot,
                sandboxMode: "reviewer",
                workspaceAccess: "read-only",
              });
              reviewerClient = reviewBind.client;
              attachClient(run.id, reviewBind.client);
              const pr = await withTransientRetry(
                () =>
                  reviewBind.client.prompt(
                    planReviewPrompt(editResult.text, opts.prompt, plan),
                  ),
                2,
              );
              const parsed = parseReviewFromText(
                pr.text,
                iso.baseline.baselineId,
                { requireTreeBinding: false },
              );
              planReviewed = true;
              const afterReview = applyTicketOps(plan, pr.text, "plan_draft");
              plan = {
                ...afterReview.plan,
                reviewNotes: parsed.summary || pr.text.slice(0, 2000),
                reviewFindings: parsed.findings,
                approvalStatus: "draft",
                updatedAt: new Date().toISOString(),
              };
              emit(
                "plan_review_done",
                agentTimelineActor(planReviewer.id),
                `Plan review: ${parsed.status} — ${truncate(parsed.summary, 200)}`,
                {
                  chatVisible: true,
                  review: parsed,
                  fullText: pr.text,
                  plan,
                },
              );
            } catch (e) {
              emit(
                "plan_review_done",
                "system",
                `Plan review soft-failed: ${e instanceof Error ? e.message : String(e)}`,
                { chatVisible: true },
              );
            }
          }
          conversationPlan = plan;
          opts.store.updateConversationMeta(opts.conversationId, {
            plan,
          });
          run.state = "completed";
          run.outcome = "answered";
          opts.store.updateRun(run);
          emit(
            "plan_ready",
            "system",
            `Plan ready · draft — Get reviewed or Create tickets` +
              (plan.reviewNotes ? " · second harness reviewed" : ""),
            { chatVisible: true, plan, needsApproval: true },
          );
          const planEvidence = await attachTerminalEvidence({
            run,
            workDir,
            store: opts.store,
            emit,
            userPrompt: opts.prompt,
            mode: runMode,
            lastText: editResult.text,
            outcome: "answered",
            changeCount: 0,
            reviewStatus: plan.reviewNotes ? "needs_attention" : "aligned",
            reviewSummary: plan.reviewNotes || "Plan mode complete",
          });
          // Chat: plan prose for the human; board is authoritative via plan_ready
          emitFinalReply(
            emit,
            primary,
            editResult.text,
            {
              status: "aligned",
              summary: "Plan mode complete",
              findings: plan.reviewFindings ?? [],
              rawText: plan.reviewNotes ?? "",
            },
            round,
            iso.baseline.baselineId,
            0,
            "answered",
            {
              synthesis: planEvidence.synthesis,
              evidencePath: planEvidence.evidencePath,
            },
          );
          setCheckpoint({
            stage: "c7_outcome",
            lastEditorText: editResult.text,
            changeCount: 0,
            retryable: false,
            taskContext: run.taskContext,
            evidencePath: planEvidence.evidencePath,
            synthesisTitle: planEvidence.synthesis.title,
            missionStage: "done",
            reviewAvailable: true,
            ticketsAvailable: true,
            ticketsReady: Boolean(
              plan.tickets.some(
                (t) =>
                  t.execution &&
                  Array.isArray(t.execution.fileChanges) &&
                  t.execution.fileChanges.length > 0,
              ),
            ),
            reviewCount: planReviewed ? 1 : 0,
            reviewedAt: planReviewed ? new Date().toISOString() : undefined,
            reviewedBy: planReviewed
              ? reviewerSelection ?? undefined
              : undefined,
            reviewSummary: planReviewed ? plan.reviewNotes : undefined,
          });
          return run;
        }
      }

      // Tests
      run.state = "testing";
      opts.store.updateRun(run);
      let testsPassed = true;
      let testDetail = "No test command configured (skipped)";
      if (opts.testCommand) {
        emit("test_start", "orchestrator", `Running: ${opts.testCommand}`);
        const tr = await runTestsInIsolation({
          isolationPath: iso.isolationPath,
          command: opts.testCommand,
          dataRoot: opts.dataRoot,
        });
        testsPassed = tr.passed;
        testDetail = tr.detail;
        emit("test_done", "system", testDetail, { exitCode: tr.exitCode });
        if (!testsPassed) {
          lastReviewSummary = `Tests failed: ${testDetail}. Fix the implementation.`;
          setCheckpoint({
            stage: "c3_tests",
            lastEditorText: lastGrokText,
            lastReviewSummary,
            retryable: true,
            retryStage: "editor",
            errorClass: "content",
          });
          if (round === maxRounds) {
            return pauseForMoreCycles(run, opts, emit, {
              reason: `Tests still failing after ${maxRounds} round(s)`,
              lastEditorText: lastGrokText,
              lastReviewSummary,
              changeCount: run.checkpoint?.changeCount ?? 0,
              resultTreeId: run.resultTreeId,
              patchBundlePath: run.patchBundlePath,
              feedback: testDetail,
              primary,
              review: {
                status: "needs_attention",
                summary: testDetail,
                findings: [],
                rawText: "",
              },
              round,
            });
          }
          continue;
        }
      }

      // Patch bundle
      const bundle = await buildPatchBundle({
        baseline: iso.baseline,
        isolationPath: iso.isolationPath,
        policy: iso.policy,
        blobStore: iso.blobStore,
        runId: run.id,
        roundId: round,
      });
      const bundlePath = await writePatchBundle(bundle, workDir);
      run.patchBundlePath = bundlePath;
      run.resultTreeId = bundle.resultTreeId;
      opts.store.updateRun(run);
      setCheckpoint({
        stage: "c4_patch",
        lastEditorText: lastGrokText,
        resultTreeId: bundle.resultTreeId,
        patchBundlePath: bundlePath,
        changeCount: bundle.entries.length,
        retryable: true,
        retryStage: "review",
      });
      emit(
        "patch_bundle",
        "system",
        `Tree ${bundle.resultTreeId.slice(0, 12)} entries=${bundle.entries.length}`,
        {
          resultTreeId: bundle.resultTreeId,
          entries: bundle.entries.length,
        },
      );

      const frozenTreeId = bundle.resultTreeId;
      const changeCount = bundle.entries.length;

      // Zero-diff: optional skip of reviewer when no reviewer needed for Q&A
      // Still run reviewer if configured, but soft-fail on transient errors.

      // Reviewer
      run.state = "reviewing";
      opts.store.updateRun(run);

      let review: ReviewResult = {
        status: "aligned",
        summary: "Reviewer skipped (pipeline settings)",
        findings: [],
        reviewedTreeId: frozenTreeId,
        rawText: "",
      };
      let reviewSoftFailed = false;

      if (reviewer) {
        try {
          const revBind = await pool.getOrCreate({
            conversationId: opts.conversationId,
            role: "reviewer",
            agent: reviewer,
            cwd: iso.isolationPath,
            autoApprovePermissions: false,
            runId: run.id,
            forceNew,
            dataRoot: opts.dataRoot,
          });
          reviewerClient = revBind.client;
          attachClient(run.id, reviewerClient);
          if (round === startRound || !revBind.reused) {
            emit(
              "agent_session",
              agentTimelineActor(reviewer.id),
              `${reviewer.name} session ${revBind.sessionId}${revBind.reused ? " (reused)" : ""}`,
              { reused: revBind.reused, agentId: reviewer.id },
            );
          }

          // Keep task context fresh with last review notes
          if (run.taskContext) {
            run.taskContext.lastReviewFeedback =
              lastReviewSummary || run.taskContext.lastReviewFeedback;
          }
          const reviewPrompt = buildReviewPrompt({
            userPrompt: opts.prompt,
            taskContext: run.taskContext,
            bundleSummary: summarizeBundle(bundle),
            baselineId: bundle.baselineId,
            resultTreeId: frozenTreeId,
            round,
            changeCount,
          });
          emit(
            "review_start",
            "orchestrator",
            `Round ${round}: ${reviewer.name} review`,
          );

          const reviewOut = await withTransientRetry(
            () => reviewerClient!.prompt(reviewPrompt),
            2,
            (n) =>
              emit(
                "stage_retry",
                "system",
                `Transient reviewer error — retry ${n}`,
                { stage: "review", attempt: n },
              ),
          );
          review = parseReviewFromText(reviewOut.text, frozenTreeId);
          if (!review.reviewedTreeId) review.reviewedTreeId = frozenTreeId;

          emit(
            "review_done",
            agentTimelineActor(reviewer.id),
            `${review.status}: ${truncate(review.summary, 300)}`,
            {
              review,
              fullText: reviewOut.text,
              agentId: reviewer.id,
              chatVisible: false,
            },
          );
        } catch (e) {
          if (isPermissionTimeoutError(e) || /PERMISSION_TIMEOUT/i.test(String(e))) {
            setCheckpoint({
              stage: "c5_review",
              lastEditorText: lastGrokText,
              changeCount,
              patchBundlePath: bundlePath,
              resultTreeId: frozenTreeId,
              retryable: true,
              retryStage: "review",
              errorClass: "permission_timeout",
            });
            run.state = "awaiting_permission";
            run.outcome = "awaiting_permission";
            run.error =
              e instanceof Error
                ? e.message
                : "Reviewer permission timed out — retry review stage";
            opts.store.updateRun(run);
            emit(
              "awaiting_permission",
              "system",
              "Reviewer permission timed out. Isolation kept — Retry stage continues review without redoing editor work.",
              {
                chatVisible: true,
                retryable: true,
                retryStage: "review",
                outcome: "awaiting_permission",
              },
            );
            return run;
          }
          const transient = isTransientAgentError(e);
          if (changeCount === 0) {
            // Soft-fail Q&A: do not waste editor answer
            reviewSoftFailed = true;
            review = {
              status: "aligned",
              summary: `Review soft-failed (no file changes): ${e instanceof Error ? e.message : String(e)}`,
              findings: [],
              reviewedTreeId: frozenTreeId,
              rawText: "",
            };
            emit(
              "review_soft_fail",
              "system",
              review.summary,
              { changeCount: 0, chatVisible: false },
            );
          } else {
            setCheckpoint({
              stage: "c5_review",
              lastEditorText: lastGrokText,
              lastReviewSummary: String(e),
              changeCount,
              patchBundlePath: bundlePath,
              resultTreeId: frozenTreeId,
              retryable: transient,
              retryStage: "review",
              errorClass: transient ? "transient" : "permanent",
            });
            run.state = "failed";
            run.error = e instanceof Error ? e.message : String(e);
            opts.store.updateRun(run);
            emit("failed", "system", run.error, {
              retryable: transient,
              retryStage: "review",
              preservedEditorText: Boolean(lastGrokText),
            });
            if (runMode === "execute") {
              resetTicket(opts.store, opts.conversationId, implementTicket?.id, "queued", `Review failed: ${run.error.slice(0,120)}`);
            }
            return run;
          }
        }
      } else {
        emit(
          "review_skipped",
          "orchestrator",
          "No reviewer configured — treating as aligned",
          { chatVisible: false },
        );
      }

      const handoff = decideReviewHandoff(review, { changeCount });
      emit(
        "handoff",
        "orchestrator",
        `Review route=${handoff.route} iterate=${handoff.iterate}`,
        { handoff, changeCount },
      );

      // Agent-driven: approve / no iterate → verify & finish
      // request_revision with iterate → loop
      // block → fail (keep artifacts)

      if (handoff.route === "block") {
        setCheckpoint({
          stage: "c5_review",
          lastEditorText: lastGrokText,
          lastReviewSummary: handoff.feedback,
          changeCount,
          patchBundlePath: bundlePath,
          resultTreeId: frozenTreeId,
          retryable: true,
          retryStage: "editor",
          errorClass: "content",
        });
        run.state = "failed";
        run.error = `Review blocked: ${handoff.feedback}`;
        opts.store.updateRun(run);
        emit("failed", "system", run.error, {
          retryable: true,
          retryStage: "editor",
        });
        if (runMode === "execute") {
          resetTicket(opts.store, opts.conversationId, implementTicket?.id, "blocked", `Blocked: ${handoff.feedback.slice(0,120)}`);
        }
        // Still surface editor text if any
        if (lastGrokText.trim() && changeCount === 0) {
          emitFinalReply(emit, primary, lastGrokText, review, round, frozenTreeId, 0);
        }
        return run;
      }

      const wantsRevision =
        handoff.iterate &&
        (handoff.route === "request_revision" || needsRevision(review)) &&
        !reviewSoftFailed;

      if (!wantsRevision && (handoff.route === "approve" || handoff.route === "soft_skip" || reviewSoftFailed || !needsRevision(review))) {
        // Final path
        run.state = "verifying";
        opts.store.updateRun(run);

        if (opts.testCommand && changeCount > 0) {
          const tr2 = await runTestsInIsolation({
            isolationPath: iso.isolationPath,
            command: opts.testCommand,
            dataRoot: opts.dataRoot,
          });
          testsPassed = tr2.passed;
          testDetail = tr2.detail;
        }

        const policy = loadPolicy(iso.isolationPath);
        const afterVerify = await scanInventory(iso.isolationPath, policy);
        const verifyTreeId = computeTreeId(
          afterVerify.entries,
          policy.version,
          afterVerify.gitHead,
        );

        const { ok, gates } = evaluateGates({
          review: reviewSoftFailed
            ? { ...review, status: "aligned", findings: [] }
            : review,
          testsPassed,
          testDetail,
          frozenTreeId,
          currentTreeId: verifyTreeId,
          reviewedTreeId: review.reviewedTreeId ?? frozenTreeId,
          finalVerify: true,
        });

        // Soft-fail Q&A: ignore gate failures that are review-only
        const gatesOk =
          ok ||
          (changeCount === 0 &&
            (reviewSoftFailed || handoff.route === "soft_skip"));

        emit(
          "gates",
          "orchestrator",
          gatesOk ? "All gates passed" : "Gates failed",
          { gates, soft: !ok && gatesOk },
        );

        if (gatesOk) {
          const finalBundle = await buildPatchBundle({
            baseline: iso.baseline,
            isolationPath: iso.isolationPath,
            policy: iso.policy,
            blobStore: iso.blobStore,
            runId: run.id,
            roundId: round,
          });
          run.patchBundlePath = await writePatchBundle(finalBundle, workDir);
          run.resultTreeId = finalBundle.resultTreeId;

          const replyText =
            lastGrokText.trim() ||
            review.summary.trim() ||
            "Done — review approved. No file changes were produced.";

          const outcome =
            finalBundle.entries.length === 0 ? "no_changes" : "changes_ready";

          const planSnap =
            opts.store.getConversation(opts.conversationId)?.plan ?? null;
          const synthesis = synthesizeRun({
            userPrompt: opts.prompt,
            outcome,
            changeCount: finalBundle.entries.length,
            plan: planSnap,
            lastText: replyText,
            reviewStatus: review.status,
            reviewSummary: review.summary,
            gatesOk: true,
            stepCount: round,
            mode: runMode,
          });
          const bus = new ArtifactBus(run.id, workDir);
          bus.push({
            kind: "mission",
            label: "Control plan",
            summary: describeControlPlan({
              mode: runMode,
              maxRounds,
            }),
          });
          bus.pushPatch({
            changeCount: finalBundle.entries.length,
            resultTreeId: finalBundle.resultTreeId,
            baselineId: run.baselineId,
          });
          bus.pushReview(review);
          bus.pushGates(gates, true, { finalVerify: true });
          bus.push({
            kind: "synthesis",
            label: "Synthesis",
            summary: synthesis.title,
            data: synthesis,
          });
          const evidence = buildEvidenceReport({
            runId: run.id,
            conversationId: opts.conversationId,
            destinationRoot: run.destinationRoot,
            prompt: opts.prompt,
            mode: runMode,
            baselineId: run.baselineId,
            resultTreeId: finalBundle.resultTreeId,
            isolationPath: run.isolationPath,
            changeCount: finalBundle.entries.length,
            outcome,
            state:
              finalBundle.entries.length === 0
                ? "completed"
                : "awaiting_approval",
            tests: { passed: testsPassed, detail: testDetail },
            gates,
            gatesOk: true,
            review: {
              status: review.status,
              summary: review.summary,
              findingCount: review.findings.length,
              reviewedTreeId: review.reviewedTreeId,
            },
            artifacts: bus.list(),
            synthesis,
          });
          const evidencePath = await writeEvidenceReport(workDir, evidence);
          await bus.persist();
          emit("synthesis", "system", synthesis.title, {
            chatVisible: true,
            synthesis,
          });
          emit("evidence", "system", "Run evidence report written", {
            chatVisible: false,
            evidencePath,
            report: evidence,
          });
          emit("mission_stage", "orchestrator", `Mission · ${missionLabel(missionStageFromRunState(finalBundle.entries.length === 0 ? "completed" : "awaiting_approval"))}`, {
            chatVisible: false,
            missionStage: missionStageFromRunState(
              finalBundle.entries.length === 0
                ? "completed"
                : "awaiting_approval",
            ),
          });

          // Prefer agent prose in chat; synthesis card is separate (run summary / evidence)
          emitFinalReply(
            emit,
            primary,
            replyText,
            review,
            round,
            finalBundle.resultTreeId,
            finalBundle.entries.length,
            outcome,
            { synthesis, evidencePath },
          );
          setCheckpoint({
            stage: "c7_outcome",
            lastEditorText: replyText,
            changeCount: finalBundle.entries.length,
            resultTreeId: finalBundle.resultTreeId,
            patchBundlePath: run.patchBundlePath,
            retryable: false,
            taskContext: run.taskContext,
            blobRoot: run.checkpoint?.blobRoot,
            baselineInventoryPath: run.checkpoint?.baselineInventoryPath,
            evidencePath,
            synthesisTitle: synthesis.title,
            gatesOk: true,
            missionStage: missionStageFromRunState(
              finalBundle.entries.length === 0
                ? "completed"
                : "awaiting_approval",
            ),
          });

          // Implement mode: mark ticket done/progress
          if (runMode === "execute" && implementTicket && conversationPlan) {
            conversationPlan = markTicket(
              conversationPlan,
              implementTicket.id,
              finalBundle.entries.length > 0 ? "review" : "done",
              finalBundle.entries.length > 0
                ? "Changes ready for apply"
                : "Ticket complete (no file changes)",
              run.id,
            );
            if (finalBundle.entries.length === 0) {
              conversationPlan = markTicket(
                conversationPlan,
                implementTicket.id,
                "done",
                "Done",
                run.id,
              );
            }
            opts.store.updateConversationMeta(opts.conversationId, {
              plan: conversationPlan,
            });
            emit(
              "ticket_progress",
              "orchestrator",
              `Ticket ${implementTicket.id} → ${conversationPlan.tickets.find((t) => t.id === implementTicket!.id)?.status}`,
              { chatVisible: true, plan: conversationPlan, ticketId: implementTicket.id },
            );
          }

          if (finalBundle.entries.length === 0) {
            run.state = "completed";
            run.outcome = "no_changes";
            opts.store.updateRun(run);
            emit("completed", "system", "No file changes (answered / no-op)", {
              resultTreeId: finalBundle.resultTreeId,
              outcome: "no_changes",
              chatVisible: true,
            });
            return run;
          }

          run.state = "awaiting_approval";
          run.outcome = "changes_ready";
          opts.store.updateRun(run);
          emit(
            "awaiting_approval",
            "system",
            `Ready to apply ${finalBundle.entries.length} change(s) — isolated, not yet on your project`,
            {
              resultTreeId: finalBundle.resultTreeId,
              changeCount: finalBundle.entries.length,
              mode: runMode,
              outcome: "changes_ready",
              chatVisible: true,
            },
          );

          if (run.autoApply) {
            await doApply(run, finalBundle, iso, workDir, opts, emit);
            // doApply mutates run in place; success finalizes ticket + epoch
            const applied =
              (run.state as string) === "completed" &&
              (run.outcome as string | undefined) === "applied";
            if (!applied) {
              emit(
                "apply_pending",
                "system",
                `Auto-apply failed (${run.state}); ticket remains review — use Force apply to retry`,
                { chatVisible: true, runState: run.state },
              );
            }
          }
          return run;
        }

        // gates failed → revision if budget
        lastReviewSummary = gates
          .filter((g) => !g.ok)
          .map((g) => `${g.name}: ${g.detail}`)
          .join("\n");
        setCheckpoint({
          stage: "c6_gates",
          lastEditorText: lastGrokText,
          lastReviewSummary,
          changeCount,
          retryable: true,
          retryStage: "editor",
          errorClass: "content",
        });
        if (round === maxRounds) {
          return pauseForMoreCycles(run, opts, emit, {
            reason: `Gates still failing after ${maxRounds} round(s)`,
            lastEditorText: lastGrokText,
            lastReviewSummary,
            changeCount,
            resultTreeId: frozenTreeId,
            patchBundlePath: bundlePath,
            feedback: lastReviewSummary,
            primary,
            review,
            round,
            handoff,
          });
        }
        continue;
      }

      // request_revision
      lastReviewSummary =
        handoff.feedback ||
        [
          review.summary,
          ...review.findings.map((f) => `[${f.severity}] ${f.message}`),
        ].join("\n");
      setCheckpoint({
        stage: "c5_review",
        lastEditorText: lastGrokText,
        lastReviewSummary,
        changeCount,
        patchBundlePath: bundlePath,
        resultTreeId: frozenTreeId,
        retryable: true,
        retryStage: "editor",
        errorClass: "content",
        lastHandoff: {
          route: handoff.route,
          iterate: handoff.iterate,
          feedback: handoff.feedback,
        },
      });
      emit("gates", "orchestrator", "Revision required (agent handoff)", {
        handoff,
        review,
      });

      if (round === maxRounds) {
        return pauseForMoreCycles(run, opts, emit, {
          reason: `Max rounds (${maxRounds}) reached — reviewer still wants changes`,
          lastEditorText: lastGrokText,
          lastReviewSummary,
          changeCount,
          resultTreeId: frozenTreeId,
          patchBundlePath: bundlePath,
          feedback: lastReviewSummary,
          primary,
          review,
          round,
          handoff,
        });
      }
      // Agent chose iteration — continue loop (not forced N times)
    }

    run.state = "failed";
    run.outcome = "failed";
    run.error = "Exited loop without completion";
    opts.store.updateRun(run);
    emit("failed", "system", run.error, {
      retryable: true,
      retryStage: "full",
    });
    {
      const tid = run.taskContext?.ticketId || run.checkpoint?.taskContext?.ticketId;
      if (tid) resetTicket(opts.store, opts.conversationId, tid, "queued", "Exited loop — re-queued");
    }
    return run;
  } catch (e) {
    if (isCancelled(run.id)) {
      run.state = "cancelled";
      run.outcome = "cancelled";
      run.error = "Cancelled by user";
      opts.store.updateRun(run);
      emit("cancelled", "system", "Run cancelled", {
        chatVisible: true,
        outcome: "cancelled",
      });
      {
        const tid = run.taskContext?.ticketId || run.checkpoint?.taskContext?.ticketId;
        if (tid) resetTicket(opts.store, opts.conversationId, tid, "queued", "Cancelled — re-queued");
      }
      return run;
    }
    const transient = isTransientAgentError(e);
    run.state = "failed";
    run.outcome = "failed";
    run.error = e instanceof Error ? e.message : String(e);
    setCheckpoint({
      stage: run.checkpoint?.stage ?? "c0_intent",
      lastEditorText: lastGrokText,
      retryable: transient || Boolean(run.isolationPath),
      retryStage: run.patchBundlePath ? "review" : run.isolationPath ? "editor" : "full",
      errorClass: transient ? "transient" : "permanent",
    });
    opts.store.updateRun(run);
    emit("failed", "system", run.error, {
      retryable: run.checkpoint?.retryable,
      retryStage: run.checkpoint?.retryStage,
    });
    {
      const tid = run.taskContext?.ticketId || run.checkpoint?.taskContext?.ticketId;
      if (tid) resetTicket(opts.store, opts.conversationId, tid, "queued", `Failed: ${run.error.slice(0,120)}`);
    }
    return run;
  } finally {
    unregisterActiveRun(run.id);
  }
}

function emitFinalReply(
  emit: (
    kind: string,
    actor: TimelineEvent["actor"],
    summary: string,
    payload?: unknown,
  ) => void,
  primary: AgentConfig,
  replyText: string,
  review: ReviewResult,
  round: number,
  resultTreeId: string,
  changeCount: number,
  outcome?: string,
  extra?: { synthesis?: unknown; evidencePath?: string },
): void {
  emit(
    "final_reply",
    agentTimelineActor(primary.id),
    truncate(replyText, 400),
    {
      fullText: replyText,
      round,
      resultTreeId,
      reviewStatus: review.status,
      changeCount,
      agentId: primary.id,
      agentName: primary.name,
      chatVisible: true,
      outcome: outcome ?? (changeCount === 0 ? "answered" : "changes_ready"),
      synthesis: extra?.synthesis,
      evidencePath: extra?.evidencePath,
    },
  );
}

/**
 * Write synthesis + evidence for terminal runs (ask/plan/no-change/failed soft).
 * Mutates run.checkpoint with evidencePath / synthesisTitle.
 */
async function attachTerminalEvidence(opts: {
  run: RunRecord;
  workDir: string;
  store: UniChatStore;
  emit: (
    kind: string,
    actor: TimelineEvent["actor"],
    summary: string,
    payload?: unknown,
  ) => void;
  userPrompt: string;
  mode: string;
  lastText: string;
  outcome: string;
  changeCount?: number;
  reviewStatus?: string;
  reviewSummary?: string;
  gates?: import("../types.js").GateResult[];
  gatesOk?: boolean;
}): Promise<{
  synthesis: ReturnType<typeof synthesizeRun>;
  evidencePath: string;
}> {
  const plan =
    opts.store.getConversation(opts.run.conversationId)?.plan ?? null;
  const changeCount = opts.changeCount ?? 0;
  const synthesis = synthesizeRun({
    userPrompt: opts.userPrompt,
    outcome: opts.outcome,
    changeCount,
    plan,
    lastText: opts.lastText,
    reviewStatus: opts.reviewStatus,
    reviewSummary: opts.reviewSummary,
    gatesOk: opts.gatesOk,
    mode: opts.mode,
  });
  const bus = new ArtifactBus(opts.run.id, opts.workDir);
  bus.push({
    kind: "mission",
    label: "Control plan",
    summary: describeControlPlan({
      mode: opts.mode,
      maxRounds: opts.run.maxRounds,
    }),
  });
  if (opts.lastText) {
    bus.push({
      kind: "step_text",
      label: "Final agent text",
      summary: opts.lastText.slice(0, 280),
      data: { textPreview: opts.lastText.slice(0, 4000) },
    });
  }
  bus.push({
    kind: "synthesis",
    label: "Synthesis",
    summary: synthesis.title,
    data: synthesis,
  });
  if (opts.gates) {
    bus.pushGates(opts.gates, Boolean(opts.gatesOk), { finalVerify: true });
  }
  const evidence = buildEvidenceReport({
    runId: opts.run.id,
    conversationId: opts.run.conversationId,
    destinationRoot: opts.run.destinationRoot,
    prompt: opts.userPrompt,
    mode: opts.mode,
    baselineId: opts.run.baselineId,
    resultTreeId: opts.run.resultTreeId,
    isolationPath: opts.run.isolationPath,
    changeCount,
    outcome: opts.outcome,
    state: opts.run.state,
    gates: opts.gates,
    gatesOk: opts.gatesOk,
    review: opts.reviewStatus
      ? {
          status: opts.reviewStatus,
          summary: opts.reviewSummary || "",
          findingCount: 0,
        }
      : undefined,
    apply: opts.run.journalPath
      ? { journalPath: opts.run.journalPath, status: opts.outcome }
      : undefined,
    artifacts: bus.list(),
    synthesis,
  });
  const evidencePath = await writeEvidenceReport(opts.workDir, evidence);
  await bus.persist();
  opts.run.checkpoint = {
    ...(opts.run.checkpoint ?? { stage: "c7_outcome" }),
    stage: opts.run.checkpoint?.stage ?? "c7_outcome",
    evidencePath,
    synthesisTitle: synthesis.title,
    gatesOk: opts.gatesOk,
    missionStage: missionStageFromRunState(opts.run.state),
    changeCount,
    lastEditorText: opts.lastText,
    workDir: opts.workDir,
    isolationPath: opts.run.isolationPath,
    baselineId: opts.run.baselineId,
    resultTreeId: opts.run.resultTreeId,
    patchBundlePath: opts.run.patchBundlePath,
    taskContext: opts.run.taskContext,
  };
  opts.store.updateRun(opts.run);
  opts.emit("synthesis", "system", synthesis.title, {
    chatVisible: true,
    synthesis,
  });
  opts.emit("evidence", "system", "Run evidence report written", {
    chatVisible: false,
    evidencePath,
    report: evidence,
  });
  return { synthesis, evidencePath };
}

function inferAutoMode(prompt: string): ConversationMode {
  return inferSpineMode(prompt);
}

/** User already answered clarifications or provided explicit scope. */
function looksAlreadyClarified(prompt: string): boolean {
  const p = prompt.toLowerCase();
  return (
    /clarif(y|ication|ied)/.test(p) ||
    /answers?:\s*\n/.test(p) ||
    /acceptance\s*criteria/.test(p) ||
    /must\s+(only|not)\b/.test(p) ||
    (p.includes("files:") && p.includes("scope"))
  );
}

function looksLikeClarifyingQuestions(text: string): boolean {
  const lines = text.split("\n").filter((l) => l.trim());
  const qMarks = (text.match(/\?/g) || []).length;
  const numbered = lines.filter((l) => /^\s*(\d+[.)]|[-*])\s+/.test(l)).length;
  return qMarks >= 2 || (qMarks >= 1 && numbered >= 2);
}

async function withTransientRetry<T>(
  fn: () => Promise<T>,
  attempts: number,
  onRetry?: (attempt: number) => void,
): Promise<T> {
  let last: unknown;
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (!isTransientAgentError(e) || i === attempts) throw e;
      onRetry?.(i);
    }
  }
  throw last;
}

async function doApply(
  run: RunRecord,
  bundle: Awaited<ReturnType<typeof buildPatchBundle>>,
  iso: IsoBundle,
  workDir: string,
  opts: RunOptions,
  emit: (
    kind: string,
    actor: TimelineEvent["actor"],
    summary: string,
    payload?: unknown,
  ) => void,
): Promise<void> {
  run.state = "applying";
  opts.store.updateRun(run);
  emit("apply_start", "orchestrator", "Journaled apply starting");

  let result = await applyPatchBundle({
    bundle,
    destinationRoot: run.destinationRoot,
    blobStore: iso.blobStore,
    workDir,
    runId: run.id,
  });
  // Auto force once on conflict, mirroring approveAndApply
  if (result.status === "conflict") {
    emit(
      "apply_conflict",
      "system",
      `${result.message} — retrying with force overwrite (safe: skip if already applied).`,
      { chatVisible: true, autoForce: true },
    );
    result = await applyPatchBundle({
      bundle,
      destinationRoot: run.destinationRoot,
      blobStore: iso.blobStore,
      workDir,
      runId: run.id,
      force: true,
    });
  }
  run.journalPath = result.journalPath;

  if (result.status === "committed") {
    run.state = "verifying_destination";
    opts.store.updateRun(run);
    finalizeSuccessfulApply(opts.store, run, { fullBundle: true });
    emit("apply_done", "system", result.message, {
      outcome: "applied",
      chatVisible: true,
    });
    emit("completed", "system", "Run completed", {
      outcome: "applied",
      chatVisible: true,
    });
    try {
      await attachTerminalEvidence({
        run,
        workDir,
        store: opts.store,
        emit,
        userPrompt: run.prompt,
        mode: run.taskContext?.mode || "change",
        lastText: result.message,
        outcome: "applied",
        changeCount: run.checkpoint?.changeCount ?? 0,
        gatesOk: true,
      });
    } catch {
      /* non-fatal evidence refresh */
    }
  } else if (result.status === "conflict") {
    run.state = "failed";
    run.outcome = "failed";
    run.error = result.message;
    opts.store.updateRun(run);
    emit("apply_conflict", "system", result.message, result.journal);
  } else {
    run.state = "quarantined";
    run.outcome = "quarantined";
    run.error = result.message;
    opts.store.updateRun(run);
    emit("quarantined", "system", result.message, result.journal);
  }
}

/** Apply a run that is awaiting_approval. Optional paths = selective apply. */
export async function approveAndApply(
  store: UniChatStore,
  dataRoot: string,
  runId: string,
  opts?: { paths?: string[]; force?: boolean },
): Promise<RunRecord> {
  const run = store.getRun(runId);
  if (!run) throw new Error(`Run not found: ${runId}`);
  // Allow re-apply after conflict when force=true (isolation still good)
  if (
    run.state !== "awaiting_approval" &&
    !(opts?.force && (run.state === "failed" || run.state === "quarantined") && run.patchBundlePath)
  ) {
    throw new Error(`Run not awaiting approval (state=${run.state})`);
  }
  if (!run.patchBundlePath || !run.isolationPath) {
    throw new Error("Missing patch bundle or isolation");
  }

  const { readPatchBundle } = await import("../patch/bundle.js");
  const bundle = await readPatchBundle(run.patchBundlePath);
  const workDir = path.join(dataRoot, "runs", runId);
  // Prefer epoch/checkpoint blob root — never invent a fresh empty blobs dir
  const epoch = store.getConversationEpoch(run.conversationId);
  const blobRoot =
    run.checkpoint?.blobRoot ||
    epoch?.blobRoot ||
    (epoch?.workDir ? path.join(epoch.workDir, "blobs") : null) ||
    path.join(workDir, "blobs");
  const blobStore = new BlobStore(blobRoot);
  await blobStore.init();

  const emit = (
    kind: string,
    actor: TimelineEvent["actor"],
    summary: string,
    payload?: unknown,
  ) => {
    store.addTimeline({
      id: uuid(),
      conversationId: run.conversationId,
      runId: run.id,
      kind,
      actor,
      summary,
      payload,
      createdAt: new Date().toISOString(),
    });
  };

  run.state = "applying";
  store.updateRun(run);
  let result = await applyPatchBundle({
    bundle,
    destinationRoot: run.destinationRoot,
    blobStore,
    workDir,
    runId: run.id,
    paths: opts?.paths,
    force: opts?.force,
  });
  // Auto force once: paths already matching after, or mild drift after retries
  if (result.status === "conflict" && !opts?.force) {
    emit(
      "apply_conflict",
      "system",
      `${result.message} — retrying with force overwrite of drifted paths (safe: skip if already applied).`,
      { chatVisible: true, autoForce: true },
    );
    result = await applyPatchBundle({
      bundle,
      destinationRoot: run.destinationRoot,
      blobStore,
      workDir,
      runId: run.id,
      paths: opts?.paths,
      force: true,
    });
  }
  run.journalPath = result.journalPath;
  const fullBundle = !opts?.paths?.length;
  if (result.status === "committed") {
    finalizeSuccessfulApply(store, run, { fullBundle });
    emit("apply_done", "system", result.message, {
      outcome: "applied",
      chatVisible: true,
      paths: opts?.paths,
      force: opts?.force,
      fullBundle,
      selective: !fullBundle,
    });
    if (!fullBundle) {
      emit(
        "apply_partial",
        "system",
        `Selective apply committed ${opts?.paths?.length ?? 0} path(s); ticket remains in review until full apply`,
        { chatVisible: true, paths: opts?.paths },
      );
    }
  } else if (result.status === "conflict") {
    run.state = "failed";
    run.outcome = "failed";
    run.error = result.message;
    // Keep patch + isolation retryable for force apply
    run.checkpoint = {
      ...(run.checkpoint ?? { stage: "c7_outcome" }),
      stage: "c7_outcome",
      retryable: true,
      retryStage: "review",
      patchBundlePath: run.patchBundlePath,
      isolationPath: run.isolationPath,
      errorClass: "apply_conflict",
    };
    store.updateRun(run);
    emit("apply_conflict", "system", result.message, {
      chatVisible: true,
      forceAvailable: true,
    });
  } else {
    run.state = "quarantined";
    run.outcome = "quarantined";
    run.error = result.message;
    store.updateRun(run);
    emit("quarantined", "system", result.message, { chatVisible: true });
  }
  return run;
}

/** Retry a failed run from a preserved checkpoint stage. */
export async function retryFailedRun(
  store: UniChatStore,
  dataRoot: string,
  runId: string,
  stage?: "editor" | "review" | "full",
  onEvent?: (ev: TimelineEvent) => void,
): Promise<RunRecord> {
  const prior = store.getRun(runId);
  if (!prior) throw new Error(`Run not found: ${runId}`);
  if (
    prior.state !== "failed" &&
    prior.state !== "awaiting_permission" &&
    prior.state !== "quarantined" &&
    prior.state !== "awaiting_more_cycles"
  ) {
    throw new Error(`Run is not retryable (state=${prior.state})`);
  }

  // Workflow resume (paused or failed after step)
  const wfId = prior.checkpoint?.workflowId;
  if (wfId && prior.taskContext?.mode === "workflow") {
    const { executeWorkflowRun } = await import("./workflow.js");
    return executeWorkflowRun({
      store,
      dataRoot,
      conversationId: prior.conversationId,
      destinationRoot: prior.destinationRoot,
      prompt: prior.prompt,
      workflowId: wfId,
      baselineMode: prior.baselineMode,
      testCommand: prior.testCommand,
      maxRounds: prior.maxRounds,
      autoApply: prior.autoApply,
      resumeFrom: { runId: prior.id },
      onEvent,
    });
  }

  const resolved =
    stage ??
    prior.checkpoint?.retryStage ??
    (prior.patchBundlePath ? "review" : prior.isolationPath ? "editor" : "full");

  return executeAlignRun({
    store,
    dataRoot,
    conversationId: prior.conversationId,
    destinationRoot: prior.destinationRoot,
    baselineMode: prior.baselineMode,
    prompt: prior.prompt,
    testCommand: prior.testCommand,
    maxRounds: prior.maxRounds,
    autoApply: prior.autoApply,
    resumeFrom: { runId: prior.id, stage: resolved },
    onEvent,
  });
}

/**
 * User approved more revision cycles after maxRounds pause.
 * Continues the same run + sticky sessions (no cold start).
 * Workflow pauses (awaitApproval) resume the custom workflow from nextStepIndex.
 */
export async function approveMoreCycles(
  store: UniChatStore,
  dataRoot: string,
  runId: string,
  additionalRounds = 3,
  onEvent?: (ev: TimelineEvent) => void,
): Promise<RunRecord> {
  const prior = store.getRun(runId);
  if (!prior) throw new Error(`Run not found: ${runId}`);
  if (prior.state !== "awaiting_more_cycles") {
    throw new Error(
      `Run is not awaiting more cycles (state=${prior.state})`,
    );
  }

  const wfId = prior.checkpoint?.workflowId;
  if (wfId) {
    prior.state = "editing";
    prior.error = undefined;
    if (prior.checkpoint) prior.checkpoint.pendingMoreCycles = false;
    store.updateRun(prior);
    store.addTimeline({
      id: uuid(),
      conversationId: prior.conversationId,
      runId: prior.id,
      kind: "more_cycles_approved",
      actor: "system",
      summary: `Continuing workflow from step ${(prior.checkpoint?.nextStepIndex ?? 0) + 1}`,
      payload: {
        workflowId: wfId,
        nextStepIndex: prior.checkpoint?.nextStepIndex,
        chatVisible: true,
      },
      createdAt: new Date().toISOString(),
    });
    const { executeWorkflowRun } = await import("./workflow.js");
    return executeWorkflowRun({
      store,
      dataRoot,
      conversationId: prior.conversationId,
      destinationRoot: prior.destinationRoot,
      prompt: prior.prompt,
      workflowId: wfId,
      baselineMode: prior.baselineMode,
      testCommand: prior.testCommand,
      maxRounds: prior.maxRounds,
      autoApply: prior.autoApply,
      resumeFrom: { runId: prior.id },
      onEvent,
    });
  }

  const extra = Math.max(1, Math.min(10, additionalRounds));
  const newMax = prior.currentRound + extra;
  prior.maxRounds = newMax;
  prior.state = "revising";
  prior.error = undefined;
  if (prior.checkpoint) {
    prior.checkpoint.pendingMoreCycles = false;
  }
  store.updateRun(prior);

  store.addTimeline({
    id: uuid(),
    conversationId: prior.conversationId,
    runId: prior.id,
    kind: "more_cycles_approved",
    actor: "system",
    summary: `User approved +${extra} revision cycle(s) (max now ${newMax})`,
    payload: { additionalRounds: extra, maxRounds: newMax, chatVisible: true },
    createdAt: new Date().toISOString(),
  });

  return executeAlignRun({
    store,
    dataRoot,
    conversationId: prior.conversationId,
    destinationRoot: prior.destinationRoot,
    baselineMode: prior.baselineMode,
    prompt: prior.prompt,
    testCommand: prior.testCommand,
    maxRounds: newMax,
    autoApply: prior.autoApply,
    // Continue editor loop — keep isolation + sticky ACP sessions
    resumeFrom: { runId: prior.id, stage: "editor" },
    forceNewSessions: false,
    onEvent,
  });
}

function pauseForMoreCycles(
  run: RunRecord,
  opts: RunOptions,
  emit: (
    kind: string,
    actor: TimelineEvent["actor"],
    summary: string,
    payload?: unknown,
  ) => void,
  args: {
    reason: string;
    lastEditorText: string;
    lastReviewSummary: string;
    changeCount: number;
    resultTreeId?: string;
    patchBundlePath?: string;
    feedback: string;
    primary: AgentConfig;
    review: ReviewResult;
    round: number;
    handoff?: { route: string; iterate: boolean; feedback: string };
  },
): RunRecord {
  run.state = "awaiting_more_cycles";
  run.outcome = "awaiting_more_cycles";
  run.error = args.reason;
  run.checkpoint = {
    ...(run.checkpoint ?? { stage: "c5_review" }),
    stage: "c5_review",
    lastEditorText: args.lastEditorText,
    lastReviewSummary: args.lastReviewSummary,
    changeCount: args.changeCount,
    resultTreeId: args.resultTreeId ?? run.resultTreeId,
    patchBundlePath: args.patchBundlePath ?? run.patchBundlePath,
    isolationPath: run.isolationPath,
    baselineId: run.baselineId,
    retryable: true,
    retryStage: "editor",
    errorClass: "content",
    pendingMoreCycles: true,
    lastHandoff: args.handoff
      ? {
          route: args.handoff.route,
          iterate: args.handoff.iterate,
          feedback: args.handoff.feedback,
        }
      : undefined,
  };
  opts.store.updateRun(run);

  const msg =
    `${args.reason}.\n\n` +
    `Reviewer still wants changes (iterate=true). ` +
    `**Do you approve more revision cycles?** ` +
    `Reply with **Approve more cycles** in the UI, or send \`/continue 3\` to add 3 more rounds. ` +
    `Isolation and agent sessions are kept — this will not start from scratch.\n\n` +
    `Last feedback:\n${truncate(args.feedback, 800)}`;

  emit("awaiting_more_cycles", "system", msg, {
    chatVisible: true,
    maxRounds: run.maxRounds,
    currentRound: run.currentRound,
    changeCount: args.changeCount,
    pendingMoreCycles: true,
    lastHandoff: args.handoff,
    suggestedAdditionalRounds: 3,
  });

  // Do not emit final_reply as "done" — work is paused pending user approval.
  if (args.lastEditorText.trim()) {
    emit(
      "draft_reply",
      agentTimelineActor(args.primary.id),
      truncate(args.lastEditorText, 400),
      {
        fullText: args.lastEditorText,
        chatVisible: true,
        draft: true,
        note: "Draft only — not approved for apply until cycles finish or you force-apply.",
        changeCount: args.changeCount,
        agentId: args.primary.id,
        agentName: args.primary.name,
      },
    );
  }

  return run;
}

/** Slash /reset — drop sticky sessions + epoch for a conversation. */
export async function resetConversationSessions(
  store: UniChatStore,
  conversationId: string,
  roles?: Array<"editor" | "reviewer">,
): Promise<{ closed: string[] }> {
  const pool = getSessionPool(store);
  return pool.resetConversation(conversationId, roles);
}

function buildPrimaryPrompt(user: string, baselineId: string): string {
  const taskBody = `You are the primary coding agent working inside an ISOLATED workspace copy.
You must make all file changes only in the current working directory (the isolation tree).
Do not try to access the user's original tree outside this cwd.

User task:
${user}

Baseline id: ${baselineId}

Implement the task completely. Prefer small, correct changes. Run no destructive git commands against remotes.
When done, briefly summarize what you changed.

If you only answered a question and made no file edits, say so clearly.`;
  return wrapProductPrompt({
    mode: "execute",
    job: "edit",
    userIntent: user,
    taskBody,
  });
}

function buildRevisionPrompt(
  user: string,
  feedback: string,
  taskContext?: import("../types.js").TaskContext,
): string {
  const ctx = taskContext
    ? `
## Full task context (authoritative — do not ignore)
Mode: ${taskContext.mode}
User intent: ${taskContext.userIntent}
${taskContext.ticketId ? `Ticket: ${taskContext.ticketId} — ${taskContext.ticketTitle}\nAcceptance: ${taskContext.ticketDescription}` : ""}
${taskContext.planGoals?.length ? `Plan goals:\n${taskContext.planGoals.map((g) => `- ${g}`).join("\n")}` : ""}
`
    : "";
  const taskBody = `You are revising your previous work in the same isolated workspace based on review/test feedback.
${ctx}
Original user message:
${user}

Feedback to address:
${feedback}

Edit the codebase to resolve the feedback. Stay within the isolation cwd.
If the approved ticket acceptance criteria are already met, do not undo them.
If no further code changes are needed, explain briefly.`;
  return wrapProductPrompt({
    mode: "execute",
    job: "edit",
    userIntent: taskContext?.userIntent || user,
    taskBody,
    activeTicketLine: taskContext?.ticketId
      ? `${taskContext.ticketId}: ${taskContext.ticketTitle}`
      : undefined,
    referenceBlocks: [{ label: "review_feedback", body: feedback }],
  });
}

function buildReviewPrompt(opts: {
  userPrompt: string;
  taskContext?: import("../types.js").TaskContext;
  bundleSummary: string;
  baselineId: string;
  resultTreeId: string;
  round: number;
  changeCount: number;
}): string {
  const tc = opts.taskContext;
  const taskBlock = tc
    ? `
## AUTHORITATIVE TASK (do not substitute a short chat fragment)
Mode: ${tc.mode}
User intent:
${tc.userIntent}

${tc.ticketId ? `### Approved ticket ${tc.ticketId}\nTitle: ${tc.ticketTitle}\nDescription / acceptance:\n${tc.ticketDescription}\n` : ""}
${tc.planGoals?.length ? `### Plan goals\n${tc.planGoals.map((g) => `- ${g}`).join("\n")}\n` : ""}
${tc.acceptanceNotes ? `### Acceptance notes\n${tc.acceptanceNotes}\n` : ""}
${tc.lastReviewFeedback ? `### Prior review feedback\n${tc.lastReviewFeedback}\n` : ""}
`
    : `User task:\n${opts.userPrompt}\n`;

  const taskBody = `You are a READ-ONLY reviewer. You MUST NOT modify any files.
Review the concrete workspace state and patch summary for correctness, security, and completeness.

${taskBlock}
baseline_id: ${opts.baselineId}
result_tree_id: ${opts.resultTreeId}
round: ${opts.round}
change_count: ${opts.changeCount}

Patch summary:
${opts.bundleSummary}

Rules:
- Judge the work against the AUTHORITATIVE TASK above, not against a truncated chat message.
- If change_count>0 and the patch implements the approved ticket/acceptance criteria, prefer decision=approve iterate=false.
- Do NOT request revision to undo intentional approved ticket work.
- Set iterate=true only when the editor must change code to meet acceptance criteria or fix a real defect.
- You MUST set reviewed_tree_id exactly to "${opts.resultTreeId}".
- Use blocked only for serious safety/correctness issues.
- JSON review.v1 is required (prose-only aligned is rejected).`;
  return wrapProductPrompt({
    mode: "execute",
    job: "review",
    userIntent: tc?.userIntent || opts.userPrompt,
    taskBody,
    activeTicketLine: tc?.ticketId
      ? `${tc.ticketId}: ${tc.ticketTitle}`
      : undefined,
    referenceBlocks: [
      { label: "patch_summary", body: opts.bundleSummary },
    ],
  });
}

function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  return s.slice(0, n) + "…";
}

export { reduceReplayToEntities };
