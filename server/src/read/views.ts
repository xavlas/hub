// Views built from stored properties (section 2.2): ElementView, EndpointView, GraphView, EvidenceView, history.
import type {
  AttrValue,
  Confidence,
  ElementView,
  EndpointView,
  EventKind,
  EvidenceFamily,
  EvidenceTarget,
  EvidenceView,
  GapReason,
  GraphCounts,
  GraphView,
  HistoryEntry,
  JudgedCounts,
  LinkState,
  LinkStateCause,
  Notification,
  NotificationTopic,
  Origin,
  RelationClass,
  RelType,
  RetiredCause,
  Status,
} from "../contract/index.ts";
import { REL_TYPE, RELATION_CLASSES, RESERVED_PROPERTIES, RETIRED_CAUSES } from "../contract/index.ts";
import { classOfLinkId, codeChangedOnly, explain, storedArbitration } from "../core/index.ts";
import { type Catalog, linkClass } from "../ontology/index.ts";
import type { StoredElement } from "../store/index.ts";
import { localizeExplanation } from "./explanation-messages.ts";
import { DEFAULT_LANGUAGE, type Language } from "./pending-messages.ts";
import { storedVerdict } from "./verdicts.ts";

export type Props = Record<string, unknown>;

export function str(p: Props, key: string): string | undefined {
  const v = p[key];
  return typeof v === "string" ? v : undefined;
}

function strOrNull(p: Props, key: string): string | null {
  return str(p, key) ?? null;
}

function num(p: Props, key: string): number | undefined {
  const v = p[key];
  return typeof v === "number" ? v : undefined;
}

