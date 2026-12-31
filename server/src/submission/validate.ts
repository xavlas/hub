// validate_delta (DESIGN.md 6.5): append validation, endpoint existence and evidence resolution of one batch,
// without creating anything. Existing active elements count as existing: the effect of a replace scope is only known
// once the whole submission is staged.
import type {
  DeltaItem,
  EvidenceFamily,
  EvidenceInput,
  EvidenceSpec,
  Principal,
  Ref,
  RelationClass,
  SubmissionHeader,
  ValidationError,
  ValidationReport,
  ValidationWarning,
} from "../contract/index.ts";
import { ANCHORS_GRAPH_ID, DEFAULT_FAMILIES_BY_KIND, GOVERNANCE_GRAPH_ID, LIMITS } from "../contract/index.ts";
import {
  anchorNodeId,
  canonicalJson,
  canWriteGraph,
  defaultLinkKey,
  effectiveFamily,
  familyAllowed,
  hasRole,
  isKanopaiError,
  isNodeId,
  KanopaiError,
  linkId,
  nodeId,
  parseAnchorId,
  refToId,
} from "../core/index.ts";
import type { Catalog, Ontology } from "../ontology/index.ts";
import { checkEndpoint, endpointShape, linkClass, validateHeader, validateItem } from "../ontology/index.ts";
import type { GraphRecord, NodeBrief, Store } from "../store/index.ts";
import { getGraph, getGraphs, lookupElements, lookupNodeBriefs } from "../store/index.ts";
import { unresolvedAnchorType } from "./instruct.ts";

/**
 * Graph write rights of a direct submission (6.2). The governance graph is written through propose,
 * record_proposal_instruction and decide_proposal (5.11), which check the proposal state and the caller in code:
 * a direct submission to it needs role steward, so a write.graphs glob alone cannot rewrite a proposal's state.
 */
export function mayWriteGraph(
  p: Principal,
  graph: { id: string; scope: readonly string[] },
  anchors: readonly string[],
): boolean {
  if (graph.id === GOVERNANCE_GRAPH_ID && !hasRole(p, "steward")) return false;
  return canWriteGraph(p, graph, anchors);
}

