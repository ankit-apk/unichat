/**
 * Best-effort OS sandbox for agent and test child processes.
 *
 * macOS: sandbox-exec seatbelt profile — deny writes outside allowlisted paths.
 * Linux: optional bwrap when available; otherwise restricted env + process group.
 * Windows: restricted env only.
 *
 * This is not a perfect multi-tenant jail, but it enforces write confinement
 * for editor/tests and full write deny for reviewer when sandbox is enabled.
 */
import {
  spawn,
  type ChildProcessWithoutNullStreams,
  type SpawnOptionsWithoutStdio,
  execSync,
} from "node:child_process";
import { writeFileSync, mkdirSync, existsSync, realpathSync, lstatSync } from "node:fs";
import path from "node:path";
import os from "node:os";

export type SandboxMode = "editor" | "reviewer" | "tests";

export interface SandboxSpawnOptions {
  command: string;
  args: string[];
  cwd: string;
  env?: Record<string, string | undefined>;
  /** Isolation (or project) root — primary write allowlist for editor/tests */
  isolationPath: string;
  /** Extra writable paths (data root, agent caches) */
  extraWritable?: string[];
  mode: SandboxMode;
  /** Force-disable sandbox (tests / debugging) */
  disableSandbox?: boolean;
  detached?: boolean;
  shell?: boolean | string;
  stdio?: Array<"pipe" | "ignore" | "inherit">;
}

export interface SandboxInfo {
  enabled: boolean;
  backend: "seatbelt" | "bwrap" | "env-only" | "disabled";
  profilePath?: string;
}

let bwrapAvailable: boolean | null = null;
let sandboxExecAvailable: boolean | null = null;

