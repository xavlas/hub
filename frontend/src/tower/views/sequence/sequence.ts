// The sequence of a journey (VIEWS-BRIEF 8.3 and 8.4, « Séquence »), computed on screen from the rows of
// view:remote_sequence (a platform of applications) or view:code_sequence (a monolith): who calls whom, in the order
// the hub holds (the first line of each call along the path from the entry method), nested, at three levels
// (applications, components, classes). Pure functions; SequenceDrawing draws what they return.
import type { ViewCell, ViewElementRef } from "@kanopai/server/contract";
import type { ViewResult } from "../../api/mcp.ts";
import { isRef } from "../cells.ts";
import { componentOf, type DeclaredComponent, fileOfKey } from "../components.ts";

export type SequenceLevelWord = "hypothesis" | "asserted" | "confirmed";

/** One row of view:remote_sequence or view:code_sequence (both return these columns). */
export interface SequenceRow {
  /** first_line of every hop from the entry method; [] for the hop into the entry. */
  order_key: number[];
  depth: number;
  caller: ViewElementRef;
  callee: ViewElementRef;
  /** routes_to | calls_remote | code_implements | calls */
  link: string;
  caller_part: string | null;
  callee_part: string | null;
  caller_file: string | null;
  callee_file: string | null;
  /** An entry point's handler, "pkg.Class::method". */
  callee_handler: string | null;
  line: number | null;
  sites: string[] | null;
  services: string[] | null;
  level: SequenceLevelWord;
  /** The kind of the entry point the sequence starts from (view:code_sequence); null when the hub does not say. */
  entry_kind: string | null;
}

const str = (v: ViewCell | undefined): string | null => (typeof v === "string" ? v : null);
const strings = (v: ViewCell | undefined): string[] | null =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null;
const LEVELS: readonly string[] = ["hypothesis", "asserted", "confirmed"];

/** The rows of a sequence view, or null when a required column is missing (the rows are then not a sequence). */
export function readSequenceRows(result: Pick<ViewResult, "columns" | "rows">): SequenceRow[] | null {
  const need = ["order_key", "caller", "callee", "link"];
  if (!need.every((c) => result.columns.includes(c))) return null;
  const at = (name: string) => result.columns.indexOf(name);
  const cell = (row: ViewCell[], name: string): ViewCell | undefined => {
    const i = at(name);
    return i < 0 ? undefined : row[i];
  };
  const out: SequenceRow[] = [];
  for (const r of result.rows) {
    const caller = cell(r, "caller");
    const callee = cell(r, "callee");
    if (caller === undefined || callee === undefined || !isRef(caller) || !isRef(callee)) continue;
    const key = cell(r, "order_key");
    const order_key = Array.isArray(key) ? key.map((x) => (typeof x === "number" ? x : 0)) : [];
    const depth = cell(r, "depth");
    const line = cell(r, "line");
    const level = str(cell(r, "level"));
    out.push({
      order_key,
      depth: typeof depth === "number" ? depth : order_key.length,
      caller,
      callee,
      link: str(cell(r, "link")) ?? "calls",
      caller_part: str(cell(r, "caller_part")),
      callee_part: str(cell(r, "callee_part")),
      caller_file: str(cell(r, "caller_file")),
      callee_file: str(cell(r, "callee_file")),
      callee_handler: str(cell(r, "callee_handler")),
      line: typeof line === "number" ? line : null,
      sites: strings(cell(r, "sites")),
      services: strings(cell(r, "services")),
      level: level !== null && LEVELS.includes(level) ? (level as SequenceLevelWord) : "asserted",
      entry_kind: str(cell(r, "entry_kind")),
    });
  }
  return out;
}

/** What starts a sequence, by the kind of its entry point: a desktop screen sends no HTTP request. */
export function startWords(kind: string | null): { from: string; one: string } {
  return kind === "windows_command" ? { from: "écran", one: "action" } : { from: "navigateur", one: "requête" };
}

// ---------------------------------------------------------------------------------------------------------------
// The tree of hops

