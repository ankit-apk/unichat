/**
 * SQLite persistence for conversations, runs, timeline events, and sessions.
 * WAL mode; UniChat run timeline is never rebuilt from agent session/load replay.
 */
import Database from "better-sqlite3";
import path from "node:path";
import { mkdirSync } from "node:fs";
import type {
  BaselineMode,
  AgentSelection,
  Conversation,
  ConversationEpoch,
  ConversationMode,
  ConversationPlan,
  RunCheckpoint,
  RunRecord,
  RunState,
  SessionBinding,
  TimelineEvent,
  WorkspaceRoot,
} from "../types.js";

export class UniChatStore {
  private db: Database.Database;

  constructor(dbPath: string) {
    mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new Database(dbPath);
    this.db.pragma("journal_mode = WAL");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        roots_json TEXT NOT NULL,
        baseline_mode TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS runs (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        state TEXT NOT NULL,
        baseline_mode TEXT NOT NULL,
        baseline_id TEXT,
        result_tree_id TEXT,
        isolation_path TEXT,
        destination_root TEXT NOT NULL,
        prompt TEXT NOT NULL,
        test_command TEXT,
        max_rounds INTEGER NOT NULL,
        current_round INTEGER NOT NULL,
        error TEXT,
        patch_bundle_path TEXT,
        journal_path TEXT,
        rollback_path TEXT,
        auto_apply INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id)
      );

