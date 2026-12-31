// The search and « le fil » of the Explorer on an invented monolith (invented.ts): what is found and how, the circles
// that say how many, what is said when a read is slow or refused, the packets, the trail and the way back to the map.

import type { ViewCell } from "@kanopai/server/contract";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeMcp, startFakeMcp } from "../../fake-mcp.ts";
import { connectTo, renderApp } from "../../render.tsx";
import { fakeTower } from "../fake-tower.ts";
import { type InventedHub, monolith, platform } from "./invented.ts";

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
});
afterEach(async () => {
  vi.useRealTimers();
  await hub?.close();
  hub = null;
});

const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
const field = () => screen.findByRole("searchbox", { name: "Chercher" });
const results = async () => within(await screen.findByRole("complementary", { name: "Résultats" }));
const sheet = () => within(screen.getByRole("complementary", { name: "Fiche" }));
const circle = (name: string) => document.querySelector(`[data-circle][aria-label="${name}"]`);
const drawn = async (name: string) => {
  await waitFor(() => expect(circle(name)).not.toBeNull());
  return circle(name) as Element;
};
const side = (name: "Ce qui arrive ici" | "Ce qui en part") => within(screen.getByRole("region", { name }));
const trail = () => screen.getByRole("navigation", { name: "Le fil" });
const setting = (group: string, name: string) =>
  within(screen.getByRole("group", { name: group })).getByRole("button", { name });
const el = (name: string) => `el:technical/depot|src/stock/${name.toLowerCase()}.cpp#${name}`;
const at = (q: Record<string, string>) => `/?${new URLSearchParams(q)}`;
const thread = async () => waitFor(() => expect(document.querySelector("[data-thread]")).not.toBeNull());
/** The links of the map are all there. */
const settled = () =>
  waitFor(() => expect(screen.queryByText(/les liens arrivent|viennent avec les liens/)).toBeNull());