/**
 * A call declared outside the calling method: its sites are "path:line" (a service ECA in secas.xml), where a call
 * written in the method has "line:column". Only a `calls` link counts: a calls_remote link names its file too.
 */
export function declaredOutside(row: Pick<SequenceRow, "link" | "sites">): boolean {
  if (row.link !== "calls" || row.sites === null || row.sites.length === 0) return false;
  return row.sites.every((s) => !/^\d+:\d+$/.test(s));
}

/** Far beyond any line of a method: a call declared outside it sorts after every sibling written in it. */
const AFTER = 1e9;

export interface Hop {
  row: SequenceRow;
  /** Position in the rows as given. */
  index: number;
  parent: Hop | null;
  children: Hop[];
  /** The key it sorts by among its siblings (its own part of order_key, moved after them when declared outside). */
  own: number[];
  outside: boolean;
}

const prefixOf = (p: readonly number[], k: readonly number[]) => p.length < k.length && p.every((v, i) => k[i] === v);

function compareKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const d = (a[i] as number) - (b[i] as number);
    if (d !== 0) return d;
  }
  return a.length - b.length;
}

/**
 * The rows as a tree: a row's parent is the row with the longest order_key that is a prefix of its own (the one whose
 * callee is its caller when several share that key), its siblings ordered by the key, a call declared outside its
 * method after the others in the order of its line. Returns the roots, in order.
 */
export function hopTree(rows: readonly SequenceRow[]): Hop[] {
  const hops: Hop[] = rows.map((row, index) => ({
    row,
    index,
    parent: null,
    children: [],
    own: row.order_key,
    outside: declaredOutside(row),
  }));
  const sorted = [...hops].sort((a, b) => compareKeys(a.row.order_key, b.row.order_key) || a.index - b.index);
  const byKey = new Map<string, Hop[]>();
  const roots: Hop[] = [];
  for (const h of sorted) {
    const k = h.row.order_key;
    let parent: Hop | null = null;
    for (let n = k.length - 1; n >= 0 && parent === null; n--) {
      const same = byKey.get(k.slice(0, n).join(","));
      if (same === undefined) continue;
      const p = same.filter((c) => prefixOf(c.row.order_key, k));
      if (p.length === 0) continue;
      parent = p.find((c) => c.row.callee.natural_key === h.row.caller.natural_key) ?? (p[p.length - 1] as Hop);
    }
    h.parent = parent;
    const own = parent === null ? k : k.slice(parent.row.order_key.length);
    h.own = h.outside ? [AFTER + (own[own.length - 1] ?? h.row.line ?? 0)] : own;
    if (parent === null) roots.push(h);
    else parent.children.push(h);
    const key = k.join(",");
    byKey.set(key, [...(byKey.get(key) ?? []), h]);
  }
  const order = (list: Hop[]) => {
    list.sort((a, b) => compareKeys(a.own, b.own) || a.index - b.index);
    for (const h of list) order(h.children);
  };
  order(roots);
  return roots;
}

/** The hops in the order of the sequence (depth first). */
export function walk(roots: readonly Hop[]): Hop[] {
  const out: Hop[] = [];
  const visit = (h: Hop) => {
    out.push(h);
    for (const c of h.children) visit(c);
  };
  for (const r of roots) visit(r);
  return out;
}

