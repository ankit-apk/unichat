/**
 * Inclusion policy for baseline/isolation scans (gitignore + secret/ignore globs).
 * Policy version is embedded in inventories for replay safety.
 */
import path from "node:path";
import { existsSync, readFileSync } from "node:fs";
import { isIgnoredByGitignore, parseGitignore } from "../util/gitignore.js";

export const POLICY_VERSION = "1.1.0";

const DEFAULT_SECRET_GLOBS = [
  ".env",
  ".env.*",
  "*.pem",
  "*.key",
  "*id_rsa*",
  "*id_ed25519*",
  "*.p12",
  "*.pfx",
  "credentials.json",
  "service-account*.json",
];

const DEFAULT_IGNORE_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".next",
  ".nuxt",
  ".cache",
  "__pycache__",
  ".venv",
  "venv",
  ".unichat",
  ".tox",
  "target",
]);

export interface InclusionPolicy {
  version: string;
  includeIgnored: boolean;
  secretGlobs: string[];
  extraIgnoreGlobs: string[];
  /** gitignore patterns loaded from project */
  gitignorePatterns: string[];
}

export function loadPolicy(
  projectRoot: string,
  opts: { includeIgnored?: boolean } = {},
): InclusionPolicy {
  let gitignorePatterns: string[] = [];
  const gi = path.join(projectRoot, ".gitignore");
  if (existsSync(gi)) {
    gitignorePatterns = parseGitignore(readFileSync(gi, "utf8"));
  }
  // Nested .gitignore (one level of common subdirs) — keep light
  // Full recursive discovery is expensive; root file covers most monorepos.
  return {
    version: POLICY_VERSION,
    includeIgnored: opts.includeIgnored ?? false,
    secretGlobs: [...DEFAULT_SECRET_GLOBS],
    extraIgnoreGlobs: [],
    gitignorePatterns,
  };
}

export function shouldIncludePath(
  relPosix: string,
  policy: InclusionPolicy,
): boolean {
  const parts = relPosix.split("/");
  const base = parts[parts.length - 1] ?? relPosix;

  // Always exclude .git content
  if (parts[0] === ".git" || parts.includes(".git")) return false;

  // Default ignore dirs
  for (const p of parts) {
    if (DEFAULT_IGNORE_DIRS.has(p)) return false;
  }

  if (matchesAnyGlob(relPosix, base, policy.secretGlobs)) return false;

  if (!policy.includeIgnored) {
    if (isIgnoredByGitignore(relPosix, policy.gitignorePatterns)) return false;
    if (matchesAnyGlob(relPosix, base, policy.extraIgnoreGlobs)) return false;
  }

  return true;
}

function matchesAnyGlob(
  rel: string,
  base: string,
  globs: string[],
): boolean {
  return globs.some((g) => matchSimpleGlob(g, rel) || matchSimpleGlob(g, base));
}

function matchSimpleGlob(pattern: string, value: string): boolean {
  let p = pattern;
  if (p.startsWith("/")) p = p.slice(1);
  if (p.endsWith("/")) {
    const dir = p.slice(0, -1);
    return value === dir || value.startsWith(dir + "/");
  }
  let s = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i]!;
    if (c === "*") {
      if (p[i + 1] === "*") {
        s += ".*";
        i++;
      } else s += "[^/]*";
    } else if (c === "?") s += "[^/]";
    else if ("+.^${}()|[]\\".includes(c)) s += "\\" + c;
    else s += c;
  }
  return new RegExp(`^${s}$`).test(value);
}
