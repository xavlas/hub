// Query helpers shared by the read operations. Every query goes through runRead in "layer" mode: the reader
// driver (kanopai_reader) in READ access mode, so the bounded MCP is built on the read layer (VISION 11.2).
import { int } from "neo4j-driver";
import type { Ref, RelationClass } from "../contract/index.ts";
import { ANCHORS_GRAPH_ID, REL_TYPE } from "../contract/index.ts";
import { anchorNodeId, classOfLinkId, isNodeId, KanopaiError, parseAnchorId, refToId } from "../core/index.ts";
import { type AudienceTable, type Catalog, linkClass } from "../ontology/index.ts";
import { runRead, type Store, type StoredElement } from "../store/index.ts";
import type { Language } from "./pending-messages.ts";
import { graphView, type Props, storedLink, storedNode, str } from "./views.ts";

export interface ReadContext {
  store: Store;
  catalog: Catalog;
  /** Default audience per ontology (compose/config/audiences.yaml); resolve with audienceOf. */
  audiences: AudienceTable;
  /** The language of the queue's reasons and actions (KANOPAI_LANGUAGE); absent: DEFAULT_LANGUAGE (en). */
  language?: Language;
}

export type Row = Record<string, unknown>;

export function query(ctx: ReadContext, cypher: string, params: Record<string, unknown> = {}): Promise<Row[]> {
  return runRead(ctx.store, "layer", cypher, params);
}

/** LIMIT and SKIP need a Bolt integer; a JavaScript number is sent as a float. */
export function cypherInt(n: number): ReturnType<typeof int> {
  return int(n);
}

export function props(row: Row, column: string): Props {
  const v = row[column];
  return v !== null && typeof v === "object" ? (v as Props) : {};
}

export interface GraphInfo {
  props: Props;
  view: ReturnType<typeof graphView>;
}

export async function fetchGraphs(ctx: ReadContext, ids: readonly string[]): Promise<Map<string, GraphInfo>> {
  const out = new Map<string, GraphInfo>();
  if (ids.length === 0) return out;
  const rows = await query(ctx, "MATCH (g:Graph) WHERE g.id IN $ids RETURN properties(g) AS g", { ids: [...ids] });
  for (const row of rows) {
    const p = props(row, "g");
    out.set(String(p.id), { props: p, view: graphView(p) });
  }
  return out;
}

export async function fetchGraph(ctx: ReadContext, id: string): Promise<GraphInfo> {
  const g = (await fetchGraphs(ctx, [id])).get(id);
  if (!g) {
    throw new KanopaiError("NOT_FOUND", `graph ${JSON.stringify(id)} does not exist`, "list_graphs lists the graphs.");
  }
  return g;
}

/** Graphs whose scope holds the anchor (Graph is small; the id range keeps the plan on the unique index). */
export async function graphsScopedOn(ctx: ReadContext, anchorId: string): Promise<GraphInfo[]> {
  const rows = await query(
    ctx,
    "MATCH (g:Graph) WHERE g.id >= '' AND $anchor IN g.scope WITH g ORDER BY g.id LIMIT 1000 RETURN properties(g) AS g",
    { anchor: anchorId },
  );
  return rows.map((row) => {
    const p = props(row, "g");
    return { props: p, view: graphView(p) };
  });
}

/** The graphs among ids that are being applied (section 5.8): every read result lists them. */
export async function applyingGraphs(
  ctx: ReadContext,
  ids: Iterable<string>,
  known?: ReadonlyMap<string, GraphInfo>,
): Promise<string[]> {
  const unknown: string[] = [];
  const applying = new Set<string>();
  for (const id of new Set(ids)) {
    if (id === "") continue;
    const g = known?.get(id);
    if (g) {
      if (g.view.state === "applying") applying.add(id);
    } else {
      unknown.push(id);
    }
  }
  if (unknown.length > 0) {
    const rows = await query(ctx, "MATCH (g:Graph) WHERE g.id IN $ids AND g.state = 'applying' RETURN g.id AS id", {
      ids: unknown,
    });
    for (const row of rows) applying.add(String(row.id));
  }
  return [...applying].sort();
}

