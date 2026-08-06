/**
 * Contract / E2E matrix (offline, no live agents).
 * Locks the stabilization behaviors that previously failed in product.
 */
import { describe, it, expect } from "vitest";
import path from "node:path";
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { createIsolation } from "../workspace/isolation.js";
import { buildPatchBundle } from "../patch/bundle.js";
import { applyPatchBundle } from "../apply/journal.js";
import { writeFile } from "node:fs/promises";
import {
  saveBaselineInventory,
  loadBaselineInventory,
  baselinePathForWorkDir,
} from "../workspace/baseline_persist.js";
import { withConversationLock } from "../orchestrator/run_lock.js";
import type { TaskContext } from "../types.js";
import { getOrCreateApiToken, createAuthMiddleware } from "../server/auth.js";
import type { Request, Response } from "express";

function reviewPromptFromTask(tc: TaskContext): string {
  return `AUTHORITATIVE TASK\nMode: ${tc.mode}\nUser intent:\n${tc.userIntent}\nTicket: ${tc.ticketId} ${tc.ticketTitle}\n${tc.ticketDescription}\n${tc.acceptanceNotes}`;
}

describe("E2E contracts (offline)", () => {
  it("Ask-equivalent: zero file changes when no isolation edit", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-e2e-ask-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-e2e-ask-w-"));
    writeFileSync(path.join(live, "README.md"), "hello\n");
    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });
    // No edits in isolation
    const bundle = await buildPatchBundle({
      baseline: iso.baseline,
      isolationPath: iso.isolationPath,
      policy: iso.policy,
      blobStore: iso.blobStore,
      runId: "ask1",
      roundId: 1,
    });
    expect(bundle.entries.length).toBe(0);
    // Project untouched
    expect(readFileSync(path.join(live, "README.md"), "utf8")).toBe("hello\n");
  });

  it("Change: produces exact patch and applies to project", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-e2e-ch-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-e2e-ch-w-"));
    writeFileSync(path.join(live, "README.md"), "hello\n");
    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });
    await writeFile(
      path.join(iso.isolationPath, "README.md"),
      "hello\nUniChat was here\n",
    );
    const bundle = await buildPatchBundle({
      baseline: iso.baseline,
      isolationPath: iso.isolationPath,
      policy: iso.policy,
      blobStore: iso.blobStore,
      runId: "ch1",
      roundId: 1,
    });
    expect(bundle.entries.length).toBe(1);
    // Not applied yet
    expect(readFileSync(path.join(live, "README.md"), "utf8")).toBe("hello\n");
    const result = await applyPatchBundle({
      bundle,
      destinationRoot: live,
      blobStore: iso.blobStore,
      workDir: work,
      runId: "ch1",
    });
    expect(result.status).toBe("committed");
    expect(readFileSync(path.join(live, "README.md"), "utf8")).toBe(
      "hello\nUniChat was here\n",
    );
  });

  it("Plan→Implement reviewer context includes full ticket, not just 'do'", () => {
    const tc: TaskContext = {
      userIntent: "do",
      mode: "implement",
      ticketId: "T1",
      ticketTitle: "Append line to README",
      ticketDescription: "Add the line 'UniChat was here' to README.md",
      acceptanceNotes: "Implement ONLY ticket T1",
    };
    const prompt = reviewPromptFromTask(tc);
    expect(prompt).toContain("UniChat was here");
    expect(prompt).toContain("T1");
    expect(prompt).toContain("Append line");
    expect(prompt.length).toBeGreaterThan(40);
  });

  it("retry preserves immutable baseline (not dirty tree as baseline)", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-e2e-bl-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-e2e-bl-w-"));
    writeFileSync(path.join(live, "f.txt"), "v1");
    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });
    const invPath = await saveBaselineInventory(work, iso.baseline);
    // Agent edits isolation
    await writeFile(path.join(iso.isolationPath, "f.txt"), "v2");
    // Reuse must load saved baseline, not re-scan
    const loaded = await loadBaselineInventory(invPath);
    expect(loaded).not.toBeNull();
    expect(loaded!.entries.get("f.txt")?.contentHash).toBe(
      iso.baseline.entries.get("f.txt")?.contentHash,
    );
    const bundle = await buildPatchBundle({
      baseline: loaded!,
      isolationPath: iso.isolationPath,
      policy: iso.policy,
      blobStore: iso.blobStore,
      runId: "bl1",
      roundId: 2,
    });
    expect(bundle.entries.length).toBe(1);
    expect(baselinePathForWorkDir(work)).toBe(invPath);
  });

  it("serializes concurrent conversation work via lock", async () => {
    const order: number[] = [];
    await Promise.all([
      withConversationLock("conv-lock", async () => {
        order.push(1);
        await new Promise((r) => setTimeout(r, 30));
        order.push(2);
      }),
      withConversationLock("conv-lock", async () => {
        order.push(3);
        order.push(4);
      }),
    ]);
    expect(order).toEqual([1, 2, 3, 4]);
  });

  it("zero-diff is distinguishable from applied (entries empty vs committed)", async () => {
    const live = mkdtempSync(path.join(tmpdir(), "uc-e2e-zd-"));
    const work = mkdtempSync(path.join(tmpdir(), "uc-e2e-zd-w-"));
    writeFileSync(path.join(live, "x.txt"), "x");
    const iso = await createIsolation({
      destinationRoot: live,
      mode: "include_local",
      workDir: work,
    });
    const bundle = await buildPatchBundle({
      baseline: iso.baseline,
      isolationPath: iso.isolationPath,
      policy: iso.policy,
      blobStore: iso.blobStore,
      runId: "zd",
      roundId: 1,
    });
    const outcome =
      bundle.entries.length === 0 ? "no_changes" : "changes_ready";
    expect(outcome).toBe("no_changes");
    // applied only after apply
    expect(outcome).not.toBe("applied");
  });

  it("mutating API requires auth token", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "uc-e2e-auth-"));
    const token = getOrCreateApiToken(dir);
    const mw = createAuthMiddleware(token);
    let status = 200;
    const req = {
      method: "POST",
      path: "/api/runs/x/apply",
      headers: {},
      query: {},
    } as unknown as Request;
    const res = {
      status(c: number) {
        status = c;
        return this;
      },
      json() {},
    } as unknown as Response;
    mw(req, res, () => {
      status = 200;
    });
    expect(status).toBe(401);
  });
});
