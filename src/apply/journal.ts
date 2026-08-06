/**
 * Journaled, locked apply of patch bundles onto the destination tree.
 * WAL journal + per-entry before/after preconditions; rollback recoverable.
 * Invariant: not filesystem-atomic; quarantine on ambiguity; no recursive dir wipe.
 */
import path from "node:path";
import {
  mkdir,
  writeFile,
  readFile,
  rename,
  rm,
  symlink,
  chmod,
  lstat,
  unlink,
  open,
} from "node:fs/promises";
import { existsSync, closeSync, openSync } from "node:fs";
import type { FileStateOrAbsent, PatchBundle, PatchEntry } from "../types.js";
import type { BlobStore } from "../workspace/blobs.js";
import { sha256File, sha256Buffer } from "../util/hash.js";
import {
  assertInsideRoot,
  PathEscapeError,
  findCaseCollisions,
} from "../util/paths.js";

export type ApplyStatus =
  | "pending"
  | "in_progress"
  | "committed"
  | "rolled_back"
  | "quarantined"
  | "conflict";

export interface JournalEntry {
  path: string;
  fromPath?: string;
  before: FileStateOrAbsent;
  after: FileStateOrAbsent;
  status: "pending" | "applied" | "skipped" | "conflict" | "failed";
  error?: string;
}

export interface ApplyJournal {
  schemaVersion: 1;
  runId: string;
  destinationRoot: string;
  baselineId: string;
  resultTreeId: string;
  status: ApplyStatus;
  createdAt: string;
  updatedAt: string;
  entries: JournalEntry[];
  conflicts: string[];
}

export interface ApplyResult {
  status: ApplyStatus;
  journal: ApplyJournal;
  journalPath: string;
  message: string;
}

const LOCK_NAME = ".unichat-apply.lock";

