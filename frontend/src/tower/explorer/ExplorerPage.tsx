// The Explorer, the tower's landing (docs/EXPLORER-BRIEF.md): everything the hub holds of a platform, from a few very
// large circles down to a method, a column or a button. One read of the elements, one of the links of each graph; then
// opening, grouping and filtering are done here, on screen. The address keeps the opened place, the choice and the
// settings: ?cherche= for the search, ?fil=<element> (repeated: the trail, the centre last), ?dans=<circle> (repeated), ?choix=, ?application= or ?component= for a choice of the hub (the other screens
// link that way), ?depth=, ?largeur=, ?liens=, ?certitude=, ?regrouper=, ?masque=<graph> (repeated). « Tout voir » is ?voir=tout, with its own choice in
// ?point=, so that the map comes back as it was left.
import { Fragment, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { useLoad, usePartsMap, useRunView } from "../api/hooks.ts";
import { type ComponentInfo, declaredComponents, rowsOf } from "../api/mcp.ts";
import { codeReadAt, partsReadInPart, useTower } from "../context.tsx";
import { TowerPage } from "../Frame.tsx";
import { Await, Empty, errorTitle, Loading } from "../ui/Await.tsx";
import { GhostButton, IconButton, RecentreIcon, Segmented } from "../ui/controls.tsx";
import { COLUMNS, Column, Columns, GraphFrame, LegendItem } from "../ui/panels.tsx";
import { ALERT, BORDER, DISABLED, HYPOTHESIS, INK, Mono, SECONDARY } from "../ui/text.tsx";
import { CALLS_ONLY } from "../words.ts";
import { type Composition, compose, contentsOf, count, plural, resolve, type Settings } from "./compose.ts";
import { EverythingMap, type Marks, saysHow, type View } from "./EverythingMap.tsx";
import { DEFAULT_BOUNDS, ExplorerMap, type MapHandle } from "./ExplorerMap.tsx";
import { type Chosen, ExplorerSheet, LINKS, type PartStatus } from "./ExplorerSheet.tsx";
import { elementKind, heldBy, heldWord, isPath, searchHint } from "./graphs.ts";
import { type Breadth, type Certain, type Edge, type GroupBy, linksUnder } from "./level.ts";
import { buildModel, pairEdges } from "./model.ts";
import type { Bounds } from "./physics.ts";
import {
  type Atlas,
  buildAtlas,
  type Contents,
  findPlace,
  isLarge,
  type Member,
  type Part,
  type Place,
} from "./places.ts";
import { buildCloud, linkedElements, linkedMembers, lit, pointOf, thingId, thingsAt } from "./points.ts";
import {
  missingLinks,
  stampOf,
  useLinks,
  useMembers,
  useMemberThread,
  useNames,
  useSearch,
  useWorld,
} from "./reads.ts";
import { SearchField, SearchResults, shownGroups } from "./Search.tsx";
import { buildScene, colorOf, lineKey, type Scene } from "./scene.ts";
import { askedOf, fold, holds, without } from "./search.ts";
import { BackToMap, type Centre, ThreadView, Trail } from "./ThreadView.tsx";
import {
  elementThread,
  HOLDS,
  isLink,
  type Packet,
  relationsOf,
  SHARED,
  SHARED_WHY,
  sharedRelations,
  THIRD_STEP_MAX,
  type Thread,
} from "./thread.ts";
import { elementIn, type World } from "./world.ts";

const GROUPINGS: readonly { value: GroupBy; label: string }[] = [
  { value: "none", label: "Aucun" },
  { value: "families", label: "Familles" },
  { value: "floors", label: "Étages" },
  { value: "loops", label: "Boucles" },
  { value: "kind", label: "Genre" },
];
const GROUP_WORD: Readonly<Record<GroupBy, string>> = {
  none: "aucun",
  families: "familles",
  floors: "etages",
  loops: "boucles",
  kind: "genre",
};
const CERTAIN: Readonly<Record<string, Certain>> = { surs: "sure", hypotheses: "hypothesis" };

/** view:parts_status rows: technologies and unresolved references per application. */
function readStatus(rows: Record<string, unknown>[]): Map<string, PartStatus> {
  const out = new Map<string, PartStatus>();
  for (const r of rows) {
    if (typeof r.part !== "string") continue;
    const tech = Array.isArray(r.technologies)
      ? r.technologies.filter((t): t is string => typeof t === "string")
      : typeof r.technologies === "string"
        ? [r.technologies]
        : [];
    out.set(r.part, { technologies: tech, gaps: typeof r.gaps === "number" ? r.gaps : 0 });
  }
  return out;
}

/** The settings of « Tout voir »: every circle, its two strongest links, nothing grouped. */
const WHOLE: Settings = { depth: 1, breadth: "all", strong: true, grouping: "none" };
const OF_THE_MAP = "« Tout voir » dessine déjà chaque élément : ce réglage ne sert que sur la carte.";
const NO_MEMBERS: ReadonlyMap<string, Contents> = new Map();
const refusing = <T extends { refused?: string | null }>(options: readonly T[], why: string | null): readonly T[] =>
  why === null ? options : options.map((o) => ({ ...o, refused: why }));

const NO_PARTS: Part[] = [];
const NO_EDGES: Edge[] = [];
const NO_PATH: Place[] = [];

export function ExplorerPage() {
  const { platform, platformsLoading, status } = useTower();
  const stamp = useMemo(() => stampOf(status.data?.graphs), [status.data]);
  const world = useWorld(platform?.key ?? null, stamp);
  const map = usePartsMap(platform?.key ?? null);
  const own = useMemo(
    () =>
      (map.data?.parts ?? []).filter((p) => p.kind !== "library" && p.kind !== "external_system").map((p) => p.slug),
    [map.data],
  );
  // the components an application declares are on its card of the landscape
  const comps = useLoad(
    async (signal) => {
      const found = await Promise.all(
        own.map((slug) => declaredComponents(platform?.key as string, slug, signal).catch(() => null)),
      );
      return {
        by: new Map<string, ComponentInfo[]>(
          own.flatMap((slug, i) =>
            (found[i]?.length ?? 0) > 0 ? [[own.length > 1 ? slug : "", found[i] as ComponentInfo[]]] : [],
          ),
        ),
        refused: found.some((f) => f === null),
      };
    },
    platform === null || own.length === 0 ? null : JSON.stringify(["components", platform.key, own]),
  );
  const parts = useMemo<Part[]>(
    () =>
      map.data === undefined
        ? NO_PARTS
        : map.data.parts.filter((p) => p.kind !== "library").map((p) => ({ slug: p.slug, kind: p.kind })),
    [map.data],
  );
  const settled =
    (map.data !== undefined || map.error !== undefined) &&
    (own.length === 0 || comps.data !== undefined || comps.error !== undefined);
  const atlas = useMemo<Atlas | null>(
    () =>
      world.data === undefined || !settled
        ? null
        : buildAtlas({ world: world.data, parts, components: comps.data?.by ?? new Map() }),
    [world.data, settled, parts, comps.data],
  );

  let waiting: ReactNode = null;
  if (platform === null)
    waiting = platformsLoading ? (
      <Loading />
    ) : (
      <Empty>Ce hub est vide. Demandez à l'agent de charger un premier graphe.</Empty>
    );
  else if (atlas === null)
    waiting = (
      <Await state={world} loading="Lecture des graphes…">
        {() => <Loading>Lecture des applications…</Loading>}
      </Await>
    );
  else if (atlas.world.elements.length === 0 && parts.length === 0)
    waiting = <Empty>Ce hub est vide. Demandez à l'agent de charger un premier graphe.</Empty>;

  const provenance = (
    <>
      Lu dans le hub : <Mono>view:map_elements</Mono>, <Mono>view:map_links</Mono>, <Mono>view:map_members</Mono>,{" "}
      <Mono>view:map_search</Mono>, <Mono>view:map_thread</Mono>, <Mono>view:map_points</Mono>
      {platform !== null && (
        <>
          {" "}
          sur <Mono>{platform.key}</Mono>
        </>
      )}
      {" ; "}applications : <Mono>view:parts_map</Mono>, <Mono>view:parts_status</Mono>. Familles, étages et boucles :
      calculés ici.
    </>
  );
  return (
    <TowerPage crumbs={[{ label: "Explorateur" }]} provenance={provenance}>
      {waiting !== null || atlas === null || platform === null ? (
        <Columns>
          <Column width="fill">
            <GraphFrame eyebrow="Explorateur">{waiting}</GraphFrame>
          </Column>
        </Columns>
      ) : (
        <Explorer
          key={platform.key}
          atlas={atlas}
          world={atlas.world}
          platform={platform}
          map={map.data ?? null}
          apart={map.error !== undefined}
          warning={
            map.error !== undefined
              ? "Les liens entre applications n'ont pas pu être lus."
              : comps.data?.refused === true
                ? "Les composants déclarés n'ont pas pu être lus : le code s'ouvre par dossiers."
                : null
          }
          onRetry={map.error !== undefined ? map.reload : comps.reload}
        />
      )}
    </TowerPage>
  );
}

function Explorer({
  atlas,
  world,
  platform,
  map,
  apart,
  warning,
  onRetry,
}: {
  atlas: Atlas;
  world: World;
  platform: { key: string; name: string };
  map: Parameters<typeof buildModel>[0] | null;
  /** The links between applications were not read. */
  apart: boolean;
  warning: string | null;
  onRetry: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const { status } = useTower();
  const read = useLinks(world);
  const missing = missingLinks(read, apart);
  // the heaviest of the small reads: it leaves the way to the links
  const partsStatus = useRunView(read.waiting > 0 ? null : "parts_status", { application: platform.key }, 1000);
  const statusByPart = useMemo(
    () => (partsStatus.data === undefined ? new Map<string, PartStatus>() : readStatus(rowsOf(partsStatus.data))),
    [partsStatus.data],
  );

  // --- the address -------------------------------------------------------------------------------------------------
  const change = useCallback(
    (set: Readonly<Record<string, string | readonly string[] | null>>, push = false) => {
      const q = new URLSearchParams(params);
      for (const [k, v] of Object.entries(set)) {
        q.delete(k);
        if (typeof v === "string") q.set(k, v);
        else if (v !== null) for (const x of v) q.append(k, x);
      }
      setParams(q, { replace: !push });
    },
    [params, setParams],
  );
  const depth = params.get("depth") === "2" ? 2 : params.get("depth") === "3" ? 3 : 1;
  const wide = params.get("largeur");
  const breadth: Breadth = wide === "5" ? 5 : wide === "20" ? 20 : wide === "tous" ? "all" : 10;
  const strong = params.get("liens") !== "tous";
  const certain: Certain = CERTAIN[params.get("certitude") ?? ""] ?? "all";
  const asked = params.get("regrouper");
  const grouping = GROUPINGS.find((g) => GROUP_WORD[g.value] === asked)?.value ?? "none";
  const settings = useMemo<Settings>(() => ({ depth, breadth, strong, grouping }), [depth, breadth, strong, grouping]);
  const masked = params.getAll("masque").join("\n");
  const hidden = useMemo(() => {
    const ids = new Set(masked.split("\n"));
    return new Set(world.graphs.flatMap((g, i) => (ids.has(g.id) ? [i] : [])));
  }, [masked, world]);
  const holding = useMemo(() => {
    const n = world.graphs.map(() => 0);
    for (const e of world.elements) n[e.graph] = (n[e.graph] as number) + 1;
    return world.graphs.flatMap((g, i) => ((n[i] as number) > 0 ? [{ ...g, index: i }] : []));
  }, [world]);

  // --- the level ----------------------------------------------------------------------------------------------------
  const links = useMemo(() => linksUnder(world, read.links, certain, hidden), [world, read.links, certain, hidden]);
  const openedKey = params.getAll("dans").join("\n");
  const path = useMemo(
    () => (openedKey === "" ? [] : resolve(atlas, openedKey.split("\n"), links, hidden, breadth)),
    [openedKey, atlas, links, hidden, breadth],
  );
  const model = useMemo(() => (map === null ? null : buildModel(map)), [map]);
  const appEdges = useMemo<Edge[]>(() => {
    if (map === null || !atlas.several) return NO_EDGES;
    const shown = new Map(
      map.parts
        .filter((p) => p.kind !== "library")
        .map((p) => [p.slug, p.kind === "external_system" ? `ext:${p.slug}` : `app:${p.slug}`]),
    );
    const kept = map.links.filter(
      (l) => certain === "all" || (l.level === "hypothesis") === (certain === "hypothesis"),
    );
    return pairEdges(kept, new Set(shown.keys())).map((e) => ({
      source: shown.get(e.source) as string,
      target: shown.get(e.target) as string,
      kinds: e.links,
      level: e.level,
      count: e.count,
      hypotheses: e.level === "hypothesis" ? e.count : 0,
      confirmed: e.level === "confirmed" ? e.count : 0,
      route: e.route,
      two: e.two,
    }));
  }, [map, atlas, certain]);
  // the hub status is read again every minute: the drawing changes only when the parts read in part do
  const partialKey = (partsReadInPart(status.data, platform as never) ?? [])
    .map((p) => `app:${p.part}`)
    .sort()
    .join("\n");
  const partial = useMemo(() => new Set(partialKey === "" ? [] : partialKey.split("\n")), [partialKey]);
  const [bounds, setBounds] = useState<Bounds>(DEFAULT_BOUNDS);

  // --- the thread ---------------------------------------------------------------------------------------------------
  const followed = params.getAll("fil").join("\n");
  const trail = useMemo(
    () =>
      followed
        .split("\n")
        .filter((id) =>
          id.startsWith("mem:") ? elementIn(world, id.slice(4)) !== undefined : world.byId.has(id.slice(3)),
        ),
    [followed, world],
  );
  const centreId = trail.at(-1) ?? null;
  const threading = centreId !== null;

  // --- everything at once ---------------------------------------------------------------------------------------------
  const wholly = params.get("voir") === "tout";
  const everything = wholly && !threading;

  const chosenId = everything
    ? params.get("point")
    : params.get("application") !== null
      ? `app:${params.get("application")}`
      : params.get("component") !== null
        ? `comp:/${params.get("component")}`
        : params.get("choix");
  const cloud = useMemo(() => (everything ? buildCloud(atlas) : null), [everything, atlas]);
  const whole = useMemo<Composition | null>(
    () =>
      everything
        ? compose({
            atlas,
            path: [],
            links,
            hidden,
            settings: WHOLE,
            bounds: DEFAULT_BOUNDS,
            members: NO_MEMBERS,
            apps: appEdges,
            partial,
            missing,
          })
        : null,
    [everything, atlas, links, hidden, appEdges, partial, missing],
  );
  const named = useNames(world, everything);
  const wholeView = useRef<View | null>(null);
  const [wholeBounds, setWholeBounds] = useState<Bounds>(DEFAULT_BOUNDS);
  const gapOf = chosenId?.startsWith("gap:") ? chosenId.slice(4) : null;
  const subject = centreId ?? gapOf ?? chosenId;
  const elementId =
    subject === null
      ? null
      : subject.startsWith("mem:")
        ? (elementIn(world, subject.slice(4)) ?? null)
        : subject.startsWith("el:")
          ? subject
          : null;
  const [wanted, setWanted] = useState<readonly string[]>([]);
  const asking = useMemo(
    () => [...new Set([...wanted, ...(elementId === null ? [] : [elementId])])],
    [wanted, elementId],
  );
  const { members, error: membersError, retry: retryMembers } = useMembers(world, asking);
  const memberKey = subject?.startsWith("mem:") && elementId !== null ? subject.slice(4 + elementId.length + 1) : null;
  const member = useMemberThread(
    world,
    memberKey === null || elementId === null ? null : { parent: elementId, key: memberKey },
    threading ? depth : 1,
    certain,
    hidden,
  );
  // what was last asked to be seen stays drawn, so that the next choice does not move the map
  const [keep, setKeep] = useState<string | null>(null);
  const drawing = useMemo<Composition>(
    () => compose({ atlas, path, links, hidden, settings, bounds, members, apps: appEdges, partial, missing, keep }),
    [atlas, path, links, hidden, settings, bounds, members, appEdges, partial, missing, keep],
  );
  if (elementId !== null && elementId !== keep && !threading && !everything && !drawing.board.at.has(elementId))
    setKeep(elementId);
  if (drawing.wanted.join("\n") !== wanted.join("\n")) setWanted(drawing.wanted);

  // the contents of the circles make room for themselves: the map waits for them, and at depth 3 for the last links,
  // rather than move at each read; meanwhile it keeps what it drew of the same place
  const reading = membersError === null && drawing.wanted.some((id) => !members.has(id) && world.byId.has(id.slice(3)));
  const last = useRef<{ drawing: Composition; atlas: typeof atlas } | null>(null);
  const before =
    last.current !== null && last.current.atlas === atlas && last.current.drawing.place.id === drawing.place.id
      ? last.current.drawing
      : null;
  const onMapNow = reading ? before : depth === 3 && read.waiting > 0 ? (before ?? drawing) : drawing;
  useEffect(() => {
    if (onMapNow !== null) last.current = { drawing: onMapNow, atlas };
  }, [onMapNow, atlas]);

  // --- the choice ---------------------------------------------------------------------------------------------------
  const [hover, setHover] = useState<string | null>(null);
  const [line, setLine] = useState<string | null>(null);
  const [list, setList] = useState<Extract<Chosen, { kind: "list" }> | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  /** In the thread, the names found take the sheet while one searches. */
  const [looking, setLooking] = useState(false);
  const handle = useRef<MapHandle | null>(null);

  const placeOf = useCallback(
    (id: string): Place | null => {
      const drawn = (whole ?? drawing).places.get(id);
      if (drawn !== undefined) return drawn;
      if (id.startsWith("el:")) {
        const e = world.byId.get(id.slice(3));
        return e === undefined ? null : atlas.element(e.at);
      }
      if (id.startsWith("mem:")) {
        const parent = elementIn(world, id.slice(4));
        const e = parent === undefined ? undefined : world.byId.get(parent.slice(3));
        if (e === undefined) return null;
        const key = id.slice(4 + (parent as string).length + 1);
        const known = contentsOf(atlas, atlas.element(e.at), members).find((m) => m.id === id);
        if (known !== undefined) return known;
        // past the first members of its element: its own read says what it is
        const self = member.thread?.self;
        const held = named.names.get(e.at)?.find((h) => h.key === key);
        const own: Member | null =
          self != null && self.key === key
            ? self
            : held === undefined
              ? null
              : {
                  key,
                  name: without(held.name, e),
                  kind: key.slice(0, key.indexOf(":")),
                  file: null,
                  line: null,
                  uses: 0,
                  usedBy: 0,
                  unresolved: 0,
                  names: [],
                };
        return own === null
          ? null
          : { id, kind: "member", name: own.name, graph: e.graph, items: [], app: e.part, member: own };
      }
      return (
        path.find((p) => p.id === id) ??
        (id.startsWith("app:") ? atlas.application(id.slice(4)) : null) ??
        atlas.contents(atlas.hub).find((p) => p.id === id) ??
        (whole === null ? null : findPlace(atlas, id))
      );
    },
    [drawing, whole, world, atlas, members, path, member.thread, named.names],
  );

  const choose = useCallback(
    (id: string | null) => {
      setLine(null);
      setList(null);
      setHover(null);
      if (everything) return change({ point: id });
      const none = { application: null, component: null, choix: null };
      if (id === null) change(none);
      else if (id.startsWith("app:")) change({ ...none, application: id.slice(4) });
      else if (id.startsWith("comp:/")) change({ ...none, component: id.slice(6) });
      else change({ ...none, choix: id });
    },
    [change, everything],
  );
  const goTo = useCallback(
    (ids: readonly string[], chosen: string | null = null) => {
      setLine(null);
      setList(null);
      setHover(null);
      setReason(null);
      change(
        {
          fil: null,
          voir: null,
          dans: ids,
          choix: chosen,
          application: null,
          component: null,
          regrouper: null,
        },
        true,
      );
    },
    [change],
  );
  const open = useCallback(
    (id: string) => {
      const p = placeOf(id);
      if (p === null || p.kind === "member" || p.kind === "external" || id.startsWith("gap:")) return choose(id);
      // a list of classes or of tables is read in the sheet, not drawn
      if (p.others !== undefined && (!p.others.some(isLarge) || id.startsWith("cut:"))) return choose(id);
      if (everything) {
        // the map opens where this place is, from the hub down
        const way = p.items.length === 0 ? [] : atlas.pathTo(p.items[0] as number).map((x) => x.id);
        return way.includes(id) ? goTo(way.slice(0, way.indexOf(id) + 1)) : goTo([id]);
      }
      const here = path.findIndex((x) => x.id === id);
      if (here >= 0) return goTo(path.slice(0, here + 1).map((x) => x.id));
      const inside = drawing.places.has(id) && !drawing.discs.some((d) => d.outside && d.place.id === id);
      if (inside) {
        // a circle inside a blob is reached through the blob
        const blob = drawing.discs.find((d) => d.inner?.some((i) => i.place.id === id));
        return goTo([...path.map((x) => x.id), ...(blob === undefined ? [] : [blob.place.id]), id]);
      }
      if (p.kind === "element") return goTo(atlas.pathTo(p.items[0] as number).map((x) => x.id));
      // a neighbour of an opened place: its own step of the path is replaced
      for (let i = path.length; i >= 0; i--) {
        const parent = i === 0 ? atlas.hub : (path[i - 1] as Place);
        if (atlas.contents(parent).some((x) => x.id === id)) return goTo([...path.slice(0, i).map((x) => x.id), id]);
      }
      return goTo([id]);
    },
    [placeOf, path, drawing, atlas, choose, goTo, everything],
  );
  const find = useCallback(
    (id: string) => {
      const inside = id.startsWith("mem:") ? elementIn(world, id.slice(4)) : id;
      const e = inside === undefined ? undefined : world.byId.get(inside.slice(3));
      if (e === undefined) return;
      const way = atlas.pathTo(e.at).map((p) => p.id);
      goTo(id.startsWith("mem:") ? way : way.slice(0, -1), id);
    },
    [atlas, goTo, world],
  );
  const follow = useCallback(
    (ids: readonly string[]) => {
      setLine(null);
      setList(null);
      setHover(null);
      setReason(null);
      setLooking(false);
      // « Tout voir » keeps its choice: the way back from the thread leads to it
      change({ fil: ids, ...(wholly ? {} : { choix: null, application: null, component: null }) }, true);
    },
    [change, wholly],
  );
  /** A neighbour goes in the centre; one already on the trail is gone back to. */
  const step = (id: string) => {
    if (id.startsWith("none:")) return;
    if (id.startsWith("gap:")) return choose(id);
    if (!id.startsWith("el:") && !id.startsWith("mem:")) return goTo([], id);
    const at = trail.indexOf(id);
    follow(at >= 0 ? trail.slice(0, at + 1) : [...trail, id]);
  };

  const edge =
    line === null
      ? null
      : ((whole ?? drawing).edges.find((e) => lineKey(e) === line) ??
        drawing.drawn.find((e) => lineKey(e) === line) ??
        null);
  const chosenPlace = subject === null ? null : placeOf(subject);

  // --- the search ---------------------------------------------------------------------------------------------------
  const words = params.get("cherche") ?? "";
  const search = useSearch(world, platform.key, words);
  const { found } = search;
  const foundIn = useMemo(() => {
    // nothing found: the sheet says so, the map stays as it was
    if (found === null || shownGroups(found, hidden).length === 0) return null;
    const asked = askedOf(found.words);
    const n = (p: Place): number =>
      p.member !== undefined
        ? Number(holds(fold(p.member.name), asked))
        : p.others !== undefined
          ? p.others.reduce((s, x) => s + n(x), 0)
          : p.items.reduce(
              (s, at) => s + (hidden.has(world.elements[at]?.graph as number) ? 0 : (found.by[at] as number)),
              0,
            );
    return n;
  }, [found, hidden, world]);
  // Enter before the answer is there opens it when it comes
  const [entered, setEntered] = useState<string | null>(null);
  useEffect(() => {
    if (entered === null) return;
    if (entered !== words.trim()) return setEntered(null);
    if (found === null) return;
    setEntered(null);
    const hit = shownGroups(found, hidden)[0]?.hits[0];
    if (hit !== undefined) everything ? choose(hit.id) : follow([hit.id]);
  }, [entered, words, found, hidden, follow, choose, everything]);

  const thread = useMemo<Thread | null>(() => {
    if (centreId === null) return null;
    if (memberKey !== null) return member.thread;
    const e = world.byId.get(centreId.slice(3));
    return e === undefined ? null : elementThread(world, links, e.at, members.get(centreId), depth);
  }, [centreId, memberKey, member.thread, world, links, members, depth]);
  const far = thread?.reach[1] ?? 0;
  const noThird =
    threading && far > THIRD_STEP_MAX
      ? `${missing !== null && memberKey === null ? "Trop de voisins" : `Déjà ${plural(far, "voisin")}`} à 2 pas : au-delà de ${THIRD_STEP_MAX}, un troisième pas mène presque partout et ne dit plus rien.`
      : null;
  const showPacket = (p: Packet) => {
    setLine(null);
    setLooking(false);
    setList({
      kind: "list",
      title: p.word === null ? `${p.type} à ${p.step} pas` : `${p.word} / ${p.type}`,
      eyebrow: p.shared
        ? p.rows.length < p.total
          ? `${SHARED} · les ${p.rows.length} premiers sur ${count(p.total)}`
          : SHARED
        : p.rows.length < p.total
          ? `Les ${p.rows.length} plus liés sur ${count(p.total)}`
          : p.word === HOLDS
            ? "Contenu"
            : memberKey === null
              ? LINKS
              : "Ses liens",
      places: p.rows.map((n): Place => {
        const e = n.id?.startsWith("el:") ? world.byId.get(n.id.slice(3)) : undefined;
        return e !== undefined
          ? atlas.element(e.at)
          : {
              id: n.id ?? `none:${n.full}`,
              kind: "member",
              name: n.name,
              graph: p.graph,
              items: [],
              app: null,
              file: n.file,
              line: n.line ?? null,
            };
      }),
    });
  };

  const unresolved = useMemo(() => {
    if (chosenPlace === null) return null;
    if (chosenPlace.kind === "app") {
      const n = statusByPart.get(chosenPlace.name)?.gaps ?? 0;
      return n === 0 ? null : { count: n, names: [] as string[] };
    }
    const own = chosenPlace.kind === "element" ? members.get(chosenPlace.id) : undefined;
    return own === undefined || own.unresolved === 0
      ? null
      : { count: own.unresolved, names: [...new Set(own.members.flatMap((m) => m.names))].slice(0, 40) };
  }, [chosenPlace, statusByPart, members]);

  let chosen: Chosen = { kind: "none" };
  if (list !== null) chosen = list;
  else if (edge !== null) {
    const a = placeOf(edge.source);
    const b = placeOf(edge.target);
    if (a !== null && b !== null) chosen = { kind: "line", edge, source: a, target: b };
  } else if (chosenPlace !== null)
    chosen =
      gapOf !== null && unresolved !== null
        ? { kind: "ghost", of: chosenPlace, ...unresolved }
        : { kind: "place", place: chosenPlace };
  else if (!threading && !everything && path.length > 0) chosen = { kind: "place", place: path.at(-1) as Place };

  const onMap = chosenPlace?.id ?? null;
  const scene = useMemo(
    () =>
      buildScene({
        world,
        drawing: onMapNow ?? drawing,
        focus: hover ?? onMap,
        chosen: onMap,
        found: foundIn,
        line: edge === null ? null : line,
        depth,
        partial,
        incomplete: missing !== null,
      }),
    [world, drawing, onMapNow, hover, onMap, edge, line, depth, partial, foundIn, missing],
  );

  // --- the points: what the choice lights, else what the search found ------------------------------------------------
  const circles = useMemo(() => {
    if (cloud === null) return [];
    return hidden.size === 0
      ? cloud.circles
      : cloud.circles.filter((c) => c.place.items.some((at) => !hidden.has(world.elements[at]?.graph as number)));
  }, [cloud, hidden, world]);
  const names = named.names;
  const pointFor = useCallback(
    (id: string | null): number | null => {
      if (cloud === null || id === null) return null;
      const parent = id.startsWith("mem:") ? elementIn(world, id.slice(4)) : id;
      const e = parent?.startsWith("el:") ? world.byId.get(parent.slice(3)) : undefined;
      if (e === undefined || parent === undefined) return null;
      const key = parent === id ? null : id.slice(4 + parent.length + 1);
      // a member not named yet is shown on its element
      const rank = key === null ? 0 : (names.get(e.at)?.findIndex((h) => h.key === key) ?? -1) + 1;
      const p = pointOf(cloud, e.at, Math.min(rank, e.members));
      return p < 0 ? null : p;
    },
    [cloud, names, world],
  );
  const inside = useMemo(() => {
    if (cloud === null || chosenPlace === null) return null;
    if (cloud.circles.some((c) => c.place.id === chosenPlace.id)) return chosenPlace.id;
    const at = elementId === null ? chosenPlace.items[0] : world.byId.get(elementId.slice(3))?.at;
    return at === undefined ? null : (cloud.circles[cloud.circleOf[at] as number]?.place.id ?? null);
  }, [cloud, chosenPlace, elementId, world]);
  const chosenCircle = inside !== null && inside === chosenPlace?.id ? inside : null;
  const marks = useMemo<Marks | null>(() => {
    if (cloud === null) return null;
    const on = new Uint8Array(cloud.x.length);
    const all = (at: number) => {
      for (let k = 0; k <= (world.elements[at]?.members ?? 0); k++) on[pointOf(cloud, at, k)] = 1;
    };
    if (chosenPlace !== null && chosenCircle === null) {
      const from = pointFor(chosenPlace.id);
      if (from === null) {
        for (const at of chosenPlace.items) if (!hidden.has(world.elements[at]?.graph as number)) all(at);
        return { lit: on, from: null, links: [] };
      }
      const at = cloud.owner[from] as number;
      if (chosenPlace.kind === "element") all(chosenPlace.items[0] ?? at);
      const to = new Map<number, boolean>();
      const link = (id: string | null, hypothesis: boolean) => {
        const p = pointFor(id);
        if (p !== null && p !== from) to.set(p, hypothesis && (to.get(p) ?? true));
      };
      if (chosenPlace.kind === "element") {
        const own = relationsOf(links.list, chosenPlace.items[0] as number);
        for (const r of [...own.out, ...own.into])
          for (const x of r.rows) link(`el:${world.elements[x.at]?.id}`, x.hypotheses === x.count);
      } else
        for (const p of member.thread?.packets ?? [])
          if (p.step === 1 && !p.shared && isLink(p)) for (const n of p.rows) link(n.id, n.hypotheses === n.count);
      for (const p of to.keys()) on[p] = 1;
      on[from] = 1;
      return { lit: on, from, links: [...to].map(([p, hypothesis]) => ({ to: p, hypothesis })) };
    }
    if (found === null || foundIn === null) return null;
    return { lit: lit(cloud, world, names, found.words, found.by, hidden), from: null, links: [] };
  }, [cloud, world, names, found, foundIn, hidden, chosenPlace, chosenCircle, pointFor, links, member.thread]);
  // links only a shared program leads to have no line: how many, for the note
  const doubted = useMemo(() => {
    if (cloud === null || chosenPlace === null) return 0;
    if (chosenPlace.kind === "element") {
      const all = sharedRelations(links, chosenPlace.items[0] as number, 1).flatMap((r) => r.rows.map((x) => x.at));
      return new Set(all).size;
    }
    if (chosenPlace.kind !== "member") return 0;
    return (member.thread?.packets ?? []).reduce((s, p) => s + (p.shared && p.step === 1 ? p.total : 0), 0);
  }, [cloud, chosenPlace, links, member.thread]);
  const wholeScene = useMemo(
    () =>
      whole === null
        ? null
        : buildScene({
            world,
            drawing: whole,
            focus: chosenCircle,
            chosen: chosenCircle,
            found: foundIn,
            line,
            depth: 1,
            partial,
            incomplete: missing !== null,
          }),
    [world, whole, chosenCircle, foundIn, line, partial, missing],
  );
  /** Under the circles once a point is chosen: together, the number of its sheet. null while a read is missing. */
  const linked = useMemo(() => {
    if (cloud === null || chosenPlace === null) return null;
    if (chosenPlace.kind === "element")
      return missing === null ? linkedElements(cloud, links.list, chosenPlace.items[0] as number) : null;
    return member.thread === null ? null : linkedMembers(cloud, world, member.thread);
  }, [cloud, world, chosenPlace, links, missing, member.thread]);
  const onPointNow = marks?.from != null;
  const subs = useMemo(
    () =>
      new Map(
        circles.map((c) => {
          if (onPointNow) {
            const at = cloud?.circles.indexOf(c) ?? -1;
            const n = linked?.by.get(at) ?? 0;
            const sub = n === 0 ? "" : `${linked?.least.has(at) ? "au moins " : ""}${plural(n, "lié")}`;
            return [c.place.id, sub] as const;
          }
          const n = foundIn?.(c.place);
          return [
            c.place.id,
            n !== undefined
              ? n === 0
                ? ""
                : `${count(n)} ${n > 1 ? "trouvés" : "trouvé"}`
              : saysHow(
                  hidden.size === 0
                    ? c.things
                    : c.place.items.reduce((s, at) => {
                        const e = world.elements[at];
                        return e === undefined || hidden.has(e.graph) ? s : s + 1 + e.members;
                      }, 0),
                  null,
                ),
          ] as const;
        }),
      ),
    [cloud, circles, foundIn, hidden, world, onPointNow, linked],
  );
  const thingAt = (point: number) =>
    thingsAt(cloud as NonNullable<typeof cloud>, world, point).map(({ at, rank }): Place => {
      const id = thingId(world, names, at, rank);
      const e = world.elements[at];
      return id.startsWith("el:")
        ? atlas.element(at)
        : {
            id,
            kind: "member",
            name: names.get(at)?.[rank - 1]?.name ?? "",
            graph: e?.graph ?? null,
            items: [],
            app: e?.part ?? null,
          };
    });
  const onPoint = (point: number) => {
    const things = [...new Map(thingAt(point).map((p) => [p.id, p])).values()];
    if (things.length === 1) return choose((things[0] as Place).id);
    setLine(null);
    setList({ kind: "list", title: plural(things.length, "élément"), eyebrow: "Sous ce point", places: things });
  };
  const wholeHandle = useRef<MapHandle | null>(null);
  const hands = everything ? wholeHandle : handle;

  const ghost =
    chosenPlace === null || unresolved === null
      ? null
      : {
          id: `gap:${chosenPlace.id}`,
          of: chosenPlace.id,
          text: `${plural(unresolved.count, "non résolu", "non résolus")}`,
        };

  // --- drawing ------------------------------------------------------------------------------------------------------
  const allHidden = holding.length > 0 && holding.every((g) => hidden.has(g.index)) && drawing.circles.length === 0;
  const mask = (ids: Iterable<number>) => change({ masque: [...ids].map((i) => world.graphs[i]?.id as string) });
  const only = (graph: number) => {
    const others = holding.map((g) => g.index).filter((i) => i !== graph);
    mask(!hidden.has(graph) && others.every((i) => hidden.has(i)) ? [] : others);
  };
  const note = [
    followed !== "" && !threading ? "Le fil demandé n'existe plus dans le hub : voici la carte." : null,
    reason,
    ...(drawing.grouping === "none" && grouping !== "none" ? [drawing.refused[grouping]] : []),
    ...((read.failed.length > 0 || apart) && missing !== drawing.refused[grouping] ? [missing] : []),
    ...drawing.notes,
  ].filter((x) => x !== null && x !== undefined);
  const holders = useMemo(
    () => [...new Set(world.elements.flatMap((e) => (e.members > 0 ? [world.graphs[e.graph]?.ontology ?? ""] : [])))],
    [world],
  );
  const shownNote = everything
    ? [
        holders.length > 0 ? `Un paquet de points = ${heldBy(holders)}, avec son contenu.` : null,
        cloud === null
          ? null
          : `${plural(world.elements.length, "élément")}, ${
              cloud.step === 1
                ? `${plural(cloud.things, "point")} avec leur contenu.`
                : `${count(cloud.things)} avec leur contenu : un point pour ${count(cloud.step)} voisins.`
            }`,
        reason,
        missing,
        named.failed.length > 0
          ? "Des noms n'ont pas pu être lus : un point y vaut pour son élément entier, à la recherche comme au clic."
          : null,
      ].filter((x) => x !== null)
    : note;
  const here = path.at(-1);

  const nameOf = (id: string): string => {
    const p = placeOf(id);
    if (p !== null) return p.name;
    const key = id.slice(id.lastIndexOf("|") + 1);
    return key.split(/::|[#:.]/).pop() || key;
  };
  const steps = trail.map((id) => ({ id, name: nameOf(id) }));
  const holderElement = elementId === null ? undefined : world.byId.get(elementId.slice(3));
  const way = holderElement === undefined ? [] : atlas.pathTo(holderElement.at);
  const holder = way.find((p) => drawing.board.at.has(p.id))?.id ?? null;
  const within = (memberKey === null ? way.slice(0, -1) : way).map((p) => p.name).join(" › ");
  const centre: Centre = {
    id: centreId ?? "",
    name: centreId === null ? "" : nameOf(centreId),
    full: memberKey === null ? (holderElement?.full ?? "") : `${holderElement?.full} · ${nameOf(centreId ?? "")}`,
    kind: elementKind(memberKey === null ? (holderElement?.kind ?? "") : (chosenPlace?.member?.kind ?? "")),
    color: (holderElement === undefined ? null : world.graphs[holderElement.graph]?.color) ?? "#5a6b8c",
    within: within === "" ? null : `dans ${within}`,
  };
  const [waits, fails] =
    memberKey === null ? [read.waiting > 0, read.failed.length > 0] : [member.thread === null, member.error !== null];
  const noLink = fails ? "Des liens n'ont pas pu être lus." : waits ? "Lecture des liens…" : "Rien de connu.";
  const threadNote = [
    reason,
    ...(depth === 3 && noThird !== null && reason !== noThird ? [noThird] : []),
    ...(memberKey === null && missing !== null ? [missing] : []),
    ...(memberKey === null && holderElement !== undefined && holderElement.members > 0
      ? [`Les liens comptent ceux ${heldWord(world.graphs[holderElement.graph]?.ontology ?? "", holderElement.kind)}.`]
      : []),
    ...(thread?.packets.some((p) => isPath(p.word)) === true ? [CALLS_ONLY] : []),
  ].filter((x) => x !== null);
  const off = everything ? OF_THE_MAP : null;
  const results = words.trim() !== "" && list === null && (threading ? looking : edge === null && subject === null);

  return (
    <Columns>
      <Column width={COLUMNS.explorer.widths[0]} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "7px 6px" }}>
          <SearchField
            words={words}
            hint={searchHint(holding.map((g) => g.ontology))}
            onWords={(w) => {
              setLooking(true);
              setList(null);
              setLine(null);
              // on the map a new search takes the sheet, in the thread the centre stays
              const none: Record<string, null> = everything
                ? { point: null }
                : { application: null, component: null, choix: null, point: null };
              change({ cherche: w === "" ? null : w, ...(threading ? {} : none) });
            }}
            onEnter={() => setEntered(words.trim())}
            onFocus={() => setLooking(true)}
          />
          {holding.map((g) => (
            <GraphChip
              key={g.id}
              name={g.name}
              color={g.color}
              on={!hidden.has(g.index)}
              onToggle={() =>
                mask(hidden.has(g.index) ? [...hidden].filter((i) => i !== g.index) : [...hidden, g.index])
              }
            />
          ))}
          <Segmented
            label="Profondeur"
            options={refusing<{ value: 1 | 2 | 3; label: string; refused?: string | null }>(
              [
                { value: 1, label: "1" },
                { value: 2, label: "2" },
                { value: 3, label: "3", refused: noThird },
              ],
              off,
            )}
            faint={off !== null}
            value={noThird !== null && depth === 3 ? 2 : depth}
            onChange={(d) => {
              setReason(null);
              change({ depth: d === 1 ? null : String(d) });
            }}
            onRefused={setReason}
          />
          <span aria-hidden="true" style={{ flexBasis: "100%", height: 0 }} />
          <Segmented<"strong" | "all">
            label="Liens"
            options={refusing<{ value: "strong" | "all"; label: string; refused?: string | null }>(
              [
                { value: "strong", label: "Forts" },
                { value: "all", label: "Tous" },
              ],
              off,
            )}
            faint={off !== null}
            onRefused={setReason}
            value={strong ? "strong" : "all"}
            onChange={(l) => change({ liens: l === "all" ? "tous" : null })}
            disabled={threading}
            wide
          />
          <Segmented<Certain>
            label="Certitude"
            options={[
              { value: "all", label: "Tous" },
              { value: "sure", label: "Sûrs" },
              { value: "hypothesis", label: "Hypothèses" },
            ]}
            value={certain}
            onChange={(c) => change({ certitude: c === "all" ? null : c === "sure" ? "surs" : "hypotheses" })}
            wide
          />
          <Segmented<Breadth>
            label="Largeur"
            options={refusing<{ value: Breadth; label: string; refused?: string | null }>(
              [
                { value: 5, label: "5" },
                { value: 10, label: "10" },
                { value: 20, label: "20" },
                { value: "all", label: "Tous" },
              ],
              off,
            )}
            faint={off !== null}
            onRefused={setReason}
            value={breadth}
            onChange={(b) => change({ largeur: b === 10 ? null : b === "all" ? "tous" : String(b) })}
          />
          <Segmented<GroupBy>
            label="Regrouper"
            options={GROUPINGS.map((g) => ({ ...g, refused: off ?? drawing.refused[g.value] }))}
            faint={off !== null}
            value={read.waiting > 0 ? grouping : drawing.grouping}
            onChange={(g) => {
              setReason(null);
              change({ regrouper: g === "none" ? null : GROUP_WORD[g] });
            }}
            onRefused={setReason}
            disabled={threading}
            wide
          />
        </div>
        <div style={{ flex: 1, minHeight: 0 }}>
          {threading ? (
            <GraphFrame
              heading={<Trail steps={steps} onStep={(n) => follow(trail.slice(0, n + 1))} />}
              {...(threadNote.length > 0 ? { note: threadNote.join(" ") } : {})}
              legend={
                <>
                  {read.failed.length > 0 && read.waiting === 0 && memberKey === null && (
                    <Refused
                      title={read.failed.map((f) => `${f.words} (${f.graph}) : ${errorTitle(f.error)}`).join("\n")}
                      onRetry={read.retry}
                    >
                      Des liens ne sont pas lus
                    </Refused>
                  )}
                  {memberKey !== null && member.error !== null && (
                    <Refused title={errorTitle(member.error)} onRetry={member.retry}>
                      Ses liens n'ont pas pu être lus
                    </Refused>
                  )}
                  {membersError !== null && <Refused onRetry={retryMembers}>Ce qu'il contient n'est pas lu</Refused>}
                  {thread?.packets.some((p) => p.hypothesis) === true && (
                    <LegendItem mark="hypothesis">que des hypothèses</LegendItem>
                  )}
                </>
              }
              help="clic sur un nom : il passe au centre · Liens et Regrouper ne servent que sur la carte"
            >
              <ThreadView
                key={centreId}
                world={world}
                thread={thread}
                centre={centre}
                breadth={breadth}
                empty={noLink}
                incomplete={memberKey === null && missing !== null}
                onFollow={(n) => n.id !== null && step(n.id)}
                onMore={showPacket}
              >
                <BackToMap
                  world={world}
                  drawing={onMapNow ?? drawing}
                  bounds={bounds}
                  within={holder}
                  words={wholly ? "Retour à « Tout voir »" : "Retour à la carte"}
                  onBack={() => change({ fil: null }, true)}
                />
              </ThreadView>
            </GraphFrame>
          ) : (
            <GraphFrame
              heading={
                everything ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 12 }}>
                    <GhostButton
                      small
                      onClick={() => {
                        setReason(null);
                        setList(null);
                        setLine(null);
                        change({ voir: null }, true);
                      }}
                    >
                      ← Retour à la carte
                    </GhostButton>
                    <span style={{ fontSize: 14, color: INK, fontWeight: 500 }}>{platform.name} : tout voir</span>
                  </span>
                ) : (
                  <Breadcrumb root={platform.name} path={path} onGo={(n) => goTo(path.slice(0, n).map((p) => p.id))} />
                )
              }
              controls={
                <>
                  {!everything && (
                    <GhostButton
                      small
                      title="Un point pour chaque classe, méthode, table, colonne ou bouton"
                      onClick={() => {
                        setReason(null);
                        setList(null);
                        setLine(null);
                        change({ voir: "tout" }, true);
                      }}
                    >
                      Tout voir
                    </GhostButton>
                  )}
                  <IconButton label="Dézoomer" onClick={() => hands.current?.zoom(1 / 1.3)}>
                    <span aria-hidden="true">−</span>
                  </IconButton>
                  <IconButton label="Zoomer" onClick={() => hands.current?.zoom(1.3)}>
                    <span aria-hidden="true">+</span>
                  </IconButton>
                  <IconButton label="Recentrer" onClick={() => hands.current?.recentre()}>
                    <RecentreIcon />
                  </IconButton>
                </>
              }
              {...(shownNote.length > 0 ? { note: shownNote.join(" ") } : {})}
              legend={
                <Legend
                  drawing={whole ?? drawing}
                  scene={wholeScene ?? scene}
                  partial={partial}
                  read={read}
                  incomplete={missing !== null}
                  warning={warning}
                  onRetry={onRetry}
                  reading={!everything && reading && onMapNow !== null}
                  members={membersError !== null ? retryMembers : null}
                >
                  {cloud !== null && (
                    <>
                      {/* here and not above the drawing, which would move */}
                      {doubted > 0 && (
                        <span title={SHARED_WHY} style={{ color: HYPOTHESIS }}>
                          {plural(doubted, "lien à confirmer, sans trait", "liens à confirmer, sans trait")}
                        </span>
                      )}
                      {named.waiting > 0 && <span role="status">Lecture des noms…</span>}
                      {named.failed.length > 0 && named.waiting === 0 && (
                        <Refused
                          title={named.failed.map((f) => `${f.graph} : ${errorTitle(f.error)}`).join("\n")}
                          onRetry={named.retry}
                        >
                          Des noms ne sont pas lus
                        </Refused>
                      )}
                    </>
                  )}
                </Legend>
              }
              help={
                everything
                  ? inside === null
                    ? "clic sur un rond, puis sur un point"
                    : "clic sur un point : sa fiche et ses liens"
                  : "clic : sa fiche · double-clic : l'ouvrir"
              }
            >
              {allHidden ? (
                <Empty>Tous les graphes sont masqués. Réaffichez-en un ci-dessus.</Empty>
              ) : onMapNow === null ? (
                <Empty>Lecture du contenu des ronds…</Empty>
              ) : (
                // left in place under « Tout voir », so that it comes back with its zoom and what was moved
                <div style={{ display: everything ? "none" : "contents" }}>
                  <ExplorerMap
                    drawing={onMapNow}
                    scene={scene}
                    bounds={bounds}
                    color={(here === undefined ? null : colorOf(world, here.graph)) ?? "#5a6b8c"}
                    chosen={onMap}
                    ghost={ghost}
                    onBounds={setBounds}
                    onChoose={choose}
                    onOpen={open}
                    onLine={(l) => {
                      setList(null);
                      setHover(null);
                      setLine(l.key);
                    }}
                    onHover={setHover}
                    handle={handle}
                  />
                </div>
              )}
              {!allHidden && cloud !== null && wholeScene !== null && (
                <EverythingMap
                  world={world}
                  cloud={cloud}
                  circles={circles}
                  hidden={hidden}
                  lines={wholeScene.lines}
                  marks={marks}
                  chosen={chosenCircle}
                  inside={inside}
                  over={pointFor(hover)}
                  subs={subs}
                  bounds={wholeBounds}
                  view={wholeView}
                  nameOf={(p) => {
                    const things = thingAt(p);
                    const e = world.elements[cloud.owner[p] as number];
                    return things.length > 1
                      ? `${things[0]?.name} et ${count(things.length - 1)} autres`
                      : things[0]?.kind === "member" && e !== undefined
                        ? `${without(things[0].name, e)} · ${e.name}`
                        : `${things[0]?.name}`;
                  }}
                  onBounds={setWholeBounds}
                  onCircle={choose}
                  onPoint={onPoint}
                  onNothing={() => choose(null)}
                  onLine={(l) => {
                    setList(null);
                    setHover(null);
                    setLine(l.key);
                  }}
                  handle={wholeHandle}
                />
              )}
            </GraphFrame>
          )}
        </div>
      </Column>
      <Column width={COLUMNS.explorer.widths[1]} gap={COLUMNS.explorer.gaps[0]}>
        {results ? (
          <SearchResults
            world={world}
            words={words}
            found={found}
            error={search.error}
            onRetry={search.retry}
            further={search.further}
            onMore={search.more}
            hidden={hidden}
            searched={holding.filter((g) => !hidden.has(g.index)).map((g) => g.name)}
            within={(id) => {
              const e = world.byId.get(id.slice(3));
              return e === undefined ? "" : (atlas.pathTo(e.at)[0]?.name ?? "");
            }}
            onHit={(h) => (everything ? choose(h.id) : follow([h.id]))}
          />
        ) : (
          <ExplorerSheet
            chosen={chosen}
            atlas={atlas}
            drawing={whole ?? drawing}
            path={everything ? NO_PATH : path}
            links={links}
            allLinks={read.links}
            missing={missing}
            platform={platform.name}
            codeReadAt={status.data === undefined ? null : codeReadAt(status.data)}
            status={statusByPart}
            partial={partial}
            libraries={model?.libraries ?? []}
            external={(map?.parts ?? []).filter((p) => p.kind === "external_system").map((p) => p.slug)}
            notDrawn={map?.notDrawn ?? null}
            members={members}
            membersFailed={membersError !== null}
            hidden={hidden}
            apps={appEdges}
            onChoose={threading ? (id) => step(id) : choose}
            onOpen={open}
            member={{ thread: member.thread, failed: member.error !== null, retry: member.retry }}
            filtered={hidden.size > 0 || certain !== "all"}
            threading={threading}
            steps={threading ? (noThird !== null && depth === 3 ? 2 : depth) : 1}
            everything={everything}
            onResults={words.trim() === "" ? null : threading ? () => setLooking(true) : () => choose(null)}
            onThread={(id) => follow([id])}
            onPacket={showPacket}
            onFind={find}
            onList={(title, eyebrow, places) => {
              setLine(null);
              setList({ kind: "list", title, eyebrow, places });
            }}
            onHover={setHover}
            onOnly={only}
            onLoops={() => change({ regrouper: GROUP_WORD.loops, voir: null }, everything)}
            onHypotheses={() => change({ certitude: "hypotheses" })}
          />
        )}
      </Column>
    </Columns>
  );
}

