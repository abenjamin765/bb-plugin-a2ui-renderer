// bb-plugin-a2ui-renderer — A2UI surface renderer frontend.
//
// Surfaces render INLINE in chat via the ::a2ui-inline{surface="id"} directive,
// or in place of the composer when the agent called a2ui_render with
// awaitAction (pendingInteraction "a2ui-await"). The sidebar panel lists and
// manages surfaces (delete).
//
// Uses @a2ui/react with the web_core basic catalog (light-DOM Lit elements
// themed through --a2ui-* CSS variables mapped onto bb's tokens), with Button
// and Icon replaced by React implementations that look like bb controls.
import { Component, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import {
  definePluginApp,
  experimental_Icon as BbIcon,
  useRealtime,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import type { PluginMessageDirectiveProps, PluginPendingInteractionProps } from "@get-bb/plugin-sdk/app";
import { A2uiSurface, createComponentImplementation, useA2uiSurface } from "@a2ui/react";
import type { ReactCatalogComponent } from "@a2ui/react";
import { Catalog, MessageProcessor } from "@a2ui/web_core";
import type { ActionPayload, SurfaceModel } from "@a2ui/web_core";
import { setMarkdownRenderer } from "@a2ui/web_core/universal";
import { renderMarkdown } from "@a2ui/markdown-it";
import { basicCatalog, ButtonApi, IconApi } from "@a2ui/web_core/catalogs/basic/v1";
import { clsx } from "clsx";
import type { rpcContract, Surface } from "./server";

// Wire up A2UI's markdown renderer
setMarkdownRenderer(renderMarkdown);

// ── Theme ──────────────────────────────────────────────────────────────
// The basic catalog reads --a2ui-* variables; map them onto bb's live theme
// tokens so surfaces follow light/dark and custom palettes. A few light-DOM
// class overrides tighten spacing to match bb controls.
const THEME_CSS = `
.bb-a2ui {
  --a2ui-color-background: var(--background);
  --a2ui-color-on-background: var(--foreground);
  --a2ui-color-surface: var(--card);
  --a2ui-color-on-surface: var(--card-foreground);
  --a2ui-color-primary: var(--primary);
  --a2ui-color-primary-hover: color-mix(in oklab, var(--primary) 88%, transparent);
  --a2ui-color-on-primary: var(--primary-foreground);
  --a2ui-color-secondary: var(--secondary);
  --a2ui-color-secondary-hover: var(--accent);
  --a2ui-color-on-secondary: var(--secondary-foreground);
  --a2ui-color-border: var(--border);
  --a2ui-border: 1px solid var(--border);
  --a2ui-border-radius: var(--radius);
  --a2ui-color-input: transparent;
  --a2ui-color-on-input: var(--foreground);
  --a2ui-text-color-text: var(--foreground);
  --a2ui-text-caption-color: var(--muted-foreground);
  --a2ui-font-size: 0.875rem;
  --a2ui-font-scale: 1.15;
  --a2ui-font-family-monospace: var(--font-mono);
  --a2ui-label-font-size: 0.8125rem;
  --a2ui-label-font-weight: 500;
  --a2ui-card-box-shadow: none;
  --a2ui-card-margin: 0;
  --a2ui-card-padding: 1rem;
  --a2ui-card-border-radius: calc(var(--radius) + 4px);
  --a2ui-textfield-border: 1px solid var(--input);
  --a2ui-textfield-border-radius: calc(var(--radius) - 2px);
  --a2ui-textfield-padding: 0.375rem 0.625rem;
  --a2ui-textfield-color-border-focus: var(--ring);
  --a2ui-textfield-color-error: var(--destructive-text, var(--destructive));
  --a2ui-datetimeinput-border: 1px solid var(--input);
  --a2ui-datetimeinput-border-radius: calc(var(--radius) - 2px);
  --a2ui-datetimeinput-padding: 0.375rem 0.625rem;
  --a2ui-slider-margin: 0;
  --a2ui-slider-label-font-weight: 500;
  --a2ui-slider-track-color: transparent;
  --a2ui-checkbox-margin: 0;
  --a2ui-divider-spacing: 0.25rem;
  --a2ui-choicepicker-chip-background: transparent;
  --a2ui-choicepicker-chip-border: 1px solid var(--border);
  --a2ui-choicepicker-chip-background-selected: var(--primary);
  --a2ui-choicepicker-chip-font-size: 0.8125rem;
  --a2ui-choicepicker-chip-padding: 0.125rem 0.625rem;
  --a2ui-tabs-border: 1px solid var(--border);
  --a2ui-tabs-header-color: var(--muted-foreground);
  --a2ui-tabs-header-color-active: var(--foreground);
  --a2ui-image-border-radius: calc(var(--radius) - 2px);
  --a2ui-icon-size: 1.25em;
  color: var(--foreground);
  font-size: var(--a2ui-font-size);
  line-height: 1.5;
}
.bb-a2ui .a2ui-card { background: var(--card); }
.bb-a2ui .a2ui-textfield, .bb-a2ui .a2ui-date-time-input, .bb-a2ui .a2ui-filter-input {
  font-size: 0.875rem; line-height: 1.25rem; min-height: 2rem;
  transition: border-color 120ms, box-shadow 120ms;
}
.bb-a2ui .a2ui-textfield::placeholder { color: var(--muted-foreground); }
.bb-a2ui .a2ui-textfield:focus, .bb-a2ui .a2ui-date-time-input:focus, .bb-a2ui .a2ui-filter-input:focus {
  border-color: var(--ring);
  box-shadow: 0 0 0 3px color-mix(in oklab, var(--ring) 30%, transparent);
}
.bb-a2ui textarea.a2ui-textfield { min-height: 4.5rem; resize: vertical; }
.bb-a2ui .a2ui-textfield:read-only { color: var(--muted-foreground); }
.bb-a2ui label, .bb-a2ui .a2ui-slider-header, .bb-a2ui .a2ui-date-time-label { color: var(--foreground); }
.bb-a2ui .a2ui-slider, .bb-a2ui input[type="checkbox"], .bb-a2ui input[type="radio"] { accent-color: var(--primary); }
.bb-a2ui .a2ui-slider-container { margin: 0; width: auto; }
.bb-a2ui label.a2ui-checkbox { font-weight: 400; font-size: 0.875rem; }
.bb-a2ui .a2ui-option-label { font-size: 0.875rem; }
.bb-a2ui .a2ui-chip { line-height: 1.5rem; }
.bb-a2ui .a2ui-chip:not(.a2ui-chip-selected):hover { background: var(--accent); }
.bb-a2ui .a2ui-error-message { color: var(--destructive-text, var(--destructive)); }
.bb-a2ui .a2ui-text a { color: var(--primary); text-decoration: underline; text-underline-offset: 2px; }
.bb-a2ui .a2ui-text code { font-family: var(--font-mono); font-size: 0.8125rem; background: var(--muted); border-radius: 4px; padding: 0 0.25rem; }
.bb-a2ui .a2ui-tab-button { font-size: 0.875rem; }
`;

// Contains a render crash to one surface instead of the whole panel/message, and shows why.
class SurfaceBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    // Custom elements can't be unregistered, so after a plugin hot reload the window keeps the old
    // a2ui-* classes and @a2ui/react throws on re-registration. Only a window reload clears it.
    if (/tag name collision/i.test(error.message)) {
      return (
        <div role="status" className="flex items-center gap-3 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <span className="flex-1">A2UI was updated while this window was open. Reload the window to show this surface.</span>
          <button
            type="button"
            className="h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground hover:bg-accent"
            onClick={() => location.reload()}
          >
            Reload window
          </button>
        </div>
      );
    }
    return (
      <div role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        Couldn't render this surface: {error.message}
      </div>
    );
  }
}

