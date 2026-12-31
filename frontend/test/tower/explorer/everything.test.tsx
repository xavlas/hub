// « Tout voir » on an invented monolith: where the points stand, what they stand for, and what the choice, the search,
// the settings, the address and a refused read do to them.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../src/App.tsx";
import { ends } from "../../../src/tower/explorer/compose.ts";
import { type Atlas, buildAtlas } from "../../../src/tower/explorer/places.ts";
import {
  buildCloud,
  type Cloud,
  linkedMembers,
  lit,
  NAME,
  packetNames,
  pointOf,
  readNames,
  thingId,
  thingsAt,
} from "../../../src/tower/explorer/points.ts";
import { readWorld, type World } from "../../../src/tower/explorer/world.ts";
import { type FakeMcp, startFakeMcp } from "../../fake-mcp.ts";
import { connectTo, renderApp } from "../../render.tsx";
import { fakeTower } from "../fake-tower.ts";
import { AREAS, InventedHub, monolith, platform } from "./invented.ts";

const CODE = "technical/depot";
const DB = "database/depot";
/** The monolith, with 30 methods and 3 fields in Stock01, and five columns in ITEM_01. */
function furnished(): InventedHub {
  const hub = monolith();
  hub.holds(CODE, "src/stock/", "Stock01", "method", [
    "receive",
    "count",
    ...Array.from({ length: 28 }, (_, i) => `step${String(i).padStart(2, "0")}`),
  ]);
  hub.holds(CODE, "src/stock/", "Stock01", "property", ["shelf", "aisle", "bin"]);
  hub.columns(DB, "ITEM_01", ["ID", "LABEL", "SHELF_REF", "PRICE", "STATE"]);
  return hub;
}
const worldOf = (hub: InventedHub): World => {
  const world = readWorld(hub.result());
  if (world === null) throw new Error("the fixture has the columns of view:map_elements");
  return world;
};
function atlasOf(hub: InventedHub): Atlas {
  const components = new Map([
    ["", AREAS.map(([name]) => ({ name, document: null, paths: [`src/${name.toLowerCase().replace(/ /g, "_")}`] }))],
  ]);
  return buildAtlas({ world: worldOf(hub), parts: [{ slug: "depot", kind: "server" }], components });
}
const namesOf = (atlas: Atlas, hub: InventedHub) =>
  new Map(
    [...hub.points].flatMap(([g, rows]) => [...readNames(atlas.world, g, { columns: ["folder", "items"], rows })]),
  );
const nearest = (cloud: Cloud) => {
  let least = Number.POSITIVE_INFINITY;
  for (let a = 0; a < cloud.x.length; a++)
    for (let b = a + 1; b < cloud.x.length; b++)
      least = Math.min(
        least,
        Math.hypot((cloud.x[a] as number) - (cloud.x[b] as number), (cloud.y[a] as number) - (cloud.y[b] as number)),
      );
  return least;
};

