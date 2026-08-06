import { describe, expect, it } from "vitest";
import { parsePlanFromText } from "./plan.js";

function looksLikeQs(text: string): boolean {
  const lines = text.split("\n").filter((l) => l.trim());
  const qMarks = (text.match(/\?/g) || []).length;
  const numbered = lines.filter((l) => /^\s*(\d+[.)]|[-*])\s+/.test(l)).length;
  return qMarks >= 2 || (qMarks >= 1 && numbered >= 2);
}

describe("plan wishlist fields", () => {
  it("parses depends_on and yields", () => {
    const plan = parsePlanFromText(`\`\`\`json
{
  "goals": ["Ship API"],
  "tickets": [
    { "id": "t1", "title": "Models", "description": "db", "status": "queued", "yields": "schema" },
    { "id": "t2", "title": "Routes", "description": "http", "status": "queued", "depends_on": ["t1"], "yields": "REST" }
  ]
}
\`\`\``);
    expect(plan.tickets[0]!.yields).toBe("schema");
    expect(plan.tickets[1]!.dependsOn).toEqual(["t1"]);
  });

  it("detects clarifying question lists", () => {
    expect(
      looksLikeQs(
        "1. Which files?\n2. What success criteria?\n3. Any constraints?",
      ),
    ).toBe(true);
    expect(looksLikeQs("Scope is clear enough to proceed.")).toBe(false);
  });
});
