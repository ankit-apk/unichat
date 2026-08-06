import { describe, it, expect } from "vitest";
import path from "node:path";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { createIsolation } from "../workspace/isolation.js";
import { buildPatchBundle } from "../patch/bundle.js";
import { applyPatchBundle } from "./journal.js";
import { writeFile } from "node:fs/promises";

describe("journaled apply", () => {
  it("applies when live matches before", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-ap-live-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-ap-work-"));
    writeFileSync(path.join(live, "a.txt"), "one");

    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });
    await writeFile(path.join(iso.isolationPath, "a.txt"), "two");
    const bundle = await buildPatchBundle({
      baseline: iso.baseline,
      isolationPath: iso.isolationPath,
      policy: iso.policy,
      blobStore: iso.blobStore,
      runId: "r1",
      roundId: 1,
    });

    const result = await applyPatchBundle({
      bundle,
      destinationRoot: live,
      blobStore: iso.blobStore,
      workDir: work,
      runId: "r1",
    });

    expect(result.status).toBe("committed");
    expect(readFileSync(path.join(live, "a.txt"), "utf8")).toBe("two");
  });

  it("conflicts when live drifted", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-ap2-live-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-ap2-work-"));
    writeFileSync(path.join(live, "a.txt"), "one");

    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });
    await writeFile(path.join(iso.isolationPath, "a.txt"), "two");
    const bundle = await buildPatchBundle({
      baseline: iso.baseline,
      isolationPath: iso.isolationPath,
      policy: iso.policy,
      blobStore: iso.blobStore,
      runId: "r2",
      roundId: 1,
    });

    // User edits live after baseline
    writeFileSync(path.join(live, "a.txt"), "user-edit");

    const result = await applyPatchBundle({
      bundle,
      destinationRoot: live,
      blobStore: iso.blobStore,
      workDir: work,
      runId: "r2",
    });

    expect(result.status).toBe("conflict");
    expect(readFileSync(path.join(live, "a.txt"), "utf8")).toBe("user-edit");
  });

  it("force apply overwrites drifted live paths", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-ap3-live-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-ap3-work-"));
    writeFileSync(path.join(live, "a.txt"), "one");

    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });
    await writeFile(path.join(iso.isolationPath, "a.txt"), "two");
    const bundle = await buildPatchBundle({
      baseline: iso.baseline,
      isolationPath: iso.isolationPath,
      policy: iso.policy,
      blobStore: iso.blobStore,
      runId: "r3",
      roundId: 1,
    });

    writeFileSync(path.join(live, "a.txt"), "user-edit");

    const result = await applyPatchBundle({
      bundle,
      destinationRoot: live,
      blobStore: iso.blobStore,
      workDir: work,
      runId: "r3",
      force: true,
    });

    expect(result.status).toBe("committed");
    expect(readFileSync(path.join(live, "a.txt"), "utf8")).toBe("two");
  });

  it("skips paths already matching after without force", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-ap4-live-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-ap4-work-"));
    writeFileSync(path.join(live, "a.txt"), "one");

    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });
    await writeFile(path.join(iso.isolationPath, "a.txt"), "two");
    const bundle = await buildPatchBundle({
      baseline: iso.baseline,
      isolationPath: iso.isolationPath,
      policy: iso.policy,
      blobStore: iso.blobStore,
      runId: "r4",
      roundId: 1,
    });

    // Destination already has desired content
    writeFileSync(path.join(live, "a.txt"), "two");

    const result = await applyPatchBundle({
      bundle,
      destinationRoot: live,
      blobStore: iso.blobStore,
      workDir: work,
      runId: "r4",
    });

    expect(result.status).toBe("committed");
    expect(readFileSync(path.join(live, "a.txt"), "utf8")).toBe("two");
  });

  it("rejects absolute symlink targets on apply", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-ap5-live-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-ap5-work-"));
    writeFileSync(path.join(live, "a.txt"), "one");

    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });
    const bundle = await buildPatchBundle({
      baseline: iso.baseline,
      isolationPath: iso.isolationPath,
      policy: iso.policy,
      blobStore: iso.blobStore,
      runId: "r5",
      roundId: 1,
    });
    // Plant an absolute symlink entry (escape)
    bundle.entries.push({
      path: "evil-link",
      before: { present: false },
      after: {
        present: true,
        type: "symlink",
        mode: 0o777,
        contentHash: "symlink-abs",
        symlinkTarget: "/etc/passwd",
        size: 0,
      },
    });

    const result = await applyPatchBundle({
      bundle,
      destinationRoot: live,
      blobStore: iso.blobStore,
      workDir: work,
      runId: "r5",
    });

    expect(result.status).toBe("conflict");
    const evil = result.journal.entries.find((e) => e.path === "evil-link");
    expect(evil?.status).toBe("conflict");
    expect(String(evil?.error ?? "").toLowerCase()).toMatch(
      /symlink|absolute|escape/,
    );
  });
});
