// Kernel reads that the M3 interface does not offer, run through store.runRead. Each one is index-backed and sent in
// chunks of LIMITS.lookupBatch ids; they are listed as contract issues so M3 can absorb them.
import type { AttrValue, EvidenceFamily, RelationClass } from "../contract/index.ts";
import { LIMITS } from "../contract/index.ts";
import type { Store } from "../store/index.ts";
import { runRead } from "../store/index.ts";
import {
  Q_CONTRADICTS_EXCLUDING,
  Q_ENDPOINT_FACTS,
  Q_EVIDENCE_DETAILS,
  Q_GAP_REASONS,
  Q_OWN_LINKS_TOUCHING,
  Q_PRIOR_SHARED_EVIDENCE,
  Q_PROBE_LINK,
  Q_PROBE_LINK_COUNT,
  Q_REALIZED_TARGETS,
  Q_REALIZER_LINKS,
} from "./cypher.ts";

export interface EvidenceDetails {
  id: string;
  graph_id: string | null;
  family: EvidenceFamily;
  declared_family: EvidenceFamily;
  polarity: "supports" | "contradicts";
  resolution: "resolved" | "unresolved" | "not_applicable";
  principal: string | null;
  holder_id: string | null;
  overruled_by: string | null;
  overrules: string[];
  created_at: string | null;
}

export function* chunks<T>(items: readonly T[], size: number = LIMITS.lookupBatch): Generator<T[]> {
  for (let i = 0; i < items.length; i += size) yield items.slice(i, i + size);
}

export async function evidenceDetails(s: Store, ids: readonly string[]): Promise<Map<string, EvidenceDetails>> {
  const out = new Map<string, EvidenceDetails>();
  for (const batch of chunks([...new Set(ids)])) {
    for (const row of await runRead(s, "kernel", Q_EVIDENCE_DETAILS, { ids: batch })) {
      const d = row as unknown as EvidenceDetails;
      out.set(d.id, {
        ...d,
        graph_id: d.graph_id ?? null,
        principal: d.principal ?? null,
        holder_id: d.holder_id ?? null,
        overruled_by: d.overruled_by ?? null,
        overrules: d.overrules ?? [],
        created_at: d.created_at ?? null,
      });
    }
  }
  return out;
}

/** Declared gap reason of each node, by id (nodes without one are left out). */
export async function gapReasons(s: Store, ids: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const batch of chunks([...new Set(ids)])) {
    for (const row of await runRead(s, "kernel", Q_GAP_REASONS, { ids: batch }))
      if (typeof row.gap_reason === "string") out.set(String(row.id), row.gap_reason);
  }
  return out;
}

/** Nodes still contradicted by a CONTRADICTS link once the given links are left out. */
export async function contradictedExcluding(
  s: Store,
  ids: readonly string[],
  exclude: readonly string[],
): Promise<Set<string>> {
  const out = new Set<string>();
  for (const batch of chunks(ids)) {
    for (const row of await runRead(s, "kernel", Q_CONTRADICTS_EXCLUDING, { ids: batch, exclude })) {
      if (Number(row.n) > 0) out.add(String(row.id));
    }
  }
  return out;
}

/** Active links of graphId touching these nodes, per relation class (cascade of retired nodes). */
export async function ownLinksTouching(
  s: Store,
  graphId: string,
  cls: RelationClass,
  ids: readonly string[],
): Promise<string[]> {
  const out = new Set<string>();
  for (const batch of chunks(ids)) {
    for (const r of await runRead(s, "kernel", Q_OWN_LINKS_TOUCHING(cls), { ids: batch, graphId }))
      out.add(String(r.id));
  }
  return [...out];
}

/**
 * Nodes of ids that have an active link of the class in graphId (foreignOnly: in another graph) that is not in
 * exclude. Exclude lists longer than one chunk are counted chunk by chunk instead of being sent whole.
 */
