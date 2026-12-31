// What a change touches, on a small OrderHeader in the shape of view:table_reach: the four layers, the code grouped by
// declared component, the band of figures, and what a choice lights.
import type { ViewCell } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import {
  changeLayers,
  commonPrefix,
  cutLayers,
  type Entry,
  itemId,
  litBy,
  type ReachRow,
  readReachRows,
} from "../../src/tower/views/change/layers.ts";
import { classH, jobH, MONO_LINE, requestH, screenH, stack } from "../../src/tower/views/change/rows.ts";
import { fileOfKey, wrappedLines } from "../../src/tower/views/components.ts";
import { nodeRef } from "./fake-tower.ts";

const SO = "applications/order/src/";
const ACC = "applications/accounting/src/";
const m = (path: string, cls: string, name: string) => `method:${path}${cls}.java#org.apache::${cls}::${name}`;
const COMPONENTS = [
  { name: "Sales orders", paths: ["applications/order/"] },
  { name: "Finance", paths: ["applications/accounting/"] },
];

const access1 = m(SO, "OrderServices", "createOrder");
const access2 = m(SO, "OrderReadHelper", "getOrderHeader");
const caller1 = m(SO, "CheckOutEvents", "createOrder");
const caller2 = m(ACC, "PaymentGatewayServices", "capture");
const columns = ["layer", "element", "file", "part", "below", "hops", "operations", "writes", "level"];
const row = (
  layer: string,
  type: string,
  key: string,
  label: string,
  below: string | string[] | null,
  hops: number,
  operations: string[] | null,
  writes: boolean,
  level: string | null,
): ViewCell[] => [layer, nodeRef(type, key, label, "x/ofbiz"), null, "ofbiz", below, hops, operations, writes, level];

const ROWS: ViewCell[][] = [
  row(
    "screen",
    "template",
    "template:OrderInfo.ftl",
    "OrderInfo.ftl",
    "entry_point:/ordermgr/control/processorder",
    0,
    null,
    false,
    "hypothesis",
  ),
  row(
    "entry",
    "entry_point",
    "entry_point:/ordermgr/control/processorder",
    "/ordermgr/control/processorder",
    caller1,
    4,
    ["insert", "select"],
    true,
    "hypothesis",
  ),
  row(
    "entry",
    "entry_point",
    "entry_point:/ordermgr/control/emailorder",
    "/ordermgr/control/emailorder",
    access2,
    3,
    ["select"],
    false,
    "asserted",
  ),
  row(
    "entry",
    "start_point",
    "start_point:job:x#8001",
    "8001",
    "transaction:retryFailedAuths",
    6,
    ["select", "update"],
    true,
    "hypothesis",
  ),
  row("access", "method", access1, "createOrder", null, 1, ["insert"], true, "asserted"),
  row("access", "method", access2, "getOrderHeader", null, 1, ["select"], false, "asserted"),
  row("caller", "method", caller1, "createOrder", access1, 2, null, false, null),
  row("caller", "method", caller2, "capture", access2, 3, null, false, null),
  row("table", "table", "table:OrderItem", "OrderItem", "referenced_by", 1, null, false, "asserted"),
  row("table", "table", "table:OrderStatus", "OrderStatus", "referenced_by", 1, null, false, "asserted"),
  row("table", "table", "table:ProductStore", "ProductStore", "references", 1, null, false, "asserted"),
];

const rows = readReachRows({ columns, rows: ROWS });
if (rows === null) throw new Error("the fixture has the columns of view:table_reach");
const layers = changeLayers(rows, COMPONENTS, "OrderHeader");

describe("the layers", () => {
  it("splits requests from batch jobs and keeps the screens with the request they send", () => {
    expect(layers.requests.map((r) => r.label)).toEqual([
      "/ordermgr/control/emailorder",
      "/ordermgr/control/processorder",
    ]);
    expect(layers.jobs.map((j) => j.label)).toEqual(["8001"]);
    expect(layers.screens).toEqual([
      expect.objectContaining({ label: "OrderInfo.ftl", entries: ["entry_point:/ordermgr/control/processorder"] }),
    ]);
  });

  it("groups the code by declared component, the group holding the access first", () => {
    expect(layers.groups.map((g) => [g.name, g.methods, g.access])).toEqual([
      ["Sales orders", 3, 2],
      ["Finance", 1, 0],
    ]);
    expect([...(layers.groups[1]?.reaches ?? [])]).toEqual(["Sales orders"]);
    expect(layers.groups[0]?.classes[0]).toEqual({ name: "CheckOutEvents", count: 1 });
  });

  it("groups by application on a platform of applications", () => {
    expect(changeLayers(rows, null, "OrderHeader").groups.map((g) => g.name)).toEqual(["ofbiz"]);
  });

  it("counts methods only when all of the code is methods", () => {
    expect(layers.code.many).toBe("méthodes");
    const file = readReachRows({
      columns,
      rows: [...ROWS, row("access", "file", `file:${SO}Load.java`, "Load.java", null, 1, ["select"], false, null)],
    });
    expect(changeLayers(file ?? [], COMPONENTS, "OrderHeader").code).toEqual({
      one: "élément du code",
      many: "éléments du code",
    });
  });

  it("counts the band of four figures", () => {
    expect(layers.figures).toEqual({
      requests: 2,
      writers: 1,
      access: 2,
      accessIn: "Sales orders",
      jobs: 1,
      jobWriters: 1,
      unsureWriters: 0,
      unsureJobWriters: 0,
      referencing: 2,
    });
    expect(layers.references).toEqual(["ProductStore"]);
  });

  it("answers null when a column is missing", () => {
    expect(readReachRows({ columns: ["layer", "element"], rows: [] })).toBeNull();
  });

  it("writes the requests' common head once", () => {
    expect(commonPrefix(layers.requests.map((r) => r.label))).toBe("/ordermgr/control/");
    expect(commonPrefix(["/a"])).toBe("");
  });
});

