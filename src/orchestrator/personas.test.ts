import { describe, expect, it } from "vitest";
import {
  defaultExamplePersonas,
  defaultExampleWorkflow,
  defaultExampleWorkflows,
  defaultDualReviewWorkflow,
  workflowJobLabel,
  roleForStep,
  wrapWithPersona,
  personaToAgentConfig,
} from "./personas.js";
import type { AgentProfile, AppSettings, Persona } from "../types.js";

const agents: AgentProfile[] = [
  {
    id: "grok",
    name: "Grok Build",
    source: "builtin",
    enabled: true,
    rolesAllowed: ["primary", "reviewer"],
    command: "grok",
    args: [],
    configDefaults: {},
  },
  {
    id: "codex",
    name: "Codex",
    source: "builtin",
    enabled: true,
    rolesAllowed: ["reviewer"],
    command: "codex-acp",
    args: [],
    configDefaults: {},
  },
];

describe("personas", () => {
  it("seeds example personas and workflow", () => {
    const personas = defaultExamplePersonas(agents);
    expect(personas.length).toBeGreaterThanOrEqual(2);
    expect(personas.some((p) => p.name === "David")).toBe(true);
    expect(personas.some((p) => p.agentId === "codex")).toBe(true);
    const wf = defaultExampleWorkflow();
    expect(wf.steps.length).toBe(4);
    expect(wf.steps[0]!.job).toBe("edit");
    expect(wf.steps[1]!.job).toBe("review");
    const dual = defaultDualReviewWorkflow();
    expect(dual.steps.length).toBe(3);
    expect(dual.steps[1]!.awaitApproval).toBe(true);
    const pack = defaultExampleWorkflows(personas);
    expect(pack.length).toBeGreaterThanOrEqual(2);
    expect(pack.some((w) => w.id === "wf_dual_review")).toBe(true);
  });

  it("labels jobs for UI", () => {
    expect(workflowJobLabel("review")).toContain("Review");
    expect(workflowJobLabel("edit")).toContain("Edit");
  });

  it("wraps prompts with persona system text", () => {
    const persona: Persona = {
      id: "p1",
      name: "David",
      agentId: "grok",
      systemPrompt: "You are David.",
      access: "read-write",
      createdAt: "",
      updatedAt: "",
    };
    const text = wrapWithPersona(
      persona,
      {
        id: "s1",
        personaId: "p1",
        agentId: "grok",
        job: "edit",
        label: "Propose",
      },
      "User: fix bug",
    );
    expect(text).toContain("[PERSONA: David]");
    expect(text).toContain("You are David.");
    expect(text).toContain("Propose");
    expect(text).toContain("User: fix bug");
  });

  it("picks RO role for review jobs", () => {
    const persona: Persona = {
      id: "p1",
      name: "Lucy",
      agentId: "codex",
      systemPrompt: "strict",
      access: "read-write",
      createdAt: "",
      updatedAt: "",
    };
    expect(
      roleForStep(
        { id: "s", personaId: "p1", agentId: "codex", job: "review" },
        persona,
      ),
    ).toBe("reviewer");
    expect(
      roleForStep(
        { id: "s", personaId: "p1", agentId: "grok", job: "edit" },
        persona,
      ),
    ).toBe("primary");
  });

  it("resolves persona to agent config with step CLI override", () => {
    const settings = {
      agents,
      pipeline: {} as AppSettings["pipeline"],
      personas: [],
      workflows: [],
      updatedAt: "",
    } as AppSettings;
    const persona: Persona = {
      id: "p1",
      name: "David",
      agentId: "grok",
      systemPrompt: "x",
      createdAt: "",
      updatedAt: "",
    };
    const { agent } = personaToAgentConfig(settings, persona, "primary");
    expect(agent.id).toBe("grok");
    expect(agent.name).toContain("David");
    const { agent: viaCodex } = personaToAgentConfig(
      settings,
      persona,
      "reviewer",
      "codex",
    );
    expect(viaCodex.id).toBe("codex");
    expect(viaCodex.name).toMatch(/David.*Codex/i);
  });
});
