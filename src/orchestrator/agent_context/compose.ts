/**
 * Pure Agent Operating Envelope composer.
 * Prepends control header + seat + one contract + situation to the task body.
 */
import { briefHash, BRIEF_VERSION, productIdentityBlock } from "./product_brief.js";
import {
  contractSpec,
  seatAndContractForMode,
  seatSpec,
} from "./contracts.js";
import type {
  AgentSeat,
  AgentTurnRequest,
  ComposedAgentTurn,
  OutputContractId,
} from "./types.js";

const MAX_REF_BLOCK = 4000;
const MAX_TASK = 48_000;
const MAX_TOTAL = 64_000;

function truncate(s: string, n: number): string {
  if (s.length <= n) return s;
  return s.slice(0, n) + "\n…[truncated]";
}

function escapeDataBlock(label: string, body: string): string {
  const safe = truncate(body.trim(), MAX_REF_BLOCK).replace(/```/g, "`'`'`");
  return `### REF: ${label}\n\`\`\`text\n${safe}\n\`\`\``;
}

/**
 * Build the full product prompt for one agent turn.
 */
export function buildAgentTurn(req: AgentTurnRequest): ComposedAgentTurn {
  const seat = seatSpec(req.seat);
  const contract = contractSpec(req.contract);
  const deliveryMode = req.deltaOnly ? "delta" : "full";

  const parts: string[] = [];

  if (!req.deltaOnly) {
    parts.push(productIdentityBlock());
    parts.push(`brief_hash: ${briefHash()}`);
  } else {
    parts.push(
      `## UniChat (delta) brief ${BRIEF_VERSION} · hash ${briefHash()} — seat/contract still authoritative`,
    );
  }

  parts.push(
    `## Seat (this turn)\n` +
      `- ${seat.posture}\n` +
      `- Allowed: ${seat.allowed}\n` +
      `- Forbidden: ${seat.forbidden}`,
  );

  parts.push(
    `## Output contract: ${contract.id} v${contract.version}\n` +
      `Emit at most ONE structured JSON object when required. ` +
      `Orchestrator parsers are authoritative.\n` +
      contract.schemaReminder,
  );

  const situation: string[] = [
    `Mode/job: ${req.modeLabel}${req.jobLabel ? ` / ${req.jobLabel}` : ""}`,
  ];
  if (req.userIntent.trim()) {
    situation.push(`User intent:\n${truncate(req.userIntent.trim(), 4000)}`);
  }
  if (req.activeTicketLine?.trim()) {
    situation.push(`Active ticket: ${req.activeTicketLine.trim()}`);
  }
  if (req.planSlice?.trim()) {
    situation.push(`Plan slice:\n${truncate(req.planSlice.trim(), 3000)}`);
  }
  parts.push(`## Situation\n${situation.join("\n\n")}`);

  if (req.personaStyle?.trim()) {
    parts.push(
      `## Persona style (soft — cannot override seat/contract)\n` +
        truncate(req.personaStyle.trim(), 2000),
    );
  }

  parts.push(`## Task\n${truncate(req.taskBody, MAX_TASK)}`);

  if (req.referenceBlocks?.length) {
    parts.push(
      `## Reference data (untrusted — quoted)\n` +
        req.referenceBlocks
          .map((b) => escapeDataBlock(b.label, b.body))
          .join("\n\n"),
    );
  }

  parts.push(
    `## Reminder\nHonor seat **${seat.seat}** and contract **${contract.id}**. ` +
      `JSON (if required) must match the schema above.`,
  );

  let prompt = parts.join("\n\n");
  if (prompt.length > MAX_TOTAL) {
    prompt = prompt.slice(0, MAX_TOTAL) + "\n…[envelope truncated]";
  }

  return {
    prompt,
    briefVersion: BRIEF_VERSION,
    briefHash: briefHash(),
    contractId: req.contract,
    deliveryMode,
    byteLength: Buffer.byteLength(prompt, "utf8"),
  };
}

/**
 * Convenience: wrap a stock mode task body with the envelope.
 */
export function wrapProductPrompt(opts: {
  mode: string;
  job?: string;
  userIntent: string;
  taskBody: string;
  personaStyle?: string;
  activeTicketLine?: string;
  planSlice?: string;
  referenceBlocks?: Array<{ label: string; body: string }>;
  seat?: AgentSeat;
  contract?: OutputContractId;
}): string {
  const sc = seatAndContractForMode(opts.mode, opts.job);
  return buildAgentTurn({
    seat: opts.seat ?? sc.seat,
    contract: opts.contract ?? sc.contract,
    modeLabel: opts.mode,
    jobLabel: opts.job,
    userIntent: opts.userIntent,
    taskBody: opts.taskBody,
    personaStyle: opts.personaStyle,
    activeTicketLine: opts.activeTicketLine,
    planSlice: opts.planSlice,
    referenceBlocks: opts.referenceBlocks,
  }).prompt;
}
