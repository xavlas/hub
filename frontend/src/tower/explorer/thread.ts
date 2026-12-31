// « Le fil »: one element in the centre, what reaches it at the left, what it reaches at the right, in packets by link
// and by type. An element (a class, a table, a screen) reads the links of the map, which carry those of what it holds,
// so its numbers are those of the sheet. A member (a method, a column, a button) reads its own (view:map_thread).
import type { ViewResult } from "../api/mcp.ts";
import { elementKind, elementKinds, inverseWord, relationWord, shownKind } from "./graphs.ts";
import type { Links } from "./level.ts";
import type { Contents, Member } from "./places.ts";
import { type Certainty, end, LEVELS, type World, type WorldLink } from "./world.ts";

export type Side = "into" | "out";

/** Something linked to the centre: an element of the map, or one of its members. */
export interface Neighbour {
  /** Its circle's id, which a click puts in the centre; null for what the map does not hold. */
  id: string | null;
  name: string;
  full: string;
  count: number;
  hypotheses: number;
  confirmed: number;
  /** Where it is, for the names that several share. */
  file: string | null;
  line?: number | null;
}

/** Neighbours of one type, reached by one kind of link. */
export interface Packet {
  key: string;
  side: Side;
  /** « appelle »; null past the first step. */
  word: string | null;
  graph: number;
  /** « Classes ». */
  type: string;
  total: number;
  step: number;
  /** Every link of it is one. */
  hypothesis: boolean;
  /** Only a shared program leads to them: to confirm, in no other number. */
  shared: boolean;
  /** Fewer than total when only the first are known, none when they are only counted. */
  rows: Neighbour[];
}

export interface Thread {
  packets: Packet[];
  /** Neighbours at each step, both sides together, from step 1. */
  reach: number[];
  /**
   * By side, how many neighbours in doubt at one step are met for sure further on, within the steps shown: they leave
   * « à confirmer ». null: some, not how many.
   */
  settled: Record<Side, number | null>;
}

/** Beyond this many neighbours at two steps, a third says nothing any more. */
export const THIRD_STEP_MAX = 500;
export const HOLDS = "contient";
export const HELD = "fait partie de";
export const SHARED = "Seulement par un programme partagé, à confirmer";
export const NO_SURE_LINK = "Le hub ne voit aucun lien certain.";
export const SHARED_WHY =
  "Beaucoup de traitements lancent ce programme, qui choisit quoi faire d'après celui qui l'appelle : rien ne dit que ceux-ci passent vraiment par là. Ils ne comptent dans aucun autre nombre.";

export interface Relation {
  key: string;
  word: string;
  /** Other elements, with how many links and how sure. */
  rows: { at: number; count: number; hypotheses: number; confirmed: number }[];
}

/** What changes the data comes first: it is what one looks for on a table. */
const WRITTEN = inverseWord("sql_writes");
export const first = (word: string | null) => Number(word !== WRITTEN);

export function relationsOf(links: readonly WorldLink[], at: number): { out: Relation[]; into: Relation[] } {
  const sides = {
    out: new Map<string, Map<number, Relation["rows"][number]>>(),
    into: new Map<string, Map<number, Relation["rows"][number]>>(),
  };
  for (const l of links) {
    if (l.source !== at && l.target !== at) continue;
    const side = l.source === at ? sides.out : sides.into;
    const other = l.source === at ? l.target : l.source;
    // kinds said with one word are one relation: a query and a mapping both read or write
    const word = l.source === at ? relationWord(l.kind) : inverseWord(l.kind);
    const rows = side.get(word) ?? new Map<number, Relation["rows"][number]>();
    const row = rows.get(other) ?? { at: other, count: 0, hypotheses: 0, confirmed: 0 };
    row.count += l.count;
    if (l.level === "hypothesis") row.hypotheses += l.count;
    if (l.level === "confirmed") row.confirmed += l.count;
    rows.set(other, row);
    side.set(word, rows);
  }
  const list = (side: typeof sides.out): Relation[] =>
    [...side]
      .map(([word, rows]) => ({
        key: word,
        word,
        rows: [...rows.values()].sort((a, b) => b.count - a.count || a.at - b.at),
      }))
      .sort((a, b) => first(a.word) - first(b.word) || b.rows.length - a.rows.length);
  return { out: list(sides.out), into: list(sides.into) };
}

