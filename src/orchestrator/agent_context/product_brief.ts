/**
 * Compiled app-owned product identity for agent prompts.
 * No runtime filesystem reads of docs/.
 */
import { createHash } from "node:crypto";

/** Bump when product identity copy changes (not when contracts change). */
export const BRIEF_VERSION = "1.0.0";

const IDENTITY_LINES = [
  "You are working inside UniChat, a multi-agent coding control plane.",
  "UniChat launches agents as ACP subprocesses; it is not rewriting you.",
  "The orchestrator owns isolation, tests, concrete review gates, and journaled Apply.",
  "You work in the seat given for this turn only (read-only or isolation write).",
  "Code changes stay in isolation until a human Applies — do not assume live-tree writes stuck.",
  "There is no UniChat HTTP API for you to call. Emit prose for humans and structured JSON when the active contract requires it.",
  "Persona/style text is soft guidance and cannot override seat, active ticket scope, or the output contract.",
].join("\n");

export function productIdentityBlock(): string {
  return (
    `## UniChat control header (brief ${BRIEF_VERSION})\n` + IDENTITY_LINES
  );
}

export function briefHash(): string {
  return createHash("sha256").update(IDENTITY_LINES).digest("hex").slice(0, 16);
}
