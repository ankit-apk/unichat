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
import { applyPatchBundle, loadJournalFile } from "./journal.js";
import { writeFile } from "node:fs/promises";
import { recoverIncompleteJournal } from "./recover.js";

describe("apply recover", () => {
  it("rolls back in_progress journal with applied entries", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-rec-live-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-rec-work-"));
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
      runId: "r-rec",
      roundId: 1,
    });

    const applied = await applyPatchBundle({
      bundle,
      destinationRoot: live,
      blobStore: iso.blobStore,
      workDir: work,
      runId: "r-rec",
    });
    expect(applied.status).toBe("committed");
    expect(readFileSync(path.join(live, "a.txt"), "utf8")).toBe("two");

    // Simulate crash mid-apply: mark journal in_progress with applied entry
    const jp = path.join(work, "apply-journal.json");
    const j = await loadJournalFile(jp);
    expect(j).not.toBeNull();
    j!.status = "in_progress";
    j!.entries.forEach((e) => {
      e.status = "applied";
    });
    writeFileSync(jp, JSON.stringify(j, null, 2));

    const rec = await recoverIncompleteJournal(jp, {
      blobStore: iso.blobStore,
    });
    expect(rec.action).toBe("rolled_back");
    // After rollback, content should be "one" again
    expect(readFileSync(path.join(live, "a.txt"), "utf8")).toBe("one");
  });
});
