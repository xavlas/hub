// The delta of data_access@1.2.0 written by the descriptor reader (catalog/data_access/1.2.0.yaml): descriptor nodes,
// descriptor_binding links (DB class operation -> Pro*C function), descriptor_declares links (descriptor -> technical
// node the bindings start from), the unresolved_object gaps of Pro*C names that match no function, and the removal of
// what an earlier run wrote and the descriptors no longer declare. A pure delta: no replace_scope, so the links of the
// data-access scanner in the same graph are never retired by it.
// Evidence: one shared tool evidence for the run, a deterministic reading of configuration files.
import type {
  AttrValue,
  DeltaItem,
  RemoveItem,
  SubmissionHeader,
  UpsertLinkItem,
  UpsertNodeItem,
} from "@kanopai/server/contract";
import type { Binding, Descriptor, ReadFailure } from "./descriptors.ts";
import type { Previous, TechNode, TechnicalLookup } from "./hub.ts";

export const ONTOLOGY = "data_access";
export const ONTOLOGY_VERSION = "1.2.0";
export const ONTOLOGY_REF = `${ONTOLOGY}@${ONTOLOGY_VERSION}`;
export const TOOL_NAME = "kanopai-descriptors";
export const TOOL_VERSION = "0.1.0";
const EVIDENCE = "descriptors";

/** One end of a resolved binding: a technical node, the descriptor itself, or a Pro*C name that matches nothing. */
type End =
  | { kind: "technical"; node: TechNode }
  | { kind: "descriptor"; key: string }
  | { kind: "unresolved"; name: string };

export interface ResolvedBinding {
  descriptor: Descriptor;
  binding: Binding;
  source: End;
  target: End;
}

export interface ResolveCounts {
  descriptors_read: number;
  descriptors_failed: number;
  descriptors_without_bindings: number;
  /** pcFonction values that name no function ("No PC function"). */
  not_function_names: number;
  /** Entries of "fonctions" with a non-empty pcFonction. */
  bindings: number;
  resolved_both_ends: number;
  source_unresolved: number;
  target_unresolved: number;
  /** Bindings whose pcFonction names functions in several .pc files, none in the source's directory. */
  target_ambiguous: number;
  /** Bindings found in several copies of the DB class (library and executable copies). */
  several_class_copies: number;
  sources_by_type: Record<string, number>;
}

export function emptyResolveCounts(): ResolveCounts {
  return {
    descriptors_read: 0,
    descriptors_failed: 0,
    descriptors_without_bindings: 0,
    not_function_names: 0,
    bindings: 0,
    resolved_both_ends: 0,
    source_unresolved: 0,
    target_unresolved: 0,
    target_ambiguous: 0,
    several_class_copies: 0,
    sources_by_type: {},
  };
}

const dirOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");

export function descriptorKey(d: Descriptor): string {
  return `file:${d.path}`;
}

/**
 * Both ends of every binding. Source: in each copy of the class DB<Objet> (one per directory), the methods
 * DB<Objet>::<nom> when the class defines the operation, else its class node, else the file node of its header.
 * Target: the functions named pcFonction in .pc files, those in the copy's directory when there are any.
 */
