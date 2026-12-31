// The delta of web_ui@1.2.0 (catalog/web_ui/1.2.0.yaml): widget and FreeMarker templates, controller requests, findings
// merged into one link per (type, source, target) under the default link key, and the unresolved_reference gaps with the
// name kept. Evidence: the reader's shared tool evidence for an exact reading, its inference evidence when every
// occurrence of a link needed a guess. The merge and the evidence follow producers/web-ui/src/delta.ts (a delta writer
// is copied, as the clients are): this reader has other node attributes and no CXF.
import type {
  AttrValue,
  DeltaItem,
  EvidenceInput,
  GapReason,
  Ref,
  SubmissionHeader,
  UpsertLinkItem,
  UpsertNodeItem,
} from "@kanopai/server/contract";
import type { End, EntryNode, Finding, LinkType, ScanResult, ScanStats, TemplateNode } from "./scan.ts";

export const ONTOLOGY_REF = "web_ui@1.2.0";
export const TOOL_NAME = "kanopai-ofbiz-screens";
export const TOOL_VERSION = "0.1.0";
const MAX_LIST = 8;

export interface HeaderInput {
  app: string;
  repo: string;
  technicalGraph: string;
  components: string[];
  webapps: string[];
  runId: string;
  rev: string;
  stats: ScanStats;
  onBehalfOf: string | null;
}

export function runIdOf(snapshot: string, at: Date): string {
  return `${snapshot.slice(0, 16)}-${at.toISOString().replace(/[-:]|\.\d+/g, "")}`;
}

const sum = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);

export function buildHeader(h: HeaderInput): SubmissionHeader {
  const uri = `${TOOL_NAME}:${h.runId}?rev=${h.rev}`;
  const s = h.stats;
  const widgets = sum(s.files.widgets);
  const requests = s.targets.resolved + s.targets.gaps;
  const code = s.code.resolved + s.code.gaps;
  return {
    graph: `web_ui/${h.app}`,
    ontology: ONTOLOGY_REF,
    title:
      `Screens and requests of ${h.app} read from the controllers and widgets of ${h.components.join(", ")} ` +
      `(${s.entries} requests, ${widgets} widgets, ${s.files.freemarker} FreeMarker templates, ${requests} request targets ` +
      `and ${code} code calls of which ${s.targets.gaps + s.code.gaps} unresolved)`,
    scope: [`application:${h.app}`, `repository:${h.repo}`],
    perimeter: {
      covers:
        `The controller request maps of the web applications of the components ${h.components.join(", ")} of ` +
        `repository:${h.repo} (web applications: ${h.webapps.join(", ") || "none"}), with the controllers they include; ` +
        "the screens, forms, grids and menus of the widget files of those components, the FreeMarker templates they show " +
        "and what these name: includes, decorators, forms, links, lookups, the services and scripts of their actions " +
        `(${s.code.services} service actions, ${s.code.scripts} scripts); services resolved through the service ` +
        `definitions of every component and ${h.technicalGraph}`,
      excludes: [
        "conditions of screens, sections, menus and menu items, and the field definitions of forms (display, drop-down, lookups' fields)",
        "entity actions of widgets (entity-one, entity-condition, entity-and: the entity accesses are in data_access)",
        "views of the types screenfop, screencsv, screenxml, screenxls and screentext (documents, not pages), include-portal-page, include-tree and html-template-decorator",
        "forms that extend another form (extends, extends-resource) and the fields they inherit",
        "targets and locations built at run time (declared as gaps), except a location named by a context parameter of web.xml (parameters.mainDecoratorLocation)",
        "services of an engine without code to link (entity-auto, group, interface, simple, soap, http, jms, rmi...: declared as gaps)",
        "the themes (themes/), the plugins, and the web applications of components other than the selected ones: their requests are gaps external_dependency; their widgets and FreeMarker templates are linked to the graph web_ui/<application> of the application that reads them when the hub holds that graph and the node, else gaps unresolved_target naming the graph",
        "the handlers, filters, security and the preprocessors of the controllers, and the Java classes that CodeGraph did not index",
      ],
      depth:
        "controller requests with their events and responses, widgets with their includes, targets and code calls, FreeMarker templates with their includes and URLs",
      coverage: "partial",
    },
    replace_scope: "graph",
    tool: { name: TOOL_NAME, version: TOOL_VERSION, run_id: h.runId },
    evidence_catalog: {
      run: {
        family: "tool",
        target: { uri },
        note:
          `OFBiz screens reader ${TOOL_VERSION}: a deterministic read of ${s.entries} controller requests, ${widgets} widgets ` +
          `and ${s.files.freemarker} FreeMarker templates; ${s.targets.resolved} of ${requests} request targets and ` +
          `${s.code.resolved} of ${code} code calls resolved, the others declared as gaps.`,
      },
      guess: {
        family: "inference",
        target: { uri: `${uri}#guess` },
        note:
          "A match that needed a guess: a widget location given by a context parameter of the web.xml of the component " +
          "(a widget file may be shown by another web application), a request found in several web applications of the " +
          "component and attributed to the one that shows the widget file.",
      },
    },
    ...(h.onBehalfOf === null ? {} : { on_behalf_of: { person: h.onBehalfOf } }),
  };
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
  if (e.graph === "sibling") return `${e.hubGraph}|${e.key}`;
  return `${e.graph}|${e.key}`;
}

