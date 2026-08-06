/**
 * Safe, user-initiated Git helpers for UniChat branch UX.
 * Never mutates silently — callers must surface actions to the user.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { existsSync } from "node:fs";
import path from "node:path";

const execFileAsync = promisify(execFile);

export interface GitStatus {
  isRepo: boolean;
  root?: string;
  branch?: string;
  detached?: boolean;
  dirty?: boolean;
  ahead?: number;
  behind?: number;
  upstream?: string | null;
  error?: string;
}

export interface GitBranchInfo {
  name: string;
  current: boolean;
  remote: boolean;
}

async function git(
  cwd: string,
  args: string[],
  opts?: { timeoutMs?: number },
): Promise<{ stdout: string; stderr: string; code: number }> {
  try {
    const { stdout, stderr } = await execFileAsync("git", args, {
      cwd,
      timeout: opts?.timeoutMs ?? 30_000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    });
    return { stdout: stdout ?? "", stderr: stderr ?? "", code: 0 };
  } catch (e: unknown) {
    const err = e as {
      stdout?: string;
      stderr?: string;
      code?: number;
      message?: string;
    };
    return {
      stdout: err.stdout ?? "",
      stderr: err.stderr ?? err.message ?? String(e),
      code: typeof err.code === "number" ? err.code : 1,
    };
  }
}

export async function getGitStatus(folder: string): Promise<GitStatus> {
  const root = path.resolve(folder);
  if (!existsSync(root)) {
    return { isRepo: false, error: "Folder does not exist" };
  }
  const check = await git(root, ["rev-parse", "--is-inside-work-tree"]);
  if (check.code !== 0 || !check.stdout.trim().includes("true")) {
    return { isRepo: false, error: "Not a git repository" };
  }
  const top = await git(root, ["rev-parse", "--show-toplevel"]);
  const gitRoot = top.stdout.trim() || root;

  const branchOut = await git(gitRoot, ["branch", "--show-current"]);
  let branch = branchOut.stdout.trim();
  let detached = false;
  if (!branch) {
    detached = true;
    const head = await git(gitRoot, ["rev-parse", "--short", "HEAD"]);
    branch = head.stdout.trim() || "HEAD";
  }

  const porcelain = await git(gitRoot, ["status", "--porcelain"]);
  const dirty = porcelain.stdout.trim().length > 0;

  let upstream: string | null = null;
  let ahead = 0;
  let behind = 0;
  const up = await git(gitRoot, [
    "rev-parse",
    "--abbrev-ref",
    "--symbolic-full-name",
    "@{u}",
  ]);
  if (up.code === 0 && up.stdout.trim()) {
    upstream = up.stdout.trim();
    const counts = await git(gitRoot, [
      "rev-list",
      "--left-right",
      "--count",
      `${upstream}...HEAD`,
    ]);
    if (counts.code === 0) {
      const parts = counts.stdout.trim().split(/\s+/);
      behind = Number(parts[0]) || 0;
      ahead = Number(parts[1]) || 0;
    }
  }

  return {
    isRepo: true,
    root: gitRoot,
    branch,
    detached,
    dirty,
    ahead,
    behind,
    upstream,
  };
}

export async function listBranches(folder: string): Promise<GitBranchInfo[]> {
  const st = await getGitStatus(folder);
  if (!st.isRepo || !st.root) return [];
  const out = await git(st.root, [
    "for-each-ref",
    "--format=%(refname:short)|%(HEAD)|%(refname)",
    "refs/heads",
    "refs/remotes",
  ]);
  if (out.code !== 0) return [];
  const seen = new Set<string>();
  const list: GitBranchInfo[] = [];
  for (const line of out.stdout.split("\n")) {
    if (!line.trim()) continue;
    const [name, head, ref] = line.split("|");
    if (!name) continue;
    if (name === "origin/HEAD" || name.endsWith("/HEAD")) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    list.push({
      name,
      current: head === "*",
      remote: Boolean(ref?.startsWith("refs/remotes/")),
    });
  }
  return list;
}

export async function createBranch(
  folder: string,
  name: string,
  opts?: { checkout?: boolean; startPoint?: string },
): Promise<{ ok: boolean; message: string; status?: GitStatus }> {
  const st = await getGitStatus(folder);
  if (!st.isRepo || !st.root) {
    return { ok: false, message: st.error || "Not a git repository" };
  }
  const branch = name.trim().replace(/^refs\/heads\//, "");
  if (!/^[A-Za-z0-9._/\-]+$/.test(branch) || branch.includes("..")) {
    return { ok: false, message: "Invalid branch name" };
  }
  const start = opts?.startPoint?.trim() || "HEAD";
  const args = opts?.checkout
    ? ["checkout", "-b", branch, start]
    : ["branch", branch, start];
  const r = await git(st.root, args);
  if (r.code !== 0) {
    return {
      ok: false,
      message: (r.stderr || r.stdout || "git branch failed").trim(),
    };
  }
  return {
    ok: true,
    message: opts?.checkout
      ? `Created and checked out ${branch}`
      : `Created branch ${branch}`,
    status: await getGitStatus(st.root),
  };
}

export async function checkoutBranch(
  folder: string,
  name: string,
  opts?: { force?: boolean },
): Promise<{ ok: boolean; message: string; status?: GitStatus }> {
  const st = await getGitStatus(folder);
  if (!st.isRepo || !st.root) {
    return { ok: false, message: st.error || "Not a git repository" };
  }
  if (st.dirty && !opts?.force) {
    return {
      ok: false,
      message:
        "Working tree has uncommitted changes. Commit/stash first, or pass force (destructive).",
    };
  }
  const branch = name.trim();
  const args = opts?.force
    ? ["checkout", "-f", branch]
    : ["checkout", branch];
  const r = await git(st.root, args);
  if (r.code !== 0) {
    return {
      ok: false,
      message: (r.stderr || r.stdout || "checkout failed").trim(),
    };
  }
  return {
    ok: true,
    message: `Checked out ${branch}`,
    status: await getGitStatus(st.root),
  };
}

/**
 * Sync current branch from another branch (merge or rebase).
 * Does not fetch remotes by default (local only).
 */
export async function syncFromBranch(
  folder: string,
  fromBranch: string,
  strategy: "merge" | "rebase" = "merge",
): Promise<{ ok: boolean; message: string; status?: GitStatus }> {
  const st = await getGitStatus(folder);
  if (!st.isRepo || !st.root) {
    return { ok: false, message: st.error || "Not a git repository" };
  }
  if (st.dirty) {
    return {
      ok: false,
      message: "Working tree dirty — commit or stash before sync",
    };
  }
  const from = fromBranch.trim();
  if (!from) return { ok: false, message: "fromBranch required" };

  const r =
    strategy === "rebase"
      ? await git(st.root, ["rebase", from])
      : await git(st.root, ["merge", "--no-edit", from]);
  if (r.code !== 0) {
    return {
      ok: false,
      message: (r.stderr || r.stdout || `${strategy} failed`).trim(),
      status: await getGitStatus(st.root),
    };
  }
  return {
    ok: true,
    message:
      strategy === "rebase"
        ? `Rebased onto ${from}`
        : `Merged ${from} into ${st.branch}`,
    status: await getGitStatus(st.root),
  };
}
