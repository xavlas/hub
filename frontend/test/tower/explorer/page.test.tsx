// The Explorer page on invented hubs (invented.ts): the starting map, opening a circle down to a method, the settings
// and the address that keeps them, the sheets, a slow or refused read of the links, and hubs of every shape.
import { renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stampOf, useWorld } from "../../../src/tower/explorer/reads.ts";
import { type FakeMcp, FakeToolError, startFakeMcp } from "../../fake-mcp.ts";
import { connectTo, renderApp } from "../../render.tsx";
import { fakeTower } from "../fake-tower.ts";
import { documentsOnly, InventedHub, monolith, platform } from "./invented.ts";

let hub: FakeMcp;
let open = false;
async function start(invented: InventedHub, more: { partial?: string[]; tools?: Record<string, never> } = {}) {
  const tower = fakeTower();
  tower.state.hub.parts_read_in_part = (more.partial ?? []).map((part) => ({
    platform: "application:toyapp",
    part,
    kind: "front",
    technologies: [],
    reason: "not_loaded",
  }));
  hub = await startFakeMcp({
    http: tower.http,
    tools: { run_view: invented.runView, get_element: invented.getElement },
  });
  open = true;
  connectTo(hub);
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T16:00:00.000Z"));
});
afterEach(async () => {
  vi.useRealTimers();
  if (open) await hub.close();
  open = false;
});

const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const sheet = () => within(screen.getByRole("complementary", { name: "Fiche" }));
/** A circle of the map, as against a row of the sheet or a chip. */
const sheetText = (text: string) => waitFor(() => sheet().getByText(text));
const circle = (name: string) => document.querySelector(`[data-circle][aria-label="${name}"]`);
const drawn = async (name: string) => {
  await waitFor(() => expect(circle(name)).not.toBeNull());
  return circle(name) as Element;
};
const setting = (group: string, name: string) =>
  within(screen.getByRole("group", { name: group })).getByRole("button", { name });
const where = () => within(screen.getByRole("navigation", { name: "Où l'on est" }));

