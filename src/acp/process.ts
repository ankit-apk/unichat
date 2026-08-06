/**
 * Supervised agent child process (stdio lines + stderr ring buffer).
 * Spawns via OS sandbox when configured; emits line events for AcpClient.
 */
import { type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { EventEmitter } from "node:events";
import {
  spawnSandboxed,
  type SandboxMode,
  type SandboxInfo,
} from "../sandbox/spawn.js";

export interface SpawnAgentOptions {
  command: string;
  args: string[];
  env?: Record<string, string>;
  cwd?: string;
  stderrLimit?: number;
  /** Isolation root for sandbox write allowlist */
  isolationPath?: string;
  sandboxMode?: SandboxMode;
  dataRoot?: string;
  disableSandbox?: boolean;
}

export class AgentProcess extends EventEmitter {
  proc: ChildProcessWithoutNullStreams;
  private stderrBuf = "";
  private readonly stderrLimit: number;
  killed = false;
  sandboxInfo: SandboxInfo;

  constructor(opts: SpawnAgentOptions) {
    super();
    this.stderrLimit = opts.stderrLimit ?? 256_000;
    const cwd = opts.cwd ?? process.cwd();
    const isolationPath = opts.isolationPath ?? cwd;
    const { proc, info } = spawnSandboxed({
      command: opts.command,
      args: opts.args,
      cwd,
      env: opts.env,
      isolationPath,
      mode: opts.sandboxMode ?? "editor",
      dataRoot: opts.dataRoot,
      disableSandbox: opts.disableSandbox,
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.proc = proc;
    this.sandboxInfo = info;

    this.proc.on("error", (err) => this.emit("error", err));
    this.proc.on("exit", (code, signal) => {
      this.killed = true;
      this.emit("exit", { code, signal });
    });

    this.proc.stderr.on("data", (chunk: Buffer) => {
      this.stderrBuf += chunk.toString("utf8");
      if (this.stderrBuf.length > this.stderrLimit) {
        this.stderrBuf =
          this.stderrBuf.slice(this.stderrBuf.length - this.stderrLimit);
      }
      this.emit("stderr", chunk.toString("utf8"));
    });

    const rl = createInterface({ input: this.proc.stdout });
    rl.on("line", (line) => {
      if (!line.trim()) return;
      this.emit("line", line);
    });
  }

  writeLine(obj: unknown): void {
    if (this.killed || !this.proc.stdin.writable) {
      throw new Error("Agent process stdin not writable");
    }
    this.proc.stdin.write(JSON.stringify(obj) + "\n");
  }

  getStderr(): string {
    return this.stderrBuf;
  }

  async kill(signal: NodeJS.Signals = "SIGTERM"): Promise<void> {
    if (this.killed) return;
    this.killed = true;
    try {
      if (this.proc.pid && process.platform !== "win32") {
        try {
          process.kill(-this.proc.pid, signal);
        } catch {
          this.proc.kill(signal);
        }
      } else {
        this.proc.kill(signal);
      }
    } catch {
      /* */
    }
    await new Promise<void>((resolve) => {
      const t = setTimeout(() => {
        try {
          if (this.proc.pid && process.platform !== "win32") {
            process.kill(-this.proc.pid, "SIGKILL");
          } else {
            this.proc.kill("SIGKILL");
          }
        } catch {
          /* */
        }
        resolve();
      }, 2000);
      this.proc.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
}
