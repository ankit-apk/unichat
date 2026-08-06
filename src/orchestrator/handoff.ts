/**
 * Reviewer handoff routing: approve / request_revision / block / soft_skip.
 * Parses agent JSON + structured ReviewResult; maxRounds is a ceiling elsewhere.
 */
import type { ReviewResult } from "../types.js";
import { needsRevision } from "./gates.js";

/** Reviewer routing decision for the multi-agent loop. */
export type ReviewRoute =
  | "approve"
  | "request_revision"
  | "block"
  | "soft_skip";

export interface HandoffDecision {
  route: ReviewRoute;
  /** Explicit agent desire to send work back to the other agent. */
  iterate: boolean;
  feedback: string;
  source: "json" | "status" | "policy";
}

/**
 * Parse agent-driven handoff from review text + structured ReviewResult.
 * Agents decide iteration; maxRounds is only a ceiling elsewhere.
 */
export function decideReviewHandoff(
  review: ReviewResult,
  opts?: { changeCount?: number },
): HandoffDecision {
  const changeCount = opts?.changeCount ?? 0;
  const json = extractHandoffJson(review.rawText || "");

  if (json) {
    const decision = String(json.decision ?? json.route ?? "").toLowerCase();
    let route: ReviewRoute = "request_revision";
    if (
      decision === "approve" ||
      decision === "aligned" ||
      decision === "accept"
    ) {
      route = "approve";
    } else if (decision === "block" || decision === "blocked" || decision === "reject") {
      route = "block";
    } else if (
      decision === "request_revision" ||
      decision === "revise" ||
      decision === "needs_attention"
    ) {
      route = "request_revision";
    } else if (review.status === "aligned") {
      route = "approve";
    } else if (review.status === "blocked") {
      route = "block";
    }

    const iterateExplicit = json.iterate;
    const iterate =
      typeof iterateExplicit === "boolean"
        ? iterateExplicit
        : route === "request_revision";

    const feedback = String(
      json.feedback_for_editor ??
        json.feedback ??
        json.user_visible_notes ??
        review.summary ??
        "",
    );

    // Safety: never approve-with-no-iterate when status is blocked
    if (review.status === "blocked" && route === "approve") {
      return {
        route: "block",
        iterate: false,
        feedback: feedback || review.summary,
        source: "json",
      };
    }

    return { route, iterate, feedback, source: "json" };
  }

  // Fallback: existing status/findings policy
  if (review.status === "blocked") {
    return {
      route: "block",
      iterate: false,
      feedback: review.summary,
      source: "status",
    };
  }
  if (needsRevision(review)) {
    return {
      route: "request_revision",
      iterate: true,
      feedback: [
        review.summary,
        ...review.findings.map((f) => `[${f.severity}] ${f.message}`),
      ].join("\n"),
      source: "status",
    };
  }
  if (review.status === "aligned" || review.status === "malformed") {
    // malformed is handled by gates; treat as not-approve for routing
    if (review.status === "malformed") {
      return {
        route: "request_revision",
        iterate: true,
        feedback: review.summary,
        source: "status",
      };
    }
    return {
      route: "approve",
      iterate: false,
      feedback: review.summary,
      source: "status",
    };
  }

  // needs_attention already covered by needsRevision; default
  if (changeCount === 0) {
    return {
      route: "soft_skip",
      iterate: false,
      feedback: review.summary,
      source: "policy",
    };
  }
  return {
    route: "request_revision",
    iterate: true,
    feedback: review.summary,
    source: "status",
  };
}

function extractHandoffJson(text: string): Record<string, unknown> | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fence?.[1], text].filter(Boolean) as string[];
  for (const c of candidates) {
    const start = c.indexOf("{");
    const end = c.lastIndexOf("}");
    if (start < 0 || end <= start) continue;
    try {
      const obj = JSON.parse(c.slice(start, end + 1)) as Record<string, unknown>;
      if (
        obj.decision != null ||
        obj.route != null ||
        obj.iterate != null ||
        obj.feedback_for_editor != null
      ) {
        return obj;
      }
      // accept status-shaped review JSON too
      if (obj.status != null && (obj.summary != null || obj.findings != null)) {
        return {
          decision: obj.status,
          iterate:
            obj.status === "needs_attention" || obj.status === "blocked",
          feedback_for_editor: obj.summary,
        };
      }
    } catch {
      /* try next */
    }
  }
  return null;
}

export function isTransientAgentError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("econnreset") ||
    msg.includes("socket") ||
    msg.includes("exited") ||
    msg.includes("rate limit") ||
    msg.includes("429") ||
    msg.includes("503") ||
    msg.includes("temporarily") ||
    msg.includes("overloaded")
  );
}