let themeInjected = false;
function ensureTheme() {
  if (themeInjected || typeof document === "undefined") return;
  themeInjected = true;
  const style = document.createElement("style");
  style.dataset.plugin = "a2ui-renderer";
  style.textContent = THEME_CSS;
  document.head.appendChild(style);
}

// ── Action status store (per surface+component) ────────────────────────
type ActionStatus = "idle" | "pending" | "sent" | "error";
const actionStatus = new Map<string, ActionStatus>();
const statusListeners = new Set<() => void>();
function setActionStatus(key: string, status: ActionStatus) {
  if (status === "idle") actionStatus.delete(key);
  else actionStatus.set(key, status);
  for (const l of statusListeners) l();
}
function useActionStatus(key: string): ActionStatus {
  return useSyncExternalStore(
    (cb) => {
      statusListeners.add(cb);
      return () => statusListeners.delete(cb);
    },
    () => actionStatus.get(key) ?? "idle",
  );
}
/** Any action of this surface in flight: blocks double submits across buttons. */
function surfaceBusy(surfaceId: string) {
  for (const [k, v] of actionStatus) if (v === "pending" && k.startsWith(`${surfaceId}::`)) return true;
  return false;
}

// ── Icon → bb (lucide) glyphs ──────────────────────────────────────────
const ICONS: Record<string, string> = {
  accountCircle: "CircleUser", add: "Plus", arrowBack: "ArrowLeft", arrowForward: "ArrowRight",
  attachFile: "Paperclip", calendarToday: "Calendar", call: "Phone", camera: "Camera", check: "Check",
  close: "X", delete: "Trash2", download: "Download", edit: "Pencil", event: "CalendarDays",
  error: "CircleAlert", fastForward: "FastForward", favorite: "Heart", favoriteOff: "HeartOff",
  folder: "Folder", help: "CircleHelp", home: "House", info: "Info", locationOn: "MapPin", lock: "Lock",
  lockOpen: "LockOpen", mail: "Mail", menu: "Menu", moreVert: "EllipsisVertical", moreHoriz: "Ellipsis",
  notificationsOff: "BellOff", notifications: "Bell", pause: "Pause", payment: "CreditCard", person: "User",
  phone: "Smartphone", photo: "Image", play: "Play", print: "Printer", refresh: "RefreshCw", rewind: "Rewind",
  search: "Search", send: "Send", settings: "Settings", share: "Share2", shoppingCart: "ShoppingCart",
  skipNext: "SkipForward", skipPrevious: "SkipBack", star: "Star", starHalf: "StarHalf", starOff: "StarOff",
  stop: "Square", upload: "Upload", visibility: "Eye", visibilityOff: "EyeOff", volumeDown: "Volume1",
  volumeMute: "VolumeX", volumeOff: "VolumeOff", volumeUp: "Volume2", warning: "TriangleAlert",
};

