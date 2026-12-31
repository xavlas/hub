// What the Explorer computes before drawing, on invented hubs: the elements and their links, the places they fall
// into, the level drawn (Largeur, Familles, Étages, Boucles, Genre), and where the circles go, none over another.
import { beforeAll, describe, expect, it } from "vitest";
import type { ComponentInfo } from "../../../src/tower/api/mcp.ts";
import {
  type Composition,
  compose,
  familyNotes,
  resolve,
  type Settings,
  tail,
  wrapped,
} from "../../../src/tower/explorer/compose.ts";
import {
  areaOf,
  type Certain,
  type Edge,
  edgesBetween,
  familiesIn,
  floorRows,
  isTest,
  type Links,
  largest,
  linksUnder,
  loopBands,
} from "../../../src/tower/explorer/level.ts";
import { type Atlas, buildAtlas, type Contents, type Part, type Place } from "../../../src/tower/explorer/places.ts";
import { missingLinks } from "../../../src/tower/explorer/reads.ts";
import { buildScene } from "../../../src/tower/explorer/scene.ts";
import { readLinks, readWorld, type World } from "../../../src/tower/explorer/world.ts";
import { classAt, documentsOnly, InventedHub, keyed, monolith, platform } from "./invented.ts";

const SIZES = [
  { width: 1090, height: 620 },
  { width: 1530, height: 800 },
  { width: 2110, height: 1010 },
];
const NOTHING: ReadonlySet<number> = new Set();
/** The members of every element, by circle id. */
const members: Map<string, Contents> = new Map();

interface Drawn {
  world: World;
  atlas: Atlas;
  links: Links;
  draw: (
    path?: string[],
    settings?: Partial<Settings>,
    more?: {
      bounds?: { width: number; height: number };
      hidden?: ReadonlySet<number>;
      certain?: Certain;
      missing?: string | null;
      keep?: string | null;
    },
  ) => Composition;
}

function drawn(hub: InventedHub, apps: readonly Edge[] = [], partial: ReadonlySet<string> = new Set()): Drawn {
  const world = readWorld(hub.result()) as World;
  const all = readLinks(world, hub.linkRows()).links;
  const parts: Part[] = hub.map
    .filter((r) => r[1] === null && r[4] !== "library")
    .map((r) => ({ slug: String(r[0]), kind: String(r[4]) }));
  const own = parts.filter((p) => p.kind !== "external_system");
  const components = new Map<string, ComponentInfo[]>();
  for (const p of own) {
    const lines = (hub.components.get(p.slug) ?? []).map((l): ComponentInfo => {
      const [name, document, ...paths] = l.split("|");
      return { name: name as string, document: document || null, paths };
    });
    if (lines.length > 0) components.set(own.length > 1 ? p.slug : "", lines);
  }
  const atlas = buildAtlas({ world, parts, components });
  return {
    world,
    atlas,
    links: linksUnder(world, all, "all", NOTHING),
    draw: (
      path = [],
      settings = {},
      {
        bounds = SIZES[0] as (typeof SIZES)[number],
        hidden = NOTHING,
        certain = "all",
        missing = null,
        keep = null as string | null,
      } = {},
    ) => {
      const s: Settings = { depth: 1, breadth: 10, strong: true, grouping: "none", ...settings };
      const links = linksUnder(world, all, certain, hidden);
      return compose({
        atlas,
        path: resolve(atlas, path, links, hidden, s.breadth),
        links,
        hidden,
        settings: s,
        bounds,
        members,
        apps,
        partial,
        missing,
        keep,
      });
    },
  };
}

/** Circles over each other, or out of the drawn world. */
function wrong(c: Composition, bounds: { width: number; height: number }): string[] {
  const out: string[] = [];
  const at = c.discs.flatMap((d) => {
    const p = c.board.at.get(d.place.id);
    if (p === undefined) out.push(`${d.place.name} has no place`);
    return p === undefined ? [] : [{ d, p }];
  });
  const k = c.board.spread;
  at.forEach((a, i) => {
    if (
      Math.abs(a.p.x - bounds.width / 2) > (bounds.width * k) / 2 + 1 ||
      Math.abs(a.p.y - bounds.height / 2) > (bounds.height * k) / 2 + 1
    )
      out.push(`${a.d.place.name} is out of the frame`);
    for (const b of at.slice(i + 1))
      if (Math.hypot(a.p.x - b.p.x, a.p.y - b.p.y) < a.d.r + b.d.r - 1)
        out.push(`${a.d.place.name} over ${b.d.place.name}`);
  });
  return out;
}
const named = (places: readonly Place[]) => places.map((p) => p.name);
const of = (c: Composition, name: string): Place => c.circles.find((p) => p.name === name) as Place;

