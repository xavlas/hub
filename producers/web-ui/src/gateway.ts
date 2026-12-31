// The routes of an API gateway declared in configuration (web_ui@1.4.0): Spring Cloud Gateway in YAML and in
// properties files. Each Path predicate of a route is an entry point of kind gateway_route, linked by routes_to to the
// entry points it forwards to. The other ways of declaring routes (nginx, Kong, Istio, Kubernetes ingresses, Zuul,
// routes built in Java or kept in a database) are recognised and counted for the reader's report, never read.
import { type RemoteEntry, targetOf } from "./remote.ts";
import type { EntryNode, Finding, GatewayStats } from "./scan.ts";

export interface GatewayRoute {
  id: string;
  /** The uri as written (lb://${X_HOST:ts-x-service}). */
  uri: string;
  /** The host the uri names once its placeholders take their default; null when it names none (forward:, a variable). */
  host: string | null;
  /** The path patterns of its Path predicates. */
  paths: string[];
  /** The filters as written, in shortcut form (StripPrefix=1). */
  filters: string[];
  declaredIn: string;
  line: number;
}

export interface GatewayRead {
  routes: GatewayRoute[];
  /** What was seen and not read, by reason, for the reader's report (stats.ignored). */
  notRead: Record<string, number>;
  /** The files behind each reason, for the log. */
  notReadFiles: Record<string, string[]>;
}

/** Filters that change the path the target receives: noted on the route, not applied. */
export const REWRITE_FILTERS = new Set(["StripPrefix", "RewritePath", "PrefixPath", "SetPath"]);

const ROUTE_ROOTS = [
  ["spring", "cloud", "gateway", "routes"],
  ["spring", "cloud", "gateway", "server", "webflux", "routes"],
  ["spring", "cloud", "gateway", "server", "mvc", "routes"],
  ["spring", "cloud", "gateway", "mvc", "routes"],
];

// ---------------------------------------------------------------------------------------------------------------
// A small block YAML reader: mappings, sequences, scalars, flow sequences of scalars. Enough for route lists;
// anchors, multi-line strings and flow mappings are read as scalars.

type Y =
  | { kind: "map"; line: number; entries: Map<string, Y> }
  | { kind: "seq"; line: number; items: Y[] }
  | { kind: "scalar"; line: number; value: string };

interface Line {
  indent: number;
  text: string;
  line: number;
}

