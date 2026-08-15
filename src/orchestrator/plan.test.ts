import { describe, expect, it } from "vitest";
import { markTicket, nextQueuedTicket, parsePlanFromText } from "./plan.js";

describe("parsePlanFromText", () => {
  it("parses JSON tickets", () => {
    const text = `Here is the plan.
\`\`\`json
{
  "goals": ["Ship feature"],
  "risks": ["scope"],
  "steps": ["A", "B"],
  "open_questions": [],
  "tickets": [
    { "id": "t1", "title": "Add API", "description": "Implement endpoint", "status": "queued" },
    { "id": "t2", "title": "Tests", "description": "Add tests", "status": "queued" }
  ]
}
\`\`\``;
    const plan = parsePlanFromText(text);
    expect(plan.goals).toContain("Ship feature");
    expect(plan.tickets).toHaveLength(2);
    expect(plan.tickets[0]!.id).toBe("t1");
  });

  it("does not invent tickets from prose when asked not to", () => {
    const plan = parsePlanFromText(
      `## Goals\n- Ship feature\n\n## Approach\nChange the API layer.`,
      { inventTickets: false },
    );
    expect(plan.tickets).toEqual([]);
    expect(plan.goals.length).toBeGreaterThan(0);
  });
});

describe("ticket helpers", () => {
  it("marks active and finds next queued", () => {
    const plan = parsePlanFromText(`{"goals":[],"tickets":[{"id":"t1","title":"A","description":"a","status":"queued"},{"id":"t2","title":"B","description":"b","status":"queued"}]}`);
    const next = nextQueuedTicket(plan)!;
    expect(next.id).toBe("t1");
    const updated = markTicket(plan, "t1", "in_progress", "working");
    expect(updated.activeTicketId).toBe("t1");
    expect(updated.tickets[0]!.status).toBe("in_progress");
  });

  it("clears activeTicketId when leaving in_progress", () => {
    const plan = parsePlanFromText(
      `{"goals":[],"tickets":[{"id":"t1","title":"A","description":"a","status":"queued"}]}`,
    );
    const active = markTicket(plan, "t1", "in_progress", "working");
    expect(active.activeTicketId).toBe("t1");
    const review = markTicket(active, "t1", "review", "ready");
    expect(review.activeTicketId).toBeUndefined();
    expect(review.tickets[0]!.status).toBe("review");
    const done = markTicket(review, "t1", "done", "Applied");
    expect(done.activeTicketId).toBeUndefined();
  });

  it("skips in_progress and review when picking next queued", () => {
    let plan = parsePlanFromText(
      `{"goals":[],"tickets":[{"id":"t1","title":"A","description":"a","status":"queued"},{"id":"t2","title":"B","description":"b","status":"queued"}]}`,
    );
    plan = markTicket(plan, "t1", "in_progress");
    expect(nextQueuedTicket(plan)?.id).toBe("t2");
    plan = markTicket(plan, "t1", "review");
    expect(nextQueuedTicket(plan)?.id).toBe("t2");
  });
});
