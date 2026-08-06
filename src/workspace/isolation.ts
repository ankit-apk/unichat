/**
 * Per-run workspace isolation (CoW/reflink or full copy; never hardlink project files).
 * from_head: git archive only — fails closed if archive fails (no worktree sharing live .git).
 * include_local: policy-filtered tree copy without live .git.
 */
import path from "node:path";
import {
  mkdir,
  cp,
  rm,
  symlink,
  chmod,
  writeFile,
  readFile,
  lstat,
  copyFile,
} from "node:fs/promises";
import { existsSync, mkdtempSync } from "node:fs";
import { execFileSync, execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import type { BaselineMode, Inventory } from "../types.js";
import {
  loadPolicy,
  shouldIncludePath,
  type InclusionPolicy,
} from "./policy.js";
import { scanInventory, isGitRepo, readGitHead } from "./inventory.js";
import { BlobStore } from "./blobs.js";
import { toPosixRel } from "../util/paths.js";

const execFileAsync = promisify(execFile);

export interface IsolationResult {
  isolationPath: string;
  baseline: Inventory;
  policy: InclusionPolicy;
  mode: BaselineMode;
  destinationRoot: string;
  blobStore: BlobStore;
  metaPath: string;
}

export interface IsolateOptions {
  destinationRoot: string;
  mode: BaselineMode;
  workDir: string; // UniChat data dir for this run
  includeIgnored?: boolean;
}

/**
 * Materialize isolation.
 * - Never hardlink project files (CoW/reflink when available, else full copy).
 * - Never copy live .git; from_head uses git archive (fails closed — no worktree fallback);
 *   include_local uses full tree copy sans .git.
 */
export async function createIsolation(
  opts: IsolateOptions,
): Promise<IsolationResult> {
  const destinationRoot = path.resolve(opts.destinationRoot);
  const runIso = path.join(opts.workDir, "isolation");
  const blobs = new BlobStore(path.join(opts.workDir, "blobs"));
  await blobs.init();
  await mkdir(runIso, { recursive: true });

  const policy = loadPolicy(destinationRoot, {
    includeIgnored: opts.includeIgnored,
  });

  if (opts.mode === "from_head" && isGitRepo(destinationRoot)) {
    // git archive only (no worktree / shared gitdir into live repo).
    await materializeFromHead(destinationRoot, runIso);
  } else {
    await materializeIncludeLocal(destinationRoot, runIso, policy);
  }

  // Mount heavy dependency trees (node_modules, etc.) for realistic tests
  try {
    const { mountDependencies } = await import("./deps.js");
    await mountDependencies({
      destinationRoot,
      isolationPath: runIso,
    });
  } catch {
    /* non-fatal */
  }

  // Capture baseline FROM isolation (what agents will see)
  // Do not store dep-mount symlink targets as project blobs when outside iso.
  const baseline = await scanInventory(runIso, policy, blobs, {
    storeBlobs: true,
  });

  // Re-store all file blobs from isolation
  for (const [rel, st] of baseline.entries) {
    if (st.type === "file") {
      const abs = path.join(runIso, rel);
      await blobs.putFile(abs);
    }
  }

  const meta = {
    mode: opts.mode,
    destinationRoot,
    isolationPath: runIso,
    baselineId: baseline.baselineId,
    policyVersion: policy.version,
    gitHead: baseline.gitHead,
    createdAt: new Date().toISOString(),
  };
  const metaPath = path.join(opts.workDir, "isolation-meta.json");
  await writeFile(metaPath, JSON.stringify(meta, null, 2));

  return {
    isolationPath: runIso,
    baseline,
    policy,
    mode: opts.mode,
    destinationRoot,
    blobStore: blobs,
    metaPath,
  };
}

async function materializeFromHead(
  destRoot: string,
  isolationPath: string,
): Promise<void> {
  const head = await readGitHead(destRoot);
  if (!head) throw new Error("from_head requires a git repository with HEAD");

  await mkdir(isolationPath, { recursive: true });

  // git archive only: no shared worktree, no .git in isolation, no ref coupling.
  const { spawn } = await import("node:child_process");
  const archiveOk = await new Promise<boolean>((resolve) => {
    const git = spawn("git", ["-C", destRoot, "archive", head], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const tar = spawn("tar", ["-x", "-C", isolationPath], {
      stdio: ["pipe", "ignore", "pipe"],
    });
    git.stdout.pipe(tar.stdin);
    let err = "";
    git.stderr?.on("data", (c: Buffer) => {
      err += c.toString();
    });
    tar.on("close", (code) => resolve(code === 0));
    git.on("error", () => resolve(false));
    tar.on("error", () => resolve(false));
    git.on("close", (code) => {
      if (code !== 0) {
        try {
          tar.stdin.end();
        } catch {
          /* */
        }
        resolve(false);
      }
    });
    void err;
  });
  if (archiveOk) return;

  // Refuse git worktree fallback: it leaves a gitdir: pointer into the live
  // object DB, so agent git mutations can affect the user's real repository.
  // Prefer include_local or fix archive prerequisites (git + tar).
  if (existsSync(isolationPath)) {
    await rm(isolationPath, { recursive: true, force: true });
  }
  throw new Error(
    `from_head materialize failed: git archive pipe failed for ${head}. ` +
      `Refusing disposable worktree fallback (would share live .git). ` +
      `Use baselineMode=include_local or ensure git archive works.`,
  );
}

async function materializeIncludeLocal(
  destRoot: string,
  isolationPath: string,
  policy: InclusionPolicy,
): Promise<void> {
  await mkdir(isolationPath, { recursive: true });
  // Full recursive copy with filter — NEVER hardlink (dereference/copy)
  await copyTreeFiltered(destRoot, isolationPath, destRoot, policy);
}

async function copyTreeFiltered(
  srcDir: string,
  dstDir: string,
  root: string,
  policy: InclusionPolicy,
): Promise<void> {
  const { readdir } = await import("node:fs/promises");
  let names: string[];
  try {
    names = await readdir(srcDir);
  } catch {
    return;
  }

  await mkdir(dstDir, { recursive: true });

  for (const name of names) {
    if (name === ".git") continue; // never copy live .git
    const src = path.join(srcDir, name);
    const dst = path.join(dstDir, name);
    const rel = toPosixRel(path.relative(root, src));

    let st;
    try {
      st = await lstat(src);
    } catch {
      continue;
    }

    if (st.isDirectory()) {
      // Check if directory itself should be skipped
      if (!shouldEnterDir(name)) continue;
      await copyTreeFiltered(src, dst, root, policy);
      continue;
    }

    if (!shouldIncludePathCheck(rel, policy)) continue;

    if (st.isSymbolicLink()) {
      // Only preserve in-tree relative symlinks. Absolute/external links escape isolation.
      try {
        const { realpathSync } = await import("node:fs");
        const real = realpathSync(src);
        if (!isPathInside(real, root)) continue;
        const { readlink } = await import("node:fs/promises");
        const target = await readlink(src);
        if (path.isAbsolute(target)) {
          // Convert to relative path within isolation (same layout as source tree)
          const fromDir = path.dirname(src);
          const relFromSrc = path.relative(fromDir, real);
          await symlink(relFromSrc || ".", dst);
        } else {
          await symlink(target, dst);
        }
      } catch {
        /* broken / external — skip */
      }
      continue;
    }

    if (st.isFile()) {
      await copyFileNoHardlink(src, dst);
      await chmod(dst, st.mode & 0o777);
    }
  }
}

function shouldEnterDir(name: string): boolean {
  if (name === ".git") return false;
  if (
    ["node_modules", "dist", "build", ".unichat", "coverage", ".next", "target", "venv", ".venv"].includes(
      name,
    )
  ) {
    return false;
  }
  return true;
}

function isPathInside(child: string, parent: string): boolean {
  const c = path.resolve(child);
  const p = path.resolve(parent);
  if (c === p) return true;
  const rel = path.relative(p, c);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function shouldIncludePathCheck(rel: string, policy: InclusionPolicy): boolean {
  return shouldIncludePath(rel, policy);
}

/**
 * Copy file using CoW when available; never hardlink.
 * macOS: clonefile via cp -c; Linux: cp --reflink=auto; else full copy.
 */
export async function copyFileNoHardlink(
  src: string,
  dst: string,
): Promise<void> {
  await mkdir(path.dirname(dst), { recursive: true });
  if (process.platform === "darwin") {
    try {
      await execFileAsync("cp", ["-c", src, dst]);
      return;
    } catch {
      /* fall through */
    }
  } else if (process.platform === "linux") {
    try {
      await execFileAsync("cp", ["--reflink=auto", src, dst]);
      return;
    } catch {
      /* fall through */
    }
  }
  // Real byte copy (not hardlink)
  await copyFile(src, dst);
}

export async function removeIsolation(isolationPath: string): Promise<void> {
  // If git worktree, remove via git
  try {
    const gitFile = path.join(isolationPath, ".git");
    if (existsSync(gitFile)) {
      const content = await readFile(gitFile, "utf8").catch(() => "");
      if (content.startsWith("gitdir:")) {
        // find main repo
        const gitdir = content.replace("gitdir:", "").trim();
        const main = path.resolve(gitdir, "..", "..");
        try {
          execFileSync(
            "git",
            ["-C", main, "worktree", "remove", "--force", isolationPath],
            { stdio: "ignore" },
          );
          return;
        } catch {
          /* fall through */
        }
      }
    }
  } catch {
    /* ignore */
  }
  await rm(isolationPath, { recursive: true, force: true });
}

export function makeRunWorkDir(dataRoot: string, runId: string): string {
  const dir = path.join(dataRoot, "runs", runId);
  if (!existsSync(dir)) {
    mkdtempSync(path.join(tmpdir(), "unichat-")); // touch tmp availability
  }
  return dir;
}
