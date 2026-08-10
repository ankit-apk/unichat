/**
 * Agent Operating Envelope types — app-owned control context for product turns.
 */

export type AgentSeat =
  | "read_only_answer"
  | "read_only_planner"
  | "isolation_writer"
  | "concrete_reviewer"
  | "plan_reviewer";

export type OutputContractId =
  | "none"
  | "answer.v1"
  | "plan.v1"
  | "plan_review.v1"
  | "ticket_ops.v1"
  | "review.v1";

export interface AgentSeatSpec {
  seat: AgentSeat;
  /** Human line for the agent. */
  posture: string;
  allowed: string;
  forbidden: string;
}

export interface OutputContractSpec {
  id: OutputContractId;
  version: string;
  /** Compact schema reminder for the prompt. */
  schemaReminder: string;
}

export interface AgentTurnRequest {
  seat: AgentSeat;
  contract: OutputContractId;
  modeLabel: string;
  jobLabel?: string;
  userIntent: string;
  /** Optional active ticket one-liner. */
  activeTicketLine?: string;
  /** Optional plan slice (already truncated by caller). */
  planSlice?: string;
  /** Persona style (soft — cannot override seat/contract). */
  personaStyle?: string;
  /** Concrete task body (mode/job prompt). */
  taskBody: string;
  /** Untrusted reference blocks (handoff, patch summary, …). */
  referenceBlocks?: Array<{ label: string; body: string }>;
  /** When true, omit full product header (sticky delta — reserved). */
  deltaOnly?: boolean;
}

export interface ComposedAgentTurn {
  prompt: string;
  briefVersion: string;
  briefHash: string;
  contractId: OutputContractId;
  deliveryMode: "full" | "delta";
  byteLength: number;
}
