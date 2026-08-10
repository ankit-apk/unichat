/**
 * Custom multi-persona workflow runner.
 * Reuses isolation, patch bundles, plan parse, and journaled apply gates.
 * Persona system prompts are prompt-layer only.
 *
 * Session policy:
 * - Same CLI + role as previous step → reuse ACP session (conversation continues).
 * - Different CLI or role → new session, with full structured handoff of prior outputs.
 * Never forceNew on every step (that broke step2 talking to step1).
 */
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { v4 as uuid } from "uuid";
import type {
  BaselineMode,
  ConversationPlan,
  GateResult,
  ReviewResult,
  RunRecord,
  TimelineEvent,
  WorkflowStep,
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
import { saveBaselineInventory } from "../workspace/baseline_persist.js";
import { loadSettings } from "../settings/store.js";
import { getSessionPool } from "./session_pool.js";
import {
  attachClient,
  isCancelled,
  registerActiveRun,
  unregisterActiveRun,
} from "./run_control.js";
import {
  parsePlanFromText,
  planPrompt,
  planReviewPrompt,
  planReviewTaskBody,
  planTaskBody,
} from "./plan.js";
import {
  aggregateReviews,
  parseReviewFromText,
  evaluateGates,
} from "./gates.js";
import {
  getPersona,
  getWorkflow,
  personaToAgentConfig,
  roleForStep,
  workflowSafetyError,
  wrapWithPersona,
} from "./personas.js";
import { finalizeSuccessfulApply } from "./run.js";
import { applyPatchBundle } from "../apply/journal.js";
import { ArtifactBus } from "./artifacts.js";
import { synthesizeFromBus } from "./synthesis.js";
import { buildEvidenceReport, writeEvidenceReport } from "./evidence.js";
import {
  describeControlPlan,
  missionStageForWorkflowJob,
  missionLabel,
} from "./control_plan.js";
import { runTestsInIsolation } from "./tests.js";

export interface WorkflowRunOptions {
  store: UniChatStore;
  dataRoot: string;
  conversationId: string;
  destinationRoot: string;
  prompt: string;
  workflowId: string;
  baselineMode?: BaselineMode;
  testCommand?: string;
  autoApply?: boolean;
  autoApprovePermissions?: boolean;
  maxRounds?: number;
  /**
   * Resume a paused workflow (awaitApproval) from checkpoint.nextStepIndex.
   * Reuses isolation + artifacts from the prior run when possible.
   */
  resumeFrom?: { runId: string };
  onEvent?: (ev: TimelineEvent) => void;
}

interface StepOutput {
  stepIndex: number;
  stepId: string;
  personaName: string;
  agentId: string;
  job: string;
  label: string;
  text: string;
  sessionReused: boolean;
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + "…";
}

function planSnapshot(plan: ConversationPlan | null): string {
  if (!plan) return "(no plan yet)";
  return JSON.stringify(
    {
      goals: plan.goals,
      risks: plan.risks,
      steps: plan.steps,
      openQuestions: plan.openQuestions,
      tickets: plan.tickets.map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description,
        status: t.status,
        depends_on: t.dependsOn ?? [],
        yields: t.yields,
      })),
      reviewNotes: plan.reviewNotes,
    },
    null,
    2,
  );
}

/** True only when review JSON explicitly includes a `tickets` key (not markdown heuristics). */
export function extractExplicitTicketsJson(
  text: string,
): unknown[] | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fence?.[1], text].filter(Boolean) as string[];
  for (const c of candidates) {
    const start = c.indexOf("{");
    const end = c.lastIndexOf("}");
    if (start < 0 || end <= start) continue;
    try {
      const obj = JSON.parse(c.slice(start, end + 1)) as Record<
        string,
        unknown
      >;
      if (Array.isArray(obj.tickets)) return obj.tickets as unknown[];
      // Also accept full plan-shaped objects with tickets only
    } catch {
      /* try next */
    }
  }
  return null;
}

/**
 * Merge plan-creator output with plan-reviewer output.
 * Replace tickets only when reviewer JSON explicitly includes `tickets`.
 */