const BbA2uiIcon = createComponentImplementation(IconApi, ({ props }) => {
  const name = props.name as unknown;
  const label = (props as any).accessibility?.label as string | undefined;
  const style = { width: "var(--a2ui-icon-size)", height: "var(--a2ui-icon-size)" };
  if (name && typeof name === "object" && "svgPath" in (name as any)) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" style={style} className="inline-block shrink-0 align-middle"
        role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
        <path d={String((name as any).svgPath ?? "")} />
      </svg>
    );
  }
  const key = typeof name === "string" ? name : "";
  return (
    <BbIcon name={ICONS[key] ?? key} fallback="Circle" style={style}
      className="inline-block shrink-0 align-middle" aria-label={label} aria-hidden={label ? undefined : true} />
  );
});

// ── Button → bb button with pending/sent feedback ──────────────────────
const BbA2uiButton = createComponentImplementation(ButtonApi, ({ props, buildChild, context }) => {
  const surface = useA2uiSurface();
  const key = `${surface?.id ?? ""}::${context.componentModel.id}`;
  const status = useActionStatus(key);
  const variant = props.variant ?? "default";
  const disabled = props.isValid === false || status === "pending";
  return (
    <button
      type="button"
      aria-busy={status === "pending" || undefined}
      disabled={disabled}
      onClick={() => {
        if (disabled || (surface && surfaceBusy(surface.id))) return;
        props.action?.();
      }}
      style={{ ["--_a2ui-text-color" as string]: "currentColor", ["--_a2ui-text-margin" as string]: "0" }}
      className={clsx(
        "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap text-sm font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-50",
        variant === "primary" && "h-8 rounded-md bg-primary px-3 text-primary-foreground hover:bg-primary/90",
        variant === "default" && "h-8 rounded-md border border-border bg-background px-3 text-foreground hover:bg-accent",
        variant === "borderless" && "h-auto rounded-sm px-0 text-foreground underline-offset-4 hover:underline",
      )}
    >
      {props.child ? buildChild(props.child) : null}
      {status === "pending" ? (
        <span aria-label="Sending" className="inline-block size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : status === "sent" ? (
        <BbIcon name="Check" aria-label="Sent" className="size-3.5" />
      ) : status === "error" ? (
        <BbIcon name="CircleAlert" aria-label="Failed" className="size-3.5 text-destructive" />
      ) : null}
    </button>
  );
});

