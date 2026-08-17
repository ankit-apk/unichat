/**
 * UniChat browser UI: conversations, align pipeline timeline, permissions,
 * settings, plan board, and selective apply. Talks to the local Express API.
 */
const $ = (id) => document.getElementById(id);

let currentConversationId = null;
let lastAwaitingRunId = null;
let lastFailedRunId = null;
let lastRetryStage = null;
let lastAwaitingCyclesRunId = null;
let lastReviewableRunId = null;
let lastTicketRunId = null;
let lastDiffRunId = null;
let currentDiff = null;
let selectedDiffPath = null;
let currentPlan = null;
let chatMode = "ask";
/** Ask or Plan builtin, or a hidden custom workflow id. */
let chatRecipeId = "builtin.quick_qa";
/** @type {"draft"|"approved"|"changes_requested"|null} */
let planApprovalStatus = null;
let planRunIds = new Set();
/** In-flight run id for Stop. */
let activeRunId = null;
let agentContext = null;
let showProcessDetails = false;
let processDismissed = false;
let processEvents = [];
let running = false;
let appSettings = null;
let proposerSelection = null;
let reviewerSelection = null;
let settingsDirty = false;
/** Folder for the active chat (conversation root or remembered default). */
let activeFolder = "";
/** Last terminal sound key to avoid spam. */
let lastSoundKey = "";
let liveStageState = "idle";
let ticketsViewMode = "board";
let gitStatusCache = null;
let rightTab = "files";
/** Inspector starts collapsed so the chat is the focus */
let rightCollapsed = true;

const FOLDER_LS_KEY = "unichat.activeFolder";
const THEME_LS_KEY = "unichat.theme";
const STAGE_ORDER = [
  { key: "isolating", label: "Isolate" },
  { key: "editing", label: "Edit" },
  { key: "testing", label: "Test" },
  { key: "reviewing", label: "Review" },
  { key: "revising", label: "Revise" },
  { key: "awaiting_approval", label: "Apply" },
];

/** Fallback agents when API is unavailable (still show Settings → Agents). */
const BUILTIN_AGENTS_FALLBACK = [
  {
    id: "grok",
    name: "Grok Build",
    source: "builtin",
    enabled: true,
    rolesAllowed: ["primary", "reviewer"],
    command: "grok",
    args: ["--no-auto-update", "agent", "stdio"],
    configDefaults: {},
  },
  {
    id: "codex",
    name: "Codex CLI (ACP)",
    source: "builtin",
    enabled: true,
    rolesAllowed: ["primary", "reviewer"],
    command: "codex-acp",
    args: [],
    configDefaults: {},
  },
];

function defaultAppSettings() {
  return {
    pipeline: {
      editorAgentId: "grok",
      reviewerAgentId: "codex",
      maxRounds: 5,
      autoApplyDefault: false,
      defaultTestCommand: "",
      defaultBaselineMode: "include_local",
      defaultFolder: "",
    },
    agents: BUILTIN_AGENTS_FALLBACK.map((a) => ({ ...a, configDefaults: {} })),
    updatedAt: new Date().toISOString(),
  };
}

function ensureAgents(settings) {
  if (!settings) return defaultAppSettings();
  if (!Array.isArray(settings.agents) || settings.agents.length === 0) {
    settings.agents = BUILTIN_AGENTS_FALLBACK.map((a) => ({
      ...a,
      configDefaults: {},
    }));
  }
  if (!settings.pipeline) settings.pipeline = defaultAppSettings().pipeline;
  return settings;
}

/** Chat: user + final editor reply (+ terminal notices). No intermediate Grok/Codex. */
const CHAT_KINDS = new Set([
  "user_prompt",
  "final_reply",
  "draft_reply",
  "failed",
  "apply_conflict",
  "quarantined",
  "session_reset",
  "review_reply",
]);

const PIPELINE_KINDS = new Set([
  "completed",
  "cancelled",
  "apply_done",
  "retry_start",
  "awaiting_more_cycles",
  "more_cycles_approved",
  "plan_ready",
  "plan_approval",
  "ticket_progress",
  "mode",
  "awaiting_approval",
  "awaiting_permission",
  "synthesis",
  "gates",
  "workflow_start",
]);

const TOKEN_LS_KEY = "unichat.apiToken";
let apiToken = localStorage.getItem(TOKEN_LS_KEY) || "";

function authHeaders(extra = {}) {
  const h = { "Content-Type": "application/json", ...extra };
  if (apiToken) {
    h.Authorization = `Bearer ${apiToken}`;
    h["X-Unichat-Token"] = apiToken;
  }
  return h;
}

async function ensureApiToken() {
  try {
    const res = await fetch("/api/auth/status");
    const data = await res.json();
    if (data.token) {
      apiToken = data.token;
      localStorage.setItem(TOKEN_LS_KEY, apiToken);
      document.cookie = `unichat_token=${encodeURIComponent(apiToken)}; path=/; SameSite=Strict`;
    }
  } catch {
    /* offline */
  }
}

async function api(path, opts = {}) {
  if (!apiToken) await ensureApiToken();
  const res = await fetch(path, {
    headers: authHeaders(opts.headers || {}),
    ...opts,
  });
  if (!res.ok && !res.headers.get("content-type")?.includes("ndjson")) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || res.statusText);
  }
  return res;
}

function showPermissionModal(request) {
  const modal = $("perm-modal");
  if (!modal || !request) return;
  modal.hidden = false;
  $("perm-title").textContent = request.title || "Agent needs permission";
  const who = [request.agentId, request.sessionId].filter(Boolean).join(" · ");
  $("perm-detail").textContent =
    (request.detail || "The agent is requesting elevated tool access.") +
    (who ? `\n\n${who}` : "") +
    "\n\nDeny keeps the session safer; Allow only if you trust this action.";
  const box = $("perm-options");
  box.innerHTML = "";
  const options = request.options || [
    { optionId: "allow", name: "Allow" },
    { optionId: "deny", name: "Deny" },
  ];
  for (const opt of options) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = /deny|reject|cancel/i.test(opt.optionId + (opt.name || ""))
      ? "ghost"
      : "primary";
    btn.textContent = opt.name || opt.optionId;
    btn.addEventListener("click", () => resolvePermission(request.id, opt.optionId));
    box.appendChild(btn);
  }
  $("perm-deny").onclick = () => resolvePermission(request.id, null);
}

async function resolvePermission(id, optionId) {
  try {
    await api(`/api/permissions/${encodeURIComponent(id)}/resolve`, {
      method: "POST",
      body: JSON.stringify({ optionId }),
    });
  } catch (e) {
    $("status").textContent = String(e.message || e);
  }
  if ($("perm-modal")) $("perm-modal").hidden = true;
}

