import { describe, expect, it } from "vitest";
import { synthesizeRun } from "./synthesis.js";
import { ArtifactBus } from "./artifacts.js";
import { synthesizeFromBus } from "./synthesis.js";
import { buildEvidenceReport } from "./evidence.js";
import {
  assertSeparateIsolationsForParallel,
  missionStageFromRunState,
  describeControlPlan,
} from "./control_plan.js";
import { runReliabilityPack } from "./reliability.js";

describe("synthesis", () => {
  it("builds one user-facing card for multi-step ready outcome", () => {
    const s = synthesizeRun({
      userPrompt: "Ship health endpoint",
      outcome: "changes_ready",
      changeCount: 3,
      stepCount: 4,
      reviewStatus: "aligned",
      gatesOk: true,
      workflowName: "Plan→Review→Edit",
      plan: {
        goals: ["health"],
        risks: [],
        steps: [],
        openQuestions: [],
        tickets: [
          {
            id: "t1",
            title: "API",
            description: "",
            status: "review",
          },
        ],
        rawText: "",
        createdAt: "",
        updatedAt: "",
      },
      lastText: "Implemented /health",
    });
    expect(s.title).toMatch(/change/i);
    expect(s.changeCount).toBe(3);
    expect(s.ticketCount).toBe(1);
    expect(s.markdown).toContain("Next");
    expect(s.nextActions.length).toBeGreaterThan(0);
  });

  it("reads step_text count from artifact bus", () => {
    const bus = new ArtifactBus("r1", "/tmp/unichat-syn-test");
    bus.pushStepText({
      stepIndex: 0,
      personaName: "David",
      job: "plan",
      text: "plan text",
    });
    bus.pushStepText({
      stepIndex: 1,
      personaName: "Lucy",
      job: "review_plan",
      text: "review text",
      sessionReused: false,
    });
    const s = synthesizeFromBus(bus, {
      userPrompt: "x",
      outcome: "answered",
      changeCount: 0,
      workflowName: "crew",
    });
    expect(s.stepCount).toBe(2);
  });
});

describe("evidence", () => {
  it("includes invariants", () => {
    const r = buildEvidenceReport({
      runId: "r",
      conversationId: "c",
      destinationRoot: "/p",
      prompt: "hi",
      changeCount: 0,
    });
    expect(r.schemaVersion).toBe(1);
    expect(r.invariants.length).toBeGreaterThanOrEqual(4);
  });
});

describe("control_plan", () => {
  it("maps run states to mission stages", () => {
    expect(missionStageFromRunState("editing")).toBe("edit");
    expect(missionStageFromRunState("awaiting_approval")).toBe("apply");
  });

  it("rejects shared isolation multi-writer", () => {
    const bad = assertSeparateIsolationsForParallel({
      isolationPaths: ["/a", "/a"],
      writerCount: 2,
    });
    expect(bad.ok).toBe(false);
    expect(describeControlPlan({ mode: "change", maxRounds: 3 })).toMatch(
      /stock change/,
    );
  });
});

describe("reliability pack", () => {
  it("passes offline", () => {
    const { ok, checks } = runReliabilityPack();
    expect(ok, checks.filter((c) => !c.ok).map((c) => c.id).join(",")).toBe(
      true,
    );
  });
});
