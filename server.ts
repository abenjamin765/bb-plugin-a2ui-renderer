// bb-plugin-a2ui-renderer — A2UI surface renderer for BB.
//
// Backend: stores A2UI surfaces, validates messages, provides agent tools
// and a CLI for sending A2UI messages. The frontend renders them inline
// in chat via message directives and in a nav panel for management.
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { applyDataModelUpdates } from "./data-model";
import { buildAskCard, detectWaitingOnUser, type FilePreview } from "./ask-card";
import { readFilePreview } from "./file-preview";
import { boardSurfaceId, buildTeamBoard, STOP_ACTION, TEAM_BOARD_PREFIX } from "./team-board";
import { MessageProcessor, STRICT_VALIDATION } from "@a2ui/web_core";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";
import { BADGE_TONES, bbValidationCatalog } from "./catalog";
import { buildDiagramMessages, checkDiagram } from "./diagram";

// ── Schemas ──────────────────────────────────────────────────────────────

const surfaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  messages: z.array(z.any()),
  createdAt: z.string(),
  updatedAt: z.string(),
  source: z.string().optional(), // "agent" | "cli" | "api"
  /** Thread that rendered the surface; actions are delivered there. */
  threadId: z.string().nullable().optional(),
  /** Last data model the user edited (form fields, toggles), if any. */
  dataModel: z.any().optional(),
});
export type Surface = z.infer<typeof surfaceSchema>;

// RPC contract — surfaces shared between server and app.tsx
export const rpcContract = defineRpcContract({
  list_surfaces: {
    input: z.null(),
    output: z.object({ surfaces: z.array(surfaceSchema.omit({ messages: true })) }),
  },
  get_surface: {
    input: z.object({ id: z.string() }),
    output: z.object({ surface: surfaceSchema.nullable() }),
  },
  delete_surface: {
    input: z.object({ id: z.string() }),
    output: z.object({ deleted: z.boolean() }),
  },
  /** Persist the user's data-model edits so they survive re-render/reload. */
  open_review: {
    input: z.object({ threadId: z.string(), turnId: z.string() }),
    output: z.object({ ok: z.boolean(), error: z.string().optional() }),
  },
  save_data_model: {
    input: z.object({ id: z.string(), updatedAt: z.string(), dataModel: z.any() }),
    output: z.object({ saved: z.boolean() }),
  },
  /** Deliver a user-triggered A2UI action to the thread that rendered the surface. */
  submit_action: {
    input: z.object({
      surfaceId: z.string(),
      name: z.string(),
      sourceComponentId: z.string().optional(),
      context: z.record(z.any()).optional(),
      dataModel: z.any().optional(),
      /** Thread of the chat message showing the surface; used when the surface has none stored. */
      threadId: z.string().optional(),
    }),
    output: z.object({ delivered: z.boolean(), threadId: z.string().nullable(), error: z.string().optional() }),
  },
});

// ── Validation ───────────────────────────────────────────────────────────

const VALIDATION_CONFIG = { ...STRICT_VALIDATION, allowOrphanComponents: true };
const COMPONENT_NAMES = Array.from(bbValidationCatalog.components.keys()).join(", ");

/**
 * v1.0 renderers only resolve `{"@path"}` / `{"@call"}`; the schema also
 * accepts the v0.9 spelling `{"path"}` / `{"call"}`, which then renders as the
 * literal "[object Object]". Rewrite the v0.9 spelling so either works. List
 * templates (`{"path", "componentId"}`) keep `path`.
 */
function normalizeBindings(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeBindings);
  if (!value || typeof value !== "object") return value;
  const obj = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  const isTemplate = Object.hasOwn(obj, "componentId");
  // A literal action context can also contain a file `path`. Only a bare
  // {path: "..."} is the old binding spelling; context fields stay literal.
  const isPathBinding = !isTemplate && Object.keys(obj).length === 1 && typeof obj.path === "string";
  const isCallBinding = !isTemplate && typeof obj.call === "string" &&
    Object.keys(obj).every((key) => key === "call" || key === "args");
  for (const [k, v] of Object.entries(obj)) {
    if (isPathBinding && k === "path") out["@path"] = v;
    else if (isCallBinding && k === "call") out["@call"] = v;
    else out[k] = normalizeBindings(v);
  }
  return out;
}

/**
 * Validate A2UI messages with the reference MessageProcessor (strict: known
 * components, valid props, root present, no dangling child references).
 * Returns the surface id, or an agent-readable error.
 *
 * Without a createSurface message the payload is a partial update (e.g. only
 * updateDataModel) to an existing surface: `stored` supplies that surface's
 * messages, the update is validated on top and appended to them.
 */
