/**
 * Build unified diffs for a run from its patch bundle + content-addressed blobs.
 * Used by the UI review surface; never treats ACP write telemetry as authoritative.
 */
import path from "node:path";
import { readFile } from "node:fs/promises";
import { existsSync, readdirSync } from "node:fs";
import type { FileStateOrAbsent, PatchBundle, PatchEntry } from "../types.js";
import { readPatchBundle } from "../patch/bundle.js";
import { BlobStore } from "../workspace/blobs.js";

export interface FileDiff {
  path: string;
  op: "add" | "delete" | "modify" | "rename";
  fromPath?: string;
  beforeText?: string;
  afterText?: string;
  unified: string;
  binary: boolean;
  /** Why text was unavailable (missing blob, binary, oversized, …) */
  note?: string;
}

export interface DiffPayload {
  runId: string;
  baselineId: string;
  resultTreeId: string;
  files: FileDiff[];
  blobRoot?: string;
}

export interface LoadDiffOpts {
  patchBundlePath?: string;
  /** Preferred blob directory (epoch/checkpoint) */
  blobRoot?: string;
  /** Extra candidate blob roots to try */
  extraBlobRoots?: string[];
  isolationPath?: string;
  destinationRoot?: string;
}

export async function buildDiffFromPatch(
  patchPath: string,
  blobStore: BlobStore,
  opts?: {
    isolationPath?: string;
    destinationRoot?: string;
    extraStores?: BlobStore[];
  },
): Promise<DiffPayload> {
  const bundle = await readPatchBundle(patchPath);
  const stores = [blobStore, ...(opts?.extraStores ?? [])];
  const files: FileDiff[] = [];
  for (const e of bundle.entries) {
    files.push(
      await entryToDiff(e, stores, {
        isolationPath: opts?.isolationPath,
        destinationRoot: opts?.destinationRoot,
      }),
    );
  }
  return {
    runId: bundle.runId,
    baselineId: bundle.baselineId,
    resultTreeId: bundle.resultTreeId,
    files,
    blobRoot: blobStore.root,
  };
}

async function entryToDiff(
  e: PatchEntry,
  stores: BlobStore[],
  paths: { isolationPath?: string; destinationRoot?: string },
): Promise<FileDiff> {
  const op: FileDiff["op"] = !e.before.present
    ? "add"
    : !e.after.present
      ? "delete"
      : e.fromPath
        ? "rename"
        : "modify";

  const before = await resolveTextSide(e.before, stores, {
    relPath: e.fromPath || e.path,
    // Before content is live destination when present; isolation only for after
    fileRoots: [paths.destinationRoot].filter(Boolean) as string[],
  });
  const after = await resolveTextSide(e.after, stores, {
    relPath: e.path,
    fileRoots: [paths.isolationPath, paths.destinationRoot].filter(
      Boolean,
    ) as string[],
  });

  const notes = [before.note, after.note].filter(Boolean);
  // Only treat as opaque binary if we truly have no text for a present file side
  // that should be text. Partial success still shows a useful diff.
  const beforeMissing =
    e.before.present &&
    e.before.type === "file" &&
    before.text === undefined &&
    before.binary;
  const afterMissing =
    e.after.present &&
    e.after.type === "file" &&
    after.text === undefined &&
    after.binary;
  const fullyOpaque =
    (beforeMissing || !e.before.present || e.before.type !== "file") &&
    (afterMissing || !e.after.present || e.after.type !== "file") &&
    (beforeMissing || afterMissing);

  if (fullyOpaque && (beforeMissing || afterMissing)) {
    return {
      path: e.path,
      op,
      fromPath: e.fromPath,
      beforeText: before.text,
      afterText: after.text,
      unified:
        `Unable to load text for ${e.path} (${op})\n` +
        (notes.length ? notes.map((n) => `  - ${n}`).join("\n") + "\n" : "") +
        `  Tip: blobs may be under the conversation epoch, not this run folder.\n`,
      binary: true,
      note: notes.join("; ") || "binary_or_missing",
    };
  }

  // Symlinks: show target change as text
  if (
    (e.before.present && e.before.type === "symlink") ||
    (e.after.present && e.after.type === "symlink")
  ) {
    const b = e.before.present
      ? e.before.type === "symlink"
        ? `symlink → ${e.before.symlinkTarget ?? ""}`
        : before.text ?? "[file]"
      : "";
    const a = e.after.present
      ? e.after.type === "symlink"
        ? `symlink → ${e.after.symlinkTarget ?? ""}`
        : after.text ?? "[file]"
      : "";
    return {
      path: e.path,
      op,
      fromPath: e.fromPath,
      beforeText: b,
      afterText: a,
      unified: makeUnifiedDiff(e.fromPath || e.path, e.path, b, a),
      binary: false,
    };
  }

  const unified = makeUnifiedDiff(
    e.fromPath || e.path,
    e.path,
    before.text ?? "",
    after.text ?? "",
  );

  return {
    path: e.path,
    op,
    fromPath: e.fromPath,
    beforeText: before.text,
    afterText: after.text,
    unified:
      notes.length && (beforeMissing || afterMissing)
        ? unified +
          `\n# note: ${notes.join("; ")}\n`
        : unified,
    binary: false,
    note: notes.length ? notes.join("; ") : undefined,
  };
}

