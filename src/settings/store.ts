/**
 * Load/patch AppSettings (settings.json under dataRoot).
 * Merges builtin agent profiles with user overrides and pipeline role assignment.
 */
import path from "node:path";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type {
  AgentConfig,
  AgentProfile,
  AppSettings,
  Persona,
  PipelineSettings,
  SessionOptionValue,
  Workflow,
} from "../types.js";
import { defaultAgents } from "../acp/registry.js";
import { applyConfigDefaultsToLaunch } from "../agents/models.js";
import {
  defaultExamplePersonas,
  defaultExampleWorkflows,
  workflowSafetyError,
} from "../orchestrator/personas.js";

const SETTINGS_FILE = "settings.json";

function builtinProfiles(): AgentProfile[] {
  return defaultAgents().map((a) => ({
    id: a.id,
    name: a.name,
    source: "builtin" as const,
    enabled: true,
    rolesAllowed:
      a.role === "reviewer"
        ? (["reviewer"] as Array<"primary" | "reviewer">)
        : a.role === "primary"
          ? (["primary"] as Array<"primary" | "reviewer">)
          : (["primary", "reviewer"] as Array<"primary" | "reviewer">),
    command: a.command,
    args: [...a.args],
    env: a.env ? { ...a.env } : undefined,
    configDefaults: {},
  }));
}

export function defaultSettings(): AppSettings {
  const agents = builtinProfiles();
  // Grok may fill either slot if user prefers; defaults match product.
  const grok = agents.find((a) => a.id === "grok");
  if (grok && !grok.rolesAllowed.includes("reviewer")) {
    grok.rolesAllowed = ["primary", "reviewer"];
  }
  const codex = agents.find((a) => a.id === "codex");
  if (codex && !codex.rolesAllowed.includes("primary")) {
    // keep reviewer-focused; still allow listing as primary if user insists later
  }
  const personas = defaultExamplePersonas(agents);
  const workflows = defaultExampleWorkflows(personas);
  return {
    pipeline: {
      editorAgentId: "grok",
      reviewerAgentId: "codex",
      maxRounds: 5,
      autoApplyDefault: false,
      defaultTestCommand: "",
      defaultBaselineMode: "include_local",
      defaultFolder: "",
      defaultMode: "auto",
      skipReviewDefault: false,
      autoApprovePermissions: false,
      notificationSounds: true,
      clarifyFirst: false,
      reviewPlanWithSecondAgent: true,
      reviewAskWithSecondAgent: false,
      useSecondHarness: true,
      defaultWorkflowId: null,
    },
    agents,
    personas,
    workflows,
    updatedAt: new Date().toISOString(),
  };
}

function settingsPath(dataRoot: string): string {
  return path.join(dataRoot, SETTINGS_FILE);
}

function mergeBuiltin(saved: AppSettings): AppSettings {
  const builtins = builtinProfiles();
  const savedAgents = Array.isArray(saved?.agents) ? saved.agents : [];
  const byId = new Map(savedAgents.map((a) => [a.id, a]));
  const agents: AgentProfile[] = [];

  for (const b of builtins) {
    const prev = byId.get(b.id);
    if (!prev) {
      agents.push(b);
      continue;
    }
    // Preserve user toggles/defaults; refresh launch from builtin unless user source.
    agents.push({
      ...b,
      enabled: prev.enabled !== false,
      configDefaults: prev.configDefaults ?? {},
      lastProbe: prev.lastProbe,
      catalog: prev.catalog,
      // Allow user overrides of command path via saved profile
      command: prev.command || b.command,
      args: prev.args?.length ? prev.args : b.args,
      env: prev.env ?? b.env,
      rolesAllowed: prev.rolesAllowed?.length ? prev.rolesAllowed : b.rolesAllowed,
    });
    byId.delete(b.id);
  }
  // User-added agents
  for (const a of byId.values()) {
    if (a.source === "user") agents.push(a);
  }

  // Always surface at least builtins (never empty Agents UI).
  if (!agents.length) agents.push(...builtins);

  const pipeline: PipelineSettings = {
    ...defaultSettings().pipeline,
    ...(saved?.pipeline ?? {}),
  };
  let personas: Persona[] = Array.isArray(saved?.personas)
    ? saved.personas
    : [];
  let workflows: Workflow[] = Array.isArray(saved?.workflows)
    ? saved.workflows
    : [];
  // First-run seed when upgrading old settings.json without personas
  if (!personas.length && !saved?.personas) {
    personas = defaultExamplePersonas(agents);
    if (!workflows.length) {
      workflows = defaultExampleWorkflows(personas);
    }
  }
  return {
    pipeline,
    agents,
    personas,
    workflows,
    updatedAt: saved?.updatedAt || new Date().toISOString(),
  };
}

