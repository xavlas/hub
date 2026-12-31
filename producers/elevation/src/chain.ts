// The chain from the click to the data (docs/SOLO-BRIEF.md, lot L5; catalog/chain/1.0.0.yaml): for each entry point of
// a web_ui graph, the tables its code reaches through the links the hub already holds, written as derived reaches_data
// links of the graph chain/<app>. It reuses the elevation's bounded traversal (reach.ts) from each method or class that
// implements the entry point, and its access index (access.ts) for what the reached code names in the database. It
// reads the hub only, never the code: a re-run after each re-read costs MCP calls, no tokens.
// Lot 2 (docs/AGENTIC-SETUP-DESIGN.md section 4): it follows the Spring Data links of data_access 1.4.0 (a call to an
// inherited repository method, the repository's entity, its table), a call to a method of an interface into the
// classes that implement it, the routes of a gateway (web_ui routes_to, followed like calls_remote), and starts from
// the start points of a batch graph as well as from the entry points. A table no DDL defines (an unresolved_object of
// the data_access graph that keeps its name) is reached like a table of a database graph, in chain 1.1.0. Each of these
// reads finds nothing on a hub without those types, which then gets exactly the chain of 1.0.0.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { DeltaItem, ElementView, EndpointView, SubmissionHeader } from "@kanopai/server/contract";
import {
  ACCESS_LINKS,
  type Access,
  AccessIndex,
  CARRY_LINKS,
  listIfDeclared,
  REPOSITORY_LINKS,
  type Use,
  usesOf,
} from "./access.ts";
import type { ElevationConfig } from "./config.ts";
import type { Hop, Hub } from "./hub.ts";
import { MissingGraphError } from "./pipeline.ts";
import { pathTo, type Reach, reachFrom, type SkippedLines, skippedBy } from "./reach.ts";

export const CHAIN_TOOL = { name: "kanopai-chain", version: "0.1.0" } as const;
export const CHAIN_ONTOLOGY = "chain@1.0.0";
/** Written only when a link needs it: a table without DDL, or a start point of a batch graph. */
export const CHAIN_ONTOLOGY_11 = "chain@1.1.0";
const RELATION_TYPES = new Set(["table", "view", "materialized_view"]);
/** A called entry point of the same graph is followed at most this many calls_remote deep. */
const MAX_REMOTE = 4;

export interface ChainSettings {
  webUiGraph: string;
  chainGraph: string;
  /** Graphs that may hold calls_remote links besides the web_ui graph (REMOTE_GRAPHS). */
  remoteGraphs: string[];
  /** Graph of the start points that are not entry points (scheduled jobs, message consumers, mains), if it exists. */
  batchGraph: string;
}

type Env = Readonly<Record<string, string | undefined>>;

export function chainSettingsFromEnv(env: Env, app: string): ChainSettings {
  const v = (name: string, fallback: string) => (env[name] ?? "").trim() || fallback;
  return {
    webUiGraph: v("WEB_UI_GRAPH", `web_ui/${app}`),
    chainGraph: v("CHAIN_GRAPH", `chain/${app}`),
    // The web UI reader's form web_ui/<part>=<context path> is accepted: one REMOTE_GRAPHS serves both commands.
    remoteGraphs: v("REMOTE_GRAPHS", "")
      .split(",")
      .map((x) => (x.split("=")[0] as string).trim())
      .filter((x) => x !== ""),
    batchGraph: v("BATCH_GRAPH", `batch/${app}`),
  };
}

/** The graph that holds the chain of the entry points of a web_ui graph: web_ui/<x> -> chain/<x>. */
export function chainGraphOf(webUiGraph: string): string {
  return `chain/${webUiGraph.slice(webUiGraph.indexOf("/") + 1)}`;
}

/** A hub whose one-hop reads are made once: entry points share their services and data access code. */
export class CachedHub implements Hub {
  private readonly hops = new Map<string, Promise<Hop>>();
  private readonly inner: Hub;
  constructor(inner: Hub) {
    this.inner = inner;
  }
  get calls(): number {
    return this.inner.calls;
  }
  list(graph: string, kind: "node" | "link", type: string) {
    return this.inner.list(graph, kind, type);
  }
  labelled(graph: string, type: string, labelContains: string) {
    return this.inner.labelled(graph, type, labelContains);
  }
  graph(id: string) {
    return this.inner.graph(id);
  }
  databaseGraphs(app: string) {
    return this.inner.databaseGraphs(app);
  }
  hop(start: string, graphs: readonly string[], linkTypes: readonly string[]): Promise<Hop> {
    const k = `${start}|${graphs.join(",")}|${linkTypes.join(",")}`;
    let p = this.hops.get(k);
    if (p === undefined) {
      p = this.inner.hop(start, graphs, linkTypes);
      this.hops.set(k, p);
    }
    return p;
  }
}

/** One way from an entry point to a relation. */
export interface Way {
  relation: string;
  relationGraph: string;
  path: string[];
  via: string[];
  holder: { key: string; graph: string };
  citation: string;
  access: string[];
  operations: string[];
  /** The access this path ends on writes the relation (operations gathers those of every path). */
  writes: boolean;
  /** One link of the path is a hypothesis: the evidence is inference. */
  weak: boolean;
  remoteHops: number;
}

