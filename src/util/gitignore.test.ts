import { describe, it, expect } from "vitest";
import { isIgnoredByGitignore, parseGitignore } from "./gitignore.js";

describe("gitignore semantics", () => {
  it("parses comments and blanks", () => {
    const p = parseGitignore("# c\n\ndist/\n*.log\n");
    expect(p).toEqual(["dist/", "*.log"]);
  });

  it("last-match wins with negation", () => {
    const patterns = parseGitignore("*.log\n!keep.log\n");
    expect(isIgnoredByGitignore("a.log", patterns)).toBe(true);
    expect(isIgnoredByGitignore("keep.log", patterns)).toBe(false);
  });

  it("directory patterns", () => {
    const patterns = parseGitignore("build/\n");
    expect(isIgnoredByGitignore("build/out.js", patterns)).toBe(true);
    expect(isIgnoredByGitignore("src/build.js", patterns)).toBe(false);
  });

  it("basename globs", () => {
    const patterns = parseGitignore("*.tmp\n");
    expect(isIgnoredByGitignore("foo/bar.tmp", patterns)).toBe(true);
  });
});
