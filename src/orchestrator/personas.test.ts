import { describe, expect, it } from "vitest";
import {
  defaultExamplePersonas,
  defaultExampleWorkflow,
  defaultExampleWorkflows,
  defaultDualReviewWorkflow,
  workflowJobLabel,
  workflowSafetyError,
  recipeCastLine,
  RECIPE_TEMPLATES,
  instantiateRecipeTemplate,
  castTimelineFromEvents,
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
  it("seeds example personas and D034 recipes", () => {
    const personas = defaultExamplePersonas(agents);
    expect(personas.length).toBeGreaterThanOrEqual(2);
    expect(personas.some((p) => p.name === "David")).toBe(true);
    expect(personas.some((p) => p.agentId === "codex")).toBe(true);
    const careful = defaultExampleWorkflow();
    expect(careful.steps.length).toBe(2);
    expect(careful.steps[0]!.job).toBe("edit");
    expect(careful.steps[1]!.job).toBe("review");
    expect(workflowSafetyError(careful)).toBeNull();
    const dual = defaultDualReviewWorkflow();
    expect(dual.steps.length).toBe(3);
    expect(dual.steps[1]!.awaitApproval).toBe(true);
    const pack = defaultExampleWorkflows(personas);
    expect(pack.length).toBeGreaterThanOrEqual(4);
    expect(pack.some((w) => w.id === "wf_dual_review")).toBe(true);
    expect(pack.some((w) => /plan.?approve|plan_approve/i.test(w.id))).toBe(
      true,
    );
    for (const w of pack) {
      expect(workflowSafetyError(w)).toBeNull();
    }
  });

  it("labels jobs for UI", () => {
    expect(workflowJobLabel("review")).toContain("Review");
    expect(workflowJobLabel("edit")).toContain("Change");
  });

  it("requires concrete review after the final write-capable step", () => {
    const now = new Date().toISOString();
    expect(
      workflowSafetyError({
        id: "unsafe",
        name: "Unsafe change",
        steps: [{ id: "s1", personaId: "p1", agentId: "grok", job: "edit" }],
        createdAt: now,
        updatedAt: now,
      }),
    ).toMatch(/no concrete code review/i);

    expect(
      workflowSafetyError({
        id: "stale-review",
        name: "Review then edit",
        steps: [
          { id: "s1", personaId: "p2", agentId: "codex", job: "review" },
          { id: "s2", personaId: "p1", agentId: "grok", job: "edit" },
        ],
        createdAt: now,
        updatedAt: now,
      }),
    ).toMatch(/after its final write-capable step/i);

    expect(workflowSafetyError(defaultDualReviewWorkflow())).toBeNull();
    expect(
      workflowSafetyError({
        id: "read-only",
        name: "Plan and critique",
        steps: [
          { id: "s1", personaId: "p1", agentId: "grok", job: "plan" },
          {
            id: "s2",
            personaId: "p2",
            agentId: "codex",
            job: "review_plan",
          },
        ],
        createdAt: now,
        updatedAt: now,
      }),
    ).toBeNull();
  });

  it("instantiates templates onto personas", () => {
    const personas = defaultExamplePersonas(agents);
    const tpl = RECIPE_TEMPLATES.find((t) => t.id === "careful_change")!;
    const wf = instantiateRecipeTemplate(tpl, personas);
    expect(wf.steps).toHaveLength(2);
    expect(workflowSafetyError(wf)).toBeNull();
    expect(recipeCastLine(wf, personas)).toMatch(/→/);
  });

  it("builds cast timeline from workflow_step events", () => {
    const rows = castTimelineFromEvents(
      [
        {
          kind: "workflow_step",
          payload: {
            stepIndex: 0,
            totalSteps: 2,
            persona: { name: "David" },
            step: { label: "Change code", job: "edit" },
          },
        },
        {
          kind: "workflow_step",
          payload: {
            stepIndex: 1,
            totalSteps: 2,
            persona: { name: "Lucy" },
            step: { label: "Review code", job: "review" },
          },
        },
        { kind: "awaiting_approval", summary: "ready" },
      ],
      { running: false },
    );
    expect(rows.some((r) => /David/.test(r.label))).toBe(true);
    expect(rows.some((r) => /Final verification/.test(r.label))).toBe(true);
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
        {
          id: "s1",
          personaId: "p1",
          agentId: "codex",
          job: "review",
        },
        persona,
      ),
    ).toBe("reviewer");
  });

  it("maps persona to agent config", () => {
    const settings = {
      agents,
      personas: defaultExamplePersonas(agents),
      pipeline: {} as AppSettings["pipeline"],
      updatedAt: "",
    } as AppSettings;
    const persona = settings.personas![0]!;
    const { agent } = personaToAgentConfig(settings, persona, "primary");
    expect(agent.name).toContain(persona.name);
  });
});
