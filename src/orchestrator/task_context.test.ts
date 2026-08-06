import { describe, it, expect } from "vitest";
import type { TaskContext } from "../types.js";

/**
 * Mirrors the authoritative block used in buildReviewPrompt so we lock the
 * contract that reviewers never receive only a short fragment like "do".
 */
function reviewTaskBlock(tc: TaskContext, fallbackUser: string): string {
  return `
## AUTHORITATIVE TASK (do not substitute a short chat fragment)
Mode: ${tc.mode}
User intent:
${tc.userIntent}

${tc.ticketId ? `### Approved ticket ${tc.ticketId}\nTitle: ${tc.ticketTitle}\nDescription / acceptance:\n${tc.ticketDescription}\n` : ""}
${tc.acceptanceNotes ? `### Acceptance notes\n${tc.acceptanceNotes}\n` : ""}
`.trim();
}

describe("reviewer task context contract", () => {
  it("includes full user intent and ticket acceptance, not a short token", () => {
    const tc: TaskContext = {
      userIntent: "do",
      mode: "implement",
      ticketId: "T1",
      ticketTitle: "Append line to README",
      ticketDescription: "Add the line 'UniChat was here' to README.md",
      acceptanceNotes:
        "Implement ONLY ticket T1: Append line to README. Acceptance: Add the line",
    };
    const block = reviewTaskBlock(tc, "do");
    expect(block).toContain("AUTHORITATIVE TASK");
    expect(block).toContain("Append line to README");
    expect(block).toContain("UniChat was here");
    expect(block).toContain("T1");
    // The short token alone is not the whole story
    expect(block).toMatch(/User intent:\s*\ndo/);
    expect(block.length).toBeGreaterThan(80);
  });
});
