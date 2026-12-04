import { useMemo, useState } from "react";
import type { Diagram } from "./diagram";

type Node = Diagram["nodes"][number];
const colors: Record<string, string> = {
  neutral: "#64748b", accent: "#6366f1", success: "#10b981", warning: "#f59e0b", danger: "#f43f5e",
};
const WIDTH = 196, HEIGHT = 92, GAP_X = 92, GAP_Y = 48, PAD = 36;

function placeNodes(nodes: Node[], edges: Diagram["edges"]) {
  // Longest upstream path gives stable columns. Back edges close loops without
  // pushing every node in a cycle into a new column.
  const ranks = new Map<string, number>();
  const visiting = new Set<string>();
  function rank(id: string): number {
    if (ranks.has(id)) return ranks.get(id)!;
    if (visiting.has(id)) return 0;
    visiting.add(id);
    const parents = edges.filter(e => e.to === id).map(e => e.from).filter(from => !visiting.has(from));
    const value = parents.length ? Math.max(...parents.map(rank)) + 1 : 0;
    visiting.delete(id);
    ranks.set(id, value);
    return value;
  }
  nodes.forEach(n => rank(n.id));
  const columns = new Map<number, Node[]>();
  for (const n of nodes) {
    const rank = ranks.get(n.id) ?? 0;
    columns.set(rank, [...(columns.get(rank) ?? []), n]);
  }
  const ordered = [...columns.entries()].sort(([a], [b]) => a - b);
  const maxRows = Math.max(...ordered.map(([, group]) => group.length));
  const positions = new Map<string, { x: number; y: number }>();
  ordered.forEach(([, group], col) => group.forEach((n, row) => positions.set(n.id, {
    x: PAD + col * (WIDTH + GAP_X),
    y: PAD + ((maxRows - group.length) * (HEIGHT + GAP_Y)) / 2 + row * (HEIGHT + GAP_Y),
  })));
  return { positions, width: PAD * 2 + ordered.length * WIDTH + (ordered.length - 1) * GAP_X,
    height: PAD * 2 + maxRows * HEIGHT + (maxRows - 1) * GAP_Y };
}

export function DiagramView({ diagram }: { diagram: Diagram }) {
  const [selected, setSelected] = useState<string | null>(null);
  const layout = useMemo(() => placeNodes(diagram.nodes, diagram.edges), [diagram.nodes, diagram.edges]);
  const active = diagram.nodes.find(n => n.id === selected);
  const connected = new Set(diagram.edges.filter(e => e.from === selected || e.to === selected).flatMap(e => [e.from, e.to]));
  return <section className="bb-diagram" aria-label={diagram.title}>
    <div className="bb-diagram-head"><div><span className="bb-diagram-eyebrow">{diagram.kind} / map</span><h3>{diagram.title}</h3>{diagram.summary && <p>{diagram.summary}</p>}</div><span className="bb-diagram-count">{diagram.nodes.length} nodes · {diagram.edges.length} routes</span></div>
    <div className="bb-diagram-scroll"><div className="bb-diagram-canvas" style={{ width: layout.width, height: layout.height }}>
      <svg className="bb-diagram-lines" width={layout.width} height={layout.height} aria-hidden="true">
        <defs><marker id={`arrow-${diagram.surfaceId}`} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M1 1 L7 4 L1 7" fill="none" stroke="currentColor" strokeWidth="1.5"/></marker></defs>
        {diagram.edges.map((e, i) => { const a = layout.positions.get(e.from)!, b = layout.positions.get(e.to)!;
          const x1 = a.x + WIDTH, y1 = a.y + HEIGHT / 2, x2 = b.x, y2 = b.y + HEIGHT / 2;
          const forward = x2 >= x1 + 12;
          const path = forward ? `M${x1},${y1} C${x1 + 44},${y1} ${x2 - 44},${y2} ${x2},${y2}` : `M${x1},${y1} C${x1 + 40},${y1 + 50} ${x2 - 40},${y2 + 50} ${x2},${y2}`;
          const dim = selected && !(e.from === selected || e.to === selected);
          return <g key={i} className={dim ? "dim" : ""}><path d={path} markerEnd={`url(#arrow-${diagram.surfaceId})`} />{e.label && <text x={(x1+x2)/2} y={(y1+y2)/2-9} textAnchor="middle">{e.label}</text>}</g>;
        })}
      </svg>
      {diagram.nodes.map((n, i) => { const pos = layout.positions.get(n.id)!; const dim = selected && n.id !== selected && !connected.has(n.id);
        return <button key={n.id} type="button" className={`bb-diagram-node ${selected === n.id ? "selected" : ""} ${dim ? "dim" : ""}`}
          style={{ left: pos.x, top: pos.y, ["--node-accent" as string]: colors[n.tone ?? "neutral"] }}
          onClick={() => setSelected(selected === n.id ? null : n.id)} aria-pressed={selected === n.id}>
          <span className="bb-diagram-index">{String(i+1).padStart(2,"0")} {n.group && ` / ${n.group}`}</span><strong>{n.label}</strong><span className="bb-diagram-hint">{n.detail ? "Inspect ↗" : "Focus ↗"}</span>
        </button>;
      })}
    </div></div>
    {active && <div className="bb-diagram-detail"><span className="bb-diagram-eyebrow">Focused node / {active.id}</span><strong>{active.label}</strong><p>{active.detail || "Connected routes are highlighted in the map."}</p><button type="button" onClick={() => setSelected(null)}>Clear focus</button></div>}
  </section>;
}

