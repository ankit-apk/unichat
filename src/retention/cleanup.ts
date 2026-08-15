/**
 * Retention cleanup for runs, isolations, blobs, raw events, sandbox profiles.
 */
import { readdir, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { UniChatStore } from "../store/db.js";

export interface RetentionOptions {
  dataRoot: string;
  store: UniChatStore;
  /** Max age for finished run dirs (default 7d) */
  maxAgeMs?: number;
  /** Max raw_events rows to keep (default 50_000) */
  maxRawEvents?: number;
  dryRun?: boolean;
}

export interface RetentionReport {
  removedRunDirs: string[];
  prunedRawEvents: number;
  removedSandboxProfiles: number;
  errors: string[];
}

const DEFAULT_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export async function runRetention(
  opts: RetentionOptions,
): Promise<RetentionReport> {
  const maxAge = opts.maxAgeMs ?? DEFAULT_AGE_MS;
  const report: RetentionReport = {
    removedRunDirs: [],
    prunedRawEvents: 0,
    removedSandboxProfiles: 0,
    errors: [],
  };
  const cutoff = Date.now() - maxAge;
  const runsDir = path.join(opts.dataRoot, "runs");
  const protectedEpochDirs = new Set(
    opts.store
      .listConversationEpochs()
      .map((epoch) => path.resolve(epoch.workDir)),
  );

  if (existsSync(runsDir)) {
    try {
      const names = await readdir(runsDir);
      for (const name of names) {
        const full = path.join(runsDir, name);
        try {
          const st = await stat(full);
          if (!st.isDirectory()) continue;
          // Sticky ACP sessions depend on a stable conversation isolation cwd.
          // Never age out the run directory that owns a live epoch.
          if (protectedEpochDirs.has(path.resolve(full))) continue;
          if (st.mtimeMs > cutoff) continue;
          // Only remove if run is terminal or unknown
          const run = opts.store.getRun(name);
          const terminal = new Set([
            "completed",
            "failed",
            "cancelled",
            "quarantined",
          ]);
          if (run && !terminal.has(run.state)) continue;
          // Keep if awaiting approval (user may still apply)
          if (
            run &&
            (run.state === "awaiting_approval" ||
              run.state === "awaiting_more_cycles")
          ) {
            continue;
          }
          if (!opts.dryRun) {
            await rm(full, { recursive: true, force: true });
          }
          report.removedRunDirs.push(name);
        } catch (e) {
          report.errors.push(
            `${name}: ${e instanceof Error ? e.message : String(e)}`,
          );
        }
      }
    } catch (e) {
      report.errors.push(
        `runs: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  // Prune raw events
  try {
    const max = opts.maxRawEvents ?? 50_000;
    if (!opts.dryRun) {
      report.prunedRawEvents = opts.store.pruneRawEvents(max);
    }
  } catch (e) {
    report.errors.push(
      `raw_events: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  // Sandbox profiles older than maxAge
  const sb = path.join(opts.dataRoot, "sandbox-profiles");
  if (existsSync(sb)) {
    try {
      const files = await readdir(sb);
      for (const f of files) {
        const full = path.join(sb, f);
        try {
          const st = await stat(full);
          if (st.mtimeMs < cutoff) {
            if (!opts.dryRun) await rm(full, { force: true });
            report.removedSandboxProfiles++;
          }
        } catch {
          /* */
        }
      }
    } catch (e) {
      report.errors.push(
        `sandbox: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }

  return report;
}
