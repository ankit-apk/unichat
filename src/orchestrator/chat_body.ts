import type { ReviewResult } from "../types.js";

/** Drop fenced / trailing JSON so chat shows the human part of an agent turn. */
export function stripStructuredPayload(text: string): string {
  let out = text.replace(/```(?:json)?\s*[\s\S]*?```/gi, "\n");
  const start = out.lastIndexOf("{");
  const end = out.lastIndexOf("}");
  if (start >= 0 && end > start) {
    const maybe = out.slice(start, end + 1);
    if (/"status"\s*:|"tickets"\s*:|"findings"\s*:|"goals"\s*:/.test(maybe)) {
      out = `${out.slice(0, start)}\n${out.slice(end + 1)}`;
    }
  }
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

function isMostlyJson(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  if (t.startsWith("{") || t.startsWith("[")) return true;
  const withoutFence = t.replace(/```[\s\S]*```/g, "").trim();
  return withoutFence.length < 40 && /[{[]/.test(t);
}

/** Human second-opinion body for Get reviewed (never dump gate JSON). */
export function formatSecondOpinionForChat(
  rawText: string,
  review: ReviewResult,
): string {
  const prose = stripStructuredPayload(rawText);
  if (prose && !isMostlyJson(prose)) return prose;

  const statusLabel =
    review.status === "aligned"
      ? "Looks solid"
      : review.status === "needs_attention"
        ? "Needs attention"
        : review.status === "blocked"
          ? "Blocked"
          : "Review";
  const summary =
    review.summary &&
    !/could not parse|json parse failed|missing reviewed_tree/i.test(
      review.summary,
    )
      ? review.summary
      : "Second opinion";
  const findings = (review.findings ?? [])
    .filter((f) => f.message && f.severity !== "blocking")
    .map((f) => `- **${f.severity}:** ${f.message}`)
    .join("\n");
  return [`**${statusLabel}.** ${summary}`, findings].filter(Boolean).join("\n\n");
}