describe("what the entry points are called", () => {
  const words = (kinds: (string | null)[]) =>
    changeLayers(
      readReachRows({
        columns: [...columns, "kind"],
        rows: [
          ...kinds.map((k, i) => [
            ...row(
              "entry",
              "entry_point",
              `entry_point:/stock/${i}`,
              `Stock ${i}`,
              access1,
              2,
              ["update"],
              true,
              "asserted",
            ),
            k,
          ]),
          // a batch job is no entry point of a screen: it does not weigh on the word
          [
            ...row("entry", "start_point", "start_point:job:night", "NIGHT", access1, 2, ["update"], true, "asserted"),
            null,
          ],
        ],
      }) as ReachRow[],
      null,
      "STOCK",
    ).words.many;

  it("follows the kinds the graph records", () => {
    expect(words(["servlet", "spring_route"])).toBe("requêtes");
    expect(words(["windows_command", "windows_command"])).toBe("actions");
    expect(words(["windows_command", "servlet"])).toBe("points d'entrée");
    // a hub whose view gives no kind
    expect(words([null, null])).toBe("requêtes");
  });
});

describe("screens and their entry points", () => {
  const entry = (k: string) => row("entry", "entry_point", k, k, access1, 1, ["update"], true, "asserted");
  const screen = (k: string, below: string[]) => row("screen", "template", k, k, below, 0, null, false, "asserted");
  const stock = changeLayers(
    readReachRows({
      columns,
      rows: [entry("save"), entry("cancel"), screen("item", ["cancel", "save"]), screen("list", ["save"])],
    }) as ReachRow[],
    null,
    "STOCK",
  );

  it("a screen is counted once and keeps all its buttons", () => {
    expect(stock.screens.map((s) => [s.key, s.entries])).toEqual([
      ["item", ["cancel", "save"]],
      ["list", ["save"]],
    ]);
  });

  it("a button on two screens lights both, a screen lights all its buttons", () => {
    const save = litBy(stock, { kind: "request", key: "save" });
    expect(save.get(itemId("screen", "item"))).toBe("up");
    expect(save.get(itemId("screen", "list"))).toBe("up");
    const cancel = litBy(stock, { kind: "request", key: "cancel" });
    expect(cancel.get(itemId("screen", "item"))).toBe("up");
    expect(cancel.get(itemId("screen", "list"))).toBe("dim");
    const item = litBy(stock, { kind: "screen", key: "item" });
    expect(item.get(itemId("request", "save"))).toBe("down");
    expect(item.get(itemId("request", "cancel"))).toBe("down");
  });
});

describe("a layer the hub cut", () => {
  const entries = (n: number, total?: number | null): ReachRow[] =>
    Array.from({ length: n }, (_, i) => ({
      layer: "entry",
      element: nodeRef("entry_point", `entry_point:/e/${i}`, `/e/${i}`, "x/ofbiz") as ReachRow["element"],
      file: null,
      part: null,
      below: null,
      hops: 1,
      operations: null,
      writes: false,
      level: null,
      ...(total === undefined ? {} : { total }),
    }));

  it("is told by its total, and by the old limit on a view without totals", () => {
    expect([...cutLayers(entries(700, 700))]).toEqual([]);
    expect([...cutLayers(entries(700, 950))]).toEqual(["entry"]);
    expect([...cutLayers(entries(2, null))]).toEqual(["entry"]);
    expect([...cutLayers(entries(299))]).toEqual([]);
    expect([...cutLayers(entries(300))]).toEqual(["entry"]);
    expect([...cutLayers(entries(5, 5), true)]).toEqual(["caller"]);
  });
});

