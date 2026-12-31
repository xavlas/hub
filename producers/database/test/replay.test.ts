// What the scripts take out of the schema (docs/READER-REPLAY-BRIEF.md): each test writes a few invented scripts and
// reads what is left.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DeltaItem, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Precedence, ScriptOrder, type Site, versionOf } from "../src/order.ts";
import { openDelta, type ParseInput, parseSchema } from "../src/pipeline.ts";
import { checkDelta } from "./ontology-check.ts";

let root: string;
let count = 0;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "kanopai-replay-"));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

async function read(files: Record<string, string>, more: Partial<ParseInput> = {}) {
  const codebase = join(root, String(count++));
  for (const [path, text] of Object.entries(files)) {
    const p = join(codebase, "db", path);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  }
  const r = parseSchema({
    app: "toyapp",
    repo: "toyapp",
    codebase,
    schemaDir: "db",
    owner: "SHOP",
    scratch: null,
    deltaFile: join(codebase, "delta.ndjson"),
    onBehalfOf: null,
    ...more,
  });
  const { header, items: stream } = await openDelta(r.deltaFile);
  const items: DeltaItem[] = [];
  for await (const i of stream) items.push(i);
  expect(checkDelta(header, items)).toMatchObject({ errors: [], missingEndpoints: [], endpointErrors: [] });
  const nodes = new Map(
    items.filter((i): i is UpsertNodeItem => i.op === "upsert_node").map((i) => [i.key, i] as const),
  );
  const links = items.filter((i): i is UpsertLinkItem => i.op === "upsert_link");
  return {
    removed: r.resolve.removed,
    node: (key: string) => nodes.get(key),
    /** Defined by a file read: neither absent nor a gap. */
    has: (key: string) => nodes.has(key) && nodes.get(key)?.gap === undefined,
    absent: (key: string) => !nodes.has(key),
    link: (type: string, source: string, target: string) =>
      links.find(
        (l) =>
          l.type === type &&
          (l.source as { key: string }).key === source &&
          (l.target as { key: string }).key === target,
      ),
    doubts: links.filter((l) => l.gap?.reason === "ambiguity").map((l) => (l.target as { key: string }).key),
  };
}

const TABLE = (name: string) =>
  `create table ${name} (ID number(9) not null, LABEL varchar2(20), OLD_CODE number(3));\n`;

