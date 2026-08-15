import { describe, it, expect, beforeEach } from "vitest";
import path from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { UniChatStore } from "../store/db.js";
import { defaultSettings } from "../settings/store.js";
import {
  createRoundTable,
  defaultGroups,
  ensureTickets,
  exportRoundTableToChat,
  getRoundTable,
  getSetupOptions,
  normalizeGroups,
  type RoundTableSession,
} from "./round_table.js";
import type { ConversationPlan } from "../types.js";

describe("round_table", () => {
  let store: UniChatStore;
  let dataRoot: string;

  beforeEach(() => {
    dataRoot = mkdtempSync(path.join(tmpdir(), "unichat-rt-"));
    store = new UniChatStore(path.join(dataRoot, "test.db"));
  });

  function markCertified(room: RoundTableSession): void {
    room.state = "settled";
    room.phase = "settled";
    room.ticketReadiness = {
      ok: true,
      baselineId: "baseline-test",
      errors: [],
      certifiedAt: new Date().toISOString(),
      auditedByGroupIds: room.groups.map((g) => g.id),
    };
  }

  it("defaults to two ordered model pairs", () => {
    const settings = defaultSettings();
    const groups = defaultGroups(settings);
    expect(groups.length).toBe(2);
    expect(groups[0]!.seats.length).toBe(2);
    expect(groups[1]!.seats.length).toBe(2);
  });

  it("setup-options lists enabled agents and defaults", () => {
    const settings = defaultSettings();
    const opts = getSetupOptions(settings);
    expect(opts.limits.minGroups).toBe(1);
    expect(opts.defaults.groups.length).toBe(2);
    expect(opts.enabledAgents.length).toBeGreaterThan(0);
  });

  it("normalizeGroups rejects missing agent", () => {
    const settings = defaultSettings();
    expect(() =>
      normalizeGroups(
        [
          {
            name: "A",
            seats: [
              { agentId: "nope", role: "proposer" },
              { agentId: "nope", role: "critic" },
            ],
          },
          {
            name: "B",
            seats: [
              { agentId: "nope", role: "proposer" },
              { agentId: "nope", role: "critic" },
            ],
          },
        ],
        settings,
      ),
    ).toThrow(/missing or disabled/);
  });

  it("normalizeGroups rejects wrong cardinality", () => {
    const settings = defaultSettings();
    expect(() => normalizeGroups([], settings)).toThrow(/1-6 groups/);
  });

  it("accepts more than two ordered groups", () => {
    const settings = defaultSettings();
    const defaults = getSetupOptions(settings).defaults.groups;
    const groups = normalizeGroups(
      [defaults[0]!, defaults[1]!, { ...defaults[0]!, name: "Final pair" }],
      settings,
    );
    expect(groups).toHaveLength(3);
    expect(groups[2]!.name).toBe("Final pair");
  });

  it("createRoundTable stores custom groups", () => {
    const settings = defaultSettings();
    const editor = settings.pipeline.editorAgentId;
    // Use editor for proposers (primary); reviewer only as critic when distinct
    const critic =
      settings.agents.find(
        (a) =>
          a.enabled &&
          a.id !== editor &&
          a.rolesAllowed?.includes("reviewer"),
      )?.id || editor;
    const room = createRoundTable({
      folder: dataRoot,
      prompt: "Add caching layers",
      settings,
      groups: [
        {
          name: "Builders",
          seats: [
            { agentId: editor, role: "proposer", label: "Lead" },
            { agentId: critic, role: "critic", label: "Check" },
          ],
        },
        {
          name: "Critics",
          seats: [
            { agentId: editor, role: "proposer", label: "Lead B" },
            { agentId: critic, role: "critic", label: "Check B" },
          ],
        },
      ],
    });
    expect(room.groups[0]!.name).toBe("Builders");
    expect(room.groups[0]!.seats[0]!.name).toBe("Lead");
    expect(getRoundTable(room.id)?.prompt).toBe("Add caching layers");
  });

  it("createRoundTable rejects missing folder", () => {
    const settings = defaultSettings();
    expect(() =>
      createRoundTable({
        folder: path.join(dataRoot, "does-not-exist"),
        prompt: "x",
        settings,
      }),
    ).toThrow(/does not exist/);
  });

  it("ensureTickets adds fallback", () => {
    const empty: ConversationPlan = {
      goals: [],
      risks: [],
      steps: [],
      openQuestions: [],
      tickets: [],
      rawText: "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const next = ensureTickets(empty, "do the thing");
    expect(next.tickets).toHaveLength(1);
  });

  it("export replaces draft board on existing conversation (option A)", () => {
    const settings = defaultSettings();
    const room = createRoundTable({
      folder: dataRoot,
      prompt: "Ship feature X",
      settings,
    });
    const plan: ConversationPlan = {
      goals: ["g"],
      risks: [],
      steps: [],
      openQuestions: [],
      tickets: [
        {
          id: "t1",
          title: "From table",
          description: "Round table ticket",
          status: "queued",
        },
      ],
      rawText: "x",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      approvalStatus: "draft",
    };
    room.plan = plan;
    markCertified(room);

    const conv = store.createConversation({
      id: "c1",
      title: "Old chat",
      roots: [{ path: dataRoot, access: "read-write" }],
      baselineMode: "include_local",
      mode: "plan",
    });
    store.updateConversationMeta(conv.id, {
      plan: {
        ...plan,
        tickets: [
          {
            id: "old",
            title: "Old ticket",
            description: "should be replaced",
            status: "queued",
          },
        ],
        approvalStatus: "draft",
      },
    });

    const result = exportRoundTableToChat({
      roomId: room.id,
      store,
      conversationId: conv.id,
    });
    expect(result.replaced).toBe(true);
    const after = store.getConversation(conv.id)!;
    expect(after.plan?.tickets[0]!.id).toBe("t1");
  });

  it("export rejects non-draft approved board", () => {
    const settings = defaultSettings();
    const room = createRoundTable({
      folder: dataRoot,
      prompt: "x",
      settings,
    });
    room.plan = {
      goals: [],
      risks: [],
      steps: [],
      openQuestions: [],
      tickets: [
        { id: "t1", title: "T", description: "d", status: "queued" },
      ],
      rawText: "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      approvalStatus: "draft",
    };
    markCertified(room);

    const conv = store.createConversation({
      id: "c2",
      title: "Approved chat",
      roots: [{ path: dataRoot, access: "read-write" }],
      baselineMode: "include_local",
      mode: "plan",
    });
    store.updateConversationMeta(conv.id, {
      plan: {
        ...room.plan!,
        approvalStatus: "approved",
        tickets: [
          { id: "old", title: "Keep", description: "x", status: "queued" },
        ],
      },
    });

    expect(() =>
      exportRoundTableToChat({
        roomId: room.id,
        store,
        conversationId: conv.id,
      }),
    ).toThrow(/only draft/);
  });

  it("export creates new conversation when id omitted", () => {
    const settings = defaultSettings();
    const room = createRoundTable({
      folder: dataRoot,
      prompt: "New room plan",
      settings,
    });
    room.plan = {
      goals: [],
      risks: [],
      steps: [],
      openQuestions: [],
      tickets: [
        { id: "t9", title: "T9", description: "d", status: "queued" },
      ],
      rawText: "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      approvalStatus: "draft",
    };
    markCertified(room);

    const result = exportRoundTableToChat({ roomId: room.id, store });
    expect(result.replaced).toBe(false);
    expect(store.getConversation(result.conversationId)?.plan?.tickets[0]!.id).toBe(
      "t9",
    );
  });
});