export async function resolveBindings(
  descriptors: readonly Descriptor[],
  failures: readonly ReadFailure[],
  tech: TechnicalLookup,
): Promise<{ resolved: ResolvedBinding[]; counts: ResolveCounts }> {
  const counts = emptyResolveCounts();
  counts.descriptors_read = descriptors.length;
  counts.descriptors_failed = failures.length;
  const resolved: ResolvedBinding[] = [];
  for (const d of descriptors) {
    counts.not_function_names += d.notNames.length;
    if (d.bindings.length === 0) {
      counts.descriptors_without_bindings++;
      continue;
    }
    const copies = await tech.dbClass(`DB${d.objet}`);
    for (const b of d.bindings) {
      counts.bindings++;
      const functions = await tech.functions(b.pcFonction);
      const sources: { node: TechNode; dir: string }[] = [];
      for (const copy of copies) {
        const methods = copy.methods.filter((m) => m.name === `${copy.name}::${b.nom}`);
        const nodes = methods.length > 0 ? methods : copy.cls ? [copy.cls] : copy.header ? [copy.header] : [];
        for (const node of nodes) sources.push({ node, dir: copy.dir });
      }
      if (new Set(sources.map((s) => s.dir)).size > 1) counts.several_class_copies++;
      if (sources.length === 0) counts.source_unresolved++;
      if (functions.length === 0) counts.target_unresolved++;
      if (sources.length > 0 && functions.length > 0) counts.resolved_both_ends++;
      let ambiguous = false;
      const targetsFor = (dir: string | null): { ends: End[]; ambiguous: boolean } => {
        if (functions.length === 0) return { ends: [{ kind: "unresolved", name: b.pcFonction }], ambiguous: false };
        const near = dir === null ? [] : functions.filter((f) => dirOf(f.file) === dir);
        const chosen = near.length > 0 ? near : functions;
        return {
          ends: chosen.map((node) => ({ kind: "technical", node })),
          ambiguous: near.length === 0 && chosen.length > 1,
        };
      };
      const ends: { source: End; dir: string | null }[] =
        sources.length > 0
          ? sources.map((s) => ({ source: { kind: "technical", node: s.node }, dir: s.dir }))
          : [{ source: { kind: "descriptor", key: descriptorKey(d) }, dir: null }];
      for (const { source, dir } of ends) {
        const t = targetsFor(dir);
        ambiguous ||= t.ambiguous;
        for (const target of t.ends) resolved.push({ descriptor: d, binding: b, source, target });
        const type = source.kind === "technical" ? `technical/${source.node.type}` : "descriptor";
        counts.sources_by_type[type] = (counts.sources_by_type[type] ?? 0) + 1;
      }
      if (ambiguous) counts.target_ambiguous++;
    }
  }
  return { resolved, counts };
}

export interface HeaderInput {
  app: string;
  repo: string;
  technicalGraph: string;
  dataAccessGraph: string;
  descriptorDir: string;
  runId: string;
  rev: string;
  counts: ResolveCounts;
  onBehalfOf: string | null;
}

export function runIdOf(snapshot: string, at: Date): string {
  return `${snapshot.slice(0, 16)}-${at.toISOString().replace(/[-:]|\.\d+/g, "")}`;
}

