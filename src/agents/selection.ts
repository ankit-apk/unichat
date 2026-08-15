import type {
  AgentConfig,
  AgentProfile,
  AgentSelection,
  AppSettings,
  SessionOptionValue,
} from "../types.js";
import { profileToAgentConfig } from "../settings/store.js";

function clean(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function profileModelDefault(profile: AgentProfile): string | undefined {
  const modelOption = profile.catalog?.options.find(
    (option) => option.category === "model" || option.id === "model",
  );
  return (
    clean(profile.configDefaults?.[modelOption?.id ?? "model"]) ??
    clean(profile.configDefaults?.model) ??
    clean(modelOption?.currentValue) ??
    clean(profile.catalog?.defaultModel) ??
    clean(profile.catalog?.models.find((model) => model.default)?.id) ??
    clean(profile.catalog?.models[0]?.id)
  );
}

function profileReasoningDefault(profile: AgentProfile): string | undefined {
  const option = profile.catalog?.options.find(
    (item) =>
      item.category === "thought_level" ||
      item.id === "thought_level" ||
      item.id === "model_reasoning_effort" ||
      item.id.includes("reason"),
  );
  return (
    clean(profile.configDefaults?.[option?.id ?? "thought_level"]) ??
    clean(profile.configDefaults?.thought_level) ??
    clean(profile.configDefaults?.model_reasoning_effort) ??
    clean(option?.currentValue) ??
    clean(profile.catalog?.defaultReasoning) ??
    clean(profile.catalog?.reasoningLevels.find((level) => level.default)?.id)
  );
}

/** Conversation default derived from the pipeline and the profile defaults. */
export function defaultAgentSelection(
  settings: AppSettings,
  seat: "proposer" | "reviewer",
): AgentSelection | null {
  const agentId =
    seat === "proposer"
      ? settings.pipeline.editorAgentId
      : settings.pipeline.reviewerAgentId;
  if (!agentId) return null;
  const profile = settings.agents.find((a) => a.id === agentId && a.enabled);
  if (!profile) return { agentId };
  return {
    agentId,
    model: profileModelDefault(profile),
    reasoning: profileReasoningDefault(profile),
  };
}

/** Validate and normalize an API/UI seat selection. */
export function normalizeAgentSelection(
  settings: AppSettings,
  selection: AgentSelection | null | undefined,
  seat: "proposer" | "reviewer",
): AgentSelection | null {
  const fallback = defaultAgentSelection(settings, seat);
  if (selection === null && seat === "reviewer") return null;
  const candidate = selection ?? fallback;
  if (!candidate?.agentId) return null;
  const profile = settings.agents.find(
    (a) => a.id === candidate.agentId && a.enabled,
  );
  if (!profile) {
    throw new Error(
      `${seat === "proposer" ? "Proposer" : "Reviewer"} agent "${candidate.agentId}" is missing or disabled`,
    );
  }
  return {
    agentId: profile.id,
    model: clean(candidate.model) ?? profileModelDefault(profile),
    reasoning:
      clean(candidate.reasoning) ?? profileReasoningDefault(profile),
  };
}

function withSelectionDefaults(
  profile: AgentProfile,
  selection: AgentSelection,
): AgentProfile {
  const configDefaults: Record<string, SessionOptionValue> = {
    ...(profile.configDefaults ?? {}),
  };
  const catalogOptions = profile.catalog?.options ?? [];
  const modelOptionId =
    catalogOptions.find(
      (option) => option.category === "model" || option.id === "model",
    )?.id ?? "model";
  if (selection.model) configDefaults[modelOptionId] = selection.model;
  if (selection.reasoning) {
    const reasoningOptionId =
      catalogOptions.find(
        (option) =>
          option.category === "thought_level" ||
          option.id === "thought_level" ||
          option.id === "model_reasoning_effort" ||
          option.id.includes("reason"),
      )?.id ?? "model_reasoning_effort";
    configDefaults[reasoningOptionId] = selection.reasoning;
  }
  return { ...profile, configDefaults };
}

function launchAlreadyApplies(agent: AgentConfig, configId: string): boolean {
  const args = agent.args;
  if (configId === "model") {
    return (
      args.includes("-m") ||
      args.includes("--model") ||
      args.some((arg) => /^model=/.test(arg))
    );
  }
  if (configId === "thought_level" || configId.includes("reason")) {
    return args.some((arg) => /^model_reasoning_effort=/.test(arg));
  }
  return false;
}

/** Resolve a persisted seat into a safe, role-specific launch config. */
export function resolveAgentSelection(
  settings: AppSettings,
  selection: AgentSelection,
  role: "primary" | "reviewer",
): AgentConfig {
  const profile = settings.agents.find(
    (agent) => agent.id === selection.agentId && agent.enabled,
  );
  if (!profile) {
    throw new Error(`Agent "${selection.agentId}" is missing or disabled`);
  }
  const effective = withSelectionDefaults(profile, selection);
  const agent = profileToAgentConfig(effective, role);
  const required: string[] = [];
  if (selection.model) {
    const id =
      profile.catalog?.options.find(
        (option) => option.category === "model" || option.id === "model",
      )?.id ?? "model";
    if (!launchAlreadyApplies(agent, id)) required.push(id);
  }
  if (selection.reasoning) {
    const id =
      profile.catalog?.options.find(
        (option) =>
          option.category === "thought_level" ||
          option.id === "thought_level" ||
          option.id === "model_reasoning_effort" ||
          option.id.includes("reason"),
      )?.id ?? "model_reasoning_effort";
    if (!launchAlreadyApplies(agent, id)) required.push(id);
  }
  agent.requiredSessionConfig = required;
  return agent;
}

export function agentSelectionLabel(
  settings: AppSettings,
  selection: AgentSelection | null | undefined,
): string {
  if (!selection) return "No reviewer";
  const profile = settings.agents.find((agent) => agent.id === selection.agentId);
  const name = profile?.name || selection.agentId;
  return selection.model ? `${name} · ${selection.model}` : name;
}