function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function normalizeMarkdownSource(src) {
  let t = String(src ?? "").replace(/\r\n/g, "\n");
  t = t.replace(/([^\n])(#{1,4}\s)/g, "$1\n\n$2");
  t = t.replace(/([^\n|])\n(\|[^\n]+\|)/g, "$1\n\n$2");
  t = t.replace(/([^\n])```/g, "$1\n```");
  return t;
}

function tryRenderTicketOps(rawCode) {
  try {
    const trimmed = rawCode.trim();
    if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return null;
    const data = JSON.parse(trimmed);
    let list = [];
    if (data && Array.isArray(data.ticket_ops)) {
      list = data.ticket_ops.map((op, idx) => {
        const ticket = op.ticket || op;
        return {
          id: String(ticket.id || op.id || `T-${idx + 1}`),
          title: String(ticket.title || op.title || "Ticket"),
          description: String(ticket.description || op.description || ""),
          status: String(ticket.status || op.status || "queued"),
          op: String(op.op || "upsert"),
          dependsOn: Array.isArray(ticket.depends_on || ticket.dependsOn) ? (ticket.depends_on || ticket.dependsOn).map(String) : [],
          yields: ticket.yields ? String(ticket.yields) : "",
          activity: ticket.activity ? String(ticket.activity) : "",
        };
      });
    } else if (data && Array.isArray(data.tickets)) {
      list = data.tickets.map((t, idx) => ({
        id: String(t.id || `T-${idx + 1}`),
        title: String(t.title || "Ticket"),
        description: String(t.description || ""),
        status: String(t.status || "queued"),
        op: "upsert",
        dependsOn: Array.isArray(t.depends_on || t.dependsOn) ? (t.depends_on || t.dependsOn).map(String) : [],
        yields: t.yields ? String(t.yields) : "",
        activity: t.activity ? String(t.activity) : "",
      }));
    }
    if (!list.length) return null;

    const cardsHtml = list.map((t) => `
      <div class="ticket-op-card" onclick="openTicketDetailModal(this)" data-ticket="${escapeHtml(JSON.stringify(t))}">
        <div class="ticket-op-head">
          <span class="ticket-op-id">${escapeHtml(t.id)}</span>
          ${t.op !== 'upsert' ? `<span class="ticket-op-tag">${escapeHtml(t.op)}</span>` : ''}
          <span class="ticket-op-status status-${escapeHtml(t.status.replace('_', '-'))}">● ${escapeHtml(t.status.replace('_', ' '))}</span>
          <span class="ticket-op-arrow">↗</span>
        </div>
        <div class="ticket-op-title">${escapeHtml(t.title)}</div>
        ${t.description ? `<div class="ticket-op-desc">${escapeHtml(t.description)}</div>` : ''}
        ${t.dependsOn.length || t.yields ? `
          <div class="ticket-op-meta">
            ${t.dependsOn.length ? `<span class="ticket-op-dep">depends: ${escapeHtml(t.dependsOn.join(', '))}</span>` : ''}
            ${t.yields ? `<span class="ticket-op-yield">yields: ${escapeHtml(t.yields)}</span>` : ''}
          </div>
        ` : ''}
      </div>
    `).join('');

    return `
      <div class="ticket-ops-block">
        <div class="ticket-ops-head">
          <span class="ticket-ops-title">📋 Proposed Tickets</span>
          <span class="ticket-ops-count">${list.length}</span>
          <span class="ticket-ops-hint">Click to view details</span>
        </div>
        <div class="ticket-ops-list">${cardsHtml}</div>
      </div>
    `;
  } catch {
    return null;
  }
}

window.openTicketDetailModal = function(elem) {
  try {
    const raw = elem.dataset.ticket;
    if (!raw) return;
    const t = JSON.parse(raw);
    const existing = document.getElementById("ticket-detail-popup");
    if (existing) existing.remove();

    const div = document.createElement("div");
    div.id = "ticket-detail-popup";
    div.className = "ticket-detail-overlay";
    div.innerHTML = `
      <div class="ticket-detail-backdrop" onclick="document.getElementById('ticket-detail-popup').remove()"></div>
      <div class="ticket-detail-panel" role="dialog">
        <div class="ticket-detail-header">
          <div class="ticket-detail-badge">${escapeHtml(t.id)}</div>
          <strong>Ticket Details</strong>
          <button type="button" class="ghost ticket-detail-close" onclick="document.getElementById('ticket-detail-popup').remove()">✕</button>
        </div>
        <div class="ticket-detail-body">
          <h3 class="ticket-detail-title">${escapeHtml(t.title)}</h3>
          <div class="ticket-detail-tags">
            <span class="ticket-tag">Status: <strong>${escapeHtml(t.status.toUpperCase())}</strong></span>
            <span class="ticket-tag">Op: <strong>${escapeHtml(t.op.toUpperCase())}</strong></span>
          </div>
          ${t.description ? `
            <div class="ticket-detail-section">
              <label>DESCRIPTION</label>
              <div class="ticket-detail-desc-box">${escapeHtml(t.description)}</div>
            </div>
          ` : ''}
          ${t.dependsOn.length ? `
            <div class="ticket-detail-section">
              <label>DEPENDENCIES</label>
              <div class="ticket-detail-chips">
                ${t.dependsOn.map(d => `<span class="ticket-chip">${escapeHtml(d)}</span>`).join('')}
              </div>
            </div>
          ` : ''}
          ${t.yields ? `
            <div class="ticket-detail-section">
              <label>YIELDS</label>
              <div class="ticket-detail-desc-box">${escapeHtml(t.yields)}</div>
            </div>
          ` : ''}
          ${t.activity ? `
            <div class="ticket-detail-section">
              <label>ACTIVITY</label>
              <div class="ticket-detail-desc-box">${escapeHtml(t.activity)}</div>
            </div>
          ` : ''}
        </div>
        <div class="ticket-detail-footer">
          <button type="button" class="primary" onclick="document.getElementById('ticket-detail-popup').remove()">Done</button>
        </div>
      </div>
    `;
    document.body.appendChild(div);
  } catch (err) {
    console.error("Failed to open ticket details", err);
  }
};

function renderMarkdown(src) {
  const text = normalizeMarkdownSource(src);
  if (!text.trim()) return "";

  const fences = [];
  let work = text.replace(/```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
    const ticketHtml = tryRenderTicketOps(code);
    if (ticketHtml) {
      const i = fences.length;
      fences.push(ticketHtml);
      return `\u0000FENCE${i}\u0000`;
    }
    const i = fences.length;
    fences.push(
      `<pre><code class="language-${escapeHtml(lang || "text")}">${escapeHtml(code.replace(/\n$/, ""))}</code></pre>`,
    );
    return `\u0000FENCE${i}\u0000`;
  });

  work = work.replace(/(^|\n)(\{[\s\S]{20,}\})(?=\n|$)/g, (m, pre, json) => {
    const ticketHtml = tryRenderTicketOps(json);
    if (ticketHtml) {
      const i = fences.length;
      fences.push(ticketHtml);
      return `${pre}\u0000FENCE${i}\u0000`;
    }
    try {
      JSON.parse(json);
      const i = fences.length;
      fences.push(`<pre><code class="language-json">${escapeHtml(json)}</code></pre>`);
      return `${pre}\u0000FENCE${i}\u0000`;
    } catch {
      return m;
    }
  });

  work = escapeHtml(work);
  const lines = work.split("\n");
  const out = [];
  let inUl = false;
  let inOl = false;
  let inBq = false;
  let inTable = false;
  let para = [];

  const closeLists = () => {
    if (inUl) {
      out.push("</ul>");
      inUl = false;
    }
    if (inOl) {
      out.push("</ol>");
      inOl = false;
    }
  };
  const closeBq = () => {
    if (inBq) {
      out.push("</blockquote>");
      inBq = false;
    }
  };
  const closeTable = () => {
    if (inTable) {
      out.push("</tbody></table>");
      inTable = false;
    }
  };
  const flushPara = () => {
    if (!para.length) return;
    out.push(`<p>${inline(para.join(" "))}</p>`);
    para = [];
  };
  const inline = (s) => {
    s = s.replace(/`([^`\n]+)`/g, (_, c) => `<code>${c}</code>`);
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    s = s.replace(/(^|[^_])_([^_\n]+)_(?!_)/g, "$1<em>$2</em>");
    s = s.replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>',
    );
    return s;
  };

  for (const raw of lines) {
    const fenceMatch = raw.match(/^\u0000FENCE(\d+)\u0000$/);
    if (fenceMatch) {
      flushPara();
      closeLists();
      closeBq();
      closeTable();
      out.push(fences[Number(fenceMatch[1])]);
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(raw)) {
      flushPara();
      closeLists();
      closeBq();
      closeTable();
      out.push("<hr />");
      continue;
    }
    const hm = raw.match(/^(#{1,4})\s+(.+)$/);
    if (hm) {
      flushPara();
      closeLists();
      closeBq();
      closeTable();
      const level = hm[1].length;
      out.push(`<h${level}>${inline(hm[2])}</h${level}>`);
      continue;
    }
    if (/^&gt;\s?/.test(raw)) {
      flushPara();
      closeLists();
      closeTable();
      if (!inBq) {
        out.push("<blockquote>");
        inBq = true;
      }
      out.push(`<p>${inline(raw.replace(/^&gt;\s?/, ""))}</p>`);
      continue;
    }
    closeBq();

    if (/^\|(.+)\|$/.test(raw.trim())) {
      flushPara();
      closeLists();
      const cells = raw.trim().slice(1, -1).split("|").map((c) => c.trim());
      if (cells.every((c) => /^:?-{2,}:?$/.test(c))) continue;
      if (!inTable) {
        out.push("<table><thead><tr>");
        for (const c of cells) out.push(`<th>${inline(c)}</th>`);
        out.push("</tr></thead><tbody>");
        inTable = true;
      } else {
        out.push("<tr>");
        for (const c of cells) out.push(`<td>${inline(c)}</td>`);
        out.push("</tr>");
      }
      continue;
    }
    closeTable();

    const ulm = raw.match(/^\s*[-*+]\s+(.+)$/);
    if (ulm) {
      flushPara();
      closeBq();
      closeTable();
      if (inOl) {
        out.push("</ol>");
        inOl = false;
      }
      if (!inUl) {
        out.push("<ul>");
        inUl = true;
      }
      out.push(`<li>${inline(ulm[1])}</li>`);
      continue;
    }
    const olm = raw.match(/^\s*\d+\.\s+(.+)$/);
    if (olm) {
      flushPara();
      closeBq();
      closeTable();
      if (inUl) {
        out.push("</ul>");
        inUl = false;
      }
      if (!inOl) {
        out.push("<ol>");
        inOl = true;
      }
      out.push(`<li>${inline(olm[1])}</li>`);
      continue;
    }
    closeLists();
    if (!raw.trim()) {
      flushPara();
      continue;
    }
    if (raw.includes("\u0000FENCE")) {
      flushPara();
      out.push(raw.replace(/\u0000FENCE(\d+)\u0000/g, (_, i) => fences[Number(i)]));
      continue;
    }
    para.push(raw);
  }
  flushPara();
  closeLists();
  closeBq();
  closeTable();
  return out.join("\n");
}

function formatTime(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

function payloadFullText(ev) {
  const p = ev?.payload;
  if (p && typeof p === "object" && typeof p.fullText === "string" && p.fullText.length) {
    return p.fullText;
  }
  return ev?.summary ?? "";
}

function isChatEvent(ev) {
  if (!ev) return false;
  if (ev.kind === "user_prompt" || ev.actor === "user") return true;
  if (
    ev.kind === "final_reply" &&
    (chatMode === "plan" ||
      planRunIds.has(ev.runId) ||
      (currentPlan?.tickets?.length &&
        /["']goals["']\s*:/.test(payloadFullText(ev)) &&
        /["']tickets["']\s*:/.test(payloadFullText(ev))))
  ) {
    return false;
  }
  if (CHAT_KINDS.has(ev.kind)) return true;
  if (PIPELINE_KINDS.has(ev.kind)) return false;
  if (ev.payload && typeof ev.payload === "object" && ev.payload.chatVisible === true) {
    return true;
  }
  return false;
}

function roleLabel(ev) {
  if (ev.actor === "user" || ev.kind === "user_prompt") return "You";
  if (ev.kind === "review_reply")
    return ev.payload?.agentName || "Reviewer";
  if (ev.kind === "final_reply" || ev.kind === "draft_reply") {
    return ev.payload?.agentName || "Proposer";
  }
  if (ev.kind === "failed") return "Error";
  if (ev.kind === "awaiting_more_cycles") return "Needs your approval";
  return "System";
}

function bubbleClass(ev) {
  if (ev.actor === "user" || ev.kind === "user_prompt") return "msg user";
  if (ev.kind === "final_reply" || ev.kind === "draft_reply")
    return "msg agent grok";
  if (ev.kind === "review_reply") return "msg agent codex";
  if (ev.kind === "failed") return "msg system error";
  if (ev.kind === "awaiting_more_cycles") return "msg system";
  return "msg system";
}

function appendChatBubble(root, ev, { scroll = true } = {}) {
  const text =
    ev.actor === "user" || ev.kind === "user_prompt"
      ? ev.summary || ""
      : payloadFullText(ev);
  const div = document.createElement("div");
  div.className = bubbleClass(ev);
  div.dataset.eventId = ev.id || "";
  div.dataset.kind = ev.kind || "";
  div.innerHTML = `
    <div class="msg-meta">
      <span class="role">${escapeHtml(roleLabel(ev))}</span>
      <span class="time">${escapeHtml(formatTime(ev.createdAt))}</span>
    </div>
    <div class="bubble md">${renderMarkdown(text)}</div>
  `;
  root.appendChild(div);
  if (scroll) root.scrollTop = root.scrollHeight;
  return div;
}

function setEmptyTimeline(root) {
  const wfs = appSettings?.workflows || [];
  const hasCast = (appSettings?.personas || []).length > 0;
  const projectDisplay = activeFolder ? activeFolder.split("/").filter(Boolean).slice(-2).join("/") : "No project selected";
  
  root.innerHTML = `
    <div class="timeline-empty">
      <div class="empty-hero">
        <div class="empty-icon-glow">
          <div class="empty-icon">✦</div>
        </div>
        <h3>What would you like to build?</h3>
        <p class="empty-subtitle">Isolated ACP multi-agent workflow. Safe edits, concrete state review, journaled apply.</p>
        <div class="empty-project-pill" title="${escapeHtml(activeFolder || 'Set workspace folder')}">
          <span class="project-pill-dot">●</span>
          <span class="project-pill-text">${escapeHtml(projectDisplay)}</span>
        </div>
      </div>
      <div class="empty-card-grid">
        <div class="empty-card" data-recipe="builtin.quick_qa" data-suggestion="Explain how this project is structured and its main entrypoints.">
          <div class="empty-card-icon">💬</div>
          <div class="empty-card-body">
            <strong>Ask</strong>
            <span>Understand architecture, trace call flows, or ask technical questions.</span>
          </div>
        </div>
        <div class="empty-card" data-recipe="builtin.plan_change" data-suggestion="Make a plan for ">
          <div class="empty-card-icon">📋</div>
          <div class="empty-card-body">
            <strong>Plan</strong>
            <span>Write a human plan first. Create tickets and Execute when you are ready.</span>
          </div>
        </div>
      </div>
    </div>
  `;
  root.querySelectorAll("[data-suggestion]").forEach((button) => {
    button.addEventListener("click", () => {
      const mode = button.dataset.mode;
      const wfId = button.dataset.workflow;
      const recipe = button.dataset.recipe || wfId;
      if (recipe) {
        chatRecipeId = recipe;
        if ($("chat-recipe")) $("chat-recipe").value = recipe;
        syncModeFromRecipe(recipe);
        updateComposerChrome(chatMode);
        syncSessionTabs(chatMode);
      } else if (mode) {
        chatMode = normalizeMode(mode);
        chatRecipeId = recipeIdFromMode(chatMode, wfId);
        if ($("chat-mode")) $("chat-mode").value = chatMode;
        if ($("chat-recipe")) $("chat-recipe").value = chatRecipeId;
        syncModeFromRecipe(chatRecipeId);
        updateComposerChrome(chatMode);
        syncSessionTabs(chatMode);
      }
      if (recipe && !String(recipe).startsWith("builtin.")) {
        $("prompt").value =
          button.dataset.suggestion ||
          "Run this team recipe on the active project.";
        updateComposerCastStrip();
        autoGrowPrompt();
        $("prompt").focus();
        return;
      }
      $("prompt").value = button.dataset.suggestion || "";
      autoGrowPrompt();
      $("prompt").focus();
    });
  });
}

function renderTimeline(events) {
  const root = $("timeline");
  root.innerHTML = "";
  processEvents = [];

  if (!events.length) {
    setEmptyTimeline(root);
    updateProcessUI();
    return;
  }

  const chat = [];
  for (const ev of events) {
    if (isChatEvent(ev)) chat.push(ev);
    else processEvents.push(ev);
  }

  if (!chat.length) setEmptyTimeline(root);
  else {
    for (const ev of chat) appendChatBubble(root, ev, { scroll: false });
    root.scrollTop = root.scrollHeight;
  }
  // The process is progressive disclosure: visible while running, or when opened explicitly.
  updateProcessUI(running);
}

function updateProcessUI(isRunning = running) {
  const activity = $("activity");
  const log = $("process-log");
  const label = $("activity-label");
  const btnToggle = $("btn-toggle-process");
  const btnShow = $("btn-show-process");
  const pulse = $("activity-pulse");

  const hasProcess = processEvents.length > 0 || isRunning;

  const shouldShow = isRunning || showProcessDetails;
  if (!hasProcess || processDismissed || !shouldShow) {
    activity.hidden = true;
    btnShow.hidden = !hasProcess;
    return;
  }

  activity.hidden = false;
  btnShow.hidden = true;
  pulse.classList.toggle("idle", !isRunning);
  label.textContent = isRunning
    ? "Working in an isolated copy…"
    : `${processEvents.length} process step${processEvents.length === 1 ? "" : "s"}`;

  log.hidden = !showProcessDetails;
  btnToggle.textContent = showProcessDetails ? "Hide details" : "Show details";

  if (showProcessDetails) {
    log.innerHTML = processEvents
      .map(
        (ev) =>
          `<div class="line"><span class="tag">${escapeHtml(ev.actor)}/${escapeHtml(ev.kind)}</span><span>${escapeHtml(ev.summary)}</span></div>`,
      )
      .join("");
    log.scrollTop = log.scrollHeight;
  }
}

function appendProcessEvent(ev) {
  processEvents.push(ev);
  // New activity should re-open a dismissed panel while a run is live
  if (running) processDismissed = false;
  updateProcessUI(true);
}

/* —— Navigation —— */
function showView(view) {
  const isChat = view === "chat";
  $("view-chat").hidden = !isChat;
  $("view-settings").hidden = isChat;
  $("sidebar-chat").hidden = !isChat;
  $("sidebar-settings").hidden = isChat;
  $("nav-chat")?.classList.toggle("active", isChat);
  $("nav-settings")?.classList.toggle("active", !isChat);
  document.body.classList.toggle("settings-open", !isChat);
  if ($("right-rail")) $("right-rail").hidden = !isChat;
  if (!isChat) {
    loadSettingsIntoForm().catch(console.error);
  }
}

function showSettingsSection(section) {
  for (const el of document.querySelectorAll(".settings-section")) {
    el.hidden = el.dataset.section !== section;
  }
  for (const btn of document.querySelectorAll(".settings-nav")) {
    btn.classList.toggle("active", btn.dataset.settingsSection === section);
  }
  const titles = {
    general: "General defaults for new runs",
    agents: "ACP agents, models, and option defaults",
    pipeline: "Editor / reviewer slots and rounds",
    personas: "Named specialists over a CLI",
    workflows: "Team recipes — cast for one message",
    workspace: "Isolation and safety notes",
  };
  $("settings-subtitle").textContent = titles[section] || "Settings";
  if (section === "agents") {
    ensureAgentCatalogs().catch(console.error);
  }
}

/* —— Folder persistence —— */
function readStoredFolder() {
  try {
    return (localStorage.getItem(FOLDER_LS_KEY) || "").trim();
  } catch {
    return "";
  }
}

function writeStoredFolder(folder) {
  const f = (folder || "").trim();
  try {
    if (f) localStorage.setItem(FOLDER_LS_KEY, f);
  } catch {
    /* */
  }
}

function setActiveFolder(folder, { persistLocal = true, syncInputs = true } = {}) {
  activeFolder = (folder || "").trim();
  if (persistLocal && activeFolder) writeStoredFolder(activeFolder);
  if (syncInputs) {
    if ($("chat-folder")) $("chat-folder").value = activeFolder;
    if ($("set-folder") && !currentConversationId) {
      // keep settings fields aligned when setting default
    }
  }
  const projectName = activeFolder
    ? activeFolder.replace(/[\\/]+$/, "").split(/[\\/]/).pop()
    : "Choose a project";
  if ($("sidebar-project-name")) {
    $("sidebar-project-name").textContent = projectName || "Choose a project";
  }
  if ($("sidebar-project-state")) {
    $("sidebar-project-state").textContent = activeFolder
      ? "Protected · click to change"
      : "Click to set folder";
  }
  if (!currentConversationId) {
    updateBreadcrumb(projectName || "No project", "New conversation");
  } else {
    updateBreadcrumb(
      projectName || "No project",
      $("breadcrumb-conv")?.textContent || $("conv-title")?.textContent || "Chat",
    );
  }
  updateProjectBarHint();
  refreshGitStatus();
}

function updateProjectBarHint() {
  const hint = $("project-bar-hint");
  if (!hint) return;
  if (!activeFolder) {
    hint.textContent = "Set once — reused for every new chat";
  } else if (currentConversationId) {
    hint.textContent = "This conversation’s project";
  } else {
    hint.textContent = "Default for new chats";
  }
}

function workspaceFolder() {
  // 1) value currently in chat project bar (user may have edited it)
  const fromBar = ($("chat-folder")?.value || "").trim();
  if (fromBar) return fromBar;
  // 2) active conversation memory
  if (activeFolder) return activeFolder;
  // 3) saved settings default
  const fromSettings = (appSettings?.pipeline?.defaultFolder || "").trim();
  if (fromSettings) return fromSettings;
  // 4) browser localStorage
  return readStoredFolder();
}

async function rememberFolder(folder) {
  const f = (folder || "").trim();
  if (!f) return;
  setActiveFolder(f, { persistLocal: true });
  // Persist as app default so new conversations never re-ask.
  try {
    if (!appSettings) appSettings = defaultAppSettings();
    appSettings.pipeline.defaultFolder = f;
    const res = await api("/api/settings", {
      method: "PATCH",
      body: JSON.stringify({ pipeline: { defaultFolder: f } }),
    });
    appSettings = ensureAgents(await res.json());
    if ($("set-folder")) $("set-folder").value = f;
    $("project-bar-hint").textContent = "Saved as default";
  } catch {
    // localStorage still holds it even if API is down
    $("project-bar-hint").textContent = "Saved on this browser";
  }
}

/* —— Settings —— */
async function loadSettingsIntoForm() {
  try {
    const res = await api("/api/settings");
    appSettings = ensureAgents(await res.json());
  } catch (e) {
    console.warn("settings API unavailable, using builtins", e);
    appSettings = ensureAgents(appSettings || defaultAppSettings());
    $("settings-status").textContent =
      "Settings API unavailable — showing built-in agents. Restart UniChat server if this persists.";
  }
  settingsDirty = false;
  const p = appSettings.pipeline;
  if ($("set-folder")) $("set-folder").value = p.defaultFolder || activeFolder || "";
  $("set-baseline").value = p.defaultBaselineMode || "include_local";
  $("set-test-cmd").value = p.defaultTestCommand || "";
  $("set-auto-apply").checked = !!p.autoApplyDefault;
  $("set-max-rounds").value = String(p.maxRounds ?? 5);
  if ($("set-default-mode")) {
    const mode = normalizeMode(p.defaultMode || "ask");
    $("set-default-mode").value = mode === "plan" ? "plan" : "ask";
  }
  if ($("set-auto-approve-perms"))
    $("set-auto-approve-perms").checked = !!p.autoApprovePermissions;
  if ($("set-notification-sounds"))
    $("set-notification-sounds").checked = p.notificationSounds !== false;
  if ($("set-clarify-first"))
    $("set-clarify-first").checked = !!p.clarifyFirst;
  if ($("opt-clarify")) $("opt-clarify").checked = !!p.clarifyFirst;
  if (!currentConversationId && $("chat-mode")) {
    $("chat-mode").value = normalizeMode(p.defaultMode || "ask") === "plan" ? "plan" : "ask";
    chatMode = $("chat-mode").value;
  }
  renderAgentContext(null);
  refreshGitStatus();

  // Prefer remembered / conversation folder; fill project bar
  if (!activeFolder) {
    setActiveFolder(p.defaultFolder || readStoredFolder(), {
      persistLocal: false,
    });
  } else if ($("chat-folder") && !$("chat-folder").value) {
    $("chat-folder").value = activeFolder;
  }

  renderAgentCards();
  fillPipelineSelects();
  renderPersonasList();
  renderWorkflowsList();
  fillWorkflowSelect();
  const tl = $("timeline");
  if (tl?.querySelector(".timeline-empty")) setEmptyTimeline(tl);
  if (!$("settings-status").textContent.includes("unavailable")) {
    $("settings-status").textContent = "";
  }
}

function selectOptionHtml(agentId, optId, label, choices, current) {
  const cur = current == null ? "" : String(current);
  const opts = [
    `<option value="">(default)</option>`,
    ...choices.map((c) => {
      const id = c.id || c.value || "";
      const name = c.name || id;
      const selected = id === cur ? " selected" : "";
      return `<option value="${escapeHtml(id)}"${selected}>${escapeHtml(name)}</option>`;
    }),
  ];
  return `<label>${escapeHtml(label)}
    <select data-agent-opt="${escapeHtml(agentId)}" data-opt-id="${escapeHtml(optId)}">
      ${opts.join("")}
    </select>
  </label>`;
}

function renderAgentOptionControls(agent) {
  const defaults = agent.configDefaults || {};
  const catalog = agent.catalog;
  const parts = [];

  if (catalog?.models?.length) {
    parts.push(
      selectOptionHtml(
        agent.id,
        "model",
        "Model",
        catalog.models,
        defaults.model ?? catalog.defaultModel ?? "",
      ),
    );
  }
  if (catalog?.reasoningLevels?.length) {
    parts.push(
      selectOptionHtml(
        agent.id,
        "thought_level",
        "Thinking / reasoning",
        catalog.reasoningLevels,
        defaults.thought_level ?? catalog.defaultReasoning ?? "",
      ),
    );
  }

  // Extra ACP select options (mode, etc.) not already rendered
  const rendered = new Set(["model", "thought_level", "model_reasoning_effort"]);
  for (const opt of catalog?.options || []) {
    if (rendered.has(opt.id)) continue;
    if (opt.type === "select" && opt.options?.length) {
      parts.push(
        selectOptionHtml(
          agent.id,
          opt.id,
          opt.name || opt.id,
          opt.options,
          defaults[opt.id] ?? opt.currentValue ?? "",
        ),
      );
      rendered.add(opt.id);
    } else if (opt.type === "boolean") {
      const checked =
        defaults[opt.id] === true ||
        defaults[opt.id] === "true" ||
        opt.currentValue === true
          ? " checked"
          : "";
      parts.push(`<label class="check-row">
        <input type="checkbox" data-agent-opt="${escapeHtml(agent.id)}" data-opt-id="${escapeHtml(opt.id)}" data-opt-type="boolean"${checked} />
        <span>${escapeHtml(opt.name || opt.id)}</span>
      </label>`);
      rendered.add(opt.id);
    }
  }

  if (!parts.length) {
    return `<p class="empty-opts">No model list yet. Click <strong>Refresh models</strong> or <strong>Probe</strong> to load from the CLI (no typing needed).</p>`;
  }
  const src = catalog?.source ? ` · source: ${catalog.source}` : "";
  const when = catalog?.fetchedAt
    ? ` · ${new Date(catalog.fetchedAt).toLocaleString()}`
    : "";
  return `
    <div class="sidebar-section-label">Model & options${escapeHtml(src)}${escapeHtml(when)}</div>
    ${parts.join("")}
    ${catalog?.error ? `<p class="empty-opts">${escapeHtml(catalog.error)}</p>` : ""}
  `;
}

function renderAgentCards() {
  const root = $("agents-list");
  if (!root) return;
  appSettings = ensureAgents(appSettings || defaultAppSettings());
  const agents = appSettings.agents;
  root.innerHTML = "";
  if (!agents.length) {
    root.innerHTML =
      `<p class="empty-opts">No agents configured. Built-ins should appear after a refresh — restart the UniChat server if empty.</p>`;
    return;
  }
  for (const agent of agents) {
    const card = document.createElement("div");
    card.className = "agent-card";
    const probe = agent.lastProbe;
    let badge = `<span class="badge unknown">Not probed</span>`;
    if (probe?.ok) badge = `<span class="badge ok">Connected</span>`;
    else if (probe && !probe.ok) badge = `<span class="badge err">Probe failed</span>`;
    else if (agent.catalog?.models?.length)
      badge = `<span class="badge ok">Models loaded</span>`;

    card.innerHTML = `
      <div class="agent-card-head">
        <div>
          <h4>${escapeHtml(agent.name)} ${agent.enabled ? "" : "<span class='badge unknown'>Disabled</span>"}</h4>
          <div class="agent-meta">${escapeHtml(agent.command)} ${escapeHtml((agent.args || []).join(" "))}</div>
          <div class="agent-meta">roles: ${(agent.rolesAllowed || []).map(escapeHtml).join(", ")} · ${escapeHtml(agent.source)}</div>
        </div>
        ${badge}
      </div>
      <div class="agent-actions">
        <button type="button" class="ghost" data-refresh-models="${escapeHtml(agent.id)}">Refresh models</button>
        <button type="button" class="ghost" data-probe="${escapeHtml(agent.id)}">Probe</button>
        <label class="check-row" style="margin:0">
          <input type="checkbox" data-agent-enabled="${escapeHtml(agent.id)}" ${agent.enabled ? "checked" : ""} />
          <span>Enabled</span>
        </label>
      </div>
      <div class="agent-options">
        ${renderAgentOptionControls(agent)}
      </div>
    `;
    root.appendChild(card);
  }

  root.querySelectorAll("[data-probe]").forEach((btn) => {
    btn.addEventListener("click", () => probeAgent(btn.getAttribute("data-probe")));
  });
  root.querySelectorAll("[data-refresh-models]").forEach((btn) => {
    btn.addEventListener("click", () =>
      refreshModels(btn.getAttribute("data-refresh-models")),
    );
  });
  root.querySelectorAll("[data-agent-enabled]").forEach((cb) => {
    cb.addEventListener("change", () => {
      markDirty();
    });
  });
  root.querySelectorAll("[data-agent-opt]").forEach((input) => {
    input.addEventListener("change", () => markDirty());
    input.addEventListener("input", () => markDirty());
  });
}

function fillPipelineSelects() {
  if (!appSettings) return;
  const editor = $("set-editor");
  const reviewer = $("set-reviewer");
  const enabled = appSettings.agents.filter((a) => a.enabled);
  editor.innerHTML = enabled
    .filter((a) => (a.rolesAllowed || []).includes("primary") || a.id === "grok")
    .map(
      (a) =>
        `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`,
    )
    .join("");
  // always include all enabled as fallback
  if (!editor.innerHTML) {
    editor.innerHTML = enabled
      .map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`)
      .join("");
  }
  reviewer.innerHTML = enabled
    .map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`)
    .join("");
  editor.value = appSettings.pipeline.editorAgentId;
  reviewer.value = appSettings.pipeline.reviewerAgentId || enabled[0]?.id || "";
}

function markDirty() {
  settingsDirty = true;
  $("settings-status").textContent = "Unsaved changes";
}

function collectSettingsFromForm() {
  if (!appSettings) return null;
  const agents = appSettings.agents.map((a) => {
    const enabledEl = document.querySelector(`[data-agent-enabled="${a.id}"]`);
    const configDefaults = { ...(a.configDefaults || {}) };
    document.querySelectorAll(`[data-agent-opt="${a.id}"]`).forEach((input) => {
      const key = input.getAttribute("data-opt-id");
      if (!key) return;
      if (input.getAttribute("data-opt-type") === "boolean" || input.type === "checkbox") {
        if (input.checked) configDefaults[key] = true;
        else delete configDefaults[key];
        return;
      }
      const val = String(input.value ?? "").trim();
      if (val === "") delete configDefaults[key];
      else configDefaults[key] = val;
    });
    return {
      ...a,
      enabled: enabledEl ? enabledEl.checked : a.enabled,
      configDefaults,
      catalog: a.catalog,
    };
  });
  const folder = ($("set-folder")?.value || "").trim();
  return {
    pipeline: {
      editorAgentId: $("set-editor").value,
      reviewerAgentId: $("set-reviewer").value || null,
      maxRounds: Number($("set-max-rounds").value) || 5,
      autoApplyDefault: $("set-auto-apply").checked,
      defaultTestCommand: $("set-test-cmd").value.trim(),
      defaultBaselineMode: $("set-baseline").value,
      defaultFolder: folder,
      defaultMode: normalizeMode($("set-default-mode")?.value || "auto"),
      skipReviewDefault: false,
      autoApprovePermissions: !!$("set-auto-approve-perms")?.checked,
      notificationSounds: $("set-notification-sounds")
        ? !!$("set-notification-sounds").checked
        : true,
      clarifyFirst: !!$("set-clarify-first")?.checked,
      reviewPlanWithSecondAgent: false,
      defaultWorkflowId: $("chat-workflow")?.value || null,
    },
    agents,
    personas: collectPersonasFromForm(),
    workflows: collectWorkflowsFromForm(),
  };
}

function newLocalId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function agentOptionsHtml(selected) {
  const agents = (appSettings?.agents || []).filter((a) => a.enabled);
  return agents
    .map(
      (a) =>
        `<option value="${escapeHtml(a.id)}"${a.id === selected ? " selected" : ""}>${escapeHtml(a.name)}</option>`,
    )
    .join("");
}

function personaOptionsHtml(selected) {
  return (appSettings?.personas || [])
    .map(
      (p) =>
        `<option value="${escapeHtml(p.id)}"${p.id === selected ? " selected" : ""}>${escapeHtml(p.name)}</option>`,
    )
    .join("");
}

function personaOneLiner(p) {
  const agent =
    (appSettings?.agents || []).find((a) => a.id === p.agentId)?.name ||
    p.agentId ||
    "CLI";
  const access = p.access === "read-only" ? "read-only" : "can edit";
  return `${agent} · ${access}`;
}

function renderPersonasList() {
  const root = $("personas-list");
  if (!root || !appSettings) return;
  if (!Array.isArray(appSettings.personas)) appSettings.personas = [];
  root.innerHTML = appSettings.personas
    .map((p, i) => {
      const initial = (p.name || "?").trim().charAt(0).toUpperCase() || "?";
      return `<div class="persona-card" data-persona-idx="${i}">
      <div class="persona-card-head">
        <span class="persona-avatar" aria-hidden="true">${escapeHtml(initial)}</span>
        <div class="persona-card-titles">
          <input class="persona-name-input" type="text" data-p-field="name" value="${escapeHtml(p.name || "")}" aria-label="Persona name" />
          <p class="persona-one-liner muted">${escapeHtml(personaOneLiner(p))}</p>
        </div>
        <button type="button" class="ghost compact" data-persona-del="${i}">Delete</button>
      </div>
      <div class="persona-card-fields">
        <label>CLI
          <select data-p-field="agentId">${agentOptionsHtml(p.agentId)}</select>
        </label>
        <label>Access
          <select data-p-field="access">
            <option value="read-write"${p.access !== "read-only" ? " selected" : ""}>Can edit (isolated)</option>
            <option value="read-only"${p.access === "read-only" ? " selected" : ""}>Read-only</option>
          </select>
        </label>
      </div>
      <details class="persona-advanced">
        <summary>Personality (system prompt)</summary>
        <textarea data-p-field="systemPrompt" rows="4">${escapeHtml(p.systemPrompt || "")}</textarea>
      </details>
    </div>`;
    })
    .join("") || `<p class="muted">No personas yet. Add specialists, then build a team recipe from a template.</p>`;

  root.querySelectorAll("[data-p-field]").forEach((el) => {
    el.addEventListener("input", () => {
      markDirty();
      syncPersonasFromDom();
      fillWorkflowSelect();
      renderWorkflowsList();
      updateComposerCastStrip();
    });
    el.addEventListener("change", () => {
      markDirty();
      syncPersonasFromDom();
      renderPersonasList();
      fillWorkflowSelect();
      updateComposerCastStrip();
    });
  });
  root.querySelectorAll("[data-persona-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const i = Number(btn.getAttribute("data-persona-del"));
      appSettings.personas.splice(i, 1);
      markDirty();
      renderPersonasList();
      renderWorkflowsList();
      fillWorkflowSelect();
      updateComposerCastStrip();
    });
  });
}

function syncPersonasFromDom() {
  if (!appSettings) return;
  const cards = document.querySelectorAll(".persona-card");
  const next = [];
  cards.forEach((card, i) => {
    const prev = appSettings.personas[i] || {};
    const get = (f) => card.querySelector(`[data-p-field="${f}"]`)?.value ?? "";
    next.push({
      id: prev.id || newLocalId("persona"),
      name: get("name") || "Persona",
      agentId: get("agentId") || "grok",
      systemPrompt: get("systemPrompt") || "",
      access: get("access") === "read-only" ? "read-only" : "read-write",
      configDefaults: prev.configDefaults || {},
      createdAt: prev.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  });
  appSettings.personas = next;
}

function collectPersonasFromForm() {
  syncPersonasFromDom();
  return appSettings?.personas || [];
}

const WF_JOBS_PRIMARY = [
  "ask",
  "plan",
  "edit",
  "implement",
  "review",
  "review_plan",
];
const WF_JOBS_ALL = [...WF_JOBS_PRIMARY, "custom"];
const WF_JOB_LABELS = {
  ask: "Answer or investigate",
  plan: "Create a plan",
  review_plan: "Review plan",
  edit: "Change code",
  review: "Review code",
  implement: "Implement a ticket",
  custom: "Custom (advanced)",
};

/** D034 templates for template-first create (mirrors server personas.ts). */
const RECIPE_TEMPLATES_UI = [
  {
    id: "careful_change",
    name: "Careful change",
    description: "Change code → concrete review",
    steps: [
      { job: "edit", label: "Change code", preferAccess: "read-write" },
      { job: "review", label: "Review code", preferAccess: "read-only" },
    ],
  },
  {
    id: "plan_critique",
    name: "Plan and critique",
    description: "Plan → plan review (no code)",
    steps: [
      { job: "plan", label: "Create a plan", preferAccess: "read-only" },
      { job: "review_plan", label: "Review plan", preferAccess: "read-only" },
    ],
  },
  {
    id: "implement_careful",
    name: "Implement ticket carefully",
    description: "Implement ticket → review",
    steps: [
      { job: "implement", label: "Implement ticket", preferAccess: "read-write" },
      { job: "review", label: "Review code", preferAccess: "read-only" },
    ],
  },
  {
    id: "dual_review",
    name: "Dual review",
    description: "Change code → two reviews (pause after first)",
    steps: [
      { job: "edit", label: "Change code", preferAccess: "read-write" },
      {
        job: "review",
        label: "First review",
        preferAccess: "read-only",
        awaitApproval: true,
      },
      { job: "review", label: "Second review", preferAccess: "read-only" },
    ],
  },
  {
    id: "plan_approve_build",
    name: "Plan, approve, then build",
    description: "Plan → critique → pause → change → review",
    steps: [
      { job: "plan", label: "Create a plan", preferAccess: "read-only" },
      {
        job: "review_plan",
        label: "Review plan",
        preferAccess: "read-only",
        awaitApproval: true,
      },
      { job: "edit", label: "Change code", preferAccess: "read-write" },
      { job: "review", label: "Review code", preferAccess: "read-only" },
    ],
  },
];

function pickPersonaForTemplate(prefer, used) {
  const pool = appSettings?.personas || [];
  const match = pool.find(
    (p) =>
      !used.has(p.id) &&
      (prefer === "read-only"
        ? p.access === "read-only"
        : prefer === "read-write"
          ? p.access !== "read-only"
          : true),
  );
  return match || pool.find((p) => !used.has(p.id)) || pool[0];
}

function instantiateTemplateLocal(tpl) {
  const used = new Set();
  const steps = tpl.steps.map((ts, i) => {
    const p = pickPersonaForTemplate(ts.preferAccess, used);
    if (p) used.add(p.id);
    return {
      id: newLocalId("s"),
      personaId: p?.id || "",
      agentId: p?.agentId || appSettings.agents?.[0]?.id || "grok",
      job: ts.job,
      label: ts.label,
      instructions: ts.instructions || "",
      awaitApproval: !!ts.awaitApproval,
    };
  });
  return {
    id: newLocalId("wf"),
    name: tpl.name,
    description: tpl.description,
    steps,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function recipeCastLineLocal(w) {
  return (w.steps || [])
    .map((s) => {
      const p = (appSettings?.personas || []).find((x) => x.id === s.personaId);
      const job = (s.label || WF_JOB_LABELS[s.job] || s.job).toLowerCase();
      return `${p?.name || "Agent"} (${job})`;
    })
    .join(" → ");
}

function jobOptionsHtml(selected) {
  const jobs = WF_JOBS_ALL.includes(selected)
    ? WF_JOBS_ALL
    : [...WF_JOBS_PRIMARY, selected].filter(Boolean);
  return jobs
    .map(
      (j) =>
        `<option value="${j}"${j === selected ? " selected" : ""}>${escapeHtml(WF_JOB_LABELS[j] || j)}</option>`,
    )
    .join("");
}

function renderRecipeTemplateBar() {
  const bar = $("recipe-template-bar");
  if (!bar) return;
  if (!(appSettings?.personas || []).length) {
    bar.innerHTML = "";
    return;
  }
  bar.innerHTML = `
    <p class="recipe-template-label">Start from a template</p>
    <div class="recipe-template-chips">
      ${RECIPE_TEMPLATES_UI.map(
        (t) =>
          `<button type="button" class="recipe-template-chip" data-recipe-tpl="${escapeHtml(t.id)}" title="${escapeHtml(t.description)}">${escapeHtml(t.name)}</button>`,
      ).join("")}
    </div>
  `;
  bar.querySelectorAll("[data-recipe-tpl]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.getAttribute("data-recipe-tpl");
      const tpl = RECIPE_TEMPLATES_UI.find((t) => t.id === id);
      if (!tpl || !appSettings) return;
      if (!appSettings.workflows) appSettings.workflows = [];
      appSettings.workflows.push(instantiateTemplateLocal(tpl));
      markDirty();
      renderWorkflowsList();
      fillWorkflowSelect();
      updateComposerCastStrip();
    });
  });
}

function renderWorkflowsList() {
  const root = $("workflows-list");
  if (!root || !appSettings) return;
  if (!Array.isArray(appSettings.workflows)) appSettings.workflows = [];
  syncPersonasFromDom();
  renderRecipeTemplateBar();
  if (!(appSettings.personas || []).length) {
    root.innerHTML = `<p class="muted">Add at least one persona first, then pick a template above.</p>`;
    return;
  }
  root.innerHTML = appSettings.workflows
    .map((w, wi) => {
      const safety =
        typeof workflowSafetyErrorClient === "function"
          ? workflowSafetyErrorClient(w)
          : null;
      const steps = (w.steps || [])
        .map((s, si) => {
          const persona = (appSettings.personas || []).find(
            (p) => p.id === s.personaId,
          );
          const cli =
            s.agentId || persona?.agentId || appSettings.agents?.[0]?.id || "grok";
          return `<div class="wf-step-vertical" data-wf="${wi}" data-step="${si}">
          <div class="wf-step-rail">
            <span class="wf-step-num">${si + 1}</span>
            ${si < (w.steps || []).length - 1 ? '<span class="wf-step-connector" aria-hidden="true"></span>' : ""}
          </div>
          <div class="wf-step-body">
            <div class="wf-step-main">
              <label>Who
                <select data-s-field="personaId">${personaOptionsHtml(s.personaId)}</select>
              </label>
              <label>Job
                <select data-s-field="job">${jobOptionsHtml(s.job)}</select>
              </label>
              <button type="button" class="ghost compact" data-step-del="${wi}:${si}" title="Remove step">×</button>
            </div>
            <label class="check-row compact-check wf-step-pause">
              <input type="checkbox" data-s-field="awaitApproval"${s.awaitApproval ? " checked" : ""} />
              <span>Pause for me before the next step</span>
            </label>
            <details class="wf-step-advanced">
              <summary>Advanced</summary>
              <label>Label
                <input type="text" data-s-field="label" value="${escapeHtml(s.label || "")}" placeholder="Optional display label" />
              </label>
              <label>CLI override
                <select data-s-field="agentId">
                  <option value=""${!cli ? " selected" : ""}>Use persona default</option>
                  ${agentOptionsHtml(cli)}
                </select>
              </label>
              <label>Step brief
                <input type="text" data-s-field="instructions" value="${escapeHtml(s.instructions || "")}" />
              </label>
            </details>
          </div>
        </div>`;
        })
        .join("");
      const castPreview = recipeCastLineLocal(w);
      return `<div class="workflow-card" data-workflow-idx="${wi}">
        <div class="workflow-card-head">
          <input class="workflow-name-input" type="text" data-w-field="name" value="${escapeHtml(w.name || "Team recipe")}" aria-label="Recipe name" />
          <button type="button" class="ghost compact" data-workflow-del="${wi}">Delete</button>
        </div>
        ${castPreview ? `<p class="wf-cast-preview">${escapeHtml(castPreview)}</p>` : ""}
        ${safety ? `<p class="wf-safety-error">${escapeHtml(safety)}</p>` : ""}
        <label class="wf-desc-label">When to use
          <input type="text" data-w-field="description" value="${escapeHtml(w.description || "")}" placeholder="One-line outcome" />
        </label>
        <div class="wf-steps-vertical">${steps || '<p class="muted">No steps — add who acts and their job</p>'}</div>
        <div class="workflow-card-actions">
          <button type="button" class="secondary compact" data-step-add="${wi}">Add step</button>
        </div>
      </div>`;
    })
    .join("") || `<p class="muted">No team recipes yet. Pick a template above (e.g. Careful change).</p>`;

  root.querySelectorAll("[data-w-field], [data-s-field]").forEach((el) => {
    el.addEventListener("input", () => {
      markDirty();
      syncWorkflowsFromDom();
      fillWorkflowSelect();
      updateComposerCastStrip();
    });
    el.addEventListener("change", () => {
      if (el.getAttribute("data-s-field") === "personaId") {
        const row = el.closest(".wf-step-vertical");
        const agentSel = row?.querySelector('[data-s-field="agentId"]');
        const p = (appSettings.personas || []).find((x) => x.id === el.value);
        if (agentSel && p?.agentId) agentSel.value = p.agentId;
      }
      markDirty();
      syncWorkflowsFromDom();
      fillWorkflowSelect();
      updateComposerCastStrip();
    });
  });
  root.querySelectorAll("[data-workflow-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const i = Number(btn.getAttribute("data-workflow-del"));
      appSettings.workflows.splice(i, 1);
      markDirty();
      renderWorkflowsList();
      fillWorkflowSelect();
      updateComposerCastStrip();
    });
  });
  root.querySelectorAll("[data-step-add]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const i = Number(btn.getAttribute("data-step-add"));
      const personas = appSettings.personas || [];
      if (!appSettings.workflows[i].steps) appSettings.workflows[i].steps = [];
      appSettings.workflows[i].steps.push({
        id: newLocalId("s"),
        personaId: personas[0]?.id || "",
        agentId: personas[0]?.agentId || appSettings.agents?.[0]?.id || "grok",
        job: "review",
        label: "Review code",
        instructions: "",
      });
      markDirty();
      renderWorkflowsList();
    });
  });
  root.querySelectorAll("[data-step-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [wi, si] = btn.getAttribute("data-step-del").split(":").map(Number);
      appSettings.workflows[wi]?.steps?.splice(si, 1);
      markDirty();
      renderWorkflowsList();
    });
  });
}