export async function applyPatchBundle(opts: {
  bundle: PatchBundle;
  destinationRoot: string;
  blobStore: BlobStore;
  workDir: string;
  runId: string;
  /** Apply only these paths (selective apply). Empty/undefined = all. */
  paths?: string[];
  /**
   * When live tree drifted from patch `before`:
   * - if live already equals `after`, skip as already applied
   * - else overwrite with `after` (capture live for rollback)
   * Avoids dead-end "Conflicts on N paths" after retries / partial work.
   */
  force?: boolean;
}): Promise<ApplyResult> {
  const dest = path.resolve(opts.destinationRoot);
  const journalPath = path.join(opts.workDir, "apply-journal.json");
  const rollbackDir = path.join(opts.workDir, "rollback");
  await mkdir(rollbackDir, { recursive: true });

  let entries = opts.bundle.entries;
  if (opts.paths?.length) {
    const want = new Set(opts.paths.map((p) => p.replace(/^\.\//, "")));
    entries = entries.filter(
      (e) => want.has(e.path) || (e.fromPath ? want.has(e.fromPath) : false),
    );
    if (!entries.length) {
      const journal = emptyJournal(opts, dest, "conflict");
      return {
        status: "conflict",
        journal,
        journalPath,
        message: "No patch entries match the selected paths",
      };
    }
  }

  // Case collisions in bundle
  const collisions = findCaseCollisions(entries.map((e) => e.path));
  if (collisions.length) {
    const journal = emptyJournal(opts, dest, "conflict");
    journal.conflicts = collisions.map((c) => c.join(" vs "));
    await saveJournal(journalPath, journal);
    return {
      status: "conflict",
      journal,
      journalPath,
      message: `Case/Unicode path collisions: ${journal.conflicts.join("; ")}`,
    };
  }

  // Do not clobber an incomplete prior journal with applied entries
  if (existsSync(journalPath)) {
    const prior = await loadJournalFile(journalPath);
    if (
      prior &&
      (prior.status === "in_progress" ||
        prior.status === "quarantined" ||
        prior.status === "pending")
    ) {
      const appliedCount = prior.entries.filter((e) => e.status === "applied")
        .length;
      if (appliedCount > 0) {
        return {
          status: "conflict",
          journal: prior,
          journalPath,
          message:
            `Incomplete apply journal has ${appliedCount} applied path(s) ` +
            `(status=${prior.status}). Resume with /api/runs/:id/resume-apply ` +
            `or recover/rollback before a new apply.`,
        };
      }
    }
  }

  const unlock = await acquireLock(dest);
  try {
    const journal = emptyJournal(opts, dest, "pending");
    journal.entries = entries.map((e) => ({
      path: e.path,
      fromPath: e.fromPath,
      before: e.before,
      after: e.after,
      status: "pending",
    }));
    journal.status = "in_progress";
    await saveJournal(journalPath, journal);

    // Preflight: all paths under dest; before matches live (or force/skip);
    // reject escaping symlink targets
    for (const entry of journal.entries) {
      try {
        validateEntryPaths(entry, dest);
        validateSymlinkTarget(entry, dest);
        const live = await liveState(dest, entry.path);
        if (entry.fromPath) {
          const liveSrc = await liveState(dest, entry.fromPath);
          if (!stateMatches(liveSrc, entry.before)) {
            if (opts.force && stateMatches(live, entry.after) && !liveSrc.present) {
              // Already at rename destination
              entry.status = "skipped";
              continue;
            }
            if (opts.force) {
              // Proceed: capture live as rollback source
              entry.before = liveSrc;
            } else {
              entry.status = "conflict";
              entry.error = `Rename source precondition failed for ${entry.fromPath}`;
              journal.conflicts.push(entry.fromPath);
              continue;
            }
          }
          if (live.present && !opts.force) {
            entry.status = "conflict";
            entry.error = `Rename destination already exists: ${entry.path}`;
            journal.conflicts.push(entry.path);
            continue;
          }
          if (live.present && opts.force && stateMatches(live, entry.after)) {
            entry.status = "skipped";
            continue;
          }
        } else if (!stateMatches(live, entry.before)) {
          // Already matches desired after → no-op (common after partial apply / retry)
          if (stateMatches(live, entry.after)) {
            entry.status = "skipped";
            continue;
          }
          if (opts.force) {
            // Overwrite path using live content as rollback snapshot
            entry.before = live;
          } else {
            entry.status = "conflict";
            entry.error = `Live state does not match before for ${entry.path}`;
            journal.conflicts.push(entry.path);
          }
        }
      } catch (e) {
        entry.status = "conflict";
        entry.error = e instanceof Error ? e.message : String(e);
        journal.conflicts.push(entry.path);
      }
    }

    if (journal.conflicts.length) {
      journal.status = "conflict";
      journal.updatedAt = new Date().toISOString();
      await saveJournal(journalPath, journal);
      return {
        status: "conflict",
        journal,
        journalPath,
        message:
          `Conflicts on ${journal.conflicts.length} path(s)` +
          (opts.force
            ? ""
            : ". Retry apply with force=true to overwrite drifted paths, or fix destination."),
      };
    }

    // Capture rollback + apply; journal after every entry for crash recovery
    for (const entry of journal.entries) {
      if (entry.status === "skipped") {
        // Treat as applied for verify/commit accounting
        entry.status = "applied";
        journal.updatedAt = new Date().toISOString();
        await saveJournal(journalPath, journal);
        continue;
      }
      try {
        await captureRollback(dest, entry, rollbackDir);
        await applyOne(dest, entry, opts.blobStore);
        entry.status = "applied";
        journal.updatedAt = new Date().toISOString();
        await saveJournal(journalPath, journal);
      } catch (e) {
        entry.status = "failed";
        entry.error = e instanceof Error ? e.message : String(e);
        journal.status = "quarantined";
        journal.updatedAt = new Date().toISOString();
        await saveJournal(journalPath, journal);
        // attempt rollback of applied so far
        await rollbackApplied(dest, journal, rollbackDir, opts.blobStore);
        return {
          status: "quarantined",
          journal,
          journalPath,
          message: `Apply failed at ${entry.path}: ${entry.error}`,
        };
      }
    }

    // Destination verification
    for (const entry of journal.entries) {
      const live = await liveState(dest, entry.path);
      if (!stateMatches(live, entry.after)) {
        journal.status = "quarantined";
        journal.updatedAt = new Date().toISOString();
        await saveJournal(journalPath, journal);
        await rollbackApplied(dest, journal, rollbackDir, opts.blobStore);
        return {
          status: "quarantined",
          journal,
          journalPath,
          message: `Destination verify failed for ${entry.path}`,
        };
      }
    }

    journal.status = "committed";
    journal.updatedAt = new Date().toISOString();
    await saveJournal(journalPath, journal);
    return {
      status: "committed",
      journal,
      journalPath,
      message: `Applied ${journal.entries.length} path(s)`,
    };
  } finally {
    await unlock();
  }
}

function emptyJournal(
  opts: { runId: string; bundle: PatchBundle },
  dest: string,
  status: ApplyStatus,
): ApplyJournal {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    runId: opts.runId,
    destinationRoot: dest,
    baselineId: opts.bundle.baselineId,
    resultTreeId: opts.bundle.resultTreeId,
    status,
    createdAt: now,
    updatedAt: now,
    entries: [],
    conflicts: [],
  };
}

async function saveJournal(p: string, j: ApplyJournal): Promise<void> {
  j.updatedAt = new Date().toISOString();
  await writeFile(p, JSON.stringify(j, null, 2));
}

export async function loadJournalFile(
  journalPath: string,
): Promise<ApplyJournal | null> {
  if (!existsSync(journalPath)) return null;
  try {
    return JSON.parse(await readFile(journalPath, "utf8")) as ApplyJournal;
  } catch {
    return null;
  }
}

/** Roll back already-applied journal entries (crash recovery / explicit). */
export async function rollbackJournal(opts: {
  journal: ApplyJournal;
  journalPath: string;
  destinationRoot: string;
  rollbackDir: string;
  blobStore: BlobStore;
}): Promise<ApplyResult> {
  const dest = path.resolve(opts.destinationRoot);
  await rollbackApplied(
    dest,
    opts.journal,
    opts.rollbackDir,
    opts.blobStore,
  );
  opts.journal.status = "rolled_back";
  opts.journal.updatedAt = new Date().toISOString();
  await saveJournal(opts.journalPath, opts.journal);
  return {
    status: "rolled_back",
    journal: opts.journal,
    journalPath: opts.journalPath,
    message: `Rolled back ${opts.journal.entries.filter((e) => e.status === "skipped").length} applied entr(y/ies)`,
  };
}

function validateEntryPaths(entry: JournalEntry, dest: string): void {
  assertInsideRoot(path.resolve(dest, entry.path), dest);
  if (entry.fromPath) {
    assertInsideRoot(path.resolve(dest, entry.fromPath), dest);
  }
  if (entry.path.includes("\0") || entry.path.split("/").includes("..")) {
    throw new PathEscapeError(`Invalid path ${entry.path}`);
  }
}

/**
 * Symlink targets must resolve inside destination after apply.
 * Absolute or escaping relative targets (e.g. /etc/passwd, ../../.ssh) are rejected.
 */
function validateSymlinkTarget(entry: JournalEntry, dest: string): void {
  if (!entry.after.present || entry.after.type !== "symlink") return;
  const target = entry.after.symlinkTarget;
  if (target == null || target === "") {
    throw new PathEscapeError(`Missing symlink target for ${entry.path}`);
  }
  if (path.isAbsolute(target)) {
    throw new PathEscapeError(
      `Absolute symlink target not allowed for ${entry.path}: ${target}`,
    );
  }
  if (target.includes("\0") || target.split(/[/\\]/).includes("..")) {
    // Still allow ".." only if final resolution stays inside dest
  }
  const parent = path.resolve(dest, path.dirname(entry.path));
  const resolved = path.resolve(parent, target);
  try {
    assertInsideRoot(resolved, dest);
  } catch {
    throw new PathEscapeError(
      `Symlink target escapes destination for ${entry.path}: ${target}`,
    );
  }
}

async function liveState(
  dest: string,
  rel: string,
): Promise<FileStateOrAbsent> {
  const abs = path.resolve(dest, rel);
  try {
    assertInsideRoot(abs, dest);
  } catch {
    return { present: false };
  }
  if (!existsSync(abs)) return { present: false };
  const st = await lstat(abs);
  if (st.isSymbolicLink()) {
    const { readlink } = await import("node:fs/promises");
    const target = await readlink(abs);
    return {
      present: true,
      type: "symlink",
      mode: st.mode & 0o777,
      contentHash: sha256Buffer(`symlink:${target}`),
      symlinkTarget: target,
      size: 0,
    };
  }
  if (st.isFile()) {
    const hash = await sha256File(abs);
    return {
      present: true,
      type: "file",
      mode: st.mode & 0o777,
      contentHash: hash,
      blobRef: hash,
      size: st.size,
    };
  }
  // directories are not first-class in patch; treat as absent for file ops
  return { present: false };
}

function stateMatches(live: FileStateOrAbsent, expected: FileStateOrAbsent): boolean {
  if (!live.present && !expected.present) return true;
  if (!live.present || !expected.present) return false;
  return (
    live.type === expected.type &&
    live.contentHash === expected.contentHash &&
    // Mode may differ across FS copy; content hash is authoritative.
    // Still require type + hash + symlink target match.
    (live.symlinkTarget ?? null) === (expected.symlinkTarget ?? null)
  );
}

export async function captureRollbackEntry(
  dest: string,
  entry: JournalEntry,
  rollbackDir: string,
): Promise<void> {
  return captureRollback(dest, entry, rollbackDir);
}

export async function applyOneEntry(
  dest: string,
  entry: JournalEntry,
  blobs: BlobStore,
): Promise<void> {
  return applyOne(dest, entry, blobs);
}

export async function verifyEntry(
  dest: string,
  entry: JournalEntry,
): Promise<boolean> {
  const live = await liveState(dest, entry.path);
  return stateMatches(live, entry.after);
}

export async function saveJournalPublic(
  journalPath: string,
  journal: ApplyJournal,
): Promise<void> {
  return saveJournal(journalPath, journal);
}

async function captureRollback(
  dest: string,
  entry: JournalEntry,
  rollbackDir: string,
): Promise<void> {
  const abs = path.resolve(dest, entry.path);
  const rb = path.join(rollbackDir, entry.path);
  await mkdir(path.dirname(rb), { recursive: true });
  if (existsSync(abs)) {
    const st = await lstat(abs);
    if (st.isFile()) {
      const { copyFile } = await import("node:fs/promises");
      await copyFile(abs, rb);
    } else if (st.isSymbolicLink()) {
      const { readlink } = await import("node:fs/promises");
      await writeFile(rb + ".symlink", await readlink(abs));
    }
  } else {
    await writeFile(rb + ".absent", "");
  }
  if (entry.fromPath) {
    const src = path.resolve(dest, entry.fromPath);
    const rbs = path.join(rollbackDir, entry.fromPath);
    await mkdir(path.dirname(rbs), { recursive: true });
    if (existsSync(src)) {
      const { copyFile } = await import("node:fs/promises");
      await copyFile(src, rbs);
    }
  }
}

async function applyOne(
  dest: string,
  entry: JournalEntry,
  blobs: BlobStore,
): Promise<void> {
  validateSymlinkTarget(entry, dest);
  // Rename: remove source after writing dest
  if (entry.fromPath && entry.after.present) {
    const fromAbs = path.resolve(dest, entry.fromPath);
    const toAbs = path.resolve(dest, entry.path);
    await mkdir(path.dirname(toAbs), { recursive: true });
    if (entry.after.type === "symlink") {
      await symlink(entry.after.symlinkTarget!, toAbs);
    } else {
      const data = await blobs.getBuffer(entry.after.contentHash);
      await writeFile(toAbs, data);
      await chmod(toAbs, entry.after.mode);
    }
    if (existsSync(fromAbs)) await unlink(fromAbs);
    await maybeRemoveEmptyParents(path.dirname(fromAbs), dest);
    return;
  }

  const abs = path.resolve(dest, entry.path);

  if (!entry.after.present) {
    // delete
    if (existsSync(abs)) {
      await unlink(abs);
      await maybeRemoveEmptyParents(path.dirname(abs), dest);
    }
    return;
  }

  await mkdir(path.dirname(abs), { recursive: true });
  if (entry.after.type === "symlink") {
    if (existsSync(abs)) await unlink(abs);
    await symlink(entry.after.symlinkTarget!, abs);
  } else {
    const data = await blobs.getBuffer(entry.after.contentHash);
    const tmp = abs + ".unichat-tmp";
    await writeFile(tmp, data);
    await chmod(tmp, entry.after.mode);
    await rename(tmp, abs);
  }
}

async function maybeRemoveEmptyParents(
  dir: string,
  root: string,
): Promise<void> {
  let cur = dir;
  const rootR = path.resolve(root);
  while (cur.startsWith(rootR) && cur !== rootR) {
    try {
      const { readdir, rmdir } = await import("node:fs/promises");
      const names = await readdir(cur);
      if (names.length > 0) return;
      await rmdir(cur);
    } catch {
      return;
    }
    cur = path.dirname(cur);
  }
}

async function rollbackApplied(
  dest: string,
  journal: ApplyJournal,
  rollbackDir: string,
  _blobs: BlobStore,
): Promise<void> {
  for (const entry of [...journal.entries].reverse()) {
    if (entry.status !== "applied") continue;
    try {
      const abs = path.resolve(dest, entry.path);
      const rb = path.join(rollbackDir, entry.path);
      // Restore destination path
      if (existsSync(rb + ".absent") || (!existsSync(rb) && !existsSync(rb + ".symlink"))) {
        if (existsSync(abs)) await unlink(abs);
      } else if (existsSync(rb + ".symlink")) {
        const t = await readFile(rb + ".symlink", "utf8");
        if (existsSync(abs)) await unlink(abs);
        await symlink(t, abs);
      } else if (existsSync(rb)) {
        const { copyFile } = await import("node:fs/promises");
        await mkdir(path.dirname(abs), { recursive: true });
        await copyFile(rb, abs);
      }
      // Rename: restore source path if we captured it
      if (entry.fromPath) {
        const fromAbs = path.resolve(dest, entry.fromPath);
        const rbs = path.join(rollbackDir, entry.fromPath);
        if (existsSync(rbs)) {
          const { copyFile } = await import("node:fs/promises");
          await mkdir(path.dirname(fromAbs), { recursive: true });
          await copyFile(rbs, fromAbs);
        } else if (existsSync(rbs + ".symlink")) {
          const t = await readFile(rbs + ".symlink", "utf8");
          if (existsSync(fromAbs)) await unlink(fromAbs);
          await symlink(t, fromAbs);
        }
      }
      entry.status = "skipped";
    } catch {
      /* leave quarantine */
    }
  }
  journal.status = "rolled_back";
}

async function acquireLock(
  dest: string,
): Promise<() => Promise<void>> {
  const lockPath = path.join(dest, LOCK_NAME);
  let fd: number | null = null;
  const start = Date.now();
  while (Date.now() - start < 30_000) {
    try {
      fd = openSync(lockPath, "wx");
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  if (fd === null) throw new Error(`Could not acquire apply lock at ${lockPath}`);
  const held = fd;
  return async () => {
    try {
      closeSync(held);
    } catch {
      /* */
    }
    try {
      await rm(lockPath, { force: true });
    } catch {
      /* */
    }
  };
}