      CREATE TABLE IF NOT EXISTS timeline (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        run_id TEXT,
        round_id INTEGER,
        kind TEXT NOT NULL,
        actor TEXT NOT NULL,
        summary TEXT NOT NULL,
        payload_json TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_transcripts (
        agent_id TEXT NOT NULL,
        acp_session_id TEXT NOT NULL,
        projection_json TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (agent_id, acp_session_id)
      );

      CREATE TABLE IF NOT EXISTS raw_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        run_id TEXT,
        agent_id TEXT,
        seq INTEGER,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_timeline_conv ON timeline(conversation_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_runs_conv ON runs(conversation_id);

      CREATE TABLE IF NOT EXISTS session_bindings (
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        acp_session_id TEXT NOT NULL,
        cwd TEXT NOT NULL,
        status TEXT NOT NULL,
        meta_json TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (conversation_id, role, agent_id)
      );

      -- v2 keeps independent sticky sessions for each seat/model/access
      -- combination. The legacy table remains only as an upgrade source.
      CREATE TABLE IF NOT EXISTS session_bindings_v2 (
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        config_key TEXT NOT NULL,
        access TEXT NOT NULL,
        acp_session_id TEXT NOT NULL,
        cwd TEXT NOT NULL,
        status TEXT NOT NULL,
        meta_json TEXT,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (conversation_id, role, agent_id, config_key, access)
      );

      CREATE TABLE IF NOT EXISTS conversation_epochs (
        conversation_id TEXT PRIMARY KEY,
        destination_root TEXT NOT NULL,
        baseline_mode TEXT NOT NULL,
        isolation_path TEXT NOT NULL,
        baseline_id TEXT NOT NULL,
        work_dir TEXT NOT NULL,
        generation INTEGER NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
    // Additive columns for older DBs
    for (const sql of [
      `ALTER TABLE runs ADD COLUMN checkpoint_json TEXT`,
      `ALTER TABLE runs ADD COLUMN outcome TEXT`,
      `ALTER TABLE conversations ADD COLUMN mode TEXT`,
      `ALTER TABLE conversations ADD COLUMN plan_json TEXT`,
      `ALTER TABLE conversations ADD COLUMN proposer_json TEXT`,
      `ALTER TABLE conversations ADD COLUMN reviewer_json TEXT`,
      `ALTER TABLE conversation_epochs ADD COLUMN baseline_inventory_path TEXT`,
      `ALTER TABLE conversation_epochs ADD COLUMN blob_root TEXT`,
    ]) {
      try {
        this.db.exec(sql);
      } catch {
        /* already exists */
      }
    }
    // One-time, lossless session metadata upgrade. Exact model identity was
    // unavailable in v1, so old rows get a legacy key and are not reused by a
    // differently configured launcher.
    this.db.exec(`
      INSERT OR IGNORE INTO session_bindings_v2 (
        conversation_id, role, agent_id, config_key, access,
        acp_session_id, cwd, status, meta_json, updated_at
      )
      SELECT conversation_id, role, agent_id, 'legacy:' || agent_id,
        CASE WHEN role='reviewer' THEN 'read-only' ELSE 'read-write' END,
        acp_session_id, cwd, status, meta_json, updated_at
      FROM session_bindings
    `);
  }

  createConversation(input: {
    id: string;
    title: string;
    roots: WorkspaceRoot[];
    baselineMode: BaselineMode;
    mode?: ConversationMode;
    proposer?: AgentSelection;
    reviewer?: AgentSelection | null;
  }): Conversation {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO conversations (
          id, title, created_at, updated_at, roots_json, baseline_mode,
          mode, plan_json, proposer_json, reviewer_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.id,
        input.title,
        now,
        now,
        JSON.stringify(input.roots),
        input.baselineMode,
        input.mode ?? null,
        null,
        input.proposer ? JSON.stringify(input.proposer) : null,
        input.reviewer === undefined ? null : JSON.stringify(input.reviewer),
      );
    return {
      id: input.id,
      title: input.title,
      createdAt: now,
      updatedAt: now,
      roots: input.roots,
      baselineMode: input.baselineMode,
      mode: input.mode,
      proposer: input.proposer,
      reviewer: input.reviewer,
    };
  }

  updateConversationMeta(
    id: string,
    patch: {
      mode?: ConversationMode;
      plan?: ConversationPlan | null;
      title?: string;
      proposer?: AgentSelection;
      reviewer?: AgentSelection | null;
    },
  ): void {
    const cur = this.getConversation(id);
    if (!cur) return;
    const mode = patch.mode !== undefined ? patch.mode : cur.mode ?? null;
    const plan =
      patch.plan === null
        ? null
        : patch.plan !== undefined
          ? patch.plan
          : cur.plan ?? null;
    const title =
      patch.title !== undefined && patch.title.trim()
        ? patch.title.trim().slice(0, 120)
        : cur.title;
    const proposer =
      patch.proposer !== undefined ? patch.proposer : cur.proposer;
    const reviewer =
      patch.reviewer !== undefined ? patch.reviewer : cur.reviewer;
    this.db
      .prepare(
        `UPDATE conversations SET
          title=?, mode=?, plan_json=?, proposer_json=?, reviewer_json=?, updated_at=?
         WHERE id=?`,
      )
      .run(
        title,
        mode,
        plan ? JSON.stringify(plan) : null,
        proposer ? JSON.stringify(proposer) : null,
        reviewer === undefined ? null : JSON.stringify(reviewer),
        new Date().toISOString(),
        id,
      );
  }

  listConversations(): Conversation[] {
    const rows = this.db
      .prepare(`SELECT * FROM conversations ORDER BY updated_at DESC`)
      .all() as Array<Record<string, unknown>>;
    return rows.map(rowToConversation);
  }

  getConversation(id: string): Conversation | null {
    const row = this.db
      .prepare(`SELECT * FROM conversations WHERE id = ?`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? rowToConversation(row) : null;
  }

  touchConversation(id: string): void {
    this.db
      .prepare(`UPDATE conversations SET updated_at = ? WHERE id = ?`)
      .run(new Date().toISOString(), id);
  }

  createRun(run: RunRecord): void {
    this.db
      .prepare(
        `INSERT INTO runs (
          id, conversation_id, state, baseline_mode, baseline_id, result_tree_id,
          isolation_path, destination_root, prompt, test_command, max_rounds,
          current_round, error, patch_bundle_path, journal_path, rollback_path,
          auto_apply, checkpoint_json, outcome, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        run.id,
        run.conversationId,
        run.state,
        run.baselineMode,
        run.baselineId ?? null,
        run.resultTreeId ?? null,
        run.isolationPath ?? null,
        run.destinationRoot,
        run.prompt,
        run.testCommand ?? null,
        run.maxRounds,
        run.currentRound,
        run.error ?? null,
        run.patchBundlePath ?? null,
        run.journalPath ?? null,
        run.rollbackPath ?? null,
        run.autoApply ? 1 : 0,
        run.checkpoint ? JSON.stringify(run.checkpoint) : null,
        run.outcome ?? null,
        run.createdAt,
        run.updatedAt,
      );
  }

  updateRun(run: RunRecord): void {
    run.updatedAt = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE runs SET
          state=?, baseline_mode=?, baseline_id=?, result_tree_id=?, isolation_path=?,
          destination_root=?, prompt=?, test_command=?, max_rounds=?,
          current_round=?, error=?, patch_bundle_path=?, journal_path=?,
          rollback_path=?, auto_apply=?, checkpoint_json=?, outcome=?, updated_at=?
         WHERE id=?`,
      )
      .run(
        run.state,
        run.baselineMode,
        run.baselineId ?? null,
        run.resultTreeId ?? null,
        run.isolationPath ?? null,
        run.destinationRoot,
        run.prompt,
        run.testCommand ?? null,
        run.maxRounds,
        run.currentRound,
        run.error ?? null,
        run.patchBundlePath ?? null,
        run.journalPath ?? null,
        run.rollbackPath ?? null,
        run.autoApply ? 1 : 0,
        run.checkpoint
          ? JSON.stringify({
              ...run.checkpoint,
              taskContext: run.taskContext ?? run.checkpoint.taskContext,
            })
          : run.taskContext
            ? JSON.stringify({
                stage: "c0_intent",
                taskContext: run.taskContext,
              })
            : null,
        run.outcome ?? null,
        run.updatedAt,
        run.id,
      );
  }

  getRun(id: string): RunRecord | null {
    const row = this.db.prepare(`SELECT * FROM runs WHERE id = ?`).get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToRun(row) : null;
  }

  listRuns(conversationId?: string): RunRecord[] {
    if (conversationId) {
      return (
        this.db
          .prepare(
            `SELECT * FROM runs WHERE conversation_id = ? ORDER BY created_at DESC`,
          )
          .all(conversationId) as Array<Record<string, unknown>>
      ).map(rowToRun);
    }
    return (
      this.db
        .prepare(`SELECT * FROM runs ORDER BY created_at DESC`)
        .all() as Array<Record<string, unknown>>
    ).map(rowToRun);
  }

  addTimeline(ev: TimelineEvent): void {
    this.db
      .prepare(
        `INSERT INTO timeline (id, conversation_id, run_id, round_id, kind, actor, summary, payload_json, created_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        ev.id,
        ev.conversationId,
        ev.runId ?? null,
        ev.roundId ?? null,
        ev.kind,
        ev.actor,
        ev.summary,
        ev.payload ? JSON.stringify(ev.payload) : null,
        ev.createdAt,
      );
    this.touchConversation(ev.conversationId);
  }

  listTimeline(conversationId: string): TimelineEvent[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM timeline WHERE conversation_id = ? ORDER BY created_at ASC`,
      )
      .all(conversationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: r.id as string,
      conversationId: r.conversation_id as string,
      runId: (r.run_id as string) ?? undefined,
      roundId: (r.round_id as number) ?? undefined,
      kind: r.kind as string,
      actor: r.actor as TimelineEvent["actor"],
      summary: r.summary as string,
      payload: r.payload_json
        ? JSON.parse(r.payload_json as string)
        : undefined,
      createdAt: r.created_at as string,
    }));
  }

  /** Atomic replace agent transcript projection */
  replaceAgentTranscript(
    agentId: string,
    acpSessionId: string,
    projection: unknown,
  ): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO agent_transcripts (agent_id, acp_session_id, projection_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(agent_id, acp_session_id) DO UPDATE SET
           projection_json=excluded.projection_json,
           updated_at=excluded.updated_at`,
      )
      .run(agentId, acpSessionId, JSON.stringify(projection), now);
  }

  getAgentTranscript(
    agentId: string,
    acpSessionId: string,
  ): unknown | null {
    const row = this.db
      .prepare(
        `SELECT projection_json FROM agent_transcripts WHERE agent_id=? AND acp_session_id=?`,
      )
      .get(agentId, acpSessionId) as { projection_json: string } | undefined;
    return row ? JSON.parse(row.projection_json) : null;
  }

  appendRawEvent(opts: {
    runId?: string;
    agentId?: string;
    seq?: number;
    payload: unknown;
  }): void {
    this.db
      .prepare(
        `INSERT INTO raw_events (run_id, agent_id, seq, payload_json, created_at)
         VALUES (?,?,?,?,?)`,
      )
      .run(
        opts.runId ?? null,
        opts.agentId ?? null,
        opts.seq ?? null,
        JSON.stringify(opts.payload),
        new Date().toISOString(),
      );
  }

  /** Keep newest `keep` raw events; delete older. Returns rows deleted. */
  pruneRawEvents(keep: number): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS c FROM raw_events`)
      .get() as { c: number };
    if (row.c <= keep) return 0;
    const toDelete = row.c - keep;
    this.db
      .prepare(
        `DELETE FROM raw_events WHERE id IN (
           SELECT id FROM raw_events ORDER BY id ASC LIMIT ?
         )`,
      )
      .run(toDelete);
    return toDelete;
  }

