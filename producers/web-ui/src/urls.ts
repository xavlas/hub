// URLs as templates write them, and their resolution to what serves them: a servlet (its dispatch value when the
// request carries the parameter it dispatches on), a Spring MVC route, a template the container serves directly.
// The order is the servlet specification's: exact mapping, longest path prefix, extension, the implicit *.jsp mapping,
// then the default servlet "/" (here the Spring front controller and its routes). A URL whose path is built at run
// time is resolved only when each run-time part fills a whole path segment that a route variable accepts, and then it
// is a guess; anything else is left to the caller to declare as a gap, with the URL as written.

/** A URL as written: literal text and run-time parts (an EL or JSP expression, a JavaScript variable). */
export type UrlPart = { lit: string } | { expr: string };

export const TEMPLATE_EXTENSIONS = [".jsp", ".jspf", ".jspx", ".tag", ".tagx", ".ftl", ".ftlh", ".vm", ".vt", ".vue"];

/** The text of the parts, run-time parts written back as ${...}: the name of a gap. */
export function writtenOf(parts: readonly UrlPart[]): string {
  return parts.map((p) => ("lit" in p ? p.lit : `\${${p.expr}}`)).join("");
}

function compact(parts: UrlPart[]): UrlPart[] {
  const out: UrlPart[] = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    if ("lit" in p && last && "lit" in last) last.lit += p.lit;
    else if (!("lit" in p && p.lit === "")) out.push({ ...p });
  }
  return out;
}

/**
 * Splits an attribute value or a string into literal text and run-time parts: JSP expression placeholders
 * (\uE000<n>\uE000, see templates.ts), ${...} and #{...} (EL, FreeMarker), and for Velocity $name.name and $!{...}.
 */
export function splitExpressions(text: string, velocity: boolean): UrlPart[] {
  const parts: UrlPart[] = [];
  let lit = "";
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "\uE000") {
      const end = text.indexOf("\uE000", i + 1);
      // Kept as the placeholder: the template reader writes the JSP expression back in its place.
      parts.push({ lit }, { expr: text.slice(i, end < 0 ? text.length : end + 1) });
      lit = "";
      i = end < 0 ? text.length : end + 1;
    } else if ((c === "$" || c === "#") && text[i + 1] === "{") {
      const end = text.indexOf("}", i + 2);
      parts.push({ lit }, { expr: text.slice(i + 2, end < 0 ? text.length : end).trim() });
      lit = "";
      i = end < 0 ? text.length : end + 1;
    } else if (velocity && c === "$" && /[!{A-Za-z]/.test(text[i + 1] ?? "")) {
      const m = /^\$!?\{?([A-Za-z][\w.]*(\([^)]*\))?)\}?/.exec(text.slice(i));
      const ref = m ? (m[0] as string) : "$";
      parts.push({ lit }, { expr: m ? (m[1] as string) : ref });
      lit = "";
      i += ref.length;
    } else {
      lit += c;
      i++;
    }
  }
  parts.push({ lit });
  return compact(parts);
}

export interface ParsedUrl {
  /** ignored: an anchor, javascript:, mailto:, tel:, data:, or nothing; external: another host. */
  kind: "ignored" | "external" | "local";
  /** Path segments; "*" marks a segment filled at run time. Empty for the root "/". */
  segments: string[];
  /** The path was relative (no leading "/"). */
  relative: boolean;
  /** The path holds a run-time part that does not fill a whole segment: it cannot be resolved. */
  dynamic: boolean;
  /** Literal query parameters (a value cut by a run-time part is not kept). */
  params: Record<string, string>;
  written: string;
}

const CONTEXT_PATH = /contextpath/i;