describe("the group of a code element", () => {
  const group = (type: string, key: string, components: typeof COMPONENTS | null) =>
    changeLayers(
      readReachRows({
        columns,
        rows: [[...row("access", type, key, key, null, 1, null, false, null)].with(3, null)],
      }) ?? [],
      components,
    ).groups.map((g) => g.name);

  it("comes from its file, whatever its type", () => {
    for (const type of ["class", "enum", "function", "struct"])
      expect(group(type, `${type}:${SO}a.h#A`, COMPONENTS)).toEqual(["Sales orders"]);
    expect(group("file", `file:${ACC}a.h`, COMPONENTS)).toEqual(["Finance"]);
    expect(fileOfKey("entry_point:/a#b")).toBeNull();
  });

  it("is said to be outside what was declared, not unknown", () => {
    expect(group("method", "method:tools/a.py#A::b", COMPONENTS)).toEqual(["hors des composants déclarés"]);
    expect(group("method", "method:tools/a.py#A::b", null)).toEqual(["hors des applications déclarées"]);
  });
});

describe("the lines a long name takes", () => {
  it("wraps at the break points, and inside a piece only when it cannot fit", () => {
    expect(wrappedLines("short", 10)).toBe(1);
    expect(wrappedLines("Open (StockDialog::OnOpen)", 14)).toBe(3);
    expect(wrappedLines("abcdefghijklmnopqrstuvwxy", 10)).toBe(3);
  });
});

describe("the rows of a column", () => {
  const names = Array.from(
    { length: 40 },
    (_, i) =>
      `Open the stock movement of warehouse ${i} (${"Stock".repeat((i % 5) + 1)}Dialog::OnButtonOpenMovement${i})`,
  );
  const job = (label: string): Entry => ({
    key: label,
    label,
    file: null,
    method: null,
    writes: true,
    operations: [],
    hops: 1,
    level: "asserted",
    launchers: null,
  });

  it("grow with their name and never run into the next one, nor past the card", () => {
    for (const [heightOf, columns] of [
      [requestH, 36],
      [(n: string) => screenH({ label: n }), 34],
      [classH, 24],
      [(n: string) => jobH(job(n)), 27],
    ] as const) {
      const { shown, end } = stack(names, 100, 4, 640, heightOf);
      expect(shown.length).toBeGreaterThan(1);
      expect(shown.length).toBeLessThan(names.length);
      shown.forEach((p, i) => {
        expect(p.h).toBeGreaterThanOrEqual(wrappedLines(p.item, columns) * MONO_LINE);
        const next = shown[i + 1];
        if (next !== undefined) expect(next.y).toBeGreaterThanOrEqual(p.y + p.h);
      });
      expect(end).toBeLessThanOrEqual(640);
    }
  });

  it("are all shown when they fit", () => {
    expect(stack(names.slice(0, 3), 0, 0, 640, requestH).shown).toHaveLength(3);
  });
});

describe("what a choice lights", () => {
  const role = (chosen: Parameters<typeof litBy>[1], kind: Parameters<typeof itemId>[0], key: string) =>
    litBy(layers, chosen).get(itemId(kind, key));
  const processorder = "entry_point:/ordermgr/control/processorder";
  const emailorder = "entry_point:/ordermgr/control/emailorder";

  it("leaves everything at rest without a choice", () => {
    expect([...litBy(layers, null).values()].every((r) => r === "rest")).toBe(true);
  });

  it("a component: the requests and screens through it lead to it, the table is reached, the rest dims", () => {
    const c = { kind: "group", key: "Sales orders" } as const;
    expect(role(c, "group", "Sales orders")).toBe("chosen");
    expect(role(c, "request", processorder)).toBe("up");
    expect(role(c, "request", emailorder)).toBe("up");
    expect(role(c, "screen", "template:OrderInfo.ftl")).toBe("up");
    expect(role(c, "group", "Finance")).toBe("up");
    expect(role(c, "table", "table:OrderHeader")).toBe("down");
    expect(role(c, "job", "start_point:job:x#8001")).toBe("dim");
  });

  it("a component that only calls: it reaches the component with the access, and the table", () => {
    const c = { kind: "group", key: "Finance" } as const;
    expect(role(c, "group", "Sales orders")).toBe("down");
    expect(role(c, "request", processorder)).toBe("dim");
  });

  it("a request: its screen leads to it, its code and the table are reached", () => {
    const c = { kind: "request", key: processorder } as const;
    expect(role(c, "screen", "template:OrderInfo.ftl")).toBe("up");
    expect(role(c, "group", "Sales orders")).toBe("down");
    expect(role(c, "table", "table:OrderHeader")).toBe("down");
    expect(role(c, "request", emailorder)).toBe("dim");
  });

  it("a screen: the request it sends and what that reaches", () => {
    const c = { kind: "screen", key: "template:OrderInfo.ftl" } as const;
    expect(role(c, "request", processorder)).toBe("down");
    expect(role(c, "group", "Sales orders")).toBe("down");
  });

  it("the table: everything leads to it", () => {
    const c = { kind: "table", key: "table:OrderHeader" } as const;
    expect(role(c, "job", "start_point:job:x#8001")).toBe("up");
    expect(role(c, "group", "Finance")).toBe("up");
  });
});