function GraphChip({ name, color, on, onToggle }: { name: string; color: string; on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      title={on ? `Masquer : ${name}` : `Montrer : ${name}`}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 7,
        padding: "4px 12px 4px 9px",
        borderRadius: 999,
        border: `1px ${on ? "solid" : "dashed"} ${BORDER}`,
        background: on ? "#ffffff" : "transparent",
        color: on ? INK : SECONDARY,
        fontSize: 12.5,
        lineHeight: "16px",
        cursor: "pointer",
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 9,
          height: 9,
          borderRadius: "50%",
          background: on ? color : "transparent",
          boxShadow: `inset 0 0 0 1.5px ${on ? color : DISABLED}`,
        }}
      />
      {name}
    </button>
  );
}

function Breadcrumb({ root, path, onGo }: { root: string; path: readonly Place[]; onGo: (n: number) => void }) {
  const names = [root, ...path.map((p) => p.name)];
  return (
    <nav
      aria-label="Où l'on est"
      style={{ minWidth: 0, display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: 4, fontSize: 14 }}
    >
      {names.map((n, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the path is ordered, and two steps may share a name
        <Fragment key={`${i}:${n}`}>
          {i > 0 && (
            <span aria-hidden="true" style={{ color: SECONDARY }}>
              ›
            </span>
          )}
          {i === names.length - 1 ? (
            <span aria-current="location" style={{ color: INK, fontWeight: 500 }}>
              {n}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => onGo(i)}
              style={{ padding: 0, border: 0, background: "none", color: "#0058ab", fontSize: 14, cursor: "pointer" }}
            >
              {n}
            </button>
          )}
        </Fragment>
      ))}
    </nav>
  );
}

