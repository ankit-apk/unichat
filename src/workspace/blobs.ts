/**
 * Content-addressed blob store (sha256 paths) for patch before/after payloads.
 * Shared by inventory capture, patch bundles, apply, and diff_view.
 */
import path from "node:path";
import { mkdir, writeFile, readFile, copyFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { sha256Buffer, sha256File } from "../util/hash.js";

export class BlobStore {
  constructor(public readonly root: string) {}

  async init(): Promise<void> {
    await mkdir(this.root, { recursive: true });
  }

  pathForHash(hash: string): string {
    return path.join(this.root, hash.slice(0, 2), hash);
  }

  async putBuffer(data: Buffer): Promise<string> {
    const hash = sha256Buffer(data);
    const dest = this.pathForHash(hash);
    await mkdir(path.dirname(dest), { recursive: true });
    if (!existsSync(dest)) {
      await writeFile(dest, data);
    }
    return hash;
  }

  async putFile(filePath: string): Promise<string> {
    const hash = await sha256File(filePath);
    const dest = this.pathForHash(hash);
    await mkdir(path.dirname(dest), { recursive: true });
    if (!existsSync(dest)) {
      await copyFile(filePath, dest);
    }
    return hash;
  }

  async getBuffer(hash: string): Promise<Buffer> {
    return readFile(this.pathForHash(hash));
  }

  has(hash: string): boolean {
    return existsSync(this.pathForHash(hash));
  }
}
