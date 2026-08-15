import { describe, expect, it } from "vitest";
import type { RunRecord } from "../types.js";
import { isCreateTicketsRun } from "./create_tickets.js";

function run(overrides: Partial<RunRecord> = {}): RunRecord {
  const now = new Date().toISOString();
  return {
    id: "r1",
    conversationId: "c1",
    state: "completed",
    outcome: "answered",
    baselineMode: "include_local",
    destinationRoot: "/tmp/project",
    prompt: "plan a change",
    maxRounds: 3,
    currentRound: 1,
    autoApply: false,
    taskContext: { userIntent: "plan a change", mode: "plan" },
    checkpoint: {
      stage: "c7_outcome",
      lastEditorText: "prose plan",
      reviewAvailable: true,
      ticketsAvailable: true,
    },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("create tickets from plan", () => {
  it("accepts a completed plan with prose", () => {
    expect(isCreateTicketsRun(run())).toBe(true);
  });

  it("rejects ask and execute runs", () => {
    expect(
      isCreateTicketsRun(
        run({ taskContext: { userIntent: "q", mode: "ask" } }),
      ),
    ).toBe(false);
    expect(
      isCreateTicketsRun(
        run({
          state: "awaiting_approval",
          outcome: "changes_ready",
          taskContext: { userIntent: "edit", mode: "execute" },
        }),
      ),
    ).toBe(false);
  });
});