describe("the points", () => {
  it("are one for each thing, none over another, each in its circle", () => {
    const atlas = atlasOf(furnished());
    const cloud = buildCloud(atlas);
    const things = atlas.world.elements.length + 33 + 5;
    expect(cloud.things).toBe(things);
    expect(cloud.x).toHaveLength(things);
    expect(cloud.step).toBe(1);
    expect(nearest(cloud)).toBeGreaterThan(0.5);
    for (const c of cloud.circles)
      for (let p = c.first; p < c.first + c.count; p++) {
        expect(Math.hypot((cloud.x[p] as number) - c.x, (cloud.y[p] as number) - c.y)).toBeLessThan(c.r);
        expect(c.place.items).toContain(cloud.owner[p]);
      }
    for (const [i, a] of cloud.circles.entries())
      for (const b of cloud.circles.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
  });

  it("leave room for the name under each circle, even with forty applications", () => {
    const hub = new InventedHub();
    const slugs = Array.from({ length: 40 }, (_, i) => `warehouse-${String(i).padStart(2, "0")}`);
    for (const [i, s] of slugs.entries()) {
      hub.part(s);
      hub.classes(
        "technical/shop",
        s,
        `${s}/src/`,
        Array.from({ length: 3 + i }, (_, n) => `C${n}`),
      );
    }
    const parts = slugs.map((slug) => ({ slug, kind: "service" }));
    const cloud = buildCloud(buildAtlas({ world: worldOf(hub), parts, components: new Map() }));
    // the scale of the smallest usual frame, where a name keeps its size
    const k = Math.min(848 / cloud.width, 487 / cloud.height);
    const boxes = cloud.circles.map((c) => {
      const half = (c.place.name.length * 6) / 2;
      return { x1: c.x * k - half, x2: c.x * k + half, y1: (c.y + c.r) * k, y2: (c.y + c.r) * k + 28 };
    });
    for (const [i, a] of boxes.entries()) {
      expect(a.x1).toBeGreaterThanOrEqual(-430);
      expect(a.x2).toBeLessThanOrEqual(430);
      for (const b of boxes.slice(i + 1))
        expect(a.x2 <= b.x1 || b.x2 <= a.x1 || a.y2 <= b.y1 || b.y2 <= a.y1).toBe(true);
    }
  });

  it("stand at the same place at each opening, whatever the order of the rows", () => {
    const [one, two] = [furnished(), furnished()];
    two.elements.reverse();
    const [a, b] = [atlasOf(one), atlasOf(two)];
    const [x, y] = [buildCloud(a), buildCloud(b)];
    for (const e of a.world.elements) {
      const other = b.world.byId.get(e.id)?.at as number;
      expect(x.x[pointOf(x, e.at, 0)]).toBe(y.x[pointOf(y, other, 0)]);
      expect(x.y[pointOf(x, e.at, 0)]).toBe(y.y[pointOf(y, other, 0)]);
    }
  });

  it("stand for several things past the limit, every thing under one point", () => {
    const atlas = atlasOf(furnished());
    const { world } = atlas;
    const cloud = buildCloud(atlas, 60);
    expect(cloud.x.length).toBeLessThanOrEqual(60 + cloud.circles.length);
    expect(cloud.step).toBeGreaterThan(3);
    const met = new Set<string>();
    for (let p = 0; p < cloud.x.length; p++)
      for (const t of thingsAt(cloud, world, p)) {
        expect(pointOf(cloud, t.at, t.rank)).toBe(p);
        met.add(`${t.at}/${t.rank}`);
      }
    expect(met.size).toBe(cloud.things);
  });

  it("have a name, once read, and light up when it holds the words", () => {
    const hub = furnished();
    const atlas = atlasOf(hub);
    const { world } = atlas;
    const cloud = buildCloud(atlas);
    const names = namesOf(atlas, hub);
    const stock = world.byId.get(`${CODE}|src/stock/stock01.cpp#Stock01`)?.at as number;
    const table = world.byId.get(`${DB}|table:ITEM_01`)?.at as number;
    expect(names.get(stock)).toHaveLength(33);
    expect(thingId(world, names, stock, 1)).toBe(
      `mem:el:${CODE}|src/stock/stock01.cpp#Stock01|method:src/stock/stock01.cpp#Stock01::receive`,
    );
    expect(thingId(world, new Map(), stock, 1)).toBe(`el:${CODE}|src/stock/stock01.cpp#Stock01`);
    const by = new Int32Array(world.elements.length);
    by[stock] = 1;
    by[table] = 1;
    const on = (n: typeof names, words = "shelf") =>
      lit(cloud, world, n, words, by, new Set()).reduce((s, x) => s + x, 0);
    expect(on(names)).toBe(2);
    // each word, in any order
    by[stock] = 0;
    expect(on(names, "ref shelf")).toBe(1);
    by[stock] = 1;
    // not named yet: the whole of the two elements
    expect(on(new Map())).toBe(34 + 6);
  });

  it("carry the name of their element from a certain zoom, the largest first, none over another", () => {
    const hub = furnished();
    const long = "ReceiveAndCountEveryPalletOfTheNorthernWarehouse";
    hub.classes(CODE, "depot", "src/stock/", [long]);
    const { world, ...atlas } = atlasOf(hub);
    const cloud = buildCloud({ world, ...atlas });
    const at = (k: number, hidden = new Set<number>()) => packetNames(cloud, world, k, hidden);
    expect(at(1)).toEqual([]);
    // the largest packet is the first to have its name
    expect(at(4).map((n) => n.text)).toEqual(["Stock01"]);
    const near = at(24);
    expect(near.length).toBeGreaterThan(5);
    const boxes = near.map((n) => ({ x: n.x * 24, y: n.y * 24, half: n.width / 2 }));
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1))
        expect(Math.abs(a.x - b.x) >= a.half + b.half || Math.abs(a.y - b.y) >= NAME.height).toBe(true);
    // a long one keeps its beginning and its end
    const cut = at(400).find((n) => world.elements[n.packet.at]?.name === long)?.text ?? "";
    expect(cut).toMatch(/^.+….*Warehouse$/);
    expect(cut.length).toBeLessThanOrEqual(28);
    const code = world.graphs.findIndex((g) => g.id === CODE);
    expect(at(400, new Set([code])).some((n) => world.elements[n.packet.at]?.graph === code)).toBe(false);
  });

  it("keep the beginning and the end of a long name", () => {
    expect(ends("Search", 22)).toBe("Search");
    expect(ends("Search for the pallets of a warehouse", 22)).toBe("Search for… a warehouse");
    expect(ends("Search for the pallets of a customer", 22)).toBe("Search for… a customer");
    expect(ends("IDD_SEARCH_PALLETS_WAREHOUSE", 22)).toBe("IDD_SEARCH_…_WAREHOUSE");
    const hub = furnished();
    hub.kind("web_ui/depot", "web_ui", "template", ["Search for the pallets of a warehouse"]);
    const { world, ...atlas } = atlasOf(hub);
    const names = packetNames(buildCloud({ world, ...atlas }), world, 400, new Set()).map((n) => n.text);
    expect(names.some((n) => /^Search for.*… .*warehouse$/.test(n))).toBe(true);
  });

  it("count what a method is linked to by circle, and say « at least » when only the first are known", () => {
    const atlas = atlasOf(furnished());
    const { world } = atlas;
    const cloud = buildCloud(atlas);
    const [code, base] = [CODE, DB].map((id) => world.graphs.findIndex((g) => g.id === id)) as [number, number];
    const row = (id: string) => ({ id, name: "", full: id, count: 1, hypotheses: 0, confirmed: 0, file: null });
    const packet = (graph: number, total: number, ids: string[], more = {}) => ({
      ...{ key: `${graph}${ids}`, side: "out" as const, word: "appelle", graph, type: "Méthodes", total, step: 1 },
      ...{ hypothesis: false, shared: false, rows: ids.map(row), ...more },
    });
    const stock = cloud.circles.findIndex((c) => c.place.id === "comp:/Stock");
    const data = cloud.circles.findIndex((c) => c.place.graph === base);
    const own = `el:${STOCK}`;
    const table = `el:${DB}|table:ITEM_01`;
    const all = linkedMembers(cloud, world, {
      packets: [
        packet(code, 1, [own]),
        packet(code, 1, [own], { word: "crée" }),
        packet(base, 1, [table]),
        packet(base, 9, [table], { shared: true }),
        packet(code, 1, [own], { word: "fait partie de" }),
      ],
    });
    expect([...all.by].sort()).toEqual(
      [
        [stock, 1],
        [data, 1],
      ].sort(),
    );
    expect(all.least.size).toBe(0);
    const some = linkedMembers(cloud, world, { packets: [packet(code, 40, [own]), packet(base, 30, [table])] });
    // the base is one circle: its number is known; the code is several
    expect(some.by.get(data)).toBe(30);
    expect(some.by.get(stock)).toBe(1);
    expect(some.least.has(stock)).toBe(true);
    expect(some.least.has(data)).toBe(false);
  });

  it("hold the elements of a shared library, which the map does not draw", () => {
    const hub = platform();
    const parts = ["web", "orders", "stock", "admin"].map((slug) => ({ slug, kind: "service" }));
    const atlas = buildAtlas({ world: worldOf(hub), parts, components: new Map() });
    const cloud = buildCloud(atlas);
    expect(cloud.things).toBe(atlas.world.elements.length);
    expect(cloud.circles.map((c) => c.place.id)).toContain("app:common");
  });
});

