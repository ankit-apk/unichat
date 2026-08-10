/**
 * Persona helpers: resolve named cast members to launch configs and prompt wrappers.
 * Personas are prompt-layer only — not a security boundary.
 */
import type {
  AgentConfig,
  AgentProfile,
  AppSettings,
  Persona,
  SessionOptionValue,
  Workflow,
  WorkflowStep,
  WorkflowStepJob,
} from "../types.js";
import { profileToAgentConfig } from "../settings/store.js";
import { wrapProductPrompt } from "./agent_context/index.js";

export function listPersonas(settings: AppSettings): Persona[] {
  return Array.isArray(settings.personas) ? settings.personas : [];
}

export function listWorkflows(settings: AppSettings): Workflow[] {
  return Array.isArray(settings.workflows) ? settings.workflows : [];
}

export function getPersona(
  settings: AppSettings,
  personaId: string,
): Persona | undefined {
  return listPersonas(settings).find((p) => p.id === personaId);
}

export function getWorkflow(
  settings: AppSettings,
  workflowId: string,
): Workflow | undefined {
  return listWorkflows(settings).find((w) => w.id === workflowId);
}

/**
 * Map persona → AgentConfig. Role is primary for RW jobs, reviewer for RO.
 * @param agentIdOverride — step-level CLI (preferred over persona.agentId)
 */
export function personaToAgentConfig(
  settings: AppSettings,
  persona: Persona,
  role: "primary" | "reviewer",
  agentIdOverride?: string,
): { agent: AgentConfig; configDefaults: Record<string, SessionOptionValue> } {
  const agentId = (agentIdOverride || persona.agentId || "").trim();
  if (!agentId) {
    throw new Error(
      `Persona "${persona.name}" has no CLI selected — set agentId on the workflow step or persona`,
    );
  }
  const profile = settings.agents.find((a) => a.id === agentId && a.enabled);
  if (!profile) {
    throw new Error(
      `CLI/agent "${agentId}" for persona "${persona.name}" is missing or disabled`,
    );
  }
  const agent = profileToAgentConfig(profile, role);
  // Surface persona name + CLI in UI/timeline
  agent.name = `${persona.name} · ${profile.name}`;
  const configDefaults = {
    ...(profile.configDefaults ?? {}),
    ...(persona.configDefaults ?? {}),
  };
  return { agent, configDefaults };
}

/** Effective CLI for a step: step.agentId, else persona default. */
export function stepAgentId(step: WorkflowStep, persona: Persona): string {
  return (step.agentId || persona.agentId || "").trim();
}

/** Role hint from job + persona.access */
export function roleForStep(
  step: WorkflowStep,
  persona: Persona,
): "primary" | "reviewer" {
  if (
    step.job === "edit" ||
    step.job === "implement" ||
    step.job === "custom"
  ) {
    if (persona.access === "read-only") return "reviewer";
    return "primary";
  }
  // ask, plan, review, review_plan → RO by default
  return "reviewer";
}

export function wrapWithPersona(
  persona: Persona,
  step: WorkflowStep,
  body: string,
  opts?: { userIntent?: string },
): string {
  const jobLabel = step.label || step.job.replace(/_/g, " ");
  const extra = step.instructions?.trim()
    ? `\nStep instructions:\n${step.instructions.trim()}\n`
    : "";
  const taskBody =
    `Your job for this step: ${jobLabel} (${step.job}).\n` +
    extra +
    `\n${body}`;
  return wrapProductPrompt({
    mode: "workflow",
    job: step.job,
    userIntent: opts?.userIntent || "",
    taskBody,
    personaStyle: `[PERSONA: ${persona.name}]\n${persona.systemPrompt.trim()}`,
  });
}

