/**
 * Authoritative patch bundle: baseline vs isolation inventory diff.
 * Each entry is self-contained (before + after presence/type/mode/hash/blob).
 * Invariant: this bundle — not ACP fs/write telemetry — is the source of truth.
 */
import path from "node:path";
import { writeFile, readFile, mkdir } from "node:fs/promises";
import type {
  FileState,
  FileStateOrAbsent,
  Inventory,
  PatchBundle,
  PatchEntry,
} from "../types.js";
import { computeTreeId } from "../workspace/inventory.js";
import type { BlobStore } from "../workspace/blobs.js";
import type { InclusionPolicy } from "../workspace/policy.js";
import { scanInventory } from "../workspace/inventory.js";

export async function buildPatchBundle(opts: {
  baseline: Inventory;
  isolationPath: string;
  policy: InclusionPolicy;
  blobStore: BlobStore;
  runId: string;
  roundId: number;
}): Promise<PatchBundle> {
  const current = await scanInventory(
    opts.isolationPath,
    opts.policy,
    opts.blobStore,
    { storeBlobs: true },
  );

  // Ensure all current files are in blob store
  for (const [rel, st] of current.entries) {
    if (st.type === "file") {
      const abs = path.join(opts.isolationPath, rel);
      await opts.blobStore.putFile(abs);
      st.blobRef = st.contentHash;
    }
  }

  const allPaths = new Set([
    ...opts.baseline.entries.keys(),
    ...current.entries.keys(),
  ]);

  const entries: PatchEntry[] = [];
  for (const p of [...allPaths].sort()) {
    const before = toStateOrAbsent(opts.baseline.entries.get(p));
    const after = toStateOrAbsent(current.entries.get(p));
    if (sameState(before, after)) continue;
    entries.push({ path: p, before, after });
  }

  // Simple rename detection: identical contentHash delete+add
  detectRenames(entries);

  const resultTreeId = computeTreeId(
    current.entries,
    opts.policy.version,
    current.gitHead,
  );

  return {
    schemaVersion: 1,
    baselineId: opts.baseline.baselineId,
    resultTreeId,
    runId: opts.runId,
    roundId: opts.roundId,
    policyVersion: opts.policy.version,
    createdAt: new Date().toISOString(),
    entries,
  };
}

function toStateOrAbsent(s?: FileState): FileStateOrAbsent {
  if (!s) return { present: false };
  return { ...s, present: true };
}

function sameState(a: FileStateOrAbsent, b: FileStateOrAbsent): boolean {
  if (!a.present && !b.present) return true;
  if (!a.present || !b.present) return false;
  return (
    a.type === b.type &&
    a.mode === b.mode &&
    a.contentHash === b.contentHash &&
    (a.symlinkTarget ?? null) === (b.symlinkTarget ?? null)
  );
}

/**
 * Rename detection: only when content hash maps 1:1 delete→add.
 * Ambiguous copies (one hash → many adds or many deletes) stay as
 * independent add/delete so we never mis-label a copy as rename.
 */
function detectRenames(entries: PatchEntry[]): void {
  const deletes = entries.filter((e) => e.before.present && !e.after.present);
  const adds = entries.filter((e) => !e.before.present && e.after.present);

  const hashDeletes = new Map<string, PatchEntry[]>();
  for (const d of deletes) {
    if (!d.before.present) continue;
    const h = `${d.before.type}:${d.before.contentHash}`;
    const list = hashDeletes.get(h) ?? [];
    list.push(d);
    hashDeletes.set(h, list);
  }
  const hashAdds = new Map<string, PatchEntry[]>();
  for (const a of adds) {
    if (!a.after.present) continue;
    const h = `${a.after.type}:${a.after.contentHash}`;
    const list = hashAdds.get(h) ?? [];
    list.push(a);
    hashAdds.set(h, list);
  }

  const drop = new Set<PatchEntry>();
  for (const [h, dels] of hashDeletes) {
    const addsFor = hashAdds.get(h);
    if (!addsFor || dels.length !== 1 || addsFor.length !== 1) continue;
    const d = dels[0]!;
    const a = addsFor[0]!;
    if (!d.before.present || !a.after.present) continue;
    d.fromPath = d.path;
    d.path = a.path;
    d.after = a.after;
    drop.add(a);
  }
  for (let i = entries.length - 1; i >= 0; i--) {
    if (drop.has(entries[i]!)) entries.splice(i, 1);
  }
}

/** Filter bundle entries to selected paths (and rename sources). */
export function filterBundlePaths(
  bundle: PatchBundle,
  paths: string[],
): PatchBundle {
  if (!paths.length) return bundle;
  const want = new Set(paths.map((p) => p.replace(/^\.\//, "")));
  const entries = bundle.entries.filter(
    (e) => want.has(e.path) || (e.fromPath ? want.has(e.fromPath) : false),
  );
  return { ...bundle, entries };
}

export async function writePatchBundle(
  bundle: PatchBundle,
  dir: string,
): Promise<string> {
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `patch-round-${bundle.roundId}.json`);
  await writeFile(file, JSON.stringify(bundle, null, 2));
  return file;
}

export async function readPatchBundle(file: string): Promise<PatchBundle> {
  return JSON.parse(await readFile(file, "utf8")) as PatchBundle;
}

export function summarizeBundle(bundle: PatchBundle): string {
  const lines = [
    `PatchBundle schema=${bundle.schemaVersion}`,
    `baseline_id=${bundle.baselineId}`,
    `result_tree_id=${bundle.resultTreeId}`,
    `entries=${bundle.entries.length}`,
    "",
  ];
  for (const e of bundle.entries) {
    const op = !e.before.present
      ? "add"
      : !e.after.present
        ? "delete"
        : e.fromPath
          ? "rename"
          : "modify";
    lines.push(
      `- ${op} ${e.fromPath ? e.fromPath + " -> " : ""}${e.path}` +
        (e.after.present ? ` hash=${e.after.contentHash.slice(0, 12)}` : ""),
    );
  }
  return lines.join("\n");
}
