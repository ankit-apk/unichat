import { describe, expect, it } from "vitest";
import path from "node:path";
import {
  mkdtempSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { createIsolation } from "../workspace/isolation.js";
import { buildPatchBundle, writePatchBundle } from "../patch/bundle.js";
import { BlobStore } from "../workspace/blobs.js";
import {
  buildDiffFromPatch,
  loadDiffForRun,
  makeUnifiedDiff,
} from "./diff_view.js";
import { writeFile } from "node:fs/promises";

describe("diff_view", () => {
  it("makeUnifiedDiff shows line changes", () => {
    const u = makeUnifiedDiff("a.ts", "a.ts", "one\ntwo\n", "one\nthree\n");
    expect(u).toContain("-two");
    expect(u).toContain("+three");
  });

  it("builds text diffs from blob store (not binary)", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-diff-live-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-diff-work-"));
    writeFileSync(path.join(live, "a.ts"), "export const x = 1;\n");
    writeFileSync(path.join(live, "b.md"), "# hello\n");

    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });
    await writeFile(
      path.join(iso.isolationPath, "a.ts"),
      "export const x = 2;\n",
    );
    await writeFile(
      path.join(iso.isolationPath, "b.md"),
      "# hello world\n",
    );

    const bundle = await buildPatchBundle({
      baseline: iso.baseline,
      isolationPath: iso.isolationPath,
      policy: iso.policy,
      blobStore: iso.blobStore,
      runId: "r-diff",
      roundId: 1,
    });
    const patchPath = await writePatchBundle(bundle, work);
    const diff = await buildDiffFromPatch(patchPath, iso.blobStore, {
      isolationPath: iso.isolationPath,
      destinationRoot: live,
    });

    expect(diff.files.length).toBeGreaterThanOrEqual(2);
    for (const f of diff.files) {
      expect(f.binary).toBe(false);
      expect(f.unified).not.toMatch(/Binary or oversized/i);
      expect(f.unified.length).toBeGreaterThan(10);
    }
    const a = diff.files.find((f) => f.path === "a.ts");
    expect(a?.unified).toMatch(/\+.*x = 2/);
  });

  it("resolves blobs from epoch root when run folder blobs missing", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-diff2-live-"));
    const epochWork = mkdtempSync(path.join(tmpdir(), "uc-diff2-epoch-"));
    const laterRun = mkdtempSync(path.join(tmpdir(), "uc-diff2-run-"));
    writeFileSync(path.join(live, "c.js"), "console.log(1)\n");

    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: epochWork,
    });
    await writeFile(
      path.join(iso.isolationPath, "c.js"),
      "console.log(2)\n",
    );
    const bundle = await buildPatchBundle({
      baseline: iso.baseline,
      isolationPath: iso.isolationPath,
      policy: iso.policy,
      blobStore: iso.blobStore,
      runId: "r2",
      roundId: 1,
    });
    // Patch lives on "later" run dir; blobs only on epoch work
    mkdirSync(laterRun, { recursive: true });
    const patchPath = await writePatchBundle(bundle, laterRun);

    const dataRoot = mkdtempSync(path.join(tmpdir(), "uc-diff2-data-"));
    const runId = "later-run";
    const runDir = path.join(dataRoot, "runs", runId);
    mkdirSync(runDir, { recursive: true });
    // Copy patch into run dir layout
    const { copyFileSync } = await import("node:fs");
    const destPatch = path.join(runDir, "patch-round-1.json");
    copyFileSync(patchPath, destPatch);

    const diff = await loadDiffForRun(dataRoot, runId, destPatch, {
      blobRoot: path.join(epochWork, "blobs"),
      isolationPath: iso.isolationPath,
      destinationRoot: live,
    });
    expect(diff).not.toBeNull();
    const f = diff!.files.find((x) => x.path === "c.js");
    expect(f?.binary).toBe(false);
    expect(f?.unified).toMatch(/console\.log\(2\)/);
  });

  it("falls back to isolation disk when blob hash missing", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-diff3-live-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-diff3-work-"));
    writeFileSync(path.join(live, "d.txt"), "old\n");
    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });
    await writeFile(path.join(iso.isolationPath, "d.txt"), "new content\n");

    // Fake entry with wrong/missing blob
    const emptyBlobs = new BlobStore(path.join(work, "empty-blobs"));
    await emptyBlobs.init();
    const fakePatch = path.join(work, "fake-patch.json");
    writeFileSync(
      fakePatch,
      JSON.stringify({
        schemaVersion: 1,
        baselineId: "b",
        resultTreeId: "r",
        runId: "x",
        roundId: 1,
        policyVersion: "1",
        createdAt: new Date().toISOString(),
        entries: [
          {
            path: "d.txt",
            before: {
              present: true,
              type: "file",
              mode: 0o644,
              contentHash: "missing1",
              size: 4,
            },
            after: {
              present: true,
              type: "file",
              mode: 0o644,
              contentHash: "missing2",
              size: 12,
            },
          },
        ],
      }),
    );

    const diff = await buildDiffFromPatch(fakePatch, emptyBlobs, {
      isolationPath: iso.isolationPath,
      destinationRoot: live,
    });
    expect(diff.files[0]!.binary).toBe(false);
    expect(diff.files[0]!.unified).toMatch(/new content/);
    expect(diff.files[0]!.unified).toMatch(/old/);
  });
});