function strList(p: Props, key: string): string[] {
  const v = p[key];
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

function parseJson(text: unknown): unknown {
  if (typeof text !== "string") return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

const RESERVED = new Set<string>(RESERVED_PROPERTIES);
const CLASS_OF_REL_TYPE = new Map<string, RelationClass>(RELATION_CLASSES.map((c) => [REL_TYPE[c], c]));

export function classOfRelType(relType: string): RelationClass | null {
  return CLASS_OF_REL_TYPE.get(relType as RelType) ?? null;
}

export function storedNode(props: Props): StoredElement {
  return { id: String(props.id), kind: "node", class: null, source_id: null, target_id: null, props };
}

export function storedLink(props: Props, relType: string, sourceId: string, targetId: string): StoredElement {
  return {
    id: String(props.id),
    kind: "link",
    class: classOfRelType(relType),
    source_id: sourceId,
    target_id: targetId,
    props,
  };
}

/** Ontology attributes: every property that is neither reserved (section 11.1) nor internal ("_"). */
export function attributesOf(p: Props): Record<string, AttrValue> {
  const out: Record<string, AttrValue> = {};
  for (const [k, v] of Object.entries(p)) {
    if (RESERVED.has(k) || k.startsWith("_") || v === null || v === undefined) continue;
    out[k] = v as AttrValue;
  }
  return out;
}

export function endpointView(e: StoredElement | Props): EndpointView {
  const p = "props" in e && typeof e.props === "object" && e.props !== null ? (e.props as Props) : (e as Props);
  const naturalKey = str(p, "natural_key") ?? "";
  return {
    id: String(p.id),
    graph_id: str(p, "graph_id") ?? "",
    type: str(p, "type") ?? "",
    natural_key: naturalKey,
    label: str(p, "label") ?? naturalKey,
    retired: p.retired === true,
  };
}

function originOf(p: Props): Origin {
  return {
    submission_id: str(p, "origin_submission") ?? "",
    principal: str(p, "origin_principal") ?? "",
    team: str(p, "origin_team") ?? "",
    person: strOrNull(p, "origin_person"),
    tool: strOrNull(p, "origin_tool"),
    tool_version: strOrNull(p, "origin_tool_version"),
    graph_version: num(p, "origin_graph_version") ?? 0,
    at: str(p, "created_at") ?? "",
    imported_from: strOrNull(p, "origin_imported_from"),
  };
}

function classFromCatalog(catalog: Catalog, p: Props): RelationClass | undefined {
  const ontology = str(p, "ontology");
  const linkType = str(p, "link_type");
  if (!ontology || !linkType) return undefined;
  const version = str(p, "ontology_version");
  try {
    if (!catalog.has(ontology, version)) return undefined;
    return linkClass(catalog.get(ontology, version), linkType);
  } catch {
    return undefined;
  }
}

/**
 * Builds the view of a stored element (explanation from core.explain, rendered in the hub's language; attributes =
 * non-reserved properties).
 */
export function toElementView(
  e: StoredElement,
  catalog: Catalog,
  endpoints?: { source?: StoredElement; target?: StoredElement },
  language: Language = DEFAULT_LANGUAGE,
): ElementView {
  const p = e.props;
  const isLink = e.kind === "link";
  const naturalKey = str(p, "natural_key") ?? "";
  const status = (str(p, "status") ?? "hypothesis") as Status;
  const confidence = (str(p, "confidence") ?? "hypothesis") as Confidence;
  const declaredGap = p.declared_gap === true;
  const gapReason = str(p, "gap_reason") as GapReason | undefined;
  const linkState = isLink ? ((str(p, "link_state") ?? "intact") as LinkState) : undefined;
  const contraryEvidence = p.contrary_evidence === true;
  const arbitration = storedArbitration(p);

  const derived = explain({
    kind: e.kind,
    support_family: (str(p, "support_family") ?? null) as EvidenceFamily | null,
    contrary_evidence: contraryEvidence,
    // `contradicted` is contrary evidence OR an active contradicts link; only the second part is left here.
    contradicted_by_link: p.contradicted === true && !contraryEvidence,
    declared_gap: declaredGap,
    gap_reason: gapReason ?? null,
    ...(linkState ? { link_state: linkState, code_changed: codeChangedOnly(p) } : {}),
    fragile: p.fragile === true,
    partial_floor: p.partial_floor === true,
    was_confirmed: p.was_confirmed === true,
    arbitration,
    realized_by: str(p, "realized_by") ?? null,
    realized_link_level: (str(p, "realized_link_level") ?? null) as Confidence | null,
    confidence,
    status,
  });
  const explanation = localizeExplanation(derived, language);

  const view: ElementView = {
    id: e.id,
    kind: e.kind,
    graph_id: str(p, "graph_id") ?? "",
    ontology: str(p, "ontology") ?? "",
    type: (isLink ? str(p, "link_type") : str(p, "type")) ?? "",
    natural_key: naturalKey,
    label: str(p, "label") ?? naturalKey,
    status,
    confidence,
    explanation,
    attributes: attributesOf(p),
    evidence_count: strList(p, "evidence_ids").length,
    origin: originOf(p),
    updated_at: str(p, "updated_at") ?? str(p, "created_at") ?? "",
    retired: p.retired === true,
  };
  if (p.retired === true && (RETIRED_CAUSES as readonly unknown[]).includes(p.retired_cause))
    view.retired_cause = p.retired_cause as RetiredCause;
  if (arbitration) view.arbitration = arbitration;
  const verdict = storedVerdict(p);
  if (verdict) view.verdict = verdict;

  if (isLink) {
    const cls = e.class ?? classFromCatalog(catalog, p) ?? classOfLinkId(e.id) ?? undefined;
    if (cls) view.class = cls;
    if (linkState) view.link_state = linkState;
    const sourceState = str(p, "source_state") as LinkState | undefined;
    const targetState = str(p, "target_state") as LinkState | undefined;
    if (sourceState) view.source_state = sourceState;
    if (targetState) view.target_state = targetState;
    const sourceDerivedTo = str(p, "source_derived_to");
    const targetDerivedTo = str(p, "target_derived_to");
    if (sourceDerivedTo || targetDerivedTo) {
      view.derived_to = {
        ...(sourceDerivedTo ? { source: sourceDerivedTo } : {}),
        ...(targetDerivedTo ? { target: targetDerivedTo } : {}),
      };
    }
    const causes: { source?: LinkStateCause; target?: LinkStateCause } = {};
    if (sourceState && sourceState !== "intact" && str(p, "source_state_cause"))
      causes.source = str(p, "source_state_cause") as LinkStateCause;
    if (targetState && targetState !== "intact" && str(p, "target_state_cause"))
      causes.target = str(p, "target_state_cause") as LinkStateCause;
    if (causes.source || causes.target) view.state_causes = causes;
    const since = str(p, "link_state_since");
    if (since && typeof p.link_state_since_version === "number")
      view.state_since = { submission_id: since, graph_version: p.link_state_since_version };
    if (endpoints?.source) view.source = endpointView(endpoints.source);
    if (endpoints?.target) view.target = endpointView(endpoints.target);
  } else {
    const anchorRef = str(p, "anchor_ref");
    if (anchorRef) view.anchor_ref = anchorRef;
  }

  if (declaredGap && gapReason) {
    const detail = str(p, "gap_detail");
    view.gap = detail ? { reason: gapReason, detail } : { reason: gapReason };
  }
  return view;
}

export const EMPTY_COUNTS: GraphCounts = {
  nodes: 0,
  links: 0,
  by_status: {},
  by_type: {},
  by_class: {},
  by_gap_reason: {},
};

/** Graph.counts_json as written by apply; null when absent or unreadable. */
export function storedCounts(p: Props): GraphCounts | null {
  const parsed = parseJson(p.counts_json);
  if (parsed === null || typeof parsed !== "object") return null;
  const c = parsed as Partial<GraphCounts>;
  return {
    nodes: typeof c.nodes === "number" ? c.nodes : 0,
    links: typeof c.links === "number" ? c.links : 0,
    by_status: c.by_status ?? {},
    by_type: c.by_type ?? {},
    by_class: c.by_class ?? {},
    by_gap_reason: c.by_gap_reason ?? {},
    ...judgedOf("unresolvable", c.unresolvable),
    ...judgedOf("resolved", c.resolved),
  };
}

function judgedOf<K extends "unresolvable" | "resolved">(
  key: K,
  j: JudgedCounts | undefined,
): Partial<Record<K, JudgedCounts>> {
  if (!j || typeof j.total !== "number" || j.total <= 0) return {};
  return { [key]: { total: j.total, by_status: j.by_status ?? {}, by_gap_reason: j.by_gap_reason ?? {} } } as Record<
    K,
    JudgedCounts
  >;
}

export function graphView(p: Props): GraphView {
  const covers = str(p, "perimeter_covers");
  const coverage = str(p, "coverage") === "partial" ? "partial" : "complete";
  const depth = str(p, "perimeter_depth");
  const declaredBy = str(p, "perimeter_by");
  const lastReplace = str(p, "last_replace_submission");
  const counts = storedCounts(p) ?? {
    ...EMPTY_COUNTS,
    nodes: num(p, "node_count") ?? 0,
    links: num(p, "link_count") ?? 0,
  };
  return {
    id: String(p.id),
    ontology: str(p, "ontology") ?? "",
    ontology_version: str(p, "ontology_version") ?? "",
    owner: str(p, "owner") ?? "",
    contributors: strList(p, "contributors"),
    scope: strList(p, "scope"),
    perimeter:
      covers === undefined
        ? null
        : {
            covers,
            excludes: strList(p, "perimeter_excludes"),
            ...(depth ? { depth } : {}),
            coverage,
            ...(declaredBy ? { declared_by: declaredBy } : {}),
          },
    version: num(p, "version") ?? 0,
    version_at: str(p, "version_at") ?? "",
    state: str(p, "state") === "applying" ? "applying" : "active",
    counts,
    last_replace: lastReplace ? { submission_id: lastReplace, at: str(p, "last_replace_at") ?? "" } : null,
  };
}

function evidenceTarget(p: Props): EvidenceTarget {
  const parsed = parseJson(p.target_ref);
  if (parsed !== null && typeof parsed === "object" && ("element" in parsed || "uri" in parsed)) {
    return parsed as EvidenceTarget;
  }
  const uri = str(p, "target_uri");
  if (uri !== undefined) {
    const section = str(p, "section");
    return section ? { uri, section } : { uri };
  }
  return { element: { id: str(p, "target_element_id") ?? "" } };
}

export function evidenceView(p: Props): EvidenceView {
  const family = (str(p, "family") ?? "inference") as EvidenceFamily;
  return {
    id: String(p.id),
    family,
    declared_family: (str(p, "declared_family") ?? family) as EvidenceFamily,
    polarity: str(p, "polarity") === "contradicts" ? "contradicts" : "supports",
    resolution: (str(p, "resolution") ?? "not_applicable") as EvidenceView["resolution"],
    target: evidenceTarget(p),
    target_element_id: strOrNull(p, "target_element_id"),
    citation: strOrNull(p, "citation"),
    note: strOrNull(p, "note"),
    overrules: strList(p, "overrules"),
    overruled_by: strOrNull(p, "overruled_by"),
    shared: p.shared === true,
    origin: {
      submission_id: str(p, "submission_id") ?? "",
      principal: str(p, "principal") ?? "",
      team: str(p, "team") ?? "",
      at: str(p, "created_at") ?? "",
    },
    ...verdictOfEvidence(p),
  };
}

function verdictOfEvidence(p: Props): Pick<EvidenceView, "verdict" | "verdict_note"> {
  const verdict = str(p, "verdict");
  if (verdict !== "unresolvable" && verdict !== "resolved") return {};
  return { verdict, verdict_note: strOrNull(p, "verdict_note") };
}

/** The first history entry, synthesized from the element's origin (creation emits no event, section 4.5). */
export function createdEntry(p: Props): HistoryEntry {
  const importedFrom = str(p, "origin_imported_from");
  return {
    at: str(p, "created_at") ?? "",
    kind: "created",
    submission_id: str(p, "origin_submission") ?? "",
    principal: str(p, "origin_principal") ?? "",
    reason: importedFrom ? `imported from ${importedFrom}` : "created",
  };
}

const HISTORY_OPTIONAL = [
  "from_status",
  "to_status",
  "from_confidence",
  "to_confidence",
  "from_link_state",
  "to_link_state",
  "derived_to",
] as const;

export function historyEntry(p: Props): HistoryEntry {
  const entry: HistoryEntry = {
    at: str(p, "at") ?? "",
    kind: (str(p, "kind") ?? "updated") as EventKind,
    submission_id: str(p, "submission_id") ?? "",
    principal: str(p, "principal") ?? "",
    reason: str(p, "reason") ?? "",
  };
  const target = entry as unknown as Record<string, unknown>;
  for (const key of HISTORY_OPTIONAL) {
    const v = str(p, key);
    if (v !== undefined) target[key] = v;
  }
  const before = parseJson(p.before_json);
  const after = parseJson(p.after_json);
  if (before !== null && typeof before === "object") entry.before = before as HistoryEntry["before"];
  if (after !== null && typeof after === "object") entry.after = after as HistoryEntry["after"];
  return entry;
}

export function notificationView(p: Props): Notification {
  return {
    id: String(p.id),
    at: str(p, "at") ?? "",
    topic: (str(p, "topic") ?? "applied") as NotificationTopic,
    audience: str(p, "audience") ?? "",
    graph_id: str(p, "graph_id") ?? "",
    submission_id: str(p, "submission_id") ?? "",
    message: str(p, "message") ?? str(p, "reason") ?? "",
  };
}
