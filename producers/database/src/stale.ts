// Which graphs to read again after this one (docs/READER-REPLAY-BRIEF.md, section 2). The code reader keeps every name
// it did not find in the database graphs as an unresolved_object, or points at the undefined_object the schema graph
// holds; its links do not move when a later reading of the schema defines the name. This compares the two and says so; it writes nothing.
import type { DeltaItem } from "@kanopai/server/contract";
import type { McpCallClient } from "./client.ts";

/** What the code reader looked for (expected_kind of its unresolved_object), by the type of what now has the name. */
const KIND_OF: Readonly<Record<string, string>> = {
  table: "relation",
  view: "relation",
  materialized_view: "relation",
  column: "column",
  sequence: "sequence",
  procedure: "routine",
  function: "routine",
  package: "routine",
};
const KINDS = new Set(Object.values(KIND_OF));
const SHOWN = 10;

export interface Stale {
  graph: string;
  /** Names the code keeps as unknown and the schema defines, sorted. */
  names: string[];
}

/** The names a delta defines, each with its kinds: PAYMENT, PAYMENT.AMOUNT, PKG_PAY.CLOSE. A declared gap defines none. */
export type Defined = ReadonlyMap<string, ReadonlySet<string>>;

export async function definedNames(items: AsyncIterable<DeltaItem> | Iterable<DeltaItem>): Promise<Defined> {
  const names = new Map<string, Set<string>>();
  const add = (key: string, kind: string) => {
    // A public synonym is used without its owner; an overload (~2) has the name of the first.
    const name = key
      .slice(key.indexOf(":") + 1)
      .replace(/^PUBLIC\./, "")
      .replace(/~\d+$/, "");
    names.set(name, (names.get(name) ?? new Set()).add(kind));
  };
  const kindOfKey = new Map<string, string>();
  for await (const i of items) {
    if (i.op === "upsert_node") {
      const kind = i.gap === undefined ? KIND_OF[i.type ?? ""] : undefined;
      if (kind === undefined) continue;
      kindOfKey.set(i.key, kind);
      add(i.key, kind);
    } else if (i.op === "upsert_link" && i.type === "synonym_for" && "key" in i.source && "key" in i.target) {
      // A synonym is what it stands for; the nodes of a delta come before its links.
      const kind = kindOfKey.get(i.target.key);
      if (kind !== undefined) add(i.source.key, kind);
    }
  }
  return names;
}

type Page<T> = { items: T[]; next_cursor?: string | null };

async function all<T>(read: (cursor: { cursor?: string }) => Promise<Page<T>>): Promise<T[]> {
  const out: T[] = [];
  let next: { cursor?: string } | null = {};
  while (next !== null) {
    const page: Page<T> = await read(next);
    out.push(...page.items);
    next = page.next_cursor ? { cursor: page.next_cursor } : null;
  }
  return out;
}

/** graph: the one this schema is written to, whose undefined_object names other graphs may point at. */
export async function staleGraphs(
  client: McpCallClient,
  app: string,
  graph: string,
  defined: Defined,
): Promise<Stale[]> {
  const found = new Map<string, Set<string>>();
  const keep = (g: string, name: string) => found.set(g, (found.get(g) ?? new Set()).add(name));
  const unknownIn = async (g: string, type: string): Promise<{ key: string; name: string }[]> => {
    const nodes = await all((c) => client.call("find_elements", { graph_id: g, kind: "node", type, limit: 200, ...c }));
    return nodes
      .map((e) => ({
        key: e.natural_key,
        name: e.natural_key.slice(e.natural_key.indexOf(":") + 1).toUpperCase(),
        // Said by the code reader only: a type or a function of the name does not answer a query on a table.
        expected: e.attributes?.expected_kind,
      }))
      .filter((e) => {
        const kinds = defined.get(e.name);
        return (
          kinds !== undefined && (typeof e.expected !== "string" || !KINDS.has(e.expected) || kinds.has(e.expected))
        );
      });
  };
  const code = await all((c) =>
    client.call("list_graphs", { anchor_id: `application:${app}`, ontology: "data_access", limit: 100, ...c }),
  );
  for (const g of code) for (const e of await unknownIn(g.id, "unresolved_object")) keep(g.id, e.name);
  const own = await all((c) =>
    client.call("list_graphs", { anchor_id: `application:${app}`, ontology: "database", limit: 100, ...c }),
  );
  if (own.some((g) => g.id === graph))
    for (const e of await unknownIn(graph, "undefined_object")) {
      const at = await client.call("get_element", { ref: { key: e.key, graph }, include_links_summary: true });
      for (const l of at.links_summary ?? [])
        if (l.direction === "in" && l.graph_id !== graph) keep(l.graph_id, e.name);
    }
  return [...found].sort(([a], [b]) => (a < b ? -1 : 1)).map(([g, names]) => ({ graph: g, names: [...names].sort() }));
}

export function staleLines(stale: readonly Stale[]): string[] {
  if (stale.length === 0)
    return ["graphs to read again: none, no name the code left unknown is defined by this schema"];
  return stale.map((s) => {
    const more = s.names.length > SHOWN ? `, and ${s.names.length - SHOWN} more` : "";
    return `graph to read again once this one is applied: ${s.graph} keeps as unknown ${s.names.length === 1 ? "a name" : `${s.names.length} names`} that this schema defines (${s.names.slice(0, SHOWN).join(", ")}${more})`;
  });
}
