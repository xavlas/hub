// The scan: every template, web.xml and Java source of the repository, read into findings, each a link from a
// template, an entry point or a technical node to a template, an entry point, a technical node or a declared gap.
// Java code is never guessed at: a class is resolved by its fully qualified name, an import, or (a guess) the one
// class of the repository with that simple name, then looked up in the technical graph through the MCP.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, posix, relative, sep } from "node:path";
import type { TechFile, TechnicalIndex, TechSymbol } from "@kanopai/producer-data-access/hub";
import { decode, sha256 } from "@kanopai/producer-database/sql";
import type { GapReason } from "@kanopai/server/contract";
import { DEFAULT_JS_LIBRARY_DIRS, DEFAULT_OPENAPI_CONTRACTS, type RenderTag, type ViewResolver } from "./config.ts";
import { type ClassRef, ConstantsIndex, constantViews } from "./constants.ts";
import {
  type BeanRef,
  type CxfXml,
  contextLocations,
  globToRegExp,
  readCxfXml,
  resolveLocation,
  type SoapEndpointDecl,
} from "./cxf-xml.ts";
import { fqnOf, type JavaFile, type JavaMethod, type JavaType, readJava } from "./java.ts";
import { inLibraryDir, readJavaScript } from "./javascript.ts";
import type { MfcStats } from "./mfc.ts";
import { interfaceNamesOf, methodNameOf, type OpenApiRoute, readOpenApi, squash } from "./openapi.ts";
import type { NativeEncoding } from "./rc.ts";
import type { RemoteStats } from "./remote.ts";
import {
  applicationPath,
  clientPortTypes,
  type Forward,
  forwardsOf,
  isWebServiceClient,
  jaxrsRoutes,
  joinPath,
  mountOf,
  pathTemplate,
  readWebXml,
  servletDispatch,
  soapOperations,
  springRoutes,
  webService,
} from "./server-side.ts";
import {
  type CodeRef,
  type Engine,
  engineOf,
  fallbackName,
  kebab,
  type RequestRef,
  readTemplate,
  type TemplateRead,
} from "./templates.ts";
import {
  absoluteSegments,
  parseUrl,
  resolvePrefix,
  resolveRequest,
  type ServletRoute,
  type SpringRoute,
  type UrlTable,
  writtenOf,
} from "./urls.ts";

export type LinkType =
  | "includes"
  | "navigates"
  | "submits_to"
  | "calls_ajax"
  | "calls_code"
  | "renders"
  | "dispatches"
  | "code_implements"
  | "calls_remote"
  | "routes_to";

export type ExpectedKind = "url" | "class" | "method" | "template" | "view" | "component" | "other";

export type End =
  | { graph: "own"; key: string; type: "template" | "entry_point" }
  | { graph: "technical"; key: string; type: string }
  /** A node of another web_ui graph (calls_remote): `id` is that graph. */
  | { graph: "remote"; id: string; key: string; type: "entry_point" | "route" }
  | { graph: "gap"; expected: ExpectedKind; name: string; reason: GapReason; hint: string; searched: string[] };

export interface Finding {
  type: LinkType;
  source: End;
  target: End;
  path: string;
  line: number;
  /** The match needed a guess: inference evidence. */
  guess: boolean;
  why?: string;
  mechanism?: string;
  written?: string;
  httpMethod?: string;
  form?: string;
  fields?: string[];
  member?: string | null;
  basis?: string;
  /** code_implements: ranges "first-last" of the method's lines that run for other commands only. */
  otherLines?: string[];
  /** calls_remote: the configuration entries and constants that gave the base URL. */
  bases?: string[];
  /** routes_to: the gateway route as declared. */
  route?: { id: string; uri: string; path: string; filters: string[] };
  /** submits_to from a Windows screen: the message, and the control or menu command that sends it. */
  native?: { event: string; control?: string; label?: string; hidden?: boolean };
}

export interface TemplateNode {
  path: string;
  engine: Engine;
  role: "page" | "fragment";
  title: string | null;
  encoding: NativeEncoding;
  lineEndings: "lf" | "crlf" | "mixed";
  contentHash: string;
  lines: number;
  forms: number;
  scriptlets: number;
  problems: string[];
  /** A dialog or a menu of a resource file (mfc.ts): its kind and its identifier, the part of the key after "#". */
  widget?: { kind: "screen" | "menu"; name: string };
  native?: {
    line: number;
    caption: string | null;
    placeholder: boolean;
    codeTitles: string[];
    classes: string[];
    hiddenControls: string[];
  };
  /** A declared gap other than a problem of reading: a dialog no class names. */
  gap?: { reason: GapReason; detail: string };
}

export interface EntryNode {
  key: string;
  label: string;
  kind:
    | "servlet"
    | "servlet_dispatch"
    | "spring_route"
    | "jaxrs_route"
    | "soap_operation"
    | "gateway_route"
    | "windows_command";
  url: string;
  httpMethod: string;
  servletName?: string;
  servletClass?: string;
  dispatchParameter?: string;
  dispatchValue?: string;
  handler?: string;
  declaredIn: string;
  line: number;
  urlPatterns?: string[];
  /** A gateway_route: the route's id, its uri and its filters as written. */
  routeId?: string;
  routeUri?: string;
  routeFilters?: string[];
  /** A windows_command: the message, the control or command that sends it, its labels. */
  native?: { event: string; control?: string; labels?: string[]; hidden: boolean };
}

export interface ScanStats {
  files: { walked: number; templates: Record<string, number>; java: number; web_xml: number; vue_technical: number };
  entries: Record<string, number>;
  technical_routes: number;
  front_controllers: number;
  /** Servlets of web.xml that mount the JAX-RS resources and JAX-WS services (CXF_SERVLETS). */
  cxf_servlets: number;
  /** CXF endpoints read from Spring XML (<jaxws:endpoint>, <jaxrs:server>), OpenAPI contracts read, and their routes. */
  xml_endpoints: number;
  openapi_contracts: number;
  openapi_routes: number;
  requests: { resolved: number; gaps: number; ignored: number; guessed: number };
  code: { resolved: number; gaps: number; platform: number; guessed: number };
  /** `fallback`: resolved through the fallback suffix; `external`: gaps counted as external_dependency. */
  includes: { resolved: number; gaps: number; fallback: number; external: number };
  /** Ajax calls seen in templates, resolved or not: the JavaScript files that make others are not read. */
  ajaxCalls: number;
  renders: { resolved: number; gaps: number; redirects: number };
  ignored: Record<string, number>;
  /** The calls to the other repositories of the application, when REMOTE_GRAPHS asks for them (remote.ts). */
  remote?: RemoteStats;
  /** The routes of a gateway declared in configuration (gateway.ts), when the graph is written in web_ui@1.4.0. */
  gateway?: GatewayStats;
  /** The Windows screens read from resource files and C++ sources (mfc.ts), when the reading is on. */
  mfc?: MfcStats;
}

export interface GatewayStats {
  routes: number;
  /** Path predicates, one entry point each. */
  paths: number;
  /** Paths linked to at least one entry point, those linked by a guess only, those declared as gaps. */
  linked: number;
  guessed: number;
  gaps: number;
  /** routes_to links written (one per path and target entry point). */
  links: number;
  /** Routes with no Path predicate (Host, Header...): not read. */
  without_path: number;
}

export interface ScanInput {
  codebase: string;
  exclude: string[];
  webappDirs: string[];
  templateRoots: string[];
  renderTags?: RenderTag[];
  templateFallbackSuffix?: string;
  externalTemplateRoots?: string[];
  /** Directories whose .js files are libraries, not read for URLs (JS_LIBRARY_DIRS). */
  jsLibraryDirs?: string[];
  viewResolvers: ViewResolver[];
  dispatchParameters: string[];
  frontControllers: string[];
  /** Servlet classes of Apache CXF: their url-pattern is the mount of the JAX-RS and JAX-WS endpoints. */
  cxfServlets: string[];
  /** False when the graph is in web_ui@1.0.0, which has no entry point kind for the CXF endpoints: they are counted. */
  cxf?: boolean;
  /** Globs (relative to the codebase) of the OpenAPI and Swagger contracts whose paths are CXF routes. */
  openapiContracts?: string[];
  technical: TechnicalIndex;
  log?: (m: string) => void;
}

export interface ScanResult {
  templates: TemplateNode[];
  entries: EntryNode[];
  findings: Finding[];
  stats: ScanStats;
  snapshot: string;
  webappRoots: string[];
  /** The Spring mappings the technical graph holds as route nodes (no entry point written for them): the targets an
   * HTTP call or a gateway route may reach, one per verb. */
  technicalRoutes: TechnicalRoute[];
}

export interface TechnicalRoute {
  key: string;
  url: string;
  httpMethod: string;
  declaredIn: string;
}