function ref(e: End, technicalGraph: string): Ref {
  if (e.graph === "technical") return { key: e.key, graph: technicalGraph };
  if (e.graph === "sibling") return { key: e.key, graph: e.hubGraph };
  if (e.graph === "gap") return { key: gapKey(e) };
  return { key: e.key };
}

/** The target as the counts name it: the graph and the type it ends on. */
function targetLabel(e: End): string {
  if (e.graph === "gap") return "gap";
  if (e.graph === "sibling") return `${e.hubGraph}/${e.type}`;
  return `${e.graph}/${e.type}`;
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
      return { ...(a.basis ? { basis: a.basis } : {}), first_line: a.firstLine };
  }
}

function evidenceOf(a: Agg): EvidenceInput[] {
  return [{ ref: a.exact ? "run" : "guess" }];
}

function templateItem(t: TemplateNode): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: t.key,
    type: "template",
    label: t.label,
    attributes: {
      path: t.path,
      engine: t.engine,
      role: t.role,
      ...(t.title ? { title: t.title } : {}),
      encoding: t.encoding,
      line_endings: t.lineEndings,
      content_hash: t.contentHash,
      lines: t.lines,
      ...(t.forms !== null ? { forms: t.forms } : {}),
      ...(t.widgetKind ? { widget_kind: t.widgetKind } : {}),
      ...(t.widgetName ? { widget_name: t.widgetName } : {}),
    },
    evidence: [{ ref: "run" }],
  };
}

function entryItem(e: EntryNode): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: e.key,
    type: "entry_point",
    label: e.label,
    attributes: {
      kind: e.kind,
      url: e.url,
      http_method: e.httpMethod,
      ...(e.handler ? { handler: e.handler } : {}),
      declared_in: e.declaredIn,
      line: e.line,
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
  for (const a of aggs) {
    if (a.target.graph !== "gap") continue;
    const k = gapKey(a.target);
    let u = byKey.get(k);
    if (u === undefined) {
      u = { end: a.target, occurrences: 0, sources: new Set() };
      byKey.set(k, u);
    }
    u.occurrences += a.occurrences;
    u.sources.add(endKey(a.source));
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
      gap: { reason: u.end.reason as GapReason, detail: u.end.hint },
      evidence: [{ ref: "run" }],
    }));
}

export interface Delta {
  items: DeltaItem[];
  counts: DeltaCounts;
}

const LINK_ORDER: LinkType[] = [
  "code_implements",
  "renders",
  "includes",
  "navigates",
  "submits_to",
  "calls_ajax",
  "calls_code",
];

export function buildItems(
  scan: Pick<ScanResult, "templates" | "entries" | "findings">,
  technicalGraph: string,
): Delta {
  const counts: DeltaCounts = { items: 0, nodes: {}, links: {}, linkGaps: {}, nodeGaps: {}, byTarget: {}, levels: {} };
  const aggs = aggregate(scan.findings);
  const items: DeltaItem[] = [];
  for (const t of [...scan.templates].sort((a, b) => (a.key < b.key ? -1 : 1))) items.push(templateItem(t));
  for (const e of [...scan.entries].sort((a, b) => (a.key < b.key ? -1 : 1))) items.push(entryItem(e));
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
    if (a.target.graph === "gap") item.gap = { reason: a.target.reason, detail: a.target.hint };
    items.push(item);
    bump(counts.links, a.type);
    if (item.gap) bump(counts.linkGaps, `${a.type} ${item.gap.reason}`);
    bump(counts.byTarget, `${a.type} -> ${targetLabel(a.target)}`);
    bump(counts.levels, a.exact ? "asserted" : "hypothesis");
  }
  counts.items = items.length;
  return { items, counts };
}