export function validateMessages(
  raw: unknown,
  stored?: (surfaceId: string) => any[] | null,
): { surfaceId: string; messages: any[]; partial: boolean; updates: any[] } | { error: string } {
  let messages: unknown = raw;
  if (typeof messages === "string") {
    try {
      messages = JSON.parse(messages);
    } catch {
      return { error: "`messages` is a string that is not valid JSON. Pass a JSON array of A2UI message objects." };
    }
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    return { error: "`messages` must be a non-empty array of A2UI message objects." };
  }
  const list = (messages as any[]).map((m) =>
    String(m?.version ?? "").startsWith("1.") && Array.isArray(m?.updateComponents?.components)
      ? { ...m, updateComponents: { ...m.updateComponents, components: normalizeBindings(m.updateComponents.components) } }
      : m,
  ) as any[];
  let surfaceId = list.map((m) => m?.createSurface?.surfaceId).find((id) => typeof id === "string" && id);
  if (surfaceId && !SURFACE_ID_RE.test(surfaceId)) {
    return { error: `surfaceId "${String(surfaceId).slice(0, 80)}" is invalid: use 1–64 letters, digits, ".", "_" or "-".` };
  }
  let prior: any[] = [];
  if (!surfaceId) {
    const target = list
      .map((m) => m?.updateDataModel?.surfaceId ?? m?.updateComponents?.surfaceId)
      .find((id) => typeof id === "string" && id);
    const existing = target && stored ? stored(target) : null;
    if (!target || !existing) {
      return {
        error:
          (target ? `No surface "${target}" exists yet, and no` : "No") +
          ' createSurface message found. The first message must be {"version":"1.0","createSurface":{"surfaceId":"my-id","catalogId":"' +
          basicCatalog.id + '"}}. Only an existing surface takes a partial update (e.g. just updateDataModel).',
      };
    }
    surfaceId = target;
    prior = existing;
  }
  let errors: Array<{ error?: { code?: string; path?: string; message?: string } }>;
  try {
    const processor = new MessageProcessor([bbValidationCatalog], undefined, { validationConfig: VALIDATION_CONFIG });
    errors = processor.processMessagesWithErrors([...prior, ...list]) as any;
    processor.dispose();
  } catch (cause) {
    errors = [{ error: { code: "EXCEPTION", message: cause instanceof Error ? cause.message : String(cause) } }];
  }
  if (errors.length > 0) {
    const lines = errors.slice(0, 10).map((e) => {
      const err = e.error ?? {};
      return `- ${err.code ?? "ERROR"}${err.path ? ` at ${err.path}` : ""}: ${err.message ?? JSON.stringify(e)}`;
    });
    if (errors.some((e) => /component 'Badge'/.test(e.error?.message ?? ""))) {
      lines.push(`Badge takes {"text": <string|@path>, "tone": ${BADGE_TONES.map((t) => `"${t}"`).join("|")} (optional, or an @path)}.`);
    }
    return {
      error: [
        `A2UI validation failed for surface "${surfaceId}" (nothing was stored):`,
        ...lines,
        "",
        `Every message needs "version":"1.0". Use catalogId "${basicCatalog.id}".`,
        `Available components: ${COMPONENT_NAMES}.`,
        "Fix the payload and call a2ui_render again.",
      ].join("\n"),
    };
  }
  const merged = compactMessages([...prior, ...list]);
  if (JSON.stringify(merged).length > MAX_MESSAGES_JSON) {
    return { error: `Surface "${surfaceId}" is over ${MAX_MESSAGES_JSON / 1024} KB. Keep surfaces compact; put long content in a file and link to it.` };
  }
  return { surfaceId, messages: merged, partial: prior.length > 0, updates: list };
}

const SURFACE_ID_RE = /^[\w.-]{1,64}$/;
const MAX_MESSAGES_JSON = 512 * 1024;


/** Drop data-model updates that a later whole-model (`path: "/"`) update overwrites. */
function compactMessages(messages: any[]): any[] {
  const isRootSet = (m: any) =>
    m?.updateDataModel && (m.updateDataModel.path === undefined || m.updateDataModel.path === "/") &&
    m.updateDataModel.value !== undefined;
  const lastBySurface = new Map<string, number>();
  messages.forEach((m, i) => { if (isRootSet(m)) lastBySurface.set(m.updateDataModel.surfaceId, i); });
  return messages.filter((m, i) => !(m?.updateDataModel && i < (lastBySurface.get(m.updateDataModel.surfaceId) ?? -1)));
}

/** Keep JSON sent into a thread bounded. */
function boundedJson(value: unknown, maxChars = 6000): string {
  const json = JSON.stringify(value ?? null);
  return json.length <= maxChars ? json : `${json.slice(0, maxChars)}…(truncated)`;
}

export type ActionMessageInput = {
  surfaceId: string;
  surfaceName: string;
  name: string;
  sourceComponentId?: string;
  context?: Record<string, unknown>;
  dataModel?: unknown;
};

/** The compact, agent-readable record of one user action. */
export function formatActionPayload(a: ActionMessageInput): string {
  return boundedJson({
    type: "a2ui_action",
    surfaceId: a.surfaceId,
    surfaceName: a.surfaceName,
    action: a.name,
    sourceComponentId: a.sourceComponentId ?? null,
    context: a.context ?? {},
    dataModel: a.dataModel ?? null,
  });
}

// Agent tool input — plain JSON Schema (Zod 4 not supported for agent tools)
const agentToolInputSchema = {
  type: "object" as const,
  properties: {
    name: {
      type: "string" as const,
      description: "Friendly name for the surface (e.g. 'Weather Dashboard')",
    },
    messages: {
      type: "array" as const,
      description:
        "A2UI messages array. Must include createSurface, updateComponents, and updateDataModel messages, " +
        "or only updateDataModel (same surfaceId) to update an existing surface's data. " +
        "Use version '1.0' for the latest protocol.",
      items: { type: "object" as const },
    },
    awaitAction: {
      type: "boolean" as const,
      description:
        "When true, show the surface in place of the composer and block until the user triggers an action " +
        "(e.g. presses a Button) or dismisses it; the action payload is returned as this tool's result. " +
        "Default false: the surface renders inline and later actions arrive as new messages.",
    },
  },
  required: ["messages"],
};

// pendingInteraction renderer id for awaitAction mode (must match app.tsx)
const AWAIT_RENDERER_ID = "a2ui-await";