/** not_read: implemented only by a gap (a service a job runs that no reader read), not by code of another graph. */
export type Outcome = "complete" | "no_code" | "no_data" | "code_elsewhere" | "not_read";

export interface EntryRow {
  entry_point: string;
  outcome: Outcome;
  starts: string[];
  nodes: number;
  depth_reached: number;
  exhausted: boolean;
  relations: number;
  remote_calls: number;
}

export interface ChainReport {
  run_id: string;
  started_at: string;
  ms: number;
  mcp_calls: number;
  graphs: string[];
  max_depth: number;
  max_nodes: number;
  asserted_only: boolean;
  entry_points: number;
  by_outcome: Record<Outcome, number>;
  links: number;
  hypothesis_links: number;
  remote_calls: number;
  remote_without_chain: string[];
  rows: EntryRow[];
}

export interface ChainResult {
  header: SubmissionHeader;
  items: DeltaItem[];
  report: ChainReport;
}

interface LinkInfo extends Access {
  status: string;
}

/** The file of a technical key "<kind>:<path>#<qualified name>" (the path itself for "file:<path>"). */
export function fileOfKey(key: string): string {
  const colon = key.indexOf(":");
  const hash = key.indexOf("#");
  return key.slice(colon + 1, hash < 0 ? undefined : hash);
}

/** "OrderService::cancel", "orders.js", "ORDERS": the short name of a key, for notes. */
export function shortName(key: string): string {
  const hash = key.indexOf("#");
  if (hash >= 0) {
    const qn = key.slice(hash + 1).replace(/~\d+$/, "");
    const parts = qn.split("::");
    // A Java package ("com.toyapp.model") says nothing a reader of the path needs.
    const named = parts.length > 1 ? parts.filter((p, i) => i === parts.length - 1 || !p.includes(".")) : parts;
    return named.slice(-2).join("::");
  }
  const rest = key.slice(key.indexOf(":") + 1);
  return key.startsWith("file:") ? rest.slice(rest.lastIndexOf("/") + 1) : rest;
}

/** The calls_remote links of a graph; none when its ontology version predates the link (web_ui before 1.3.0). */
async function remoteLinksOf(hub: Hub, graph: string): Promise<ElementView[]> {
  return listIfDeclared(hub, graph, "link", "calls_remote");
}

function endpointOf(n: ElementView): EndpointView {
  return { id: n.id, graph_id: n.graph_id, type: n.type, natural_key: n.natural_key, label: n.label, retired: false };
}

function asView(e: EndpointView): ElementView {
  return {
    id: e.id,
    kind: "node",
    graph_id: e.graph_id,
    ontology: "technical",
    type: e.type,
    natural_key: e.natural_key,
    label: e.label,
    status: "asserted",
    confidence: "asserted",
    explanation: { level_basis: null, caps: [], status_rule: "asserted", next_step: null },
    attributes: e.type === "file" ? { path: fileOfKey(e.natural_key) } : { file_path: fileOfKey(e.natural_key) },
    evidence_count: 0,
    origin: {
      submission_id: "",
      principal: "",
      team: "",
      person: null,
      tool: null,
      tool_version: null,
      graph_version: 0,
      at: "",
      imported_from: null,
    },
    updated_at: "",
    retired: false,
  };
}

const READS = new Set(["select", "lock", "nextval"]);

/** As view:table_writers says it: a call of a routine may write. */
function writesOf(operations: readonly string[]): boolean {
  return operations.some((o) => !READS.has(o));
}

/** An asserted path before a guessed one, then one that ends on a write, then the shortest. */
function better(a: Way, b: Way): boolean {
  if (a.weak !== b.weak) return !a.weak;
  if (a.writes !== b.writes) return a.writes;
  if (a.via.length !== b.via.length) return a.via.length < b.via.length;
  return a.path.join(">") < b.path.join(">");
}

function sortedUnion(a: readonly string[], b: readonly string[]): string[] {
  return [...new Set([...a, ...b])].sort();
}

/** Keeps per relation the best way, with the accesses and operations of every way. */
class Ways {
  readonly best = new Map<string, Way>();
  readonly holders = new Map<string, Set<string>>();
  add(w: Way): void {
    const k = `${w.relationGraph}\u0000${w.relation}`;
    const old = this.best.get(k);
    const holders = this.holders.get(k) ?? new Set<string>();
    holders.add(w.holder.key);
    this.holders.set(k, holders);
    if (old === undefined) {
      this.best.set(k, w);
      return;
    }
    const access = sortedUnion(old.access, w.access);
    const operations = sortedUnion(old.operations, w.operations);
    this.best.set(k, { ...(better(w, old) ? w : old), access, operations });
  }
}

