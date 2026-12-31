// What the Explorer reads: the elements of every graph first, then the links of each graph, a few at a time, then the
// members of the elements looked at. A read of links that fails is asked once more by itself; one that is slow or never
// comes leaves the others on the map, and what needs every link waits (missingLinks).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { authHeaders, hubUrl, type KanopaiError } from "../../mcp/client.ts";
import { asKanopaiError, type Loaded, useLoad } from "../api/hooks.ts";
import { runWholeView } from "../api/mcp.ts";
import { CODE } from "./graphs.ts";
import type { Contents, Member } from "./places.ts";
import { type Held, type Names, readNames } from "./points.ts";
import { FEWEST, type Found, type Group, readMore, readSearch } from "./search.ts";
import { type MemberThread, memberThread } from "./thread.ts";
import { readLinks, readWorld, type World, type WorldLink } from "./world.ts";

const AT_ONCE = 3;
/** Links already there wait this long for the others, so that the map does not move at each graph. */
const PATIENCE_MS = 3000;
/** Elements asked in one read of members. */
const BATCH = 40;
/** A graph written this close to the moment it was read may have changed in between. */
const MARGIN_MS = 60_000;

/**
 * What was read stays in the page while the graphs keep the same last writes: coming back to the Explorer reads
 * nothing again. `stamp` is null until the hub status is known, and stays so when a write was too close to the read.
 */
interface Kept {
  world: World;
  stamp: string | null;
  readAt: number;
}
const kept = new Map<string, Kept>();
const linksOf = new WeakMap<World, Map<string, WorldLink[]>>();

/** The last write of every graph of the hub, the views included. */
export function stampOf(graphs: readonly { id: string; last_write_at: string }[] | undefined): string | null {
  return graphs === undefined
    ? null
    : graphs
        .map((g) => `${g.id} ${g.last_write_at}`)
        .sort()
        .join("\n");
}
const lastWrite = (stamp: string): number =>
  Math.max(0, ...stamp.split("\n").map((l) => Date.parse(l.slice(l.lastIndexOf(" ") + 1)) || 0));

export function useWorld(platform: string | null, stamp: string | null): Loaded<World> {
  const now = useRef(stamp);
  now.current = stamp;
  const state = useLoad(
    async (signal) => {
      const id = `${hubUrl("/")} ${authHeaders().Authorization ?? ""} ${platform}`;
      const before = kept.get(id);
      if (before !== undefined && before.stamp !== null && before.stamp === now.current) return before.world;
      const start = { stamp: now.current, readAt: Date.now() };
      const world = readWorld(await runWholeView("map_elements", { application: platform as string }, signal));
      if (world === null) throw new Error("view:map_elements does not give the columns the Explorer reads");
      // one platform at a time: a large one is many megabytes
      kept.clear();
      kept.set(id, { world, ...start });
      return world;
    },
    platform === null ? null : `map_elements:${platform}`,
  );
  // the first status comes after the first read
  useEffect(() => {
    if (stamp === null) return;
    for (const k of kept.values())
      if (k.world === state.data && k.stamp === null && lastWrite(stamp) < k.readAt - MARGIN_MS) k.stamp = stamp;
  }, [stamp, state.data]);
  return state;
}

/** One read of links: a graph, or for the code its calls and its other links apart, since they are the most. */
interface Part {
  graph: string;
  links: "calls" | "others" | null;
  /** « les appels du code ». */
  words: string;
}

const partsOf = (world: World): Part[] =>
  world.graphs.flatMap((g): Part[] =>
    g.ontology === CODE
      ? [
          { graph: g.id, links: "calls", words: "les appels du code" },
          { graph: g.id, links: "others", words: "les autres liens du code" },
        ]
      : [{ graph: g.id, links: null, words: `les liens de « ${g.name} »` }],
  );

export interface LinksRead {
  links: WorldLink[];
  /** Reads not over yet. */
  waiting: number;
  /** What was asked twice and never came. */
  failed: { graph: string; words: string; error: KanopaiError }[];
  retry: () => void;
}

const NONE: WorldLink[] = [];

