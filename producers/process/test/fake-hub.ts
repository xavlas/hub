// A fake hub for the read commands: the MCP read operations export-bpmn and render use (get_graph, find_elements,
// get_evidence), answered from a delta as if it had been applied. Every element is a hypothesis from its document
// evidence, a declared gap stays a gap, and `asserted` lists the natural keys whose level a code evidence raised.
// find_elements pages by `pageSize` to exercise the cursor.
import type {
  DeltaItem,
  ElementView,
  EndpointView,
  EvidenceSpec,
  EvidenceView,
  Ref,
  SubmissionHeader,
} from "@kanopai/server/contract";

const CLASS: Record<string, string> = {
  process_contains: "contains",
  lane_member: "contains",
  starts_with: "precedes",
  ends: "precedes",
  sequence_flow: "precedes",
  message_flow: "depends_on",
  uses_data: "depends_on",
  realizes: "implements",
  implemented_by: "implements",
};

export interface FakeHub {
  handlers: Record<string, (args: Record<string, unknown>) => unknown>;
  nodes: ElementView[];
  links: ElementView[];
}

const origin = {
  submission_id: "s-1",
  principal: "process-pilot",
  team: "team-pilot",
  person: "operator",
  tool: "kanopai-process",
  tool_version: "0.1.0",
  graph_version: 1,
  at: "2026-10-15T12:00:00.000Z",
  imported_from: null,
};

export function fakeHub(
  header: SubmissionHeader,
  items: readonly DeltaItem[],
  opts: { asserted?: string[]; pageSize?: number; codeEvidence?: Record<string, EvidenceSpec> } = {},
): FakeHub {
  const graph = header.graph;
  const evidence = new Map<string, EvidenceView[]>();
  const nodes: ElementView[] = [];
  const byKey = new Map<string, ElementView>();
  const asserted = new Set(opts.asserted ?? []);
  const view = (id: string, specs: EvidenceSpec[]) =>
    evidence.set(
      id,
      specs.map((e, i) => ({
        id: `e-${id}-${i}`,
        family: e.family,
        declared_family: e.family,
        polarity: e.polarity ?? "supports",
        resolution: "element" in e.target ? "resolved" : "not_applicable",
        target: e.target,
        target_element_id: null,
        citation: e.citation ?? null,
        note: e.note ?? null,
        overrules: [],
        overruled_by: null,
        shared: false,
        origin: { submission_id: "s-1", principal: "process-pilot", team: "team-pilot", at: origin.at },
      })),
    );
  const level = (key: string, gap: boolean) => {
    if (gap) return { status: "gap" as const, confidence: "hypothesis" as const };
    return asserted.has(key)
      ? { status: "asserted" as const, confidence: "asserted" as const }
      : { status: "hypothesis" as const, confidence: "hypothesis" as const };
  };
  const base = (id: string, key: string, type: string, gap: boolean) => ({
    id,
    graph_id: graph,
    ontology: "process",
    type,
    natural_key: key,
    ...level(key, gap),
    explanation: {
      level_basis: asserted.has(key) ? ("code" as const) : ("document" as const),
      caps: [],
      status_rule: "",
      next_step: asserted.has(key) ? null : "Add code evidence or a human confirmation.",
    },
    origin,
    updated_at: origin.at,
    retired: false,
  });
  items.forEach((it, i) => {
    if (it.op !== "upsert_node") return;
    const label = String(it.attributes?.title ?? it.attributes?.name ?? it.key);
    const v: ElementView = {
      ...base(`n-${i}`, it.key, it.type, it.gap !== undefined),
      kind: "node",
      label,
      attributes: it.attributes ?? {},
      evidence_count: it.evidence.length,
      ...(it.gap ? { gap: it.gap } : {}),
    };
    nodes.push(v);
    byKey.set(it.key, v);
    view(v.id, it.evidence as EvidenceSpec[]);
  });
  const endpoint = (r: Ref): EndpointView => {
    if (!("key" in r)) throw new Error("the fake hub resolves keys only");
    const own = r.graph === undefined || r.graph === graph ? byKey.get(r.key) : undefined;
    if (own)
      return {
        id: own.id,
        graph_id: graph,
        type: own.type,
        natural_key: own.natural_key,
        label: own.label,
        retired: false,
      };
    const g = r.graph ?? graph;
    const colon = r.key.indexOf(":");
    return {
      id: `x-${g}::${r.key}`,
      graph_id: g,
      type: r.key.slice(0, colon),
      natural_key: r.key,
      label: r.key.slice(colon + 1),
      retired: false,
    };
  };
  const canon = (e: EndpointView) => (e.graph_id === graph ? e.natural_key : `${e.graph_id}::${e.natural_key}`);
  const links: ElementView[] = [];
  items.forEach((it, i) => {
    if (it.op !== "upsert_link") return;
    const source = endpoint(it.source);
    const target = endpoint(it.target);
    const key = it.key ?? `${it.type}(${canon(source)}->${canon(target)})`;
    const v: ElementView = {
      ...base(`l-${i}`, key, it.type, it.gap !== undefined),
      kind: "link",
      label: key,
      class: CLASS[it.type] as ElementView["class"],
      link_state: "intact",
      source,
      target,
      attributes: it.attributes ?? {},
      evidence_count: it.evidence.length,
      ...(it.gap ? { gap: it.gap } : {}),
    };
    links.push(v);
    const extra = opts.codeEvidence?.[key];
    view(v.id, [...(it.evidence as EvidenceSpec[]), ...(extra ? [extra] : [])]);
  });
  const pageSize = opts.pageSize ?? 200;
  return {
    nodes,
    links,
    handlers: {
      get_graph: (a) => ({
        id: a.graph_id,
        ontology: "process",
        ontology_version: "1.0.0",
        owner: "team-pilot",
        contributors: [],
        scope: header.scope ?? [],
        perimeter: null,
        version: 3,
        version_at: origin.at,
        state: "active",
        counts: {
          nodes: nodes.length,
          links: links.length,
          by_status: {},
          by_type: {},
          by_class: {},
          by_gap_reason: {},
        },
        last_replace: null,
        recent_submissions: [],
      }),
      find_elements: (a) => {
        const all = a.kind === "link" ? links : a.kind === "node" ? nodes : [...nodes, ...links];
        const selected = all.filter(
          (e) =>
            e.graph_id === a.graph_id &&
            (a.type === undefined || e.type === a.type) &&
            (a.class === undefined || e.class === a.class),
        );
        const start = typeof a.cursor === "string" ? Number(a.cursor) : 0;
        const size = Math.min(pageSize, typeof a.limit === "number" ? a.limit : 50);
        const end = start + size;
        return { items: selected.slice(start, end), next_cursor: end < selected.length ? String(end) : null };
      },
      get_evidence: (a) => {
        const id = (a.ref as { id: string }).id;
        const all = evidence.get(id) ?? [];
        return {
          element_id: id,
          locator: {},
          supports: all.filter((e) => e.polarity === "supports"),
          contradicts: all.filter((e) => e.polarity === "contradicts"),
          overruled: [],
          last_reaffirmed: null,
          next_cursor: null,
        };
      },
    },
  };
}