const unquote = (v: string) => v.trim().replace(/^(["'])(.*)\1$/, "$2");

function scalar(raw: string, line: number): Y {
  const v = raw.replace(/\s+#.*$/, "").trim();
  const flow = /^\[(.*)\]$/.exec(v);
  if (flow)
    return {
      kind: "seq",
      line,
      items: (flow[1] as string)
        .split(",")
        .map((x) => x.trim())
        .filter((x) => x !== "")
        .map((x) => ({ kind: "scalar" as const, line, value: unquote(x) })),
    };
  return { kind: "scalar", line, value: unquote(v) };
}

const KEY = /^("[^"]*"|'[^']*'|[^\s:#][^:#]*?)\s*:(?:\s+(.*)|\s*)$/;

function parseBlock(lines: Line[], at: { i: number }, indent: number): Y {
  const first = lines[at.i] as Line;
  if (first.text === "-" || first.text.startsWith("- ")) {
    const seq: Y = { kind: "seq", line: first.line, items: [] };
    while (at.i < lines.length) {
      const l = lines[at.i] as Line;
      if (l.indent !== indent || !(l.text === "-" || l.text.startsWith("- "))) break;
      const rest = l.text.slice(1).trimStart();
      const inner = l.indent + (l.text.length - rest.length);
      if (rest === "") {
        at.i++;
        const next = lines[at.i];
        seq.items.push(next && next.indent > indent ? parseBlock(lines, at, next.indent) : scalar("", l.line));
      } else if (KEY.test(rest)) {
        // "- key: value": a mapping whose first key sits on the dash line.
        lines[at.i] = { indent: inner, text: rest, line: l.line };
        seq.items.push(parseBlock(lines, at, inner));
      } else {
        seq.items.push(scalar(rest, l.line));
        at.i++;
      }
    }
    return seq;
  }
  const map: Y = { kind: "map", line: first.line, entries: new Map() };
  while (at.i < lines.length) {
    const l = lines[at.i] as Line;
    if (l.indent !== indent) break;
    const m = KEY.exec(l.text);
    if (!m) {
      at.i++;
      continue;
    }
    const key = unquote(m[1] as string);
    const value = m[2];
    at.i++;
    if (value !== undefined && value.trim() !== "" && !value.trim().startsWith("#")) {
      map.entries.set(key, scalar(value, l.line));
      continue;
    }
    const next = lines[at.i];
    const nested =
      next && (next.indent > indent || (next.indent === indent && (next.text === "-" || next.text.startsWith("- "))));
    map.entries.set(key, nested ? parseBlock(lines, at, (next as Line).indent) : scalar("", l.line));
  }
  return map;
}

/** The documents of a YAML file, `---` separated. */
export function parseYaml(text: string): Y[] {
  const docs: Line[][] = [[]];
  text.split(/\r?\n/).forEach((raw, k) => {
    if (/^(---|\.\.\.)\s*$/.test(raw)) {
      docs.push([]);
      return;
    }
    if (/^\s*(#.*)?$/.test(raw)) return;
    const text = raw.trimEnd();
    (docs[docs.length - 1] as Line[]).push({
      indent: text.length - text.trimStart().length,
      text: text.trimStart(),
      line: k + 1,
    });
  });
  return docs.filter((d) => d.length > 0).map((d) => parseBlock(d, { i: 0 }, (d[0] as Line).indent));
}

/** The value at a dotted path, a key holding several segments (`spring.cloud: ...`) included. */
function at(node: Y | undefined, path: readonly string[]): Y | undefined {
  if (node === undefined || path.length === 0) return node;
  if (node.kind !== "map") return undefined;
  for (let n = path.length; n >= 1; n--) {
    const v = node.entries.get(path.slice(0, n).join("."));
    if (v !== undefined) {
      const found = at(v, path.slice(n));
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

const text = (y: Y | undefined): string | null => (y?.kind === "scalar" ? y.value : null);

/** A predicate or filter as written in shortcut form; the expanded form {name, args} is folded into it. */
function shortcut(y: Y): string | null {
  if (y.kind === "scalar") return y.value;
  if (y.kind !== "map") return null;
  const name = text(y.entries.get("name"));
  if (name === null) return null;
  const args = y.entries.get("args");
  const values: string[] = [];
  if (args?.kind === "map")
    for (const v of args.entries.values()) {
      if (v.kind === "scalar") values.push(v.value);
      if (v.kind === "seq") for (const i of v.items) if (i.kind === "scalar") values.push(i.value);
    }
  else if (args?.kind === "scalar") values.push(args.value);
  return `${name}=${values.join(",")}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Routes

/** `${KEY:default}` takes its default; a placeholder without one leaves the host unknown. */
export function hostOfUri(uri: string): string | null {
  const resolved = uri.replace(/\$\{[^}:]+:([^}]*)\}/g, "$1");
  if (resolved.includes("${")) return null;
  const m = /^[a-z][a-z0-9+.-]*:(?:[a-z][a-z0-9+.-]*:)?\/\/(?:[^@/?#]*@)?([^:/?#]+)/i.exec(resolved);
  return m ? (m[1] as string) : null;
}

function pathsOf(predicates: readonly string[]): string[] {
  const out: string[] = [];
  for (const p of predicates) {
    const m = /^\s*Path\s*=\s*(.*)$/.exec(p);
    if (!m) continue;
    for (const v of (m[1] as string).split(",")) {
      const path = v.trim();
      if (path.startsWith("/")) out.push(path);
    }
  }
  return out;
}

function routeOf(
  id: string | null,
  uri: string | null,
  predicates: string[],
  filters: string[],
  declaredIn: string,
  line: number,
): GatewayRoute | null {
  if (uri === null) return null;
  return {
    id: id ?? `${declaredIn}:${line}`,
    uri,
    host: hostOfUri(uri),
    paths: pathsOf(predicates),
    filters,
    declaredIn,
    line,
  };
}

export function yamlRoutes(path: string, source: string): GatewayRoute[] {
  const out: GatewayRoute[] = [];
  let docs: Y[];
  try {
    docs = parseYaml(source);
  } catch {
    return out;
  }
  for (const doc of docs) {
    for (const root of ROUTE_ROOTS) {
      const routes = at(doc, root);
      if (routes?.kind !== "seq") continue;
      for (const r of routes.items) {
        if (r.kind !== "map") continue;
        const list = (y: Y | undefined) =>
          y?.kind === "seq" ? y.items.map(shortcut).filter((x): x is string => x !== null) : [];
        const route = routeOf(
          text(r.entries.get("id")),
          text(r.entries.get("uri")),
          list(r.entries.get("predicates")),
          list(r.entries.get("filters")),
          path,
          r.line,
        );
        if (route) out.push(route);
      }
    }
  }
  return out;
}

const PROPERTY =
  /^\s*spring\.cloud\.gateway(?:\.server\.(?:webflux|mvc)|\.mvc)?\.routes\[(\d+)\]\.(id|uri|predicates|filters)(?:\[(\d+)\])?(?:\.(name|args(?:\.[\w-]+|\[[\w-]+\])))?\s*[=:]\s*(.*)$/;

export function propertiesRoutes(path: string, source: string): GatewayRoute[] {
  interface Raw {
    id: string | null;
    uri: string | null;
    line: number;
    lists: Record<"predicates" | "filters", Map<number, { name: string | null; args: string[]; short: string | null }>>;
  }
  const byIndex = new Map<number, Raw>();
  source.split(/\r?\n/).forEach((l, k) => {
    const m = PROPERTY.exec(l);
    if (!m || /^\s*[#!]/.test(l)) return;
    const n = Number(m[1]);
    let r = byIndex.get(n);
    if (r === undefined) {
      r = { id: null, uri: null, line: k + 1, lists: { predicates: new Map(), filters: new Map() } };
      byIndex.set(n, r);
    }
    const value = unquote(m[5] as string);
    const field = m[2] as "id" | "uri" | "predicates" | "filters";
    if (field === "id" || field === "uri") {
      r[field] = value;
      return;
    }
    const list = r.lists[field];
    const i = Number(m[3] ?? 0);
    const item = list.get(i) ?? { name: null, args: [], short: null };
    if (m[4] === undefined) item.short = value;
    else if (m[4] === "name") item.name = value;
    else item.args.push(value);
    list.set(i, item);
  });
  const out: GatewayRoute[] = [];
  for (const [, r] of [...byIndex.entries()].sort((a, b) => a[0] - b[0])) {
    const flat = (l: Raw["lists"]["predicates"]) =>
      [...l.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, x]) => x.short ?? (x.name ? `${x.name}=${x.args.join(",")}` : null))
        .filter((x): x is string => x !== null);
    const route = routeOf(r.id, r.uri, flat(r.lists.predicates), flat(r.lists.filters), path, r.line);
    if (route) out.push(route);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// What is seen and not read

const NOT_READ: { reason: string; file: RegExp; content: RegExp }[] = [
  { reason: "gateway_nginx_not_read", file: /(^|\/)nginx[^/]*\.conf$|\.conf$/, content: /\bproxy_pass\s/ },
  { reason: "gateway_kong_not_read", file: /\.ya?ml$/, content: /^_format_version\s*:/m },
  { reason: "gateway_istio_not_read", file: /\.ya?ml$/, content: /^kind:\s*VirtualService\b/m },
  { reason: "gateway_ingress_not_read", file: /\.ya?ml$/, content: /^kind:\s*(Ingress|HTTPRoute)\b/m },
  { reason: "gateway_zuul_not_read", file: /\.(ya?ml|properties)$/, content: /^\s*zuul(\.routes|\s*:)/m },
  { reason: "gateway_java_routes_not_read", file: /\.(java|kt)$/, content: /\bRouteLocatorBuilder\b/ },
  {
    reason: "gateway_routes_in_database_not_read",
    file: /\.(java|kt)$/,
    content: /\bimplements\s+[\w<>, ]*\bRouteDefinitionRepository\b/,
  },
];

const GATEWAY_HINT =
  /gateway|proxy_pass|_format_version|VirtualService|Ingress|HTTPRoute|zuul|RouteLocatorBuilder|RouteDefinitionRepository/;

export function readGateway(files: readonly string[], read: (path: string) => string): GatewayRead {
  const routes: GatewayRoute[] = [];
  const notRead: Record<string, number> = {};
  const notReadFiles: Record<string, string[]> = {};
  for (const f of files) {
    const yaml = /\.ya?ml$/.test(f);
    const properties = f.endsWith(".properties");
    if (!yaml && !properties && !/\.(conf|java|kt)$/.test(f)) continue;
    const source = read(f);
    if (!GATEWAY_HINT.test(source)) continue;
    if (yaml && /gateway/.test(source)) routes.push(...yamlRoutes(f, source));
    if (properties && /gateway/.test(source)) routes.push(...propertiesRoutes(f, source));
    for (const n of NOT_READ) {
      if (!n.file.test(f) || !n.content.test(source)) continue;
      notRead[n.reason] = (notRead[n.reason] ?? 0) + 1;
      notReadFiles[n.reason] = [...(notReadFiles[n.reason] ?? []), f];
    }
  }
  return { routes, notRead, notReadFiles };
}

// ---------------------------------------------------------------------------------------------------------------
// The entry points a route forwards to

/** Whether an entry point's URL is served under a Path predicate: `**` takes the rest, `*` and `{x}` one segment. */
export function underPattern(pattern: string, url: string): boolean {
  const q = url.search(/[?#]/);
  const path = q < 0 ? url : url.slice(0, q);
  if (path.startsWith("*")) return false;
  const p = pattern.split("/").filter((s) => s !== "");
  const e = path.split("/").filter((s) => s !== "");
  for (let k = 0; k < p.length; k++) {
    const s = p[k] as string;
    if (s === "**") return k === p.length - 1;
    const v = e[k];
    if (v === undefined) return false;
    if (s === "*" || /^\{[^}]*\}$/.test(s)) continue;
    if (s !== v) return false;
  }
  return e.length === p.length;
}

export interface RouteTarget {
  entry: RemoteEntry;
  /** The route's host named no part and no application: the target was chosen on the path alone. */
  guess: boolean;
  why: string | null;
}

export type RouteMatch = { kind: "some"; targets: RouteTarget[] } | { kind: "none"; why: string };

/**
 * The entry points one path of a route forwards to. A host that names a part of the map (or an application of
 * REMOTE_GRAPHS) restricts them to its entry points and the links are asserted; any other host leaves the path alone
 * to decide, a hypothesis. A rewriting filter makes every link a hypothesis: the path the target receives is not read.
 */
export function routeTargets(
  route: GatewayRoute,
  path: string,
  entries: readonly RemoteEntry[],
  entriesOfHost: (host: string | null) => RemoteEntry[] | null,
): RouteMatch {
  const named = entriesOfHost(route.host);
  const pool = (named ?? entries).filter((e) => e.kind !== "gateway_route");
  const rewrites = route.filters.filter((f) => REWRITE_FILTERS.has(f.replace(/=.*$/, "").trim()));
  const matched = [...new Map(pool.filter((e) => underPattern(path, e.url)).map((e) => [e.key, e])).values()];
  const where = named !== null ? `of ${route.host}` : `(${route.host ?? route.uri} names no part)`;
  if (matched.length === 0)
    return {
      kind: "none",
      why:
        `no entry point ${where} is served under ${path}` +
        (rewrites.length > 0
          ? `; the filter ${rewrites.join(", ")} rewrites the path, which is noted, not applied`
          : ""),
    };
  const reasons = [
    ...(named === null ? [`the route's uri ${route.uri} names no part: matched on the path alone`] : []),
    ...(rewrites.length > 0 ? [`the filter ${rewrites.join(", ")} rewrites the path, not applied`] : []),
  ];
  const why = reasons.length > 0 ? reasons.join("; ") : null;
  return { kind: "some", targets: matched.map((entry) => ({ entry, guess: why !== null, why })) };
}

// ---------------------------------------------------------------------------------------------------------------
// Entry points and findings

export interface GatewayInput {
  routes: readonly GatewayRoute[];
  /** The keys of the entry points the scan already holds: a route never replaces one. */
  taken: ReadonlySet<string>;
  /** Every entry point a route may forward to: this graph's (`own`) and REMOTE_GRAPHS'. */
  entries: readonly RemoteEntry[];
  entriesOfHost: (host: string | null) => RemoteEntry[] | null;
  searched: string[];
  technicalGraph: string;
}

export interface GatewayResult {
  entries: EntryNode[];
  findings: Finding[];
  stats: GatewayStats;
  ignored: Record<string, number>;
}

export function gatewayFindings(input: GatewayInput): GatewayResult {
  const stats: GatewayStats = {
    routes: input.routes.length,
    paths: 0,
    linked: 0,
    guessed: 0,
    gaps: 0,
    links: 0,
    without_path: 0,
  };
  const ignored: Record<string, number> = {};
  const entries: EntryNode[] = [];
  const findings: Finding[] = [];
  const keys = new Set(input.taken);
  for (const route of input.routes) {
    if (route.paths.length === 0) {
      stats.without_path++;
      continue;
    }
    for (const path of route.paths) {
      const key = `entry_point:ANY:${path}`;
      if (keys.has(key)) {
        ignored.gateway_route_duplicate_path = (ignored.gateway_route_duplicate_path ?? 0) + 1;
        continue;
      }
      keys.add(key);
      stats.paths++;
      entries.push({
        key,
        label: path,
        kind: "gateway_route",
        url: path,
        httpMethod: "ANY",
        declaredIn: route.declaredIn,
        line: route.line,
        routeId: route.id,
        routeUri: route.uri,
        routeFilters: route.filters,
      });
      const base = {
        type: "routes_to" as const,
        source: { graph: "own" as const, key, type: "entry_point" as const },
        path: route.declaredIn,
        line: route.line,
        route: { id: route.id, uri: route.uri, path, filters: route.filters },
      };
      const m = routeTargets(route, path, input.entries, input.entriesOfHost);
      if (m.kind === "none") {
        stats.gaps++;
        findings.push({
          ...base,
          target: {
            graph: "gap",
            expected: "url",
            name: `ANY ${route.host === null ? route.uri : `${route.uri.replace(/\/\/.*$/, "//")}${route.host}`}${path}`,
            reason: "unresolved_target",
            hint: m.why,
            searched: input.searched,
          },
          guess: false,
        });
        continue;
      }
      stats.linked++;
      if (m.targets.every((t) => t.guess)) stats.guessed++;
      for (const t of m.targets) {
        stats.links++;
        findings.push({
          ...base,
          target: targetOf(t.entry, input.technicalGraph),
          guess: t.guess,
          ...(t.why ? { why: t.why } : {}),
        });
      }
    }
  }
  return { entries, findings, stats, ignored };
}
