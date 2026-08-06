/**
 * Resume or roll back incomplete apply journals after crash/restart.
 */
import path from "node:path";
import { existsSync } from "node:fs";
import { readFile as rf, writeFile } from "node:fs/promises";
import type { ApplyJournal, ApplyResult } from "./journal.js";
import {
  applyPatchBundle,
  loadJournalFile,
  rollbackJournal,
} from "./journal.js";
import { BlobStore } from "../workspace/blobs.js";
import type { PatchBundle } from "../types.js";
export type RecoverAction =
  | "none"
  | "rolled_back"
  | "resumed_commit"
  | "quarantined";

export interface RecoverResult {
  action: RecoverAction;
  journal?: ApplyJournal;
  journalPath?: string;
  message: string;
}

/**
 * If journal is in_progress or quarantined mid-apply:
 * - preferResume: continue remaining pending/failed entries (keep applied)
 * - default: roll back applied entries (safe on crash restart)
 */
export async function recoverIncompleteJournal(
  journalPath: string,
  opts?: { blobStore?: BlobStore; preferResume?: boolean; bundlePath?: string },
): Promise<RecoverResult> {
  if (!existsSync(journalPath)) {
    return { action: "none", message: "No journal file" };
  }
  const journal = await loadJournalFile(journalPath);
  if (!journal) {
    return { action: "none", message: "Could not parse journal" };
  }
  if (journal.status === "committed" || journal.status === "rolled_back") {
    return {
      action: "none",
      journal,
      journalPath,
      message: `Journal already ${journal.status}`,
    };
  }
  if (journal.status === "conflict") {
    return {
      action: "none",
      journal,
      journalPath,
      message: "Journal has conflicts — manual resolution required",
    };
  }

  const rollbackDir = path.join(path.dirname(journalPath), "rollback");
  const workDir = path.dirname(journalPath);

  if (
    journal.status === "in_progress" ||
    journal.status === "quarantined" ||
    journal.status === "pending"
  ) {
    const applied = journal.entries.filter((e) => e.status === "applied");
    const pending = journal.entries.filter(
      (e) => e.status === "pending" || e.status === "failed",
    );

    if (applied.length === 0 && journal.status === "pending") {
      return {
        action: "none",
        journal,
        journalPath,
        message: "Pending journal with no applied entries — safe to re-apply",
      };
    }

    const blobStore =
      opts?.blobStore ?? new BlobStore(path.join(workDir, "blobs"));
    if (!opts?.blobStore) await blobStore.init();

    if (opts?.preferResume && pending.length > 0) {
      const resumed = await resumePendingEntries({
        journal,
        journalPath,
        destinationRoot: journal.destinationRoot,
        rollbackDir,
        blobStore,
      });
      return {
        action:
          resumed.status === "committed" ? "resumed_commit" : "quarantined",
        journal: resumed.journal,
        journalPath,
        message: resumed.message,
      };
    }

    // Prefer full re-apply from bundle after rollback when bundle available
    if (opts?.bundlePath && existsSync(opts.bundlePath) && opts.preferResume) {
      await rollbackJournal({
        journal,
        journalPath,
        destinationRoot: journal.destinationRoot,
        rollbackDir,
        blobStore,
      });
      const re = await resumeApplyFromBundle({
        bundlePath: opts.bundlePath,
        workDir,
        runId: journal.runId,
        destinationRoot: journal.destinationRoot,
        blobRoot: path.join(workDir, "blobs"),
      });
      return {
        action: re.status === "committed" ? "resumed_commit" : "quarantined",
        journal: re.journal,
        journalPath: re.journalPath,
        message: re.message,
      };
    }

    const result = await rollbackJournal({
      journal,
      journalPath,
      destinationRoot: journal.destinationRoot,
      rollbackDir,
      blobStore,
    });
    return {
      action: result.status === "rolled_back" ? "rolled_back" : "quarantined",
      journal: result.journal,
      journalPath,
      message: result.message,
    };
  }

  return {
    action: "none",
    journal,
    journalPath,
    message: `Unhandled status ${journal.status}`,
  };
}

