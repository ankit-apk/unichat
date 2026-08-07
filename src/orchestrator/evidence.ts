/**
 * Evidence / run report — durable audit surface for a run.
 * Tree ids, gates, review, apply journal, and artifact index.
 * Invariant: model "aligned" alone is never evidence; gates + hashes are.
 */
import { writeFile, readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { GateResult, RunOutcome } from "../types.js";
import type { ArtifactRef } from "./artifacts.js";
import type { RunSynthesis } from "./synthesis.js";

export interface RunEvidenceReport {
  schemaVersion: 1;
  runId: string;
  conversationId: string;
  createdAt: string;
  mode?: string;
  workflowId?: string;
  workflowName?: string;
  promptPreview: string;
  destinationRoot: string;
  baselineId?: string;
  resultTreeId?: string;
  isolationPath?: string;
  changeCount: number;
  outcome?: RunOutcome | string;
  state?: string;
  tests?: { passed: boolean; detail: string };
  gates?: GateResult[];
  gatesOk?: boolean;
  review?: {
    status: string;
    summary: string;
    findingCount: number;
    reviewedTreeId?: string;
  };
  apply?: {
    journalPath?: string;
    rollbackPath?: string;
    status?: string;
  };
  artifacts: ArtifactRef[];
  synthesis?: RunSynthesis;
  /** Hard invariants reminder for operators / auditors */
  invariants: string[];
}

const DEFAULT_INVARIANTS = [
  "Review concrete isolation state + patch hashes, not plans alone",
  "No hardlink isolation of user project files; no live .git copy",
  "Apply is journaled and recoverable, not filesystem-atomic",
  "Consensus = deterministic gates, not model-written JSON alone",
  "Parallel writers only on separate isolations",
];

export function buildEvidenceReport(input: {
  runId: string;
  conversationId: string;
  destinationRoot: string;
  prompt: string;
  mode?: string;
  workflowId?: string;
  workflowName?: string;
  baselineId?: string;
  resultTreeId?: string;
  isolationPath?: string;
  changeCount: number;
  outcome?: RunOutcome | string;
  state?: string;
  tests?: { passed: boolean; detail: string };
  gates?: GateResult[];
  gatesOk?: boolean;
  review?: RunEvidenceReport["review"];
  apply?: RunEvidenceReport["apply"];
  artifacts?: ArtifactRef[];
  synthesis?: RunSynthesis;
}): RunEvidenceReport {
  return {
    schemaVersion: 1,
    runId: input.runId,
    conversationId: input.conversationId,
    createdAt: new Date().toISOString(),
    mode: input.mode,
    workflowId: input.workflowId,
    workflowName: input.workflowName,
    promptPreview: input.prompt.slice(0, 500),
    destinationRoot: input.destinationRoot,
    baselineId: input.baselineId,
    resultTreeId: input.resultTreeId,
    isolationPath: input.isolationPath,
    changeCount: input.changeCount,
    outcome: input.outcome,
    state: input.state,
    tests: input.tests,
    gates: input.gates,
    gatesOk: input.gatesOk,
    review: input.review,
    apply: input.apply,
    artifacts: input.artifacts ?? [],
    synthesis: input.synthesis,
    invariants: DEFAULT_INVARIANTS,
  };
}

export async function writeEvidenceReport(
  workDir: string,
  report: RunEvidenceReport,
): Promise<string> {
  await mkdir(workDir, { recursive: true });
  const file = path.join(workDir, "run-report.json");
  await writeFile(file, JSON.stringify(report, null, 2), "utf8");
  return file;
}

export async function readEvidenceReport(
  workDir: string,
): Promise<RunEvidenceReport | null> {
  try {
    const raw = await readFile(path.join(workDir, "run-report.json"), "utf8");
    return JSON.parse(raw) as RunEvidenceReport;
  } catch {
    return null;
  }
}

export function evidencePathForRun(dataRoot: string, runId: string): string {
  return path.join(dataRoot, "runs", runId, "run-report.json");
}
