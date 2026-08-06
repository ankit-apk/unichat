import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { permissionBroker } from "./queue.js";

describe("permissionBroker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("resolves allow option", async () => {
    const p = permissionBroker.request({
      title: "Write file?",
      conversationId: "c1",
      runId: "r1",
      options: [
        { optionId: "allow-once", name: "Allow once" },
        { optionId: "deny", name: "Deny" },
      ],
      timeoutMs: 0,
      hardTimeoutMs: 0,
    });
    const pending = permissionBroker.listPending("c1");
    expect(pending.length).toBeGreaterThanOrEqual(1);
    const id = pending[pending.length - 1]!.id;
    const ok = permissionBroker.resolve(id, "allow-once");
    expect(ok).toBe(true);
    await expect(p).resolves.toBe("allow-once");
  });

  it("deny via null", async () => {
    const p = permissionBroker.request({
      title: "Shell?",
      options: [{ optionId: "allow", name: "Allow" }],
      timeoutMs: 0,
      hardTimeoutMs: 0,
    });
    const id = permissionBroker.listPending().slice(-1)[0]!.id;
    permissionBroker.resolve(id, null);
    await expect(p).resolves.toBeNull();
  });

  it("cancelForRun expires pending", async () => {
    const p = permissionBroker.request({
      title: "x",
      runId: "run-x",
      options: [{ optionId: "allow", name: "Allow" }],
      timeoutMs: 0,
      hardTimeoutMs: 0,
    });
    permissionBroker.cancelForRun("run-x");
    await expect(p).resolves.toBeNull();
  });

  it("soft timeout re-emits request without resolving", async () => {
    const seen: string[] = [];
    const onReq = (r: { id: string }) => seen.push(r.id);
    const onSoft = () => seen.push("soft");
    permissionBroker.on("request", onReq);
    permissionBroker.on("soft_expired", onSoft);

    const p = permissionBroker.requestWithReason({
      title: "need allow",
      options: [{ optionId: "allow", name: "Allow" }],
      timeoutMs: 1000,
      hardTimeoutMs: 0, // never hard-expire
    });

    expect(permissionBroker.listPending().length).toBe(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(seen).toContain("soft");
    // Still pending — agent still waiting
    expect(permissionBroker.listPending().length).toBe(1);

    const id = permissionBroker.listPending()[0]!.id;
    permissionBroker.resolve(id, "allow");
    await expect(p).resolves.toEqual({ optionId: "allow", reason: "selected" });

    permissionBroker.off("request", onReq);
    permissionBroker.off("soft_expired", onSoft);
  });

  it("hard timeout eventually resolves timeout reason", async () => {
    const p = permissionBroker.requestWithReason({
      title: "late",
      options: [{ optionId: "allow", name: "Allow" }],
      timeoutMs: 0,
      hardTimeoutMs: 5000,
    });
    await vi.advanceTimersByTimeAsync(5000);
    await expect(p).resolves.toEqual({ optionId: null, reason: "timeout" });
  });
});
