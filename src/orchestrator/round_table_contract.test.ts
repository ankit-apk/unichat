import { describe, expect, it } from "vitest";
import path from "node:path";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import type { ConversationPlan } from "../types.js";
import {
  certifyExecutorReadyPlan,
  parseConsensusDecision,
  parseRoundTableProposal,
  proposalValidationErrors,
} from "./round_table_contract.js";

function planFor(root: string): ConversationPlan {
  void root;
  const at = new Date().toISOString();
  return {
    goals: ["Ship the feature"],
    risks: [],
    steps: ["Update the handler"],
    openQuestions: [],
    tickets: [
      {
        id: "t1",
        title: "Update request handler",
        description:
          "Change the existing request handler to return the normalized response and preserve its error behavior.",
        status: "queued",
        yields: "Normalized response path",
        execution: {
          baselineId: "base-1",
          objective: "Normalize the response without changing error semantics",
          context: ["handleRequest is the only public entry point"],
          researchComplete: true,
          fileChanges: [
            {
              path: "src/handler.ts",
              operation: "modify",
              startLine: 1,
              endLine: 3,
              symbol: "handleRequest",
              instructions: ["Return normalize(input) from handleRequest"],
            },
          ],
          acceptanceCriteria: ["Valid input returns a normalized object"],
          tests: [
            {
              command: "npm test -- handler",
              expected: "Handler tests pass",
            },
          ],
          outOfScope: ["Do not change transport wiring"],
        },
      },
    ],
    rawText: "",
    createdAt: at,
    updatedAt: at,
    approvalStatus: "draft",
  };
}

describe("round_table_contract", () => {
  it("parses the canonical proposal contract", () => {
    const proposal = parseRoundTableProposal(`
\`\`\`json
{"proposal":{"summary":"Use a bounded cache with explicit invalidation.","goals":["Fast reads"],"constraints":["No stale writes"],"approach":["Add cache adapter"],"risks":["Staleness"],"acceptance_criteria":["Cache hit avoids DB"],"open_questions":[]}}
\`\`\``);
    expect(proposal.version).toBe(1);
    expect(proposal.approach).toEqual(["Add cache adapter"]);
    expect(proposalValidationErrors(proposal)).toEqual([]);
  });

  it("fails closed when agreement is not structured", () => {
    expect(parseConsensusDecision("Looks good to me").decision).toBe("revise");
    expect(
      parseConsensusDecision(
        '{"decision":"agree","summary":"Complete","required_changes":[]}',
      ).decision,
    ).toBe("agree");
  });

  it("certifies exact lines and adds an app-derived anchor hash", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "unichat-ticket-cert-"));
    writeFileSync(
      path.join(root, "src-placeholder"),
      "placeholder",
    );
    const sourceRoot = path.join(root, "project");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(path.join(sourceRoot, "src"), { recursive: true });
    writeFileSync(
      path.join(sourceRoot, "src", "handler.ts"),
      "export function handleRequest(input: unknown) {\n  return input;\n}\n",
    );
    const result = await certifyExecutorReadyPlan({
      plan: planFor(sourceRoot),
      isolationRoot: sourceRoot,
      baselineId: "base-1",
    });
    expect(result.readiness.ok).toBe(true);
    const change = result.plan.tickets[0]!.execution!.fileChanges[0]!;
    expect(change.anchor).toContain("handleRequest");
    expect(change.anchorHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("rejects unsafe paths and invented line ranges", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "unichat-ticket-bad-"));
    const bad = planFor(root);
    bad.tickets[0]!.execution!.fileChanges[0]!.path = "../outside.ts";
    bad.tickets[0]!.execution!.fileChanges[0]!.endLine = 999;
    const result = await certifyExecutorReadyPlan({
      plan: bad,
      isolationRoot: root,
      baselineId: "base-1",
    });
    expect(result.readiness.ok).toBe(false);
    expect(result.readiness.errors.join(" ")).toMatch(/unsafe or absolute path/);
  });
});
