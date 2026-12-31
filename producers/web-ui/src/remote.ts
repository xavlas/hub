// The hop between two repositories of one application over HTTP (web_ui@1.3.0, calls_remote): the calls the code of
// this repository makes with an HTTP client, their URL read in the code and in the configuration files, matched by verb
// and path against the entry points of the web_ui graphs of the other parts (REMOTE_GRAPHS). One entry point: a link
// from the technical node that holds the call. None or several: a declared gap that lists the candidates, never a
// choice. A reader, not an interpreter: a URL it cannot read is counted, a base URL it cannot read is a guess.
import type { TechnicalIndex } from "@kanopai/producer-data-access/hub";
import { innermost } from "@kanopai/producer-data-access/hub";
import type { AttrValue } from "@kanopai/server/contract";
import { lex } from "./javascript.ts";
import type { End, Finding } from "./scan.ts";
import { readExpression } from "./templates.ts";
import { parseUrl, splitExpressions, type UrlPart, writtenOf } from "./urls.ts";

/** A graph whose entry points the calls are matched against, and the context path its application is deployed under. */
export interface RemoteTarget {
  graph: string;
  /** "/toyapp", or null when not told: a first path segment no entry point has is then supposed to be it (a guess). */
  context: string | null;
}

export interface RemoteEntry {
  /** The web_ui graph that holds it; `own` when it is the graph being written. */
  graph: string;
  own: boolean;
  key: string;
  url: string;
  httpMethod: string;
  /** The part of the shared repository that declares it (APPLICATION_PATHS), or the attribute read on the hub. */
  application?: string;
  /** The entry point kind; a gateway_route is matched only by a call whose host names the gateway's part. */
  kind?: string;
  /** A route node of this technical graph, not a web_ui entry point: a Spring mapping CodeGraph read, for which web_ui
   * writes no entry point of its own (one URL, one element). `graph` is then the web_ui graph of its application. */
  technical?: string;
}

/** The end of a link to an entry point: a web_ui entry point of this graph or another, or a technical route. */
export function targetOf(entry: RemoteEntry, technicalGraph: string): End {
  if (entry.technical === technicalGraph) return { graph: "technical", key: entry.key, type: "route" };
  if (entry.technical !== undefined) return { graph: "remote", id: entry.technical, key: entry.key, type: "route" };
  return entry.own
    ? { graph: "own", key: entry.key, type: "entry_point" }
    : { graph: "remote", id: entry.graph, key: entry.key, type: "entry_point" };
}

/** A route node of a technical graph as find_elements returns it (name "GET /orders/{id}"); null when it is no HTTP route. */
export function technicalRouteOf(
  webUiGraph: string,
  technicalGraph: string,
  e: { natural_key: string; attributes: Record<string, AttrValue> },
): RemoteEntry | null {
  const m = /^(GET|POST|PUT|DELETE|PATCH|ANY)\s+(\/\S*)$/.exec(String(e.attributes.name ?? ""));
  if (!m) return null;
  const application = e.attributes.application;
  return {
    graph: webUiGraph,
    own: false,
    key: e.natural_key,
    url: m[2] as string,
    httpMethod: m[1] as string,
    technical: technicalGraph,
    ...(typeof application === "string" ? { application } : {}),
  };
}

export interface ConfigEntry {
  key: string;
  value: string;
  path: string;
  line: number;
}

export interface RemoteCall {
  path: string;
  line: number;
  mechanism: string;
  /** The verb the call says; null when it does not (a literal URL in a Feign interface without a verb is never read). */
  verb: string | null;
  /** The URL with every name the reader could resolve replaced by its value, host included. */
  parts: UrlPart[];
  /** The URL expression as written in the code. */
  written: string;
  /** The configuration entries and constants that gave the base, as "path:line key". */
  bases: string[];
}

export type Match =
  | { kind: "one"; entry: RemoteEntry; guess: boolean; why: string | null }
  | { kind: "none" | "several"; candidates: RemoteEntry[]; why: string };

export interface RemoteStats {
  calls: number;
  linked: number;
  guessed: number;
  unmatched: number;
  ambiguous: number;
  /** URLs with no readable path at all (a parameter, a value built elsewhere): counted, not declared. */
  not_read: number;
  /** Calls whose file has no node in the technical graph. */
  without_code_node: number;
  /** Calls whose host names a part of the map or an application of REMOTE_GRAPHS: matched among its entry points only. */
  host_named: number;
}

// ---------------------------------------------------------------------------------------------------------------
// Configuration: properties, YAML, .env and environment files

const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");

function isConfigFile(path: string): "properties" | "yaml" | "env" | "environment" | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  if (name.endsWith(".properties")) return "properties";
  if (/\.ya?ml$/.test(name)) return "yaml";
  if (name === ".env" || name.startsWith(".env.")) return "env";
  if (/^environment(\.[\w-]+)?\.[jt]s$/.test(name)) return "environment";
  return null;
}

