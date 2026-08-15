/**
 * Round table (D036): ordered multi-group consensus relay.
 *
 * Every group is one model pair. The pair deliberates in sticky, read-only ACP
 * sessions, hands one canonical proposal to the next pair, and later re-checks
 * the exact final version. Tickets are compiled only after unanimous
 * ratification and must pass snapshot-bound readiness checks before export.
 */
import path from "node:path";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { v4 as uuid } from "uuid";
import type {
  AgentSelection,
  AppSettings,
  BaselineMode,
  ConversationPlan,
  PlanTicket,
} from "../types.js";
import { UniChatStore } from "../store/db.js";
import { loadSettings } from "../settings/store.js";
import { createIsolation } from "../workspace/isolation.js";
import { AcpClient } from "../acp/client.js";
import { parsePlanFromText } from "./plan.js";
import {
  defaultAgentSelection,
  normalizeAgentSelection,
  resolveAgentSelection,
} from "../agents/selection.js";
import {
  buildPartnerReviewPrompt,
  buildProposalPrompt,
  buildRatificationPrompt,
  buildTicketAuditPrompt,
  buildTicketSynthesisPrompt,
  certifyExecutorReadyPlan,
  parseConsensusDecision,
  parseRoundTableProposal,
  proposalValidationErrors,
  type ConsensusDecision,
  type RoundTableProposal,
  type TicketReadiness,
} from "./round_table_contract.js";

export type SeatTick = "pending" | "speaking" | "green" | "red";
export type SeatRole = "proposer" | "critic";

export interface RoundTableSeat {
  id: string;
  name: string;
  agentId: string;
  model?: string;
  reasoning?: string;
  role: SeatRole;
  tick: SeatTick;
  lastSnippet?: string;
}

export interface RoundTableGroup {
  id: string;
  name: string;
  seats: RoundTableSeat[];
  tick: SeatTick;
  rounds: number;
  proposalVersion?: number;
  agreementSummary?: string;
  lastSummary?: string;
}

export type RoundTableState =
  | "created"
  | "running"
  | "settled"
  | "failed"
  | "exported";

export type RoundTablePhase =
  | "setup"
  | "deliberation"
  | "ratification"
  | "ticketing"
  | "settled"
  | "failed";

export interface RoundTableRatification {
  groupId: string;
  seatId: string;
  round: number;
  decision: ConsensusDecision["decision"];
  summary: string;
  requiredChanges: string[];
}

export interface RoundTableSession {
  id: string;
  folder: string;
  prompt: string;
  baselineMode: BaselineMode;
  state: RoundTableState;
  phase: RoundTablePhase;
  currentGroupIndex?: number;
  groups: RoundTableGroup[];
  proposal: RoundTableProposal | null;
  plan: ConversationPlan | null;
  ticketReadiness?: TicketReadiness;
  ratifications: RoundTableRatification[];
  error?: string;
  exportedConversationId?: string;
  createdAt: string;
  updatedAt: string;
}

/** Client-supplied seat before server assigns ids/ticks. */
export interface SeatInput {
  agentId: string;
  role: SeatRole;
  model?: string;
  reasoning?: string;
  label?: string;
}

export interface GroupInput {
  name?: string;
  seats: SeatInput[];
}

export interface RoundTableEvent {
  type:
    | "start"
    | "phase"
    | "seat"
    | "group"
    | "handoff"
    | "ratification"
    | "gate"
    | "tickets"
    | "message"
    | "tick"
    | "plan"
    | "settled"
    | "error"
    | "done";
  at: string;
  roomId: string;
  groupId?: string;
  seatId?: string;
  tick?: SeatTick;
  name?: string;
  text?: string;
  phase?: string;
  plan?: ConversationPlan;
  proposal?: RoundTableProposal;
  error?: string;
  room?: RoundTableSession;
}

export interface SetupAgentOption {
  id: string;
  name: string;
  rolesAllowed: SeatRole[];
  models: Array<{ id: string; name: string }>;
  reasoningLevels: Array<{ id: string; name: string }>;
  defaultModel?: string;
  defaultReasoning?: string;
  availability: "ready" | "disabled";
  reason?: string;
}

export interface SetupOptions {
  enabledAgents: SetupAgentOption[];
  defaults: {
    baselineMode: BaselineMode;
    groups: GroupInput[];
  };
  limits: {
    minGroups: number;
    maxGroups: number;
    minSeatsPerGroup: number;
    maxSeatsPerGroup: number;
  };
  warnings: string[];
}

