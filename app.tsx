// bb-plugin-a2ui-renderer — A2UI surface renderer frontend.
//
// Surfaces render INLINE in chat via the ::a2ui-inline{surface="id"} directive.
// The sidebar panel lists and manages surfaces (delete).
//
// Uses @a2ui/react to render A2UI protocol messages as native React components.
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  definePluginApp,
  useRealtime,
  useRpc,
} from "@get-bb/plugin-sdk/app";
import { A2uiSurface } from "@a2ui/react";
import { MessageProcessor } from "@a2ui/web_core";
import { setMarkdownRenderer } from "@a2ui/web_core/universal";
import { renderMarkdown } from "@a2ui/markdown-it";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";
import type { rpcContract } from "./server";

// Wire up A2UI's markdown renderer
setMarkdownRenderer(renderMarkdown);



// ── Surface renderer (shared) ──────────────────────────────────────────
/**
 * Loads a single surface by ID and renders it with @a2ui/react.
 */
function SurfaceRenderer({ surfaceId }: { surfaceId: string }) {
  const rpc = useRpc<typeof rpcContract>();
  const [processor] = useState(() => new MessageProcessor([basicCatalog]));
  const [surfaces, setSurfaces] = useState(() =>
    Array.from(processor.model.surfacesMap.values()),
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Sync surface changes
  useEffect(() => {
    const sync = () => setSurfaces(Array.from(processor.model.surfacesMap.values()));
    const sub1 = processor.onSurfaceCreated(sync);
    const sub2 = processor.onSurfaceDeleted(sync);
    return () => {
      sub1.unsubscribe();
      sub2.unsubscribe();
    };
  }, [processor]);

  // Load surface
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    rpc.call("get_surface", { id: surfaceId }).then(
      (result) => {
        if (cancelled) return;
        if (!result.surface) {
          setLoadError(`Surface "${surfaceId}" not found.`);
          setLoading(false);
          return;
        }
        processor.processMessages(result.surface.messages);
        setLoading(false);
      },
      (cause) => {
        if (cancelled) return;
        setLoadError(cause instanceof Error ? cause.message : String(cause));
        setLoading(false);
      },
    );
    return () => { cancelled = true; };
  }, [rpc, surfaceId, processor]);

  // Re-process when surface updates from realtime
  useRealtime("a2ui-surface-updated", ({ id }: { id: string }) => {
    if (id === surfaceId) {
      rpc.call("get_surface", { id: surfaceId }).then((result) => {
        if (result.surface) {
          processor.processMessages(result.surface.messages);
        }
      });
    }
  });

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-muted-foreground border-t-foreground" />
        Loading A2UI surface…
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        {loadError}
      </div>
    );
  }

  if (surfaces.length === 0) {
    return (
      <div className="rounded-md border border-border px-3 py-2 text-xs text-muted-foreground">
        Surface has no components.
      </div>
    );
  }

  return (
    <div className="a2ui-container">
      {surfaces.map((s) => (
        <div key={s.id}>
          {s.id !== surfaceId ? (
            <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              {s.id}
            </div>
          ) : null}
          <A2uiSurface surface={s} />
        </div>
      ))}
    </div>
  );
}

// ── Inline message directive ───────────────────────────────────────────
/**
 * Renders a stored A2UI surface inline in the chat transcript.
 * Matched from assistant-message directive ::a2ui-inline{surface="surface-id"}
 * Props: attributes = parsed key/values (e.g. { surface: "shapes-status" }),
 *        source = original directive text.
 */
function A2uiInlineDirective({
  attributes,
  source,
}: {
  attributes: Readonly<Record<string, string>>;
  source: string;
}) {
  const surfaceId = attributes.surface;
  if (!surfaceId) {
    return (
      <div className="my-3 rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-xs text-destructive">
        A2UI directive missing <code>surface</code> attribute. Source: {source}
      </div>
    );
  }

  return (
    <div className="my-3 rounded-lg border border-border bg-card/50 p-4">
      <div className="mb-2 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
        <span className="inline-block h-1.5 w-1.5 rounded-full bg-accent" />
        A2UI Surface
        <span className="ml-auto font-mono text-[10px] opacity-60">{surfaceId}</span>
      </div>
      <SurfaceRenderer surfaceId={surfaceId} />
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
    refetch();
  };

  return (
    <div className="h-full min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto box-content w-full max-w-3xl px-4 pb-4 pt-3 md:px-5 md:pt-4">
        <p className="text-sm text-muted-foreground">
          Manage A2UI surfaces. Surfaces render inline in chat via{" "}
          <code className="rounded bg-muted px-1 py-0.5 text-xs">::a2ui-inline{"{surface=\"id\"}"}</code>.
        </p>

        {error ? (
          <p className="mt-3 text-sm text-destructive" role="alert">{error}</p>
        ) : null}

        <div className="mt-4">
          {summaryList.length === 0 ? (
            <EmptyState>No surfaces yet.</EmptyState>
          ) : (
            <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
              {summaryList.map((s) => (
                <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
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
                    onClick={() => handleDelete(s.id)}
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

  // Sidebar panel for surface management (list, delete)
  app.slots.navPanel({
    id: "a2ui-surfaces",
    title: "A2UI Surfaces",
    icon: "LayoutPanelTop",
    path: "a2ui-surfaces",
    component: SurfaceList,
  });
});
