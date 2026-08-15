/**
 * Agent model/reasoning catalogs for Settings UI.
 * Parses CLI listings (grok models, codex debug models) and ACP session options.
 */
import { spawn } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";
import type { AgentProfile, SessionOptionValue } from "../types.js";

export interface ModelChoice {
  id: string;
  name: string;
  description?: string;
  default?: boolean;
}

export interface ReasoningChoice {
  id: string;
  name: string;
  description?: string;
  default?: boolean;
}

/** Normalized option descriptor for Settings UI (select-only for now). */
export interface AgentOptionDescriptor {
  id: string;
  name: string;
  category?: string;
  type: "select" | "text" | "boolean";
  currentValue?: SessionOptionValue;
  options?: ModelChoice[];
  source: "acp" | "cli" | "known";
}

export interface AgentCatalog {
  agentId: string;
  models: ModelChoice[];
  reasoningLevels: ReasoningChoice[];
  options: AgentOptionDescriptor[];
  defaultModel?: string;
  defaultReasoning?: string;
  fetchedAt: string;
  source: "cli" | "acp" | "mixed" | "none";
  error?: string;
}

function runCapture(
  command: string,
  args: string[],
  timeoutMs = 45_000,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      env: {
        ...process.env,
        PATH: [
          path.join(homedir(), ".grok", "bin"),
          "/opt/homebrew/bin",
          "/usr/local/bin",
          process.env.PATH ?? "",
        ].join(path.delimiter),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      resolve({ code: null, stdout, stderr: stderr + "\n(timeout)" });
    }, timeoutMs);
    child.stdout.on("data", (d: Buffer) => {
      stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ code: 1, stdout, stderr: String(err.message || err) });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

/** Parse `grok models` human text. */
export function parseGrokModelsOutput(text: string): {
  models: ModelChoice[];
  defaultModel?: string;
} {
  const models: ModelChoice[] = [];
  let defaultModel: string | undefined;
  for (const line of text.split("\n")) {
    const def = line.match(/Default model:\s*(\S+)/i);
    if (def) defaultModel = def[1];
    // Current CLI: "* grok-4.6 (default)" and "- grok-4.5". Older builds used "* " for every row.
    const m = line.match(/^\s*[*\-•]\s+([^\s(]+)/);
    if (m) {
      const id = m[1]!;
      const isDefault = /\(default\)/i.test(line) || id === defaultModel;
      models.push({
        id,
        name: id,
        default: isDefault,
      });
      if (/\(default\)/i.test(line)) defaultModel = id;
    }
  }
  if (defaultModel && !models.some((m) => m.id === defaultModel)) {
    models.unshift({ id: defaultModel, name: defaultModel, default: true });
  }
  // de-dupe
  const seen = new Set<string>();
  const unique = models.filter((m) => {
    if (seen.has(m.id)) return false;
    seen.add(m.id);
    return true;
  });
  return { models: unique, defaultModel };
}

/** Parse `codex debug models` JSON. */
export function parseCodexModelsJson(text: string): {
  models: ModelChoice[];
  reasoningLevels: ReasoningChoice[];
  defaultModel?: string;
  defaultReasoning?: string;
} {
  const models: ModelChoice[] = [];
  const reasoningMap = new Map<string, ReasoningChoice>();
  let defaultModel: string | undefined;
  let defaultReasoning: string | undefined;

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { models, reasoningLevels: [] };
  }

  const list = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { models?: unknown }).models)
      ? (data as { models: unknown[] }).models
      : [];

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = String(row.slug ?? row.id ?? row.model ?? "").trim();
    if (!id) continue;
    const name = String(row.display_name ?? row.name ?? id);
    const description =
      typeof row.description === "string" ? row.description : undefined;
    const visibility = String(row.visibility ?? "list");
    if (visibility === "hidden") continue;
    models.push({ id, name, description });
    if (!defaultModel && row.priority === 1) defaultModel = id;

    const levels = row.supported_reasoning_levels;
    if (Array.isArray(levels)) {
      for (const lv of levels) {
        if (!lv || typeof lv !== "object") continue;
        const effort = String(
          (lv as { effort?: string; id?: string }).effort ??
            (lv as { id?: string }).id ??
            "",
        ).trim();
        if (!effort || reasoningMap.has(effort)) continue;
        reasoningMap.set(effort, {
          id: effort,
          name: effort,
          description:
            typeof (lv as { description?: string }).description === "string"
              ? (lv as { description: string }).description
              : undefined,
        });
      }
    }
    if (!defaultReasoning && typeof row.default_reasoning_level === "string") {
      defaultReasoning = row.default_reasoning_level;
    }
  }

  if (!defaultModel && models[0]) defaultModel = models[0].id;
  return {
    models,
    reasoningLevels: [...reasoningMap.values()],
    defaultModel,
    defaultReasoning,
  };
}

