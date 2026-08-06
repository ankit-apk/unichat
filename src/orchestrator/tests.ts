/**
 * Run user-configured tests inside the isolation tree under the OS sandbox.
 * Invariant: same sandbox as agent work; post-test tree drift fails stable-hash gate.
 */
import path from "node:path";
import { spawnSandboxed } from "../sandbox/spawn.js";

export interface TestRunResult {
  passed: boolean;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  detail: string;
  sandboxBackend?: string;
}

/**
 * Run tests inside isolation under the OS sandbox (when available).
 * Command is user-configured; shell is required for composite test cmds.
 */
export async function runTestsInIsolation(opts: {
  isolationPath: string;
  command: string;
  timeoutMs?: number;
  dataRoot?: string;
}): Promise<TestRunResult> {
  const timeoutMs = opts.timeoutMs ?? 300_000;
  return new Promise((resolve) => {
    // Always /bin/sh -c so sandbox can wrap a single executable
    const shell = process.platform === "win32" ? "cmd.exe" : "/bin/sh";
    const shellArgs =
      process.platform === "win32"
        ? ["/d", "/s", "/c", opts.command]
        : ["-c", opts.command];
    const { proc: child, info } = spawnSandboxed({
      command: shell,
      args: shellArgs,
      shell: false,
      cwd: opts.isolationPath,
      isolationPath: opts.isolationPath,
      mode: "tests",
      dataRoot: opts.dataRoot,
      env: {
        UNICHAT_ISOLATION: "1",
        TMPDIR: path.join(opts.isolationPath, ".unichat-tmp"),
      },
      detached: process.platform !== "win32",
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    const max = 200_000;
    child.stdout?.on("data", (c: Buffer) => {
      stdout += c.toString();
      if (stdout.length > max) stdout = stdout.slice(-max);
    });
    child.stderr?.on("data", (c: Buffer) => {
      stderr += c.toString();
      if (stderr.length > max) stderr = stderr.slice(-max);
    });

    const timer = setTimeout(() => {
      try {
        if (child.pid && process.platform !== "win32") {
          process.kill(-child.pid, "SIGTERM");
        } else {
          child.kill("SIGTERM");
        }
      } catch {
        child.kill("SIGTERM");
      }
      resolve({
        passed: false,
        exitCode: null,
        stdout,
        stderr,
        detail: `Test timed out after ${timeoutMs}ms`,
        sandboxBackend: info.backend,
      });
    }, timeoutMs);

    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        passed: code === 0,
        exitCode: code,
        stdout,
        stderr,
        detail:
          code === 0
            ? `Tests passed (sandbox=${info.backend})`
            : `Tests failed exit=${code}: ${stderr.slice(0, 500) || stdout.slice(0, 500)}`,
        sandboxBackend: info.backend,
      });
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({
        passed: false,
        exitCode: null,
        stdout,
        stderr: String(err),
        detail: `Failed to spawn tests: ${err.message}`,
        sandboxBackend: info.backend,
      });
    });
  });
}