/** Client-side mirror of workflowSafetyError (no import from TS in app.js). */
function workflowSafetyErrorClient(workflow) {
  const write = new Set(["edit", "implement", "custom"]);
  let lastWrite = -1;
  let lastReview = -1;
  (workflow.steps || []).forEach((s, i) => {
    if (write.has(s.job)) lastWrite = i;
    if (s.job === "review") lastReview = i;
  });
  if (lastWrite < 0) return null;
  if (lastReview > lastWrite) return null;
  return `This recipe can change files but has no Review code step after the last write. Add one before saving.`;
}

function syncWorkflowsFromDom() {
  if (!appSettings) return;
  const cards = document.querySelectorAll(".workflow-card");
  const next = [];
  cards.forEach((card, wi) => {
    const prev = appSettings.workflows[wi] || {};
    const name =
      card.querySelector(`[data-w-field="name"]`)?.value || "Team recipe";
    const description =
      card.querySelector(`[data-w-field="description"]`)?.value || "";
    const steps = [];
    card.querySelectorAll(".wf-step-vertical").forEach((row, si) => {
      const prevS = (prev.steps || [])[si] || {};
      const g = (f) => row.querySelector(`[data-s-field="${f}"]`)?.value ?? "";
      const personaId = g("personaId");
      const persona = (appSettings.personas || []).find((p) => p.id === personaId);
      const awaitEl = row.querySelector(`[data-s-field="awaitApproval"]`);
      steps.push({
        id: prevS.id || newLocalId("s"),
        personaId,
        agentId:
          g("agentId") ||
          persona?.agentId ||
          appSettings.agents?.[0]?.id ||
          "grok",
        job: g("job") || "custom",
        label: g("label"),
        instructions: g("instructions"),
        awaitApproval: awaitEl?.checked === true,
      });
    });
    next.push({
      id: prev.id || newLocalId("wf"),
      name,
      description,
      steps,
      createdAt: prev.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  });
  appSettings.workflows = next;
}

function collectWorkflowsFromForm() {
  syncWorkflowsFromDom();
  return appSettings?.workflows || [];
}

function fillWorkflowSelect() {
  // Populate unified recipe picker (built-ins + custom Team Recipes).
  fillRecipeSelect();
  const sel = $("chat-workflow");
  if (sel) {
    const wfs = appSettings?.workflows || [];
    sel.innerHTML =
      `<option value="">—</option>` +
      wfs
        .map(
          (w) =>
            `<option value="${escapeHtml(w.id)}">${escapeHtml(w.name)}</option>`,
        )
        .join("");
  }
  updateComposerChrome(chatMode);
  updateComposerCastStrip();
  fillSeatSelects();
}

function seatValue(selection) {
  if (!selection?.agentId) return "";
  return JSON.stringify({
    agentId: selection.agentId,
    model: selection.model || undefined,
  });
}

function parseSeatValue(value) {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value);
    return parsed?.agentId
      ? { agentId: String(parsed.agentId), model: parsed.model || undefined }
      : null;
  } catch {
    return null;
  }
}

function seatChoices() {
  const choices = [];
  for (const agent of appSettings?.agents || []) {
    if (!agent.enabled) continue;
    const configured = agent.configDefaults?.model || "";
    const catalog = Array.isArray(agent.catalog?.models)
      ? agent.catalog.models
      : [];
    const models = [...catalog];
    if (configured && !models.some((model) => model.id === configured)) {
      models.unshift({ id: configured, name: configured });
    }
    if (!models.length) {
      choices.push({
        selection: { agentId: agent.id, model: configured || undefined },
        label: configured ? `${agent.name} · ${configured}` : agent.name,
      });
      continue;
    }
    for (const model of models) {
      choices.push({
        selection: { agentId: agent.id, model: model.id },
        label: `${agent.name} · ${model.name || model.id}`,
      });
    }
  }
  return choices;
}

function fillSeatSelectElement(select, desired) {
  if (!select) return;
  const choices = seatChoices();
  if (!choices.length) return;
  select.innerHTML = "";
  for (const choice of choices) {
    const option = document.createElement("option");
    option.value = seatValue(choice.selection);
    option.textContent = choice.label;
    select.appendChild(option);
  }
  const exact = choices.find(
    (choice) =>
      choice.selection.agentId === desired?.agentId &&
      (!desired?.model || choice.selection.model === desired.model),
  );
  const byAgent = choices.find(
    (choice) => choice.selection.agentId === desired?.agentId,
  );
  select.value = seatValue((exact || byAgent || choices[0]).selection);
}

function pickSeat(opts) {
  const modal = $("seat-pick-modal");
  const primary = $("seat-pick-primary");
  const secondary = $("seat-pick-secondary");
  const secondaryWrap = $("seat-pick-secondary-wrap");
  if (!modal || !primary) {
    return Promise.resolve({
      primary: opts.initial || proposerSelection,
      secondary: opts.secondaryInitial || reviewerSelection,
    });
  }
  $("seat-pick-title").textContent = opts.title || "Choose a model";
  $("seat-pick-detail").textContent = opts.detail || "";
  $("seat-pick-primary-label").textContent = opts.primaryLabel || "Model";
  $("seat-pick-confirm").textContent = opts.confirmLabel || "Continue";
  fillSeatSelectElement(primary, opts.initial || proposerSelection);
  if (opts.includeSecondary) {
    secondaryWrap.hidden = false;
    fillSeatSelectElement(
      secondary,
      opts.secondaryInitial || reviewerSelection || opts.initial,
    );
  } else if (secondaryWrap) {
    secondaryWrap.hidden = true;
  }
  modal.hidden = false;
  return new Promise((resolve) => {
    const finish = (value) => {
      modal.hidden = true;
      $("seat-pick-confirm").onclick = null;
      $("seat-pick-cancel").onclick = null;
      resolve(value);
    };
    $("seat-pick-confirm").onclick = () => {
      finish({
        primary: parseSeatValue(primary.value),
        secondary: opts.includeSecondary
          ? parseSeatValue(secondary?.value)
          : null,
      });
    };
    $("seat-pick-cancel").onclick = () => finish(null);
  });
}