export function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Seed examples only when user has zero personas (first-run UX). */
export function defaultExamplePersonas(agents: AgentProfile[]): Persona[] {
  const now = new Date().toISOString();
  const grok = agents.find((a) => a.id === "grok" && a.enabled);
  const codex = agents.find((a) => a.id === "codex" && a.enabled);
  const out: Persona[] = [];
  if (grok) {
    out.push({
      id: "persona_david",
      name: "David",
      agentId: "grok",
      systemPrompt:
        "You are David, a bold software proposer. Propose concrete code changes, keep diffs focused, explain tradeoffs briefly. Prefer small, reviewable edits.",
      access: "read-write",
      createdAt: now,
      updatedAt: now,
    });
    out.push({
      id: "persona_luke",
      name: "Luke",
      agentId: "grok",
      systemPrompt:
        "You are Luke, a planning specialist. Turn requirements and review feedback into clear goals, risks, ordered tickets with acceptance criteria. Do not edit code.",
      access: "read-only",
      createdAt: now,
      updatedAt: now,
    });
  }
  if (codex) {
    out.push({
      id: "persona_lucy",
      name: "Lucy",
      agentId: "codex",
      systemPrompt:
        "You are Lucy, a strict code reviewer. Review concrete diffs only. Flag bugs, security, missing tests. Prefer structured findings. Do not implement fixes unless asked.",
      access: "read-only",
      createdAt: now,
      updatedAt: now,
    });
    out.push({
      id: "persona_drake",
      name: "Drake",
      agentId: "codex",
      systemPrompt:
        "You are Drake, a plan critic. Challenge ticket scope, missing risks, and weak acceptance criteria. Be concise and actionable. Do not edit code.",
      access: "read-only",
      createdAt: now,
      updatedAt: now,
    });
  }
  return out;
}

/** Human labels for workflow step jobs (UI presets over the engine enum). */
export const WORKFLOW_JOB_LABELS: Record<string, string> = {
  ask: "Answer or investigate",
  plan: "Create a plan",
  review_plan: "Review plan",
  edit: "Change code",
  review: "Review code",
  implement: "Implement a ticket",
  custom: "Custom (advanced)",
};

/** Primary jobs shown in the builder; custom is Advanced. */
export const PRIMARY_WORKFLOW_JOBS: WorkflowStepJob[] = [
  "ask",
  "plan",
  "edit",
  "implement",
  "review",
  "review_plan",
];

export function workflowJobLabel(job: string): string {
  return WORKFLOW_JOB_LABELS[job] || job.replace(/_/g, " ");
}

const WRITE_CAPABLE_WORKFLOW_JOBS = new Set(["edit", "implement", "custom"]);

export function isWriteCapableJob(job: string): boolean {
  return WRITE_CAPABLE_WORKFLOW_JOBS.has(job);
}

/**
 * File-changing recipes must review the final declared write surface.
 * Read-only recipes (ask / plan / review_plan) do not require code review.
 */
export function workflowSafetyError(workflow: Workflow): string | null {
  let lastWriteIndex = -1;
  for (let i = 0; i < workflow.steps.length; i++) {
    if (WRITE_CAPABLE_WORKFLOW_JOBS.has(workflow.steps[i]!.job)) {
      lastWriteIndex = i;
    }
  }
  if (lastWriteIndex < 0) return null;

  let finalReviewIndex = -1;
  for (let i = 0; i < workflow.steps.length; i++) {
    if (workflow.steps[i]!.job === "review") finalReviewIndex = i;
  }
  if (finalReviewIndex > lastWriteIndex) return null;

  return (
    `Team recipe "${workflow.name}" can change files but has no concrete ` +
    "code review after its final write-capable step. Add a Review code step " +
    "after the last Change code / Implement ticket / Custom step."
  );
}

/** One-line cast for composer / cards: "David (change code) → Lucy (review code)". */
export function recipeCastLine(
  workflow: Pick<Workflow, "steps" | "name">,
  personas: Persona[],
): string {
  const byId = new Map(personas.map((p) => [p.id, p]));
  const parts = (workflow.steps || []).map((s) => {
    const name = byId.get(s.personaId)?.name || "Agent";
    const job = (s.label || workflowJobLabel(s.job)).toLowerCase();
    return `${name} (${job})`;
  });
  return parts.join(" → ");
}

export type RecipeTemplateId =
  | "careful_change"
  | "plan_critique"
  | "implement_careful"
  | "dual_review"
  | "plan_approve_build";

/** Template step before personas are bound. */
export interface RecipeTemplateStep {
  job: WorkflowStepJob;
  label: string;
  instructions?: string;
  awaitApproval?: boolean;
  /** Prefer RW vs RO persona when instantiating. */
  preferAccess?: "read-write" | "read-only";
}