export function buildHeader(h: HeaderInput): SubmissionHeader {
  const c = h.counts;
  return {
    graph: h.dataAccessGraph,
    ontology: ONTOLOGY_REF,
    title: `Data layer descriptors of ${h.app}: ${c.descriptors_read} files, ${c.bindings} operations bound to Pro*C functions (${c.resolved_both_ends} resolved at both ends)`,
    scope: [`application:${h.app}`, `repository:${h.repo}`],
    tool: { name: TOOL_NAME, version: TOOL_VERSION, run_id: h.runId },
    evidence_catalog: {
      [EVIDENCE]: {
        family: "tool",
        target: { uri: `${TOOL_NAME}:${h.runId}?rev=${h.rev}` },
        note:
          `Descriptor reader ${TOOL_VERSION}: a deterministic reading of the ${c.descriptors_read} JSON descriptors of ` +
          `${h.descriptorDir}/ (configuration files the technical indexer does not read). Each "fonctions" entry with a ` +
          `pcFonction binds an operation of the DB class DB<objet> to a Pro*C function; sources resolved in ` +
          `${h.technicalGraph} (the method DB<objet>::<nom>, else the class node, else the header file), targets among ` +
          "its .pc function nodes. A binding records the descriptor's declaration, not a call read in the C++ code.",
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
  removed: Record<string, number>;
}

function bump(m: Record<string, number>, k: string, n = 1): void {
  m[k] = (m[k] ?? 0) + n;
}

function refOf(e: End, technicalGraph: string): UpsertLinkItem["source"] {
  if (e.kind === "technical") return { key: e.node.key, graph: technicalGraph };
  return { key: e.kind === "descriptor" ? e.key : `unresolved:${e.name}` };
}

function canon(e: End, technicalGraph: string): string {
  const r = refOf(e, technicalGraph) as { key: string; graph?: string };
  return r.graph === undefined ? r.key : `${r.graph}::${r.key}`;
}

/**
 * The link key: the default key of the grammar with the operation in front, because several operations of one DB
 * class are bound to the same Pro*C function (InitRec and ArrayToStruct to PC<T>InitStruct) and stay distinct links.
 */
export function bindingKey(nom: string, source: End, target: End, technicalGraph: string): string {
  return `descriptor_binding:${nom}(${canon(source, technicalGraph)}->${canon(target, technicalGraph)})`;
}

function descriptorNode(d: Descriptor): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: descriptorKey(d),
    type: "descriptor",
    attributes: {
      path: d.path,
      objet: d.objet,
      ...(d.table === "" ? {} : { table: d.table }),
      ...(d.si === "" ? {} : { si: d.si }),
      bindings: d.bindings.length,
      operations: d.operations,
      content_hash: d.contentHash,
      encoding: d.encoding,
    },
    evidence: [{ ref: EVIDENCE }],
  };
}

export function buildItems(
  resolved: readonly ResolvedBinding[],
  technicalGraph: string,
  previous: Previous | null = null,
): { items: DeltaItem[]; counts: DeltaCounts } {
  const counts: DeltaCounts = { items: 0, nodes: {}, links: {}, linkGaps: {}, removed: {} };
  const items: DeltaItem[] = [];
  const descriptors = new Map<string, Descriptor>();
  const unresolved = new Map<string, { occurrences: number; descriptors: Set<string> }>();
  const links = new Map<string, { item: UpsertLinkItem; operations: number }>();
  const declares = new Map<string, { descriptor: string; source: End; noms: Set<string> }>();
  for (const r of resolved) {
    const dKey = descriptorKey(r.descriptor);
    descriptors.set(dKey, r.descriptor);
    if (r.target.kind === "unresolved") {
      const u = unresolved.get(r.target.name) ?? { occurrences: 0, descriptors: new Set<string>() };
      u.occurrences++;
      u.descriptors.add(dKey);
      unresolved.set(r.target.name, u);
    }
    const key = bindingKey(r.binding.nom, r.source, r.target, technicalGraph);
    const merged = links.get(key);
    if (merged) {
      merged.operations++;
      continue;
    }
    const attributes: Record<string, AttrValue> = {
      nom: r.binding.nom,
      pc_fonction: r.binding.pcFonction,
      objet: r.descriptor.objet,
      descriptor: dKey,
      params: r.binding.params,
      ...(r.binding.sortie === "" ? {} : { sortie: r.binding.sortie }),
    };
    const item: UpsertLinkItem = {
      op: "upsert_link",
      key,
      type: "descriptor_binding",
      source: refOf(r.source, technicalGraph),
      target: refOf(r.target, technicalGraph),
      attributes,
      evidence: [{ ref: EVIDENCE }],
    };
    if (r.source.kind === "descriptor") {
      item.gap = {
        reason: "missing_source",
        detail: `${technicalGraph} has no node for the class DB${r.descriptor.objet} (no method, class or header DB${r.descriptor.objet}.h)${r.target.kind === "unresolved" ? `, nor a .pc function named ${r.binding.pcFonction}` : ""}`,
      };
    } else if (r.target.kind === "unresolved") {
      item.gap = {
        reason: "unresolved_target",
        detail: `${r.binding.pcFonction} is named by ${dKey} but no .pc file of ${technicalGraph} defines it`,
      };
    }
    links.set(key, { item, operations: 1 });
    if (r.source.kind === "technical") {
      const dk = `${dKey}|${r.source.node.key}`;
      const decl = declares.get(dk) ?? { descriptor: dKey, source: r.source, noms: new Set<string>() };
      decl.noms.add(r.binding.nom);
      declares.set(dk, decl);
    }
  }
  for (const d of [...descriptors.values()].sort((a, b) => (a.path < b.path ? -1 : 1))) {
    items.push(descriptorNode(d));
    bump(counts.nodes, "descriptor");
  }
  for (const [name, u] of [...unresolved].sort(([a], [b]) => (a < b ? -1 : 1))) {
    items.push({
      op: "upsert_node",
      key: `unresolved:${name}`,
      type: "unresolved_object",
      attributes: {
        name,
        expected_kind: "unknown",
        technical_kind: "function",
        searched_graph: technicalGraph,
        occurrences: u.occurrences,
        referencing_code: u.descriptors.size,
      },
      gap: {
        reason: "unresolved_target",
        detail: `Pro*C function ${name}, named by a descriptor, is defined by no .pc file of ${technicalGraph}`,
      },
      evidence: [{ ref: EVIDENCE }],
    });
    bump(counts.nodes, "unresolved_object");
  }
  for (const { item, operations } of [...links].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, l]) => l)) {
    if (operations > 1) (item.attributes as Record<string, AttrValue>).operations = operations;
    items.push(item);
    bump(counts.links, "descriptor_binding");
    if (item.gap) bump(counts.linkGaps, item.gap.reason);
  }
  for (const d of [...declares.values()].sort((a, b) =>
    a.descriptor + canon(a.source, technicalGraph) < b.descriptor + canon(b.source, technicalGraph) ? -1 : 1,
  )) {
    items.push({
      op: "upsert_link",
      type: "descriptor_declares",
      source: { key: d.descriptor },
      target: refOf(d.source, technicalGraph),
      attributes: { operations: [...d.noms].sort() },
      evidence: [{ ref: EVIDENCE }],
    });
    bump(counts.links, "descriptor_declares");
  }
  if (previous !== null) items.push(...removals(items, previous, counts));
  counts.items = items.length;
  return { items, counts };
}

