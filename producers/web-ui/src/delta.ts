// The delta of web_ui@1.1.0 (catalog/web_ui/1.1.0.yaml): templates and entry points, findings merged into one link
// per (type, source, target) under the default link key, and the unresolved_reference gaps with the name kept.
// Evidence: the reader's shared tool evidence for an exact reading, its inference evidence when every occurrence of
// a link needed a guess. A graph written in 1.0.0 keeps its version (HeaderInput.ontology): 1.0.0 has no entry point
// kind for the CXF endpoints, which the scan then counts instead of writing.
import {
  type ApplicationPaths,
  type AttrValue,
  applicationOf,
  type DeltaItem,
  type EvidenceInput,
  type GapReason,
  type Ref,
  type SubmissionHeader,
  type UpsertLinkItem,
  type UpsertNodeItem,
} from "@kanopai/server/contract";
import type { End, EntryNode, Finding, LinkType, ScanResult, ScanStats, TemplateNode } from "./scan.ts";

/** The ontology of a new web_ui graph: the latest catalog version the reader writes; an existing graph keeps its own (cli.ts). */
export const ONTOLOGY_REF = "web_ui@1.4.0";

/** Whether the ontology has the entry point kinds jaxrs_route and soap_operation: web_ui from 1.1.0. */
export function writesCxf(ontology: string): boolean {
  const m = /^web_ui@(\d+)\.(\d+)\./.exec(ontology);
  return m !== null && (Number(m[1]) > 1 || (Number(m[1]) === 1 && Number(m[2]) >= 1));
}
/** The ontology of a new web_ui graph when the reader is asked for the calls to the other parts (REMOTE_GRAPHS). */
export const REMOTE_ONTOLOGY_REF = "web_ui@1.4.0";

/** Whether the ontology has the link type calls_remote: web_ui from 1.3.0. */
export function writesRemote(ontology: string): boolean {
  const m = /^web_ui@(\d+)\.(\d+)\./.exec(ontology);
  return m !== null && (Number(m[1]) > 1 || (Number(m[1]) === 1 && Number(m[2]) >= 3));
}

/** The ontology of a new web_ui graph that holds Windows screens (MFC_SCREENS). */
export const MFC_ONTOLOGY_REF = "web_ui@1.5.0";

/** Whether the ontology has the Windows screens (engine mfc, windows_command): web_ui from 1.5.0. */
export function writesMfc(ontology: string): boolean {
  const m = /^web_ui@(\d+)\.(\d+)\./.exec(ontology);
  return m !== null && (Number(m[1]) > 1 || (Number(m[1]) === 1 && Number(m[2]) >= 5));
}

/** Whether the ontology has the gateway routes (gateway_route, routes_to) and `application`: web_ui from 1.4.0. */
export function writesGateway(ontology: string): boolean {
  const m = /^web_ui@(\d+)\.(\d+)\./.exec(ontology);
  return m !== null && (Number(m[1]) > 1 || (Number(m[1]) === 1 && Number(m[2]) >= 4));
}
export const TOOL_NAME = "kanopai-web-ui";
export const TOOL_VERSION = "0.1.0";
const MAX_LIST = 8;

export interface HeaderInput {
  app: string;
  repo: string;
  technicalGraph: string;
  /** web_ui@<version>: the existing graph's version, or ONTOLOGY_REF for a new graph. */
  ontology: string;
  runId: string;
  rev: string;
  stats: ScanStats;
  webappRoots: string[];
  onBehalfOf: string | null;
}

export function runIdOf(snapshot: string, at: Date): string {
  return `${snapshot.slice(0, 16)}-${at.toISOString().replace(/[-:]|\.\d+/g, "")}`;
}

const sum = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);

