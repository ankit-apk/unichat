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
});