describe("the search", () => {
  it("finds part of a name whatever the accents, the capitals and « _ », in every graph", async () => {
    const user = setup();
    const invented = monolith();
    invented.kind("database/depot", "database", "view", ["RÉSUMÉ_ITEM_VIEW"]);
    await start(invented);
    renderApp("/");
    await user.type(await field(), "resume item");
    const r = await results();
    expect(await r.findByText("RÉSUMÉ_ITEM_VIEW")).toBeInTheDocument();
    expect(r.getByText("1 nom trouvé")).toBeInTheDocument();
  });

  it("looks for each word, in any order, and counts them the same way everywhere", async () => {
    const user = setup();
    const invented = monolith();
    invented.classes("technical/depot", null, "src/stock/", ["StockOfSpareParts", "PartsOnly", "PartsFromStock"]);
    invented.elements.push([
      "technical/depot",
      "technical",
      "members",
      null,
      "src/stock/",
      [["spare_parts_stock.cpp", null, false, 1]],
    ]);
    invented.kind("database/depot", "database", "view", ["STOCK_PARTS"]);
    await start(invented);
    renderApp("/");
    await drawn("Stock");
    await user.type(await field(), "parts stock");
    const r = await results();
    expect(await r.findByText("4 noms trouvés")).toBeInTheDocument();
    for (const name of ["PartsFromStock", "StockOfSpareParts", "spare_parts_stock.cpp", "STOCK_PARTS"])
      expect(r.getByText(name)).toBeInTheDocument();
    expect(circle("Stock")?.closest("g")?.parentElement?.textContent).toContain("3 trouvés");
    // joined, it is one word
    await user.clear(await field());
    await user.type(await field(), "stock_parts");
    expect(await (await results()).findByText("1 nom trouvé")).toBeInTheDocument();
    await user.clear(await field());
    await user.type(await field(), "parts nowhere");
    expect(await (await results()).findByText(/^Aucun nom ne contient tous ces mots\./)).toBeInTheDocument();
  });

  it("gives five names by graph with the total, and each circle its number", async () => {
    const user = setup();
    await start(monolith());
    renderApp("/");
    await drawn("Stock");
    await user.type(await field(), "stock");
    const r = await results();
    expect(await r.findByText("48 noms trouvés")).toBeInTheDocument();
    expect(r.getAllByText(/^Stock\d\d$/)).toHaveLength(5);
    expect(r.getByText("5 sur 48")).toBeInTheDocument();
    expect(circle("Stock")?.closest("g")?.parentElement?.textContent).toContain("48 trouvés");
    // cleared with Escape
    await user.type(await field(), "{Escape}");
    await waitFor(() => expect(screen.queryByText("48 trouvés")).toBeNull());
    expect(screen.queryByRole("complementary", { name: "Résultats" })).toBeNull();
  });

  const listed = () =>
    [...document.querySelectorAll('[aria-label="Résultats"] .kt-row')].map(
      (e) => /[A-Za-z]+\d+/.exec(e.textContent)?.[0],
    );
  /** A monolith with that many classes of one name. */
  const ledgers = (n: number) => {
    const invented = monolith();
    const names = Array.from({ length: n }, (_, i) => `Ledger${String(i + 1).padStart(2, "0")}`);
    invented.classes("technical/depot", null, "src/ledger/", names);
    return { invented, names };
  };

  it("shows the next names twenty at a time, in the same order, none twice and none missed", async () => {
    const user = setup();
    const { invented, names } = ledgers(85);
    await start(invented);
    renderApp("/");
    await drawn("Stock");
    await user.type(await field(), "ledger");
    const r = await results();
    await r.findByText("5 sur 85");
    expect(listed()).toEqual(names.slice(0, 5));
    // the keyboard stays on the button, which reads the hub only past the sixty names it has
    for (const n of [25, 45, 65]) {
      (await r.findByRole("button", { name: "Voir plus : Code" })).focus();
      await user.keyboard("{Enter}");
      await r.findByText(`${n} sur 85`);
      expect(listed()).toEqual(names.slice(0, n));
      expect(document.activeElement).toBe(r.getByRole("button", { name: "Voir plus : Code" }));
    }
    const read = () => invented.asked.filter((a) => a.view === "view:map_search").map((a) => a.parameters.from ?? 0);
    expect(read()).toEqual([0, 60]);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(listed()).toEqual(names));
    expect(r.queryByRole("button", { name: /Voir plus/ })).toBeNull();
    expect(document.activeElement?.textContent).toContain("Ledger66");
  });

  it("gives the classes before the files, and the files before what a class holds", async () => {
    const user = setup();
    const invented = monolith();
    invented.classes("technical/depot", null, "src/ledger/", ["CMonthlyLedgerPrinter"]);
    invented.elements.push([
      "technical/depot",
      "technical",
      "members",
      null,
      "src/ledger/",
      [["ledger.cpp", null, false, 1]],
    ]);
    invented.members.set("src/stock/stock01.cpp#Stock01", [
      1,
      0,
      [["method:l", "ledger()", "method", "src/stock/stock01.cpp", 1, 0, 0, 0, []]],
    ]);
    // the very name asked, shown with what holds it: first, and the classes still before the files
    invented.members.set("src/ledger/ledger.cpp", [
      1,
      0,
      [["enum_member:k", "Kind::LEDGER", "enum_member", "src/ledger/ledger.cpp", 1, 0, 0, 0, []]],
    ]);
    await start(invented);
    renderApp("/");
    await drawn("Stock");
    await user.type(await field(), "ledger");
    const r = await results();
    await r.findByText("4 noms trouvés");
    const rows = [...document.querySelectorAll('[aria-label="Résultats"] .kt-row')].map((e) => e.textContent);
    expect(rows).toEqual([
      expect.stringMatching(/^Kind::LEDGER/),
      expect.stringMatching(/^CMonthlyLedgerPrinter/),
      expect.stringMatching(/^ledger\.cpp/),
      expect.stringMatching(/^ledger\(\)/),
    ]);
  });

  it("gives the file of the classes of one name, in the search, the thread and the sheet", async () => {
    const user = setup();
    const invented = monolith();
    for (const folder of ["src/old/", "src/new/"]) {
      invented.classes("technical/depot", null, folder, ["Ledger"]);
      invented.link(
        ["technical/depot", `${folder}ledger.cpp\nLedger`],
        ["technical/depot", "src/stock/stock01.cpp\nStock01"],
        "calls",
        "asserted",
        90,
      );
    }
    await start(invented);
    renderApp(at({ fil: el("Stock01") }));
    await thread();
    await settled();
    const into = side("Ce qui arrive ici");
    for (const folder of ["old", "new"]) {
      expect(into.getByRole("button", { name: new RegExp(`^Ledger ${folder}/ledger\\.cpp`) })).toBeInTheDocument();
      expect(sheet().getByText(`${folder}/ledger.cpp`)).toBeInTheDocument();
    }
    await user.type(await field(), "ledger");
    const r = await results();
    expect(await r.findByText("old/ledger.cpp")).toBeInTheDocument();
    expect(r.getByText("new/ledger.cpp")).toBeInTheDocument();
  });

  it("offers no more for five names, and the last one for six", async () => {
    const user = setup();
    for (const n of [5, 6]) {
      const { invented, names } = ledgers(n);
      await start(invented);
      const { unmount } = renderApp("/");
      await drawn("Stock");
      await user.type(await field(), "ledger");
      const r = await results();
      await r.findByText(`${n} noms trouvés`);
      const more = r.queryByRole("button", { name: "Voir plus : Code" });
      if (n === 5) expect(more).toBeNull();
      else {
        await user.click(more as HTMLElement);
        expect(r.queryByRole("button", { name: /Voir plus/ })).toBeNull();
      }
      expect(listed()).toEqual(names);
      unmount();
      await hub?.close();
    }
  });

  it("keeps the names shown when the next ones cannot be read, and drops them when the words have changed", async () => {
    const user = setup();
    const { invented, names } = ledgers(85);
    await start(invented);
    renderApp("/");
    await drawn("Stock");
    await user.type(await field(), "ledger");
    let r = await results();
    for (const n of [25, 45]) {
      await user.click(await r.findByRole("button", { name: "Voir plus : Code" }));
      await r.findByText(`${n} sur 85`);
    }
    invented.refused.add("map_search further");
    await user.click(r.getByRole("button", { name: "Voir plus : Code" }));
    expect(await r.findByText("La suite n'a pas pu être lue.")).toBeInTheDocument();
    expect(listed()).toEqual(names.slice(0, 45));
    invented.refused.clear();
    // the answer is on its way when the words change
    let free = () => {};
    invented.holdSearch = (_, from) => (from > 0 ? new Promise((done) => (free = done)) : Promise.resolve());
    await user.click(r.getByRole("button", { name: "Réessayer : Code" }));
    await r.findByText("Lecture…");
    await user.type(await field(), "0");
    r = await results();
    await r.findByText("5 sur 9");
    free();
    await user.click(r.getByRole("button", { name: "Voir plus : Code" }));
    await waitFor(() => expect(listed()).toEqual(names.slice(0, 9)));
  });

  it("says where each of several elements of one name is", async () => {
    const user = setup();
    const shop = platform();
    for (const part of ["orders", "stock"]) shop.classes("technical/shop", part, `${part}/api/`, ["Basket"]);
    await start(shop);
    renderApp("/");
    await drawn("orders");
    await user.type(await field(), "basket");
    const r = await results();
    expect(await r.findByText("· orders")).toBeInTheDocument();
    expect(r.getByText("· stock")).toBeInTheDocument();
  });

  it("says what was searched when nothing is found, and leaves the map as it is", async () => {
    const user = setup();
    await start(monolith());
    renderApp("/");
    await user.type(await field(), "zzz");
    const r = await results();
    expect(
      await r.findByText(/Aucun nom ne contient « zzz »\. Cherché dans : .*Code.*Base de données/),
    ).toBeInTheDocument();
    expect(r.getByText("0 nom trouvé")).toBeInTheDocument();
    expect(screen.getAllByText(/trouvés?$/)).toHaveLength(1);
  });

  it("drops an answer that comes after other words, and asks nothing for one letter", async () => {
    const user = setup();
    const invented = monolith();
    const gates = new Map<string, () => void>();
    invented.holdSearch = (words) => new Promise((done) => gates.set(words, done));
    await start(invented);
    renderApp("/");
    await user.type(await field(), "s");
    expect(await (await results()).findByText("Tapez au moins 2 lettres.")).toBeInTheDocument();
    await user.type(await field(), "tock");
    await waitFor(() => expect(gates.has("stock")).toBe(true));
    await user.clear(await field());
    await user.type(await field(), "orders");
    await waitFor(() => expect(gates.has("orders")).toBe(true));
    gates.get("orders")?.();
    const r = await results();
    expect(await r.findByText("40 noms trouvés")).toBeInTheDocument();
    gates.get("stock")?.();
    await new Promise((done) => setTimeout(done, 50));
    expect(r.getByText("40 noms trouvés")).toBeInTheDocument();
    expect(gates.has("s")).toBe(false);
  });

  it("says no number when the search is refused, and asks again", async () => {
    const user = setup();
    const invented = monolith();
    invented.refused.add("map_search");
    await start(invented);
    renderApp(at({ cherche: "stock" }));
    const r = await results();
    expect(await r.findByText("La recherche n'a pas abouti.")).toBeInTheDocument();
    expect(r.queryByText(/\d/)).toBeNull();
    expect(screen.queryByText(/trouvés?$/)).toBeNull();
    invented.refused.clear();
    await user.click(r.getByRole("button", { name: "Réessayer" }));
    expect(await r.findByText("48 noms trouvés")).toBeInTheDocument();
  });

  it("opens the first name with Enter, the one clicked otherwise", async () => {
    const user = setup();
    await start(monolith());
    renderApp("/");
    await user.type(await field(), "stock07{Enter}");
    await thread();
    expect(trail()).toHaveTextContent("Le filStock07");
    await user.clear(await field());
    await user.type(await field(), "item");
    await user.click(await (await results()).findByText("ITEM_03"));
    await waitFor(() => expect(trail()).toHaveTextContent("Le filITEM_03"));
  });
});

