// What the Explorer reads (view:map_elements, map_links, map_members, map_search, map_thread), on a real Neo4j: one application whose
// code, screens and tables are linked, and a graph of an ontology no view knows. Invented names only.
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { RelationClass } from "../../src/contract/index.ts";
import { linkId, nodeId } from "../../src/core/index.ts";
import { storeViewExecutor } from "../../src/read/run-view.ts";
import type { NodeRow, Store } from "../../src/store/index.ts";
import * as store from "../../src/store/index.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";

const SEED = readFileSync(new URL("../../../compose/config/seed-views.ndjson", import.meta.url), "utf8")
  .split("\n")
  .filter((l) => l.trim() !== "")
  .map((l) => JSON.parse(l) as { key?: string; attributes: { cypher: string } });

const T = "technical/depot";
const W = "web_ui/depot";
const DA = "data_access/depot";
const DB = "database/depot";
const C = "contracts/depot";
const L = "landscape/depot";

const node = (graph: string, key: string, type: string, extra: Record<string, unknown> = {}): NodeRow => ({
  id: nodeId(graph, key),
  anchor: false,
  props: {
    graph_id: graph,
    ontology: graph.split("/")[0],
    natural_key: key,
    type,
    label: key.split(":").pop(),
    status: "asserted",
    retired: false,
    ...extra,
  },
});
const type = (file: string, name: string, kind = "class") =>
  node(T, `${kind}:${file}#${name}`, kind, {
    file_path: file,
    name,
    qualified_name: name,
    start_line: 3,
    language: file.endsWith(".java") ? "java" : "cpp",
  });
const method = (file: string, owner: string, name: string) =>
  node(T, `method:${file}#${owner}::${name}`, "method", {
    file_path: file,
    name,
    qualified_name: `${owner}::${name}`,
    start_line: 9,
  });

let s: Store;
type Row = Record<string, unknown>;
const view = async (key: string, params: Record<string, unknown>): Promise<Row[]> => {
  const cypher = SEED.find((v) => v.key === `view:${key}`)?.attributes.cypher as string;
  // run_view gives null for an optional parameter left out
  const optional: Record<string, Record<string, null>> = {
    map_links: { links: null },
    map_search: { graph: null, from: null },
    map_thread: { certainty: null, hidden: null },
  };
  const given = { ...optional[key], ...params };
  const out = await storeViewExecutor(s).run(cypher, given, { timeoutMs: 10_000, skip: 0, take: 1000 });
  return out.rows.map((r) => Object.fromEntries(out.columns.map((c, i) => [c, r[i]])));
};

