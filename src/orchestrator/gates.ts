/**
 * Deterministic consensus gates for the align pipeline.
 * Schema, findings, tests, tree-hash stability, and final-verify must pass.
 * Invariant: model-written "aligned" alone is never sufficient.
 */
import type { GateResult, ReviewResult } from "../types.js";

/**
 * Deterministically combine independent reviews of one concrete tree.
 * A later aligned review cannot erase an earlier blocking/high finding.
 */
export function aggregateReviews(
  reviews: ReviewResult[],
  expectedTreeId: string,
): ReviewResult {
  if (!reviews.length) {
    return {
      status: "malformed",
      summary: "No concrete code review was produced",
      findings: [
        {
          severity: "blocking",
          message: "File-changing workflow completed without a concrete review",
        },
      ],
      rawText: "",
    };
  }

  const findings = reviews.flatMap((review) => review.findings);
  const bindingFailures = reviews.flatMap((review, index) => {
    if (review.reviewedTreeId === expectedTreeId) return [];
    return [
      {
        severity: "blocking" as const,
        message: review.reviewedTreeId
          ? `Review ${index + 1} bound to ${review.reviewedTreeId}, expected ${expectedTreeId}`
          : `Review ${index + 1} did not bind to the reviewed tree`,
      },
    ];
  });
  findings.push(...bindingFailures);

  const hasMalformed = reviews.some((review) => review.status === "malformed");
  const hasBlocked =
    bindingFailures.length > 0 ||
    reviews.some((review) => review.status === "blocked");
  const hasAttention =
    reviews.some((review) => review.status === "needs_attention") ||
    findings.some(
      (finding) =>
        finding.severity === "blocking" || finding.severity === "high",
    );

  const status: ReviewResult["status"] = hasMalformed
    ? "malformed"
    : hasBlocked
      ? "blocked"
      : hasAttention
        ? "needs_attention"
        : "aligned";

  return {
    status,
    summary: reviews
      .map(
        (review, index) =>
          `Review ${index + 1} (${review.status}): ${review.summary}`,
      )
      .join("\n"),
    findings,
    reviewedTreeId:
      bindingFailures.length === 0 ? expectedTreeId : undefined,
    rawText: reviews
      .map((review, index) => `--- REVIEW ${index + 1} ---\n${review.rawText}`)
      .join("\n\n"),
  };
}

export function evaluateGates(input: {
  review: ReviewResult;
  testsPassed: boolean;
  testDetail: string;
  frozenTreeId: string;
  currentTreeId: string;
  reviewedTreeId?: string;
  finalVerify: boolean;
}): { ok: boolean; gates: GateResult[] } {
  const gates: GateResult[] = [];

  // Schema / malformed
  if (input.review.status === "malformed") {
    gates.push({
      ok: false,
      name: "review_schema",
      detail: "Review output malformed or missing required structure",
    });
  } else {
    gates.push({
      ok: true,
      name: "review_schema",
      detail: `status=${input.review.status}`,
    });
  }

  const blocking = input.review.findings.filter(
    (f) => f.severity === "blocking" || f.severity === "high",
  );
  gates.push({
    ok: blocking.length === 0 && input.review.status !== "blocked",
    name: "findings",
    detail:
      blocking.length === 0
        ? "No blocking/high findings"
        : blocking.map((f) => f.message).join("; "),
  });

  gates.push({
    ok: input.testsPassed,
    name: "tests",
    detail: input.testDetail,
  });

  const reviewId = input.reviewedTreeId ?? input.review.reviewedTreeId;
  gates.push({
    ok: !!reviewId && reviewId === input.frozenTreeId,
    name: "reviewed_tree_id",
    detail: reviewId
      ? `reviewed=${reviewId.slice(0, 12)} frozen=${input.frozenTreeId.slice(0, 12)}`
      : "Reviewer did not bind to tree id",
  });

  if (input.finalVerify) {
    gates.push({
      ok: input.currentTreeId === input.frozenTreeId,
      name: "stable_hash",
      detail:
        input.currentTreeId === input.frozenTreeId
          ? "Review surface unchanged after review"
          : `Drift: frozen=${input.frozenTreeId.slice(0, 12)} current=${input.currentTreeId.slice(0, 12)}`,
    });
  }

  const alignedOk =
    input.review.status === "aligned" ||
    (input.review.status === "needs_attention" && blocking.length === 0);

  // For final verify we require aligned-like + all gates
  if (input.finalVerify) {
    gates.push({
      ok: input.review.status === "aligned" && blocking.length === 0,
      name: "final_alignment",
      detail: `review.status=${input.review.status}`,
    });
  }

  const ok = gates.every((g) => g.ok) && (input.finalVerify || alignedOk || input.review.status === "needs_attention");
  // Actually for loop control we need separate helpers
  return { ok: gates.every((g) => g.ok), gates };
}

