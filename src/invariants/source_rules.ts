/**
 * Mechanical checks for safety rules that used to live only as prose.
 * Production sources are scanned; tests and docs are excluded.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

export interface SourceRuleHit {
  rule: string;
  file: string;
  line: number;
  text: string;
}

const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  "coverage",
  ".git",
  "third_party",
]);

function walk(dir: string, acc: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const abs = path.join(dir, name);
    const st = statSync(abs);
    if (st.isDirectory()) walk(abs, acc);
    else acc.push(abs);
  }
  return acc;
}

function scanFile(
  file: string,
  rule: string,
  re: RegExp,
  opts?: { skipTest?: boolean },
): SourceRuleHit[] {
  if (opts?.skipTest !== false && file.endsWith(".test.ts")) return [];
  const hits: SourceRuleHit[] = [];
  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  lines.forEach((text, i) => {
    const trimmed = text.trim();
    if (
      trimmed.startsWith("//") ||
      trimmed.startsWith("*") ||
      trimmed.startsWith("/*")
    ) {
      return;
    }
    if (re.test(text)) {
      hits.push({ rule, file, line: i + 1, text: trimmed });
    }
    re.lastIndex = 0;
  });
  return hits;
}

export function scanProductionSources(repoRoot: string): SourceRuleHit[] {
  const srcRoot = path.join(repoRoot, "src");
  const files = walk(srcRoot).filter((f) => /\.(ts|js|mjs)$/.test(f));
  const hits: SourceRuleHit[] = [];

  for (const file of files) {
    hits.push(
      ...scanFile(file, "no-npx-y", /\bnpx\s+(?:-y|--yes)\b/),
    );
    hits.push(
      ...scanFile(file, "loopback-bind", /listen\([^)]*['"]0\.0\.0\.0['"]/),
    );
    hits.push(
      ...scanFile(
        file,
        "no-hardlink-api",
        /\b(?:fs\.)?(?:linkSync|link)\s*\(/,
      ),
    );
  }

  const registry = path.join(srcRoot, "acp", "registry.ts");
  const registryText = readFileSync(registry, "utf8");
  if (!registryText.includes("--no-auto-update")) {
    hits.push({
      rule: "grok-no-auto-update",
      file: registry,
      line: 1,
      text: "Grok launch args must include --no-auto-update",
    });
  }
  if (
    registryText.includes("npx") &&
    /npx/.test(registryText) &&
    !registryText.includes("never production")
  ) {
    hits.push({
      rule: "pinned-codex-acp",
      file: registry,
      line: 1,
      text: "codex-acp launch must stay pinned to node_modules",
    });
  }

  const client = path.join(srcRoot, "acp", "client.ts");
  const clientText = readFileSync(client, "utf8");
  if (!/protocolVersion:\s*1/.test(clientText)) {
    hits.push({
      rule: "acp-v1",
      file: client,
      line: 1,
      text: "ACP initialize must send protocolVersion: 1",
    });
  }

  const server = path.join(srcRoot, "server.ts");
  const serverText = readFileSync(server, "utf8");
  if (!serverText.includes('app.listen(opts.port, "127.0.0.1"')) {
    hits.push({
      rule: "loopback-bind",
      file: server,
      line: 1,
      text: 'Server must bind with app.listen(opts.port, "127.0.0.1"',
    });
  }

  return hits;
}
