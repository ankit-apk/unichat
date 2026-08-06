/**
 * Built-in ACP agent profiles (Grok Build, Codex) and launch resolution.
 * Invariant: pin codex-acp from node_modules — never production `npx -y`.
 */
import { createRequire } from "node:module";
import path from "node:path";
import { existsSync } from "node:fs";
import type { AgentConfig } from "../types.js";

const require = createRequire(import.meta.url);

/** Resolve pinned codex-acp binary from node_modules (never npx -y in production). */
export function resolveCodexAcpCommand(): { command: string; args: string[] } {
  try {
    const pkgJson = require.resolve("@agentclientprotocol/codex-acp/package.json");
    const root = path.dirname(pkgJson);
    const candidates = [
      path.join(root, "dist", "bin", "codex-acp"),
      path.join(root, "dist", "index.js"),
      path.join(root, "bin", "codex-acp.js"),
      path.join(root, "dist", "main.js"),
    ];
    for (const c of candidates) {
      if (existsSync(c)) {
        if (c.endsWith(".js")) {
          return { command: process.execPath, args: [c] };
        }
        return { command: c, args: [] };
      }
    }
    // bin field
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pkg = require("@agentclientprotocol/codex-acp/package.json") as {
      bin?: string | Record<string, string>;
    };
    if (typeof pkg.bin === "string") {
      const binPath = path.join(root, pkg.bin);
      if (existsSync(binPath)) {
        return binPath.endsWith(".js")
          ? { command: process.execPath, args: [binPath] }
          : { command: binPath, args: [] };
      }
    } else if (pkg.bin && typeof pkg.bin === "object") {
      const first = Object.values(pkg.bin)[0];
      if (first) {
        const binPath = path.join(root, first);
        if (existsSync(binPath)) {
          return binPath.endsWith(".js")
            ? { command: process.execPath, args: [binPath] }
            : { command: binPath, args: [] };
        }
      }
    }
  } catch {
    /* fall through */
  }
  // Last resort: PATH binary if user installed globally
  return { command: "codex-acp", args: [] };
}

export function defaultAgents(): AgentConfig[] {
  const codex = resolveCodexAcpCommand();
  return [
    {
      id: "grok",
      name: "Grok Build",
      command: process.env.UNICHAT_GROK_PATH || "grok",
      args: ["--no-auto-update", "agent", "stdio"],
      role: "primary",
    },
    {
      id: "codex",
      name: "Codex CLI (ACP)",
      command: process.env.UNICHAT_CODEX_ACP_COMMAND || codex.command,
      args:
        process.env.UNICHAT_CODEX_ACP_ARGS?.split(/\s+/).filter(Boolean) ??
        codex.args,
      role: "reviewer",
      env: {
        // Prefer read-only agent mode when supported
        INITIAL_AGENT_MODE: "read-only",
        NO_BROWSER: "1",
      },
    },
  ];
}

export function getAgent(id: string, registry?: AgentConfig[]): AgentConfig {
  const agents = registry ?? defaultAgents();
  const a = agents.find((x) => x.id === id);
  if (!a) throw new Error(`Unknown agent: ${id}`);
  return a;
}
