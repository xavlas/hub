// The bounded traversal of PILOT-BRIEF 3.3: from the file nodes of an executable, depends_on hops through the
// technical graph, one traverse call of depth 1 per node (a single deeper call spends its 500-element budget on the
// fan-out of the first hops). Include links are not followed: a pilot header pulls in the whole library through
// plsdll.h, so following imports reaches thousands of columns at depth 4 and would make every cited column look used.
// What is followed is executed code: calls, references, instantiations, inheritance, declared types, and the
// containment of the executable's own files (its classes and methods). One link of the data-access graph is followed
// too: descriptor_binding, from an operation of a DB class to the Pro*C function its JSON descriptor names
// (producers/descriptors), because the C++ data layer never calls a Pro*C function by name. It is a declaration of the
// descriptor, not a call read in the code; the path of a use found through it names the hop.
// With `implementations` (the chain gives it), a method of an interface also leads to the method of the same name of
// each class that implements the interface: the code calls the interface (a Spring service injected by its type),
// CodeGraph resolves the call to the interface's method, and only an implementation holds code. The hop is named
// implemented_by; it reads the implementing class's containment once.
import type { ElementView } from "@kanopai/server/contract";
import type { Hub } from "./hub.ts";
import type { Bridge } from "./members.ts";

/** Links followed out of every reached technical node. */
export const CALL_LINKS = [
  "calls",
  "references",
  "instantiates",
  "extends",
  "type_of",
  "returns",
  "overrides",
  "unresolved_calls",
  "descriptor_binding",
] as const;
/** The links of CALL_LINKS that live in the data-access graph (their ends are technical nodes). */
export const BINDING_LINKS = ["descriptor_binding"] as const;
/** Links followed out of the executable's own nodes only: what its files and classes contain. */
export const OWN_LINKS = ["contains", ...CALL_LINKS] as const;

/** Node types never expanded: an import statement, and the gap of a name CodeGraph could not resolve. */
const LEAVES = new Set(["import", "unresolved_reference", "parameter"]);

export interface Reached {
  id: string;
  key: string;
  type: string;
  /** Hops from the executable's file nodes (0 for those files). */
  depth: number;
  /** Key of the node it was first reached from, and the link type, or null for a start file. */
  parent: string | null;
  via: string | null;
  name: string;
  /** Path of the file that declares the node (the file itself for a file node). */
  file: string;
  startLine: number;
  endLine: number;
  gap: boolean;
  /** For a node reached through a member call: "path:line" of the member's declaration the hop rests on. */
  bridge?: string;
  /**
   * For the class (or header file) of a member's type reached through a call of an inherited method: the operation
   * called. Only its descriptor_binding links of that operation are followed, and its own access links are not uses.
   */
  bindingsOf?: string;
}

