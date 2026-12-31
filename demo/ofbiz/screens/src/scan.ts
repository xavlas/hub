// The scan: the controllers, widget files and FreeMarker templates of the web applications of one application's
// components, read into nodes (widget and FreeMarker templates, controller requests) and findings, each a link from a
// template or an entry point to a template, an entry point, a technical node or a declared gap. What names code (a
// service, a Java event, a script) is resolved in the technical graph through the TechnicalIndex; nothing is guessed
// beyond what is marked as a guess (inference evidence): a location given by a context parameter of a web.xml, a
// request name found in several web applications of the component.
import { posix } from "node:path";
import type { TechFile, TechnicalIndex, TechSymbol } from "@kanopai/producer-data-access/hub";
import { sha256 } from "@kanopai/producer-database/sql";
import { readTemplate } from "@kanopai/producer-web-ui";
import type { GapReason } from "@kanopai/server/contract";
import { Codebase, type Component, type Webapp } from "./codebase.ts";
import { type Controller, contextParams, type RequestMap, readController } from "./controller.ts";
import type { HubDirectory } from "./hub.ts";
import {
  readWidgetFile,
  referencesOf,
  type TargetRef,
  type Widget,
  type WidgetFile,
  type WidgetKind,
} from "./widgets.ts";

export type LinkType =
  | "includes"
  | "navigates"
  | "submits_to"
  | "calls_ajax"
  | "calls_code"
  | "renders"
  | "code_implements";

export type ExpectedKind = "url" | "class" | "method" | "template" | "view" | "component" | "other";

/** A template of the graph of another application of the platform (web_ui/<application>), checked against the hub. */
export interface SiblingEnd {
  graph: "sibling";
  hubGraph: string;
  key: string;
  type: "template";
  /** The location as written, for the gap it falls back to. */
  written: string;
}

export type End =
  | { graph: "own"; key: string; type: "template" | "entry_point" }
  | { graph: "technical"; key: string; type: string }
  | SiblingEnd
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
}

export interface TemplateNode {
  key: string;
  path: string;
  engine: "widget" | "freemarker";
  role: "page" | "fragment";
  title: string | null;
  label: string;
  encoding: "utf-8" | "iso-8859-1";
  lineEndings: "lf" | "crlf" | "mixed";
  contentHash: string;
  lines: number;
  forms: number | null;
  widgetKind: WidgetKind | null;
  widgetName: string | null;
}

export interface EntryNode {
  key: string;
  label: string;
  kind: "controller_request";
  url: string;
  httpMethod: "ANY";
  handler: string | null;
  declaredIn: string;
  line: number;
}

export interface ScanStats {
  components: string[];
  webapps: string[];
  files: {
    walked: number;
    widgetFiles: number;
    widgets: Record<string, number>;
    freemarker: number;
    controllers: number;
  };
  entries: number;
  events: Record<string, number>;
  codeImplements: { linked: number; notLinked: Record<string, number> };
  controllers: { included: number; includesMissing: number; includesCyclic: number };
  views: { resolved: number; gaps: number };
  responses: { resolved: number; gaps: number; ignored: Record<string, number> };
  includes: { resolved: number; gaps: number; viaParameter: number };
  /** Requests, widgets and templates of a component that no application graph covers, or requests of another application (gaps external_dependency). */
  external: number;
  /** Templates of the graph of another application (component:// of a component outside the selection): linked, or the gap they fell back to. */
  siblings: { resolved: number; graphMissing: Record<string, number>; nodeMissing: number };
  code: { resolved: number; gaps: number; services: number; scripts: number };
  targets: { resolved: number; gaps: number; guessed: number; ignored: Record<string, number> };
  ignored: Record<string, number>;
}

export interface ScanInput {
  codebase: string;
  exclude?: string[];
  /** The application anchor slug the run is for: it selects the components, unless `components` names them. */
  app: string;
  components?: string[];
  /** Only these web applications (by name) are read; empty or absent: every one of the selected components. */
  webapps?: string[];
  technical: TechnicalIndex;
  /** The hub's graphs and nodes, to check the templates of another application's graph; absent: those links fall back to gaps. */
  hub?: HubDirectory;
  log?: (m: string) => void;
}

export interface ScanResult {
  templates: TemplateNode[];
  entries: EntryNode[];
  findings: Finding[];
  stats: ScanStats;
  snapshot: string;
  components: Component[];
  webappRoots: string[];
}

const SEARCHED_SOURCES = "the files of the repository";

export class ScanError extends Error {
  override name = "ScanError";
}

interface WebappRun {
  component: Component;
  webapp: Webapp;
  controller: Controller;
  /** Request URI -> entry key. */
  requests: Map<string, string>;
  /** Repository paths of the widget files that a screen view of this controller shows. */
  viewFiles: Set<string>;
}

interface CodeEnd {
  end: End;
  /** The method or script that implements it, for the link attributes and code_implements. */
  member: string | null;
  /** A technical method: the only end that code_implements can start from. */
  method: boolean;
  basis: string;
  line: number;
}

type TargetResult = { kind: "end"; end: End; guess: boolean; why?: string } | { kind: "ignored"; why: string };

const bump = (m: Record<string, number>, k: string, n = 1) => {
  m[k] = (m[k] ?? 0) + n;
};

/** The text of the parts of a URL that readTemplate read: run-time parts written back as ${...}. */
function writtenOf(parts: readonly ({ lit: string } | { expr: string })[]): string {
  return parts.map((p) => ("lit" in p ? p.lit : `\${${p.expr}}`)).join("");
}

