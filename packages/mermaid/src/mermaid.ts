// The conversion of a view result to a Mermaid flowchart LR. The input types are structural (the shape of the hub's
// ViewElementRef and ViewCell), so the package depends on nothing.
export interface MermaidRef {
  id: string;
  kind: "node" | "link";
  /** Node type, or link type for a link. */
  type: string;
  natural_key: string;
  label: string;
  source_id: string | null;
  target_id: string | null;
}

export type MermaidCell =
  | null
  | boolean
  | number
  | string
  | MermaidCell[]
  | MermaidRef
  | { [key: string]: MermaidCell };

export interface MermaidResult {
  /** paths: the rows, whose cells hold element references. */
  rows?: readonly (readonly MermaidCell[])[];
  /** map (and paths, when the hub sent them): the elements of the result. */
  nodes?: readonly MermaidRef[];
  links?: readonly MermaidRef[];
}

export interface MermaidOptions {
  /** The natural key (or kernel id) of the element to stand out, usually the rule asked about. */
  highlight?: string;
}

export const ELEMENT_CLASSES = [
  "rule",
  "screen",
  "entry_point",
  "transaction",
  "step",
  "check",
  "code",
  "table",
  "column",
  "other",
] as const;
export type ElementClass = (typeof ELEMENT_CLASSES)[number];

const CLASS_OF: Record<string, ElementClass> = {
  business_rule: "rule",
  rule: "rule",
  screen: "screen",
  entry_point: "entry_point",
  transaction: "transaction",
  step: "step",
  check: "check",
  class: "code",
  method: "code",
  function: "code",
  file: "code",
  module: "code",
  procedure: "code",
  package: "code",
  package_body: "code",
  trigger: "code",
  sql_file: "code",
  table: "table",
  materialized_view: "table",
  column: "column",
};

const STYLES: Record<ElementClass | "highlight", string> = {
  rule: "fill:#fff4d6,stroke:#b7791f,color:#1a1a1a",
  screen: "fill:#e0f0ff,stroke:#2b6cb0,color:#1a1a1a",
  entry_point: "fill:#e6ffed,stroke:#2f855a,color:#1a1a1a",
  transaction: "fill:#f3e8ff,stroke:#6b46c1,color:#1a1a1a",
  step: "fill:#f3e8ff,stroke:#6b46c1,color:#1a1a1a",
  check: "fill:#ffe9e0,stroke:#c05621,color:#1a1a1a",
  code: "fill:#edf2f7,stroke:#4a5568,color:#1a1a1a",
  table: "fill:#e2f7f5,stroke:#2c7a7b,color:#1a1a1a",
  column: "fill:#f0fbfa,stroke:#2c7a7b,color:#1a1a1a",
  other: "fill:#ffffff,stroke:#718096,color:#1a1a1a",
  highlight: "stroke:#e53e3e,stroke-width:4px",
};

export const classOf = (type: string): ElementClass => CLASS_OF[type] ?? "other";

/** A Mermaid identifier from a natural key: "n_" then lowercase letters and digits, other runs as one underscore. */
export function slug(key: string): string {
  return `n_${key
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")}`;
}

/** Mermaid's entity codes inside a quoted label; "#" first, since the codes contain one. */
export function escapeLabel(text: string): string {
  return text
    .replace(/\r\n|\r|\n/g, " ")
    .replaceAll("#", "#35;")
    .replaceAll('"', "#quot;")
    .replaceAll("<", "#lt;")
    .replaceAll(">", "#gt;")
    .replaceAll("&", "#amp;");
}

function isRef(c: MermaidCell): c is MermaidRef {
  return (
    c !== null &&
    typeof c === "object" &&
    !Array.isArray(c) &&
    (c.kind === "node" || c.kind === "link") &&
    typeof c.id === "string" &&
    "natural_key" in c
  );
}

