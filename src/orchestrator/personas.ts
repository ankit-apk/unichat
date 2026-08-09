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
} from "../types.js";
import { profileToAgentConfig } from "../settings/store.js";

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
): string {
  const jobLabel = step.label || step.job.replace(/_/g, " ");
  const extra = step.instructions?.trim()
    ? `\nStep instructions:\n${step.instructions.trim()}\n`
    : "";
  return (
    `[PERSONA: ${persona.name}]\n` +
    `${persona.systemPrompt.trim()}\n\n` +
    `---\n` +
    `Your job for this step: ${jobLabel} (${step.job}).\n` +
    extra +
    `\n${body}`
  );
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

/** Human labels for workflow step jobs (UI). */
export const WORKFLOW_JOB_LABELS: Record<string, string> = {
  ask: "Ask (read-only)",
  plan: "Plan + tickets",
  review_plan: "Review plan",
  edit: "Edit in isolation",
  review: "Review concrete patch",
  implement: "Implement ticket",
  custom: "Custom",
};

export function workflowJobLabel(job: string): string {
  return WORKFLOW_JOB_LABELS[job] || job.replace(/_/g, " ");
}

export function defaultExampleWorkflow(): Workflow {
  const now = new Date().toISOString();
  return {
    id: "wf_propose_review_plan",
    name: "Propose → Review → Plan → Plan review",
    description:
      "David edits in isolation, Lucy reviews the patch, Luke writes a plan, Drake critiques the plan.",
    steps: [
      {
        id: "s1",
        personaId: "persona_david",
        agentId: "grok",
        job: "edit",
        label: "Propose changes",
        instructions: "Implement the user request in the isolation workspace.",
      },
      {
        id: "s2",
        personaId: "persona_lucy",
        agentId: "codex",
        job: "review",
        label: "Review patch",
        instructions: "Review the concrete patch bundle and isolation tree.",
      },
      {
        id: "s3",
        personaId: "persona_luke",
        agentId: "grok",
        job: "plan",
        label: "Create plan",
        instructions:
          "Using the user request and review findings, produce a structured plan with tickets.",
      },
      {
        id: "s4",
        personaId: "persona_drake",
        agentId: "codex",
        job: "review_plan",
        label: "Review plan",
        instructions: "Critique the plan structure, risks, and tickets.",
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Dual-reviewer cast: editor + two independent concrete reviewers.
 * Requires David + Lucy + Drake seed personas.
 */
export function defaultDualReviewWorkflow(): Workflow {
  const now = new Date().toISOString();
  return {
    id: "wf_dual_review",
    name: "Edit → Dual review",
    description:
      "David implements in isolation; Lucy then Drake review the concrete patch (pause after first review).",
    steps: [
      {
        id: "s1",
        personaId: "persona_david",
        agentId: "grok",
        job: "edit",
        label: "Implement",
        instructions: "Implement the user request with a focused, reviewable diff.",
      },
      {
        id: "s2",
        personaId: "persona_lucy",
        agentId: "codex",
        job: "review",
        label: "Strict code review",
        instructions:
          "Review concrete isolation tree + patch. Focus on bugs, security, tests.",
        awaitApproval: true,
      },
      {
        id: "s3",
        personaId: "persona_drake",
        agentId: "codex",
        job: "review",
        label: "Second review",
        instructions:
          "Independent second pass on the same concrete patch. Call out residual risk and ship readiness.",
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

/** Seed workflows when personas include the example cast. */
export function defaultExampleWorkflows(personas: Persona[]): Workflow[] {
  const ids = new Set(personas.map((p) => p.id));
  const out: Workflow[] = [];
  if (
    ids.has("persona_david") &&
    ids.has("persona_lucy") &&
    ids.has("persona_luke") &&
    ids.has("persona_drake")
  ) {
    out.push(defaultExampleWorkflow());
  }
  if (
    ids.has("persona_david") &&
    ids.has("persona_lucy") &&
    ids.has("persona_drake")
  ) {
    out.push(defaultDualReviewWorkflow());
  }
  // Minimal: any two personas → one simple edit→review if no full cast
  if (!out.length && personas.length >= 2) {
    const editor =
      personas.find((p) => p.access !== "read-only") || personas[0]!;
    const reviewer =
      personas.find((p) => p.id !== editor.id) || personas[1]!;
    const now = new Date().toISOString();
    out.push({
      id: "wf_simple_edit_review",
      name: `${editor.name} → ${reviewer.name}`,
      description: "Edit in isolation, then concrete review.",
      steps: [
        {
          id: "s1",
          personaId: editor.id,
          agentId: editor.agentId,
          job: "edit",
          label: "Edit",
        },
        {
          id: "s2",
          personaId: reviewer.id,
          agentId: reviewer.agentId,
          job: "review",
          label: "Review",
        },
      ],
      createdAt: now,
      updatedAt: now,
    });
  }
  return out;
}