async function resolveTextSide(
  state: FileStateOrAbsent,
  stores: BlobStore[],
  opts: { relPath: string; fileRoots: string[] },
): Promise<{ text?: string; binary: boolean; note?: string }> {
  if (!state.present) return { binary: false };
  if (state.type === "symlink") {
    return {
      text: `symlink → ${state.symlinkTarget ?? ""}`,
      binary: false,
    };
  }

  const MAX_TEXT = 2_000_000; // 2MB per side
  const hash = state.blobRef || state.contentHash;

  // 1) Blob store(s)
  if (hash) {
    for (const store of stores) {
      try {
        if (!store.has(hash)) continue;
        const buf = await store.getBuffer(hash);
        if (buf.length > MAX_TEXT) {
          // Still show a truncated preview rather than “binary”
          const sample = buf.subarray(0, 256_000);
          if (!looksBinary(sample)) {
            return {
              text:
                sample.toString("utf8") +
                `\n\n… [truncated: file is ${(buf.length / 1024).toFixed(0)} KB; showing first 250 KB]\n`,
              binary: false,
              note: `truncated_${buf.length}`,
            };
          }
          return {
            binary: true,
            note: `oversized_binary ${buf.length} bytes`,
          };
        }
        if (looksBinary(buf)) {
          return { binary: true, note: "nul_byte_or_binary" };
        }
        return { text: buf.toString("utf8"), binary: false };
      } catch {
        /* try next store / fallback */
      }
    }
  }

  // 2) Read from isolation / destination filesystem
  for (const root of opts.fileRoots) {
    if (!root) continue;
    const abs = path.resolve(root, opts.relPath);
    if (!abs.startsWith(path.resolve(root))) continue;
    if (!existsSync(abs)) continue;
    try {
      const buf = await readFile(abs);
      if (buf.length > MAX_TEXT) {
        const sample = buf.subarray(0, 256_000);
        if (!looksBinary(sample)) {
          return {
            text:
              sample.toString("utf8") +
              `\n\n… [truncated from disk: ${(buf.length / 1024).toFixed(0)} KB]\n`,
            binary: false,
            note: "disk_truncated",
          };
        }
        return { binary: true, note: "disk_binary_oversized" };
      }
      if (looksBinary(buf)) {
        return { binary: true, note: "disk_binary" };
      }
      return { text: buf.toString("utf8"), binary: false, note: "from_disk" };
    } catch {
      /* */
    }
  }

  return {
    binary: true,
    note: hash
      ? `blob_missing:${hash.slice(0, 12)}`
      : "no_hash_or_blob",
  };
}

/**
 * Binary heuristic: NUL in the first 8KB, or high ratio of non-text bytes.
 * UTF-8 with BOM / multi-byte is fine (no NUL).
 */
function looksBinary(buf: Buffer): boolean {
  if (buf.length === 0) return false;
  const n = Math.min(buf.length, 8000);
  let suspicious = 0;
  for (let i = 0; i < n; i++) {
    const c = buf[i]!;
    if (c === 0) return true;
    // Allow tab/lf/cr and printable + high-bit UTF-8
    if (c < 7 || (c > 13 && c < 32)) suspicious++;
  }
  return suspicious / n > 0.3;
}

