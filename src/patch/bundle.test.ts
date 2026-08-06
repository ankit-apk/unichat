import { describe, it, expect } from "vitest";
import path from "node:path";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { createIsolation } from "../workspace/isolation.js";
import { buildPatchBundle } from "./bundle.js";
import { writeFile } from "node:fs/promises";

describe("patch bundle", () => {
  it("captures before/after for modified and added files", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-pb-live-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-pb-work-"));
    writeFileSync(path.join(live, "a.txt"), "one");

    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });

    await writeFile(path.join(iso.isolationPath, "a.txt"), "two");
    await writeFile(path.join(iso.isolationPath, "b.txt"), "new");

    const bundle = await buildPatchBundle({
      baseline: iso.baseline,
      isolationPath: iso.isolationPath,
      policy: iso.policy,
      blobStore: iso.blobStore,
      runId: "test",
      roundId: 1,
    });

    expect(bundle.schemaVersion).toBe(1);
    expect(bundle.baselineId).toBe(iso.baseline.baselineId);
    expect(bundle.entries.length).toBeGreaterThanOrEqual(2);

    const a = bundle.entries.find((e) => e.path === "a.txt");
    expect(a?.before.present).toBe(true);
    expect(a?.after.present).toBe(true);
    if (a?.before.present && a?.after.present) {
      expect(a.before.contentHash).not.toBe(a.after.contentHash);
    }

    const b = bundle.entries.find((e) => e.path === "b.txt");
    expect(b?.before.present).toBe(false);
    expect(b?.after.present).toBe(true);
  });
});
