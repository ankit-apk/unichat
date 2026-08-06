import { describe, it, expect } from "vitest";
import path from "node:path";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { createIsolation, copyFileNoHardlink } from "./isolation.js";
import { rm } from "node:fs/promises";

describe("isolation", () => {
  it("copies files without hardlink mutation of live tree", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-live-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-work-"));
    writeFileSync(path.join(live, "hello.txt"), "original");
    mkdirSync(path.join(live, "src"));
    writeFileSync(path.join(live, "src", "a.ts"), "export const a = 1;\n");

    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });

    expect(iso.baseline.entries.has("hello.txt")).toBe(true);
    writeFileSync(path.join(iso.isolationPath, "hello.txt"), "mutated");
    expect(readFileSync(path.join(live, "hello.txt"), "utf8")).toBe("original");

    await rm(live, { recursive: true, force: true });
    await rm(work, { recursive: true, force: true });
  });

  it("copyFileNoHardlink produces independent files", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "uc-cp-"));
    const a = path.join(dir, "a.txt");
    const b = path.join(dir, "b.txt");
    writeFileSync(a, "x");
    await copyFileNoHardlink(a, b);
    writeFileSync(b, "y");
    expect(readFileSync(a, "utf8")).toBe("x");
  });
});
