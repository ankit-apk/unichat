import { describe, expect, it } from "vitest";
import type { RunRecord } from "../types.js";
import { isReviewableResponseRun } from "./on_demand_review.js";

function run(overrides: Partial<RunRecord> = {}): RunRecord {
  const now = new Date().toISOString();
  return {
    id: "r1",
    conversationId: "c1",
    state: "completed",
    outcome: "answered",
    baselineMode: "include_local",
    destinationRoot: "/tmp/project",
    prompt: "question",
    maxRounds: 3,
    currentRound: 1,
    autoApply: false,
    taskContext: { userIntent: "question", mode: "ask" },
    checkpoint: {
      stage: "c7_outcome",
      lastEditorText: "answer",
      reviewAvailable: true,
    },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("on-demand response review", () => {
  it("accepts completed ask/plan responses", () => {
    expect(isReviewableResponseRun(run())).toBe(true);
    expect(
      isReviewableResponseRun(
        run({ taskContext: { userIntent: "plan", mode: "plan" } }),
      ),
    ).toBe(true);
  });

  it("does not mistake an apply-ready code run for optional answer review", () => {
    expect(
      isReviewableResponseRun(
        run({
          state: "awaiting_approval",
          outcome: "changes_ready",
          taskContext: { userIntent: "edit", mode: "execute" },
        }),
      ),
    ).toBe(false);
  });

  it("allows another review of the same answer after one completes", () => {
    expect(
      isReviewableResponseRun(
        run({
          checkpoint: {
            stage: "c7_outcome",
            lastEditorText: "answer",
            reviewAvailable: true,
            reviewCount: 1,
          },
        }),
      ),
    ).toBe(true);
  });

  it("does not require a pre-selected reviewer flag", () => {
    expect(
      isReviewableResponseRun(
        run({
          checkpoint: {
            stage: "c7_outcome",
            lastEditorText: "answer",
          },
        }),
      ),
    ).toBe(true);
  });
});
