/**
 * Data-directory layout helpers (~/.unichat or UNICHAT_DATA).
 * Creates runs/ under the root; SQLite path is dataRoot/unichat.sqlite.
 */
import path from "node:path";
import os from "node:os";
import { mkdirSync } from "node:fs";

export function getDataRoot(override?: string): string {
  const root =
    override ||
    process.env.UNICHAT_DATA ||
    path.join(os.homedir(), ".unichat");
  mkdirSync(root, { recursive: true });
  mkdirSync(path.join(root, "runs"), { recursive: true });
  return root;
}

export function getDbPath(dataRoot: string): string {
  return path.join(dataRoot, "unichat.sqlite");
}