/** <@ofbizUrl>request</@ofbizUrl> and the like become the URL they hold, so that the FreeMarker reader sees a plain URL. */
export function flattenUrlMacros(ftl: string): string {
  return ftl
    .replace(/<@ofbizUrl((?:\s[^>]*)?)>([^<]*)<\/@ofbizUrl>/g, (_m, attrs: string, inner: string) => {
      const control = /controlPath\s*=\s*"([^"]*)"/.exec(attrs)?.[1];
      return control === undefined ? inner : `${control.replace(/\/+$/, "")}/${inner.replace(/^\/+/, "")}`;
    })
    .replace(
      /<@ofbizContentUrl((?:\s[^>]*)?)>([^<]*)<\/@ofbizContentUrl>/g,
      (_m, _attrs: string, inner: string) => inner,
    );
}

export class Scanner {
  private readonly input: ScanInput;
  private readonly log: (m: string) => void;
  readonly cb: Codebase;
  private selected: Component[] = [];
  private runs: WebappRun[] = [];
  private readonly entries = new Map<string, EntryNode>();
  private readonly entryByUrl = new Map<string, string>();
  private readonly widgetFiles = new Map<string, WidgetFile>();
  private readonly widgets = new Map<string, Widget>();
  private readonly templates = new Map<string, TemplateNode>();
  private readonly ftlQueue: string[] = [];
  private readonly ftlSeen = new Set<string>();
  /** FTL templates a view map of type ftl shows: pages. */
  private readonly pageFtl = new Set<string>();
  private readonly findings: Finding[] = [];
  private readonly codeCache = new Map<string, Promise<CodeEnd>>();
  private readonly foreignFiles = new Map<string, WidgetFile | null>();
  private readonly stats: ScanStats;

  constructor(input: ScanInput) {
    this.input = input;
    this.log = input.log ?? (() => {});
    this.cb = new Codebase(input.codebase, input.exclude);
    this.stats = {
      components: [],
      webapps: [],
      files: { walked: this.cb.files.length, widgetFiles: 0, widgets: {}, freemarker: 0, controllers: 0 },
      entries: 0,
      events: {},
      codeImplements: { linked: 0, notLinked: {} },
      controllers: { included: 0, includesMissing: 0, includesCyclic: 0 },
      views: { resolved: 0, gaps: 0 },
      responses: { resolved: 0, gaps: 0, ignored: {} },
      includes: { resolved: 0, gaps: 0, viaParameter: 0 },
      external: 0,
      siblings: { resolved: 0, graphMissing: {}, nodeMissing: 0 },
      code: { resolved: 0, gaps: 0, services: 0, scripts: 0 },
      targets: { resolved: 0, gaps: 0, guessed: 0, ignored: {} },
      ignored: {},
    };
  }

  // -----------------------------------------------------------------------------------------------------------
  // Selection

  private select(): void {
    const named = this.input.components ?? [];
    this.selected =
      named.length > 0
        ? named.map((n) => {
            const c = this.cb.byName.get(n);
            if (c === undefined) throw new ScanError(`COMPONENTS names ${n}, which no ofbiz-component.xml declares`);
            return c;
          })
        : this.cb.components.filter((c) => c.app === this.input.app);
    if (this.selected.length === 0) {
      throw new ScanError(
        `no component of the application ${this.input.app} (ofbiz-<component> for applications/, ofbiz-framework for framework/): ` +
          `${this.cb.components.map((c) => c.name).join(", ") || "no ofbiz-component.xml found"}`,
      );
    }
    this.stats.components = this.selected.map((c) => c.name);
  }

  private isSelected(path: string): boolean {
    const owner = this.cb.ownerOf(path);
    return owner === null || this.selected.includes(owner);
  }

  private ownerText(path: string): string {
    const owner = this.cb.ownerOf(path);
    if (owner === null) return "no component";
    return owner.app === null
      ? `the component ${owner.name}, which no application anchor covers (themes, plugins)`
      : `the component ${owner.name} of ${owner.app}`;
  }

  // -----------------------------------------------------------------------------------------------------------
  // Controllers and requests

  private loadControllers(): void {
    const only = new Set(this.input.webapps ?? []);
    for (const component of this.selected) {
      for (const webapp of component.webapps) {
        if (only.size > 0 && !only.has(webapp.name)) {
          bump(this.stats.ignored, "webapp_not_selected");
          continue;
        }
        const controller = readController(this.cb, webapp);
        if (controller === null) {
          bump(this.stats.ignored, "webapp_without_controller");
          continue;
        }
        this.stats.files.controllers++;
        this.stats.webapps.push(webapp.name);
        this.stats.controllers.included += controller.stats.included;
        this.stats.controllers.includesMissing += controller.stats.includesMissing;
        this.stats.controllers.includesCyclic += controller.stats.includesCyclic;
        const run: WebappRun = { component, webapp, controller, requests: new Map(), viewFiles: new Set() };
        for (const v of controller.views.values()) {
          const f = this.cb.locate(v.page);
          if (f.kind === "ok") run.viewFiles.add(f.path);
        }
        for (const r of [...controller.requests.values()].sort((a, b) => (a.uri < b.uri ? -1 : 1))) {
          // A path variable with a regex ({pkValues: .*}) keeps its name only: the key admits no space nor regex.
          const url = `${webapp.mountPoint}/control/${r.uri.replace(/\{\s*([A-Za-z_][\w.-]*)\s*:[^}]*\}/g, "{$1}").replace(/\s+/g, "")}`;
          const key = `entry_point:ANY:${url}`;
          if (this.entries.has(key)) {
            bump(this.stats.ignored, "request_url_declared_twice");
            continue;
          }
          this.entries.set(key, {
            key,
            label: `ANY ${url}`,
            kind: "controller_request",
            url,
            httpMethod: "ANY",
            handler: handlerOf(r),
            declaredIn: r.file,
            line: r.line,
          });
          this.entryByUrl.set(url, key);
          run.requests.set(r.uri, key);
        }
        this.runs.push(run);
      }
    }
    this.stats.entries = this.entries.size;
  }

  private runsOf(component: Component | null): WebappRun[] {
    return this.runs.filter((r) => r.component === component);
  }