/** What the scan counts as ignored when it met a CXF endpoint it did not read (web_ui 1.1.0). */
const CXF_NOT_READ = [
  "jaxrs_path_not_literal",
  "jaxrs_subresource_locator",
  "jaxrs_application_path_ambiguous",
  "soap_endpoint_interface_outside_repository",
  "soap_xml_address_not_path",
  "soap_xml_bean_not_found",
  "soap_xml_class_outside_repository",
  "soap_xml_implementor_not_webservice",
  "soap_xml_endpoint_without_operation",
  "jaxrs_xml_address_not_path",
  "jaxrs_xml_server_without_beans",
  "jaxrs_xml_bean_not_found",
  "jaxrs_xml_class_outside_repository",
  "jaxrs_xml_bean_without_path",
  "cxf_xml_bean_ambiguous",
  "openapi_contract_not_read",
];
/** What it counts when the graph is in web_ui@1.0.0 and the endpoints cannot be written. */
const CXF_NEEDS_1_1_0 = [
  "jaxrs_route_needs_1_1_0",
  "soap_operation_needs_1_1_0",
  "soap_xml_endpoint_needs_1_1_0",
  "jaxrs_xml_server_needs_1_1_0",
];

export function buildHeader(h: HeaderInput): SubmissionHeader {
  const uri = `kanopai-web-ui:${h.runId}?rev=${h.rev}`;
  const s = h.stats;
  const templates = sum(s.files.templates);
  const requests = s.requests.resolved + s.requests.gaps;
  const code = s.code.resolved + s.code.gaps;
  const cxf = writesCxf(h.ontology);
  const notRead = (keys: readonly string[]) => keys.reduce((n, k) => n + (s.ignored[k] ?? 0), 0);
  return {
    graph: `web_ui/${h.app}`,
    ontology: h.ontology,
    title:
      `Web user interface of ${h.app} read in its templates and web.xml (${templates} templates, ` +
      `${sum(s.entries)} entry points, ${requests} requests and ${code} code calls of which ` +
      `${s.requests.gaps + s.code.gaps} unresolved)`,
    scope: [`application:${h.app}`, `repository:${h.repo}`],
    perimeter: {
      covers:
        `The templates of repository:${h.repo} (JSP, JSPF, tag files, FreeMarker, Velocity, Vue single-file ` +
        `components), the servlets of its web.xml (webapp roots: ${h.webappRoots.join(", ") || "none"}) and the ` +
        `dispatch on a request parameter in their code, the Spring MVC routes of its controllers and the views they ` +
        `return${cxf ? ", the JAX-RS resources and JAX-WS services that a CXF servlet of web.xml mounts" : ""}` +
        `${cxf ? `, the CXF endpoints declared in Spring XML (${s.xml_endpoints} read) and the routes of OpenAPI contracts (${s.openapi_routes} in ${s.openapi_contracts} contracts, ${s.ignored.openapi_without_implementation ?? 0} without an implementing class)` : ""}; Java ` +
        `resolved in ${h.technicalGraph}` +
        (s.remote
          ? `; the HTTP calls of its code to the entry points of the other parts of the application (${s.remote.calls} read: ${s.remote.linked} linked, ${s.remote.unmatched + s.remote.ambiguous} declared as gaps)`
          : "") +
        (s.gateway
          ? `; the routes of a Spring Cloud Gateway declared in YAML or properties files (${s.gateway.routes} routes, ${s.gateway.paths} paths: ${s.gateway.linked} forwarded to entry points, ${s.gateway.gaps} declared as gaps)`
          : "") +
        (s.mfc
          ? `; the Windows screens of an MFC application (${s.mfc.dialogs} dialogs and ${s.mfc.menus} menus of ${s.mfc.rc_files} resource files, ${s.mfc.entry_points} message handlers of ${s.mfc.message_maps} message maps)`
          : ""),
      excludes: [
        `JavaScript files (.js): read for the URL literals and prefixes they write, attached to the pages that include them; library directories, scripts no page includes and URLs assembled at run time are counted, not linked (${s.ajaxCalls} Ajax calls seen in templates)`,
        "URLs and paths built at run time beyond a whole path segment (declared as gaps)",
        "the classes of the Java platform (java., javax., jakarta.) named in scriptlets",
        "Struts, JSF and Tiles configurations, servlet filters, security constraints",
        "redirects returned by controllers and servlets",
        ...(s.remote
          ? [
              `HTTP calls whose URL has no readable path (a parameter, a value built elsewhere): counted, not linked (${s.remote.not_read} seen, ${s.remote.without_code_node} in files the technical graph does not hold)`,
            ]
          : []),
        ...(gatewaysNotRead(s) > 0 || s.gateway
          ? [
              `gateway routes declared elsewhere than in Spring Cloud Gateway configuration: nginx, Kong, Istio, Kubernetes ingresses, Zuul, routes built in Java or kept in a database (${gatewaysNotRead(s)} files seen, counted under ignored); filters that rewrite the path are noted on the route, not applied; routes without a Path predicate are not read (${s.gateway?.without_path ?? 0})`,
            ]
          : []),
        ...(s.mfc
          ? [
              `Windows screens: controls and menus created, renamed or hidden by the code, commands compared with an if, property sheets, titles computed at run time (${s.mfc.code_titles_not_read} seen)`,
            ]
          : []),
        ...(cxf
          ? [
              `JAX-RS sub-resource locators and paths built from constants, CXF endpoints of Spring XML or of OpenAPI contracts whose address, bean or class cannot be resolved: not read (${notRead(CXF_NOT_READ)} seen)`,
            ]
          : [
              `JAX-RS resources and JAX-WS services: the graph is ${h.ontology}, which has no entry point kind for them (${notRead(CXF_NEEDS_1_1_0)} seen, ONTOLOGY=web_ui@1.1.0 migrates it by a reviewed replace)`,
            ]),
      ],
      depth:
        "templates, includes, forms, links, Ajax calls, scriptlet calls to Java classes, entry points and the views they render",
      coverage: "complete",
    },
    replace_scope: "graph",
    keep_contributions: true,
    tool: { name: TOOL_NAME, version: TOOL_VERSION, run_id: h.runId },
    evidence_catalog: {
      run: {
        family: "tool",
        target: { uri },
        note:
          `Web UI reader ${TOOL_VERSION}: a deterministic read of ${templates} templates and the web.xml and Java ` +
          `sources that serve them; ${s.requests.resolved} of ${requests} requests and ${s.code.resolved} of ${code} ` +
          "code calls resolved, the others declared as gaps.",
      },
      guess: {
        family: "inference",
        target: { uri: `${uri}#guess` },
        note:
          "A match that needed a guess: a class named without an import and resolved because one class of the " +
          "repository has that name, a view resolved through the configured view prefixes, a path built at run time " +
          `matched to a route variable${s.mfc ? ", a Windows dialog, command or method that several files declare" : ""}.`,
      },
    },
    ...(h.onBehalfOf === null ? {} : { on_behalf_of: { person: h.onBehalfOf } }),
  };
}