  listIncompleteApplyRuns(): RunRecord[] {
    return this.listRuns().filter((r) => {
      if (r.state === "quarantined") return true;
      if (r.state === "failed" && r.journalPath) return true;
      return false;
    });
  }

  upsertSessionBinding(b: {
    conversationId: string;
    role: "editor" | "reviewer";
    agentId: string;
    configKey: string;
    access: "read-only" | "read-write";
    acpSessionId: string;
    cwd: string;
    status: "live" | "closed" | "resumable";
    meta?: Record<string, unknown>;
  }): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO session_bindings_v2 (
          conversation_id, role, agent_id, config_key, access,
          acp_session_id, cwd, status, meta_json, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(conversation_id, role, agent_id, config_key, access) DO UPDATE SET
          acp_session_id=excluded.acp_session_id,
          cwd=excluded.cwd,
          status=excluded.status,
          meta_json=excluded.meta_json,
          updated_at=excluded.updated_at`,
      )
      .run(
        b.conversationId,
        b.role,
        b.agentId,
        b.configKey,
        b.access,
        b.acpSessionId,
        b.cwd,
        b.status,
        b.meta ? JSON.stringify(b.meta) : null,
        now,
      );
  }

  listSessionBindings(conversationId: string): SessionBinding[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM session_bindings_v2 WHERE conversation_id=? ORDER BY updated_at DESC`,
      )
      .all(conversationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      conversationId: r.conversation_id as string,
      role: r.role as "editor" | "reviewer",
      agentId: r.agent_id as string,
      configKey: r.config_key as string,
      access: r.access as "read-only" | "read-write",
      acpSessionId: r.acp_session_id as string,
      cwd: r.cwd as string,
      status: r.status as SessionBinding["status"],
      updatedAt: r.updated_at as string,
      meta: r.meta_json
        ? (JSON.parse(r.meta_json as string) as Record<string, unknown>)
        : undefined,
    }));
  }

  clearSessionBindings(
    conversationId: string,
    roles?: Array<"editor" | "reviewer">,
  ): void {
    if (roles?.length) {
      for (const role of roles) {
        this.db
          .prepare(
            `UPDATE session_bindings_v2 SET status='closed', updated_at=?
             WHERE conversation_id=? AND role=?`,
          )
          .run(new Date().toISOString(), conversationId, role);
      }
      return;
    }
    this.db
      .prepare(
        `UPDATE session_bindings_v2 SET status='closed', updated_at=? WHERE conversation_id=?`,
      )
      .run(new Date().toISOString(), conversationId);
  }

  getConversationEpoch(conversationId: string): ConversationEpoch | null {
    const r = this.db
      .prepare(`SELECT * FROM conversation_epochs WHERE conversation_id=?`)
      .get(conversationId) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      conversationId: r.conversation_id as string,
      destinationRoot: r.destination_root as string,
      baselineMode: r.baseline_mode as BaselineMode,
      isolationPath: r.isolation_path as string,
      baselineId: r.baseline_id as string,
      workDir: r.work_dir as string,
      generation: r.generation as number,
      updatedAt: r.updated_at as string,
      baselineInventoryPath:
        (r.baseline_inventory_path as string) ?? undefined,
      blobRoot: (r.blob_root as string) ?? undefined,
    };
  }

  listConversationEpochs(): ConversationEpoch[] {
    const rows = this.db
      .prepare(`SELECT conversation_id FROM conversation_epochs`)
      .all() as Array<{ conversation_id: string }>;
    return rows
      .map((row) => this.getConversationEpoch(row.conversation_id))
      .filter((epoch): epoch is ConversationEpoch => Boolean(epoch));
  }

  setConversationEpoch(epoch: ConversationEpoch): void {
    // Store extended fields in work_dir JSON sidecar via meta file name convention
    // Plus optional columns if present
    try {
      this.db.exec(
        `ALTER TABLE conversation_epochs ADD COLUMN baseline_inventory_path TEXT`,
      );
    } catch {
      /* */
    }
    try {
      this.db.exec(`ALTER TABLE conversation_epochs ADD COLUMN blob_root TEXT`);
    } catch {
      /* */
    }
    this.db
      .prepare(
        `INSERT INTO conversation_epochs (
          conversation_id, destination_root, baseline_mode, isolation_path,
          baseline_id, work_dir, generation, updated_at, baseline_inventory_path, blob_root
        ) VALUES (?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(conversation_id) DO UPDATE SET
          destination_root=excluded.destination_root,
          baseline_mode=excluded.baseline_mode,
          isolation_path=excluded.isolation_path,
          baseline_id=excluded.baseline_id,
          work_dir=excluded.work_dir,
          generation=excluded.generation,
          updated_at=excluded.updated_at,
          baseline_inventory_path=excluded.baseline_inventory_path,
          blob_root=excluded.blob_root`,
      )
      .run(
        epoch.conversationId,
        epoch.destinationRoot,
        epoch.baselineMode,
        epoch.isolationPath,
        epoch.baselineId,
        epoch.workDir,
        epoch.generation,
        epoch.updatedAt,
        epoch.baselineInventoryPath ?? null,
        epoch.blobRoot ?? null,
      );
  }

  clearConversationEpoch(conversationId: string): void {
    this.db
      .prepare(`DELETE FROM conversation_epochs WHERE conversation_id=?`)
      .run(conversationId);
  }

  close(): void {
    this.db.close();
  }
}