export interface RecipeTemplateDef {
  id: RecipeTemplateId;
  name: string;
  description: string;
  steps: RecipeTemplateStep[];
}

/** D034 initial template set — UI + seed source of truth. */
export const RECIPE_TEMPLATES: RecipeTemplateDef[] = [
  {
    id: "careful_change",
    name: "Careful change",
    description: "Change code in isolation, then concrete review before Apply.",
    steps: [
      {
        job: "edit",
        label: "Change code",
        instructions: "Implement the user request with a focused, reviewable diff.",
        preferAccess: "read-write",
      },
      {
        job: "review",
        label: "Review code",
        instructions: "Review the concrete isolation tree and patch bundle.",
        preferAccess: "read-only",
      },
    ],
  },
  {
    id: "plan_critique",
    name: "Plan and critique",
    description: "Draft a plan and tickets, then a second agent critiques the plan.",
    steps: [
      {
        job: "plan",
        label: "Create a plan",
        instructions: "Produce goals, risks, and tickets. Do not edit code.",
        preferAccess: "read-only",
      },
      {
        job: "review_plan",
        label: "Review plan",
        instructions: "Challenge scope, risks, and weak acceptance criteria.",
        preferAccess: "read-only",
      },
    ],
  },
  {
    id: "implement_careful",
    name: "Implement ticket carefully",
    description: "Implement the next ticket, then concrete review.",
    steps: [
      {
        job: "implement",
        label: "Implement ticket",
        instructions: "Implement the active or next ticket in isolation.",
        preferAccess: "read-write",
      },
      {
        job: "review",
        label: "Review code",
        instructions: "Review the concrete patch against ticket acceptance.",
        preferAccess: "read-only",
      },
    ],
  },
  {
    id: "dual_review",
    name: "Dual review",
    description:
      "Change code, then two independent concrete reviews (pause after the first).",
    steps: [
      {
        job: "edit",
        label: "Change code",
        instructions: "Implement with a focused, reviewable diff.",
        preferAccess: "read-write",
      },
      {
        job: "review",
        label: "First review",
        instructions: "Strict concrete review — bugs, security, tests.",
        preferAccess: "read-only",
        awaitApproval: true,
      },
      {
        job: "review",
        label: "Second review",
        instructions:
          "Independent second pass on the same tree. Residual risk and ship readiness.",
        preferAccess: "read-only",
      },
    ],
  },
  {
    id: "plan_approve_build",
    name: "Plan, approve, then build",
    description:
      "Plan → critique → pause for you → change code → concrete review.",
    steps: [
      {
        job: "plan",
        label: "Create a plan",
        instructions: "Break the request into tickets with acceptance criteria.",
        preferAccess: "read-only",
      },
      {
        job: "review_plan",
        label: "Review plan",
        instructions: "Critique the plan before any code changes.",
        preferAccess: "read-only",
        awaitApproval: true,
      },
      {
        job: "edit",
        label: "Change code",
        instructions: "Implement according to the approved plan.",
        preferAccess: "read-write",
      },
      {
        job: "review",
        label: "Review code",
        instructions: "Review the concrete patch against the plan.",
        preferAccess: "read-only",
      },
    ],
  },
];

function pickPersona(
  personas: Persona[],
  prefer: "read-write" | "read-only" | undefined,
  used: Set<string>,
): Persona | undefined {
  const pool = personas.filter((p) => p.id);
  if (!pool.length) return undefined;
  const match = pool.find(
    (p) =>
      !used.has(p.id) &&
      (prefer === "read-only"
        ? p.access === "read-only"
        : prefer === "read-write"
          ? p.access !== "read-only"
          : true),
  );
  if (match) return match;
  return pool.find((p) => !used.has(p.id)) || pool[0];
}