const bbCatalog = new Catalog<ReactCatalogComponent>(
  basicCatalog.id,
  "1.0",
  Array.from(basicCatalog.components.values()).map((c) =>
    c.name === "Icon" ? BbA2uiIcon : c.name === "Button" ? BbA2uiButton : c,
  ) as ReactCatalogComponent[],
  Array.from(basicCatalog.functions.values()) as any,
  { themeSchema: basicCatalog.themeSchema },
);

// ── Surface renderer (shared) ──────────────────────────────────────────
export type A2uiActionEvent = {
  action: string;
  sourceComponentId: string;
  context: Record<string, unknown>;
  dataModel: unknown;
};

type Feedback = { tone: "muted" | "error"; text: string } | null;

function errorText(cause: unknown) {
  return cause instanceof Error ? cause.message : String(cause);
}

/**
 * Loads a stored surface by ID and renders it. A fresh MessageProcessor is
 * built for every stored revision (updatedAt), then the user's saved data
 * model is applied on top; later user edits are saved back (debounced).
 * Actions go to `onAction` when given (awaitAction mode), else to the
 * server, which sends them into the originating thread.
 */
function SurfaceRenderer(props: Parameters<typeof SurfaceRendererInner>[0]) {
  return (
    <SurfaceBoundary>
      <SurfaceRendererInner {...props} />
    </SurfaceBoundary>
  );
}

