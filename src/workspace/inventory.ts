/**
 * Policy-filtered tree inventory and stable tree-id hashing.
 * Walks isolation/destination trees; optional content-addressed blob capture.
 */
import path from "node:path";
import {
  readdir,
  lstat,
  readlink,
  realpath,
} from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import type { FileState, Inventory } from "../types.js";
import { sha256Buffer, stableJsonHash } from "../util/hash.js";
import { toPosixRel } from "../util/paths.js";
import {
  type InclusionPolicy,
  shouldIncludePath,
  POLICY_VERSION,
} from "./policy.js";
import type { BlobStore } from "./blobs.js";

export async function scanInventory(
  root: string,
  policy: InclusionPolicy,
  blobStore?: BlobStore,
  opts: { storeBlobs?: boolean } = {},
): Promise<Inventory> {
  const entries = new Map<string, FileState>();
  await walk(root, root, policy, entries, blobStore, opts.storeBlobs ?? false);

  let gitHead: string | null = null;
  try {
    gitHead = execFileSync("git", ["-C", root, "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    gitHead = null;
  }

  const baselineId = computeTreeId(entries, policy.version, gitHead);
  return {
    baselineId,
    rootLabel: root,
    policyVersion: policy.version,
    gitHead,
    entries,
  };
}

export function computeTreeId(
  entries: Map<string, FileState>,
  policyVersion: string = POLICY_VERSION,
  gitHead?: string | null,
): string {
  const list = [...entries.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([p, s]) => ({
      path: p,
      type: s.type,
      mode: s.mode,
      contentHash: s.contentHash,
      symlinkTarget: s.symlinkTarget ?? null,
    }));
  return stableJsonHash({
    policyVersion,
    gitHead: gitHead ?? null,
    files: list,
  });
}

async function walk(
  absDir: string,
  root: string,
  policy: InclusionPolicy,
  out: Map<string, FileState>,
  blobStore: BlobStore | undefined,
  storeBlobs: boolean,
): Promise<void> {
  let names: string[];
  try {
    names = await readdir(absDir);
  } catch {
    return;
  }
  for (const name of names) {
    const abs = path.join(absDir, name);
    const rel = toPosixRel(path.relative(root, abs));
    if (!shouldIncludePath(rel, policy)) continue;

    let st;
    try {
      st = await lstat(abs);
    } catch {
      continue;
    }

    if (st.isDirectory()) {
      await walk(abs, root, policy, out, blobStore, storeBlobs);
      continue;
    }

    if (st.isSymbolicLink()) {
      const target = await readlink(abs);
      const contentHash = sha256Buffer(`symlink:${target}`);
      out.set(rel, {
        present: true,
        type: "symlink",
        mode: st.mode & 0o777,
        contentHash,
        symlinkTarget: target,
        size: 0,
        blobRef: undefined,
      });
      continue;
    }

    if (st.isFile()) {
      let contentHash: string;
      let blobRef: string | undefined;
      if (blobStore && storeBlobs) {
        contentHash = await blobStore.putFile(abs);
        blobRef = contentHash;
      } else {
        const { sha256File } = await import("../util/hash.js");
        contentHash = await sha256File(abs);
        blobRef = contentHash;
        if (blobStore) {
          // ensure stored if store has it later
        }
      }
      out.set(rel, {
        present: true,
        type: "file",
        mode: st.mode & 0o777,
        contentHash,
        blobRef,
        size: st.size,
      });
    }
  }
}

export async function readGitHead(root: string): Promise<string | null> {
  try {
    return execFileSync("git", ["-C", root, "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

export function isGitRepo(root: string): boolean {
  return existsSync(path.join(root, ".git"));
}

export async function realProjectRoot(p: string): Promise<string> {
  try {
    return await realpath(p);
  } catch {
    return path.resolve(p);
  }
}