/** Parses a URL as written. A leading run-time part that names the context path is dropped. */
export function parseUrl(input: readonly UrlPart[]): ParsedUrl {
  const parts = compact(input.map((p) => ({ ...p })));
  const written = writtenOf(parts);
  const first = parts[0];
  if (first && "expr" in first && CONTEXT_PATH.test(first.expr)) parts.shift();
  const text = writtenOf(parts).trim();
  const base: ParsedUrl = { kind: "local", segments: [], relative: false, dynamic: false, params: {}, written };
  if (text === "" || /^(#|javascript:|mailto:|tel:|data:)/i.test(text)) return { ...base, kind: "ignored" };
  if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(text)) return { ...base, kind: "external" };
  // Split the parts into path and query at the first "?" of a literal part.
  const path: UrlPart[] = [];
  const query: UrlPart[] = [];
  let inQuery = false;
  for (const p of parts) {
    if (inQuery) query.push(p);
    else if ("lit" in p && p.lit.includes("?")) {
      const q = p.lit.indexOf("?");
      path.push({ lit: p.lit.slice(0, q) });
      query.push({ lit: p.lit.slice(q + 1) });
      inQuery = true;
    } else path.push(p);
  }
  const pathText = writtenOf(path).replace(/#.*$/, "");
  const relative = !pathText.startsWith("/");
  // A run-time part fills a segment when it is the whole text between two slashes.
  const segments: string[] = [];
  let dynamic = false;
  let current: UrlPart[] = [];
  const flush = () => {
    if (current.length === 0) return;
    if (current.every((p) => "lit" in p)) segments.push(current.map((p) => (p as { lit: string }).lit).join(""));
    else if (current.length === 1) segments.push("*");
    else dynamic = true;
    current = [];
  };
  for (const p of compact(path)) {
    if ("expr" in p) {
      current.push(p);
      continue;
    }
    const pieces = p.lit.split("/");
    pieces.forEach((piece, k) => {
      if (k > 0) flush();
      if (piece !== "") current.push({ lit: piece });
    });
  }
  flush();
  // A path with no literal text at all (${url}) says nothing of where it goes.
  if (!path.some((p) => "lit" in p && p.lit.trim() !== "")) dynamic = true;
  // Literal query parameters: a value that a run-time part continues is cut, so it is dropped.
  const params: Record<string, string> = {};
  const qparts = compact(query);
  qparts.forEach((p, k) => {
    if (!("lit" in p)) return;
    const pairs = p.lit.split("&");
    pairs.forEach((pair, j) => {
      const eq = pair.indexOf("=");
      if (eq <= 0) return;
      const cut = j === pairs.length - 1 && qparts[k + 1] !== undefined;
      if (!cut) params[decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1));
    });
  });
  return { ...base, segments, relative, dynamic, params };
}

/** Joins a relative path to a base directory ("/" or "/admin/") and normalizes "." and "..". */
export function absoluteSegments(url: ParsedUrl, baseDir: readonly string[]): string[] {
  const out = url.relative ? [...baseDir] : [];
  for (const s of url.segments) {
    if (s === ".") continue;
    if (s === "..") out.pop();
    else out.push(s);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// What serves a URL

export interface ServletRoute {
  /** The url-pattern as web.xml writes it. */
  pattern: string;
  /** Natural key of the servlet's entry point. */
  entry: string;
  dispatch: { parameter: string; values: ReadonlyMap<string, string> } | null;
}

export interface SpringRoute {
  /** The route path as declared, with {variables}. */
  path: string;
  methods: readonly string[];
  /** The element the requests go to: a local entry point, or a technical route. */
  target: { own: boolean; key: string; type: string };
}

export interface UrlTable {
  servlets: ServletRoute[];
  /** Mapping prefixes of the Spring front controller: "" for "/", "/app" for "/app/*". */
  frontPrefixes: string[];
  routes: SpringRoute[];
  /** The JAX-RS routes a CXF servlet mounts, by their whole URL (the mount included), as the routes are matched. */
  endpoints?: SpringRoute[];
  /** Templates the container serves directly (outside WEB-INF): "/a/b.jsp" -> template key. */
  templates: ReadonlyMap<string, string>;
}

export type Resolution =
  | { kind: "entry"; key: string; guess: boolean; why?: string }
  | { kind: "route"; target: SpringRoute["target"]; guess: boolean; why?: string }
  | { kind: "template"; key: string; guess: boolean }
  | { kind: "none"; why: string };

const join = (segments: readonly string[]) => `/${segments.join("/")}`;

function servletMatch(pattern: string, path: string): "exact" | "prefix" | "extension" | "default" | null {
  if (pattern === "/" || pattern === "/*") return pattern === "/" ? "default" : "prefix";
  if (pattern.startsWith("*.")) return path.endsWith(pattern.slice(1)) ? "extension" : null;
  if (pattern.endsWith("/*")) {
    const p = pattern.slice(0, -2);
    return path === p || path.startsWith(`${p}/`) ? "prefix" : null;
  }
  return pattern === path ? "exact" : null;
}

function routeMatches(route: string, segments: readonly string[]): { exact: boolean } | null {
  const rs = route.split("/").filter((s) => s !== "");
  if (rs.length !== segments.length) return null;
  let exact = true;
  for (let k = 0; k < rs.length; k++) {
    const r = rs[k] as string;
    const s = segments[k] as string;
    const variable = /^\{[^}]+\}$/.test(r);
    if (variable) exact = false;
    else if (s === "*" || r !== s) return null;
  }
  return { exact };
}

function viaServlet(s: ServletRoute, params: Readonly<Record<string, string>>, why: string): Resolution {
  if (s.dispatch) {
    const value = params[s.dispatch.parameter];
    const entry = value === undefined ? undefined : s.dispatch.values.get(value);
    if (entry) return { kind: "entry", key: entry, guess: false };
    if (value !== undefined)
      return { kind: "entry", key: s.entry, guess: false, why: `${s.dispatch.parameter}=${value} is not dispatched` };
  }
  return { kind: "entry", key: s.entry, guess: false, why };
}

/** The route a request path matches among `routes` (a literal route before one with variables, the method first). */
function chooseRoute(
  routes: readonly SpringRoute[],
  segments: readonly string[],
  method: string,
  hasWildcard: boolean,
  path: string,
): Resolution | null {
  const candidates = routes
    .map((r) => ({ r, m: routeMatches(r.path, segments) }))
    .filter((x): x is { r: SpringRoute; m: { exact: boolean } } => x.m !== null);
  if (candidates.length === 0) return null;
  const byMethod = candidates.filter((c) => c.r.methods.includes(method) || c.r.methods.includes("ANY"));
  const pool = byMethod.length > 0 ? byMethod : candidates;
  const exact = pool.filter((c) => c.m.exact);
  const chosen = exact.length > 0 ? exact : pool;
  const targets = new Map(chosen.map((c) => [c.r.target.key, c.r]));
  if (targets.size !== 1)
    return {
      kind: "none",
      why: `several routes match ${path}: ${[...targets.values()].map((r) => r.path).join(", ")}`,
    };
  const r = [...targets.values()][0] as SpringRoute;
  const guess = hasWildcard || byMethod.length === 0;
  return {
    kind: "route",
    target: r.target,
    guess,
    ...(guess
      ? {
          why: hasWildcard
            ? `a run-time path segment matched the variable of ${r.path}`
            : `${r.path} does not declare ${method}`,
        }
      : {}),
  };
}

/**
 * The element a request reaches. `method` is the HTTP method of the request (GET for a link). A segment filled at
 * run time matches only a route variable, and makes the resolution a guess.
 */
export function resolveRequest(
  table: UrlTable,
  segments: readonly string[],
  params: Readonly<Record<string, string>>,
  method: string,
): Resolution {
  const hasWildcard = segments.includes("*");
  const path = join(segments);
  // A CXF mount is a path-prefix servlet mapping that nothing but a JAX-RS route of its own can answer.
  const endpoint = chooseRoute(table.endpoints ?? [], segments, method, hasWildcard, path);
  if (endpoint) return endpoint;
  if (!hasWildcard) {
    const ranked: { s: ServletRoute; rank: number; len: number }[] = [];
    for (const s of table.servlets) {
      const m = servletMatch(s.pattern, path);
      if (m === "exact") ranked.push({ s, rank: 0, len: s.pattern.length });
      else if (m === "prefix") ranked.push({ s, rank: 1, len: s.pattern.length });
      else if (m === "extension") ranked.push({ s, rank: 2, len: 0 });
      else if (m === "default") ranked.push({ s, rank: 4, len: 0 });
    }
    ranked.sort((a, b) => a.rank - b.rank || b.len - a.len);
    const best = ranked[0];
    if (best && best.rank < 3) return viaServlet(best.s, params, `servlet ${best.s.pattern}`);
    // The container's implicit *.jsp mapping, before the default servlet.
    const template = table.templates.get(path);
    if (template) return { kind: "template", key: template, guess: false };
    if (best) return viaServlet(best.s, params, `servlet ${best.s.pattern}`);
  }
  for (const prefix of table.frontPrefixes) {
    const ps = prefix.split("/").filter((s) => s !== "");
    if (ps.some((p, k) => segments[k] !== p)) continue;
    const route = chooseRoute(table.routes, segments.slice(ps.length), method, hasWildcard, path);
    if (route) return route;
  }
  if (hasWildcard) return { kind: "none", why: `no route has a variable where ${path} is built at run time` };
  return {
    kind: "none",
    why:
      table.frontPrefixes.length > 0
        ? `no servlet mapping, template or Spring route serves ${path}`
        : `no servlet mapping or template serves ${path}`,
  };
}

/**
 * The servlet a URL reaches when its path is built at run time but its beginning or its end is written: the longest
 * path-prefix mapping ("/shop/*") that the complete literal segments of the beginning fall under, else the extension
 * mapping ("*.do") that the end of the path carries. Always a guess. A context path is dropped by the caller.
 */
export function resolvePrefix(table: UrlTable, parts: readonly UrlPart[]): Resolution {
  const url = parseUrl(parts);
  if (url.kind !== "local" || url.relative) return { kind: "none", why: "the URL is not an absolute path" };
  const all = compact(parts.map((p) => ({ ...p })));
  const first = all[0];
  const last = all[all.length - 1];
  const head = first && "lit" in first ? first.lit.replace(/[?#].*$/, "") : "";
  const tail = last && "lit" in last && all.length > 1 ? last.lit.replace(/[?#].*$/, "") : "";
  // A beginning that stops inside a segment ("/shop/ord") has only the segments before it.
  const known = head.split("/").filter((s) => s !== "");
  if (!head.endsWith("/")) known.pop();
  const prefixPath = `/${known.join("/")}`;
  let best: ServletRoute | null = null;
  let bestLen = -1;
  for (const s of table.servlets) {
    if (!s.pattern.endsWith("/*") || s.pattern === "/*") continue;
    const p = s.pattern.slice(0, -2);
    if ((prefixPath === p || prefixPath.startsWith(`${p}/`)) && p.length > bestLen) {
      best = s;
      bestLen = p.length;
    }
  }
  if (best) {
    const why = `the beginning ${head} of a path built at run time falls under servlet ${best.pattern}`;
    return { ...viaServlet(best, url.params, why), guess: true } as Resolution;
  }
  for (const s of table.servlets) {
    if (s.pattern.startsWith("*.") && tail.endsWith(s.pattern.slice(1))) {
      const why = `the end ${tail} of a path built at run time is served by servlet ${s.pattern}`;
      return { ...viaServlet(s, url.params, why), guess: true } as Resolution;
    }
  }
  return { kind: "none", why: `no servlet mapping covers the beginning or the end of ${writtenOf(parts)}` };
}