function SurfaceRendererInner({
  surfaceId,
  threadId,
  onAction,
  footer,
}: {
  surfaceId: string;
  threadId?: string;
  onAction?: (event: A2uiActionEvent) => Promise<void>;
  footer?: (feedback: Feedback) => ReactNode;
}) {
  ensureTheme();
  const rpc = useRpc<typeof rpcContract>();
  const [record, setRecord] = useState<Surface | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [surfaces, setSurfaces] = useState<SurfaceModel<ReactCatalogComponent>[]>([]);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const threadIdRef = useRef(threadId);
  threadIdRef.current = threadId;

  const load = useCallback(() => {
    return rpc.call("get_surface", { id: surfaceId }).then(
      (result) => {
        if (!result.surface) setLoadError(`Surface "${surfaceId}" not found.`);
        else {
          setLoadError(null);
          setRecord((prev) => (prev && prev.updatedAt === result.surface!.updatedAt ? prev : result.surface));
        }
        setLoading(false);
      },
      (cause) => {
        setLoadError(errorText(cause));
        setLoading(false);
      },
    );
  }, [rpc, surfaceId]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useRealtime("a2ui-surface-updated", (payload) => {
    if ((payload as { id?: string } | null)?.id === surfaceId) void load();
  });

  // Build a processor per stored revision.
  useEffect(() => {
    if (!record) return;
    let feedbackTimer: ReturnType<typeof setTimeout> | undefined;
    const handleAction = async (action: ActionPayload) => {
      const key = `${action.surfaceId}::${action.sourceComponentId}`;
      if (surfaceBusy(action.surfaceId)) return;
      setActionStatus(key, "pending");
      setFeedback({ tone: "muted", text: `Sending “${action.name}”…` });
      const model = processor.getSurface(action.surfaceId)?.dataModel.get("/");
      const dataModel = model === undefined ? undefined : JSON.parse(JSON.stringify(model));
      const event: A2uiActionEvent = {
        action: action.name,
        sourceComponentId: action.sourceComponentId,
        context: (action.context ?? {}) as Record<string, unknown>,
        dataModel,
      };
      try {
        if (onActionRef.current) await onActionRef.current(event);
        else {
          const result = await rpc.call("submit_action", {
            surfaceId: record.id,
            name: event.action,
            sourceComponentId: event.sourceComponentId,
            context: event.context,
            dataModel: event.dataModel,
            threadId: threadIdRef.current,
          });
          if (!result.delivered) throw new Error(result.error ?? "Not delivered.");
        }
        setActionStatus(key, "sent");
        setFeedback({ tone: "muted", text: `Sent “${action.name}” to the agent` });
        setTimeout(() => setActionStatus(key, "idle"), 2500);
      } catch (cause) {
        setActionStatus(key, "error");
        setFeedback({ tone: "error", text: `Couldn't send “${action.name}”: ${errorText(cause)}` });
        setTimeout(() => setActionStatus(key, "idle"), 4000);
      }
    };
    const processor = new MessageProcessor<ReactCatalogComponent>([bbCatalog], handleAction);
    const subs: Array<{ unsubscribe(): void }> = [];
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      processor.processMessages(record.messages as any);
      const main = processor.getSurface(record.id);
      if (main && record.dataModel !== undefined && record.dataModel !== null) {
        main.dataModel.set("/", record.dataModel);
      }
      if (main) {
        subs.push(
          main.dataModel.subscribe("/", () => {
            clearTimeout(saveTimer);
            saveTimer = setTimeout(() => {
              const value = JSON.parse(JSON.stringify(main.dataModel.get("/") ?? null));
              void rpc.call("save_data_model", { id: record.id, updatedAt: record.updatedAt, dataModel: value }).catch(() => {});
            }, 400);
          }),
        );
      }
      setRenderError(null);
    } catch (cause) {
      setRenderError(errorText(cause));
    }
    setSurfaces(Array.from(processor.model.surfacesMap.values()));
    return () => {
      clearTimeout(saveTimer);
      clearTimeout(feedbackTimer);
      for (const s of subs) s.unsubscribe();
      processor.dispose();
    };
  }, [record, rpc]);

  let body: ReactNode;
  if (loading && !record) {
    body = (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="inline-block size-3 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
        Loading…
      </div>
    );
  } else if (loadError || renderError) {
    body = (
      <div className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        {loadError ?? `Couldn't render this surface: ${renderError}`}
      </div>
    );
  } else if (surfaces.length === 0) {
    body = (
      <div className="rounded-md border border-border px-3 py-2 text-xs text-muted-foreground">
        Surface has no components.
      </div>
    );
  } else {
    body = surfaces.map((s) => <A2uiSurface key={`${record?.updatedAt}:${s.id}`} surface={s} />);
  }

  return (
    <div className="bb-a2ui flex flex-col gap-3">
      {body}
      {footer ? footer(feedback) : null}
    </div>
  );
}

// ── Inline message directive ───────────────────────────────────────────
/**
 * Renders a stored A2UI surface inline in the chat transcript.
 * Matched from assistant-message directive ::a2ui-inline{surface="surface-id"}
 */
function A2uiInlineDirective({ attributes, source, message }: PluginMessageDirectiveProps) {
  const surfaceId = attributes.surface;
  if (!surfaceId) {
    return (
      <div className="my-3 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        A2UI directive missing <code>surface</code> attribute. Source: {source}
      </div>
    );
  }

  return (
    <div className="group/a2ui my-3">
      <SurfaceRenderer
        surfaceId={surfaceId}
        threadId={message?.threadId}
        footer={(feedback) => (
          <div className="-mt-1.5 flex h-4 items-center gap-1.5 px-1 text-[11px] leading-4 text-muted-foreground">
            {feedback ? (
              <span className={clsx("truncate", feedback.tone === "error" && "text-destructive")}>{feedback.text}</span>
            ) : null}
            <span className="ml-auto font-mono opacity-0 transition-opacity group-hover/a2ui:opacity-60">
              a2ui · {surfaceId}
            </span>
          </div>
        )}
      />
    </div>
  );
}

