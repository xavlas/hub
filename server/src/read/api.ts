// The bounded read operations of section 6.4, except the submission reads (M4); list_pending_decisions is in
// pending.ts, run_view in run-view.ts.
import type {
  ElementView,
  ExistingElement,
  GapReason,
  GraphCounts,
  HistoryEntry,
  NeighbourLink,
  OntologySummary,
  Principal,
  RelationClass,
  Status,
  ToolInputs,
  ToolOutputs,
} from "../contract/index.ts";
import {
  ANCHOR_TYPES,
  AUDIENCES,
  CONFIDENCE_LEVELS,
  EVIDENCE_FAMILIES,
  LIMITS,
  REL_TYPE,
  RELATION_CLASSES,
  STATUSES,
  SUBMISSION_STATUSES,
} from "../contract/index.ts";
import { anchorNodeId, KanopaiError } from "../core/index.ts";
import {
  type AttributeDef,
  type AudienceTable,
  audienceOf,
  type Catalog,
  completenessCypher,
  linkClass,
  locatorOf,
} from "../ontology/index.ts";
import {
  lastReplaceSubmission,
  type Store,
  type StoredElement,
  type SubmissionRecord,
  toSubmissionSummary,
} from "../store/index.ts";
import {
  anchorTypeValue,
  confidenceValue,
  directionValue,
  gapReasonValue,
  luceneQuery,
  luceneWithin,
  optionalString,
  pageLimit,
  realizationBasisValue,
  relationClass,
  relationClasses,
  relTypes,
  requiredString,
  statusValue,
  stringList,
  verdictFilterValue,
} from "./bounds.ts";
import { decodeKeyset, decodeOffset, decodeTime, encodeCursor } from "./cursor.ts";
import {
  ANCHORS,
  anchorIdValue,
  applyingGraphs,
  cypherInt,
  type Fetched,
  fetchElementByRef,
  fetchGraph,
  fetchGraphs,
  type GraphInfo,
  graphIdsOf,
  graphsScopedOn,
  props,
  query,
  type ReadContext,
  type Row,
} from "./db.ts";
import { listPendingDecisions } from "./pending.ts";
import { DEFAULT_LANGUAGE, type Language } from "./pending-messages.ts";
import { nameRealizers } from "./realizers.ts";
import { runView, storeViewExecutor, type ViewExecutor } from "./run-view.ts";
import { pageSegments, type Segment } from "./segments.ts";
import { traverse } from "./traverse.ts";
import { realizationCypher, storedVerdict, verdictCypher } from "./verdicts.ts";
import {
  createdEntry,
  endpointView,
  evidenceView,
  graphView,
  historyEntry,
  notificationView,
  type Props,
  storedLink,
  storedNode,
  str,
  toElementView,
} from "./views.ts";

/**
 * Property lists of the keyset indexes of section 2.3 a segment query names in its USING INDEX SEEK hint. Each ends
 * with id, and a segment has an equality predicate on every other property, so the index yields its rows in id order.
 */
type NodeIndex =
  | "graph_id, retired, id"
  | "graph_id, type, retired, id"
  | "graph_id, status, retired, id"
  | "anchor_ref, retired, id";
type LinkIndex = "graph_id, retired, id" | "graph_id, link_type, retired, id" | "graph_id, status, retired, id";

/** ORDER BY on every property of the index, which the planner serves from the index order (no Sort, no Top). */
function indexOrder(alias: string, index: NodeIndex | LinkIndex): string {
  return index
    .split(", ")
    .map((property) => `${alias}.${property}`)
    .join(", ");
}

export interface ReadApi {
  catalog(): ToolOutputs["get_catalog"];
  ontology(i: ToolInputs["get_ontology"]): ToolOutputs["get_ontology"];
  listGraphs(i: ToolInputs["list_graphs"]): Promise<ToolOutputs["list_graphs"]>;
  getGraph(i: ToolInputs["get_graph"]): Promise<ToolOutputs["get_graph"]>;
  findAnchors(i: ToolInputs["find_anchors"]): Promise<ToolOutputs["find_anchors"]>;
  anchorNeighbourhood(i: ToolInputs["anchor_neighbourhood"]): Promise<ToolOutputs["anchor_neighbourhood"]>;
  traverse(i: ToolInputs["traverse"]): Promise<ToolOutputs["traverse"]>;
  findElements(i: ToolInputs["find_elements"]): Promise<ToolOutputs["find_elements"]>;
  getElement(i: ToolInputs["get_element"]): Promise<ToolOutputs["get_element"]>;
  getEvidence(i: ToolInputs["get_evidence"]): Promise<ToolOutputs["get_evidence"]>;
  getHistory(i: ToolInputs["get_history"]): Promise<ToolOutputs["get_history"]>;
  listGaps(i: ToolInputs["list_gaps"]): Promise<ToolOutputs["list_gaps"]>;
  listPendingDecisions(i: ToolInputs["list_pending_decisions"]): Promise<ToolOutputs["list_pending_decisions"]>;
  runView(i: ToolInputs["run_view"]): Promise<ToolOutputs["run_view"]>;
  completeness(i: ToolInputs["get_completeness"]): Promise<ToolOutputs["get_completeness"]>;
  searchExisting(i: ToolInputs["search_existing"]): Promise<ToolOutputs["search_existing"]>;
  listNotifications(i: ToolInputs["list_notifications"], caller: Principal): Promise<ToolOutputs["list_notifications"]>;
}

const DEFAULT_GAP_STATUSES: readonly Status[] = ["gap", "contradiction", "to_confirm"];
const RECENT_SUBMISSIONS = 10;

function input<T>(i: T | undefined): T {
  return (i ?? {}) as T;
}

/** Validated, de-duplicated enum list; null when absent or empty. */
function enumList<T>(value: unknown, name: string, check: (v: unknown) => T): T[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) throw new KanopaiError("INVALID_ARGUMENT", `${name} must be a list`);
  return value.length === 0 ? null : [...new Set(value.map(check))];
}

function partitionRequired(message: string): KanopaiError {
  return new KanopaiError("PARTITION_REQUIRED", message);
}

function nodeRows(rows: Row[], column = "n"): Fetched[] {
  return rows.map((row) => ({ element: storedNode(props(row, column)) }));
}

function linkRows(rows: Row[]): Fetched[] {
  return rows.map((row) => {
    const source = storedNode(props(row, "source"));
    const target = storedNode(props(row, "target"));
    return { element: storedLink(props(row, "link"), String(row.rel), source.id, target.id), source, target };
  });
}

function view(catalog: Catalog, f: Fetched, language?: Language): ElementView {
  return toElementView(f.element, catalog, { source: f.source, target: f.target }, language);
}

function touchedGraphs(fetched: readonly Fetched[]): string[] {
  return graphIdsOf(fetched.flatMap((f) => [f.element, f.source, f.target]));
}

