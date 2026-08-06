import { describe, expect, it } from "vitest";
import path from "node:path";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import {
  getGitStatus,
  createBranch,
  checkoutBranch,
  listBranches,
} from "./git.js";

function initRepo(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "uc-git-"));
  execFileSync("git", ["init", "-b", "main"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "test@example.com"], {
    cwd: dir,
  });
  execFileSync("git", ["config", "user.name", "Test"], { cwd: dir });
  writeFileSync(path.join(dir, "README.md"), "hi\n");
  execFileSync("git", ["add", "."], { cwd: dir });
  execFileSync("git", ["commit", "-m", "init"], { cwd: dir });
  return dir;
}

describe("git helpers", () => {
  it("reports non-repo", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "uc-nongit-"));
    mkdirSync(dir, { recursive: true });
    const st = await getGitStatus(dir);
    expect(st.isRepo).toBe(false);
  });

  it("status create and checkout branch", async () => {
    const dir = initRepo();
    const st = await getGitStatus(dir);
    expect(st.isRepo).toBe(true);
    expect(st.branch).toBe("main");
    expect(st.dirty).toBe(false);

    const created = await createBranch(dir, "feature/x", { checkout: true });
    expect(created.ok).toBe(true);
    expect(created.status?.branch).toBe("feature/x");

    const branches = await listBranches(dir);
    expect(branches.some((b) => b.name === "feature/x" && b.current)).toBe(
      true,
    );

    const back = await checkoutBranch(dir, "main");
    expect(back.ok).toBe(true);
    expect(back.status?.branch).toBe("main");
  });
});
