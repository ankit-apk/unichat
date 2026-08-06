import { describe, it, expect } from "vitest";
import path from "node:path";
import { mkdtempSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import {
  assertInsideRoot,
  PathEscapeError,
  findCaseCollisions,
  isSubpath,
} from "./paths.js";

describe("paths", () => {
  it("detects subpath correctly", () => {
    expect(isSubpath("/a/b/c", "/a/b")).toBe(true);
    expect(isSubpath("/a/b", "/a/b")).toBe(true);
    expect(isSubpath("/a/other", "/a/b")).toBe(false);
  });

  it("rejects path outside root", () => {
    const root = mkdtempSync(path.join(tmpdir(), "uc-path-"));
    expect(() => assertInsideRoot("/etc/passwd", root)).toThrow(PathEscapeError);
  });

  it("finds case collisions", () => {
    const groups = findCaseCollisions(["Foo.ts", "foo.ts", "bar.ts"]);
    expect(groups.length).toBe(1);
    expect(groups[0]!.sort()).toEqual(["Foo.ts", "foo.ts"].sort());
  });
});