/** One link seen from an end. `lent`: only a shared program carries it. `launch`: a job launches a shared program. */
interface Way {
  to: number;
  lent: boolean;
  launch: boolean;
}
type Ways = Record<Side, Map<number, Way[]>>;
const ways = new WeakMap<Links, Ways>();
/** Who each element leads to, and who leads to it. */
function waysOf(links: Links): Ways {
  let w = ways.get(links);
  if (w === undefined) {
    w = { out: new Map(), into: new Map() };
    const add = (m: Map<number, Way[]>, a: number, way: Way) => {
      const list = m.get(a);
      if (list === undefined) m.set(a, [way]);
      else list.push(way);
    };
    for (const l of [...links.list, ...links.shared]) {
      const way = { lent: l.level === "shared", launch: l.launch === true };
      add(w.out, l.source, { to: l.target, ...way });
      add(w.into, l.target, { to: l.source, ...way });
    }
    ways.set(links, w);
  }
  return w;
}

/**
 * The elements first met after that many steps, always going the same way, and apart those met only in doubt: after a
 * link a shared program carries, or beyond such a program from one of its jobs (or the other way round), since the
 * program chooses what to do from the job. What a sure way leads to within the steps is not in doubt.
 */
function rings(links: Links, side: Side, at: number, steps: number): { sure: number[][]; shared: number[][] } {
  const next = waysOf(links)[side];
  // open: whatever it leads to is met for sure; shut: a program met from its job; doubt: met in doubt itself
  const seen = { open: new Set([at]), shut: new Set<number>(), doubt: new Set<number>() };
  const sure: number[][] = [];
  const shared: number[][] = [];
  let ring = { open: [at], shut: [] as number[], doubt: [] as number[] };
  for (let i = 0; i < steps; i++) {
    const met = { open: new Set<number>(), shut: new Set<number>(), doubt: new Set<number>() };
    for (const state of ["open", "shut", "doubt"] as const)
      for (const x of ring[state])
        for (const w of next.get(x) ?? []) {
          const doubt = state !== "open" || w.lent || (w.launch && side === "into" && x !== at);
          met[doubt ? "doubt" : w.launch && side === "out" ? "shut" : "open"].add(w.to);
        }
    const known = (x: number) => seen.open.has(x) || seen.shut.has(x);
    sure.push([...new Set([...met.open, ...met.shut])].filter((x) => !known(x)));
    shared.push([...met.doubt].filter((x) => x !== at && !seen.doubt.has(x)));
    ring = {
      open: [...met.open].filter((x) => !seen.open.has(x)),
      shut: [...met.shut].filter((x) => !known(x) && !met.open.has(x)),
      doubt: [...met.doubt].filter((x) => !known(x) && !seen.doubt.has(x)),
    };
    for (const state of ["open", "shut", "doubt"] as const) for (const x of ring[state]) seen[state].add(x);
  }
  return { sure, shared: shared.map((r) => r.filter((x) => !seen.open.has(x) && !seen.shut.has(x))) };
}

const SIDES = ["into", "out"] as const;