/** The relation a use names: itself, or the table, view or materialized view of a column. */
function relationOf(target: string, graph: string, relations: Map<string, string>): string | null {
  const type = target.slice(0, target.indexOf(":"));
  // A name no DDL defines: a relation of the data_access graph, or the relation of an unresolved TABLE.COLUMN.
  if (type === "unresolved") {
    if (relations.has(`${graph}\u0000${target}`)) return target;
    const name = target.slice("unresolved:".length);
    const dot = name.lastIndexOf(".");
    return dot < 0 ? null : (relations.get(`${graph}\u0000unresolved:${name.slice(0, dot)}`) ?? null);
  }
  if (RELATION_TYPES.has(type)) return relations.has(`${graph}\u0000${target}`) ? target : null;
  if (type !== "column") return null;
  const name = target.slice("column:".length, target.lastIndexOf("."));
  return relations.get(`${graph}\u0000name:${name}`) ?? null;
}

interface Implementer {
  source: EndpointView;
  status: string;
  through?: string;
  /** Lines of the code that answer other commands (a menu handler with one switch for all of them). */
  skipped?: SkippedLines;
}

interface Local {
  entry: ElementView;
  /** Link type from the entry to the code (code_implements for an entry point and a start point alike). */
  implementedBy: string;
  starts: { key: string; status: string }[];
  reaches: { start: string; weak: boolean; reach: Reach; through?: string; skipped: SkippedLines }[];
  ways: Ways;
  outcome: Outcome;
}

