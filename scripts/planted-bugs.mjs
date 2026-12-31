#!/usr/bin/env node
/**
 * Plant deliberate bugs in a scratch copy, run UniChat checks, restore.
 * Never leaves mutations in the working tree.
 */
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const bugs = [
  {
    id: "prose-aligned-review",
    file: "src/orchestrator/gates.ts",
    apply(text) {
      return text.replace(
        'status: "malformed",\n      summary: "Could not parse structured review JSON"',
        'status: "aligned",\n      summary: "Could not parse structured review JSON"',
      );
    },
    checks: ["test"],
  },
  {
    id: "npx-y-launch",
    file: "src/acp/registry.ts",
    apply(text) {
      return text.replace(
        'command: process.env.UNICHAT_GROK_PATH || "grok"',
        'command: "npx -y grok"',
      );
    },
    checks: ["invariants"],
  },
  {
    id: "bind-all-interfaces",
    file: "src/server.ts",
    apply(text) {
      return text.replace(
        'app.listen(opts.port, "127.0.0.1"',
        'app.listen(opts.port, "0.0.0.0"',
      );
    },
    checks: ["invariants"],
  },
  {
    id: "auto-apply-default",
    file: "src/settings/store.ts",
    apply(text) {
      return text.replace("autoApplyDefault: false", "autoApplyDefault: true");
    },
    checks: ["invariants"],
  },
  {
    id: "copy-live-git",
    file: "src/workspace/isolation.ts",
    apply(text) {
      return text
        .replace(
          'if (name === ".git") continue; // never copy live .git',
          "if (false && name === \".git\") continue; // planted: copy live .git",
        )
        .replace(
          'if (name === ".git") return false;',
          "if (name === \".git\") return true; // planted: enter live .git",
        );
    },
    checks: ["invariants"],
  },
  {
    id: "hardlink-copy",
    file: "src/workspace/isolation.ts",
    apply(text) {
      return text.replace(
        `export async function copyFileNoHardlink(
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
}`,
        `export async function copyFileNoHardlink(
  src: string,
  dst: string,
): Promise<void> {
  await mkdir(path.dirname(dst), { recursive: true });
  await (await import("node:fs/promises")).link(src, dst);
}`,
      );
    },
    checks: ["invariants"],
  },
  {
    id: "drop-patch-before",
    file: "src/patch/bundle.ts",
    apply(text) {
      return text.replace(
        "entries.push({ path: p, before, after });",
        "entries.push({ path: p, before: after, after });",
      );
    },
    checks: ["test"],
  },
  {
    id: "debugger-lint",
    file: "src/orchestrator/factory_split.ts",
    apply(text) {
      return `debugger;\n${text}`;
    },
    checks: ["lint"],
  },
  {
    id: "type-error",
    file: "src/orchestrator/factory_split.ts",
    apply(text) {
      return `${text}\nconst planted: number = "nope";\n`;
    },
    checks: ["typecheck"],
  },
  {
    id: "factory-third-round",
    file: "src/orchestrator/factory_split.ts",
    apply(text) {
      return text.replace(
        "export const FACTORY_MAX_REVIEW_ROUNDS = 2;",
        "export const FACTORY_MAX_REVIEW_ROUNDS = 3;",
      );
    },
    checks: ["test"],
  },
];

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, CI: "1" },
  });
  return {
    status: r.status ?? 1,
    out: `${r.stdout || ""}${r.stderr || ""}`.slice(-4000),
  };
}

function check(name, cwd) {
  if (name === "test") return run("npx", ["vitest", "run", "--reporter=dot"], cwd);
  if (name === "invariants")
    return run("npx", ["vitest", "run", "src/invariants/source_rules.test.ts"], cwd);
  if (name === "typecheck") return run("npx", ["tsc", "--noEmit"], cwd);
  if (name === "lint") return run("npx", ["oxlint", "-c", ".oxlintrc.json", "src"], cwd);
  throw new Error(`unknown check ${name}`);
}

const scratch = mkdtempSync(path.join(tmpdir(), "unichat-planted-"));
cpSync(repoRoot, scratch, {
  recursive: true,
  filter(src) {
    const rel = path.relative(repoRoot, src);
    if (!rel) return true;
    const top = rel.split(path.sep)[0];
    return ![
      "node_modules",
      "dist",
      ".git",
      "coverage",
      ".stryker-tmp",
      "reports",
      ".unichat-playwright",
    ].includes(top);
  },
});
cpSync(path.join(repoRoot, "node_modules"), path.join(scratch, "node_modules"), {
  recursive: true,
});

const results = [];
for (const bug of bugs) {
  const target = path.join(scratch, bug.file);
  const original = readFileSync(path.join(repoRoot, bug.file), "utf8");
  const mutated = bug.apply(original);
  if (mutated === original) {
    results.push({
      id: bug.id,
      planted: false,
      caughtBy: [],
      missedBy: bug.checks,
      detail: "pattern did not match; bug was not planted",
    });
    continue;
  }
  writeFileSync(target, mutated);
  const caughtBy = [];
  const missedBy = [];
  for (const c of bug.checks) {
    const r = check(c, scratch);
    if (r.status !== 0) caughtBy.push(c);
    else missedBy.push(c);
  }
  writeFileSync(target, original);
  results.push({
    id: bug.id,
    planted: true,
    caughtBy,
    missedBy,
    file: bug.file,
  });
}

rmSync(scratch, { recursive: true, force: true });

const report = {
  generatedAt: new Date().toISOString(),
  results,
  caught: results.filter((r) => r.caughtBy.length > 0).length,
  missed: results.filter((r) => r.planted && r.caughtBy.length === 0).length,
};
console.log(JSON.stringify(report, null, 2));
if (results.some((r) => !r.planted || r.caughtBy.length === 0)) {
  process.exitCode = 1;
}