export async function validateDelta(
  env: { store: Store; catalog: Catalog; lookupBatch: number },
  p: Principal,
  h: SubmissionHeader,
  items: DeltaItem[],
): Promise<ValidationReport> {
  if (!Array.isArray(items)) throw new KanopaiError("INVALID_ARGUMENT", "items must be a list");
  if (items.length > LIMITS.validateItems)
    throw new KanopaiError("LIMIT_EXCEEDED", `validate_delta takes at most ${LIMITS.validateItems} items`);
  const { store, catalog } = env;
  const errors: ValidationError[] = [...validateHeader(h, catalog, p)];
  const warnings: ValidationWarning[] = [];
  const report: ValidationReport = {
    valid: false,
    errors,
    warnings,
    unknown_anchors: [],
    endpoint_resolution: [],
    evidence_resolution: [],
  };
  let o: Ontology;
  try {
    const ref = catalog.parseRef(h.ontology);
    o = catalog.get(ref.name, ref.version);
  } catch (e) {
    if (!isKanopaiError(e)) throw e;
    if (errors.length === 0) errors.push(headerError("unknown_ontology", "header.ontology", e.message, e.hint));
    return report;
  }
  const G = h.graph;
  const graph = await getGraph(store, G);
  const scope = graph?.scope ?? h.scope ?? [];
  if (!graph && h.scope === undefined && o.graph.scope_anchor_types.length > 0)
    errors.push(
      headerError(
        "scope_required",
        "header.scope",
        `graph ${G} does not exist: scope is required`,
        "Give the anchors of the graph scope.",
      ),
    );

  const touched = new Set<string>(Array.isArray(h.replace_scope) ? h.replace_scope : []);
  for (const it of items) {
    if (it.op !== "upsert_node") continue;
    if (it.anchor_ref) touched.add(it.anchor_ref);
    if (o.node_types[it.type]?.anchor === "self") touched.add(it.key);
  }
  const evidenceOnly =
    items.every((it) => it.op === "add_evidence") &&
    graph !== null &&
    h.replace_scope === undefined &&
    h.perimeter === undefined;
  if (!evidenceOnly && !mayWriteGraph(p, { id: G, scope }, [...touched]))
    throw new KanopaiError("FORBIDDEN", `principal ${p.id} may not write graph ${G} under these anchors`);

  const importing = h.imported_from !== undefined && hasRole(p, "importer");
  for (let index = 0; index < items.length; index++) {
    const r = validateItem(items[index] as DeltaItem, {
      ontology: o,
      catalog,
      graphId: G,
      seq: null,
      index,
      evidenceCatalog: h.evidence_catalog ?? {},
      principal: p,
      importing,
    });
    for (const e of r.errors) errors.push({ ...e, seq: null, index });
    for (const w of r.warnings) warnings.push({ ...w, seq: null, index });
  }

  // Graphs named by refs, for the link classes of refs to links of other graphs.
  const named = new Set<string>();
  const collect = (r: Ref) => {
    if ("key" in r && r.graph && r.graph !== G) named.add(r.graph);
  };
  for (const it of items) {
    if (it.op === "upsert_link") {
      collect(it.source);
      collect(it.target);
    } else if (it.op !== "upsert_node") collect(it.ref);
  }
  const graphs = new Map<string, GraphRecord | null>([[G, graph]]);
  const fetched = named.size > 0 ? await getGraphs(store, [...named]) : new Map<string, GraphRecord>();
  for (const g of named) graphs.set(g, fetched.get(g) ?? null);
  const linkClassOf = (graphId: string, linkType: string): RelationClass => {
    if (graphId === G) return linkClass(o, linkType);
    const g = graphs.get(graphId);
    if (!g) throw new KanopaiError("NOT_FOUND", `unknown graph ${graphId}`);
    return linkClass(catalog.get(g.ontology, g.ontology_version), linkType);
  };
  const idOf = (r: Ref): string => refToId(r, G, linkClassOf);

  // Nodes of this batch, then existence of everything else.
  const staged = new Map<string, string>();
  const seen = new Set<string>();
  for (let index = 0; index < items.length; index++) {
    const it = items[index] as DeltaItem;
    if (it.op !== "upsert_node" || !o.node_types[it.type]) continue;
    const id = nodeId(G, it.key);
    if (seen.has(id))
      errors.push(
        itemError(
          index,
          it.key,
          "duplicate_key",
          "key",
          `natural key ${it.key} is submitted twice`,
          "Submit each element once.",
        ),
      );
    seen.add(id);
    staged.set(id, it.type);
  }
  const lookups = new Set<string>();
  const links: { index: number; id: string | null; src: string | null; tgt: string | null; key: string }[] = [];
  for (let index = 0; index < items.length; index++) {
    const it = items[index] as DeltaItem;
    if (it.op !== "upsert_link") continue;
    let src: string | null = null;
    let tgt: string | null = null;
    let id: string | null = null;
    const key = it.key ?? safe(() => defaultLinkKey(it.type, it.source, it.target, G)) ?? "";
    try {
      src = idOf(it.source);
      tgt = idOf(it.target);
      id = linkId(G, linkClass(o, it.type), key);
    } catch (e) {
      if (!isKanopaiError(e)) throw e;
      errors.push(itemError(index, key, "invalid_ref", "source", e.message, e.hint));
    }
    for (const e of [src, tgt]) if (e && isNodeId(e) && !staged.has(e)) lookups.add(e);
    if (id && seen.has(id))
      errors.push(
        itemError(index, key, "duplicate_key", "key", `link ${key} is submitted twice`, "Submit each element once."),
      );
    if (id) seen.add(id);
    links.push({ index, id, src, tgt, key });
  }
  for (const it of items) {
    if (it.op === "remove") continue;
    for (const e of it.evidence) {
      if ("ref" in e || !("element" in e.target)) continue;
      const id = safe(() => idOf((e.target as { element: Ref }).element));
      if (id && isNodeId(id) && !staged.has(id)) lookups.add(id);
    }
  }
  const anchors = new Set<string>(graph ? [] : scope);
  for (const it of items) if (it.op === "upsert_node" && it.anchor_ref) anchors.add(it.anchor_ref);
  for (const a of anchors) if (parseAnchorId(a)) lookups.add(anchorNodeId(a));
  const briefs = new Map<string, NodeBrief>();
  const all = [...lookups];
  for (let i = 0; i < all.length; i += env.lookupBatch) {
    for (const [k, v] of await lookupNodeBriefs(store, all.slice(i, i + env.lookupBatch))) briefs.set(k, v);
  }
  const existingLinks =
    graph === null
      ? new Map()
      : await lookupElements(
          store,
          links.map((l) => l.id).filter((x): x is string => x !== null),
        );

  const unknown = new Set<string>();
  for (const a of anchors) {
    if (G === ANCHORS_GRAPH_ID && staged.has(anchorNodeId(a))) continue;
    const b = briefs.get(anchorNodeId(a));
    if (!b || b.retired) unknown.add(a);
  }

  for (const l of links) {
    const it = items[l.index] as Extract<DeltaItem, { op: "upsert_link" }>;
    const ends = [
      ["source", it.source, l.src],
      ["target", it.target, l.tgt],
    ] as const;
    const info: ({ graph_id: string; ontology: string; type: string; anchor_type: string | null } | null)[] = [];
    let exists = l.src !== null && l.tgt !== null;
    for (const [end, ref, id] of ends) {
      if (id === null) {
        info.push(null);
        continue;
      }
      const t = staged.get(id);
      const b = briefs.get(id);
      if (!isNodeId(id)) {
        exists = false;
        info.push(null);
        errors.push(
          itemError(l.index, l.key, "endpoint_is_link", end, `the ${end} designates a link`, "A link joins two nodes."),
        );
      } else if (t)
        info.push({
          graph_id: G,
          ontology: o.name,
          type: t,
          anchor_type:
            o.node_types[t]?.anchor === "self"
              ? t
              : "key" in ref && (!ref.graph || ref.graph === G)
                ? unresolvedAnchorType(t, ref.key)
                : null,
        });
      else if (b && !b.retired)
        info.push({
          graph_id: b.graph_id,
          ontology: b.ontology,
          type: b.type,
          anchor_type: unresolvedAnchorType(b.type, b.natural_key) ?? b.anchor_type,
        });
      else if ("anchor" in ref && parseAnchorId(ref.anchor)) {
        unknown.add(ref.anchor);
        exists = false;
        const type = parseAnchorId(ref.anchor)?.type ?? "";
        info.push({ graph_id: ANCHORS_GRAPH_ID, ontology: "anchors", type, anchor_type: type });
      } else {
        exists = false;
        info.push(null);
        errors.push(
          itemError(
            l.index,
            l.key,
            "unknown_endpoint",
            end,
            `the ${end} ${canonicalJson(ref)} does not exist`,
            "Every endpoint must be in the batch or exist active.",
          ),
        );
      }
    }
    const [si, ti] = info;
    for (const [end, x] of [
      ["source", si],
      ["target", ti],
    ] as const) {
      if (!x) continue;
      const ce = checkEndpoint(o, it.type, end, x, G);
      if (ce) errors.push({ ...ce, seq: null, index: l.index, key: l.key });
    }
    if (si && ti) {
      const shape = endpointShape(o, it.type, si.type, ti.type);
      if (!shape.typical)
        warnings.push({
          seq: null,
          index: l.index,
          key: l.key,
          code: "atypical_endpoint",
          path: "type",
          message: `${it.type} ${shape.shape} is not a typical shape`,
          hint: "Atypical endpoints are counted in the diff; they never block.",
        });
    }
    const ex = l.id ? existingLinks.get(l.id) : undefined;
    if (ex && (ex.source_id !== l.src || ex.target_id !== l.tgt))
      errors.push(
        itemError(
          l.index,
          l.key,
          "link_endpoints_changed",
          "key",
          `link ${l.key} exists with other endpoints`,
          "Use another key, or remove the old link.",
        ),
      );
    report.endpoint_resolution.push({ index: l.index, source_id: l.src, target_id: l.tgt, exists });
  }

  // Evidence resolution (section 4.2).
  for (let index = 0; index < items.length; index++) {
    const it = items[index] as DeltaItem;
    if (it.op === "remove") continue;
    const allowed = (f: EvidenceFamily): boolean =>
      importing && it.op !== "add_evidence" && it.origin
        ? (DEFAULT_FAMILIES_BY_KIND[it.origin.principal_kind] as readonly EvidenceFamily[]).includes(f)
        : familyAllowed(p, f);
    for (const input of it.evidence as EvidenceInput[]) {
      const spec: EvidenceSpec | undefined = "ref" in input ? h.evidence_catalog?.[input.ref] : input;
      if (!spec) continue;
      const resolvable = catalog.isResolvable(spec.family);
      let resolution: "resolved" | "unresolved" | "not_applicable" = resolvable ? "unresolved" : "not_applicable";
      if ("element" in spec.target) {
        resolution = "unresolved";
        const id = safe(() => idOf((spec.target as { element: Ref }).element));
        if (id && isNodeId(id)) {
          const t = staged.get(id);
          const b = briefs.get(id);
          if (t && catalog.typeResolves(o.name, t, spec.family)) resolution = "resolved";
          else if (!t && b && !b.retired && catalog.typeResolves(b.ontology, b.type, spec.family))
            resolution = "resolved";
        }
      }
      report.evidence_resolution.push({
        index,
        declared: spec.family,
        effective: effectiveFamily({ declared: spec.family, allowed: allowed(spec.family), resolvable, resolution }),
        resolution,
      });
    }
  }
  report.unknown_anchors = [...unknown].sort();
  report.valid = errors.length === 0;
  return report;
}

function safe<T>(f: () => T): T | null {
  try {
    return f();
  } catch {
    return null;
  }
}

function headerError(code: string, path: string, message: string, hint: string): ValidationError {
  return { seq: null, index: null, key: null, code, path, message, hint };
}

function itemError(
  index: number,
  key: string | null,
  code: string,
  path: string,
  message: string,
  hint: string,
): ValidationError {
  return { seq: null, index, key, code, path, message, hint };
}