export async function chainScan(
  hubIn: Hub,
  c: ElevationConfig,
  s: ChainSettings,
  log: (m: string) => void = () => {},
  now: () => Date = () => new Date(),
): Promise<ChainResult> {
  const hub = new CachedHub(hubIn);
  const started = now();
  const t0 = Date.now();
  const runId = `chain-${started.toISOString().replace(/[-:.]/g, "").slice(0, 15)}Z`;
  for (const g of [s.webUiGraph, c.technicalGraph])
    if ((await hub.graph(g)) === null) throw new MissingGraphError(`graph ${g} does not exist on the hub`);
  let databaseGraphs = c.databaseGraphs ?? (await hub.databaseGraphs(c.app));
  if (databaseGraphs.length === 0) databaseGraphs = [`database/${c.app}`];
  const existing: string[] = [];
  for (const g of databaseGraphs) if ((await hub.graph(g)) !== null) existing.push(g);
  const hasDataAccess = (await hub.graph(c.dataAccessGraph)) !== null;
  // A part that calls the others over HTTP (a front, a gateway) often has no database of its own: its chain comes
  // through calls_remote only. Without remote calls the data side is simply not read yet: the run still writes the
  // chain run and its breaks (every entry point ends with no_data), and says what to run first.
  if (!hasDataAccess || existing.length === 0) {
    const missing = [...(hasDataAccess ? [] : [c.dataAccessGraph]), ...(existing.length === 0 ? databaseGraphs : [])];
    // Without DDL, data_access still names the tables of its unresolved objects (a Spring Boot service, ddl-auto).
    if (hasDataAccess && existing.length === 0)
      log(
        `no ${missing.join(", ")} on the hub: the tables reached are the names the code gives them (unresolved objects of ${c.dataAccessGraph})`,
      );
    else if (s.remoteGraphs.length === 0 && (await remoteLinksOf(hub, s.webUiGraph)).length === 0)
      log(
        `no ${missing.join(", ")} on the hub: no entry point can reach a table, each ends with the break no_data. Run first: kanopai producer database run (when the DDL exists), then kanopai producer data-access run, then this chain again; a part that only calls others needs calls_remote in ${s.webUiGraph} or REMOTE_GRAPHS`,
      );
    else log(`no ${missing.join(", ")}: this part reaches tables through calls_remote only`);
  }
  databaseGraphs = existing;

  // What the code names in the database, with the status of every access link (a guessed match is a hypothesis).
  const accessLinks: ElementView[] = [];
  if (hasDataAccess) for (const t of ACCESS_LINKS) accessLinks.push(...(await hub.list(c.dataAccessGraph, "link", t)));
  const files = hasDataAccess ? await hub.list(c.dataAccessGraph, "node", "unindexed_file") : [];
  const carry: ElementView[] = [];
  for (const g of databaseGraphs) for (const t of CARRY_LINKS) carry.push(...(await hub.list(g, "link", t)));
  const repositoryLinks: ElementView[] = [];
  if (hasDataAccess)
    for (const t of REPOSITORY_LINKS)
      repositoryLinks.push(...(await listIfDeclared(hub, c.dataAccessGraph, "link", t)));
  const index = new AccessIndex(accessLinks, files, carry, repositoryLinks);
  const links = new Map<string, LinkInfo>();
  for (const l of [...accessLinks, ...carry, ...repositoryLinks]) {
    if (!l.source || !l.target) continue;
    links.set(l.natural_key, {
      link: l.natural_key,
      type: l.type,
      source: l.source,
      target: l.target,
      attributes: l.attributes,
      status: l.status,
    });
  }
  const relations = new Map<string, string>();
  for (const g of databaseGraphs) {
    for (const t of RELATION_TYPES) {
      for (const n of await hub.list(g, "node", t)) {
        relations.set(`${g}\u0000${n.natural_key}`, n.natural_key);
        const name = n.natural_key.slice(n.natural_key.indexOf(":") + 1);
        // A table wins over a view of the same name, which wins over a materialized view.
        if (!relations.has(`${g}\u0000name:${name}`)) relations.set(`${g}\u0000name:${name}`, n.natural_key);
      }
    }
  }
  // Tables no DDL defines: the code names them (an entity's table, a statement), the data_access graph keeps the name.
  if (hasDataAccess) {
    for (const n of await hub.list(c.dataAccessGraph, "node", "unresolved_object")) {
      if (n.attributes.expected_kind === "relation")
        relations.set(`${c.dataAccessGraph}\u0000${n.natural_key}`, n.natural_key);
    }
  }
  // A call to an interface's method goes on into the classes that implement it.
  const implementations = new Map<string, { id: string; key: string }[]>();
  for (const l of await hub.list(c.technicalGraph, "link", "implements")) {
    if (!l.source || !l.target || l.target.graph_id !== c.technicalGraph) continue;
    const list = implementations.get(l.target.natural_key) ?? [];
    list.push({ id: l.source.id, key: l.source.natural_key });
    implementations.set(l.target.natural_key, list);
  }

  const entries = (await hub.list(s.webUiGraph, "node", "entry_point")).sort((a, b) =>
    a.natural_key < b.natural_key ? -1 : 1,
  );
  const implementers = new Map<string, Implementer[]>();
  // A route that CodeGraph already writes in the technical graph (a Spring mapping) is the entry point itself: web_ui
  // links its handler to it instead of writing its own entry_point.
  const technicalRoutes = new Map<string, ElementView>();
  for (const l of await hub.list(s.webUiGraph, "link", "code_implements")) {
    if (!l.source || !l.target) continue;
    const route = l.target.type === "route" && l.target.graph_id === c.technicalGraph;
    if (route && !technicalRoutes.has(l.target.natural_key))
      technicalRoutes.set(l.target.natural_key, asView(l.target));
    if (!route && (l.target.type !== "entry_point" || l.target.graph_id !== s.webUiGraph)) continue;
    const list = implementers.get(l.target.natural_key) ?? [];
    const skipped = l.attributes.other_command_lines;
    list.push({
      source: l.source,
      status: l.status,
      ...(Array.isArray(skipped) ? { skipped: skipped.map(String) } : {}),
    });
    implementers.set(l.target.natural_key, list);
  }
  entries.push(...[...technicalRoutes.values()].sort((a, b) => (a.natural_key < b.natural_key ? -1 : 1)));
  // The start points of a batch graph (a scheduled job, a message consumer, a main), implemented by their code with
  // code_implements as an entry point is (catalog/batch/1.0.0.yaml).
  const starts = new Set<string>();
  if ((await hub.graph(s.batchGraph)) !== null) {
    for (const n of await listIfDeclared(hub, s.batchGraph, "node", "start_point")) {
      entries.push(n);
      starts.add(n.natural_key);
    }
    for (const l of await listIfDeclared(hub, s.batchGraph, "link", "code_implements")) {
      if (!l.source || !l.target || l.target.type !== "start_point" || l.target.graph_id !== s.batchGraph) continue;
      const list = implementers.get(l.target.natural_key) ?? [];
      list.push({ source: l.source, status: l.status });
      implementers.set(l.target.natural_key, list);
    }
    // An OFBiz job runs a service: a transaction of a transaction_engine graph, implemented in turn by its Java class
    // (code_implements, the method in the attribute method_key). The job starts at that method, through the
    // transaction; at the whole class (a hypothesis) when the method is not in the technical graph.
    const services = new Map<string, Map<string, ElementView[]>>();
    for (const key of starts) {
      const list = implementers.get(key) ?? [];
      if (!list.some((i) => i.source.type === "transaction")) continue;
      const code: Implementer[] = [];
      for (const i of list) {
        if (i.source.type !== "transaction") {
          code.push(i);
          continue;
        }
        let byService = services.get(i.source.graph_id);
        if (byService === undefined) {
          byService = new Map();
          for (const l of await listIfDeclared(hub, i.source.graph_id, "link", "code_implements")) {
            if (!l.source || !l.target || l.target.type !== "transaction" || l.source.graph_id !== c.technicalGraph)
              continue;
            const ls = byService.get(l.target.natural_key) ?? [];
            ls.push(l);
            byService.set(l.target.natural_key, ls);
          }
          services.set(i.source.graph_id, byService);
        }
        for (const l of byService.get(i.source.natural_key) ?? []) {
          const methodKey = l.attributes.method_key;
          const method =
            typeof methodKey === "string" && l.source
              ? (await hub.hop(l.source.id, [c.technicalGraph], ["contains"])).nodes.find(
                  (n) => n.natural_key === methodKey,
                )
              : undefined;
          const weak = i.status === "hypothesis" || l.status === "hypothesis" || method === undefined;
          code.push({
            source: method ? endpointOf(method) : (l.source as EndpointView),
            status: weak ? "hypothesis" : "asserted",
            through: i.source.natural_key,
          });
        }
      }
      implementers.set(key, code);
    }
  }
  // A queue between two pieces of code: the sender publishes_to a channel, a consumer start point listens_to it.
  const published = new Map<string, { channel: string; status: string; attributes: ElementView["attributes"] }[]>();
  const listeners = new Map<string, { start: string; status: string }[]>();
  if (starts.size > 0) {
    for (const l of await listIfDeclared(hub, s.batchGraph, "link", "publishes_to")) {
      if (!l.source || !l.target || l.target.type !== "channel") continue;
      const list = published.get(l.source.natural_key) ?? [];
      list.push({ channel: l.target.natural_key, status: l.status, attributes: l.attributes });
      published.set(l.source.natural_key, list);
    }
    for (const l of await listIfDeclared(hub, s.batchGraph, "link", "listens_to")) {
      if (!l.source || !l.target || l.target.type !== "channel") continue;
      const list = listeners.get(l.target.natural_key) ?? [];
      list.push({ start: l.source.natural_key, status: l.status });
      listeners.set(l.target.natural_key, list);
    }
  }
  // A call or a gateway route ends on a web_ui entry point, or on the technical route of a Spring mapping (web_ui
  // writes no entry point for it): both are entries of a chain, this part's when in its own graphs.
  const isEntry = (e: EndpointView) => e.type === "entry_point" || e.type === "route";
  const isLocal = (e: EndpointView) => e.graph_id === s.webUiGraph || e.graph_id === c.technicalGraph;
  // The routes of a gateway: a route entry point leads to the entry points of the part it routes to.
  const routes = new Map<string, ElementView[]>();
  for (const g of [s.webUiGraph, ...s.remoteGraphs]) {
    for (const l of await listIfDeclared(hub, g, "link", "routes_to")) {
      if (!l.source || !l.target || !isEntry(l.target)) continue;
      const list = routes.get(l.source.natural_key) ?? [];
      list.push(l);
      routes.set(l.source.natural_key, list);
    }
  }
  const remoteGraphs = [...new Set([s.webUiGraph, ...s.remoteGraphs])];
  const remoteBySource = new Map<string, ElementView[]>();
  for (const g of remoteGraphs) {
    for (const l of await remoteLinksOf(hub, g)) {
      if (!l.source || !l.target || !isEntry(l.target)) continue;
      const list = remoteBySource.get(l.source.natural_key) ?? [];
      list.push(l);
      remoteBySource.set(l.source.natural_key, list);
    }
  }
  log(
    `chain of ${s.webUiGraph}: ${entries.length - starts.size} entry points, ${starts.size} start points, ` +
      `${implementers.size} implemented, ${accessLinks.length} access links, ${repositoryLinks.length} Spring Data links, ` +
      `${remoteBySource.size} callers of another repository, ${routes.size} gateway routes`,
  );

  const options = {
    technicalGraph: c.technicalGraph,
    ...(hasDataAccess ? { dataAccessGraph: c.dataAccessGraph } : {}),
    maxDepth: c.maxDepth,
    maxNodes: c.maxNodes,
    concurrency: c.concurrency,
    assertedOnly: c.assertedOnly,
    ...(implementations.size > 0 ? { implementations } : {}),
  };
  const reaches = new Map<string, Promise<Reach>>();
  const reachOf = (start: EndpointView, skipped: SkippedLines): Promise<Reach> => {
    const k = `${start.natural_key}|${skipped.join(",")}`;
    let p = reaches.get(k);
    if (p === undefined) {
      // A class implements the entry point as a whole: its containment (its methods) is followed, nothing else's.
      const dir = start.type === "class" ? fileOfKey(start.natural_key) : "\u0000";
      p = reachFrom(hub, dir, [asView(start)], { ...options, skippedLines: skipped });
      reaches.set(k, p);
    }
    return p;
  };

  const waysOfUse = (
    entry: string,
    first0: string,
    ciWeak: boolean,
    reach: Reach,
    u: Use,
    skipped: SkippedLines,
    through?: string,
  ): Way | null => {
    const last = links.get(u.links[u.links.length - 1] as string);
    if (!last) return null;
    const relation = relationOf(u.target, last.target.graph_id, relations);
    if (relation === null) return null;
    const trail = pathTo(reach, u.reached);
    // An OFBiz job: start point, then the service it runs, then the service's code (both code_implements).
    const path = [entry, ...(through ? [through] : []), ...trail];
    const via = [
      first0,
      ...(through ? ["code_implements"] : []),
      ...trail.slice(1).map((k) => reach.nodes.get(k)?.via ?? "calls"),
    ];
    if (u.holder.key !== u.reached) {
      path.push(u.holder.key);
      via.push(u.how);
    }
    const first = links.get(u.links[0] as string);
    if (first && reach.start.includes(u.reached) && skippedBy(first.attributes, skipped)) return null;
    for (const step of u.steps ?? []) {
      path.push(step.key);
      via.push(step.via);
    }
    path.push(u.carriedFrom ?? u.target);
    via.push(u.steps ? last.type : (first?.type ?? u.how));
    if (u.carriedFrom !== undefined) {
      path.push(u.target);
      via.push(last.type);
    }
    if (relation !== u.target) {
      path.push(relation);
      via.push("column_of");
    }
    const weak =
      ciWeak || !c.assertedOnly || u.links.some((k) => (links.get(k)?.status ?? "hypothesis") === "hypothesis");
    return {
      relation,
      relationGraph: last.target.graph_id,
      path,
      via,
      holder: { key: u.holder.key, graph: u.holder.graph },
      citation: u.citation,
      access: first ? [first.type] : [],
      operations: [...new Set(u.operations ?? [])].sort(),
      writes: writesOf(u.operations ?? []),
      weak,
      remoteHops: 0,
    };
  };

  // First pass: inside the repository.
  const locals = new Map<string, Local>();
  for (const entry of entries) {
    const listed = implementers.get(entry.natural_key) ?? [];
    // A gap implementer (unresolved_*) names what nobody read; it is no code, here or elsewhere.
    const all = listed.filter((i) => !i.source.type.startsWith("unresolved_"));
    const own = all.filter((i) => i.source.graph_id === c.technicalGraph);
    const local: Local = {
      entry,
      implementedBy: "code_implements",
      starts: own.map((i) => ({ key: i.source.natural_key, status: i.status })),
      reaches: [],
      ways: new Ways(),
      outcome:
        all.length === 0
          ? listed.length > 0
            ? "not_read"
            : "no_code"
          : own.length === 0
            ? "code_elsewhere"
            : "no_data",
    };
    for (const i of own) {
      const skipped = i.skipped ?? [];
      const reach = await reachOf(i.source, skipped);
      const weak = i.status === "hypothesis";
      local.reaches.push({
        start: i.source.natural_key,
        weak,
        reach,
        skipped,
        ...(i.through ? { through: i.through } : {}),
      });
      for (const list of usesOf(reach, index, c.dataAccessGraph).values()) {
        for (const u of list) {
          const w = waysOfUse(entry.natural_key, local.implementedBy, weak, reach, u, skipped, i.through);
          if (w) local.ways.add(w);
        }
      }
    }
    locals.set(entry.natural_key, local);
  }

  // Second pass: through calls_remote, to the ways of the called entry point (this graph's, computed above, or
  // another repository's, read from its chain graph).
  const stored = new Map<string, Map<string, Way[]>>();
  const storedOf = async (webUi: string): Promise<Map<string, Way[]>> => {
    let m = stored.get(webUi);
    if (m !== undefined) return m;
    m = new Map();
    const g = chainGraphOf(webUi);
    if ((await hub.graph(g)) !== null) {
      for (const l of await hub.list(g, "link", "reaches_data")) {
        if (!l.source || !l.target) continue;
        const a = l.attributes;
        const strings = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
        const w: Way = {
          relation: l.target.natural_key,
          relationGraph: l.target.graph_id,
          path: strings(a.path),
          via: strings(a.via),
          holder: { key: String(a.holder ?? ""), graph: "" },
          citation: String(a.citation ?? ""),
          access: strings(a.access),
          operations: strings(a.operations),
          writes: writesOf(strings(a.operations)),
          weak: l.status === "hypothesis",
          remoteHops: typeof a.remote_hops === "number" ? a.remote_hops : 0,
        };
        const list = m.get(l.source.natural_key) ?? [];
        list.push(w);
        m.set(l.source.natural_key, list);
      }
    }
    stored.set(webUi, m);
    return m;
  };
  const remoteWithout = new Set<string>();
  const composed = new Map<string, Ways>();
  const remoteCount = new Map<string, number>();
  const compose = async (key: string, stack: readonly string[]): Promise<Ways> => {
    const done = composed.get(key);
    if (done !== undefined) return done;
    const local = locals.get(key) as Local;
    const ways = new Ways();
    for (const w of local.ways.best.values()) ways.add(w);
    let calls = 0;
    // A gateway route: the ways of the entry points it routes to, one hop further.
    for (const l of routes.get(key) ?? []) {
      const t = l.target as EndpointView;
      let targetWays: Way[];
      if (isLocal(t)) {
        if (t.natural_key === key || stack.includes(t.natural_key) || stack.length >= MAX_REMOTE) continue;
        if (!locals.has(t.natural_key)) continue;
        targetWays = [...(await compose(t.natural_key, [...stack, key])).best.values()];
      } else {
        targetWays = (await storedOf(t.graph_id)).get(t.natural_key) ?? [];
        if (targetWays.length === 0) remoteWithout.add(`${t.graph_id}::${t.natural_key}`);
      }
      calls++;
      for (const tw of targetWays) {
        ways.add({
          ...tw,
          path: [key, ...(tw.path.length > 0 ? tw.path : [t.natural_key, tw.relation])],
          via: ["routes_to", ...(tw.via.length > 0 ? tw.via : ["reaches_data"])],
          weak: tw.weak || l.status === "hypothesis" || !c.assertedOnly,
          remoteHops: 1 + tw.remoteHops,
        });
      }
    }
    for (const { weak, reach, skipped } of local.reaches) {
      for (const n of reach.nodes.values()) {
        for (const l of remoteBySource.get(n.key) ?? []) {
          const t = l.target as EndpointView;
          if (t.natural_key === key && isLocal(t)) continue;
          if (reach.start.includes(n.key) && skippedBy(l.attributes, skipped)) continue;
          calls++;
          let targetWays: Way[];
          if (isLocal(t)) {
            if (stack.includes(t.natural_key) || stack.length >= MAX_REMOTE || !locals.has(t.natural_key)) continue;
            targetWays = [...(await compose(t.natural_key, [...stack, key])).best.values()];
          } else {
            targetWays = (await storedOf(t.graph_id)).get(t.natural_key) ?? [];
            if (targetWays.length === 0) remoteWithout.add(`${t.graph_id}::${t.natural_key}`);
          }
          const trail = pathTo(reach, n.key);
          for (const tw of targetWays) {
            const path = [key, ...trail, ...(tw.path.length > 0 ? tw.path : [t.natural_key, tw.relation])];
            const via = [
              "code_implements",
              ...trail.slice(1).map((k) => reach.nodes.get(k)?.via ?? "calls"),
              "calls_remote",
              ...(tw.via.length > 0 ? tw.via : ["reaches_data"]),
            ];
            ways.add({
              relation: tw.relation,
              relationGraph: tw.relationGraph,
              path,
              via,
              holder: { key: n.key, graph: c.technicalGraph },
              citation: n.startLine > 0 ? `${n.file}:${n.startLine}` : n.file,
              access: tw.access,
              operations: tw.operations,
              writes: tw.writes,
              weak: weak || tw.weak || l.status === "hypothesis" || !c.assertedOnly,
              remoteHops: 1 + tw.remoteHops,
            });
          }
        }
      }
    }
    // A message sent on a queue: the ways of the start points that listen to it, one hop further.
    for (const { weak, reach, skipped } of local.reaches) {
      for (const n of reach.nodes.values()) {
        for (const p of published.get(n.key) ?? []) {
          if (reach.start.includes(n.key) && skippedBy(p.attributes, skipped)) continue;
          for (const li of listeners.get(p.channel) ?? []) {
            if (li.start === key || stack.includes(li.start) || stack.length >= MAX_REMOTE || !locals.has(li.start))
              continue;
            calls++;
            const trail = pathTo(reach, n.key);
            for (const tw of (await compose(li.start, [...stack, key])).best.values()) {
              ways.add({
                ...tw,
                path: [key, ...trail, p.channel, ...tw.path],
                via: [
                  "code_implements",
                  ...trail.slice(1).map((k) => reach.nodes.get(k)?.via ?? "calls"),
                  "publishes_to",
                  "listens_to",
                  ...tw.via,
                ],
                holder: { key: n.key, graph: c.technicalGraph },
                citation: n.startLine > 0 ? `${n.file}:${n.startLine}` : n.file,
                weak: weak || tw.weak || p.status === "hypothesis" || li.status === "hypothesis" || !c.assertedOnly,
                remoteHops: 1 + tw.remoteHops,
              });
            }
          }
        }
      }
    }
    remoteCount.set(key, calls);
    composed.set(key, ways);
    return ways;
  };

  const items: DeltaItem[] = [];
  const rows: EntryRow[] = [];
  const byOutcome: Record<Outcome, number> = { complete: 0, no_code: 0, no_data: 0, code_elsewhere: 0, not_read: 0 };
  let weakLinks = 0;
  let exhausted = 0;
  for (const entry of entries) {
    const local = locals.get(entry.natural_key) as Local;
    const ways = await compose(entry.natural_key, []);
    const outcome: Outcome = ways.best.size > 0 ? "complete" : local.outcome;
    byOutcome[outcome]++;
    const nodes = new Set<string>();
    let depth = 0;
    let stopped = false;
    for (const r of local.reaches) {
      for (const k of r.reach.nodes.keys()) nodes.add(k);
      depth = Math.max(depth, r.reach.depthReached);
      stopped ||= r.reach.exhausted;
    }
    if (stopped) exhausted++;
    rows.push({
      entry_point: entry.natural_key,
      outcome,
      starts: local.starts.map((x) => x.key),
      nodes: nodes.size,
      depth_reached: depth,
      exhausted: stopped,
      relations: ways.best.size,
      remote_calls: remoteCount.get(entry.natural_key) ?? 0,
    });
    const sorted = [...ways.best.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
    for (const [k, w] of sorted) {
      if (w.weak) weakLinks++;
      const hops = w.via.length;
      items.push({
        op: "upsert_link",
        type: "reaches_data",
        source: { key: entry.natural_key, graph: entry.graph_id },
        target: { key: w.relation, graph: w.relationGraph },
        attributes: {
          hops,
          path: w.path,
          via: w.via,
          holder: w.holder.key,
          ...(w.citation === "" ? {} : { citation: w.citation }),
          access: w.access,
          operations: w.operations,
          remote_hops: w.remoteHops,
          paths: ways.holders.get(k)?.size ?? 1,
        },
        evidence: [
          {
            family: w.weak ? "inference" : "code",
            target: { element: { key: w.holder.key, graph: w.holder.graph } },
            ...(w.citation === "" ? {} : { citation: w.citation }),
            note: `${hops} hops: ${w.path.map(shortName).join(" > ")}${w.weak ? " (one link of the path is a hypothesis)" : ""}`,
          },
        ],
      } as DeltaItem);
    }
  }
  const linkCount = items.length;
  const remoteCalls = rows.reduce((n, r) => n + r.remote_calls, 0);
  const graphs = [
    s.webUiGraph,
    c.technicalGraph,
    ...(hasDataAccess ? [c.dataAccessGraph] : []),
    ...databaseGraphs,
    ...remoteGraphs.slice(1),
    ...(starts.size > 0 ? [s.batchGraph] : []),
  ];
  // 1.1.0 only when a link needs it, or when the graph is already there: a hub without Spring Data or batch graph
  // keeps its chain in 1.0.0.
  const needs11 = items.some(
    (i) =>
      i.op === "upsert_link" &&
      (((i.target as { graph?: string }).graph ?? "") === c.dataAccessGraph ||
        ((i.source as { graph?: string }).graph ?? "") === s.batchGraph ||
        ((i.source as { graph?: string }).graph ?? "") === c.technicalGraph),
  );
  const ontology =
    needs11 || (await hub.graph(s.chainGraph))?.ontology === CHAIN_ONTOLOGY_11 ? CHAIN_ONTOLOGY_11 : CHAIN_ONTOLOGY;
  items.push({
    op: "upsert_node",
    type: "chain_run",
    key: `chain_run:${c.app}`,
    attributes: {
      application: c.app,
      entry_points: entries.length,
      complete: byOutcome.complete,
      no_code: byOutcome.no_code,
      no_data: byOutcome.no_data,
      code_elsewhere: byOutcome.code_elsewhere,
      ...(ontology === CHAIN_ONTOLOGY_11 ? { not_read: byOutcome.not_read } : {}),
      links: linkCount,
      remote_calls: remoteCalls,
      remote_without_chain: remoteWithout.size,
      max_depth: c.maxDepth,
      exhausted,
      graphs,
    },
    evidence: [
      {
        family: "inference",
        target: { uri: `kanopai-chain:${runId}` },
        note: `Counts computed by the chain run ${runId} from the graphs it read.`,
      },
    ],
  } as DeltaItem);
  const header: SubmissionHeader = {
    graph: s.chainGraph,
    ontology,
    title: `Chain of ${s.webUiGraph}: the tables each entry point reaches`,
    scope: [`application:${c.app}`],
    replace_scope: "graph",
    tool: { ...CHAIN_TOOL, run_id: runId },
    ...(c.onBehalfOf === null ? {} : { on_behalf_of: { person: c.onBehalfOf } }),
  };
  const report: ChainReport = {
    run_id: runId,
    started_at: started.toISOString(),
    ms: Date.now() - t0,
    mcp_calls: hub.calls,
    graphs,
    max_depth: c.maxDepth,
    max_nodes: c.maxNodes,
    asserted_only: c.assertedOnly,
    entry_points: entries.length,
    by_outcome: byOutcome,
    links: linkCount,
    hypothesis_links: weakLinks,
    remote_calls: remoteCalls,
    remote_without_chain: [...remoteWithout].sort(),
    rows,
  };
  return { header, items, report };
}

export function writeChainOutputs(path: string, r: ChainResult): string {
  mkdirSync(dirname(path), { recursive: true });
  const lines = [JSON.stringify({ header: r.header }), ...r.items.map((it) => JSON.stringify(it))];
  writeFileSync(path, `${lines.join("\n")}\n`);
  const reportPath = `${path.replace(/\.ndjson$/, "")}.report.json`;
  writeFileSync(reportPath, `${JSON.stringify(r.report, null, 2)}\n`);
  return reportPath;
}

export function chainSummaryLines(r: ChainReport): string[] {
  const share = r.entry_points === 0 ? 0 : Math.round((100 * r.by_outcome.complete) / r.entry_points);
  return [
    `entry points: ${r.entry_points}; complete chain: ${r.by_outcome.complete} (${share} %)`,
    `breaks: no code ${r.by_outcome.no_code}, code reaches no table ${r.by_outcome.no_data}, code in another technical graph ${r.by_outcome.code_elsewhere}, ` +
      `implemented by what no reader read (a gap, such as a service a job runs) ${r.by_outcome.not_read}`,
    `reaches_data links: ${r.links} (${r.hypothesis_links} at hypothesis); calls_remote followed: ${r.remote_calls}` +
      (r.remote_without_chain.length > 0
        ? `; called entry points without a chain yet: ${r.remote_without_chain.length} (run their application's chain first)`
        : ""),
    `run ${r.run_id}: ${r.mcp_calls} MCP calls, ${(r.ms / 1000).toFixed(1)} s`,
  ];
}
