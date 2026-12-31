// The server side of the user interface, read from web.xml and the Java sources: servlets and their mappings, the
// request parameter a servlet dispatches on and the method each value calls, the templates a method forwards to,
// the Spring MVC routes of the controllers and the view each one returns, and the endpoints Apache CXF mounts: the
// JAX-RS resource methods and the JAX-WS service operations.
import {
  annotationValues,
  type JavaAnnotation,
  type JavaFile,
  type JavaMethod,
  type JavaType,
  lineOf,
} from "./java.ts";

export interface ServletDecl {
  name: string;
  className: string | null;
  line: number;
  patterns: string[];
}

/** Servlets of a web.xml with their url-patterns (comments ignored). */
export function readWebXml(text: string): ServletDecl[] {
  const clean = text.replace(/<!--[\s\S]*?-->/g, (s) => s.replace(/[^\n]/g, " "));
  const starts = [0];
  for (let i = clean.indexOf("\n"); i >= 0; i = clean.indexOf("\n", i + 1)) starts.push(i + 1);
  const tag = (body: string, name: string) =>
    [...body.matchAll(new RegExp(`<${name}>\\s*([^<]*?)\\s*</${name}>`, "g"))].map((m) => m[1] as string);
  const servlets = new Map<string, ServletDecl>();
  for (const m of clean.matchAll(/<servlet>([\s\S]*?)<\/servlet>/g)) {
    const body = m[1] as string;
    const name = tag(body, "servlet-name")[0];
    if (!name) continue;
    servlets.set(name, {
      name,
      className: tag(body, "servlet-class")[0] ?? null,
      line: lineOf(starts, m.index ?? 0),
      patterns: [],
    });
  }
  for (const m of clean.matchAll(/<servlet-mapping>([\s\S]*?)<\/servlet-mapping>/g)) {
    const body = m[1] as string;
    const s = servlets.get(tag(body, "servlet-name")[0] ?? "");
    if (s) s.patterns.push(...tag(body, "url-pattern"));
  }
  return [...servlets.values()];
}

const HANDLERS = new Set(["service", "doGet", "doPost", "doPut", "doDelete", "doPatch", "processRequest", "process"]);

export interface DispatchValue {
  value: string;
  /** The method of the servlet the value calls, or null when none was found. */
  method: string | null;
  line: number;
}

export interface Dispatch {
  parameter: string;
  values: DispatchValue[];
  /** The methods that read the parameter: their own forwards belong to the servlet itself. */
  handlers: string[];
}

const quote = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The request parameter a servlet dispatches on, and for each value compared with it ("x".equals(p), p.equals("x"),
 * equalsIgnoreCase, a case of a switch on p) the first method of the servlet called after the comparison.
 */