describe("the thread", () => {
  it("counts what the sheet counts, by link and by type", async () => {
    await start(monolith());
    renderApp(at({ fil: el("Stock02") }));
    await thread();
    await settled();
    const out = side("Ce qui en part");
    expect(out.getByRole("button", { name: /appelle \/ Classes · 2/ })).toHaveAttribute("aria-expanded", "true");
    const s = sheet();
    const section = s.getByText("appelle").closest("section") as HTMLElement;
    expect(section).toHaveTextContent(/^appelle2/);
    // the settings that do nothing here cannot be chosen
    expect(setting("Liens", "Tous")).toBeDisabled();
    expect(setting("Regrouper", "Familles")).toBeDisabled();
  });

  it("puts a neighbour in the centre, keeps the trail, and goes back by it, then to the map", async () => {
    const user = setup();
    await start(monolith());
    renderApp(at({ fil: el("Stock02") }));
    await thread();
    await settled();
    await user.click(side("Ce qui en part").getByRole("button", { name: /^Stock01/ }));
    await waitFor(() => expect(trail()).toHaveTextContent("Le filStock02›Stock01"));
    await user.click(within(trail()).getByRole("button", { name: "Stock02" }));
    await waitFor(() => expect(trail()).toHaveTextContent(/^Le filStock02$/));
    await user.click(sheet().getByRole("button", { name: "Montrer sur la carte" }));
    expect(await drawn("Stock02")).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelector("[data-thread]")).toBeNull();
    // drawn although it is not one of the largest
    expect(circle("+ 37 autres")).not.toBeNull();
    await user.click(sheet().getByRole("button", { name: "Suivre le fil" }));
    await thread();
    await user.click(screen.getByRole("button", { name: /Retour à la carte/ }));
    await drawn("Stock02");
  });

  it("shows the methods of a class, and a method with what contains it", async () => {
    const user = setup();
    const invented = monolith();
    invented.threads.set("method:open", [
      [
        "self",
        0,
        null,
        null,
        "technical/depot",
        "method",
        1,
        [["method:open", "open()", "", false, 0, "src/stock/stock01.cpp", 12]],
      ],
      [
        "into",
        1,
        "calls",
        "hypothesis",
        "technical/depot",
        "method",
        1,
        [["m", "load()", "src/orders/orders01.cpp\nOrders01", false, 2]],
      ],
      [
        "out",
        1,
        "embedded_sql",
        "asserted",
        "database/depot",
        "table",
        1,
        [["table:ITEM_01", "ITEM_01", "table:ITEM_01", true, 1]],
      ],
      ["into", 2, null, null, "technical/depot", "class", 7, []],
    ]);
    await start(invented);
    renderApp(at({ fil: el("Stock01") }));
    await thread();
    await settled();
    await user.click(await side("Ce qui en part").findByRole("button", { name: /contient \/ Méthodes · 2/ }));
    await user.click(side("Ce qui en part").getByRole("button", { name: /^open\(\)/ }));
    await waitFor(() => expect(trail()).toHaveTextContent("Le filStock01›open()"));
    const into = side("Ce qui arrive ici");
    const calls = await into.findByRole("button", { name: /appelé par \/ Méthodes · 1/ });
    expect(calls).toHaveTextContent("hypothèse");
    expect(into.getByText("Orders01 · load()")).toBeInTheDocument();
    expect(into.getByRole("button", { name: /fait partie de \/ Classe · 1/ })).toBeInTheDocument();
    expect(into.queryByText(/à 2 pas/)).toBeNull();
    await user.click(setting("Profondeur", "2"));
    expect((await into.findAllByText("à 2 pas · 7")).length).toBeGreaterThan(0);
    await user.click(setting("Certitude", "Sûrs"));
    await waitFor(() => expect(into.queryByText("Orders01 · load()")).toBeNull());
  });

  it("puts what modifies a table first, open, however few they are", async () => {
    const invented = monolith();
    const table: [string, string] = ["database/depot", "table:ITEM_01"];
    invented.link(["technical/depot", "src/orders/orders02.cpp\nOrders02"], table, "sql_writes");
    for (const n of ["03", "04", "05"])
      invented.link(["technical/depot", `src/orders/orders${n}.cpp\nOrders${n}`], table, "sql_reads");
    invented.link(table, ["database/depot", "table:ITEM_02"], "column_references");
    await start(invented);
    renderApp(at({ fil: "el:database/depot|table:ITEM_01" }));
    await thread();
    await settled();
    const packets = side("Ce qui arrive ici").getAllByRole("button", { expanded: true });
    expect(packets.map((b) => b.textContent)).toEqual([expect.stringMatching(/^modifié par \/ Classes · 1/)]);
    const text = sheet().getByText("modifié par").closest("aside")?.textContent ?? "";
    expect(text.indexOf("modifié par")).toBeLessThan(text.indexOf("lu par"));
    expect(text.indexOf("modifié par")).toBeLessThan(text.indexOf("renvoie à"));
  });

  it("sets apart what only a shared program leads to, in no number, at each step", async () => {
    const user = setup();
    const invented = monolith();
    const table: [string, string] = ["database/depot", "table:Ledger"];
    const job = (n: string): [string, string] => ["batch/depot", `start_point:job:${n}`];
    invented.kind("database/depot", "database", "table", ["Ledger"]);
    invented.filed(
      "batch/depot",
      "batch",
      "start_point",
      ["Own", "Lent", "Both", "Before"].map((n) => [job(n)[1], n, "jobs.sql"]),
    );
    invented.link(job("Own"), table, "reaches_data");
    invented.link(job("Lent"), table, "reaches_data", "shared", 7);
    invented.link(job("Both"), table, "reaches_data", "shared");
    invented.link(job("Both"), job("Own"), "starts");
    invented.link(job("Before"), job("Lent"), "starts");
    await start(invented);
    renderApp(at({ fil: "el:database/depot|table:Ledger", depth: "2" }));
    await thread();
    await settled();
    const into = side("Ce qui arrive ici");
    const apart = () => into.queryByRole("region", { name: "Seulement par un programme partagé, à confirmer" });
    expect(sheet().getByText(/^1 élément lié/)).toBeInTheDocument();
    const doubt = within(apart() as HTMLElement);
    // « Both » is met for sure at two steps: it is counted there only
    expect(doubt.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "atteignable par / Lancements · 1",
      "à 2 pas / Lancements · 1",
    ]);
    // why « atteignable », once, though the sheet lists them too
    expect(screen.getAllByText(/Le hub suit les appels du code, pas les conditions/)).toHaveLength(1);
    // one less than at one step: the sentence says where it went
    const gone = "1 autre, à confirmer à 1 pas, est maintenant atteint par un chemin sûr.";
    expect(into.getByText(gone)).toBeInTheDocument();
    await user.click(setting("Profondeur", "1"));
    await waitFor(() => expect(into.getByText("2 à confirmer")).toBeInTheDocument());
    expect(into.queryByText(gone)).toBeNull();
    await user.click(setting("Profondeur", "2"));
    await waitFor(() => expect(into.getByText(gone)).toBeInTheDocument());
    expect(sheet().getByText("Seulement par un programme partagé, à confirmer")).toBeInTheDocument();
    await user.click(setting("Certitude", "Sûrs"));
    await waitFor(() => expect(apart()).toBeNull());
    expect(sheet().getByText(/^1 élément lié/)).toBeInTheDocument();
    await user.click(setting("Certitude", "Hypothèses"));
    await waitFor(() => expect(apart()).not.toBeNull());
    expect(sheet().getByText("Aucun lien avec les graphes et la certitude choisis.")).toBeInTheDocument();
  });

  it("does the same for a member read by itself, and trusts what another way leads to", async () => {
    const invented = monolith();
    const line = (step: number, link: string | null, level: string | null, total: number, items: ViewCell[][]) =>
      ["out", step, link, level, "database/depot", "table", total, items] as ViewCell[];
    const table = (n: string) => [`table:${n}`, n, `table:${n}`, true, 1] as ViewCell[];
    invented.threads.set("method:open", [
      [
        "self",
        0,
        null,
        null,
        "technical/depot",
        "method",
        1,
        [["method:open", "open()", "", false, 0, "src/stock/stock01.cpp", 12]],
      ],
      line(1, "reaches_data", "asserted", 1, [table("ITEM_01")]),
      line(1, "reaches_data", "shared", 3, [table("ITEM_02"), table("ITEM_03"), table("ITEM_04")]),
      line(1, null, "proven", 1, ["table:ITEM_03"] as unknown as ViewCell[][]),
      line(2, null, null, 1, []),
      line(2, null, "shared", 4, []),
    ]);
    await start(invented);
    renderApp(at({ fil: `mem:${el("Stock01")}|method:open`, depth: "2" }));
    await thread();
    await waitFor(() => expect(sheet().getByText("1 élément lié")).toBeInTheDocument());
    const doubt = within(
      side("Ce qui en part").getByRole("region", { name: "Seulement par un programme partagé, à confirmer" }),
    );
    expect(doubt.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "peut atteindre / Tables · 2",
      "à 2 pas / Tables · 4",
    ]);
    expect(
      side("Ce qui en part").getByText("1 autre, à confirmer à 1 pas, est maintenant atteint par un chemin sûr."),
    ).toBeInTheDocument();
    await setup().click(doubt.getByRole("button", { name: /Tables · 2/ }));
    const list = await screen.findByRole("complementary", { name: "Fiche" });
    expect(within(list).getByText("ITEM_02")).toBeInTheDocument();
    expect(within(list).queryByText("ITEM_03")).toBeNull();
  });

  it("says when nothing is linked", async () => {
    await start(monolith());
    renderApp(at({ fil: "el:technical/depot|tools/migration.cpp#Migration" }));
    await thread();
    await settled();
    expect(
      await sheet().findByText(/^Le hub ne lui voit aucun lien\. À relier, ou à laisser seul\./),
    ).toBeInTheDocument();
    expect(side("Ce qui arrive ici").getByText("Rien de connu.")).toBeInTheDocument();
  });

  it("says what the hub does not see, never that no code touches a table, and whether the database names it", async () => {
    const user = setup();
    const invented = monolith();
    invented.kind("database/depot", "database", "table", ["OLD_ITEM", "OLD_NOTE"]);
    invented.kind("database/depot", "database", "procedure", ["PKG_OLD.PURGE"]);
    const old = (t: string): [string, string] => ["database/depot", `table:${t}`];
    invented.link(["database/depot", "procedure:PKG_OLD.PURGE"], old("OLD_ITEM"), "references", "hypothesis");
    // a foreign key is not code
    invented.link(old("OLD_ITEM"), old("OLD_NOTE"), "references");
    await start(invented);
    renderApp("/");
    await screen.findByRole("complementary", { name: "Fiche" });
    const row = async (name: RegExp) => user.click(await sheet().findByRole("button", { name }));
    expect(await sheet().findByRole("button", { name: /tables sans accès vu dans le code\s*2/ })).toBeInTheDocument();
    await row(/dont citées par du code de la base\s*1/);
    await row(/OLD_ITEM/);
    expect(
      await sheet().findByText("Le hub ne voit aucun code y accéder. Du code de la base la cite : à vérifier."),
    ).toBeInTheDocument();
  });

  it("puts no dot before « hypothèse » when no number stands there", async () => {
    const invented = monolith();
    const table: [string, string] = ["database/depot", "table:ITEM_30"];
    const code = (n: string): [string, string] => ["technical/depot", `src/orders/orders${n}.cpp\nOrders${n}`];
    invented.link(code("02"), table, "sql_reads", "hypothesis", 1);
    invented.link(code("03"), table, "sql_reads", "hypothesis", 3);
    invented.link(code("04"), table, "sql_reads");
    await start(invented);
    renderApp(at({ fil: "el:database/depot|table:ITEM_30" }));
    await thread();
    await settled();
    const row = (name: string) => side("Ce qui arrive ici").getByRole("button", { name: new RegExp(`^${name}`) });
    expect(row("Orders02").textContent).toBe("Orders02 hypothèse");
    expect(row("Orders03").textContent).toBe("Orders03 3 · hypothèse");
    expect(row("Orders04").textContent?.trim()).toBe("Orders04");
  });

  it("still says that the links it has read are hypotheses while others are missing", async () => {
    const invented = monolith();
    invented.link(
      ["technical/depot", "src/orders/orders02.cpp\nOrders02"],
      ["database/depot", "table:ITEM_30"],
      "sql_reads",
      "hypothesis",
      3,
    );
    invented.refused.add("web_ui/depot");
    await start(invented);
    renderApp(at({ fil: "el:database/depot|table:ITEM_30" }));
    await thread();
    await screen.findByRole("alert");
    const packet = side("Ce qui arrive ici").getByRole("button", { name: /^lu par/ });
    expect(packet.textContent).toBe("lu par / Classeshypothèse+");
    expect(packet.parentElement).toHaveStyle({ borderStyle: "dashed" });
    expect(screen.getByText("que des hypothèses")).toBeInTheDocument();
    expect(sheet().getByRole("button", { name: /Orders02/ })).toHaveTextContent(/Orders02hypothèse$/);
  });

  it.each(["technical/depot calls", "technical/depot others", "web_ui/depot", "database/depot", "contracts/depot"])(
    "keeps the names and gives no number of links while %s is missing",
    async (read) => {
      const user = setup();
      const invented = monolith();
      invented.refused.add(read);
      await start(invented);
      renderApp(at({ fil: el("Stock01"), depth: "2" }));
      await thread();
      await screen.findByRole("alert");
      expect(screen.getAllByText(/Non lus/).length).toBeGreaterThan(1);
      for (const name of ["Ce qui arrive ici", "Ce qui en part"] as const) {
        const packets = side(name)
          .getAllByRole("button")
          .filter((b) => / \/ /.test(b.textContent ?? "") && !/contient/.test(b.textContent ?? ""));
        for (const p of packets) expect(p.textContent).not.toMatch(/·|\d/);
        expect(side(name).queryByText(/pas ·/)).toBeNull();
      }
      // what the class holds comes from another read
      expect(
        await side("Ce qui en part").findByRole("button", { name: /contient \/ Méthodes · 2/ }),
      ).toBeInTheDocument();
      const more = side("Ce qui arrive ici").queryByRole("button", { name: "Voir les autres" });
      if (more !== null) {
        await user.click(more);
        expect(sheet().queryByText(/\d éléments?/)).toBeNull();
      }
    },
  );

  it("says that the links of a method could not be read, without a number", async () => {
    const invented = monolith();
    invented.refused.add("map_thread");
    await start(invented);
    renderApp(at({ fil: `mem:${el("Stock01")}|method:open` }));
    await thread();
    await waitFor(() => expect(sheet().getByText("Ses liens n'ont pas pu être lus.")).toBeInTheDocument());
    expect(sheet().queryByText(/éléments? liés?/)).toBeNull();
    for (const name of ["Ce qui arrive ici", "Ce qui en part"] as const)
      expect(side(name).getByText("Des liens n'ont pas pu être lus.")).toBeInTheDocument();
  });
});