/** The sort key of a hop from the entry, as the screen orders it (order_key with calls declared outside moved last). */
export function orderKey(hop: Hop): number[] {
  const out: number[] = [];
  for (let h: Hop | null = hop; h !== null; h = h.parent) out.unshift(...h.own);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Names read from the keys

/** method:<file>#pkg::Class::method → { cls: "Class", method: "method" }; an overload's "~1" is kept as the hub has it. */
export function methodOf(key: string): { cls: string; method: string } | null {
  if (!key.startsWith("method:")) return null;
  const hash = key.indexOf("#");
  const q = hash < 0 ? key.slice(7) : key.slice(hash + 1);
  const parts = q.split("::");
  const method = parts[parts.length - 1] ?? q;
  let cls = parts.length >= 2 ? (parts[parts.length - 2] as string) : "";
  if (cls === "") {
    const file = fileOfKey(key) ?? "";
    cls = (file.split("/").pop() ?? "").replace(/\.[^.]+$/, "");
  }
  return { cls, method };
}

/** "pkg.Class::method" (an entry point's handler) → { cls, method }. */
export function handlerOf(handler: string | null): { cls: string; method: string } | null {
  if (handler === null || handler === "") return null;
  const [left, method = ""] = handler.split("::");
  const cls = (left ?? "").split(".").pop() ?? "";
  return cls === "" ? null : { cls, method };
}

/** entry_point:POST:/api/v1/x → { verb: "POST", path: "/api/v1/x" }; "ANY" says nothing and is left out. */
export function entryOf(ref: Pick<ViewElementRef, "natural_key" | "label">): { verb: string | null; path: string } {
  const m = /^entry_point:([^:]+):(.*)$/.exec(ref.natural_key);
  if (m === null) return { verb: null, path: ref.label || ref.natural_key };
  const verb = m[1] as string;
  return { verb: verb === "ANY" ? null : verb, path: m[2] as string };
}

/** The last segment of a path that is not a parameter: « preserve », « processorder ». */
export function lastSegment(path: string): string {
  const segs = path.split("/").filter((s) => s !== "" && !s.startsWith("{") && s !== "**" && s !== "*");
  return segs[segs.length - 1] ?? path;
}

const isEntry = (ref: ViewElementRef) => ref.type === "entry_point" || ref.natural_key.startsWith("entry_point:");

// ---------------------------------------------------------------------------------------------------------------
// The sequence at one level

export type Level = "parts" | "components" | "classes";

export interface Participant {
  key: string;
  label: string;
  /** The application or component a class sits in (classes level); null otherwise. */
  group: string | null;
  kind: "part" | "component" | "class" | "route" | "request";
  /** What a "request" lifeline is: « requête », « action ». */
  tag?: string;
  /** The component every other one calls (drawn dashed, at the right). */
  shared: boolean;
}

export interface MessageLabel {
  /** Quiet word before the call: « service », « requête ». */
  pre: string;
  /** The call itself, in ink. */
  verb: string;
  /** Quiet rest: « → createOrder », a path. */
  rest: string;
  /** « · après storeOrder ». */
  tail: string;
}

export interface Message {
  /** 1-based number shown on the drawing. */
  n: number;
  from: string;
  to: string;
  /** The rows it stands for: one, or the calls it groups. */
  rows: SequenceRow[];
  parent: number | null;
  depth: number;
  /** Index of its last descendant (itself when it has none). */
  end: number;
  label: MessageLabel;
  hypothesis: boolean;
  /** A call into the shared component (components level: drawn in grey with its count). */
  shared: boolean;
  /** Declared outside the calling method (a service launched after another): dotted. */
  outside: boolean;
  self: boolean;
}

export interface Activation {
  participant: string;
  from: number;
  to: number;
  /** Bars already open on that lifeline: each nested one is shifted by 4 px. */
  nest: number;
}

export interface SharedCount {
  from: string;
  count: number;
}

export interface Sequence {
  level: Level;
  participants: Participant[];
  messages: Message[];
  activations: Activation[];
  /** Messages of the classes level beyond the cap, not drawn. */
  hidden: number;
  /** Calls into the shared component, by calling component: the same rows at every level. */
  sharedCalls: SharedCount[];
  sharedTotal: number;
}

export interface SequenceContext {
  /** Declared components of a monolith; null on a platform of applications. */
  components: readonly DeclaredComponent[] | null;
  /** The shared component (sharedOf), or null. */
  shared: string | null;
}

/** At most this many messages at the classes level of a monolith; the rest is counted under the drawing. */
export const CLASS_CAP = 60;

/** What a component lifeline is called when a file sits under no declared component. */
export const OUTSIDE = "hors des composants déclarés";

const fileOf = (ref: ViewElementRef, file: string | null) => file ?? fileOfKey(ref.natural_key);

function componentEnds(row: SequenceRow, components: readonly DeclaredComponent[]): [string, string] {
  const a = componentOf(fileOf(row.caller, row.caller_file), components) ?? OUTSIDE;
  const b = componentOf(fileOf(row.callee, row.callee_file), components) ?? OUTSIDE;
  return [a, b];
}

/**
 * The tree, with the shared component not entered: a call into it is kept (it is counted), what it calls in turn is
 * dropped. Every level reads the same pruned tree, so their counts agree.
 */
function prunedTree(rows: readonly SequenceRow[], ctx: SequenceContext): Hop[] {
  const roots = hopTree(rows);
  if (ctx.components === null || ctx.shared === null) return roots;
  const comps = ctx.components;
  const prune = (h: Hop) => {
    const [, to] = componentEnds(h.row, comps);
    if (to === ctx.shared) h.children = [];
    for (const c of h.children) prune(c);
  };
  for (const r of roots) prune(r);
  return roots;
}

/** Calls into the shared component, by calling component, the most first. */
function sharedCallsOf(hops: readonly Hop[], ctx: SequenceContext): SharedCount[] {
  if (ctx.components === null || ctx.shared === null) return [];
  const counts = new Map<string, number>();
  for (const h of hops) {
    const [from, to] = componentEnds(h.row, ctx.components);
    if (to !== ctx.shared || from === ctx.shared) continue;
    counts.set(from, (counts.get(from) ?? 0) + 1);
  }
  return [...counts]
    .map(([from, count]) => ({ from, count }))
    .sort((a, b) => b.count - a.count || (a.from < b.from ? -1 : 1));
}

interface Ends {
  from: Participant;
  to: Participant;
}

/** The two participants of a row at a level. */
function endsAt(row: SequenceRow, level: Level, ctx: SequenceContext): Ends {
  const comps = ctx.components;
  if (level === "parts") {
    const a = row.caller_part ?? "?";
    const b = row.callee_part ?? "?";
    return {
      from: { key: a, label: a, group: null, kind: "part", shared: false },
      to: { key: b, label: b, group: null, kind: "part", shared: false },
    };
  }
  if (level === "components" && comps !== null) {
    const [a, b] = componentEnds(row, comps);
    return {
      from: { key: a, label: a, group: null, kind: "component", shared: a === ctx.shared },
      to: { key: b, label: b, group: null, kind: "component", shared: b === ctx.shared },
    };
  }
  // classes: grouped under their component on a monolith, under their application otherwise
  const groupOf = (ref: ViewElementRef, file: string | null, part: string | null) =>
    comps !== null ? (componentOf(fileOf(ref, file), comps) ?? OUTSIDE) : (part ?? "?");
  const side = (
    ref: ViewElementRef,
    file: string | null,
    part: string | null,
    handler: string | null,
    caller: boolean,
  ): Participant => {
    const group = groupOf(ref, file, part);
    if (isEntry(ref)) {
      const h = caller ? null : handlerOf(handler);
      if (h !== null) return { key: `${group}\u0000${h.cls}`, label: h.cls, group, kind: "class", shared: false };
      // the hop into the entry: a gateway's route on a platform, what the user does on a monolith
      if (comps !== null)
        return {
          key: "\u0000request",
          label: startWords(row.entry_kind).from,
          tag: startWords(row.entry_kind).one,
          group: null,
          kind: "request",
          shared: false,
        };
      return { key: `${group}\u0000\u0000route`, label: "route", group, kind: "route", shared: false };
    }
    const m = methodOf(ref.natural_key);
    const cls = m?.cls ?? ref.label;
    return { key: `${group}\u0000${cls}`, label: cls, group, kind: "class", shared: group === ctx.shared };
  };
  return {
    from: side(row.caller, row.caller_file, row.caller_part, null, true),
    to: side(row.callee, row.callee_file, row.callee_part, row.callee_handler, false),
  };
}

const methodName = (ref: ViewElementRef, handler: string | null): string => {
  if (isEntry(ref)) return handlerOf(handler)?.method ?? lastSegment(entryOf(ref).path);
  return methodOf(ref.natural_key)?.method ?? ref.label;
};

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

function labelOf(rows: readonly SequenceRow[], hop: Hop, level: Level, count: number): MessageLabel {
  const row = rows[0] as SequenceRow;
  const none = { pre: "", verb: "", rest: "", tail: "" };
  if (level === "components") return { ...none, verb: plural(count, "appel", "appels") };
  if (row.link === "routes_to" || row.link === "calls_remote") {
    const e = entryOf(row.callee);
    if (level === "parts") return { ...none, verb: e.verb ?? "", rest: `${e.verb === null ? "" : " "}${e.path}` };
    const from = row.link === "routes_to" ? "route" : methodName(row.caller, null);
    return { ...none, verb: from, rest: ` → ${methodName(row.callee, row.callee_handler)}` };
  }
  if (row.link === "code_implements") {
    const e = entryOf(row.caller);
    return {
      pre: `${startWords(row.entry_kind).one} `,
      verb: lastSegment(e.path),
      rest: ` → ${methodName(row.callee, null)}`,
      tail: "",
    };
  }
  const service = row.services?.[0];
  if (service !== undefined) {
    const m = methodName(row.callee, null);
    const after = hop.outside ? (hop.parent?.row.services?.[0] ?? methodName(row.caller, null)) : null;
    return {
      pre: "service ",
      verb: service,
      rest: m.replace(/~\d+$/, "") === service ? "" : ` → ${m}`,
      tail: after === null ? "" : ` · après ${after}`,
    };
  }
  if (level === "parts") {
    const e = isEntry(row.callee) ? entryOf(row.callee) : null;
    if (e !== null) return { ...none, verb: e.verb ?? "", rest: `${e.verb === null ? "" : " "}${e.path}` };
  }
  const names: string[] = [];
  for (const r of rows) {
    const m = methodName(r.callee, r.callee_handler);
    if (!names.includes(m)) names.push(m);
  }
  const shown = names.length > 4 ? [...names.slice(0, 3), `+ ${names.length - 3} autres`] : names;
  const times = rows.length > names.length ? ` × ${rows.length}` : "";
  return { ...none, verb: shown.join(" · "), rest: times };
}

const levelOfRows = (rows: readonly SequenceRow[]) => rows.every((r) => r.level === "hypothesis");

/**
 * The sequence at one level. A message is a hop whose two participants differ (at the classes level of a monolith a
 * kept call to the same class is drawn as a loop, as on the accepted artboard); its parent is the nearest message
 * above it in the tree; lifelines come in order of first appearance, classes grouped under their application or
 * component, the shared component last. Components level: the calls of one component to another under one message are
 * counted on one arrow. Classes level of a monolith: a call is kept when it crosses a component (into the shared one
 * aside), goes through the service engine, or leads to such a call; consecutive calls of one method to one other
 * class make one message « × n », also when each of them goes on to make the same calls (a run of setters that all
 * mark their object as changed): those are then drawn once, « × n » too.
 */
export function sequenceOf(rows: readonly SequenceRow[], level: Level, ctx: SequenceContext): Sequence {
  const roots = prunedTree(rows, ctx);
  const hops = walk(roots);
  const sharedCalls = sharedCallsOf(hops, ctx);
  const sharedTotal = sharedCalls.reduce((s, c) => s + c.count, 0);
  const comps = ctx.components;

  // which hops make a message, before grouping
  const keep = new Set<Hop>();
  if (level === "classes" && comps !== null) {
    const crosses = (h: Hop) => {
      if (h.parent === null) return true;
      const [a, b] = componentEnds(h.row, comps);
      return (a !== b && b !== ctx.shared) || (h.row.services !== null && h.row.services.length > 0);
    };
    const mark = (h: Hop): boolean => {
      let any = false;
      for (const c of h.children) any = mark(c) || any;
      const [, to] = componentEnds(h.row, comps);
      const kept = to !== ctx.shared && (crosses(h) || any);
      if (kept) keep.add(h);
      return kept;
    };
    for (const r of roots) mark(r);
  } else {
    for (const h of hops) {
      const e = endsAt(h.row, level, ctx);
      if (e.from.key !== e.to.key) keep.add(h);
    }
  }

  const participants: Participant[] = [];
  const seen = new Set<string>();
  const meet = (p: Participant) => {
    if (seen.has(p.key)) return;
    seen.add(p.key);
    participants.push(p);
  };

  interface Draft {
    hop: Hop;
    rows: SequenceRow[];
    from: Participant;
    to: Participant;
    parent: Draft | null;
    depth: number;
  }
  const drafts: Draft[] = [];
  const draftOf = new Map<Hop, Draft>();
  const lastUnder = new Map<Draft | null, Draft>();
  // the messages a hop leads to directly, and what they are and lead to in turn; null when their label shows no count
  const under = (h: Hop): Hop[] => h.children.flatMap((c) => (keep.has(c) ? [c] : under(c)));
  const counted = (h: Hop) => h.row.link === "calls" && (h.row.services ?? []).length === 0;
  const shapeOf = (h: Hop): string | null => {
    const parts: string[] = [];
    for (const c of under(h)) {
      const inner = counted(c) ? shapeOf(c) : null;
      if (inner === null) return null;
      const e = endsAt(c.row, level, ctx);
      parts.push([e.from.key, c.row.callee.natural_key, c.row.level, c.outside, `(${inner})`].join("\u0001"));
    }
    return parts.join("\u0002");
  };
  const mergeInto = (d: Draft, h: Hop) => {
    d.rows.push(h.row);
    draftOf.set(h, d);
    const mine = under(h);
    under(d.hop).forEach((c, i) => {
      mergeInto(draftOf.get(c) as Draft, mine[i] as Hop);
    });
  };
  // the nearest message above a hop
  const above = (h: Hop): Draft | null => {
    for (let p = h.parent; p !== null; p = p.parent) {
      const d = draftOf.get(p);
      if (d !== undefined) return d;
    }
    return null;
  };
  const aggregate = level === "components";
  const groups = new Map<string, Draft>();
  for (const h of hops) {
    if (!keep.has(h) || draftOf.has(h)) continue;
    const e = endsAt(h.row, level, ctx);
    const parent = above(h);
    if (aggregate) {
      const k = `${drafts.indexOf(parent as Draft)}\u0000${e.from.key}\u0000${e.to.key}`;
      const g = groups.get(k);
      if (g !== undefined) {
        g.rows.push(h.row);
        draftOf.set(h, g);
        continue;
      }
      const d: Draft = { hop: h, rows: [h.row], from: e.from, to: e.to, parent, depth: parent ? parent.depth + 1 : 1 };
      groups.set(k, d);
      drafts.push(d);
      draftOf.set(h, d);
      continue;
    }
    // consecutive calls of one method to one other participant, none calling further: one message « × n »
    const prev = drafts[drafts.length - 1];
    if (
      level === "classes" &&
      prev !== undefined &&
      prev.parent === parent &&
      prev.hop.children.every((c) => !keep.has(c)) &&
      h.children.every((c) => !keep.has(c)) &&
      prev.hop.row.caller.natural_key === h.row.caller.natural_key &&
      prev.to.key === e.to.key &&
      prev.from.key === e.from.key &&
      prev.hop.outside === h.outside &&
      (prev.hop.row.services ?? []).length === 0 &&
      (h.row.services ?? []).length === 0
    ) {
      prev.rows.push(h.row);
      draftOf.set(h, prev);
      continue;
    }
    // the same, each call making the same calls in turn
    const twin = lastUnder.get(parent);
    if (
      level === "classes" &&
      twin !== undefined &&
      counted(twin.hop) &&
      counted(h) &&
      twin.hop.row.caller.natural_key === h.row.caller.natural_key &&
      twin.to.key === e.to.key &&
      twin.from.key === e.from.key &&
      twin.hop.outside === h.outside &&
      twin.hop.row.level === h.row.level &&
      under(h).length > 0 &&
      shapeOf(h) !== null &&
      shapeOf(h) === shapeOf(twin.hop)
    ) {
      mergeInto(twin, h);
      continue;
    }
    const d: Draft = { hop: h, rows: [h.row], from: e.from, to: e.to, parent, depth: parent ? parent.depth + 1 : 0 };
    lastUnder.set(parent, d);
    drafts.push(d);
    draftOf.set(h, d);
  }

  // the cap of the classes level of a monolith
  const capped = level === "classes" && comps !== null && drafts.length > CLASS_CAP;
  const drawn = capped ? drafts.slice(0, CLASS_CAP) : drafts;
  const hidden = capped ? drafts.slice(CLASS_CAP).reduce((s, d) => s + d.rows.length, 0) : 0;

  // the entry's own participant comes first even when the hop into it is no message (a monolith's components level)
  const first = roots[0];
  if (first !== undefined && level !== "classes") {
    const e = endsAt(first.row, level, ctx);
    if (!keep.has(first)) meet(e.to);
  }
  for (const d of drawn) {
    meet(d.from);
    meet(d.to);
  }
  // classes grouped under their application or component, groups in order of first appearance; the shared one last
  let ordered = participants;
  if (level === "classes") {
    const groupOrder: (string | null)[] = [];
    for (const p of participants) if (!groupOrder.includes(p.group)) groupOrder.push(p.group);
    ordered = groupOrder.flatMap((g) => participants.filter((p) => p.group === g));
  }
  ordered = [...ordered.filter((p) => !p.shared), ...ordered.filter((p) => p.shared)];
  // at the components level the shared lifeline stands at the right even before it is called
  if (level === "components" && ctx.shared !== null && sharedTotal > 0 && !ordered.some((p) => p.shared))
    ordered.push({ key: ctx.shared, label: ctx.shared, group: null, kind: "component", shared: true });

  const index = new Map(drawn.map((d, i) => [d, i]));
  const messages: Message[] = drawn.map((d, i) => ({
    n: i + 1,
    from: d.from.key,
    to: d.to.key,
    rows: d.rows,
    parent: d.parent === null ? null : (index.get(d.parent) ?? null),
    depth: d.depth,
    end: i,
    label: labelOf(d.rows, d.hop, level, d.rows.length),
    hypothesis: levelOfRows(d.rows),
    shared: d.to.shared,
    outside: d.hop.outside,
    self: d.from.key === d.to.key,
  }));
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as Message;
    if (m.parent !== null) {
      const p = messages[m.parent] as Message;
      p.end = Math.max(p.end, m.end);
    }
  }
  return {
    level,
    participants: ordered,
    messages,
    activations: activationsOf(messages, ordered, level, roots, ctx),
    hidden,
    sharedCalls,
    sharedTotal,
  };
}