const rooms = new Map<string, RoundTableSession>();
const MIN_GROUPS = 1;
const MAX_GROUPS = 6;
const SEATS_PER_GROUP = 2;
const MAX_DIALOGUE_ROUNDS = 3;
const MAX_RATIFICATION_ROUNDS = 3;
const MAX_TICKET_ROUNDS = 3;

export function getRoundTable(id: string): RoundTableSession | undefined {
  return rooms.get(id);
}

export function listRoundTables(): RoundTableSession[] {
  return [...rooms.values()].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
}

function now(): string {
  return new Date().toISOString();
}

function touch(room: RoundTableSession): void {
  room.updatedAt = now();
  rooms.set(room.id, room);
}

function snapshot(room: RoundTableSession): RoundTableSession {
  return JSON.parse(JSON.stringify(room)) as RoundTableSession;
}

function emit(
  onEvent: (event: RoundTableEvent) => void,
  partial: Omit<RoundTableEvent, "at">,
): void {
  onEvent({ ...partial, at: now() });
}

function setSeatTick(
  room: RoundTableSession,
  groupId: string,
  seatId: string,
  tick: SeatTick,
  snippet?: string,
): void {
  const seat = room.groups
    .find((group) => group.id === groupId)
    ?.seats.find((candidate) => candidate.id === seatId);
  if (!seat) return;
  seat.tick = tick;
  if (snippet) seat.lastSnippet = snippet.slice(0, 600);
}

function setGroupTick(
  room: RoundTableSession,
  groupId: string,
  tick: SeatTick,
  summary?: string,
): void {
  const group = room.groups.find((candidate) => candidate.id === groupId);
  if (!group) return;
  group.tick = tick;
  if (summary) group.lastSummary = summary.slice(0, 800);
}

function seatByRole(
  group: RoundTableGroup,
  role: SeatRole,
): RoundTableSeat {
  const seat = group.seats.find((candidate) => candidate.role === role);
  if (!seat) throw new Error(`Group ${group.name} has no ${role} seat`);
  return seat;
}

/** Build the model-aware setup catalog for first-party clients. */
export function getSetupOptions(settings: AppSettings): SetupOptions {
  const warnings: string[] = [];
  const enabledAgents: SetupAgentOption[] = settings.agents
    .filter((agent) => agent.enabled)
    .map((agent) => {
      const allowed = agent.rolesAllowed ?? [];
      const rolesAllowed: SeatRole[] = [];
      if (!allowed.length || allowed.includes("primary")) {
        rolesAllowed.push("proposer");
      }
      if (!allowed.length || allowed.includes("reviewer")) {
        rolesAllowed.push("critic");
      }
      if (!rolesAllowed.length) rolesAllowed.push("proposer", "critic");
      const defaults = normalizeAgentSelection(
        settings,
        { agentId: agent.id },
        "proposer",
      );
      return {
        id: agent.id,
        name: agent.name,
        rolesAllowed,
        models: (agent.catalog?.models ?? []).map((model) => ({
          id: model.id,
          name: model.name,
        })),
        reasoningLevels: (agent.catalog?.reasoningLevels ?? []).map(
          (level) => ({ id: level.id, name: level.name }),
        ),
        defaultModel: defaults?.model,
        defaultReasoning: defaults?.reasoning,
        availability: "ready" as const,
      };
    });

  if (!enabledAgents.length) {
    warnings.push("No enabled agents — enable models in Settings → Agents");
  }

  let groups: GroupInput[];
  try {
    groups = defaultGroupInputs(settings);
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : String(error));
    const fallback = enabledAgents[0];
    groups = ["Discovery pair", "Refinement pair"].map((name) => ({
      name,
      seats: [
        {
          agentId: fallback?.id ?? "",
          model: fallback?.defaultModel,
          role: "proposer" as const,
        },
        {
          agentId: fallback?.id ?? "",
          model: fallback?.defaultModel,
          role: "critic" as const,
        },
      ],
    }));
  }

  const distinct = new Set(
    groups.flatMap((group) =>
      group.seats.map((seat) => `${seat.agentId}:${seat.model ?? "default"}`),
    ),
  );
  if (distinct.size === 1) {
    warnings.push(
      "The same model fills multiple seats. UniChat will still create an independent sticky session for every seat.",
    );
  }

  return {
    enabledAgents,
    defaults: {
      baselineMode: settings.pipeline.defaultBaselineMode || "include_local",
      groups,
    },
    limits: {
      minGroups: MIN_GROUPS,
      maxGroups: MAX_GROUPS,
      minSeatsPerGroup: SEATS_PER_GROUP,
      maxSeatsPerGroup: SEATS_PER_GROUP,
    },
    warnings,
  };
}

