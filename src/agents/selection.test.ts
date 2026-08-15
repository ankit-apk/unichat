import { describe, expect, it } from "vitest";
import { defaultSettings } from "../settings/store.js";
import {
  defaultAgentSelection,
  normalizeAgentSelection,
  resolveAgentSelection,
} from "./selection.js";
import { agentConfigKey } from "../orchestrator/session_pool.js";

describe("agent seat selection", () => {
  it("allows either builtin profile to fill either seat", () => {
    const settings = defaultSettings();
    const codex = normalizeAgentSelection(
      settings,
      { agentId: "codex", model: "gpt-example" },
      "proposer",
    )!;
    const config = resolveAgentSelection(settings, codex, "primary");

    expect(config.role).toBe("primary");
    expect(config.env?.INITIAL_AGENT_MODE).toBeUndefined();
    expect(config.args.join(" ")).toContain("model=");
  });

  it("uses profile defaults and changes session identity with the model", () => {
    const settings = defaultSettings();
    const fallback = defaultAgentSelection(settings, "proposer")!;
    expect(fallback.agentId).toBe("grok");

    const a = resolveAgentSelection(
      settings,
      { agentId: "grok", model: "model-a" },
      "primary",
    );
    const b = resolveAgentSelection(
      settings,
      { agentId: "grok", model: "model-b" },
      "primary",
    );
    expect(agentConfigKey(a)).not.toBe(agentConfigKey(b));
  });

  it("supports an explicit no-reviewer selection", () => {
    const settings = defaultSettings();
    expect(normalizeAgentSelection(settings, null, "reviewer")).toBeNull();
  });

  it("maps a third-party ACP model category to its real session option", () => {
    const settings = defaultSettings();
    settings.agents.push({
      id: "other-acp",
      name: "Other ACP",
      source: "user",
      enabled: true,
      rolesAllowed: ["primary", "reviewer"],
      command: "other-acp",
      args: [],
      configDefaults: {},
      catalog: {
        fetchedAt: new Date().toISOString(),
        source: "acp",
        models: [{ id: "model-x", name: "Model X" }],
        reasoningLevels: [],
        options: [
          {
            id: "llm",
            name: "LLM",
            category: "model",
            type: "select",
            options: [{ id: "model-x", name: "Model X" }],
          },
        ],
      },
    });

    const config = resolveAgentSelection(
      settings,
      { agentId: "other-acp", model: "model-x" },
      "primary",
    );
    expect(config.sessionConfig?.llm).toBe("model-x");
    expect(config.requiredSessionConfig).toEqual(["llm"]);
  });

  it("materializes the effective catalog default into a persisted seat", () => {
    const settings = defaultSettings();
    const grok = settings.agents.find((agent) => agent.id === "grok")!;
    grok.catalog = {
      fetchedAt: new Date().toISOString(),
      source: "acp",
      models: [{ id: "catalog-default", name: "Catalog default" }],
      reasoningLevels: [],
      options: [],
    };
    expect(
      normalizeAgentSelection(
        settings,
        { agentId: "grok" },
        "proposer",
      )?.model,
    ).toBe("catalog-default");
  });
});