beforeAll(async () => {
  s = await testStore();
  await resetDb(s);
  const graphs: [string, string, string[]][] = [
    [L, "landscape", ["application:depot"]],
    [T, "technical", ["repository:depot"]],
    [W, "web_ui", ["application:depot"]],
    [DA, "data_access", ["repository:depot"]],
    [DB, "database", ["application:depot"]],
    [C, "contracts", ["application:depot"]],
    ["technical/other", "technical", ["repository:other"]],
  ];
  await store.writeTx(s, async (tx) => {
    for (const [id, ontology, scope] of graphs)
      await tx.run("MERGE (g:Graph {id: $id}) SET g += $props", { id, props: { name: id, ontology, scope } });
    await store.writeNodes(tx, [
      node(L, "part:depot", "part", { repository: "depot" }),
      type("stock/Item.h", "Item"),
      type("stock/Shelf.h", "Shelf", "struct"),
      type("ui/Screen.h", "Screen"),
      type("web/Page.java", "Page"),
      type("web/Base.java", "Base"),
      method("stock/Item.cpp", "Item", "Load"),
      method("ui/Screen.cpp", "Screen", "OnOpen"),
      method("ui/Screen.cpp", "Screen", "OnSave"),
      node(T, "function:ui/main.cpp#main", "function", {
        file_path: "ui/main.cpp",
        name: "main",
        qualified_name: "main",
      }),
      node(T, "class:Printer", "class", { name: "Printer", qualified_name: "Printer", status: "gap", file_path: "" }),
      node(W, "template:stock", "template"),
      node(W, "template:item", "template"),
      node(W, "entry_point:save", "entry_point", { control: "save", declared_in: "ui/Screen.cpp", line: 9 }),
      node(DB, "schema:MAIN", "schema"),
      node(DB, "table:ITEM", "table"),
      node(DB, "table:SHELF", "table"),
      node(DB, "table:ÉTAT_ITEM", "table"),
      node(DB, "column:ITEM.ID", "column"),
      node(DB, "package:STOCKING", "package"),
      node(DB, "package_body:STOCKING", "package_body"),
      node(DB, "procedure:STOCKING.HIDDEN_STEP", "procedure", { path: "db/stocking.sql", line: 12 }),
      node(DB, "undefined_object:FAR_ITEMS", "undefined_object", { status: "gap" }),
      node(DB, "synonym:FAR_AWAY", "synonym"),
      node(C, "clause:one", "clause"),
      node(C, "clause:two", "clause"),
      node("technical/other", "class:x/Alien.h#Alien", "class", {
        file_path: "x/Alien.h",
        name: "Alien",
        qualified_name: "Alien",
      }),
    ]);
  });
  const load = "method:stock/Item.cpp#Item::Load";
  const open = "method:ui/Screen.cpp#Screen::OnOpen";
  const save = "method:ui/Screen.cpp#Screen::OnSave";
  const link = (
    graph: string,
    cls: RelationClass,
    kind: string,
    [fromGraph, from]: [string, string],
    [toGraph, to]: [string, string],
    extra: Record<string, unknown> = {},
  ) => {
    const key = `${kind}(${from}->${to})`;
    const props = {
      graph_id: graph,
      natural_key: key,
      link_type: kind,
      status: "asserted",
      confidence: "asserted",
      retired: false,
      ...extra,
    };
    return {
      cls,
      row: { id: linkId(graph, cls, key), source_id: nodeId(fromGraph, from), target_id: nodeId(toGraph, to), props },
    };
  };
  const links = [
    link(T, "depends_on", "calls", [T, open], [T, load]),
    link(T, "depends_on", "calls", [T, save], [T, load]),
    link(T, "depends_on", "calls", [T, save], [T, open]),
    link(T, "depends_on", "references", [T, open], [T, "struct:stock/Shelf.h#Shelf"], { confidence: "hypothesis" }),
    link(T, "depends_on", "references", [T, save], [T, "class:Printer"], { status: "gap" }),
    link(T, "depends_on", "calls", [T, "function:ui/main.cpp#main"], [T, open]),
    link(T, "depends_on", "extends", [T, "class:ui/Screen.h#Screen"], [T, "class:stock/Item.h#Item"]),
    link(T, "depends_on", "extends", [T, "class:web/Page.java#Page"], [T, "class:web/Base.java#Base"]),
    link(DA, "depends_on", "embedded_sql", [T, load], [DB, "table:ITEM"]),
    link(DA, "depends_on", "embedded_sql", [T, open], [DB, "table:SHELF"], { operations: ["select", "lock"] }),
    link(DA, "depends_on", "embedded_sql", [T, save], [DB, "table:SHELF"], { operations: ["select", "update"] }),
    link(DB, "contains", "contains", [DB, "schema:MAIN"], [DB, "table:ITEM"]),
    link(DB, "contains", "contains", [DB, "table:ITEM"], [DB, "column:ITEM.ID"]),
    link(DB, "depends_on", "references", [DB, "table:SHELF"], [DB, "column:ITEM.ID"]),
    link(DB, "implements", "implements_package", [DB, "package_body:STOCKING"], [DB, "package:STOCKING"]),
    link(DB, "contains", "contains", [DB, "package_body:STOCKING"], [DB, "procedure:STOCKING.HIDDEN_STEP"]),
    link(DB, "depends_on", "references", [DB, "procedure:STOCKING.HIDDEN_STEP"], [DB, "table:SHELF"]),
    link(DB, "denotes", "synonym_for", [DB, "synonym:FAR_AWAY"], [DB, "undefined_object:FAR_ITEMS"]),
    link(W, "depends_on", "submits_to", [W, "template:stock"], [W, "entry_point:save"]),
    link(W, "depends_on", "navigates", [W, "entry_point:save"], [W, "template:item"]),
    link(C, "concerns", "mentions", [C, "clause:one"], [DB, "table:ITEM"], { confidence: "confirmed" }),
  ];
  await store.writeTx(s, async (tx) => {
    for (const cls of ["depends_on", "contains", "concerns", "implements", "denotes"] as const)
      await store.writeLinks(
        tx,
        cls,
        links.filter((l) => l.cls === cls).map((l) => l.row),
      );
  });
});