export async function probeLinks(
  s: Store,
  q: { cls: RelationClass; direction: "out" | "in" | "any"; foreignOnly: boolean },
  graphId: string,
  ids: readonly string[],
  exclude: readonly string[],
  size: number = LIMITS.lookupBatch,
): Promise<Set<string>> {
  const out = new Set<string>();
  if (q.foreignOnly || exclude.length <= size) {
    for (const batch of chunks(ids, size)) {
      const rows = await runRead(s, "kernel", Q_PROBE_LINK(q.cls, q.direction, q.foreignOnly), {
        ids: batch,
        graphId,
        exclude,
      });
      for (const r of rows) out.add(String(r.id));
    }
    return out;
  }
  for (const batch of chunks(ids, size)) {
    const left = new Map<string, number>();
    for (const r of await runRead(s, "kernel", Q_PROBE_LINK_COUNT(q.cls, q.direction, false), { ids: batch, graphId }))
      left.set(String(r.id), Number(r.n));
    const candidates = batch.filter((id) => (left.get(id) ?? 0) > 0);
    for (const retired of chunks(exclude, size)) {
      if (candidates.length === 0) break;
      const rows = await runRead(s, "kernel", Q_PROBE_LINK_COUNT(q.cls, q.direction, true), {
        ids: candidates,
        graphId,
        retired,
      });
      for (const r of rows) left.set(String(r.id), (left.get(String(r.id)) ?? 0) - Number(r.n));
    }
    for (const id of candidates) if ((left.get(id) ?? 0) > 0) out.add(id);
  }
  return out;
}

/** Ids of the shared evidence (tool runs, catalog entries) cited by earlier applied submissions of principal to graph. */
export async function priorSharedEvidence(s: Store, graphId: string, principal: string): Promise<Set<string>> {
  const rows = await runRead(s, "kernel", Q_PRIOR_SHARED_EVIDENCE, { graphId, principal });
  return new Set(rows.map((r) => String(r.id)));
}

export interface RealizerLink {
  /** The node the link goes to. */
  target_id: string;
  link_id: string;
  link_status: string | null;
  link_confidence: string | null;
  source_id: string;
}

/** The active implements links going to these nodes (TRIAGE-MAPS-BRIEF decision 1). */
export async function realizerLinks(s: Store, ids: readonly string[]): Promise<RealizerLink[]> {
  const out: RealizerLink[] = [];
  for (const batch of chunks([...new Set(ids)])) {
    for (const r of await runRead(s, "kernel", Q_REALIZER_LINKS, { ids: batch }))
      out.push({
        target_id: String(r.id),
        link_id: String(r.link_id),
        link_status: typeof r.link_status === "string" ? r.link_status : null,
        link_confidence: typeof r.link_confidence === "string" ? r.link_confidence : null,
        source_id: String(r.source_id),
      });
  }
  return out;
}

/** The active nodes that active implements links of these nodes go to. */
export async function realizedTargets(s: Store, ids: readonly string[]): Promise<string[]> {
  const out = new Set<string>();
  for (const batch of chunks([...new Set(ids)]))
    for (const r of await runRead(s, "kernel", Q_REALIZED_TARGETS, { ids: batch })) out.add(String(r.id));
  return [...out];
}

export interface EndpointFacts {
  natural_key: string;
  type: string;
  attributes: Record<string, AttrValue>;
}

/** Natural key, type and the given attributes of nodes, by id (absent attributes are left out). */
export async function endpointFacts(
  s: Store,
  ids: readonly string[],
  attrs: readonly string[],
  size: number = LIMITS.lookupBatch,
): Promise<Map<string, EndpointFacts>> {
  const out = new Map<string, EndpointFacts>();
  for (const batch of chunks(ids, size)) {
    for (const r of await runRead(s, "kernel", Q_ENDPOINT_FACTS, { ids: batch, attrs: [...attrs] })) {
      const vals = Array.isArray(r.vals) ? r.vals : [];
      const attributes: Record<string, AttrValue> = {};
      attrs.forEach((a, k) => {
        const v = vals[k];
        if (v !== null && v !== undefined) attributes[a] = v as AttrValue;
      });
      out.set(String(r.id), { natural_key: String(r.natural_key ?? ""), type: String(r.type ?? ""), attributes });
    }
  }
  return out;
}
