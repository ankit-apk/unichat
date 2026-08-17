/**
 * Local Express API + static UI for UniChat.
 * Serves conversations, runs, permissions, settings, and git helpers.
 * Auth/origin guards apply unless UNICHAT_ALLOW_INSECURE is set.
 */
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { v4 as uuid } from "uuid";
import { getDbPath } from "./config.js";
import { UniChatStore } from "./store/db.js";
import {
  executeAlignRun,
  approveAndApply,
  finalizeSuccessfulApply,
  retryFailedRun,
  resetConversationSessions,
  approveMoreCycles,
} from "./orchestrator/run.js";
import { executeWorkflowRun } from "./orchestrator/workflow.js";
import { withConversationLock } from "./orchestrator/run_lock.js";
import { cancelRun } from "./orchestrator/run_control.js";
import {
  listBuiltinRecipes,
  resolveRunInvocation,
} from "./orchestrator/builtin_recipes.js";
import {
  createRoundTable,
  executeRoundTable,
  exportRoundTableToChat,
  getRoundTable,
  getSetupOptions,
  listRoundTables,
} from "./orchestrator/round_table.js";
import { reviewRunResponse } from "./orchestrator/on_demand_review.js";
import { createTicketsFromPlan } from "./orchestrator/create_tickets.js";
import type {
  AgentSelection,
  AgentProfile,
  BaselineMode,
  ConversationMode,
  PipelineSettings,
} from "./types.js";
import {
  loadSettings,
  patchSettings,
  profileToAgentConfig,
} from "./settings/store.js";
import { normalizeAgentSelection } from "./agents/selection.js";
import { AcpClient } from "./acp/client.js";
import {
  fetchAgentCatalog,
  parseAcpConfigOptions,
  type AgentCatalog,
} from "./agents/models.js";
import { loadDiffForRun } from "./orchestrator/diff_view.js";
import {
  authDisabled,
  createAuthMiddleware,
  createOriginGuard,
  getOrCreateApiToken,
} from "./server/auth.js";
import { permissionBroker } from "./permissions/queue.js";
import { recoverAllIncompleteApplies } from "./apply/recover.js";
import { runRetention } from "./retention/cleanup.js";
import { sandboxStatus } from "./sandbox/spawn.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function startServer(opts: {
  port: number;
  dataRoot: string;
}): Promise<void> {
  const store = new UniChatStore(getDbPath(opts.dataRoot));
  const apiToken = getOrCreateApiToken(opts.dataRoot);

  // Crash recovery: roll back incomplete applies
  try {
    const recovered = await recoverAllIncompleteApplies(opts.dataRoot);
    if (recovered.length) {
      console.log(
        `Recovered ${recovered.length} incomplete apply journal(s):`,
        recovered.map((r) => r.message).join("; "),
      );
    }
  } catch (e) {
    console.warn("Apply recovery warning:", e);
  }

  // Retention (best-effort on boot)
  try {
    const report = await runRetention({ dataRoot: opts.dataRoot, store });
    if (report.removedRunDirs.length || report.prunedRawEvents) {
      console.log(
        `Retention: removed ${report.removedRunDirs.length} run dir(s), pruned ${report.prunedRawEvents} raw events`,
      );
    }
  } catch (e) {
    console.warn("Retention warning:", e);
  }

  const app = express();
  app.use(express.json({ limit: "4mb" }));
  app.use(createOriginGuard());
  app.use(createAuthMiddleware(apiToken));

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      name: "unichat",
      version: "0.1.0",
      sandbox: sandboxStatus(),
      authRequired: !authDisabled(),
    });
  });

  app.get("/api/auth/status", (_req, res) => {
    res.json({
      authRequired: !authDisabled(),
      // Token only returned on loopback bootstrap so the UI can store it once
      token: authDisabled() ? null : apiToken,
      tokenFile: path.join(opts.dataRoot, "api-token"),
    });
  });

  app.get("/api/permissions", (req, res) => {
    const conv = typeof req.query.conversationId === "string"
      ? req.query.conversationId
      : undefined;
    res.json({ pending: permissionBroker.listPending(conv) });
  });

  app.post("/api/permissions/:id/resolve", (req, res) => {
    const body = (req.body ?? {}) as {
      optionId?: string | null;
      allow?: boolean;
    };
    let optionId: string | null =
      body.optionId === undefined ? null : body.optionId;
    if (body.allow === true && !optionId) optionId = "allow";
    if (body.allow === false) optionId = null;
    const ok = permissionBroker.resolve(req.params.id!, optionId);
    if (!ok) {
      res.status(404).json({ error: "Permission request not found or expired" });
      return;
    }
    res.json({ ok: true });
  });

  app.post("/api/admin/retention", async (_req, res) => {
    try {
      const report = await runRetention({ dataRoot: opts.dataRoot, store });
      res.json(report);
    } catch (e) {
      res.status(500).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  app.post("/api/admin/recover-applies", async (_req, res) => {
    try {
      const results = await recoverAllIncompleteApplies(opts.dataRoot);
      res.json({ results });
    } catch (e) {
      res.status(500).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  app.get("/api/settings", (_req, res) => {
    res.json(loadSettings(opts.dataRoot));
  });

  /**
   * Workflow-first picker catalog: built-ins + user Team Recipes.
   * Clients should prefer recipeId on POST /api/runs.
   */
  app.get("/api/recipes", (_req, res) => {
    const settings = loadSettings(opts.dataRoot);
    const custom = (settings.workflows || []).map((w) => ({
      id: w.id,
      name: w.name,
      summary: w.description || "Custom team recipe",
      description: w.description || "",
      source: "custom" as const,
      stepCount: w.steps?.length ?? 0,
    }));
    res.json({
      defaultRecipeId: "builtin.smart",
      builtins: listBuiltinRecipes().map((r) => ({
        ...r,
        source: "builtin" as const,
      })),
      custom,
    });
  });

  app.patch("/api/settings", (req, res) => {
    try {
      const body = req.body as {
        pipeline?: Partial<PipelineSettings>;
        agents?: AgentProfile[];
        personas?: import("./types.js").Persona[];
        workflows?: import("./types.js").Workflow[];
      };
      const next = patchSettings(opts.dataRoot, body);
      res.json(next);
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  // --- Round table (D036) -------------------------------------------------

  app.get("/api/round-tables/setup-options", (_req, res) => {
    const settings = loadSettings(opts.dataRoot);
    res.json(getSetupOptions(settings));
  });

  app.get("/api/round-tables", (_req, res) => {
    res.json({ rooms: listRoundTables() });
  });

  app.get("/api/round-tables/:id", (req, res) => {
    const room = getRoundTable(req.params.id!);
    if (!room) {
      res.status(404).json({ error: "Round table not found" });
      return;
    }
    res.json({ room });
  });

  app.post("/api/round-tables", (req, res) => {
    try {
      const body = req.body as {
        folder?: string;
        prompt?: string;
        baselineMode?: "include_local" | "from_head";
        groups?: Array<{
          name?: string;
          seats: Array<{
            agentId: string;
            role: "proposer" | "critic";
            model?: string;
            reasoning?: string;
            label?: string;
          }>;
        }>;
      };
      if (!body.folder || !body.prompt?.trim()) {
        res.status(400).json({ error: "folder and prompt required" });
        return;
      }
      const settings = loadSettings(opts.dataRoot);
      const room = createRoundTable({
        folder: body.folder,
        prompt: body.prompt,
        baselineMode: body.baselineMode,
        groups: body.groups,
        settings,
      });
      res.status(201).json({ room });
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  /** NDJSON stream: run the room (plan-only multi-group). */
  app.post("/api/round-tables/:id/start", async (req, res) => {
    const room = getRoundTable(req.params.id!);
    if (!room) {
      res.status(404).json({ error: "Round table not found" });
      return;
    }
    res.writeHead(200, {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    const write = (obj: unknown) => {
      res.write(JSON.stringify(obj) + "\n");
    };
    try {
      const final = await executeRoundTable({
        roomId: room.id,
        store,
        dataRoot: opts.dataRoot,
        onEvent: (ev) => write({ type: "event", event: ev }),
      });
      write({ type: "done", room: final });
    } catch (e) {
      write({
        type: "error",
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      res.end();
    }
  });

  /**
   * Export settled tickets to chat.
   * body.conversationId omitted → new chat; present → replace draft board (D036 A).
   */
  app.post("/api/round-tables/:id/export", (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        conversationId?: string;
        title?: string;
      };
      const result = exportRoundTableToChat({
        roomId: req.params.id!,
        store,
        conversationId: body.conversationId,
        title: body.title,
      });
      res.json({
        ...result,
        conversation: store.getConversation(result.conversationId),
        room: getRoundTable(req.params.id!),
      });
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  /** List models / selectors for an agent (CLI catalog; no free-text required). */
  app.get("/api/agents/:id/models", async (req, res) => {
    const settings = loadSettings(opts.dataRoot);
    const profile = settings.agents.find((a) => a.id === req.params.id);
    if (!profile) {
      res.status(404).json({ error: "agent not found" });
      return;
    }
    try {
      const catalog = await fetchAgentCatalog(profile);
      applyFetchedCatalog(profile, catalog);
      const next = patchSettings(opts.dataRoot, { agents: settings.agents });
      res.json({ ok: true, catalog: profile.catalog, settings: next });
    } catch (e) {
      res.status(502).json({
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  /** Quick connect probe: ACP caps + CLI model catalog. */
  app.post("/api/agents/:id/probe", async (req, res) => {
    const settings = loadSettings(opts.dataRoot);
    const profile = settings.agents.find((a) => a.id === req.params.id);
    if (!profile) {
      res.status(404).json({ error: "agent not found" });
      return;
    }
    const role = profile.rolesAllowed.includes("primary")
      ? "primary"
      : "reviewer";
    const agent = profileToAgentConfig(profile, role);
    const cwd = path.resolve(
      settings.pipeline.defaultFolder || opts.dataRoot,
    );
    const client = new AcpClient({
      agent,
      cwd,
      roots: [{ path: cwd, access: "read-only" }],
      autoApprovePermissions: false,
      requestTimeoutMs: 90_000,
    });

    let catalog: AgentCatalog | null = null;
    try {
      catalog = await fetchAgentCatalog(profile);
    } catch {
      catalog = null;
    }

    try {
      const caps = await client.initialize();
      await client.authenticateIfNeeded();
      let sessionConfigRaw: unknown = null;
      try {
        const sessionResult = (await client.request("session/new", {
          cwd,
          mcpServers: [],
        })) as Record<string, unknown>;
        sessionConfigRaw =
          sessionResult.configOptions ??
          sessionResult.sessionConfigOptions ??
          null;
        if (sessionResult.sessionId) {
          // best-effort close
          try {
            await client.request(
              "session/close",
              { sessionId: sessionResult.sessionId },
              5_000,
            );
          } catch {
            /* */
          }
        }
      } catch {
        /* session/new optional for probe catalog */
      }

      const raw = caps.raw as Record<string, unknown> | undefined;
      const agentCaps = (caps.agentCapabilities ?? {}) as Record<
        string,
        unknown
      >;
      const sessionCaps = (agentCaps.sessionCapabilities ??
        agentCaps.session ??
        {}) as Record<string, unknown>;
      const configOptionsRaw =
        sessionConfigRaw ??
        sessionCaps.configOptions ??
        raw?.configOptions ??
        [];
      const acpOptions = parseAcpConfigOptions(configOptionsRaw);
      const configOptionIds = acpOptions.map((o) => o.id);

      // Merge CLI catalog with ACP select options (ACP wins on same id).
      const base = catalog ?? {
        agentId: profile.id,
        models: [],
        reasoningLevels: [],
        options: [],
        fetchedAt: new Date().toISOString(),
        source: "none" as const,
      };
      const byId = new Map(base.options.map((o) => [o.id, o]));
      for (const o of acpOptions) {
        byId.set(o.id, o);
      }
      const mergedOptions = [...byId.values()];
      const modelsFromAcp =
        mergedOptions.find((o) => o.id === "model" || o.category === "model")
          ?.options ?? base.models;
      const reasoningFromAcp =
        mergedOptions.find(
          (o) =>
            o.id === "thought_level" ||
            o.category === "thought_level" ||
            o.id.includes("reason"),
        )?.options ?? base.reasoningLevels;

      const merged: AgentCatalog = {
        ...base,
        models: modelsFromAcp?.length ? modelsFromAcp : base.models,
        reasoningLevels: reasoningFromAcp?.length
          ? reasoningFromAcp
          : base.reasoningLevels,
        options: mergedOptions.length ? mergedOptions : base.options,
        source:
          catalog?.source === "cli" && acpOptions.length
            ? "mixed"
            : acpOptions.length
              ? "acp"
              : catalog?.source ?? "none",
        fetchedAt: new Date().toISOString(),
      };

      applyFetchedCatalog(profile, merged);

      profile.lastProbe = {
        at: new Date().toISOString(),
        ok: true,
        protocolVersion:
          typeof caps.protocolVersion === "number"
            ? caps.protocolVersion
            : Number(caps.protocolVersion) || undefined,
        implementation: caps.implementation,
        configOptionIds,
      };
      const next = patchSettings(opts.dataRoot, { agents: settings.agents });
      res.json({
        ok: true,
        probe: profile.lastProbe,
        catalog: profile.catalog,
        capabilities: {
          protocolVersion: caps.protocolVersion,
          implementation: caps.implementation,
          authMethods: caps.authMethods,
          configOptionIds,
        },
        settings: next,
      });
    } catch (e) {
      // Still attach CLI catalog if we got it
      if (catalog && catalog.models.length) {
        profile.catalog = catalogToStored(catalog);
      }
      profile.lastProbe = {
        at: new Date().toISOString(),
        ok: false,
        error: e instanceof Error ? e.message : String(e),
      };
      const next = patchSettings(opts.dataRoot, { agents: settings.agents });
      res.status(502).json({
        ok: false,
        error: profile.lastProbe.error,
        catalog: profile.catalog,
        settings: next,
      });
    } finally {
      await client.close().catch(() => {});
    }
  });

  app.get("/api/conversations", (_req, res) => {
    res.json(
      store.listConversations().map((conversation) => {
        const latest = store.listRuns(conversation.id)[0];
        return {
          ...conversation,
          latestRun: latest
            ? {
                state: latest.state,
                outcome: latest.outcome,
                changeCount: latest.checkpoint?.changeCount ?? 0,
                updatedAt: latest.updatedAt,
              }
            : null,
        };
      }),
    );
  });

  app.post("/api/conversations", (req, res) => {
    const body = req.body as {
      title?: string;
      folder: string;
      baselineMode?: BaselineMode;
      proposer?: AgentSelection;
      reviewer?: AgentSelection | null;
    };
    if (!body.folder) {
      res.status(400).json({ error: "folder required" });
      return;
    }
    try {
      const settings = loadSettings(opts.dataRoot);
      const proposer = normalizeAgentSelection(
        settings,
        body.proposer,
        "proposer",
      )!;
      const reviewer = normalizeAgentSelection(
        settings,
        body.reviewer,
        "reviewer",
      );
      const conv = store.createConversation({
        id: uuid(),
        title: body.title || path.basename(body.folder),
        roots: [{ path: path.resolve(body.folder), access: "read-write" }],
        baselineMode: body.baselineMode ?? "include_local",
        proposer,
        reviewer,
      });
      res.json(conv);
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  app.get("/api/conversations/:id", (req, res) => {
    const c = store.getConversation(req.params.id!);
    if (!c) {
      res.status(404).json({ error: "not found" });
      return;
    }
    const settings = loadSettings(opts.dataRoot);
    res.json({
      conversation: c,
      timeline: store.listTimeline(c.id),
      runs: store.listRuns(c.id),
      agentContext: buildAgentContext(settings, c.mode),
    });
  });

  app.patch("/api/conversations/:id", (req, res) => {
    const c = store.getConversation(req.params.id!);
    if (!c) {
      res.status(404).json({ error: "not found" });
      return;
    }
    const body = req.body as {
      mode?: ConversationMode;
      plan?: null;
      proposer?: AgentSelection;
      reviewer?: AgentSelection | null;
    };
    try {
      const settings = loadSettings(opts.dataRoot);
      const proposer =
        body.proposer === undefined
          ? undefined
          : normalizeAgentSelection(settings, body.proposer, "proposer")!;
      const reviewer =
        body.reviewer === undefined
          ? undefined
          : normalizeAgentSelection(settings, body.reviewer, "reviewer");
      store.updateConversationMeta(c.id, {
        mode: body.mode,
        plan: body.plan === null ? null : undefined,
        proposer,
        reviewer,
      });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    const updated = store.getConversation(c.id);
    res.json({ conversation: updated });
  });

  /**
   * Human plan gate: approve | request_changes | set draft.
   * Approve unlocks a clean Execute path; request_changes marks draft for Plan iteration.
   */
  app.post("/api/conversations/:id/plan/approve", (req, res) => {
    const c = store.getConversation(req.params.id!);
    if (!c) {
      res.status(404).json({ error: "not found" });
      return;
    }
    if (!c.plan?.tickets?.length) {
      res.status(400).json({ error: "No plan tickets to approve" });
      return;
    }
    const body = (req.body ?? {}) as {
      action?: "approve" | "request_changes" | "draft";
    };
    const action = body.action || "approve";
    const now = new Date().toISOString();
    let plan = { ...c.plan };
    if (action === "approve") {
      plan = {
        ...plan,
        approvalStatus: "approved",
        approvedAt: now,
        updatedAt: now,
      };
    } else if (action === "request_changes") {
      plan = {
        ...plan,
        approvalStatus: "changes_requested",
        approvedAt: undefined,
        updatedAt: now,
      };
    } else {
      plan = {
        ...plan,
        approvalStatus: "draft",
        approvedAt: undefined,
        updatedAt: now,
      };
    }
    store.updateConversationMeta(c.id, { plan });
    store.addTimeline({
      id: uuid(),
      conversationId: c.id,
      kind: "plan_approval",
      actor: "user",
      summary:
        action === "approve"
          ? `Plan approved · ${plan.tickets.length} ticket(s) — ready for Execute`
          : action === "request_changes"
            ? "Plan changes requested — iterate in Plan mode"
            : "Plan set back to draft",
      payload: { action, plan, chatVisible: true },
      createdAt: now,
    });
    res.json({ conversation: store.getConversation(c.id), plan });
  });

  /** Git status for project folder (branch chip). */
  app.get("/api/git/status", async (req, res) => {
    try {
      const folder = String(req.query.folder || "");
      if (!folder) {
        res.status(400).json({ error: "folder query required" });
        return;
      }
      const { getGitStatus } = await import("./workspace/git.js");
      res.json(await getGitStatus(folder));
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  app.get("/api/git/branches", async (req, res) => {
    try {
      const folder = String(req.query.folder || "");
      if (!folder) {
        res.status(400).json({ error: "folder query required" });
        return;
      }
      const { listBranches } = await import("./workspace/git.js");
      res.json({ branches: await listBranches(folder) });
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  app.post("/api/git/create-branch", async (req, res) => {
    try {
      const body = req.body as {
        folder?: string;
        name?: string;
        checkout?: boolean;
        startPoint?: string;
      };
      if (!body.folder || !body.name) {
        res.status(400).json({ error: "folder and name required" });
        return;
      }
      const { createBranch } = await import("./workspace/git.js");
      const result = await createBranch(body.folder, body.name, {
        checkout: body.checkout !== false,
        startPoint: body.startPoint,
      });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  app.post("/api/git/checkout", async (req, res) => {
    try {
      const body = req.body as {
        folder?: string;
        name?: string;
        force?: boolean;
      };
      if (!body.folder || !body.name) {
        res.status(400).json({ error: "folder and name required" });
        return;
      }
      const { checkoutBranch } = await import("./workspace/git.js");
      const result = await checkoutBranch(body.folder, body.name, {
        force: body.force === true,
      });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  app.post("/api/git/sync", async (req, res) => {
    try {
      const body = req.body as {
        folder?: string;
        fromBranch?: string;
        strategy?: "merge" | "rebase";
      };
      if (!body.folder || !body.fromBranch) {
        res.status(400).json({ error: "folder and fromBranch required" });
        return;
      }
      const { syncFromBranch } = await import("./workspace/git.js");
      const result = await syncFromBranch(
        body.folder,
        body.fromBranch,
        body.strategy === "rebase" ? "rebase" : "merge",
      );
      res.status(result.ok ? 200 : 400).json(result);
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  app.get("/api/agent-context", (_req, res) => {
    const settings = loadSettings(opts.dataRoot);
    res.json(buildAgentContext(settings));
  });

  app.get("/api/runs/:id/diff", async (req, res) => {
    try {
      const run = store.getRun(req.params.id!);
      if (!run) {
        res.status(404).json({ error: "run not found" });
        return;
      }
      const epoch = store.getConversationEpoch(run.conversationId);
      const blobRoot =
        run.checkpoint?.blobRoot ||
        epoch?.blobRoot ||
        (epoch?.workDir ? path.join(epoch.workDir, "blobs") : undefined);
      const extraBlobRoots = [
        epoch?.blobRoot,
        epoch?.workDir ? path.join(epoch.workDir, "blobs") : undefined,
        run.checkpoint?.blobRoot,
        run.checkpoint?.workDir
          ? path.join(run.checkpoint.workDir, "blobs")
          : undefined,
      ].filter(Boolean) as string[];
      const diff = await loadDiffForRun(
        opts.dataRoot,
        run.id,
        run.patchBundlePath,
        {
          blobRoot,
          extraBlobRoots,
          isolationPath: run.isolationPath || run.checkpoint?.isolationPath,
          destinationRoot: run.destinationRoot,
        },
      );
      if (!diff) {
        res.status(404).json({ error: "no patch/diff for run" });
        return;
      }
      res.json(diff);
    } catch (e) {
      res.status(500).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  app.get("/api/conversations/:id/timeline", (req, res) => {
    res.json(store.listTimeline(req.params.id!));
  });

  app.get("/api/runs", (_req, res) => {
    res.json(store.listRuns());
  });

  app.get("/api/runs/:id", (req, res) => {
    const r = store.getRun(req.params.id!);
    if (!r) {
      res.status(404).json({ error: "not found" });
      return;
    }
    res.json(r);
  });

  app.post("/api/runs", async (req, res) => {
    const body = req.body as {
      conversationId?: string;
      folder: string;
      prompt: string;
      baselineMode?: BaselineMode;
      testCommand?: string;
      maxRounds?: number;
      autoApply?: boolean;
      autoApprovePermissions?: boolean;
      title?: string;
      forceNewSessions?: boolean;
      mode?: ConversationMode;
      ticketId?: string;
      clarifyFirst?: boolean;
      reviewPlanWithSecondAgent?: boolean;
      reviewAskWithSecondAgent?: boolean;
      /** Run a custom multi-persona workflow instead of stock modes. */
      workflowId?: string;
      /**
       * Workflow-first facade id: builtin.* or custom Team Recipe id.
       * Preferred over raw mode when present.
       */
      recipeId?: string;
      proposer?: AgentSelection;
      reviewer?: AgentSelection | null;
    };
    if (!body.folder || !body.prompt) {
      res.status(400).json({ error: "folder and prompt required" });
      return;
    }
    const settings = loadSettings(opts.dataRoot);
    const dest = path.resolve(body.folder);
    let conversationId = body.conversationId;
    const existingConv = conversationId
      ? store.getConversation(conversationId)
      : null;
    // Mode precedence for resolution: explicit body → stored conversation → settings default.
    const modeForResolve =
      body.mode ??
      existingConv?.mode ??
      settings.pipeline.defaultMode ??
      "auto";
    const invocation = resolveRunInvocation({
      recipeId: body.recipeId,
      workflowId: body.workflowId,
      mode: modeForResolve,
      defaultWorkflowId: settings.pipeline.defaultWorkflowId,
      skipReviewDefault: settings.pipeline.skipReviewDefault === true,
      autoApplyDefault: settings.pipeline.autoApplyDefault === true,
      // New chat clients always finish the proposer turn first. These flags
      // remain accepted only as an explicit legacy API compatibility path.
      reviewPlanWithSecondAgent: body.reviewPlanWithSecondAgent === true,
      reviewAskWithSecondAgent: body.reviewAskWithSecondAgent === true,
      bodyAutoApply: body.autoApply,
    });
    let proposerSelection: AgentSelection;
    let reviewerSelection: AgentSelection | null;
    try {
      proposerSelection = normalizeAgentSelection(
        settings,
        body.proposer ?? existingConv?.proposer,
        "proposer",
      )!;
      reviewerSelection = normalizeAgentSelection(
        settings,
        body.reviewer !== undefined
          ? body.reviewer
          : existingConv?.reviewer,
        "reviewer",
      );
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }
    if (
      invocation.recipeId === "builtin.ship_carefully" &&
      !reviewerSelection
    ) {
      res.status(400).json({
        error: "Ship carefully requires a reviewer model",
      });
      return;
    }
    if (!conversationId) {
      const conv = store.createConversation({
        id: uuid(),
        title: body.title || body.prompt.slice(0, 80),
        roots: [{ path: dest, access: "read-write" }],
        baselineMode:
          body.baselineMode ?? settings.pipeline.defaultBaselineMode,
        mode: invocation.mode,
        proposer: proposerSelection,
        reviewer: reviewerSelection,
      });
      conversationId = conv.id;
    } else {
      // Keep session title / mode in sync with the latest user intent
      store.updateConversationMeta(conversationId, {
        mode: invocation.mode,
        title: body.prompt.slice(0, 80),
        proposer: proposerSelection,
        reviewer: reviewerSelection,
      });
    }

    // Slash commands — never start a full pipeline (except /continue)
    const slash = parseSlashCommand(body.prompt);
    if (slash?.name === "reset") {
      const roles =
        slash.arg === "editor" || slash.arg === "proposer"
          ? (["editor"] as const)
          : slash.arg === "reviewer"
            ? (["reviewer"] as const)
            : undefined;
      const result = await resetConversationSessions(
        store,
        conversationId,
        roles ? [...roles] : undefined,
      );
      store.addTimeline({
        id: uuid(),
        conversationId,
        kind: "session_reset",
        actor: "system",
        summary:
          result.closed.length > 0
            ? `Sessions reset: ${result.closed.join(", ")}`
            : "No live agent sessions to reset (epoch cleared)",
        payload: { closed: result.closed, roles: roles ?? "all" },
        createdAt: new Date().toISOString(),
      });
      res.json({
        type: "slash",
        command: "reset",
        conversationId,
        closed: result.closed,
        message:
          result.closed.length > 0
            ? `Reset ${result.closed.join(", ")}. Next message starts new ACP sessions.`
            : "Agent sessions cleared for this conversation. Next message starts fresh.",
      });
      return;
    }

    if (slash?.name === "continue" || slash?.name === "more") {
      const runs = store.listRuns(conversationId);
      const paused = runs.find((r) => r.state === "awaiting_more_cycles");
      if (!paused) {
        res.status(400).json({
          type: "slash",
          command: "continue",
          conversationId,
          error: "No run is waiting for more cycles on this conversation",
        });
        return;
      }
      const extra = Number(slash.arg) || 3;
      res.writeHead(200, {
        "Content-Type": "application/x-ndjson",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      const write = (obj: unknown) => {
        res.write(JSON.stringify(obj) + "\n");
      };
      try {
        write({
          type: "start",
          conversationId,
          moreCycles: true,
          runId: paused.id,
        });
        const run = await approveMoreCycles(
          store,
          opts.dataRoot,
          paused.id,
          extra,
          (ev) => write({ type: "event", event: ev }),
        );
        write({ type: "done", run });
      } catch (e) {
        write({
          type: "error",
          error: e instanceof Error ? e.message : String(e),
        });
      } finally {
        res.end();
      }
      return;
    }

    res.writeHead(200, {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });

    const write = (obj: unknown) => {
      res.write(JSON.stringify(obj) + "\n");
    };

    try {
      write({
        type: "start",
        conversationId,
        recipeId: invocation.recipeId,
        recipeLabel: invocation.label,
        recipeSource: invocation.source,
      });
      const mode = invocation.mode;
      // Permissions: never auto-approve for RO modes; Execute uses settings or body.
      const autoApprove =
        mode === "ask" || mode === "plan" || mode === "tickets"
          ? false
          : body.autoApprovePermissions === true ||
            (settings.pipeline as { autoApprovePermissions?: boolean })
              .autoApprovePermissions === true;

      const onPerm = (req: unknown) => {
        write({ type: "permission", request: req });
      };
      const onSoft = (req: unknown) => {
        write({
          type: "permission",
          request: req,
          softExpired: true,
          message: "Still waiting for permission — please Allow or Deny",
        });
      };
      permissionBroker.on("request", onPerm);
      permissionBroker.on("soft_expired", onSoft);
      try {
        const workflowId = invocation.workflowId;

        const run = await withConversationLock(conversationId, () => {
          if (workflowId) {
            return executeWorkflowRun({
              store,
              dataRoot: opts.dataRoot,
              conversationId,
              destinationRoot: dest,
              prompt: body.prompt,
              workflowId,
              baselineMode:
                body.baselineMode ?? settings.pipeline.defaultBaselineMode,
              testCommand:
                (body.testCommand ?? settings.pipeline.defaultTestCommand) ||
                undefined,
              maxRounds: body.maxRounds ?? settings.pipeline.maxRounds,
              autoApply: invocation.autoApply,
              autoApprovePermissions: autoApprove,
              onEvent: (ev) => write({ type: "event", event: ev }),
            });
          }
          return executeAlignRun({
            store,
            dataRoot: opts.dataRoot,
            conversationId,
            destinationRoot: dest,
            baselineMode:
              body.baselineMode ?? settings.pipeline.defaultBaselineMode,
            prompt: body.prompt,
            testCommand:
              (body.testCommand ?? settings.pipeline.defaultTestCommand) ||
              undefined,
            maxRounds: body.maxRounds ?? settings.pipeline.maxRounds,
            autoApply: invocation.autoApply,
            autoApprovePermissions: autoApprove,
            forceNewSessions: body.forceNewSessions,
            mode,
            skipReview: invocation.skipReview,
            ticketId: body.ticketId,
            clarifyFirst:
              body.clarifyFirst ?? settings.pipeline.clarifyFirst === true,
            reviewPlanWithSecondAgent: invocation.reviewPlanWithSecondAgent,
            reviewAskWithSecondAgent: invocation.reviewAskWithSecondAgent,
            proposerSelection,
            reviewerSelection,
            onEvent: (ev) => write({ type: "event", event: ev }),
          });
        });
        write({ type: "done", run, recipeId: invocation.recipeId });
      } finally {
        permissionBroker.off("request", onPerm);
        permissionBroker.off("soft_expired", onSoft);
      }
    } catch (e) {
      write({
        type: "error",
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      res.end();
    }
  });

  /** Mint executor tickets from a completed prose plan. */
  app.post("/api/runs/:id/tickets", async (req, res) => {
    const prior = store.getRun(req.params.id!);
    if (!prior) {
      res.status(404).json({ error: "run not found" });
      return;
    }
    const body = (req.body ?? {}) as {
      proposer?: AgentSelection | null;
    };
    res.writeHead(200, {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    const write = (obj: unknown) => {
      res.write(JSON.stringify(obj) + "\n");
    };
    try {
      write({
        type: "start",
        conversationId: prior.conversationId,
        runId: prior.id,
        tickets: true,
      });
      const run = await withConversationLock(prior.conversationId, () =>
        createTicketsFromPlan({
          store,
          dataRoot: opts.dataRoot,
          runId: prior.id,
          proposerSelection: body.proposer,
          onEvent: (event) => write({ type: "event", event }),
        }),
      );
      write({ type: "done", run, tickets: true });
    } catch (error) {
      write({
        type: "error",
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      res.end();
    }
  });

  /** User-triggered second opinion after a read-only proposer response. */
  app.post("/api/runs/:id/review", async (req, res) => {
    const prior = store.getRun(req.params.id!);
    if (!prior) {
      res.status(404).json({ error: "run not found" });
      return;
    }
    const body = (req.body ?? {}) as {
      reviewer?: AgentSelection | null;
    };
    res.writeHead(200, {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    const write = (obj: unknown) => {
      res.write(JSON.stringify(obj) + "\n");
    };
    try {
      write({
        type: "start",
        conversationId: prior.conversationId,
        runId: prior.id,
        review: true,
      });
      const run = await withConversationLock(prior.conversationId, () =>
        reviewRunResponse({
          store,
          dataRoot: opts.dataRoot,
          runId: prior.id,
          reviewerSelection: body.reviewer,
          onEvent: (event) => write({ type: "event", event }),
        }),
      );
      write({ type: "done", run, review: true });
    } catch (error) {
      write({
        type: "error",
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      res.end();
    }
  });

  app.post("/api/runs/:id/apply", async (req, res) => {
    try {
      const body = (req.body ?? {}) as { paths?: string[]; force?: boolean };
      const run = await approveAndApply(store, opts.dataRoot, req.params.id!, {
        paths: body.paths,
        force: body.force === true,
      });
      res.json(run);
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  /** Resume a mid-apply journal (keep applied, finish pending). */
  app.post("/api/runs/:id/resume-apply", async (req, res) => {
    try {
      const run = store.getRun(req.params.id!);
      if (!run?.journalPath) {
        res.status(404).json({ error: "No journal for run" });
        return;
      }
      const workDir = path.join(opts.dataRoot, "runs", run.id);
      const epoch = store.getConversationEpoch(run.conversationId);
      const blobRoot =
        run.checkpoint?.blobRoot ||
        epoch?.blobRoot ||
        path.join(workDir, "blobs");
      const { BlobStore } = await import("./workspace/blobs.js");
      const blobStore = new BlobStore(blobRoot);
      await blobStore.init();
      const { recoverIncompleteJournal } = await import("./apply/recover.js");
      const result = await recoverIncompleteJournal(run.journalPath, {
        blobStore,
        preferResume: true,
        bundlePath: run.patchBundlePath,
      });
      if (result.action === "resumed_commit") {
        // Full remaining-bundle resume → promote ticket + clear epoch
        finalizeSuccessfulApply(store, run, { fullBundle: true });
      } else if (result.action === "quarantined") {
        run.state = "quarantined";
        run.outcome = "quarantined";
        run.error = result.message;
        store.updateRun(run);
      }
      res.json({ ...result, run: store.getRun(run.id) });
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  /** Stop an in-flight run: session/cancel on attached agents + cooperative abort. */
  app.post("/api/runs/:id/cancel", async (req, res) => {
    try {
      const id = req.params.id!;
      const found = await cancelRun(id);
      const run = store.getRun(id);
      if (run && found) {
        run.state = "cancelled";
        run.outcome = "cancelled";
        run.error = run.error || "Cancelled by user";
        store.updateRun(run);
        store.addTimeline({
          id: uuid(),
          conversationId: run.conversationId,
          runId: run.id,
          kind: "cancelled",
          actor: "user",
          summary: "Stop requested — cancelling agents",
          payload: { outcome: "cancelled" },
          createdAt: new Date().toISOString(),
        });
      }
      res.json({
        ok: found,
        runId: id,
        message: found
          ? "Cancel signalled"
          : "No active run with that id (may have already finished)",
        run: store.getRun(id),
      });
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  /** Stage-scoped retry for a failed run (preserves isolation when possible). */
  app.post("/api/runs/:id/retry", async (req, res) => {
    const body = (req.body ?? {}) as {
      stage?: "editor" | "review" | "full";
    };
    res.writeHead(200, {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    const write = (obj: unknown) => {
      res.write(JSON.stringify(obj) + "\n");
    };
    try {
      const prior = store.getRun(req.params.id!);
      if (!prior) {
        write({ type: "error", error: "run not found" });
        return;
      }
      write({ type: "start", conversationId: prior.conversationId, retry: true });
      const run = await retryFailedRun(
        store,
        opts.dataRoot,
        req.params.id!,
        body.stage,
        (ev) => write({ type: "event", event: ev }),
      );
      write({ type: "done", run });
    } catch (e) {
      write({
        type: "error",
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      res.end();
    }
  });

  /** Evidence / run report (durable audit JSON). */
  app.get("/api/runs/:id/report", async (req, res) => {
    try {
      const run = store.getRun(req.params.id!);
      if (!run) {
        res.status(404).json({ error: "run not found" });
        return;
      }
      const workDir =
        run.checkpoint?.workDir ||
        path.join(opts.dataRoot, "runs", run.id);
      const { readEvidenceReport } = await import("./orchestrator/evidence.js");
      const report = await readEvidenceReport(workDir);
      if (!report) {
        res.status(404).json({
          error: "No evidence report for this run yet",
          runId: run.id,
          hint: "Reports are written at synthesis / final gates",
        });
        return;
      }
      res.json({ runId: run.id, report, evidencePath: run.checkpoint?.evidencePath });
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  /** User approved more revision cycles after maxRounds pause. */
  app.post("/api/runs/:id/more-cycles", async (req, res) => {
    const body = (req.body ?? {}) as { additionalRounds?: number };
    res.writeHead(200, {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    });
    const write = (obj: unknown) => {
      res.write(JSON.stringify(obj) + "\n");
    };
    try {
      const prior = store.getRun(req.params.id!);
      if (!prior) {
        write({ type: "error", error: "run not found" });
        return;
      }
      write({
        type: "start",
        conversationId: prior.conversationId,
        moreCycles: true,
        runId: prior.id,
      });
      const run = await approveMoreCycles(
        store,
        opts.dataRoot,
        req.params.id!,
        body.additionalRounds ?? 3,
        (ev) => write({ type: "event", event: ev }),
      );
      write({ type: "done", run });
    } catch (e) {
      write({
        type: "error",
        error: e instanceof Error ? e.message : String(e),
      });
    } finally {
      res.end();
    }
  });

  app.post("/api/conversations/:id/sessions/reset", async (req, res) => {
    try {
      const body = (req.body ?? {}) as { roles?: Array<"editor" | "reviewer"> };
      const result = await resetConversationSessions(
        store,
        req.params.id!,
        body.roles,
      );
      store.addTimeline({
        id: uuid(),
        conversationId: req.params.id!,
        kind: "session_reset",
        actor: "system",
        summary:
          result.closed.length > 0
            ? `Sessions reset: ${result.closed.join(", ")}`
            : "No live agent sessions (epoch cleared)",
        payload: { closed: result.closed },
        createdAt: new Date().toISOString(),
      });
      res.json({ ok: true, ...result });
    } catch (e) {
      res.status(400).json({
        error: e instanceof Error ? e.message : String(e),
      });
    }
  });

  app.get("/api/conversations/:id/sessions", (req, res) => {
    res.json({
      bindings: store.listSessionBindings(req.params.id!),
      epoch: store.getConversationEpoch(req.params.id!),
    });
  });

  const uiCandidates = [
    // Flutter Web release build (preferred)
    path.join(__dirname, "..", "apps", "unichat_desktop", "build", "web"),
    // Compiled vanilla UI in dist/
    path.join(__dirname, "ui"),
    // Source vanilla UI (dev fallback)
    path.join(__dirname, "..", "src", "ui"),
    path.join(process.cwd(), "src", "ui"),
  ];
  const uiRoot = uiCandidates.find((p) =>
    existsSync(path.join(p, "index.html")),
  );
  if (uiRoot) {
    console.log(`Web UI: ${uiRoot}`);
    app.use(express.static(uiRoot));
    // Flutter Web uses hash/path routing — serve index.html for all non-API routes
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(uiRoot, "index.html"));
    });
  }

  await new Promise<void>((resolve) => {
    // Loopback only — never bind all interfaces (stateful local agent control plane)
    app.listen(opts.port, "127.0.0.1", () => {
      console.log(`UniChat UI/API listening on http://127.0.0.1:${opts.port}`);
      console.log(`Data: ${opts.dataRoot}`);
      if (!authDisabled()) {
        console.log(
          `API auth enabled — token in ${path.join(opts.dataRoot, "api-token")} (or UNICHAT_API_TOKEN)`,
        );
      } else {
        console.log("API auth DISABLED (UNICHAT_ALLOW_INSECURE=1)");
      }
      console.log(`Sandbox: ${JSON.stringify(sandboxStatus())}`);
      resolve();
    });
  });

  void refreshStoredAgentCatalogs(opts.dataRoot).then(
    () => console.log("Agent model catalogs refreshed"),
    (e) =>
      console.warn(
        "Catalog refresh skipped:",
        e instanceof Error ? e.message : e,
      ),
  );
}

function applyFetchedCatalog(
  profile: AgentProfile,
  catalog: AgentCatalog,
): void {
  profile.catalog = catalogToStored(catalog);
  if (catalog.defaultModel) {
    profile.configDefaults.model = catalog.defaultModel;
  }
  if (catalog.defaultReasoning) {
    profile.configDefaults.thought_level = catalog.defaultReasoning;
  }
}

function catalogToStored(catalog: AgentCatalog): NonNullable<
  import("./types.js").AgentProfile["catalog"]
> {
  return {
    fetchedAt: catalog.fetchedAt,
    source: catalog.source,
    models: catalog.models,
    reasoningLevels: catalog.reasoningLevels,
    options: catalog.options,
    defaultModel: catalog.defaultModel,
    defaultReasoning: catalog.defaultReasoning,
    error: catalog.error,
  };
}

async function refreshStoredAgentCatalogs(dataRoot: string): Promise<void> {
  const settings = loadSettings(dataRoot);
  let changed = false;
  for (const profile of settings.agents) {
    if (!profile.enabled) continue;
    const looksLikeCatalogAgent =
      profile.id === "grok" ||
      profile.id === "codex" ||
      /grok|codex/i.test(`${profile.command} ${profile.args.join(" ")}`);
    if (!looksLikeCatalogAgent) continue;
    try {
      const catalog = await fetchAgentCatalog(profile);
      if (!catalog.models.length) continue;
      applyFetchedCatalog(profile, catalog);
      changed = true;
      console.log(
        `  ${profile.id}: ${catalog.models.map((m) => m.id).join(", ") || "(none)"}` +
          (catalog.defaultModel ? ` (default ${catalog.defaultModel})` : ""),
      );
    } catch (e) {
      console.warn(
        `  ${profile.id} catalog failed:`,
        e instanceof Error ? e.message : e,
      );
    }
  }
  if (changed) patchSettings(dataRoot, { agents: settings.agents });
}

function parseSlashCommand(
  prompt: string,
): { name: string; arg?: string } | null {
  const t = prompt.trim();
  if (!t.startsWith("/")) return null;
  const parts = t.slice(1).split(/\s+/);
  const name = (parts[0] || "").toLowerCase();
  if (!name) return null;
  return { name, arg: parts[1]?.toLowerCase() };
}

function buildAgentContext(
  settings: ReturnType<typeof loadSettings>,
  mode?: ConversationMode,
) {
  const editor = settings.agents.find(
    (a) => a.id === settings.pipeline.editorAgentId,
  );
  const reviewer = settings.pipeline.reviewerAgentId
    ? settings.agents.find((a) => a.id === settings.pipeline.reviewerAgentId)
    : null;
  return {
    mode: mode || settings.pipeline.defaultMode || "auto",
    editor: editor
      ? {
          id: editor.id,
          name: editor.name,
          model: editor.configDefaults?.model ?? editor.catalog?.defaultModel ?? null,
          thinking:
            editor.configDefaults?.thought_level ??
            editor.catalog?.defaultReasoning ??
            null,
          command: editor.command,
        }
      : null,
    reviewer: reviewer
      ? {
          id: reviewer.id,
          name: reviewer.name,
          model:
            reviewer.configDefaults?.model ??
            reviewer.catalog?.defaultModel ??
            null,
          thinking:
            reviewer.configDefaults?.thought_level ??
            reviewer.catalog?.defaultReasoning ??
            null,
          command: reviewer.command,
        }
      : null,
  };
}