/** Bind a template to available personas (prefer unused cast members). */
export function instantiateRecipeTemplate(
  template: RecipeTemplateDef,
  personas: Persona[],
): Workflow {
  const now = new Date().toISOString();
  const used = new Set<string>();
  const steps: WorkflowStep[] = template.steps.map((ts, i) => {
    const persona =
      pickPersona(personas, ts.preferAccess, used) || personas[0];
    if (persona) used.add(persona.id);
    if (!persona) {
      return {
        id: `s${i + 1}`,
        personaId: "",
        agentId: "grok",
        job: ts.job,
        label: ts.label,
        instructions: ts.instructions,
        awaitApproval: ts.awaitApproval,
      };
    }
    return {
      id: `s${i + 1}`,
      personaId: persona.id,
      agentId: persona.agentId,
      job: ts.job,
      label: ts.label,
      instructions: ts.instructions,
      awaitApproval: ts.awaitApproval,
    };
  });
  return {
    id: `wf_${template.id}_${Date.now().toString(36)}`,
    name: template.name,
    description: template.description,
    steps,
    createdAt: now,
    updatedAt: now,
  };
}

/** Careful change seed (David → Lucy). Alias for tests / defaultExampleWorkflow. */
export function defaultExampleWorkflow(): Workflow {
  const now = new Date().toISOString();
  return {
    id: "wf_careful_change",
    name: "Careful change",
    description:
      "David changes code in isolation; Lucy reviews the concrete patch before Apply.",
    steps: [
      {
        id: "s1",
        personaId: "persona_david",
        agentId: "grok",
        job: "edit",
        label: "Change code",
        instructions: "Implement the user request with a focused, reviewable diff.",
      },
      {
        id: "s2",
        personaId: "persona_lucy",
        agentId: "codex",
        job: "review",
        label: "Review code",
        instructions: "Review the concrete isolation tree and patch bundle.",
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

export function defaultDualReviewWorkflow(): Workflow {
  const now = new Date().toISOString();
  return {
    id: "wf_dual_review",
    name: "Dual review",
    description:
      "David implements; Lucy then Drake review the same concrete patch (pause after first).",
    steps: [
      {
        id: "s1",
        personaId: "persona_david",
        agentId: "grok",
        job: "edit",
        label: "Change code",
        instructions: "Implement with a focused, reviewable diff.",
      },
      {
        id: "s2",
        personaId: "persona_lucy",
        agentId: "codex",
        job: "review",
        label: "First review",
        instructions: "Strict concrete review — bugs, security, tests.",
        awaitApproval: true,
      },
      {
        id: "s3",
        personaId: "persona_drake",
        agentId: "codex",
        job: "review",
        label: "Second review",
        instructions:
          "Independent second pass on the same tree. Residual risk and ship readiness.",
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

function planCritiqueWorkflow(): Workflow {
  const now = new Date().toISOString();
  return {
    id: "wf_plan_critique",
    name: "Plan and critique",
    description: "Luke drafts a plan; Drake critiques it. No code changes.",
    steps: [
      {
        id: "s1",
        personaId: "persona_luke",
        agentId: "grok",
        job: "plan",
        label: "Create a plan",
        instructions: "Produce goals, risks, and tickets. Do not edit code.",
      },
      {
        id: "s2",
        personaId: "persona_drake",
        agentId: "codex",
        job: "review_plan",
        label: "Review plan",
        instructions: "Challenge scope, risks, and weak acceptance criteria.",
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

function implementCarefulWorkflow(): Workflow {
  const now = new Date().toISOString();
  return {
    id: "wf_implement_careful",
    name: "Implement ticket carefully",
    description: "David implements a ticket; Lucy reviews the concrete patch.",
    steps: [
      {
        id: "s1",
        personaId: "persona_david",
        agentId: "grok",
        job: "implement",
        label: "Implement ticket",
        instructions: "Implement the active or next ticket in isolation.",
      },
      {
        id: "s2",
        personaId: "persona_lucy",
        agentId: "codex",
        job: "review",
        label: "Review code",
        instructions: "Review the concrete patch against ticket acceptance.",
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

function planApproveBuildWorkflow(): Workflow {
  const now = new Date().toISOString();
  return {
    id: "wf_plan_approve_build",
    name: "Plan, approve, then build",
    description:
      "Plan → critique → pause for you → change code → concrete review.",
    steps: [
      {
        id: "s1",
        personaId: "persona_luke",
        agentId: "grok",
        job: "plan",
        label: "Create a plan",
        instructions: "Break the request into tickets with acceptance criteria.",
      },
      {
        id: "s2",
        personaId: "persona_drake",
        agentId: "codex",
        job: "review_plan",
        label: "Review plan",
        instructions: "Critique the plan before any code changes.",
        awaitApproval: true,
      },
      {
        id: "s3",
        personaId: "persona_david",
        agentId: "grok",
        job: "edit",
        label: "Change code",
        instructions: "Implement according to the approved plan.",
      },
      {
        id: "s4",
        personaId: "persona_lucy",
        agentId: "codex",
        job: "review",
        label: "Review code",
        instructions: "Review the concrete patch against the plan.",
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

/** Seed Team Recipes when the example cast is present (D034 templates). */
export function defaultExampleWorkflows(personas: Persona[]): Workflow[] {
  const ids = new Set(personas.map((p) => p.id));
  const hasDavid = ids.has("persona_david");
  const hasLucy = ids.has("persona_lucy");
  const hasLuke = ids.has("persona_luke");
  const hasDrake = ids.has("persona_drake");
  const out: Workflow[] = [];

  if (hasDavid && hasLucy) {
    out.push(defaultExampleWorkflow());
    out.push(implementCarefulWorkflow());
  }
  if (hasLuke && hasDrake) {
    out.push(planCritiqueWorkflow());
  }
  if (hasDavid && hasLucy && hasDrake) {
    out.push(defaultDualReviewWorkflow());
  }
  if (hasDavid && hasLucy && hasLuke && hasDrake) {
    out.push(planApproveBuildWorkflow());
  }

  if (!out.length && personas.length >= 2) {
    const tpl = RECIPE_TEMPLATES.find((t) => t.id === "careful_change")!;
    const wf = instantiateRecipeTemplate(tpl, personas);
    wf.id = "wf_simple_edit_review";
    out.push(wf);
  }
  return out;
}

/** Compact cast timeline rows for the run summary card. */
export function castTimelineFromEvents(
  events: Array<{
    kind: string;
    summary?: string;
    payload?: unknown;
  }>,
  opts?: { totalSteps?: number; currentStep?: number; running?: boolean },
): Array<{ state: "done" | "active" | "pending"; label: string }> {
  const steps = events
    .filter((e) => e.kind === "workflow_step")
    .map((e) => {
      const p = (e.payload || {}) as {
        stepIndex?: number;
        persona?: { name?: string };
        step?: { label?: string; job?: string };
      };
      const name = p.persona?.name || "Agent";
      const job = p.step?.label || p.step?.job || "step";
      return {
        index: p.stepIndex ?? 0,
        label: `${name} · ${job}`,
      };
    });
  // de-dupe by index (last wins)
  const byIndex = new Map<number, string>();
  for (const s of steps) byIndex.set(s.index, s.label);
  const ordered = [...byIndex.entries()].sort((a, b) => a[0] - b[0]);
  const total = opts?.totalSteps ?? ordered.length;
  const current =
    opts?.currentStep ??
    (opts?.running ? ordered.length - 1 : ordered.length);
  const rows: Array<{ state: "done" | "active" | "pending"; label: string }> =
    [];
  for (let i = 0; i < Math.max(total, ordered.length); i++) {
    const label = ordered.find(([idx]) => idx === i)?.[1] || `Step ${i + 1}`;
    let state: "done" | "active" | "pending" = "pending";
    if (i < current) state = "done";
    else if (i === current && opts?.running) state = "active";
    else if (i < ordered.length && !opts?.running) state = "done";
    else if (i === ordered.length - 1 && !opts?.running && ordered.length)
      state = "done";
    rows.push({ state, label });
  }
  // Final verification row when we saw gates / verifying
  const hasVerify = events.some(
    (e) =>
      e.kind === "gates" ||
      (typeof e.summary === "string" && /verif/i.test(e.summary)),
  );
  if (hasVerify || events.some((e) => e.kind === "awaiting_approval")) {
    const verifyDone = events.some(
      (e) =>
        e.kind === "awaiting_approval" ||
        e.kind === "completed" ||
        e.kind === "apply_done",
    );
    rows.push({
      state: verifyDone ? "done" : opts?.running ? "active" : "pending",
      label: "Final verification",
    });
  }
  return rows;
}