export async function fetchGrokModels(
  command = "grok",
): Promise<AgentCatalog> {
  const { code, stdout, stderr } = await runCapture(command, ["models"]);
  const parsed = parseGrokModelsOutput(stdout + "\n" + stderr);
  if (!parsed.models.length) {
    return {
      agentId: "grok",
      models: [],
      reasoningLevels: [],
      options: [],
      fetchedAt: new Date().toISOString(),
      source: "none",
      error:
        code === 0
          ? "No models parsed from grok models"
          : `grok models failed: ${stderr || stdout || code}`,
    };
  }
  return {
    agentId: "grok",
    models: parsed.models,
    reasoningLevels: [],
    defaultModel: parsed.defaultModel,
    options: [
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: parsed.defaultModel ?? null,
        options: parsed.models,
        source: "cli",
      },
    ],
    fetchedAt: new Date().toISOString(),
    source: "cli",
  };
}

export async function fetchCodexModels(
  command = "codex",
): Promise<AgentCatalog> {
  const { code, stdout, stderr } = await runCapture(command, [
    "debug",
    "models",
  ]);
  const raw = stdout.trim() || stderr.trim();
  const parsed = parseCodexModelsJson(raw);
  if (!parsed.models.length) {
    return {
      agentId: "codex",
      models: [],
      reasoningLevels: [],
      options: [],
      fetchedAt: new Date().toISOString(),
      source: "none",
      error:
        code === 0
          ? "No models in codex debug models"
          : `codex debug models failed: ${stderr || stdout || code}`,
    };
  }
  const options: AgentOptionDescriptor[] = [
    {
      id: "model",
      name: "Model",
      category: "model",
      type: "select",
      currentValue: parsed.defaultModel ?? null,
      options: parsed.models,
      source: "cli",
    },
  ];
  if (parsed.reasoningLevels.length) {
    options.push({
      id: "thought_level",
      name: "Reasoning / thinking level",
      category: "thought_level",
      type: "select",
      currentValue: parsed.defaultReasoning ?? null,
      options: parsed.reasoningLevels,
      source: "cli",
    });
  }
  return {
    agentId: "codex",
    models: parsed.models,
    reasoningLevels: parsed.reasoningLevels,
    defaultModel: parsed.defaultModel,
    defaultReasoning: parsed.defaultReasoning,
    options,
    fetchedAt: new Date().toISOString(),
    source: "cli",
  };
}

/**
 * Normalize ACP session config options into AgentOptionDescriptor[].
 * Accepts the raw array from session/new or agent capabilities.
 */
