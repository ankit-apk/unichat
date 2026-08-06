import path from "node:path";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import type { PatchBundle, PatchEntry } from "../types.js";
import { readPatchBundle } from "../patch/bundle.js";
import type { BlobStore } from "../workspace/blobs.js";

export interface FileDiff {
  path: string;
  op: "add" | "delete" | "modify" | "rename";
  fromPath?: string;
  beforeText?: string;
  afterText?: string;
  unified: string;
  binary: boolean;
}

export interface DiffPayload {
  runId: string;
  baselineId: string;
  resultTreeId: string;
  files: FileDiff[];
}

export async function buildDiffFromPatch(
  patchPath: string,
  blobStore: BlobStore,
): Promise<DiffPayload> {
  const bundle = await readPatchBundle(patchPath);
  const files: FileDiff[] = [];
  for (const e of bundle.entries) {
    files.push(await entryToDiff(e, blobStore));
  }
  return {
    runId: bundle.runId,
    baselineId: bundle.baselineId,
    resultTreeId: bundle.resultTreeId,
    files,
  };
}

async function entryToDiff(
  e: PatchEntry,
  blobStore: BlobStore,
): Promise<FileDiff> {
  const op: FileDiff["op"] = !e.before.present
    ? "add"
    : !e.after.present
      ? "delete"
      : e.fromPath
        ? "rename"
        : "modify";

  let beforeText: string | undefined;
  let afterText: string | undefined;
  let binary = false;

  const MAX_TEXT = 1_500_000; // ~1.5MB per side — avoid OOM on huge files
  try {
    if (e.before.present && e.before.type === "file" && e.before.blobRef) {
      const buf = await blobStore.getBuffer(e.before.blobRef);
      if (looksBinary(buf) || buf.length > MAX_TEXT) binary = true;
      else beforeText = buf.toString("utf8");
    }
    if (e.after.present && e.after.type === "file" && e.after.blobRef) {
      const buf = await blobStore.getBuffer(e.after.blobRef);
      if (looksBinary(buf) || buf.length > MAX_TEXT) binary = true;
      else afterText = buf.toString("utf8");
    }
  } catch {
    binary = true;
  }

  const unified = binary
    ? `Binary or oversized file ${e.path} (${op})\n`
    : makeUnifiedDiff(
        e.fromPath || e.path,
        e.path,
        beforeText ?? "",
        afterText ?? "",
      );

  return {
    path: e.path,
    op,
    fromPath: e.fromPath,
    beforeText,
    afterText,
    unified,
    binary,
  };
}

function looksBinary(buf: Buffer): boolean {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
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

  const lines: string[] = [
    `--- a/${oldPath}`,
    `+++ b/${newPath}`,
  ];

  // Simple whole-file hunk for MVP readability
  lines.push(`@@ -1,${a.length} +1,${b.length} @@`);
  const max = Math.max(a.length, b.length);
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
    lines.push(`@@ large file — showing first 80 lines of each side @@`);
    for (const line of a.slice(0, 80)) lines.push(`-${line}`);
    if (a.length > 80) lines.push(`-… (${a.length - 80} more lines omitted)`);
    for (const line of b.slice(0, 80)) lines.push(`+${line}`);
    if (b.length > 80) lines.push(`+… (${b.length - 80} more lines omitted)`);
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

export async function loadDiffForRun(
  dataRoot: string,
  runId: string,
  patchBundlePath?: string,
): Promise<DiffPayload | null> {
  const workDir = path.join(dataRoot, "runs", runId);
  let patchPath = patchBundlePath;
  if (!patchPath || !existsSync(patchPath)) {
    // try latest patch-round-*.json
    const { readdirSync } = await import("node:fs");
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
  const { BlobStore } = await import("../workspace/blobs.js");
  // Prefer epoch-adjacent blobs: isolation/../blobs or workDir/blobs
  let blobRoot = path.join(workDir, "blobs");
  if (!existsSync(blobRoot)) {
    // isolation sibling
    const iso = path.join(workDir, "isolation");
    if (existsSync(path.join(path.dirname(iso), "blobs"))) {
      blobRoot = path.join(path.dirname(iso), "blobs");
    }
  }
  // Also try parent of isolation if patch references isolation elsewhere
  try {
    const bundle = JSON.parse(await readFile(patchPath, "utf8")) as PatchBundle;
    void bundle;
  } catch {
    /* */
  }
  const blobStore = new BlobStore(blobRoot);
  await blobStore.init();
  return buildDiffFromPatch(patchPath, blobStore);
}