export function defaultGroupInputs(settings: AppSettings): GroupInput[] {
  const proposer = defaultAgentSelection(settings, "proposer");
  if (!proposer) throw new Error("No enabled proposer is configured");
  const critic = defaultAgentSelection(settings, "reviewer") ?? proposer;
  const proposerName =
    settings.agents.find((agent) => agent.id === proposer.agentId)?.name ??
    proposer.agentId;
  const criticName =
    settings.agents.find((agent) => agent.id === critic.agentId)?.name ??
    critic.agentId;
  const pair = (): SeatInput[] => [
    { ...proposer, role: "proposer", label: proposerName },
    { ...critic, role: "critic", label: criticName },
  ];
  return [
    { name: "Discovery pair", seats: pair() },
    { name: "Refinement pair", seats: pair() },
  ];
}

/** @deprecated use defaultGroupInputs + normalizeGroups */
export function defaultGroups(settings: AppSettings): RoundTableGroup[] {
  return normalizeGroups(defaultGroupInputs(settings), settings);
}

export function normalizeGroups(
  inputs: GroupInput[],
  settings: AppSettings,
): RoundTableGroup[] {
  if (inputs.length < MIN_GROUPS || inputs.length > MAX_GROUPS) {
    throw new Error(
      `Round table requires ${MIN_GROUPS}-${MAX_GROUPS} groups (got ${inputs.length})`,
    );
  }
  const enabled = new Map(
    settings.agents.filter((agent) => agent.enabled).map((agent) => [agent.id, agent]),
  );

  return inputs.map((input, groupIndex) => {
    if (input.seats?.length !== SEATS_PER_GROUP) {
      throw new Error(
        `Group ${groupIndex + 1} requires exactly ${SEATS_PER_GROUP} model seats (got ${input.seats?.length ?? 0})`,
      );
    }
    const roles = input.seats.map((seat) => seat.role);
    if (
      roles.filter((role) => role === "proposer").length !== 1 ||
      roles.filter((role) => role === "critic").length !== 1
    ) {
      throw new Error(
        `Group ${groupIndex + 1} needs one lead model and one review partner`,
      );
    }

    const seats = input.seats.map((inputSeat, seatIndex) => {
      const agentId = String(inputSeat.agentId ?? "").trim();
      const profile = enabled.get(agentId);
      if (!profile) {
        throw new Error(
          `Group ${groupIndex + 1} seat ${seatIndex + 1}: agent "${agentId}" is missing or disabled`,
        );
      }
      const role: SeatRole =
        inputSeat.role === "critic" ? "critic" : "proposer";
      const allowed = profile.rolesAllowed ?? [];
      if (role === "proposer" && allowed.length && !allowed.includes("primary")) {
        throw new Error(
          `Agent "${profile.name}" is not allowed as the lead model`,
        );
      }
      if (role === "critic" && allowed.length && !allowed.includes("reviewer")) {
        throw new Error(
          `Agent "${profile.name}" is not allowed as the review partner`,
        );
      }
      const selection = normalizeAgentSelection(
        settings,
        {
          agentId,
          model: inputSeat.model,
          reasoning: inputSeat.reasoning,
        },
        role === "critic" ? "reviewer" : "proposer",
      );
      return {
        id: `g${groupIndex}_s${seatIndex}`,
        name: (inputSeat.label || profile.name).trim() || profile.name,
        agentId,
        model: selection?.model,
        reasoning: selection?.reasoning,
        role,
        tick: "pending" as const,
      };
    });

    return {
      id: `group_${groupIndex}`,
      name: (input.name || `Group ${groupIndex + 1}`).trim(),
      seats,
      tick: "pending" as const,
      rounds: 0,
    };
  });
}