export interface Reach {
  /** Directory of the executable, for example "Executables_server/XPILCA05/". */
  dir: string;
  start: string[];
  nodes: Map<string, Reached>;
  /** Nodes whose hop was truncated by the traverse budget even after splitting it by link type. */
  truncated: string[];
  /** The node budget stopped the traversal before maxDepth. */
  exhausted: boolean;
  /** Deepest hop that reached a new node. */
  depthReached: number;
  /** Hypothesis links not followed (assertedOnly). */
  skippedHypothesis: number;
  calls: number;
  ms: number;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function num(v: unknown): number {
  return typeof v === "number" ? v : 0;
}

export function reachedOf(e: ElementView, depth: number, parent: string | null, via: string | null): Reached {
  const a = e.attributes;
  const file = e.type === "file" ? str(a.path) || e.natural_key.slice("file:".length) : str(a.file_path);
  return {
    id: e.id,
    key: e.natural_key,
    type: e.type,
    depth,
    parent,
    via,
    name: str(a.name) || str(a.reference_name) || e.label,
    file,
    startLine: num(a.start_line),
    endLine: num(a.end_line),
    gap: e.status === "gap",
  };
}

export interface ReachOptions {
  technicalGraph: string;
  maxDepth: number;
  maxNodes: number;
  concurrency: number;
  /** Follow only links whose status is asserted (or gap), never hypothesis links. */
  assertedOnly: boolean;
  /** Data-access graph of the descriptor_binding links; without it, the traversal stays in the technical graph. */
  dataAccessGraph?: string;
  /** Resolves a call through a member object that CodeGraph left unresolved (members.ts), when given. */
  resolveMember?: (caller: Reached, referenceName: string) => Promise<Bridge | null>;
  /** Interface key -> the classes that implement it (technical implements links), to follow a call into them. */
  implementations?: ReadonlyMap<string, readonly { id: string; key: string }[]>;
  /** Lines of the starts whose calls are not followed. */
  skippedLines?: SkippedLines;
}

/** Ranges "first-last" of lines of a start's code that do not run for the entry point (web_ui other_command_lines). */
export type SkippedLines = readonly string[];

/** Every occurrence of the link is on a skipped line. One that is not listed (sites is capped) may be elsewhere. */
export function skippedBy(attributes: Readonly<Record<string, unknown>>, skipped: SkippedLines): boolean {
  const sites = attributes.sites;
  if (skipped.length === 0 || !Array.isArray(sites) || sites.length === 0) return false;
  const occurrences = attributes.occurrences;
  if (typeof occurrences === "number" && occurrences > sites.length) return false;
  const ranges = skipped.map((r) => r.split("-").map(Number) as [number, number]);
  return sites.every((s) => {
    // "line:col" in the technical graph, "path:line" in the others.
    const line = Number(/^(\d+):\d+$/.exec(String(s))?.[1] ?? /:(\d+)$/.exec(String(s))?.[1] ?? Number.NaN);
    return ranges.some(([a, b]) => a <= line && line <= b);
  });
}

/** The interface key a method key belongs to: method:<path>#<pkg>::<Type>::<name> -> interface:<path>#<pkg>::<Type>. */
export function interfaceOfMethod(key: string): string | null {
  if (!key.startsWith("method:")) return null;
  const qn = key.replace(/~\d+$/, "");
  const cut = qn.lastIndexOf("::");
  return cut < 0 ? null : `interface:${qn.slice("method:".length, cut)}`;
}

/** Breadth-first, one depth-1 traverse per node, at most `concurrency` in flight; first reach wins (shortest depth). */
export async function reachFrom(
  hub: Hub,
  dir: string,
  starts: readonly ElementView[],
  o: ReachOptions,
): Promise<Reach> {
  const t0 = Date.now();
  const calls0 = hub.calls;
  const nodes = new Map<string, Reached>();
  const truncated: string[] = [];
  let frontier: Reached[] = [];
  for (const f of starts) {
    const r = reachedOf(f, 0, null, null);
    nodes.set(r.key, r);
    frontier.push(r);
  }
  let exhausted = false;
  let depthReached = 0;
  let skipped = 0;
  const bound = o.dataAccessGraph !== undefined;
  const graphs = bound ? [o.technicalGraph, o.dataAccessGraph as string] : [o.technicalGraph];
  const expand = async (n: Reached): Promise<Reached[]> => {
    const types: readonly string[] =
      n.bindingsOf !== undefined ? BINDING_LINKS : n.file.startsWith(dir) ? OWN_LINKS : CALL_LINKS;
    let hop = await hub.hop(n.id, graphs, types);
    if (hop.truncated && types.includes("contains")) {
      // A file or class with more than about 250 members: read containment and calls apart.
      const parts = await Promise.all([
        hub.hop(
          n.id,
          graphs,
          types.filter((t) => t === "contains"),
        ),
        hub.hop(
          n.id,
          graphs,
          types.filter((t) => t !== "contains"),
        ),
      ]);
      hop = {
        links: parts.flatMap((p) => p.links),
        nodes: parts.flatMap((p) => p.nodes),
        truncated: parts.some((p) => p.truncated),
      };
    }
    if (hop.truncated) truncated.push(n.key);
    const byId = new Map(hop.nodes.map((x) => [x.id, x]));
    const out: Reached[] = [];
    const iface = o.implementations === undefined ? null : interfaceOfMethod(n.key);
    for (const impl of iface === null ? [] : (o.implementations?.get(iface) ?? [])) {
      const members = await hub.hop(impl.id, [o.technicalGraph], ["contains"]);
      for (const m of members.nodes) {
        if (m.type === "method" && m.graph_id === o.technicalGraph && reachedOf(m, 0, null, null).name === n.name)
          out.push(reachedOf(m, n.depth + 1, n.key, "implemented_by"));
      }
    }
    for (const l of hop.links) {
      const target = l.target ? byId.get(l.target.id) : undefined;
      if (!target || target.graph_id !== o.technicalGraph) continue;
      // A call CodeGraph resolved by a weak name match is inference (hypothesis): a use found through it would rest
      // on a guess, so the traversal does not follow it (gaps, which carry Pro*C call names, are kept).
      if (o.assertedOnly && l.status === "hypothesis") {
        skipped++;
        continue;
      }
      if (n.depth === 0 && o.skippedLines && skippedBy(l.attributes, o.skippedLines)) continue;
      if (n.bindingsOf !== undefined && l.attributes.nom !== n.bindingsOf) continue;
      out.push(reachedOf(target, n.depth + 1, n.key, l.type));
      if (l.type === "unresolved_calls" && o.resolveMember) {
        const called = String(target.attributes.reference_name ?? target.label);
        const b = await o.resolveMember(n, called);
        for (const m of b?.nodes ?? [])
          out.push({ ...reachedOf(m, n.depth + 1, n.key, "member_call"), bridge: b?.citation as string });
        // Keyed by operation: the same class is reached again for another operation it inherits.
        const op = called.slice(called.search(/[A-Za-z_]\w*$/));
        for (const h of bound ? (b?.holders ?? []) : []) {
          const r = reachedOf(h, n.depth + 1, n.key, "member_type");
          out.push({ ...r, key: `${r.key}|${op}`, bridge: b?.citation as string, bindingsOf: op });
        }
      }
    }
    return out;
  };
  for (let depth = 1; depth <= o.maxDepth && frontier.length > 0 && !exhausted; depth++) {
    const work = frontier.filter((n) => !n.gap && !LEAVES.has(n.type));
    const found: Reached[][] = [];
    let next = 0;
    const worker = async () => {
      for (;;) {
        const i = next++;
        if (i >= work.length) return;
        found[i] = await expand(work[i] as Reached);
      }
    };
    await Promise.all(Array.from({ length: Math.min(o.concurrency, work.length) }, worker));
    const fresh: Reached[] = [];
    // Keep the order of the frontier so that the parent recorded for a node does not depend on call timing.
    for (const list of found) {
      for (const r of list ?? []) {
        if (nodes.has(r.key)) continue;
        if (nodes.size >= o.maxNodes) {
          exhausted = true;
          break;
        }
        nodes.set(r.key, r);
        fresh.push(r);
      }
    }
    if (fresh.length > 0) depthReached = depth;
    frontier = fresh;
  }
  return {
    dir,
    start: starts.map((s) => s.natural_key),
    nodes,
    truncated,
    exhausted,
    depthReached,
    skippedHypothesis: skipped,
    calls: hub.calls - calls0,
    ms: Date.now() - t0,
  };
}

/** The chain of node keys from a start file to this node (inclusive). */
export function pathTo(reach: Reach, key: string): string[] {
  const out: string[] = [];
  let k: string | null = key;
  while (k !== null && out.length <= 64) {
    out.push(k);
    k = reach.nodes.get(k)?.parent ?? null;
  }
  return out.reverse();
}

/** "XPilca05.cpp > main > CBatchTransfer::Traiter > DBPaiement::Lire": the short names of a path, for notes. */
export function pathNames(reach: Reach, key: string): string {
  return pathTo(reach, key)
    .map((k) => {
      const n = reach.nodes.get(k);
      if (!n) return k;
      const short = (c: string) => c.slice(c.lastIndexOf("/") + 1);
      if (n.bindingsOf !== undefined) {
        const cls = n.type === "file" ? short(n.file).replace(/\.h$/, "") : n.name;
        const decl = short((n.bridge ?? "").split(", ")[0] ?? "");
        return `${cls} (type of the variable declared at ${decl}; its descriptor binds ${n.bindingsOf})`;
      }
      if (n.type === "file") return short(n.file);
      const hash = n.key.indexOf("#");
      const name = hash >= 0 ? n.key.slice(hash + 1) : n.name;
      if (n.via === "descriptor_binding") return `${name} (Pro*C function its descriptor binds)`;
      if (!n.bridge) return name;
      const [decl, ...bases] = n.bridge.split(", ").map(short);
      const inherited = bases.length > 0 ? `, inherited from the base class at ${bases.join(", ")}` : "";
      return `${name} (call on a variable declared at ${decl}${inherited})`;
    })
    .join(" > ");
}
