/**
 * Active-run registry for cancel/stop across the server process.
 * Tracks ACP clients so timeout and user Stop can cancel in-flight prompts.
 */

export type ActiveRunHandle = {
  runId: string;
  conversationId: string;
  cancelled: boolean;
  clients: Set<{ cancel: () => Promise<void> }>;
};

const byRunId = new Map<string, ActiveRunHandle>();
const byConversation = new Map<string, string>(); // conversationId → runId

export function registerActiveRun(
  runId: string,
  conversationId: string,
): ActiveRunHandle {
  const handle: ActiveRunHandle = {
    runId,
    conversationId,
    cancelled: false,
    clients: new Set(),
  };
  byRunId.set(runId, handle);
  byConversation.set(conversationId, runId);
  return handle;
}

export function attachClient(
  runId: string,
  client: { cancel: () => Promise<void> },
): void {
  const h = byRunId.get(runId);
  if (h) h.clients.add(client);
}

export function isCancelled(runId: string): boolean {
  return byRunId.get(runId)?.cancelled === true;
}

export function getActiveRunForConversation(
  conversationId: string,
): ActiveRunHandle | undefined {
  const runId = byConversation.get(conversationId);
  return runId ? byRunId.get(runId) : undefined;
}

export async function cancelRun(runId: string): Promise<boolean> {
  const h = byRunId.get(runId);
  if (!h) return false;
  h.cancelled = true;
  await Promise.allSettled([...h.clients].map((c) => c.cancel()));
  try {
    const { permissionBroker } = await import("../permissions/queue.js");
    permissionBroker.cancelForRun(runId);
  } catch {
    /* */
  }
  return true;
}

export async function cancelConversation(
  conversationId: string,
): Promise<string | null> {
  const runId = byConversation.get(conversationId);
  if (!runId) return null;
  await cancelRun(runId);
  return runId;
}

export function unregisterActiveRun(runId: string): void {
  const h = byRunId.get(runId);
  if (!h) return;
  byRunId.delete(runId);
  if (byConversation.get(h.conversationId) === runId) {
    byConversation.delete(h.conversationId);
  }
}