/**
 * The activation bars: a called lifeline runs from its call to its last descendant; the class that goes on calling
 * inside the same application (a controller's implementation) runs alongside; on a level where the hop into the entry
 * draws nothing, the entry's lifeline runs from the first message to the last.
 */
function activationsOf(
  messages: readonly Message[],
  participants: readonly Participant[],
  level: Level,
  roots: readonly Hop[],
  ctx: SequenceContext,
): Activation[] {
  const out: Activation[] = [];
  const open = (participant: string, from: number) =>
    out.filter((a) => a.participant === participant && a.from <= from && a.to >= from).length;
  const groupOf = new Map(participants.map((p) => [p.key, p.group]));
  const first = roots[0];
  if (first !== undefined && messages.length > 0 && level !== "classes") {
    const to = endsAt(first.row, level, ctx).to.key;
    if (messages[0]?.to !== to || messages[0]?.from === to)
      out.push({ participant: to, from: 0, to: messages.length - 1, nest: 0 });
  }
  messages.forEach((m, i) => {
    if (m.shared) return;
    out.push({ participant: m.to, from: i, to: m.end, nest: open(m.to, i) });
    if (m.end === i) return;
    const alongside = new Set<string>();
    for (let j = i + 1; j <= m.end; j++) {
      const c = messages[j] as Message;
      if (c.parent !== i || c.from === m.to) continue;
      if (groupOf.get(c.from) !== undefined && groupOf.get(c.from) === groupOf.get(m.to)) alongside.add(c.from);
    }
    for (const p of alongside) out.push({ participant: p, from: i, to: m.end, nest: open(p, i) });
  });
  return out;
}

