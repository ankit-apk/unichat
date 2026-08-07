/**
 * Conversation mode spine: Ask → Plan → Tickets → Execute (+ Workflow).
 * Legacy aliases normalize into the spine.
 */
import type { ConversationMode, ConversationPlan } from "../types.js";

/** Product-facing modes (composer / tabs). */
export type SpineMode = "auto" | "ask" | "plan" | "tickets" | "execute" | "workflow";

export function normalizeConversationMode(
  mode: ConversationMode | string | undefined | null,
): ConversationMode {
  const m = String(mode || "auto").toLowerCase();
  if (m === "full" || m === "change") return "execute";
  if (m === "fast") return "execute";
  if (m === "implement") return "execute";
  if (
    m === "auto" ||
    m === "ask" ||
    m === "plan" ||
    m === "tickets" ||
    m === "execute" ||
    m === "workflow"
  ) {
    return m;
  }
  return "auto";
}

/** True when mode may write files in isolation (patch path). */
export function isMutatingMode(mode: ConversationMode): boolean {
  const m = normalizeConversationMode(mode);
  return m === "execute" || m === "workflow";
}

/** True when mode is read-only for project files. */
export function isReadOnlyMode(mode: ConversationMode): boolean {
  const m = normalizeConversationMode(mode);
  return m === "ask" || m === "plan" || m === "tickets";
}

/**
 * Ticket mutation policy for agents in this mode.
 * ask: propose only (suggested ops applied after user accept — soft apply suggestions into draft)
 * plan: full rewrite of draft tickets
 * tickets: board edits
 * execute: active ticket status + limited follow-ups
 */
export type TicketMutationPolicy =
  | "propose_only"
  | "plan_draft"
  | "board_edit"
  | "execute_active"
  | "workflow";

export function ticketPolicyForMode(mode: ConversationMode): TicketMutationPolicy {
  const m = normalizeConversationMode(mode);
  switch (m) {
    case "ask":
      return "propose_only";
    case "plan":
      return "plan_draft";
    case "tickets":
      return "board_edit";
    case "execute":
      return "execute_active";
    case "workflow":
      return "workflow";
    default:
      return "propose_only";
  }
}

export function modeLabel(mode: ConversationMode): string {
  const m = normalizeConversationMode(mode);
  switch (m) {
    case "ask":
      return "Ask";
    case "plan":
      return "Plan";
    case "tickets":
      return "Tickets";
    case "execute":
      return "Execute";
    case "workflow":
      return "Workflow";
    case "auto":
      return "Auto";
    default:
      return m;
  }
}

/** Infer Auto routing toward the spine. */
export function inferSpineMode(prompt: string): ConversationMode {
  const p = prompt.trim();
  if (/^\/plan\b/i.test(p) || /\b(make a plan|plan (this|out)|break (this )?down)\b/i.test(p)) {
    return "plan";
  }
  if (
    /\b(ticket board|update tickets|refine tickets|reprioritize)\b/i.test(p)
  ) {
    return "tickets";
  }
  if (
    /\b(implement|fix|add|create|refactor|rename|delete|write|apply|change|execute)\b/i.test(
      p,
    ) &&
    !/\?$/.test(p)
  ) {
    return "execute";
  }
  return "ask";
}

export function planIsApproved(plan: ConversationPlan | null | undefined): boolean {
  if (!plan) return false;
  return plan.approvalStatus === "approved";
}

export function describeModeForTimeline(mode: ConversationMode): string {
  const m = normalizeConversationMode(mode);
  switch (m) {
    case "ask":
      return "Ask — understand the codebase (read-only)";
    case "plan":
      return "Plan — propose prose + tickets (read-only)";
    case "tickets":
      return "Tickets — edit the work board (read-only files)";
    case "execute":
      return "Execute — implement ticket(s) in isolation under gates";
    case "workflow":
      return "Workflow — custom multi-persona cast";
    default:
      return modeLabel(m);
  }
}
