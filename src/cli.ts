#!/usr/bin/env node
/**
 * UniChat CLI entrypoint (probe, chat, align run, server bootstrap).
 * Headless ACP harness over the same orchestrator as the web UI.
 */
import { Command } from "commander";
import path from "node:path";
import { v4 as uuid } from "uuid";
import { getDataRoot, getDbPath } from "./config.js";
import { UniChatStore } from "./store/db.js";
import { AcpClient } from "./acp/client.js";
import { defaultAgents, getAgent } from "./acp/registry.js";
import { createIsolation } from "./workspace/isolation.js";
import { executeAlignRun, approveAndApply } from "./orchestrator/run.js";
import { mkdir } from "node:fs/promises";
import { writeFile } from "node:fs/promises";

const program = new Command();
program
  .name("unichat")
  .description(
    "UniChat — multi-agent ACP chat with isolated edit, concrete review, journaled apply",
  )
  .version("0.1.0")
  .option("--data <dir>", "Data directory", process.env.UNICHAT_DATA);

program
  .command("probe")
  .description("Probe a single ACP agent with a short prompt")
  .argument("<agentId>", "grok | codex")
  .argument("[prompt]", "Prompt text", "Reply with exactly: pong")
  .option("--cwd <dir>", "Working directory", process.cwd())
  .action(async (agentId: string, prompt: string, opts: { cwd: string }) => {
    const agent = getAgent(agentId);
    const client = new AcpClient({
      agent,
      cwd: path.resolve(opts.cwd),
      roots: [{ path: path.resolve(opts.cwd), access: "read-only" }],
      autoApprovePermissions: false,
      requestTimeoutMs: 120_000,
    });
    try {
      console.log(`Spawning ${agent.command} ${agent.args.join(" ")}`);
      const caps = await client.initialize();
      console.log(
        "initialize:",
        JSON.stringify(
          {
            protocolVersion: caps.protocolVersion,
            implementation: caps.implementation,
            authMethods: caps.authMethods?.map((m) => m.id),
            agentCapabilities: caps.agentCapabilities,
          },
          null,
          2,
        ),
      );
      await client.authenticateIfNeeded();
      const sid = await client.newSession();
      console.log("session:", sid);
      const result = await client.prompt(prompt);
      console.log("stopReason:", result.stopReason);
      console.log("text:\n", result.text || "(empty)");
      if (!result.text) {
        console.error("stderr:\n", client.getStderr().slice(-2000));
      }
    } catch (e) {
      console.error("Probe failed:", e);
      console.error("stderr:\n", client.getStderr().slice(-4000));
      process.exitCode = 1;
    } finally {
      await client.close();
    }
  });

program
  .command("probe-matrix")
  .description("Write capability matrix for configured agents")
  .option("--out <file>", "Output path")
  .action(async (opts: { out?: string }) => {
    const dataRoot = getDataRoot(program.opts().data);
    const out =
      opts.out || path.join(dataRoot, "compat-matrix.json");
    const matrix: unknown[] = [];
    for (const agent of defaultAgents()) {
      const entry: Record<string, unknown> = {
        id: agent.id,
        command: agent.command,
        args: agent.args,
      };
      const client = new AcpClient({
        agent,
        cwd: process.cwd(),
        roots: [{ path: process.cwd(), access: "read-only" }],
        autoApprovePermissions: false,
        requestTimeoutMs: 60_000,
      });
      try {
        const caps = await client.initialize();
        entry.ok = true;
        entry.protocolVersion = caps.protocolVersion;
        entry.implementation = caps.implementation;
        entry.authMethods = caps.authMethods;
        entry.agentCapabilities = caps.agentCapabilities;
      } catch (e) {
        entry.ok = false;
        entry.error = e instanceof Error ? e.message : String(e);
        entry.stderr = client.getStderr().slice(-2000);
      } finally {
        await client.close().catch(() => {});
      }
      matrix.push(entry);
    }
    await writeFile(out, JSON.stringify(matrix, null, 2));
    console.log("Wrote", out);
    console.log(JSON.stringify(matrix, null, 2));
  });

program
  .command("isolate")
  .description("Create an isolation workspace from a project folder")
  .argument("<folder>", "Project folder")
  .option("--mode <mode>", "include_local | from_head", "include_local")
  .action(async (folder: string, opts: { mode: string }) => {
    const dataRoot = getDataRoot(program.opts().data);
    const runId = uuid();
    const workDir = path.join(dataRoot, "runs", runId);
    await mkdir(workDir, { recursive: true });
    const mode = opts.mode === "from_head" ? "from_head" : "include_local";
    const iso = await createIsolation({
      destinationRoot: path.resolve(folder),
      mode,
      workDir,
    });
    console.log(
      JSON.stringify(
        {
          runId,
          isolationPath: iso.isolationPath,
          baselineId: iso.baseline.baselineId,
          mode: iso.mode,
          fileCount: iso.baseline.entries.size,
        },
        null,
        2,
      ),
    );
  });

