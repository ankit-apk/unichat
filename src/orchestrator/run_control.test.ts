import { describe, it, expect, beforeEach } from "vitest";
import {
  attachClient,
  cancelRun,
  isCancelled,
  registerActiveRun,
  unregisterActiveRun,
} from "./run_control.js";

describe("run_control", () => {
  beforeEach(async () => {
    // cancel any leftover test handles by unregistering known ids
    unregisterActiveRun("r1");
    unregisterActiveRun("r2");
  });

  it("registers and cancels with client cancel()", async () => {
    registerActiveRun("r1", "c1");
    let cancelled = false;
    attachClient("r1", {
      cancel: async () => {
        cancelled = true;
      },
    });
    expect(isCancelled("r1")).toBe(false);
    const ok = await cancelRun("r1");
    expect(ok).toBe(true);
    expect(isCancelled("r1")).toBe(true);
    expect(cancelled).toBe(true);
    unregisterActiveRun("r1");
    expect(isCancelled("r1")).toBe(false);
  });

  it("returns false for unknown run", async () => {
    expect(await cancelRun("missing")).toBe(false);
  });
});