export function mergePlanAfterReview(
  existing: ConversationPlan | null,
  reviewText: string,
  reviewedTreeId: string,
): ConversationPlan {
  const now = new Date().toISOString();
  // Plan review JSON has no isolation tree binding — do not fail closed on tree id.
  const parsedReview = parseReviewFromText(reviewText, reviewedTreeId, {
    requireTreeBinding: false,
  });
  const reparsed = parsePlanFromText(reviewText);
  const explicitTickets = extractExplicitTicketsJson(reviewText);
  const base =
    existing ??
    ({
      goals: [],
      risks: [],
      steps: [],
      openQuestions: [],
      tickets: [],
      rawText: reviewText,
      createdAt: now,
      updatedAt: now,
    } satisfies ConversationPlan);

  let tickets = base.tickets;
  if (explicitTickets != null) {
    // Re-parse with plan parser so shapes normalize; fall back to existing if empty
    const fromReview = reparsed.tickets?.length
      ? reparsed.tickets
      : base.tickets;
    const prevById = new Map(base.tickets.map((t) => [t.id, t]));
    tickets = fromReview.map((t) => {
      const prev = prevById.get(t.id);
      return {
        ...t,
        status:
          prev && (prev.status === "done" || prev.status === "in_progress")
            ? prev.status
            : t.status,
        runId: prev?.runId,
        activity: prev?.activity,
      };
    });
  }

  // goals/risks only overwrite when review JSON looks like a full plan (has tickets key)
  const overwriteMeta = explicitTickets != null;

  return {
    ...base,
    goals:
      overwriteMeta && reparsed.goals?.length ? reparsed.goals : base.goals,
    risks:
      overwriteMeta && reparsed.risks?.length ? reparsed.risks : base.risks,
    steps:
      overwriteMeta && reparsed.steps?.length ? reparsed.steps : base.steps,
    openQuestions:
      overwriteMeta && reparsed.openQuestions?.length
        ? reparsed.openQuestions
        : base.openQuestions,
    tickets,
    reviewNotes: parsedReview.summary || reviewText.slice(0, 2000),
    reviewFindings: parsedReview.findings,
    rawText: `${base.rawText || ""}\n\n--- PLAN REVIEW ---\n${reviewText}`.trim(),
    updatedAt: now,
  };
}