describe("view:map_elements", () => {
  let rows: Row[];
  beforeAll(async () => {
    rows = await view("map_elements", { application: "application:depot" });
  });
  const items = (graph: string, row: string) =>
    rows
      .filter((r) => r.graph === graph && r.row === row)
      .flatMap((r) => (r.items as unknown[][]).map((i) => [r.folder, ...i]));

  it("gives every graph of the platform with its ontology, known or not, and no other", () => {
    expect(new Map(rows.map((r) => [r.graph, r.ontology]))).toEqual(
      new Map([
        [C, "contracts"],
        [DA, "data_access"],
        [DB, "database"],
        [T, "technical"],
        [W, "web_ui"],
      ]),
    );
  });

  it("gives the types of the code by folder, and what each owner holds", () => {
    expect(items(T, "types")).toEqual(
      expect.arrayContaining([
        ["stock/", "Item.h", "Item", "class", 3],
        ["stock/", "Shelf.h", "Shelf", "struct", 3],
        ["ui/", "Screen.h", "Screen", "class", 3],
      ]),
    );
    expect(items(T, "members")).toEqual(
      expect.arrayContaining([
        ["ui/", "Screen.cpp", "Screen", true, 2],
        ["ui/", "main.cpp", null, false, 1],
      ]),
    );
  });

  it("gives the elements of the other graphs by kind; a column or a button counts on what holds it", () => {
    const keys = (graph: string, row: string) => items(graph, row).map((i) => [i[0], i[1]]);
    // what the hub does not hold cannot carry its synonym: it stands for itself
    expect(keys(DB, "elements")).toEqual([
      ["package", "package:STOCKING"],
      ["synonym", "synonym:FAR_AWAY"],
      ["table", "table:ITEM"],
      ["table", "table:SHELF"],
      ["table", "table:ÉTAT_ITEM"],
    ]);
    // a routine only the body holds counts on the package, as the body does
    expect(items(DB, "parts")).toEqual([
      ["column", "table:ITEM", 1],
      ["package_body", "package:STOCKING", 1],
      ["procedure", "package:STOCKING", 1],
    ]);
    expect(keys(W, "elements").sort()).toEqual([
      ["template", "template:item"],
      ["template", "template:stock"],
    ]);
    expect(items(W, "parts")).toEqual([["entry_point", "template:stock", 1]]);
    expect(keys(C, "elements").sort()).toEqual([
      ["clause", "clause:one"],
      ["clause", "clause:two"],
    ]);
  });
});

