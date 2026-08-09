import { describe, expect, it } from "vitest";
import {
  contextualModeOptions,
  normalizeUiMode,
  runActionVisibility,
  safetyStateLabel,
  selectiveApplyAllowed,
  updateDiffSelectedCount,
  workflowControlVisible,
  recipeCastStripText,
  teamRecipeLabel,
} from "./chrome_logic.js";

describe("normalizeUiMode", () => {
  it("maps legacy change/implement to execute", () => {
    expect(normalizeUiMode("change")).toBe("execute");
    expect(normalizeUiMode("implement")).toBe("execute");
    expect(normalizeUiMode("auto")).toBe("auto");
  });
});

describe("contextualModeOptions", () => {
  it("hides tickets and workflow when empty", () => {
    expect(
      contextualModeOptions({ ticketCount: 0, workflowCount: 0 }),
    ).toEqual({ tickets: false, workflow: false });
  });
  it("shows tickets when board has items or mode is tickets", () => {
    expect(
      contextualModeOptions({ ticketCount: 2, workflowCount: 0 }),
    ).toEqual({ tickets: true, workflow: false });
    expect(
      contextualModeOptions({
        ticketCount: 0,
        workflowCount: 0,
        currentMode: "tickets",
      }),
    ).toEqual({ tickets: true, workflow: false });
  });
  it("shows workflow when recipes exist", () => {
    expect(
      contextualModeOptions({ ticketCount: 0, workflowCount: 1 }),
    ).toEqual({ tickets: false, workflow: true });
  });
});

describe("workflowControlVisible", () => {
  it("hides for Auto with empty Default pipeline", () => {
    expect(workflowControlVisible("auto", "")).toBe(false);
    expect(workflowControlVisible("auto", null)).toBe(false);
  });
  it("shows in Workflow mode even without a recipe id", () => {
    expect(workflowControlVisible("workflow", "")).toBe(true);
  });
  it("shows when a recipe is selected in any mode", () => {
    expect(workflowControlVisible("auto", "wf-1")).toBe(true);
    expect(workflowControlVisible("execute", "wf-1")).toBe(true);
  });
});

describe("team recipe chrome", () => {
  it("labels recipes for UI", () => {
    expect(teamRecipeLabel()).toBe("Team recipe");
  });
  it("builds cast strip text", () => {
    expect(recipeCastStripText(null, null)).toBeNull();
    expect(recipeCastStripText("Careful change", "David → Lucy")).toBe(
      "David → Lucy",
    );
    expect(recipeCastStripText("Careful change", null)).toBe("Careful change");
  });
});

describe("safetyStateLabel", () => {
  it("read-only for ask/plan", () => {
    expect(safetyStateLabel("ask").label).toBe("Read-only");
    expect(safetyStateLabel("plan").label).toBe("Read-only");
  });
  it("ready to apply when awaiting approval", () => {
    expect(
      safetyStateLabel("execute", {
        state: "awaiting_approval",
        outcome: "changes_ready",
      }).kind,
    ).toBe("ready_to_apply");
  });
  it("working when running", () => {
    expect(safetyStateLabel("execute", null, true).kind).toBe(
      "working_isolation",
    );
  });
});

describe("runActionVisibility", () => {
  it("shows review+apply only when patch ready", () => {
    const v = runActionVisibility({
      state: "awaiting_approval",
      outcome: "changes_ready",
      patchBundlePath: "/x",
      checkpoint: { changeCount: 2 },
    });
    expect(v.reviewChanges).toBe(true);
    expect(v.apply).toBe(true);
    expect(v.forceApply).toBe(false);
  });
  it("force apply only on conflict", () => {
    const v = runActionVisibility({
      state: "failed",
      error: "apply conflict on path",
      patchBundlePath: "/x",
      checkpoint: { changeCount: 1 },
    });
    expect(v.forceApply).toBe(true);
    expect(v.retry).toBe(true);
  });
  it("continue review only at ceiling pause", () => {
    const v = runActionVisibility({ state: "awaiting_more_cycles" });
    expect(v.continueReview).toBe(true);
    expect(v.apply).toBe(false);
  });
});

describe("selectiveApplyAllowed", () => {
  it("blocks empty selection", () => {
    expect(selectiveApplyAllowed([]).ok).toBe(false);
  });
  it("allows non-empty", () => {
    expect(selectiveApplyAllowed(["a.ts"]).ok).toBe(true);
  });
  it("count label", () => {
    expect(updateDiffSelectedCount(0, 5)).toBe("0 of 5 selected");
  });
});
