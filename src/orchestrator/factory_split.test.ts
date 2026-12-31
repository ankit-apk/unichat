import { describe, expect, it } from "vitest";
import path from "node:path";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  anonymizeCandidates,
  blockingFindings,
  createBlindBuilderIsolations,
  factoryReviewerModelsMustDiffer,
  FACTORY_MAX_REVIEW_ROUNDS,
  reviewRoundAllowed,
} from "./factory_split.js";

describe("factory split", () => {
  it("creates two distinct isolations for blind builders", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-fac-live-"));
    writeFileSync(path.join(live, "a.txt"), "one");
    const dual = await createBlindBuilderIsolations({
      destinationRoot: live,
      mode: "include_local",
      workDirA: mkdtempSync(path.join(tmpdir(), "uc-fac-a-")),
      workDirB: mkdtempSync(path.join(tmpdir(), "uc-fac-b-")),
    });
    expect(dual.builderA.isolationPath).not.toBe(dual.builderB.isolationPath);
  });

  it("anonymizes candidates without leaking builder ids", () => {
    const { candidates, labelToBuilderId } = anonymizeCandidates([
      {
        builderId: "builder-secret-1",
        isolationPath: "/iso/1",
        treeId: "bbb",
        patchSummary: "changed b",
      },
      {
        builderId: "builder-secret-2",
        isolationPath: "/iso/2",
        treeId: "aaa",
        patchSummary: "changed a",
      },
    ]);
    expect(candidates.map((c) => c.label)).toEqual(["Candidate A", "Candidate B"]);
    expect(JSON.stringify(candidates)).not.toContain("builder-secret");
    expect(labelToBuilderId["Candidate A"]).toBe("builder-secret-2");
  });

  it("blocks only reproduced bugs", () => {
    const blocked = blockingFindings([
      {
        severity: "high",
        message: "style nit",
        reproduced: false,
      },
      {
        severity: "blocking",
        message: "crash",
        repro: "npm test -- crash",
        reproduced: true,
      },
      {
        severity: "medium",
        message: "unclear name",
        repro: "npm test",
        reproduced: true,
      },
    ]);
    expect(blocked).toHaveLength(1);
    expect(blocked[0]?.message).toBe("crash");
  });

  it("caps review at two rounds and requires different reviewer models", () => {
    expect(FACTORY_MAX_REVIEW_ROUNDS).toBe(2);
    expect(reviewRoundAllowed(1)).toBe(true);
    expect(reviewRoundAllowed(2)).toBe(true);
    expect(reviewRoundAllowed(3)).toBe(false);
    expect(factoryReviewerModelsMustDiffer("grok", "codex")).toBe(true);
    expect(factoryReviewerModelsMustDiffer("codex", "codex")).toBe(false);
  });
});
