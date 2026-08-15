/**
 * Shared domain types and Zod schemas for UniChat.
 * Run states, patch/inventory shapes, settings, plans, and task context.
 * Source of truth for cross-package contracts (see docs/DESIGN.md).
 */
import { z } from "zod";

/** Durable run states — see DESIGN.md §10 */
export const RunStateSchema = z.enum([
  "created",
  "baselining",
  "isolating",
  "editing",
  "testing",
  "reviewing",
  "revising",
  "verifying",
  "awaiting_approval",
  /** Max revision budget hit; waiting for user to approve more cycles. */
  "awaiting_more_cycles",
  /** Permission dialog timed out or agent blocked on permission — resume same stage. */
  "awaiting_permission",
  "applying",
  "verifying_destination",
  "completed",
  "failed",
  "cancelled",
  "quarantined",
]);
export type RunState = z.infer<typeof RunStateSchema>;

export type BaselineMode = "include_local" | "from_head";

export type RootAccess = "read-only" | "read-write";

export interface WorkspaceRoot {
  path: string;
  access: RootAccess;
  label?: string;
}

export interface FileState {
  present: true;
  type: "file" | "symlink";
  mode: number;
  contentHash: string;
  blobRef?: string;
  symlinkTarget?: string;
  size: number;
}

export type FileStateOrAbsent = FileState | { present: false };

export interface InventoryEntry {
  path: string;
  state: FileState;
}

export interface Inventory {
  baselineId: string;
  rootLabel: string;
  policyVersion: string;
  gitHead?: string | null;
  entries: Map<string, FileState>;
}

export interface PatchEntry {
  path: string;
  fromPath?: string;
  before: FileStateOrAbsent;
  after: FileStateOrAbsent;
}

export interface PatchBundle {
  schemaVersion: 1;
  baselineId: string;
  resultTreeId: string;
  runId: string;
  roundId: number;
  policyVersion: string;
  createdAt: string;
  entries: PatchEntry[];
}

export type AgentRole = "primary" | "reviewer" | "custom";

/** Launch recipe for an ACP agent process. */
export interface AgentConfig {
  id: string;
  name: string;
  command: string;
  args: string[];
  role: AgentRole;
  env?: Record<string, string>;
  cwd?: string;
  /** Desired ACP v1 session config values, applied after new/load when advertised. */
  sessionConfig?: Record<string, SessionOptionValue>;
  /** Explicit selections that must not silently fall back to an agent default. */
  requiredSessionConfig?: string[];
}

/**
 * A user-selected model seat inside one conversation.
 *
 * `agentId` selects the ACP launcher/profile. `model` and `reasoning` are
 * lightweight per-seat overrides layered over that profile's saved defaults.
 * Keeping this separate from AgentConfig lets conversations persist intent
 * without persisting commands, environment variables, or other launch data.
 */
export interface AgentSelection {
  agentId: string;
  model?: string;
  reasoning?: string;
}

/** Generic session option value (mirrors ACP session config options). */
export type SessionOptionValue = string | number | boolean | string[] | null;

/**
 * User-facing agent profile: launch + role eligibility + saved defaults.
 * Option keys come from ACP session config options when the agent exposes them.
 */
export interface AgentProfile {
  id: string;
  name: string;
  source: "builtin" | "user";
  enabled: boolean;
  /** Roles this agent may fill in the pipeline. */
  rolesAllowed: Array<"primary" | "reviewer">;
  command: string;
  args: string[];
  env?: Record<string, string>;
  /** Default ACP session config option values (model, thought_level, mode, …). */
  configDefaults: Record<string, SessionOptionValue>;
  /**
   * Cached selectors for Settings UI (models, thinking levels, ACP options).
   * Refreshed by probe / GET models.
   */
  catalog?: {
    fetchedAt: string;
    source: "cli" | "acp" | "mixed" | "none";
    models: Array<{ id: string; name: string; description?: string; default?: boolean }>;
    reasoningLevels: Array<{
      id: string;
      name: string;
      description?: string;
      default?: boolean;
    }>;
    options: Array<{
      id: string;
      name: string;
      category?: string;
      type: "select" | "text" | "boolean";
      currentValue?: SessionOptionValue;
      options?: Array<{ id: string; name: string; description?: string; default?: boolean }>;
      source: "acp" | "cli" | "known";
    }>;
    defaultModel?: string;
    defaultReasoning?: string;
    error?: string;
  };
  /** Last probe snapshot (optional). */
  lastProbe?: {
    at: string;
    ok: boolean;
    protocolVersion?: number;
    implementation?: { name?: string; version?: string };
    error?: string;
    configOptionIds?: string[];
  };
}