describe("a large application", () => {
  it("starts on its components and one circle per other graph, every setting in sight", async () => {
    await start(monolith());
    renderApp("/");
    for (const name of ["Stock", "Orders", "Billing", "Fleet", "Shared base", "Écrans", "Base de données", "Contracts"])
      await drawn(name);
    for (const group of ["Liens", "Certitude", "Profondeur", "Largeur", "Regrouper"])
      expect(screen.getByRole("group", { name: group })).toBeInTheDocument();
    expect(sheet().getByText("Plateforme")).toBeInTheDocument();
    expect(await screen.findByText(/traits? plus faibles? non dessinés?/)).toBeInTheDocument();
    expect(screen.getByText("clic : sa fiche · double-clic : l'ouvrir")).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Chercher" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tout voir" })).toBeInTheDocument();
  });

  it("opens a component, a class, then a method, and comes back by the path", async () => {
    const user = setup();
    await start(monolith());
    renderApp("/");
    await user.dblClick(await drawn("Stock"));
    await user.dblClick(await drawn("Stock01"));
    await user.click(await drawn("open()"));
    expect(sheet().getByText("méthode · Code")).toBeInTheDocument();
    expect(sheet().getByText("stock01.cpp:12")).toBeInTheDocument();
    expect(sheet().getByText("LegacyPrinter")).toBeInTheDocument();
    await user.click(where().getByRole("button", { name: "Stock" }));
    await drawn("Stock01");
    expect(circle("open()")).toBeNull();
    await user.click(where().getByRole("button", { name: "Toyapp" }));
    await drawn("Billing");
  });

  it("opens with Enter and chooses with the space bar", async () => {
    const user = setup();
    await start(monolith());
    renderApp("/");
    ((await drawn("Billing")) as unknown as HTMLElement).focus();
    await user.keyboard(" ");
    expect(circle("Billing")).toHaveAttribute("aria-pressed", "true");
    await user.keyboard("{Enter}");
    await drawn("Billing01");
  });

  it("says what a component needs, who uses it, its level, its loop, its path and its document", async () => {
    const user = setup();
    await start(monolith());
    renderApp("/");
    await user.click(await drawn("Stock"));
    const s = sheet();
    expect(await s.findByText(/dans une boucle de 2/)).toBeInTheDocument();
    expect(s.getByText(/étage \d/)).toBeInTheDocument();
    expect(s.getByText("Dépend de")).toBeInTheDocument();
    expect(s.getByText("Utilisé par")).toBeInTheDocument();
    expect(s.getByText("src/stock")).toBeInTheDocument();
    expect(s.getByText("Architecture v2, p. 4")).toBeInTheDocument();
  });

  it("shows a class: what it is linked to, its members, its source, and what it names without a target", async () => {
    const user = setup();
    await start(monolith());
    renderApp("/?dans=comp%3A%2FStock");
    await user.click(await drawn("Stock01"));
    const s = sheet();
    expect(await s.findByText("open()")).toBeInTheDocument();
    expect(s.getByText("stock01.cpp:3")).toBeInTheDocument();
    expect(await s.findByText("lit ou écrit")).toBeInTheDocument();
    // the other way round in words of its own
    expect(s.getAllByText("appelé par").length).toBeGreaterThan(0);
    expect(s.queryByText(/dans l'autre sens/)).toBeNull();
    await user.click(await drawn("1 non résolu"));
    expect(sheet().getByText("1 référence sans cible")).toBeInTheDocument();
    expect(sheet().getByText("LegacyPrinter")).toBeInTheDocument();
  });

  it("shows what a line is made of", async () => {
    const user = setup();
    await start(monolith());
    renderApp("/");
    await drawn("Stock");
    await waitFor(() => expect(document.querySelector('[data-hit="comp:/Orders>comp:/Stock"]')).not.toBeNull());
    await user.click(document.querySelector('[data-hit="comp:/Orders>comp:/Stock"]') as Element);
    expect(sheet().getByText("Orders vers Stock")).toBeInTheDocument();
    expect(sheet().getByText("60 liens")).toBeInTheDocument();
    expect(sheet().getByText("Un par un")).toBeInTheDocument();
  });

  it("lists the circles that are not drawn, with a filter", async () => {
    const user = setup();
    await start(monolith());
    renderApp("/?dans=comp%3A%2FStock");
    await user.dblClick(await drawn("+ 38 autres"));
    const s = sheet();
    const filter = s.getByRole("searchbox", { name: "Filtrer la liste" });
    await user.type(filter, "stock4");
    expect(s.getAllByText(/^Stock4\d$/).length).toBeGreaterThan(2);
    expect(s.queryByText("Stock21")).toBeNull();
    // everything on screen when all is asked
    await user.click(setting("Largeur", "Tous"));
    await drawn("Stock21");
    expect(circle("+ 38 autres")).toBeNull();
  });

  it("groups at every level, and writes why a grouping says nothing", async () => {
    const user = setup();
    await start(monolith());
    renderApp("/");
    await drawn("Stock");
    await waitFor(() => expect(screen.queryByText(/les liens arrivent/)).toBeNull());
    await user.click(setting("Regrouper", "Étages"));
    expect(await screen.findByText("étage 0")).toBeInTheDocument();
    expect(screen.getByText("dans une boucle")).toBeInTheDocument();
    expect(document.querySelectorAll("[data-in-loop]")).toHaveLength(2);
    await user.click(setting("Regrouper", "Boucles"));
    expect(await screen.findByText("Hors boucle")).toBeInTheDocument();
    await user.click(setting("Regrouper", "Genre"));
    expect(await screen.findByText("Composants")).toBeInTheDocument();
    await user.click(setting("Regrouper", "Familles"));
    expect(await screen.findByText(/Des pistes à discuter/)).toBeInTheDocument();
    await user.click(setting("Regrouper", "Aucun"));
    await user.dblClick(await drawn("Contracts"));
    await drawn("Clause 01");
    const families = setting("Regrouper", "Familles");
    expect(families).toHaveAttribute("aria-disabled", "true");
    await user.click(families);
    expect(screen.getByText(/Pas de familles ici/)).toBeInTheDocument();
  });

  it("hides and shows a graph, and says so when none is left", async () => {
    const user = setup();
    await start(monolith());
    renderApp("/");
    await drawn("Écrans");
    const chip = (name: string) =>
      screen.getAllByRole("button", { name }).find((b) => b.title.startsWith("M")) as HTMLElement;
    await user.click(chip("Écrans"));
    await waitFor(() => expect(circle("Écrans")).toBeNull());
    for (const name of ["Code", "Base de données", "Contracts"]) await user.click(chip(name));
    expect(await screen.findByText("Tous les graphes sont masqués. Réaffichez-en un ci-dessus.")).toBeInTheDocument();
    await user.click(chip("Contracts"));
    await drawn("Contracts");
  });

  it("reads its settings, the opened place and the choice from the address", async () => {
    await start(monolith());
    const q = new URLSearchParams({
      dans: "comp:/Orders",
      choix: "el:technical/depot|src/orders/orders02.cpp#Orders02",
      largeur: "20",
      liens: "tous",
      certitude: "surs",
      depth: "2",
      masque: "web_ui/depot",
    });
    renderApp(`/?${q}`);
    await drawn("Orders02");
    expect(circle("Orders02")).toHaveAttribute("aria-pressed", "true");
    for (const [group, name] of [
      ["Largeur", "20"],
      ["Liens", "Tous"],
      ["Certitude", "Sûrs"],
      ["Profondeur", "2"],
    ] as const)
      expect(setting(group, name)).toHaveAttribute("aria-pressed", "true");
    expect(where().getByText("Orders")).toHaveAttribute("aria-current", "location");
  });

  it("chooses the component another screen links to", async () => {
    await start(monolith());
    renderApp("/?component=Billing");
    expect(await drawn("Billing")).toHaveAttribute("aria-pressed", "true");
  });
});