function refsOf(c: MermaidCell): MermaidRef[] {
  if (c === null || typeof c !== "object") return [];
  if (Array.isArray(c)) return c.flatMap(refsOf);
  if (isRef(c)) return [c];
  return Object.values(c).flatMap(refsOf);
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function toMermaid(result: MermaidResult, options: MermaidOptions = {}): string {
  const all = [
    ...(result.nodes ?? []),
    ...(result.links ?? []),
    ...(result.rows ?? []).flatMap((r) => r.flatMap(refsOf)),
  ];
  const byId = new Map<string, MermaidRef>();
  for (const r of all) if (!byId.has(r.id)) byId.set(r.id, r);
  const elements = [...byId.values()];

  const nodes = elements
    .filter((e) => e.kind === "node")
    .sort((a, b) => compare(a.natural_key, b.natural_key) || compare(a.id, b.id));
  const names = new Map<string, string>();
  const used = new Set<string>();
  for (const n of nodes) {
    const base = slug(n.natural_key);
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base}_${i}`;
    used.add(name);
    names.set(n.id, name);
  }

  const edges = elements
    .filter((e) => e.kind === "link" && e.source_id !== null && e.target_id !== null)
    .flatMap((e) => {
      const from = names.get(e.source_id as string);
      const to = names.get(e.target_id as string);
      return from === undefined || to === undefined ? [] : [{ from, to, type: e.type, id: e.id }];
    })
    .sort((a, b) => compare(a.from, b.from) || compare(a.to, b.to) || compare(a.type, b.type) || compare(a.id, b.id));

  const lines = ["flowchart LR"];
  for (const n of nodes) lines.push(`  ${names.get(n.id)}["${escapeLabel(`${n.type}: ${n.label}`)}"]`);
  for (const e of edges) lines.push(`  ${e.from} -->|"${escapeLabel(e.type)}"| ${e.to}`);
  for (const c of ELEMENT_CLASSES) lines.push(`  classDef ${c} ${STYLES[c]}`);
  lines.push(`  classDef highlight ${STYLES.highlight}`);
  for (const c of ELEMENT_CLASSES) {
    const members = nodes.filter((n) => classOf(n.type) === c).map((n) => names.get(n.id));
    if (members.length > 0) lines.push(`  class ${members.join(",")} ${c}`);
  }
  const key = options.highlight;
  if (key !== undefined) {
    const marked = nodes.filter((n) => n.natural_key === key || n.id === key).map((n) => names.get(n.id));
    if (marked.length > 0) lines.push(`  class ${marked.join(",")} highlight`);
  }
  return `${lines.join("\n")}\n`;
}

/** One row of a `diagram` view: an edge between two named nodes, with a label, a count and the kind it is drawn by. */
export interface DiagramRow {
  source: string;
  /** Empty for a row that only names a node (a layer with its element count). */
  target: string;
  label: string;
  count: number | null;
  kind: string;
}

/**
 * The flowchart of a `diagram` view (rows source, target, label, count, kind). Nodes are the distinct names, edges
 * carry "label (count)". A row without target only names its node, with its count when it has one.
 */
export function toMermaidDiagram(rows: readonly DiagramRow[]): string {
  const names = [...new Set(rows.flatMap((r) => (r.target === "" ? [r.source] : [r.source, r.target])))].sort(compare);
  const ids = new Map<string, string>();
  const used = new Set<string>();
  for (const n of names) {
    const base = slug(n);
    let id = base;
    for (let i = 2; used.has(id); i++) id = `${base}_${i}`;
    used.add(id);
    ids.set(n, id);
  }
  const counted = new Map<string, number>();
  for (const r of rows) if (r.target === "" && r.count !== null) counted.set(r.source, r.count);

  const lines = ["flowchart LR"];
  for (const n of names) {
    const c = counted.get(n);
    lines.push(`  ${ids.get(n)}["${escapeLabel(c === undefined ? n : `${n} (${c})`)}"]`);
  }
  const edges = rows
    .filter((r) => r.target !== "")
    .sort(
      (a, b) =>
        compare(a.source, b.source) ||
        compare(a.target, b.target) ||
        compare(a.kind, b.kind) ||
        compare(a.label, b.label),
    );
  for (const e of edges) {
    const text = [e.label, e.count === null ? "" : `(${e.count})`].filter((t) => t !== "").join(" ");
    lines.push(`  ${ids.get(e.source)} -->${text === "" ? "" : `|"${escapeLabel(text)}"|`} ${ids.get(e.target)}`);
  }
  return `${lines.join("\n")}\n`;
}