describe("an object a script drops", () => {
  const kinds: [string, string, string][] = [
    ["table", TABLE("BASKET"), "drop table BASKET;"],
    ["view", "create view BASKET as select 1 as ONE from dual;\n", "drop view BASKET;"],
    [
      "materialized_view",
      "create materialized view BASKET as select 1 as ONE from dual;\n",
      "drop materialized view BASKET;",
    ],
    ["sequence", "create sequence BASKET start with 1;\n", "drop sequence BASKET;"],
    ["synonym", "create synonym BASKET for WAREHOUSE;\n", "drop synonym BASKET;"],
    ["index", `${TABLE("GOODS")}create index BASKET on GOODS (LABEL);\n`, "drop index BASKET;"],
    ["procedure", "create or replace procedure BASKET is\nbegin\n  null;\nend;\n/\n", "drop procedure BASKET;"],
    [
      "function",
      "create or replace function BASKET return number is\nbegin\n  return 1;\nend;\n/\n",
      "drop function BASKET;",
    ],
    ["package", "create or replace package BASKET is\n  procedure FILL;\nend BASKET;\n/\n", "drop package BASKET;"],
    ["object_type", "create or replace type BASKET as object (ID number(9));\n/\n", "drop type BASKET;"],
    [
      "trigger",
      `${TABLE("GOODS")}create or replace trigger BASKET before insert on GOODS for each row\nbegin\n  null;\nend;\n/\n`,
      "drop trigger BASKET;",
    ],
  ];
  it.each(kinds)("%s: leaves when the drop comes last, stays when it is created again", async (kind, create, drop) => {
    expect((await read({ "a.sql": create })).has(`${kind}:BASKET`)).toBe(true);
    const gone = await read({ "a.sql": `${create}${drop}\n` });
    expect(gone.absent(`${kind}:BASKET`)).toBe(true);
    expect(gone.removed.objects).toBe(1);
    const again = await read({ "V1_0.sql": create, "V1_1.sql": `${drop}\n${create.replace(TABLE("GOODS"), "")}` });
    expect(again.has(`${kind}:BASKET`)).toBe(true);
    expect(again.doubts).toEqual([]);
  });

  it("takes the columns, the indexes and the triggers of the table, and the members of the package", async () => {
    const r = await read({
      "V1_0.sql": `${TABLE("BASKET")}create index IX_BASKET on BASKET (LABEL);
create or replace trigger TR_BASKET before insert on BASKET for each row
begin
  null;
end;
/
create or replace package PKG_BASKET is
  procedure FILL;
end PKG_BASKET;
/
create or replace package body PKG_BASKET is
  procedure FILL is begin null; end FILL;
end PKG_BASKET;
/
`,
      "V2_0.sql": "drop table BASKET cascade constraints;\ndrop package PKG_BASKET;\n",
    });
    for (const key of [
      "table:BASKET",
      "column:BASKET.ID",
      "index:IX_BASKET",
      "trigger:TR_BASKET",
      "package:PKG_BASKET",
      "package_body:PKG_BASKET",
      "procedure:PKG_BASKET.FILL",
    ])
      expect([key, r.absent(key)]).toEqual([key, true]);
  });

  it("keeps the name as a gap when code still uses it, and says which script dropped it", async () => {
    const r = await read({
      "V1_0.sql": `${TABLE("BASKET")}create or replace procedure OLD_FILL is\nbegin\n  null;\nend;\n/\n`,
      "V2_0.sql": "drop table BASKET;\ndrop procedure OLD_FILL;\n",
      "Procedures/CLOSE_SHOP.sql":
        "create or replace procedure CLOSE_SHOP is\nbegin\n  delete from BASKET;\n  OLD_FILL;\nend;\n/\n",
    });
    expect(r.node("table:BASKET")?.gap).toMatchObject({
      reason: "missing_source",
      detail: expect.stringContaining("it was dropped by db/V2_0.sql:1"),
    });
    expect(r.node("undefined:OLD_FILL")?.gap?.detail).toContain("dropped by db/V2_0.sql:2");
    expect(r.link("references", "procedure:CLOSE_SHOP", "table:BASKET")).toBeDefined();
  });

  it("is not brought back by the old scripts that filled it", async () => {
    const r = await read({
      "V1_0.sql": `${TABLE("BASKET")}insert into BASKET (ID) values (1);\nupdate BASKET set LABEL = 'x';\n`,
      "V2_0.sql": "drop table BASKET;\n",
    });
    expect(r.absent("table:BASKET")).toBe(true);
    expect(r.removed.unlinked).toBeGreaterThan(0);
  });

  it("reads DROP ... IF EXISTS as a certain removal", async () => {
    expect((await read({ "a.sql": `${TABLE("BASKET")}drop table if exists BASKET;\n` })).absent("table:BASKET")).toBe(
      true,
    );
  });
});

describe("a rename", () => {
  it("moves the object, its columns and its indexes to the new name", async () => {
    for (const rename of ["rename BASKET to CART;", "alter table BASKET rename to CART;"]) {
      const r = await read({
        "V1_0.sql": `${TABLE("BASKET")}create index IX_LABEL on BASKET (LABEL);\n`,
        "V2_0.sql": `${rename}\nalter table CART add (TOTAL number(9));\n`,
      });
      expect(r.absent("table:BASKET")).toBe(true);
      for (const c of ["ID", "LABEL", "TOTAL"]) expect(r.has(`column:CART.${c}`)).toBe(true);
      expect(r.link("indexes", "index:IX_LABEL", "table:CART")).toBeDefined();
    }
  });

  it("moves a column, and the key that holds it", async () => {
    const r = await read({
      "V1_0.sql": `${TABLE("BASKET")}alter table BASKET add constraint PK_BASKET primary key (ID);\n`,
      "V2_0.sql": "alter table BASKET rename column ID to BASKET_ID;\n",
    });
    expect(r.absent("column:BASKET.ID")).toBe(true);
    expect(r.node("table:BASKET")?.attributes).toMatchObject({ primary_key_columns: ["BASKET_ID"] });
  });

  it("moves an index", async () => {
    const r = await read({
      "a.sql": `${TABLE("BASKET")}create index IX_A on BASKET (LABEL);\nalter index IX_A rename to IX_B;\n`,
    });
    expect([r.absent("index:IX_A"), r.has("index:IX_B")]).toEqual([true, true]);
  });
});