/**
 * User-facing mode spine: Ask → Plan → Tickets → Execute (+ Workflow).
 * Legacy aliases still accepted: change/implement/full/fast → execute.
 */
export type ConversationMode =
  | "auto"
  | "ask"
  | "plan"
  | "tickets"
  | "execute"
  | "workflow"
  /** @deprecated use execute */
  | "change"
  /** @deprecated use execute */
  | "implement"
  | "full"
  | "fast";

/** Plan board lifecycle for human approve step. */
export type PlanApprovalStatus = "draft" | "approved" | "changes_requested";

/** Accurate run outcome for UX (not overloaded "completed"). */
export type RunOutcome =
  | "answered"
  | "no_changes"
  | "changes_ready"
  | "applied"
  | "failed"
  | "quarantined"
  | "awaiting_more_cycles"
  | "awaiting_permission"
  | "cancelled";

export type TicketStatus =
  | "queued"
  | "in_progress"
  | "review"
  | "done"
  | "blocked";

export type TicketFileOperation = "modify" | "create" | "delete";

/**
 * One concrete, snapshot-bound file instruction for an executor.
 *
 * Existing-file instructions carry exact baseline lines plus an app-attested
 * anchor/hash. New-file instructions omit line coordinates. The symbol and
 * anchor let an executor relocate the target after an earlier dependency shifts
 * line numbers without doing open-ended context research.
 */
export interface TicketFileInstruction {
  path: string;
  operation: TicketFileOperation;
  startLine?: number;
  endLine?: number;
  symbol?: string;
  instructions: string[];
  /** App-derived excerpt from the captured baseline, never model-authoritative. */
  anchor?: string;
  /** SHA-256 of the full selected baseline line range. */
  anchorHash?: string;
}

export interface TicketValidationStep {
  command: string;
  expected: string;
}

/** Executor-ready research packet produced only after round-table consensus. */
export interface TicketExecutionSpec {
  baselineId: string;
  objective: string;
  context: string[];
  fileChanges: TicketFileInstruction[];
  acceptanceCriteria: string[];
  tests: TicketValidationStep[];
  outOfScope?: string[];
  /** Must be true before the deterministic ticket-readiness gate can pass. */
  researchComplete: boolean;
}

export interface PlanTicket {
  id: string;
  title: string;
  description: string;
  status: TicketStatus;
  owner?: "editor" | "reviewer";
  activity?: string;
  runId?: string;
  /** Ticket ids this ticket depends on (ordered delivery). */
  dependsOn?: string[];
  /** Short “yields / delivers” note for roadmap view. */
  yields?: string;
  /** Optional for ordinary plans; required and certified for Round Table export. */
  execution?: TicketExecutionSpec;
}

export interface ConversationPlan {
  goals: string[];
  risks: string[];
  steps: string[];
  openQuestions: string[];
  tickets: PlanTicket[];
  rawText: string;
  createdAt: string;
  updatedAt: string;
  /** Ticket currently being implemented (execute mode). */
  activeTicketId?: string;
  /** Optional second-agent critique of the plan (when reviewPlan enabled). */
  reviewNotes?: string;
  reviewFindings?: Finding[];
  /** Human approve gate before Execute (default draft). */
  approvalStatus?: PlanApprovalStatus;
  approvedAt?: string;
}

