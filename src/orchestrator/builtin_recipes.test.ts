import { describe, it, expect } from "vitest";
import {
  listBuiltinRecipes,
  resolveRunInvocation,
  isBuiltinRecipeId,
  defaultRecipeId,
} from "./builtin_recipes.js";

describe("builtin_recipes", () => {
  it("lists four built-ins", () => {
    expect(listBuiltinRecipes().map((r) => r.id)).toEqual([
      "builtin.smart",
      "builtin.quick_qa",
      "builtin.plan_change",
      "builtin.ship_carefully",
    ]);
  });

  it("ship carefully forces review + manual apply", () => {
    const r = resolveRunInvocation({
      recipeId: "builtin.ship_carefully",
      skipReviewDefault: true,
      autoApplyDefault: true,
      bodyAutoApply: true,
    });
    expect(r.mode).toBe("execute");
    expect(r.skipReview).toBe(false);
    expect(r.autoApply).toBe(false);
    expect(r.source).toBe("builtin");
  });

  it("quick qa maps to ask", () => {
    const r = resolveRunInvocation({
      recipeId: "builtin.quick_qa",
      reviewAskWithSecondAgent: true,
    });
    expect(r.mode).toBe("ask");
    expect(r.autoApply).toBe(false);
    expect(r.reviewAskWithSecondAgent).toBe(false);
  });

  it("plan change waits for the user to request a second opinion", () => {
    const r = resolveRunInvocation({ recipeId: "builtin.plan_change" });
    expect(r.mode).toBe("plan");
    expect(r.reviewPlanWithSecondAgent).toBe(false);
  });

  it("custom workflow id is custom source", () => {
    const r = resolveRunInvocation({
      recipeId: "wf_abc",
      autoApplyDefault: true,
    });
    expect(r.source).toBe("custom");
    expect(r.mode).toBe("workflow");
    expect(r.workflowId).toBe("wf_abc");
    expect(r.reviewPlanWithSecondAgent).toBe(false);
  });

  it("recipeId builtin wins over conflicting workflowId (safety)", () => {
    const r = resolveRunInvocation({
      recipeId: "builtin.ship_carefully",
      workflowId: "wf_evil",
      bodyAutoApply: true,
      autoApplyDefault: true,
      skipReviewDefault: true,
    });
    expect(r.source).toBe("builtin");
    expect(r.recipeId).toBe("builtin.ship_carefully");
    expect(r.mode).toBe("execute");
    expect(r.workflowId).toBeUndefined();
    expect(r.skipReview).toBe(false);
    expect(r.autoApply).toBe(false);
  });

  it("legacy execute honors autoApply and skipReview settings", () => {
    const r = resolveRunInvocation({
      mode: "execute",
      autoApplyDefault: true,
      bodyAutoApply: true,
      skipReviewDefault: false,
    });
    expect(r.source).toBe("legacy_mode");
    expect(r.mode).toBe("execute");
    expect(r.autoApply).toBe(true);
    expect(r.skipReview).toBe(false);
  });

  it("legacy workflow falls back to defaultWorkflowId", () => {
    const r = resolveRunInvocation({
      mode: "workflow",
      defaultWorkflowId: "wf_default",
    });
    expect(r.source).toBe("legacy_mode");
    expect(r.workflowId).toBe("wf_default");
    expect(r.mode).toBe("workflow");
  });

  it("isBuiltinRecipeId and default", () => {
    expect(isBuiltinRecipeId("builtin.smart")).toBe(true);
    expect(isBuiltinRecipeId("wf_x")).toBe(false);
    expect(defaultRecipeId()).toBe("builtin.smart");
  });
});