/** Continue pending entries on an existing journal (resume apply). */
export async function resumePendingEntries(opts: {
  journal: ApplyJournal;
  journalPath: string;
  destinationRoot: string;
  rollbackDir: string;
  blobStore: BlobStore;
}): Promise<ApplyResult> {
  const dest = path.resolve(opts.destinationRoot);
  const journal = opts.journal;
  journal.status = "in_progress";

  // Dynamic import apply internals via re-apply of remaining paths using public API
  // Reconstruct a mini-bundle from pending entries
  const pending = journal.entries.filter(
    (e) => e.status === "pending" || e.status === "failed",
  );
  if (!pending.length) {
    journal.status = "committed";
    await writeFile(opts.journalPath, JSON.stringify(journal, null, 2));
    return {
      status: "committed",
      journal,
      journalPath: opts.journalPath,
      message: "Nothing pending — marked committed",
    };
  }

  const {
    applyOneEntry,
    captureRollbackEntry,
    verifyEntry,
    saveJournalPublic,
  } = await import("./journal.js");

  for (const entry of journal.entries) {
    if (entry.status === "applied") continue;
    if (entry.status !== "pending" && entry.status !== "failed") continue;
    try {
      await captureRollbackEntry(dest, entry, opts.rollbackDir);
      await applyOneEntry(dest, entry, opts.blobStore);
      entry.status = "applied";
      entry.error = undefined;
      journal.updatedAt = new Date().toISOString();
      await saveJournalPublic(opts.journalPath, journal);
    } catch (e) {
      entry.status = "failed";
      entry.error = e instanceof Error ? e.message : String(e);
      journal.status = "quarantined";
      journal.updatedAt = new Date().toISOString();
      await saveJournalPublic(opts.journalPath, journal);
      return {
        status: "quarantined",
        journal,
        journalPath: opts.journalPath,
        message: `Resume failed at ${entry.path}: ${entry.error}`,
      };
    }
  }

  for (const entry of journal.entries) {
    if (entry.status !== "applied") continue;
    const ok = await verifyEntry(dest, entry);
    if (!ok) {
      journal.status = "quarantined";
      await saveJournalPublic(opts.journalPath, journal);
      return {
        status: "quarantined",
        journal,
        journalPath: opts.journalPath,
        message: `Resume verify failed for ${entry.path}`,
      };
    }
  }

  journal.status = "committed";
  journal.updatedAt = new Date().toISOString();
  await saveJournalPublic(opts.journalPath, journal);
  return {
    status: "committed",
    journal,
    journalPath: opts.journalPath,
    message: `Resumed and committed ${pending.length} remaining path(s)`,
  };
}

/**
 * After rollback, re-apply from patch bundle if provided.
 */
export async function resumeApplyFromBundle(opts: {
  bundlePath: string;
  workDir: string;
  runId: string;
  destinationRoot: string;
  blobRoot?: string;
  paths?: string[];
}): Promise<ApplyResult> {
  const raw = await rf(opts.bundlePath, "utf8");
  const bundle = JSON.parse(raw) as PatchBundle;
  const blobStore = new BlobStore(
    opts.blobRoot || path.join(opts.workDir, "blobs"),
  );
  await blobStore.init();
  return applyPatchBundle({
    bundle,
    destinationRoot: opts.destinationRoot,
    blobStore,
    workDir: opts.workDir,
    runId: opts.runId,
    paths: opts.paths,
  });
}

/** Scan dataRoot/runs for incomplete journals and recover each (safe rollback). */
export async function recoverAllIncompleteApplies(
  dataRoot: string,
): Promise<RecoverResult[]> {
  const { readdir } = await import("node:fs/promises");
  const runsDir = path.join(dataRoot, "runs");
  if (!existsSync(runsDir)) return [];
  const results: RecoverResult[] = [];
  const names = await readdir(runsDir);
  for (const name of names) {
    const jp = path.join(runsDir, name, "apply-journal.json");
    if (!existsSync(jp)) continue;
    try {
      const r = await recoverIncompleteJournal(jp);
      if (r.action !== "none") results.push(r);
    } catch (e) {
      results.push({
        action: "quarantined",
        journalPath: jp,
        message: e instanceof Error ? e.message : String(e),
      });
    }
  }
  return results;
}