/** java.lang and the JSP default imports: named in scriptlets all the time, never linked. */
const BUILTINS = new Set([
  "String",
  "Integer",
  "Long",
  "Short",
  "Byte",
  "Double",
  "Float",
  "Boolean",
  "Character",
  "Number",
  "Math",
  "System",
  "Object",
  "StringBuilder",
  "StringBuffer",
  "Exception",
  "RuntimeException",
  "IllegalArgumentException",
  "IllegalStateException",
  "Throwable",
  "Thread",
  "Class",
  "Void",
  "Iterable",
  "Enum",
  "HttpServletRequest",
  "HttpServletResponse",
  "HttpSession",
  "ServletContext",
  "ServletException",
  "RequestDispatcher",
  "Cookie",
  "JspWriter",
  "PageContext",
  "JspException",
]);
/** Packages of the Java platform: named, never linked, as the scanner of data_access ignores SQL built-ins. */
const PLATFORM = /^(java|javax|jakarta)\./;
const LIBRARY = /^(org\.springframework|org\.apache|org\.hibernate|com\.fasterxml|org\.slf4j)\./;

function bump(m: Record<string, number>, k: string, n = 1): void {
  m[k] = (m[k] ?? 0) + n;
}

function emptyStats(): ScanStats {
  return {
    files: { walked: 0, templates: {}, java: 0, web_xml: 0, vue_technical: 0 },
    entries: {},
    technical_routes: 0,
    front_controllers: 0,
    cxf_servlets: 0,
    xml_endpoints: 0,
    openapi_contracts: 0,
    openapi_routes: 0,
    requests: { resolved: 0, gaps: 0, ignored: 0, guessed: 0 },
    code: { resolved: 0, gaps: 0, platform: 0, guessed: 0 },
    includes: { resolved: 0, gaps: 0, fallback: 0, external: 0 },
    ajaxCalls: 0,
    renders: { resolved: 0, gaps: 0, redirects: 0 },
    ignored: {},
  };
}

/**
 * Copy of pathIsExcluded in producers/codegraph/src/index-db.ts: the four readers share one EXCLUDE_DIRS rule. A bare
 * name matches any directory segment of the path (the file name itself is not a directory); an entry with a "/" is a
 * path from the root or a run of directories anywhere in the path (src/test matches applications/order/src/test/...).
 */
function pathIsExcluded(path: string, dirs: readonly string[]): boolean {
  const segments = path.split("/");
  const directories = segments.slice(0, -1);
  return dirs.some((d) =>
    d.includes("/") ? path.startsWith(`${d}/`) || `/${path}`.includes(`/${d}/`) : directories.includes(d),
  );
}

/** Files under the codebase, sorted, with "/" separators, outside excluded directories. */
export function walk(codebase: string, exclude: readonly string[]): string[] {
  const out: string[] = [];
  const dirs = exclude.map((e) => e.replace(/\/+$/, ""));
  const visit = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const abs = join(dir, e.name);
      const rel = relative(codebase, abs).split(sep).join("/");
      if (e.isDirectory()) {
        if (pathIsExcluded(`${rel}/`, dirs)) continue;
        visit(abs);
      } else if (e.isFile()) out.push(rel);
    }
  };
  visit(codebase);
  return out;
}

/** XML files larger than this are not searched for CXF declarations. */
const XML_LIMIT = 4 * 1024 * 1024;

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 1500);

interface JavaEntry {
  path: string;
  file: JavaFile;
  type: JavaType;
}

/** The beans of the Spring files by id, and the webapp roots each Spring file belongs to. */
interface SpringContext {
  beans: Map<string, { path: string; className: string | null; parent: string | null }[]>;
  rootsOf: Map<string, Set<string>>;
}

class Scanner {
  readonly stats = emptyStats();
  readonly findings: Finding[] = [];
  readonly entries = new Map<string, EntryNode>();
  readonly technicalRoutes: TechnicalRoute[] = [];
  readonly templates = new Map<string, TemplateNode>();
  private readonly input: ScanInput;
  private readonly files: string[];
  private readonly fileSet: Set<string>;
  readonly roots: string[];
  private readonly java = new Map<string, JavaEntry>();
  private readonly bySimpleName = new Map<string, string[]>();
  /** Vue components by kebab-case name: path. */
  private readonly vueByTag = new Map<string, string>();
  /** .vue files the technical graph holds: path -> the node that stands for it. */
  private readonly vueTechnical = new Map<string, TechSymbol | { key: string; type: "file" }>();
  private readonly includedTemplates = new Set<string>();
  /** The constants of the scanned classes, built on first use. */
  private constants: ConstantsIndex | null = null;
  /** The .js files of the repository -> the templates that include them by <script src>, with the line. */
  private readonly scriptUsers = new Map<string, { page: string; line: number }[]>();
  /** The JAX-RS routes by whole URL, for the requests of the templates (UrlTable.endpoints). */
  private readonly endpoints: SpringRoute[] = [];
  /** Mounts of the CXF servlets of web.xml (the url-pattern without its "/*"), without duplicates. */
  private readonly cxfMounts: string[] = [];
  /** The same mounts by webapp root. */
  private readonly cxfMountsByRoot = new Map<string, string[]>();
  /** The JAX-RS types and the JAX-WS types that an XML endpoint covers: the annotation readers skip them. */
  private readonly xmlCovered = new Set<string>();
  /** The classes (by squashed name of an interface they implement) that implement it, built on first use. */
  private implementorsByName: Map<string, string[]> | null = null;
  /** The classes that implement each interface of the repository, built on first use. */
  private implementors: Map<string, string[]> | null = null;
  private readonly table: UrlTable = {
    servlets: [],
    frontPrefixes: [],
    routes: [],
    endpoints: this.endpoints,
    templates: new Map(),
  };

  constructor(input: ScanInput, files: string[]) {
    this.input = input;
    this.files = files;
    this.fileSet = new Set(files);
    this.roots = this.webappRoots();
  }

  private webappRoots(): string[] {
    if (this.input.webappDirs.length > 0) return [...this.input.webappDirs].sort((a, b) => b.length - a.length);
    const found = this.files
      .filter((f) => f === "WEB-INF/web.xml" || f.endsWith("/WEB-INF/web.xml"))
      .map((f) => f.slice(0, -"WEB-INF/web.xml".length).replace(/\/$/, ""));
    if (found.length > 0) return found.sort((a, b) => b.length - a.length);
    return this.files.some((f) => f.startsWith("src/main/webapp/")) ? ["src/main/webapp"] : [];
  }

  /** The webapp root that holds a path (the longest), or null. */
  rootOf(path: string): string | null {
    for (const r of this.roots) if (r === "" || path.startsWith(`${r}/`)) return r;
    return null;
  }