function sumCounts(graphs: readonly GraphInfo[]): {
  by_status: Partial<Record<Status, number>>;
  by_gap_reason: Partial<Record<GapReason, number>>;
} {
  const by_status: Partial<Record<Status, number>> = {};
  const by_gap_reason: Partial<Record<GapReason, number>> = {};
  for (const g of graphs) {
    const c: GraphCounts = g.view.counts;
    for (const [k, v] of Object.entries(c.by_status)) by_status[k as Status] = (by_status[k as Status] ?? 0) + (v ?? 0);
    for (const [k, v] of Object.entries(c.by_gap_reason)) {
      by_gap_reason[k as GapReason] = (by_gap_reason[k as GapReason] ?? 0) + (v ?? 0);
    }
  }
  return { by_status, by_gap_reason };
}

/** A Submission node's properties as the M3 record, so the summary is built by M3's toSubmissionSummary. */
function submissionRecord(p: Props): SubmissionRecord {
  const s = (k: string): string | null => str(p, k) ?? null;
  const n = (k: string): number | null => (typeof p[k] === "number" ? (p[k] as number) : null);
  const list = (k: string): string[] => (Array.isArray(p[k]) ? (p[k] as string[]) : []);
  return {
    id: String(p.id),
    graph_id: s("graph_id") ?? "",
    status: (s("status") ?? "open") as SubmissionRecord["status"],
    principal: s("principal") ?? "",
    principal_kind: (s("principal_kind") ?? "tool") as SubmissionRecord["principal_kind"],
    team: s("team") ?? "",
    on_behalf_of_person: s("on_behalf_of_person"),
    on_behalf_of_team: s("on_behalf_of_team"),
    tool: s("tool"),
    tool_version: s("tool_version"),
    tool_run_id: s("tool_run_id"),
    title: s("title") ?? "",
    ontology: s("ontology") ?? "",
    ontology_version: s("ontology_version") ?? "",
    replace_mode: (s("replace_mode") ?? "none") as SubmissionRecord["replace_mode"],
    replace_scope: list("replace_scope"),
    creates_graph: p.creates_graph === true,
    keep_contributions: p.keep_contributions === true,
    expected_base_version: n("expected_base_version"),
    base_version: n("base_version"),
    imported_from: s("imported_from"),
    created_at: s("created_at") ?? "",
    closed_at: s("closed_at"),
    instructed_at: s("instructed_at"),
    instructed_at_seq: n("instructed_at_seq"),
    review_required: typeof p.review_required === "boolean" ? p.review_required : null,
    review_reasons: list("review_reasons") as SubmissionRecord["review_reasons"],
    review_mode: s("review_mode") as SubmissionRecord["review_mode"],
    decided_by: s("decided_by"),
    decided_at: s("decided_at"),
    decision_comment: s("decision_comment"),
    approved_diff_hash: s("approved_diff_hash"),
    applied_at: s("applied_at"),
    graph_version_after: n("graph_version_after"),
    item_count: n("item_count") ?? 0,
    error_count: n("error_count") ?? 0,
    warning_count: n("warning_count") ?? 0,
    impacted_graphs: list("impacted_graphs"),
    shared_evidence_ids: list("shared_evidence_ids"),
    diff_json: null,
    diff_hash: s("diff_hash"),
    reinstructed_count: n("reinstructed_count") ?? 0,
    apply_step: s("apply_step"),
    apply_offset: n("apply_offset"),
    failure: s("failure"),
  };
}

function ontologySummaries(catalog: Catalog, audiences: AudienceTable): OntologySummary[] {
  return catalog.list().map((o) => ({
    name: o.name,
    version: o.version,
    ref: o.ref,
    status: o.status,
    description: o.description,
    audience: audienceOf(catalog, audiences, o.name, o.version),
    node_types: Object.values(o.node_types).map((t) => ({
      name: t.name,
      description: t.description,
      natural_key: { template: t.natural_key.template, example: t.natural_key.example },
    })),
    link_types: Object.values(o.link_types).map((t) => ({ name: t.name, class: t.class, description: t.description })),
  }));
}

/** "technical" or "technical@1.0.0" -> filters on the stored ontology name and, when given, its version. */
/**
 * Smallest string above every string that starts with prefix, so [prefix, bound) is a range seek on an index
 * (STARTS WITH and a keyset bound on the same property would not combine into one seek). null when the last
 * UTF-16 unit is a surrogate or the one below them: the code-unit and code-point orders could then disagree.
 */
export function prefixUpperBound(prefix: string): string | null {
  const last = prefix.charCodeAt(prefix.length - 1);
  if (Number.isNaN(last) || last >= 0xd7ff) return null;
  return prefix.slice(0, -1) + String.fromCharCode(last + 1);
}

/**
 * Equality filters on ontology attributes (find_elements): every name must be a scalar attribute declared by one of
 * the types the read can return, so a typo is an error instead of an empty page. Never index-backed: evaluated on
 * the rows of the partition index the read seeks. Names and values are parameters, never Cypher text.
 */
function attributePredicates(
  value: unknown,
  alias: "n" | "r",
  declared: readonly Readonly<Record<string, AttributeDef>>[],
  params: Record<string, unknown>,
): string[] {
  if (value === undefined || value === null) return [];
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new KanopaiError("INVALID_ARGUMENT", "attributes is an object {name: value}");
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > LIMITS.attributeFilters) {
    throw new KanopaiError(
      "LIMIT_EXCEEDED",
      `attributes lists ${entries.length} filters, the maximum is ${LIMITS.attributeFilters}`,
    );
  }
  return entries.map(([name, v], k) => {
    const defs = declared.map((d) => d[name]).filter((d): d is AttributeDef => d !== undefined);
    if (defs.length === 0) {
      throw new KanopaiError(
        "INVALID_ARGUMENT",
        `attribute ${JSON.stringify(name)} is not declared by the types this read returns`,
        "get_ontology lists the attributes of each type; give type to narrow them.",
      );
    }
    if (defs.every((d) => d.type.endsWith("[]"))) {
      throw new KanopaiError("INVALID_ARGUMENT", `attribute ${name} is a list: attributes filters scalars only`);
    }
    if (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean") {
      throw new KanopaiError("INVALID_ARGUMENT", `attribute ${name} must be compared with a string, number or boolean`);
    }
    params[`attr${k}`] = name;
    params[`value${k}`] = v;
    return `${alias}[$attr${k}] = $value${k}`;
  });
}

function ontologyFilter(catalog: Catalog, value: unknown): { name: string; version: string | null } | null {
  const text = optionalString(value, "ontology");
  if (text === null) return null;
  if (!text.includes("@")) return { name: text, version: null };
  const { name, version } = catalog.parseRef(text);
  return { name, version };
}