/** What only a shared program links to an element, by relation, for its sheet. */
export function sharedRelations(links: Links, at: number, steps: number): Relation[] {
  if (links.shared.length === 0) return [];
  const met = (side: Side) => new Set(rings(links, side, at, steps).shared[0]);
  const kept = { into: met("into"), out: met("out") };
  const own = relationsOf(links.shared, at);
  return SIDES.flatMap((s) =>
    own[s].flatMap((r) => {
      const rows = r.rows.filter((x) => kept[s].has(x.at));
      return rows.length === 0 ? [] : [{ ...r, rows }];
    }),
  );
}
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The packets of an element of the map. `contents` when its members are read. */
export function elementThread(
  world: World,
  links: Links,
  at: number,
  contents: Contents | undefined,
  depth: number,
): Thread {
  const own = relationsOf(links.list, at);
  const neighbour = (x: number, count = 1, hypotheses = 0, confirmed = 0): Neighbour => {
    const e = world.elements[x] as World["elements"][number];
    return { id: `el:${e.id}`, name: e.name, full: e.full, count, hypotheses, confirmed, file: e.file };
  };
  /** One packet per graph and type of element. */
  const split = <T extends { at: number }>(rows: readonly T[]) => {
    const by = new Map<string, T[]>();
    for (const r of rows) {
      const e = world.elements[r.at] as World["elements"][number];
      const key = `${e.graph}|${e.kind}`;
      by.set(key, [...(by.get(key) ?? []), r]);
    }
    return [...by].sort((a, b) => b[1].length - a[1].length || byText(a[0], b[0]));
  };
  const cut = (key: string): [number, string] => [
    Number(key.slice(0, key.indexOf("|"))),
    elementKinds(key.slice(key.indexOf("|") + 1)),
  ];
  const packets: Packet[] = SIDES.flatMap((side) =>
    own[side].flatMap((r) =>
      split(r.rows).map(([key, rows]): Packet => {
        const [graph, type] = cut(key);
        return {
          key: `${side}:${r.word}:${key}`,
          side,
          word: r.word,
          graph,
          type,
          total: rows.length,
          step: 1,
          hypothesis: rows.every((x) => x.hypotheses === x.count),
          shared: false,
          rows: rows.map((x) => neighbour(x.at, x.count, x.hypotheses, x.confirmed)),
        };
      }),
    ),
  );
  const e = world.elements[at] as World["elements"][number];
  packets.push(...holds(contents, `el:${e.id}`, e.graph));
  // two steps are always walked: they say whether a third is offered
  const two = Math.max(2, depth);
  const found = { into: rings(links, "into", at, two).sure, out: rings(links, "out", at, two).sure };
  const reach = Array.from(
    { length: Math.max(2, depth) },
    (_, i) => new Set(SIDES.flatMap((s) => found[s][i] ?? [])).size,
  );
  const last = depth === 3 && (reach[1] as number) > THIRD_STEP_MAX ? 2 : depth;
  for (let step = 2; step <= last; step++)
    for (const side of SIDES)
      for (const [key, rows] of split((found[side][step - 1] ?? []).map((x) => ({ at: x })))) {
        const [graph, type] = cut(key);
        packets.push({
          key: `${side}:${step}:${key}`,
          side,
          word: null,
          graph,
          type,
          total: rows.length,
          step,
          hypothesis: false,
          shared: false,
          rows: rows.map((x) => neighbour(x.at)).sort((a, b) => byText(a.name, b.name)),
        });
      }
  const doubts = { into: rings(links, "into", at, last).shared, out: rings(links, "out", at, last).shared };
  const direct = relationsOf(links.shared, at);
  for (let step = 1; step <= last; step++)
    for (const side of SIDES) {
      const met = new Set(doubts[side][step - 1]);
      const groups: [string | null, { at: number; count: number }[]][] =
        step === 1
          ? direct[side].map((r) => [r.word, r.rows.filter((x) => met.has(x.at))])
          : [[null, [...met].map((x) => ({ at: x, count: 1 }))]];
      for (const [word, all] of groups)
        for (const [key, rows] of split(all)) {
          const [graph, type] = cut(key);
          packets.push({
            key: `${side}:shared:${step}:${word ?? ""}:${key}`,
            side,
            word,
            graph,
            type,
            total: rows.length,
            step,
            hypothesis: false,
            shared: true,
            rows: rows.map((x) => neighbour(x.at, x.count)).sort((a, b) => byText(a.name, b.name)),
          });
        }
    }
  const settled = (side: Side) =>
    last === 1 ? 0 : (rings(links, side, at, 1).shared[0]?.length ?? 0) - (doubts[side][0]?.length ?? 0);
  return { packets, reach, settled: { into: settled("into"), out: settled("out") } };
}

