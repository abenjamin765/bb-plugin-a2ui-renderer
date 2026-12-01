// Builds the A2UI messages for a coordinator's live team board from its child threads.
// Pure: no bb APIs, so it can be unit-tested (see test.ts).

export const TEAM_BOARD_PREFIX = "team-board-";
export const STOP_ACTION = "team_board_stop";

export type BoardThread = {
  id: string;
  title?: string | null;
  titleFallback?: string | null;
  status?: string | null;
  updatedAt?: number | string | null;
  /** Set when the thread is waiting on the user (pending interaction). */
  needsInput?: boolean;
};

const CATALOG = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

export function boardSurfaceId(coordinatorThreadId: string): string {
  return TEAM_BOARD_PREFIX + coordinatorThreadId;
}

function statusOf(t: BoardThread): { label: string; tone: string; live: boolean } {
  if (t.needsInput) return { label: "needs you", tone: "warning", live: true };
  switch (t.status) {
    case "active":
    case "starting":
    case "pending":
      return { label: "running", tone: "info", live: true };
    case "stopping":
      return { label: "stopping", tone: "neutral", live: true };
    case "error":
      return { label: "failed", tone: "danger", live: false };
    default:
      return { label: "idle", tone: "success", live: false };
  }
}

function ago(updatedAt: BoardThread["updatedAt"], now: number): string {
  const t = typeof updatedAt === "string" ? Date.parse(updatedAt) : updatedAt ?? NaN;
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((now - (t as number)) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

/** Escape markdown link text so a thread title can't inject links or formatting. */
function mdText(s: string): string {
  return s.replace(/[\\[\]()*_`<>#]/g, (c) => `\\${c}`);
}

export function buildTeamBoard(
  coordinatorThreadId: string,
  children: BoardThread[],
  opts: { title?: string; now?: number } = {},
): any[] {
  const surfaceId = boardSurfaceId(coordinatorThreadId);
  const now = opts.now ?? Date.now();
  const rows = children.map((t) => {
    const s = statusOf(t);
    const name = (t.title || t.titleFallback || t.id).slice(0, 80);
    return {
      id: t.id,
      name: `[${mdText(name)}](/threads/${t.id})`,
      meta: ago(t.updatedAt, now),
      status: s.label,
      tone: s.tone,
      live: s.live,
    };
  });
  const count = (label: string) => rows.filter((r) => r.status === label).length;
  const parts = [
    [count("running"), "running"],
    [count("needs you"), "need you"],
    [count("failed"), "failed"],
    [count("idle"), "idle"],
  ]
    .filter(([n]) => (n as number) > 0)
    .map(([n, l]) => `${n} ${l}`);
  const summary = rows.length ? parts.join(" · ") : "No child threads yet. Spawn some and they appear here.";

  return [
    { version: "1.0", createSurface: { surfaceId, catalogId: CATALOG } },
    {
      version: "1.0",
      updateComponents: {
        surfaceId,
        components: [
          { id: "root", component: "Card", child: "col" },
          { id: "col", component: "Column", children: ["title", "summary", "div", "list"] },
          { id: "title", component: "Text", text: { "@path": "/title" } },
          { id: "summary", component: "Text", variant: "caption", text: { "@path": "/summary" } },
          { id: "div", component: "Divider" },
          { id: "list", component: "List", children: { path: "/agents", componentId: "row" } },
          { id: "row", component: "Row", children: ["who", "badge", "stop"], align: "center" },
          { id: "who", component: "Column", children: ["name", "meta"], weight: 1 },
          { id: "name", component: "Text", text: { "@path": "name" } },
          { id: "meta", component: "Text", variant: "caption", text: { "@path": "meta" } },
          { id: "badge", component: "Badge", text: { "@path": "status" }, tone: { "@path": "tone" } },
          { id: "stopTxt", component: "Text", text: "Stop" },
          {
            id: "stop",
            component: "Button",
            variant: "borderless",
            child: "stopTxt",
            checks: [{ condition: { "@path": "live" }, message: "Not running" }],
            action: { event: { name: STOP_ACTION, context: { threadId: { "@path": "id" } } } },
          },
        ],
      },
    },
    {
      version: "1.0",
      updateDataModel: {
        surfaceId,
        path: "/",
        value: { title: `### ${mdText(opts.title ?? "Team board")}`, summary, agents: rows },
      },
    },
  ];
}