export function parseAcpConfigOptions(raw: unknown): AgentOptionDescriptor[] {
  if (!Array.isArray(raw)) return [];
  const out: AgentOptionDescriptor[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const id = String(o.id ?? o.name ?? "").trim();
    if (!id) continue;
    const typeRaw = String(o.type ?? "select").toLowerCase();
    const type: AgentOptionDescriptor["type"] =
      typeRaw === "boolean" || typeRaw === "bool"
        ? "boolean"
        : typeRaw === "text" || typeRaw === "string"
          ? "text"
          : "select";
    const options: ModelChoice[] = [];
    const opts = o.options ?? o.choices ?? o.values;
    if (Array.isArray(opts)) {
      for (const c of opts) {
        if (typeof c === "string") {
          options.push({ id: c, name: c });
        } else if (c && typeof c === "object") {
          const co = c as Record<string, unknown>;
          const cid = String(co.value ?? co.id ?? co.slug ?? "").trim();
          if (!cid) continue;
          options.push({
            id: cid,
            name: String(co.name ?? co.display_name ?? cid),
            description:
              typeof co.description === "string" ? co.description : undefined,
          });
        }
      }
    }
    out.push({
      id,
      name: String(o.name ?? o.title ?? id),
      category: typeof o.category === "string" ? o.category : undefined,
      type,
      currentValue: (o.currentValue ?? o.value ?? null) as SessionOptionValue,
      options: options.length ? options : undefined,
      source: "acp",
    });
  }
  return out;
}

/** Fetch catalog for a known agent profile (CLI fallback + ACP merge later). */
export async function fetchAgentCatalog(
  profile: AgentProfile,
): Promise<AgentCatalog> {
  const id = profile.id;
  // Builtin heuristics by id first
  if (id === "grok" || /grok/i.test(profile.command)) {
    const cmd = profile.command.includes(" ")
      ? "grok"
      : profile.command || "grok";
    // If command is node path, use "grok" from PATH for models subcommand
    const modelCmd =
      cmd.endsWith("node") || cmd.includes("node") ? "grok" : cmd;
    return fetchGrokModels(modelCmd);
  }
  if (id === "codex" || /codex/i.test(profile.command + profile.args.join(" "))) {
    return fetchCodexModels("codex");
  }
  return {
    agentId: id,
    models: [],
    reasoningLevels: [],
    options: [],
    fetchedAt: new Date().toISOString(),
    source: "none",
    error: "No model catalog provider for this agent; use ACP probe options if available",
  };
}

/**
 * Apply saved configDefaults onto launch recipe (CLI flags).
 * Grok: insert `-m <model>` before `agent`.
 * Codex: append `-c model=...` and reasoning effort.
 */
export function applyConfigDefaultsToLaunch(
  profile: Pick<AgentProfile, "id" | "command" | "args" | "env" | "configDefaults">,
): { command: string; args: string[]; env?: Record<string, string> } {
  const defaults = profile.configDefaults ?? {};
  const model =
    typeof defaults.model === "string" ? defaults.model.trim() : "";
  const thought =
    typeof defaults.thought_level === "string"
      ? defaults.thought_level.trim()
      : typeof defaults.model_reasoning_effort === "string"
        ? String(defaults.model_reasoning_effort).trim()
        : "";

  let args = [...(profile.args ?? [])];
  const env = profile.env ? { ...profile.env } : undefined;
  const id = profile.id;

  if (id === "grok" || args.includes("agent")) {
    // Remove existing -m / --model pairs
    const cleaned: string[] = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "-m" || args[i] === "--model") {
        i++; // skip value
        continue;
      }
      cleaned.push(args[i]!);
    }
    args = cleaned;
    if (model) {
      // Prefer: --no-auto-update -m MODEL agent stdio
      const agentIdx = args.indexOf("agent");
      if (agentIdx >= 0) {
        args.splice(agentIdx, 0, "-m", model);
      } else {
        args.unshift("-m", model);
      }
    }
  }

  if (id === "codex" || /codex-acp|codex/i.test(profile.command + args.join(" "))) {
    // Strip prior -c model= / reasoning overrides we may have injected
    const cleaned: string[] = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "-c" || args[i] === "--config") {
        const val = args[i + 1] ?? "";
        if (
          /^model\s*=/.test(val) ||
          /^model_reasoning_effort\s*=/.test(val)
        ) {
          i++;
          continue;
        }
      }
      cleaned.push(args[i]!);
    }
    args = cleaned;
    if (model) {
      args.push("-c", `model=${JSON.stringify(model)}`);
    }
    if (thought) {
      args.push("-c", `model_reasoning_effort=${JSON.stringify(thought)}`);
    }
  }

  return { command: profile.command, args, env };
}
