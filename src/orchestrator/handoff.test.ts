import { describe, expect, it } from "vitest";
import { decideReviewHandoff, isTransientAgentError } from "./handoff.js";
import type { ReviewResult } from "../types.js";

function rev(partial: Partial<ReviewResult> & { status: ReviewResult["status"] }): ReviewResult {
  return {
    summary: partial.summary ?? "",
    findings: partial.findings ?? [],
    reviewedTreeId: partial.reviewedTreeId ?? "t1",
    rawText: partial.rawText ?? "",
    status: partial.status,
  };
}

describe("decideReviewHandoff", () => {
  it("approves aligned without forced iteration", () => {
    const d = decideReviewHandoff(
      rev({
        status: "aligned",
        summary: "ok",
        rawText: `{"status":"aligned","decision":"approve","iterate":false,"summary":"ok","reviewed_tree_id":"t1","findings":[]}`,
      }),
      { changeCount: 1 },
    );
    expect(d.route).toBe("approve");
    expect(d.iterate).toBe(false);
  });

  it("requests revision when iterate true", () => {
    const d = decideReviewHandoff(
      rev({
        status: "needs_attention",
        summary: "fix tests",
        rawText: `{"status":"needs_attention","decision":"request_revision","iterate":true,"feedback_for_editor":"fix tests"}`,
        findings: [{ severity: "high", message: "tests" }],
      }),
    );
    expect(d.route).toBe("request_revision");
    expect(d.iterate).toBe(true);
    expect(d.feedback).toContain("fix tests");
  });
});

describe("isTransientAgentError", () => {
  it("detects timeouts", () => {
    expect(isTransientAgentError(new Error("prompt timed out after 60000ms"))).toBe(
      true,
    );
    expect(isTransientAgentError(new Error("invalid auth"))).toBe(false);
  });
});