describe("reads that are slow or refused", () => {
  it("draws the circles first, the links when they come", async () => {
    const invented = monolith();
    let go = () => {};
    invented.hold = new Promise((done) => {
      go = done;
    });
    await start(invented);
    renderApp("/");
    await drawn("Stock");
    expect(screen.getByText("Les ronds sont là, les liens arrivent…")).toBeInTheDocument();
    expect(sheet().getByText(/viennent avec les liens/)).toBeInTheDocument();
    expect(sheet().queryByText("Les plus utilisés")).toBeNull();
    expect(setting("Regrouper", "Étages")).toHaveAttribute("aria-disabled", "true");
    expect(document.querySelectorAll("[data-line]")).toHaveLength(0);
    go();
    await waitFor(() => expect(document.querySelectorAll("[data-line]").length).toBeGreaterThan(3));
    expect(screen.queryByText("Les ronds sont là, les liens arrivent…")).toBeNull();
  });

  it("keeps the map when the links of a graph are refused, says it, and reads them again", async () => {
    const user = setup();
    const invented = monolith();
    invented.refused.add("technical/depot");
    await start(invented);
    renderApp("/");
    await drawn("Stock");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Des liens ne sont pas lus");
    // nothing computed on part of the links
    expect(await sheet().findByText(/^Non lus : les appels du code et les autres liens du code\./)).toBeInTheDocument();
    for (const gone of ["Les plus utilisés", "Boucle", "À regarder"]) expect(sheet().queryByText(gone)).toBeNull();
    expect(sheet().queryByText(/\d liens/)).toBeNull();
    for (const g of ["Familles", "Étages", "Boucles"])
      expect(setting("Regrouper", g)).toHaveAttribute("aria-disabled", "true");
    expect(circle("Stock")).not.toBeNull();
    invented.refused.clear();
    await user.click(within(alert).getByRole("button", { name: "Réessayer" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(await sheet().findByText("Les plus utilisés")).toBeInTheDocument();
    // asked twice before saying so; then only what had failed is read again
    const read = invented.asked.filter((a) => a.view === "view:map_links").map((a) => a.parameters.graph);
    expect(read.filter((g) => g === "web_ui/depot")).toHaveLength(1);
    expect(read.filter((g) => g === "technical/depot")).toHaveLength(6);
  });

  /** A section of the sheet as one reads it, its names taken out. */
  const beside = (label: string, names: RegExp) =>
    (sheet().getByText(label).closest("section") as HTMLElement).textContent?.replace(label, "").replace(names, "");
  const NAMES =
    /Stock\d\d|Orders\d\d|Shared\d\d|ITEM_\d\d|Orders|Stock|Billing|Fleet|Shared base|Écrans|Base de données/g;

  it.each([
    ["technical/depot calls", "les appels du code"],
    ["technical/depot others", "les autres liens du code"],
    ["web_ui/depot", "les liens de « Écrans »"],
    ["database/depot", "les liens de « Base de données »"],
    ["contracts/depot", "les liens de « Contracts »"],
    ["parts_map", "les liens entre applications"],
  ])("says no number of links while %s is missing, and keeps the names", async (read, words) => {
    const user = setup();
    const invented = monolith();
    invented.refused.add(read);
    await start(invented);
    const said = new RegExp(`^Non lus : ${words}\\.`);
    renderApp(read === "parts_map" ? "/?choix=graph%3Atechnical%2Fdepot%40" : "/?component=Stock");
    await screen.findByRole("alert");
    expect(await sheet().findByText(said)).toBeInTheDocument();
    expect(sheet().queryByText(/dépend de \d|utilisé par \d/)).toBeNull();
    const sides = () => ["Dépend de", "Utilisé par"].filter((l) => sheet().queryByText(l) !== null);
    await waitFor(() => expect(sides().length).toBeGreaterThan(0));
    for (const side of sides()) expect(beside(side, NAMES)).toBe("");
    await waitFor(() => expect(document.querySelectorAll("[data-line]").length).toBeGreaterThan(1));
    expect(document.querySelectorAll("[data-count]")).toHaveLength(0);
    expect(screen.queryByText(/non dessinés?/)).toBeNull();
    // the calls not read could make sure what looks like a hypothesis
    expect(document.querySelectorAll("[data-line][stroke-dasharray]")).toHaveLength(0);
    expect(screen.queryByText("hypothèse")).toBeNull();
    // a line
    await user.click(document.querySelector("[data-hit]") as Element);
    expect(sheet().getByText(/ vers /)).toBeInTheDocument();
    expect(sheet().getByText(said)).toBeInTheDocument();
    expect(sheet().queryByText(/^\d+( liens?)?$|confirmé|aucune hypothèse/)).toBeNull();
  });

  it("says none for an element either, nor in the list of its neighbours", async () => {
    const user = setup();
    const invented = monolith();
    invented.refused.add("web_ui/depot");
    await start(invented);
    const q = new URLSearchParams({ choix: "el:technical/depot|src/shared_base/shared01.cpp#Shared01" });
    renderApp(`/?${q}`);
    await screen.findByRole("alert");
    expect(sheet().queryByText(/éléments? liés?/)).toBeNull();
    const by = await sheet().findByText("appelé par");
    expect(beside("appelé par", /(Stock|Orders|Billing|Fleet|Shared)\d\d/g)).toBe("Voir les autres");
    await user.click(within(by.closest("section") as HTMLElement).getByRole("button", { name: "Voir les autres" }));
    expect(sheet().getByText("Shared01 : appelé par")).toBeInTheDocument();
    expect(sheet().getByText(/^Non lus/)).toBeInTheDocument();
    expect(sheet().queryByText(/\d éléments?/)).toBeNull();
  });

  it("waits for the contents before drawing at depth 3, says so, and draws without them when they are refused", async () => {
    const invented = monolith();
    let go = () => {};
    invented.holdMembers = new Promise((done) => {
      go = done;
    });
    await start(invented);
    const { unmount } = renderApp("/?dans=comp%3A%2FStock&depth=3");
    expect(await screen.findByText("Lecture du contenu des ronds…")).toBeInTheDocument();
    expect(circle("Stock01")).toBeNull();
    go();
    await drawn("Stock01");
    await waitFor(() => expect(screen.queryByText("Lecture du contenu des ronds…")).toBeNull());
    unmount();
    invented.refused.add("map_members");
    renderApp("/?dans=comp%3A%2FStock&depth=3");
    await drawn("Stock01");
    expect(await screen.findByText("Membres non lus")).toBeInTheDocument();
  });

  it("asks once more by itself for a read that failed, and says nothing of it", async () => {
    const invented = monolith();
    invented.busy.set("technical/depot", 1);
    await start(invented);
    renderApp("/");
    expect(await sheetText("Les plus utilisés")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    const read = invented.asked.filter((a) => a.parameters.graph === "technical/depot");
    expect(read.map((a) => a.parameters.links).sort()).toHaveLength(3);
  });

  it("reads nothing again when it is opened again, until a graph has changed", async () => {
    const user = setup();
    const invented = monolith();
    await start(invented);
    renderApp("/");
    const again = async () => {
      expect(await sheetText("Les plus utilisés")).toBeInTheDocument();
      const n = invented.asked.filter((a) => /map_(elements|links)/.test(a.view)).length;
      await user.click(screen.getByRole("link", { name: "Hub" }));
      await waitFor(() => expect(circle("Stock")).toBeNull());
      return n;
    };
    const back = () => user.click(screen.getByRole("link", { name: "Explorateur" }));
    const once = await again();
    await back();
    expect(await again()).toBe(once);
  });

  it("keeps what was read for the versions it was read at, not for later ones", async () => {
    const invented = monolith();
    await start(invented);
    const at = (iso: string) => stampOf([{ id: "technical/depot", last_write_at: iso }]);
    const reads = () => invented.asked.filter((a) => a.view === "view:map_elements").length;
    const open = async (stamp: string | null, then = stamp) => {
      const h = renderHook(({ s }) => useWorld("application:depot", s), { initialProps: { s: stamp } });
      await waitFor(() => expect(h.result.current.data).toBeDefined());
      h.rerender({ s: then });
      h.unmount();
      return reads();
    };
    // the versions came after the elements, all older than the read: they are its versions
    expect(await open(null, at("2026-12-18T14:00:00.000Z"))).toBe(1);
    expect(await open(at("2026-12-18T14:00:00.000Z"))).toBe(1);
    expect(await open(at("2026-12-18T15:30:00.000Z"))).toBe(2);
    // a write next to the read may be missing from it
    expect(await open(null, at("2026-12-18T15:59:50.000Z"))).toBe(3);
    expect(await open(at("2026-12-18T15:59:50.000Z"))).toBe(4);
  });

  it("says what the hub refused when nothing could be read", async () => {
    const invented = monolith();
    let refuse = true;
    const run = invented.runView;
    invented.runView = async (a) => {
      if (refuse) throw new FakeToolError("FORBIDDEN", "this key may not run views");
      return run(a);
    };
    await start(invented);
    renderApp("/");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Cette clé n'y a pas droit.");
    refuse = false;
    await setup().click(within(alert).getByRole("button", { name: "Réessayer" }));
    await waitFor(() => expect(screen.queryByText("Cette clé n'y a pas droit.")).toBeNull());
  });
});

describe("a platform of several applications", () => {
  it("draws them with the systems outside, the library in the sheet", async () => {
    await start(platform(), { partial: ["admin"] });
    renderApp("/");
    for (const name of ["web", "orders", "stock", "admin", "mail"]) await drawn(name);
    expect(circle("common")).toBeNull();
    expect(sheet().getByText("bibliothèque, 1 application")).toBeInTheDocument();
    expect(sheet().getByText("orders ⇄ stock")).toBeInTheDocument();
    for (const mark of ["affirmé", "hypothèse", "route", "lue en partie"])
      expect(screen.getByText(mark)).toBeInTheDocument();
  });

  it("chooses an application: technologies, neighbours, unresolved references, then its classes", async () => {
    const user = setup();
    await start(platform());
    renderApp("/?application=orders");
    expect(await drawn("orders")).toHaveAttribute("aria-pressed", "true");
    expect(await sheet().findByText("service · java · spring-boot")).toBeInTheDocument();
    expect(sheet().getByText("2 références sans cible")).toBeInTheDocument();
    await user.click(await drawn("2 non résolus"));
    expect(sheet().getByText("Depuis")).toBeInTheDocument();
    await user.dblClick(await drawn("orders"));
    await drawn("orders01");
    // its neighbours stay around it
    await drawn("stock");
  });
});

describe("hubs of every shape", () => {
  it("draws a hub of documents only", async () => {
    await start(documentsOnly());
    renderApp("/");
    await drawn("Note 01");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("draws an application declared before any graph is loaded", async () => {
    const invented = new InventedHub();
    invented.part("depot", "server");
    await start(invented);
    renderApp("/");
    await drawn("depot");
  });

  it("says what to do of an empty hub", async () => {
    await start(new InventedHub());
    renderApp("/");
    expect(
      await screen.findByText("Ce hub est vide. Demandez à l'agent de charger un premier graphe."),
    ).toBeInTheDocument();
  });

  it("opens the code by folders when the components could not be read", async () => {
    const invented = monolith();
    invented.components.clear();
    await start(invented);
    renderApp("/");
    await setup().dblClick(await drawn("Code"));
    await drawn("src");
    expect(screen.getByText(/Les composants déclarés n'ont pas pu être lus/)).toBeInTheDocument();
  });
});
