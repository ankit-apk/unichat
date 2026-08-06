/**
 * Mount heavy dependency trees into isolation so tests can run without
 * full recursive copy (node_modules, .venv, vendor, etc.).
 *
 * Strategy: absolute symlink isolation → live project dep dir when present
 * and excluded from the copy filter.
 *
 * Security: these links can write-through to the live tree if the OS sandbox
 * allows writes following symlinks. Linux bwrap remounts common dep leaves RO;
 * prefer running with sandbox enabled. Inventory skips dep dirs via policy.
 */
import path from "node:path";
import { symlink, lstat, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";

/** Common dependency roots to re-link into isolation (read-through to live). */
export const DEPENDENCY_DIR_NAMES = [
  "node_modules",
  ".venv",
  "venv",
  "vendor",
  ".bundle",
  "target/debug",
  "target/release",
  ".tox",
  "__pypackages__",
] as const;

export interface DepMountResult {
  mounted: string[];
  skipped: string[];
  errors: string[];
}

/**
 * After isolation materialize, link dependency dirs from destinationRoot.
 * Symlinks point *into* the live project — tests see real deps; sandbox still
 * confines *writes* when seatbelt/bwrap is on.
 */
export async function mountDependencies(opts: {
  destinationRoot: string;
  isolationPath: string;
  extra?: string[];
}): Promise<DepMountResult> {
  const result: DepMountResult = { mounted: [], skipped: [], errors: [] };
  const names = [...DEPENDENCY_DIR_NAMES, ...(opts.extra ?? [])];
  const dest = path.resolve(opts.destinationRoot);
  const iso = path.resolve(opts.isolationPath);

  for (const name of names) {
    const src = path.join(dest, name);
    const dst = path.join(iso, name);
    if (!existsSync(src)) {
      result.skipped.push(name);
      continue;
    }
    if (existsSync(dst)) {
      result.skipped.push(`${name} (already present)`);
      continue;
    }
    try {
      const st = await lstat(src);
      if (!st.isDirectory() && !st.isSymbolicLink()) {
        result.skipped.push(`${name} (not a directory)`);
        continue;
      }
      await mkdir(path.dirname(dst), { recursive: true });
      // Absolute symlink so agent cwd changes don't break resolution
      await symlink(src, dst, "dir");
      result.mounted.push(name);
    } catch (e) {
      result.errors.push(
        `${name}: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
  return result;
}