function rowToConversation(r: Record<string, unknown>): Conversation {
  let plan: ConversationPlan | undefined;
  let proposer: AgentSelection | undefined;
  let reviewer: AgentSelection | null | undefined;
  if (r.plan_json) {
    try {
      plan = JSON.parse(r.plan_json as string) as ConversationPlan;
    } catch {
      plan = undefined;
    }
  }
  if (r.proposer_json) {
    try {
      proposer = JSON.parse(r.proposer_json as string) as AgentSelection;
    } catch {
      proposer = undefined;
    }
  }
  if (r.reviewer_json) {
    try {
      reviewer = JSON.parse(r.reviewer_json as string) as
        | AgentSelection
        | null;
    } catch {
      reviewer = undefined;
    }
  }
  return {
    id: r.id as string,
    title: r.title as string,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    roots: JSON.parse(r.roots_json as string) as WorkspaceRoot[],
    baselineMode: r.baseline_mode as BaselineMode,
    mode: (r.mode as ConversationMode) || undefined,
    plan,
    proposer,
    reviewer,
  };
}

function rowToRun(r: Record<string, unknown>): RunRecord {
  let checkpoint: RunCheckpoint | undefined;
  if (r.checkpoint_json) {
    try {
      checkpoint = JSON.parse(r.checkpoint_json as string) as RunCheckpoint;
    } catch {
      checkpoint = undefined;
    }
  }
  return {
    id: r.id as string,
    conversationId: r.conversation_id as string,
    state: r.state as RunState,
    baselineMode: r.baseline_mode as BaselineMode,
    baselineId: (r.baseline_id as string) ?? undefined,
    resultTreeId: (r.result_tree_id as string) ?? undefined,
    isolationPath: (r.isolation_path as string) ?? undefined,
    destinationRoot: r.destination_root as string,
    prompt: r.prompt as string,
    testCommand: (r.test_command as string) ?? undefined,
    maxRounds: r.max_rounds as number,
    currentRound: r.current_round as number,
    error: (r.error as string) ?? undefined,
    patchBundlePath: (r.patch_bundle_path as string) ?? undefined,
    journalPath: (r.journal_path as string) ?? undefined,
    rollbackPath: (r.rollback_path as string) ?? undefined,
    autoApply: Boolean(r.auto_apply),
    checkpoint,
    taskContext: checkpoint?.taskContext,
    outcome: (r.outcome as RunRecord["outcome"]) ?? undefined,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}