function gatewaysNotRead(s: ScanStats): number {
  return Object.entries(s.ignored)
    .filter(([k]) => /^gateway_.*_not_read$/.test(k))
    .reduce((n, [, v]) => n + v, 0);
}

export interface DeltaCounts {
  items: number;
  nodes: Record<string, number>;
  links: Record<string, number>;
  linkGaps: Record<string, number>;
  nodeGaps: Record<string, number>;
  byTarget: Record<string, number>;
  levels: Record<string, number>;
}

function bump(m: Record<string, number>, k: string, n = 1): void {
  m[k] = (m[k] ?? 0) + n;
}

export function gapKey(e: Extract<End, { graph: "gap" }>): string {
  return `unresolved:${e.expected}:${e.name}`;
}

function endKey(e: End): string {
  if (e.graph === "gap") return gapKey(e);
  if (e.graph === "remote") return `${e.id}|${e.key}`;
  return `${e.graph}|${e.key}`;
}

function ref(e: End, technicalGraph: string): Ref {
  if (e.graph === "technical") return { key: e.key, graph: technicalGraph };
  if (e.graph === "gap") return { key: gapKey(e) };
  if (e.graph === "remote") return { key: e.key, graph: e.id };
  return { key: e.key };
}

interface Agg {
  type: LinkType;
  source: End;
  target: End;
  occurrences: number;
  firstLine: number;
  sites: string[];
  mechanisms: Set<string>;
  written: string[];
  methods: Set<string>;
  forms: Set<string>;
  fields: Set<string>;
  members: Set<string>;
  basis: string | null;
  otherLines: string[] | null;
  bases: string[];
  route: Finding["route"] | null;
  native: { events: Set<string>; controls: Set<string>; labels: Set<string>; hidden: Set<string> } | null;
  exact: boolean;
  why: string | null;
}

