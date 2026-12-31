// The routes of the control tower (docs/AGENTIC-BRIEF.md section 8) under /app/api: what the four screens read in one
// call each, assembled from the read layer and the submission service, plus the two writes decided for the screen
// (deleting a view, decision 13) and the export of a view as a standalone file (decision 12). Everything else the
// screens do goes through POST /mcp, as the rest of the frontend.
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import type {
  ElementView,
  ErrorCode,
  GraphView,
  Page,
  PendingDecision,
  Principal,
  SubmissionSummary,
  ViewCell,
} from "../contract/index.ts";
import { PENDING_NATURES } from "../contract/index.ts";
import type { EndpointSpec } from "../ontology/index.ts";
import { toolErrorOf } from "./errors.ts";
import { errorData, log } from "./log.ts";
import { authenticated, sendError, sendJson } from "./respond.ts";
import type { AppContext } from "./types.ts";

export const TOWER_PREFIX = "/app/api/";

const HEALTH_TIMEOUT_MS = 3000;

export async function neo4jAnswers(ctx: AppContext): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), HEALTH_TIMEOUT_MS);
  });
  const ping = ctx.store.writer
    .getServerInfo({ database: ctx.store.database })
    .then(() => true)
    .catch(() => false);
  try {
    return await Promise.race([ping, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

const STATUS_OF: Readonly<Record<ErrorCode, number>> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  INVALID_ARGUMENT: 400,
  VALIDATION_FAILED: 400,
  LIMIT_EXCEEDED: 413,
  PARTITION_REQUIRED: 400,
  CONFLICT: 409,
  STALE_DIFF: 409,
  INVALID_STATE: 409,
  UNKNOWN_ANCHORS: 400,
  INTERNAL: 500,
};

function sendThrown(res: ServerResponse, e: unknown, path: string): void {
  const error = toolErrorOf(e);
  if (error.code === "INTERNAL") log("error", "tower route failed", { path, ...errorData(e) });
  sendError(res, STATUS_OF[error.code], error.code, error.message, error.hint);
}

/** Every page of a paged read; bounded so that a runaway cursor never loops. */
async function allPages<T>(read: (cursor: string | undefined) => Promise<Page<T>>, maxPages = 50): Promise<T[]> {
  const out: T[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < maxPages; i++) {
    const page = await read(cursor);
    out.push(...page.items);
    if (page.next_cursor === null) break;
    cursor = page.next_cursor;
  }
  return out;
}

const ontologyName = (ref: string): string => ref.split("@")[0] ?? ref;

async function allGraphs(ctx: AppContext): Promise<GraphView[]> {
  return allPages((cursor) => ctx.read.listGraphs({ limit: 100, ...(cursor === undefined ? {} : { cursor }) }));
}

// --- GET /app/api/hub ----------------------------------------------------------------------------------------------

/** Kinds of part that serve requests or start on their own: without an entry or start point, their calls are unread. */
const SERVING_KINDS: ReadonlySet<string> = new Set(["service", "server", "function", "batch", "worker"]);

export interface PartReadInPart {
  platform: string;
  part: string;
  kind: string | null;
  technologies: string[];
  /** not_loaded: no file of the part is in a technical graph; no_entry_point: its code is read, its entry points not. */
  reason: "not_loaded" | "no_entry_point";
}

/**
 * The parts « lues en partie » of every platform, from view:parts_status (one run per landscape graph). Null with the
 * reason when the view cannot run (not seeded yet, Neo4j refusing): the screen then says it does not know.
 */
async function partsReadInPart(
  ctx: AppContext,
  graphs: readonly GraphView[],
): Promise<{ parts: PartReadInPart[] | null; error: string | null }> {
  const parts: PartReadInPart[] = [];
  for (const g of graphs) {
    if (ontologyName(g.ontology) !== "landscape" || !g.id.startsWith("landscape/")) continue;
    const platform = `application:${g.id.slice("landscape/".length)}`;
    let run: Awaited<ReturnType<AppContext["read"]["runView"]>>;
    try {
      run = await ctx.read.runView({ view: "view:parts_status", parameters: { application: platform }, limit: 1000 });
    } catch (e) {
      return { parts: null, error: toolErrorOf(e).message };
    }
    const at = (name: string) => run.columns.indexOf(name);
    const num = (row: ViewCell[], name: string) => {
      const v = row[at(name)];
      return typeof v === "number" ? v : 0;
    };
    for (const row of run.rows) {
      const kind = typeof row[at("kind")] === "string" ? (row[at("kind")] as string) : null;
      const reason =
        num(row, "files") === 0
          ? "not_loaded"
          : kind !== null && SERVING_KINDS.has(kind) && num(row, "entry_points") + num(row, "start_points") === 0
            ? "no_entry_point"
            : null;
      if (reason === null) continue;
      const tech = row[at("technologies")];
      parts.push({
        platform,
        part: String(row[at("part")]),
        kind,
        technologies: Array.isArray(tech) ? tech.filter((t): t is string => typeof t === "string") : [],
        reason,
      });
    }
  }
  return { parts, error: null };
}

export interface HubGraph {
  id: string;
  ontology: string;
  ontology_version: string;
  coverage: "complete" | "partial" | null;
  covers: string | null;
  excludes: string[];
  declared_by: string | null;
  last_write_at: string;
  nodes: number;
  links: number;
}

export interface HubStatus {
  version: string;
  neo4j: boolean;
  queue_length: number;
  /** The hub records no backup: always null until something writes one (DECISIONS 32.23 says what to back up). */
  last_backup_at: null;
  code_read_at: string | null;
  graphs: HubGraph[];
  parts_read_in_part: PartReadInPart[] | null;
  parts_read_in_part_error: string | null;
  pending: { total: number; by_nature: Record<string, number>; items: PendingDecision[] };
  recent_submissions: SubmissionSummary[];
}

const PENDING_SHOWN = 100;

/**
 * What waits for a person, over the whole hub. The queue is bounded by a graph (reads never scan the whole hub), so it
 * is read graph by graph; proposals come with the governance graph only, so nothing is counted twice. Only the `human`
 * class: the lots an agent or a reader works off are not what the tower's reader decides.
 */
async function pendingForPeople(ctx: AppContext, graphs: readonly GraphView[]): Promise<HubStatus["pending"]> {
  const items: PendingDecision[] = [];
  const byNature: Record<string, number> = {};
  let total = 0;
  for (const g of graphs) {
    const page = await ctx.read.listPendingDecisions({ graph_id: g.id, triage: ["human"], limit: PENDING_SHOWN });
    // counts.total and counts.by_nature are those of the whole queue; by_triage holds the count of the class asked for.
    total += page.counts.by_triage?.human ?? page.items.length;
    for (const item of page.items) byNature[item.nature] = (byNature[item.nature] ?? 0) + 1;
    items.push(...page.items);
  }
  // what a person grants or refuses comes first: the cut below must never hide it
  const rank = (i: PendingDecision) => (i.nature === "governance_decision" ? -1 : PENDING_NATURES.indexOf(i.nature));
  items.sort((a, b) => rank(a) - rank(b));
  return { total, by_nature: byNature, items: items.slice(0, PENDING_SHOWN) };
}

async function hubStatus(ctx: AppContext, principal: Principal): Promise<HubStatus> {
  const graphs = await allGraphs(ctx);
  // the reading of the code itself, not a later write (a verdict) nor a reading of what is drawn from it
  const code = graphs
    .filter((g) => ontologyName(g.ontology) === "technical")
    .map((g) => g.last_replace?.at ?? g.version_at);
  const pending = await pendingForPeople(ctx, graphs);
  const recent = await ctx.submissions.list({ limit: 10 }, principal);
  const parts = await partsReadInPart(ctx, graphs);
  let queueLength = 0;
  try {
    queueLength = ctx.submissions.queueLength();
  } catch (e) {
    log("warn", "queue length unavailable", errorData(e));
  }
  return {
    version: ctx.config.version,
    neo4j: await neo4jAnswers(ctx),
    queue_length: queueLength,
    last_backup_at: null,
    code_read_at: code.length === 0 ? null : code.reduce((a, b) => (a > b ? a : b)),
    graphs: graphs
      .map((g) => ({
        id: g.id,
        ontology: ontologyName(g.ontology),
        ontology_version: g.ontology_version,
        coverage: g.perimeter?.coverage ?? null,
        covers: g.perimeter?.covers ?? null,
        excludes: g.perimeter?.excludes ?? [],
        declared_by: g.perimeter?.declared_by ?? null,
        last_write_at: g.version_at,
        nodes: g.counts.nodes,
        links: g.counts.links,
      }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    parts_read_in_part: parts.parts,
    parts_read_in_part_error: parts.error,
    pending,
    recent_submissions: recent.items,
  };
}

// --- GET /app/api/catalog ------------------------------------------------------------------------------------------

const examplesSchema = z.strictObject({
  kanopai_examples: z.literal(1),
  examples: z.record(
    z.string(),
    z.array(z.strictObject({ request: z.string().min(1), needs: z.array(z.string().min(1)).min(1) })),
  ),
});
export type ExamplesFile = z.infer<typeof examplesSchema>;

/** The example requests next to audiences.yaml (config/examples.yaml); an absent file is no example. */
export function examplesFileOf(ctx: AppContext): string {
  return join(dirname(ctx.config.audiencesFile), "examples.yaml");
}

export async function loadExamples(file: string): Promise<ExamplesFile["examples"]> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw e;
  }
  const res = examplesSchema.safeParse(parse(text, { uniqueKeys: true }) ?? {});
  if (!res.success) {
    const issues = res.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
    throw new Error(`examples file ${file}: ${issues.join("; ")}`);
  }
  return res.data.examples;
}

function endsOf(specs: readonly EndpointSpec[], own: string): string[] {
  const out: string[] = [];
  for (const s of specs) {
    if (s.types === "*") out.push(`${s.scope === "any_graph" ? s.ontology : own}/*`);
    else for (const t of s.types) out.push(s.scope === "any_graph" && s.ontology !== own ? `${s.ontology}/${t}` : t);
  }
  return [...new Set(out)].sort();
}

export interface CatalogEntry {
  name: string;
  version: string;
  status: "published" | "deprecated";
  versions: string[];
  description: string;
  audience: string[];
  node_types: { name: string; description: string; natural_key_example: string }[];
  /** typical: the "source->target" pairs the ontology calls typical; empty when it names none. */
  link_types: {
    name: string;
    class: string;
    description: string;
    sources: string[];
    targets: string[];
    typical: string[];
  }[];
  graphs: { id: string; coverage: "complete" | "partial" | null; last_write_at: string }[];
  examples: { request: string; needs: string[]; answerable: boolean; missing: string[] }[];
}

async function catalogRead(ctx: AppContext): Promise<{ ontologies: CatalogEntry[] }> {
  const [graphs, examples] = await Promise.all([allGraphs(ctx), loadExamples(examplesFileOf(ctx))]);
  const withGraph = new Set(graphs.map((g) => ontologyName(g.ontology)));
  const audiences = new Map(ctx.read.catalog().ontologies.map((o) => [o.ref, o.audience as string[]]));
  const names = [...new Set(ctx.catalog.list().map((o) => o.name))].sort();
  const ontologies = names.map((name): CatalogEntry => {
    const o = ctx.catalog.get(name);
    const versions = ctx.catalog
      .list()
      .filter((x) => x.name === name)
      .map((x) => x.version);
    return {
      name,
      version: o.version,
      status: o.status,
      versions,
      description: o.description,
      audience: audiences.get(o.ref) ?? o.audience,
      node_types: Object.values(o.node_types)
        .filter((t) => !t.builtin)
        .map((t) => ({ name: t.name, description: t.description, natural_key_example: t.natural_key.example })),
      link_types: Object.values(o.link_types).map((l) => ({
        name: l.name,
        class: l.class,
        description: l.description,
        sources: endsOf(l.source, name),
        targets: endsOf(l.target, name),
        typical: [...l.typical],
      })),
      graphs: graphs
        .filter((g) => ontologyName(g.ontology) === name)
        .map((g) => ({ id: g.id, coverage: g.perimeter?.coverage ?? null, last_write_at: g.version_at })),
      examples: (examples[name] ?? []).map((x) => {
        const missing = x.needs.filter((n) => !withGraph.has(n));
        return { request: x.request, needs: x.needs, answerable: missing.length === 0, missing };
      }),
    };
  });
  return { ontologies };
}

// --- /app/api/views ------------------------------------------------------------------------------------------------

const VIEWS_GRAPH = "views";
const SLUG = /^[a-z0-9][a-z0-9_-]{0,62}$/;

/** The keys of the views shipped with the hub: config/seed-views.ndjson, next to audiences.yaml. */
async function shippedKeys(ctx: AppContext): Promise<Set<string>> {
  let text: string;
  try {
    text = await readFile(join(dirname(ctx.config.audiencesFile), "seed-views.ndjson"), "utf8");
  } catch {
    return new Set();
  }
  const keys = new Set<string>();
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    try {
      const key = (JSON.parse(line) as { key?: unknown }).key;
      if (typeof key === "string") keys.add(key);
    } catch {
      // A broken line is the launcher's concern: it refuses the file at start.
    }
  }
  return keys;
}

export interface TowerView {
  key: string;
  name: string;
  description: string;
  presentation: string;
  scope: string;
  parameters: string[];
  language: string | null;
  author: string;
  on_behalf_of: string | null;
  created_at: string;
  updated_at: string;
  shipped: boolean;
}

function towerView(e: ElementView, shipped: ReadonlySet<string>): TowerView {
  const a = e.attributes;
  const str = (k: string) => (typeof a[k] === "string" ? (a[k] as string) : "");
  return {
    key: e.natural_key,
    name: str("name") || e.label,
    description: str("description"),
    presentation: str("presentation"),
    scope: str("scope"),
    parameters: Array.isArray(a.parameters) ? a.parameters.filter((p): p is string => typeof p === "string") : [],
    language: str("language") || null,
    author: e.origin.principal,
    on_behalf_of: e.origin.person ?? null,
    created_at: e.origin.at,
    updated_at: e.updated_at,
    shipped: shipped.has(e.natural_key),
  };
}

async function allViews(ctx: AppContext): Promise<ElementView[]> {
  try {
    return await allPages((cursor) =>
      ctx.read.findElements({
        graph_id: VIEWS_GRAPH,
        kind: "node",
        type: "view",
        limit: 200,
        ...(cursor === undefined ? {} : { cursor }),
      }),
    );
  } catch (e) {
    if (toolErrorOf(e).code === "NOT_FOUND") return [];
    throw e;
  }
}

async function viewsRead(ctx: AppContext): Promise<{ mission: TowerView[]; shipped: TowerView[] }> {
  const [views, keys] = await Promise.all([allViews(ctx), shippedKeys(ctx)]);
  const all = views.map((v) => towerView(v, keys));
  return {
    mission: all.filter((v) => !v.shipped).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
    shipped: all.filter((v) => v.shipped).sort((a, b) => (a.key < b.key ? -1 : 1)),
  };
}

async function oneView(ctx: AppContext, slug: string): Promise<ElementView | null> {
  const key = `view:${slug}`;
  const page = await ctx.read.findElements({
    graph_id: VIEWS_GRAPH,
    kind: "node",
    type: "view",
    natural_key_prefix: key,
    limit: 200,
  });
  return page.items.find((e) => e.natural_key === key) ?? null;
}

/** The words recorded as the go of the solo reviewer when he deletes a view from the screen (DESIGN.md 5.7). */
export const DELETE_GO = "Suppression de la vue demandée depuis la tour de contrôle";

/**
 * DELETE /app/api/views/<slug>: a submission that removes the view, made by the caller. The views graph is always
 * reviewed (view@1.1.0): on a solo hub the solo reviewer's click is his go and the removal is approved at once; on a
 * hub of several people it waits in the queue for another person, and the route says so (202).
 */
/** How long a deletion waits for the hub to apply it before answering anyway. */
const DELETE_WAIT_MS = 10_000;

async function deleteView(ctx: AppContext, principal: Principal, res: ServerResponse, slug: string): Promise<void> {
  if (ctx.keys?.readOnly(principal.id)) {
    sendError(res, 403, "FORBIDDEN", `key ${principal.id} reads only`, "Use a key that may write the views graph.");
    return;
  }
  const view = await oneView(ctx, slug);
  if (view === null) {
    sendError(res, 404, "NOT_FOUND", `no view view:${slug}`, "GET /app/api/views lists them.");
    return;
  }
  if ((await shippedKeys(ctx)).has(view.natural_key)) {
    sendError(
      res,
      409,
      "INVALID_STATE",
      `${view.natural_key} is shipped with the hub`,
      "A shipped view comes back at the next start of the hub; only the views written for the mission are deleted.",
    );
    return;
  }
  const graph = await ctx.read.getGraph({ graph_id: VIEWS_GRAPH });
  let summary: SubmissionSummary = await ctx.submissions.submit(
    principal,
    {
      graph: VIEWS_GRAPH,
      ontology: `${ontologyName(graph.ontology)}@${graph.ontology_version}`,
      title: `Delete ${view.natural_key} from the control tower`,
    },
    [{ op: "remove", ref: { key: view.natural_key }, reason: "deleted from the control tower" }],
  );
  if (summary.status === "pending_review" && principal.id === ctx.principals.soloReviewer) {
    summary = await ctx.submissions.review(principal, summary.id, "approve", DELETE_GO, summary.diff_hash ?? undefined);
  }
  // The hub applies a granted submission in the background: answer once the view is gone, so the gallery the screen
  // reads next does not still list it.
  if (summary.status === "approved" || summary.status === "applying") {
    await ctx.submissions.waitDone(summary.id, DELETE_WAIT_MS);
    summary = await ctx.submissions.get(summary.id);
  }
  const deleted = ["approved", "applying", "applied"].includes(summary.status);
  log("info", "view deleted from the tower", { by: principal.id, view: view.natural_key, status: summary.status });
  sendJson(res, deleted ? 200 : 202, { deleted, submission: summary });
}

// --- GET /app/api/views/<slug>/export ------------------------------------------------------------------------------

const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function cellText(c: ViewCell): string {
  if (c === null) return "";
  if (typeof c === "string") return c;
  if (typeof c === "number" || typeof c === "boolean") return String(c);
  if (Array.isArray(c)) return c.map(cellText).join(", ");
  if (typeof c.natural_key === "string" && typeof c.label === "string")
    return c.label === c.natural_key ? c.label : `${c.label} (${c.natural_key})`;
  return JSON.stringify(c);
}

/** The view's declared parameters bound from the query string, typed as run_view wants them. */
function boundParameters(
  declared: readonly string[],
  query: URLSearchParams,
): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const d of declared) {
    const [name = "", rawType = "string"] = d.split(":");
    const type = rawType.replace(/\?$/, "");
    const value = query.get(name);
    if (value === null) continue;
    out[name] = type === "integer" ? Number(value) : type === "boolean" ? value === "true" : value;
  }
  return out;
}

