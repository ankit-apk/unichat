/**
 * Custom multi-persona workflow runner.
 * Reuses isolation, patch bundles, plan parse, and journaled apply gates.
 * Persona system prompts are prompt-layer only.
 */
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { v4 as uuid } from "uuid";
import type {
  BaselineMode,
  RunRecord,
  TimelineEvent,
  WorkflowStep,
} from "../types.js";
import { UniChatStore } from "../store/db.js";
import { createIsolation } from "../workspace/isolation.js";
import { scanInventory } from "../workspace/inventory.js";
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
import { parsePlanFromText, planPrompt, planReviewPrompt } from "./plan.js";
import { parseReviewFromText, evaluateGates } from "./gates.js";
import {
  getPersona,
  getWorkflow,
  personaToAgentConfig,
  roleForStep,
  wrapWithPersona,
} from "./personas.js";
import { finalizeSuccessfulApply } from "./run.js";
import { applyPatchBundle } from "../apply/journal.js";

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
  onEvent?: (ev: TimelineEvent) => void;
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + "…";
}

export async function executeWorkflowRun(
  opts: WorkflowRunOptions,
): Promise<RunRecord> {
  const settings = loadSettings(opts.dataRoot);
  const workflow = getWorkflow(settings, opts.workflowId);
  if (!workflow?.steps?.length) {
    throw new Error(`Workflow not found or empty: ${opts.workflowId}`);
  }

  const runId = uuid();
  const now = new Date().toISOString();
  const workDir = path.join(opts.dataRoot, "runs", runId);
  await mkdir(workDir, { recursive: true });

  const run: RunRecord = {
    id: runId,
    conversationId: opts.conversationId,
    state: "created",
    baselineMode: opts.baselineMode ?? settings.pipeline.defaultBaselineMode,
    destinationRoot: path.resolve(opts.destinationRoot),
    prompt: opts.prompt,
    testCommand: opts.testCommand || settings.pipeline.defaultTestCommand || undefined,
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
  let lastText = "";
  let lastReviewSummary = "";
  let changeCount = 0;

  try {
    emit(
      "workflow_start",
      "orchestrator",
      `Workflow “${workflow.name}” · ${workflow.steps.length} step(s)`,
      { chatVisible: true, workflow },
    );

    const needsWrite = workflow.steps.some(
      (s) => s.job === "edit" || s.job === "implement" || s.job === "custom",
    );
    const mode = run.baselineMode;
    const dest = run.destinationRoot;

    run.state = "isolating";
    opts.store.updateRun(run);
    const iso = await createIsolation({
      destinationRoot: dest,
      mode,
      workDir,
    });
    const invPath = await saveBaselineInventory(workDir, iso.baseline);
    const blobRoot = path.join(workDir, "blobs");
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

    const pool = getSessionPool(opts.store);
    const autoApprove = Boolean(opts.autoApprovePermissions);

    for (let i = 0; i < workflow.steps.length; i++) {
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
      run.currentRound = i + 1;
      run.state =
        step.job === "edit" || step.job === "implement" || step.job === "custom"
          ? "editing"
          : step.job === "review" || step.job === "review_plan"
            ? "reviewing"
            : "editing";
      opts.store.updateRun(run);

      emit(
        "workflow_step",
        "orchestrator",
        `Step ${i + 1}/${workflow.steps.length}: ${persona.name} · ${cliId} · ${step.label || step.job}`,
        {
          chatVisible: true,
          stepIndex: i,
          step,
          persona: {
            id: persona.id,
            name: persona.name,
            agentId: cliId,
          },
          agentId: cliId,
        },
      );

      const body = buildStepBody(step, opts.prompt, {
        lastText,
        lastReviewSummary,
        changeCount,
        plan: opts.store.getConversation(opts.conversationId)?.plan ?? null,
        baselineId: iso.baseline.baselineId,
      });
      const prompt = wrapWithPersona(persona, step, body);

      const bind = await pool.getOrCreate({
        conversationId: opts.conversationId,
        role: role === "primary" ? "editor" : "reviewer",
        agent,
        cwd: iso.isolationPath,
        autoApprovePermissions: autoApprove,
        runId: run.id,
        forceNew: true,
        dataRoot: opts.dataRoot,
        sandboxMode: role === "primary" ? "editor" : "reviewer",
      });
      attachClient(run.id, bind.client);

      const result = await bind.client.prompt(prompt);
      lastText = result.text;

      emit(
        "workflow_step_done",
        agent.id === "codex" ? "codex" : "grok",
        truncate(result.text, 400),
        {
          chatVisible: true,
          fullText: result.text,
          stepIndex: i,
          personaName: persona.name,
          job: step.job,
        },
      );

      // Side effects by job
      if (step.job === "plan") {
        const plan = parsePlanFromText(result.text);
        opts.store.updateConversationMeta(opts.conversationId, { plan });
        emit("plan_ready", "system", `Plan ready · ${plan.tickets.length} ticket(s)`, {
          chatVisible: true,
          plan,
        });
      } else if (step.job === "review_plan") {
        const plan = opts.store.getConversation(opts.conversationId)?.plan;
        if (plan) {
          const parsed = parseReviewFromText(result.text, iso.baseline.baselineId);
          const next = {
            ...plan,
            reviewNotes: parsed.summary || result.text.slice(0, 2000),
            reviewFindings: parsed.findings,
            updatedAt: new Date().toISOString(),
          };
          opts.store.updateConversationMeta(opts.conversationId, { plan: next });
          emit("plan_review_done", "system", `Plan review: ${parsed.status}`, {
            chatVisible: true,
            review: parsed,
          });
        }
      } else if (
        step.job === "edit" ||
        step.job === "implement" ||
        step.job === "custom"
      ) {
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
        opts.store.updateRun(run);
        emit(
          "patch_bundle",
          "system",
          summarizeBundle(bundle),
          { changeCount, chatVisible: false },
        );
      } else if (step.job === "review") {
        const policy = loadPolicy(iso.isolationPath);
        const after = await scanInventory(iso.isolationPath, policy);
        const treeId = after.baselineId; // not ideal; use resultTreeId if set
        const frozen = run.resultTreeId || treeId;
        const review = parseReviewFromText(result.text, frozen);
        lastReviewSummary = [
          review.summary,
          ...review.findings.map((f) => `[${f.severity}] ${f.message}`),
        ].join("\n");
        emit("review_done", agent.id === "codex" ? "codex" : "grok", `${review.status}: ${truncate(review.summary, 200)}`, {
          chatVisible: true,
          review,
        });
        if (run.patchBundlePath && changeCount > 0) {
          const gates = evaluateGates({
            review,
            testsPassed: true,
            testDetail: "skipped in workflow step",
            frozenTreeId: frozen,
            currentTreeId: frozen,
            reviewedTreeId: review.reviewedTreeId || frozen,
            finalVerify: false,
          });
          emit("gates", "orchestrator", gates.ok ? "Gates ok" : "Gates need attention", {
            gates: gates.gates,
            chatVisible: false,
          });
        }
      }

      if (step.awaitApproval && i < workflow.steps.length - 1) {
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
          blobRoot,
          workDir,
          retryable: true,
          retryStage: "editor",
          taskContext: run.taskContext,
          pendingMoreCycles: true,
        };
        opts.store.updateRun(run);
        emit(
          "awaiting_more_cycles",
          "system",
          `Workflow paused after “${step.label || step.job}”. Send another message or continue to proceed (re-run workflow for full resume in v1).`,
          { chatVisible: true, stepIndex: i },
        );
        return run;
      }
    }

    // Final outcome
    if (changeCount > 0 && run.patchBundlePath) {
      run.state = "awaiting_approval";
      run.outcome = "changes_ready";
      opts.store.updateRun(run);
      emit(
        "awaiting_approval",
        "system",
        `Workflow done · ${changeCount} change(s) ready to apply (isolated)`,
        {
          chatVisible: true,
          changeCount,
          outcome: "changes_ready",
        },
      );
      emit(
        "final_reply",
        "system",
        truncate(lastText, 400),
        {
          fullText: lastText,
          chatVisible: true,
          outcome: "changes_ready",
          changeCount,
        },
      );

      if (run.autoApply) {
        run.state = "applying";
        opts.store.updateRun(run);
        const { readPatchBundle } = await import("../patch/bundle.js");
        const bundle = await readPatchBundle(run.patchBundlePath);
        let result = await applyPatchBundle({
          bundle,
          destinationRoot: run.destinationRoot,
          blobStore: iso.blobStore,
          workDir,
          runId: run.id,
        });
        if (result.status === "conflict") {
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
          finalizeSuccessfulApply(opts.store, run, { fullBundle: true });
          emit("apply_done", "system", result.message, {
            outcome: "applied",
            chatVisible: true,
          });
        } else {
          run.state = result.status === "conflict" ? "failed" : "quarantined";
          run.outcome = run.state === "failed" ? "failed" : "quarantined";
          run.error = result.message;
          opts.store.updateRun(run);
          emit("apply_conflict", "system", result.message, { chatVisible: true });
        }
      }
      return run;
    }

    run.state = "completed";
    run.outcome = "answered";
    opts.store.updateRun(run);
    emit("final_reply", "system", truncate(lastText, 400), {
      fullText: lastText,
      chatVisible: true,
      outcome: "answered",
    });
    emit("completed", "system", "Workflow completed (no file changes to apply)", {
      chatVisible: true,
    });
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
    plan: import("../types.js").ConversationPlan | null;
    baselineId: string;
  },
): string {
  const prior =
    ctx.lastText.trim().length > 0
      ? `\nPrior step output (truncated):\n${ctx.lastText.slice(0, 4000)}\n`
      : "";
  const review =
    ctx.lastReviewSummary.trim().length > 0
      ? `\nLast review findings:\n${ctx.lastReviewSummary.slice(0, 2000)}\n`
      : "";

  switch (step.job) {
    case "ask":
      return `Answer the user (read-only). Do not edit files.\nBaseline: ${ctx.baselineId}\n\nUser:\n${userPrompt}${prior}`;
    case "plan":
      return (
        planPrompt(userPrompt) +
        prior +
        review +
        `\nAlso consider any prior review when splitting tickets.`
      );
    case "review_plan": {
      const raw = ctx.plan?.rawText || ctx.lastText || "(no plan yet)";
      return planReviewPrompt(raw, userPrompt);
    }
    case "edit":
    case "custom":
      return (
        `You may edit files under the isolation workspace cwd only.\n` +
        `Baseline id: ${ctx.baselineId}\n\nUser request:\n${userPrompt}${prior}${review}`
      );
    case "implement":
      return (
        `Implement the next queued ticket from the plan if present; otherwise implement the user request.\n` +
        `Isolation only. Baseline: ${ctx.baselineId}\n\nUser:\n${userPrompt}${prior}`
      );
    case "review":
      return (
        `Review the CONCRETE isolation workspace and any recent changes (read-only).\n` +
        `Change count (patch entries so far): ${ctx.changeCount}\n` +
        `Respond with JSON status (aligned|needs_attention|blocked), summary, findings.\n` +
        `User intent:\n${userPrompt}${prior}`
      );
    default:
      return `User:\n${userPrompt}${prior}`;
  }
}


