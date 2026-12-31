// What the code reaches in the database, read once: the data_access links of part 1 (technical node or Pro*C file ->
// table, view, column, sequence, routine), the functions each Pro*C file defines, and the database links that carry a
// use one step further (a view column derived from a table column, a synonym, a routine body naming a table). Since
// data_access 1.4.0, the Spring Data links too: a call to a method a repository inherits (calls_repository) reaches
// the repository, which manages an entity (manages_entity), whose row_mapping gives the table.
import type { AttrValue, ElementView, EndpointView } from "@kanopai/server/contract";
import type { Hub } from "./hub.ts";
import type { Reach, Reached } from "./reach.ts";

export const ACCESS_LINKS = ["embedded_sql", "header_constant", "row_mapping"] as const;
/** Database links that carry a use: view column -> table column, synonym -> object, routine or view -> what it names. */
export const CARRY_LINKS = ["derived_column", "synonym_for", "references"] as const;
/** Spring Data links of data_access 1.4.0: both ends are technical nodes. */
export const REPOSITORY_LINKS = ["calls_repository", "manages_entity"] as const;

/** The elements of one type, or none when the graph's ontology version does not declare the type. */
export async function listIfDeclared(
  hub: Hub,
  graph: string,
  kind: "node" | "link",
  type: string,
): Promise<ElementView[]> {
  try {
    return await hub.list(graph, kind, type);
  } catch (e) {
    if (e instanceof Error && e.message.includes(`unknown ${kind} type "${type}"`)) return [];
    throw e;
  }
}

export interface Access {
  /** data_access link key (or database link key for a carried use). */
  link: string;
  type: string;
  source: EndpointView;
  target: EndpointView;
  attributes: Record<string, AttrValue>;
}