describe("the elements and their links", () => {
  it("names and colours every graph, the ones it does not know included", () => {
    const { world } = drawn(monolith());
    expect(world.graphs.map((g) => g.name)).toEqual(["Code", "Écrans", "Base de données", "Contracts"]);
    expect(new Set(world.graphs.map((g) => g.color)).size).toBe(4);
  });

  it("gives a method to its class, in the same folder when the file differs, and never merges two namesakes", () => {
    const hub = new InventedHub();
    hub.classes("technical/x", null, "one/", ["Clock"]);
    hub.classes("technical/x", null, "two/", ["Clock", "Bell"]);
    const method = (file: string, owner: string) => `${file}\n${owner}\nm`;
    hub.link(["technical/x", method("two/bell.cpp", "Bell")], ["technical/x", method("two/clock_run.cpp", "Clock")]);
    // a class the hub holds twice, named from a third folder: nobody knows which one
    hub.link(["technical/x", method("two/bell.cpp", "Bell")], ["technical/x", method("three/x.cpp", "Clock")]);
    const world = readWorld(hub.result()) as World;
    const { links, outside } = readLinks(world, hub.linkRows());
    expect(links.map((l) => [world.elements[l.source]?.id, world.elements[l.target]?.id])).toEqual([
      ["technical/x|two/bell.cpp#Bell", "technical/x|two/clock.cpp#Clock"],
    ]);
    expect(outside).toBe(1);
  });

  it("keeps the links a certainty asks for, and none of a hidden graph", () => {
    const d = drawn(monolith());
    const edge = (c: Composition, a: string, b: string) =>
      c.edges.find((e) => e.source === of(c, a).id && e.target === of(c, b).id);
    expect(edge(d.draw(), "Fleet", "Billing")?.level).toBe("hypothesis");
    expect(edge(d.draw([], {}, { certain: "sure" }), "Fleet", "Billing")).toBeUndefined();
    expect(d.draw([], {}, { certain: "hypothesis" }).edges).toHaveLength(2);
    const without = d.draw([], {}, { hidden: new Set([1]) });
    expect(named(without.circles)).not.toContain("Écrans");
    expect(without.edges.some((e) => e.source.includes("web_ui"))).toBe(false);
  });
});

describe("the places", () => {
  it("starts one application on its components and one circle per other graph", () => {
    const c = drawn(monolith()).draw();
    expect(named(c.circles)).toEqual([
      "Stock",
      "Orders",
      "Billing",
      "Fleet",
      "Shared base",
      "Code hors composant",
      "Écrans",
      "Base de données",
      "Contracts",
    ]);
  });

  it("starts several applications on one circle each, systems outside included, shared libraries left out", () => {
    const d = drawn(platform());
    expect(named(d.draw().circles).sort()).toEqual(["admin", "mail", "orders", "stock", "web"]);
    // an application of code only opens on its classes
    expect(named(d.draw(["app:web"]).circles)).toEqual(["web01", "web02", "web03", "web04"]);
    expect(d.atlas.application("common")?.items).toHaveLength(4);
  });

  it("opens code without components by folders, once the common path is removed", () => {
    const hub = new InventedHub();
    hub.part("till", "server");
    const many = (p: string) => Array.from({ length: 15 }, (_, i) => `${p}${i}`);
    hub.classes("technical/till", null, "home/src/sales/", many("Sale"));
    hub.classes("technical/till", null, "home/src/print/", many("Print"));
    const c = drawn(hub).draw(["graph:technical/till@"]);
    expect(named(c.circles)).toEqual(["print", "sales"]);
  });

  it("takes a component declared as a single file", () => {
    const hub = new InventedHub();
    hub.part("till", "server", ["Printing||src/print.cpp", "Sales||src/sales"]);
    hub.classes("technical/till", null, "src/", ["Print"]);
    hub.classes(
      "technical/till",
      null,
      "src/sales/",
      Array.from({ length: 30 }, (_, i) => `Sale${i}`),
    );
    expect(
      drawn(hub)
        .draw()
        .circles.map((p) => [p.name, p.items.length]),
    ).toEqual([
      ["Sales", 30],
      ["Printing", 1],
    ]);
  });

  it("draws a hub of a few documents directly, and says nothing of a landscape it does not have", () => {
    expect(drawn(documentsOnly()).draw().circles).toHaveLength(6);
    expect(named(drawn(documentsOnly(40)).draw().circles)).toEqual(["Règles et documents"]);
  });

  it("finds the way to an element, and stops at the first place an old address no longer names", () => {
    const d = drawn(monolith());
    const at = d.world.find("technical/depot", "src/stock/stock07.cpp", "Stock07", false);
    expect(named(d.atlas.pathTo(at?.at as number))).toEqual(["Stock", "Stock07"]);
    expect(named(resolve(d.atlas, ["comp:/Stock", "el:gone"], d.links, NOTHING, 10))).toEqual(["Stock"]);
  });
});

