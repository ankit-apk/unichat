import { describe, expect, it } from "vitest";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { stat } from "node:fs/promises";
import { createIsolation } from "../workspace/isolation.js";
import { defaultSettings } from "../settings/store.js";
import { scanProductionSources } from "./source_rules.js";
import { FACTORY_MAX_REVIEW_ROUNDS } from "../orchestrator/factory_split.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("source safety rules", () => {
  it("production sources keep pinned launch, ACP v1, loopback bind, and no hardlink APIs", () => {
    const hits = scanProductionSources(repoRoot);
    expect(hits, JSON.stringify(hits, null, 2)).toEqual([]);
  });

  it("default pipeline does not auto-apply or skip review", () => {
    const settings = defaultSettings();
    expect(settings.pipeline.autoApplyDefault).toBe(false);
    expect(settings.pipeline.skipReviewDefault).toBe(false);
    expect(settings.pipeline.defaultBaselineMode).toBe("include_local");
  });

  it("factory review budget is two rounds", () => {
    expect(FACTORY_MAX_REVIEW_ROUNDS).toBe(2);
  });
});

describe("isolation filesystem invariants", () => {
  it("does not copy live .git and does not hardlink project files", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-inv-live-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-inv-work-"));
    mkdirSync(path.join(live, ".git"));
    writeFileSync(path.join(live, ".git", "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(path.join(live, "hello.txt"), "original");

    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });

    expect(existsSync(path.join(iso.isolationPath, ".git"))).toBe(false);

    const liveStat = await stat(path.join(live, "hello.txt"));
    const isoStat = await stat(path.join(iso.isolationPath, "hello.txt"));
    expect(isoStat.ino === liveStat.ino && isoStat.dev === liveStat.dev).toBe(
      false,
    );
    expect(isoStat.nlink).toBe(1);
  });
});