let hub: FakeMcp | null = null;
async function start(invented: InventedHub) {
  hub = await startFakeMcp({
    http: fakeTower().http,
    tools: { run_view: invented.runView, get_element: invented.getElement },
  });
  connectTo(hub);
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T16:00:00.000Z"));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await hub?.close();
  hub = null;
});
const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const whole = () => document.querySelector<HTMLElement>("[data-everything]");
const wholeCircle = (id: string) => whole()?.querySelector(`[data-circle="${id}"]`) as Element;
/** What the circles say beside their name: « 18 trouvés », « 135 liés »; the empty ones left out. */
const under = () =>
  [...(whole()?.querySelectorAll("[data-circle]") ?? [])].flatMap(
    (c) => c.getAttribute("aria-label")?.match(/, (.+)$/)?.[1] ?? [],
  );
const sheet = () => within(screen.getByRole("complementary", { name: "Fiche" }));
const button = (name: string) => screen.getByRole("button", { name });
const setting = (group: string, name: string) =>
  within(screen.getByRole("group", { name: group })).getByRole("button", { name });
const ready = async () => {
  await waitFor(() => expect(whole()).not.toBeNull());
  await waitFor(() => expect(screen.queryByText(/Lecture des noms|les liens arrivent/)).toBeNull());
};
/** Where a thing is on screen, the frame having its size by default. */
const spot = (invented: InventedHub, id: string, rank: number) => {
  const atlas = atlasOf(invented);
  const cloud = buildCloud(atlas);
  const p = pointOf(cloud, atlas.world.byId.get(id)?.at as number, rank);
  const k = Math.min(860 / cloud.width, 490 / cloud.height);
  return { clientX: 450 + (cloud.x[p] as number) * k, clientY: 258 + (cloud.y[p] as number) * k };
};
const STOCK = `${CODE}|src/stock/stock01.cpp#Stock01`;

