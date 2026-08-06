/**
 * Persist and reload baseline inventory for a run workdir.
 * Invariant: later rounds must not re-scan an edited tree as baseline.
 */
import path from "node:path";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import type { FileState, Inventory } from "../types.js";

/** Persist baseline inventory so later rounds never re-scan an edited tree as baseline. */
export async function saveBaselineInventory(
  workDir: string,
  baseline: Inventory,
): Promise<string> {
  await mkdir(workDir, { recursive: true });
  const file = path.join(workDir, "baseline-inventory.json");
  const payload = {
    baselineId: baseline.baselineId,
    rootLabel: baseline.rootLabel,
    policyVersion: baseline.policyVersion,
    gitHead: baseline.gitHead ?? null,
    entries: Object.fromEntries(baseline.entries),
  };
  await writeFile(file, JSON.stringify(payload), "utf8");
  return file;
}

export async function loadBaselineInventory(
  file: string,
): Promise<Inventory | null> {
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(await readFile(file, "utf8")) as {
      baselineId: string;
      rootLabel: string;
      policyVersion: string;
      gitHead?: string | null;
      entries: Record<string, FileState>;
    };
    return {
      baselineId: raw.baselineId,
      rootLabel: raw.rootLabel,
      policyVersion: raw.policyVersion,
      gitHead: raw.gitHead ?? null,
      entries: new Map(Object.entries(raw.entries ?? {})),
    };
  } catch {
    return null;
  }
}

export function baselinePathForWorkDir(workDir: string): string {
  return path.join(workDir, "baseline-inventory.json");
}
