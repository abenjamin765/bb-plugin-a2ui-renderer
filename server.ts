// bb-plugin-a2ui-renderer — A2UI surface renderer for BB.
//
// Backend: stores A2UI surfaces, validates messages, provides agent tools
// and a CLI for sending A2UI messages. The frontend renders them inline
// in chat via message directives and in a nav panel for management.
import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";

// ── Schemas ──────────────────────────────────────────────────────────────

const surfaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  messages: z.array(z.any()),
  createdAt: z.string(),
  updatedAt: z.string(),
  source: z.string().optional(), // "agent" | "cli" | "api"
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
});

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
        "A2UI messages array. Must include createSurface, updateComponents, and updateDataModel messages. " +
        "Use version '1.0' for the latest protocol.",
      items: { type: "object" as const },
    },
  },
  required: ["messages"],
};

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
  ]);

  function rowToSurface(row: any): Surface {
    return {
      id: row.id,
      name: row.name || `Surface ${row.id.slice(0, 6)}`,
      messages: JSON.parse(row.messages || "[]"),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      source: row.source || undefined,
    };
  }

  async function readAllSurfaces(): Promise<Surface[]> {
    const rows = db.prepare("SELECT * FROM surfaces ORDER BY updated_at DESC").all();
    return rows.map(rowToSurface);
  }

  async function readSurface(id: string): Promise<Surface | null> {
    const row = db.prepare("SELECT * FROM surfaces WHERE id = ?").get(id);
    return row ? rowToSurface(row) : null;
  }

  async function upsertSurface(surface: Omit<Surface, "createdAt" | "updatedAt">): Promise<Surface> {
    const now = new Date().toISOString();
    const existing = db.prepare("SELECT id FROM surfaces WHERE id = ?").get(surface.id);
    const full: Surface = {
      ...surface,
      createdAt: existing ? now : now,
      updatedAt: now,
    };
    if (existing) {
      db.prepare(
        "UPDATE surfaces SET name = ?, messages = ?, updated_at = ?, source = ? WHERE id = ?"
      ).run(full.name, JSON.stringify(full.messages), full.updatedAt, full.source || null, full.id);
    } else {
      db.prepare(
        "INSERT INTO surfaces (id, name, messages, created_at, updated_at, source) VALUES (?, ?, ?, ?, ?, ?)"
      ).run(full.id, full.name, JSON.stringify(full.messages), full.createdAt, full.updatedAt, full.source || null);
    }
    bb.realtime.publish(SURFACE_UPDATED, { id: full.id });
    return full;
  }

  async function deleteSurface(id: string): Promise<boolean> {
    const result = db.prepare("DELETE FROM surfaces WHERE id = ?").run(id);
    if (result.changes > 0) {
      bb.realtime.publish(SURFACE_UPDATED, { id, deleted: true });
      return true;
    }
    return false;
  }

  // ── RPC ──────────────────────────────────────────────────────────────
  bb.rpc.register(rpcContract, {
    list_surfaces: async () => {
      const surfaces = await readAllSurfaces();
      return { surfaces: surfaces.map(({ messages, ...rest }) => rest) };
    },
    get_surface: async ({ id }) => ({ surface: await readSurface(id) }),
    delete_surface: async ({ id }) => ({ deleted: await deleteSurface(id) }),
  });

  // ── Agent Tool ───────────────────────────────────────────────────────
  bb.agents.registerTool({
    name: "a2ui_render",
    description:
      "Render an interactive A2UI (Agent-to-User Interface) surface inline in the chat. " +
      "Composes declarative UI components (cards, forms, lists, buttons, text, images) " +
      "that render natively as React widgets with live data binding. " +
      "Use the Basic Catalog components: Card, Column, Row, Text, Button, TextField, " +
      "Image, Icon, List, Chip, Divider, Slider, Switch, ProgressBar, Spinner. " +
      "Always include createSurface, updateComponents, and updateDataModel messages. " +
      "Use version '1.0' for the latest protocol.",
    parameters: agentToolInputSchema,
    async execute(params) {
      const { name, messages } = params;

      // Basic validation: must have at least createSurface
      const hasCreateSurface = messages.some(
        (m: any) => m.createSurface || m.surfaceUpdate,
      );
      if (!hasCreateSurface) {
        return {
          content: [
            {
              type: "text" as const,
              text: "Messages must include a createSurface (v1.0) or surfaceUpdate (v0.9) message.",
            },
          ],
          isError: true,
        };
      }

      // Extract surface ID
      let surfaceId = "";
      for (const msg of messages) {
        surfaceId = msg.createSurface?.surfaceId || msg.surfaceUpdate?.surfaceId || "";
        if (surfaceId) break;
      }
      if (!surfaceId) {
        return {
          content: [
            { type: "text" as const, text: "Could not determine surfaceId from messages." },
          ],
          isError: true,
        };
      }

      const surface = await upsertSurface({
        id: surfaceId,
        name: name || `Surface ${surfaceId}`,
        messages,
        source: "agent",
      });

      // Return text + the directive so the surface renders inline in chat
      const directive = makeDirective(surface.id);
      const reply = `A2UI surface "${surface.name}" is ready.\n\n${directive}`;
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
      { name: "send", summary: "Send A2UI messages from a JSON file or stdin", usage: "bb a2ui send <messages.json> [--name <name>]" },
    ],
    async run(argv) {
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
              .map((s) => `${s.id}  ${s.name}  (${s.messages.length} msgs, ${s.source})`)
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
        case "send": {
          const jsonArg = args.find((a) => !a.startsWith("--"));
          const nameArg = (() => {
            const idx = args.indexOf("--name");
            return idx >= 0 ? args[idx + 1] : undefined;
          })();

          let jsonStr: string;
          if (jsonArg && jsonArg !== "--name") {
            const { readFileSync } = await import("node:fs");
            jsonStr = readFileSync(jsonArg, "utf-8");
          } else {
            const { stdin } = await import("node:process");
            const chunks: Buffer[] = [];
            for await (const chunk of stdin) chunks.push(chunk);
            jsonStr = Buffer.concat(chunks).toString("utf-8");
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

          let surfaceId = "";
          for (const msg of messages) {
            surfaceId = msg.createSurface?.surfaceId || msg.surfaceUpdate?.surfaceId || "";
            if (surfaceId) break;
          }
          if (!surfaceId) {
            return { exitCode: 1, stderr: "No createSurface/surfaceUpdate found in messages." };
          }

          const surface = await upsertSurface({
            id: surfaceId,
            name: nameArg || `Surface ${surfaceId}`,
            messages,
            source: "cli",
          });

          const directive = makeDirective(surface.id);
          return {
            exitCode: 0,
            stdout: `Sent surface "${surface.name}" (${surface.id}) with ${messages.length} messages.\n\nRender inline with:\n${directive}`,
          };
        }
        default:
          return { exitCode: 1, stderr: `Unknown command: ${command}` };
      }
    },
  });

  // ── Cleanup ──────────────────────────────────────────────────────────
  bb.onDispose(() => {
    bb.log.info("disposed");
  });
}