/** The chosen message's ancestors (what calls it, blue) and descendants (what it calls, teal). */
export function chainOf(seq: Pick<Sequence, "messages">, n: number): { up: number[]; down: number[] } {
  const i = seq.messages.findIndex((m) => m.n === n);
  if (i < 0) return { up: [], down: [] };
  const m = seq.messages[i] as Message;
  const up: number[] = [];
  for (let p = m.parent; p !== null; p = (seq.messages[p] as Message).parent) up.unshift(p + 1);
  const down: number[] = [];
  for (let j = i + 1; j <= m.end; j++) down.push(j + 1);
  return { up, down };
}

// ---------------------------------------------------------------------------------------------------------------
// The entry points of the picker (view:sequence_entries)

export interface SequenceEntry {
  key: string;
  label: string;
  part: string | null;
  remote: number;
  methods: number;
  areas: string[];
  /** The screen that sends it, when the hub knows one. */
  screen: string | null;
}

export function readEntries(result: Pick<ViewResult, "columns" | "rows">): SequenceEntry[] | null {
  if (!result.columns.includes("entry")) return null;
  const at = (n: string) => result.columns.indexOf(n);
  const out: SequenceEntry[] = [];
  for (const r of result.rows) {
    const e = r[at("entry")];
    if (e === undefined || !isRef(e)) continue;
    const num = (n: string) => {
      const v = at(n) < 0 ? null : r[at(n)];
      return typeof v === "number" ? v : 0;
    };
    out.push({
      key: e.natural_key,
      label: e.label || e.natural_key,
      part: at("part") < 0 ? null : str(r[at("part")]),
      remote: num("remote"),
      methods: num("methods"),
      areas: at("areas") < 0 ? [] : (strings(r[at("areas")]) ?? []),
      screen: at("screen") < 0 ? null : str(r[at("screen")]),
    });
  }
  return out;
}