const unquote = (v: string) => v.trim().replace(/^(["'])(.*)\1$/, "$2");

/** The key and value pairs of one configuration file; values that are not text (lists, objects) are left out. */
export function readConfig(path: string, text: string): ConfigEntry[] {
  const kind = isConfigFile(path);
  if (kind === null) return [];
  const out: ConfigEntry[] = [];
  const lines = text.split(/\r?\n/);
  if (kind === "properties" || kind === "env") {
    lines.forEach((l, k) => {
      const m = /^\s*(?:export\s+)?([\w.-]+)\s*[=:]\s*(.*)$/.exec(l);
      if (m && !/^\s*[#!]/.test(l))
        out.push({ key: m[1] as string, value: unquote(m[2] as string), path, line: k + 1 });
    });
  } else if (kind === "yaml") {
    const stack: { indent: number; key: string }[] = [];
    lines.forEach((l, k) => {
      const m = /^(\s*)([\w.-]+)\s*:\s*(.*?)\s*$/.exec(l);
      if (!m || /^\s*#/.test(l)) return;
      const indent = (m[1] as string).length;
      while (stack.length > 0 && (stack[stack.length - 1] as { indent: number }).indent >= indent) stack.pop();
      const key = [...stack.map((s) => s.key), m[2] as string].join(".");
      const value = (m[3] as string).replace(/\s+#.*$/, "");
      if (value === "") stack.push({ indent, key: m[2] as string });
      else out.push({ key, value: unquote(value), path, line: k + 1 });
    });
  } else {
    const { text: code } = lex(text);
    code.split("\n").forEach((l, k) => {
      for (const m of l.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*(["'`])([^"'`]*)\2/g))
        out.push({ key: m[1] as string, value: m[3] as string, path, line: k + 1 });
    });
  }
  return out;
}

export class ConfigIndex {
  private readonly byKey = new Map<string, ConfigEntry[]>();
  constructor(entries: readonly ConfigEntry[]) {
    for (const e of entries) {
      const k = norm(e.key);
      const list = this.byKey.get(k) ?? [];
      list.push(e);
      this.byKey.set(k, list);
    }
  }
  /** The entries of a key, Spring's relaxed binding included (orders.base-url, ORDERS_BASE_URL, ordersBaseUrl). */
  get(key: string): ConfigEntry[] {
    return this.byKey.get(norm(key)) ?? [];
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Names in a URL expression

interface Resolved {
  parts: UrlPart[];
  bases: string[];
}

const MAX_DEPTH = 4;
const PLACEHOLDER = /^\$\{([^}:]+)(?::[^}]*)?\}$/;

/** The value of a configuration key, its own ${placeholders} resolved; null when absent or when its values disagree. */
function configValue(cfg: ConfigIndex, key: string, depth: number): Resolved | null {
  const entries = cfg.get(key);
  if (entries.length === 0 || depth > MAX_DEPTH) return null;
  const values = new Set(entries.map((e) => e.value));
  // Several profiles may give several hosts for one path: the path is what is matched, so they agree when it is one.
  const paths = new Set([...values].map((v) => v.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "")));
  if (paths.size > 1) return null;
  const e = entries[0] as ConfigEntry;
  const parts: UrlPart[] = [];
  const bases = [`${e.path}:${e.line} ${e.key}`];
  for (const p of splitExpressions(e.value, false)) {
    if ("lit" in p) parts.push(p);
    else {
      const inner = configValue(cfg, p.expr.replace(/:.*$/, ""), depth + 1);
      if (inner) {
        parts.push(...inner.parts);
        bases.push(...inner.bases);
      } else parts.push(p);
    }
  }
  return { parts, bases };
}

export interface NameScope {
  /** Declarations of the file: name -> the offset of its initializer. */
  declarations: Map<string, number>;
  /** Methods of the file whose whole body is `return "<scheme>://" + <parameter>;`: name -> scheme. */
  hostHelpers: Map<string, string>;
  /** The hosts a helper's argument may name to be read as a host (parts of the map, applications of REMOTE_GRAPHS). */
  hosts?: ReadonlySet<string>;
  /** Fields and parameters injected from configuration: name -> configuration key (@Value("${key}")). */
  injected: Map<string, string>;
  text: string;
  path: string;
  lineOf: (offset: number) => number;
}

export function scopeOf(path: string, text: string): NameScope {
  const declarations = new Map<string, number>();
  for (const m of text.matchAll(
    /\b(?:String|var|val|const|let)\s+([A-Za-z_$][\w$]*)\s*(?::\s*[\w<>[\]|\s]+)?=(?!=)\s*/g,
  )) {
    if (!declarations.has(m[1] as string)) declarations.set(m[1] as string, (m.index ?? 0) + m[0].length);
  }
  // Recognised by its body, never by its name: a helper that does anything else (a registry lookup, a port, a path)
  // is not one, and its calls stay guesses.
  const hostHelpers = new Map<string, string>();
  for (const m of text.matchAll(
    /\bString\s+([A-Za-z_]\w*)\s*\(\s*(?:final\s+)?String\s+([A-Za-z_]\w*)\s*\)\s*\{\s*return\s+"([a-z][a-z0-9+.-]*):\/\/"\s*\+\s*\2\s*;\s*\}/g,
  ))
    hostHelpers.set(m[1] as string, m[3] as string);
  const injected = new Map<string, string>();
  for (const m of text.matchAll(
    /@Value\s*\(\s*"\$\{([^}:"]+)(?::[^}"]*)?\}"\s*\)\s*(?:(?:private|protected|public|final|static)\s+)*String\s+([A-Za-z_]\w*)/g,
  ))
    injected.set(m[2] as string, m[1] as string);
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  const lineOf = (offset: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] as number) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  return { declarations, hostHelpers, injected, text, path, lineOf };
}

const WRAPPER = /^(?:URI\.create|new\s+URI|new\s+URL|URI|URL|String\.valueOf)\s*\(([\s\S]*)\)$/;

/** Replaces each name of a URL expression by its value when the file or the configuration gives one. */
export function resolveParts(parts: readonly UrlPart[], scope: NameScope, cfg: ConfigIndex, depth = 0): Resolved {
  const out: UrlPart[] = [];
  const bases: string[] = [];
  for (const p of parts) {
    if ("lit" in p) {
      // A ${key} inside a literal is a Spring placeholder (the url of a Feign client).
      const m = PLACEHOLDER.exec(p.lit.trim());
      const v = m ? configValue(cfg, m[1] as string, 0) : null;
      if (v) {
        out.push(...v.parts);
        bases.push(...v.bases);
      } else out.push(p);
      continue;
    }
    const r = depth > MAX_DEPTH ? null : resolveName(p.expr.trim(), scope, cfg, depth);
    if (r) {
      out.push(...r.parts);
      bases.push(...r.bases);
    } else out.push(p);
  }
  return { parts: out, bases };
}

function resolveName(expr: string, scope: NameScope, cfg: ConfigIndex, depth: number): Resolved | null {
  const wrapped = WRAPPER.exec(expr);
  if (wrapped) {
    const { parts } = readExpression(wrapped[1] as string, 0, false);
    return resolveParts(parts, scope, cfg, depth + 1);
  }
  const env = /^(?:process\.env|import\.meta\.env)\.([A-Za-z_]\w*)$/.exec(expr);
  if (env) return configValue(cfg, env[1] as string, 0);
  const helper = /^(?:this\.)?([A-Za-z_]\w*)\s*\(\s*"([\w.-]+)"\s*\)$/.exec(expr);
  const scheme = helper ? scope.hostHelpers.get(helper[1] as string) : undefined;
  if (helper && scheme !== undefined && scope.hosts?.has(helper[2] as string))
    return { parts: [{ lit: `${scheme}://${helper[2]}` }], bases: [`${scope.path} ${helper[1]}("${helper[2]}")`] };
  const prop = /^(?:\w+\.)?getProperty\s*\(\s*"([^"]+)"\s*(?:,[^)]*)?\)$/.exec(expr);
  if (prop) return configValue(cfg, prop[1] as string, 0);
  const name = expr.replace(/^this\./, "");
  if (/^[A-Za-z_$][\w$]*$/.test(name)) {
    const key = scope.injected.get(name);
    if (key) return configValue(cfg, key, 0);
    const at = scope.declarations.get(name);
    if (at !== undefined) {
      const { parts } = readExpression(scope.text, at, false);
      const r = resolveParts(parts, scope, cfg, depth + 1);
      return { parts: r.parts, bases: [...r.bases, `${scope.path}:${scope.lineOf(at)} ${name}`] };
    }
    return null;
  }
  // environment.ordersApi, config.api.orders: the last name, when an environment file declares it.
  const member = /^(?:environment|env|config|settings)(?:\.[A-Za-z_$][\w$]*)*\.([A-Za-z_$][\w$]*)$/.exec(expr);
  if (member) return configValue(cfg, member[1] as string, 0);
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// HTTP calls in Java and in JavaScript or TypeScript

interface CallPattern {
  re: RegExp;
  mechanism: string;
  /** The verb, or the index of the capture group that holds it. */
  verb: string | number | null;
}

const VERB_OF: Record<string, string> = {
  getForObject: "GET",
  getForEntity: "GET",
  postForObject: "POST",
  postForEntity: "POST",
  postForLocation: "POST",
  patchForObject: "PATCH",
  put: "PUT",
  delete: "DELETE",
  HttpGet: "GET",
  HttpPost: "POST",
  HttpPut: "PUT",
  HttpDelete: "DELETE",
  HttpPatch: "PATCH",
};

const JAVA_CALLS: CallPattern[] = [
  {
    re: /\.(getForObject|getForEntity|postForObject|postForEntity|postForLocation|patchForObject)\s*\(\s*/g,
    mechanism: "resttemplate",
    verb: 1,
  },
  // put and delete are common names: only on a receiver named like a REST client.
  { re: /\b\w*(?:[Rr]est|[Tt]emplate|[Cc]lient)\w*\s*\.\s*(put|delete)\s*\(\s*/g, mechanism: "resttemplate", verb: 1 },
  { re: /\.exchange\s*\(\s*/g, mechanism: "resttemplate", verb: null },
  { re: /\.(get|post|put|delete|patch)\s*\(\s*\)\s*\.\s*uri\s*\(\s*/g, mechanism: "webclient", verb: 1 },
  { re: /\bHttpRequest\s*\.\s*newBuilder\s*\(\s*(?=\S)(?!\))/g, mechanism: "java_http_client", verb: null },
  { re: /\bHttpRequest\s*\.\s*newBuilder\s*\(\s*\)\s*\.\s*uri\s*\(\s*/g, mechanism: "java_http_client", verb: null },
  { re: /\bnew\s+(HttpGet|HttpPost|HttpPut|HttpDelete|HttpPatch)\s*\(\s*/g, mechanism: "apache_http", verb: 1 },
  { re: /\bnew\s+Request\s*\.\s*Builder\s*\(\s*\)\s*\.\s*url\s*\(\s*/g, mechanism: "okhttp", verb: null },
];

const SCRIPT_CALLS: CallPattern[] = [
  { re: /\bfetch\s*\(\s*/g, mechanism: "fetch", verb: null },
  { re: /\baxios\s*\.\s*(get|post|put|delete|patch)\s*\(\s*/g, mechanism: "axios", verb: 1 },
  {
    re: /(?:\$http|\bthis\.http|\bthis\.httpClient|\bhttpClient)\s*\.\s*(get|post|put|delete|patch)\s*(?:<[^>()]*>)?\s*\(\s*/g,
    mechanism: "angular_http",
    verb: 1,
  },
];

/** The rest of the statement after a call's URL argument: where the verb of a builder or an exchange is written. */
function statementAfter(text: string, from: number): string {
  const end = text.indexOf(";", from);
  return text.slice(from, end < 0 ? Math.min(text.length, from + 600) : end);
}

function verbOf(p: CallPattern, m: RegExpMatchArray, text: string, end: number): string | null {
  if (typeof p.verb === "number") {
    const w = m[p.verb] as string;
    return VERB_OF[w] ?? w.toUpperCase();
  }
  if (p.verb !== null) return p.verb;
  const rest = statementAfter(text, end);
  if (p.mechanism === "resttemplate") return /HttpMethod\s*\.\s*(GET|POST|PUT|DELETE|PATCH)\b/.exec(rest)?.[1] ?? null;
  if (p.mechanism === "java_http_client")
    return /\.\s*(GET|DELETE)\s*\(|\.\s*(POST|PUT)\s*\(/.exec(rest)?.slice(1).find(Boolean) ?? "GET";
  if (p.mechanism === "okhttp") return /\.\s*(post|put|delete|patch)\s*\(/.exec(rest)?.[1]?.toUpperCase() ?? "GET";
  if (p.mechanism === "fetch") {
    const options = /^\s*,\s*\{([^}]*)\}/.exec(rest)?.[1] ?? "";
    return /\bmethod\s*:\s*["'`](\w+)["'`]/.exec(options)?.[1]?.toUpperCase() ?? "GET";
  }
  return null;
}

const SPRING_MAPPINGS: Record<string, string | null> = {
  GetMapping: "GET",
  PostMapping: "POST",
  PutMapping: "PUT",
  DeleteMapping: "DELETE",
  PatchMapping: "PATCH",
  RequestMapping: null,
};

function annotationString(args: string, names: readonly string[]): string | null {
  for (const n of names) {
    const m = new RegExp(`\\b${n}\\s*=\\s*\\{?\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(args);
    if (m) return m[1] as string;
  }
  return /^\s*\{?\s*"((?:[^"\\]|\\.)*)"/.exec(args)?.[1] ?? null;
}

/** The methods of a Feign client interface: the client's url, its class mapping and each method's mapping. */
function feignCalls(path: string, text: string): RemoteCall[] {
  const out: RemoteCall[] = [];
  const client = /@FeignClient\s*\(([^)]*)\)/.exec(text);
  if (!client) return out;
  const url = annotationString(client[1] as string, ["url"]) ?? "";
  const afterClient = text.slice((client.index ?? 0) + client[0].length);
  const typeAt = /\binterface\s+\w+/.exec(afterClient);
  const head = typeAt ? afterClient.slice(0, typeAt.index) : "";
  const prefixMatch = /@RequestMapping\s*\(([^)]*)\)/.exec(head);
  const prefix = prefixMatch ? (annotationString(prefixMatch[1] as string, ["value", "path"]) ?? "") : "";
  const scope = scopeOf(path, text);
  const bodyStart = (client.index ?? 0) + client[0].length + (typeAt ? typeAt.index + typeAt[0].length : 0);
  for (const m of text
    .slice(bodyStart)
    .matchAll(/@(GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping|RequestMapping)\s*\(([^)]*)\)/g)) {
    const name = m[1] as string;
    const args = m[2] as string;
    const verb = SPRING_MAPPINGS[name] ?? /RequestMethod\s*\.\s*(GET|POST|PUT|DELETE|PATCH)\b/.exec(args)?.[1] ?? null;
    const route = annotationString(args, ["value", "path"]) ?? "";
    const written = `${url}${prefix}${route}`;
    out.push({
      path,
      line: scope.lineOf(bodyStart + (m.index ?? 0)),
      mechanism: "feign",
      verb,
      // A ${key} of the client's url stays a literal of its own: resolveParts reads it as a configuration placeholder.
      parts: written
        .split(/(\$\{[^}]+\})/)
        .filter((x) => x !== "")
        .map((lit) => ({ lit })),
      written,
      bases: [],
    });
  }
  return out;
}

/**
 * The HTTP calls of one source file, their URL as written. `language` says which clients to look for; the names of
 * the URL are resolved afterwards (resolveCall).
 */
export function readCalls(path: string, source: string, language: "java" | "script"): RemoteCall[] {
  const { text } = lex(source);
  const scope = scopeOf(path, text);
  const out: RemoteCall[] = language === "java" ? feignCalls(path, text) : [];
  for (const p of language === "java" ? JAVA_CALLS : SCRIPT_CALLS) {
    for (const m of text.matchAll(p.re)) {
      const at = (m.index ?? 0) + m[0].length;
      const { parts, end } = readExpression(text, at, false);
      if (parts.length === 0) continue;
      out.push({
        path,
        line: scope.lineOf(m.index ?? 0),
        mechanism: p.mechanism,
        verb: verbOf(p, m, text, end),
        parts,
        written: text.slice(at, end).trim().slice(0, 300),
        bases: [],
      });
    }
  }
  return out.sort((a, b) => a.line - b.line);
}

// ---------------------------------------------------------------------------------------------------------------
// The path a call requests, and the entry point that serves it

export interface CallPath {
  segments: string[];
  params: Record<string, string>;
  /** The host was not read (a base URL from a name the reader could not resolve, or a path with no host). */
  baseUnknown: boolean;
  /** The host of a literal scheme://host, without port; null when the URL does not write one. */
  host: string | null;
  /** The URL as resolved, for the name of a gap. */
  resolved: string;
}

const BASE_NAME = /(url|uri|base|host|api|endpoint|server|service|gateway|backend)/i;
const URI_VARIABLE = /^\{[^}]*\}$/;

/**
 * The path a resolved URL requests, the host dropped; null when nothing of it can be read. A path that starts with "/"
 * and no host is a call to a base configured elsewhere (a client's root URI) when `relativeIsRemote`; otherwise it is
 * the page's own origin, which calls_ajax reads, and it is left out.
 */
export function callPath(parts: readonly UrlPart[], relativeIsRemote: boolean): CallPath | "dynamic" | null {
  const ps = parts.map((p) => ({ ...p }));
  const resolved = writtenOf(ps);
  let baseUnknown = false;
  let host: string | null = null;
  const first = ps[0];
  if (first && "lit" in first && /^([a-z][a-z0-9+.-]*:)?\/\//i.test(first.lit)) {
    host = /^(?:[a-z][a-z0-9+.-]*:)?\/\/(?:[^@/?#]*@)?([^:/?#]*)/i.exec(first.lit)?.[1] || null;
    first.lit = first.lit.replace(/^([a-z][a-z0-9+.-]*:)?\/\/[^/?#]*/i, "");
    if (first.lit === "") ps.shift();
  } else if (first && "expr" in first) {
    const second = ps[1];
    if (!(second && "lit" in second && second.lit.startsWith("/") && BASE_NAME.test(first.expr))) return null;
    ps.shift();
    baseUnknown = true;
  } else if (first && "lit" in first && first.lit.startsWith("/") && !first.lit.startsWith("//")) {
    if (!relativeIsRemote) return null;
    baseUnknown = true;
  } else return null;
  if (ps.length === 0) return { segments: [], params: {}, baseUnknown, host, resolved };
  const head = ps[0];
  if (head && "lit" in head && !head.lit.startsWith("/")) head.lit = `/${head.lit}`;
  const url = parseUrl(ps);
  if (url.kind !== "local") return null;
  if (url.dynamic) return "dynamic";
  return {
    segments: url.segments.map((s) => (URI_VARIABLE.test(s) ? "*" : s)),
    params: url.params,
    baseUnknown,
    host,
    resolved,
  };
}

interface Candidate {
  entry: RemoteEntry;
  tier: number;
  verbOk: boolean;
}

function entryPath(url: string): { segments: string[]; dispatch: [string, string] | null; pattern: string } {
  const noOp = url.replace(/#.*$/, "");
  const q = noOp.indexOf("?");
  const path = q < 0 ? noOp : noOp.slice(0, q);
  const query = q < 0 ? "" : noOp.slice(q + 1);
  const eq = query.indexOf("=");
  return {
    segments: path.split("/").filter((s) => s !== ""),
    dispatch: eq > 0 ? [query.slice(0, eq), query.slice(eq + 1)] : null,
    pattern: path,
  };
}

/** How specific an entry point is for a request path: 0 a dispatch value, 1 a literal path, 2 a path with variables,
 * 3 a path prefix mapping, 4 an extension mapping; null when it does not serve the path. */
function tierOf(
  entry: RemoteEntry,
  segments: readonly string[],
  params: Readonly<Record<string, string>>,
): number | null {
  const e = entryPath(entry.url);
  if (e.pattern.startsWith("*.")) {
    const last = segments[segments.length - 1];
    return last !== undefined && last !== "*" && last.endsWith(e.pattern.slice(1)) ? 4 : null;
  }
  if (e.pattern.endsWith("/*")) {
    const prefix = e.segments.slice(0, -1);
    if (prefix.length === 0) return null;
    return prefix.every((s, k) => segments[k] === s) && segments.length >= prefix.length ? 3 : null;
  }
  if (e.segments.length !== segments.length) return null;
  let variables = false;
  for (let k = 0; k < segments.length; k++) {
    const r = e.segments[k] as string;
    const s = segments[k] as string;
    if (URI_VARIABLE.test(r)) variables = true;
    else if (s === "*" || r !== s) return null;
  }
  if (e.dispatch) return params[e.dispatch[0]] === e.dispatch[1] ? 0 : null;
  return variables ? 2 : 1;
}

/** Whether some value of the run-time segments ("*") would make the entry point serve the path. */
function couldServe(entry: RemoteEntry, segments: readonly string[]): boolean {
  const e = entryPath(entry.url);
  const same = (r: string, s: string) => s === "*" || URI_VARIABLE.test(r) || r === s;
  if (e.pattern.startsWith("*.")) return segments[segments.length - 1] === "*";
  if (e.pattern.endsWith("/*")) {
    const prefix = e.segments.slice(0, -1);
    return (
      prefix.length > 0 && segments.length >= prefix.length && prefix.every((r, k) => same(r, segments[k] as string))
    );
  }
  return e.segments.length === segments.length && e.segments.every((r, k) => same(r, segments[k] as string));
}

function candidatesFor(
  entries: readonly RemoteEntry[],
  segments: readonly string[],
  params: Readonly<Record<string, string>>,
  verb: string | null,
): Candidate[] {
  const out: Candidate[] = [];
  for (const entry of entries) {
    const tier = tierOf(entry, segments, params);
    if (tier === null) continue;
    out.push({ entry, tier, verbOk: verb === null || entry.httpMethod === "ANY" || entry.httpMethod === verb });
  }
  return out;
}

const listed = (c: readonly RemoteEntry[]) =>
  c
    .map((e) => `${e.own ? "" : `${e.graph} `}${e.key}`)
    .sort()
    .join(", ");

/**
 * The entry point a call reaches among `entries`. The context path of a target is dropped when the path starts with
 * it; when a target does not say it and nothing serves the whole path, the first segment is supposed to be it (a guess).
 */
export function matchCall(
  call: Pick<CallPath, "segments" | "params" | "baseUnknown"> & { verb: string | null },
  entries: readonly RemoteEntry[],
  targets: readonly RemoteTarget[],
  /** `entries` are every entry point of the host the URL names: a run-time segment that no other one of them could
   * take is no guess. */
  closed = false,
): Match {
  const path = `/${call.segments.join("/")}`;
  const byGraph = new Map<string, RemoteEntry[]>();
  for (const e of entries) byGraph.set(e.graph, [...(byGraph.get(e.graph) ?? []), e]);
  let pool: Candidate[] = [];
  let supposed: string | null = null;
  for (const [graph, list] of byGraph) {
    const context = targets.find((t) => t.graph === graph)?.context ?? null;
    const cs = context ? context.split("/").filter((s) => s !== "") : [];
    const told = cs.length > 0 && cs.every((s, k) => call.segments[k] === s);
    pool.push(...candidatesFor(list, told ? call.segments.slice(cs.length) : call.segments, call.params, call.verb));
  }
  if (pool.length === 0 && call.segments.length > 1 && call.segments[0] !== "*") {
    for (const [graph, list] of byGraph) {
      if (targets.find((t) => t.graph === graph)?.context) continue;
      pool.push(...candidatesFor(list, call.segments.slice(1), call.params, call.verb));
    }
    if (pool.length > 0) supposed = call.segments[0] as string;
  }
  const served = pool.filter((c) => c.verbOk);
  if (served.length === 0) {
    pool = pool.sort((a, b) => a.tier - b.tier);
    return {
      kind: "none",
      candidates: pool.map((c) => c.entry),
      why:
        pool.length === 0
          ? `no entry point of ${[...byGraph.keys()].sort().join(", ") || "the remote graphs"} serves ${path}`
          : `${listed(pool.map((c) => c.entry))} serve ${path} but not ${call.verb}`,
    };
  }
  const best = Math.min(...served.map((c) => c.tier));
  const chosen = [
    ...new Map(served.filter((c) => c.tier === best).map((c) => [`${c.entry.graph}|${c.entry.key}`, c.entry])).values(),
  ];
  if (chosen.length > 1)
    return {
      kind: "several",
      candidates: chosen,
      why: `${chosen.length} entry points could serve ${path}: ${listed(chosen)}`,
    };
  const entry = chosen[0] as RemoteEntry;
  const open =
    call.segments.includes("*") &&
    (!closed ||
      supposed !== null ||
      entries.some(
        (e) =>
          e.key !== entry.key &&
          (call.verb === null || e.httpMethod === "ANY" || e.httpMethod === call.verb) &&
          couldServe(e, call.segments),
      ));
  const reasons = [
    ...(open ? ["a path segment built at run time matched a route variable"] : []),
    ...(call.baseUnknown ? ["the base URL was not read"] : []),
    ...(call.verb === null ? ["the call does not say its verb"] : []),
    ...(supposed !== null ? [`the first segment /${supposed} was taken for the context path`] : []),
  ];
  return { kind: "one", entry, guess: reasons.length > 0, why: reasons.length > 0 ? reasons.join("; ") : null };
}

// ---------------------------------------------------------------------------------------------------------------
// The findings of a repository

export interface RemoteInput {
  codebase: string;
  files: readonly string[];
  read: (path: string) => string;
  /** Webapp roots of the repository: a relative URL in a script under one is the page's own origin (calls_ajax). */
  webappRoots: readonly string[];
  jsLibraryDirs: readonly string[];
  targets: readonly RemoteTarget[];
  entries: readonly RemoteEntry[];
  technical: TechnicalIndex;
  /** The application slugs of APPLICATION_PATHS: a host equal to one restricts the candidates to its entry points. */
  applications?: ReadonlySet<string>;
}

export interface RemoteResult {
  findings: Finding[];
  stats: RemoteStats;
}

const SCRIPT = /\.(?:[cm]?js|jsx|ts|tsx)$/;
const CODE_TYPES = new Set(["method", "function", "component"]);

function underRoot(path: string, roots: readonly string[]): boolean {
  return roots.some((r) => r === "" || path.startsWith(`${r}/`));
}

function inLibrary(path: string, dirs: readonly string[]): boolean {
  const folders = path.split("/").slice(0, -1);
  return dirs.some((d) => (d.includes("/") ? path.startsWith(`${d}/`) : folders.includes(d)));
}

/**
 * The hosts a URL may name to choose its target: the applications of APPLICATION_PATHS (their entry points carry
 * `application`) and the applications of REMOTE_GRAPHS (their graph). Any other host chooses nothing: null.
 */
export function hostIndex(
  entries: readonly RemoteEntry[],
  applications: ReadonlySet<string>,
  targets: readonly RemoteTarget[],
): { hosts: Set<string>; entriesOfHost: (host: string | null) => RemoteEntry[] | null } {
  const hubApplications = new Set(targets.map((t) => t.graph.slice("web_ui/".length)));
  return {
    hosts: new Set([...applications, ...hubApplications]),
    entriesOfHost: (host) => {
      if (host === null) return null;
      if (applications.has(host)) return entries.filter((e) => e.application === host);
      if (hubApplications.has(host)) return entries.filter((e) => e.graph === `web_ui/${host}`);
      return null;
    },
  };
}

export function emptyRemoteStats(): RemoteStats {
  return {
    calls: 0,
    linked: 0,
    guessed: 0,
    unmatched: 0,
    ambiguous: 0,
    not_read: 0,
    without_code_node: 0,
    host_named: 0,
  };
}

export async function remoteFindings(input: RemoteInput): Promise<RemoteResult> {
  const stats = emptyRemoteStats();
  const findings: Finding[] = [];
  const config: ConfigEntry[] = [];
  for (const f of input.files) if (isConfigFile(f) !== null) config.push(...readConfig(f, input.read(f)));
  const cfg = new ConfigIndex(config);
  const searched = input.targets.map((t) => t.graph);
  const { hosts, entriesOfHost } = hostIndex(input.entries, input.applications ?? new Set(), input.targets);
  // A gateway route is matched only by a call to the gateway: a service calling another one by path reaches it
  // directly, and the prefix of a route would otherwise catch calls no service entry point serves.
  const direct = input.entries.filter((e) => e.kind !== "gateway_route");
  for (const path of input.files) {
    const java = path.endsWith(".java");
    if (!java && (!SCRIPT.test(path) || path.endsWith(".d.ts") || inLibrary(path, input.jsLibraryDirs))) continue;
    const source = input.read(path);
    if (
      !/https?:|fetch|axios|http|Rest|WebClient|HttpRequest|HttpGet|HttpPost|Request\.Builder|FeignClient/.test(source)
    )
      continue;
    const calls = readCalls(path, source, java ? "java" : "script");
    if (calls.length === 0) continue;
    const scope = { ...scopeOf(path, lex(source).text), hosts };
    const relativeIsRemote = java || !underRoot(path, input.webappRoots);
    const tech = await input.technical.symbols(path);
    for (const call of calls) {
      const r = resolveParts(call.parts, scope, cfg);
      const at = callPath(r.parts, relativeIsRemote);
      if (at === null) {
        // A relative URL of a page script is calls_ajax's; anything else unreadable is counted.
        if (!(call.parts[0] && "lit" in call.parts[0] && call.parts[0].lit.startsWith("/") && !relativeIsRemote))
          stats.not_read++;
        continue;
      }
      stats.calls++;
      if (tech === null) {
        stats.without_code_node++;
        continue;
      }
      const symbol = innermost(tech, call.line, CODE_TYPES);
      const from: End = symbol
        ? { graph: "technical", key: symbol.key, type: symbol.type }
        : { graph: "technical", key: tech.key, type: "file" };
      const written = writtenOf(r.parts);
      const base = {
        type: "calls_remote" as const,
        source: from,
        path,
        line: call.line,
        mechanism: call.mechanism,
        written: call.written,
        ...(call.verb ? { httpMethod: call.verb } : {}),
        bases: r.bases,
      };
      const gap = (reason: "unresolved_target" | "ambiguity", hint: string): End => ({
        graph: "gap",
        expected: "url",
        name: `${call.verb ?? "ANY"} ${written}`,
        reason,
        hint,
        searched,
      });
      if (at === "dynamic") {
        stats.unmatched++;
        findings.push({
          ...base,
          target: gap("unresolved_target", "a path segment is built at run time"),
          guess: false,
        });
        continue;
      }
      const named = entriesOfHost(at.host);
      if (named !== null) stats.host_named++;
      const m = matchCall({ ...at, verb: call.verb }, named ?? direct, input.targets, named !== null);
      if (m.kind === "one") {
        stats.linked++;
        if (m.guess) stats.guessed++;
        const target = targetOf(m.entry, input.technical.graph);
        findings.push({ ...base, target, guess: m.guess, ...(m.why ? { why: m.why } : {}) });
      } else {
        if (m.kind === "several") stats.ambiguous++;
        else stats.unmatched++;
        const hint = m.candidates.length > 0 ? `${m.why}; candidates: ${listed(m.candidates)}` : m.why;
        findings.push({
          ...base,
          target: gap(m.kind === "several" ? "ambiguity" : "unresolved_target", hint),
          guess: false,
        });
      }
    }
  }
  return { findings, stats };
}

/** The entry points of a web_ui graph as find_elements returns them. */
export function remoteEntryOf(
  graph: string,
  e: { natural_key: string; attributes: Record<string, AttrValue> },
): RemoteEntry | null {
  const url = e.attributes.url;
  const method = e.attributes.http_method;
  if (typeof url !== "string" || typeof method !== "string") return null;
  const application = e.attributes.application;
  const kind = e.attributes.kind;
  return {
    graph,
    own: false,
    key: e.natural_key,
    url,
    httpMethod: method,
    ...(typeof application === "string" ? { application } : {}),
    ...(typeof kind === "string" ? { kind } : {}),
  };
}