describe("the width", () => {
  it("keeps the most linked and folds the others into one circle that holds them", () => {
    const d = drawn(monolith());
    const stock = d.draw().places.get("comp:/Stock") as Place;
    const all = d.atlas.contents(stock);
    const { shown, rest } = largest(d.world, stock, all, 10, d.links.degree);
    expect(shown).toHaveLength(10);
    expect(rest).toMatchObject({ name: "+ 38 autres" });
    expect(rest?.others).toHaveLength(38);
    // a quarter more is kept rather than a circle for two or three
    expect(largest(d.world, stock, all.slice(0, 12), 10, d.links.degree).rest).toBeNull();
    // graphs other than the code always show
    expect(named(d.draw([], { breadth: 5 }).discs.map((x) => x.place))).toContain("Contracts");
  });

  it("draws the one asked for besides the largest, and counts it no more among the others", () => {
    const d = drawn(monolith());
    const plain = d.draw(["comp:/Stock"]);
    const rest = (c: Composition) => c.discs.map((x) => x.place).find((p) => p.kind === "rest");
    const last = rest(plain)?.others?.at(-1) as Place;
    const kept = d.draw(["comp:/Stock"], {}, { keep: last.id });
    expect(plain.board.at.has(last.id)).toBe(false);
    expect(kept.board.at.has(last.id)).toBe(true);
    expect(rest(kept)).toMatchObject({ name: "+ 37 autres" });
    expect(kept.discs).toHaveLength(plain.discs.length + 1);
  });

  it("shows the most linked members of a class or a table, wherever their name stands", () => {
    const hub = monolith();
    const column = (name: string, usedBy: number) => ({
      key: `column:ITEM_01.${name}`,
      name,
      kind: "column",
      file: null,
      line: null,
      uses: 0,
      usedBy,
      unresolved: 0,
      names: [],
    });
    const names = Array.from({ length: 30 }, (_, i) => `A_${String(i).padStart(2, "0")}`);
    const all = [...names.map((n) => column(n, 1)), column("Z_LAST", 280)];
    members.set("el:database/depot|table:ITEM_01", { total: 31, unresolved: 0, members: all });
    const c = drawn(hub).draw(["graph:database/depot@", "el:database/depot|table:ITEM_01"]);
    members.clear();
    const shown = c.discs.filter((x) => !x.outside).map((x) => x.place.name);
    expect(shown[0]).toBe("Z_LAST");
    expect(shown).toHaveLength(11);
  });

  it("puts a screen without a name in words after the others, and tells screens of one name apart", () => {
    const hub = new InventedHub();
    hub.part("depot", "server");
    hub.filed("web_ui/depot", "web_ui", "template", [
      ["template:a/One.rc#LIST_A", "Search", "a/One.rc"],
      ["template:b/Two.rc#LIST_B", "Search", "b/Two.rc"],
      ["template:b/Two.rc#LIST_C", "Search", "b/Two.rc"],
      ["template:b/Two.rc#MAIN_FRAME", "MAIN_FRAME", "b/Two.rc"],
      ["template:b/Two.rc#LIST_D", "Order", "b/Two.rc"],
    ]);
    for (const k of ["a/One.rc#LIST_A", "b/Two.rc#LIST_B", "b/Two.rc#LIST_C", "b/Two.rc#LIST_D"])
      hub.link(["web_ui/depot", keyed("template", "b/Two.rc#MAIN_FRAME")], ["web_ui/depot", keyed("template", k)]);
    const h = drawn(hub);
    const all = h.atlas.contents(h.atlas.hub);
    expect(named(largest(h.world, h.atlas.hub, all, "all", h.links.degree).shown).at(-1)).toBe("MAIN_FRAME");
    expect(named(all).sort()).toEqual([
      "MAIN_FRAME",
      "Order",
      "Search (One)",
      "Search (Two, LIST_B)",
      "Search (Two, LIST_C)",
    ]);
  });

  it("writes how many links it leaves out", () => {
    const c = drawn(monolith()).draw();
    const every = drawn(monolith()).draw([], { strong: false });
    expect(c.undrawn).toBe(every.drawn.length - c.drawn.length);
    expect(every.undrawn).toBe(0);
  });
});