/** The default link key of the grammar (DESIGN 5.1), for the links this producer writes without a key. */
function defaultKey(item: UpsertLinkItem): string {
  const c = (r: UpsertLinkItem["source"]) => {
    const x = r as { key: string; graph?: string };
    return x.graph === undefined ? x.key : `${x.graph}::${x.key}`;
  };
  return `${item.type}(${c(item.source)}->${c(item.target)})`;
}

/** What an earlier run wrote and this one does not: removed explicitly, since a delta retires nothing by itself. */
function removals(items: readonly DeltaItem[], previous: Previous, counts: DeltaCounts): RemoveItem[] {
  const nodeKeys = new Set<string>();
  const linkKeys = new Set<string>();
  for (const i of items) {
    if (i.op === "upsert_node") nodeKeys.add(i.key);
    if (i.op === "upsert_link") linkKeys.add(`${i.type}|${i.key ?? defaultKey(i)}`);
  }
  const out: RemoveItem[] = [];
  const gapTargets = new Set<string>();
  for (const l of previous.links) {
    if (linkKeys.has(`${l.type}|${l.key}`)) continue;
    out.push({ op: "remove", ref: { key: l.key, link_type: l.type }, reason: "no longer declared by the descriptors" });
    bump(counts.removed, l.type);
    if (l.target.startsWith("unresolved:")) gapTargets.add(l.target);
  }
  for (const [key, type] of [...previous.nodes].sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (nodeKeys.has(key)) continue;
    out.push({ op: "remove", ref: { key }, reason: "descriptor no longer read" });
    bump(counts.removed, type);
  }
  // An unresolved name that only this producer's links targeted, and that it no longer targets.
  for (const key of [...gapTargets].sort()) {
    if (nodeKeys.has(key)) continue;
    out.push({ op: "remove", ref: { key }, reason: "Pro*C name no longer named by a descriptor" });
    bump(counts.removed, "unresolved_object");
  }
  return out;
}