  // -----------------------------------------------------------------------------------------------------------
  // Widgets

  private loadWidgets(): void {
    for (const c of this.selected) {
      const dir = `${c.dir}/widget/`;
      for (const path of this.cb.files) {
        if (path.startsWith(dir) && path.endsWith(".xml")) this.loadWidgetFile(path);
      }
    }
  }

  private loadWidgetFile(path: string): WidgetFile | null {
    const known = this.widgetFiles.get(path);
    if (known !== undefined) return known;
    const { text: bytes, encoding } = this.cb.read(path);
    const file = readWidgetFile(bytes);
    if (file === null) {
      bump(this.stats.ignored, "xml_file_not_a_widget_file");
      return null;
    }
    this.widgetFiles.set(path, file);
    this.stats.files.widgetFiles++;
    const crlf = (bytes.match(/\r\n/g) ?? []).length;
    const lf = (bytes.match(/\n/g) ?? []).length;
    const lineEndings = crlf === 0 ? "lf" : crlf === lf ? "crlf" : "mixed";
    const lines = bytes.split("\n");
    for (const w of file.widgets) {
      const key = `template:${path}#${w.name}`;
      if (this.widgets.has(key)) {
        bump(this.stats.ignored, "widget_declared_twice");
        continue;
      }
      this.widgets.set(key, w);
      bump(this.stats.files.widgets, w.kind);
      this.templates.set(key, {
        key,
        path,
        engine: "widget",
        role: "fragment",
        title: w.title,
        label: w.title ?? w.name,
        encoding,
        lineEndings,
        contentHash: sha256(lines.slice(w.line - 1, w.endLine).join("\n")),
        lines: w.endLine - w.line + 1,
        forms: null,
        widgetKind: w.kind,
        widgetName: w.name,
      });
    }
    return file;
  }

  // -----------------------------------------------------------------------------------------------------------
  // Gaps

  private gap(
    expected: ExpectedKind,
    name: string,
    reason: GapReason,
    hint: string,
    searched: string[] = [SEARCHED_SOURCES],
  ): End {
    return { graph: "gap", expected, name, reason, hint, searched };
  }

  /** A location of another component than the selected ones belongs to the run of that component's application. */
  private outsideGap(expected: ExpectedKind, name: string, path: string): End {
    this.stats.external++;
    return this.gap(
      expected,
      name,
      "external_dependency",
      `${name} belongs to ${this.ownerText(path)}: it is read by the run of that application, not by this one`,
    );
  }

  /**
   * The web_ui graph of the application that reads a component outside the selection, when there is one: the run of
   * that application writes the widgets and templates this run links to. A component that no application covers
   * (themes, plugins), or one of this run's own application that COMPONENTS left out, has none.
   */
  private siblingGraph(path: string): string | null {
    const owner = this.cb.ownerOf(path);
    if (owner === null || owner.app === null || owner.app === this.input.app) return null;
    return `web_ui/${owner.app}`;
  }

  private foreignWidgetFile(path: string): WidgetFile | null {
    if (!this.foreignFiles.has(path)) this.foreignFiles.set(path, readWidgetFile(this.cb.text(path)));
    return this.foreignFiles.get(path) ?? null;
  }

  // -----------------------------------------------------------------------------------------------------------
  // Widget and template locations