export function useLinks(world: World): LinksRead {
  const [read, setRead] = useState<{
    world: World;
    links: WorldLink[];
    waiting: number;
    failed: LinksRead["failed"];
  } | null>(null);
  const [round, setRound] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: round asks again for what failed
  useEffect(() => {
    const by = linksOf.get(world) ?? new Map<string, WorldLink[]>();
    linksOf.set(world, by);
    const abort = new AbortController();
    const keyOf = (p: Part) => `${p.graph} ${p.links ?? ""}`;
    const left = partsOf(world)
      .filter((p) => !by.has(keyOf(p)))
      .map((part) => ({ part, again: false }));
    const failed: LinksRead["failed"] = [];
    let waiting = left.length;
    // the same sentence whichever read gave up first
    const words = partsOf(world).map((p) => p.words);
    const inOrder = (all: typeof failed) => [...all].sort((a, b) => words.indexOf(a.words) - words.indexOf(b.words));
    const show = () => {
      if (!abort.signal.aborted) setRead({ world, links: [...by.values()].flat(), waiting, failed: inOrder(failed) });
    };
    show();
    if (waiting === 0) return;
    const patience = setInterval(() => {
      if (by.size > 0) show();
    }, PATIENCE_MS);
    const next = async (): Promise<void> => {
      const one = left.shift();
      if (one === undefined || abort.signal.aborted) return;
      const { part, again } = one;
      try {
        const parameters = { graph: part.graph, ...(part.links === null ? {} : { links: part.links }) };
        by.set(keyOf(part), readLinks(world, await runWholeView("map_links", parameters, abort.signal)).links);
        waiting--;
      } catch (e) {
        // a hub too busy for a moment answers the second time
        if (!again) left.push({ part, again: true });
        else {
          failed.push({ graph: part.graph, words: part.words, error: asKanopaiError(e) });
          waiting--;
        }
      }
      if (waiting === 0) {
        clearInterval(patience);
        show();
      }
      return next();
    };
    for (let i = 0; i < AT_ONCE; i++) void next();
    return () => {
      clearInterval(patience);
      abort.abort();
    };
  }, [world, round]);
  const now = read !== null && read.world === world ? read : null;
  const retry = useCallback(() => setRound((r) => r + 1), []);
  return {
    links: now?.links ?? NONE,
    waiting: now?.waiting ?? partsOf(world).length,
    failed: now?.failed ?? [],
    retry,
  };
}

const firstOf = (words: readonly string[]): string =>
  words.length <= 2 ? words.join(" et ") : `${words[0]} et ${words.length - 1} autres lectures`;

/**
 * Why what is counted on every link cannot be said yet; null once they are all there. A loop, a level, a family or any
 * number computed on part of the links would be wrong, not approximate: the screen keeps the names and says this.
 */
export function missingLinks(
  read: Pick<LinksRead, "waiting" | "failed">,
  /** The links between applications could not be read either. */
  apart = false,
): string | null {
  const failed = [...read.failed.map((f) => f.words), ...(apart ? ["les liens entre applications"] : [])];
  if (failed.length > 0)
    return `Non lus : ${firstOf(failed)}. Étages, boucles, familles et nombres de liens les attendent.`;
  return read.waiting > 0 ? "Étages, boucles, familles et nombres viennent avec les liens." : null;
}

const text = (v: unknown): string | null => (typeof v === "string" ? v : null);
const num = (v: unknown): number => (typeof v === "number" ? v : 0);

function readMember(v: unknown): Member | null {
  if (!Array.isArray(v)) return null;
  const [key, name, kind, file, line, uses, usedBy, unresolved, names] = v as unknown[];
  return {
    key: String(key),
    name: text(name) ?? String(key),
    kind: String(kind),
    file: text(file),
    line: typeof line === "number" ? line : null,
    uses: num(uses),
    usedBy: num(usedBy),
    unresolved: num(unresolved),
    names: Array.isArray(names) ? names.filter((x): x is string => typeof x === "string") : [],
  };
}

export interface MembersRead {
  /** By circle id (« el:… »). */
  members: ReadonlyMap<string, Contents>;
  error: KanopaiError | null;
  retry: () => void;
}