export function servletDispatch(file: JavaFile, type: JavaType, parameters: readonly string[]): Dispatch | null {
  const own = new Set(type.methods.map((m) => m.name));
  for (const m of type.methods) {
    for (const parameter of parameters) {
      const read = new RegExp(`(\\w+)\\s*=\\s*\\w+\\s*\\.\\s*getParameter\\s*\\(\\s*"${quote(parameter)}"\\s*\\)`).exec(
        m.body,
      );
      if (!read) continue;
      const v = quote(read[1] as string);
      const comparisons = [
        new RegExp(`"([^"]*)"\\s*\\.\\s*equals(?:IgnoreCase)?\\s*\\(\\s*${v}\\s*\\)`, "g"),
        new RegExp(`\\b${v}\\s*\\.\\s*equals(?:IgnoreCase)?\\s*\\(\\s*"([^"]*)"\\s*\\)`, "g"),
        ...(new RegExp(`switch\\s*\\(\\s*${v}\\s*\\)`).test(m.body) ? [/\bcase\s+"([^"]*)"\s*:/g] : []),
      ];
      const hits: { value: string; at: number; end: number }[] = [];
      for (const re of comparisons)
        for (const h of m.body.matchAll(re))
          hits.push({ value: h[1] as string, at: h.index ?? 0, end: (h.index ?? 0) + h[0].length });
      if (hits.length === 0) continue;
      hits.sort((a, b) => a.at - b.at);
      const values: DispatchValue[] = [];
      hits.forEach((h, k) => {
        if (values.some((x) => x.value === h.value)) return;
        const stop = hits[k + 1]?.at ?? m.body.length;
        const segment = m.body.slice(h.end, stop);
        let method: string | null = null;
        for (const c of segment.matchAll(/(?<![\w.])([a-z_]\w*)\s*\(/g)) {
          if (own.has(c[1] as string) && c[1] !== m.name) {
            method = c[1] as string;
            break;
          }
        }
        values.push({ value: h.value, method, line: lineOf(file.lineStarts, m.bodyOffset + h.at) });
      });
      const handlers = type.methods.filter((x) => HANDLERS.has(x.name) || x === m).map((x) => x.name);
      return { parameter, values, handlers: [...new Set(handlers)] };
    }
  }
  return null;
}

export interface Forward {
  /** The path or the view name as written (a constant is read through its value). */
  written: string;
  mechanism: "forward" | "include" | "view_name" | "model_and_view";
  line: number;
}

/** The templates a servlet method forwards to or includes (RequestDispatcher), constants read through their value. */
export function forwardsOf(file: JavaFile, type: JavaType, method: JavaMethod): Forward[] {
  const constants = new Map(type.fields.filter((f) => f.stringValue !== null).map((f) => [f.name, f.stringValue]));
  const out: Forward[] = [];
  const re = /getRequestDispatcher\s*\(\s*(?:"((?:[^"\\]|\\.)*)"|([A-Za-z_]\w*))\s*\)\s*\.\s*(forward|include)\b/g;
  for (const m of method.body.matchAll(re)) {
    const written = (m[1] ?? constants.get(m[2] as string) ?? null) as string | null;
    if (written === null) continue;
    out.push({
      written,
      mechanism: m[3] as "forward" | "include",
      line: lineOf(file.lineStarts, method.bodyOffset + (m.index ?? 0)),
    });
  }
  return out;
}

export interface Route {
  path: string;
  methods: string[];
  handler: JavaMethod;
  /** Line of the mapping annotation. */
  line: number;
  views: Forward[];
  redirects: number;
}

const MAPPINGS: Record<string, string | null> = {
  GetMapping: "GET",
  PostMapping: "POST",
  PutMapping: "PUT",
  DeleteMapping: "DELETE",
  PatchMapping: "PATCH",
  RequestMapping: null,
};

const simple = (name: string) => name.slice(name.lastIndexOf(".") + 1);

export function joinPath(...parts: string[]): string {
  return `/${parts
    .flatMap((x) => x.split("/"))
    .filter((x) => x !== "")
    .join("/")}`;
}

/** The Spring MVC routes of a @Controller or @RestController type, and the views their methods return. */
export function springRoutes(file: JavaFile, type: JavaType): Route[] {
  const names = type.annotations.map((a) => simple(a.name));
  if (!names.includes("Controller") && !names.includes("RestController")) return [];
  const rest = names.includes("RestController");
  const classMapping = type.annotations.find((a) => simple(a.name) === "RequestMapping");
  const prefixes = classMapping ? annotationValues(classMapping.args) : [""];
  const constants = new Map(type.fields.filter((f) => f.stringValue !== null).map((f) => [f.name, f.stringValue]));
  const out: Route[] = [];
  for (const m of type.methods) {
    const mapping = m.annotations.find((a) => simple(a.name) in MAPPINGS);
    if (!mapping) continue;
    const fixed = MAPPINGS[simple(mapping.name)];
    const declared = [...mapping.args.matchAll(/RequestMethod\.(\w+)/g)].map((x) => x[1] as string);
    const methods = fixed ? [fixed] : declared.length > 0 ? declared : ["ANY"];
    const paths = annotationValues(mapping.args);
    const responseBody = rest || m.annotations.some((a) => simple(a.name) === "ResponseBody");
    const views: Forward[] = [];
    let redirects = 0;
    if (!responseBody) {
      for (const r of m.body.matchAll(/\breturn\s+(?:"((?:[^"\\]|\\.)*)"|([A-Z_][A-Z0-9_]*))\s*;/g)) {
        const v = (r[1] ?? constants.get(r[2] as string) ?? null) as string | null;
        if (v === null) continue;
        if (/^(redirect|forward):/.test(v)) {
          redirects++;
          continue;
        }
        views.push({
          written: v,
          mechanism: "view_name",
          line: lineOf(file.lineStarts, m.bodyOffset + (r.index ?? 0)),
        });
      }
      for (const r of m.body.matchAll(/\bnew\s+ModelAndView\s*\(\s*"((?:[^"\\]|\\.)*)"/g)) {
        if (/^(redirect|forward):/.test(r[1] as string)) {
          redirects++;
          continue;
        }
        views.push({
          written: r[1] as string,
          mechanism: "model_and_view",
          line: lineOf(file.lineStarts, m.bodyOffset + (r.index ?? 0)),
        });
      }
    }
    for (const prefix of prefixes.length > 0 ? prefixes : [""])
      for (const path of paths.length > 0 ? paths : [""])
        out.push({ path: joinPath(prefix, path), methods, handler: m, line: mapping.line, views, redirects });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Apache CXF: JAX-RS resources and JAX-WS services