describe("levels and loops", () => {
  let d: Drawn;
  beforeAll(() => {
    d = drawn(monolith());
  });

  it("gives a level its row, a loop its members on several, ringed", () => {
    const c = d.draw([], { grouping: "floors" });
    expect(c.floors?.loops.map((l) => [...l].sort())).toEqual([["comp:/Orders", "comp:/Stock"]]);
    expect(c.board.loops).toHaveLength(0);
    const level = (id: string) => c.floors?.levelOf.get(id) as number;
    // the strongest direction orders the two: Orders calls Stock 60 times, Stock calls Orders 4 times
    expect(level("comp:/Orders")).toBeGreaterThan(level("comp:/Stock"));
    expect(level("comp:/Billing")).toBeGreaterThan(level("comp:/Orders"));
    expect(level("comp:/Shared base")).toBe(0);
    expect(c.board.floors.map((f) => f.title)).toEqual(["étage 4", "étage 3", "étage 2", "étage 1", "étage 0"]);
    expect(c.board.floors.every((f) => f.ys.length === 1)).toBe(true);
    expect(c.notes[0]).toBe("Étages dans le sens des liens les plus forts ; 1 lien plus faible remonte.");
    expect(c.notes[1]).toBe("Cerclés de rouge : 2 éléments qui dépendent les uns des autres.");
    // every name beside its circle, the other graphs in the levels too
    expect(c.discs.every((x) => x.beside !== null)).toBe(true);
    expect(c.floors?.levelOf.has("graph:database/depot@")).toBe(true);
    const s = buildScene({
      world: d.world,
      drawing: c,
      focus: null,
      chosen: null,
      line: null,
      depth: 1,
      partial: new Set(),
    });
    expect([...s.looks].filter(([, l]) => l.loop).map(([id]) => id)).toEqual(
      expect.arrayContaining(["comp:/Orders", "comp:/Stock"]),
    );
    expect([...s.looks].filter(([, l]) => l.loop)).toHaveLength(2);
  });

  it("computes on every circle, whatever the width draws", () => {
    const circles = d.atlas.contents(d.atlas.hub);
    const floors = floorRows(d.world, circles, edgesBetween(d.world, d.links, circles));
    const narrow = d.draw([], { grouping: "floors", breadth: 5 });
    expect(narrow.floors?.rows).toEqual(floors.rows);
  });

  it("follows the certainty asked", () => {
    const sure = d.draw([], { grouping: "loops" }, { certain: "hypothesis" });
    expect(sure.bands).toBeNull();
    expect(sure.notes).toContain("Aucune boucle vue entre ces éléments.");
  });

  it("reads screens in clicks from the way in, and says that a loop between screens is normal", () => {
    const c = d.draw(["graph:web_ui/depot@"], { grouping: "floors", breadth: "all" });
    expect(c.floors?.rows.map((r) => r.title)).toEqual(["entrée", "1 clic", "2 clics"]);
    expect(c.board.loops).toHaveLength(0);
    const loops = d.draw(["graph:web_ui/depot@"], { grouping: "loops" });
    expect(loops.notes.join(" ")).toMatch(/Entre écrans, une boucle est normale/);
  });

  it("orders the inside of a loop that holds more than half of the level", () => {
    const hub = new InventedHub();
    hub.part("ring", "server");
    const names = Array.from({ length: 8 }, (_, i) => `Ring${i}`);
    hub.classes("technical/ring", null, "src/", names);
    const end = (i: number): [string, string] => ["technical/ring", classAt("src/", names[i] as string)];
    for (let i = 0; i < 7; i++) hub.link(end(i), end(i + 1), "calls", "asserted", 9);
    hub.link(end(7), end(0));
    const r = drawn(hub);
    const circles = r.atlas.contents(r.atlas.hub);
    const [band] = loopBands(r.world, circles, edgesBetween(r.world, r.links, circles)).bands;
    expect(band?.title).toBe("Boucle de 8");
    expect(band?.loops[0]?.rows?.flat().map((id) => id.slice(-5))).toEqual(names);

    // « Boucles » frames it: a row each, from top to bottom, every name beside its circle; « Étages » gives the same order
    const levels = r.draw([], { grouping: "floors" }).floors?.rows.flatMap((x) => x.ids.map((id) => id.slice(-5)));
    expect(levels).toEqual(names);
    for (const bounds of SIZES) {
      const c = r.draw([], { grouping: "loops" }, { bounds });
      const [box] = c.board.loops;
      expect(c.board.loops).toHaveLength(1);
      expect(box?.rows?.flatMap((x) => x.ids).map((id) => id.slice(-5))).toEqual(names);
      const heights = names.map((n) => c.board.at.get(c.discs.find((d) => d.place.name === n)?.place.id ?? "")?.y ?? 0);
      expect(heights).toEqual([...heights].sort((x, y) => x - y));
      expect(new Set(heights).size).toBeGreaterThan(3);
      expect(c.discs.every((d) => d.beside !== null)).toBe(true);
      expect(c.notes.join(" ")).toContain("8 éléments qui dépendent tous les uns des autres");
    }
  });

  it("rings only the loop looked at when most of the drawn circles are in one", () => {
    const hub = new InventedHub();
    hub.part("rings", "server");
    const names = ["A0", "A1", "A2", "B0", "B1", "Alone"];
    hub.classes("technical/rings", null, "src/", names);
    const end = (n: string): [string, string] => ["technical/rings", classAt("src/", n)];
    for (const [a, b] of ["A0 A1", "A1 A2", "A2 A0", "B0 B1", "B1 B0", "Alone A0"].map((l) => l.split(" ")))
      hub.link(end(a as string), end(b as string));
    const r = drawn(hub);
    const c = r.draw([], { grouping: "floors" });
    expect(c.ringOne).toBe(true);
    expect(c.notes.join(" ")).toContain("5 éléments sont pris dans 2 boucles");
    expect(c.notes.join(" ")).not.toContain("Cerclés de rouge");
    const ringed = (focus: string | null) => {
      const id = c.discs.find((x) => x.place.name === focus)?.place.id ?? null;
      const s = buildScene({
        world: r.world,
        drawing: c,
        focus: id,
        chosen: null,
        line: null,
        depth: 1,
        partial: new Set(),
      });
      return c.discs
        .filter((x) => s.looks.get(x.place.id)?.loop === true)
        .map((x) => x.place.name)
        .sort();
    };
    expect(ringed(null)).toEqual([]);
    expect(ringed("A1")).toEqual(["A0", "A1", "A2"]);
    expect(ringed("B0")).toEqual(["B0", "B1"]);
    expect(ringed("Alone")).toEqual([]);
    // half of them or fewer: ringed at once
    expect(d.draw([], { grouping: "floors" }).ringOne).toBe(false);
  });

  it("counts each kind, and says why a grouping has no meaning", () => {
    const c = d.draw([], { grouping: "kind" });
    expect(c.bands?.bands.map((b) => [b.title, b.sub])).toEqual([
      ["Composants", "5"],
      ["Graphes", "4"],
    ]);
    const table = d.draw(["graph:database/depot@", "el:database/depot|table:ITEM_01"], { grouping: "families" });
    expect(table.grouping).toBe("none");
    expect(table.refused.families).toEqual(expect.any(String));
  });
});