function hasCmd(cmd: string): boolean {
  try {
    execSync(`command -v ${cmd}`, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function sanitizeEnv(
  base: NodeJS.ProcessEnv,
  extra?: Record<string, string | undefined>,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base, ...extra };
  // Drop secrets that agents should not inherit by default
  for (const k of Object.keys(env)) {
    if (
      /^(AWS_|AZURE_|GCP_|GOOGLE_APPLICATION|OPENAI_API_KEY|ANTHROPIC|GITHUB_TOKEN|SSH_)/i.test(
        k,
      ) &&
      !k.startsWith("UNICHAT_")
    ) {
      // Keep intentional agent keys if set in extra
      if (!extra || extra[k] === undefined) {
        // leave known LLM keys that agents need — only strip cloud deploy creds
        if (/^(AWS_|AZURE_|GCP_|GOOGLE_APPLICATION|SSH_)/i.test(k)) {
          delete env[k];
        }
      }
    }
  }
  env.UNICHAT_SANDBOX = "1";
  return env;
}

function seatbeltProfile(
  mode: SandboxMode,
  isolationPath: string,
  writable: string[],
): string {
  const absIso = path.resolve(isolationPath);
  const paths = [
    absIso,
    ...writable.map((p) => path.resolve(p)),
    path.join(os.tmpdir()),
    "/private/var/folders",
    "/private/tmp",
    "/tmp",
  ];
  // Unique
  const uniq = [...new Set(paths)];
  const writeRules = uniq
    .map(
      (p) =>
        `(allow file-write* (subpath ${JSON.stringify(p)}))`,
    )
    .join("\n");

  if (mode === "reviewer") {
    // Read project freely. Allow agent/runtime caches + tmp + isolation TMPDIR,
    // but NOT general project writes under isolation root (except .unichat-tmp).
    // Agents (Grok/Codex) must write session state under ~/.grok, ~/.codex, etc.
    // A pure tmp-only profile causes FS_PERMISSION_DENIED (os error 1) on prompt.
    const isoTmp = path.join(absIso, ".unichat-tmp");
    const cacheWrites = uniq
      .filter((p) => p !== absIso)
      .map((p) => `(allow file-write* (subpath ${JSON.stringify(p)}))`)
      .join("\n");
    return `
(version 1)
(deny default)
(allow process*)
(allow signal)
(allow sysctl-read)
(allow mach-lookup)
(allow mach-register)
(allow system-socket)
(allow network*)
(allow file-read*)
(allow file-ioctl)
(allow file-write-data (literal "/dev/null"))
(allow file-write-data (literal "/dev/dtracehelper"))
(allow file-write* (subpath ${JSON.stringify(path.join(os.tmpdir()))}))
(allow file-write* (subpath "/private/var/folders"))
(allow file-write* (subpath "/private/tmp"))
(allow file-write* (subpath "/tmp"))
(allow file-write* (subpath ${JSON.stringify(isoTmp)}))
${cacheWrites}
`.trim();
  }

  // editor / tests: read-all, write only allowlisted
  return `
(version 1)
(deny default)
(allow process*)
(allow signal)
(allow sysctl-read)
(allow mach-lookup)
(allow mach-register)
(allow system-socket)
(allow network*)
(allow file-read*)
(allow file-ioctl)
(allow file-write-data (literal "/dev/null"))
(allow file-write-data (literal "/dev/dtracehelper"))
${writeRules}
`.trim();
}

function writeProfile(
  dataRoot: string,
  mode: SandboxMode,
  isolationPath: string,
  writable: string[],
): string {
  const dir = path.join(dataRoot, "sandbox-profiles");
  mkdirSync(dir, { recursive: true });
  const file = path.join(
    dir,
    `${mode}-${Buffer.from(isolationPath).toString("hex").slice(0, 16)}.sb`,
  );
  writeFileSync(file, seatbeltProfile(mode, isolationPath, writable), "utf8");
  return file;
}

export function resolveSandbox(
  opts: SandboxSpawnOptions & { dataRoot?: string },
): {
  command: string;
  args: string[];
  info: SandboxInfo;
  env: NodeJS.ProcessEnv;
} {
  const disabled =
    opts.disableSandbox ||
    process.env.UNICHAT_DISABLE_SANDBOX === "1" ||
    process.env.UNICHAT_DISABLE_SANDBOX === "true";
  const env = sanitizeEnv(process.env, {
    ...opts.env,
    UNICHAT_ISOLATION: "1",
    UNICHAT_SANDBOX_MODE: opts.mode,
    TMPDIR: path.join(opts.isolationPath, ".unichat-tmp"),
  });
  mkdirSync(path.join(opts.isolationPath, ".unichat-tmp"), { recursive: true });

  if (disabled) {
    return {
      command: opts.command,
      args: opts.args,
      env,
      info: { enabled: false, backend: "disabled" },
    };
  }

  const dataRoot =
    opts.dataRoot ||
    process.env.UNICHAT_DATA ||
    path.join(os.homedir(), ".unichat");
  const home = os.homedir();
  const writable = [
    opts.isolationPath,
    dataRoot,
    path.join(home, ".unichat"),
    path.join(home, ".grok"),
    path.join(home, ".codex"),
    path.join(home, ".config", "grok"),
    path.join(home, ".local", "share"),
    ...(opts.extraWritable ?? []),
  ];

  if (process.platform === "darwin") {
    if (sandboxExecAvailable === null) {
      sandboxExecAvailable = hasCmd("sandbox-exec");
    }
    if (sandboxExecAvailable) {
      const profile = writeProfile(
        dataRoot,
        opts.mode,
        opts.isolationPath,
        writable,
      );
      return {
        command: "sandbox-exec",
        args: ["-f", profile, opts.command, ...opts.args],
        env,
        info: { enabled: true, backend: "seatbelt", profilePath: profile },
      };
    }
  }

  if (process.platform === "linux") {
    if (bwrapAvailable === null) {
      bwrapAvailable = hasCmd("bwrap");
    }
    if (bwrapAvailable) {
      const isoAbs = path.resolve(opts.isolationPath);
      const dataAbs = path.resolve(dataRoot);
      // Reviewer: isolation is RO so post-freeze tree cannot be mutated via shell.
      // Editor/tests: RW isolation + agent data root.
      const isoBind = opts.mode === "reviewer" ? "--ro-bind" : "--bind";
      const bargs = [
        "--die-with-parent",
        "--unshare-pid",
        "--dev",
        "/dev",
        "--proc",
        "/proc",
        "--ro-bind",
        "/",
        "/",
        "--tmpfs",
        "/tmp",
        isoBind,
        isoAbs,
        isoAbs,
        // Agent caches / unichat data always RW (sessions, blobs)
        "--bind",
        dataAbs,
        dataAbs,
        "--chdir",
        path.resolve(opts.cwd),
      ];
      // Soften dep write-through: isolation dep mounts are often absolute
      // symlinks into the live project — remount those targets RO for editor/tests.
      if (opts.mode !== "reviewer") {
        for (const name of [
          "node_modules",
          ".venv",
          "venv",
          "vendor",
          ".bundle",
        ]) {
          const leaf = path.join(isoAbs, name);
          if (!existsSync(leaf)) continue;
          try {
            const st = lstatSync(leaf);
            if (!st.isSymbolicLink() && !st.isDirectory()) continue;
            const real = realpathSync(leaf);
            bargs.push("--ro-bind", real, leaf);
          } catch {
            /* ignore missing / unreadable deps */
          }
        }
      }
      // Reviewer still needs a tiny RW scratch under isolation
      if (opts.mode === "reviewer") {
        const isoTmp = path.join(isoAbs, ".unichat-tmp");
        mkdirSync(isoTmp, { recursive: true });
        bargs.push("--bind", isoTmp, isoTmp);
      }
      return {
        command: "bwrap",
        args: [...bargs, opts.command, ...opts.args],
        env,
        info: { enabled: true, backend: "bwrap" },
      };
    }
  }

  return {
    command: opts.command,
    args: opts.args,
    env,
    info: { enabled: false, backend: "env-only" },
  };
}

/** Spawn with sandbox resolution. */
export function spawnSandboxed(
  opts: SandboxSpawnOptions & { dataRoot?: string },
): { proc: ChildProcessWithoutNullStreams; info: SandboxInfo } {
  const resolved = resolveSandbox(opts);
  const proc = spawn(resolved.command, resolved.args, {
    cwd: opts.cwd,
    env: resolved.env as NodeJS.ProcessEnv,
    stdio: (opts.stdio as ("pipe" | "inherit" | "ignore")[] | undefined) ?? [
      "pipe",
      "pipe",
      "pipe",
    ],
    detached: opts.detached ?? process.platform !== "win32",
    shell: opts.shell ?? false,
  }) as ChildProcessWithoutNullStreams;
  return { proc, info: resolved.info };
}

export function sandboxStatus(): {
  platform: string;
  seatbelt: boolean;
  bwrap: boolean;
} {
  if (sandboxExecAvailable === null && process.platform === "darwin") {
    sandboxExecAvailable = hasCmd("sandbox-exec");
  }
  if (bwrapAvailable === null && process.platform === "linux") {
    bwrapAvailable = hasCmd("bwrap");
  }
  return {
    platform: process.platform,
    seatbelt: Boolean(sandboxExecAvailable),
    bwrap: Boolean(bwrapAvailable),
  };
}

export function isSandboxForcedOff(): boolean {
  return (
    process.env.UNICHAT_DISABLE_SANDBOX === "1" ||
    process.env.UNICHAT_DISABLE_SANDBOX === "true"
  );
}