function planTicketsReady(plan) {
  return Boolean(
    plan?.tickets?.some(
      (t) =>
        t.execution &&
        Array.isArray(t.execution.fileChanges) &&
        t.execution.fileChanges.length > 0,
    ),
  );
}

function fillSeatSelects(preferred = {}) {
  if (!appSettings) return;
  const choices = seatChoices();
  if (!choices.length) return;
  const defaults = {
    proposer:
      preferred.proposer ||
      proposerSelection || {
        agentId: appSettings.pipeline.editorAgentId || choices[0].selection.agentId,
      },
    reviewer:
      preferred.reviewer ||
      reviewerSelection || {
        agentId:
          appSettings.pipeline.reviewerAgentId || choices[0].selection.agentId,
      },
  };
  for (const [id, key] of [
    ["chat-proposer", "proposer"],
    ["chat-reviewer", "reviewer"],
  ]) {
    const select = $(id);
    if (!select) continue;
    select.innerHTML = "";
    for (const choice of choices) {
      const option = document.createElement("option");
      option.value = seatValue(choice.selection);
      option.textContent = choice.label;
      select.appendChild(option);
    }
    const desired = defaults[key];
    const exact = choices.find(
      (choice) =>
        choice.selection.agentId === desired?.agentId &&
        (!desired?.model || choice.selection.model === desired.model),
    );
    const byAgent = choices.find(
      (choice) => choice.selection.agentId === desired?.agentId,
    );
    select.value = seatValue((exact || byAgent || choices[0]).selection);
  }
  proposerSelection = parseSeatValue($("chat-proposer")?.value);
  reviewerSelection = parseSeatValue($("chat-reviewer")?.value);
  updateModelPillDisplay();
}

function formatSeatShortLabel(label, fallback) {
  if (!label) return fallback;
  const str = String(label).trim();
  if (/grok/i.test(str)) {
    const version = str.match(/(\d+\.\d+)/);
    return version ? `Grok ${version[1]}` : "Grok";
  }
  if (/codex/i.test(str)) {
    return "Codex";
  }
  if (/claude/i.test(str)) {
    return "Claude";
  }
  if (/gemini/i.test(str)) {
    return "Gemini";
  }
  const parts = str.split(/[·•\-]/);
  return parts[0].trim().slice(0, 14) || fallback;
}

function updateModelPillDisplay() {
  const pSelect = $("chat-proposer");
  const rSelect = $("chat-reviewer");
  const pText = $("model-proposer-pill-text");
  const rText = $("model-reviewer-pill-text");
  if (pText && pSelect) {
    const opt = pSelect.selectedOptions?.[0]?.textContent || pSelect.value;
    pText.textContent = formatSeatShortLabel(opt, "Proposer");
  }
  if (rText && rSelect) {
    const opt = rSelect.selectedOptions?.[0]?.textContent || rSelect.value;
    rText.textContent = formatSeatShortLabel(opt, "Reviewer");
  }
}

function fillRecipeSelect() {
  const sel = $("chat-recipe");
  if (!sel) return;
  const prev = sel.value || chatRecipeId || "builtin.quick_qa";
  sel.innerHTML =
    `<option value="builtin.quick_qa">Ask</option>` +
    `<option value="builtin.plan_change">Plan</option>`;
  if (prev === "builtin.plan_change") {
    sel.value = "builtin.plan_change";
    chatRecipeId = "builtin.plan_change";
  } else {
    sel.value = "builtin.quick_qa";
    chatRecipeId = "builtin.quick_qa";
  }
  syncModeFromRecipe(chatRecipeId);
}

function syncModeFromRecipe(recipeId) {
  const id = (recipeId || "").trim();
  chatRecipeId = id || "builtin.quick_qa";
  if (id.startsWith("builtin.")) {
    if ($("chat-workflow")) $("chat-workflow").value = "";
    const map = {
      "builtin.smart": "ask",
      "builtin.quick_qa": "ask",
      "builtin.plan_change": "plan",
      "builtin.ship_carefully": "execute",
    };
    chatMode = map[id] || "ask";
  } else if (id) {
    chatMode = "workflow";
    if ($("chat-workflow")) $("chat-workflow").value = id;
  } else {
    chatMode = "ask";
  }
  if ($("chat-mode")) $("chat-mode").value = chatMode;
}

function recipeIdFromMode(mode, workflowId) {
  if (workflowId) return workflowId;
  const m = normalizeMode(mode);
  if (m === "plan") return "builtin.plan_change";
  if (m === "execute") return "builtin.ship_carefully";
  if (m === "workflow") return workflowId || "builtin.quick_qa";
  return "builtin.quick_qa";
}

function updateComposerCastStrip() {
  const strip = $("composer-cast-strip");
  if (!strip) return;
  const id = ($("chat-recipe")?.value || chatRecipeId || "").trim();
  if (id.startsWith("builtin.") || !id) {
    const hints = {
      "builtin.quick_qa": "Ask · read-only",
      "builtin.plan_change": "Plan · prose first · tickets on request",
    };
    strip.textContent = hints[id] || "";
    strip.hidden = !strip.textContent;
    return;
  }
  const w = (appSettings?.workflows || []).find((x) => x.id === id);
  if (!w) {
    strip.hidden = true;
    strip.textContent = "";
    return;
  }
  const line = recipeCastLineLocal(w);
  strip.textContent = line
    ? `${w.name}: ${line} · Isolated until Apply`
    : `${w.name} · Isolated until Apply`;
  strip.hidden = false;
}

function normalizeMode(m) {
  if (m === "full" || m === "fast" || m === "change" || m === "implement")
    return "execute";
  if (["auto", "ask", "plan", "tickets", "execute", "workflow"].includes(m))
    return m;
  return "auto";
}

/** Contextual recipe chrome + safety line (workflow-first). */
function updateComposerChrome(mode) {
  const m = normalizeMode(mode || chatMode || "auto");
  updateComposerCastStrip();
  updateSafetyState(m, null, running);
}

function updateSafetyState(mode, run, isRunning = false) {
  const m = normalizeMode(mode || chatMode || "auto");
  let label = "Ready";
  let kind = "ready";
  if (isRunning) {
    label = "Working in isolation";
    kind = "working";
  } else if (
    run?.outcome === "applied" ||
    (run?.state === "completed" && run?.outcome === "applied")
  ) {
    label = "Applied";
    kind = "applied";
  } else if (
    run?.outcome === "changes_ready" ||
    run?.state === "awaiting_approval"
  ) {
    label = "Ready to apply";
    kind = "apply";
  } else if (
    run?.state === "failed" ||
    run?.state === "quarantined" ||
    run?.outcome === "failed" ||
    run?.outcome === "quarantined"
  ) {
    label = "Needs attention";
    kind = "error";
  } else if (
    run?.state === "awaiting_more_cycles" ||
    run?.state === "awaiting_permission"
  ) {
    label = "Paused — action needed";
    kind = "paused";
  } else if (m === "ask" || m === "plan" || m === "tickets") {
    label = "Read-only";
    kind = "readonly";
  } else if (m === "execute" || m === "workflow") {
    label = "Isolated until Apply";
    kind = "isolation";
  }
  const el = $("safety-state");
  if (el) {
    el.textContent = label;
    el.dataset.kind = kind;
  }
  const bar = $("status-bar-safety");
  if (bar) {
    bar.textContent = label;
    bar.dataset.kind = kind;
  }
  const note = $("isolation-note");
  if (note) note.textContent = label;
}

function setRunActionVisibility(opts) {
  const map = {
    "btn-approve-plan": opts.approvePlan,
    "btn-request-plan-changes": opts.requestChanges,
    "btn-execute-next": opts.executeNext,
    "btn-review-response": opts.reviewResponse,
    "btn-create-tickets": opts.createTickets,
    "btn-diff": opts.reviewChanges,
    "btn-apply": opts.apply,
    "btn-force-apply": opts.forceApply,
    "btn-retry": opts.retry,
    "btn-more-cycles": opts.continueReview,
  };
  for (const [id, show] of Object.entries(map)) {
    const el = $(id);
    if (!el) continue;
    el.hidden = !show;
    if ("disabled" in el) el.disabled = !show;
  }
}

function updateBreadcrumb(projectName, convTitle) {
  if ($("breadcrumb-project"))
    $("breadcrumb-project").textContent = projectName || "No project";
  if ($("breadcrumb-conv"))
    $("breadcrumb-conv").textContent = convTitle || "New conversation";
  if ($("conv-meta")) $("conv-meta").textContent = projectName || "";
  if ($("conv-title")) $("conv-title").textContent = convTitle || "New conversation";
}

function updateDiffSelectionUi() {
  const checks = document.querySelectorAll(".diff-file-check");
  const total = checks.length;
  const selected = [...checks].filter((c) => c.checked).length;
  const countEl = $("diff-selected-count");
  if (countEl) countEl.textContent = `${selected} of ${total} selected`;
  const applySel = $("btn-apply-selected");
  if (applySel) applySel.disabled = selected === 0 || !lastAwaitingRunId;
}

function renderAgentContext(ctx) {
  const el = $("agent-context");
  if (!el) return;
  if (ctx) agentContext = ctx;
  const c = agentContext;
  if (!c) {
    el.innerHTML = "";
    return;
  }
  const mode = $("chat-mode")?.value || c.mode || "auto";
  const chips = [
    `<span class="ctx-chip mode">mode: ${escapeHtml(mode)}</span>`,
  ];
  if (c.editor) {
    chips.push(
      `<span class="ctx-chip editor" title="${escapeHtml(c.editor.command || "")}">editor: ${escapeHtml(c.editor.name)}${c.editor.model ? " · " + escapeHtml(String(c.editor.model)) : ""}${c.editor.thinking ? " · think:" + escapeHtml(String(c.editor.thinking)) : ""}</span>`,
    );
  }
  const m = normalizeMode(mode);
  if (c.reviewer && (m === "execute" || m === "auto" || m === "plan")) {
    chips.push(
      `<span class="ctx-chip reviewer" title="${escapeHtml(c.reviewer.command || "")}">2nd: ${escapeHtml(c.reviewer.name)}${c.reviewer.model ? " · " + escapeHtml(String(c.reviewer.model)) : ""}${c.reviewer.thinking ? " · think:" + escapeHtml(String(c.reviewer.thinking)) : ""}</span>`,
    );
  } else if (m === "ask") {
    chips.push(`<span class="ctx-chip">ask · read-only</span>`);
  } else if (m === "plan") {
    chips.push(`<span class="ctx-chip">plan · draft board</span>`);
  } else if (m === "tickets") {
    chips.push(`<span class="ctx-chip">tickets · board edit</span>`);
  } else if (m === "execute") {
    chips.push(`<span class="ctx-chip">execute · isolated</span>`);
  }
  el.innerHTML = chips.join("");
}

function openTicketsModal() {
  const modal = $("tickets-modal");
  if (!modal) return;
  if (!currentPlan?.tickets?.length) {
    $("status").textContent =
      "No tickets yet — switch to Plan and create a board first";
    return;
  }
  modal.hidden = false;
  document.body.style.overflow = "hidden";
  // Scroll timeline so ongoing ticket is in view
  requestAnimationFrame(() => {
    const active = $("tickets-timeline")?.querySelector(".tl-step.in_progress, .tl-step.review");
    active?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  });
}

function closeTicketsModal() {
  const modal = $("tickets-modal");
  if (modal) modal.hidden = true;
  document.body.style.overflow = "";
}

function renderTicketBoard(plan) {
  currentPlan = plan || null;
  planApprovalStatus = plan?.approvalStatus || (plan?.tickets?.length ? "draft" : null);
  const btn = $("btn-tickets");
  const badge = $("tickets-badge");
  const summary = $("ticket-board-summary");
  const timeline = $("tickets-timeline");
  const nowLine = $("tickets-now-line");

  updatePlanApprovalActions();

  if (!plan?.tickets?.length) {
    if (btn) {
      btn.hidden = true;
      btn.style.display = "none";
    }
    if (badge) {
      badge.hidden = true;
      badge.textContent = "";
    }
    closeTicketsModal();
    return;
  }

  if (btn) {
    btn.hidden = false;
    btn.style.display = "";
  }
  const counts = { queued: 0, in_progress: 0, review: 0, done: 0, blocked: 0 };
  for (const t of plan.tickets) {
    counts[t.status] = (counts[t.status] || 0) + 1;
  }
  const open =
    (counts.queued || 0) +
    (counts.in_progress || 0) +
    (counts.review || 0) +
    (counts.blocked || 0);
  if (badge) {
    badge.hidden = false;
    badge.removeAttribute("hidden");
    badge.textContent = String(plan.tickets.length);
    badge.title = `${open} open · ${counts.done || 0} done`;
  }
  if (summary) {
    const ap = plan.approvalStatus || "draft";
    summary.textContent = `${plan.tickets.length} tickets · ${ap} · ${counts.done || 0} done · ${counts.in_progress || 0} in progress · ${counts.queued || 0} to do · ${counts.review || 0} review · ${counts.blocked || 0} blocked`;
  }

  // Timeline: first → last in plan order
  const ongoing =
    plan.tickets.find((t) => t.id === plan.activeTicketId) ||
    plan.tickets.find((t) => t.status === "in_progress") ||
    plan.tickets.find((t) => t.status === "review") ||
    null;

  if (timeline) {
    timeline.innerHTML = plan.tickets
      .map((t, idx) => {
        const active =
          t.id === plan.activeTicketId ||
          t.status === "in_progress" ||
          (ongoing && t.id === ongoing.id && t.status === "review");
        const st = escapeHtml(t.status);
        const num = idx + 1;
        const nodeLabel =
          t.status === "done" ? "✓" : t.status === "blocked" ? "!" : String(num);
        return `<div class="tl-step ${st}${active && t.status === "in_progress" ? "" : ""}" data-ticket="${escapeHtml(t.id)}">
          <div class="tl-node" title="${st}">${nodeLabel}</div>
          <div class="tl-id">${escapeHtml(t.id)}</div>
          <div class="tl-title">${escapeHtml(t.title)}</div>
          <div class="tl-status">${st.replace("_", " ")}${t.status === "in_progress" ? " · now" : ""}</div>
        </div>`;
      })
      .join("");
  }

  if (nowLine) {
    if (ongoing) {
      nowLine.innerHTML = `<strong>Now:</strong> ${escapeHtml(ongoing.id)} — ${escapeHtml(ongoing.title)}${ongoing.activity ? ` · ${escapeHtml(ongoing.activity)}` : ""}`;
    } else if ((counts.done || 0) === plan.tickets.length) {
      nowLine.textContent = "All tickets complete.";
    } else {
      const next = plan.tickets.find((t) => t.status === "queued");
      nowLine.textContent = next
        ? `Next up: ${next.id} — ${next.title}`
        : "No ticket in progress.";
    }
  }

  // Plan review banner
  const banner = $("plan-review-banner");
  if (banner) {
    if (plan.reviewNotes || (plan.reviewFindings && plan.reviewFindings.length)) {
      banner.hidden = false;
      const findings = (plan.reviewFindings || [])
        .slice(0, 4)
        .map((f) => `• [${f.severity || "info"}] ${f.message}`)
        .join("\n");
      banner.textContent =
        (plan.reviewNotes ? `Second-agent review: ${plan.reviewNotes}` : "Plan review") +
        (findings ? `\n${findings}` : "");
    } else {
      banner.hidden = true;
      banner.textContent = "";
    }
  }

  // Kanban columns — collapse empty non-todo columns to reduce noise
  const statuses = ["queued", "in_progress", "review", "done", "blocked"];
  for (const st of statuses) {
    const ul = document.querySelector(`.ticket-list[data-status="${st}"]`);
    const col = document.querySelector(`.tickets-col[data-col="${st}"]`);
    if (!ul) continue;
    const items = plan.tickets.filter((t) => t.status === st);
    if (col) {
      col.hidden = items.length === 0 && st !== "queued";
    }
    ul.innerHTML = items
      .map((t) => {
        const active =
          t.id === plan.activeTicketId || t.status === "in_progress";
        return `<li class="${active ? "active" : ""}" data-ticket="${escapeHtml(t.id)}">
          <div class="ticket-top">
            <div class="ticket-title">${escapeHtml(t.id)} · ${escapeHtml(t.title)}</div>
            <span class="ticket-status ${escapeHtml(t.status)}">${escapeHtml(t.status.replace("_", " "))}</span>
          </div>
          ${t.activity ? `<div class="ticket-activity">${escapeHtml(t.activity)}</div>` : ""}
          ${t.description && t.description !== t.title ? `<div class="ticket-activity">${escapeHtml(t.description.slice(0, 220))}</div>` : ""}
          ${t.yields ? `<div class="ticket-activity">Yields: ${escapeHtml(t.yields)}</div>` : ""}
          <button type="button" class="ghost subtle" data-run-ticket="${escapeHtml(t.id)}">Execute ticket</button>
        </li>`;
      })
      .join("");
  }

  renderTicketsTree(plan);
  setTicketsView(ticketsViewMode);

  document.querySelectorAll("[data-run-ticket]").forEach((btn) => {
    btn.addEventListener("click", () => {
      closeTicketsModal();
      chatMode = "execute";
      if ($("chat-mode")) $("chat-mode").value = "execute";
      syncSessionTabs("execute");
      renderAgentContext(agentContext);
      const id = btn.getAttribute("data-run-ticket");
      $("prompt").value = `Execute ticket ${id}`;
      sendPrompt({ ticketId: id, mode: "execute" });
    });
  });
}

function updatePlanApprovalActions() {
  const draft =
    currentPlan?.tickets?.length &&
    (currentPlan.approvalStatus || "draft") !== "approved";
  const approved =
    currentPlan?.tickets?.length && currentPlan.approvalStatus === "approved";
  const showApprove = Boolean(draft);
  const showExec = Boolean(currentPlan?.tickets?.length);
  for (const id of ["btn-approve-plan", "btn-request-plan-changes"]) {
    const el = $(id);
    if (el) el.hidden = !showApprove;
  }
  const ex = $("btn-execute-next");
  if (ex) ex.hidden = !showExec;
  const modalAp = $("btn-approve-plan-modal");
  if (modalAp) {
    modalAp.hidden = !showApprove;
    modalAp.textContent = approved ? "Approved ✓" : "Approve plan";
    modalAp.disabled = Boolean(approved);
  }
}

