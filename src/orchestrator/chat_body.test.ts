import { describe, expect, it } from "vitest";
import {
  formatSecondOpinionForChat,
  stripStructuredPayload,
} from "./chat_body.js";
import { askReviewPrompt, createTicketsPrompt, planReviewPrompt } from "./plan.js";

describe("chat body from structured agent turns", () => {
  it("strips fenced JSON so the prose remains", () => {
    const raw = `The answer is mostly right, but it missed auth.

\`\`\`json
{"status":"needs_attention","summary":"auth gap","findings":[]}
\`\`\`
`;
    expect(stripStructuredPayload(raw)).toContain("missed auth");
    expect(stripStructuredPayload(raw)).not.toContain('"status"');
  });

  it("formats a JSON-only review into a readable verdict", () => {
    const raw = `{"status":"aligned","summary":"Correct on the Go path","findings":[{"severity":"low","message":"Mention error wrapping"}]}`;
    const body = formatSecondOpinionForChat(raw, {
      status: "aligned",
      summary: "Correct on the Go path",
      findings: [{ severity: "low", message: "Mention error wrapping" }],
      rawText: raw,
    });
    expect(body).toContain("Looks solid");
    expect(body).toContain("Correct on the Go path");
    expect(body).not.toMatch(/"status"\s*:/);
  });
});

describe("second-opinion and ticket prompts", () => {
  it("asks for a human review, not JSON-only", () => {
    const ask = askReviewPrompt("It is written in Go.", "Is it golang?");
    expect(ask).toContain("answer.v1");
    expect(ask).toContain("Do NOT reply with JSON alone");
    expect(ask).not.toContain("plan_review.v1");

    const plan = planReviewPrompt("Rewrite the ingest worker.", "plan this");
    expect(plan).toContain("answer.v1");
    expect(plan).toContain("Do NOT reply with JSON alone");
  });

  it("does not require line numbers for ticket minting", () => {
    const prompt = createTicketsPrompt(
      "plan this",
      "Change webhook ingest.",
      "tree-1",
      null,
    );
    expect(prompt).toContain("Line numbers are optional");
    expect(prompt).not.toContain("startLine/endLine are required");
  });
});