export async function executeWorkflowRun(
  opts: WorkflowRunOptions,
): Promise<RunRecord> {
  const settings = loadSettings(opts.dataRoot);
  const workflow = getWorkflow(settings, opts.workflowId);
  if (!workflow?.steps?.length) {
    throw new Error(`Workflow not found or empty: ${opts.workflowId}`);
  }
  const safetyError = workflowSafetyError(workflow);
  if (safetyError) throw new Error(safetyError);

  const resuming = Boolean(opts.resumeFrom?.runId);
  const prior = resuming
    ? opts.store.getRun(opts.resumeFrom!.runId)
    : null;
  if (resuming && !prior) {
    throw new Error(`Resume run not found: ${opts.resumeFrom!.runId}`);
  }

  const runId = prior?.id ?? uuid();
  const now = new Date().toISOString();
  const workDir =
    prior?.checkpoint?.workDir ||
    path.join(opts.dataRoot, "runs", runId);
  await mkdir(workDir, { recursive: true });

  let run: RunRecord;
  if (prior) {
    run = prior;
    run.prompt = opts.prompt || run.prompt;
    run.state = "created";
    run.error = undefined;
    run.outcome = undefined;
    opts.store.updateRun(run);
  } else {
    run = {
      id: runId,
      conversationId: opts.conversationId,
      state: "created",
      baselineMode: opts.baselineMode ?? settings.pipeline.defaultBaselineMode,
      destinationRoot: path.resolve(opts.destinationRoot),
      prompt: opts.prompt,
      testCommand:
        opts.testCommand || settings.pipeline.defaultTestCommand || undefined,
      maxRounds: opts.maxRounds ?? settings.pipeline.maxRounds ?? 5,
      currentRound: 0,
      autoApply: opts.autoApply ?? settings.pipeline.autoApplyDefault ?? false,
      taskContext: {
        userIntent: opts.prompt,
        mode: "workflow",
        acceptanceNotes: `Workflow: ${workflow.name} (${workflow.id})`,
      },
      createdAt: now,
      updatedAt: now,
    };
    opts.store.createRun(run);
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
      runId: run.id,
      kind,
      actor,
      summary,
      payload,
      createdAt: new Date().toISOString(),
    };
    opts.store.addTimeline(ev);
    opts.onEvent?.(ev);
  };

  registerActiveRun(run.id, opts.conversationId);
  let lastText = prior?.checkpoint?.lastEditorText ?? "";
  let lastReviewSummary = prior?.checkpoint?.lastReviewSummary ?? "";
  let changeCount = prior?.checkpoint?.changeCount ?? 0;
  const stepOutputs: StepOutput[] = [];
  /** Same CLI+role as previous step → reuse session so agents "talk" in-thread. */
  let lastSessionKey: string | null = null;
  const priorBus = resuming ? await ArtifactBus.load(workDir) : null;
  const bus = new ArtifactBus(run.id, workDir, priorBus?.artifacts ?? []);
  let concreteReviews: ReviewResult[] = [
    ...(prior?.checkpoint?.workflowReviews ?? []),
  ];
  let lastReview: ReviewResult | null =
    concreteReviews.length > 0 && run.resultTreeId
      ? aggregateReviews(concreteReviews, run.resultTreeId)
      : null;
  let lastGates: GateResult[] = [];
  let lastGatesOk: boolean | undefined;
  let testsPassed = true;
  let testDetail = "no tests configured";
  const startStep =
    resuming && typeof prior?.checkpoint?.nextStepIndex === "number"
      ? prior.checkpoint.nextStepIndex
      : 0;

  try {
    emit(
      "workflow_start",
      "orchestrator",
      resuming
        ? `Resume workflow “${workflow.name}” from step ${startStep + 1}`
        : `Workflow “${workflow.name}” · ${workflow.steps.length} step(s)`,
      {
        chatVisible: true,
        workflow,
        resume: resuming,
        controlPlan: describeControlPlan({
          mode: "workflow",
          workflowName: workflow.name,
          stepCount: workflow.steps.length,
        }),
      },
    );
    bus.push({
      kind: "mission",
      label: "Control plan",
      summary: describeControlPlan({
        mode: "workflow",
        workflowName: workflow.name,
        stepCount: workflow.steps.length,
      }),
    });

    const needsWrite = workflow.steps.some(
      (s) => s.job === "edit" || s.job === "implement" || s.job === "custom",
    );
    const mode = run.baselineMode;
    const dest = run.destinationRoot;

    let iso: Awaited<ReturnType<typeof createIsolation>>;
    let blobRoot: string;

    if (
      resuming &&
      prior?.isolationPath &&
      prior.baselineId &&
      prior.checkpoint?.blobRoot
    ) {
      // Reuse isolation epoch (do not re-copy workspace)
      const { BlobStore } = await import("../workspace/blobs.js");
      blobRoot = prior.checkpoint.blobRoot;
      const blobStore = new BlobStore(blobRoot);
      await blobStore.init();
      const { loadBaselineInventory } = await import(
        "../workspace/baseline_persist.js"
      );
      const invPath =
        prior.checkpoint.baselineInventoryPath ||
        path.join(workDir, "baseline-inventory.json");
      const baseline = await loadBaselineInventory(invPath);
      if (!baseline) {
        throw new Error(
          `Cannot resume workflow: baseline inventory missing at ${invPath}`,
        );
      }
      const policy = loadPolicy(prior.isolationPath);
      iso = {
        isolationPath: prior.isolationPath,
        baseline,
        policy,
        mode,
        destinationRoot: dest,
        blobStore,
        metaPath: path.join(workDir, "isolation-meta.json"),
      };
      run.isolationPath = prior.isolationPath;
      run.baselineId = prior.baselineId;
      run.patchBundlePath = prior.patchBundlePath;
      run.resultTreeId = prior.resultTreeId;
      opts.store.updateRun(run);
      emit(
        "isolation_reused",
        "system",
        "Resuming workflow on existing isolation",
        { isolationPath: prior.isolationPath, chatVisible: false },
      );
    } else {
      run.state = "isolating";
      opts.store.updateRun(run);
      iso = await createIsolation({
        destinationRoot: dest,
        mode,
        workDir,
      });
      const invPath = await saveBaselineInventory(workDir, iso.baseline);
      blobRoot = path.join(workDir, "blobs");
      run.isolationPath = iso.isolationPath;
      run.baselineId = iso.baseline.baselineId;
      opts.store.updateRun(run);
      opts.store.setConversationEpoch({
        conversationId: opts.conversationId,
        destinationRoot: dest,
        baselineMode: mode,
        isolationPath: iso.isolationPath,
        baselineId: iso.baseline.baselineId,
        workDir,
        baselineInventoryPath: invPath,
        blobRoot,
        generation: 1,
        updatedAt: new Date().toISOString(),
      });
      emit(
        "isolated",
        "system",
        `Isolation ready for workflow (write=${needsWrite})`,
        { isolationPath: iso.isolationPath, chatVisible: false },
      );
    }

    const pool = getSessionPool(opts.store);
    const autoApprove = Boolean(opts.autoApprovePermissions);

    for (let i = startStep; i < workflow.steps.length; i++) {
      if (isCancelled(run.id)) {
        run.state = "cancelled";
        run.outcome = "cancelled";
        run.error = "Cancelled by user";
        opts.store.updateRun(run);
        emit("cancelled", "system", "Workflow cancelled", {
          chatVisible: true,
        });
        return run;
      }

      const step = workflow.steps[i]!;
      const persona = getPersona(settings, step.personaId);
      if (!persona) {
        throw new Error(
          `Step ${step.id}: persona ${step.personaId} not found`,
        );
      }
      const role = roleForStep(step, persona);
      const cliId = (step.agentId || persona.agentId || "").trim();
      if (!cliId) {
        throw new Error(
          `Step ${i + 1} (${step.label || step.job}): choose a CLI/agent for this step`,
        );
      }
      const { agent } = personaToAgentConfig(settings, persona, role, cliId);
      const sessionRole = role === "primary" ? "editor" : "reviewer";
      const sessionKey = `${cliId}::${sessionRole}`;
      // Reuse ACP session when same CLI + role as previous step so step N
      // continues the conversation (shared history). New session when CLI/role
      // changes — full structured handoff is still injected into the prompt.
      const forceNew = lastSessionKey !== sessionKey;

      run.currentRound = i + 1;
      run.state =
        step.job === "edit" || step.job === "implement" || step.job === "custom"
          ? "editing"
          : step.job === "review" || step.job === "review_plan"
            ? "reviewing"
            : "editing";
      opts.store.updateRun(run);

      const planNow =
        opts.store.getConversation(opts.conversationId)?.plan ?? null;

      const mission = missionStageForWorkflowJob(step.job);
      emit(
        "workflow_step",
        "orchestrator",
        `Step ${i + 1}/${workflow.steps.length}: ${persona.name} · ${cliId} · ${step.label || step.job}` +
          (forceNew ? " (new session)" : " (continuing session)"),
        {
          // Process log + run-card cast timeline only (D034 — not chat spam)
          chatVisible: false,
          stepIndex: i,
          totalSteps: workflow.steps.length,
          step,
          persona: {
            id: persona.id,
            name: persona.name,
            agentId: cliId,
          },
          agentId: cliId,
          sessionReused: !forceNew,
          handoffFrom: i > 0 ? stepOutputs[i - 1] : null,
          missionStage: mission,
          missionLabel: missionLabel(mission),
        },
      );
      emit(
        "mission_stage",
        "orchestrator",
        `Mission · ${missionLabel(mission)} (step ${i + 1}/${workflow.steps.length})`,
        {
          chatVisible: false,
          missionStage: mission,
          stepIndex: i,
        },
      );

      let reviewTreeId = run.resultTreeId;
      let reviewPatchSummary: string | undefined;
      if (step.job === "review") {
        try {
          const policy = loadPolicy(iso.isolationPath);
          const bundle = await buildPatchBundle({
            baseline: iso.baseline,
            isolationPath: iso.isolationPath,
            policy,
            blobStore: iso.blobStore,
            runId: run.id,
            roundId: i + 1,
          });
          reviewTreeId = bundle.resultTreeId;
          run.resultTreeId = bundle.resultTreeId;
          changeCount = bundle.entries.length;
          reviewPatchSummary = summarizeBundle(bundle);
          opts.store.updateRun(run);
        } catch {
          /* still prompt; parser will fail closed without tree binding */
        }
      }

      const body = buildStepBody(step, opts.prompt, {
        lastText,
        lastReviewSummary,
        changeCount,
        plan: planNow,
        baselineId: iso.baseline.baselineId,
        stepOutputs,
        stepIndex: i,
        sessionContinuing: !forceNew,
        resultTreeId: reviewTreeId,
        patchSummary: reviewPatchSummary,
      });
      const prompt = wrapWithPersona(persona, step, body, {
        userIntent: opts.prompt,
      });

      const bind = await pool.getOrCreate({
        conversationId: opts.conversationId,
        role: sessionRole,
        agent,
        cwd: iso.isolationPath,
        autoApprovePermissions: autoApprove,
        runId: run.id,
        forceNew,
        dataRoot: opts.dataRoot,
        sandboxMode: role === "primary" ? "editor" : "reviewer",
      });
      attachClient(run.id, bind.client);
      lastSessionKey = sessionKey;

      emit(
        "agent_session",
        "system",
        `${persona.name} session ${bind.sessionId}${bind.reused ? " (reused — continues prior step)" : " (new)"}`,
        {
          chatVisible: true,
          reused: bind.reused,
          sessionId: bind.sessionId,
          agentId: cliId,
          stepIndex: i,
        },
      );

      const result = await bind.client.prompt(prompt);
      lastText = result.text;

      stepOutputs.push({
        stepIndex: i,
        stepId: step.id,
        personaName: persona.name,
        agentId: cliId,
        job: step.job,
        label: step.label || step.job,
        text: result.text,
        sessionReused: bind.reused,
      });
      bus.pushStepText({
        stepIndex: i,
        personaName: persona.name,
        job: step.job,
        text: result.text,
        sessionReused: bind.reused,
      });

      emit(
        "workflow_step_done",
        agent.id === "codex" ? "codex" : "grok",
        `${persona.name}: ${truncate(result.text, 400)}`,
        {
          chatVisible: true,
          fullText: result.text,
          stepIndex: i,
          personaName: persona.name,
          job: step.job,
          agentId: cliId,
          sessionReused: bind.reused,
        },
      );

      // Side effects by job — plan handoff is critical
      if (step.job === "plan") {
        const plan = parsePlanFromText(result.text);
        opts.store.updateConversationMeta(opts.conversationId, { plan });
        bus.pushPlan(plan, i);
        emit(
          "plan_ready",
          "system",
          `Plan ready · ${plan.tickets.length} ticket(s) (from ${persona.name})`,
          { chatVisible: true, plan, stepIndex: i },
        );
      } else if (step.job === "review_plan") {
        const existing =
          opts.store.getConversation(opts.conversationId)?.plan ?? null;
        const next = mergePlanAfterReview(
          existing,
          result.text,
          iso.baseline.baselineId,
        );
        opts.store.updateConversationMeta(opts.conversationId, { plan: next });
        lastReviewSummary = [
          next.reviewNotes || "",
          ...(next.reviewFindings || []).map(
            (f) => `[${f.severity}] ${f.message}`,
          ),
        ].join("\n");
        bus.pushPlan(next, i);
        bus.push({
          kind: "review",
          label: "Plan review",
          stepIndex: i,
          summary: next.reviewNotes?.slice(0, 200),
          data: { findings: next.reviewFindings },
        });
        emit(
          "plan_review_done",
          agent.id === "codex" ? "codex" : "grok",
          `Plan review by ${persona.name}: ${truncate(next.reviewNotes || "", 200)}`,
          {
            chatVisible: true,
            plan: next,
            stepIndex: i,
          },
        );
        // Re-emit plan_ready so UI ticket board refreshes with merged tickets
        emit(
          "plan_ready",
          "system",
          `Tickets updated after review · ${next.tickets.length} ticket(s)`,
          { chatVisible: true, plan: next, stepIndex: i, afterReview: true },
        );
      } else if (
        step.job === "edit" ||
        step.job === "implement" ||
        step.job === "custom"
      ) {
        // custom may also produce a plan JSON — try soft-parse
        if (step.job === "custom") {
          const maybe = parsePlanFromText(result.text);
          if (maybe.tickets?.length) {
            opts.store.updateConversationMeta(opts.conversationId, {
              plan: maybe,
            });
            bus.pushPlan(maybe, i);
            emit(
              "plan_ready",
              "system",
              `Plan extracted · ${maybe.tickets.length} ticket(s)`,
              { chatVisible: true, plan: maybe, stepIndex: i },
            );
          }
        }
        const policy = loadPolicy(iso.isolationPath);
        const bundle = await buildPatchBundle({
          baseline: iso.baseline,
          isolationPath: iso.isolationPath,
          policy,
          blobStore: iso.blobStore,
          runId: run.id,
          roundId: i + 1,
        });
        const bundlePath = await writePatchBundle(bundle, workDir);
        run.patchBundlePath = bundlePath;
        run.resultTreeId = bundle.resultTreeId;
        changeCount = bundle.entries.length;
        // A changed tree is a new concrete review surface. Earlier reviews no
        // longer gate it; the validator requires a later review step.
        if (
          concreteReviews.some(
            (review) => review.reviewedTreeId !== bundle.resultTreeId,
          )
        ) {
          concreteReviews = [];
          lastReview = null;
          lastGates = [];
          lastGatesOk = undefined;
        }
        opts.store.updateRun(run);
        bus.pushPatch({
          changeCount,
          resultTreeId: bundle.resultTreeId,
          baselineId: run.baselineId,
          stepIndex: i,
          summary: summarizeBundle(bundle),
        });
        emit("patch_bundle", "system", summarizeBundle(bundle), {
          changeCount,
          chatVisible: false,
        });

        // Stock path: run tests in isolation when configured
        if (run.testCommand && changeCount > 0) {
          run.state = "testing";
          opts.store.updateRun(run);
          emit("testing", "system", `Running tests: ${run.testCommand}`, {
            chatVisible: true,
            stepIndex: i,
          });
          const tr = await runTestsInIsolation({
            isolationPath: iso.isolationPath,
            command: run.testCommand,
            dataRoot: opts.dataRoot,
          });
          testsPassed = tr.passed;
          testDetail = tr.detail;
          bus.push({
            kind: "test",
            label: "Isolation tests",
            stepIndex: i,
            summary: testsPassed ? "passed" : "failed",
            data: { passed: testsPassed, detail: testDetail },
          });
          emit(
            "testing",
            "system",
            testsPassed ? "Tests passed" : `Tests failed: ${truncate(testDetail, 200)}`,
            { chatVisible: true, passed: testsPassed, detail: testDetail },
          );
        }
      } else if (step.job === "review") {
        const policy = loadPolicy(iso.isolationPath);
        const after = await scanInventory(iso.isolationPath, policy);
        const frozen = run.resultTreeId || after.baselineId;
        const review = parseReviewFromText(result.text, frozen);
        concreteReviews.push(review);
        lastReview = aggregateReviews(concreteReviews, frozen);
        lastReviewSummary = [
          lastReview.summary,
          ...lastReview.findings.map((f) => `[${f.severity}] ${f.message}`),
        ].join("\n");
        bus.pushReview(review, i);
        emit(
          "review_done",
          agent.id === "codex" ? "codex" : "grok",
          `${review.status}: ${truncate(review.summary, 200)}`,
          { chatVisible: false, review, stepIndex: i },
        );
        if (run.patchBundlePath && changeCount > 0) {
          const gates = evaluateGates({
            review: lastReview,
            testsPassed,
            testDetail,
            frozenTreeId: frozen,
            currentTreeId: frozen,
            reviewedTreeId: lastReview.reviewedTreeId,
            finalVerify: false,
          });
          lastGates = gates.gates;
          lastGatesOk = gates.ok;
          bus.pushGates(gates.gates, gates.ok, { stepIndex: i });
          emit(
            "gates",
            "orchestrator",
            gates.ok ? "Gates ok" : "Gates need attention",
            { gates: gates.gates, chatVisible: false, stepIndex: i },
          );
        }
      }

      if (step.awaitApproval && i < workflow.steps.length - 1) {
        await bus.persist();
        run.state = "awaiting_more_cycles";
        run.outcome = "awaiting_more_cycles";
        run.error = `Paused after step ${i + 1} (${step.label || step.job}) — continue workflow when ready`;
        run.checkpoint = {
          stage: "c5_review",
          lastEditorText: lastText,
          lastReviewSummary,
          changeCount,
          patchBundlePath: run.patchBundlePath,
          isolationPath: run.isolationPath,
          baselineId: run.baselineId,
          resultTreeId: run.resultTreeId,
          blobRoot,
          workDir,
          retryable: true,
          retryStage: "editor",
          taskContext: run.taskContext,
          pendingMoreCycles: true,
          nextStepIndex: i + 1,
          workflowId: workflow.id,
          workflowReviews: concreteReviews,
          missionStage: "review",
          gatesOk: lastGatesOk,
        };
        opts.store.updateRun(run);
        emit(
          "awaiting_more_cycles",
          "system",
          `Workflow paused after “${step.label || step.job}”. Continue to run step ${i + 2}.`,
          {
            chatVisible: true,
            stepIndex: i,
            nextStepIndex: i + 1,
            workflowId: workflow.id,
          },
        );
        return run;
      }
    }

    // —— Stock-style final verify before changes_ready / apply ——
    const finalPlan =
      opts.store.getConversation(opts.conversationId)?.plan ?? null;

    if (changeCount > 0 && run.patchBundlePath) {
      run.state = "verifying";
      opts.store.updateRun(run);
      emit("mission_stage", "orchestrator", "Mission · Verify", {
        chatVisible: false,
        missionStage: "verify",
      });

      if (run.testCommand && changeCount > 0) {
        const tr2 = await runTestsInIsolation({
          isolationPath: iso.isolationPath,
          command: run.testCommand,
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
      const frozen = run.resultTreeId || verifyTreeId;

      const reviewForGates = aggregateReviews(concreteReviews, frozen);
      const { ok, gates } = evaluateGates({
        review: reviewForGates,
        testsPassed,
        testDetail,
        frozenTreeId: frozen,
        currentTreeId: verifyTreeId,
        reviewedTreeId: reviewForGates.reviewedTreeId,
        finalVerify: true,
      });
      lastGates = gates;
      lastGatesOk = ok;
      bus.pushGates(gates, ok, { finalVerify: true });
      emit(
        "gates",
        "orchestrator",
        ok ? "All gates passed (workflow final verify)" : "Gates failed (workflow)",
        { gates, chatVisible: true, finalVerify: true },
      );

      if (!ok) {
        // Do not mark ready to apply when stock gates fail after concrete review
        const synthesis = synthesizeFromBus(bus, {
          userPrompt: opts.prompt,
          outcome: "failed",
          changeCount,
          plan: finalPlan,
          lastText,
          reviewStatus: reviewForGates.status,
          reviewSummary: lastReviewSummary,
          gatesOk: false,
          stepCount: stepOutputs.length,
          workflowName: workflow.name,
          mode: "workflow",
        });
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
          mode: "workflow",
          workflowId: workflow.id,
          workflowName: workflow.name,
          baselineId: run.baselineId,
          resultTreeId: run.resultTreeId,
          isolationPath: run.isolationPath,
          changeCount,
          outcome: "failed",
          state: "failed",
          tests: { passed: testsPassed, detail: testDetail },
          gates,
          gatesOk: false,
          review: {
            status: reviewForGates.status,
            summary: reviewForGates.summary,
            findingCount: reviewForGates.findings.length,
            reviewedTreeId: reviewForGates.reviewedTreeId,
          },
          artifacts: bus.list(),
          synthesis,
        });
        const evidencePath = await writeEvidenceReport(workDir, evidence);
        await bus.persist();
        run.state = "failed";
        run.outcome = "failed";
        run.error = `Workflow gates failed: ${gates
          .filter((g) => !g.ok)
          .map((g) => g.name)
          .join(", ")}`;
        run.checkpoint = {
          stage: "c6_gates",
          lastEditorText: lastText,
          lastReviewSummary,
          changeCount,
          patchBundlePath: run.patchBundlePath,
          isolationPath: run.isolationPath,
          baselineId: run.baselineId,
          resultTreeId: run.resultTreeId,
          blobRoot,
          workDir,
          evidencePath,
          workflowId: workflow.id,
          workflowReviews: concreteReviews,
          gatesOk: false,
          synthesisTitle: synthesis.title,
          missionStage: "verify",
          retryable: true,
          retryStage: "review",
          taskContext: run.taskContext,
        };
        opts.store.updateRun(run);
        emit("synthesis", "system", synthesis.title, {
          chatVisible: true,
          synthesis,
        });
        emit("evidence", "system", "Run evidence report written", {
          chatVisible: false,
          evidencePath,
          report: evidence,
        });
        emit("final_reply", "system", truncate(lastText || synthesis.markdown, 400), {
          fullText: lastText || synthesis.markdown,
          chatVisible: true,
          outcome: "failed",
          synthesis,
        });
        emit("failed", "system", run.error, { chatVisible: true, gates });
        return run;
      }

      // Refresh patch bundle after verify (stock parity)
      const finalBundle = await buildPatchBundle({
        baseline: iso.baseline,
        isolationPath: iso.isolationPath,
        policy,
        blobStore: iso.blobStore,
        runId: run.id,
        roundId: stepOutputs.length || 1,
      });
      run.patchBundlePath = await writePatchBundle(finalBundle, workDir);
      run.resultTreeId = finalBundle.resultTreeId;
      changeCount = finalBundle.entries.length;

      const synthesis = synthesizeFromBus(bus, {
        userPrompt: opts.prompt,
        outcome: "changes_ready",
        changeCount,
        plan: finalPlan,
        lastText,
        reviewStatus: reviewForGates.status,
        reviewSummary: lastReviewSummary,
        gatesOk: ok,
        stepCount: stepOutputs.length,
        workflowName: workflow.name,
        mode: "workflow",
      });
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
        mode: "workflow",
        workflowId: workflow.id,
        workflowName: workflow.name,
        baselineId: run.baselineId,
        resultTreeId: run.resultTreeId,
        isolationPath: run.isolationPath,
        changeCount,
        outcome: "changes_ready",
        state: "awaiting_approval",
        tests: { passed: testsPassed, detail: testDetail },
        gates,
        gatesOk: ok,
        review: {
          status: reviewForGates.status,
          summary: reviewForGates.summary,
          findingCount: reviewForGates.findings.length,
          reviewedTreeId: reviewForGates.reviewedTreeId,
        },
        artifacts: bus.list(),
        synthesis,
      });
      const evidencePath = await writeEvidenceReport(workDir, evidence);
      await bus.persist();

      run.state = "awaiting_approval";
      run.outcome = "changes_ready";
      run.checkpoint = {
        stage: "c7_outcome",
        lastEditorText: lastText,
        lastReviewSummary,
        changeCount,
        patchBundlePath: run.patchBundlePath,
        isolationPath: run.isolationPath,
        baselineId: run.baselineId,
        resultTreeId: run.resultTreeId,
        blobRoot,
        workDir,
        evidencePath,
        workflowId: workflow.id,
        workflowReviews: concreteReviews,
        gatesOk: ok,
        synthesisTitle: synthesis.title,
        missionStage: "apply",
        taskContext: run.taskContext,
      };
      opts.store.updateRun(run);

      emit("synthesis", "system", synthesis.title, {
        chatVisible: true,
        synthesis,
      });
      emit("evidence", "system", "Run evidence report written", {
        chatVisible: false,
        evidencePath,
        report: evidence,
      });
      emit(
        "awaiting_approval",
        "system",
        `Workflow done · ${changeCount} change(s) ready to apply (isolated)`,
        {
          chatVisible: true,
          changeCount,
          outcome: "changes_ready",
          synthesis,
          evidencePath,
        },
      );
      emit("final_reply", "system", truncate(lastText || synthesis.markdown, 400), {
        fullText: lastText || synthesis.markdown,
        chatVisible: true,
        outcome: "changes_ready",
        changeCount,
        synthesis,
        plan: finalPlan,
      });

      if (run.autoApply && ok) {
        run.state = "applying";
        opts.store.updateRun(run);
        const { readPatchBundle } = await import("../patch/bundle.js");
        const bundle = await readPatchBundle(run.patchBundlePath);
        // Stock parity: no silent force on conflict — quarantine instead
        const result = await applyPatchBundle({
          bundle,
          destinationRoot: run.destinationRoot,
          blobStore: iso.blobStore,
          workDir,
          runId: run.id,
        });
        run.journalPath = result.journalPath;
        if (result.status === "committed") {
          finalizeSuccessfulApply(opts.store, run, { fullBundle: true });
          emit("apply_done", "system", result.message, {
            outcome: "applied",
            chatVisible: true,
          });
        } else {
          run.state =
            result.status === "conflict" ? "quarantined" : "quarantined";
          run.outcome = "quarantined";
          run.error = result.message;
          opts.store.updateRun(run);
          emit("apply_conflict", "system", result.message, {
            chatVisible: true,
          });
        }
      } else if (run.autoApply && !ok) {
        emit(
          "apply_pending",
          "system",
          "Auto-apply skipped — gates not clean (use Apply / Force after review)",
          { chatVisible: true },
        );
      }
      return run;
    }

    // No file changes — still synthesize + evidence
    const synthesis = synthesizeFromBus(bus, {
      userPrompt: opts.prompt,
      outcome: "answered",
      changeCount: 0,
      plan: finalPlan,
      lastText,
      reviewStatus: lastReview?.status,
      reviewSummary: lastReviewSummary,
      gatesOk: lastGatesOk,
      stepCount: stepOutputs.length,
      workflowName: workflow.name,
      mode: "workflow",
    });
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
      mode: "workflow",
      workflowId: workflow.id,
      workflowName: workflow.name,
      baselineId: run.baselineId,
      resultTreeId: run.resultTreeId,
      isolationPath: run.isolationPath,
      changeCount: 0,
      outcome: "answered",
      state: "completed",
      tests: { passed: testsPassed, detail: testDetail },
      gates: lastGates,
      gatesOk: lastGatesOk,
      review: lastReview
        ? {
            status: lastReview.status,
            summary: lastReview.summary,
            findingCount: lastReview.findings.length,
            reviewedTreeId: lastReview.reviewedTreeId,
          }
        : undefined,
      artifacts: bus.list(),
      synthesis,
    });
    const evidencePath = await writeEvidenceReport(workDir, evidence);
    await bus.persist();

    run.state = "completed";
    run.outcome = "answered";
    run.checkpoint = {
      stage: "c7_outcome",
      lastEditorText: lastText,
      lastReviewSummary,
      changeCount: 0,
      isolationPath: run.isolationPath,
      baselineId: run.baselineId,
      blobRoot,
      workDir,
      evidencePath,
      workflowId: workflow.id,
      synthesisTitle: synthesis.title,
      missionStage: "done",
      taskContext: run.taskContext,
    };
    opts.store.updateRun(run);
    emit("synthesis", "system", synthesis.title, {
      chatVisible: true,
      synthesis,
    });
    emit("evidence", "system", "Run evidence report written", {
      chatVisible: false,
      evidencePath,
      report: evidence,
    });
    emit("final_reply", "system", truncate(synthesis.markdown, 400), {
      fullText: lastText || synthesis.markdown,
      chatVisible: true,
      outcome: "answered",
      plan: finalPlan,
      synthesis,
    });
    emit(
      "completed",
      "system",
      finalPlan?.tickets?.length
        ? `Workflow completed · ${finalPlan.tickets.length} ticket(s) on the board`
        : "Workflow completed (no file changes to apply)",
      { chatVisible: true, plan: finalPlan, synthesis },
    );
    return run;
  } catch (e) {
    run.state = "failed";
    run.outcome = "failed";
    run.error = e instanceof Error ? e.message : String(e);
    opts.store.updateRun(run);
    emit("failed", "system", run.error, { chatVisible: true });
    return run;
  } finally {
    unregisterActiveRun(run.id);
  }
}