export function anchorIdValue(anchorId: unknown): string {
  if (typeof anchorId !== "string" || parseAnchorId(anchorId) === null) {
    throw new KanopaiError(
      "INVALID_ARGUMENT",
      `invalid anchor id ${JSON.stringify(anchorId)}`,
      'An anchor id is "<anchor_type>:<slug>", for example "application:pilot"; find_anchors lists them.',
    );
  }
  return anchorId;
}

/** Kernel id of a ref. In reads there is no submission graph, so a ref by key must name its graph. */
export async function resolveRef(ctx: ReadContext, ref: Ref): Promise<string> {
  if (ref === null || typeof ref !== "object") throw new KanopaiError("INVALID_ARGUMENT", "ref is required");
  if ("id" in ref) {
    if (typeof ref.id !== "string" || (!isNodeId(ref.id) && classOfLinkId(ref.id) === null)) {
      throw new KanopaiError("INVALID_ARGUMENT", `${JSON.stringify(ref.id)} is not a kernel id`);
    }
    return ref.id;
  }
  if ("anchor" in ref) return anchorNodeId(anchorIdValue(ref.anchor));
  if (!("key" in ref) || typeof ref.key !== "string" || ref.key === "") {
    throw new KanopaiError("INVALID_ARGUMENT", "a ref is {id}, {anchor} or {key, graph, link_type?}");
  }
  if (typeof ref.graph !== "string" || ref.graph === "") {
    throw new KanopaiError(
      "INVALID_ARGUMENT",
      "a ref by key needs its graph in a read",
      'Give {key, graph} (and link_type for a link), for example {"key": "...", "graph": "technical/pilot"}.',
    );
  }
  let linkClassOf: (graphId: string, linkType: string) => RelationClass = () => {
    throw new KanopaiError("INVALID_ARGUMENT", "a link ref by key needs link_type");
  };
  if (typeof ref.link_type === "string" && ref.link_type !== "") {
    const g = await fetchGraph(ctx, ref.graph);
    const ontology = ctx.catalog.get(g.view.ontology, g.view.ontology_version || undefined);
    linkClassOf = (_graphId, linkType) => linkClass(ontology, linkType);
  }
  return refToId(ref, ref.graph, linkClassOf);
}

export interface Fetched {
  element: StoredElement;
  source?: StoredElement;
  target?: StoredElement;
}

export async function fetchElement(ctx: ReadContext, id: string): Promise<Fetched | null> {
  if (isNodeId(id)) {
    const rows = await query(ctx, "MATCH (n:Node {id: $id}) USING INDEX SEEK n:Node(id) RETURN properties(n) AS n", {
      id,
    });
    const row = rows[0];
    return row ? { element: storedNode(props(row, "n")) } : null;
  }
  const cls = classOfLinkId(id);
  if (cls === null) return null;
  const rows = await query(
    ctx,
    `MATCH (s)-[r:${REL_TYPE[cls]} {id: $id}]->(t) USING INDEX SEEK r:${REL_TYPE[cls]}(id) RETURN properties(r) AS link, properties(s) AS source, properties(t) AS target`,
    { id },
  );
  const row = rows[0];
  if (!row) return null;
  const source = storedNode(props(row, "source"));
  const target = storedNode(props(row, "target"));
  return { element: storedLink(props(row, "link"), REL_TYPE[cls], source.id, target.id), source, target };
}

export async function fetchElementByRef(ctx: ReadContext, ref: Ref): Promise<Fetched> {
  const id = await resolveRef(ctx, ref);
  const found = await fetchElement(ctx, id);
  if (!found) {
    throw new KanopaiError("NOT_FOUND", `element ${id} does not exist`, undefined, { id });
  }
  return found;
}

/** Graph ids touched by elements and their endpoints. */
export function graphIdsOf(elements: Iterable<StoredElement | undefined>): string[] {
  const ids = new Set<string>();
  for (const e of elements) {
    const g = e ? str(e.props, "graph_id") : undefined;
    if (g) ids.add(g);
  }
  return [...ids];
}

export const ANCHORS = ANCHORS_GRAPH_ID;
