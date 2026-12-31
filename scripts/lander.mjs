#!/usr/bin/env node
/**
 * Merge-queue Lander. Batches at most 3 green PRs, runs CI, bisects a failing
 * batch, returns the broken change, and lands the rest.
 *
 * Default is dry-run. Set LANDER_APPLY=1 to push main. The Lander is meant to
 * be the only writer to main once branch protection is configured.
 */
import { spawnSync } from "node:child_process";

const MAX_BATCH = 3;
const apply = process.env.LANDER_APPLY === "1";
const base = process.env.LANDER_BASE || "main";

function sh(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    encoding: "utf8",
    stdio: opts.stdio ?? "pipe",
    env: process.env,
  });
  if (r.status !== 0 && !opts.allowFail) {
    throw new Error(
      `${cmd} ${args.join(" ")} failed (${r.status}): ${r.stderr || r.stdout}`,
    );
  }
  return r;
}

function git(args, opts) {
  return sh("git", args, opts);
}

function runCi() {
  const lint = sh("npm", ["run", "lint"], { allowFail: true, stdio: "inherit" });
  if (lint.status !== 0) return false;
  const typecheck = sh("npm", ["run", "typecheck"], {
    allowFail: true,
    stdio: "inherit",
  });
  if (typecheck.status !== 0) return false;
  const test = sh("npm", ["test"], { allowFail: true, stdio: "inherit" });
  if (test.status !== 0) return false;
  const invariants = sh("npm", ["run", "test:invariants"], {
    allowFail: true,
    stdio: "inherit",
  });
  return invariants.status === 0;
}

function parsePrList() {
  const raw = process.env.LANDER_PRS;
  if (raw) {
    return raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((n) => ({ number: Number(n), headRefName: `pr-${n}` }));
  }
  const gh = sh(
    "gh",
    [
      "pr",
      "list",
      "--state",
      "open",
      "--json",
      "number,headRefName,statusCheckRollup,mergeable",
      "--limit",
      "20",
    ],
    { allowFail: true },
  );
  if (gh.status !== 0) {
    console.error("gh pr list failed; set LANDER_PRS=1,2,3 for a dry local batch");
    return [];
  }
  const prs = JSON.parse(gh.stdout || "[]");
  return prs.filter((pr) => {
    const checks = pr.statusCheckRollup || [];
    if (!checks.length) return false;
    return checks.every(
      (c) => c.conclusion === "SUCCESS" || c.state === "SUCCESS",
    );
  });
}

function checkoutPr(pr) {
  git(["fetch", "origin", `pull/${pr.number}/head:lander-pr-${pr.number}`]);
  git(["merge", "--no-ff", "--no-edit", `lander-pr-${pr.number}`]);
}

function bisect(batch) {
  if (batch.length === 1) return { broken: batch, landed: [] };
  const mid = Math.ceil(batch.length / 2);
  const left = batch.slice(0, mid);
  git(["checkout", "-B", "lander-bisect", `origin/${base}`]);
  for (const pr of left) checkoutPr(pr);
  if (!runCi()) return bisect(left);
  const right = batch.slice(mid);
  git(["checkout", "-B", "lander-bisect", `origin/${base}`]);
  for (const pr of right) checkoutPr(pr);
  if (!runCi()) return bisect(right);
  return { broken: [], landed: batch };
}

function main() {
  git(["fetch", "origin", base]);
  const eligible = parsePrList().slice(0, MAX_BATCH);
  console.log(
    JSON.stringify(
      { dryRun: !apply, base, batch: eligible.map((p) => p.number) },
      null,
      2,
    ),
  );
  if (!eligible.length) {
    console.log("No eligible PRs");
    return;
  }

  git(["checkout", "-B", "lander-batch", `origin/${base}`]);
  for (const pr of eligible) {
    try {
      checkoutPr(pr);
    } catch (e) {
      console.error(`Could not merge PR ${pr.number}: ${e.message}`);
      process.exitCode = 1;
      return;
    }
  }

  if (runCi()) {
    console.log("Batch green");
    if (apply) {
      git(["push", "origin", `HEAD:${base}`]);
    } else {
      console.log("Dry-run: not pushing main (set LANDER_APPLY=1 to land)");
    }
    return;
  }

  console.log("Batch failed; bisecting");
  const { broken, landed } = bisect(eligible);
  console.log(
    JSON.stringify(
      {
        broken: broken.map((p) => p.number),
        landed: landed.map((p) => p.number),
      },
      null,
      2,
    ),
  );
  if (apply && landed.length) {
    git(["checkout", "-B", "lander-land", `origin/${base}`]);
    for (const pr of landed) checkoutPr(pr);
    if (!runCi()) {
      throw new Error("Landed subset failed CI after bisect");
    }
    git(["push", "origin", `HEAD:${base}`]);
  }
  process.exitCode = broken.length ? 1 : 0;
}

main();