async function approvePlan(action = "approve") {
  if (!currentConversationId) {
    $("status").textContent = "No conversation yet — run Plan first";
    return;
  }
  try {
    const res = await api(`/api/conversations/${currentConversationId}/plan/approve`, {
      method: "POST",
      body: JSON.stringify({ action }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || res.statusText);
    renderTicketBoard(data.plan || data.conversation?.plan);
    if ($("run-summary-title") && action === "approve") {
      $("run-summary").hidden = false;
      $("run-summary-title").textContent = "Plan approved";
      $("run-summary-subtitle").textContent =
        "Execute next ticket — work stays isolated until Apply";
    }
    $("status").textContent =
      action === "approve"
        ? "Plan approved — ready for Execute"
        : action === "request_changes"
          ? "Changes requested — iterate in Plan"
          : "Plan set to draft";
  } catch (e) {
    $("status").textContent = e.message || String(e);
  }
}

function renderTicketsTree(plan) {
  const root = $("tickets-tree");
  if (!root || !plan) return;
  const goals = (plan.goals || []).filter(Boolean);
  const goalText =
    goals.length > 0
      ? goals.map((g) => escapeHtml(g)).join(" · ")
      : escapeHtml((plan.rawText || "").slice(0, 200) || "User request");
  const byId = new Map(plan.tickets.map((t) => [t.id, t]));
  const ordered = topologicalTickets(plan.tickets);
  root.innerHTML =
    `<div class="tree-root"><strong>Goal</strong><p>${goalText}</p></div>` +
    ordered
      .map((t) => {
        const deps = (t.dependsOn || [])
          .map((d) => escapeHtml(d))
          .join(", ");
        return `<div class="tree-ticket ${escapeHtml(t.status)}">
          <div class="tree-ticket-head">
            <span class="tree-ticket-id">${escapeHtml(t.id)}</span>
            <span class="tree-ticket-title">${escapeHtml(t.title)}</span>
            <span class="tree-ticket-status">${escapeHtml(t.status.replace("_", " "))}</span>
          </div>
          ${t.yields ? `<p class="tree-ticket-yields"><strong>Yields:</strong> ${escapeHtml(t.yields)}</p>` : ""}
          ${deps ? `<p class="tree-ticket-deps"><strong>Depends on:</strong> ${deps}</p>` : ""}
          ${t.description ? `<p class="tree-ticket-deps">${escapeHtml(t.description.slice(0, 280))}</p>` : ""}
          <div class="tree-ticket-actions">
            <button type="button" class="secondary compact" data-run-ticket="${escapeHtml(t.id)}">Implement</button>
          </div>
        </div>`;
      })
      .join("");
  void byId;
}

function topologicalTickets(tickets) {
  const ids = new Set(tickets.map((t) => t.id));
  const remaining = [...tickets];
  const out = [];
  const seen = new Set();
  let guard = 0;
  while (remaining.length && guard++ < 500) {
    const idx = remaining.findIndex((t) =>
      (t.dependsOn || []).every((d) => !ids.has(d) || seen.has(d)),
    );
    const i = idx >= 0 ? idx : 0;
    const [t] = remaining.splice(i, 1);
    out.push(t);
    seen.add(t.id);
  }
  return out;
}

function setTicketsView(mode) {
  ticketsViewMode = mode === "tree" ? "tree" : "board";
  const board = $("tickets-view-board");
  const tree = $("tickets-view-tree");
  if (board) board.hidden = ticketsViewMode !== "board";
  if (tree) tree.hidden = ticketsViewMode !== "tree";
  document.querySelectorAll("[data-tickets-view]").forEach((btn) => {
    btn.classList.toggle(
      "active",
      btn.getAttribute("data-tickets-view") === ticketsViewMode,
    );
  });
}

function renderDiffContent(file) {
  const pre = $("diff-content");
  if (!pre || !file) return;
  if (file.binary) {
    pre.textContent = file.unified;
    return;
  }
  const html = file.unified
    .split("\n")
    .map((line) => {
      const esc = escapeHtml(line);
      if (line.startsWith("+") && !line.startsWith("+++"))
        return `<span class="da">${esc}</span>`;
      if (line.startsWith("-") && !line.startsWith("---"))
        return `<span class="dl">${esc}</span>`;
      if (line.startsWith("@@")) return `<span class="dh">${esc}</span>`;
      return esc;
    })
    .join("\n");
  pre.innerHTML = html;
}

function paintDiffFileList(filter = "") {
  const fileList = $("diff-file-list");
  if (!fileList || !currentDiff) return;
  const q = filter.trim().toLowerCase();
  const files = (currentDiff.files || []).filter(
    (f) => !q || f.path.toLowerCase().includes(q),
  );
  fileList.innerHTML = files
    .map(
      (f) =>
        `<div class="diff-file-row">
            <input type="checkbox" class="diff-file-check" data-path="${escapeHtml(f.path)}" checked />
            <button type="button" class="diff-file-btn${f.path === selectedDiffPath ? " active" : ""}" data-path="${escapeHtml(f.path)}"><span class="op ${escapeHtml(f.op)}">${escapeHtml(f.op)}</span>${escapeHtml(f.path)}</button>
          </div>`,
    )
    .join("");
  fileList.querySelectorAll(".diff-file-btn").forEach((btn) => {
    btn.addEventListener("click", () => selectDiffFile(btn.getAttribute("data-path")));
  });
  fileList.querySelectorAll(".diff-file-check").forEach((c) => {
    c.addEventListener("change", () => updateDiffSelectionUi());
  });
  updateDiffSelectionUi();
}

function selectDiffFile(path) {
  if (!currentDiff || !path) return;
  selectedDiffPath = path;
  const fileList = $("diff-file-list");
  fileList
    ?.querySelectorAll(".diff-file-btn")
    .forEach((b) =>
      b.classList.toggle("active", b.getAttribute("data-path") === path),
    );
  const file = currentDiff.files.find((f) => f.path === path);
  renderDiffContent(file);
  if ($("diff-selected-title")) {
    $("diff-selected-title").textContent = file?.path || "Choose a file";
  }
  if ($("btn-explain-diff")) $("btn-explain-diff").disabled = !file;
}

function navigateDiffFile(delta) {
  if (!currentDiff?.files?.length) return;
  const paths = currentDiff.files.map((f) => f.path);
  let i = Math.max(0, paths.indexOf(selectedDiffPath));
  i = (i + delta + paths.length) % paths.length;
  selectDiffFile(paths[i]);
}

async function openDiffForRun(runId) {
  if (!runId) return;
  lastDiffRunId = runId;
  try {
    const res = await api(`/api/runs/${runId}/diff`);
    currentDiff = await res.json();
    const panel = $("diff-panel");
    if (!panel) return;
    panel.hidden = false;
    document.body.style.overflow = "hidden";
    if ($("btn-diff")) $("btn-diff").disabled = false;
    if ($("btn-apply-selected")) {
      $("btn-apply-selected").disabled = !lastAwaitingRunId;
    }
    if ($("diff-hint")) {
      const count = currentDiff.files?.length || 0;
      $("diff-hint").textContent = `${count} ${count === 1 ? "file" : "files"} changed · Select what to apply`;
    }
    const first = currentDiff.files?.[0];
    selectedDiffPath = first?.path || null;
    paintDiffFileList($("diff-file-filter")?.value || "");
    if (first) selectDiffFile(first.path);
  } catch (e) {
    $("status").textContent = `Diff: ${e.message || e}`;
  }
}

function closeDiffViewer() {
  if ($("diff-panel")) $("diff-panel").hidden = true;
  document.body.style.overflow = "";
}

function selectedDiffPaths() {
  const checks = document.querySelectorAll(".diff-file-check:checked");
  return [...checks].map((c) => c.getAttribute("data-path")).filter(Boolean);
}

async function applyRun(paths, force = false) {
  const runId = lastAwaitingRunId || lastFailedRunId;
  if (!runId) return;
  $("status").textContent = force
    ? "Force-applying (overwrite drifted paths)…"
    : paths?.length
      ? `Applying ${paths.length} file(s)…`
      : "Applying…";
  try {
    const res = await api(`/api/runs/${runId}/apply`, {
      method: "POST",
      body: JSON.stringify({
        ...(paths?.length ? { paths } : {}),
        ...(force ? { force: true } : {}),
      }),
    });
    const run = await res.json();
    $("status").textContent = statusForRun(run) || `Apply: ${run.state}`;
    if (run.state === "completed") {
      lastAwaitingRunId = null;
      lastFailedRunId = null;
      if ($("btn-apply")) $("btn-apply").disabled = true;
      if ($("btn-apply-selected")) $("btn-apply-selected").disabled = true;
      if ($("btn-force-apply")) $("btn-force-apply").disabled = true;
      closeDiffViewer();
      playNotifyTone("done");
    } else if (run.state === "failed" && /conflict/i.test(run.error || "")) {
      lastFailedRunId = run.id;
      lastAwaitingRunId = run.id;
      if ($("btn-force-apply")) $("btn-force-apply").disabled = false;
      if ($("btn-apply")) $("btn-apply").disabled = false;
    }
    if (currentConversationId) await selectConversation(currentConversationId);
  } catch (e) {
    $("status").textContent = String(e.message || e);
  }
}

/** @returns {Promise<boolean>} true when settings are persisted */
async function saveSettings() {
  const body = collectSettingsFromForm();
  if (!body) return false;
  for (const w of body.workflows || []) {
    const se = workflowSafetyErrorClient(w);
    if (se) {
      $("settings-status").textContent = se;
      return false;
    }
  }
  try {
    const res = await api("/api/settings", {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    appSettings = await res.json();
    settingsDirty = false;
    $("settings-status").textContent = "Saved";
    renderAgentCards();
    fillPipelineSelects();
    renderPersonasList();
    renderWorkflowsList();
    fillWorkflowSelect();
    updateComposerCastStrip();
    return true;
  } catch (e) {
    $("settings-status").textContent = String(e.message || e);
    return false;
  }
}

async function probeAgent(id) {
  $("settings-status").textContent = `Probing ${id}…`;
  try {
    const res = await fetch(`/api/agents/${encodeURIComponent(id)}/probe`, {
      method: "POST",
    });
    const data = await res.json();
    if (data.settings) appSettings = ensureAgents(data.settings);
    renderAgentCards();
    fillPipelineSelects();
    fillSeatSelects();
    const n = data.catalog?.models?.length ?? 0;
    $("settings-status").textContent = data.ok
      ? `Probe ok: ${id}${n ? ` · ${n} model(s)` : ""}`
      : `Probe failed: ${data.error || "unknown"}${n ? ` (still loaded ${n} models from CLI)` : ""}`;
  } catch (e) {
    $("settings-status").textContent = String(e.message || e);
  }
}

async function refreshModels(id) {
  $("settings-status").textContent = `Loading models for ${id}…`;
  try {
    const res = await fetch(`/api/agents/${encodeURIComponent(id)}/models`);
    const data = await res.json();
    if (data.settings) appSettings = ensureAgents(data.settings);
    renderAgentCards();
    fillPipelineSelects();
    fillSeatSelects();
    const n = data.catalog?.models?.length ?? 0;
    $("settings-status").textContent = data.ok
      ? `Loaded ${n} model(s) for ${id}`
      : `Model list failed: ${data.error || "unknown"}`;
  } catch (e) {
    $("settings-status").textContent = String(e.message || e);
  }
}

/** Auto-load model catalogs when opening Agents settings. */
async function ensureAgentCatalogs() {
  if (!appSettings?.agents?.length) return;
  const missing = appSettings.agents.filter(
    (a) => a.enabled && !(a.catalog?.models?.length),
  );
  for (const a of missing) {
    try {
      await refreshModels(a.id);
    } catch {
      /* */
    }
  }
}

/* —— Conversations —— */
async function loadConversations() {
  const res = await api("/api/conversations");
  const list = await res.json();
  const ul = $("conv-list");
  ul.innerHTML = "";
  for (const c of list) {
    const li = document.createElement("li");
    if (c.id === currentConversationId) li.classList.add("active");
    const latest = c.latestRun;
    const latestOutcome = latest?.outcome || latest?.state;
    let listStatus = "Conversation";
    let dotClass = "";
    if (latestOutcome === "changes_ready" || latest?.state === "awaiting_approval") {
      listStatus = "Ready to apply";
      dotClass = " ready";
    } else if (latestOutcome === "applied") {
      listStatus = "Applied";
      dotClass = " ready";
    } else if (latestOutcome === "answered") {
      listStatus = "Answered";
    } else if (latestOutcome === "no_changes") {
      listStatus = "No changes";
    } else if (latest?.state === "awaiting_more_cycles") {
      listStatus = "Review paused";
      dotClass = " failed";
    } else if (latest?.state === "failed" || latest?.state === "quarantined") {
      listStatus = "Needs attention";
      dotClass = " failed";
    } else if (latest?.state === "completed") {
      listStatus = "Complete";
      dotClass = " ready";
    } else if (c.updatedAt) {
      listStatus = new Date(c.updatedAt).toLocaleDateString([], { month: "short", day: "numeric" });
    }
    li.dataset.search = String(c.title || "").toLowerCase();
    const modeHint = normalizeMode(c.mode || "auto");
    const modeLabel =
      modeHint === "auto" ? "" : modeHint === "execute" ? "execute" : modeHint;
    const shortTitle = String(c.title || "Conversation").slice(0, 72);
    li.innerHTML = `<div class="session-row">
      <span class="conversation-dot${dotClass}"></span>
      <div class="session-row-copy">
        <div class="title" title="${escapeHtml(c.title || "")}">${escapeHtml(shortTitle)}</div>
        <div class="conversation-meta">${escapeHtml(listStatus)}${modeLabel ? ` · ${escapeHtml(modeLabel)}` : ""}</div>
      </div>
    </div>`;
    li.onclick = () => {
      showView("chat");
      selectConversation(c.id);
    };
    ul.appendChild(li);
  }
  filterConversationList();
}

function filterConversationList() {
  const query = ($("conversation-search")?.value || "").trim().toLowerCase();
  document.querySelectorAll("#conv-list li").forEach((item) => {
    item.hidden = Boolean(query) && !String(item.dataset.search || "").includes(query);
  });
}

async function selectConversation(id) {
  currentConversationId = id;
  processDismissed = false;
  showProcessDetails = false;
  const res = await api(`/api/conversations/${id}`);
  const data = await res.json();
  const rootPath = data.conversation.roots?.[0]?.path || "";
  const projectName = rootPath
    ? rootPath.replace(/[\\/]+$/, "").split(/[\\/]/).pop()
    : "No project";
  updateBreadcrumb(projectName, data.conversation.title || "Chat");
  // Conversation keeps its own project path; no re-prompt.
  if (rootPath) setActiveFolder(rootPath, { persistLocal: true });
  if (data.agentContext) renderAgentContext(data.agentContext);
  proposerSelection = data.conversation.proposer || null;
  reviewerSelection = data.conversation.reviewer || null;
  fillSeatSelects({
    proposer: data.conversation.proposer,
    reviewer: data.conversation.reviewer,
  });
  if (data.conversation.mode && $("chat-mode")) {
    const nm = normalizeMode(data.conversation.mode);
    // Ensure contextual options visible before setting value
    chatMode = nm;
    chatRecipeId = recipeIdFromMode(nm, null);
    updateComposerChrome(nm);
    $("chat-mode").value = nm;
    if (
      $("chat-recipe") &&
      [...$("chat-recipe").options].some((o) => o.value === chatRecipeId)
    ) {
      $("chat-recipe").value = chatRecipeId;
    }
    renderAgentContext(data.agentContext || agentContext);
  }
  syncSessionTabs(chatMode);
  updateSafetyState(chatMode, data.runs?.[0], false);
  updateStatusBar();
  renderTicketBoard(data.conversation.plan);
  refreshRightPanelFromRuns(data.runs);
  planRunIds = new Set(
    data.runs
      .filter((run) => run.taskContext?.mode === "plan")
      .map((run) => run.id),
  );
  renderTimeline(data.timeline);
  lastAwaitingRunId = null;
  lastFailedRunId = null;
  lastRetryStage = null;
  lastAwaitingCyclesRunId = null;
  lastReviewableRunId = null;
  lastTicketRunId = null;
  lastDiffRunId = null;
  for (const r of data.runs) {
    if (
      !lastReviewableRunId &&
      r.state === "completed" &&
      r.checkpoint?.lastEditorText
    ) {
      lastReviewableRunId = r.id;
    }
    if (
      !lastTicketRunId &&
      r.state === "completed" &&
      r.taskContext?.mode === "plan" &&
      r.checkpoint?.lastEditorText
    ) {
      lastTicketRunId = r.id;
    }
    if (r.state === "awaiting_approval" && !lastAwaitingRunId) lastAwaitingRunId = r.id;
    if (r.state === "awaiting_more_cycles" && !lastAwaitingCyclesRunId) {
      lastAwaitingCyclesRunId = r.id;
    }
    if (r.state === "failed" || r.state === "quarantined") {
      if (!lastFailedRunId) {
        lastFailedRunId = r.id;
        lastRetryStage = r.checkpoint?.retryStage || "full";
      }
    }
    if (
      !lastDiffRunId &&
      r.patchBundlePath &&
      (r.state === "awaiting_approval" ||
        r.state === "completed" ||
        r.state === "failed" ||
        r.state === "awaiting_more_cycles")
    ) {
      lastDiffRunId = r.id;
      if ($("btn-diff")) $("btn-diff").disabled = false;
    }
  }
  if ($("btn-apply")) $("btn-apply").disabled = !lastAwaitingRunId;
  if ($("btn-retry")) $("btn-retry").disabled = !lastFailedRunId;
  if ($("btn-more-cycles"))
    $("btn-more-cycles").disabled = !lastAwaitingCyclesRunId;
  renderRunSummary(data.runs, data.timeline);
  await loadConversations();
}

function clearComposerPrompt() {
  $("prompt").value = "";
  $("prompt").style.height = "auto";
}

function autoGrowPrompt() {
  const el = $("prompt");
  if (!el) return;
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
}

$("btn-new").onclick = () => {
  showView("chat");
  currentConversationId = null;
  lastAwaitingRunId = null;
  lastFailedRunId = null;
  lastRetryStage = null;
  lastAwaitingCyclesRunId = null;
  lastReviewableRunId = null;
  lastDiffRunId = null;
  currentDiff = null;
  selectedDiffPath = null;
  planRunIds = new Set();
  processEvents = [];
  processDismissed = false;
  showProcessDetails = false;
  // Reuse remembered default folder — do not clear project path.
  const folder =
    (appSettings?.pipeline?.defaultFolder || "").trim() ||
    readStoredFolder() ||
    activeFolder;
  setActiveFolder(folder, { persistLocal: false });
  const pn = folder
    ? folder.replace(/[\\/]+$/, "").split(/[\\/]/).pop()
    : "No project";
  updateBreadcrumb(pn, "New conversation");
  setEmptyTimeline($("timeline"));
  renderTicketBoard(null);
  renderRunSummary([], []);
  proposerSelection = null;
  reviewerSelection = null;
  fillSeatSelects();
  setRunActionVisibility({
    approvePlan: false,
    requestChanges: false,
    executeNext: false,
    reviewResponse: false,
    reviewChanges: false,
    apply: false,
    forceApply: false,
    retry: false,
    continueReview: false,
  });
  if ($("diff-panel")) $("diff-panel").hidden = true;
  clearComposerPrompt();
  setStatus("");
  updateProcessUI(false);
  updateSafetyState(chatMode || "auto", null, false);
  loadConversations();
};

$("btn-refresh").onclick = async () => {
  if (currentConversationId) await selectConversation(currentConversationId);
  else await loadConversations();
};

$("btn-toggle-process").onclick = () => {
  showProcessDetails = !showProcessDetails;
  updateProcessUI(running);
};

$("btn-dismiss-process").onclick = () => {
  processDismissed = true;
  showProcessDetails = false;
  updateProcessUI(running);
};

$("btn-show-process").onclick = () => {
  processDismissed = false;
  showProcessDetails = true;
  updateProcessUI(running);
};

$("nav-chat").onclick = () => showView("chat");
$("nav-settings").onclick = () => showView("settings");
$("settings-back")?.addEventListener("click", () => showView("chat"));
$("conversation-search")?.addEventListener("input", filterConversationList);

document.querySelectorAll(".settings-nav").forEach((btn) => {
  btn.addEventListener("click", () => showSettingsSection(btn.dataset.settingsSection));
});

$("btn-settings-save").onclick = () => saveSettings();

["set-folder", "set-baseline", "set-test-cmd", "set-auto-apply", "set-editor", "set-reviewer", "set-max-rounds", "set-default-mode", "set-auto-approve-perms"].forEach((id) => {
  const el = $(id);
  if (!el) return;
  el.addEventListener("change", markDirty);
  el.addEventListener("input", markDirty);
});

$("chat-mode")?.addEventListener("change", () => {
  chatMode = $("chat-mode").value;
  renderAgentContext(agentContext);
  if (currentConversationId) {
    api(`/api/conversations/${currentConversationId}`, {
      method: "PATCH",
      body: JSON.stringify({ mode: chatMode }),
    }).catch(() => {});
  }
});

$("btn-diff")?.addEventListener("click", () => {
  if (lastDiffRunId) openDiffForRun(lastDiffRunId);
});
$("btn-close-diff")?.addEventListener("click", () => closeDiffViewer());
$("diff-modal-backdrop")?.addEventListener("click", () => closeDiffViewer());
$("diff-file-filter")?.addEventListener("input", (e) => {
  paintDiffFileList(e.target.value || "");
});
document.addEventListener("keydown", (e) => {
  if ($("diff-panel") && !$("diff-panel").hidden) {
    if (e.key === "Escape") {
      e.preventDefault();
      closeDiffViewer();
      return;
    }
    if (e.key === "j" || e.key === "J") {
      e.preventDefault();
      navigateDiffFile(1);
    }
    if (e.key === "k" || e.key === "K") {
      e.preventDefault();
      navigateDiffFile(-1);
    }
  }
});
$("btn-explain-diff")?.addEventListener("click", () => {
  if (!selectedDiffPath || !currentDiff) return;
  const file = currentDiff.files.find((f) => f.path === selectedDiffPath);
  if (!file) return;
  const snippet = (file.unified || "").slice(0, 3500);
  // Explain is always Ask (read-only) — never a write-capable pipeline
  $("prompt").value = `Explain this existing patch for file ${selectedDiffPath}. Do not modify any files. Focus on what changed and why it matters:\n\n\`\`\`diff\n${snippet}\n\`\`\``;
  if ($("chat-mode")) {
    $("chat-mode").value = "ask";
    chatMode = "ask";
    renderAgentContext(agentContext);
  }
  sendPrompt({ mode: "ask" });
});
async function startExecuteFromTickets() {
  const picked = await pickSeat({
    title: "Execute ticket",
    detail:
      "The executor writes in isolation. A concrete reviewer still checks the patch before Apply.",
    primaryLabel: "Executor",
    confirmLabel: "Execute",
    initial: proposerSelection,
    includeSecondary: true,
    secondaryInitial: reviewerSelection,
  });
  if (!picked?.primary || !picked.secondary) return;
  proposerSelection = picked.primary;
  reviewerSelection = picked.secondary;
  fillSeatSelects({
    proposer: proposerSelection,
    reviewer: reviewerSelection,
  });
  chatMode = "execute";
  if ($("chat-mode")) $("chat-mode").value = "execute";
  syncSessionTabs("execute");
  $("prompt").value = "Execute the next queued ticket from the board.";
  sendPrompt({
    mode: "execute",
    proposer: proposerSelection,
    reviewer: reviewerSelection,
  });
}

$("btn-implement-next")?.addEventListener("click", () => {
  closeTicketsModal();
  startExecuteFromTickets();
});

$("btn-approve-plan")?.addEventListener("click", () => approvePlan("approve"));
$("btn-request-plan-changes")?.addEventListener("click", () =>
  approvePlan("request_changes"),
);
$("btn-approve-plan-modal")?.addEventListener("click", () =>
  approvePlan("approve"),
);
$("btn-execute-next")?.addEventListener("click", () => {
  startExecuteFromTickets();
});

$("btn-tickets")?.addEventListener("click", () => openTicketsModal());
$("btn-close-tickets")?.addEventListener("click", () => closeTicketsModal());
$("tickets-modal-backdrop")?.addEventListener("click", () => closeTicketsModal());
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("tickets-modal") && !$("tickets-modal").hidden) {
    closeTicketsModal();
  }
});

// Keep folder fields in sync


async function sendPrompt(extra = {}) {
  if (running) return;
  if (!appSettings) {
    try {
      const res = await api("/api/settings");
      appSettings = ensureAgents(await res.json());
    } catch {
      appSettings = defaultAppSettings();
    }
  }
  const folder = workspaceFolder().trim();
  const prompt = $("prompt").value.trim();
  if (!folder) {
    $("status").textContent = "Enter project path above (once)";
    $("chat-folder")?.focus();
    return;
  }
  if (!prompt && !extra.ticketId) {
    $("status").textContent = "Type a message first";
    return;
  }
  const selectedRecipe =
    extra.recipeId ||
    ($("chat-recipe")?.value || "").trim() ||
    chatRecipeId ||
    "builtin.quick_qa";
  if (!extra.mode) syncModeFromRecipe(selectedRecipe);
  const selectedWorkflowId =
    extra.mode === "execute"
      ? ""
      : selectedRecipe.startsWith("builtin.")
        ? ""
        : selectedRecipe;
  const effectiveMode = extra.mode
    ? extra.mode
    : selectedWorkflowId
      ? "workflow"
      : normalizeMode(chatMode);
  proposerSelection =
    extra.proposer || parseSeatValue($("chat-proposer")?.value);
  reviewerSelection =
    extra.reviewer !== undefined
      ? extra.reviewer
      : parseSeatValue($("chat-reviewer")?.value);
  if (!proposerSelection) {
    $("status").textContent = "Choose a model";
    return;
  }
  if (effectiveMode === "execute" && !reviewerSelection) {
    $("status").textContent = "Execute requires a concrete reviewer";
    return;
  }

  // Persist cast/workflow edits before the server loads settings for the run
  if (settingsDirty) {
    const ok = await saveSettings();
    if (!ok) {
      $("status").textContent =
        "Could not save Personas/Workflows — fix Settings errors, then Send again";
      return;
    }
  }

  if (selectedWorkflowId) {
    if (!(appSettings.workflows || []).some((w) => w.id === selectedWorkflowId)) {
      $("status").textContent =
        "Unknown team recipe — open Settings and save your recipes";
      return;
    }
    const wf = (appSettings.workflows || []).find(
      (w) => w.id === selectedWorkflowId,
    );
    const se = wf && workflowSafetyErrorClient(wf);
    if (se) {
      $("status").textContent = se;
      return;
    }
  }

  // Remember for this and future chats without re-asking.
  setActiveFolder(folder, { persistLocal: true });
  if (
    !appSettings.pipeline.defaultFolder ||
    appSettings.pipeline.defaultFolder !== folder
  ) {
    // Fire-and-forget persist default so "New conversation" reuses it.
    rememberFolder(folder).catch(() => {});
  }

  const userEv = {
    id: `local-user-${Date.now()}`,
    kind: "user_prompt",
    actor: "user",
    summary: prompt,
    createdAt: new Date().toISOString(),
  };
  const root = $("timeline");
  if (root.querySelector(".timeline-empty")) root.innerHTML = "";
  appendChatBubble(root, userEv);
  clearComposerPrompt();

  running = true;
  activeRunId = null;
  processDismissed = false;
  showProcessDetails = false;
  updateProcessUI(true);
  if ($("run-summary")) $("run-summary").hidden = true;
  if ($("conversation-state")) {
    $("conversation-state").hidden = false;
    $("conversation-state").className = "conversation-state warning";
    $("conversation-state").textContent = "Working";
  }
  updateSafetyState(chatMode, null, true);
  updateBreadcrumb(
    $("breadcrumb-project")?.textContent || "Project",
    (prompt || "").slice(0, 80) || "Chat",
  );
  setStatus("Sending…");
  $("btn-run").disabled = true;
  if ($("btn-stop")) {
    $("btn-stop").hidden = false;
    $("btn-stop").disabled = false;
  }

  try {
    if (!apiToken) await ensureApiToken();
    const res = await fetch("/api/runs", {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        conversationId: currentConversationId || undefined,
        folder,
        prompt: prompt || `Implement ticket ${extra.ticketId}`,
        baselineMode: appSettings?.pipeline?.defaultBaselineMode || "include_local",
        testCommand: appSettings?.pipeline?.defaultTestCommand || undefined,
        maxRounds: appSettings?.pipeline?.maxRounds,
        autoApply: appSettings?.pipeline?.autoApplyDefault,
        autoApprovePermissions: !!appSettings?.pipeline?.autoApprovePermissions,
        ticketId: extra.ticketId,
        clarifyFirst: !!(
          $("opt-clarify")?.checked ?? appSettings?.pipeline?.clarifyFirst
        ),
        reviewPlanWithSecondAgent: false,
        reviewAskWithSecondAgent: false,
        recipeId: selectedWorkflowId ? selectedRecipe : undefined,
        workflowId: selectedWorkflowId || undefined,
        mode: effectiveMode,
        proposer: proposerSelection,
        reviewer: reviewerSelection,
      }),
    });

    const ct = res.headers.get("content-type") || "";
    // Slash commands return JSON (not NDJSON)
    if (ct.includes("application/json")) {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || res.statusText);
      currentConversationId = data.conversationId || currentConversationId;
      appendChatBubble(root, {
        id: `slash-${Date.now()}`,
        kind: "session_reset",
        actor: "system",
        summary: data.message || "Command done",
        createdAt: new Date().toISOString(),
      });
      $("status").textContent = data.message || "OK";
      if (currentConversationId) await selectConversation(currentConversationId);
      return;
    }

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || res.statusText);
    }

    await consumeRunStream(res, root);
  } catch (e) {
    $("status").textContent = String(e.message || e);
    appendChatBubble($("timeline"), {
      id: `err-${Date.now()}`,
      kind: "failed",
      actor: "system",
      summary: String(e.message || e),
      createdAt: new Date().toISOString(),
    });
  } finally {
    running = false;
    activeRunId = null;
    $("btn-run").disabled = false;
    if ($("btn-stop")) $("btn-stop").disabled = true;
    updateProcessUI(false);
    await loadConversations();
  }
}