const JAXRS = /^(?:javax|jakarta)\.ws\.rs\./;
const JAXWS = /^(?:javax|jakarta)\.(?:jws|xml\.ws)\./;

/**
 * Whether an annotation is the JAX-RS or JAX-WS one of that name: written qualified in the package, or imported from it
 * (a single import or a wildcard). A "@GET" of another library (Retrofit, Feign) never counts.
 */
function isAnnotation(file: JavaFile, a: JavaAnnotation, name: string, home: RegExp): boolean {
  if (simple(a.name) !== name) return false;
  return a.name.includes(".") ? home.test(a.name) : file.imports.some((i) => home.test(i));
}

/** The CXF mount of a servlet's url-pattern ("/ws/*" is "/ws", "/*" is ""), or null for an extension mapping. */
export function mountOf(pattern: string): string | null {
  if (pattern.startsWith("*.")) return null;
  const mount = joinPath(pattern.endsWith("/*") ? pattern.slice(0, -2) : pattern);
  return mount === "/" ? "" : mount;
}

/** A path template without the regular expressions of its variables: "/{id: \\d{3}}/x" is "/{id}/x". */
export function pathTemplate(path: string): string {
  let out = "";
  let depth = 0;
  let regex = false;
  for (const c of path) {
    if (depth === 0) {
      out += c;
      if (c === "{") depth = 1;
    } else if (c === "{") depth++;
    else if (c === "}") {
      if (--depth === 0) {
        out += c;
        regex = false;
      }
    } else if (c === ":" && depth === 1) regex = true;
    else if (!regex) out += c;
  }
  return out.replace(/\s+/g, "");
}

/** The value of a @Path or @ApplicationPath written as one string literal; null for any other expression. */
function literalPath(a: JavaAnnotation): string | null {
  const m = /^(?:value\s*=\s*)?"((?:[^"\\]|\\.)*)"$/.exec(a.args);
  return m ? (m[1] as string) : null;
}

const JAXRS_VERBS: Record<string, string> = {
  GET: "GET",
  POST: "POST",
  PUT: "PUT",
  DELETE: "DELETE",
  PATCH: "PATCH",
  HEAD: "ANY",
  OPTIONS: "ANY",
};

export interface JaxrsRoute {
  /** The class path and the method path, joined, without the CXF mount and the application path. */
  path: string;
  /** The verb; ANY for HEAD and OPTIONS. */
  httpMethod: string;
  method: JavaMethod;
  /** Line of the verb annotation. */
  line: number;
}

export interface JaxrsReading {
  routes: JaxrsRoute[];
  /** @Path annotations not read because they are not one string literal (a constant, a concatenation). */
  pathNotLiteral: number;
  /** Methods with a @Path and no verb: sub-resource locators, not followed. */
  locators: number;
}

/**
 * The routes of a JAX-RS resource: a type annotated @Path (or whose methods are), one route per method annotated
 * @GET, @POST, @PUT, @DELETE or @PATCH (@HEAD and @OPTIONS as ANY). A class-level @Path with no verb method gives
 * nothing.
 */
