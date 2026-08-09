import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { patchSettings } from "./store.js";
import type { Workflow } from "../types.js";

const roots: string[] = [];

function tempRoot(): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "unichat-settings-"));
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe("workflow settings safety", () => {
  it("rejects saving a file-changing workflow without final review", () => {
    const now = new Date().toISOString();
    const unsafe: Workflow = {
      id: "unsafe",
      name: "Unsafe",
      steps: [
        { id: "s1", personaId: "p1", agentId: "grok", job: "edit" },
      ],
      createdAt: now,
      updatedAt: now,
    };

    expect(() => patchSettings(tempRoot(), { workflows: [unsafe] })).toThrow(
      /no concrete code review/i,
    );
  });

  it("allows saving a read-only recipe without code review", () => {
    const now = new Date().toISOString();
    const readOnly: Workflow = {
      id: "plan",
      name: "Plan and critique",
      steps: [
        { id: "s1", personaId: "p1", agentId: "grok", job: "plan" },
        {
          id: "s2",
          personaId: "p2",
          agentId: "codex",
          job: "review_plan",
        },
      ],
      createdAt: now,
      updatedAt: now,
    };

    const saved = patchSettings(tempRoot(), { workflows: [readOnly] });
    expect(saved.workflows).toEqual([readOnly]);
  });
});