/** Only what is on screen; the links not drawn, and the reads that wait or failed. */
function Legend({
  drawing,
  scene,
  partial,
  read,
  incomplete,
  warning,
  onRetry,
  reading,
  members,
  children,
}: {
  drawing: Composition;
  scene: Scene;
  partial: ReadonlySet<string>;
  read: ReturnType<typeof useLinks>;
  incomplete: boolean;
  warning: string | null;
  onRetry: () => void;
  reading: boolean;
  members: (() => void) | null;
  children?: ReactNode;
}) {
  // while links are missing, no line says how sure it is
  const has = (level: string) => !incomplete && drawing.drawn.some((e) => !e.route && e.level === level);
  const failed = read.failed.length;
  return (
    <>
      {children}
      {read.waiting > 0 && <span role="status">Les ronds sont là, les liens arrivent…</span>}
      {reading && <span role="status">Lecture du contenu des ronds…</span>}
      {failed > 0 && read.waiting === 0 && (
        <Refused
          title={read.failed.map((f) => `${f.words} (${f.graph}) : ${errorTitle(f.error)}`).join("\n")}
          onRetry={read.retry}
        >
          Des liens ne sont pas lus
        </Refused>
      )}
      {warning !== null && <Refused onRetry={onRetry}>{warning}</Refused>}
      {members !== null && <Refused onRetry={members}>Membres non lus</Refused>}
      {has("asserted") && <LegendItem mark="asserted">affirmé</LegendItem>}
      {has("confirmed") && <LegendItem mark="confirmed">confirmé</LegendItem>}
      {has("hypothesis") && <LegendItem mark="hypothesis">hypothèse</LegendItem>}
      {drawing.drawn.some((e) => e.route) && <LegendItem mark="route">route</LegendItem>}
      {drawing.board.loops.length > 0 && <LegendItem mark="loop">boucle</LegendItem>}
      {[...scene.looks.values()].some((l) => l.loop) && <LegendItem mark="looped">dans une boucle</LegendItem>}
      {drawing.discs.some((d) => partial.has(d.place.id)) && <LegendItem mark="gap">lue en partie</LegendItem>}
      {scene.hazy && <span>{count(drawing.drawn.length)} traits en pâle, nets au clic sur un rond</span>}
      {drawing.undrawn > 0 && (
        <span>{plural(drawing.undrawn, "trait plus faible non dessiné", "traits plus faibles non dessinés")}</span>
      )}
    </>
  );
}

function Refused({ children, title, onRetry }: { children: ReactNode; title?: string; onRetry: () => void }) {
  return (
    <span role="alert" title={title} style={{ display: "inline-flex", alignItems: "center", gap: 8, color: ALERT }}>
      {children}
      <GhostButton small onClick={onRetry}>
        Réessayer
      </GhostButton>
    </span>
  );
}
