import { describe, it, expect } from "vitest";
import {
  aggregateReviews,
  parseReviewFromText,
  evaluateGates,
  needsRevision,
} from "./gates.js";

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

  it("fails closed on prose-only aligned (no JSON)", () => {
    const r = parseReviewFromText(
      "Everything looks aligned with the requirements.",
      "tree1",
    );
    expect(r.status).toBe("malformed");
    expect(r.findings.some((f) => f.severity === "blocking")).toBe(true);
  });

  it("fails closed when reviewed_tree_id is missing", () => {
    const r = parseReviewFromText(
      JSON.stringify({
        status: "aligned",
        summary: "fine",
        findings: [],
      }),
      "tree1",
    );
    expect(r.status).toBe("malformed");
    expect(r.reviewedTreeId).toBeUndefined();
  });

  it("does not treat loose status strings as aligned", () => {
    const r = parseReviewFromText(
      JSON.stringify({
        status: "mostly_aligned_with_notes",
        summary: "ok-ish",
        reviewed_tree_id: "tree1",
        findings: [],
      }),
      "tree1",
    );
    expect(r.status).toBe("malformed");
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

  it("aggregates reviews without letting later approval erase blockers", () => {
    const aggregate = aggregateReviews(
      [
        {
          status: "needs_attention",
          summary: "Found a crash",
          findings: [{ severity: "high", message: "Null dereference" }],
          reviewedTreeId: "tree1",
          rawText: "first",
        },
        {
          status: "aligned",
          summary: "Looks good",
          findings: [],
          reviewedTreeId: "tree1",
          rawText: "second",
        },
      ],
      "tree1",
    );

    expect(aggregate.status).toBe("needs_attention");
    expect(aggregate.findings).toContainEqual({
      severity: "high",
      message: "Null dereference",
    });
    expect(aggregate.reviewedTreeId).toBe("tree1");
  });

  it("blocks an aggregate when any review targets another tree", () => {
    const aggregate = aggregateReviews(
      [
        {
          status: "aligned",
          summary: "Reviewed stale tree",
          findings: [],
          reviewedTreeId: "tree0",
          rawText: "stale",
        },
        {
          status: "aligned",
          summary: "Reviewed current tree",
          findings: [],
          reviewedTreeId: "tree1",
          rawText: "current",
        },
      ],
      "tree1",
    );

    expect(aggregate.status).toBe("blocked");
    expect(aggregate.reviewedTreeId).toBeUndefined();
    expect(
      aggregate.findings.some((finding) => finding.severity === "blocking"),
    ).toBe(true);
  });
});