export function createRoundTable(opts: {
  folder: string;
  prompt: string;
  groups?: GroupInput[] | RoundTableGroup[];
  baselineMode?: BaselineMode;
  settings: AppSettings;
}): RoundTableSession {
  const prompt = opts.prompt.trim();
  if (!prompt) throw new Error("requirement required");
  const folder = path.resolve(opts.folder);
  if (!existsSync(folder)) {
    throw new Error(`Project folder does not exist: ${folder}`);
  }
  const groups = normalizeGroups(
    (opts.groups?.length ? opts.groups : defaultGroupInputs(opts.settings)) as GroupInput[],
    opts.settings,
  );
  const timestamp = now();
  const room: RoundTableSession = {
    id: `rt_${uuid().slice(0, 12)}`,
    folder,
    prompt,
    baselineMode:
      opts.baselineMode === "from_head" ? "from_head" : "include_local",
    state: "created",
    phase: "setup",
    groups,
    proposal: null,
    plan: null,
    ratifications: [],
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  rooms.set(room.id, room);
  return room;
}

class RoundTableSeatSessions {
  private readonly clients = new Map<string, AcpClient>();

  constructor(
    private readonly settings: AppSettings,
    private readonly cwd: string,
    private readonly dataRoot: string,
  ) {}

  async prompt(seat: RoundTableSeat, prompt: string): Promise<string> {
    let client = this.clients.get(seat.id);
    if (!client) {
      const selection: AgentSelection = {
        agentId: seat.agentId,
        model: seat.model,
        reasoning: seat.reasoning,
      };
      const agent = resolveAgentSelection(
        this.settings,
        selection,
        seat.role === "critic" ? "reviewer" : "primary",
      );
      client = new AcpClient({
        agent,
        roots: [{ path: this.cwd, access: "read-only" }],
        cwd: this.cwd,
        autoApprovePermissions: true,
        dataRoot: this.dataRoot,
        sandboxMode: "reviewer",
        disableSandbox: false,
      });
      await client.initialize();
      await client.newSession();
      this.clients.set(seat.id, client);
    }
    const result = await client.prompt(prompt);
    return result.text || "";
  }

  async close(): Promise<void> {
    await Promise.allSettled(
      [...this.clients.values()].map((client) => client.close()),
    );
    this.clients.clear();
  }
}

export async function executeRoundTable(opts: {
  roomId: string;
  store: UniChatStore;
  dataRoot: string;
  onEvent: (event: RoundTableEvent) => void;
}): Promise<RoundTableSession> {
  void opts.store;
  const room = rooms.get(opts.roomId);
  if (!room) throw new Error(`Round table ${opts.roomId} not found`);
  if (room.state === "running") throw new Error("Round table already running");
  if (room.state !== "created" && room.state !== "failed") {
    throw new Error(`Cannot start room in state ${room.state}`);
  }

  resetRoomForRun(room);
  const settings = loadSettings(opts.dataRoot);
  let sessions: RoundTableSeatSessions | null = null;

  emit(opts.onEvent, {
    type: "start",
    roomId: room.id,
    phase: "deliberation",
    text: room.prompt,
    room: snapshot(room),
  });

  try {
    const workDir = path.join(opts.dataRoot, "round_tables", room.id);
    await mkdir(workDir, { recursive: true });
    const isolation = await createIsolation({
      destinationRoot: room.folder,
      mode: room.baselineMode,
      workDir,
    });
    sessions = new RoundTableSeatSessions(
      settings,
      isolation.isolationPath,
      opts.dataRoot,
    );

    let proposal = await runConsensusRelay({
      room,
      sessions,
      onEvent: opts.onEvent,
    });
    proposal = await runFinalRatification({
      room,
      sessions,
      proposal,
      onEvent: opts.onEvent,
    });
    const result = await compileExecutorTickets({
      room,
      sessions,
      proposal,
      isolationRoot: isolation.isolationPath,
      baselineId: isolation.baseline.baselineId,
      onEvent: opts.onEvent,
    });

    room.proposal = proposal;
    room.plan = result.plan;
    room.ticketReadiness = result.readiness;
    room.phase = "settled";
    room.state = "settled";
    room.currentGroupIndex = undefined;
    room.error = undefined;
    for (const group of room.groups) {
      group.tick = "green";
      for (const seat of group.seats) seat.tick = "green";
    }
    touch(room);
    emit(opts.onEvent, {
      type: "settled",
      roomId: room.id,
      phase: "settled",
      proposal,
      plan: result.plan,
      text: `Unanimous plan · ${result.plan.tickets.length} certified executor ticket(s) ready`,
      room: snapshot(room),
    });
    emit(opts.onEvent, {
      type: "done",
      roomId: room.id,
      proposal,
      plan: result.plan,
      room: snapshot(room),
    });
    return room;
  } catch (error) {
    room.state = "failed";
    room.phase = "failed";
    room.error = error instanceof Error ? error.message : String(error);
    for (const group of room.groups) {
      if (group.tick === "speaking") group.tick = "red";
      for (const seat of group.seats) {
        if (seat.tick === "speaking") seat.tick = "red";
      }
    }
    touch(room);
    emit(opts.onEvent, {
      type: "error",
      roomId: room.id,
      error: room.error,
      room: snapshot(room),
    });
    emit(opts.onEvent, {
      type: "done",
      roomId: room.id,
      error: room.error,
      room: snapshot(room),
    });
    return room;
  } finally {
    await sessions?.close();
  }
}

function resetRoomForRun(room: RoundTableSession): void {
  room.state = "running";
  room.phase = "deliberation";
  room.currentGroupIndex = 0;
  room.proposal = null;
  room.plan = null;
  room.ticketReadiness = undefined;
  room.ratifications = [];
  room.error = undefined;
  for (const group of room.groups) {
    group.tick = "pending";
    group.rounds = 0;
    group.proposalVersion = undefined;
    group.agreementSummary = undefined;
    group.lastSummary = undefined;
    for (const seat of group.seats) {
      seat.tick = "pending";
      seat.lastSnippet = undefined;
    }
  }
  touch(room);
}

async function runConsensusRelay(input: {
  room: RoundTableSession;
  sessions: RoundTableSeatSessions;
  onEvent: (event: RoundTableEvent) => void;
}): Promise<RoundTableProposal> {
  const { room, sessions, onEvent } = input;
  let proposal: RoundTableProposal | null = null;

  for (let groupIndex = 0; groupIndex < room.groups.length; groupIndex++) {
    const group = room.groups[groupIndex]!;
    const lead = seatByRole(group, "proposer");
    const partner = seatByRole(group, "critic");
    room.currentGroupIndex = groupIndex;
    room.phase = "deliberation";
    setGroupTick(room, group.id, "speaking", "Pair is deliberating");
    touch(room);
    emit(onEvent, {
      type: "phase",
      roomId: room.id,
      groupId: group.id,
      phase: "deliberation",
      text: `Group ${groupIndex + 1}/${room.groups.length} · ${group.name}`,
      room: snapshot(room),
    });

    let feedback: string[] = [];
    let agreed = false;
    for (let round = 1; round <= MAX_DIALOGUE_ROUNDS; round++) {
      group.rounds = round;
      setSeatTick(room, group.id, lead.id, "speaking");
      setSeatTick(room, group.id, partner.id, "pending");
      touch(room);
      emit(onEvent, {
        type: "seat",
        roomId: room.id,
        groupId: group.id,
        seatId: lead.id,
        name: lead.name,
        tick: "speaking",
        phase: "proposal",
        text: `${lead.name} is preparing proposal v${(proposal?.version ?? 0) + 1}`,
        room: snapshot(room),
      });

      const leadText = await sessions.prompt(
        lead,
        buildProposalPrompt({
          requirement: room.prompt,
          groupName: group.name,
          groupIndex,
          groupCount: room.groups.length,
          round,
          incoming: proposal,
          feedback,
        }),
      );
      proposal = parseRoundTableProposal(leadText, proposal);
      room.proposal = proposal;
      group.proposalVersion = proposal.version;
      setSeatTick(room, group.id, lead.id, "pending", leadText);
      touch(room);
      emit(onEvent, {
        type: "message",
        roomId: room.id,
        groupId: group.id,
        seatId: lead.id,
        name: lead.name,
        phase: "proposal",
        text: leadText.slice(0, 5000),
        proposal,
        room: snapshot(room),
      });

      const proposalErrors = proposalValidationErrors(proposal);
      setSeatTick(room, group.id, partner.id, "speaking");
      touch(room);
      emit(onEvent, {
        type: "seat",
        roomId: room.id,
        groupId: group.id,
        seatId: partner.id,
        name: partner.name,
        tick: "speaking",
        phase: "partner_review",
        text: `${partner.name} is checking the proposal against the snapshot`,
        room: snapshot(room),
      });
      const partnerText = await sessions.prompt(
        partner,
        buildPartnerReviewPrompt({
          requirement: room.prompt,
          groupName: group.name,
          round,
          proposal,
          proposalErrors,
        }),
      );
      const decision = parseConsensusDecision(partnerText);
      feedback = [...proposalErrors, ...decision.requiredChanges];
      if (decision.decision !== "agree" && !feedback.length) {
        feedback = [decision.summary || "Partner requested a revision"];
      }
      setSeatTick(room, group.id, partner.id, "pending", partnerText);
      touch(room);
      emit(onEvent, {
        type: "message",
        roomId: room.id,
        groupId: group.id,
        seatId: partner.id,
        name: partner.name,
        phase: "partner_review",
        text: partnerText.slice(0, 5000),
        room: snapshot(room),
      });

      if (decision.decision === "agree" && proposalErrors.length === 0) {
        agreed = true;
        group.agreementSummary = decision.summary;
        group.lastSummary = `Agreed on proposal v${proposal.version}`;
        group.tick = "green";
        lead.tick = "green";
        partner.tick = "green";
        touch(room);
        emit(onEvent, {
          type: "group",
          roomId: room.id,
          groupId: group.id,
          tick: "green",
          phase: "group_agreement",
          text: `${group.name} agreed in ${round} round${round === 1 ? "" : "s"}`,
          proposal,
          room: snapshot(room),
        });
        break;
      }

      emit(onEvent, {
        type: "tick",
        roomId: room.id,
        groupId: group.id,
        seatId: partner.id,
        tick: "speaking",
        phase: "revision_requested",
        text: `Revision requested · ${feedback.join(" · ").slice(0, 1200)}`,
        room: snapshot(room),
      });
    }

    if (!agreed || !proposal) {
      group.tick = "red";
      for (const seat of group.seats) seat.tick = "red";
      touch(room);
      throw new Error(
        `${group.name} did not reach agreement within ${MAX_DIALOGUE_ROUNDS} dialogue rounds`,
      );
    }

    if (groupIndex < room.groups.length - 1) {
      emit(onEvent, {
        type: "handoff",
        roomId: room.id,
        groupId: group.id,
        phase: "handoff",
        proposal,
        text: `${group.name} handed proposal v${proposal.version} to ${room.groups[groupIndex + 1]!.name}`,
        room: snapshot(room),
      });
    }
  }

  if (!proposal) throw new Error("No proposal was produced");
  return proposal;
}

async function runFinalRatification(input: {
  room: RoundTableSession;
  sessions: RoundTableSeatSessions;
  proposal: RoundTableProposal;
  onEvent: (event: RoundTableEvent) => void;
}): Promise<RoundTableProposal> {
  const { room, sessions, onEvent } = input;
  let proposal = input.proposal;
  room.phase = "ratification";
  room.currentGroupIndex = undefined;
  touch(room);
  emit(onEvent, {
    type: "phase",
    roomId: room.id,
    phase: "ratification",
    text: "Every seat is re-checking the exact final proposal",
    proposal,
    room: snapshot(room),
  });

  for (let round = 1; round <= MAX_RATIFICATION_ROUNDS; round++) {
    room.ratifications = [];
    const revisions: string[] = [...proposalValidationErrors(proposal)];
    for (const group of room.groups) {
      group.tick = "speaking";
      for (const seat of group.seats) {
        setSeatTick(room, group.id, seat.id, "speaking");
        touch(room);
        const text = await sessions.prompt(
          seat,
          buildRatificationPrompt({
            requirement: room.prompt,
            groupName: group.name,
            seatName: seat.name,
            round,
            proposal,
          }),
        );
        const decision = parseConsensusDecision(text);
        room.ratifications.push({
          groupId: group.id,
          seatId: seat.id,
          round,
          decision: decision.decision,
          summary: decision.summary,
          requiredChanges: decision.requiredChanges,
        });
        if (decision.decision === "revise") {
          revisions.push(
            `${group.name}/${seat.name}: ${decision.requiredChanges.join("; ") || decision.summary}`,
          );
          seat.tick = "red";
        } else {
          seat.tick = "green";
        }
        emit(onEvent, {
          type: "ratification",
          roomId: room.id,
          groupId: group.id,
          seatId: seat.id,
          name: seat.name,
          tick: seat.tick,
          phase: "ratification",
          text: decision.summary,
          proposal,
          room: snapshot(room),
        });
      }
      group.tick = group.seats.every((seat) => seat.tick === "green")
        ? "green"
        : "red";
    }
    touch(room);

    if (!revisions.length) {
      emit(onEvent, {
        type: "gate",
        roomId: room.id,
        phase: "unanimous",
        tick: "green",
        text: `All ${room.groups.length} group(s) ratified proposal v${proposal.version}`,
        proposal,
        room: snapshot(room),
      });
      return proposal;
    }
    if (round === MAX_RATIFICATION_ROUNDS) {
      throw new Error(
        `Final proposal did not reach unanimity: ${revisions.join(" | ").slice(0, 1800)}`,
      );
    }

    const finalGroup = room.groups.at(-1)!;
    const reviser = seatByRole(finalGroup, "proposer");
    setSeatTick(room, finalGroup.id, reviser.id, "speaking");
    touch(room);
    const revisedText = await sessions.prompt(
      reviser,
      buildProposalPrompt({
        requirement: room.prompt,
        groupName: `${finalGroup.name} · consensus repair`,
        groupIndex: room.groups.length - 1,
        groupCount: room.groups.length,
        round,
        incoming: proposal,
        feedback: revisions,
      }),
    );
    proposal = parseRoundTableProposal(revisedText, proposal);
    room.proposal = proposal;
    touch(room);
    emit(onEvent, {
      type: "message",
      roomId: room.id,
      groupId: finalGroup.id,
      seatId: reviser.id,
      name: reviser.name,
      phase: "consensus_repair",
      text: revisedText.slice(0, 5000),
      proposal,
      room: snapshot(room),
    });
  }
  throw new Error("Unreachable ratification state");
}

async function compileExecutorTickets(input: {
  room: RoundTableSession;
  sessions: RoundTableSeatSessions;
  proposal: RoundTableProposal;
  isolationRoot: string;
  baselineId: string;
  onEvent: (event: RoundTableEvent) => void;
}): Promise<{ plan: ConversationPlan; readiness: TicketReadiness }> {
  const { room, sessions, proposal, isolationRoot, baselineId, onEvent } = input;
  room.phase = "ticketing";
  room.currentGroupIndex = undefined;
  touch(room);
  emit(onEvent, {
    type: "phase",
    roomId: room.id,
    phase: "ticketing",
    text: "Consensus is green. Compiling snapshot-bound executor tickets…",
    proposal,
    room: snapshot(room),
  });

  const finalGroup = room.groups.at(-1)!;
  const compiler = seatByRole(finalGroup, "proposer");
  let feedback: string[] = [];
  let priorPlan: ConversationPlan | null = null;

  for (let round = 1; round <= MAX_TICKET_ROUNDS; round++) {
    setSeatTick(room, finalGroup.id, compiler.id, "speaking");
    touch(room);
    const text = await sessions.prompt(
      compiler,
      buildTicketSynthesisPrompt({
        requirement: room.prompt,
        proposal,
        baselineId,
        round,
        feedback,
        priorPlan,
      }),
    );
    const parsed = parsePlanFromText(text);
    const plan: ConversationPlan = {
      ...parsed,
      goals: parsed.goals.length ? parsed.goals : proposal.goals,
      risks: parsed.risks.length ? parsed.risks : proposal.risks,
      steps: parsed.steps.length ? parsed.steps : proposal.approach,
      openQuestions: parsed.openQuestions,
      approvalStatus: "draft",
      rawText: text,
      updatedAt: now(),
    };
    const certified = await certifyExecutorReadyPlan({
      plan,
      isolationRoot,
      baselineId,
    });
    room.plan = certified.plan;
    room.ticketReadiness = certified.readiness;
    compiler.tick = certified.readiness.ok ? "green" : "red";
    touch(room);
    emit(onEvent, {
      type: "gate",
      roomId: room.id,
      groupId: finalGroup.id,
      seatId: compiler.id,
      tick: certified.readiness.ok ? "green" : "red",
      phase: "ticket_readiness",
      text: certified.readiness.ok
        ? `${certified.plan.tickets.length} ticket(s) passed file/line/dependency checks`
        : certified.readiness.errors.join(" · ").slice(0, 3000),
      plan: certified.plan,
      room: snapshot(room),
    });

    if (!certified.readiness.ok) {
      feedback = certified.readiness.errors;
      priorPlan = certified.plan;
      continue;
    }

    const auditFailures: string[] = [];
    const auditedGroups: string[] = [];
    for (const group of room.groups) {
      const auditor = seatByRole(group, "critic");
      setSeatTick(room, group.id, auditor.id, "speaking");
      touch(room);
      const auditText = await sessions.prompt(
        auditor,
        buildTicketAuditPrompt({
          requirement: room.prompt,
          groupName: group.name,
          proposal,
          plan: certified.plan,
          readiness: certified.readiness,
        }),
      );
      const audit = parseConsensusDecision(auditText);
      if (audit.decision === "agree") {
        auditedGroups.push(group.id);
        auditor.tick = "green";
      } else {
        auditor.tick = "red";
        auditFailures.push(
          `${group.name}: ${audit.requiredChanges.join("; ") || audit.summary}`,
        );
      }
      emit(onEvent, {
        type: "tickets",
        roomId: room.id,
        groupId: group.id,
        seatId: auditor.id,
        name: auditor.name,
        tick: auditor.tick,
        phase: "ticket_audit",
        text: audit.summary,
        plan: certified.plan,
        room: snapshot(room),
      });
    }

    if (!auditFailures.length) {
      certified.readiness.auditedByGroupIds = auditedGroups;
      room.plan = certified.plan;
      room.ticketReadiness = certified.readiness;
      touch(room);
      emit(onEvent, {
        type: "tickets",
        roomId: room.id,
        phase: "tickets_certified",
        tick: "green",
        text: `Ticket board certified and audited by ${auditedGroups.length} group(s)`,
        plan: certified.plan,
        room: snapshot(room),
      });
      return { plan: certified.plan, readiness: certified.readiness };
    }

    feedback = auditFailures;
    priorPlan = certified.plan;
  }

  throw new Error(
    `Executor tickets did not pass certification within ${MAX_TICKET_ROUNDS} rounds: ${feedback.join(" | ").slice(0, 1800)}`,
  );
}

/**
 * Export only a unanimously settled, deterministically certified ticket board.
 * Existing chat boards may be replaced only while still draft (D036 option A).
 */
export function exportRoundTableToChat(opts: {
  roomId: string;
  store: UniChatStore;
  conversationId?: string | null;
  title?: string;
}): { conversationId: string; plan: ConversationPlan; replaced: boolean } {
  const room = rooms.get(opts.roomId);
  if (!room) throw new Error(`Round table ${opts.roomId} not found`);
  if (!room.plan?.tickets?.length) {
    throw new Error("Round table has no certified tickets to export");
  }
  if (room.state !== "settled" && room.state !== "exported") {
    throw new Error(
      `Round table must be settled before export (state=${room.state})`,
    );
  }
  if (!room.ticketReadiness?.ok) {
    throw new Error("Round table ticket-readiness gate has not passed");
  }
  const expectedAudits = new Set(room.groups.map((group) => group.id));
  for (const id of room.ticketReadiness.auditedByGroupIds) {
    expectedAudits.delete(id);
  }
  if (expectedAudits.size) {
    throw new Error(
      `Round table ticket audit is missing group(s): ${[...expectedAudits].join(", ")}`,
    );
  }

  const plan: ConversationPlan = {
    ...room.plan,
    approvalStatus: "draft",
    approvedAt: undefined,
    updatedAt: now(),
  };
  const destination = path.resolve(room.folder);
  let conversationId = (opts.conversationId || "").trim();
  let replaced = false;

  if (conversationId) {
    const existing = opts.store.getConversation(conversationId);
    if (!existing) throw new Error(`Conversation ${conversationId} not found`);
    const existingRoot = path.resolve(existing.roots?.[0]?.path || "");
    if (existingRoot && existingRoot !== destination) {
      throw new Error(
        `Conversation project (${existingRoot}) does not match round table folder (${destination})`,
      );
    }
    if (
      existing.plan?.tickets?.length &&
      existing.plan.approvalStatus &&
      existing.plan.approvalStatus !== "draft"
    ) {
      throw new Error(
        `Cannot replace board: plan status is "${existing.plan.approvalStatus}" (only draft boards can be replaced)`,
      );
    }
    opts.store.updateConversationMeta(conversationId, {
      plan,
      mode: "plan",
      title: opts.title?.trim() || existing.title,
    });
    replaced = true;
  } else {
    conversationId = uuid();
    opts.store.createConversation({
      id: conversationId,
      title:
        opts.title?.trim() ||
        `Round table · ${room.prompt.slice(0, 60)}` ||
        "Round table plan",
      roots: [{ path: destination, access: "read-write" }],
      baselineMode: room.baselineMode,
      mode: "plan",
    });
    opts.store.updateConversationMeta(conversationId, { plan, mode: "plan" });
  }

  opts.store.addTimeline({
    id: uuid(),
    conversationId,
    kind: "round_table_export",
    actor: "system",
    summary: replaced
      ? `Certified round-table tickets replaced draft board · ${plan.tickets.length} ticket(s)`
      : `Certified round-table tickets imported · ${plan.tickets.length} ticket(s)`,
    payload: {
      roomId: room.id,
      proposal: room.proposal,
      ticketReadiness: room.ticketReadiness,
      plan,
      replaced,
      chatVisible: true,
    },
    createdAt: now(),
  });

  room.state = "exported";
  room.exportedConversationId = conversationId;
  touch(room);
  return { conversationId, plan, replaced };
}

/** Legacy safety fallback used by callers outside the consensus route. */
export function ensureTickets(
  plan: ConversationPlan,
  fallbackPrompt: string,
): ConversationPlan {
  if (plan.tickets?.length) return plan;
  const ticket: PlanTicket = {
    id: "t1",
    title: "Implement request",
    description: fallbackPrompt,
    status: "queued",
  };
  return { ...plan, tickets: [ticket] };
}
