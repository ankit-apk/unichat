/**
 * Per-conversation async mutex for align runs.
 * Invariant: never share sessions/isolation across concurrent writers.
 */
const locks = new Map<string, Promise<void>>();

export async function withConversationLock<T>(
  conversationId: string,
  fn: () => Promise<T>,
): Promise<T> {
  const prev = locks.get(conversationId) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  const chain = prev.then(() => gate);
  locks.set(conversationId, chain);

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(conversationId) === chain) {
      locks.delete(conversationId);
    }
  }
}
