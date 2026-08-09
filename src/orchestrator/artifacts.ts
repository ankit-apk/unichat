/**
 * Artifact bus — first-class objects passed between pipeline / workflow steps.
 * Plans, tickets, step texts, reviews, patches, gates, and synthesis share one log.
 * Invariant: authoritative code truth remains patch bundle hashes, not chat text.
 */
import { writeFile, readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { v4 as uuid } from "uuid";
import type { ConversationPlan, GateResult, ReviewResult } from "../types.js";

export type ArtifactKind =
  | "plan"
  | "tickets"
  | "step_text"
  | "review"
  | "patch"
  | "gates"
  | "test"
  | "synthesis"
  | "evidence"
  | "handoff"
  | "mission";

export interface ArtifactRef {
  id: string;
  kind: ArtifactKind;
  label: string;
  createdAt: string;
  stepIndex?: number;
  /** Short UI / handoff blurb */
  summary?: string;
  /** Relative path under run workDir when persisted */
  relPath?: string;
  /** Small structured payload (avoid huge blobs) */
  data?: unknown;
}

export interface ArtifactBusSnapshot {
  schemaVersion: 1;
  runId: string;
  artifacts: ArtifactRef[];
  updatedAt: string;
}

export class ArtifactBus {
  readonly runId: string;
  private readonly workDir: string;
  private artifacts: ArtifactRef[] = [];

  constructor(
    runId: string,
    workDir: string,
    initialArtifacts: ArtifactRef[] = [],
  ) {
    this.runId = runId;
    this.workDir = workDir;
    this.artifacts = [...initialArtifacts];
  }

  list(): ArtifactRef[] {
    return [...this.artifacts];
  }

  snapshot(): ArtifactBusSnapshot {
    return {
      schemaVersion: 1,
      runId: this.runId,
      artifacts: this.list(),
      updatedAt: new Date().toISOString(),
    };
  }

  push(input: {
    kind: ArtifactKind;
    label: string;
    summary?: string;
    stepIndex?: number;
    data?: unknown;
    relPath?: string;
  }): ArtifactRef {
    const ref: ArtifactRef = {
      id: uuid(),
      kind: input.kind,
      label: input.label,
      createdAt: new Date().toISOString(),
      stepIndex: input.stepIndex,
      summary: input.summary,
      relPath: input.relPath,
      data: input.data,
    };
    this.artifacts.push(ref);
    return ref;
  }

  pushPlan(plan: ConversationPlan, stepIndex?: number): ArtifactRef {
    return this.push({
      kind: "plan",
      label: "Structured plan",
      stepIndex,
      summary: `${plan.tickets.length} ticket(s) · ${plan.goals.length} goal(s)`,
      data: {
        goals: plan.goals,
        risks: plan.risks,
        ticketIds: plan.tickets.map((t) => t.id),
        ticketTitles: plan.tickets.map((t) => t.title),
      },
    });
  }

  pushStepText(opts: {
    stepIndex: number;
    personaName: string;
    job: string;
    text: string;
    sessionReused?: boolean;
  }): ArtifactRef {
    const summary = opts.text.slice(0, 280).replace(/\s+/g, " ").trim();
    return this.push({
      kind: "step_text",
      label: `Step ${opts.stepIndex + 1}: ${opts.personaName} (${opts.job})`,
      stepIndex: opts.stepIndex,
      summary,
      data: {
        personaName: opts.personaName,
        job: opts.job,
        sessionReused: Boolean(opts.sessionReused),
        textLength: opts.text.length,
        textPreview: opts.text.slice(0, 4000),
      },
    });
  }

  pushReview(review: ReviewResult, stepIndex?: number): ArtifactRef {
    return this.push({
      kind: "review",
      label: "Concrete review",
      stepIndex,
      summary: `${review.status}: ${review.summary.slice(0, 200)}`,
      data: {
        status: review.status,
        findingCount: review.findings.length,
        reviewedTreeId: review.reviewedTreeId,
        findings: review.findings.slice(0, 20),
      },
    });
  }

  pushGates(
    gates: GateResult[],
    ok: boolean,
    opts?: { finalVerify?: boolean; stepIndex?: number },
  ): ArtifactRef {
    return this.push({
      kind: "gates",
      label: opts?.finalVerify ? "Final gates" : "Gates",
      stepIndex: opts?.stepIndex,
      summary: ok
        ? `All ${gates.length} gate(s) passed`
        : `Failed: ${gates
            .filter((g) => !g.ok)
            .map((g) => g.name)
            .join(", ")}`,
      data: { ok, finalVerify: Boolean(opts?.finalVerify), gates },
    });
  }

  pushPatch(opts: {
    changeCount: number;
    resultTreeId?: string;
    baselineId?: string;
    stepIndex?: number;
    summary?: string;
  }): ArtifactRef {
    return this.push({
      kind: "patch",
      label: "Patch bundle",
      stepIndex: opts.stepIndex,
      summary:
        opts.summary ||
        `${opts.changeCount} change(s)${opts.resultTreeId ? ` · tree ${opts.resultTreeId.slice(0, 12)}` : ""}`,
      data: {
        changeCount: opts.changeCount,
        resultTreeId: opts.resultTreeId,
        baselineId: opts.baselineId,
      },
    });
  }

  /** Persist bus snapshot under run workDir for audit / resume. */
  async persist(): Promise<string> {
    const dir = path.join(this.workDir, "artifacts");
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, "bus.json");
    await writeFile(file, JSON.stringify(this.snapshot(), null, 2), "utf8");
    return file;
  }

  static async load(workDir: string): Promise<ArtifactBusSnapshot | null> {
    try {
      const raw = await readFile(
        path.join(workDir, "artifacts", "bus.json"),
        "utf8",
      );
      return JSON.parse(raw) as ArtifactBusSnapshot;
    } catch {
      return null;
    }
  }

  /** Compact handoff block for agent prompts (from step_text artifacts). */
  handoffMarkdown(maxPerStep = 6000): string {
    const steps = this.artifacts.filter((a) => a.kind === "step_text");
    if (!steps.length) return "";
    return steps
      .map((a) => {
        const d = (a.data ?? {}) as {
          textPreview?: string;
          personaName?: string;
          job?: string;
          sessionReused?: boolean;
        };
        const body = (d.textPreview || a.summary || "").slice(0, maxPerStep);
        return (
          `### ${a.label}` +
          (d.sessionReused ? " [continued session]" : " [new session]") +
          `\n${body}`
        );
      })
      .join("\n\n");
  }
}