describe("view:map_points", () => {
  it("names what each element holds, as many as view:map_elements counts", async () => {
    const counted = await view("map_elements", { application: "application:depot" });
    const items = async (graph: string) =>
      (await view("map_points", { graph })).flatMap((r) => (r.items as unknown[][]).map((i) => [r.folder, ...i]));
    const code = await items(T);
    expect(code).toHaveLength(3);
    expect(code).toEqual(
      expect.arrayContaining([
        ["stock/", "Item.cpp", "Item", "method", true, ["Load"]],
        ["ui/", "Screen.cpp", "Screen", "method", true, ["OnOpen", "OnSave"]],
        ["ui/", "main.cpp", null, "function", true, ["main"]],
      ]),
    );
    expect(await items(DB)).toEqual([
      ["column", "table:ITEM", ["ITEM.ID"]],
      ["package_body", "package:STOCKING", ["STOCKING"]],
      ["procedure", "package:STOCKING", ["STOCKING.HIDDEN_STEP"]],
    ]);
    expect(await items(W)).toEqual([["entry_point", "template:stock", ["save"]]]);
    expect(await items(C)).toEqual([]);
    for (const graph of [T, DB, W, C]) {
      const held = counted
        .filter((r) => r.graph === graph && (r.row === "members" || r.row === "parts"))
        .flatMap((r) => (r.items as unknown[][]).map((i) => Number(i.at(-1))));
      const named = (await items(graph)).map((i) => (i.at(-1) as unknown[]).length);
      const sum = (all: number[]) => all.reduce((a, b) => a + b, 0);
      expect(sum(named)).toBe(sum(held));
    }
  });

  it("gives nothing for a graph the hub does not hold", async () => {
    expect(await view("map_points", { graph: "technical/nowhere" })).toEqual([]);
  });
});

describe("view:map_links", () => {
  it("sums the links of methods on their classes, tells hypotheses apart, leaves out gaps and links inside a class", async () => {
    const rows = await view("map_links", { graph: T });
    expect(rows.map((r) => [r.link, r.level])).toEqual([
      ["calls", "asserted"],
      ["extends", "asserted"],
      ["references", "hypothesis"],
    ]);
    expect(rows[0]?.items).toEqual(
      expect.arrayContaining([
        ["ui/Screen.cpp\nScreen\nm", [["stock/Item.cpp\nItem\nm", 2]]],
        ["ui/main.cpp", [["ui/Screen.cpp\nScreen\nm", 1]]],
      ]),
    );
    expect(rows[2]?.items).toEqual([["ui/Screen.cpp\nScreen\nm", [["stock/Shelf.h\nShelf", 1]]]]);
  });

  it("gives an inheritance as the graph holds it, in C++ as in the other languages", async () => {
    const rows = await view("map_links", { graph: T });
    const held = rows.filter((r) => r.link === "extends");
    expect(held.map((r) => r.level)).toEqual(["asserted"]);
    expect(held[0]?.items).toHaveLength(2);
    expect(held[0]?.items).toEqual(
      expect.arrayContaining([
        ["ui/Screen.h\nScreen", [["stock/Item.h\nItem", 1]]],
        ["web/Page.java\nPage", [["web/Base.java\nBase", 1]]],
      ]),
    );
  });

  it("gives the calls of the code and its other links apart, nothing twice and nothing lost", async () => {
    const all = await view("map_links", { graph: T, links: null });
    const calls = await view("map_links", { graph: T, links: "calls" });
    const others = await view("map_links", { graph: T, links: "others" });
    expect(calls.map((r) => r.link)).toEqual(["calls"]);
    expect([...calls, ...others]).toEqual(all);
  });

  it("carries a link of a column or a button to its table or its screen, across graphs too", async () => {
    expect(await view("map_links", { graph: DB })).toEqual([
      {
        source: DB,
        target: DB,
        link: "references",
        level: "asserted",
        // the last is the link of a routine only the package's body holds
        items: [
          ["table:SHELF", [["table:ITEM", 1]]],
          ["package:STOCKING", [["table:SHELF", 1]]],
        ],
      },
    ]);
    // the button of a screen is the screen's: only where it leads is a link
    expect(await view("map_links", { graph: W })).toEqual([
      {
        source: W,
        target: W,
        link: "navigates",
        level: "asserted",
        items: [["template:stock", [["template:item", 1]]]],
      },
    ]);
    // an SQL order that writes, one that only reads, one nothing says anything of
    expect((await view("map_links", { graph: DA })).map((r) => [r.source, r.target, r.link])).toEqual([
      [T, DB, "embedded_sql"],
      [T, DB, "sql_reads"],
      [T, DB, "sql_writes"],
    ]);
    expect((await view("map_links", { graph: C })).map((r) => [r.target, r.level])).toEqual([[DB, "confirmed"]]);
  });
});

