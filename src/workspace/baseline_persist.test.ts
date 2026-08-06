import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  loadBaselineInventory,
  saveBaselineInventory,
} from "./baseline_persist.js";
import type { Inventory } from "../types.js";

describe("baseline_persist", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "unichat-bl-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("round-trips immutable baseline inventory", async () => {
    const inv: Inventory = {
      baselineId: "base-abc",
      rootLabel: "iso",
      policyVersion: "1",
      gitHead: null,
      entries: new Map([
        [
          "a.txt",
          {
            present: true,
            type: "file",
            mode: 0o644,
            contentHash: "h1",
            size: 3,
          },
        ],
      ]),
    };
    const file = await saveBaselineInventory(dir, inv);
    const loaded = await loadBaselineInventory(file);
    expect(loaded).not.toBeNull();
    expect(loaded!.baselineId).toBe("base-abc");
    expect(loaded!.entries.get("a.txt")?.contentHash).toBe("h1");
  });

  it("returns null for missing file", async () => {
    expect(await loadBaselineInventory(path.join(dir, "nope.json"))).toBeNull();
  });
});
