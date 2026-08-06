import { describe, it, expect, beforeEach, afterEach } from "vitest";
import path from "node:path";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { mountDependencies } from "./deps.js";

describe("mountDependencies", () => {
  let dest: string;
  let iso: string;
  beforeEach(() => {
    dest = mkdtempSync(path.join(tmpdir(), "uc-dep-d-"));
    iso = mkdtempSync(path.join(tmpdir(), "uc-dep-i-"));
    mkdirSync(path.join(dest, "node_modules", "pkg"), { recursive: true });
    writeFileSync(path.join(dest, "node_modules", "pkg", "index.js"), "1");
  });
  afterEach(() => {
    rmSync(dest, { recursive: true, force: true });
    rmSync(iso, { recursive: true, force: true });
  });

  it("symlinks node_modules into isolation", async () => {
    const r = await mountDependencies({
      destinationRoot: dest,
      isolationPath: iso,
    });
    expect(r.mounted).toContain("node_modules");
    const st = lstatSync(path.join(iso, "node_modules"));
    expect(st.isSymbolicLink()).toBe(true);
  });
});
