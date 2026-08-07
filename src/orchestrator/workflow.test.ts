import { describe, expect, it } from "vitest";
import { mergePlanAfterReview } from "./workflow.js";
import type { ConversationPlan } from "../types.js";

function basePlan(): ConversationPlan {
  return {
    goals: ["Ship feature"],
    risks: ["scope"],
    steps: ["A", "B"],
    openQuestions: [],
    tickets: [
      {
        id: "t1",
        title: "Add API",
        description: "Implement endpoint",
        status: "queued",
      },
      {
        id: "t2",
        title: "Tests",
        description: "Add tests",
        status: "queued",
      },
    ],
    rawText: "original plan",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("mergePlanAfterReview", () => {
  it("keeps tickets when reviewer only critiques", () => {
    const review = `Looks mostly fine.
\`\`\`json
{
  "status": "needs_attention",
  "summary": "Add acceptance criteria",
  "findings": [{ "severity": "medium", "message": "t1 needs AC" }]
}
\`\`\``;
    const next = mergePlanAfterReview(basePlan(), review, "tree1");
    expect(next.tickets).toHaveLength(2);
    expect(next.tickets[0]!.title).toBe("Add API");
    expect(next.reviewNotes).toMatch(/acceptance/i);
    expect(next.reviewFindings?.length).toBeGreaterThan(0);
  });

  it("replaces tickets when reviewer returns updated tickets array", () => {
    const review = `Revised split.
\`\`\`json
{
  "status": "needs_attention",
  "summary": "Split API work",
  "findings": [],
  "tickets": [
    { "id": "t1", "title": "API models", "description": "schema", "status": "queued" },
    { "id": "t2", "title": "API routes", "description": "handlers", "status": "queued" },
    { "id": "t3", "title": "Tests", "description": "coverage", "status": "queued" }
  ]
}
\`\`\``;
    const next = mergePlanAfterReview(basePlan(), review, "tree1");
    expect(next.tickets).toHaveLength(3);
    expect(next.tickets[0]!.title).toBe("API models");
    expect(next.tickets[2]!.id).toBe("t3");
  });
});
