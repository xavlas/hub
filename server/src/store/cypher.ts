// Static Cypher per relation class. Cypher cannot parameterize a relationship type, so every query that names one
// is built once at load time from REL_TYPE and selected by class; no relationship type ever comes from input.
import { REL_TYPE, RELATION_CLASSES, type RelationClass } from "../contract/index.ts";

export type PerClass = Readonly<Record<RelationClass, string>>;

export function perClass(build: (relType: string, cls: RelationClass) => string): PerClass {
  const out = {} as Record<RelationClass, string>;
  for (const c of RELATION_CLASSES) out[c] = build(REL_TYPE[c], c);
  return Object.freeze(out);
}

export function isRelationClass(value: unknown): value is RelationClass {
  return typeof value === "string" && (RELATION_CLASSES as readonly string[]).includes(value);
}

export function forClass(queries: PerClass, cls: RelationClass): string {
  if (!isRelationClass(cls)) throw new Error(`unknown relation class: ${String(cls)}`);
  return queries[cls];
}

/** `CONTAINS|PRECEDES|...`: the ten relationship types, the only ones the kernel follows. */
export const ALL_REL_TYPES = RELATION_CLASSES.map((c) => REL_TYPE[c]).join("|");

/** Relation class of a kernel link id `l-<class>-<hex>`, or null (M1 classOfLinkId, kept local to M3). */
export function classOfId(id: string): RelationClass | null {
  if (!id.startsWith("l-")) return null;
  for (const c of RELATION_CLASSES) {
    if (id.startsWith(`l-${c}-`)) return c;
  }
  return null;
}

/** Splits ids into node ids and link ids by class; other ids are dropped. */
export function groupIds(ids: readonly string[]): { nodes: string[]; links: Map<RelationClass, string[]> } {
  const nodes: string[] = [];
  const links = new Map<RelationClass, string[]>();
  for (const id of ids) {
    if (id.startsWith("n-")) {
      nodes.push(id);
      continue;
    }
    const c = classOfId(id);
    if (c === null) continue;
    const list = links.get(c);
    if (list === undefined) links.set(c, [id]);
    else list.push(id);
  }
  return { nodes, links };
}

export function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