program
  .command("chat")
  .description("Create a conversation and run the align pipeline")
  .requiredOption("--folder <path>", "Imported project folder")
  .option("--mode <mode>", "include_local | from_head", "include_local")
  .option("--test <cmd>", "Test command to run in isolation")
  .option("--max-rounds <n>", "Max revision rounds", "5")
  .option("--auto-apply", "Apply after gates pass without extra approval", false)
  .option("--title <title>", "Conversation title")
  .argument("<prompt...>", "User prompt")
  .action(
    async (
      promptParts: string[],
      opts: {
        folder: string;
        mode: string;
        test?: string;
        maxRounds: string;
        autoApply?: boolean;
        title?: string;
      },
    ) => {
      const dataRoot = getDataRoot(program.opts().data);
      const store = new UniChatStore(getDbPath(dataRoot));
      const dest = path.resolve(opts.folder);
      const conv = store.createConversation({
        id: uuid(),
        title: opts.title || promptParts.join(" ").slice(0, 80),
        roots: [{ path: dest, access: "read-write" }],
        baselineMode: opts.mode === "from_head" ? "from_head" : "include_local",
      });
      console.log("conversation:", conv.id);

      const run = await executeAlignRun({
        store,
        dataRoot,
        conversationId: conv.id,
        destinationRoot: dest,
        baselineMode: conv.baselineMode,
        prompt: promptParts.join(" "),
        testCommand: opts.test,
        maxRounds: Number(opts.maxRounds) || 5,
        autoApply: Boolean(opts.autoApply),
        autoApprovePermissions: true,
        onEvent: (ev) => {
          console.log(
            `[${ev.actor}] ${ev.kind}: ${ev.summary.slice(0, 200)}`,
          );
        },
      });

      console.log("\n=== Run result ===");
      console.log(
        JSON.stringify(
          {
            runId: run.id,
            state: run.state,
            baselineId: run.baselineId,
            resultTreeId: run.resultTreeId,
            patchBundlePath: run.patchBundlePath,
            journalPath: run.journalPath,
            error: run.error,
            isolationPath: run.isolationPath,
          },
          null,
          2,
        ),
      );
      if (run.state === "awaiting_approval") {
        console.log(
          `\nApprove with: unichat apply ${run.id}`,
        );
      }
      store.close();
    },
  );

program
  .command("apply")
  .description("Approve and journal-apply a run awaiting approval")
  .argument("<runId>", "Run id")
  .action(async (runId: string) => {
    const dataRoot = getDataRoot(program.opts().data);
    const store = new UniChatStore(getDbPath(dataRoot));
    try {
      const run = await approveAndApply(store, dataRoot, runId);
      console.log(JSON.stringify({ state: run.state, error: run.error }, null, 2));
    } catch (e) {
      console.error(e);
      process.exitCode = 1;
    } finally {
      store.close();
    }
  });

program
  .command("timeline")
  .description("Show timeline for a conversation")
  .argument("<conversationId>")
  .action((conversationId: string) => {
    const dataRoot = getDataRoot(program.opts().data);
    const store = new UniChatStore(getDbPath(dataRoot));
    for (const ev of store.listTimeline(conversationId)) {
      console.log(
        `${ev.createdAt} [${ev.actor}] ${ev.kind}: ${ev.summary}`,
      );
    }
    store.close();
  });

program
  .command("list")
  .description("List conversations and recent runs")
  .action(() => {
    const dataRoot = getDataRoot(program.opts().data);
    const store = new UniChatStore(getDbPath(dataRoot));
    console.log("Conversations:");
    for (const c of store.listConversations()) {
      console.log(`  ${c.id}  ${c.title}`);
    }
    console.log("Runs:");
    for (const r of store.listRuns().slice(0, 20)) {
      console.log(`  ${r.id}  ${r.state}  ${r.prompt.slice(0, 60)}`);
    }
    store.close();
  });

program
  .command("factory-split")
  .description(
    "Prepare two blind builder isolations for the factory split (no agents, no apply)",
  )
  .requiredOption("--folder <path>", "Imported project folder")
  .option("--mode <mode>", "include_local | from_head", "include_local")
  .action(async (opts: { folder: string; mode: string }) => {
    const { createBlindBuilderIsolations, FACTORY_MAX_REVIEW_ROUNDS } =
      await import("./orchestrator/factory_split.js");
    const dataRoot = getDataRoot(program.opts().data);
    const dest = path.resolve(opts.folder);
    const mode = opts.mode === "from_head" ? "from_head" : "include_local";
    const workA = path.join(dataRoot, "factory", `a-${uuid()}`);
    const workB = path.join(dataRoot, "factory", `b-${uuid()}`);
    await mkdir(workA, { recursive: true });
    await mkdir(workB, { recursive: true });
    const dual = await createBlindBuilderIsolations({
      destinationRoot: dest,
      mode,
      workDirA: workA,
      workDirB: workB,
    });
    console.log(
      JSON.stringify(
        {
          maxReviewRounds: FACTORY_MAX_REVIEW_ROUNDS,
          builders: 2,
          reviewers: 2,
          apply: "manual",
          isolationA: dual.builderA.isolationPath,
          isolationB: dual.builderB.isolationPath,
        },
        null,
        2,
      ),
    );
  });

program
  .command("reliability")
  .description("Run offline reliability pack (no live agents)")
  .action(() => {
    // Dynamic import keeps CLI boot light
    import("./orchestrator/reliability.js").then(({ runReliabilityPack }) => {
      const { ok, checks } = runReliabilityPack();
      for (const c of checks) {
        console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.id}  ${c.name}`);
        if (!c.ok) console.log(`       ${c.detail}`);
      }
      console.log(ok ? "\nReliability pack OK" : "\nReliability pack FAILED");
      process.exitCode = ok ? 0 : 1;
    });
  });

program
  .command("serve")
  .description("Start UniChat web UI + API")
  .option("--port <n>", "Port", "8787")
  .action(async (opts: { port: string }) => {
    const { startServer } = await import("./server.js");
    const dataRoot = getDataRoot(program.opts().data);
    await startServer({
      port: Number(opts.port) || 8787,
      dataRoot,
    });
  });

program.parseAsync(process.argv).catch((e) => {
  console.error(e);
  process.exit(1);
});