/** The members of the elements asked, each read once. */
export function useMembers(world: World | undefined, wanted: readonly string[]): MembersRead {
  const [state, setState] = useState<{
    world: World | undefined;
    by: Map<string, Contents>;
    error: KanopaiError | null;
  }>({
    world,
    by: new Map(),
    error: null,
  });
  const [round, setRound] = useState(0);
  const by = state.world === world ? state.by : null;
  const missing = wanted.filter((id) => by === null || !by.has(id));
  const key = missing.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: key names what is missing; round asks again
  useEffect(() => {
    if (world === undefined || key === "") return;
    const abort = new AbortController();
    const groups = new Map<string, Map<string, string>>();
    for (const id of missing) {
      const e = world.byId.get(id.slice(3));
      if (e === undefined) continue;
      const graph = world.graphs[e.graph]?.id as string;
      const list = groups.get(graph) ?? new Map<string, string>();
      list.set(e.key, id);
      groups.set(graph, list);
    }
    const reads = [...groups].flatMap(([graph, ids]) => {
      const all = [...ids];
      return Array.from({ length: Math.ceil(all.length / BATCH) }, async (_, i) => {
        const part = new Map(all.slice(i * BATCH, (i + 1) * BATCH));
        const r = await runWholeView("map_members", { graph, elements: [...part.keys()].join("\n") }, abort.signal);
        const at = ["element", "total", "unresolved", "items"].map((c) => r.columns.indexOf(c)) as number[];
        // an element without a row holds nothing
        const found = new Map<string, Contents>(
          [...part.values()].map((id) => [id, { total: 0, unresolved: 0, members: [] }]),
        );
        for (const row of r.rows) {
          const id = part.get(String(row[at[0] as number]));
          const items = row[at[3] as number] as unknown;
          if (id !== undefined)
            found.set(id, {
              total: num(row[at[1] as number]),
              unresolved: num(row[at[2] as number]),
              members: (Array.isArray(items) ? items : []).map(readMember).filter((m): m is Member => m !== null),
            });
        }
        return found;
      });
    });
    Promise.all(reads).then(
      (found) => {
        if (abort.signal.aborted) return;
        setState((s) => ({
          world,
          by: new Map([...(s.world === world ? s.by : []), ...found.flatMap((f) => [...f])]),
          error: null,
        }));
      },
      (e: unknown) => {
        if (!abort.signal.aborted)
          setState((s) => ({ world, by: s.world === world ? s.by : new Map(), error: asKanopaiError(e) }));
      },
    );
    return () => abort.abort();
  }, [world, key, round]);
  const empty = useRef(new Map<string, Contents>()).current;
  const retry = useCallback(() => setRound((r) => r + 1), []);
  return { members: by ?? empty, error: state.error, retry };
}

export interface NamesRead {
  names: Names;
  /** Graphs still to come. */
  waiting: number;
  failed: { graph: string; error: KanopaiError }[];
  retry: () => void;
}
const namesOf = new WeakMap<World, Map<string, Names>>();
const NAMELESS: NamesRead["failed"] = [];

/** The name of every point, graph by graph, once « Tout voir » is opened; kept as long as the elements. */
export function useNames(world: World, on: boolean): NamesRead {
  const [state, setState] = useState<{ world: World; waiting: number; failed: NamesRead["failed"] } | null>(null);
  const [round, setRound] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: round asks again for what failed
  useEffect(() => {
    if (!on) return;
    const by = namesOf.get(world) ?? new Map<string, Names>();
    namesOf.set(world, by);
    // a graph whose elements hold nothing has no other name to give
    const holds = new Set(world.elements.filter((e) => e.members > 0).map((e) => world.graphs[e.graph]?.id as string));
    const left = [...holds].filter((id) => !by.has(id));
    const abort = new AbortController();
    const failed: NamesRead["failed"] = [];
    let waiting = left.length;
    const show = () => {
      if (!abort.signal.aborted) setState({ world, waiting, failed: [...failed] });
    };
    show();
    const next = async (): Promise<void> => {
      const graph = left.shift();
      if (graph === undefined || abort.signal.aborted) return;
      try {
        by.set(graph, readNames(world, graph, await runWholeView("map_points", { graph }, abort.signal)));
      } catch (e) {
        failed.push({ graph, error: asKanopaiError(e) });
      }
      waiting--;
      show();
      return next();
    };
    for (let i = 0; i < AT_ONCE; i++) void next();
    return () => abort.abort();
  }, [world, on, round]);
  const now = state !== null && state.world === world ? state : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: every read that ends changes the state
  const names = useMemo(() => {
    const out = new Map<number, readonly Held[]>();
    for (const n of namesOf.get(world)?.values() ?? []) for (const [at, held] of n) out.set(at, held);
    return out;
  }, [world, now]);
  const retry = useCallback(() => setRound((r) => r + 1), []);
  return { names, waiting: now?.waiting ?? 1, failed: now?.failed ?? NAMELESS, retry };
}

/** A pause in the typing before the hub is asked. */
const PAUSE_MS = 250;