/** The components an entry's code reaches (its areas, the first two segments of each file), the shared one aside. */
export function componentsReached(entry: SequenceEntry, ctx: SequenceContext): string[] {
  if (ctx.components === null) return [];
  const out: string[] = [];
  for (const a of entry.areas) {
    const c = componentOf(a.replace(/\/$/, ""), ctx.components) ?? componentOf(a, ctx.components);
    if (c !== null && c !== ctx.shared && !out.includes(c)) out.push(c);
  }
  return out;
}

/**
 * The entries in the order the screen offers them: as the view gives them (most remote calls, then most methods) on a
 * platform of applications; on a monolith by the number of components reached (the shared one aside), then methods.
 */
export function rankEntries(entries: readonly SequenceEntry[], ctx: SequenceContext): SequenceEntry[] {
  if (ctx.components === null) return [...entries];
  const reach = new Map(entries.map((e) => [e.key, componentsReached(e, ctx).length]));
  return [...entries].sort(
    (a, b) => (reach.get(b.key) ?? 0) - (reach.get(a.key) ?? 0) || b.methods - a.methods || (a.key < b.key ? -1 : 1),
  );
}

/**
 * What the user sees of an entry point whose label says more than its key: a button « Save (OrderDialog::OnSave) » has
 * a caption and the code behind it. Null when the label only repeats the path.
 */
export function captionOf(key: string, label: string): { caption: string; code: string | null } | null {
  const { path } = entryOf({ natural_key: key, label: "" });
  if (label === "" || label === key || label.includes(path) || path.includes(label)) return null;
  const m = /^(.*\S)\s+\(([^()\s]+::[^()\s]+)\)$/.exec(label);
  return m === null ? { caption: label, code: null } : { caption: m[1] as string, code: m[2] as string };
}

/** An entry point in plain words: its own label when it says more than its path, else « POST /api/v1/x ». */
export function entryText(key: string, label = ""): string {
  if (captionOf(key, label) !== null) return label;
  const e = entryOf({ natural_key: key, label });
  return e.verb === null ? e.path : `${e.verb} ${e.path}`;
}