describe("a column or a constraint a script drops", () => {
  it.each(["drop column OLD_CODE", "drop (OLD_CODE)"])("applies %s", async (drop) => {
    const r = await read({ "V1_0.sql": TABLE("BASKET"), "V2_0.sql": `alter table BASKET ${drop};\n` });
    expect([r.absent("column:BASKET.OLD_CODE"), r.has("column:BASKET.LABEL")]).toEqual([true, true]);
    expect(r.removed.columns).toBe(1);
  });

  it("keeps a column dropped then added again", async () => {
    const r = await read({
      "V1_0.sql": TABLE("BASKET"),
      "V2_0.sql": "alter table BASKET drop column OLD_CODE;\nalter table BASKET add (OLD_CODE varchar2(8));\n",
    });
    expect(r.node("column:BASKET.OLD_CODE")?.attributes).toMatchObject({ type_text: "varchar2(8)" });
  });

  it.each([
    ["primary key", "add constraint PK_BASKET primary key (ID)", "drop primary key"],
    ["primary key by name", "add constraint PK_BASKET primary key (ID)", "drop constraint PK_BASKET"],
  ])("drops the %s", async (_what, add, drop) => {
    const base = { "V1_0.sql": `${TABLE("BASKET")}alter table BASKET ${add};\n` };
    expect((await read(base)).node("table:BASKET")?.attributes).toMatchObject({ primary_key_columns: ["ID"] });
    const r = await read({ ...base, "V2_0.sql": `alter table BASKET ${drop};\n` });
    expect(r.node("table:BASKET")?.attributes?.primary_key_columns).toBeUndefined();
    expect(r.removed.constraints).toBe(1);
  });
});

describe("a removal whose order is not known", () => {
  it("removes nothing, and says it on the link of the script", async () => {
    const r = await read({ "install.sql": TABLE("BASKET"), "purge.sql": "drop table BASKET;\n" });
    expect(r.has("table:BASKET")).toBe(true);
    expect(r.removed).toMatchObject({ objects: 0, doubts: 1 });
    expect(r.link("touches", "file:db/purge.sql", "table:BASKET")?.gap).toEqual({
      reason: "ambiguity",
      detail:
        "drop of table BASKET at db/purge.sql:1, while db/install.sql:1 creates it: no version number, common script or folder order says which comes last; it is kept",
    });
  });

  it("never lets a script erase the file that states what the object is", async () => {
    const r = await read({
      "Tables/basket.tab": TABLE("BASKET"),
      "Scripts/V9_0.sql": "drop table BASKET;\nalter table GOODS drop column OLD_CODE;\n",
      "Tables/goods.tab": TABLE("GOODS"),
    });
    expect([r.has("table:BASKET"), r.has("column:GOODS.OLD_CODE")]).toEqual([true, true]);
    expect(r.doubts.sort()).toEqual(["column:GOODS.OLD_CODE", "table:BASKET"]);
  });

  it("doubts a drop built at run time, and reads nothing from a name built from variables", async () => {
    const block = (sql: string) => `begin\n  execute immediate ${sql};\nend;\n/\n`;
    const r = await read({ "a.sql": `${TABLE("BASKET")}${block("'drop table BASKET'")}` });
    expect([r.has("table:BASKET"), r.doubts]).toEqual([true, ["table:BASKET"]]);
    const v = await read({ "a.sql": `${TABLE("BASKET")}${block("'drop table ' || v_name")}` });
    expect([v.has("table:BASKET"), v.doubts]).toEqual([true, []]);
  });

  it("follows the order in which one script runs the others", async () => {
    const files = { "make.sql": TABLE("BASKET"), "clean.sql": "drop table BASKET;\n" };
    expect((await read({ ...files, "all.sql": "@make.sql\n@clean.sql\n" })).absent("table:BASKET")).toBe(true);
    const back = await read({ ...files, "all.sql": "@clean.sql\n@make.sql\n" });
    expect([back.has("table:BASKET"), back.doubts]).toEqual([true, []]);
    const both = await read({ ...files, "all.sql": "@make.sql\n@clean.sql\n", "new.sql": "@clean.sql\n@make.sql\n" });
    expect([both.has("table:BASKET"), both.doubts]).toEqual([true, ["table:BASKET"]]);
  });
});

