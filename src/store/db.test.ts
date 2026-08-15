import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { UniChatStore } from "./db.js";

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true })));
});

describe("conversation seats and sticky bindings", () => {
  it("persists proposer/reviewer choices and independent model bindings", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "unichat-store-"));
    dirs.push(dir);
    const store = new UniChatStore(path.join(dir, "db.sqlite"));
    store.createConversation({
      id: "c1",
      title: "Chat",
      roots: [{ path: dir, access: "read-write" }],
      baselineMode: "include_local",
      proposer: { agentId: "codex", model: "p-model" },
      reviewer: { agentId: "grok", model: "r-model" },
    });
    store.upsertSessionBinding({
      conversationId: "c1",
      role: "editor",
      agentId: "codex",
      configKey: "model-a",
      access: "read-only",
      acpSessionId: "s1",
      cwd: dir,
      status: "live",
    });
    store.upsertSessionBinding({
      conversationId: "c1",
      role: "editor",
      agentId: "codex",
      configKey: "model-b",
      access: "read-only",
      acpSessionId: "s2",
      cwd: dir,
      status: "live",
    });

    expect(store.getConversation("c1")?.proposer?.model).toBe("p-model");
    expect(store.getConversation("c1")?.reviewer?.model).toBe("r-model");
    expect(store.listSessionBindings("c1")).toHaveLength(2);
    store.setConversationEpoch({
      conversationId: "c1",
      destinationRoot: dir,
      baselineMode: "include_local",
      isolationPath: path.join(dir, "isolation"),
      baselineId: "baseline",
      workDir: path.join(dir, "run"),
      generation: 1,
      updatedAt: new Date().toISOString(),
    });
    expect(store.listConversationEpochs()).toHaveLength(1);
    store.close();
  });
});