  /** The location a widget names, with a ${parameters.X} resolved through the web.xml context parameters. */
  private locationOf(
    location: string,
    from: string,
    label: string | null = null,
  ): { location: string; guess: boolean; why?: string } | { gap: End } {
    const asWritten = label === null ? location : `${label}@${location}`;
    const m = /^\$\{\s*(?:parameters\.)?(\w+)\s*\}$/.exec(location.trim());
    if (m === null) {
      if (/[$#]\{/.test(location)) {
        return {
          gap: this.gap(
            "template",
            asWritten,
            "unresolved_target",
            `the location is built at run time (${location}); the reader follows a context parameter of web.xml only`,
          ),
        };
      }
      return { location, guess: false };
    }
    const name = m[1] as string;
    const owner = this.cb.ownerOf(from);
    const given: { webapp: string; value: string }[] = [];
    for (const w of owner?.webapps ?? []) {
      const v = contextParams(this.cb, w).get(name);
      if (v !== undefined) given.push({ webapp: w.name, value: v });
    }
    if (given.length === 0) {
      return {
        gap: this.gap(
          "template",
          asWritten,
          "unresolved_target",
          `${name} is no context parameter of the web.xml of the web applications of ${owner?.name ?? "the component"}: its value is set at run time`,
        ),
      };
    }
    // Several web applications give a value: the one whose controller shows this file, else the first declared.
    const shown = given.filter((g) => this.runs.some((r) => r.webapp.name === g.webapp && r.viewFiles.has(from)));
    const pick = (shown[0] ?? given[0]) as { webapp: string; value: string };
    this.stats.includes.viaParameter++;
    const distinct = new Set(given.map((g) => g.value));
    return {
      location: pick.value,
      guess: true,
      why:
        `${location.trim()} is the context parameter ${name} of the web.xml of the web application ${pick.webapp}: ${pick.value}` +
        (distinct.size > 1
          ? `; the web applications of the component give ${distinct.size} values (${[...distinct].join(", ")}), ${pick.webapp} is ${shown.length > 0 ? "one whose controller shows the file" : "the first declared"}`
          : ""),
    };
  }

  /** The widget `name` of kind(s) in the widget file at `path`, as an end; or the gap that says why not. */
  private widgetEnd(path: string, written: string, name: string, kinds: readonly WidgetKind[]): End {
    if (!this.cb.fileSet.has(path)) {
      return this.gap("template", written, "unresolved_target", `${path} is not a file of the repository`);
    }
    const sibling = this.isSelected(path) ? null : this.siblingGraph(path);
    if (!this.isSelected(path) && sibling === null) return this.outsideGap("template", written, path);
    const file = sibling === null ? this.loadWidgetFile(path) : this.foreignWidgetFile(path);
    if (file === null) {
      return this.gap("template", written, "unresolved_target", `${path} is not a widget file (screens, forms, menus)`);
    }
    const w =
      kinds.map((k) => file.widgets.find((x) => x.kind === k && x.name === name)).find((x) => x !== undefined) ??
      file.widgets.find((x) => x.name === name);
    if (w === undefined) {
      return this.gap("template", written, "unresolved_target", `${path} holds no ${kinds[0]} named ${name}`);
    }
    const key = `template:${path}#${w.name}`;
    return sibling === null
      ? { graph: "own", key, type: "template" }
      : { graph: "sibling", hubGraph: sibling, key, type: "template", written };
  }

  /** A FreeMarker template of the repository, read when first reached. */
  private ftlEnd(path: string, written: string): End {
    if (!this.cb.fileSet.has(path)) {
      return this.gap("template", written, "unresolved_target", `${path} is not a file of the repository`);
    }
    if (!this.isSelected(path)) {
      const sibling = this.siblingGraph(path);
      if (sibling === null) return this.outsideGap("template", written, path);
      return { graph: "sibling", hubGraph: sibling, key: `template:${path}`, type: "template", written };
    }
    const key = `template:${path}`;
    if (!this.ftlSeen.has(path)) {
      this.ftlSeen.add(path);
      this.ftlQueue.push(path);
    }
    return { graph: "own", key, type: "template" };
  }

  /** The end a `component://` location and widget name stand for, for an include. */
  private includeEnd(
    mechanism: string,
    location: string | null,
    name: string | null,
    from: string,
  ): { end: End; guess: boolean; why?: string; written: string } {
    const kinds: Record<string, WidgetKind[]> = {
      decorator_screen: ["screen"],
      include_screen: ["screen"],
      include_form: ["form", "grid"],
      include_grid: ["grid", "form"],
      include_menu: ["menu"],
    };
    if (location === null) {
      const written = `${from}#${name}`;
      return {
        end: this.widgetEnd(from, written, name as string, kinds[mechanism] ?? ["screen"]),
        guess: false,
        written,
      };
    }
    const resolved = this.locationOf(location, from, name);
    if ("gap" in resolved) return { end: resolved.gap, guess: false, written: `${name ?? ""}@${location}` };
    const found = this.cb.locate(resolved.location);
    const written = name === null ? resolved.location : `${resolved.location}#${name}`;
    if (found.kind !== "ok") {
      const why =
        found.kind === "unknown_component"
          ? `component ${found.component} is declared by no ofbiz-component.xml of the repository`
          : `${resolved.location} is not a component:// location`;
      return { end: this.gap("template", written, "unresolved_target", why), guess: false, written };
    }
    const end =
      name === null
        ? this.ftlEnd(found.path, written)
        : this.widgetEnd(found.path, written, name, kinds[mechanism] ?? ["screen"]);
    return { end, guess: resolved.guess, ...(resolved.why ? { why: resolved.why } : {}), written };
  }

  // -----------------------------------------------------------------------------------------------------------
  // Code: services, events, scripts

  private async method(path: string, owner: string | null, name: string): Promise<TechSymbol | null> {
    const t: TechFile | null = await this.input.technical.symbols(path);
    if (t === null) return null;
    const all = t.symbols
      .filter(
        (s) =>
          (s.type === "method" || s.type === "function") &&
          s.name === name &&
          (owner === null ||
            s.qualifiedName.endsWith(`::${owner}::${name}`) ||
            s.qualifiedName.endsWith(`.${owner}.${name}`)),
      )
      .sort((a, b) => a.startLine - b.startLine);
    return all[0] ?? null;
  }

  /** A Java class and method of the repository, as the technical method that implements it. */
  private async javaMethod(fqn: string, invoke: string): Promise<{ end: End; line: number } | { gap: End }> {
    const path = this.cb.javaClasses.get(fqn);
    if (path === undefined) {
      return {
        gap: this.gap(
          "class",
          fqn,
          "unresolved_target",
          `${fqn} is not a class of the repository (no source under src/main/java)`,
          [SEARCHED_SOURCES, this.input.technical.graph],
        ),
      };
    }
    const simple = fqn.slice(fqn.lastIndexOf(".") + 1);
    let m = await this.method(path, simple, invoke);
    if (m === null && (await this.input.technical.file(path)) !== null) {
      // The symbols of a very large class can be cut short by the traversal: the node of the method, by its key.
      const pkg = fqn.slice(0, Math.max(0, fqn.lastIndexOf(".")));
      m = await this.input.technical.node(`method:${path}#${pkg}::${simple}::${invoke}`);
    }
    if (m !== null) return { end: { graph: "technical", key: m.key, type: m.type }, line: m.startLine };
    return {
      gap: this.gap(
        "method",
        `${fqn}::${invoke}`,
        "unresolved_target",
        `${path} is in the repository but ${this.input.technical.graph} has no method ${invoke} of ${simple}`,
        [SEARCHED_SOURCES, this.input.technical.graph],
      ),
    };
  }

  /** A script of the repository (Groovy): its technical file node, or the gap unsupported_format. */
  private async scriptEnd(location: string, from: string): Promise<CodeEnd> {
    const resolved = this.locationOf(location, from);
    const dynamic = "gap" in resolved;
    const where = dynamic ? location : resolved.location;
    if (dynamic) {
      return {
        end: this.gap("other", location, "unresolved_target", "the script location is built at run time"),
        member: null,
        method: false,
        basis: "script",
        line: 0,
      };
    }
    const found = this.cb.locate(where);
    const bare = where.replace(/#.*$/, "");
    if (found.kind !== "ok") {
      return {
        end: this.gap("other", where, "unresolved_target", `${bare} is not a component:// location of the repository`),
        member: null,
        method: false,
        basis: "script",
        line: 0,
      };
    }
    if (!found.path.endsWith(".groovy")) {
      const ext = found.path.slice(found.path.lastIndexOf(".") + 1);
      return {
        end: this.gap(
          "other",
          where,
          "unsupported_format",
          `${bare} is a .${ext} script: only Groovy files are linked to the technical graph`,
        ),
        member: null,
        method: false,
        basis: "script",
        line: 0,
      };
    }
    const file = await this.input.technical.file(found.path);
    if (file === null) {
      return {
        end: this.gap(
          "other",
          where,
          "unsupported_format",
          `${found.path} is a Groovy script that ${this.input.technical.graph} has no file node for`,
          [SEARCHED_SOURCES, this.input.technical.graph],
        ),
        member: null,
        method: false,
        basis: "script",
        line: 0,
      };
    }
    return {
      end: { graph: "technical", key: file.key, type: "file" },
      member: null,
      method: false,
      basis: `script ${found.path}`,
      line: 1,
    };
  }

  /** The code behind a service: the method of its Java class, the technical node of its Groovy script, or a gap. */
  private serviceEnd(name: string, from: string): Promise<CodeEnd> {
    let p = this.codeCache.get(`service:${name}`);
    if (p === undefined) {
      p = this.resolveService(name, from);
      this.codeCache.set(`service:${name}`, p);
    }
    return p;
  }

  private async resolveService(name: string, from: string): Promise<CodeEnd> {
    const def = this.cb.serviceDefs().get(name);
    const gap = (reason: GapReason, hint: string, member: string | null = null): CodeEnd => ({
      end: this.gap("method", `service:${name}`, reason, hint),
      member,
      method: false,
      basis: `service ${name}`,
      line: def?.line ?? 0,
    });
    if (/[$#]\{/.test(name)) return gap("unresolved_target", `the service name is built at run time (${name})`);
    if (def === undefined) {
      return gap("unresolved_target", `no service definition of a component declares the service ${name}`);
    }
    const basis = `service ${name} (${def.file}:${def.line}, engine ${def.engine})`;
    if (def.engine === "java") {
      const r = await this.javaMethod(def.location, def.invoke);
      if ("gap" in r) return { end: r.gap, member: def.invoke, method: false, basis, line: def.line };
      return { end: r.end, member: def.invoke, method: true, basis, line: r.line };
    }
    if (def.engine === "groovy") {
      const found = this.cb.locate(def.location);
      if (found.kind !== "ok") {
        return gap("unresolved_target", `${def.location} is not a component:// location of the repository`, def.invoke);
      }
      const m = def.invoke === "" ? null : await this.method(found.path, null, def.invoke);
      // calls_code and code_implements end on a method, a class or a file, never on a function: a script's def is its file.
      if (m !== null && m.type === "method")
        return {
          end: { graph: "technical", key: m.key, type: m.type },
          member: def.invoke,
          method: true,
          basis,
          line: m.startLine,
        };
      const s = await this.scriptEnd(def.location, from);
      return { ...s, member: def.invoke || null, basis, line: def.line };
    }
    if (def.engine === "entity-auto") {
      return gap(
        "unsupported_format",
        `the engine entity-auto has no code: the service ${def.invoke || "operation"} runs on the entity ${def.entity || "named by its attributes"} (see data_access)`,
      );
    }
    return gap(
      "unsupported_format",
      `the service ${name} runs in the engine ${def.engine || "(none)"}, which has no technical node to link to`,
    );
  }

  /** The Java method of a java event of a controller request. */
  private async eventCode(r: RequestMap): Promise<CodeEnd | null> {
    const e = r.event;
    if (e === null) return null;
    bump(this.stats.events, e.type || "unknown");
    if (e.type === "service" || e.type === "service-multi") {
      if (e.invoke === "") return null;
      return this.serviceEnd(e.invoke, r.file);
    }
    if (e.type === "java") {
      const j = await this.javaMethod(e.path, e.invoke);
      const basis = `java event ${e.path}::${e.invoke} (${r.file}:${e.line})`;
      if ("gap" in j) return { end: j.gap, member: e.invoke, method: false, basis, line: e.line };
      return { end: j.end, member: e.invoke, method: true, basis, line: j.line };
    }
    return null;
  }

  // -----------------------------------------------------------------------------------------------------------
  // Requests named by widgets and templates

  private requestNameOf(path: string): string | null {
    const first = path.split("/")[0] as string;
    return first === "" ? null : first;
  }

  /**
   * The request a target stands for. An absolute path names the web application by its mount point; a relative name
   * is a request of the web applications of the component that owns the file (the one whose controller shows this
   * widget file when several have the request).
   */
  private resolveTarget(raw: string, from: string): TargetResult {
    const t = raw.trim();
    if (t === "") return { kind: "ignored", why: "empty" };
    if (/^(#|javascript:|mailto:|tel:|data:)/i.test(t)) return { kind: "ignored", why: "not_a_request" };
    if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(t)) return { kind: "ignored", why: "external_url" };
    let path = t.replace(/[?#].*$/, "");
    // A base URL written as an expression in front of an absolute path (${baseUrl}/ordermgr/control/main).
    const lead = path.startsWith("${") ? matchingBrace(path) : -1;
    if (lead > 0 && path[lead + 1] === "/") path = path.slice(lead + 1);
    if (/[$#]\{/.test(path)) {
      return {
        kind: "end",
        end: this.gap("url", path, "unresolved_target", `the target is built at run time (${path})`),
        guess: false,
      };
    }
    if (path.startsWith("/")) {
      const i = path.indexOf("/control/");
      if (i < 0) return { kind: "ignored", why: "not_a_request" };
      const mount = path.slice(0, i);
      const uri = this.requestNameOf(path.slice(i + "/control/".length));
      if (uri === null) return { kind: "ignored", why: "not_a_request" };
      const url = `${mount}/control/${uri}`;
      const key = this.entryByUrl.get(url);
      if (key !== undefined) return { kind: "end", end: { graph: "own", key, type: "entry_point" }, guess: false };
      const owner = this.cb.components
        .flatMap((c) => c.webapps.map((w) => ({ c, w })))
        .find((x) => x.w.mountPoint === mount);
      if (owner === undefined) {
        return {
          kind: "end",
          end: this.gap(
            "url",
            url,
            "unresolved_target",
            `no web application of the repository is mounted at ${mount || "/"}`,
          ),
          guess: false,
        };
      }
      if (!this.selected.includes(owner.c)) {
        this.stats.external++;
        return {
          kind: "end",
          end: this.gap(
            "url",
            url,
            "external_dependency",
            `${url} is a request of the web application ${owner.w.name} of the component ${owner.c.name}${owner.c.app ? ` of ${owner.c.app}` : ""}: read by the run of that application, not by this one`,
          ),
          guess: false,
        };
      }
      return {
        kind: "end",
        end: this.gap(
          "url",
          url,
          "unresolved_target",
          `no request map ${uri} in the controller of the web application ${owner.w.name} (included controllers followed)`,
        ),
        guess: false,
      };
    }
    const uri = this.requestNameOf(path);
    if (uri === null) return { kind: "ignored", why: "not_a_request" };
    const owner = this.cb.ownerOf(from);
    const candidates = this.runsOf(owner).filter((r) => r.requests.has(uri));
    if (candidates.length === 1) {
      const r = candidates[0] as WebappRun;
      return {
        kind: "end",
        end: { graph: "own", key: r.requests.get(uri) as string, type: "entry_point" },
        guess: false,
      };
    }
    if (candidates.length > 1) {
      // Several web applications of the component answer the request (a satellite web application includes the
      // controller of the main one): the ones whose controller shows this file first, then the first declared.
      const shown = candidates.filter((r) => r.viewFiles.has(from));
      const pool = shown.length > 0 ? shown : candidates;
      const r = pool[0] as WebappRun;
      return {
        kind: "end",
        end: { graph: "own", key: r.requests.get(uri) as string, type: "entry_point" },
        guess: true,
        why: `${uri} is a request of the web applications ${candidates.map((c) => c.webapp.name).join(", ")} of the component; ${r.webapp.name} is ${pool.length === 1 && shown.length === 1 ? `the only one whose controller shows ${from}` : "the first declared of those that can render it"}`,
      };
    }
    return {
      kind: "end",
      end: this.gap(
        "url",
        uri,
        "unresolved_target",
        `no request map ${uri} in the controllers of the web applications of ${owner?.name ?? "the component"} (included controllers followed)`,
      ),
      guess: false,
    };
  }

  private addTarget(t: TargetResult, base: Omit<Finding, "target" | "guess">, countIn: ScanStats["targets"]): void {
    if (t.kind === "ignored") {
      bump(countIn.ignored, t.why);
      return;
    }
    if (t.end.graph === "gap") countIn.gaps++;
    else countIn.resolved++;
    if (t.guess) countIn.guessed++;
    this.findings.push({ ...base, target: t.end, guess: t.guess, ...(t.why ? { why: t.why } : {}) });
  }

  // -----------------------------------------------------------------------------------------------------------
  // The entries

  private async readEntries(): Promise<void> {
    for (const run of this.runs) {
      const c = run.controller;
      for (const r of [...c.requests.values()].sort((a, b) => (a.uri < b.uri ? -1 : 1))) {
        const key = run.requests.get(r.uri);
        if (key === undefined) continue;
        // A request an included controller of another component declares is that component's: the entry point exists,
        // so that the URLs that name it resolve, and what it shows and calls is read by the run of that component.
        if (!this.isSelected(r.file)) {
          bump(this.stats.ignored, "request_included_from_another_component");
          continue;
        }
        const source: End = { graph: "own", key, type: "entry_point" };
        const code = await this.eventCode(r);
        if (code !== null) {
          if (code.method && code.end.graph === "technical") {
            this.stats.codeImplements.linked++;
            this.findings.push({
              type: "code_implements",
              source: code.end,
              target: source,
              path: r.file,
              line: r.event?.line ?? r.line,
              guess: false,
              basis: code.basis,
            });
          } else {
            bump(this.stats.codeImplements.notLinked, code.end.graph === "gap" ? code.end.reason : "not_a_method");
          }
        }
        for (const resp of r.responses) {
          if (resp.type === "view") await this.viewResponse(run, r, source, resp.value, resp.line);
          else if (
            resp.type === "request" ||
            resp.type === "request-redirect" ||
            resp.type === "request-redirect-noparam"
          ) {
            const url = `${run.webapp.mountPoint}/control/${resp.value}`;
            const to = run.requests.get(resp.value);
            const end: End =
              to !== undefined
                ? { graph: "own", key: to, type: "entry_point" }
                : this.gap(
                    "url",
                    url,
                    "unresolved_target",
                    `the response ${resp.name} of ${r.uri} names the request ${resp.value}, which no controller of the web application ${run.webapp.name} maps`,
                  );
            if (end.graph === "gap") this.stats.responses.gaps++;
            else this.stats.responses.resolved++;
            this.findings.push({
              type: "navigates",
              source,
              target: end,
              path: r.file,
              line: resp.line,
              guess: false,
              mechanism: "response_request",
              written: resp.value,
            });
          } else bump(this.stats.responses.ignored, resp.type || "untyped");
        }
      }
    }
  }

  private async viewResponse(run: WebappRun, r: RequestMap, source: End, name: string, line: number): Promise<void> {
    const view = run.controller.views.get(name);
    const base = { type: "renders" as const, source, path: r.file, line, mechanism: "view_response", written: name };
    if (view === undefined) {
      this.stats.views.gaps++;
      this.findings.push({
        ...base,
        target: this.gap(
          "view",
          name,
          "unresolved_target",
          `no view map ${name} in the controller of the web application ${run.webapp.name}`,
        ),
        guess: false,
      });
      return;
    }
    if (view.type !== "screen" && view.type !== "ftl") {
      bump(this.stats.ignored, `view_type_${view.type || "untyped"}`);
      return;
    }
    const found = this.cb.locate(view.page);
    let end: End;
    if (found.kind !== "ok") {
      end = this.gap(
        "view",
        view.page,
        "unresolved_target",
        found.kind === "unknown_component"
          ? `component ${found.component} is declared by no ofbiz-component.xml`
          : `${view.page} is not a component:// location`,
      );
    } else if (view.type === "ftl") {
      end = this.ftlEnd(found.path, view.page);
    } else {
      const hash = view.page.indexOf("#");
      end =
        hash < 0
          ? this.gap("view", view.page, "unresolved_target", `the view map ${name} names no screen (no #name)`)
          : this.widgetEnd(found.path, view.page, view.page.slice(hash + 1), ["screen"]);
    }
    if (end.graph === "gap") this.stats.views.gaps++;
    else {
      this.stats.views.resolved++;
      if (end.graph === "own") {
        const t = this.templates.get(end.key);
        if (t) t.role = "page";
        else if (end.type === "template") this.pageFtl.add(end.key);
      }
    }
    this.findings.push({ ...base, target: end, guess: false });
  }

  // -----------------------------------------------------------------------------------------------------------
  // The widgets

  private async readWidgets(): Promise<void> {
    // A widget file that a location reached outside the widget directories is loaded on the way: read until none is new.
    const done = new Set<string>();
    for (;;) {
      const todo = [...this.widgets].filter(([key]) => !done.has(key)).sort((a, b) => (a[0] < b[0] ? -1 : 1));
      if (todo.length === 0) return;
      for (const [key, w] of todo) {
        done.add(key);
        await this.readWidget(key, w);
      }
    }
  }

  private async readWidget(key: string, w: Widget): Promise<void> {
    const t = this.templates.get(key) as TemplateNode;
    const source: End = { graph: "own", key, type: "template" };
    const refs = referencesOf(w);
    for (const [k, n] of Object.entries(refs.unread)) bump(this.stats.ignored, k.replace(/-/g, "_"), n);
    for (const inc of refs.includes) {
      const r = this.includeEnd(inc.mechanism, inc.location, inc.name, t.path);
      if (r.end.graph === "gap") this.stats.includes.gaps++;
      else this.stats.includes.resolved++;
      this.findings.push({
        type: "includes",
        source,
        target: r.end,
        path: t.path,
        line: inc.line,
        guess: r.guess,
        ...(r.why ? { why: r.why } : {}),
        mechanism: inc.mechanism,
        written: r.written,
      });
    }
    for (const call of refs.calls) {
      let code: CodeEnd;
      if (call.kind === "service") {
        this.stats.code.services++;
        code = await this.serviceEnd(call.name, t.path);
      } else {
        this.stats.code.scripts++;
        code = await this.scriptEnd(call.name, t.path);
      }
      if (code.end.graph === "gap") this.stats.code.gaps++;
      else this.stats.code.resolved++;
      this.findings.push({
        type: "calls_code",
        source,
        target: code.end,
        path: t.path,
        line: call.line,
        guess: false,
        mechanism: call.kind,
        written: call.name,
        ...(call.kind === "service" ? { member: code.member } : {}),
      });
    }
    for (const target of refs.targets) {
      const ignoredType = ignoredTargetType(target);
      if (ignoredType !== null) {
        bump(this.stats.targets.ignored, ignoredType);
        continue;
      }
      const res = this.resolveTarget(target.target, t.path);
      if (target.mechanism === "form" || target.mechanism === "alt_target") {
        this.addTarget(
          res,
          {
            type: "submits_to",
            source,
            path: t.path,
            line: target.line,
            mechanism: target.mechanism,
            written: target.target,
            httpMethod: "POST",
            form: w.name,
            fields: refs.fields,
          },
          this.stats.targets,
        );
      } else {
        this.addTarget(
          res,
          {
            type: "navigates",
            source,
            path: t.path,
            line: target.line,
            mechanism: target.mechanism,
            written: target.target,
          },
          this.stats.targets,
        );
      }
    }
  }

  // -----------------------------------------------------------------------------------------------------------
  // FreeMarker templates

  private async readFreemarker(): Promise<void> {
    // The queue grows while it is read: an FTL includes other FTL.
    for (let i = 0; i < this.ftlQueue.length; i++) {
      const path = this.ftlQueue[i] as string;
      const { text: raw, encoding } = this.cb.read(path);
      const read = readTemplate(flattenUrlMacros(raw), "freemarker");
      const crlf = (raw.match(/\r\n/g) ?? []).length;
      const lf = (raw.match(/\n/g) ?? []).length;
      const key = `template:${path}`;
      this.stats.files.freemarker++;
      this.templates.set(key, {
        key,
        path,
        engine: "freemarker",
        role: this.pageFtl.has(key) ? "page" : "fragment",
        title: read.title,
        label: read.title ?? posix.basename(path),
        encoding,
        lineEndings: crlf === 0 ? "lf" : crlf === lf ? "crlf" : "mixed",
        contentHash: sha256(raw),
        lines: raw.split("\n").length,
        forms: read.forms,
        widgetKind: null,
        widgetName: null,
      });
      const source: End = { graph: "own", key, type: "template" };
      for (const inc of read.includes) {
        let end: End;
        let written = inc.written;
        if (/[$#]\{/.test(inc.written)) {
          end = this.gap(
            "template",
            inc.written,
            "unresolved_target",
            `the template name is built at run time (${inc.written})`,
          );
        } else if (inc.written.startsWith("component://")) {
          const found = this.cb.locate(inc.written);
          end =
            found.kind === "ok"
              ? this.ftlEnd(found.path, inc.written)
              : this.gap(
                  "template",
                  inc.written,
                  "unresolved_target",
                  `${inc.written} is not a component of the repository`,
                );
        } else {
          const target = posix.normalize(posix.join(posix.dirname(path), inc.written));
          written = target;
          end = this.ftlEnd(target, inc.written);
        }
        if (end.graph === "gap") this.stats.includes.gaps++;
        else this.stats.includes.resolved++;
        this.findings.push({
          type: "includes",
          source,
          target: end,
          path,
          line: inc.line,
          guess: false,
          mechanism: inc.mechanism,
          written,
        });
      }
      for (const r of read.requests) {
        const written = writtenOf(r.url);
        const res = this.resolveTarget(written, path);
        const type: LinkType = r.kind === "submit" ? "submits_to" : r.kind === "ajax" ? "calls_ajax" : "navigates";
        this.addTarget(
          res,
          {
            type,
            source,
            path,
            line: r.line,
            mechanism: r.mechanism,
            written,
            ...(r.httpMethod ? { httpMethod: r.httpMethod } : {}),
            ...(r.form !== undefined ? { form: r.form } : {}),
            ...(r.fields ? { fields: r.fields } : {}),
          },
          this.stats.targets,
        );
      }
      if (read.problems.length > 0) bump(this.stats.ignored, "freemarker_problem", read.problems.length);
    }
  }

  // -----------------------------------------------------------------------------------------------------------
  // Templates of another application's graph

  /**
   * A link to a template of another application's graph holds only if that graph exists on the hub and has the node:
   * the kernel refuses an unknown endpoint, which would fail the whole submission. Checked once per graph and per node;
   * what the hub does not hold becomes the gap unresolved_target that names the graph.
   */
  private async verifySiblings(): Promise<void> {
    const hub = this.input.hub;
    const graphs = new Map<string, boolean>();
    const nodes = new Map<string, boolean>();
    for (const f of this.findings) {
      if (f.target.graph !== "sibling") continue;
      const t = f.target;
      if (!graphs.has(t.hubGraph)) graphs.set(t.hubGraph, hub === undefined ? false : await hub.hasGraph(t.hubGraph));
      const nodeKey = `${t.hubGraph}|${t.key}`;
      let hint: string | null = null;
      if (graphs.get(t.hubGraph) !== true) {
        bump(this.stats.siblings.graphMissing, t.hubGraph);
        hint =
          hub === undefined
            ? `${t.written} is a template of ${t.hubGraph}, which this run cannot check without a hub: it is read by the run of that application`
            : `${t.written} is a template of ${t.hubGraph}, a graph the hub does not hold yet: load that application first (the framework comes first)`;
      } else {
        if (!nodes.has(nodeKey)) nodes.set(nodeKey, await (hub as HubDirectory).hasNode(t.hubGraph, t.key));
        if (nodes.get(nodeKey) !== true) {
          this.stats.siblings.nodeMissing++;
          hint = `${t.hubGraph} exists but holds no node ${t.key}: the run of that application did not read ${t.written}`;
        }
      }
      if (hint === null) {
        this.stats.siblings.resolved++;
        continue;
      }
      f.target = this.gap("template", t.written, "unresolved_target", hint, [SEARCHED_SOURCES, t.hubGraph]);
      const counter = f.type === "renders" ? this.stats.views : this.stats.includes;
      counter.resolved--;
      counter.gaps++;
    }
  }

  // -----------------------------------------------------------------------------------------------------------

  async run(): Promise<ScanResult> {
    this.select();
    this.log(`components: ${this.stats.components.join(", ")}`);
    this.loadControllers();
    this.loadWidgets();
    this.log(`${this.entries.size} requests, ${this.widgets.size} widgets, ${this.runs.length} web applications`);
    await this.readEntries();
    await this.readWidgets();
    await this.readFreemarker();
    await this.verifySiblings();
    // The FTL included by a widget after the views were read: a view of ftl type flagged it a page first.
    for (const t of this.templates.values()) if (t.engine === "freemarker" && this.pageFtl.has(t.key)) t.role = "page";
    const sources = [...this.selected.map((c) => c.file), ...this.runs.map((r) => r.controller.file)];
    const snapshot = sha256(
      [...this.templates.values()]
        .map((t) => `${t.key}:${t.contentHash}`)
        .sort()
        .concat(sources)
        .join("\n"),
    );
    return {
      templates: [...this.templates.values()],
      entries: [...this.entries.values()],
      findings: this.findings,
      stats: this.stats,
      snapshot,
      components: this.selected,
      webappRoots: this.runs.map((r) => r.webapp.dir),
    };
  }
}

/** The index of the brace that closes the ${ at the start of a text, or -1. */
function matchingBrace(text: string): number {
  let depth = 0;
  for (let i = 1; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

function handlerOf(r: RequestMap): string | null {
  const e = r.event;
  if (e === null) return null;
  switch (e.type) {
    case "service":
    case "service-multi":
    case "service-stream":
      return e.invoke === "" ? null : `${e.type}:${e.invoke}`;
    case "java":
      return e.path === "" ? null : `java:${e.path}::${e.invoke}`;
    case "groovy":
      return e.path !== "" ? `groovy:${e.path}` : e.invoke !== "" ? `groovy:${e.invoke}` : null;
    case "simple":
      return `simple:${e.path}#${e.invoke}`;
    default:
      return `${e.type || "event"}:${e.invoke || e.path}`;
  }
}

/** target-type values that do not name a request of the controller: counted, never linked. */
function ignoredTargetType(t: TargetRef): string | null {
  if (t.targetType === "plain" || t.targetType === "content" || t.targetType === "anchor")
    return `target_type_${t.targetType}`;
  return null;
}

export async function scanCodebase(input: ScanInput): Promise<ScanResult> {
  return new Scanner(input).run();
}
