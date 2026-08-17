import { describe, expect, it } from "vitest";
import {
  adHocTicketPlan,
  applyTicketOps,
  extractTicketOps,
  nextRunnableTicket,
} from "./ticket_ops.js";
import {
  inferSpineMode,
  normalizeConversationMode,
  planIsApproved,
} from "./modes.js";

describe("ticket_ops", () => {
  it("treats op create as upsert and keeps nested description", () => {
    const text = `\`\`\`json
{"ticket_ops":[
  {"op":"create","ticket":{"id":"T-1","title":"Draft taxonomy","description":"Define media/OTT domain terms","status":"queued","depends_on":[],"yields":"taxonomy.md"}}
]}
\`\`\``;
    const { ops } = extractTicketOps(text);
    expect(ops).toHaveLength(1);
    expect(ops[0]).toMatchObject({
      op: "upsert",
      ticket: {
        id: "T-1",
        title: "Draft taxonomy",
        description: "Define media/OTT domain terms",
        yields: "taxonomy.md",
      },
    });
    const applied = applyTicketOps(null, text, "plan_draft");
    expect(applied.applied).toBe(1);
    expect(applied.plan.tickets[0]).toMatchObject({
      id: "T-1",
      description: "Define media/OTT domain terms",
      yields: "taxonomy.md",
    });
  });

  it("extracts ticket_ops from fenced JSON", () => {
    const text = `Done
\`\`\`json
{
  "ticket_ops": [
    { "op": "set_status", "id": "t1", "status": "review", "activity": "ready" }
  ]
}
\`\`\``;
    const { ops } = extractTicketOps(text);
    expect(ops).toHaveLength(1);
    expect(ops[0]!.op).toBe("set_status");
  });

  it("applies plan_draft full tickets replace", () => {
    const text = `\`\`\`json
{"tickets":[{"id":"t1","title":"A","description":"a","status":"queued"},{"id":"t2","title":"B","description":"b","status":"queued"}]}
\`\`\``;
    const r = applyTicketOps(null, text, "plan_draft");
    expect(r.plan.tickets).toHaveLength(2);
    expect(r.plan.approvalStatus).toBe("draft");
  });

  it("execute_active only mutates active ticket status", () => {
    const base = adHocTicketPlan("do thing");
    base.tickets.push({
      id: "t2",
      title: "Other",
      description: "x",
      status: "queued",
    });
    base.activeTicketId = "t1";
    const text = `\`\`\`json
{"ticket_ops":[
  {"op":"set_status","id":"t1","status":"review"},
  {"op":"set_status","id":"t2","status":"done"}
]}
\`\`\``;
    const r = applyTicketOps(base, text, "execute_active", {
      activeTicketId: "t1",
    });
    expect(r.plan.tickets.find((t) => t.id === "t1")!.status).toBe("review");
    expect(r.plan.tickets.find((t) => t.id === "t2")!.status).toBe("queued");
  });

  it("nextRunnableTicket honors depends_on", () => {
    const plan = adHocTicketPlan("x");
    plan.tickets = [
      {
        id: "t1",
        title: "A",
        description: "",
        status: "queued",
      },
      {
        id: "t2",
        title: "B",
        description: "",
        status: "queued",
        dependsOn: ["t1"],
      },
    ];
    expect(nextRunnableTicket(plan)?.id).toBe("t1");
    plan.tickets[0]!.status = "done";
    expect(nextRunnableTicket(plan)?.id).toBe("t2");
  });
});

describe("modes", () => {
  it("normalizes legacy change/implement to execute", () => {
    expect(normalizeConversationMode("change")).toBe("execute");
    expect(normalizeConversationMode("implement")).toBe("execute");
    expect(normalizeConversationMode("full")).toBe("execute");
  });

  it("infers spine modes", () => {
    expect(inferSpineMode("What does auth do?")).toBe("ask");
    expect(inferSpineMode("make a plan for rate limits")).toBe("plan");
    expect(inferSpineMode("Add rate limiting to login")).toBe("execute");
  });

  it("planIsApproved", () => {
    const p = adHocTicketPlan("x");
    expect(planIsApproved(p)).toBe(true);
    p.approvalStatus = "draft";
    expect(planIsApproved(p)).toBe(false);
  });
});