/** Cast timeline rows for team-recipe runs (run-summary card). */
function buildCastTimelineRows(events, run) {
  const stepEv = events.filter((e) => e.kind === "workflow_step");
  const byIndex = new Map();
  let totalSteps = 0;
  for (const e of stepEv) {
    const p = e.payload || {};
    const idx = Number(p.stepIndex ?? 0);
    const name = p.persona?.name || "Agent";
    const job = p.step?.label || p.step?.job || "step";
    byIndex.set(idx, `${name} · ${job}`);
    if (p.totalSteps) totalSteps = Math.max(totalSteps, Number(p.totalSteps));
  }
  totalSteps = Math.max(totalSteps, byIndex.size);
  const running = ![
    "completed",
    "failed",
    "quarantined",
    "cancelled",
    "awaiting_approval",
    "awaiting_more_cycles",
  ].includes(run.state);
  const nextIdx =
    typeof run.checkpoint?.nextStepIndex === "number"
      ? run.checkpoint.nextStepIndex
      : byIndex.size;
  const rows = [];
  for (let i = 0; i < totalSteps; i++) {
    const label = byIndex.get(i) || `Step ${i + 1}`;
    let state = "pending";
    if (byIndex.has(i)) {
      if (running && i === byIndex.size - 1 && run.state !== "awaiting_more_cycles")
        state = "active";
      else state = "done";
    } else if (running && i === nextIdx) {
      state = "active";
    } else if (i < nextIdx) {
      state = "done";
    }
    if (run.state === "awaiting_more_cycles" && i === (run.checkpoint?.nextStepIndex ?? 0) - 1)
      state = "done";
    if (run.state === "awaiting_more_cycles" && i === (run.checkpoint?.nextStepIndex ?? 0))
      state = "pending";
    rows.push({ state, label });
  }
  const hasVerify = events.some(
    (e) =>
      e.kind === "gates" ||
      e.kind === "awaiting_approval" ||
      (e.kind === "mission_stage" && /verif/i.test(e.summary || "")),
  );
  if (hasVerify || run.state === "verifying" || run.outcome === "changes_ready") {
    const verifyDone =
      run.state === "awaiting_approval" ||
      run.outcome === "changes_ready" ||
      run.outcome === "applied" ||
      run.state === "completed";
    rows.push({
      state: verifyDone ? "done" : running || run.state === "verifying" ? "active" : "pending",
      label: "Final verification",
    });
  }
  return rows;
}

function statusForRun(run) {
  if (!run) return "Done";
  const outcome = run.outcome;
  if (outcome === "answered") return "Answered (read-only)";
  if (outcome === "no_changes") return "Completed — no file changes";
  if (outcome === "changes_ready")
    return "Ready to apply — isolated, not on project yet";
  if (outcome === "applied") return "Applied to project";
  if (outcome === "cancelled") return "Cancelled";
  if (outcome === "awaiting_permission")
    return "Paused — permission needed; Retry stage to continue (work kept)";
  if (outcome === "quarantined") return "Quarantined (apply failed)";
  if (outcome === "failed") return `Failed${run.error ? `: ${run.error}` : ""}`;
  switch (run.state) {
    case "awaiting_approval":
      return "Ready to apply — isolated, not on project yet";
    case "awaiting_more_cycles":
      return "Max rounds — approve more cycles?";
    case "awaiting_permission":
      return "Paused — permission needed; Retry stage to continue (work kept)";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    case "failed":
      return `Failed${run.error ? `: ${run.error}` : ""}`;
    default:
      return `Done: ${run.state}`;
  }
}