/** Minimal unified diff (line-based LCS-ish Myers simplified). */
export function makeUnifiedDiff(
  oldPath: string,
  newPath: string,
  before: string,
  after: string,
): string {
  const a = before.split("\n");
  const b = after.split("\n");
  // Drop trailing empty from split
  if (a.length && a[a.length - 1] === "") a.pop();
  if (b.length && b[b.length - 1] === "") b.pop();

  const lines: string[] = [`--- a/${oldPath}`, `+++ b/${newPath}`];

  // Simple whole-file hunk for MVP readability
  lines.push(`@@ -1,${a.length} +1,${b.length} @@`);
  // LCS DP is O(n*m) memory — cap tightly; large files get truncated hunks
  const MAX_LINES = 2500;
  if (a.length + b.length < MAX_LINES && a.length * b.length < 2_000_000) {
    const ops = diffLines(a, b);
    for (const op of ops) {
      if (op.type === "equal") lines.push(` ${op.line}`);
      else if (op.type === "del") lines.push(`-${op.line}`);
      else lines.push(`+${op.line}`);
    }
  } else {
    lines.push(`@@ large file — showing first 120 lines of each side @@`);
    for (const line of a.slice(0, 120)) lines.push(`-${line}`);
    if (a.length > 120) lines.push(`-… (${a.length - 120} more lines omitted)`);
    for (const line of b.slice(0, 120)) lines.push(`+${line}`);
    if (b.length > 120) lines.push(`+… (${b.length - 120} more lines omitted)`);
  }
  return lines.join("\n") + "\n";
}

type DiffOp =
  | { type: "equal"; line: string }
  | { type: "del"; line: string }
  | { type: "add"; line: string };

function diffLines(a: string[], b: string[]): DiffOp[] {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    Array(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i]![j] = dp[i + 1]![j + 1]! + 1;
      else dp[i]![j] = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
    }
  }
  const ops: DiffOp[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: "equal", line: a[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      ops.push({ type: "del", line: a[i]! });
      i++;
    } else {
      ops.push({ type: "add", line: b[j]! });
      j++;
    }
  }
  while (i < n) {
    ops.push({ type: "del", line: a[i]! });
    i++;
  }
  while (j < m) {
    ops.push({ type: "add", line: b[j]! });
    j++;
  }
  return ops;
}

function collectBlobRoots(
  dataRoot: string,
  runId: string,
  opts?: LoadDiffOpts,
): string[] {
  const workDir = path.join(dataRoot, "runs", runId);
  const candidates: string[] = [];
  const add = (p?: string | null) => {
    if (!p) return;
    const r = path.resolve(p);
    if (!candidates.includes(r) && existsSync(r)) candidates.push(r);
  };

  add(opts?.blobRoot);
  for (const e of opts?.extraBlobRoots ?? []) add(e);
  add(path.join(workDir, "blobs"));

  // Isolation sibling: runs/<id>/isolation → runs/<id>/blobs already tried;
  // epoch workDir may be a different run folder
  if (opts?.isolationPath) {
    const iso = path.resolve(opts.isolationPath);
    add(path.join(path.dirname(iso), "blobs"));
    // Common layout: .../runs/<epochRunId>/isolation and .../runs/<epochRunId>/blobs
    add(path.join(iso, "..", "blobs"));
  }

  // Scan recent run dirs under dataRoot for blob stores that contain content
  // (sticky epoch often keeps blobs on the first run's workDir)
  try {
    const runsDir = path.join(dataRoot, "runs");
    if (existsSync(runsDir)) {
      const dirs = readdirSync(runsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .slice(-40); // bound
      for (const d of dirs) {
        add(path.join(runsDir, d, "blobs"));
      }
    }
  } catch {
    /* */
  }

  return candidates;
}

export async function loadDiffForRun(
  dataRoot: string,
  runId: string,
  patchBundlePath?: string,
  opts?: LoadDiffOpts,
): Promise<DiffPayload | null> {
  const workDir = path.join(dataRoot, "runs", runId);
  let patchPath = opts?.patchBundlePath || patchBundlePath;
  if (!patchPath || !existsSync(patchPath)) {
    try {
      const files = readdirSync(workDir)
        .filter((f) => f.startsWith("patch-round-") && f.endsWith(".json"))
        .sort();
      if (!files.length) return null;
      patchPath = path.join(workDir, files[files.length - 1]!);
    } catch {
      return null;
    }
  }

  const roots = collectBlobRoots(dataRoot, runId, {
    ...opts,
    patchBundlePath: patchPath,
  });
  if (!roots.length) {
    // Still try disk fallbacks with empty store
    const empty = new BlobStore(path.join(workDir, "blobs"));
    await empty.init();
    return buildDiffFromPatch(patchPath, empty, {
      isolationPath: opts?.isolationPath,
      destinationRoot: opts?.destinationRoot,
    });
  }

  const stores = roots.map((r) => new BlobStore(r));
  for (const s of stores) await s.init();

  // Primary = first root (preferred epoch blobRoot)
  return buildDiffFromPatch(patchPath, stores[0]!, {
    isolationPath: opts?.isolationPath,
    destinationRoot: opts?.destinationRoot,
    extraStores: stores.slice(1),
  });
}