describe("families", () => {
  it("tells families around namesakes apart by a second element", () => {
    const d = drawn(monolith());
    const heads = () =>
      familiesIn(d.atlas, d.atlas.hub, d.links, NOTHING).circles.filter((c) => c.kind === "family" && c.graph === 0);
    for (const c of heads().slice(0, 4))
      Object.assign(d.world.elements[c.items[0] as number] as object, { name: "Main" });
    const names = heads().map((c) => c.name);
    expect(names.filter((n) => /autour de Main, /i.test(n))).toHaveLength(4);
    expect(new Set(names).size).toBe(names.length);
  });

  it("sets apart what everything uses, and groups what links together, graph by graph", () => {
    const d = drawn(monolith());
    const { circles } = familiesIn(d.atlas, d.atlas.hub, d.links, NOTHING);
    const code = circles.filter((c) => d.world.graphs[c.graph as number]?.ontology === "technical");
    const bases = code.filter((c) => c.kind === "base");
    expect(bases.length).toBeGreaterThan(0);
    for (const b of bases) for (const at of b.items) expect(d.world.elements[at]?.file).toMatch(/^src\/shared_base\//);
    expect(code.filter((c) => c.kind === "family").length).toBeGreaterThan(8);
    // a graph with no families stays one circle
    expect(named(circles)).toContain("Contracts");
  });

  it("names a family by the component most of it belongs to, then by its first element; never by a test", () => {
    const d = drawn(monolith());
    const names = () => familiesIn(d.atlas, d.atlas.hub, d.links, NOTHING).circles.map((c) => c.name);
    expect(names().some((n) => /^Stock, autour de Stock\d\d$/.test(n))).toBe(true);
    // inside a component, its name says nothing
    const stock = d.draw().places.get("comp:/Stock") as Place;
    const inside = familiesIn(d.atlas, stock, d.links, NOTHING).circles.filter((c) => c.kind === "family");
    expect(inside.every((c) => c.name.startsWith("Autour de Stock"))).toBe(true);
    const head = d.world.elements[inside[0]?.items[0] as number];
    const before = inside[0]?.name;
    Object.assign(head as object, { file: `tests/${head?.file}` });
    const after = familiesIn(d.atlas, stock, d.links, NOTHING).circles.find((c) => c.items[0] === head?.at);
    expect(after?.name).not.toBe(before);
    for (const [file, name] of [
      ["src/tests/a.cpp", "Order"],
      ["TU/a.cpp", "Order"],
      ["src/a.cpp", "TUOrder"],
      ["src/a.java", "OrderTest"],
      ["src/a.spec.ts", "order"],
    ] as const)
      expect(isTest({ file, name })).toBe(true);
    for (const name of ["Testament", "Contest", "TUX", "Order"])
      expect(isTest({ file: "src/latest/a.cpp", name })).toBe(false);
  });

  it("says « Surtout » for a component clearly ahead without a majority, and none when two are close", () => {
    const area = (...sizes: number[]) => {
      const at = sizes.flatMap((n, i) =>
        Array.from({ length: n }, () => ["Billing", "Stock", "Fleet", null][i] ?? null),
      );
      return areaOf(
        at.map((_, i) => i),
        (i) => at[i] ?? null,
      );
    };
    expect(area(6, 4)).toBe("Billing");
    expect(area(4, 2, 2, 2)).toBe("Surtout Billing");
    expect(area(5, 5)).toBeNull();
    expect(area(4, 3, 3)).toBeNull();
    expect(area(3, 2, 2, 3)).toBeNull();
    expect(area(1, 1, 1, 7)).toBeNull();
  });

  it("draws them as circles of all their elements, and says they are leads", () => {
    const c = drawn(monolith()).draw([], { grouping: "families" });
    const family = c.discs.find((x) => x.place.kind === "family");
    expect(family?.inner).toHaveLength(family?.place.items.length as number);
    expect(c.notes[0]).toMatch(/^25 familles, dont 10 dessinées : /);
    expect(c.notes).toContain("Des pistes à discuter : ouvrez un composant pour mieux les lire.");
  });
});

describe("where the circles go", () => {
  const cases: [string, () => Drawn, string[], Partial<Settings>][] = [];
  for (const grouping of ["none", "families", "floors", "loops", "kind"] as const) {
    cases.push([`the monolith, ${grouping}`, () => drawn(monolith()), [], { grouping }]);
    cases.push([`a component, ${grouping}`, () => drawn(monolith()), ["comp:/Stock"], { grouping, breadth: 20 }]);
  }
  cases.push(["the monolith at depth 2", () => drawn(monolith()), [], { depth: 2 }]);
  cases.push(["the monolith at depth 3", () => drawn(monolith()), [], { depth: 3 }]);
  cases.push(["every class of a component", () => drawn(monolith()), ["comp:/Stock"], { breadth: "all" }]);
  cases.push(["a table", () => drawn(monolith()), ["graph:database/depot@", "el:database/depot|table:ITEM_01"], {}]);
  cases.push(["several applications", () => drawn(platform()), [], {}]);
  cases.push(["documents only", () => drawn(documentsOnly()), [], {}]);
  it.each(cases)("%s: no circle over another at the three sizes", (_, make, path, settings) => {
    const d = make();
    for (const bounds of SIZES) expect(wrong(d.draw(path, settings, { bounds }), bounds)).toEqual([]);
  });

  it("lays out the same level the same way", () => {
    const at = () => [...drawn(monolith()).draw().board.at].map(([id, p]) => [id, p.x, p.y]);
    expect(at()).toEqual(at());
  });
});

describe("the scene", () => {
  it("shows every link of the circle looked at, with its number, and fades the rest", () => {
    const d = drawn(monolith());
    const drawing = d.draw();
    const base = { world: d.world, drawing, chosen: null, line: null, depth: 1 as const, partial: new Set<string>() };
    const rest = buildScene({ ...base, focus: null });
    expect(rest.lines).toHaveLength(drawing.drawn.length);
    const focus = buildScene({ ...base, focus: "comp:/Stock", chosen: "comp:/Stock" });
    const own = drawing.edges.filter((e) => e.source === "comp:/Stock" || e.target === "comp:/Stock");
    expect(focus.lines.filter((l) => l.label !== null && l.label !== undefined).length).toBe(own.length);
    expect(focus.looks.get("graph:contracts/depot@")?.state).toBe("faded");
  });

  it("draws more than a hundred lines very pale, whatever the grouping, until a circle is looked at", () => {
    const d = drawn(monolith());
    const look = (settings: Partial<Settings>, focus: string | null) => {
      const drawing = d.draw(["comp:/Stock"], { breadth: "all", strong: false, ...settings });
      const base = { world: d.world, drawing, chosen: focus, line: null, depth: 1, partial: NOTHING as never };
      return { n: drawing.drawn.length, scene: buildScene({ ...base, focus }) };
    };
    for (const grouping of ["none", "floors", "loops"] as const) {
      const rest = look({ grouping }, null);
      expect(rest.n).toBeGreaterThan(100);
      expect(rest.scene.hazy).toBe(true);
      expect(Math.max(...rest.scene.lines.map((l) => l.opacity))).toBeLessThan(0.15);
      const id = "el:technical/depot|src/stock/stock01.cpp#Stock01";
      const { scene } = look({ grouping }, id);
      expect(scene.hazy).toBe(false);
      const strong = scene.lines.filter((l) => l.opacity > 0.5);
      expect(strong.length).toBeGreaterThan(0);
      expect(strong.every((l) => l.edge.source === id || l.edge.target === id)).toBe(true);
    }
    // few lines: as before
    const few = buildScene({
      world: d.world,
      drawing: d.draw(),
      focus: null,
      chosen: null,
      line: null,
      depth: 1,
      partial: NOTHING as never,
    });
    expect(few.hazy).toBe(false);
    expect(Math.max(...few.lines.map((l) => l.opacity))).toBeGreaterThan(0.5);
  });

  it("dashes a pair of hypotheses only", () => {
    const d = drawn(monolith());
    const drawing = d.draw([], { strong: false });
    const s = buildScene({
      world: d.world,
      drawing,
      focus: null,
      chosen: null,
      line: null,
      depth: 1,
      partial: new Set(),
    });
    const dashed = s.lines.filter((l) => l.dash !== null && l.dash !== undefined).map((l) => l.key);
    expect(dashed).toEqual(["comp:/Fleet>comp:/Billing", "graph:contracts/depot@>graph:database/depot@"]);
  });
});

it("says no level, no loop and no family while a link is missing", () => {
  const missing = missingLinks({
    waiting: 0,
    failed: [{ graph: "technical/depot", words: "les appels du code", error: {} as never }],
  });
  expect(missing).toBe("Non lus : les appels du code. Étages, boucles, familles et nombres de liens les attendent.");
  const d = drawn(monolith());
  for (const grouping of ["floors", "loops", "families"] as const) {
    const c = d.draw([], { grouping }, { missing });
    expect(c.grouping).toBe("none");
    expect(c.refused[grouping]).toBe(missing);
  }
  expect(missingLinks({ waiting: 0, failed: [] })).toBeNull();
});

it("cuts the beginning of a long name, keeps its end", () => {
  expect(tail("PKG_INVOICE_PARCELS_ORDERS", 16)).toBe("…PARCELS_ORDERS");
  expect(wrapped("SearchWaitingOrdersDialog")).toEqual(["SearchWaitingOrders", "Dialog"]);
  const lines = wrapped("PKG_WAREHOUSE_INVOICE_PARCELS_OF_ALL_ORDERS");
  expect(lines).toHaveLength(2);
  expect(lines[0]).toMatch(/^…/);
  expect(lines[1]).toMatch(/ORDERS$/);
});

it("keeps the links of an application read in part from placing it", () => {
  const hub = new InventedHub();
  hub.part("a");
  hub.part("b");
  hub.kind("web_ui/x", "web_ui", "template", ["One"], "a");
  hub.kind("web_ui/x", "web_ui", "template", ["Two"], "b");
  hub.link(["web_ui/x", keyed("template", "One")], ["web_ui/x", keyed("template", "Two")], "navigates");
  const c = drawn(hub, [], new Set(["app:a"])).draw([], { grouping: "floors" });
  expect(c.floors?.rows.map((r) => [r.title, r.ids])).toEqual([
    ["étage 0", ["app:b"]],
    ["lues en partie", ["app:a"]],
  ]);
});

describe("a path only a shared program carries", () => {
  it("is on no line of the map and in no number, and is an assumption for Certitude", () => {
    const hub = new InventedHub();
    hub.kind("database/depot", "database", "table", ["Ledger", "Stock"]);
    hub.kind("batch/depot", "batch", "start_point", ["Lent"]);
    const job: [string, string] = ["batch/depot", keyed("start_point", "Lent")];
    hub.link(job, ["database/depot", keyed("table", "Ledger")], "reaches_data", "shared", 9);
    hub.link(job, ["database/depot", keyed("table", "Stock")], "reaches_data");
    const world = readWorld(hub.result()) as World;
    const all = readLinks(world, hub.linkRows()).links;
    const kept = (certain: Certain) => {
      const l = linksUnder(world, all, certain, NOTHING);
      return [l.list.length, l.shared.length, [...l.degree].reduce((a, b) => a + b, 0)];
    };
    expect(kept("all")).toEqual([1, 1, 2]);
    expect(kept("sure")).toEqual([1, 0, 2]);
    expect(kept("hypothesis")).toEqual([0, 1, 0]);
  });
});

describe("the number of families said under the drawing", () => {
  const world = {
    graphs: ["technical", "web_ui", "database", "batch"].map((ontology) => ({ ontology })),
  } as unknown as World;
  const some = (kind: Place["kind"], graph: number, n: number, name = ""): Place[] =>
    Array.from({ length: n }, (_, i) => ({ id: `${kind}${graph}${i}`, kind, name, graph, items: [], app: null }));

  it("counts them by graph, says what is drawn, and names what is no family", () => {
    const code = some("family", 0, 3);
    const all = [...code, ...some("family", 1, 2), ...some("family", 2, 1)];
    const bases = ["code", "écrans"].flatMap((n, i) => some("base", i, 1, `Socle commun (${n})`));
    const jobs = some("graph", 3, 1, "Traitements par lots");
    expect(familyNotes(world, [...all, ...bases, ...jobs], [...code, ...bases, ...jobs], 1200)).toEqual([
      "6 familles, dont 3 dessinées : 3 de code, 2 d'écrans, 1 de base.",
      "Hors familles : les socles communs, «\u00a0Traitements par lots\u00a0» et 1 200 éléments trop peu liés.",
    ]);
    const split = [...some("base", 0, 1, "Socle technique"), ...some("base", 0, 1, "Objets métier partagés")];
    expect(familyNotes(world, [...all, ...split, ...bases], all)[1]).toBe(
      "Hors familles : les socles et «\u00a0Objets métier partagés\u00a0».",
    );
  });

  it("keeps the singular, and says nothing more when all are drawn", () => {
    const one = some("family", 0, 1);
    expect(familyNotes(world, one, one)).toEqual(["1 famille de code."]);
    expect(familyNotes(world, [...one, ...some("base", 0, 1, "Socle commun (code)")], one)[1]).toBe(
      "Hors familles : «\u00a0Socle commun (code)\u00a0».",
    );
    expect(familyNotes(world, some("graph", 3, 2), [])).toEqual([]);
  });

  it("says there is none instead of how they are named", () => {
    const d = drawn(monolith());
    const alone = d.draw([], { grouping: "families" }, { hidden: new Set([0, 1, 2]) });
    expect(alone.circles.some((c) => c.kind === "family")).toBe(false);
    expect(alone.notes).toContain("Aucune famille ici : trop peu de liens entre les éléments.");
    expect(alone.notes.join(" ")).not.toMatch(/pistes/);
  });

  it("gives no number while a read of the links is missing", () => {
    const hub = drawn(monolith());
    expect(hub.draw([], { grouping: "families" }).notes.join(" ")).toMatch(/\b\d+ familles?\b/);
    const waiting = hub.draw([], { grouping: "families" }, { missing: "Les liens arrivent." });
    expect(waiting.notes.join(" ")).not.toMatch(/famille/);
  });
});