export function createReadApi(d: {
  store: Store;
  catalog: Catalog;
  audiences?: AudienceTable;
  /** run_view's access to Neo4j (EXPLAIN and the bounded run); defaults to the reader driver of store. */
  views?: ViewExecutor;
  /** The language of list_pending_decisions' reasons and actions (KANOPAI_LANGUAGE); defaults to English. */
  language?: Language;
}): ReadApi {
  const audiences: AudienceTable = d.audiences ?? {};
  const views = d.views ?? storeViewExecutor(d.store);
  const ctx: ReadContext = { store: d.store, catalog: d.catalog, audiences, language: d.language ?? DEFAULT_LANGUAGE };
  const catalog = d.catalog;

  // Every segment names its index: plans flip to index scans while statistics are stale (DESIGN 2.3, 12.2). The
  // predicates on the index properties before id must be equalities, or the index order is not the id order.
  async function nodeSegmentRows(
    index: NodeIndex,
    where: readonly string[],
    params: Record<string, unknown>,
    after: string,
    limit: number,
  ): Promise<Fetched[]> {
    const rows = await query(
      ctx,
      `MATCH (n:Node) USING INDEX SEEK n:Node(${index}) WHERE ${[...where, "n.id > $after"].join(" AND ")} WITH n ORDER BY ${indexOrder("n", index)} LIMIT $limit RETURN properties(n) AS n`,
      { ...params, after, limit: cypherInt(limit) },
    );
    return nodeRows(rows);
  }

  async function linkSegmentRows(
    cls: RelationClass,
    index: LinkIndex,
    where: readonly string[],
    params: Record<string, unknown>,
    after: string,
    limit: number,
  ): Promise<Fetched[]> {
    const rows = await query(
      ctx,
      [
        `MATCH (s)-[r:${REL_TYPE[cls]}]->(t) USING INDEX SEEK r:${REL_TYPE[cls]}(${index}) WHERE ${[...where, "r.id > $after"].join(" AND ")}`,
        `WITH s, r, t ORDER BY ${indexOrder("r", index)} LIMIT $limit`,
        "RETURN properties(r) AS link, type(r) AS rel, properties(s) AS source, properties(t) AS target",
      ].join("\n"),
      { ...params, after, limit: cypherInt(limit) },
    );
    return linkRows(rows);
  }

  async function anchorNode(anchorId: string): Promise<StoredElement> {
    const rows = await query(ctx, "MATCH (n:Node {id: $id}) USING INDEX SEEK n:Node(id) RETURN properties(n) AS n", {
      id: anchorNodeId(anchorId),
    });
    const row = rows[0];
    if (!row) {
      throw new KanopaiError(
        "NOT_FOUND",
        `anchor ${anchorId} does not exist`,
        "find_anchors lists the anchors; a missing one is created by a submission to graph anchors.",
      );
    }
    return storedNode(props(row, "n"));
  }

  const api: ReadApi = {
    catalog() {
      return {
        ontologies: ontologySummaries(catalog, audiences),
        relation_classes: [...RELATION_CLASSES],
        evidence_families: [...EVIDENCE_FAMILIES],
        anchor_types: [...ANCHOR_TYPES],
        statuses: [...STATUSES],
        confidence_levels: [...CONFIDENCE_LEVELS],
        audiences: [...AUDIENCES],
      };
    },

    ontology(raw) {
      const i = input(raw);
      const name = requiredString(i.name, "name");
      const version = optionalString(i.version, "version") ?? undefined;
      const format = i.format ?? "json";
      if (format !== "json" && format !== "yaml") {
        throw new KanopaiError("INVALID_ARGUMENT", 'format is "json" or "yaml"');
      }
      const o = catalog.get(name, version);
      const base = {
        ref: o.ref,
        sha256: o.sha256,
        status: o.status,
        audience: audienceOf(catalog, audiences, o.name, o.version),
      };
      return format === "yaml"
        ? { ...base, yaml: catalog.expandedYaml(o.name, o.version) }
        : { ...base, document: o.expanded };
    },

    async listGraphs(raw) {
      const i = input(raw);
      const limit = pageLimit(i.limit, LIMITS.graphsPageMax);
      const anchor = i.anchor_id === undefined ? null : anchorIdValue(i.anchor_id);
      const ontology = ontologyFilter(catalog, i.ontology);
      const cursor = decodeKeyset(i.cursor);
      const where = ["g.id > $after"];
      if (anchor) where.push("$anchor IN g.scope");
      if (ontology) where.push("g.ontology = $ontology");
      if (ontology?.version) where.push("g.ontology_version = $version");
      const rows = await query(
        ctx,
        `MATCH (g:Graph) WHERE ${where.join(" AND ")} WITH g ORDER BY g.id LIMIT $limit RETURN properties(g) AS g`,
        {
          after: cursor?.a ?? "",
          anchor,
          ontology: ontology?.name ?? null,
          version: ontology?.version ?? null,
          limit: cypherInt(limit + 1),
        },
      );
      const graphs = rows.map((row) => fetchedGraph(props(row, "g")));
      const page = graphs.slice(0, limit);
      const last = page[page.length - 1];
      return {
        items: page.map((g) => g.view),
        next_cursor: graphs.length > limit && last ? encodeCursor({ k: "graphs", a: last.view.id }) : null,
        applying_graphs: page.filter((g) => g.view.state === "applying").map((g) => g.view.id),
      };
    },

    async getGraph(raw) {
      const i = input(raw);
      const g = await fetchGraph(ctx, requiredString(i.graph_id, "graph_id"));
      const rows = await query(
        ctx,
        [
          "MATCH (s:Submission) USING INDEX SEEK s:Submission(graph_id, status) WHERE s.graph_id = $graph AND s.status IN $statuses",
          "WITH s ORDER BY s.id DESC LIMIT $limit",
          "RETURN s {.*, diff_json: null} AS s",
        ].join("\n"),
        { graph: g.view.id, statuses: [...SUBMISSION_STATUSES], limit: cypherInt(RECENT_SUBMISSIONS) },
      );
      return {
        ...g.view,
        recent_submissions: rows.map((row) => toSubmissionSummary(submissionRecord(props(row, "s")), null)),
        applying_graphs: g.view.state === "applying" ? [g.view.id] : [],
      };
    },

    async findAnchors(raw) {
      const i = input(raw);
      const limit = pageLimit(i.limit, LIMITS.graphsPageMax);
      const anchorType = i.anchor_type === undefined ? null : anchorTypeValue(i.anchor_type);
      const text = optionalString(i.text, "text");
      const lucene = luceneQuery(text);
      const typeClause = anchorType ? " AND n.type = $type" : "";
      let fetched: Fetched[];
      let next: string | null;

      if (lucene === null) {
        const cursor = decodeKeyset(i.cursor);
        const rows = await nodeSegmentRows(
          "graph_id, retired, id",
          [`n.graph_id = $graph AND n.retired = false${typeClause}`],
          { graph: ANCHORS, type: anchorType },
          cursor?.a ?? "",
          limit + 1,
        );
        fetched = rows.slice(0, limit);
        const last = fetched[fetched.length - 1];
        next = rows.length > limit && last ? encodeCursor({ k: "anchors", a: last.element.id }) : null;
      } else {
        // Exact, case-insensitive alias matches first (graph anchors is small), then fulltext hits by score.
        const offset = decodeOffset(i.cursor, LIMITS.fulltextOffsetMax);
        const aliasRows = await query(
          ctx,
          [
            `MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, retired) WHERE n.graph_id = $graph AND n.retired = false${typeClause}`,
            "  AND any(a IN coalesce(n.aliases, []) WHERE toLower(a) = $alias)",
            "WITH n ORDER BY n.id LIMIT $cap RETURN properties(n) AS n",
          ].join("\n"),
          {
            graph: ANCHORS,
            type: anchorType,
            alias: (text ?? "").trim().toLowerCase(),
            cap: cypherInt(LIMITS.fulltextOffsetMax),
          },
        );
        const textRows = await query(
          ctx,
          [
            "CALL db.index.fulltext.queryNodes('anchor_search', $q) YIELD node, score",
            `WITH node AS n, score WHERE n.graph_id = $graph AND n.retired = false${typeClause}`,
            "WITH n, score ORDER BY score DESC, n.id LIMIT $limit RETURN properties(n) AS n",
          ].join("\n"),
          { q: lucene, graph: ANCHORS, type: anchorType, limit: cypherInt(offset + limit + 1) },
        );
        const seen = new Set<string>();
        const merged: Fetched[] = [];
        for (const f of [...nodeRows(aliasRows), ...nodeRows(textRows)]) {
          if (seen.has(f.element.id)) continue;
          seen.add(f.element.id);
          merged.push(f);
        }
        fetched = merged.slice(offset, offset + limit);
        const nextOffset = offset + limit;
        next =
          merged.length > nextOffset && nextOffset <= LIMITS.fulltextOffsetMax ? encodeCursor({ o: nextOffset }) : null;
      }
      return {
        items: fetched.map((f) => view(catalog, f, ctx.language)),
        next_cursor: next,
        applying_graphs: await applyingGraphs(ctx, [ANCHORS]),
      };
    },

    async anchorNeighbourhood(raw) {
      const i = input(raw);
      const anchorId = anchorIdValue(i.anchor_id);
      const classes = relationClasses(i.classes, false);
      const dir = directionValue(i.direction, "both");
      const graphs = stringList(i.graphs, "graphs");
      const limit = pageLimit(i.limit, LIMITS.pageMax);
      const cursor = decodeKeyset(i.cursor);

      const anchor = await anchorNode(anchorId);
      const scoped = await graphsScopedOn(ctx, anchorId);
      const anchoredRows = await query(
        ctx,
        [
          "MATCH (n:Node) USING INDEX SEEK n:Node(anchor_ref, retired) WHERE n.anchor_ref = $anchor AND n.retired = false",
          "RETURN n.graph_id AS graph_id, n.type AS type, count(*) AS count ORDER BY graph_id, type",
        ].join("\n"),
        { anchor: anchorId },
      );
      const rel = classes ? `:${relTypes(classes)}` : "";
      const pattern =
        dir === "out"
          ? `(a:Node {id: $id})-[r${rel}]->(b)`
          : dir === "in"
            ? `(a:Node {id: $id})<-[r${rel}]-(b)`
            : `(a:Node {id: $id})-[r${rel}]-(b)`;
      const where = ["r.retired = false", "r.id > $after"];
      if (graphs) where.push("r.graph_id IN $graphs");
      const rows = await query(
        ctx,
        [
          `MATCH ${pattern} USING INDEX SEEK a:Node(id) WHERE ${where.join(" AND ")}`,
          "WITH r, b ORDER BY r.id LIMIT $limit",
          "RETURN properties(r) AS link, type(r) AS rel, startNode(r).id AS source_id, endNode(r).id AS target_id,",
          "       properties(b) AS other",
        ].join("\n"),
        { id: anchor.id, after: cursor?.a ?? "", graphs, limit: cypherInt(limit + 1) },
      );
      const seen = new Set<string>();
      const links: NeighbourLink[] = [];
      const touched = new Set<string>([ANCHORS, ...scoped.map((g) => g.view.id)]);
      let lastId: string | null = null;
      for (const row of rows.slice(0, limit)) {
        const linkProps = props(row, "link");
        const linkId = String(linkProps.id);
        lastId = linkId;
        if (seen.has(linkId)) continue; // a self-loop comes back twice in an undirected pattern
        seen.add(linkId);
        const other = storedNode(props(row, "other"));
        const sourceId = String(row.source_id);
        const targetId = String(row.target_id);
        const out = sourceId === anchor.id;
        const link = storedLink(linkProps, String(row.rel), sourceId, targetId);
        touched.add(str(linkProps, "graph_id") ?? "");
        touched.add(str(other.props, "graph_id") ?? "");
        links.push({
          link: toElementView(
            link,
            catalog,
            out ? { source: anchor, target: other } : { source: other, target: anchor },
            ctx.language,
          ),
          other_end: endpointView(other),
          direction: out ? "out" : "in",
        });
      }
      const known = new Map(scoped.map((g) => [g.view.id, g]));
      return {
        anchor: toElementView(anchor, catalog, undefined, ctx.language),
        graphs_in_scope: scoped.map((g) => g.view),
        anchored: anchoredRows.map((row) => ({
          graph_id: String(row.graph_id),
          type: String(row.type),
          count: Number(row.count),
        })),
        links: {
          items: links,
          next_cursor: rows.length > limit && lastId ? encodeCursor({ k: "links", a: lastId }) : null,
        },
        applying_graphs: await applyingGraphs(ctx, touched, known),
      };
    },

    traverse(raw) {
      return traverse(ctx, input(raw));
    },

    async findElements(raw) {
      const i = input(raw);
      if (typeof i.graph_id !== "string" || i.graph_id === "") {
        throw partitionRequired("find_elements needs graph_id: reads never scan the whole hub");
      }
      const limit = pageLimit(i.limit, LIMITS.pageMax);
      const kind = i.kind ?? "node";
      if (kind !== "node" && kind !== "link") throw new KanopaiError("INVALID_ARGUMENT", 'kind is "node" or "link"');
      const type = optionalString(i.type, "type");
      const status = i.status === undefined ? null : statusValue(i.status);
      const confidence = i.confidence === undefined ? null : confidenceValue(i.confidence);
      const anchorRef = optionalString(i.anchor_ref, "anchor_ref");
      const labelContains = optionalString(i.label_contains, "label_contains");
      const keyPrefix = optionalString(i.natural_key_prefix, "natural_key_prefix");
      const filePathPrefix = optionalString(i.file_path_prefix, "file_path_prefix");
      const cursor = decodeKeyset(i.cursor);
      const g = await fetchGraph(ctx, i.graph_id);
      const ontology = () => catalog.get(g.view.ontology, g.view.ontology_version || undefined);
      const alias = kind === "node" ? "n" : "r";
      const where = [`${alias}.graph_id = $graph`];
      const params: Record<string, unknown> = { graph: g.view.id };
      if (status) {
        where.push(`${alias}.status = $status`);
        params.status = status;
      }
      if (confidence) {
        where.push(`${alias}.confidence = $confidence`);
        params.confidence = confidence;
      }
      if (labelContains) {
        where.push(`toLower(${alias}.label) CONTAINS $label`);
        params.label = labelContains.toLowerCase();
      }
      const judged = verdictCypher(alias, verdictFilterValue(i.verdict));
      if (judged) where.push(judged);
      const basis = realizationBasisValue(i.level_basis);
      if (basis !== null) {
        if (kind !== "node") throw new KanopaiError("INVALID_ARGUMENT", "level_basis filters nodes; use kind: node");
        where.push(realizationCypher(alias, basis));
      }

      // retired IN [false, true] would order the index by retired, then id: one keyset segment per value instead.
      let run: ((retired: boolean, after: string, limit: number) => Promise<Fetched[]>) | null = null;
      let keySegment: Segment<Fetched> | null = null;
      if (kind === "node") {
        if (i.class !== undefined) throw new KanopaiError("INVALID_ARGUMENT", "class filters links; use kind: link");
        if (type) {
          where.push("n.type = $type");
          params.type = type;
        }
        if (anchorRef) {
          where.push("n.anchor_ref = $anchorRef");
          params.anchorRef = anchorRef;
        }
        const nodeTypes = () => {
          const o = ontology();
          return type ? [o.node_types[type]].filter((t) => t !== undefined) : Object.values(o.node_types);
        };
        if (filePathPrefix) {
          const typeDefs = nodeTypes();
          // Symbols carry file_path, files path (technical, data_access): one prefix serves both.
          const hasFile = typeDefs.some((t) => "file_path" in t.attributes);
          const hasPath = typeDefs.some((t) => "path" in t.attributes);
          if (!hasFile && !hasPath) {
            throw new KanopaiError(
              "INVALID_ARGUMENT",
              `no ${type ? `node type ${type}` : "node type"} of ${ontology().ref} has a file_path or path attribute`,
            );
          }
          where.push(
            hasFile && hasPath
              ? "coalesce(n.file_path, n.path) STARTS WITH $filePath"
              : hasFile
                ? "n.file_path STARTS WITH $filePath"
                : "n.path STARTS WITH $filePath",
          );
          params.filePath = filePathPrefix;
        }
        if (i.attributes !== undefined) {
          where.push(
            ...attributePredicates(
              i.attributes,
              "n",
              nodeTypes().map((t) => t.attributes),
              params,
            ),
          );
        }
        if (keyPrefix) {
          // Index-backed on node_key (graph_id, natural_key): a range seek in natural key order, keyset on the key.
          // retired is not in that index, so one segment serves include_retired too.
          const upper = prefixUpperBound(keyPrefix);
          const keyWhere = [...where, "n.natural_key >= $from"];
          keyWhere.push(upper === null ? "n.natural_key STARTS WITH $keyPrefix" : "n.natural_key < $to");
          if (i.include_retired !== true) keyWhere.push("n.retired = false");
          keySegment = {
            key: "node:key",
            run: async (after, lim) =>
              nodeRows(
                await query(
                  ctx,
                  `MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, natural_key) WHERE ${keyWhere.join(" AND ")} WITH n ORDER BY n.graph_id, n.natural_key LIMIT $limit RETURN properties(n) AS n`,
                  {
                    ...params,
                    keyPrefix,
                    from: after === "" ? keyPrefix : `${after}\u0000`,
                    to: upper,
                    limit: cypherInt(lim),
                  },
                ),
              ),
          };
        } else {
          const index: NodeIndex = type
            ? "graph_id, type, retired, id"
            : status
              ? "graph_id, status, retired, id"
              : "graph_id, retired, id";
          run = (retired, after, lim) =>
            nodeSegmentRows(index, [...where, `n.retired = ${retired}`], params, after, lim);
        }
      } else {
        if (anchorRef)
          throw new KanopaiError("INVALID_ARGUMENT", "anchor_ref filters nodes; links carry no anchor_ref");
        if (keyPrefix || filePathPrefix) {
          throw new KanopaiError("INVALID_ARGUMENT", "natural_key_prefix and file_path_prefix filter nodes");
        }
        if (!type && i.class === undefined) {
          throw new KanopaiError(
            "INVALID_ARGUMENT",
            "find_elements on links needs type or class",
            "get_ontology lists the link types of the graph's ontology and their classes.",
          );
        }
        let cls = i.class === undefined ? null : relationClass(i.class);
        if (type) {
          const typeClass = linkClass(ontology(), type);
          if (cls && cls !== typeClass) {
            throw new KanopaiError("INVALID_ARGUMENT", `link type ${type} belongs to class ${typeClass}, not ${cls}`);
          }
          cls = typeClass;
          where.push("r.link_type = $type");
          params.type = type;
        }
        if (i.attributes !== undefined) {
          const linkDefs = Object.values(ontology().link_types).filter((t) =>
            type ? t.name === type : t.class === cls,
          );
          where.push(
            ...attributePredicates(
              i.attributes,
              "r",
              linkDefs.map((t) => t.attributes),
              params,
            ),
          );
        }
        const index: LinkIndex = type
          ? "graph_id, link_type, retired, id"
          : status
            ? "graph_id, status, retired, id"
            : "graph_id, retired, id";
        const linkClassOf = cls as RelationClass;
        run = (retired, after, lim) =>
          linkSegmentRows(linkClassOf, index, [...where, `r.retired = ${retired}`], params, after, lim);
      }
      const segments: Segment<Fetched>[] = [];
      if (keySegment) segments.push(keySegment);
      const byRetired = run;
      if (byRetired) {
        segments.push({ key: kind, run: (after, lim) => byRetired(false, after, lim) });
        if (i.include_retired === true) {
          segments.push({ key: `${kind}:retired`, run: (after, lim) => byRetired(true, after, lim) });
        }
      }
      const sortKey = (f: Fetched) => (keySegment ? (str(f.element.props, "natural_key") ?? "") : f.element.id);
      const { items: page, next } = await pageSegments(segments, sortKey, cursor, limit);
      return {
        items: await nameRealizers(
          ctx,
          page.map((f) => view(catalog, f, ctx.language)),
        ),
        next_cursor: next ? encodeCursor(next) : null,
        applying_graphs: await applyingGraphs(ctx, [g.view.id, ...touchedGraphs(page)], new Map([[g.view.id, g]])),
      };
    },

    async getElement(raw) {
      const i = input(raw);
      const f = await fetchElementByRef(ctx, i.ref);
      const result: ToolOutputs["get_element"] = {
        ...((await nameRealizers(ctx, [view(catalog, f, ctx.language)]))[0] as ElementView),
        applying_graphs: await applyingGraphs(ctx, touchedGraphs([f])),
      };
      if (i.include_links_summary === true && f.element.kind === "node") {
        const rows = await query(
          ctx,
          [
            "MATCH (n:Node {id: $id})-[r]-() USING INDEX SEEK n:Node(id) WHERE r.retired = false",
            "WITH n, r LIMIT $cap",
            "RETURN type(r) AS rel, startNode(r) = n AS out, r.graph_id AS graph_id, count(*) AS count",
            "ORDER BY rel, out, graph_id",
          ].join("\n"),
          { id: f.element.id, cap: cypherInt(LIMITS.linksSummaryMax) },
        );
        result.links_summary = rows.map((row) => ({
          class: (RELATION_CLASSES.find((c) => REL_TYPE[c] === row.rel) ?? "depends_on") as RelationClass,
          direction: row.out === true ? "out" : "in",
          graph_id: String(row.graph_id),
          count: Number(row.count),
        }));
      }
      return result;
    },

    async getEvidence(raw) {
      const i = input(raw);
      const limit = pageLimit(i.limit, LIMITS.evidencePageMax);
      const cursor = decodeKeyset(i.cursor);
      const f = await fetchElementByRef(ctx, i.ref);
      const p = f.element.props;
      const ids = (Array.isArray(p.evidence_ids) ? (p.evidence_ids as string[]) : []).slice().sort();
      const after = cursor?.a ?? "";
      const remaining = ids.filter((id) => id > after);
      const pageIds = remaining.slice(0, limit);
      const rows =
        pageIds.length === 0
          ? []
          : await query(
              ctx,
              "MATCH (e:Evidence) USING INDEX SEEK e:Evidence(id) WHERE e.id IN $ids RETURN properties(e) AS e",
              { ids: pageIds },
            );
      const evidence = rows.map((row) => evidenceView(props(row, "e"))).sort((a, b) => (a.id < b.id ? -1 : 1));

      const graphId = str(p, "graph_id") ?? "";
      const graphs = await fetchGraphs(ctx, [graphId]);
      const graph = graphs.get(graphId);
      const ontologyName = str(p, "ontology");
      const ontologyVersion = str(p, "ontology_version");
      const kind = f.element.kind;
      const typeName = (kind === "link" ? str(p, "link_type") : str(p, "type")) ?? "";
      const locator =
        ontologyName && catalog.has(ontologyName, ontologyVersion)
          ? locatorOf(catalog.get(ontologyName, ontologyVersion), kind, typeName, p)
          : {};

      // The latest applied replace submission covering the element re-submitted it (anything else was retired),
      // provided the element was active when it was applied: not created by a later pure delta, nor revived since.
      let lastReaffirmed: ToolOutputs["get_evidence"]["last_reaffirmed"] = null;
      if (graph && p.retired !== true) {
        const anchorOwner = kind === "link" ? f.source?.props : p;
        const anchorRef = anchorOwner ? str(anchorOwner, "anchor_ref") : undefined;
        const record = await lastReplaceSubmission(ctx.store, graphId, anchorRef ? [anchorRef] : graph.view.scope);
        if (record && (await activeWhenApplied(f.element.id, p, record))) {
          lastReaffirmed = {
            submission_id: record.id,
            at: record.applied_at ?? record.created_at,
            tool: record.tool,
            tool_version: record.tool_version,
            evidence_ids: record.shared_evidence_ids,
          };
        }
      }
      const last = pageIds[pageIds.length - 1];
      const verdict = storedVerdict(p);
      return {
        element_id: f.element.id,
        locator,
        supports: evidence.filter((e) => e.overruled_by === null && e.polarity === "supports"),
        contradicts: evidence.filter((e) => e.overruled_by === null && e.polarity === "contradicts"),
        overruled: evidence.filter((e) => e.overruled_by !== null),
        last_reaffirmed: lastReaffirmed,
        ...(verdict ? { verdict } : {}),
        next_cursor: remaining.length > limit && last ? encodeCursor({ k: "evidence", a: last }) : null,
        applying_graphs: await applyingGraphs(ctx, touchedGraphs([f]), graphs),
      };
    },

    async getHistory(raw) {
      const i = input(raw);
      const limit = pageLimit(i.limit, LIMITS.historyPageMax);
      const cursor = decodeTime(i.cursor);
      const f = await fetchElementByRef(ctx, i.ref);
      const items: HistoryEntry[] = [];
      // The creation entry is synthesized from the origin and only opens the first page.
      if (cursor === null) items.push(createdEntry(f.element.props));
      const wanted = limit - items.length;
      const from = cursor ?? { at: "", id: "" };
      const rows = await eventsAfter(f.element.id, from, wanted + 1);
      const events = rows.slice(0, wanted).map((p) => ({ p, entry: historyEntry(p) }));
      items.push(...events.map((e) => e.entry));
      let next: string | null = null;
      if (rows.length > wanted) {
        const lastEvent = events[events.length - 1];
        next = encodeCursor(lastEvent ? { at: str(lastEvent.p, "at") ?? "", id: String(lastEvent.p.id) } : from);
      }
      return {
        items,
        next_cursor: next,
        applying_graphs: await applyingGraphs(ctx, touchedGraphs([f])),
      };
    },

    async listGaps(raw) {
      const i = input(raw);
      const hasGraph = i.graph_id !== undefined && i.graph_id !== null;
      const hasAnchor = i.anchor_id !== undefined && i.anchor_id !== null;
      if (!hasGraph && !hasAnchor) {
        throw partitionRequired("list_gaps needs graph_id or anchor_id: reads never scan the whole hub");
      }
      if (hasGraph && hasAnchor)
        throw new KanopaiError("INVALID_ARGUMENT", "give exactly one of graph_id and anchor_id");
      const limit = pageLimit(i.limit, LIMITS.pageMax);
      const statuses = enumList(i.statuses, "statuses", statusValue) ?? [...DEFAULT_GAP_STATUSES];
      const reasons = enumList(i.gap_reasons, "gap_reasons", gapReasonValue);
      const type = optionalString(i.type, "type");
      const kind = i.kind ?? "both";
      if (kind !== "node" && kind !== "link" && kind !== "both") {
        throw new KanopaiError("INVALID_ARGUMENT", 'kind is "node", "link" or "both"');
      }
      const cursor = decodeKeyset(i.cursor);

      let graphs: GraphInfo[];
      let anchorId: string | null = null;
      if (hasGraph) {
        graphs = [await fetchGraph(ctx, requiredString(i.graph_id, "graph_id"))];
      } else {
        anchorId = anchorIdValue(i.anchor_id);
        await anchorNode(anchorId);
        graphs = await graphsScopedOn(ctx, anchorId);
      }
      const graphIds = graphs.map((g) => g.view.id);
      const params: Record<string, unknown> = { statuses, reasons, type };
      const verdict = verdictFilterValue(i.verdict);
      const reasonAndVerdictClause = (a: string) => {
        const judged = verdictCypher(a, verdict);
        return `${reasons ? ` AND ${a}.gap_reason IN $reasons` : ""}${judged ? ` AND ${judged}` : ""}`;
      };
      const segments: Segment<Fetched>[] = [];

      // One segment per status of a graph: status IN $statuses would order the index by status, then id.
      if (kind !== "link") {
        const nodeFilter = `${reasonAndVerdictClause("n")}${type ? " AND n.type = $type" : ""}`;
        for (const g of graphs) {
          for (const st of statuses) {
            segments.push({
              key: `n:${g.view.id}:${st}`,
              run: (after, lim) =>
                nodeSegmentRows(
                  "graph_id, status, retired, id",
                  [`n.graph_id = $graph AND n.status = $status AND n.retired = false${nodeFilter}`],
                  { ...params, graph: g.view.id, status: st },
                  after,
                  lim,
                ),
            });
          }
        }
        if (anchorId) {
          segments.push({
            key: "anchored",
            run: (after, lim) =>
              nodeSegmentRows(
                "anchor_ref, retired, id",
                [
                  `n.anchor_ref = $anchor AND n.retired = false AND NOT n.graph_id IN $scoped AND n.status IN $statuses${nodeFilter}`,
                ],
                { ...params, anchor: anchorId, scoped: graphIds },
                after,
                lim,
              ),
          });
        }
      }
      if (kind !== "node") {
        for (const cls of RELATION_CLASSES) {
          for (const g of graphs) {
            // counts_json says which classes a graph has; absent counts mean "unknown", so the class is queried.
            if (g.props.counts_json !== undefined && (g.view.counts.by_class[cls] ?? 0) === 0) continue;
            for (const st of statuses) {
              segments.push({
                key: `l:${cls}:${g.view.id}:${st}`,
                run: (after, lim) =>
                  linkSegmentRows(
                    cls,
                    "graph_id, status, retired, id",
                    [
                      `r.graph_id = $graph AND r.status = $status AND r.retired = false${reasonAndVerdictClause("r")}${type ? " AND r.link_type = $type" : ""}`,
                    ],
                    { ...params, graph: g.view.id, status: st },
                    after,
                    lim,
                  ),
              });
            }
          }
        }
      }
      const { items, next } = await pageSegments(segments, (f) => f.element.id, cursor, limit);
      const known = new Map(graphs.map((g) => [g.view.id, g]));
      return {
        items: {
          items: await nameRealizers(
            ctx,
            items.map((f) => view(catalog, f, ctx.language)),
          ),
          next_cursor: next ? encodeCursor(next) : null,
        },
        counts: sumCounts(graphs),
        applying_graphs: await applyingGraphs(ctx, [...graphIds, ...touchedGraphs(items)], known),
      };
    },

    listPendingDecisions(raw) {
      return listPendingDecisions(
        ctx,
        { listGaps: (i) => api.listGaps(i), findElements: (i) => api.findElements(i) },
        raw,
      );
    },

    runView(raw) {
      return runView(ctx, views, raw);
    },

    async completeness(raw) {
      const i = input(raw);
      const g = await fetchGraph(ctx, requiredString(i.graph_id, "graph_id"));
      const ontology = catalog.get(g.view.ontology, g.view.ontology_version || undefined);
      const results = [];
      for (const c of ontology.constraints) {
        // One key past the sample tells whether the sample is every violation: the count, a second evaluation of
        // the whole constraint, runs only when there are more violations than the sample holds.
        const k = LIMITS.completenessSamples;
        const cypher = completenessCypher(c, g.view.id, k + 1);
        const params = { graphId: g.view.id, ...cypher.params, sampleLimit: cypherInt(k + 1) };
        const keys = (await query(ctx, cypher.sample, params)).map((row) => String(firstValue(row)));
        const violations =
          keys.length <= k ? keys.length : Number(firstValue((await query(ctx, cypher.count, params))[0]) ?? 0);
        results.push({
          constraint: c.id,
          kind: c.kind,
          description: c.description,
          violations,
          violations_before: null,
          sample: keys.slice(0, k),
        });
      }
      return {
        graph_id: g.view.id,
        results,
        applying_graphs: g.view.state === "applying" ? [g.view.id] : [],
      };
    },

    async searchExisting(raw) {
      const i = input(raw);
      if (typeof i.anchor_id !== "string" || i.anchor_id === "") {
        throw partitionRequired("search_existing needs anchor_id: reads never scan the whole hub");
      }
      const anchorId = anchorIdValue(i.anchor_id);
      const limit = pageLimit(i.limit, LIMITS.pageMax);
      const ontology = ontologyFilter(catalog, i.ontology);
      const type = optionalString(i.type, "type");
      const listed = stringList(i.types, "types", LIMITS.searchTypes) ?? [];
      // type and types add up: a list of one is the single-type search, on the same index.
      const types = [...new Set(type ? [type, ...listed] : listed)];
      if (types.length > LIMITS.searchTypes) {
        throw new KanopaiError(
          "LIMIT_EXCEEDED",
          `types lists ${types.length} values, the maximum is ${LIMITS.searchTypes}`,
        );
      }
      const lucene = luceneQuery(optionalString(i.text, "text"));
      const scoped = (await graphsScopedOn(ctx, anchorId)).filter(
        (g) =>
          !ontology ||
          (g.view.ontology === ontology.name && (!ontology.version || g.view.ontology_version === ontology.version)),
      );
      const scopedIds = scoped.map((g) => g.view.id);
      const filters: string[] = [];
      if (ontology) filters.push("n.ontology = $ontology");
      if (ontology?.version) filters.push("n.ontology_version = $version");
      const params = { ontology: ontology?.name ?? null, version: ontology?.version ?? null, types, anchor: anchorId };
      let fetched: Fetched[];
      let next: string | null;

      if (lucene === null) {
        // One keyset segment per graph and type: n.type IN $types would break the id order of the type index.
        const segments: Segment<Fetched>[] = scoped.flatMap((g): Segment<Fetched>[] =>
          types.length === 0
            ? [
                {
                  key: `g:${g.view.id}`,
                  run: (after, lim) =>
                    nodeSegmentRows(
                      "graph_id, retired, id",
                      ["n.graph_id = $graph AND n.retired = false", ...filters],
                      { ...params, graph: g.view.id },
                      after,
                      lim,
                    ),
                },
              ]
            : types.map((t) => ({
                key: `g:${g.view.id}|${t}`,
                run: (after, lim) =>
                  nodeSegmentRows(
                    "graph_id, type, retired, id",
                    ["n.graph_id = $graph AND n.retired = false", ...filters, "n.type = $type"],
                    { ...params, graph: g.view.id, type: t },
                    after,
                    lim,
                  ),
              })),
        );
        segments.push({
          key: "anchored",
          run: (after, lim) =>
            nodeSegmentRows(
              "anchor_ref, retired, id",
              [
                "n.anchor_ref = $anchor AND n.retired = false AND NOT n.graph_id IN $scoped",
                ...filters,
                ...(types.length > 0 ? ["n.type IN $types"] : []),
              ],
              { ...params, scoped: scopedIds },
              after,
              lim,
            ),
        });
        const page = await pageSegments(segments, (f) => f.element.id, decodeKeyset(i.cursor), limit);
        fetched = page.items;
        next = page.next ? encodeCursor(page.next) : null;
      } else {
        const offset = decodeOffset(i.cursor, LIMITS.fulltextOffsetMax);
        const rows = await query(
          ctx,
          [
            "CALL db.index.fulltext.queryNodes('node_scoped_search', $q) YIELD node, score",
            "WITH node AS n, score",
            `WHERE n.retired = false AND (n.anchor_ref = $anchor OR n.graph_id IN $scoped)${[...filters, ...(types.length > 0 ? ["n.type IN $types"] : [])].map((f) => ` AND ${f}`).join("")}`,
            "WITH n, score ORDER BY score DESC, n.id SKIP $skip LIMIT $limit RETURN properties(n) AS n",
          ].join("\n"),
          {
            ...params,
            q: luceneWithin(lucene, [
              ["anchor_ref", anchorId],
              ...scopedIds.map((g): ["graph_id", string] => ["graph_id", g]),
            ]),
            scoped: scopedIds,
            skip: cypherInt(offset),
            limit: cypherInt(limit + 1),
          },
        );
        const all = nodeRows(rows);
        fetched = all.slice(0, limit);
        const nextOffset = offset + limit;
        next = all.length > limit && nextOffset <= LIMITS.fulltextOffsetMax ? encodeCursor({ o: nextOffset }) : null;
      }
      const items: ExistingElement[] = fetched.map((f) => {
        const p = f.element.props;
        const naturalKey = str(p, "natural_key") ?? "";
        const item: ExistingElement = {
          id: f.element.id,
          graph_id: str(p, "graph_id") ?? "",
          type: str(p, "type") ?? "",
          natural_key: naturalKey,
          label: str(p, "label") ?? naturalKey,
          status: (str(p, "status") ?? "hypothesis") as Status,
        };
        if (Array.isArray(p.aliases)) item.aliases = p.aliases.filter((a): a is string => typeof a === "string");
        return item;
      });
      return {
        items,
        next_cursor: next,
        applying_graphs: await applyingGraphs(
          ctx,
          [...scopedIds, ...touchedGraphs(fetched)],
          new Map(scoped.map((g) => [g.view.id, g])),
        ),
      };
    },

    async listNotifications(raw, caller) {
      const i = input(raw);
      const limit = pageLimit(i.limit, LIMITS.notificationsPageMax);
      const since = optionalString(i.since, "since") ?? "";
      const cursor = decodeTime(i.cursor);
      // A graph owner is a team id or "role:steward" (default_owner), so stewards read the steward inbox too.
      const audiences = [...new Set([caller.id, caller.team, ...caller.roles.map((r) => `role:${r}`)])];
      const where = ["ev.audience IN $audiences", "ev.at >= $since", "ev.kind = 'notification'"];
      if (cursor) where.push("(ev.at < $beforeAt OR (ev.at = $beforeAt AND ev.id < $beforeId))");
      const rows = await query(
        ctx,
        `MATCH (ev:Event) WHERE ${where.join(" AND ")} WITH ev ORDER BY ev.at DESC, ev.id DESC LIMIT $limit RETURN properties(ev) AS ev`,
        {
          audiences,
          since,
          beforeAt: cursor?.at ?? null,
          beforeId: cursor?.id ?? null,
          limit: cypherInt(limit + 1),
        },
      );
      const page = rows.slice(0, limit).map((row) => props(row, "ev"));
      const last = page[page.length - 1];
      return {
        items: page.map(notificationView),
        next_cursor:
          rows.length > limit && last ? encodeCursor({ at: str(last, "at") ?? "", id: String(last.id) }) : null,
      };
    },
  };

  /**
   * Whether the element was active when this applied submission ran: created in a graph version it had seen
   * (origin_graph_version, which an import also sets, unlike created_at) and not revived after it.
   */
  async function activeWhenApplied(elementId: string, p: Props, record: SubmissionRecord): Promise<boolean> {
    const createdIn = typeof p.origin_graph_version === "number" ? p.origin_graph_version : null;
    if (createdIn === null || record.graph_version_after === null || createdIn > record.graph_version_after) {
      return false;
    }
    const revived = await query(
      ctx,
      [
        "MATCH (ev:Event) USING INDEX SEEK ev:Event(element_id, at) WHERE ev.element_id = $id AND ev.at > $at",
        "  AND ev.kind = 'revived' RETURN ev.id AS id LIMIT 1",
      ].join("\n"),
      { id: elementId, at: record.applied_at ?? record.created_at },
    );
    return revived.length === 0;
  }

  /** Change events of an element after the cursor, oldest first (index event_element(element_id, at)). */
  async function eventsAfter(elementId: string, from: { at: string; id: string }, limit: number): Promise<Props[]> {
    const rows = await query(
      ctx,
      [
        "MATCH (ev:Event) WHERE ev.element_id = $id AND ev.at >= $at AND (ev.at > $at OR ev.id > $afterId)",
        // Notifications are inbox entries (list_notifications), not changes of the element.
        "  AND ev.kind <> 'notification'",
        "WITH ev ORDER BY ev.at, ev.id LIMIT $limit RETURN properties(ev) AS ev",
      ].join("\n"),
      { id: elementId, at: from.at, afterId: from.id, limit: cypherInt(limit) },
    );
    return rows.map((row) => props(row, "ev"));
  }

  return api;
}

function fetchedGraph(p: Props): GraphInfo {
  return { props: p, view: graphView(p) };
}

function firstValue(row: Row | undefined): unknown {
  if (!row) return undefined;
  return Object.values(row)[0];
}