export function jaxrsRoutes(file: JavaFile, type: JavaType): JaxrsReading {
  const out: JaxrsReading = { routes: [], pathNotLiteral: 0, locators: 0 };
  const pathOf = (annotations: readonly JavaAnnotation[]) =>
    annotations.find((a) => isAnnotation(file, a, "Path", JAXRS));
  const classPath = pathOf(type.annotations);
  if (!classPath && !type.methods.some((m) => pathOf(m.annotations))) return out;
  let prefix = "";
  if (classPath) {
    const written = literalPath(classPath);
    if (written === null) {
      out.pathNotLiteral++;
      return out;
    }
    prefix = written;
  }
  for (const m of type.methods) {
    const verbs = m.annotations.filter(
      (a) => simple(a.name) in JAXRS_VERBS && isAnnotation(file, a, simple(a.name), JAXRS),
    );
    const methodPath = pathOf(m.annotations);
    if (verbs.length === 0) {
      if (methodPath) out.locators++;
      continue;
    }
    const written = methodPath ? literalPath(methodPath) : "";
    if (written === null) {
      out.pathNotLiteral++;
      continue;
    }
    for (const v of verbs)
      out.routes.push({
        path: pathTemplate(joinPath(prefix, written)),
        httpMethod: JAXRS_VERBS[simple(v.name)] as string,
        method: m,
        line: v.line,
      });
  }
  return out;
}

/** What @ApplicationPath of a type says: null when it has none, else its literal path (a null path: not a literal). */
export function applicationPath(file: JavaFile, type: JavaType): { path: string | null } | null {
  const a = type.annotations.find((x) => isAnnotation(file, x, "ApplicationPath", JAXRS));
  return a ? { path: literalPath(a) } : null;
}

export interface WebServiceDecl {
  /** `name` of @WebService: the port type, on an interface. */
  name: string | null;
  serviceName: string | null;
  /** `endpointInterface` as written, on an implementation. */
  endpointInterface: string | null;
}

/** The @WebService of a type, or null. */
export function webService(file: JavaFile, type: JavaType): WebServiceDecl | null {
  const a = type.annotations.find((x) => isAnnotation(file, x, "WebService", JAXWS));
  if (!a) return null;
  return {
    name: annotationValues(a.args, ["name"])[0] ?? null,
    serviceName: annotationValues(a.args, ["serviceName"])[0] ?? null,
    endpointInterface: annotationValues(a.args, ["endpointInterface"])[0] ?? null,
  };
}

/** A client stub generated by wsdl2java (@WebServiceClient). */
export function isWebServiceClient(file: JavaFile, type: JavaType): boolean {
  return type.annotations.some((a) => isAnnotation(file, a, "WebServiceClient", JAXWS));
}

/** The simple names of the port types a client stub returns (@WebEndpoint methods): generated client interfaces. */
export function clientPortTypes(file: JavaFile, type: JavaType): string[] {
  return type.methods
    .filter((m) => m.annotations.some((a) => isAnnotation(file, a, "WebEndpoint", JAXWS)))
    .map((m) => m.returnType);
}

export interface SoapOperation {
  /** `operationName` of @WebMethod, else the method name. */
  name: string;
  method: JavaMethod;
  /** Line of the @WebMethod annotation, else of the declaration. */
  line: number;
}

/**
 * The operations of a JAX-WS service type: every method of an interface (but a static or default one), the public
 * methods of a class, or only those annotated @WebMethod when one is; never a @WebMethod(exclude = true).
 */
export function soapOperations(file: JavaFile, type: JavaType): SoapOperation[] {
  const webMethod = (m: JavaMethod) => m.annotations.find((a) => isAnnotation(file, a, "WebMethod", JAXWS));
  const excluded = (m: JavaMethod) => /\bexclude\s*=\s*true\b/.test(webMethod(m)?.args ?? "");
  const iface = type.kind === "interface";
  let methods = type.methods.filter(
    (m) =>
      !excluded(m) &&
      (iface
        ? !m.modifiers.some((x) => x === "static" || x === "default" || x === "private")
        : m.modifiers.includes("public") && !m.modifiers.includes("static") && m.name !== type.name),
  );
  if (!iface && methods.some((m) => webMethod(m))) methods = methods.filter((m) => webMethod(m));
  return methods.map((m) => {
    const w = webMethod(m);
    return {
      name: (w ? annotationValues(w.args, ["operationName"])[0] : undefined) ?? m.name,
      method: m,
      line: w?.line ?? m.startLine,
    };
  });
}