// ── Await mode: surface replaces the composer until the user acts ──────
function A2uiAwaitInteraction({ interaction, submit, cancel }: PluginPendingInteractionProps) {
  const payload = (interaction.payload ?? {}) as { surfaceId?: string };
  const surfaceId = typeof payload.surfaceId === "string" ? payload.surfaceId : "";
  const [dismissing, setDismissing] = useState(false);
  if (!surfaceId) {
    return <div className="p-3 text-sm text-destructive">Invalid A2UI interaction payload.</div>;
  }
  return (
    <div className="max-h-[60vh] overflow-y-auto p-1">
      <SurfaceRenderer
        surfaceId={surfaceId}
        threadId={interaction.threadId}
        onAction={(event) => submit(JSON.parse(JSON.stringify(event)))}
        footer={(feedback) => (
          <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
            <span className={clsx("truncate", feedback?.tone === "error" && "text-destructive")}>
              {feedback?.text ?? "The agent is waiting for your response."}
            </span>
            <button
              type="button"
              disabled={dismissing}
              className="ml-auto h-7 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-50"
              onClick={() => {
                setDismissing(true);
                void cancel().finally(() => setDismissing(false));
              }}
            >
              Dismiss
            </button>
          </div>
        )}
      />
    </div>
  );
}

// ── Surface list view (sidebar panel) ─────────────────────────────────
function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground"
    >
      {children}
    </div>
  );
}

function SurfaceList() {
  const rpc = useRpc<typeof rpcContract>();
  const [summaryList, setSummaryList] = useState<
    Array<{ id: string; name: string; createdAt: string; updatedAt: string; source?: string }>
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const refetch = useCallback(() => {
    rpc.call("list_surfaces").then(
      (r) => {
        setSummaryList(r.surfaces);
        setError(null);
      },
      (cause) => setError(cause instanceof Error ? cause.message : String(cause)),
    );
  }, [rpc]);

  useEffect(() => { refetch(); }, [refetch]);
  useRealtime("a2ui-surface-updated", refetch);

  const handleDelete = async (id: string) => {
    await rpc.call("delete_surface", { id });
    if (selected === id) setSelected(null);
    refetch();
  };

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto box-content w-full max-w-3xl px-4 pb-4 pt-3 md:px-5 md:pt-4">
        <p className="text-sm text-muted-foreground">
          Click a surface to preview it. Buttons in previews don't message any agent.
          In chat, surfaces render via{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-xs">::a2ui-inline{"{surface=\"id\"}"}</code>.
        </p>

        {selected ? (
          <div className="mt-4">
            <SurfaceRenderer key={selected} surfaceId={selected} onAction={async () => {}} />
          </div>
        ) : null}

        {error ? (
          <p className="mt-3 text-sm text-destructive" role="alert">{error}</p>
        ) : null}

        <div className="mt-4">
          {summaryList.length === 0 ? (
            <EmptyState>No surfaces yet.</EmptyState>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
              {summaryList.map((s) => (
                <li
                  key={s.id}
                  className={clsx(
                    "flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-accent/50",
                    selected === s.id && "bg-accent",
                  )}
                  tabIndex={0}
                  aria-selected={selected === s.id}
                  onClick={() => setSelected(selected === s.id ? null : s.id)}
                  onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) setSelected(selected === s.id ? null : s.id); }}
                >
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {s.name}
                    <span className="ml-2 font-mono text-xs text-muted-foreground">
                      {s.id}
                    </span>
                  </span>
                  {s.source ? (
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                      {s.source}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className="rounded px-2 py-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                    onClick={(e) => { e.stopPropagation(); void handleDelete(s.id); }}
                    title="Delete surface"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Plugin registration ────────────────────────────────────────────────
export default definePluginApp((app) => {
  // Message directive: ::a2ui-inline{surface="id"} renders inline in chat
  app.slots.messageDirective({
    id: "a2ui-inline",
    component: A2uiInlineDirective,
  });

  // awaitAction mode: the surface replaces the composer until the user acts
  app.slots.pendingInteraction({
    id: "a2ui-await",
    component: A2uiAwaitInteraction,
  });

  // Sidebar panel for surface management (list, delete)
  app.slots.navPanel({
    id: "a2ui-surfaces",
    title: "A2UI Surfaces",
    icon: "LayoutPanelTop",
    path: "a2ui-surfaces",
    component: SurfaceList,
  });
});