export function loadSettings(dataRoot: string): AppSettings {
  mkdirSync(dataRoot, { recursive: true });
  const file = settingsPath(dataRoot);
  if (!existsSync(file)) {
    const fresh = defaultSettings();
    saveSettings(dataRoot, fresh);
    return fresh;
  }
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as AppSettings;
    return mergeBuiltin(raw);
  } catch {
    return defaultSettings();
  }
}

export function saveSettings(dataRoot: string, settings: AppSettings): AppSettings {
  for (const workflow of settings.workflows ?? []) {
    const safetyError = workflowSafetyError(workflow);
    if (safetyError) throw new Error(safetyError);
  }
  mkdirSync(dataRoot, { recursive: true });
  const next: AppSettings = {
    ...settings,
    updatedAt: new Date().toISOString(),
  };
  writeFileSync(settingsPath(dataRoot), JSON.stringify(next, null, 2), "utf8");
  return next;
}

export function patchSettings(
  dataRoot: string,
  patch: Partial<{
    pipeline: Partial<PipelineSettings>;
    agents: AgentProfile[];
    personas: Persona[];
    workflows: Workflow[];
  }>,
): AppSettings {
  const current = loadSettings(dataRoot);
  const next: AppSettings = {
    pipeline: { ...current.pipeline, ...(patch.pipeline ?? {}) },
    agents: patch.agents ?? current.agents,
    personas: patch.personas ?? current.personas ?? [],
    workflows: patch.workflows ?? current.workflows ?? [],
    updatedAt: new Date().toISOString(),
  };
  return saveSettings(dataRoot, next);
}

export function profileToAgentConfig(
  profile: AgentProfile,
  role: "primary" | "reviewer",
): AgentConfig {
  const launched = applyConfigDefaultsToLaunch(profile);
  return {
    id: profile.id,
    name: profile.name,
    command: launched.command,
    args: launched.args,
    role,
    env: launched.env,
  };
}

export function resolvePipelineAgents(settings: AppSettings): {
  editor: AgentConfig;
  reviewer: AgentConfig | null;
  editorDefaults: Record<string, SessionOptionValue>;
  reviewerDefaults: Record<string, SessionOptionValue>;
} {
  const editorProfile = settings.agents.find(
    (a) => a.id === settings.pipeline.editorAgentId && a.enabled,
  );
  if (!editorProfile) {
    throw new Error(
      `Editor agent "${settings.pipeline.editorAgentId}" is missing or disabled`,
    );
  }
  let reviewer: AgentConfig | null = null;
  let reviewerDefaults: Record<string, SessionOptionValue> = {};
  if (settings.pipeline.reviewerAgentId) {
    const rp = settings.agents.find(
      (a) => a.id === settings.pipeline.reviewerAgentId && a.enabled,
    );
    if (rp) {
      reviewer = profileToAgentConfig(rp, "reviewer");
      reviewerDefaults = rp.configDefaults ?? {};
    }
  }
  return {
    editor: profileToAgentConfig(editorProfile, "primary"),
    reviewer,
    editorDefaults: editorProfile.configDefaults ?? {},
    reviewerDefaults,
  };
}