/** Merges findings into links: one per (type, source, target), as the default link key does. */
export function aggregate(findings: readonly Finding[]): Agg[] {
  const byKey = new Map<string, Agg>();
  for (const f of findings) {
    const k = `${f.type}|${endKey(f.source)}|${endKey(f.target)}`;
    let a = byKey.get(k);
    if (a === undefined) {
      a = {
        type: f.type,
        source: f.source,
        target: f.target,
        occurrences: 0,
        firstLine: f.line,
        sites: [],
        mechanisms: new Set(),
        written: [],
        methods: new Set(),
        forms: new Set(),
        fields: new Set(),
        members: new Set(),
        basis: null,
        otherLines: null,
        bases: [],
        route: null,
        native: null,
        exact: false,
        why: null,
      };
      byKey.set(k, a);
    }
    a.occurrences++;
    a.firstLine = Math.min(a.firstLine, f.line);
    const site = `${f.path}:${f.line}`;
    if (a.sites.length < MAX_LIST && !a.sites.includes(site)) a.sites.push(site);
    if (f.mechanism) a.mechanisms.add(f.mechanism);
    if (f.written !== undefined && a.written.length < MAX_LIST && !a.written.includes(f.written))
      a.written.push(f.written);
    if (f.httpMethod) a.methods.add(f.httpMethod);
    if (f.form) a.forms.add(f.form);
    for (const x of f.fields ?? []) a.fields.add(x);
    if (f.member) a.members.add(f.member);
    a.basis ??= f.basis ?? null;
    a.otherLines ??= f.otherLines ?? null;
    a.route ??= f.route ?? null;
    if (f.native) {
      a.native ??= { events: new Set(), controls: new Set(), labels: new Set(), hidden: new Set() };
      if (f.native.event) a.native.events.add(f.native.event);
      if (f.native.control) a.native.controls.add(f.native.control);
      if (f.native.label) a.native.labels.add(f.native.label);
      if (f.native.control && f.native.hidden) a.native.hidden.add(f.native.control);
    }
    for (const b of f.bases ?? []) if (a.bases.length < MAX_LIST && !a.bases.includes(b)) a.bases.push(b);
    if (!f.guess) a.exact = true;
    else a.why ??= f.why ?? null;
  }
  return [...byKey.values()];
}

const sorted = (s: Set<string>) => [...s].sort();

function linkAttributes(a: Agg): Record<string, AttrValue> {
  const occurrences = { occurrences: a.occurrences, first_line: a.firstLine, sites: a.sites };
  switch (a.type) {
    case "includes":
      return { ...occurrences, mechanisms: sorted(a.mechanisms), written: a.written };
    case "navigates":
      return { ...occurrences, mechanisms: sorted(a.mechanisms), urls: a.written };
    case "submits_to":
      if (a.native)
        return {
          ...occurrences,
          http_methods: [],
          events: sorted(a.native.events),
          controls: sorted(a.native.controls),
          labels: sorted(a.native.labels),
          ...(a.native.hidden.size > 0 ? { hidden_controls: sorted(a.native.hidden) } : {}),
        };
      return {
        ...occurrences,
        http_methods: sorted(a.methods),
        forms: sorted(a.forms),
        fields: sorted(a.fields),
        urls: a.written,
      };
    case "calls_ajax":
      return {
        ...occurrences,
        mechanisms: sorted(a.mechanisms),
        ...(a.methods.size > 0 ? { http_methods: sorted(a.methods) } : {}),
        urls: a.written,
      };
    case "calls_code":
      return { ...occurrences, mechanisms: sorted(a.mechanisms), members: sorted(a.members), written: a.written };
    case "renders":
      return { ...occurrences, mechanisms: sorted(a.mechanisms), views: a.written };
    case "code_implements":
      return {
        ...(a.basis ? { basis: a.basis } : {}),
        first_line: a.firstLine,
        ...(a.otherLines ? { other_command_lines: a.otherLines } : {}),
      };
    case "calls_remote":
      return {
        ...occurrences,
        mechanisms: sorted(a.mechanisms),
        ...(a.methods.size > 0 ? { http_methods: sorted(a.methods) } : {}),
        urls: a.written,
        ...(a.bases.length > 0 ? { bases: a.bases } : {}),
      };
    case "routes_to":
      return {
        ...occurrences,
        ...(a.route
          ? {
              route_id: a.route.id,
              uri: a.route.uri,
              predicate: a.route.path,
              ...(a.route.filters.length > 0 ? { filters: a.route.filters } : {}),
            }
          : {}),
      };
    default:
      return {};
  }
}