describe("view:map_members", () => {
  it("gives the methods of a class, the most linked first, and the names found nowhere", async () => {
    const row = (await view("map_members", { graph: T, elements: "ui/Screen.h#Screen" }))[0] as Row;
    expect(row).toMatchObject({ element: "ui/Screen.h#Screen", total: 2, unresolved: 1 });
    expect((row.items as unknown[][]).map((i) => [i[1], i[5], i[6], i[7], i[8]])).toEqual([
      ["OnOpen", 3, 2, 0, []],
      ["OnSave", 3, 0, 1, ["Printer"]],
    ]);
  });

  it("gives the columns of a table, the buttons of a screen, the code outside a class, several at once", async () => {
    const names = (rows: Row[]) => rows.map((r) => [r.element, (r.items as unknown[][]).map((i) => i[0])]);
    expect(names(await view("map_members", { graph: DB, elements: "table:ITEM\ntable:SHELF" }))).toEqual([
      ["table:ITEM", ["column:ITEM.ID"]],
    ]);
    const held = (await view("map_members", { graph: DB, elements: "package:STOCKING" }))[0] as Row;
    expect((held.items as unknown[][]).map((i) => i[0]).sort()).toEqual([
      "package_body:STOCKING",
      "procedure:STOCKING.HIDDEN_STEP",
    ]);
    expect(names(await view("map_members", { graph: W, elements: "template:stock" }))).toEqual([
      ["template:stock", ["entry_point:save"]],
    ]);
    // where it is written, to tell two of one name apart
    const button = (await view("map_members", { graph: W, elements: "template:stock" }))[0] as Row;
    expect((button.items as unknown[][])[0]?.slice(3, 5)).toEqual(["ui/Screen.cpp", 9]);
    expect(names(await view("map_members", { graph: T, elements: "ui/main.cpp" }))).toEqual([
      ["ui/main.cpp", ["function:ui/main.cpp#main"]],
    ]);
  });
});

describe("view:map_search", () => {
  const find = async (words: string) => {
    const rows = await view("map_search", { application: "application:depot", words });
    return new Map(rows.map((r) => [r.graph, r]));
  };

  it("finds part of a name in every graph of the platform, whatever the accents, the capitals and « _ »", async () => {
    const found = await find("etat item");
    expect([...found.keys()]).toEqual([DB]);
    expect(found.get(DB)).toMatchObject({
      total: 1,
      best: [["table:ÉTAT_ITEM", "ÉTAT_ITEM", "table", "table:ÉTAT_ITEM", true, null, null]],
      items: [["table:ÉTAT_ITEM", 1]],
    });
    expect((await find("alien")).size).toBe(0);
    expect((await find("nothing like it")).size).toBe(0);
  });

  it("gives the exact name first, then elements before what they hold, and counts each on its element", async () => {
    const found = await find("item");
    const names = (g: string) => ((found.get(g) as Row).best as unknown[][]).map((b) => b[1]);
    expect(names(DB)).toEqual(["ITEM", "ÉTAT_ITEM", "ITEM.ID"]);
    expect(new Map(found.get(DB)?.items as [string, number][])).toEqual(
      new Map([
        ["table:ITEM", 2],
        ["table:ÉTAT_ITEM", 1],
      ]),
    );
    expect(names(W)).toEqual(["item"]);
  });

  it("gives the next names of one graph from where it is asked, in the same order", async () => {
    const all = ((await find("item")).get(DB) as Row).best as unknown[][];
    const rows = await view("map_search", { application: "application:depot", words: "item", graph: DB, from: 1 });
    expect(rows.map((r) => [r.graph, r.total, r.best])).toEqual([[DB, 3, all.slice(1)]]);
    const end = await view("map_search", { application: "application:depot", words: "item", graph: DB, from: 3 });
    expect(end.map((r) => [r.total, r.best])).toEqual([[3, []]]);
    expect(await view("map_search", { application: "application:depot", words: "item", graph: "database/x" })).toEqual(
      [],
    );
  });

  it("looks for each word, in any order; joined by « _ », they are one", async () => {
    const total = async (words: string) => ((await find(words)).get(DB) as Row | undefined)?.total ?? 0;
    expect(await total("item etat")).toBe(1);
    expect(await total("  item   état ")).toBe(1);
    expect(await total("etat_item")).toBe(1);
    expect(await total("item_etat")).toBe(0);
    expect(await total("item nowhere")).toBe(0);
    expect((await find("  ")).size).toBe(0);
  });

  it("gives a method with its class and a button with its screen; never an unresolved name", async () => {
    expect((((await find("save")).get(W) as Row).best as unknown[][])[0]).toEqual([
      "entry_point:save",
      "save",
      "entry_point",
      "template:stock",
      false,
      "ui/Screen.cpp",
      9,
    ]);
    // where it is, to tell two of one name apart
    expect((((await find("hidden step")).get(DB) as Row).best as unknown[][])[0]?.slice(3)).toEqual([
      "package:STOCKING",
      false,
      "db/stocking.sql",
      12,
    ]);
    const code = ((await find("onsave")).get(T) as Row).best as unknown[][];
    expect(code.map((b) => b.slice(2))).toEqual([["method", "ui/Screen.cpp\nScreen\nm", false, "ui/Screen.cpp", 9]]);
  });
});

