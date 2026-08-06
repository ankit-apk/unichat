import { describe, it, expect } from "vitest";
import { parseReviewFromText, evaluateGates, needsRevision } from "./gates.js";

describe("gates", () => {
  it("parses fenced JSON review", () => {
    const text = `Looks ok.\n\`\`\`json\n{"status":"aligned","summary":"fine","reviewed_tree_id":"abc","findings":[]}\n\`\`\``;
    const r = parseReviewFromText(text, "abc");
    expect(r.status).toBe("aligned");
    expect(r.reviewedTreeId).toBe("abc");
    expect(needsRevision(r)).toBe(false);
  });

  it("flags high findings as needs revision", () => {
    const r = parseReviewFromText(
      JSON.stringify({
        status: "needs_attention",
        summary: "bug",
        reviewed_tree_id: "t1",
        findings: [{ severity: "high", message: "null deref" }],
      }),
      "t1",
    );
    expect(needsRevision(r)).toBe(true);
  });

  it("does not treat 'not aligned' as aligned", () => {
    const r = parseReviewFromText(
      "This change is not aligned with the requirements.",
      "tree1",
    );
    expect(r.status).not.toBe("aligned");
    expect(r.status === "needs_attention" || r.status === "malformed").toBe(
      true,
    );
  });

  it("final verify requires stable hash", () => {
    const review = {
      status: "aligned" as const,
      summary: "ok",
      findings: [],
      reviewedTreeId: "tree1",
      rawText: "",
    };
    const fail = evaluateGates({
      review,
      testsPassed: true,
      testDetail: "ok",
      frozenTreeId: "tree1",
      currentTreeId: "tree2",
      reviewedTreeId: "tree1",
      finalVerify: true,
    });
    expect(fail.ok).toBe(false);
    expect(fail.gates.find((g) => g.name === "stable_hash")?.ok).toBe(false);

    const pass = evaluateGates({
      review,
      testsPassed: true,
      testDetail: "ok",
      frozenTreeId: "tree1",
      currentTreeId: "tree1",
      reviewedTreeId: "tree1",
      finalVerify: true,
    });
    expect(pass.ok).toBe(true);
  });
});