function evidenceOf(a: Agg): EvidenceInput[] {
  return [{ ref: a.exact ? "run" : "guess" }];
}

/** `application` (or `library`) from APPLICATION_PATHS: nothing when no map is given or the file is under no part. */
function partOf(path: string, map: ApplicationPaths | undefined): Record<string, AttrValue> {
  if (map === undefined) return {};
  const a = applicationOf(path, map);
  return { ...(a.application ? { application: a.application } : {}), ...(a.library ? { library: a.library } : {}) };
}

/** The name of a Windows screen without a caption: the titles its code sets, else its identifier. */
function nativeLabel(t: TemplateNode): string | null {
  if (!t.widget) return null;
  const titles = t.native?.codeTitles ?? [];
  if (titles.length === 0) return t.widget.name;
  return `${titles.slice(0, 3).join(" / ")}${titles.length > 3 ? " / ..." : ""}`.slice(0, 300);
}

function nativeAttributes(t: TemplateNode): Record<string, AttrValue> {
  const n = t.native;
  if (!n) return {};
  return {
    line: n.line,
    ...(n.caption !== null ? { caption: n.caption.slice(0, 300) } : {}),
    ...(n.placeholder ? { caption_placeholder: true } : {}),
    ...(n.codeTitles.length > 0 ? { code_titles: n.codeTitles } : {}),
    ...(n.classes.length > 0 ? { classes: n.classes } : {}),
    ...(n.hiddenControls.length > 0 ? { hidden_controls: n.hiddenControls } : {}),
  };
}

function templateItem(t: TemplateNode, map?: ApplicationPaths): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: `template:${t.path}${t.widget ? `#${t.widget.name}` : ""}`,
    type: "template",
    label: t.title ?? nativeLabel(t) ?? t.path.slice(t.path.lastIndexOf("/") + 1),
    attributes: {
      path: t.path,
      engine: t.engine,
      role: t.role,
      ...(t.title ? { title: t.title } : {}),
      encoding: t.encoding,
      line_endings: t.lineEndings,
      content_hash: t.contentHash,
      lines: t.lines,
      ...(t.engine === "mfc" ? {} : { forms: t.forms, scriptlets: t.scriptlets }),
      ...(t.widget ? { widget_kind: t.widget.kind, widget_name: t.widget.name } : {}),
      ...nativeAttributes(t),
      ...partOf(t.path, map),
    },
    ...(t.problems.length > 0 ? { gap: { reason: "parse_failure" as GapReason, detail: t.problems.join("; ") } } : {}),
    ...(t.gap ? { gap: t.gap } : {}),
    evidence: [{ ref: "run" }],
  };
}

function entryItem(e: EntryNode, map?: ApplicationPaths): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: e.key,
    type: "entry_point",
    label: e.label,
    attributes: {
      kind: e.kind,
      url: e.url,
      http_method: e.httpMethod,
      ...(e.servletName ? { servlet_name: e.servletName } : {}),
      ...(e.servletClass ? { servlet_class: e.servletClass } : {}),
      ...(e.dispatchParameter ? { dispatch_parameter: e.dispatchParameter } : {}),
      ...(e.dispatchValue !== undefined ? { dispatch_value: e.dispatchValue } : {}),
      ...(e.handler ? { handler: e.handler } : {}),
      declared_in: e.declaredIn,
      line: e.line,
      ...(e.urlPatterns ? { url_patterns: e.urlPatterns } : {}),
      ...(e.routeId ? { route_id: e.routeId } : {}),
      ...(e.routeUri ? { route_uri: e.routeUri } : {}),
      ...(e.routeFilters && e.routeFilters.length > 0 ? { route_filters: e.routeFilters } : {}),
      ...(e.native
        ? {
            event: e.native.event,
            ...(e.native.control ? { control: e.native.control } : {}),
            ...(e.native.labels ? { control_labels: e.native.labels } : {}),
            ...(e.native.hidden ? { hidden: true } : {}),
          }
        : {}),
      ...partOf(e.declaredIn, map),
    },
    evidence: [{ ref: "run" }],
  };
}