function renderRunSummary(runs = [], events = []) {
  const card = $("run-summary");
  const state = $("conversation-state");
  if (!card || !state) return;
  const run = runs[0];
  if (!run) {
    card.hidden = true;
    state.hidden = true;
    return;
  }

  const runEvents = events.filter((event) => !event.runId || event.runId === run.id);
  const kinds = new Set(runEvents.map((event) => event.kind));
  const changeCount = Number(run.checkpoint?.changeCount || 0);
  let outcome = run.outcome || run.state;
  if (run.state === "completed" && changeCount === 0 && !run.outcome) {
    outcome = run.taskContext?.mode === "ask" ? "answered" : "no_changes";
  }
  const icon = $("run-summary-icon");
  const title = $("run-summary-title");
  const subtitle = $("run-summary-subtitle");

  icon.className = "run-summary-icon";
  icon.textContent = "✓";
  state.className = "conversation-state";
  state.hidden = false;

  if (
    (run.taskContext?.mode === "plan" ||
      run.taskContext?.mode === "tickets") &&
    currentPlan?.tickets?.length
  ) {
    const open = currentPlan.tickets.filter((ticket) => ticket.status !== "done").length;
    const ap = currentPlan.approvalStatus || "draft";
    title.textContent =
      ap === "approved"
        ? `Plan approved · ${currentPlan.tickets.length} ticket(s)`
        : `Plan draft · ${currentPlan.tickets.length} ticket(s)`;
    subtitle.textContent =
      ap === "approved"
        ? `${open} remaining · Execute next ticket`
        : `${open} open · Approve plan, then Execute`;
    state.textContent = ap === "approved" ? "Approved" : "Draft";
    updatePlanApprovalActions();
  } else if (outcome === "changes_ready" || run.state === "awaiting_approval") {
    title.textContent = `${changeCount || "Workspace"} ${changeCount === 1 ? "change" : "changes"} ready`;
    subtitle.textContent = "Reviewed in isolation · Your project is unchanged";
    state.textContent = "Ready to review";
  } else if (outcome === "applied") {
    title.textContent = "Applied to project";
    subtitle.textContent = `${changeCount || "All"} ${changeCount === 1 ? "change" : "changes"} verified at the destination`;
    state.textContent = "Applied";
  } else if (outcome === "answered") {
    title.textContent = "Answered without changing files";
    subtitle.textContent = "Read-only conversation";
    state.textContent = "Answered";
  } else if (outcome === "no_changes") {
    title.textContent = "Completed with no file changes";
    subtitle.textContent = "The isolated workspace matches the baseline";
    state.textContent = "No changes";
  } else if (run.state === "awaiting_more_cycles") {
    icon.classList.add("warning");
    icon.textContent = "!";
    if (run.checkpoint?.workflowId) {
      title.textContent = "Team recipe paused";
      subtitle.textContent = run.error ||
        `Continue from step ${(run.checkpoint.nextStepIndex ?? 0) + 1}`;
      state.classList.add("warning");
      state.textContent = "Continue recipe";
      if ($("btn-more-cycles"))
        $("btn-more-cycles").textContent = "Continue recipe";
    } else {
      title.textContent = "Review needs another pass";
      subtitle.textContent = `Reached ${run.currentRound || run.maxRounds || "the"} review rounds`;
      state.classList.add("warning");
      state.textContent = "Needs approval";
      if ($("btn-more-cycles"))
        $("btn-more-cycles").textContent = "Continue review";
    }
  } else if (run.checkpoint?.synthesisTitle && (outcome === "answered" || outcome === "no_changes" || outcome === "applied")) {
    title.textContent = run.checkpoint.synthesisTitle;
    subtitle.textContent = "Single synthesized outcome · evidence report available";
    state.textContent = statusForRun(run);
  } else if (run.state === "failed" || run.state === "quarantined") {
    icon.classList.add("error");
    icon.textContent = "!";
    title.textContent = run.state === "quarantined" ? "Apply needs attention" : "Run failed";
    subtitle.textContent = run.error || "Open details or retry the failed stage";
    state.classList.add("error");
    state.textContent = run.state === "quarantined" ? "Quarantined" : "Failed";
  } else if (run.state === "cancelled") {
    icon.classList.add("warning");
    icon.textContent = "·";
    title.textContent = "Run stopped";
    subtitle.textContent = "No additional work is running";
    state.classList.add("warning");
    state.textContent = "Stopped";
  } else {
    title.textContent = statusForRun(run);
    subtitle.textContent = "Run details are available below";
    state.textContent = "Complete";
  }

  const mode = normalizeMode(run.taskContext?.mode || chatMode || "auto");
  const editingDone = kinds.has("edit_done") || kinds.has("patch_bundle");
  const testDone = kinds.has("test_done") || (!run.testCommand && editingDone);
  const reviewDone = kinds.has("review_done") || outcome === "answered";
  let steps;
  if (mode === "ask" || mode === "plan" || mode === "tickets") {
    steps = [
      ["Understood", true],
      [mode === "plan" ? "Planned" : mode === "tickets" ? "Board updated" : "Answered", true],
      [mode === "plan" ? "Tickets ready" : "Read-only", true],
    ];
  } else if (mode === "workflow" || run.checkpoint?.workflowId) {
    steps = [];
  } else {
    steps = [
      ["Understood", true],
      ["Edited", editingDone],
      [run.testCommand ? "Tested" : "Tests skipped", testDone],
      ["Reviewed", reviewDone],
    ];
  }
  $("run-summary-steps").innerHTML = steps
    .map(([label, done]) => `<span class="run-step ${done ? "done" : ""}">${escapeHtml(label)}</span>`)
    .join("");

  // Team recipe cast timeline inside the run card (D034)
  const castEl = $("run-summary-cast");
  if (castEl) {
    const isWf = mode === "workflow" || Boolean(run.checkpoint?.workflowId);
    if (isWf) {
      const castRows = buildCastTimelineRows(runEvents, run);
      castEl.hidden = castRows.length === 0;
      castEl.innerHTML = castRows
        .map(
          (r) =>
            `<li class="cast-row cast-${r.state}"><span class="cast-mark" aria-hidden="true"></span><span>${escapeHtml(r.label)}</span></li>`,
        )
        .join("");
      if (run.checkpoint?.workflowId && run.taskContext?.acceptanceNotes) {
        const nameMatch = /Workflow:\s*([^(]+)/i.exec(
          run.taskContext.acceptanceNotes || "",
        );
        if (nameMatch && !title.textContent.includes(nameMatch[1].trim())) {
          // Prefer recipe name in title when available
          if (
            outcome === "changes_ready" ||
            run.state === "awaiting_approval" ||
            run.state === "awaiting_more_cycles"
          ) {
            title.textContent = `${nameMatch[1].trim().trim()} · ${title.textContent}`;
          }
        }
      }
    } else {
      castEl.hidden = true;
      castEl.innerHTML = "";
    }
  }

  const conflict =
    (run.state === "failed" || run.state === "quarantined") &&
    /conflict/i.test(run.error || "");
  const hasPatch = Boolean(run.patchBundlePath) && changeCount > 0;
  const awaiting =
    run.state === "awaiting_approval" || outcome === "changes_ready";
  const isPlanMode =
    run.taskContext?.mode === "plan" || run.taskContext?.mode === "tickets";
  const draftPlan =
    isPlanMode &&
    currentPlan?.tickets?.length &&
    (currentPlan.approvalStatus || "draft") !== "approved";
  const runMode = run.taskContext?.mode;
  const canReviewResponse = Boolean(
    run &&
    run.state === "completed" &&
    run.checkpoint?.lastEditorText &&
    (runMode === "ask" || runMode === "plan" || runMode === "tickets") &&
    (outcome === "answered" || outcome === "no_changes" || !awaiting),
  );
  const canCreateTickets = Boolean(
    run &&
    run.state === "completed" &&
    runMode === "plan" &&
    run.checkpoint?.lastEditorText,
  );
  lastReviewableRunId = canReviewResponse ? run.id : lastReviewableRunId;
  lastTicketRunId = canCreateTickets ? run.id : lastTicketRunId;
  if ($("btn-review-response")) {
    $("btn-review-response").textContent = "Get reviewed";
  }

  const isFailed =
    run.state === "failed" ||
    run.state === "quarantined" ||
    run.state === "awaiting_permission";
  const needsMoreCycles = run.state === "awaiting_more_cycles";
  const canExecuteTickets = planTicketsReady(currentPlan);

  const shouldShow = Boolean(
    awaiting || (hasPatch && run.state !== "completed") || conflict || isFailed || needsMoreCycles || canReviewResponse || canCreateTickets || canExecuteTickets,
  );

  card.hidden = !shouldShow;
  if ($("btn-show-process"))
    $("btn-show-process").hidden = processEvents.length === 0;

  setRunActionVisibility({
    approvePlan: false,
    requestChanges: false,
    executeNext: canExecuteTickets,
    reviewResponse: canReviewResponse,
    createTickets: canCreateTickets,
    reviewChanges: hasPatch || awaiting,
    apply: awaiting,
    forceApply: conflict,
    retry: isFailed,
    continueReview: needsMoreCycles,
  });
  updateSafetyState(mode, run, false);
  updateComposerChrome(mode);
}

$("btn-stop")?.addEventListener("click", async () => {
  const id = activeRunId || lastFailedRunId || lastAwaitingRunId;
  if (!id) {
    $("status").textContent = "No active run to stop";
    return;
  }
  $("btn-stop").disabled = true;
  $("status").textContent = "Stopping…";
  try {
    const res = await api(`/api/runs/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body: "{}",
    });
    const data = await res.json();
    $("status").textContent = data.message || (data.ok ? "Stopped" : "Not running");
    if (data.ok) {
      appendChatBubble($("timeline"), {
        id: `cancel-${Date.now()}`,
        kind: "cancelled",
        actor: "user",
        summary: "Stop requested",
        createdAt: new Date().toISOString(),
      });
    }
  } catch (e) {
    $("status").textContent = String(e.message || e);
  }
});

async function consumeRunStream(res, root) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let sawServerUser = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() || "";
    for (const line of lines) {
      if (!line.trim()) continue;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.type === "start") {
        currentConversationId = msg.conversationId;
        $("status").textContent = msg.retry
          ? "Retrying stage…"
          : "Working…";
      }
      if (msg.type === "permission" && msg.request) {
        showPermissionModal(msg.request);
        playNotifyTone("attention");
        setLiveStage("Waiting for permission", "wait", null);
        $("status").textContent = msg.softExpired
          ? "Still waiting for permission — please Allow or Deny"
          : "Waiting for permission…";
      }
      if (msg.type === "event") {
        const ev = msg.event;
        if (ev.runId) activeRunId = ev.runId;
        if (ev.kind === "user_prompt" || ev.actor === "user") {
          if (!sawServerUser) {
            sawServerUser = true;
            const lastUser = [...root.querySelectorAll(".msg.user")].pop();
            if (lastUser && ev.id) lastUser.dataset.eventId = ev.id;
          }
          continue;
        }
        if (ev.kind === "plan_ready" && ev.payload?.plan) {
          renderTicketBoard(ev.payload.plan);
        }
        if (ev.kind === "plan_review_done" && ev.payload?.plan) {
          renderTicketBoard(ev.payload.plan);
        }
        if (ev.kind === "ticket_progress" && ev.payload?.plan) {
          renderTicketBoard(ev.payload.plan);
        }
        if (ev.kind === "workflow_step" || ev.kind === "agent_session") {
          // Surface handoff / session reuse in process + activity
          if (ev.summary) $("activity-label").textContent = ev.summary;
        }
        if (ev.kind === "synthesis" && ev.payload?.synthesis) {
          const s = ev.payload.synthesis;
          if ($("run-summary-title")) $("run-summary-title").textContent = s.title || "Synthesis";
          if ($("run-summary-subtitle"))
            $("run-summary-subtitle").textContent = s.summary || "";
          if ($("run-summary")) $("run-summary").hidden = false;
        }
        if (ev.kind === "mission_stage" && ev.summary) {
          $("activity-label").textContent = ev.summary;
        }
        const stageInfo = stageFromEvent(ev);
        if (stageInfo) {
          const [label, kind, key] = stageInfo;
          const agent =
            ev.payload?.agentName ||
            (ev.actor === "grok" || ev.actor === "codex" ? ev.actor : "");
          setLiveStage(
            agent ? `${label}${agent ? ` · ${agent}` : ""}` : label,
            kind,
            key,
          );
        }
        if (isChatEvent(ev)) appendChatBubble(root, ev);
        else {
          appendProcessEvent(ev);
          if (ev.summary) $("activity-label").textContent = ev.summary;
        }
        if (
          (ev.kind === "failed" || ev.kind === "awaiting_permission") &&
          ev.payload?.retryable
        ) {
          lastFailedRunId = ev.runId || lastFailedRunId;
          lastRetryStage = ev.payload.retryStage || "editor";
          if ($("btn-retry")) $("btn-retry").disabled = false;
        }
        if (ev.kind === "apply_conflict") {
          lastFailedRunId = ev.runId || lastFailedRunId;
          lastAwaitingRunId = ev.runId || lastAwaitingRunId;
          if ($("btn-force-apply")) $("btn-force-apply").disabled = false;
          if ($("btn-apply")) $("btn-apply").disabled = false;
        }
        if (ev.runId && (ev.kind === "patch_bundle" || ev.kind === "awaiting_approval")) {
          lastDiffRunId = ev.runId;
          if ($("btn-diff")) $("btn-diff").disabled = false;
        }
      }
      if (msg.type === "done") {
        activeRunId = null;
        if ($("btn-stop")) {
          $("btn-stop").disabled = true;
          $("btn-stop").hidden = true;
        }
        setStatus(statusForRun(msg.run) || "Done");
        notifyForRun(msg.run);
        hideLiveStageIdle();
        // Refresh Checks + title from latest run
        if (msg.run) {
          refreshRightPanelFromRuns([msg.run]);
          if (msg.run.prompt) {
            updateBreadcrumb(
              $("breadcrumb-project")?.textContent || "Project",
              msg.run.prompt.slice(0, 80),
            );
          }
          renderRunSummary([msg.run], processEvents);
          updateSafetyState(
            msg.run.taskContext?.mode || chatMode,
            msg.run,
            false,
          );
        }
        if (msg.run?.id) {
          lastDiffRunId = msg.run.id;
          if (msg.run.patchBundlePath || msg.run.checkpoint?.changeCount > 0) {
            if ($("btn-diff")) $("btn-diff").disabled = false;
          }
        }
        if (msg.run.state === "awaiting_approval") {
          lastAwaitingRunId = msg.run.id;
          if ($("btn-apply")) $("btn-apply").disabled = false;
          lastFailedRunId = null;
          lastAwaitingCyclesRunId = null;
          if ($("btn-retry")) $("btn-retry").disabled = true;
          if ($("btn-more-cycles")) $("btn-more-cycles").disabled = true;
        } else if (msg.run.state === "awaiting_more_cycles") {
          lastAwaitingCyclesRunId = msg.run.id;
          if ($("btn-more-cycles")) $("btn-more-cycles").disabled = false;
          if ($("btn-apply")) $("btn-apply").disabled = true;
          lastAwaitingRunId = null;
          $("status").textContent =
            "Max rounds reached — approve more cycles?";
        } else if (msg.run.state === "awaiting_permission") {
          lastFailedRunId = msg.run.id;
          lastRetryStage = msg.run.checkpoint?.retryStage || "editor";
          if ($("btn-retry")) $("btn-retry").disabled = false;
          if ($("btn-apply")) $("btn-apply").disabled = true;
          $("status").textContent =
            "Permission timed out — isolation kept. Click Retry stage to continue.";
        } else if (msg.run.state === "failed" || msg.run.state === "quarantined") {
          lastFailedRunId = msg.run.id;
          lastRetryStage = msg.run.checkpoint?.retryStage || "full";
          if ($("btn-retry")) $("btn-retry").disabled = false;
          const conflict = /conflict/i.test(msg.run.error || "");
          if ($("btn-apply")) $("btn-apply").disabled = !conflict;
          if ($("btn-force-apply")) $("btn-force-apply").disabled = !conflict;
          if (conflict) lastAwaitingRunId = msg.run.id;
          if ($("btn-more-cycles")) $("btn-more-cycles").disabled = true;
          if (!conflict) lastAwaitingRunId = null;
          lastAwaitingCyclesRunId = null;
        } else {
          if ($("btn-apply")) $("btn-apply").disabled = true;
          lastAwaitingRunId = null;
          lastFailedRunId = null;
          lastAwaitingCyclesRunId = null;
          if ($("btn-retry")) $("btn-retry").disabled = true;
          if ($("btn-more-cycles")) $("btn-more-cycles").disabled = true;
        }
        if (currentConversationId) await selectConversation(currentConversationId);
      }
      if (msg.type === "error") {
        $("status").textContent = `Error: ${msg.error}`;
        appendChatBubble(root, {
          id: `err-${Date.now()}`,
          kind: "failed",
          actor: "system",
          summary: String(msg.error),
          createdAt: new Date().toISOString(),
        });
      }
    }
  }
}

if ($("btn-run")) $("btn-run").onclick = () => sendPrompt();
$("prompt")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendPrompt();
  }
});
$("prompt")?.addEventListener("input", autoGrowPrompt);

$("btn-apply") &&
  ($("btn-apply").onclick = () => applyRun(undefined, false));

$("btn-review-response")?.addEventListener("click", async () => {
  if (!lastReviewableRunId || running) return;
  const picked = await pickSeat({
    title: "Get reviewed",
    detail: reviewerSelection
      ? "Last reviewer is selected. Change it before confirming if you want a different model."
      : "Pick a reviewer for this answer.",
    primaryLabel: "Reviewer",
    confirmLabel: "Review",
    initial: reviewerSelection || proposerSelection,
  });
  if (!picked?.primary) return;
  reviewerSelection = picked.primary;
  fillSeatSelects({
    proposer: proposerSelection,
    reviewer: reviewerSelection,
  });
  running = true;
  $("btn-review-response").disabled = true;
  $("btn-run").disabled = true;
  setStatus("Reviewer is reading the response…");
  updateProcessUI(true);
  try {
    const res = await fetch(
      `/api/runs/${encodeURIComponent(lastReviewableRunId)}/review`,
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ reviewer: reviewerSelection }),
      },
    );
    if (!res.ok && !(res.headers.get("content-type") || "").includes("ndjson")) {
      const error = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(error.error || res.statusText);
    }
    await consumeRunStream(res, $("timeline"));
  } catch (error) {
    setStatus(String(error.message || error));
  } finally {
    running = false;
    $("btn-run").disabled = false;
    updateProcessUI(false);
    if (currentConversationId) await selectConversation(currentConversationId);
  }
});

$("btn-create-tickets")?.addEventListener("click", async () => {
  if (!lastTicketRunId || running) return;
  running = true;
  $("btn-create-tickets").disabled = true;
  $("btn-run").disabled = true;
  setStatus("Creating executor tickets…");
  updateProcessUI(true);
  try {
    const res = await fetch(
      `/api/runs/${encodeURIComponent(lastTicketRunId)}/tickets`,
      {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ proposer: proposerSelection }),
      },
    );
    if (!res.ok && !(res.headers.get("content-type") || "").includes("ndjson")) {
      const error = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(error.error || res.statusText);
    }
    await consumeRunStream(res, $("timeline"));
  } catch (error) {
    setStatus(String(error.message || error));
  } finally {
    running = false;
    $("btn-run").disabled = false;
    updateProcessUI(false);
    if (currentConversationId) await selectConversation(currentConversationId);
  }
});

$("btn-force-apply")?.addEventListener("click", () => {
  // Force only for conflict recovery — never empty-selection apply-all
  const paths = selectedDiffPaths();
  if ($("diff-panel") && !$("diff-panel").hidden) {
    if (!paths.length) {
      setStatus("Select at least one file to force-apply");
      return;
    }
    applyRun(paths, true);
    return;
  }
  applyRun(undefined, true);
});

$("btn-apply-selected")?.addEventListener("click", () => {
  const paths = selectedDiffPaths();
  if (!paths.length) {
    setStatus("Select at least one file to apply");
    updateDiffSelectionUi();
    return;
  }
  applyRun(paths, false);
});

$("btn-select-all-diff")?.addEventListener("click", () => {
  document
    .querySelectorAll(".diff-file-check")
    .forEach((c) => {
      c.checked = true;
    });
  updateDiffSelectionUi();
});

function setStatus(msg) {
  if ($("status")) $("status").textContent = msg;
  const safety = $("safety-state");
  if (safety && msg) {
    // Keep primary safety label; mirror transient ops in status-bar
    const bar = $("status-bar-safety");
    if (bar && /select|error|fail/i.test(msg)) bar.textContent = msg;
  }
}

$("btn-run-retention")?.addEventListener("click", async () => {
  try {
    const res = await api("/api/admin/retention", { method: "POST", body: "{}" });
    const report = await res.json();
    if ($("admin-status")) {
      $("admin-status").textContent = `Retention: removed ${report.removedRunDirs?.length || 0} run(s), pruned ${report.prunedRawEvents || 0} events`;
    }
  } catch (e) {
    if ($("admin-status")) $("admin-status").textContent = String(e.message || e);
  }
});

$("btn-recover-applies")?.addEventListener("click", async () => {
  try {
    const res = await api("/api/admin/recover-applies", {
      method: "POST",
      body: "{}",
    });
    const data = await res.json();
    if ($("admin-status")) {
      $("admin-status").textContent = `Recovered ${data.results?.length || 0} journal(s)`;
    }
  } catch (e) {
    if ($("admin-status")) $("admin-status").textContent = String(e.message || e);
  }
});

$("btn-retry") && ($("btn-retry").onclick = async () => {
  if (!lastFailedRunId || running) return;
  running = true;
  processDismissed = false;
  $("btn-retry").disabled = true;
  $("btn-run").disabled = true;
  $("status").textContent = `Retrying ${lastRetryStage || "stage"}…`;
  const root = $("timeline");
  try {
    const res = await fetch(`/api/runs/${lastFailedRunId}/retry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage: lastRetryStage || undefined }),
    });
    if (!res.ok && !(res.headers.get("content-type") || "").includes("ndjson")) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || res.statusText);
    }
    await consumeRunStream(res, root);
  } catch (e) {
    $("status").textContent = String(e.message || e);
    appendChatBubble(root, {
      id: `err-${Date.now()}`,
      kind: "failed",
      actor: "system",
      summary: String(e.message || e),
      createdAt: new Date().toISOString(),
    });
  } finally {
    running = false;
    $("btn-run").disabled = false;
    updateProcessUI(false);
    await loadConversations();
  }
});

$("btn-more-cycles") &&
  ($("btn-more-cycles").onclick = async () => {
    if (!lastAwaitingCyclesRunId || running) return;
    running = true;
    processDismissed = false;
    $("btn-more-cycles").disabled = true;
    $("btn-run").disabled = true;
    $("status").textContent = "Continuing with more cycles…";
    const root = $("timeline");
    try {
      const res = await fetch(
        `/api/runs/${lastAwaitingCyclesRunId}/more-cycles`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ additionalRounds: 3 }),
        },
      );
      if (
        !res.ok &&
        !(res.headers.get("content-type") || "").includes("ndjson")
      ) {
        const err = await res.json().catch(() => ({ error: res.statusText }));
        throw new Error(err.error || res.statusText);
      }
      await consumeRunStream(res, root);
    } catch (e) {
      $("status").textContent = String(e.message || e);
      appendChatBubble(root, {
        id: `err-${Date.now()}`,
        kind: "failed",
        actor: "system",
        summary: String(e.message || e),
        createdAt: new Date().toISOString(),
      });
    } finally {
      running = false;
      $("btn-run").disabled = false;
      updateProcessUI(false);
      await loadConversations();
    }
  });

/* —— Live stage progress (#8) —— */
function setLiveStage(label, kind = "working", activeKey = null) {
  const el = $("live-stage");
  const lab = $("live-stage-label");
  const steps = $("live-stage-steps");
  if (!el || !lab) return;
  liveStageState = kind;
  el.hidden = false;
  el.className = `live-stage ${kind === "working" ? "" : kind}`.trim();
  lab.textContent = label;
  if (steps) {
    let reached = false;
    steps.innerHTML = STAGE_ORDER.map((s) => {
      let cls = "";
      if (activeKey === s.key) {
        cls = "active";
        reached = true;
      } else if (!reached && activeKey) {
        const ai = STAGE_ORDER.findIndex((x) => x.key === activeKey);
        const si = STAGE_ORDER.findIndex((x) => x.key === s.key);
        if (ai >= 0 && si < ai) cls = "done";
      }
      if (
        activeKey === "awaiting_approval" &&
        s.key !== "awaiting_approval" &&
        STAGE_ORDER.findIndex((x) => x.key === s.key) <
          STAGE_ORDER.findIndex((x) => x.key === "awaiting_approval")
      ) {
        cls = "done";
      }
      return `<li class="${cls}">${escapeHtml(s.label)}</li>`;
    }).join("");
  }
}

function hideLiveStageIdle() {
  const el = $("live-stage");
  if (!el) return;
  if (!running) {
    // Hide pipeline chrome when idle — less “always in progress” noise
    el.hidden = true;
    el.className = "live-stage idle";
    if ($("live-stage-label")) $("live-stage-label").textContent = "Idle";
    if ($("live-stage-steps")) $("live-stage-steps").innerHTML = "";
  }
}

function stageFromEvent(ev) {
  const k = ev?.kind || "";
  const mode = normalizeMode(ev?.payload?.mode || chatMode || "auto");
  const ro = mode === "ask" || mode === "plan" || mode === "tickets";
  const map = {
    isolated: [
      ro ? "Preparing workspace" : "Isolate",
      "working",
      "isolating",
    ],
    isolation_reused: [
      ro ? "Reusing workspace" : "Isolate (resume)",
      "working",
      "isolating",
    ],
    edit_start: [
      mode === "ask"
        ? "Answering"
        : mode === "plan"
          ? "Planning"
          : mode === "tickets"
            ? "Updating board"
            : "Edit",
      "working",
      "editing",
    ],
    edit_done: [
      mode === "ask"
        ? "Answer ready"
        : mode === "plan"
          ? "Plan drafted"
          : "Edit complete",
      "working",
      "editing",
    ],
    testing: ["Test", "working", "testing"],
    review_start: [
      mode === "ask" ? "Second opinion" : "Review",
      "working",
      "reviewing",
    ],
    review_done: ["Review complete", "working", "reviewing"],
    handoff: ["Handoff", "working", "revising"],
    revising: ["Revise", "working", "revising"],
    awaiting_approval: ["Ready to apply", "wait", "awaiting_approval"],
    awaiting_permission: ["Permission", "wait", null],
    awaiting_more_cycles: ["Paused — continue?", "wait", null],
    apply_start: ["Apply", "working", "awaiting_approval"],
    apply_done: ["Applied", "done", "awaiting_approval"],
    completed: ["Done", "done", null],
    failed: ["Failed", "error", null],
    cancelled: ["Cancelled", "error", null],
    quarantined: ["Quarantined", "error", null],
    clarify: ["Clarify", "wait", null],
    plan_ready: ["Plan ready", "done", null],
    plan_review_start: ["Second agent · plan", "working", "reviewing"],
    plan_review_done: ["Plan review done", "working", "reviewing"],
    ticket_progress: ["Board", "working", "editing"],
    workflow_start: ["Workflow", "working", null],
    workflow_step: [
      ev?.payload?.missionLabel
        ? `Step · ${ev.payload.missionLabel}`
        : ev?.summary || "Workflow step",
      "working",
      null,
    ],
    mission_stage: [
      ev?.summary || `Stage · ${ev?.payload?.missionStage || ""}`,
      "working",
      null,
    ],
    synthesis: ["Summary", "done", null],
    evidence: ["Evidence", "done", null],
    gates: [
      String(ev?.summary || "").toLowerCase().includes("fail")
        ? "Gates failed"
        : "Gates",
      String(ev?.summary || "").toLowerCase().includes("fail")
        ? "error"
        : "working",
      null,
    ],
  };
  if (map[k]) return map[k];
  // Prefer short verb from payload over raw "Grok editing" noise
  if (ev?.payload?.verb && ev?.payload?.agentName) {
    return [`${ev.payload.agentName} · ${ev.payload.verb}`, "working", "editing"];
  }
  if (ev?.summary) return [ev.summary, "working", null];
  return null;
}

