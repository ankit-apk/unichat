/**
 * Content hashing helpers (sha256) and stable JSON stringify for tree ids.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

export function sha256Buffer(buf: Buffer | string): string {
  return createHash("sha256").update(buf).digest("hex");
}

export async function sha256File(filePath: string): Promise<string> {
  const data = await readFile(filePath);
  return sha256Buffer(data);
}

export function stableJsonHash(value: unknown): string {
  return sha256Buffer(stableStringify(value));
}

/** Deterministic JSON stringify with sorted object keys. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(obj).sort()) {
      out[k] = sortKeys(obj[k]);
    }
    return out;
  }
  return value;
}
