import { describe, it, expect } from "vitest";
import { shouldIncludePath, loadPolicy, POLICY_VERSION } from "./policy.js";
import path from "node:path";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";

describe("inclusion policy", () => {
  it("excludes secrets and node_modules", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "uc-pol-"));
    writeFileSync(path.join(dir, ".gitignore"), "dist/\n*.log\n");
    const policy = loadPolicy(dir);
    expect(policy.version).toBe(POLICY_VERSION);
    expect(shouldIncludePath("src/main.ts", policy)).toBe(true);
    expect(shouldIncludePath(".env", policy)).toBe(false);
    expect(shouldIncludePath("node_modules/x/index.js", policy)).toBe(false);
    expect(shouldIncludePath("dist/out.js", policy)).toBe(false);
    expect(shouldIncludePath("foo.log", policy)).toBe(false);
  });
});
