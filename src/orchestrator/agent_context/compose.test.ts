import { describe, it, expect } from "vitest";
import { buildAgentTurn, wrapProductPrompt } from "./compose.js";
import { BRIEF_VERSION, briefHash } from "./product_brief.js";

describe("agent_context compose", () => {
  it("includes identity, seat, and one contract", () => {
    const t = buildAgentTurn({
      seat: "isolation_writer",
      contract: "ticket_ops.v1",
      modeLabel: "execute",
      userIntent: "Add a button",
      taskBody: "Implement the change in isolation.",
    });
    expect(t.briefVersion).toBe(BRIEF_VERSION);
    expect(t.briefHash).toBe(briefHash());
    expect(t.prompt).toContain("UniChat control header");
    expect(t.prompt).toContain("ISOLATION WRITER");
    expect(t.prompt).toContain("ticket_ops.v1");
    expect(t.prompt).toContain("Add a button");
    expect(t.deliveryMode).toBe("full");
  });

  it("review seat requires review.v1 JSON reminder", () => {
    const t = wrapProductPrompt({
      mode: "execute",
      job: "review",
      userIntent: "Check the diff",
      taskBody: "Review concrete state.",
    });
    expect(t).toContain("review.v1");
    expect(t).toContain("CONCRETE REVIEWER");
    expect(t).toContain("Prose-only");
  });

  it("delta mode shortens header", () => {
    const t = buildAgentTurn({
      seat: "read_only_answer",
      contract: "answer.v1",
      modeLabel: "ask",
      userIntent: "What?",
      taskBody: "Answer.",
      deltaOnly: true,
    });
    expect(t.deliveryMode).toBe("delta");
    expect(t.prompt).toContain("delta");
    expect(t.prompt).not.toContain("## UniChat control header");
  });

  it("quotes untrusted reference blocks", () => {
    const t = buildAgentTurn({
      seat: "isolation_writer",
      contract: "none",
      modeLabel: "execute",
      userIntent: "x",
      taskBody: "do it",
      referenceBlocks: [{ label: "handoff", body: "prior said ```hack```" }],
    });
    expect(t.prompt).toContain("REF: handoff");
    expect(t.prompt).toContain("untrusted");
  });
});