function buildStepBody(
  step: WorkflowStep,
  userPrompt: string,
  ctx: {
    lastText: string;
    lastReviewSummary: string;
    changeCount: number;
    plan: ConversationPlan | null;
    baselineId: string;
    stepOutputs: StepOutput[];
    stepIndex: number;
    sessionContinuing: boolean;
    resultTreeId?: string;
    patchSummary?: string;
  },
): string {
  const history =
    ctx.stepOutputs.length > 0
      ? ctx.stepOutputs
          .map(
            (o) =>
              `### Step ${o.stepIndex + 1}: ${o.personaName} (${o.agentId}) — ${o.label} [${o.job}]` +
              (o.sessionReused ? " [continued session]" : " [new session]") +
              `\n${o.text.slice(0, 6000)}`,
          )
          .join("\n\n")
      : "";

  const handoffHeader = ctx.sessionContinuing
    ? `You are CONTINUING the same agent session as the previous step. Prior messages in this session are already in context; still honor the structured handoff below.\n\n`
    : ctx.stepOutputs.length > 0
      ? `You are a NEW session (different CLI/role or first step). You do NOT share chat history with prior steps — use the structured handoff only.\n\n`
      : "";

  const priorBlock =
    history.length > 0
      ? `\n## Handoff from prior workflow steps\n${history}\n`
      : "";

  const planBlock =
    ctx.plan != null
      ? `\n## Current structured plan (tickets)\n\`\`\`json\n${planSnapshot(ctx.plan)}\n\`\`\`\n`
      : "";

  const review =
    ctx.lastReviewSummary.trim().length > 0
      ? `\n## Last review findings\n${ctx.lastReviewSummary.slice(0, 3000)}\n`
      : "";

  switch (step.job) {
    case "ask":
      return (
        handoffHeader +
        `Answer the user (read-only). Do not edit files.\nBaseline: ${ctx.baselineId}\n\nUser:\n${userPrompt}${priorBlock}${planBlock}`
      );
    case "plan":
      // Raw task body only — wrapWithPersona applies a single envelope.
      return (
        handoffHeader +
        planTaskBody(userPrompt, ctx.plan) +
        priorBlock +
        review +
        `\nIf prior steps already drafted tickets, refine them rather than ignoring them.`
      );
    case "review_plan": {
      const structured = planSnapshot(ctx.plan);
      const fallback = ctx.lastText || "(no plan text)";
      return (
        handoffHeader +
        planReviewTaskBody(
          structured !== "(no plan yet)"
            ? structured
            : fallback.slice(0, 12000),
          userPrompt,
          ctx.plan,
        ) +
        priorBlock +
        `\nIMPORTANT: You are reviewing the plan from the previous step. Address that plan explicitly. If you revise tickets, return the full updated tickets array in JSON.`
      );
    }
    case "review":
      return (
        handoffHeader +
        `Review the CONCRETE isolation workspace and any recent changes (read-only).\n` +
        `Change count (patch entries so far): ${ctx.changeCount}\n` +
        (ctx.resultTreeId
          ? `result_tree_id (you MUST set reviewed_tree_id to this exact value): ${ctx.resultTreeId}\n`
          : `result_tree_id: (orchestrator will supply; still emit reviewed_tree_id)\n`) +
        (ctx.patchSummary
          ? `Patch summary:\n${ctx.patchSummary.slice(0, 6000)}\n`
          : "") +
        `Respond with review.v1 JSON (status, decision, iterate, feedback_for_editor, summary, reviewed_tree_id, findings).\n` +
        `User intent:\n${userPrompt}${priorBlock}${planBlock}`
      );
    case "edit":
    case "custom":
      return (
        handoffHeader +
        `You may edit files under the isolation workspace cwd only.\n` +
        `Baseline id: ${ctx.baselineId}\n\nUser request:\n${userPrompt}${priorBlock}${planBlock}${review}`
      );
    case "implement":
      return (
        handoffHeader +
        `Implement the next queued ticket from the plan if present; otherwise implement the user request.\n` +
        `Isolation only. Baseline: ${ctx.baselineId}\n\nUser:\n${userPrompt}${priorBlock}${planBlock}`
      );
    default:
      return handoffHeader + `User:\n${userPrompt}${priorBlock}${planBlock}`;
  }
}
