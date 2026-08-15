import { describe, expect, it } from "vitest";
import {
  applyConfigDefaultsToLaunch,
  parseAcpConfigOptions,
  parseCodexModelsJson,
  parseGrokModelsOutput,
} from "./models.js";

describe("parseGrokModelsOutput", () => {
  it("parses default and available models", () => {
    const text = `
You are logged in with grok.com.

Default model: grok-4.5

Available models:
  * grok-4.5 (default)
  * grok-4
`;
    const r = parseGrokModelsOutput(text);
    expect(r.defaultModel).toBe("grok-4.5");
    expect(r.models.map((m) => m.id)).toEqual(["grok-4.5", "grok-4"]);
    expect(r.models[0]?.default).toBe(true);
  });

  it("parses dash-prefixed non-default models (grok 1.0.4+)", () => {
    const text = `
You are logged in with grok.com.

Default model: grok-4.6

Available models:
  * grok-4.6 (default)
  - grok-4.5
`;
    const r = parseGrokModelsOutput(text);
    expect(r.defaultModel).toBe("grok-4.6");
    expect(r.models.map((m) => m.id)).toEqual(["grok-4.6", "grok-4.5"]);
    expect(r.models[0]?.default).toBe(true);
    expect(r.models[1]?.default).toBeFalsy();
  });
});

describe("parseCodexModelsJson", () => {
  it("parses model catalog and reasoning levels", () => {
    const raw = JSON.stringify({
      models: [
        {
          slug: "gpt-5.6-sol",
          display_name: "GPT-5.6-Sol",
          description: "Frontier",
          default_reasoning_level: "low",
          supported_reasoning_levels: [
            { effort: "low", description: "Fast" },
            { effort: "high", description: "Deep" },
          ],
          visibility: "list",
          priority: 1,
        },
      ],
    });
    const r = parseCodexModelsJson(raw);
    expect(r.models[0]?.id).toBe("gpt-5.6-sol");
    expect(r.defaultModel).toBe("gpt-5.6-sol");
    expect(r.reasoningLevels.map((x) => x.id)).toEqual(["low", "high"]);
    expect(r.defaultReasoning).toBe("low");
  });
});

describe("parseAcpConfigOptions", () => {
  it("reads select options", () => {
    const opts = parseAcpConfigOptions([
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: "a",
        options: [
          { value: "a", name: "A" },
          { value: "b", name: "B" },
        ],
      },
    ]);
    expect(opts[0]?.options?.map((o) => o.id)).toEqual(["a", "b"]);
  });
});

describe("applyConfigDefaultsToLaunch", () => {
  it("injects grok -m before agent", () => {
    const r = applyConfigDefaultsToLaunch({
      id: "grok",
      command: "grok",
      args: ["--no-auto-update", "agent", "stdio"],
      configDefaults: { model: "grok-4.5" },
    });
    expect(r.args).toEqual([
      "--no-auto-update",
      "-m",
      "grok-4.5",
      "agent",
      "stdio",
    ]);
  });

  it("injects codex -c model and reasoning", () => {
    const r = applyConfigDefaultsToLaunch({
      id: "codex",
      command: "codex-acp",
      args: [],
      configDefaults: { model: "gpt-5.6-sol", thought_level: "high" },
    });
    expect(r.args).toContain("-c");
    expect(r.args.some((a) => a.includes("gpt-5.6-sol"))).toBe(true);
    expect(r.args.some((a) => a.includes("high"))).toBe(true);
  });
});