describe("view:map_thread", () => {
  const open = "method:ui/Screen.cpp#Screen::OnOpen";
  const thread = (graph: string, key: string, steps = 1, more: Record<string, unknown> = {}) =>
    view("map_thread", { graph, key, steps, ...more });
  const packets = (rows: Row[]) =>
    rows
      .filter((r) => r.step === 1)
      .map((r) => [r.side, r.link, r.level, r.type, r.total, (r.items as unknown[][]).map((i) => i[1])]);

  it("gives a method itself, then what it needs and what needs it, by link, certainty and type", async () => {
    const rows = await thread(T, open);
    expect(rows.find((r) => r.side === "self")).toMatchObject({
      step: 0,
      type: "method",
      items: [[open, "OnOpen", "ui/Screen.cpp\nScreen\nm", false, 1, "ui/Screen.cpp", 9]],
    });
    expect(packets(rows)).toEqual(
      expect.arrayContaining([
        ["out", "calls", "asserted", "method", 1, ["Load"]],
        ["out", "references", "hypothesis", "struct", 1, ["Shelf"]],
        ["out", "sql_reads", "asserted", "table", 1, ["SHELF"]],
        ["into", "calls", "asserted", "function", 1, ["main"]],
        ["into", "calls", "asserted", "method", 1, ["OnSave"]],
      ]),
    );
    expect(packets(rows)).toHaveLength(5);
    expect(rows.every((r) => Number(r.step) <= 1)).toBe(true);
  });

  it("keeps the sure links or the hypotheses, and leaves graphs out", async () => {
    const links = async (more: Record<string, unknown>) => packets(await thread(T, open, 1, more)).map((p) => p[1]);
    expect(await links({ certainty: "hypothesis" })).toEqual(["references"]);
    expect(await links({ certainty: "sure" })).not.toContain("references");
    expect(await links({ hidden: `${DB}\n${W}` })).not.toContain("sql_reads");
  });

  it("counts farther neighbours the same way on, each once, by graph and type", async () => {
    const far = (await thread(T, open, 2)).filter((r) => r.step === 2);
    expect(far.map((r) => [r.side, r.graph, r.type, r.total])).toEqual([
      ["out", DB, "column", 1],
      ["out", DB, "table", 1],
    ]);
    const back = (await thread(T, "method:stock/Item.cpp#Item::Load", 2)).filter((r) => r.step === 2);
    expect(back.map((r) => [r.side, r.graph, r.type, r.total])).toEqual([["into", T, "function", 1]]);
  });

  it("gives a column the table that refers to it, and nothing for a key it does not hold", async () => {
    expect(packets(await thread(DB, "column:ITEM.ID"))).toEqual([
      ["into", "references", "asserted", "table", 1, ["SHELF"]],
    ]);
    expect(await thread(DB, "column:NONE")).toEqual([]);
  });
});