export interface PipelineSettings {
  editorAgentId: string;
  reviewerAgentId: string | null;
  maxRounds: number;
  autoApplyDefault: boolean;
  defaultTestCommand: string;
  defaultBaselineMode: BaselineMode;
  defaultFolder: string;
  /** Default conversation mode for new chats. */
  defaultMode: ConversationMode;
  /** Legacy API compatibility. Safe built-ins ignore this and require review. */
  skipReviewDefault?: boolean;
  /**
   * When true, agent permission prompts are auto-allowed ("Do not ask permissions").
   * Less safe — tools proceed without dialog.
   */
  autoApprovePermissions?: boolean;
  /** Play short notification tones on terminal run states. */
  notificationSounds?: boolean;
  /**
   * When true, ambiguous Execute/Plan requests ask clarifying questions
   * before editing (unless the prompt already includes clarifications).
   */
  clarifyFirst?: boolean;
  /** Legacy API compatibility: auto-run a Plan critique. New clients use Run review. */
  reviewPlanWithSecondAgent?: boolean;
  /** Legacy API compatibility: auto-run an Ask critique. New clients use Run review. */
  reviewAskWithSecondAgent?: boolean;
  /**
   * Master toggle retained for compatibility with older pipeline calls.
   * Concrete review requirements are enforced independently for safe built-ins.
   */
  useSecondHarness?: boolean;
  /** Optional default custom workflow id for composer. */
  defaultWorkflowId?: string | null;
}

/**
 * Named cast member: display identity + system prompt over a backing ACP agent.
 * Prompt-layer only — security remains isolation / FS mediation / sandbox / apply.
 */
export interface Persona {
  id: string;
  name: string;
  /** Agent profile id (e.g. grok, codex). */
  agentId: string;
  /** System / persona instructions prepended to step prompts. */
  systemPrompt: string;
  /** Preferred FS posture for orchestration (hint; job may override). */
  access?: "read-only" | "read-write";
  /** Optional ACP session config overrides (model, thinking, …). */
  configDefaults?: Record<string, SessionOptionValue>;
  createdAt: string;
  updatedAt: string;
}

/** What a workflow step asks the persona to do. */
export type WorkflowStepJob =
  | "ask"
  | "plan"
  | "review_plan"
  | "edit"
  | "review"
  | "implement"
  | "custom";

export interface WorkflowStep {
  id: string;
  personaId: string;
  /**
   * Which ACP CLI / agent profile to launch for this step (e.g. grok, codex).
   * Required for clear casting — not only inferred from the persona.
   */
  agentId: string;
  job: WorkflowStepJob;
  /** Short UI label (e.g. "Propose", "Strict review"). */
  label?: string;
  /** Extra step instructions beyond the persona system prompt. */
  instructions?: string;
  /** Pause for human before continuing to the next step. */
  awaitApproval?: boolean;
}

export interface Workflow {
  id: string;
  name: string;
  description?: string;
  steps: WorkflowStep[];
  createdAt: string;
  updatedAt: string;
}

export interface AppSettings {
  pipeline: PipelineSettings;
  agents: AgentProfile[];
  /** Named personas (David, Lucy, …) for custom workflows. */
  personas?: Persona[];
  /** User-defined multi-step persona pipelines. */
  workflows?: Workflow[];
  updatedAt: string;
}

export interface Finding {
  severity: "blocking" | "high" | "medium" | "low" | "info";
  path?: string;
  message: string;
}

export interface ReviewResult {
  status: "aligned" | "needs_attention" | "blocked" | "malformed";
  summary: string;
  findings: Finding[];
  reviewedTreeId?: string;
  rawText: string;
}

export interface GateResult {
  ok: boolean;
  name: string;
  detail: string;
}

export interface TimelineEvent {
  id: string;
  conversationId: string;
  runId?: string;
  roundId?: number;
  kind: string;
  actor:
    | "user"
    | "grok"
    | "codex"
    | "agent"
    | "system"
    | "orchestrator";
  summary: string;
  payload?: unknown;
  createdAt: string;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  roots: WorkspaceRoot[];
  baselineMode: BaselineMode;
  /** Per-conversation mode override (wishlist). */
  mode?: ConversationMode;
  plan?: ConversationPlan;
  /** Sticky proposer seat for stock chat modes. */
  proposer?: AgentSelection;
  /** Sticky optional reviewer seat for on-demand / concrete review. */
  reviewer?: AgentSelection | null;
}

/** Pipeline checkpoint for stage retry (see docs/PIPELINE_STRATEGY.md). */
export type CheckpointStage =
  | "c0_intent"
  | "c1_isolation"
  | "c2_editor"
  | "c3_tests"
  | "c4_patch"
  | "c5_review"
  | "c6_gates"
  | "c7_outcome";