describe("the T-SQL dialect", () => {
  const tsql = { dialect: "tsql", owner: "DBO" } as const;
  const make = "create table basket (id int not null, label varchar(20) null)\ngo\n";
  it("removes in the order of the versions, and applies the guarded drop of a delivery", async () => {
    const drop = "if exists (select 1 from sysobjects where name = 'basket')\n  drop table basket\ngo\n";
    const r = await read({ "2025-1/a.sql": make, "2025-2/a.sql": drop }, tsql);
    expect(r.absent("table:BASKET")).toBe(true);
    expect((await read({ "2025-1/a.sql": drop, "2025-2/a.sql": make }, tsql)).has("table:BASKET")).toBe(true);
  });
  it("uses the stated order of the deliveries only when there is one", async () => {
    const files = { "first/a.sql": make, "second/b.sql": "drop table basket\ngo\n" };
    expect((await read(files, tsql)).doubts).toEqual(["table:BASKET"]);
    expect((await read(files, { ...tsql, patterns: ["^first/", "^second/"] })).absent("table:BASKET")).toBe(true);
  });
});

describe("the order of two statements", () => {
  const order = (a: string, b: string, runs: [string, string, number][] = []): Precedence => {
    const o = new ScriptOrder(
      "db",
      runs.map(([from, to, line]) => ({ from: `db/${from}`, to: `db/${to}`, line })),
    );
    const site = (f: string): Site => ({ file: `db/${f}`, line: 1 });
    const there = o.compare(site(a), site(b));
    const back = { before: "after", after: "before", unknown: "unknown" }[there];
    expect(o.compare(site(b), site(a))).toBe(back);
    return there;
  };
  it.each([
    ["V9_0.sql", "V10_1.sql", "before"],
    ["V9_to_V10.sql", "V9_5.sql", "after"],
    ["patch_V2_1.sql", "patch_V2_3.sql", "before"],
    ["9.2/tables.sql", "10.0/clean.sql", "before"],
    ["2024-11/a.sql", "2025-02/b.sql", "before"],
    ["001_make.sql", "002_clean.sql", "before"],
    ["V3_0/patch_7.sql", "V3_0/patch_12.sql", "before"],
    ["a.sql", "b.sql", "unknown"],
    ["spec_V2.sql", "note_V3.sql", "unknown"],
    ["one/001_a.sql", "two/002_b.sql", "unknown"],
    ["V2_0.sql", "2025-02/b.sql", "unknown"],
  ])("%s, %s: %s", (a, b, expected) => expect(order(a, b)).toBe(expected));

  it("lets the script that runs both decide before the versions", () => {
    expect(
      order("V1_0.sql", "V2_0.sql", [
        ["all.sql", "V2_0.sql", 1],
        ["all.sql", "V1_0.sql", 2],
      ]),
    ).toBe("after");
  });

  it("reads the version an upgrade leads to", () => {
    expect(versionOf("V9_to_V10_2")).toEqual({ scale: "v", parts: [10, 2] });
    expect(versionOf("clean")).toBeNull();
  });
});