describe("the screen", () => {
  it("opens from the map and comes back to it as it was", async () => {
    const user = setup();
    const invented = furnished();
    await start(invented);
    renderApp("/?dans=comp:/Stock&largeur=20");
    await user.click(await screen.findByRole("button", { name: "Tout voir" }));
    await ready();
    expect(whole()?.dataset.everything).toBe(String(buildCloud(atlasOf(invented)).x.length));
    const elements = atlasOf(invented).world.elements.length;
    expect(screen.getByText(/^Un paquet de points = une classe ou une table, avec son contenu\./)).toHaveTextContent(
      `${elements} éléments, ${elements + 38} points avec leur contenu.`,
    );
    expect(whole()?.dataset.lit).toBeUndefined();
    await user.click(wholeCircle("comp:/Orders"));
    expect(sheet().getByText("Orders")).toBeInTheDocument();
    await user.click(button("← Retour à la carte"));
    expect(whole()).toBeNull();
    // the opened place and the settings of the map are those it had
    const here = within(screen.getByRole("navigation", { name: "Où l'on est" }));
    expect(here.getByText("Stock")).toHaveAttribute("aria-current", "location");
    expect(setting("Largeur", "20")).toHaveAttribute("aria-pressed", "true");
  });

  it("takes a circle, then a point in it, and lights its links", async () => {
    const user = setup();
    const invented = furnished();
    await start(invented);
    renderApp("/?voir=tout");
    await ready();
    const at = spot(invented, STOCK, 0);
    // no point where the click falls: the circle
    fireEvent.click(wholeCircle("comp:/Stock"), { clientX: 0, clientY: 0 });
    expect(sheet().getByText("Composant · Code")).toBeInTheDocument();
    fireEvent.click(wholeCircle("comp:/Stock"), at);
    await waitFor(() => expect(sheet().getByText("Stock01")).toBeInTheDocument());
    // itself, its 33 members, and what it is linked to
    const linked = Number(whole()?.dataset.linked);
    expect(linked).toBeGreaterThan(5);
    expect(whole()?.dataset.lit).toBe(String(34 + linked));
    expect(sheet().getByRole("button", { name: "Montrer sur la carte" })).toBeInTheDocument();
    await user.click(sheet().getByRole("button", { name: "Suivre le fil" }));
    await waitFor(() => expect(document.querySelector("[data-thread]")).not.toBeNull());
    await user.click(screen.getByRole("button", { name: "Retour à « Tout voir »" }));
    await ready();
    expect(sheet().getByText("Stock01")).toBeInTheDocument();
    await user.click(sheet().getByRole("button", { name: "Montrer sur la carte" }));
    expect(whole()).toBeNull();
    expect(document.querySelector(`[data-circle="el:${STOCK}"]`)).toHaveAttribute("aria-pressed", "true");
  });

  it("draws no line to what only a shared program leads to, and says how many", async () => {
    const invented = furnished();
    const table: [string, string] = [DB, "table:Ledger"];
    const job = (n: string): [string, string] => ["batch/depot", `start_point:job:${n}`];
    invented.kind(DB, "database", "table", ["Ledger"]);
    invented.filed("batch/depot", "batch", "start_point", [
      [job("Own")[1], "Own", "jobs.sql"],
      [job("Lent")[1], "Lent", "jobs.sql"],
    ]);
    invented.link(job("Own"), table, "reaches_data");
    invented.link(job("Lent"), table, "reaches_data", "shared", 7);
    await start(invented);
    renderApp(`/?voir=tout&point=${encodeURIComponent(`el:${DB}|table:Ledger`)}`);
    await ready();
    await waitFor(() => expect(whole()?.dataset.linked).toBe("1"));
    expect(screen.getByText("1 lien à confirmer, sans trait")).toBeInTheDocument();
    expect(sheet().getByText("Seulement par un programme partagé, à confirmer")).toBeInTheDocument();
  });

  it("takes a method by its point, and reads its own links", async () => {
    const invented = furnished();
    await start(invented);
    renderApp("/?voir=tout&point=comp:/Stock");
    await ready();
    fireEvent.click(wholeCircle("comp:/Stock"), spot(invented, STOCK, 2));
    await waitFor(() =>
      expect(invented.asked.find((a) => a.view === "view:map_thread")?.parameters.key).toBe(
        "method:src/stock/stock01.cpp#Stock01::count",
      ),
    );
  });

  it("lights what the search finds, as many points as names, and chooses from the list", async () => {
    const user = setup();
    await start(furnished());
    renderApp("/?voir=tout");
    await ready();
    await user.type(await screen.findByRole("searchbox", { name: "Chercher" }), "shelf");
    const r = within(await screen.findByRole("complementary", { name: "Résultats" }));
    expect(await r.findByText("2 noms trouvés")).toBeInTheDocument();
    expect(whole()?.dataset.lit).toBe("2");
    expect(under()).toEqual(["1 trouvé", "1 trouvé"]);
    await user.click(r.getByText("SHELF_REF"));
    expect(whole()).not.toBeNull();
    expect(whole()?.dataset.lit).toBe("1");
    // what the search found is no longer what the circles say
    await waitFor(() => expect(under()).toEqual([]));
    await user.click(sheet().getByRole("button", { name: "← Les noms trouvés" }));
    expect(whole()?.dataset.lit).toBe("2");
    expect(under()).toEqual(["1 trouvé", "1 trouvé"]);
  });

  it("says under each circle how much of it is linked to the chosen point, in all the number of the sheet", async () => {
    const invented = furnished();
    await start(invented);
    renderApp(`/?voir=tout&cherche=shelf&point=${encodeURIComponent(`el:${STOCK}`)}`);
    await ready();
    const linked = Number(whole()?.dataset.linked);
    expect(sheet().getByText(new RegExp(`^${linked} éléments liés`))).toBeInTheDocument();
    expect(under().every((x) => /^\d+ liés?$/.test(x))).toBe(true);
    expect(under().reduce((s, x) => s + Number.parseInt(x, 10), 0)).toBe(linked);
  });

  it("gives no number while links are missing", async () => {
    const invented = furnished();
    invented.refused.add("web_ui/depot");
    await start(invented);
    renderApp(`/?voir=tout&point=${encodeURIComponent(`el:${STOCK}`)}`);
    await waitFor(() => expect(sheet().getByText("Stock01")).toBeInTheDocument());
    await screen.findByText("Des liens ne sont pas lus");
    expect(under()).toEqual([]);
  });

  it("finds the chosen point again after the map, by the button and by the browser", async () => {
    const user = setup();
    await start(furnished());
    let go = (_n: number) => {};
    const Browser = () => {
      const navigate = useNavigate();
      go = (n) => void navigate(n);
      return null;
    };
    render(
      <MemoryRouter initialEntries={[`/?voir=tout&point=${encodeURIComponent(`el:${STOCK}`)}`]}>
        <Browser />
        <App />
      </MemoryRouter>,
    );
    await ready();
    await user.click(button("← Retour à la carte"));
    expect(whole()).toBeNull();
    // the map has its own choice
    expect(sheet().queryByText("Stock01")).toBeNull();
    await user.click(button("Tout voir"));
    await ready();
    expect(sheet().getByText("Stock01")).toBeInTheDocument();
    act(() => go(-1));
    expect(whole()).toBeNull();
    act(() => go(-1));
    await ready();
    expect(sheet().getByText("Stock01")).toBeInTheDocument();
    // a new search on the map is what one looks for from then on
    await user.click(button("← Retour à la carte"));
    await user.type(await screen.findByRole("searchbox", { name: "Chercher" }), "shelf");
    await user.click(button("Tout voir"));
    await ready();
    expect(await screen.findByText("2 noms trouvés")).toBeInTheDocument();
  });

  it("obeys Couleurs and Certitude, and says why the settings of the map are grey", async () => {
    const user = setup();
    await start(furnished());
    renderApp("/?voir=tout");
    await ready();
    const lines = () => whole()?.querySelectorAll("[data-line]").length ?? 0;
    const before = lines();
    await user.click(setting("Certitude", "Hypothèses"));
    expect(lines()).toBeLessThan(before);
    await user.click(button("Base de données"));
    expect(wholeCircle(`graph:${DB}@`)).toBeNull();
    for (const [group, name] of [
      ["Profondeur", "2"],
      ["Liens", "Tous"],
      ["Largeur", "20"],
      ["Regrouper", "Familles"],
    ] as const) {
      const b = setting(group, name);
      expect(b).toHaveAttribute("aria-disabled", "true");
      expect(b.title).toMatch(/ne sert que sur la carte/);
      await user.click(b);
      expect(b).toHaveAttribute("aria-pressed", "false");
    }
    expect(screen.getByText(/ne sert que sur la carte/)).toBeInTheDocument();
  });

  it("chooses with the keyboard", async () => {
    const user = setup();
    await start(furnished());
    renderApp("/?voir=tout");
    await ready();
    (wholeCircle("comp:/Fleet") as HTMLElement).focus();
    await user.keyboard("{Enter}");
    expect(wholeCircle("comp:/Fleet")).toHaveAttribute("aria-pressed", "true");
    expect(sheet().getByText("Fleet")).toBeInTheDocument();
  });

  it("keeps the points when their names cannot be read, says so and reads them again", async () => {
    const user = setup();
    const invented = furnished();
    invented.refused.add("map_points");
    await start(invented);
    renderApp("/?voir=tout&cherche=shelf");
    await ready();
    expect(await screen.findByText(/un point y vaut pour son élément entier/)).toBeInTheDocument();
    await waitFor(() => expect(whole()?.dataset.lit).toBe(String(34 + 6)));
    invented.refused.clear();
    await user.click(button("Réessayer"));
    await waitFor(() => expect(whole()?.dataset.lit).toBe("2"));
    expect(screen.queryByText(/un point y vaut/)).toBeNull();
  });
});