const frenchDate = (iso: string): string =>
  // the file travels: the hour is said in UTC, and says so
  `${new Date(iso).toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "UTC" })} UTC`;

export function exportHtml(
  view: TowerView,
  parameters: Record<string, string | number | boolean>,
  run: { columns: string[]; rows: ViewCell[][]; truncated: boolean },
  at: Date,
): string {
  const params = Object.entries(parameters)
    .map(([k, v]) => `<code>${escapeHtml(k)} = ${escapeHtml(String(v))}</code>`)
    .join(" ");
  const head = run.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join("");
  const body = run.rows
    .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(cellText(c))}</td>`).join("")}</tr>`)
    .join("\n");
  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<title>${escapeHtml(view.name)}</title>
<style>
body{font-family:system-ui,sans-serif;color:#121a38;margin:32px;}
h1{font-weight:300;font-size:28px;margin:0 0 8px;}
p{font-size:13px;color:#4a5675;max-width:900px;}
code{font-family:ui-monospace,monospace;font-size:12px;}
table{border-collapse:collapse;font-size:12px;margin-top:16px;}
th,td{border:1px solid #dfe4ee;padding:4px 8px;text-align:left;vertical-align:top;}
th{background:#f4f6fa;font-family:ui-monospace,monospace;font-weight:500;}
</style>
</head>
<body>
<h1>${escapeHtml(view.name)}</h1>
<p>Vue <code>${escapeHtml(view.key)}</code> · ${escapeHtml(view.presentation)} · écrite par ${escapeHtml(view.author)} le ${escapeHtml(frenchDate(view.created_at))} · exportée du hub le ${escapeHtml(frenchDate(at.toISOString()))}${params === "" ? "" : ` · ${params}`}</p>
<p>${escapeHtml(view.description)}</p>
<table>
<thead><tr>${head}</tr></thead>
<tbody>
${body}
</tbody>
</table>
<p>${run.rows.length} lignes${run.truncated ? ", les suivantes ne sont pas dans ce fichier" : ""}.</p>
</body>
</html>
`;
}

async function exportView(
  ctx: AppContext,
  res: ServerResponse,
  req: IncomingMessage,
  slug: string,
  query: URLSearchParams,
): Promise<void> {
  const element = await oneView(ctx, slug);
  if (element === null) {
    sendError(res, 404, "NOT_FOUND", `no view view:${slug}`, "GET /app/api/views lists them.");
    return;
  }
  const view = towerView(element, await shippedKeys(ctx));
  const parameters = boundParameters(view.parameters, query);
  const run = await ctx.read.runView({ view: view.key, parameters, limit: 1000 });
  const html = exportHtml(view, parameters, run, new Date());
  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "content-length": String(Buffer.byteLength(html)),
    "content-disposition": `attachment; filename="${slug}.html"`,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(req.method === "HEAD" ? undefined : html);
}

// --- routing -------------------------------------------------------------------------------------------------------

function methodNotAllowed(req: IncomingMessage, res: ServerResponse, path: string, allow: string): void {
  sendError(res, 405, "INVALID_ARGUMENT", `${req.method ?? "?"} is not supported on ${path}`, `Use ${allow}.`, {
    allow,
  });
}

/** Answers a request under /app/api/; false for any other path. Every route is authenticated. */
export async function towerRoute(
  ctx: AppContext,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<boolean> {
  const path = url.pathname;
  if (!path.startsWith(TOWER_PREFIX)) return false;
  const principal = authenticated(ctx.principals, req, res);
  if (principal === null) return true;
  req.resume();
  const read = req.method === "GET" || req.method === "HEAD";
  const rest = path.slice(TOWER_PREFIX.length);
  const view = /^views\/([^/]+)(\/export)?$/.exec(rest);
  try {
    if (rest === "hub") {
      if (read) sendJson(res, 200, await hubStatus(ctx, principal));
      else methodNotAllowed(req, res, path, "GET");
    } else if (rest === "catalog") {
      if (read) sendJson(res, 200, await catalogRead(ctx));
      else methodNotAllowed(req, res, path, "GET");
    } else if (rest === "views") {
      if (read) sendJson(res, 200, await viewsRead(ctx));
      else methodNotAllowed(req, res, path, "GET");
    } else if (view !== null) {
      const slug = view[1] ?? "";
      if (!SLUG.test(slug)) {
        sendError(res, 400, "INVALID_ARGUMENT", `not a view slug: ${JSON.stringify(slug)}`);
      } else if (view[2] !== undefined) {
        if (read) await exportView(ctx, res, req, slug, url.searchParams);
        else methodNotAllowed(req, res, path, "GET");
      } else if (req.method === "DELETE") {
        await deleteView(ctx, principal, res, slug);
      } else methodNotAllowed(req, res, path, "DELETE");
    } else {
      sendError(
        res,
        404,
        "NOT_FOUND",
        `no route ${path}`,
        "The tower routes are GET /app/api/hub, /app/api/catalog, /app/api/views, DELETE /app/api/views/<slug> and GET /app/api/views/<slug>/export.",
      );
    }
  } catch (e) {
    if (!res.headersSent) sendThrown(res, e, path);
    else res.end();
  }
  return true;
}
