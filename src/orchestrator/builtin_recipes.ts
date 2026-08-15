/**
 * Built-in product recipes (workflow-first facade).
 * Maps user-facing picks onto stock align paths with safe defaults.
 * Custom Team Recipes still use workflowId; mutating built-ins force review + manual Apply.
 */
import type { ConversationMode } from "../types.js";
import { normalizeConversationMode } from "./modes.js";

export type BuiltinRecipeId =
  | "builtin.smart"
  | "builtin.quick_qa"
  | "builtin.plan_change"
  | "builtin.ship_carefully";

export interface BuiltinRecipeDef {
  id: BuiltinRecipeId;
  name: string;
  /** Short consequences line for the picker. */
  summary: string;
  description: string;
}

export const BUILTIN_RECIPES: BuiltinRecipeDef[] = [
  {
    id: "builtin.smart",
    name: "Smart",
    summary: "Auto-routes · Grok · contextual safety",
    description:
      "Routes each message to Q&A or a careful change path. Compatibility default while you learn the product.",
  },
  {
    id: "builtin.quick_qa",
    name: "Quick Q&A",
    summary: "Read-only · Grok · no Apply",
    description:
      "Ask questions about the codebase. Does not edit project files or produce Apply diffs.",
  },
  {
    id: "builtin.plan_change",
    name: "Plan a change",
    summary: "Read-only · tickets · optional second opinion",
    description:
      "Draft a plan and ticket board. No code changes until you run a shipping recipe.",
  },
  {
    id: "builtin.ship_carefully",
    name: "Ship carefully",
    summary: "Isolated edits · concrete review · manual Apply",
    description:
      "Implement in isolation with required second-agent review. You always Apply yourself.",
  },
];

const BUILTIN_IDS = new Set(BUILTIN_RECIPES.map((r) => r.id));

export function isBuiltinRecipeId(
  id: string | undefined | null,
): id is BuiltinRecipeId {
  return Boolean(id && BUILTIN_IDS.has(id as BuiltinRecipeId));
}

export function listBuiltinRecipes(): BuiltinRecipeDef[] {
  return BUILTIN_RECIPES.slice();
}

export function getBuiltinRecipe(id: string): BuiltinRecipeDef | undefined {
  return BUILTIN_RECIPES.find((r) => r.id === id);
}

/** Effective run invocation after resolving recipeId / workflowId / legacy mode. */
export interface ResolvedRunInvocation {
  recipeId: string;
  mode: ConversationMode;
  /** Custom Team Recipe id (user workflows only). */
  workflowId?: string;
  skipReview: boolean;
  autoApply: boolean;
  reviewPlanWithSecondAgent: boolean;
  reviewAskWithSecondAgent: boolean;
  source: "builtin" | "custom" | "legacy_mode";
  label: string;
}

export interface ResolveRunInvocationInput {
  recipeId?: string | null;
  workflowId?: string | null;
  mode?: ConversationMode | string | null;
  /** Settings default custom workflow when mode=workflow and no id. */
  defaultWorkflowId?: string | null;
  skipReviewDefault?: boolean;
  autoApplyDefault?: boolean;
  reviewPlanWithSecondAgent?: boolean;
  reviewAskWithSecondAgent?: boolean;
  bodyAutoApply?: boolean;
}

/**
 * Resolve product recipe → stock mode + safety flags.
 *
 * Precedence (authoritative):
 * 1. recipeId if present (builtin or custom) — wins over conflicting workflowId
 * 2. workflowId alone (legacy custom cast)
 * 3. legacy mode path (API clients that only send mode)
 *
 * Mutating built-ins never inherit skipReview or autoApply.
 */
export function resolveRunInvocation(
  input: ResolveRunInvocationInput,
): ResolvedRunInvocation {
  const recipeRaw = (input.recipeId || "").trim();
  const customWf = (input.workflowId || "").trim();

  // 1. Explicit recipeId is authoritative (even if workflowId also sent).
  if (recipeRaw) {
    if (isBuiltinRecipeId(recipeRaw)) {
      return resolveBuiltin(recipeRaw, input);
    }
    return resolveCustom(recipeRaw, input);
  }

  // 2. workflowId only (legacy)
  if (customWf) {
    if (isBuiltinRecipeId(customWf)) {
      return resolveBuiltin(customWf, input);
    }
    return resolveCustom(customWf, input);
  }

  // 3. Legacy mode API
  return resolveLegacyMode(input);
}