export const DIAGRAM_CSS = `
.bb-diagram{overflow:hidden;border:1px solid var(--border);border-radius:16px;background:var(--background);color:var(--foreground);font-family:var(--font-sans,inherit)}
.bb-diagram-head{display:flex;justify-content:space-between;gap:20px;padding:20px 24px;border-bottom:1px solid var(--border);background:color-mix(in oklab,var(--background) 92%,var(--foreground))}
.bb-diagram-eyebrow,.bb-diagram-count,.bb-diagram-index,.bb-diagram-hint{font:600 10px/1.4 var(--font-mono,monospace);letter-spacing:.09em;text-transform:uppercase;color:var(--muted-foreground)}
.bb-diagram-head h3{font-size:20px;font-weight:650;letter-spacing:-.035em;line-height:1.2;margin:5px 0 0}.bb-diagram-head p{font-size:13px;color:var(--muted-foreground);margin:7px 0 0;max-width:60ch}.bb-diagram-count{white-space:nowrap;padding-top:3px}
.bb-diagram-scroll{overflow:auto;background-image:radial-gradient(color-mix(in oklab,var(--foreground) 12%,transparent) .7px,transparent .7px);background-size:18px 18px;scrollbar-width:thin}
.bb-diagram-canvas{position:relative;min-width:100%;min-height:180px}.bb-diagram-lines{position:absolute;inset:0;overflow:visible;color:var(--muted-foreground);pointer-events:none}.bb-diagram-lines path{fill:none;stroke:currentColor;stroke-width:1.4}.bb-diagram-lines text{fill:var(--muted-foreground);font:10px var(--font-mono,monospace);paint-order:stroke;stroke:var(--background);stroke-width:5px}.bb-diagram-lines .dim{opacity:.17}
.bb-diagram-node{position:absolute;width:196px;height:92px;text-align:left;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:5px;padding:13px 15px;border:1px solid var(--border);border-left:3px solid var(--node-accent);border-radius:9px;background:var(--background);color:var(--foreground);box-shadow:0 4px 18px color-mix(in oklab,var(--foreground) 7%,transparent);cursor:pointer;transition:opacity .15s,border-color .15s,transform .15s}.bb-diagram-node:hover{transform:translateY(-2px);border-color:var(--node-accent)}.bb-diagram-node:focus-visible{outline:2px solid var(--node-accent);outline-offset:2px}.bb-diagram-node.selected{border-color:var(--node-accent);box-shadow:0 0 0 2px color-mix(in oklab,var(--node-accent) 25%,transparent)}.bb-diagram-node.dim{opacity:.35}.bb-diagram-node strong{font-size:14px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}.bb-diagram-hint{font-size:9px;opacity:.7}
.bb-diagram-detail{padding:14px 24px;border-top:1px solid var(--border);display:grid;grid-template-columns:1fr auto;gap:4px 16px}.bb-diagram-detail .bb-diagram-eyebrow{grid-column:1/-1}.bb-diagram-detail strong{font-size:14px}.bb-diagram-detail p{grid-column:1;margin:0;color:var(--muted-foreground);font-size:12px}.bb-diagram-detail button{grid-column:2;grid-row:2/4;align-self:center;border:1px solid var(--border);border-radius:6px;padding:5px 9px;font-size:11px}
@media(max-width:650px){.bb-diagram-head{padding:15px;display:block}.bb-diagram-count{display:block;margin-top:9px}.bb-diagram-detail{padding:12px 15px}}
`;
