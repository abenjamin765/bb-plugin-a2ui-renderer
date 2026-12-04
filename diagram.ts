import { z } from "zod";
import { basicCatalog } from "@a2ui/web_core/catalogs/basic/v1";

export const diagramSchema = z.object({
  surfaceId: z.string().regex(/^[\w.-]{1,64}$/),
  title: z.string().min(1).max(120),
  summary: z.string().max(240).optional(),
  kind: z.enum(["architecture", "workflow", "dataflow", "concept", "timeline"]).default("concept"),
  nodes: z.array(z.object({
    id: z.string().regex(/^[\w.-]{1,40}$/),
    label: z.string().min(1).max(80),
    detail: z.string().max(300).optional(),
    group: z.string().max(40).optional(),
    tone: z.enum(["neutral", "accent", "success", "warning", "danger"]).optional(),
  }).strict()).min(2).max(24),
  edges: z.array(z.object({
    from: z.string(), to: z.string(), label: z.string().max(48).optional(),
  }).strict()).max(40),
}).strict();
export type Diagram = z.infer<typeof diagramSchema>;

export function checkDiagram(raw: unknown): { diagram: Diagram } | { error: string } {
  const parsed = diagramSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues.slice(0, 5).map(i => `${i.path.join(".")}: ${i.message}`).join("\n") };
  const diagram = parsed.data;
  const ids = new Set(diagram.nodes.map(n => n.id));
  if (ids.size !== diagram.nodes.length) return { error: "Node ids must be unique." };
  for (const edge of diagram.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) return { error: `Edge ${edge.from} → ${edge.to} references a missing node.` };
    if (edge.from === edge.to) return { error: `Edge ${edge.from} → ${edge.to} points to itself.` };
  }
  return { diagram };
}

export function buildDiagramMessages(d: Diagram) {
  return [
    { version: "1.0", createSurface: { surfaceId: d.surfaceId, catalogId: basicCatalog.id } },
    { version: "1.0", updateComponents: { surfaceId: d.surfaceId, components: [
      { id: "root", component: "Diagram", title: d.title, summary: d.summary, kind: d.kind, nodes: d.nodes, edges: d.edges },
    ] } },
    { version: "1.0", updateDataModel: { surfaceId: d.surfaceId, path: "/", value: {} } },
  ];
}