function add<K, V>(m: Map<K, V[]>, k: K, v: V): void {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

function accessOf(l: ElementView): Access | null {
  if (!l.source || !l.target) return null;
  return { link: l.natural_key, type: l.type, source: l.source, target: l.target, attributes: l.attributes };
}

export class AccessIndex {
  /** data_access links by source key (technical node or unindexed_file). */
  readonly bySource = new Map<string, Access[]>();
  /** Pro*C function name -> unindexed_file keys that define it. */
  readonly proFunctions = new Map<string, string[]>();
  /** Database links by source key (database graph). */
  readonly carried = new Map<string, Access[]>();
  /** calls_repository links by caller key, manages_entity links by repository key. */
  readonly repositoryCalls = new Map<string, Access[]>();
  readonly managed = new Map<string, Access[]>();
  readonly counts: Record<string, number> = {};

  constructor(
    accessLinks: readonly ElementView[],
    unindexedFiles: readonly ElementView[],
    carryLinks: readonly ElementView[],
    repositoryLinks: readonly ElementView[] = [],
  ) {
    for (const l of accessLinks) {
      const a = accessOf(l);
      if (!a) continue;
      add(this.bySource, a.source.natural_key, a);
      this.counts[l.type] = (this.counts[l.type] ?? 0) + 1;
    }
    for (const f of unindexedFiles) {
      const fns = f.attributes.functions;
      if (!Array.isArray(fns)) continue;
      for (const fn of fns) if (typeof fn === "string") add(this.proFunctions, fn, f.natural_key);
      this.counts.unindexed_file = (this.counts.unindexed_file ?? 0) + 1;
    }
    for (const l of carryLinks) {
      const a = accessOf(l);
      if (!a) continue;
      add(this.carried, a.source.natural_key, a);
      this.counts[l.type] = (this.counts[l.type] ?? 0) + 1;
    }
    for (const l of repositoryLinks) {
      const a = accessOf(l);
      if (!a) continue;
      add(l.type === "manages_entity" ? this.managed : this.repositoryCalls, a.source.natural_key, a);
      this.counts[l.type] = (this.counts[l.type] ?? 0) + 1;
    }
  }
}

export async function loadAccessIndex(
  hub: Hub,
  graphs: { dataAccess: string; database: readonly string[] },
  log: (m: string) => void = () => {},
): Promise<AccessIndex> {
  const access: ElementView[] = [];
  for (const t of ACCESS_LINKS) access.push(...(await hub.list(graphs.dataAccess, "link", t)));
  const files = await hub.list(graphs.dataAccess, "node", "unindexed_file");
  const carry: ElementView[] = [];
  for (const g of graphs.database) for (const t of CARRY_LINKS) carry.push(...(await hub.list(g, "link", t)));
  const repositories: ElementView[] = [];
  for (const t of REPOSITORY_LINKS) repositories.push(...(await listIfDeclared(hub, graphs.dataAccess, "link", t)));
  const index = new AccessIndex(access, files, carry, repositories);
  log(
    `access index: ${Object.entries(index.counts)
      .map(([k, v]) => `${k} ${v}`)
      .join(", ")}`,
  );
  return index;
}

const ROUTINES = new Set(["procedure", "function", "package", "package_body", "trigger"]);
const RELATIONS = new Set(["table", "view", "materialized_view", "synonym"]);

export function carries(c: Access): boolean {
  if (c.type !== "references") return true;
  if (ROUTINES.has(c.source.type)) return true;
  return RELATIONS.has(c.source.type) && RELATIONS.has(c.target.type);
}

/** How a database node is used by the code of an executable. */
export interface Use {
  /** Database node key (table:T, column:T.C, view:V, sequence:S, procedure:P.N...). */
  target: string;
  targetType: string;
  /** The node that holds the use and that the code evidence targets: a technical node, or a Pro*C unindexed_file. */
  holder: { key: string; graph: string; type: string };
  /** Hops from the executable's file nodes to the technical node that leads to the use. */
  depth: number;
  /** Technical node reached by the traversal that leads to the use (the holder, or the caller of a Pro*C function). */
  reached: string;
  how: "embedded_sql" | "header_constant" | "row_mapping" | "proc_function" | "calls_repository" | "text";
  /** Nodes between the holder and the target, with the link that reaches each (repository, then entity class). */
  steps?: { key: string; via: string }[];
  /** "path:line" of the occurrence. */
  citation: string;
  /** The access link that names the target, or the chain through the database graph. */
  links: string[];
  /** Pro*C function called, for proc_function. */
  fn?: string;
  /** Database node the code names when the use is carried to this target (a view column, a synonym, a routine). */
  carriedFrom?: string;
  /** For a relation: the column of it that the code names. */
  viaColumn?: string;
  /** SQL operations of the statement (embedded_sql). */
  operations?: string[];
  /** For a text use: the text matched, and the line where the same code names the relation. */
  matched?: string;
  relationLine?: number;
}

function citationOf(a: Access, fallbackFile: string): string {
  const sites = a.attributes.sites;
  if (Array.isArray(sites) && typeof sites[0] === "string") return sites[0];
  const line = a.attributes.first_line;
  return typeof line === "number" ? `${fallbackFile}:${line}` : fallbackFile;
}

/**
 * Every database node the reached code uses, shallowest first: the access links of reached technical nodes, the
 * embedded SQL of the Pro*C functions the reached code calls by name (CodeGraph indexes no .pc file, so such a call is
 * an unresolved_calls gap or a call to the prototype in a PC*.h header), then one step through the database graph.
 */
export function usesOf(reach: Reach, index: AccessIndex, dataAccessGraph: string): Map<string, Use[]> {
  const uses = new Map<string, Use[]>();
  const reached = [...reach.nodes.values()].sort((a, b) => a.depth - b.depth || (a.key < b.key ? -1 : 1));
  const direct = (n: Reached, a: Access, holder: Use["holder"], how: Use["how"], fn?: string) => {
    const u: Use = {
      target: a.target.natural_key,
      targetType: a.target.type,
      holder,
      depth: n.depth,
      reached: n.key,
      how,
      citation: citationOf(a, n.file),
      links: [a.link],
      ...(fn === undefined ? {} : { fn }),
      ...(Array.isArray(a.attributes.operations) ? { operations: a.attributes.operations.map(String) } : {}),
    };
    add(uses, u.target, u);
  };
  for (const n of reached) {
    // A class reached only to follow its descriptor bindings is not code the executable runs.
    if (!n.gap && n.bindingsOf === undefined) {
      for (const a of index.bySource.get(n.key) ?? []) {
        if (a.source.graph_id === dataAccessGraph) continue;
        direct(n, a, { key: n.key, graph: a.source.graph_id, type: n.type }, a.type as Use["how"]);
      }
    }
    // A call to a method a Spring Data repository inherits: the repository, its entity, the entity's table.
    if (!n.gap) {
      for (const call of index.repositoryCalls.get(n.key) ?? []) {
        for (const m of index.managed.get(call.target.natural_key) ?? []) {
          for (const r of index.bySource.get(m.target.natural_key) ?? []) {
            if (r.type !== "row_mapping" || r.target.type === "column" || r.target.type === "sequence") continue;
            const ops = call.attributes.operations;
            add(uses, r.target.natural_key, {
              target: r.target.natural_key,
              targetType: r.target.type,
              holder: { key: n.key, graph: call.source.graph_id, type: n.type },
              depth: n.depth,
              reached: n.key,
              how: "calls_repository",
              citation: citationOf(call, n.file),
              links: [call.link, m.link, r.link],
              steps: [
                { key: call.target.natural_key, via: "calls_repository" },
                { key: m.target.natural_key, via: "manages_entity" },
              ],
              ...(Array.isArray(ops) ? { operations: ops.map(String) } : {}),
            });
          }
        }
      }
    }
    const fn = n.type === "unresolved_reference" || n.type === "function" ? n.name.replace(/^.*::/, "") : "";
    if (fn === "") continue;
    for (const file of index.proFunctions.get(fn) ?? []) {
      for (const a of index.bySource.get(file) ?? []) {
        if (a.type !== "embedded_sql") continue;
        const fns = a.attributes.functions;
        if (Array.isArray(fns) && !(fns as readonly unknown[]).includes(fn)) continue;
        direct(n, a, { key: file, graph: dataAccessGraph, type: "unindexed_file" }, "proc_function", fn);
      }
    }
  }
  // One step through the database graph, from what the code names to what it is made of: a view column to the table
  // column it is derived from, a synonym to its object, a view to the relations its query names, a routine the code
  // calls to everything its body names. A view's query naming a column says nothing of the columns the code reads
  // from the view, so that one is not carried.
  for (const [target, list] of [...uses]) {
    for (const c of index.carried.get(target) ?? []) {
      if (!carries(c)) continue;
      for (const u of list) {
        add(uses, c.target.natural_key, {
          ...u,
          target: c.target.natural_key,
          targetType: c.target.type,
          links: [...u.links, c.link],
          carriedFrom: target,
        });
      }
    }
  }
  for (const list of uses.values())
    list.sort((a, b) => a.depth - b.depth || (a.carriedFrom ? 1 : 0) - (b.carriedFrom ? 1 : 0));
  return uses;
}