// Realtime channel name
const SURFACE_UPDATED = "a2ui-surface-updated";

// Directive format that the frontend messageDirective recognizes.
// Must match the registration id in app.tsx: "a2ui-inline" → ::a2ui-inline{...}
function makeDirective(surfaceId: string): string {
  return `::a2ui-inline{surface="${surfaceId}"}`;
}

export default async function plugin(bb: BbPluginApi) {
  bb.log.info("loaded");

  // ── Storage ──────────────────────────────────────────────────────────
  const db = bb.storage.database();
  bb.storage.migrate(db, [
    `CREATE TABLE IF NOT EXISTS surfaces (
       id TEXT PRIMARY KEY,
       name TEXT NOT NULL DEFAULT '',
       messages TEXT NOT NULL DEFAULT '[]',
       created_at TEXT NOT NULL,
       updated_at TEXT NOT NULL,
       source TEXT
     )`,
    `ALTER TABLE surfaces ADD COLUMN thread_id TEXT`,
    `ALTER TABLE surfaces ADD COLUMN data_model TEXT`,
  ]);

  function parseJson(text: string | null | undefined, fallback: unknown): any {
    if (!text) return fallback;
    try {
      return JSON.parse(text);
    } catch {
      return fallback;
    }
  }

  function rowToSurface(row: any): Surface {
    const dataModel = parseJson(row.data_model, undefined);
    return {
      id: row.id,
      name: row.name || `Surface ${row.id.slice(0, 6)}`,
      messages: parseJson(row.messages, []),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      source: row.source || undefined,
      threadId: row.thread_id ?? null,
      // Omit when absent: RPC results must be JSON (no `undefined`).
      ...(dataModel === undefined ? {} : { dataModel }),
    };
  }

  /** Stored messages of a surface, for partial updates (sync: validation is sync). */
  function storedMessages(id: string): any[] | null {
    const row = db.prepare("SELECT messages FROM surfaces WHERE id = ?").get(id) as { messages?: string } | undefined;
    const messages = row ? parseJson(row.messages, null) : null;
    return Array.isArray(messages) && messages.length > 0 ? messages : null;
  }

  function surfaceName(given: unknown, surfaceId: string): string {
    if (typeof given === "string" && given) return given;
    const row = db.prepare("SELECT name FROM surfaces WHERE id = ?").get(surfaceId) as { name?: string } | undefined;
    return row?.name || `Surface ${surfaceId}`;
  }

  async function readAllSurfaces(): Promise<Surface[]> {
    const rows = db.prepare("SELECT * FROM surfaces ORDER BY updated_at DESC").all();
    return rows.map(rowToSurface);
  }

  async function readSurface(id: string): Promise<Surface | null> {
    const row = db.prepare("SELECT * FROM surfaces WHERE id = ?").get(id);
    return row ? rowToSurface(row) : null;
  }

  /**
   * Store new messages for a surface. A new render from the agent replaces
   * any user edits (the agent's data model wins); the originating thread is
   * kept when the new render doesn't name one.
   */
  async function upsertSurface(
    surface: Pick<Surface, "id" | "name" | "messages" | "source"> & {
      threadId?: string | null;
      /** Messages of a partial update; user edits survive with these applied on top. */
      partialUpdates?: any[];
    },
  ): Promise<Surface> {
    const now = new Date().toISOString();
    const existing = db.prepare("SELECT thread_id, data_model FROM surfaces WHERE id = ?").get(surface.id) as any;
    // Surface ids are global; never let another thread take over a surface (and its clicks).
    if (existing?.thread_id && surface.threadId && existing.thread_id !== surface.threadId) {
      throw new Error(
        `Surface id "${surface.id}" is already used by another thread. Pick a more specific surfaceId (e.g. "${surface.id}-${surface.threadId.slice(-6)}").`,
      );
    }
    const saved = parseJson(existing?.data_model, undefined);
    const dataModel =
      surface.partialUpdates && saved !== undefined
        ? JSON.stringify(
            applyDataModelUpdates(
              saved,
              surface.partialUpdates.map((m) => m?.updateDataModel).filter((u) => u && u.surfaceId === surface.id),
            ),
          )
        : null;
    db.prepare(
      `INSERT INTO surfaces (id, name, messages, created_at, updated_at, source, thread_id, data_model)
       VALUES (@id, @name, @messages, @now, @now, @source, @threadId, @dataModel)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         messages = excluded.messages,
         updated_at = excluded.updated_at,
         source = excluded.source,
         thread_id = COALESCE(excluded.thread_id, surfaces.thread_id),
         data_model = excluded.data_model`,
    ).run({
      id: surface.id,
      name: surface.name,
      messages: JSON.stringify(surface.messages),
      now,
      source: surface.source || null,
      threadId: surface.threadId || null,
      dataModel,
    });
    bb.realtime.publish(SURFACE_UPDATED, { id: surface.id });
    return (await readSurface(surface.id))!;
  }

  /** A payload of only deleteSurface messages deletes those surfaces (owner thread only). Null if not such a payload. */
  async function handleDeletes(raw: unknown, threadId: string | null): Promise<string | null> {
    const list = Array.isArray(raw) ? raw : null;
    if (!list?.length || !list.every((m: any) => m?.deleteSurface)) return null;
    const out: string[] = [];
    for (const m of list as any[]) {
      const id = String(m.deleteSurface.surfaceId ?? "");
      const owner = (db.prepare("SELECT thread_id FROM surfaces WHERE id = ?").get(id) as any)?.thread_id;
      if (owner && threadId && owner !== threadId) out.push(`"${id}" belongs to another thread; not deleted.`);
      else out.push((await deleteSurface(id)) ? `Deleted "${id}".` : `No surface "${id}".`);
    }
    return out.join("\n");
  }

  async function deleteSurface(id: string): Promise<boolean> {
    const result = db.prepare("DELETE FROM surfaces WHERE id = ?").run(id);
    if (result.changes > 0) {
      bb.realtime.publish(SURFACE_UPDATED, { id, deleted: true });
      return true;
    }
    return false;
  }

  /** Save user edits, unless the agent re-rendered the surface since the client loaded it. */
  function saveDataModel(id: string, updatedAt: string, dataModel: unknown): boolean {
    const json = JSON.stringify(dataModel ?? null);
    if (json.length > 256_000) return false;
    const result = db
      .prepare("UPDATE surfaces SET data_model = ? WHERE id = ? AND updated_at = ?")
      .run(json, id, updatedAt);
    return result.changes > 0;
  }

  // ── Team board: a live card of a coordinator's child threads ─────────
  async function renderTeamBoard(coordinatorId: string, title?: string): Promise<Surface> {
    const id = boardSurfaceId(coordinatorId);
    const name = title ?? (await readSurface(id))?.name ?? "Team board";
    const children = (await bb.sdk.threads.list({ parentThreadId: coordinatorId, archived: false, limit: 50 })).map((t) => ({
      id: t.id,
      title: t.title,
      titleFallback: t.titleFallback,
      status: t.status,
      updatedAt: t.updatedAt,
      needsInput: t.hasPendingInteraction,
    }));
    return upsertSurface({
      id,
      name,
      messages: buildTeamBoard(coordinatorId, children, { title: name }),
      source: "agent",
      threadId: coordinatorId,
    });
  }

  // Refresh a board when one of its coordinator's children changes (debounced per board).
  const boardTimers = new Map<string, ReturnType<typeof setTimeout>>();
  function scheduleBoardRefresh(parentId: string | null | undefined) {
    if (!parentId || !db.prepare("SELECT 1 FROM surfaces WHERE id = ?").get(boardSurfaceId(parentId))) return;
    clearTimeout(boardTimers.get(parentId));
    boardTimers.set(
      parentId,
      setTimeout(() => {
        boardTimers.delete(parentId);
        renderTeamBoard(parentId).catch((e) => bb.log.warn(`team board refresh failed: ${e}`));
      }, 400),
    );
  }
  for (const event of ["thread.created", "thread.active", "thread.idle", "thread.failed", "thread.archived", "thread.deleted", "interaction.pending"] as const) {
    bb.events.on(event, ({ thread }: any) => scheduleBoardRefresh(thread?.parentThreadId));
  }
  bb.onDispose(() => boardTimers.forEach((t) => clearTimeout(t)));

  // ── Review cards: show what's being asked, the artifact, and answer buttons ──
  async function hostIdOf(threadId: string): Promise<string | null> {
    const [t] = await bb.sdk.threads.list({ threadIds: [threadId], limit: 1 });
    return (t as any)?.environmentHostId ?? null;
  }

  /** The agent's final message and the files it changed in one turn. */
  async function readTurn(threadId: string, turnId: string) {
    const rows = await bb.sdk.threads.events.list({ threadId, types: ["item/completed"], order: "desc", limit: "100" }) // ponytail: API max 100; very old turns may not be found, page with beforeSeq if needed;
    let text = "";
    const files = new Map<string, string | undefined>();
    for (const row of rows as any[]) {
      if (row?.scope?.turnId !== turnId) continue;
      const item = row?.data?.item;
      if (item?.type === "agentMessage" && !text) text = String(item.text ?? "");
      if (item?.type === "fileChange")
        for (const c of item.changes ?? []) if (c?.path && c.kind !== "delete" && !files.has(c.path)) files.set(c.path, c.diff);
    }
    return { text, files: [...files].map(([path, diff]) => ({ path, diff })) };
  }

  /** Show a card in place of the composer; the user's answer is sent as their next message. */
  const composerAborts = new Map<string, AbortController>();
  bb.events.on("thread.active", ({ thread }: any) => composerAborts.get(thread?.id)?.abort()); // moved on without answering
  async function askInComposer(threadId: string, id: string, title: string, messages: any[]) {
    composerAborts.get(threadId)?.abort();
    db.prepare("DELETE FROM surfaces WHERE id = ?").run(id); // fresh card each time
    const surface = await upsertSurface({ id, name: title, messages, source: "agent", threadId });
    const abort = new AbortController();
    composerAborts.set(threadId, abort);
    try {
      const result = await bb.ui.requestInput(
        {
          threadId,
          rendererId: AWAIT_RENDERER_ID,
          title,
          payload: { surfaceId: surface.id, updatedAt: surface.updatedAt },
          describeSubmission: (v: any) => ({ title: String(v?.context?.choice ?? "Replied").slice(0, 40) }),
        },
        { signal: abort.signal },
      );
      if (result.outcome !== "submitted") return;
      const v = (result.value ?? {}) as any;
      const choice = typeof v.context?.choice === "string" ? v.context.choice : "";
      const reply = String(v.dataModel?.reply ?? v.context?.reply ?? "").trim();
      const text = [choice, reply].filter(Boolean).join(choice && reply ? ": " : "");
      if (text) await bb.sdk.threads.send({ threadId, mode: "auto", input: [{ type: "text", mentions: [], text }] });
    } catch (cause) {
      if (!(cause instanceof Error && cause.name === "AbortError")) bb.log.warn(`composer card failed: ${cause}`);
    } finally {
      if (composerAborts.get(threadId) === abort) composerAborts.delete(threadId);
    }
  }

  async function openReview(threadId: string, turnId: string) {
    const turn = await readTurn(threadId, turnId);
    if (!turn.text && !turn.files.length) throw new Error("Couldn't find that message's turn.");
    const hostId = await hostIdOf(threadId);
    const selected = turn.files.slice(0, 5);
    const imageBudget = Math.floor(350_000 / selected.length);
    const files: FilePreview[] = selected.map((f) => ({ ...readFilePreview(f.path, f.diff, imageBudget), hostId }));
    // Quote just the ask: the last paragraph with a question, else the last paragraph.
    const paras = turn.text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
    const ask = [...paras].reverse().find((p) => /\?/.test(p) && !p.startsWith("```")) ?? paras[paras.length - 1] ?? "";
    const quote = ask.length > 500 ? ask.slice(0, 500) + "…" : ask;
    const guess = detectWaitingOnUser(turn.text);
    const messages = buildAskCard(`review-${threadId}`, {
      title: "",
      body: quote ? `**The agent asks:** ${quote}` : undefined,
      files,
      options: guess?.options.length ? guess.options : ["Approve", "Request changes"],
      allowReply: true,
      replyPlaceholder: "Optional: what to change, or your answer…",
    });
    void askInComposer(threadId, `review-${threadId}`, "Review", messages);
  }

  // ── Auto reply card: when an agent's turn ends waiting on the user ───
  const settings = bb.settings.define({
    autoReplyCard: {
      type: "boolean",
      label: "Reply card when an agent is waiting on you",
      description: "When an agent ends its turn asking you to review, approve or answer, show quick-reply buttons and a text box in place of the message box.",
      default: false, // off until the card can show what's being asked and the artifact
    },
  });
  bb.events.on("thread.idle", async ({ thread, lastAssistantText }: any) => {
    try {
      if (!thread?.id || thread.parentThreadId) return; // child threads are read by their coordinator, not the user
      if (thread.hasPendingInteraction || composerAborts.has(thread.id)) return;
      if (!(await settings.get()).autoReplyCard) return;
      if (/::a2ui-inline\{/.test(lastAssistantText ?? "")) return; // the agent already gave a card
      const guess = detectWaitingOnUser(lastAssistantText);
      if (!guess) return;
      const messages = buildAskCard(`reply-${thread.id}`, {
        title: "",
        options: guess.options,
        allowReply: true,
        replyPlaceholder: guess.options.length ? "Optional: what to change, or anything else…" : "Your answer…",
      });
      await askInComposer(thread.id, `reply-${thread.id}`, "Reply to the agent", messages);
    } catch (cause) {
      bb.log.warn(`reply card failed: ${cause}`);
    }
  });

  /** Stop button on a team board: handled here, only for the board owner's own children. */
  async function handleBoardAction(surface: Surface, name: string, context?: Record<string, unknown>) {
    if (name !== STOP_ACTION || !surface.id.startsWith(TEAM_BOARD_PREFIX) || !surface.threadId) return null;
    const target = String(context?.threadId ?? "");
    const owned = await bb.sdk.threads.list({ parentThreadId: surface.threadId, threadIds: [target] });
    if (!owned.length) return { delivered: false, threadId: null, error: "That thread is not on this board." };
    await bb.sdk.threads.stop({ threadId: target });
    return { delivered: true, threadId: target };
  }

  async function deliverAction(input: {
    surfaceId: string;
    name: string;
    sourceComponentId?: string;
    context?: Record<string, unknown>;
    dataModel?: unknown;
    threadId?: string;
  }): Promise<{ delivered: boolean; threadId: string | null; error?: string }> {
    const surface = await readSurface(input.surfaceId);
    if (!surface) return { delivered: false, threadId: null, error: `Surface "${input.surfaceId}" not found.` };
    if (surface.threadId && input.threadId && surface.threadId !== input.threadId) {
      return { delivered: false, threadId: null, error: "This surface belongs to another thread; its actions can only be sent from there." };
    }
    const board = await handleBoardAction(surface, input.name, input.context);
    if (board) return board;
    const threadId = surface.threadId || input.threadId || null;
    if (!threadId) {
      return { delivered: false, threadId: null, error: "This surface has no originating thread to send the action to." };
    }
    if (input.dataModel !== undefined) saveDataModel(surface.id, surface.updatedAt, input.dataModel);
    const payload = formatActionPayload({
      surfaceId: surface.id,
      surfaceName: surface.name,
      name: input.name,
      sourceComponentId: input.sourceComponentId,
      context: input.context,
      dataModel: input.dataModel,
    });
    await bb.sdk.threads.send({
      threadId,
      mode: "auto",
      input: [
        { type: "text", mentions: [], text: `A2UI action \`${input.name}\` on “${surface.name}”` },
        {
          type: "text",
          mentions: [],
          visibility: "agent-only",
          text:
            `[a2ui_action] The user triggered an action on A2UI surface "${surface.id}". ` +
            `To update the surface, call a2ui_render again with the same surfaceId.\n${payload}`,
        },
      ],
    });
    return { delivered: true, threadId };
  }

  // ── RPC ──────────────────────────────────────────────────────────────
  bb.rpc.register(rpcContract, {
    list_surfaces: async () => {
      const surfaces = await readAllSurfaces();
      return { surfaces: surfaces.map(({ messages, dataModel, ...rest }) => rest) };
    },
    get_surface: async ({ id }) => ({ surface: await readSurface(id) }),
    delete_surface: async ({ id }) => ({ deleted: await deleteSurface(id) }),
    open_review: async ({ threadId, turnId }) => {
      try {
        await openReview(threadId, turnId);
        return { ok: true };
      } catch (cause) {
        return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
      }
    },
    save_data_model: async ({ id, updatedAt, dataModel }) => ({ saved: saveDataModel(id, updatedAt, dataModel) }),
    submit_action: async (input) => {
      try {
        return await deliverAction(input);
      } catch (cause) {
        const error = cause instanceof Error ? cause.message : String(cause);
        bb.log.warn(`submit_action failed: ${error}`);
        return { delivered: false, threadId: null, error };
      }
    },
  });

  // ── Agent Tool ───────────────────────────────────────────────────────

  const diagramParameters = {
    type: "object" as const,
    properties: {
      surfaceId: { type: "string" as const, description: "Unique id for this diagram; reuse it to replace the diagram in place" },
      title: { type: "string" as const },
      summary: { type: "string" as const, description: "One-sentence takeaway, optional" },
      kind: { type: "string" as const, enum: ["architecture", "workflow", "dataflow", "concept", "timeline"] },
      nodes: { type: "array" as const, items: { type: "object" as const, properties: {
        id: { type: "string" as const }, label: { type: "string" as const }, detail: { type: "string" as const },
        group: { type: "string" as const }, tone: { type: "string" as const, enum: ["neutral", "accent", "success", "warning", "danger"] },
      }, required: ["id", "label"] } },
      edges: { type: "array" as const, items: { type: "object" as const, properties: {
        from: { type: "string" as const }, to: { type: "string" as const }, label: { type: "string" as const },
      }, required: ["from", "to"] } },
    }, required: ["surfaceId", "title", "nodes", "edges"],
  };

  bb.agents.registerTool({
    name: "a2ui_diagram_check",
    description: "Validate a diagram's nodes and connections without posting it. Use before a large diagram.",
    parameters: diagramParameters,
    async execute(params: any) {
      const result = checkDiagram(params);
      return "error" in result ? { content: [{ type: "text" as const, text: result.error }], isError: true } :
        `Valid ${result.diagram.kind} diagram: ${result.diagram.nodes.length} nodes, ${result.diagram.edges.length} routes.`;
    },
  });

  bb.agents.registerTool({
    name: "a2ui_diagram",
    description: "Show a polished, explorable diagram inline in chat. Prefer this over long prose when explaining a system, workflow, data flow, timeline, plan, or related ideas. Pass 2–24 concise nodes and labeled connections; each node may have a short detail revealed on click. The tool lays out and styles the map. Include the returned directive on its own line in your reply, with a brief takeaway. Reuse surfaceId to update the map.",
    parameters: diagramParameters,
    async execute(params: any, ctx) {
      const result = checkDiagram(params);
      if ("error" in result) return { content: [{ type: "text" as const, text: result.error }], isError: true };
      const messages = buildDiagramMessages(result.diagram);
      const checked = validateMessages(messages, storedMessages);
      if ("error" in checked) return { content: [{ type: "text" as const, text: checked.error }], isError: true };
      try {
        await upsertSurface({ id: result.diagram.surfaceId, name: result.diagram.title, messages: checked.messages, source: "agent", threadId: ctx.threadId });
      } catch (cause) {
        return { content: [{ type: "text" as const, text: cause instanceof Error ? cause.message : String(cause) }], isError: true };
      }
      return `Diagram ready. Include this directive on its own line in your reply so it appears inline:\n\n${makeDirective(result.diagram.surfaceId)}`;
    },
  });

  bb.agents.registerTool({
    name: "a2ui_ask",
    description:
      "Ask the user for a review, decision or answer with a card in the chat instead of ending your turn with a question in prose. " +
      "Use it whenever you are about to say you are waiting on the user: 'please review…', 'let me know if…', 'which option…', " +
      "'should I proceed?'. Put what they need to look at in `body` (markdown, links ok), the likely answers as `options` " +
      "(e.g. ['Approve', 'Request changes']), and set `allowReply` when they may need to type feedback. " +
      "Then end your turn; their click or reply arrives as an [a2ui_action] message with `choice` or `reply` in its context.",
    parameters: {
      type: "object" as const,
      properties: {
        title: { type: "string" as const, description: "Short question or what needs review, e.g. 'Review the migration plan'" },
        body: { type: "string" as const, description: "Markdown: what to review or decide, with key facts and links" },
        options: { type: "array" as const, items: { type: "string" as const }, description: "Up to 4 button labels, most likely answer first" },
        allowReply: { type: "boolean" as const, description: "Show a text box for typed feedback (default: true when there are no options)" },
        replyPlaceholder: { type: "string" as const },
        files: {
          type: "array" as const,
          items: { type: "string" as const },
          description: "Absolute paths of files to review; each shows a preview and an Open button",
        },
      },
      required: ["title"],
    },
    async execute(params: any, ctx) {
      if (typeof params?.title !== "string" || !params.title.trim()) {
        return { content: [{ type: "text" as const, text: "a2ui_ask needs a `title`." }], isError: true };
      }
      const id = `ask-${Math.random().toString(36).slice(2, 10)}`;
      const hostId = Array.isArray(params.files) && params.files.length ? await hostIdOf(ctx.threadId) : null;
      const files: FilePreview[] = (Array.isArray(params.files) ? params.files : [])
        .filter((f: unknown) => typeof f === "string")
        .slice(0, 5)
        .map((path: string) => ({ ...readFilePreview(path, undefined, Math.floor(350_000 / Math.min(5, params.files.length))), hostId }));
      const checked = validateMessages(buildAskCard(id, { ...params, files }), storedMessages);
      if ("error" in checked) return { content: [{ type: "text" as const, text: checked.error }], isError: true };
      const surface = await upsertSurface({ id, name: params.title.slice(0, 80), messages: checked.messages, source: "agent", threadId: ctx.threadId });
      return (
        `Card is ready. Include this directive on its own line in your reply, then end your turn; ` +
        `the user's answer arrives as an [a2ui_action] message:\n\n${makeDirective(surface.id)}`
      );
    },
  });

  bb.agents.registerTool({
    name: "a2ui_team_board",
    description:
      "Show a live board of this thread's child threads (the agents you spawned) inline in chat: " +
      "each row has the thread title (links to it), a status badge (running / needs you / failed / idle) and a Stop button. " +
      "The board updates itself whenever a child starts, finishes, fails or waits for the user; call this once.",
    parameters: {
      type: "object" as const,
      properties: { title: { type: "string" as const, description: "Board title, e.g. 'Checkout redesign team'" } },
    },
    async execute(params: any, ctx) {
      const surface = await renderTeamBoard(ctx.threadId, typeof params?.title === "string" ? params.title.slice(0, 80) : undefined);
      return `Team board is live. Include this directive on its own line in your reply so it renders inline:\n\n${makeDirective(surface.id)}`;
    },
  });

  bb.agents.registerTool({
    name: "a2ui_check",
    description:
      "Validate A2UI v1.0 messages exactly as a2ui_render would, without rendering or storing anything. " +
      "Returns 'valid' or the specific problems (unknown component, missing property, dangling child id, bad binding).",
    parameters: { type: "object" as const, properties: { messages: agentToolInputSchema.properties.messages }, required: ["messages"] },
    async execute(params: any) {
      const checked = validateMessages(params?.messages, storedMessages);
      if ("error" in checked) return { content: [{ type: "text" as const, text: checked.error }], isError: true };
      return `Valid: ${checked.partial ? "partial update to" : "full render of"} surface "${checked.surfaceId}" (${checked.messages.length} messages). Nothing was stored.`;
    },
  });

  bb.agents.registerTool({
    name: "a2ui_render",
    description:
      "Render an interactive A2UI (Agent-to-User Interface) surface inline in the chat. Use a2ui_diagram for visual explanations. " +
      "Composes declarative UI components (cards, forms, lists, buttons, text, images, status badges) " +
      "that render natively as React widgets with live data binding. " +
      `Use the Basic Catalog v1.0 components: ${COMPONENT_NAMES}. ` +
      "bb adds Badge ({\"component\":\"Badge\",\"text\":<string|@path>,\"tone\":\"neutral\"|\"info\"|\"success\"|\"warning\"|\"danger\"|@path}) " +
      "for status pills, and Button variant \"danger\" for destructive actions; keep the basic catalogId. " +
      "Always include createSurface, updateComponents, and updateDataModel messages, each with \"version\": \"1.0\". " +
      "To update an existing surface's data only, send just an updateDataModel message with its surfaceId. " +
      "Payloads are validated; errors come back as text so you can fix and retry. " +
      "When the user presses a Button, its action arrives as a new message starting with [a2ui_action] " +
      "(or as this tool's result when awaitAction is true). Re-render with the same surfaceId to update it. " +
      "Send only deleteSurface messages to remove a surface. Use a2ui_check to validate without rendering.",
    parameters: agentToolInputSchema,
    async execute(params: any, ctx) {
      const deleted = await handleDeletes(params?.messages, ctx.threadId);
      if (deleted !== null) return deleted;
      const checked = validateMessages(params?.messages, storedMessages);
      if ("error" in checked) {
        return { content: [{ type: "text" as const, text: checked.error }], isError: true };
      }
      let surface: Surface;
      try {
        surface = await upsertSurface({
          id: checked.surfaceId,
          name: surfaceName(params?.name, checked.surfaceId),
          messages: checked.messages,
          source: "agent",
          threadId: ctx.threadId,
          partialUpdates: checked.partial ? checked.updates : undefined,
        });
      } catch (cause) {
        return { content: [{ type: "text" as const, text: cause instanceof Error ? cause.message : String(cause) }], isError: true };
      }

      if (params.awaitAction === true) {
        const result = await bb.ui.requestInput(
          {
            threadId: ctx.threadId,
            rendererId: AWAIT_RENDERER_ID,
            title: surface.name.slice(0, 60),
            payload: { surfaceId: surface.id, updatedAt: surface.updatedAt },
            timeoutMs: 24 * 60 * 60 * 1000,
            describeSubmission: (value) => {
              const action = (value as any)?.action;
              return { title: `${surface.name.slice(0, 50)}: ${String(action ?? "submitted").slice(0, 24)}` };
            },
          },
          { signal: ctx.signal },
        );
        if (result.outcome === "cancelled") {
          return `The user dismissed A2UI surface "${surface.id}" without acting (${result.reason}).`;
        }
        const v = (result.value ?? {}) as any;
        if (v && typeof v === "object" && v.dataModel !== undefined) {
          saveDataModel(surface.id, surface.updatedAt, v.dataModel);
        }
        return `[a2ui_action]\n${formatActionPayload({
          surfaceId: surface.id,
          surfaceName: surface.name,
          name: String(v.action ?? ""),
          sourceComponentId: typeof v.sourceComponentId === "string" ? v.sourceComponentId : undefined,
          context: v.context && typeof v.context === "object" ? v.context : {},
          dataModel: v.dataModel,
        })}`;
      }

      // Return text + the directive so the surface renders inline in chat
      const directive = makeDirective(surface.id);
      const reply =
        `A2UI surface "${surface.name}" is ready. Include this directive on its own line in your reply ` +
        `so it renders inline:\n\n${directive}`;
      return {
        content: [{ type: "text" as const, text: reply }],
        isError: false,
      };
    },
  });

  // ── CLI ──────────────────────────────────────────────────────────────
  bb.cli.register({
    name: "a2ui",
    summary: "Send and manage A2UI surfaces",
    commands: [
      { name: "list", summary: "List all surfaces", usage: "bb a2ui list" },
      { name: "get", summary: "Get a surface by ID", usage: "bb a2ui get <id>" },
      { name: "delete", summary: "Delete a surface", usage: "bb a2ui delete <id>" },
      { name: "board", summary: "Show a live board of this thread's child threads", usage: "bb a2ui board [title]" },
      { name: "send", summary: "Send A2UI messages from a JSON file", usage: "bb a2ui send <messages.json> [--name <name>]" },
    ],
    async run(argv, ctx) {
      const [command, ...args] = argv;
      switch (command) {
        case undefined:
        case "help":
        case "--help":
          return {
            exitCode: 0,
            stdout: [
              "Usage:",
              "  bb a2ui list",
              "  bb a2ui get <id>",
              "  bb a2ui delete <id>",
              "  bb a2ui send <messages.json> [--name <name>]",
              "",
              "Send A2UI messages to render a surface in BB.",
              "The messages file should contain a JSON array of A2UI messages.",
              "Without createSurface, the messages update an existing surface (e.g. only updateDataModel).",
            ].join("\n"),
          };
        case "list": {
          const surfaces = await readAllSurfaces();
          if (surfaces.length === 0) {
            return { exitCode: 0, stdout: "No surfaces." };
          }
          return {
            exitCode: 0,
            stdout: surfaces
              .map((s) => `${s.id}  ${s.name}  (${s.messages.length} msgs, ${s.source ?? "unknown"})`)
              .join("\n"),
          };
        }
        case "get": {
          const id = args[0];
          if (!id) return { exitCode: 1, stderr: "Usage: bb a2ui get <id>" };
          const surface = await readSurface(id);
          if (!surface) return { exitCode: 1, stderr: `Surface ${id} not found.` };
          return { exitCode: 0, stdout: JSON.stringify(surface, null, 2) };
        }
        case "delete": {
          const id = args[0];
          if (!id) return { exitCode: 1, stderr: "Usage: bb a2ui delete <id>" };
          const ok = await deleteSurface(id);
          return ok
            ? { exitCode: 0, stdout: `Deleted ${id}` }
            : { exitCode: 1, stderr: `Surface ${id} not found.` };
        }
        case "board": {
          if (!ctx?.threadId) return { exitCode: 1, stderr: "Run this from inside a bb thread; the board shows that thread's children." };
          const surface = await renderTeamBoard(ctx.threadId, args.join(" ").trim().slice(0, 80) || undefined);
          return { exitCode: 0, stdout: `Team board is live. Render inline with:\n${makeDirective(surface.id)}` };
        }
        case "send": {
          const nameIdx = args.indexOf("--name");
          const nameArg = nameIdx >= 0 ? args[nameIdx + 1] : undefined;
          const jsonArg = args.find((a, i) => !a.startsWith("--") && (nameIdx < 0 || i !== nameIdx + 1));
          if (!jsonArg) return { exitCode: 1, stderr: "Usage: bb a2ui send <messages.json> [--name <name>]" };

          let jsonStr: string;
          try {
            const { readFileSync } = await import("node:fs");
            const { resolve } = await import("node:path");
            jsonStr = readFileSync(resolve(ctx?.cwd ?? process.cwd(), jsonArg), "utf-8");
          } catch (cause) {
            return { exitCode: 1, stderr: `Can't read ${jsonArg}: ${cause instanceof Error ? cause.message : String(cause)}` };
          }

          let messages: any[];
          try {
            messages = JSON.parse(jsonStr);
          } catch {
            return { exitCode: 1, stderr: "Invalid JSON in messages." };
          }
          if (!Array.isArray(messages)) {
            return { exitCode: 1, stderr: "Messages must be a JSON array." };
          }

          const deleted = await handleDeletes(messages, ctx?.threadId ?? null);
          if (deleted !== null) return { exitCode: 0, stdout: deleted };
          const checked = validateMessages(messages, storedMessages);
          if ("error" in checked) return { exitCode: 1, stderr: checked.error };

          let surface: Surface;
          try {
            surface = await upsertSurface({
              id: checked.surfaceId,
              name: surfaceName(nameArg, checked.surfaceId),
              messages: checked.messages,
              source: "cli",
              threadId: ctx?.threadId ?? null,
              partialUpdates: checked.partial ? checked.updates : undefined,
            });
          } catch (cause) {
            return { exitCode: 1, stderr: cause instanceof Error ? cause.message : String(cause) };
          }

          const directive = makeDirective(surface.id);
          return {
            exitCode: 0,
            stdout: `${checked.partial ? "Updated" : "Sent"} surface "${surface.name}" (${surface.id}) with ${messages.length} messages.\n\nRender inline with:\n${directive}`,
          };
        }
        default:
          return { exitCode: 1, stderr: `Unknown command: ${command}` };
      }
    },
  });

}