/** « contient »: by type when every member is known, else one packet with the most linked. */
function holds(contents: Contents | undefined, parent: string, graph: number): Packet[] {
  if (contents === undefined || contents.total === 0) return [];
  const row = (m: Member): Neighbour => ({
    id: `mem:${parent}|${m.key}`,
    name: m.name,
    full: m.name,
    count: m.uses + m.usedBy,
    hypotheses: 0,
    confirmed: 0,
    file: m.file,
    line: m.line,
  });
  const packet = (type: string, total: number, rows: Neighbour[]): Packet => ({
    key: `out:${HOLDS}:${type}`,
    side: "out",
    word: HOLDS,
    graph,
    type,
    total,
    step: 1,
    hypothesis: false,
    shared: false,
    rows,
  });
  if (contents.members.length < contents.total) return [packet("Membres", contents.total, contents.members.map(row))];
  const by = new Map<string, Member[]>();
  for (const m of contents.members) by.set(elementKinds(m.kind), [...(by.get(elementKinds(m.kind)) ?? []), m]);
  return [...by].sort((a, b) => b[1].length - a[1].length).map(([type, all]) => packet(type, all.length, all.map(row)));
}

export interface MemberThread extends Thread {
  self: Member | null;
}

/** The rows of view:map_thread for a member of `parent` (« el:… »). */
export function memberThread(
  world: World,
  parent: string,
  result: Pick<ViewResult, "columns" | "rows">,
  depth: number,
): MemberThread {
  const col = (c: string) => result.columns.indexOf(c);
  const at = { side: col("side"), step: col("step"), link: col("link"), level: col("level") };
  const more = { graph: col("graph"), type: col("type"), total: col("total"), items: col("items") };
  const element = world.byId.get(parent.slice(3));
  const named = (g: string, [k, name, home, own, n, file, line]: readonly unknown[]): Neighbour => {
    const e = end(world, g, String(home));
    const sure = {
      count: Number(n),
      hypotheses: 0,
      confirmed: 0,
      file: typeof file === "string" ? file : (e?.file ?? null),
      line: typeof line === "number" ? line : null,
    };
    if (e === null) return { id: null, name: String(name), full: String(k), ...sure };
    return own === true
      ? { id: `el:${e.id}`, name: e.name, full: e.full, ...sure }
      : {
          id: `mem:el:${e.id}|${String(k)}`,
          name: `${e.name} · ${String(name)}`,
          full: `${e.full} · ${String(name)}`,
          ...sure,
        };
  };
  let self: Member | null = null;
  const direct = new Map<string, Packet>();
  const packets: Packet[] = [];
  const reach = [0, 0];
  const met = new Set<string>();
  let counted = true;
  // what another way leads to is not in doubt
  const proven = new Map<string, Set<string>>();
  for (const r of result.rows)
    if (r[at.level] === "proven")
      proven.set(
        `${String(r[at.side])}|${String(r[more.graph])}|${String(r[more.type])}`,
        new Set((r[more.items] as unknown as unknown[]).map(String)),
      );
  // of these, those no sure link reaches at one step: more steps settled them
  const settled: Record<Side, number | null> = { into: 0, out: 0 };
  if (depth > 1)
    for (const side of SIDES) {
      const near = result.rows.filter((r) => r[at.side] === side && r[at.step] === 1 && r[at.level] !== "proven");
      const sure = near.filter((r) => r[at.level] !== "shared");
      const keys = new Set(
        sure.flatMap((r) => (r[more.items] as unknown as unknown[][]).map((x) => `${String(r[more.graph])}|${x[0]}`)),
      );
      let n = 0;
      for (const [k, all] of proven) {
        const [s, graph] = k.split("|");
        if (s === side) for (const x of all) if (!keys.has(`${graph}|${x}`)) n++;
      }
      const whole = sure.every((r) => (r[more.items] as unknown as unknown[]).length === Number(r[more.total]));
      settled[side] = n > 0 && !whole ? null : n;
    }
  for (const r of result.rows) {
    if (r[at.level] === "proven") continue;
    const graphId = String(r[more.graph]);
    const graph = world.graphs.findIndex((g) => g.id === graphId);
    const items = (Array.isArray(r[more.items]) ? (r[more.items] as unknown[]) : []).filter((x): x is unknown[] =>
      Array.isArray(x),
    );
    const total = Number(r[more.total]);
    if (r[at.side] === "self") {
      const [key, name, , , , file, line] = items[0] ?? [];
      self = {
        key: String(key),
        name: String(name),
        kind: String(r[more.type]),
        file: typeof file === "string" ? file : null,
        line: typeof line === "number" ? line : null,
        uses: 0,
        usedBy: 0,
        unresolved: 0,
        names: [],
      };
      continue;
    }
    const side: Side = r[at.side] === "into" ? "into" : "out";
    if (graph < 0) continue;
    const step = Number(r[at.step]);
    if (r[at.level] === "shared") {
      if (step > Math.max(1, depth)) continue;
      const known = proven.get(`${side}|${graphId}|${String(r[more.type])}`) ?? new Set<string>();
      const word = side === "out" ? relationWord(String(r[at.link])) : inverseWord(String(r[at.link]));
      const kept = items.filter((x) => !known.has(String(x[0])));
      const n = total - (step === 1 ? known.size : 0);
      if (n <= 0) continue;
      packets.push({
        key: `${side}:shared:${step}:${graph}|${String(r[more.type])}`,
        side,
        word: step === 1 ? word : null,
        graph,
        type: elementKinds(shownKind(String(r[more.type]), "")),
        total: n,
        step,
        hypothesis: false,
        shared: true,
        rows: kept.map((x) => named(graphId, x)),
      });
      continue;
    }
    if (step >= 2) {
      reach[step - 1] = (reach[step - 1] ?? 0) + total;
      if (step <= (depth === 3 && (reach[1] as number) > THIRD_STEP_MAX ? 2 : depth))
        packets.push({
          key: `${side}:${step}:${graph}|${String(r[more.type])}`,
          side,
          word: null,
          graph,
          type: elementKinds(shownKind(String(r[more.type]), "")),
          total,
          step,
          hypothesis: false,
          shared: false,
          rows: [],
        });
      continue;
    }
    const link = String(r[at.link]);
    const level: Certainty = LEVELS.find((x) => x === r[at.level]) ?? "asserted";
    const word = side === "out" ? relationWord(link) : inverseWord(link);
    const kind = shownKind(String(r[more.type]), String(items[0]?.[0] ?? ""));
    const key = `${side}:${word}:${graph}|${kind}`;
    let p = direct.get(key);
    if (p === undefined) {
      p = {
        key,
        side,
        word,
        graph,
        type: elementKinds(kind),
        total: 0,
        step: 1,
        hypothesis: true,
        shared: false,
        rows: [],
      };
      direct.set(key, p);
      packets.push(p);
    }
    let known = 0;
    for (const x of items) {
      const count = Number(x[4]);
      const { id, name: label, full, file, line } = named(graphId, x);
      const same = p.rows.find((r) => (id === null ? r.full === full : r.id === id));
      const hypotheses = level === "hypothesis" ? count : 0;
      const confirmed = level === "confirmed" ? count : 0;
      met.add(id ?? full);
      if (same !== undefined) {
        // the same neighbour by two links of one word
        same.count += count;
        same.hypotheses += hypotheses;
        same.confirmed += confirmed;
        known++;
      } else p.rows.push({ id, name: label, full, count, hypotheses, confirmed, file, line });
    }
    if (items.length < total) counted = false;
    p.total += total - known;
    if (level !== "hypothesis") p.hypothesis = false;
  }
  for (const p of direct.values()) p.rows.sort((a, b) => b.count - a.count || byText(a.name, b.name));
  reach[0] = counted ? met.size : [...direct.values()].reduce((s, p) => s + p.total, 0);
  if (element !== undefined)
    packets.push({
      key: `into:${HELD}`,
      side: "into",
      word: HELD,
      graph: element.graph,
      type: elementKind(element.kind).replace(/^./, (c) => c.toUpperCase()),
      total: 1,
      step: 1,
      hypothesis: false,
      shared: false,
      rows: [{ id: parent, name: element.name, full: element.full, count: 1, hypotheses: 0, confirmed: 0, file: null }],
    });
  const order = (p: Packet) => (p.shared ? 3 : p.step > 1 ? 2 : p.word === HELD ? 1 : 0);
  packets.sort(
    (a, b) =>
      order(a) - order(b) ||
      a.step - b.step ||
      first(a.word) - first(b.word) ||
      b.total - a.total ||
      byText(a.key, b.key),
  );
  return { packets, reach, self, settled };
}

/** A link counts, as against « contient » and « fait partie de ». */
export const isLink = (p: Packet): boolean => p.word !== HOLDS && p.word !== HELD;
