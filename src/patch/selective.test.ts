import { describe, it, expect } from "vitest";
import path from "node:path";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { writeFile } from "node:fs/promises";
import { createIsolation } from "../workspace/isolation.js";
import { buildPatchBundle, filterBundlePaths } from "./bundle.js";
import { applyPatchBundle } from "../apply/journal.js";

describe("selective apply", () => {
  it("applies only selected paths", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-sel-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-sel-w-"));
    writeFileSync(path.join(live, "a.txt"), "a");
    writeFileSync(path.join(live, "b.txt"), "b");
    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });
    await writeFile(path.join(iso.isolationPath, "a.txt"), "A");
    await writeFile(path.join(iso.isolationPath, "b.txt"), "B");
    const bundle = await buildPatchBundle({
      baseline: iso.baseline,
      isolationPath: iso.isolationPath,
      policy: iso.policy,
      blobStore: iso.blobStore,
      runId: "s1",
      roundId: 1,
    });
    expect(bundle.entries.length).toBe(2);
    const filtered = filterBundlePaths(bundle, ["a.txt"]);
    expect(filtered.entries.length).toBe(1);

    const result = await applyPatchBundle({
      bundle,
      destinationRoot: live,
      blobStore: iso.blobStore,
      workDir: work,
      runId: "s1",
      paths: ["a.txt"],
    });
    expect(result.status).toBe("committed");
    expect(readFileSync(path.join(live, "a.txt"), "utf8")).toBe("A");
    expect(readFileSync(path.join(live, "b.txt"), "utf8")).toBe("b");
  });
});