function resolveBuiltin(
  id: BuiltinRecipeId,
  input: ResolveRunInvocationInput,
): ResolvedRunInvocation {
  const def = getBuiltinRecipe(id)!;
  switch (id) {
    case "builtin.quick_qa":
      return {
        recipeId: id,
        mode: "ask",
        skipReview: false,
        autoApply: false,
        reviewPlanWithSecondAgent: false,
        // Conversational replies finish first, then expose an explicit review
        // action using the conversation's selected reviewer.
        reviewAskWithSecondAgent: false,
        source: "builtin",
        label: def.name,
      };
    case "builtin.plan_change":
      return {
        recipeId: id,
        mode: "plan",
        skipReview: false,
        autoApply: false,
        // The proposer finishes first; the run card then offers the selected
        // reviewer as an explicit second-opinion action.
        reviewPlanWithSecondAgent: false,
        reviewAskWithSecondAgent: false,
        source: "builtin",
        label: def.name,
      };
    case "builtin.ship_carefully":
      return {
        recipeId: id,
        mode: "execute",
        skipReview: false,
        autoApply: false,
        reviewPlanWithSecondAgent: false,
        reviewAskWithSecondAgent: false,
        source: "builtin",
        label: def.name,
      };
    case "builtin.smart":
    default:
      return {
        recipeId: "builtin.smart",
        mode: "auto",
        skipReview: false,
        autoApply: false,
        reviewPlanWithSecondAgent: false,
        reviewAskWithSecondAgent: false,
        source: "builtin",
        label: def.name,
      };
  }
}

function resolveCustom(
  workflowId: string,
  input: ResolveRunInvocationInput,
): ResolvedRunInvocation {
  return {
    recipeId: workflowId,
    mode: "workflow",
    workflowId,
    skipReview: false,
    autoApply: input.bodyAutoApply ?? input.autoApplyDefault ?? false,
    reviewPlanWithSecondAgent: input.reviewPlanWithSecondAgent === true,
    reviewAskWithSecondAgent: input.reviewAskWithSecondAgent === true,
    source: "custom",
    label: "Team recipe",
  };
}

/**
 * Pre-D035 clients that only send mode (and maybe defaultWorkflowId).
 * Preserves historical skipReview/autoApply settings for execute/fast.
 */
function resolveLegacyMode(
  input: ResolveRunInvocationInput,
): ResolvedRunInvocation {
  const m = normalizeConversationMode(input.mode);
  const autoApply = input.bodyAutoApply ?? input.autoApplyDefault ?? false;
  const reviewPlan = input.reviewPlanWithSecondAgent === true;
  const reviewAsk = input.reviewAskWithSecondAgent === true;

  if (m === "workflow") {
    const wf = (input.defaultWorkflowId || "").trim();
    if (wf) {
      return {
        ...resolveCustom(wf, input),
        source: "legacy_mode",
        label: "Team recipe (default)",
      };
    }
    // No workflow id — fall back to Smart rather than a broken empty workflow run.
    return {
      ...resolveBuiltin("builtin.smart", input),
      source: "legacy_mode",
      label: "Smart (workflow without id)",
    };
  }

  if (m === "ask") {
    return {
      recipeId: "legacy.ask",
      mode: "ask",
      skipReview: false,
      autoApply: false,
      reviewPlanWithSecondAgent: false,
      reviewAskWithSecondAgent: reviewAsk,
      source: "legacy_mode",
      label: "Ask",
    };
  }
  if (m === "plan") {
    return {
      recipeId: "legacy.plan",
      mode: "plan",
      skipReview: false,
      autoApply: false,
      reviewPlanWithSecondAgent: reviewPlan,
      reviewAskWithSecondAgent: false,
      source: "legacy_mode",
      label: "Plan",
    };
  }
  if (m === "tickets") {
    return {
      recipeId: "legacy.tickets",
      mode: "tickets",
      skipReview: false,
      autoApply: false,
      reviewPlanWithSecondAgent: false,
      reviewAskWithSecondAgent: false,
      source: "legacy_mode",
      label: "Tickets",
    };
  }
  if (m === "execute" || m === "fast") {
    // Legacy execute honors settings; "fast" still means skipReview.
    const isFast =
      String(input.mode || "").toLowerCase() === "fast" ||
      input.skipReviewDefault === true;
    return {
      recipeId: isFast ? "legacy.fast" : "legacy.execute",
      mode: "execute",
      skipReview: isFast,
      autoApply,
      reviewPlanWithSecondAgent: false,
      reviewAskWithSecondAgent: false,
      source: "legacy_mode",
      label: isFast ? "Execute (fast)" : "Execute",
    };
  }

  // auto / unknown
  return {
    recipeId: "legacy.auto",
    mode: "auto",
    skipReview: false,
    autoApply: false,
    reviewPlanWithSecondAgent: reviewPlan,
    reviewAskWithSecondAgent: reviewAsk,
    source: "legacy_mode",
    label: "Auto",
  };
}

/** Default recipe for new installs / empty composer. */
export function defaultRecipeId(): BuiltinRecipeId {
  return "builtin.smart";
}