export interface SearchRead {
  /** Of the words asked now; null while they are read. */
  found: Found | null;
  error: KanopaiError | null;
  retry: () => void;
  /** What « Voir plus » has shown, by graph; a graph left out shows its first names. */
  further: ReadonlyMap<number, Further>;
  /** Shows the next names of a graph, read when they are not there yet. */
  more: (graph: number) => void;
}

/** Names shown by graph at first, then added each time. */
export const BEST = 5;
const NEXT = 20;

export interface Further {
  group: Group;
  shown: number;
  reading: boolean;
  error: KanopaiError | null;
}
const FIRST: ReadonlyMap<number, Further> = new Map();

/** What the hub finds for the words: read after a pause, an answer that comes after other words is dropped. */
export function useSearch(world: World, platform: string, words: string): SearchRead {
  const asked = words.trim().replace(/\s+/g, " ");
  const [paused, setPaused] = useState(asked);
  useEffect(() => {
    const t = setTimeout(() => setPaused(asked), PAUSE_MS);
    return () => clearTimeout(t);
  }, [asked]);
  const ready = asked.length >= FEWEST && paused === asked;
  const state = useLoad(
    async (signal) => {
      const r = await runWholeView("map_search", { application: platform, words: asked }, signal);
      return { world, found: readSearch(world, asked, r) };
    },
    ready ? `${platform}\n${asked}` : null,
  );
  const own = state.data !== undefined && state.data.world === world && state.data.found.words === asked;
  const found = own ? (state.data?.found ?? null) : null;

  // what was added belongs to one answer: other words start again, and what comes late for them is dropped
  const now = useRef(found);
  now.current = found;
  const [added, setAdded] = useState<{ of: Found | null; by: ReadonlyMap<number, Further> }>({ of: null, by: FIRST });
  const further = found !== null && added.of === found ? added.by : FIRST;
  const more = useCallback(
    async (graph: number) => {
      const first = found?.groups.find((g) => g.graph === graph);
      if (found === null || first === undefined) return;
      const before = further.get(graph) ?? { group: first, shown: BEST, reading: false, error: null };
      if (before.reading) return;
      const put = (f: Further) => {
        if (now.current === found)
          setAdded((a) => ({ of: found, by: new Map(a.of === found ? a.by : FIRST).set(graph, f) }));
      };
      const wanted = Math.min(before.shown + NEXT, first.total);
      let { group } = before;
      try {
        while (group.hits.length < wanted && group.read < group.held) {
          put({ ...before, group, reading: true, error: null });
          const next = { application: platform, words: found.words, graph: world.graphs[graph]?.id as string };
          const r = await runWholeView("map_search", { ...next, from: group.read });
          if (now.current !== found) return;
          group = readMore(world, found.words, group, r);
        }
        put({ group, shown: wanted, reading: false, error: null });
      } catch (e) {
        put({ ...before, group, reading: false, error: asKanopaiError(e) });
      }
    },
    [found, further, platform, world],
  );
  return {
    found,
    further,
    more,
    error: ready && !state.loading ? (state.error ?? null) : null,
    retry: state.reload,
  };
}

export interface MemberRead {
  thread: MemberThread | null;
  error: KanopaiError | null;
  retry: () => void;
}

/** The links of one member (« mem:el:…|… »), under the same settings as the map; null when nothing is asked. */
export function useMemberThread(
  world: World,
  member: { parent: string; key: string } | null,
  steps: number,
  certain: "all" | "sure" | "hypothesis",
  hidden: ReadonlySet<number>,
): MemberRead {
  const graph = member === null ? undefined : world.graphs[world.byId.get(member.parent.slice(3))?.graph ?? -1]?.id;
  const without = [...hidden].map((i) => world.graphs[i]?.id as string).sort();
  const key = member === null || graph === undefined ? null : JSON.stringify([graph, member, steps, certain, without]);
  const state = useLoad(async (signal) => {
    const m = member as { parent: string; key: string };
    const r = await runWholeView(
      "map_thread",
      {
        graph: graph as string,
        key: m.key,
        // two steps are always counted: they say whether a third is offered
        steps: Math.max(2, steps),
        ...(certain === "all" ? {} : { certainty: certain }),
        ...(without.length === 0 ? {} : { hidden: without.join("\n") }),
      },
      signal,
    );
    return { key, thread: memberThread(world, m.parent, r, steps) };
  }, key);
  return {
    thread: state.data?.key === key ? (state.data?.thread ?? null) : null,
    error: key !== null && !state.loading ? (state.error ?? null) : null,
    retry: state.reload,
  };
}
