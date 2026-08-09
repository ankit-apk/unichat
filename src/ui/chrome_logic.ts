/**
 * Pure UI helpers for chat-first chrome (DESIGN.md §11.7).
 * No DOM. Used by unit tests; keep app.js behavior aligned.
 */

export type UiMode =
  | "auto"
  | "ask"
  | "plan"
  | "tickets"
  | "execute"
  | "workflow";

export function normalizeUiMode(m: string | undefined | null): UiMode {
  const v = String(m || "auto").toLowerCase();
  if (v === "full" || v === "fast" || v === "change" || v === "implement")
    return "execute";
  if (
    v === "auto" ||
    v === "ask" ||
    v === "plan" ||
    v === "tickets" ||
    v === "execute" ||
    v === "workflow"
  ) {
    return v;
  }
  return "auto";
}

/** Which extra mode options to show in the composer select. */
export function contextualModeOptions(input: {
  ticketCount: number;
  workflowCount: number;
  currentMode?: string;
}): { tickets: boolean; workflow: boolean } {
  const mode = normalizeUiMode(input.currentMode);
  return {
    tickets:
      input.ticketCount > 0 || mode === "tickets" || mode === "plan",
    workflow: input.workflowCount > 0 || mode === "workflow",
  };
}

/**
 * Team recipe picker visibility (composer).
 * Empty "Stock pipeline" value is not a recipe — hide unless Workflow mode.
 */
export function workflowControlVisible(
  mode: string | undefined | null,
  recipeId: string | null | undefined,
): boolean {
  const m = normalizeUiMode(mode);
  return m === "workflow" || Boolean(recipeId);
}

/** User-facing name for workflow mode / settings (API remains "workflow"). */
export function teamRecipeLabel(): string {
  return "Team recipe";
}

/**
 * Composer cast strip under the recipe picker.
 * Empty when no recipe selected.
 */
export function recipeCastStripText(
  recipeName: string | null | undefined,
  castLine: string | null | undefined,
): string | null {
  if (!recipeName && !castLine) return null;
  if (castLine) return castLine;
  return recipeName || null;
}

export type SafetyKind =
  | "ready"
  | "read_only"
  | "working_isolation"
  | "ready_to_apply"
  | "applied"
  | "failed"
  | "paused";

export function safetyStateLabel(
  mode: string,
  run?: {
    state?: string;
    outcome?: string;
    patchBundlePath?: string;
  } | null,
  running = false,
): { kind: SafetyKind; label: string } {
  const m = normalizeUiMode(mode);
  if (running) {
    return { kind: "working_isolation", label: "Working in isolation" };
  }
  if (run?.outcome === "applied" || run?.state === "completed" && run?.outcome === "applied") {
    return { kind: "applied", label: "Applied" };
  }
  if (
    run?.outcome === "changes_ready" ||
    run?.state === "awaiting_approval"
  ) {
    return { kind: "ready_to_apply", label: "Ready to apply" };
  }
  if (
    run?.state === "failed" ||
    run?.state === "quarantined" ||
    run?.outcome === "failed" ||
    run?.outcome === "quarantined"
  ) {
    return { kind: "failed", label: "Needs attention" };
  }
  if (
    run?.state === "awaiting_more_cycles" ||
    run?.state === "awaiting_permission"
  ) {
    return { kind: "paused", label: "Paused — action needed" };
  }
  if (m === "ask" || m === "plan" || m === "tickets") {
    return { kind: "read_only", label: "Read-only" };
  }
  if (m === "execute" || m === "workflow") {
    return { kind: "ready", label: "Isolated until Apply" };
  }
  return { kind: "ready", label: "Ready" };
}

/** Run-summary action visibility (hidden, not just disabled). */
export function runActionVisibility(run: {
  state?: string;
  outcome?: string;
  patchBundlePath?: string;
  error?: string;
  checkpoint?: { changeCount?: number; workflowId?: string };
} | null): {
  approvePlan: boolean;
  requestChanges: boolean;
  executeNext: boolean;
  reviewChanges: boolean;
  apply: boolean;
  forceApply: boolean;
  retry: boolean;
  continueReview: boolean;
} {
  if (!run) {
    return {
      approvePlan: false,
      requestChanges: false,
      executeNext: false,
      reviewChanges: false,
      apply: false,
      forceApply: false,
      retry: false,
      continueReview: false,
    };
  }
  const changeCount = Number(run.checkpoint?.changeCount || 0);
  const hasPatch = Boolean(run.patchBundlePath) && changeCount > 0;
  const awaiting = run.state === "awaiting_approval" || run.outcome === "changes_ready";
  const conflict =
    (run.state === "failed" || run.state === "quarantined") &&
    /conflict/i.test(run.error || "");
  const retryable =
    run.state === "failed" ||
    run.state === "quarantined" ||
    run.state === "awaiting_permission";
  return {
    approvePlan: false, // plan approval driven by plan draft, not run alone
    requestChanges: false,
    executeNext: false,
    reviewChanges: hasPatch || awaiting,
    apply: awaiting,
    forceApply: conflict,
    retry: retryable,
    continueReview: run.state === "awaiting_more_cycles",
  };
}

/** Empty selection must never mean apply-all for selective apply. */
export function selectiveApplyAllowed(selectedPaths: string[]): {
  ok: boolean;
  reason?: string;
} {
  if (!selectedPaths.length) {
    return { ok: false, reason: "Select at least one file to apply" };
  }
  return { ok: true };
}

export function updateDiffSelectedCount(selected: number, total: number): string {
  return `${selected} of ${total} selected`;
}
