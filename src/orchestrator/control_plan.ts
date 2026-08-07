/**
 * Control-plan vocabulary shared by stock align runs and custom workflows.
 * Mission stage labels for UX; checkpoint stage ids for resume.
 * Parallel work: separate isolations only (never multi-writer on one tree).
 */
import type { CheckpointStage, RunState, WorkflowStepJob } from "../types.js";

/** User-facing mission stages (Super-like labels, UniChat safety semantics). */
export type MissionStageId =
  | "intent"
  | "isolate"
  | "edit"
  | "test"
  | "review"
  | "verify"
  | "apply"
  | "done";

export interface MissionStage {
  id: MissionStageId;
  label: string;
  checkpoint?: CheckpointStage;
}

export const MISSION_STAGES: MissionStage[] = [
  { id: "intent", label: "Intent", checkpoint: "c0_intent" },
  { id: "isolate", label: "Isolate", checkpoint: "c1_isolation" },
  { id: "edit", label: "Edit", checkpoint: "c2_editor" },
  { id: "test", label: "Test", checkpoint: "c3_tests" },
  { id: "review", label: "Review", checkpoint: "c5_review" },
  { id: "verify", label: "Verify", checkpoint: "c6_gates" },
  { id: "apply", label: "Apply", checkpoint: "c7_outcome" },
  { id: "done", label: "Done", checkpoint: "c7_outcome" },
];

/** Map durable run state → mission stage for live UI. */
export function missionStageFromRunState(state: RunState | string): MissionStageId {
  switch (state) {
    case "created":
    case "baselining":
      return "intent";
    case "isolating":
      return "isolate";
    case "editing":
    case "revising":
      return "edit";
    case "testing":
      return "test";
    case "reviewing":
      return "review";
    case "verifying":
    case "verifying_destination":
      return "verify";
    case "awaiting_approval":
    case "applying":
      return "apply";
    case "completed":
    case "cancelled":
    case "failed":
    case "quarantined":
      return "done";
    case "awaiting_more_cycles":
    case "awaiting_permission":
      return "review";
    default:
      return "intent";
  }
}

export function missionLabel(id: MissionStageId): string {
  return MISSION_STAGES.find((s) => s.id === id)?.label ?? id;
}

export function checkpointFromMission(id: MissionStageId): CheckpointStage {
  const s = MISSION_STAGES.find((x) => x.id === id);
  return s?.checkpoint ?? "c0_intent";
}

/** Workflow job → primary mission stage for that step. */
export function missionStageForWorkflowJob(job: WorkflowStepJob): MissionStageId {
  switch (job) {
    case "ask":
    case "plan":
    case "review_plan":
      return "review";
    case "edit":
    case "implement":
    case "custom":
      return "edit";
    case "review":
      return "review";
    default:
      return "intent";
  }
}

/**
 * Guardrail: parallel work must use separate isolations.
 * Returns an error message if a multi-writer conflict is requested.
 */
export function assertSeparateIsolationsForParallel(opts: {
  isolationPaths: string[];
  writerCount: number;
}): { ok: true } | { ok: false; error: string } {
  if (opts.writerCount <= 1) return { ok: true };
  const unique = new Set(opts.isolationPaths.map((p) => pathNormalize(p)));
  if (unique.size < opts.writerCount) {
    return {
      ok: false,
      error:
        "Parallel writers require separate isolations (AGENTS.md). " +
        "Refusing multi-writer on a shared isolation path.",
    };
  }
  return { ok: true };
}

function pathNormalize(p: string): string {
  return p.replace(/\/+$/, "") || p;
}

/** Compact control-plan description for timeline / evidence. */
export function describeControlPlan(opts: {
  mode: string;
  workflowName?: string;
  stepCount?: number;
  maxRounds?: number;
}): string {
  if (opts.workflowName) {
    return `Control plan: workflow “${opts.workflowName}” · ${opts.stepCount ?? "?"} step(s) · stock gates on apply`;
  }
  return `Control plan: stock ${opts.mode} · maxRounds=${opts.maxRounds ?? "?"} · isolate→edit→test→review→gates→apply`;
}