interface Unresolved {
  end: Extract<End, { graph: "gap" }>;
  occurrences: number;
  sources: Set<string>;
}

function unresolvedItems(aggs: readonly Agg[]): UpsertNodeItem[] {
  const byKey = new Map<string, Unresolved>();
  // A gap is the target of a link, or the source of code_implements (a handler nobody found).
  for (const a of aggs) {
    for (const [end, other] of [
      [a.target, a.source],
      [a.source, a.target],
    ] as const) {
      if (end.graph !== "gap") continue;
      const k = gapKey(end);
      let u = byKey.get(k);
      if (u === undefined) {
        u = { end, occurrences: 0, sources: new Set() };
        byKey.set(k, u);
      }
      u.occurrences += a.occurrences;
      u.sources.add(endKey(other));
    }
  }
  return [...byKey.entries()]
    .sort((x, y) => (x[0] < y[0] ? -1 : 1))
    .map(([key, u]) => ({
      op: "upsert_node",
      key,
      type: "unresolved_reference",
      label: u.end.name,
      attributes: {
        name: u.end.name,
        expected_kind: u.end.expected,
        searched: u.end.searched,
        occurrences: u.occurrences,
        referencing: u.sources.size,
        hint: u.end.hint,
      },
      gap: { reason: u.end.reason, detail: u.end.hint },
      evidence: [{ ref: "run" }],
    }));
}

export interface Delta {
  items: DeltaItem[];
  counts: DeltaCounts;
}

const LINK_ORDER: LinkType[] = [
  "dispatches",
  "code_implements",
  "renders",
  "includes",
  "navigates",
  "submits_to",
  "calls_ajax",
  "calls_code",
  "calls_remote",
  "routes_to",
];

export function buildItems(
  scan: Pick<ScanResult, "templates" | "entries" | "findings">,
  technicalGraph: string,
  /** APPLICATION_PATHS, given only when the graph is written in web_ui@1.4.0 or later. */
  map?: ApplicationPaths,
): Delta {
  const counts: DeltaCounts = { items: 0, nodes: {}, links: {}, linkGaps: {}, nodeGaps: {}, byTarget: {}, levels: {} };
  const aggs = aggregate(scan.findings);
  const items: DeltaItem[] = [];
  for (const t of [...scan.templates].sort((a, b) => (a.path < b.path ? -1 : 1))) items.push(templateItem(t, map));
  for (const e of [...scan.entries].sort((a, b) => (a.key < b.key ? -1 : 1))) items.push(entryItem(e, map));
  items.push(...unresolvedItems(aggs));
  for (const n of items as UpsertNodeItem[]) {
    bump(counts.nodes, n.type);
    if (n.gap) bump(counts.nodeGaps, n.gap.reason);
  }
  const links = aggs.sort(
    (x, y) =>
      LINK_ORDER.indexOf(x.type) - LINK_ORDER.indexOf(y.type) ||
      (endKey(x.source) < endKey(y.source) ? -1 : endKey(x.source) > endKey(y.source) ? 1 : 0) ||
      (endKey(x.target) < endKey(y.target) ? -1 : 1),
  );
  for (const a of links) {
    const item: UpsertLinkItem = {
      op: "upsert_link",
      type: a.type,
      source: ref(a.source, technicalGraph),
      target: ref(a.target, technicalGraph),
      attributes: linkAttributes(a),
      evidence: evidenceOf(a),
    };
    const gap = a.target.graph === "gap" ? a.target : a.source.graph === "gap" ? a.source : null;
    if (gap) item.gap = { reason: gap.reason, detail: gap.hint };
    items.push(item);
    bump(counts.links, a.type);
    if (item.gap) bump(counts.linkGaps, `${a.type} ${item.gap.reason}`);
    const to =
      a.target.graph === "gap"
        ? "gap"
        : a.target.graph === "remote"
          ? `${a.target.id}/entry_point`
          : `${a.target.graph}/${a.target.type}`;
    bump(counts.byTarget, `${a.type} -> ${to}`);
    bump(counts.levels, a.exact ? "asserted" : "hypothesis");
  }
  counts.items = items.length;
  return { items, counts };
}
