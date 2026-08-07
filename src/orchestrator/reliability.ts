/**
 * Reliability pack — pure checks for offline contracts and operator smoke.
 * Used by unit tests and `npm run reliability`.
 */
import type { ConversationPlan, GateResult, ReviewResult } from "../types.js";
import { evaluateGates } from "./gates.js";
import { extractExplicitTicketsJson, mergePlanAfterReview } from "./workflow.js";
import { synthesizeRun } from "./synthesis.js";
import { buildEvidenceReport } from "./evidence.js";
import { assertSeparateIsolationsForParallel } from "./control_plan.js";
import { ArtifactBus } from "./artifacts.js";

export interface ReliabilityCheck {
  id: string;
  name: string;
  ok: boolean;
  detail: string;
}

/** Run offline reliability assertions (no live agents). */
export function runReliabilityPack(): {
  ok: boolean;
  checks: ReliabilityCheck[];
} {
  const checks: ReliabilityCheck[] = [];

  // 1. Gates reject malformed / blocking
  {
    const review: ReviewResult = {
      status: "malformed",
      summary: "bad",
      findings: [{ severity: "blocking", message: "no schema" }],
      rawText: "",
    };
    const { ok, gates } = evaluateGates({
      review,
      testsPassed: true,
      testDetail: "ok",
      frozenTreeId: "abc",
      currentTreeId: "abc",
      reviewedTreeId: "abc",
      finalVerify: true,
    });
    checks.push({
      id: "gates_malformed",
      name: "Gates fail on malformed review (final verify)",
      ok: !ok && gates.some((g) => g.name === "review_schema" && !g.ok),
      detail: `ok=${ok} gates=${gates.map((g) => g.name + ":" + g.ok).join(",")}`,
    });
  }

  // 2. Final verify requires stable hash
  {
    const review: ReviewResult = {
      status: "aligned",
      summary: "ok",
      findings: [],
      reviewedTreeId: "tree-a",
      rawText: '{"status":"aligned"}',
    };
    const { ok } = evaluateGates({
      review,
      testsPassed: true,
      testDetail: "ok",
      frozenTreeId: "tree-a",
      currentTreeId: "tree-b",
      reviewedTreeId: "tree-a",
      finalVerify: true,
    });
    checks.push({
      id: "gates_stable_hash",
      name: "Final verify fails on tree drift",
      ok: !ok,
      detail: `ok=${ok}`,
    });
  }

  // 3. Plan review merge ignores non-ticket critique
  {
    const plan: ConversationPlan = {
      goals: ["g"],
      risks: [],
      steps: [],
      openQuestions: [],
      tickets: [
        {
          id: "t1",
          title: "One",
          description: "d",
          status: "queued",
        },
      ],
      rawText: "p",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const next = mergePlanAfterReview(
      plan,
      '```json\n{"status":"needs_attention","summary":"add AC","findings":[]}\n```',
      "tree",
    );
    checks.push({
      id: "plan_merge_preserve",
      name: "Plan review without tickets preserves board",
      ok: next.tickets.length === 1 && next.tickets[0]!.title === "One",
      detail: `tickets=${next.tickets.length}`,
    });
  }

  // 4. Explicit tickets JSON extracted
  {
    const raw = `x\`\`\`json\n{"tickets":[{"id":"t9","title":"X"}]}\n\`\`\``;
    const t = extractExplicitTicketsJson(raw);
    checks.push({
      id: "explicit_tickets",
      name: "extractExplicitTicketsJson finds tickets array",
      ok: Array.isArray(t) && t.length === 1,
      detail: `t=${JSON.stringify(t)?.slice(0, 80)}`,
    });
  }

  // 5. Synthesis produces one outcome
  {
    const s = synthesizeRun({
      userPrompt: "Add health check",
      outcome: "changes_ready",
      changeCount: 2,
      plan: {
        goals: [],
        risks: [],
        steps: [],
        openQuestions: [],
        tickets: [
          {
            id: "t1",
            title: "Health",
            description: "",
            status: "review",
          },
        ],
        rawText: "",
        createdAt: "",
        updatedAt: "",
      },
      lastText: "done",
      reviewStatus: "aligned",
      gatesOk: true,
      stepCount: 3,
      workflowName: "Plan→Review",
    });
    checks.push({
      id: "synthesis_ready",
      name: "Synthesis collapses multi-step into one card",
      ok:
        s.changeCount === 2 &&
        s.ticketCount === 1 &&
        s.markdown.includes("ready") &&
        s.nextActions.length > 0,
      detail: s.title,
    });
  }

  // 6. Evidence report schema
  {
    const bus = new ArtifactBus("run-test", "/tmp/unichat-reliability");
    bus.push({ kind: "mission", label: "test", summary: "ok" });
    const report = buildEvidenceReport({
      runId: "run-test",
      conversationId: "c1",
      destinationRoot: "/proj",
      prompt: "hello",
      changeCount: 0,
      artifacts: bus.list(),
      gatesOk: true,
      gates: [{ ok: true, name: "tests", detail: "ok" }] as GateResult[],
    });
    checks.push({
      id: "evidence_schema",
      name: "Evidence report includes invariants + artifacts",
      ok:
        report.schemaVersion === 1 &&
        report.invariants.length >= 4 &&
        report.artifacts.length === 1,
      detail: `invariants=${report.invariants.length}`,
    });
  }

  // 7. Parallel isolation guard
  {
    const bad = assertSeparateIsolationsForParallel({
      isolationPaths: ["/iso/a", "/iso/a"],
      writerCount: 2,
    });
    const good = assertSeparateIsolationsForParallel({
      isolationPaths: ["/iso/a", "/iso/b"],
      writerCount: 2,
    });
    checks.push({
      id: "parallel_isolations",
      name: "Parallel multi-writer requires distinct isolations",
      ok: bad.ok === false && good.ok === true,
      detail: bad.ok === false ? bad.error.slice(0, 80) : "unexpected ok",
    });
  }

  return {
    ok: checks.every((c) => c.ok),
    checks,
  };
}
