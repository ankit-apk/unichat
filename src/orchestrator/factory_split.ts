/**
 * Factory split: two blind builders, two reviewers, anonymized candidates.
 * Reuses UniChat isolation, parallel-isolation guard, and review aggregation.
 * Does not apply. Manual Apply stays the product default.
 */
import { createIsolation, type IsolationResult } from "../workspace/isolation.js";
import { assertSeparateIsolationsForParallel } from "./control_plan.js";
import { aggregateReviews } from "./gates.js";
import type { BaselineMode, ReviewResult } from "../types.js";

export const FACTORY_MAX_REVIEW_ROUNDS = 2;
export const FACTORY_BUILDER_COUNT = 2;
export const FACTORY_REVIEWER_COUNT = 2;

export type CandidateLabel = "Candidate A" | "Candidate B";

export interface FactoryBuilderOutput {
  builderId: string;
  isolationPath: string;
  treeId: string;
  patchSummary: string;
}

export interface AnonymizedCandidate {
  label: CandidateLabel;
  treeId: string;
  patchSummary: string;
}

export interface ReproFinding {
  severity: "blocking" | "high" | "medium" | "low" | "info";
  message: string;
  /** Command or test that failed when the finding was checked. */
  repro?: string;
  reproduced?: boolean;
}

export interface DualIsolation {
  builderA: IsolationResult;
  builderB: IsolationResult;
}

/** Create two independent isolations. Never share a writable tree. */
export async function createBlindBuilderIsolations(opts: {
  destinationRoot: string;
  mode: BaselineMode;
  workDirA: string;
  workDirB: string;
}): Promise<DualIsolation> {
  const builderA = await createIsolation({
    destinationRoot: opts.destinationRoot,
    mode: opts.mode,
    workDir: opts.workDirA,
  });
  const builderB = await createIsolation({
    destinationRoot: opts.destinationRoot,
    mode: opts.mode,
    workDir: opts.workDirB,
  });
  const guard = assertSeparateIsolationsForParallel({
    isolationPaths: [builderA.isolationPath, builderB.isolationPath],
    writerCount: FACTORY_BUILDER_COUNT,
  });
  if (!guard.ok) {
    throw new Error(guard.error);
  }
  return { builderA, builderB };
}

/**
 * Hide builder identity. Reviewers see Candidate A/B only.
 * Order is stable by tree id so the mapping is auditable after review.
 */
export function anonymizeCandidates(outputs: FactoryBuilderOutput[]): {
  candidates: AnonymizedCandidate[];
  labelToBuilderId: Record<CandidateLabel, string>;
} {
  if (outputs.length !== 2) {
    throw new Error("Factory split requires exactly two builder outputs");
  }
  const sorted = [...outputs].sort((a, b) => a.treeId.localeCompare(b.treeId));
  const labels: CandidateLabel[] = ["Candidate A", "Candidate B"];
  const candidates: AnonymizedCandidate[] = sorted.map((out, i) => ({
    label: labels[i]!,
    treeId: out.treeId,
    patchSummary: out.patchSummary,
  }));
  return {
    candidates,
    labelToBuilderId: {
      "Candidate A": sorted[0]!.builderId,
      "Candidate B": sorted[1]!.builderId,
    },
  };
}

/** Only a reproduced bug (or a failed deterministic gate) may block. */
export function blockingFindings(findings: ReproFinding[]): ReproFinding[] {
  return findings.filter((f) => {
    const severe = f.severity === "blocking" || f.severity === "high";
    return severe && f.reproduced === true && Boolean(f.repro?.trim());
  });
}

export function reviewRoundAllowed(round: number): boolean {
  return round >= 1 && round <= FACTORY_MAX_REVIEW_ROUNDS;
}

export function aggregateFactoryReviews(
  reviews: ReviewResult[],
  expectedTreeId: string,
): ReviewResult {
  return aggregateReviews(reviews, expectedTreeId);
}

export function factoryReviewerModelsMustDiffer(
  reviewerA: string,
  reviewerB: string,
): boolean {
  return reviewerA.trim() !== "" && reviewerB.trim() !== "" && reviewerA !== reviewerB;
}