  private underRoot(root: string, rel: string): string {
    const p = posix.normalize(`${root === "" ? "" : `${root}/`}${rel.replace(/^\/+/, "")}`);
    return p.replace(/^\.\//, "");
  }

  private isTemplate(path: string): boolean {
    return this.fileSet.has(path) && engineOf(path) !== null;
  }

  // -------------------------------------------------------------------------------------------------------------
  // Java

  indexJava(): void {
    for (const path of this.files) {
      if (extname(path) !== ".java") continue;
      this.stats.files.java++;
      const file = readJava(decode(readFileSync(join(this.input.codebase, path))).text);
      for (const type of file.types) {
        const fqn = fqnOf(file, type.name);
        this.java.set(fqn, { path, file, type });
        this.bySimpleName.set(type.name, [...(this.bySimpleName.get(type.name) ?? []), fqn]);
      }
    }
  }

  private async techFile(path: string): Promise<TechFile | null> {
    return this.input.technical.symbols(path);
  }

  /** The technical node of a class of the repository, or null when the technical graph holds none. */
  private async techClass(fqn: string): Promise<TechSymbol | null> {
    const j = this.java.get(fqn);
    if (!j) return null;
    const t = await this.techFile(j.path);
    if (t === null) return null;
    const name = j.type.name;
    return (
      t.symbols.find(
        (s) =>
          ["class", "interface", "enum", "struct"].includes(s.type) &&
          s.name === name &&
          (s.qualifiedName === name || s.qualifiedName.endsWith(`::${name}`) || s.qualifiedName.endsWith(`.${name}`)),
      ) ?? null
    );
  }

  /** The technical node of a method (its first overload by position), or null. */
  private async techMethod(fqn: string, method: string): Promise<TechSymbol | null> {
    const j = this.java.get(fqn);
    if (!j) return null;
    const t = await this.techFile(j.path);
    if (t === null) return null;
    const owner = j.type.name;
    const all = t.symbols
      .filter(
        (s) =>
          s.type === "method" &&
          s.name === method &&
          (s.qualifiedName.endsWith(`::${owner}::${method}`) || s.qualifiedName.endsWith(`.${owner}.${method}`)),
      )
      .sort((a, b) => a.startLine - b.startLine);
    return all[0] ?? null;
  }

  private classGap(name: string, reason: GapReason, hint: string): End {
    return {
      graph: "gap",
      expected: "class",
      name,
      reason,
      hint,
      searched: ["the Java sources of the repository", this.input.technical.graph],
    };
  }

  /** The end a Java class name of a template stands for: a technical class or method, a gap, or null (platform). */
  async classEnd(
    written: string,
    member: string | null,
    imports: readonly string[],
  ): Promise<{ end: End; guess: boolean; why?: string } | null> {
    let fqn: string | null = null;
    let guess = false;
    let why: string | undefined;
    const segments = written.split(".");
    const firstUpper = segments.findIndex((s) => /^[A-Z]/.test(s));
    if (firstUpper > 0) fqn = segments.slice(0, firstUpper + 1).join(".");
    else {
      const name = segments[0] as string;
      if (BUILTINS.has(name)) return null;
      const explicit = imports.find((i) => i.endsWith(`.${name}`));
      if (explicit) fqn = explicit;
      else {
        const wildcard = imports
          .filter((i) => i.endsWith(".*"))
          .map((i) => `${i.slice(0, -2)}.${name}`)
          .find((f) => this.java.has(f));
        if (wildcard) fqn = wildcard;
        else if (imports.some((i) => i.endsWith(".*") && PLATFORM.test(i))) {
          // A name of a platform package imported with a wildcard (java.util.*): platform, as java.lang.
          const repo = this.bySimpleName.get(name) ?? [];
          if (repo.length === 0) return null;
        }
        if (fqn === null) {
          const candidates = this.bySimpleName.get(name) ?? [];
          if (candidates.length === 1) {
            fqn = candidates[0] as string;
            guess = true;
            why = `${name} is not imported; ${fqn} is the only class of the repository with that name`;
          } else if (candidates.length > 1) {
            return {
              end: this.classGap(
                name,
                "ambiguity",
                `several classes of the repository are named ${name}: ${candidates.join(", ")}`,
              ),
              guess: false,
            };
          } else {
            return {
              end: this.classGap(
                name,
                "unresolved_target",
                `${name} is not imported and no class of the repository has that name`,
              ),
              guess: false,
            };
          }
        }
      }
    }
    if (PLATFORM.test(fqn)) return null;
    if (!this.java.has(fqn)) {
      return {
        end: this.classGap(
          fqn,
          LIBRARY.test(fqn) ? "external_dependency" : "unresolved_target",
          `${fqn} is not a class of the repository`,
        ),
        guess: false,
      };
    }
    const method = member === null ? null : await this.techMethod(fqn, member);
    if (method)
      return { end: { graph: "technical", key: method.key, type: method.type }, guess, ...(why ? { why } : {}) };
    const cls = await this.techClass(fqn);
    if (cls) return { end: { graph: "technical", key: cls.key, type: cls.type }, guess, ...(why ? { why } : {}) };
    return {
      end: this.classGap(
        fqn,
        "unresolved_target",
        `${fqn} is in the repository but ${this.input.technical.graph} has no node for it`,
      ),
      guess: false,
    };
  }

  // -------------------------------------------------------------------------------------------------------------
  // Templates as files

  /** A template path for a server-side path (a forward, an include): absolute from the webapp root, else relative. */
  templatePath(
    written: string,
    from: string | null,
    root: string | null,
    templateName: boolean,
    fallbackTried = false,
  ): string | null {
    const clean = written.replace(/[?#].*$/, "");
    const candidates: string[] = [];
    if (clean.startsWith("/")) {
      if (root !== null) candidates.push(this.underRoot(root, clean));
      if (templateName && root !== null)
        for (const t of this.input.templateRoots) candidates.push(this.underRoot(root, `${t}/${clean}`));
    } else {
      if (from !== null) candidates.push(posix.normalize(posix.join(posix.dirname(from), clean)));
      if (templateName && root !== null)
        for (const t of this.input.templateRoots) candidates.push(this.underRoot(root, `${t}/${clean}`));
      if (root !== null) candidates.push(this.underRoot(root, clean));
    }
    const found = candidates.find((c) => this.isTemplate(c));
    if (found !== undefined) return found;
    // The field's loader retries a missing name on its first segment (invoice/x_y.vt -> invoice/x_default.vt).
    const alternative =
      templateName && !fallbackTried ? fallbackName(clean, this.input.templateFallbackSuffix ?? "") : null;
    if (alternative !== null) {
      const alt = this.templatePath(alternative, from, root, true, true);
      if (alt !== null) {
        this.stats.includes.fallback++;
        return alt;
      }
    }
    return null;
  }

  /** The end a template file stands for: the technical node of a Vue component CodeGraph read, else the template. */
  private templateEnd(path: string): End {
    const tech = this.vueTechnical.get(path);
    if (tech) return { graph: "technical", key: tech.key, type: tech.type };
    return { graph: "own", key: `template:${path}`, type: "template" };
  }

  async classifyTemplates(): Promise<void> {
    for (const path of this.files) {
      const engine = engineOf(path);
      if (engine === null) continue;
      bump(this.stats.files.templates, engine);
      if (engine === "vue") {
        const stem = path.slice(path.lastIndexOf("/") + 1, -".vue".length);
        this.vueByTag.set(kebab(stem), path);
        const tech = await this.techFile(path);
        if (tech) {
          this.stats.files.vue_technical++;
          this.vueTechnical.set(
            path,
            tech.symbols.find((s) => s.type === "component") ?? { key: tech.key, type: "file" as const },
          );
          continue;
        }
      }
      const root = this.rootOf(path);
      if (root !== null && engine === "jsp") {
        const rel = root === "" ? path : path.slice(root.length + 1);
        if (!rel.startsWith("WEB-INF/") && !rel.startsWith("META-INF/"))
          (this.table.templates as Map<string, string>).set(`/${rel}`, `template:${path}`);
      }
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Entry points

  private entrySource(key: string): End {
    return { graph: "own", key, type: "entry_point" };
  }

  private render(source: End, f: Forward, path: string, root: string | null): void {
    const template = this.templatePath(f.written, null, root, false);
    if (template) {
      this.stats.renders.resolved++;
      this.findings.push({
        type: "renders",
        source,
        target: this.templateEnd(template),
        path,
        line: f.line,
        guess: false,
        mechanism: f.mechanism,
        written: f.written,
      });
      return;
    }
    this.stats.renders.gaps++;
    this.findings.push({
      type: "renders",
      source,
      target: {
        graph: "gap",
        expected: "template",
        name: oneLine(f.written),
        reason: "unresolved_target",
        hint: `the ${f.mechanism} names no template of the webapp root ${root ?? "(none)"}`,
        searched: this.roots,
      },
      path,
      line: f.line,
      guess: false,
      mechanism: f.mechanism,
      written: f.written,
    });
  }

  private renderView(source: End, f: Forward, path: string): void {
    for (const root of this.roots) {
      for (const r of this.input.viewResolvers) {
        const candidate = this.underRoot(root, `${r.prefix}${f.written.replace(/^\/+/, "")}${r.suffix}`);
        if (this.isTemplate(candidate)) {
          this.stats.renders.resolved++;
          this.findings.push({
            type: "renders",
            source,
            target: this.templateEnd(candidate),
            path,
            line: f.line,
            guess: true,
            why: `view ${f.written} resolved through the prefix ${r.prefix} and the suffix ${r.suffix}`,
            mechanism: f.mechanism,
            written: f.written,
          });
          return;
        }
      }
    }
    this.stats.renders.gaps++;
    this.findings.push({
      type: "renders",
      source,
      target: {
        graph: "gap",
        expected: "view",
        name: f.written,
        reason: "unresolved_target",
        hint: `no template matches the view through the view resolvers ${this.input.viewResolvers.map((r) => `${r.prefix}*${r.suffix}`).join(", ")}`,
        searched: this.roots,
      },
      path,
      line: f.line,
      guess: false,
      mechanism: f.mechanism,
      written: f.written,
    });
  }

  private addEntry(e: EntryNode): void {
    if (!this.entries.has(e.key)) {
      this.entries.set(e.key, e);
      bump(this.stats.entries, e.kind);
    }
  }

  async servlets(): Promise<void> {
    for (const xml of this.files.filter((f) => f === "WEB-INF/web.xml" || f.endsWith("/WEB-INF/web.xml"))) {
      this.stats.files.web_xml++;
      const root = xml.slice(0, -"WEB-INF/web.xml".length).replace(/\/$/, "");
      for (const s of readWebXml(decode(readFileSync(join(this.input.codebase, xml))).text)) {
        if (s.patterns.length === 0) {
          bump(this.stats.ignored, "servlet_without_mapping");
          continue;
        }
        if (s.className && this.input.frontControllers.includes(s.className)) {
          this.stats.front_controllers++;
          for (const p of s.patterns) this.table.frontPrefixes.push(p.endsWith("/*") ? p.slice(0, -2) : "");
          continue;
        }
        if (s.className && this.cxf && this.input.cxfServlets.includes(s.className)) {
          // CXF fronts the JAX-RS resources and the JAX-WS services: each endpoint is an entry point of its own.
          this.stats.cxf_servlets++;
          for (const p of s.patterns) {
            const mount = mountOf(p);
            if (mount !== null && !this.cxfMounts.includes(mount)) this.cxfMounts.push(mount);
            if (mount !== null)
              this.cxfMountsByRoot.set(root, [...new Set([...(this.cxfMountsByRoot.get(root) ?? []), mount])]);
          }
          continue;
        }
        const pattern = s.patterns[0] as string;
        const url = pattern.startsWith("/") ? pattern : `/${pattern}`;
        const key = `entry_point:ANY:${url}`;
        this.addEntry({
          key,
          label: `${url} (${s.name})`,
          kind: "servlet",
          url: pattern,
          httpMethod: "ANY",
          servletName: s.name,
          ...(s.className ? { servletClass: s.className, handler: s.className } : {}),
          declaredIn: xml,
          line: s.line,
          ...(s.patterns.length > 1 ? { urlPatterns: s.patterns } : {}),
        });
        const source = this.entrySource(key);
        const j = s.className ? this.java.get(s.className) : undefined;
        let dispatch: ServletRoute["dispatch"] = null;
        if (!j) bump(this.stats.ignored, s.className ? "servlet_class_outside_repository" : "servlet_without_class");
        else {
          const cls = await this.techClass(s.className as string);
          if (cls)
            this.findings.push({
              type: "code_implements",
              source: { graph: "technical", key: cls.key, type: cls.type },
              target: source,
              path: xml,
              line: s.line,
              guess: false,
              basis: "servlet-class of web.xml",
            });
          else bump(this.stats.ignored, "servlet_class_without_technical_node");
          const d = servletDispatch(j.file, j.type, this.input.dispatchParameters);
          const dispatched = new Set<string>();
          if (d) {
            const values = new Map<string, string>();
            for (const v of d.values) {
              const vkey = `${key}?${d.parameter}=${v.value}`;
              values.set(v.value, vkey);
              this.addEntry({
                key: vkey,
                label: `${url}?${d.parameter}=${v.value}`,
                kind: "servlet_dispatch",
                url: `${pattern}?${d.parameter}=${v.value}`,
                httpMethod: "ANY",
                servletName: s.name,
                servletClass: s.className as string,
                dispatchParameter: d.parameter,
                dispatchValue: v.value,
                ...(v.method ? { handler: `${s.className}::${v.method}` } : {}),
                declaredIn: j.path,
                line: v.line,
              });
              this.findings.push({
                type: "dispatches",
                source,
                target: this.entrySource(vkey),
                path: j.path,
                line: v.line,
                guess: false,
              });
              if (v.method === null) {
                bump(this.stats.ignored, "dispatch_value_without_method");
                continue;
              }
              dispatched.add(v.method);
              const m = await this.techMethod(s.className as string, v.method);
              if (m)
                this.findings.push({
                  type: "code_implements",
                  source: { graph: "technical", key: m.key, type: m.type },
                  target: this.entrySource(vkey),
                  path: j.path,
                  line: v.line,
                  guess: false,
                  basis: `the method called when ${d.parameter} equals ${v.value}`,
                });
              else bump(this.stats.ignored, "dispatch_method_without_technical_node");
              const method = j.type.methods.find((x) => x.name === v.method);
              if (method)
                for (const f of forwardsOf(j.file, j.type, method))
                  this.render(this.entrySource(vkey), f, j.path, root);
            }
            dispatch = { parameter: d.parameter, values };
          }
          // The forwards of the request handlers themselves belong to the servlet (a default page).
          const handlers = new Set(d?.handlers ?? ["service", "doGet", "doPost", "doPut", "doDelete"]);
          for (const method of j.type.methods) {
            if (!handlers.has(method.name) || dispatched.has(method.name)) continue;
            for (const f of forwardsOf(j.file, j.type, method)) this.render(source, f, j.path, root);
          }
        }
        for (const p of s.patterns) this.table.servlets.push({ pattern: p, entry: key, dispatch });
      }
    }
  }

  async routes(): Promise<void> {
    for (const [fqn, j] of [...this.java.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const routes = springRoutes(j.file, j.type);
      if (routes.length === 0) continue;
      const tech = await this.techFile(j.path);
      for (const r of routes) {
        const handler = await this.techMethod(fqn, r.handler.name);
        const technicalRoutes = (tech?.symbols ?? []).filter(
          (s) =>
            s.type === "route" &&
            s.startLine <= r.handler.endLine &&
            s.endLine >= r.line &&
            (s.name.includes(r.path) || s.qualifiedName.includes(r.path)),
        );
        const targets: SpringRoute["target"][] = [];
        if (technicalRoutes.length === 1) {
          const s = technicalRoutes[0] as TechSymbol;
          this.stats.technical_routes++;
          targets.push({ own: false, key: s.key, type: s.type });
          for (const method of r.methods)
            this.technicalRoutes.push({ key: s.key, url: r.path, httpMethod: method, declaredIn: j.path });
        } else {
          for (const method of r.methods) {
            const key = `entry_point:${method}:${r.path}`;
            this.addEntry({
              key,
              label: `${method === "ANY" ? "" : `${method} `}${r.path}`,
              kind: "spring_route",
              url: r.path,
              httpMethod: method,
              handler: `${fqn}::${r.handler.name}`,
              declaredIn: j.path,
              line: r.line,
            });
            targets.push({ own: true, key, type: "entry_point" });
          }
        }
        for (const t of targets) {
          const end: End = t.own ? this.entrySource(t.key) : { graph: "technical", key: t.key, type: t.type };
          if (handler)
            this.findings.push({
              type: "code_implements",
              source: { graph: "technical", key: handler.key, type: handler.type },
              target: end,
              path: j.path,
              line: r.line,
              guess: false,
              basis: `method annotated with the mapping of ${r.path}`,
            });
          else bump(this.stats.ignored, "route_handler_without_technical_node");
          for (const v of r.views) this.renderView(end, v, j.path);
          for (const v of this.constantViews({ fqn, file: j.file, type: j.type }, r.handler))
            this.renderView(end, v, j.path);
          this.table.routes.push({ path: r.path, methods: r.methods, target: t });
        }
        this.stats.renders.redirects += r.redirects;
      }
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Apache CXF: the JAX-RS resources and the JAX-WS services

  private get cxf(): boolean {
    return this.input.cxf ?? true;
  }

  /** What the reader met and did not turn into an entry point, counted by name (a zero is not written). */
  private note(key: string, n = 1): void {
    if (n > 0) bump(this.stats.ignored, key, n);
  }

  /** The repository type that `written` names in `file`: qualified, imported, of the package, else the only one so named. */
  private typeOf(written: string, file: JavaFile): string | null {
    const name = written.trim();
    if (name.includes(".")) return this.java.has(name) ? name : null;
    const explicit = file.imports.find((i) => i.endsWith(`.${name}`));
    if (explicit) return this.java.has(explicit) ? explicit : null;
    if (this.java.has(fqnOf(file, name))) return fqnOf(file, name);
    const wildcard = file.imports
      .filter((i) => i.endsWith(".*"))
      .map((i) => `${i.slice(0, -2)}.${name}`)
      .find((f) => this.java.has(f));
    if (wildcard) return wildcard;
    const candidates = this.bySimpleName.get(name) ?? [];
    return candidates.length === 1 ? (candidates[0] as string) : null;
  }

  /** The class that implements an interface of the repository when exactly one does; several are counted, not chosen. */
  private implementation(iface: string, kind: "jaxrs" | "soap"): string | null {
    if (this.implementors === null) {
      this.implementors = new Map();
      for (const [fqn, j] of this.java) {
        if (j.type.kind !== "class") continue;
        for (const written of j.type.implementsNames) {
          const target = this.typeOf(written, j.file);
          if (target) this.implementors.set(target, [...(this.implementors.get(target) ?? []), fqn].sort());
        }
      }
    }
    const impls = this.implementors.get(iface) ?? [];
    if (impls.length > 1 && this.cxf) this.note(`${kind}_implementation_ambiguous`);
    return impls.length === 1 ? (impls[0] as string) : null;
  }

  /** The mount of the endpoints: the one CXF mount of web.xml, else the root, the reason being counted. */
  private mount(kind: "jaxrs" | "soap"): string {
    if (this.cxfMounts.length === 1) return this.cxfMounts[0] as string;
    this.note(`${kind}_${this.cxfMounts.length === 0 ? "without_servlet_mount" : "mount_ambiguous"}`);
    return "";
  }

  /**
   * An entry point for a method of a JAX-RS resource or a JAX-WS service, implemented by the method of the first of
   * `owners` (the implementation, then the interface) that the technical graph holds.
   */
  private async cxfEntry(
    entry: EntryNode,
    owners: readonly string[],
    method: string,
    kind: "jaxrs" | "soap",
    basis: (owner: string) => string,
  ): Promise<void> {
    this.addEntry(entry);
    for (const owner of owners) {
      const tech = await this.techMethod(owner, method);
      if (!tech) continue;
      this.findings.push({
        type: "code_implements",
        source: { graph: "technical", key: tech.key, type: tech.type },
        target: this.entrySource(entry.key),
        path: entry.declaredIn,
        line: entry.line,
        guess: false,
        basis: basis(owner),
      });
      return;
    }
    this.note(`${kind}_handler_without_technical_node`);
  }

  /** The first owner whose source has the method: the class the handler is read from. */
  private handlerOwner(owners: readonly string[], method: string): string {
    return (
      owners.find((o) => this.java.get(o)?.type.methods.some((m) => m.name === method)) ?? (owners.at(-1) as string)
    );
  }

  private async jaxrs(): Promise<void> {
    const apps = [...this.java.values()].flatMap((j) => {
      const a = applicationPath(j.file, j.type);
      return a ? [a] : [];
    });
    const literal = apps.flatMap((a) => (a.path === null ? [] : [a.path]));
    if (this.cxf) {
      this.note("jaxrs_path_not_literal", apps.length - literal.length);
      if (literal.length > 1) this.note("jaxrs_application_path_ambiguous", literal.length);
    }
    const application = literal.length === 1 ? (literal[0] as string) : "";
    for (const [fqn, j] of [...this.java.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      if (this.xmlCovered.has(fqn)) continue;
      const reading = jaxrsRoutes(j.file, j.type);
      if (!this.cxf) {
        this.note("jaxrs_route_needs_1_1_0", reading.routes.length);
        continue;
      }
      this.note("jaxrs_path_not_literal", reading.pathNotLiteral);
      this.note("jaxrs_subresource_locator", reading.locators);
      if (reading.routes.length === 0) continue;
      const mount = this.mount("jaxrs");
      // An annotated interface is implemented by the one class that names it: that class's method is the handler.
      const impl = j.type.kind === "interface" ? this.implementation(fqn, "jaxrs") : null;
      const owners = impl ? [impl, fqn] : [fqn];
      for (const r of reading.routes) {
        const url = joinPath(mount, application, r.path);
        const key = `entry_point:${r.httpMethod}:${url}`;
        const target: SpringRoute["target"] = { own: true, key, type: "entry_point" };
        await this.cxfEntry(
          {
            key,
            label: `${r.httpMethod === "ANY" ? "" : `${r.httpMethod} `}${url}`,
            kind: "jaxrs_route",
            url,
            httpMethod: r.httpMethod,
            handler: `${this.handlerOwner(owners, r.method.name)}::${r.method.name}`,
            declaredIn: j.path,
            line: r.line,
          },
          owners,
          r.method.name,
          "jaxrs",
          () => `JAX-RS method annotated for ${r.httpMethod} ${url}`,
        );
        this.endpoints.push({ path: url, methods: [r.httpMethod], target });
      }
    }
  }

  private async soap(): Promise<void> {
    const sorted = [...this.java.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    // The client interfaces wsdl2java generates next to a @WebServiceClient stub are no endpoints either.
    const clientPorts = new Set<string>();
    for (const [, j] of sorted) {
      if (!isWebServiceClient(j.file, j.type)) continue;
      if (this.cxf) this.note("soap_client_stub");
      for (const p of clientPortTypes(j.file, j.type)) clientPorts.add(p);
    }
    for (const [fqn, j] of sorted) {
      const declared = webService(j.file, j.type);
      if (declared === null || isWebServiceClient(j.file, j.type) || this.xmlCovered.has(fqn)) continue;
      // The type that says the operations: an interface read through its own @WebService, or the class that names it
      // (or that implements none).
      let sei = { fqn, entry: j };
      let impl: string | null = null;
      let implDecl = declared;
      let seiDecl: typeof declared | null = declared;
      if (j.type.kind === "interface") {
        if (clientPorts.has(j.type.name)) {
          if (this.cxf) this.note("soap_client_stub");
          continue;
        }
        impl = this.implementation(fqn, "soap");
        const written = impl ? this.java.get(impl) : undefined;
        implDecl = (written ? webService(written.file, written.type) : null) ?? declared;
      } else {
        const named = declared.endpointInterface
          ? this.typeOf(declared.endpointInterface, j.file)
          : (j.type.implementsNames
              .map((n) => this.typeOf(n, j.file))
              .find((f) => f !== null && this.annotatedService(f)) ?? null);
        if (declared.endpointInterface && named === null) {
          if (this.cxf) this.note("soap_endpoint_interface_outside_repository");
          continue;
        }
        // The interface says the operations and is read in its own right; a class that names it adds nothing.
        if (named !== null && this.annotatedService(named)) continue;
        if (named !== null) {
          sei = { fqn: named, entry: this.java.get(named) as JavaEntry };
          impl = fqn;
          seiDecl = null;
        }
      }
      const operations = soapOperations(sei.entry.file, sei.entry.type);
      if (!this.cxf) {
        this.note("soap_operation_needs_1_1_0", operations.length);
        continue;
      }
      if (operations.length === 0) continue;
      const service =
        implDecl.serviceName ?? seiDecl?.serviceName ?? seiDecl?.name ?? implDecl.name ?? sei.entry.type.name;
      const base = joinPath(this.mount("soap"), service);
      const owners = impl ? [impl, sei.fqn] : [sei.fqn];
      for (const op of operations) {
        const url = `${base}#${op.name}`.replace(/\s+/g, "");
        const owner = this.handlerOwner(owners, op.method.name);
        await this.cxfEntry(
          {
            key: `entry_point:POST:${url}`,
            label: `POST ${url}`,
            kind: "soap_operation",
            url,
            httpMethod: "POST",
            handler: `${owner}::${op.method.name}`,
            declaredIn: sei.entry.path,
            line: op.line,
          },
          owners,
          op.method.name,
          "soap",
          (found) =>
            found === sei.fqn
              ? `the interface method of the SOAP operation ${op.name}`
              : `the method that implements the SOAP operation ${op.name}`,
        );
      }
    }
  }

  private annotatedService(fqn: string): boolean {
    const j = this.java.get(fqn);
    return j !== undefined && webService(j.file, j.type) !== null;
  }

  // -------------------------------------------------------------------------------------------------------------
  // CXF endpoints declared in Spring XML and in OpenAPI contracts

  /**
   * The mount of endpoints declared in the given webapp roots: the one CXF servlet of those roots. Declared outside
   * every webapp (roots empty) the one CXF servlet of the repository stands in; otherwise the root, the reason being
   * counted under `kind`.
   */
  private mountFor(roots: readonly string[], kind: string): string {
    const mounts =
      roots.length === 0 ? this.cxfMounts : [...new Set(roots.flatMap((r) => this.cxfMountsByRoot.get(r) ?? []))];
    if (mounts.length === 1) return mounts[0] as string;
    this.note(`${kind}_${mounts.length === 0 ? "without_servlet_mount" : "mount_ambiguous"}`);
    return "";
  }

  /** The Spring files with their beans and CXF endpoints, and the webapp roots each one belongs to. */
  private springFiles(): { parsed: Map<string, CxfXml>; rootsOf: Map<string, Set<string>> } {
    const parsed = new Map<string, CxfXml>();
    for (const path of this.files) {
      if (extname(path) !== ".xml") continue;
      const abs = join(this.input.codebase, path);
      if (statSync(abs).size > XML_LIMIT) continue;
      const text = readFileSync(abs, "utf8");
      if (/<(?:[\w.-]+:)?bean\b/.test(text) || text.includes("cxf.apache.org/jax")) parsed.set(path, readCxfXml(text));
    }
    // A file belongs to the webapp that holds it, or that names it (contextConfigLocation) or imports it, transitively.
    const rootsOf = new Map<string, Set<string>>();
    for (const root of this.roots) {
      const queue: string[] = [];
      const add = (path: string) => {
        const roots = rootsOf.get(path) ?? new Set<string>();
        rootsOf.set(path, roots);
        if (roots.has(root)) return;
        roots.add(root);
        queue.push(path);
      };
      for (const path of parsed.keys()) if (this.rootOf(path) === root) add(path);
      const webXml = this.underRoot(root, "WEB-INF/web.xml");
      if (this.fileSet.has(webXml)) {
        const text = decode(readFileSync(join(this.input.codebase, webXml))).text;
        for (const loc of contextLocations(text))
          for (const f of resolveLocation(loc, this.files, root, null)) if (parsed.has(f)) add(f);
      }
      for (let path = queue.pop(); path !== undefined; path = queue.pop())
        for (const imported of parsed.get(path)?.imports ?? [])
          for (const f of resolveLocation(imported, this.files, root, path)) if (parsed.has(f)) add(f);
    }
    return { parsed, rootsOf };
  }

  /**
   * The type of the repository a bean reference names: the class written in the reference, or the class of the bean
   * with that id (through its `parent`), looked for in the same file, then in the Spring files of the same webapp, then
   * in the repository. The reason a bean gives none is counted under `kind`.
   */
  private xmlBean(ref: BeanRef | null, path: string, kind: string, ctx: SpringContext): string | null {
    let className: string | null = ref?.className ?? null;
    let found = className !== null;
    let id = ref?.ref ?? null;
    for (let depth = 0; className === null && id !== null && depth < 6; depth++) {
      const all = ctx.beans.get(id) ?? [];
      if (all.length === 0) break;
      found = true;
      const mine = ctx.rootsOf.get(path) ?? new Set<string>();
      const same = all.filter((b) => b.path === path);
      const near = all.filter((b) => [...(ctx.rootsOf.get(b.path) ?? [])].some((r) => mine.has(r)));
      const pool = same.length > 0 ? same : near.length > 0 ? near : all;
      const classes = [...new Set(pool.flatMap((b) => (b.className === null ? [] : [b.className])))];
      if (classes.length > 1) {
        this.note("cxf_xml_bean_ambiguous");
        return null;
      }
      className = classes[0] ?? null;
      id = pool[0]?.parent ?? null;
    }
    if (className === null) {
      this.note(found ? `${kind}_class_outside_repository` : `${kind}_bean_not_found`);
      return null;
    }
    if (!this.java.has(className)) {
      this.note(`${kind}_class_outside_repository`);
      return null;
    }
    return className;
  }

  /** An address that is a path; null for a placeholder, an absolute URL, or an empty address when `allowEmpty` is false. */
  private static addressPath(address: string | null, allowEmpty: boolean): string | null {
    const a = (address ?? "").trim();
    if (a === "") return allowEmpty ? "" : null;
    return a.includes("${") || /^[a-z][a-z0-9+.-]*:/i.test(a) ? null : a;
  }

  /**
   * The SOAP operations of a <jaxws:endpoint>: the implementation is the bean's class; the interface that says the
   * operations is the `serviceClass` of the endpoint, the `endpointInterface` of the implementation, or the @WebService
   * interface it implements, else the implementation itself when it is a @WebService.
   */
  private async xmlSoap(path: string, e: SoapEndpointDecl, roots: readonly string[], impl: string): Promise<boolean> {
    const address = Scanner.addressPath(e.address, false);
    if (address === null) {
      this.note("soap_xml_address_not_path");
      return false;
    }
    const j = this.java.get(impl) as JavaEntry;
    const declared = webService(j.file, j.type);
    const named = e.serviceClass ?? declared?.endpointInterface ?? null;
    const sei =
      named !== null
        ? this.typeOf(named, j.file)
        : (j.type.implementsNames
            .map((n) => this.typeOf(n, j.file))
            .find((f) => f !== null && this.annotatedService(f)) ?? (declared ? impl : null));
    if (sei === null) {
      this.note(named !== null ? "soap_endpoint_interface_outside_repository" : "soap_xml_implementor_not_webservice");
      return false;
    }
    const seiEntry = this.java.get(sei) as JavaEntry;
    const operations = soapOperations(seiEntry.file, seiEntry.type);
    if (operations.length === 0) {
      this.note("soap_xml_endpoint_without_operation");
      return false;
    }
    const owners = sei === impl ? [impl] : [impl, sei];
    const base = joinPath(this.mountFor(roots, "soap_xml"), address);
    this.xmlCovered.add(impl);
    this.xmlCovered.add(sei);
    for (const op of operations) {
      const url = `${base}#${op.name}`.replace(/\s+/g, "");
      const key = `entry_point:POST:${url}`;
      if (this.entries.has(key)) continue;
      await this.cxfEntry(
        {
          key,
          label: `POST ${url}`,
          kind: "soap_operation",
          url,
          httpMethod: "POST",
          handler: `${this.handlerOwner(owners, op.method.name)}::${op.method.name}`,
          declaredIn: path,
          line: e.line,
        },
        owners,
        op.method.name,
        "soap",
        (found) =>
          found === sei
            ? `the interface method of the SOAP operation ${op.name}, served by a <jaxws:endpoint> of Spring XML`
            : `the method that implements the SOAP operation ${op.name}, served by a <jaxws:endpoint> of Spring XML`,
      );
    }
    return true;
  }

  /** The routes of a service bean of a <jaxrs:server>: its own @Path routes, else those of an interface it implements. */
  private async xmlRest(path: string, line: number, address: string, roots: readonly string[], bean: string) {
    const j = this.java.get(bean) as JavaEntry;
    let reading = jaxrsRoutes(j.file, j.type);
    let owners = [bean];
    if (reading.routes.length === 0 && reading.pathNotLiteral === 0) {
      for (const written of j.type.implementsNames) {
        const iface = this.typeOf(written, j.file);
        const ij = iface === null ? undefined : this.java.get(iface);
        if (iface === null || !ij) continue;
        const r = jaxrsRoutes(ij.file, ij.type);
        if (r.routes.length === 0) continue;
        reading = r;
        owners = [bean, iface];
        break;
      }
    }
    this.note("jaxrs_path_not_literal", reading.pathNotLiteral);
    this.note("jaxrs_subresource_locator", reading.locators);
    if (reading.routes.length === 0) {
      this.note("jaxrs_xml_bean_without_path");
      return false;
    }
    const mount = this.mountFor(roots, "jaxrs_xml");
    for (const o of owners) this.xmlCovered.add(o);
    for (const r of reading.routes) {
      const url = joinPath(mount, address, r.path);
      const key = `entry_point:${r.httpMethod}:${url}`;
      if (this.entries.has(key)) continue;
      await this.cxfEntry(
        {
          key,
          label: `${r.httpMethod === "ANY" ? "" : `${r.httpMethod} `}${url}`,
          kind: "jaxrs_route",
          url,
          httpMethod: r.httpMethod,
          handler: `${this.handlerOwner(owners, r.method.name)}::${r.method.name}`,
          declaredIn: path,
          line,
        },
        owners,
        r.method.name,
        "jaxrs",
        () => `JAX-RS method annotated for ${r.httpMethod} ${url}, served by a <jaxrs:server> of Spring XML`,
      );
      this.endpoints.push({ path: url, methods: [r.httpMethod], target: { own: true, key, type: "entry_point" } });
    }
    return true;
  }

  /** The <jaxws:endpoint> and <jaxrs:server> of the Spring files: the endpoints a CXF servlet serves besides the annotated ones. */
  private async springXml(): Promise<void> {
    const { parsed, rootsOf } = this.springFiles();
    const beans: SpringContext["beans"] = new Map();
    for (const [path, x] of parsed)
      for (const b of x.beans)
        for (const id of b.ids)
          beans.set(id, [...(beans.get(id) ?? []), { path, className: b.className, parent: b.parent }]);
    const ctx = { beans, rootsOf };
    for (const [path, x] of [...parsed].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      const roots = [...(rootsOf.get(path) ?? [])].sort();
      for (const e of x.endpoints) {
        if (!this.cxf) {
          this.note("soap_xml_endpoint_needs_1_1_0");
          continue;
        }
        const impl = this.xmlBean(e.implementor, path, "soap_xml", ctx);
        if (impl !== null && (await this.xmlSoap(path, e, roots, impl))) this.stats.xml_endpoints++;
      }
      for (const s of x.servers) {
        if (!this.cxf) {
          this.note("jaxrs_xml_server_needs_1_1_0");
          continue;
        }
        const address = Scanner.addressPath(s.address, true);
        if (address === null) {
          this.note("jaxrs_xml_address_not_path");
          continue;
        }
        if (s.beans.length === 0) {
          this.note("jaxrs_xml_server_without_beans");
          continue;
        }
        let read = false;
        for (const b of s.beans) {
          const bean = this.xmlBean(b, path, "jaxrs_xml", ctx);
          if (bean !== null && (await this.xmlRest(path, s.line, address, roots, bean))) read = true;
        }
        if (read) this.stats.xml_endpoints++;
      }
    }
  }

  /** The classes of the repository by the squashed simple name of each interface they implement. */
  private implementorsOf(): Map<string, string[]> {
    if (this.implementorsByName === null) {
      this.implementorsByName = new Map();
      for (const [fqn, j] of [...this.java].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
        if (j.type.kind !== "class") continue;
        for (const written of j.type.implementsNames) {
          const name = squash(written.slice(written.lastIndexOf(".") + 1));
          this.implementorsByName.set(name, [...(this.implementorsByName.get(name) ?? []), fqn]);
        }
      }
    }
    return this.implementorsByName;
  }

  /**
   * The method that implements an operation of a contract: a class of the repository that implements an interface named
   * after a tag of the operation (`orders` gives OrdersApi) and has a method named after the operationId; failing such
   * an interface, the one class that implements an `...Api` interface and has that method. The interface itself is
   * generated at build and is not in the repository. Several classes are counted, not chosen.
   */
  private openApiHandler(r: OpenApiRoute): { fqn: string; method: string } | null {
    const method = r.operationId === null ? "" : methodNameOf(r.operationId);
    if (method === "") return null;
    const byName = this.implementorsOf();
    let classes = [...new Set(interfaceNamesOf(r.tags).flatMap((n) => byName.get(n) ?? []))];
    if (classes.length === 0)
      classes = [...new Set([...byName].filter(([n]) => n.endsWith("api")).flatMap(([, v]) => v))];
    classes = classes.filter((fqn) =>
      this.java
        .get(fqn)
        ?.type.methods.some(
          (m) => m.name === method && m.modifiers.includes("public") && !m.modifiers.includes("static"),
        ),
    );
    if (classes.length > 1) this.note("openapi_implementation_ambiguous");
    return classes.length === 1 ? { fqn: classes[0] as string, method } : null;
  }

  /** The OpenAPI and Swagger contracts: each path and method is a jaxrs_route entry point of the webapp's CXF servlet. */
  private async openApi(): Promise<void> {
    const globs = (this.input.openapiContracts ?? DEFAULT_OPENAPI_CONTRACTS.split(",")).map(globToRegExp);
    for (const path of this.files) {
      if (!globs.some((g) => g.test(path))) continue;
      const abs = join(this.input.codebase, path);
      const routes = statSync(abs).size > XML_LIMIT ? null : readOpenApi(readFileSync(abs, "utf8"), path);
      if (routes === null) {
        this.note("openapi_contract_not_read");
        continue;
      }
      this.stats.openapi_contracts++;
      if (!this.cxf) {
        this.note("jaxrs_route_needs_1_1_0", routes.length);
        continue;
      }
      if (routes.length === 0) continue;
      const root = this.rootOf(path);
      const mount = this.mountFor(root === null ? [] : [root], "openapi");
      for (const r of routes) {
        const url = pathTemplate(joinPath(mount, r.path));
        const key = `entry_point:${r.httpMethod}:${url}`;
        if (this.entries.has(key)) {
          this.note("openapi_route_duplicate");
          continue;
        }
        const entry: EntryNode = {
          key,
          label: `${r.httpMethod === "ANY" ? "" : `${r.httpMethod} `}${url}`,
          kind: "jaxrs_route",
          url,
          httpMethod: r.httpMethod,
          declaredIn: path,
          line: r.line,
        };
        this.stats.openapi_routes++;
        const handler = this.openApiHandler(r);
        if (handler)
          await this.cxfEntry(
            { ...entry, handler: `${handler.fqn}::${handler.method}` },
            [handler.fqn],
            handler.method,
            "jaxrs",
            () => `the method that implements the OpenAPI operation ${r.operationId} of ${path}`,
          );
        else {
          this.addEntry(entry);
          this.note("openapi_without_implementation");
        }
        this.endpoints.push({ path: url, methods: [r.httpMethod], target: { own: true, key, type: "entry_point" } });
      }
    }
  }

  async cxfEndpoints(): Promise<void> {
    // The endpoints of Spring XML come first: they say the address of a service that the annotation readers would
    // mount under its name, and those readers skip the types an XML endpoint covers.
    await this.springXml();
    await this.jaxrs();
    await this.soap();
    await this.openApi();
  }

  // -------------------------------------------------------------------------------------------------------------
  // What the templates request, include and call

  private requestGap(r: RequestRef, reason: GapReason, hint: string): End {
    return {
      graph: "gap",
      expected: "url",
      name: oneLine(writtenOf(r.url)),
      reason,
      hint,
      searched: ["the servlets of web.xml", "the Spring routes", "the templates of the webapp roots"],
    };
  }

  private requestEnd(
    r: RequestRef,
    path: string,
    root: string | null,
  ): { end: End; guess: boolean; why?: string } | null {
    if (r.forward) {
      const literal = r.url.every((p) => "lit" in p) ? writtenOf(r.url) : null;
      const template = literal === null ? null : this.templatePath(literal, path, root, false);
      if (template) return { end: this.templateEnd(template), guess: false };
    }
    const url = parseUrl(r.url);
    if (url.kind === "ignored") return null;
    if (url.kind === "external")
      return { end: this.requestGap(r, "external_dependency", "a URL of another host"), guess: false };
    if (url.dynamic)
      return { end: this.requestGap(r, "unresolved_target", "the path is built at run time"), guess: false };
    const rel = root === null ? null : root === "" ? path : path.slice(root.length + 1);
    // A relative URL is relative to the URL of the page; a template under WEB-INF is reached through an entry point
    // at the root, so its base is "/".
    const base = rel !== null && !rel.startsWith("WEB-INF/") ? rel.split("/").slice(0, -1) : [];
    const segments = absoluteSegments(url, base);
    const params = { ...url.params, ...(r.hidden ?? {}) };
    const res = resolveRequest(this.table, segments, params, r.httpMethod ?? "GET");
    if (res.kind === "entry")
      return { end: this.entrySource(res.key), guess: res.guess, ...(res.why ? { why: res.why } : {}) };
    if (res.kind === "route") {
      const end: End = res.target.own
        ? this.entrySource(res.target.key)
        : { graph: "technical", key: res.target.key, type: res.target.type };
      return { end, guess: res.guess, ...(res.why ? { why: res.why } : {}) };
    }
    if (res.kind === "template") return { end: { graph: "own", key: res.key, type: "template" }, guess: false };
    return { end: this.requestGap(r, "unresolved_target", res.why), guess: false };
  }

  private static readonly REQUEST_TYPE: Record<RequestRef["kind"], LinkType> = {
    navigate: "navigates",
    submit: "submits_to",
    ajax: "calls_ajax",
  };

  async readTemplates(): Promise<void> {
    for (const path of this.files) {
      const engine = engineOf(path);
      if (engine === null) continue;
      const bytes = readFileSync(join(this.input.codebase, path));
      const { text, encoding } = decode(bytes);
      const read = readTemplate(text, engine, this.input.renderTags);
      const root = this.rootOf(path);
      this.noteScripts(path, root, read);
      const source = this.templateEnd(path);
      const technicalSource = source.graph === "technical";
      if (!technicalSource) {
        const crlf = (text.match(/\r\n/g) ?? []).length;
        const lf = (text.match(/\n/g) ?? []).length;
        this.templates.set(path, {
          path,
          engine,
          role: "page",
          title: read.title,
          encoding,
          lineEndings: crlf === 0 ? "lf" : crlf === lf ? "crlf" : "mixed",
          contentHash: sha256(bytes),
          lines: text.split("\n").length,
          forms: read.forms,
          scriptlets: read.scriptlets,
          problems: read.problems,
        });
      }
      for (const r of read.requests) {
        if (r.kind === "ajax") this.stats.ajaxCalls++;
        const e = this.requestEnd(r, path, root);
        if (e === null) {
          this.stats.requests.ignored++;
          bump(this.stats.ignored, `url_${r.mechanism}`);
          continue;
        }
        if (e.end.graph === "gap") this.stats.requests.gaps++;
        else this.stats.requests.resolved++;
        if (e.guess) this.stats.requests.guessed++;
        this.findings.push({
          type: Scanner.REQUEST_TYPE[r.kind],
          source,
          target: e.end,
          path,
          line: r.line,
          guess: e.guess,
          ...(e.why ? { why: e.why } : {}),
          mechanism: r.mechanism,
          written: oneLine(writtenOf(r.url)),
          ...(r.httpMethod ? { httpMethod: r.httpMethod } : {}),
          ...(r.form !== undefined ? { form: r.form } : {}),
          ...(r.fields ? { fields: r.fields } : {}),
        });
      }
      if (technicalSource) continue;
      for (const inc of read.includes) {
        const name = `${inc.written}${inc.suffix ?? ""}`;
        const target = this.templatePath(name, path, root, inc.templateName);
        this.include(path, source, target, name, inc.mechanism, inc.line, root, inc.templateName);
      }
      for (const c of read.components) {
        const vue = this.vueByTag.get(c.tag);
        if (!vue) {
          bump(this.stats.ignored, "custom_element_without_vue_component");
          continue;
        }
        this.include(path, source, vue, c.tag, "vue_component", c.line, root);
      }
      for (const v of read.vueImports) {
        const target = posix.normalize(posix.join(posix.dirname(path), v.written));
        this.include(path, source, this.fileSet.has(target) ? target : null, v.written, "vue_component", v.line, root);
      }
      await this.code(path, source, read.code, read.imports);
    }
  }

  private include(
    path: string,
    source: End,
    target: string | null,
    written: string,
    mechanism: string,
    line: number,
    root: string | null,
    templateName = false,
  ): void {
    if (target !== null) {
      this.stats.includes.resolved++;
      if (!this.vueTechnical.has(target)) this.includedTemplates.add(target);
      this.findings.push({
        type: "includes",
        source,
        target: this.templateEnd(target),
        path,
        line,
        guess: false,
        mechanism,
        written,
      });
      return;
    }
    this.stats.includes.gaps++;
    const externalRoots = this.input.externalTemplateRoots ?? [];
    // A template name no repository root holds may live in a root outside the repository: not an error.
    const external = templateName && externalRoots.length > 0;
    if (external) this.stats.includes.external++;
    this.findings.push({
      type: "includes",
      source,
      target: {
        graph: "gap",
        expected: mechanism === "vue_component" ? "component" : "template",
        name: written,
        reason: external ? "external_dependency" : "unresolved_target",
        hint: external
          ? `no file of the repository has this name; it may be in a root outside the repository (${externalRoots.join(", ")}), which is not read`
          : "no file of the repository has this path (relative to the template, the webapp root or a template root)",
        searched: root === null ? [] : [root, ...this.input.templateRoots.map((t) => `${root}/${t}`)],
      },
      path,
      line,
      guess: false,
      mechanism,
      written,
    });
  }

  private async code(path: string, source: End, uses: readonly CodeRef[], imports: readonly string[]): Promise<void> {
    for (const u of uses) {
      const e = await this.classEnd(u.written, u.member, imports);
      if (e === null) {
        this.stats.code.platform++;
        continue;
      }
      if (e.end.graph === "gap") this.stats.code.gaps++;
      else this.stats.code.resolved++;
      if (e.guess) this.stats.code.guessed++;
      this.findings.push({
        type: "calls_code",
        source,
        target: e.end,
        path,
        line: u.line,
        guess: e.guess,
        ...(e.why ? { why: e.why } : {}),
        mechanism: u.mechanism,
        written: u.written,
        member: u.member,
      });
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // String constants of the Java classes

  private constantsIndex(): ConstantsIndex {
    this.constants ??= new ConstantsIndex(
      [...this.java.entries()].map(([fqn, j]) => ({ fqn, file: j.file, type: j.type })),
    );
    return this.constants;
  }

  /** The views of a controller method that are constants of another class or branches of a conditional. */
  private constantViews(owner: ClassRef, handler: JavaMethod): Forward[] {
    const annotated = owner.type.annotations.some((a) => a.name.endsWith("RestController"));
    if (annotated || handler.annotations.some((a) => a.name.endsWith("ResponseBody"))) return [];
    const found = constantViews(this.constantsIndex(), owner, handler);
    this.note("view_expression_not_read", found.unresolved);
    return found.views;
  }

  // -------------------------------------------------------------------------------------------------------------
  // JavaScript files: the URLs they write belong to the pages that include them

  /** The scripts a template includes by <script src>, when the file is in the repository. */
  private noteScripts(path: string, root: string | null, read: TemplateRead): void {
    for (const s of read.scripts) {
      const candidates = s.written.startsWith("/")
        ? root === null
          ? []
          : [this.underRoot(root, s.written)]
        : [
            posix.normalize(posix.join(posix.dirname(path), s.written)),
            ...(root === null ? [] : [this.underRoot(root, s.written)]),
          ];
      const js = candidates.find((c) => this.fileSet.has(c) && extname(c).toLowerCase() === ".js");
      if (js === undefined) continue;
      const users = this.scriptUsers.get(js) ?? [];
      if (!users.some((u) => u.page === path)) users.push({ page: path, line: s.line });
      this.scriptUsers.set(js, users);
    }
  }

  /** What a URL written in a script reaches from a page; a prefix of a path built at run time reaches its servlet. */
  private scriptRequestEnd(
    r: RequestRef,
    page: string,
    root: string | null,
  ): { end: End; guess: boolean; why?: string } | null {
    const e = this.requestEnd(r, page, root);
    if (e === null || !r.url.some((p) => "expr" in p)) return e;
    // Only the beginning of the URL is written: what it reaches is a guess, even when the beginning is enough.
    if (e.end.graph !== "gap")
      return { ...e, guess: true, why: e.why ?? "the URL is built at run time: only its beginning is written" };
    const res = resolvePrefix(this.table, r.url);
    if (res.kind !== "entry") return e;
    return { end: this.entrySource(res.key), guess: true, ...(res.why ? { why: res.why } : {}) };
  }

  /**
   * The .js files of the webapp roots outside the library directories: each URL they write becomes a request of every
   * page that includes the script. A URL that reaches nothing is counted, not declared as a gap: a script holds many
   * strings that look like a path and are not one, and the same script serves many pages.
   */
  async javascript(): Promise<void> {
    const libraries = this.input.jsLibraryDirs ?? DEFAULT_JS_LIBRARY_DIRS.split(",");
    for (const path of this.files) {
      if (extname(path).toLowerCase() !== ".js") continue;
      const root = this.rootOf(path);
      if (root === null) continue;
      if (inLibraryDir(root === "" ? path : path.slice(root.length + 1), path, libraries)) {
        this.note("js_library_files");
        continue;
      }
      const read = readJavaScript(decode(readFileSync(join(this.input.codebase, path))).text);
      this.note("js_files_read");
      const users = this.scriptUsers.get(path) ?? [];
      if (users.length === 0) {
        this.note("js_files_without_page");
        this.note("js_urls_without_page", read.requests.length);
        continue;
      }
      const reached = new Set<number>();
      for (const user of users) {
        const pageRoot = this.rootOf(user.page);
        const source = this.templateEnd(user.page);
        read.requests.forEach((r, k) => {
          const e = this.scriptRequestEnd(r, user.page, pageRoot);
          if (e === null || e.end.graph === "gap") return;
          reached.add(k);
          this.stats.requests.resolved++;
          if (e.guess) this.stats.requests.guessed++;
          this.findings.push({
            type: Scanner.REQUEST_TYPE[r.kind],
            source,
            target: e.end,
            path,
            line: r.line,
            guess: e.guess,
            ...(e.why ? { why: e.why } : {}),
            mechanism: r.mechanism,
            written: oneLine(writtenOf(r.url)),
            ...(r.httpMethod ? { httpMethod: r.httpMethod } : {}),
          });
        });
      }
      read.requests.forEach((r, k) => {
        if (!reached.has(k)) this.note(r.literal ? "js_literal_unresolved" : "js_url_unresolved");
      });
    }
  }

  /** A template another one includes, a .jspf or a tag file, a Vue component: role fragment. */
  roles(): void {
    for (const t of this.templates.values()) {
      const ext = extname(t.path).toLowerCase();
      if (this.includedTemplates.has(t.path) || [".jspf", ".tag", ".tagx"].includes(ext) || t.engine === "vue")
        t.role = "fragment";
    }
  }
}

export async function scanCodebase(input: ScanInput): Promise<ScanResult> {
  const log = input.log ?? (() => {});
  statSync(input.codebase);
  const files = walk(input.codebase, input.exclude);
  const s = new Scanner(input, files);
  s.stats.files.walked = files.length;
  log(`webapp roots: ${s.roots.length > 0 ? s.roots.map((r) => r || ".").join(", ") : "none"}`);
  s.indexJava();
  await s.classifyTemplates();
  await s.servlets();
  await s.routes();
  await s.cxfEndpoints();
  await s.readTemplates();
  await s.javascript();
  s.roles();
  const hashes = files
    .filter((f) => engineOf(f) !== null || f.endsWith(".java") || f.endsWith(".js") || f.endsWith("/web.xml"))
    .map((f) => `${f}:${sha256(readFileSync(join(input.codebase, f)))}`);
  return {
    templates: [...s.templates.values()],
    entries: [...s.entries.values()],
    findings: s.findings,
    stats: s.stats,
    snapshot: sha256(hashes.join("\n")),
    webappRoots: s.roots,
    technicalRoutes: s.technicalRoutes,
  };
}