/* —— Notification tones (#13) —— */
function playNotifyTone(kind) {
  if (appSettings?.pipeline?.notificationSounds === false) return;
  if ($("set-notification-sounds") && !$("set-notification-sounds").checked)
    return;
  const key = `${kind}:${Date.now() >> 9}`;
  if (key === lastSoundKey) return;
  lastSoundKey = key;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g);
    g.connect(ctx.destination);
    const now = ctx.currentTime;
    // Distinct soft cues
    if (kind === "ready") {
      o.frequency.setValueAtTime(523.25, now);
      o.frequency.setValueAtTime(659.25, now + 0.08);
    } else if (kind === "attention") {
      o.frequency.setValueAtTime(440, now);
      o.frequency.setValueAtTime(440, now + 0.12);
    } else if (kind === "fail") {
      o.frequency.setValueAtTime(220, now);
      o.frequency.linearRampToValueAtTime(160, now + 0.2);
    } else {
      o.frequency.setValueAtTime(494, now);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.06, now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
    o.start(now);
    o.stop(now + 0.3);
    o.onended = () => ctx.close().catch(() => {});
  } catch {
    /* ignore audio errors */
  }
}

function notifyForRun(run) {
  if (!run) return;
  if (run.state === "awaiting_approval" || run.outcome === "changes_ready") {
    playNotifyTone("ready");
    setLiveStage("Ready to apply — isolated, not on project yet", "wait", "awaiting_approval");
  } else if (
    run.state === "awaiting_permission" ||
    run.state === "awaiting_more_cycles"
  ) {
    playNotifyTone("attention");
    setLiveStage(statusForRun(run), "wait", null);
  } else if (
    run.state === "failed" ||
    run.state === "quarantined" ||
    run.outcome === "failed"
  ) {
    playNotifyTone("fail");
    setLiveStage(statusForRun(run), "error", null);
  } else if (
    run.outcome === "applied" ||
    run.outcome === "answered" ||
    run.outcome === "no_changes" ||
    run.state === "completed"
  ) {
    playNotifyTone("done");
    hideLiveStageIdle();
  }
}

/* —— Git branch chip (#14) —— */
async function refreshGitStatus() {
  const folder = activeFolder || $("chat-folder")?.value?.trim();
  const menu = $("branch-menu");
  if (!folder) {
    if (menu) menu.hidden = true;
    updateStatusBar();
    loadFileTree();
    return;
  }
  try {
    const res = await api(
      `/api/git/status?folder=${encodeURIComponent(folder)}`,
    );
    const st = await res.json();
    gitStatusCache = st;
    if (!st.isRepo) {
      if (menu) menu.hidden = true;
      updateStatusBar();
      loadFileTree();
      return;
    }
    if (menu) menu.hidden = false;
    if ($("branch-name")) $("branch-name").textContent = st.branch || "HEAD";
    if ($("branch-dirty")) $("branch-dirty").hidden = !st.dirty;
    if ($("branch-status-line")) {
      const bits = [
        st.dirty ? "dirty" : "clean",
        st.upstream
          ? `↑${st.ahead || 0} ↓${st.behind || 0} ${st.upstream}`
          : "no upstream",
      ];
      $("branch-status-line").textContent = bits.join(" · ");
    }
    const br = await api(
      `/api/git/branches?folder=${encodeURIComponent(folder)}`,
    );
    const data = await br.json();
    const sel = $("branch-select");
    if (sel) {
      sel.innerHTML = (data.branches || [])
        .filter((b) => !b.remote)
        .map(
          (b) =>
            `<option value="${escapeHtml(b.name)}"${b.current ? " selected" : ""}>${escapeHtml(b.name)}</option>`,
        )
        .join("");
    }
    if ($("branch-sync-from") && !$("branch-sync-from").value) {
      $("branch-sync-from").value = "main";
    }
    updateStatusBar();
    loadFileTree();
  } catch {
    if (menu) menu.hidden = true;
    updateStatusBar();
  }
}

async function gitAction(path, body) {
  const status = $("branch-action-status");
  if (status) status.textContent = "Working…";
  try {
    const res = await api(path, { method: "POST", body: JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      throw new Error(data.message || data.error || res.statusText);
    }
    if (status) status.textContent = data.message || "OK";
    await refreshGitStatus();
  } catch (e) {
    if (status) status.textContent = String(e.message || e);
  }
}

document.querySelectorAll("[data-tickets-view]").forEach((btn) => {
  btn.addEventListener("click", () =>
    setTicketsView(btn.getAttribute("data-tickets-view")),
  );
});

$("btn-branch-checkout")?.addEventListener("click", () => {
  const folder = activeFolder || $("chat-folder")?.value?.trim();
  const name = $("branch-select")?.value;
  if (!folder || !name) return;
  gitAction("/api/git/checkout", { folder, name });
});
$("btn-branch-create")?.addEventListener("click", () => {
  const folder = activeFolder || $("chat-folder")?.value?.trim();
  const name = $("branch-new-name")?.value?.trim();
  if (!folder || !name) return;
  gitAction("/api/git/create-branch", { folder, name, checkout: true });
});
$("btn-branch-merge")?.addEventListener("click", () => {
  const folder = activeFolder || $("chat-folder")?.value?.trim();
  const fromBranch = $("branch-sync-from")?.value?.trim() || "main";
  if (!folder) return;
  gitAction("/api/git/sync", { folder, fromBranch, strategy: "merge" });
});
$("btn-branch-rebase")?.addEventListener("click", () => {
  const folder = activeFolder || $("chat-folder")?.value?.trim();
  const fromBranch = $("branch-sync-from")?.value?.trim() || "main";
  if (!folder) return;
  gitAction("/api/git/sync", { folder, fromBranch, strategy: "rebase" });
});

/* —— Super-style shell: theme, tabs, right rail —— */
function applyTheme(theme) {
  const t = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", t);
  try {
    localStorage.setItem(THEME_LS_KEY, t);
  } catch {
    /* */
  }
  const btn = $("btn-theme-toggle");
  if (btn) btn.title = t === "dark" ? "Switch to light" : "Switch to dark";
}

function initTheme() {
  let t = "dark";
  try {
    t = localStorage.getItem(THEME_LS_KEY) || "dark";
  } catch {
    /* */
  }
  if (
    t !== "light" &&
    t !== "dark" &&
    window.matchMedia?.("(prefers-color-scheme: light)").matches
  ) {
    t = "light";
  }
  applyTheme(t === "light" ? "light" : "dark");
}

function syncSessionTabs(mode) {
  // Legacy name: updates composer mode select (no permanent tab bar)
  const m = normalizeMode(mode || chatMode || "auto");
  if ($("chat-mode") && [...$("chat-mode").options].some((o) => o.value === m)) {
    $("chat-mode").value = m;
  }
  chatMode = m;
  updateComposerChrome(m);
}

function setRightTab(name) {
  rightTab = name === "checks" ? "checks" : "changes";
  document.querySelectorAll(".right-tab").forEach((t) => {
    t.classList.toggle("active", t.getAttribute("data-right-tab") === rightTab);
  });
  if ($("right-pane-changes")) $("right-pane-changes").hidden = rightTab !== "changes";
  if ($("right-pane-checks")) $("right-pane-checks").hidden = rightTab !== "checks";
}

function toggleRightRail(force) {
  const rail = $("right-rail");
  if (!rail) return;
  rightCollapsed = typeof force === "boolean" ? force : !rightCollapsed;
  rail.classList.toggle("collapsed", rightCollapsed);
  document.body.classList.toggle("right-collapsed", rightCollapsed);
  const btn = $("btn-right-toggle");
  if (btn) btn.classList.toggle("active", !rightCollapsed);
}

function updateStatusBar() {
  const pathEl = $("status-bar-path");
  if (pathEl) {
    pathEl.textContent = activeFolder
      ? activeFolder.replace(/[\\/]+$/, "").split(/[\\/]/).slice(-2).join("/")
      : "";
  }
  // Branch chip lives in status bar details#branch-menu
  if ($("branch-name") && gitStatusCache?.branch) {
    $("branch-name").textContent = gitStatusCache.branch;
  }
}

async function loadFileTree() {
  const tree = $("file-tree");
  if (!tree) return;
  const folder = activeFolder || $("chat-folder")?.value?.trim();
  if (!folder) {
    tree.innerHTML = `<p class="empty-hint">Set a project folder in the left sidebar. Use <strong>Changes</strong> after Execute to review patches.</p>`;
    return;
  }
  const name = folder.split(/[\\/]/).filter(Boolean).pop() || folder;
  tree.innerHTML = `
    <div class="file-tree-root">
      <div class="file-tree-item folder"><strong>${escapeHtml(name)}</strong></div>
      <p class="empty-hint">Patches appear under <strong>Changes</strong> after Execute. Open the full diff to review before Apply.</p>
    </div>`;
}

function refreshRightPanelFromRuns(runs) {
  const list = $("changes-list");
  const countEl = $("right-changes-count");
  const openDiff = $("btn-open-diff-right");
  const checks = $("checks-list");
  if (!list) return;
  const ready = (runs || []).find(
    (r) =>
      r.state === "awaiting_approval" ||
      r.outcome === "changes_ready" ||
      r.patchBundlePath,
  );
  if (ready?.id) {
    lastDiffRunId = ready.id;
    if (ready.state === "awaiting_approval") lastAwaitingRunId = ready.id;
    // Surface inspector when there is something to apply
    if (ready.state === "awaiting_approval" || ready.outcome === "changes_ready") {
      toggleRightRail(false);
      setRightTab("changes");
    }
  }
  const n = ready?.checkpoint?.changeCount || 0;
  if (countEl) countEl.textContent = String(n || (ready ? "·" : "0"));
  if (ready) {
    list.innerHTML = `<div class="change-card">
      <strong>Patch ready</strong>
      <p class="muted">${escapeHtml(ready.outcome || ready.state)} · ${n || "?"} file(s)</p>
      <button type="button" class="secondary compact" id="btn-changes-open">Open full diff</button>
    </div>`;
    list.querySelector("#btn-changes-open")?.addEventListener("click", () => {
      if (lastDiffRunId) openDiffForRun(lastDiffRunId);
    });
    if (openDiff) openDiff.disabled = false;
  } else {
    list.innerHTML = `<p class="muted empty-hint">No patch yet — run Change or a workflow</p>`;
    if (openDiff) openDiff.disabled = true;
  }
  if (checks) {
    const latest = (runs || [])[0];
    if (!latest) {
      checks.innerHTML = `<li class="muted">Gates and stage status appear during a run</li>`;
    } else {
      const cp = latest.checkpoint || {};
      const mission = cp.missionStage || "";
      const gatesOk = cp.gatesOk;
      const synth = cp.synthesisTitle || "";
      checks.innerHTML = `
        <li><span class="check-dot"></span> State: ${escapeHtml(latest.state)}</li>
        <li><span class="check-dot"></span> Outcome: ${escapeHtml(latest.outcome || "—")}</li>
        <li><span class="check-dot"></span> Mission: ${escapeHtml(mission || "—")}</li>
        <li><span class="check-dot"></span> Round: ${escapeHtml(String(latest.currentRound || 0))}/${escapeHtml(String(latest.maxRounds || "—"))}</li>
        <li><span class="check-dot ${gatesOk === true ? "ok" : gatesOk === false ? "fail" : ""}"></span> Gates: ${
          gatesOk === true ? "passed" : gatesOk === false ? "failed" : "—"
        }</li>
        ${synth ? `<li><span class="check-dot"></span> Synthesis: ${escapeHtml(synth)}</li>` : ""}
        ${
          cp.evidencePath || latest.id
            ? `<li><button type="button" class="linkish" id="btn-open-evidence">Open evidence report</button></li>`
            : ""
        }
        ${latest.error ? `<li class="check-fail">${escapeHtml(latest.error)}</li>` : ""}
      `;
      checks.querySelector("#btn-open-evidence")?.addEventListener("click", () => {
        openEvidenceReport(latest.id);
      });
    }
  }
}

async function openEvidenceReport(runId) {
  if (!runId) return;
  try {
    const res = await api(`/api/runs/${runId}/report`);
    const data = await res.json();
    const report = data.report || data;
    if (!report || (typeof report === "object" && !Object.keys(report).length)) {
      throw new Error("Empty evidence report");
    }
    const pre = document.createElement("pre");
    pre.className = "evidence-modal-body";
    pre.textContent = JSON.stringify(report, null, 2);
    const wrap = document.createElement("div");
    wrap.className = "modal";
    wrap.innerHTML = `<div class="modal-card evidence-card">
      <h3>Evidence report</h3>
      <p class="muted">Auditable gates, tree ids, artifacts — not model claims alone.</p>
      <div class="evidence-scroll"></div>
      <button type="button" class="secondary" id="evidence-close">Close</button>
    </div>`;
    wrap.querySelector(".evidence-scroll")?.appendChild(pre);
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.querySelector("#evidence-close")?.addEventListener("click", close);
    wrap.addEventListener("click", (e) => {
      if (e.target === wrap) close();
    });
  } catch (e) {
    $("status").textContent = e.message || String(e);
  }
}

$("btn-theme-toggle")?.addEventListener("click", () => {
  const cur = document.documentElement.getAttribute("data-theme") || "dark";
  applyTheme(cur === "dark" ? "light" : "dark");
});

document.querySelectorAll(".right-tab").forEach((tab) => {
  tab.addEventListener("click", () =>
    setRightTab(tab.getAttribute("data-right-tab")),
  );
});

$("btn-right-toggle")?.addEventListener("click", () => toggleRightRail());
$("btn-open-diff-right")?.addEventListener("click", () => {
  if (lastDiffRunId) openDiffForRun(lastDiffRunId);
});

$("chat-recipe")?.addEventListener("change", () => {
  const id = $("chat-recipe").value;
  syncModeFromRecipe(id);
  updateComposerChrome(chatMode);
});

$("chat-mode")?.addEventListener("change", () => {
  chatMode = normalizeMode($("chat-mode").value);
  chatRecipeId = recipeIdFromMode(chatMode, $("chat-workflow")?.value);
  if ($("chat-recipe")) $("chat-recipe").value = chatRecipeId;
  if (chatMode === "workflow" && !$("chat-workflow")?.value) {
    const first = $("chat-workflow")?.options?.[1]?.value;
    if (first) $("chat-workflow").value = first;
  }
  syncSessionTabs(chatMode);
  renderAgentContext(agentContext);
  // Persist mode on conversation when possible
  if (currentConversationId) {
    api(`/api/conversations/${currentConversationId}`, {
      method: "PATCH",
      body: JSON.stringify({ mode: chatMode }),
    }).catch(() => {});
  }
});
$("chat-workflow")?.addEventListener("change", () => {
  if ($("chat-workflow").value) {
    chatMode = "workflow";
    updateComposerChrome("workflow");
    if ($("chat-mode")) {
      const opt = $("mode-opt-workflow");
      if (opt) opt.hidden = false;
      $("chat-mode").value = "workflow";
    }
  }
  syncSessionTabs($("chat-workflow").value ? "workflow" : chatMode);
  updateComposerCastStrip();
});

$("btn-persona-add")?.addEventListener("click", () => {
  if (!appSettings) return;
  if (!appSettings.personas) appSettings.personas = [];
  const agents = appSettings.agents.filter((a) => a.enabled);
  appSettings.personas.push({
    id: newLocalId("persona"),
    name: "New persona",
    agentId: agents[0]?.id || "grok",
    systemPrompt: "You are a helpful specialist. Follow the step job carefully.",
    access: "read-write",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  markDirty();
  renderPersonasList();
  renderWorkflowsList();
});

$("btn-workflow-add")?.addEventListener("click", () => {
  if (!appSettings) return;
  if (!(appSettings.personas || []).length) {
    $("settings-status").textContent = "Add a persona first";
    return;
  }
  if (!appSettings.workflows) appSettings.workflows = [];
  // Prefer careful-change template over empty blank
  const careful = RECIPE_TEMPLATES_UI.find((t) => t.id === "careful_change");
  appSettings.workflows.push(
    careful
      ? instantiateTemplateLocal(careful)
      : {
          id: newLocalId("wf"),
          name: "Team recipe",
          description: "",
          steps: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
  );
  markDirty();
  renderWorkflowsList();
  fillWorkflowSelect();
  updateComposerCastStrip();
});

// Boot
initTheme();
showView("chat");
showSettingsSection("general");
setEmptyTimeline($("timeline"));
renderRunSummary([], []);
hideLiveStageIdle();
// Inspector starts collapsed (body class + rail)
document.body.classList.add("right-collapsed");
toggleRightRail(true);
updateComposerChrome(chatMode || "auto");
renderTicketBoard(null);
setRightTab("changes");
syncSessionTabs(chatMode || "auto");
updateStatusBar();
updateSafetyState(chatMode || "auto", null, false);

// Restore last project path immediately (before settings API).
setActiveFolder(readStoredFolder(), { persistLocal: false });

$("btn-use-folder")?.addEventListener("click", () => {
  rememberFolder($("chat-folder")?.value || "");
  refreshGitStatus();
  // Collapse project panel so chat list is fully visible again
  const sw = $("project-switcher");
  if (sw) sw.open = false;
});
$("chat-folder")?.addEventListener("change", () => {
  const f = ($("chat-folder")?.value || "").trim();
  if (f) setActiveFolder(f, { persistLocal: true, syncInputs: false });
  refreshGitStatus();
});
$("chat-proposer")?.addEventListener("change", () => {
  proposerSelection = parseSeatValue($("chat-proposer").value);
  updateModelPillDisplay();
});
$("chat-reviewer")?.addEventListener("change", () => {
  reviewerSelection = parseSeatValue($("chat-reviewer").value);
  updateModelPillDisplay();
  if ($("btn-review-response") && lastReviewableRunId) {
    const label = $("chat-reviewer").selectedOptions?.[0]?.textContent;
    $("btn-review-response").textContent = label
      ? `Review with ${label}`
      : "Run review";
  }
});

// Auto-close popovers when clicking outside
document.addEventListener("click", (e) => {
  const modelPicker = $("model-picker-details");
  if (modelPicker && modelPicker.open && !modelPicker.contains(e.target)) {
    modelPicker.open = false;
  }
  const composerMore = $("composer-more");
  if (composerMore && composerMore.open && !composerMore.contains(e.target)) {
    composerMore.open = false;
  }
  const convMenu = document.querySelector(".conversation-menu");
  if (convMenu && convMenu.open && !convMenu.contains(e.target)) {
    convMenu.open = false;
  }
});

async function bootstrapWorkspaceFolder() {
  // Prefer settings / localStorage; else last conversation root so send works.
  let f =
    (appSettings?.pipeline?.defaultFolder || "").trim() ||
    readStoredFolder() ||
    activeFolder;
  if (!f) {
    try {
      const res = await api("/api/conversations");
      const list = await res.json();
      const root = list?.[0]?.roots?.[0]?.path;
      if (root) f = root;
    } catch {
      /* */
    }
  }
  if (f) {
    setActiveFolder(f, { persistLocal: true });
    // Persist so next open is seamless
    if (!appSettings?.pipeline?.defaultFolder) {
      rememberFolder(f).catch(() => {});
    }
  }
  if ($("conv-meta") && !$("conv-meta").textContent) {
    $("conv-meta").textContent = f
      ? `Project · ${f}`
      : "Set project path in the bar — saved for all new chats";
  }
}

ensureApiToken()
  .then(() => loadSettingsIntoForm())
  .then(() => bootstrapWorkspaceFolder())
  .then(() => api("/api/agent-context").then((r) => r.json()).then(renderAgentContext))
  .catch(console.error);
ensureApiToken().then(() => loadConversations()).catch(console.error);