export function needsRevision(review: ReviewResult): boolean {
  if (review.status === "needs_attention" || review.status === "blocked")
    return true;
  return review.findings.some(
    (f) => f.severity === "blocking" || f.severity === "high",
  );
}

export function parseReviewFromText(
  text: string,
  expectedTreeId: string,
): ReviewResult {
  // Try fenced JSON or trailing JSON object
  const json = extractJson(text);
  if (!json) {
    // Heuristic: look for ALIGNED / NEEDS_ATTENTION keywords
    const lower = text.toLowerCase();
    // Reject false positives: "not aligned", "unaligned", "non-aligned"
    const negAligned =
      /\bnot\s+aligned\b/.test(lower) ||
      /\bunaligned\b/.test(lower) ||
      /\bnon[-\s]?aligned\b/.test(lower);
    if (
      !negAligned &&
      /\baligned\b/.test(lower) &&
      !lower.includes("needs_attention") &&
      !lower.includes("needs attention")
    ) {
      return {
        status: "aligned",
        summary: text.slice(0, 500),
        findings: [],
        reviewedTreeId: expectedTreeId,
        rawText: text,
      };
    }
    if (
      negAligned ||
      lower.includes("needs_attention") ||
      lower.includes("needs attention") ||
      lower.includes("concern")
    ) {
      return {
        status: "needs_attention",
        summary: text.slice(0, 500),
        findings: [
          {
            severity: "high",
            message: "Reviewer indicated attention needed (unstructured)",
          },
        ],
        reviewedTreeId: expectedTreeId,
        rawText: text,
      };
    }
    return {
      status: "malformed",
      summary: "Could not parse structured review",
      findings: [
        {
          severity: "blocking",
          message: "Malformed review output",
        },
      ],
      rawText: text,
    };
  }

  try {
    const status = normalizeStatus(json.status ?? json.alignment ?? json.result);
    const findings = Array.isArray(json.findings)
      ? json.findings.map((f: Record<string, unknown>) => ({
          severity: normalizeSeverity(f.severity),
          path: f.path ? String(f.path) : undefined,
          message: String(f.message ?? f.detail ?? "finding"),
        }))
      : [];
    const reviewedTreeId = String(
      json.reviewed_tree_id ?? json.reviewedTreeId ?? expectedTreeId,
    );
    return {
      status,
      summary: String(json.summary ?? text.slice(0, 300)),
      findings,
      reviewedTreeId,
      rawText: text,
    };
  } catch {
    return {
      status: "malformed",
      summary: "JSON parse failed",
      findings: [{ severity: "blocking", message: "Malformed JSON review" }],
      rawText: text,
    };
  }
}

function normalizeStatus(s: unknown): ReviewResult["status"] {
  const v = String(s ?? "").toLowerCase().replace(/\s+/g, "_");
  if (v.includes("align") && !v.includes("not")) return "aligned";
  if (v.includes("need") || v.includes("attention") || v.includes("revise"))
    return "needs_attention";
  if (v.includes("block")) return "blocked";
  if (v === "aligned") return "aligned";
  if (v === "needs_attention") return "needs_attention";
  return "malformed";
}

function normalizeSeverity(
  s: unknown,
): "blocking" | "high" | "medium" | "low" | "info" {
  const v = String(s ?? "info").toLowerCase();
  if (v === "blocking" || v === "critical") return "blocking";
  if (v === "high" || v === "error") return "high";
  if (v === "medium" || v === "warn" || v === "warning") return "medium";
  if (v === "low") return "low";
  return "info";
}

function extractJson(text: string): Record<string, unknown> | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) {
    try {
      return JSON.parse(fence[1]!) as Record<string, unknown>;
    } catch {
      /* */
    }
  }
  // last {...} block
  const start = text.lastIndexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    } catch {
      /* */
    }
  }
  return null;
}