export interface RunCheckpoint {
  stage: CheckpointStage;
  isolationPath?: string;
  baselineId?: string;
  resultTreeId?: string;
  patchBundlePath?: string;
  changeCount?: number;
  lastEditorText?: string;
  lastReviewSummary?: string;
  workDir?: string;
  retryable?: boolean;
  retryStage?: "editor" | "review" | "full";
  errorClass?:
    | "transient"
    | "content"
    | "permanent"
    | "apply"
    | "permission_timeout"
    | "apply_conflict";
  attempts?: Record<string, number>;
  /** Set when paused for more revision cycles (user approval). */
  pendingMoreCycles?: boolean;
  lastHandoff?: {
    route: string;
    iterate: boolean;
    feedback?: string;
  };
  baselineInventoryPath?: string;
  blobRoot?: string;
  taskContext?: TaskContext;
  /** Absolute path to run-report.json (evidence). */
  evidencePath?: string;
  /** Workflow: next step index when paused (awaitApproval). */
  nextStepIndex?: number;
  workflowId?: string;
  /** Concrete reviews accumulated for the current workflow review surface. */
  workflowReviews?: ReviewResult[];
  /** Last synthesis title for UI without reloading report. */
  synthesisTitle?: string;
  gatesOk?: boolean;
  missionStage?: string;
  /** Conversational response can be reviewed after the proposer finishes. */
  reviewAvailable?: boolean;
  /** Plan run can mint executor tickets from the prose plan. */
  ticketsAvailable?: boolean;
  /** Executor packets exist on the conversation board. */
  ticketsReady?: boolean;
  /** Number of user-triggered post-response reviews completed. */
  reviewCount?: number;
  reviewedAt?: string;
  reviewedBy?: AgentSelection;
  reviewSummary?: string;
}

export interface RunRecord {
  id: string;
  conversationId: string;
  state: RunState;
  baselineMode: BaselineMode;
  baselineId?: string;
  resultTreeId?: string;
  isolationPath?: string;
  destinationRoot: string;
  prompt: string;
  testCommand?: string;
  maxRounds: number;
  currentRound: number;
  error?: string;
  patchBundlePath?: string;
  journalPath?: string;
  rollbackPath?: string;
  autoApply: boolean;
  checkpoint?: RunCheckpoint;
  /** Structured task context for reviewer (never just the last user token). */
  taskContext?: TaskContext;
  outcome?: RunOutcome;
  createdAt: string;
  updatedAt: string;
}

/** Full task specification carried through the run for all agents. */
export interface TaskContext {
  userIntent: string;
  mode: ConversationMode;
  ticketId?: string;
  ticketTitle?: string;
  ticketDescription?: string;
  planGoals?: string[];
  acceptanceNotes?: string;
  lastReviewFeedback?: string;
  /** User answers from clarify-first turns. */
  clarifications?: string;
  /** Exact seats used for this run; retries must not silently switch models. */
  proposer?: AgentSelection;
  reviewer?: AgentSelection | null;
}

export interface ConversationEpoch {
  conversationId: string;
  destinationRoot: string;
  baselineMode: BaselineMode;
  isolationPath: string;
  baselineId: string;
  workDir: string;
  /** Absolute path to immutable baseline-inventory.json */
  baselineInventoryPath?: string;
  /** Absolute path to blob store for this epoch */
  blobRoot?: string;
  generation: number;
  updatedAt: string;
}

export interface SessionBinding {
  conversationId: string;
  role: "editor" | "reviewer";
  agentId: string;
  /** Hash of launcher + model configuration (never raw secrets). */
  configKey: string;
  access: "read-only" | "read-write";
  acpSessionId: string;
  cwd: string;
  status: "live" | "closed" | "resumable";
  updatedAt: string;
  meta?: Record<string, unknown>;
}

export interface AcpCapabilities {
  protocolVersion: number | string;
  agentCapabilities?: Record<string, unknown>;
  authMethods?: Array<{ id: string; name?: string }>;
  implementation?: { name?: string; version?: string };
  raw: unknown;
}
