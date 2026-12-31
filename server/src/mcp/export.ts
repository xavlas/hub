// `kanopai export` (section 9): reads the graphs through the read layer and writes the gzip NDJSON format
// kanopai-export/1, which `kanopai import` replays as submissions on another instance.
// Each graph section is first streamed to a temporary file, because its graph line (written before its items)
// carries the shared evidence that only the items reveal; memory stays bounded by one page.
import { once } from "node:events";
import { createReadStream, createWriteStream, type WriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import neo4j from "neo4j-driver";
import {
  ANCHORS_GRAPH_ID,
  type AttrValue,
  type DeltaItem,
  type EvidenceInput,
  type EvidenceSpec,
  type ImportedOrigin,
  type LinkState,
  type LinkStateCause,
  type Perimeter,
  type PrincipalKind,
  REL_TYPE,
  RELATION_CLASSES,
  RESERVED_PROPERTIES,
  type Ref,
  type UpsertLinkItem,
  type UpsertNodeItem,
} from "../contract/index.ts";
import type { Catalog } from "../ontology/index.ts";
import { runRead, type Store } from "../store/index.ts";
import type { Runner } from "./doctor.ts";
import { log } from "./log.ts";

export const EXPORT_FORMAT = "kanopai-export/1";
export const EXPORT_PAGE = 5000;

export interface ExportedGraph {
  id: string;
  ontology: string;
  owner: string;
  scope: string[];
  perimeter: Perimeter | null;
  version: number;
}
export interface ExportHeaderLine {
  kind: "export";
  format: typeof EXPORT_FORMAT;
  instance: string;
  exported_at: string;
  selection: { graphs?: string[]; anchor?: string };
  catalog: string[];
}
export interface ExportGraphLine {
  kind: "graph";
  graph: ExportedGraph;
  evidence_catalog: Record<string, EvidenceSpec>;
}
export interface ExportItemLine {
  kind: "item";
  graph: string;
  item: DeltaItem;
}
/**
 * A link whose state a submission cannot carry (VISION 4.3): orphaned, derived, or with a retired endpoint.
 * The import replays links as new assertions, so it would write them intact; these lines make that loss explicit.
 */
export interface ExportLinkStateLine {
  kind: "link_state";
  graph: string;
  link: { key: string; type: string; source: Ref; target: Ref };
  link_state: LinkState;
  source_state: LinkState;
  target_state: LinkState;
  source_state_cause?: LinkStateCause;
  target_state_cause?: LinkStateCause;
  derived_to?: { source?: Ref; target?: Ref };
  /** true: the link is also an item of the file and the import writes it intact; false: an endpoint is retired, the link is not in the file. */
  replayed: boolean;
}
export interface ExportEndLine {
  kind: "end";
  graphs: number;
  items: number;
  link_states: number;
}
export type ExportLine = ExportHeaderLine | ExportGraphLine | ExportItemLine | ExportLinkStateLine | ExportEndLine;

type Props = Record<string, unknown>;
const RESERVED: ReadonlySet<string> = new Set(RESERVED_PROPERTIES);
/** Principal kind assumed when the original submission is not on this instance: the narrowest default families. */
export const FALLBACK_PRINCIPAL_KIND: PrincipalKind = "tool";

function s(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" ? v : undefined;
}

export function ontologyRef(props: Props): string {
  const name = String(props.ontology ?? "");
  if (name.includes("@")) return name;
  return `${name}@${String(props.ontology_version ?? "")}`;
}

export function graphOf(props: Props): ExportedGraph {
  const covers = s(props.perimeter_covers);
  let perimeter: Perimeter | null = null;
  if (covers !== undefined) {
    perimeter = { covers, coverage: props.coverage === "partial" ? "partial" : "complete" };
    const excludes = props.perimeter_excludes;
    if (Array.isArray(excludes) && excludes.length > 0) perimeter.excludes = excludes.map(String);
    const depth = s(props.perimeter_depth);
    if (depth !== undefined) perimeter.depth = depth;
  }
  return {
    id: String(props.id),
    ontology: ontologyRef(props),
    owner: String(props.owner ?? ""),
    scope: Array.isArray(props.scope) ? props.scope.map(String) : [],
    perimeter,
    version: Number(props.version ?? 0),
  };
}

/** Ontology attributes: every property that is neither reserved nor internal. */
export function attributesOf(props: Props): Record<string, AttrValue> {
  const out: Record<string, AttrValue> = {};
  for (const [k, v] of Object.entries(props)) {
    if (RESERVED.has(k) || k.startsWith("_") || v === null || v === undefined) continue;
    out[k] = v as AttrValue;
  }
  return out;
}

/** The evidence as its producer declared it (declared family, declared target). */
export function evidenceSpecOf(e: Props): EvidenceSpec {
  let target: EvidenceSpec["target"] | undefined;
  if (typeof e.target_ref === "string") {
    try {
      target = JSON.parse(e.target_ref) as EvidenceSpec["target"];
    } catch {
      target = undefined;
    }
  }
  if (target === undefined) {
    if (e.target_kind === "uri") {
      target = { uri: String(e.target_uri ?? "") };
      const section = s(e.section);
      if (section !== undefined) target.section = section;
    } else {
      target = { element: { id: String(e.target_element_id ?? "") } };
    }
  }
  const spec: EvidenceSpec = {
    family: (e.declared_family ?? e.family) as EvidenceSpec["family"],
    polarity: e.polarity === "contradicts" ? "contradicts" : "supports",
    target,
  };
  const citation = s(e.citation);
  if (citation !== undefined) spec.citation = citation;
  const note = s(e.note);
  if (note !== undefined) spec.note = note;
  if (Array.isArray(e.overrules) && e.overrules.length > 0) spec.overrules = e.overrules.map(String);
  // Who deposited it: the target checks the declared family against that principal's rights, not the importer's.
  const principal = s(e.principal);
  if (principal !== undefined) spec.deposited_by = { principal, team: s(e.team) ?? "" };
  return spec;
}

export function originOf(props: Props, kind: PrincipalKind, instance: string): ImportedOrigin {
  const origin: ImportedOrigin = {
    principal: String(props.origin_principal ?? ""),
    principal_kind: kind,
    team: String(props.origin_team ?? ""),
    submission_id: String(props.origin_submission ?? ""),
    at: String(props.created_at ?? ""),
    instance: s(props.origin_imported_from) ?? instance,
  };
  const person = s(props.origin_person);
  if (person !== undefined) origin.person = person;
  const tool = s(props.origin_tool);
  if (tool !== undefined) origin.tool = tool;
  const toolVersion = s(props.origin_tool_version);
  if (toolVersion !== undefined) origin.tool_version = toolVersion;
  return origin;
}

/** Endpoint by natural key, never by id: {key} in the link's graph, {anchor} in graph anchors, else {key, graph}. */
export function endpointRef(endGraph: string, endKey: string, linkGraph: string): Ref {
  if (endGraph === linkGraph) return { key: endKey };
  if (endGraph === ANCHORS_GRAPH_ID) return { anchor: endKey };
  return { key: endKey, graph: endGraph };
}

interface ItemContext {
  evidence: Map<string, Props>;
  kinds: Map<string, PrincipalKind>;
  instance: string;
  /** Shared evidence met so far in this graph section, by evidence id. */
  shared: Map<string, EvidenceSpec>;
}

function evidenceOf(props: Props, c: ItemContext): EvidenceInput[] {
  const ids = Array.isArray(props.evidence_ids) ? props.evidence_ids.map(String) : [];
  const out: EvidenceInput[] = [];
  for (const id of ids) {
    const e = c.evidence.get(id);
    if (e === undefined) continue;
    if (e.shared === true) {
      if (!c.shared.has(id)) c.shared.set(id, evidenceSpecOf(e));
      out.push({ ref: id });
    } else {
      out.push(evidenceSpecOf(e));
    }
  }
  return out;
}

function gapOf(props: Props): UpsertNodeItem["gap"] {
  if (props.declared_gap !== true) return undefined;
  const gap: NonNullable<UpsertNodeItem["gap"]> = { reason: (s(props.gap_reason) ?? "other") as never };
  const detail = s(props.gap_detail);
  if (detail !== undefined) gap.detail = detail;
  return gap;
}

function kindOf(props: Props, c: ItemContext): PrincipalKind {
  return c.kinds.get(String(props.origin_submission ?? "")) ?? FALLBACK_PRINCIPAL_KIND;
}

export function nodeItem(props: Props, c: ItemContext, labelAttribute: string | undefined): UpsertNodeItem {
  const item: UpsertNodeItem = {
    op: "upsert_node",
    key: String(props.natural_key),
    type: String(props.type),
    evidence: evidenceOf(props, c),
    origin: originOf(props, kindOf(props, c), c.instance),
  };
  const attributes = attributesOf(props);
  const label = s(props.label);
  const derivedLabel = labelAttribute === undefined ? undefined : attributes[labelAttribute];
  if (label !== undefined && label !== item.key && label !== derivedLabel) item.label = label;
  const anchorRef = s(props.anchor_ref);
  if (anchorRef !== undefined) item.anchor_ref = anchorRef;
  if (Object.keys(attributes).length > 0) item.attributes = attributes;
  const gap = gapOf(props);
  if (gap !== undefined) item.gap = gap;
  if (Array.isArray(props.previous_keys) && props.previous_keys.length > 0) {
    item.previous_keys = props.previous_keys.map(String);
  }
  return item;
}

export interface LinkRow {
  r: Props;
  sg: string;
  sk: string;
  tg: string;
  tk: string;
}

export function linkItem(row: LinkRow, c: ItemContext): UpsertLinkItem {
  const props = row.r;
  const graph = String(props.graph_id);
  const item: UpsertLinkItem = {
    op: "upsert_link",
    key: String(props.natural_key),
    type: String(props.link_type),
    source: endpointRef(row.sg, row.sk, graph),
    target: endpointRef(row.tg, row.tk, graph),
    evidence: evidenceOf(props, c),
    origin: originOf(props, kindOf(props, c), c.instance),
  };
  const attributes = attributesOf(props);
  if (Object.keys(attributes).length > 0) item.attributes = attributes;
  const gap = gapOf(props);
  if (gap !== undefined) item.gap = gap;
  return item;
}

export interface ExportDeps {
  run: Runner;
  catalog: Catalog;
  instance: string;
  now?: () => Date;
  pageSize?: number;
}

interface Section {
  graph: ExportedGraph;
  file: string;
  items: number;
  linkStates: number;
  shared: Map<string, EvidenceSpec>;
  /** Other exported graphs this one links to. */
  deps: Set<string>;
}

function chunks<T>(values: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}

async function writeLine(ws: WriteStream, value: unknown): Promise<void> {
  if (!ws.write(`${JSON.stringify(value)}\n`)) await once(ws, "drain");
}

class SectionWriter {
  readonly section: Section;
  readonly evidence = new Map<string, Props>();
  readonly kinds = new Map<string, PrincipalKind>();
  readonly anchorKeys = new Set<string>();
  skippedRetiredEndpoint = 0;
  replayedDerived = 0;
  externalEndpoint = 0;
  private readonly ws: WriteStream;
  private readonly d: ExportDeps;
  private readonly exported: ReadonlySet<string>;

  constructor(d: ExportDeps, graph: ExportedGraph, file: string, exported: ReadonlySet<string>) {
    this.d = d;
    this.exported = exported;
    this.section = { graph, file, items: 0, linkStates: 0, shared: new Map(), deps: new Set() };
    this.ws = createWriteStream(file);
  }

  private context(): ItemContext {
    return { evidence: this.evidence, kinds: this.kinds, instance: this.d.instance, shared: this.section.shared };
  }

  /** Loads the evidence and the original principal kinds a page of elements needs. */
  private async prepare(elements: readonly Props[]): Promise<void> {
    this.evidence.clear();
    const evidenceIds = new Set<string>();
    const submissions = new Set<string>();
    for (const p of elements) {
      if (Array.isArray(p.evidence_ids)) for (const id of p.evidence_ids) evidenceIds.add(String(id));
      const sub = s(p.origin_submission);
      if (sub !== undefined && !this.kinds.has(sub)) submissions.add(sub);
    }
    for (const ids of chunks([...evidenceIds], EXPORT_PAGE)) {
      const rows = await this.d.run("MATCH (e:Evidence) WHERE e.id IN $ids RETURN e AS e", { ids });
      for (const row of rows) {
        const e = row.e as Props;
        this.evidence.set(String(e.id), e);
      }
    }
    for (const ids of chunks([...submissions], EXPORT_PAGE)) {
      const rows = await this.d.run(
        "MATCH (s:Submission) WHERE s.id IN $ids RETURN s.id AS id, s.principal_kind AS kind",
        { ids },
      );
      for (const row of rows) this.kinds.set(String(row.id), (row.kind ?? FALLBACK_PRINCIPAL_KIND) as PrincipalKind);
    }
  }

  private labelAttribute(props: Props): string | undefined {
    try {
      const [name, version] = ontologyRef(props).split("@");
      return this.d.catalog.get(name ?? "", version).node_types[String(props.type)]?.label_attribute;
    } catch {
      return undefined;
    }
  }

  async nodes(rows: readonly Props[]): Promise<void> {
    await this.prepare(rows);
    const c = this.context();
    for (const props of rows) {
      const item = nodeItem(props, c, this.labelAttribute(props));
      if (item.anchor_ref !== undefined) this.anchorKeys.add(item.anchor_ref);
      await writeLine(this.ws, { kind: "item", graph: this.section.graph.id, item } satisfies ExportItemLine);
      this.section.items += 1;
    }
  }

  /** Natural keys of the successors that derived links point to, by node id. */
  private async successors(rows: readonly LinkRow[]): Promise<Map<string, { g: string; k: string }>> {
    const ids = new Set<string>();
    for (const { r } of rows) {
      for (const v of [r.source_derived_to, r.target_derived_to]) if (typeof v === "string" && v !== "") ids.add(v);
    }
    const out = new Map<string, { g: string; k: string }>();
    for (const part of chunks([...ids], EXPORT_PAGE)) {
      const found = await this.d.run(
        "MATCH (n:Node) WHERE n.id IN $ids RETURN n.id AS id, n.graph_id AS g, n.natural_key AS k",
        { ids: part },
      );
      for (const row of found) out.set(String(row.id), { g: String(row.g), k: String(row.k) });
    }
    return out;
  }

  private async linkState(row: LinkRow, replayed: boolean, successors: Map<string, { g: string; k: string }>) {
    const r = row.r;
    const own = this.section.graph.id;
    const line: ExportLinkStateLine = {
      kind: "link_state",
      graph: own,
      link: {
        key: String(r.natural_key),
        type: String(r.link_type),
        source: endpointRef(row.sg, row.sk, own),
        target: endpointRef(row.tg, row.tk, own),
      },
      link_state: (s(r.link_state) ?? (replayed ? "intact" : "orphaned")) as LinkState,
      source_state: (s(r.source_state) ?? "intact") as LinkState,
      target_state: (s(r.target_state) ?? "intact") as LinkState,
      replayed,
    };
    const sourceCause = s(r.source_state_cause);
    if (sourceCause !== undefined) line.source_state_cause = sourceCause as LinkStateCause;
    const targetCause = s(r.target_state_cause);
    if (targetCause !== undefined) line.target_state_cause = targetCause as LinkStateCause;
    const derivedTo: NonNullable<ExportLinkStateLine["derived_to"]> = {};
    for (const end of ["source", "target"] as const) {
      const id = s(r[`${end}_derived_to`]);
      if (id === undefined) continue;
      const to = successors.get(id);
      derivedTo[end] = to === undefined ? { id } : endpointRef(to.g, to.k, own);
    }
    if (Object.keys(derivedTo).length > 0) line.derived_to = derivedTo;
    await writeLine(this.ws, line);
    this.section.linkStates += 1;
  }

  async links(rows: readonly (LinkRow & { sr: unknown; tr: unknown })[]): Promise<void> {
    await this.prepare(rows.map((r) => r.r));
    const c = this.context();
    const own = this.section.graph.id;
    const successors = await this.successors(rows.filter((row) => !isIntact(row)));
    for (const row of rows) {
      // A link to a retired node cannot be replayed (the import would reject it): only its state line is written.
      if (row.sr === true || row.tr === true) {
        this.skippedRetiredEndpoint += 1;
        await this.linkState(row, false, successors);
        continue;
      }
      for (const g of [row.sg, row.tg]) {
        if (g === own) continue;
        if (g === ANCHORS_GRAPH_ID) continue;
        if (this.exported.has(g)) this.section.deps.add(g);
        else this.externalEndpoint += 1;
      }
      if (row.sg === ANCHORS_GRAPH_ID) this.anchorKeys.add(row.sk);
      if (row.tg === ANCHORS_GRAPH_ID) this.anchorKeys.add(row.tk);
      const item = linkItem(row, c);
      await writeLine(this.ws, { kind: "item", graph: own, item } satisfies ExportItemLine);
      this.section.items += 1;
      if (!isIntact(row)) {
        this.replayedDerived += 1;
        await this.linkState(row, true, successors);
      }
    }
  }

  async close(): Promise<Section> {
    this.ws.end();
    await once(this.ws, "close");
    const id = this.section.graph.id;
    if (this.skippedRetiredEndpoint > 0) {
      log("warn", "export: links whose endpoint is retired are not exported as items, only as link_state lines", {
        graph: id,
        links: this.skippedRetiredEndpoint,
      });
    }
    if (this.replayedDerived > 0) {
      log("warn", "export: derived links are exported, but an import writes them intact (see their link_state lines)", {
        graph: id,
        links: this.replayedDerived,
      });
    }
    if (this.externalEndpoint > 0) {
      log("warn", "export: links point to graphs outside the export; the target must already hold them", {
        graph: id,
        links: this.externalEndpoint,
      });
    }
    return this.section;
  }
}

function isIntact(row: LinkRow & { sr: unknown; tr: unknown }): boolean {
  if (row.sr === true || row.tr === true) return false;
  const state = row.r.link_state;
  return state === undefined || state === null || state === "intact";
}

const LINK_RETURN =
  "RETURN r AS r, s.graph_id AS sg, s.natural_key AS sk, s.retired AS sr, t.graph_id AS tg, t.natural_key AS tk, t.retired AS tr";

async function streamGraph(d: ExportDeps, w: SectionWriter, graphId: string): Promise<void> {
  // LIMIT gets a driver Integer: the driver sends a plain JS number as a float, which Cypher rejects there.
  // The hints keep every page an index seek: plans flip to label scans while statistics are stale (DESIGN 2.3). The
  // indexes end with id and ORDER BY names all their properties, so a page reads its rows in index order and stops at
  // LIMIT instead of sorting the rest of the graph at every page.
  const size = d.pageSize ?? EXPORT_PAGE;
  let after = "";
  for (;;) {
    const rows = await d.run(
      "MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, retired, id) WHERE n.graph_id = $g AND n.retired = false AND n.id > $after RETURN n AS n ORDER BY n.graph_id, n.retired, n.id LIMIT $limit",
      { g: graphId, after, limit: neo4j.int(size) },
    );
    if (rows.length === 0) break;
    await w.nodes(rows.map((r) => r.n as Props));
    after = String(((rows[rows.length - 1] as Props).n as Props).id);
    if (rows.length < size) break;
  }
  for (const cls of RELATION_CLASSES) {
    after = "";
    for (;;) {
      const rows = await d.run(
        `MATCH (s)-[r:${REL_TYPE[cls]}]->(t) USING INDEX SEEK r:${REL_TYPE[cls]}(graph_id, retired, id) WHERE r.graph_id = $g AND r.retired = false AND r.id > $after ${LINK_RETURN} ORDER BY r.graph_id, r.retired, r.id LIMIT $limit`,
        { g: graphId, after, limit: neo4j.int(size) },
      );
      if (rows.length === 0) break;
      await w.links(rows as unknown as (LinkRow & { sr: unknown; tr: unknown })[]);
      after = String(((rows[rows.length - 1] as Props).r as Props).id);
      if (rows.length < size) break;
    }
  }
}

/** The anchors referenced by the exported graphs, and the links of graph anchors between them. */
async function streamAnchors(d: ExportDeps, w: SectionWriter, keys: readonly string[]): Promise<void> {
  const sorted = [...keys].sort();
  for (const part of chunks(sorted, d.pageSize ?? EXPORT_PAGE)) {
    const rows = await d.run(
      "MATCH (n:Node) WHERE n.graph_id = $g AND n.natural_key IN $keys AND n.retired = false RETURN n AS n ORDER BY n.id",
      { g: ANCHORS_GRAPH_ID, keys: part },
    );
    await w.nodes(rows.map((r) => r.n as Props));
  }
  for (const cls of RELATION_CLASSES) {
    const rows = await d.run(
      `MATCH (s:Node)-[r:${REL_TYPE[cls]}]->(t:Node) WHERE r.graph_id = $g AND r.retired = false AND s.graph_id = $g AND t.graph_id = $g AND s.natural_key IN $keys AND t.natural_key IN $keys ${LINK_RETURN} ORDER BY r.id`,
      { g: ANCHORS_GRAPH_ID, keys: sorted },
    );
    await w.links(rows as unknown as (LinkRow & { sr: unknown; tr: unknown })[]);
  }
}

async function loadGraphs(run: Runner, ids: readonly string[]): Promise<Map<string, ExportedGraph>> {
  const rows = await run("MATCH (g:Graph) WHERE g.id IN $ids RETURN g AS g ORDER BY g.id", { ids: [...ids] });
  const out = new Map<string, ExportedGraph>();
  for (const row of rows) {
    const g = graphOf(row.g as Props);
    out.set(g.id, g);
  }
  return out;
}

/** Kahn's algorithm: a graph comes after the graphs it links to; ties and cycles in id order. */
export function dependencyOrder(sections: readonly { id: string; deps: ReadonlySet<string> }[]): string[] {
  const pending = new Map(sections.map((x) => [x.id, new Set([...x.deps].filter((d) => d !== x.id))]));
  const ids = new Set(pending.keys());
  for (const deps of pending.values()) for (const d of [...deps]) if (!ids.has(d)) deps.delete(d);
  const order: string[] = [];
  while (pending.size > 0) {
    const ready = [...pending.entries()].filter(([, deps]) => deps.size === 0).map(([id]) => id);
    const next = ready.length > 0 ? ready.sort() : [[...pending.keys()].sort()[0] as string];
    if (ready.length === 0)
      log("warn", "export: cyclic dependency between graphs, kept in id order", { graph: next[0] });
    for (const id of next) {
      order.push(id);
      pending.delete(id);
      for (const deps of pending.values()) deps.delete(id);
    }
  }
  return order;
}

async function selectGraphIds(
  run: Runner,
  selection: { graphs?: readonly string[]; anchor?: string },
): Promise<{ ids: string[]; allAnchors: boolean; anchor: string | null }> {
  const hasGraphs = selection.graphs !== undefined && selection.graphs.length > 0;
  const hasAnchor = selection.anchor !== undefined && selection.anchor !== "";
  if (hasGraphs === hasAnchor) throw new Error("export needs either --graph <id>... or --anchor <anchor_id>");
  if (hasGraphs) {
    const ids = [...new Set(selection.graphs)];
    return { ids: ids.filter((g) => g !== ANCHORS_GRAPH_ID), allAnchors: ids.includes(ANCHORS_GRAPH_ID), anchor: null };
  }
  const anchor = selection.anchor as string;
  const scoped = await run("MATCH (g:Graph) WHERE $anchor IN g.scope RETURN g.id AS id", { anchor });
  const anchored = await run(
    "MATCH (n:Node) WHERE n.anchor_ref = $anchor AND n.retired = false RETURN DISTINCT n.graph_id AS id",
    { anchor },
  );
  const ids = new Set([...scoped, ...anchored].map((r) => String(r.id)));
  ids.delete(ANCHORS_GRAPH_ID);
  return { ids: [...ids].sort(), allAnchors: false, anchor };
}

export async function exportWith(
  d: ExportDeps,
  selection: { graphs?: readonly string[]; anchor?: string },
  outFile: string,
): Promise<{ graphs: number; items: number }> {
  const chosen = await selectGraphIds(d.run, selection);
  const wanted = chosen.allAnchors ? [...chosen.ids, ANCHORS_GRAPH_ID] : chosen.ids;
  const graphs = await loadGraphs(d.run, wanted);
  const missing = wanted.filter((g) => !graphs.has(g));
  if (missing.length > 0) throw new Error(`unknown graph(s): ${missing.join(", ")}`);
  const exported = new Set(chosen.ids);
  const tmp = await mkdtemp(join(tmpdir(), "kanopai-export-"));
  try {
    const sections: Section[] = [];
    const anchorKeys = new Set<string>(chosen.anchor === null ? [] : [chosen.anchor]);
    let n = 0;
    for (const id of chosen.ids) {
      const graph = graphs.get(id) as ExportedGraph;
      for (const a of graph.scope) anchorKeys.add(a);
      const w = new SectionWriter(d, graph, join(tmp, `${n++}.ndjson`), exported);
      await streamGraph(d, w, id);
      for (const a of w.anchorKeys) anchorKeys.add(a);
      sections.push(await w.close());
    }
    let anchorsSection: Section | null = null;
    const anchorsGraph = chosen.allAnchors
      ? (graphs.get(ANCHORS_GRAPH_ID) as ExportedGraph)
      : (await loadGraphs(d.run, [ANCHORS_GRAPH_ID])).get(ANCHORS_GRAPH_ID);
    if (anchorsGraph !== undefined && (chosen.allAnchors || anchorKeys.size > 0)) {
      const w = new SectionWriter(d, anchorsGraph, join(tmp, "anchors.ndjson"), exported);
      if (chosen.allAnchors) await streamGraph(d, w, ANCHORS_GRAPH_ID);
      else await streamAnchors(d, w, [...anchorKeys]);
      anchorsSection = await w.close();
    }
    if (sections.length === 0 && (anchorsSection === null || anchorsSection.items === 0)) {
      throw new Error(`nothing to export for ${chosen.anchor === null ? "this selection" : `anchor ${chosen.anchor}`}`);
    }
    const order = dependencyOrder(sections.map((x) => ({ id: x.graph.id, deps: x.deps })));
    const byId = new Map(sections.map((x) => [x.graph.id, x]));
    const ordered = [
      ...(anchorsSection === null ? [] : [anchorsSection]),
      ...order.map((id) => byId.get(id) as Section),
    ];
    const items = ordered.reduce((sum, x) => sum + x.items, 0);
    const linkStates = ordered.reduce((sum, x) => sum + x.linkStates, 0);
    const header: ExportHeaderLine = {
      kind: "export",
      format: EXPORT_FORMAT,
      instance: d.instance,
      exported_at: (d.now?.() ?? new Date()).toISOString(),
      selection: chosen.anchor === null ? { graphs: [...wanted] } : { anchor: chosen.anchor },
      catalog: [...new Set(ordered.map((x) => x.graph.ontology))].sort(),
    };
    async function* lines(): AsyncGenerator<string> {
      yield `${JSON.stringify(header)}\n`;
      for (const x of ordered) {
        const graphLine: ExportGraphLine = {
          kind: "graph",
          graph: x.graph,
          evidence_catalog: Object.fromEntries([...x.shared.entries()].sort(([a], [b]) => (a < b ? -1 : 1))),
        };
        yield `${JSON.stringify(graphLine)}\n`;
        const rl = createInterface({ input: createReadStream(x.file), crlfDelay: Number.POSITIVE_INFINITY });
        for await (const line of rl) if (line !== "") yield `${line}\n`;
      }
      const end: ExportEndLine = { kind: "end", graphs: ordered.length, items, link_states: linkStates };
      yield `${JSON.stringify(end)}\n`;
    }
    await pipeline(lines(), createGzip(), createWriteStream(outFile));
    return { graphs: ordered.length, items };
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

export function exportGraphs(
  d: { store: Store; catalog: Catalog; instance: string },
  selection: { graphs?: readonly string[]; anchor?: string },
  outFile: string,
): Promise<{ graphs: number; items: number }> {
  return exportWith(
    { run: (query, params) => runRead(d.store, "layer", query, params), catalog: d.catalog, instance: d.instance },
    selection,
    outFile,
  );
}
