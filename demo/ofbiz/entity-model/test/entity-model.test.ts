// The entity-model reader on the toy fixture (fixtures/toy-ofbiz): three entities, one extend-entity, one view entity
// and a relation to an entity no file defines. The delta is validated by the kernel's own rules, then its content is
// checked item by item; further cases build small checkouts in a temporary directory.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DeltaItem, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, describe, expect, it } from "vitest";
import { buildDelta, sqlNameOf } from "../src/build.ts";
import { readModelFile } from "../src/model.ts";
import { parseSqlType, readOfbiz } from "../src/reader.ts";
import { checkDelta, ROOT } from "./ontology-check.ts";

const TOY = join(ROOT, "fixtures/toy-ofbiz");
const MODEL = "applications/toy/entitydef/entitymodel.xml";
const modelText = readFileSync(join(TOY, MODEL), "utf8");

/** The line of the first line of the fixture that contains the text. */
const lineOf = (needle: string, from = 0): number => {
  const lines = modelText.split("\n");
  const i = lines.findIndex((l, n) => n >= from && l.includes(needle));
  if (i < 0) throw new Error(`${needle} is not in the fixture`);
  return i + 1;
};

const input = (model: ReturnType<typeof readOfbiz>) => ({
  model,
  app: "ofbiz",
  repo: "ofbiz",
  owner: "OFBIZ",
  graph: "database/ofbiz",
  runId: "run-1",
  rev: "sha256:test",
  onBehalfOf: null,
});

const toy = buildDelta(input(readOfbiz(TOY)));
const node = (items: DeltaItem[], key: string) =>
  items.find((i): i is UpsertNodeItem => i.op === "upsert_node" && i.key === key);
const links = (items: DeltaItem[], type: string, source?: string, target?: string) =>
  items.filter(
    (i): i is UpsertLinkItem =>
      i.op === "upsert_link" &&
      i.type === type &&
      (source === undefined || (i.source as { key: string }).key === source) &&
      (target === undefined || (i.target as { key: string }).key === target),
  );

describe("the delta of the toy entity model", () => {
  it("passes the kernel's validation with unique keys, existing endpoints and every gap declared on its links", () => {
    expect(checkDelta(toy.header, toy.items)).toEqual({
      errors: [],
      warnings: 0,
      duplicateKeys: [],
      missingEndpoints: [],
      endpointErrors: [],
      linksToGapWithoutGap: [],
    });
  });

  it("replaces the whole graph, scoped on the application and the repository", () => {
    expect(toy.header).toMatchObject({
      graph: "database/ofbiz",
      ontology: "database@1.1.0",
      scope: ["application:ofbiz", "repository:ofbiz"],
      replace_scope: "graph",
      perimeter: { coverage: "complete" },
      tool: { name: "kanopai-ofbiz-entity-model", run_id: "run-1" },
    });
    expect(toy.header.perimeter?.excludes?.join(" ")).toMatch(/many/);
  });

  it("counts entities, fields, relations, views, extends and gaps", () => {
    const c = toy.counts;
    expect(c).toMatchObject({
      components: 2,
      componentsWithModel: 1,
      modelFiles: 1,
      modelFilesMissing: 0,
      entities: 3,
      fields: 18,
      fieldsExtended: 2,
      extendsApplied: 1,
      extendsUnresolved: 0,
      relationsOne: 3,
      relationsOneNofk: 1,
      relationsManySkipped: 1,
      relationLinks: 4,
      views: 1,
      viewColumns: 10,
      viewColumnsFromAliasAll: 8,
      viewReferences: 2,
      derivedColumns: 9,
      gapTables: 1,
      gapColumns: 1,
      gaps: { unresolved_target: 3 },
    });
    expect(c.nodes).toEqual({ schema: 1, table: 4, column: 29, view: 1 });
    expect(c.links).toEqual({ contains: 34, column_references: 4, references: 2, derived_column: 9 });
    expect(c.items).toBe(toy.items.length);
  });

  it("holds an entity as a table with its package, title, component, SQL name and primary key", () => {
    expect(node(toy.items, "table:ToyOrder")?.attributes).toMatchObject({
      name: "ToyOrder",
      source_file: MODEL,
      start_line: lineOf('<entity entity-name="ToyOrder"'),
      package_name: "org.example.toy.order",
      title: "Toy Order",
      component: "toy",
      sql_name: "TOY_ORDER",
      primary_key_columns: ["orderId"],
      extended_by: ["toy"],
    });
    expect(node(toy.items, "table:ToyOrderItem")?.attributes).toMatchObject({
      sql_name: "TOY_ORDER_LINE",
      primary_key_columns: ["orderId", "orderItemSeqId"],
    });
    expect(links(toy.items, "contains", "schema:OFBIZ", "table:ToyOrder")).toHaveLength(1);
  });

  it("maps the logical types to SQL types through the field type file and keeps an unknown one, counted", () => {
    expect(node(toy.items, "column:ToyOrder.grandTotal")?.attributes).toMatchObject({
      logical_type: "currency-amount",
      data_type: "NUMERIC",
      data_precision: 18,
      data_scale: 2,
      type_text: "NUMERIC(18,2)",
    });
    expect(node(toy.items, "column:ToyCustomer.active")?.attributes).toMatchObject({
      data_type: "CHAR",
      data_length: 1,
      type_text: "CHAR(1)",
    });
    const unknown = node(toy.items, "column:ToyOrder.channel")?.attributes;
    expect(unknown).toMatchObject({ logical_type: "toy-channel", data_type: "toy-channel" });
    expect(unknown).not.toHaveProperty("type_text");
    expect(toy.counts.typesUnmapped).toEqual({ "toy-channel": 1 });
    expect(toy.counts.fieldsTypeMapped).toBe(17);
  });

  it("folds the extend-entity into the entity: its fields are columns altered in, its relation a link", () => {
    expect(node(toy.items, "column:ToyOrder.approverId")?.attributes).toMatchObject({
      defined_by: "alter_table",
      extended_by: "toy",
      start_line: lineOf('<field name="approverId"'),
      position: 8,
    });
    expect(node(toy.items, "column:ToyOrder.orderId")?.attributes).toMatchObject({
      defined_by: "create_table",
      in_primary_key: true,
      nullable: false,
      position: 1,
    });
    expect(links(toy.items, "contains", "table:ToyOrder", "column:ToyOrder.invoicedAt")).toHaveLength(1);
    const [nofk] = links(toy.items, "column_references", "column:ToyOrder.approverId");
    expect(nofk).toMatchObject({
      target: { key: "column:ToyCustomer.customerId" },
      attributes: { basis: "naming_convention", relation_type: "one-nofk", relation_title: "Approver" },
    });
    expect(nofk?.evidence).toEqual([
      expect.objectContaining({ family: "inference", citation: `${MODEL}:${lineOf('field-name="approverId"')}` }),
    ]);
  });

  it("writes a relation as one column_references link per key-map, with the foreign key and the line it cites", () => {
    const [fk] = links(toy.items, "column_references", "column:ToyOrder.customerId", "column:ToyCustomer.customerId");
    expect(fk?.attributes).toEqual({ basis: "foreign_key", constraint_name: "TOY_ORD_CUST", relation_type: "one" });
    expect(fk?.gap).toBeUndefined();
    expect(fk?.evidence).toEqual([
      expect.objectContaining({
        family: "tool",
        citation: `${MODEL}:${lineOf('field-name="customerId"', lineOf("TOY_ORD_CUST"))}`,
      }),
    ]);
    expect(
      links(toy.items, "column_references", "column:ToyOrderItem.orderId", "column:ToyOrder.orderId"),
    ).toHaveLength(1);
    // the many side of ToyOrder to ToyOrderItem is the reverse of that one and is not written
    expect(links(toy.items, "column_references", "column:ToyOrder.orderId")).toHaveLength(0);
  });

  it("declares a relation to an entity no file defines as a gap, keeping its name", () => {
    expect(node(toy.items, "table:Uom")).toMatchObject({
      attributes: { name: "Uom" },
      gap: { reason: "unresolved_target", detail: expect.stringContaining("TOY_ORD_UOM") },
    });
    expect(node(toy.items, "column:Uom.uomId")).toMatchObject({
      attributes: { name: "uomId", table_name: "Uom", qualified_name: "Uom.uomId", defined_by: "none" },
      gap: { reason: "unresolved_target" },
    });
    expect(links(toy.items, "contains", "table:Uom", "column:Uom.uomId")).toHaveLength(1);
    const [rel] = links(toy.items, "column_references", "column:ToyOrder.currencyUomId", "column:Uom.uomId");
    expect(rel?.gap).toMatchObject({ reason: "unresolved_target" });
    expect(rel?.attributes).toMatchObject({ basis: "foreign_key", constraint_name: "TOY_ORD_UOM" });
  });

  it("reads a view entity as a view with its aliases as columns, its members and its joins", () => {
    expect(node(toy.items, "view:ToyOrderSummary")?.attributes).toMatchObject({
      package_name: "org.example.toy.order",
      component: "toy",
      members: ["OH:ToyOrder", "CU:ToyCustomer"],
      joins: ["OH->CU: customerId"],
    });
    expect(links(toy.items, "contains", "view:ToyOrderSummary")).toHaveLength(10);
    // alias-all minus the excluded field, the explicit aliases on top
    expect(node(toy.items, "column:ToyOrderSummary.approverId")).toBeDefined();
    expect(node(toy.items, "column:ToyOrderSummary.currencyUomId")).toBeUndefined();
    expect(node(toy.items, "column:ToyOrderSummary.buyerName")?.attributes).toMatchObject({
      defined_by: "view_select",
      data_type: "VARCHAR",
      data_length: 100,
    });
    expect(links(toy.items, "derived_column", "column:ToyOrderSummary.buyerName")[0]?.target).toEqual({
      key: "column:ToyCustomer.customerName",
    });
    // a function alias is not a plain column reference
    expect(node(toy.items, "column:ToyOrderSummary.orderTotal")?.attributes).toMatchObject({ function: "sum" });
    expect(links(toy.items, "derived_column", "column:ToyOrderSummary.orderTotal")).toHaveLength(0);
    expect(
      links(toy.items, "references", "view:ToyOrderSummary").map((l) => (l.target as { key: string }).key),
    ).toEqual(["table:ToyCustomer", "table:ToyOrder"]);
    expect(links(toy.items, "references", "view:ToyOrderSummary", "table:ToyOrder")[0]?.attributes).toMatchObject({
      occurrences: 1,
      usages: ["select"],
      first_line: lineOf('<member-entity entity-alias="OH"'),
    });
  });

  it("cites the file and line of every item", () => {
    for (const i of toy.items) {
      if (i.op !== "upsert_node" && i.op !== "upsert_link") throw new Error("only upserts are written");
      expect(i.evidence).toHaveLength(1);
      expect(i.evidence[0]).toMatchObject({
        target: { uri: "kanopai-ofbiz-entity-model:run-1?rev=sha256:test" },
        citation: expect.stringMatching(/^applications\/toy\/entitydef\/entitymodel\.xml:\d+$/),
      });
    }
  });

  it("gives the same delta for the same checkout", () => {
    expect(buildDelta(input(readOfbiz(TOY)))).toEqual(toy);
  });
});

describe("small checkouts", () => {
  const dirs: string[] = [];
  afterAll(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });

  /** A checkout with one component "c" under applications/ whose entity-resources are the given files. */
  function checkout(models: Record<string, string>, extra: Record<string, string> = {}): string {
    const root = mkdtempSync(join(tmpdir(), "kanopai-ofbiz-"));
    dirs.push(root);
    const resources = Object.keys(models)
      .map((p) => `  <entity-resource type="model" reader-name="main" loader="main" location="${p}"/>`)
      .join("\n");
    const files: Record<string, string> = {
      "applications/c/ofbiz-component.xml": `<ofbiz-component name="c">\n${resources}\n</ofbiz-component>\n`,
      ...Object.fromEntries(Object.entries(models).map(([p, t]) => [`applications/c/${p}`, t])),
      ...extra,
    };
    for (const [p, t] of Object.entries(files)) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), t);
    }
    return root;
  }
  const wrap = (body: string) => `<entitymodel>\n${body}\n</entitymodel>\n`;
  const build = (root: string) => {
    const r = buildDelta(input(readOfbiz(root)));
    expect(checkDelta(r.header, r.items)).toEqual({
      errors: [],
      warnings: 0,
      duplicateKeys: [],
      missingEndpoints: [],
      endpointErrors: [],
      linksToGapWithoutGap: [],
    });
    return r;
  };

  it("declares an extend-entity of an unknown entity as a gap table, and counts it", () => {
    const r = build(
      checkout({
        "entitydef/e.xml": wrap(
          `<entity entity-name="A"><field name="aId" type="id"/><prim-key field="aId"/></entity>
<extend-entity entity-name="Missing"><field name="x" type="id"/></extend-entity>`,
        ),
      }),
    );
    expect(r.counts).toMatchObject({ extendsApplied: 0, extendsUnresolved: 1, gapTables: 1 });
    expect(node(r.items, "table:Missing")?.gap).toMatchObject({ reason: "unresolved_target" });
  });

  it("keeps the first of two entities with the same name and counts the second", () => {
    const r = build(
      checkout({
        "entitydef/a.xml": wrap(`<entity entity-name="A"><field name="one" type="id"/></entity>`),
        "entitydef/b.xml": wrap(`<entity entity-name="A"><field name="two" type="id"/></entity>`),
      }),
    );
    expect(r.counts).toMatchObject({ entities: 1, duplicateEntities: 1 });
    expect(node(r.items, "column:A.one")).toBeDefined();
    expect(node(r.items, "column:A.two")).toBeUndefined();
  });

  it("reads a relation without key-map as the related entity's primary key, and a missing field as a gap column", () => {
    const r = build(
      checkout({
        "entitydef/e.xml": wrap(
          `<entity entity-name="A"><field name="aId" type="id"/><prim-key field="aId"/></entity>
<entity entity-name="B"><field name="aId" type="id"/>
  <relation type="one" fk-name="B_A" rel-entity-name="A"/>
  <relation type="one-nofk" rel-entity-name="A"><key-map field-name="ghost" rel-field-name="aId"/></relation>
</entity>`,
        ),
      }),
    );
    expect(links(r.items, "column_references", "column:B.aId", "column:A.aId")).toHaveLength(1);
    expect(node(r.items, "column:B.ghost")).toMatchObject({ gap: { reason: "unresolved_target" } });
    expect(links(r.items, "column_references", "column:B.ghost", "column:A.aId")[0]?.gap).toBeDefined();
    expect(r.counts).toMatchObject({ gapColumns: 1, gapTables: 0, relationLinks: 2 });
  });

  it("writes a link declared twice once, preferring the foreign key over the one-nofk", () => {
    const r = build(
      checkout({
        "entitydef/e.xml": wrap(
          `<entity entity-name="A"><field name="aId" type="id"/><prim-key field="aId"/></entity>
<entity entity-name="B"><field name="aId" type="id"/>
  <relation type="one-nofk" rel-entity-name="A"><key-map field-name="aId"/></relation>
  <relation type="one" fk-name="B_A" rel-entity-name="A"><key-map field-name="aId"/></relation>
</entity>`,
        ),
      }),
    );
    expect(r.counts).toMatchObject({ relationLinks: 1, relationPairsDuplicated: 1 });
    expect(links(r.items, "column_references")[0]?.attributes).toMatchObject({
      basis: "foreign_key",
      constraint_name: "B_A",
    });
  });

  it("reads alias-all with a prefix, a view of a view, a complex alias and a member nobody defines", () => {
    const r = build(
      checkout({
        "entitydef/e.xml": wrap(
          `<entity entity-name="A"><field name="aId" type="id"/><field name="name" type="name"/></entity>
<view-entity entity-name="V1">
  <member-entity entity-alias="X" entity-name="A"/>
  <alias-all entity-alias="X" prefix="x"/>
</view-entity>
<view-entity entity-name="V2">
  <member-entity entity-alias="V" entity-name="V1"/>
  <member-entity entity-alias="G" entity-name="Ghost"/>
  <alias-all entity-alias="V"/>
  <alias entity-alias="G" name="gone" field="gId"/>
  <alias name="calc"><complex-alias operator="+"><complex-alias-field entity-alias="V" field="xName"/></complex-alias></alias>
</view-entity>`,
        ),
      }),
    );
    expect(node(r.items, "column:V1.xAId")).toBeDefined();
    expect(node(r.items, "column:V1.xName")).toBeDefined();
    expect(links(r.items, "derived_column", "column:V2.xName", "column:V1.xName")).toHaveLength(1);
    expect(node(r.items, "column:V2.calc")?.attributes).toMatchObject({ complex: true });
    expect(links(r.items, "derived_column", "column:V2.calc")).toHaveLength(0);
    expect(node(r.items, "table:Ghost")?.gap).toMatchObject({ reason: "unresolved_target" });
    expect(node(r.items, "column:Ghost.gId")?.gap).toBeDefined();
    expect(links(r.items, "references", "view:V2", "table:Ghost")[0]?.gap).toBeDefined();
    expect(links(r.items, "references", "view:V2", "view:V1")).toHaveLength(1);
    expect(r.counts.aliasUnresolved).toBe(0);
  });

  it("says in the perimeter that a model file is absent, and that the field type file was not found", () => {
    const root = checkout({ "entitydef/e.xml": wrap(`<entity entity-name="A"><field name="a" type="id"/></entity>`) });
    writeFileSync(
      join(root, "applications/c/ofbiz-component.xml"),
      `<ofbiz-component name="c"><entity-resource type="model" location="entitydef/e.xml"/><entity-resource type="model" location="entitydef/gone.xml"/><entity-resource type="data" location="data/d.xml"/></ofbiz-component>`,
    );
    const r = build(root);
    expect(r.counts).toMatchObject({ modelFiles: 1, modelFilesMissing: 1, typesUnmapped: { id: 1 } });
    expect(r.header.perimeter?.coverage).toBe("partial");
    expect(r.header.perimeter?.excludes?.join(" ")).toMatch(/was not found/);
  });

  it("discovers components under applications/, framework/ and plugins/ only, one level deep", () => {
    const root = checkout(
      { "entitydef/e.xml": wrap(`<entity entity-name="A"><field name="a" type="id"/></entity>`) },
      {
        "framework/f/ofbiz-component.xml": `<ofbiz-component name="f"><entity-resource type="model" location="entitydef/f.xml"/></ofbiz-component>`,
        "framework/f/entitydef/f.xml": wrap(`<entity entity-name="F"><field name="fId" type="id"/></entity>`),
        "plugins/p/ofbiz-component.xml": `<ofbiz-component name="p"/>`,
        "framework/resources/templates/ofbiz-component.xml": `<ofbiz-component name="template"/>`,
        "themes/t/ofbiz-component.xml": `<ofbiz-component name="theme"/>`,
      },
    );
    const model = readOfbiz(root);
    expect(model.components.map((c) => c.name)).toEqual(["c", "f", "p"]);
    expect([...model.entities.keys()].sort()).toEqual(["A", "F"]);
  });
});

describe("the pieces", () => {
  it("writes a Java name as OFBiz writes a SQL name", () => {
    expect(sqlNameOf("orderHeader")).toBe("ORDER_HEADER");
    expect(sqlNameOf("OrderItemShipGroupAssoc")).toBe("ORDER_ITEM_SHIP_GROUP_ASSOC");
    expect(sqlNameOf("id")).toBe("ID");
  });

  it("parses the SQL types of a field type file", () => {
    expect(parseSqlType("VARCHAR(20)")).toEqual({ text: "VARCHAR(20)", base: "VARCHAR", length: 20 });
    expect(parseSqlType("NUMERIC(18,2)")).toEqual({ text: "NUMERIC(18,2)", base: "NUMERIC", precision: 18, scale: 2 });
    expect(parseSqlType("TIMESTAMPTZ")).toEqual({ text: "TIMESTAMPTZ", base: "TIMESTAMPTZ" });
    expect(parseSqlType("DOUBLE PRECISION").base).toBe("DOUBLE PRECISION");
  });

  it("reads an entity model with the line of each declaration, relations and key-maps", () => {
    const f = readModelFile(modelText, MODEL, "toy");
    expect(f.entities.map((e) => e.name)).toEqual(["ToyCustomer", "ToyOrder", "ToyOrderItem"]);
    expect(f.extensions).toHaveLength(1);
    expect(f.views[0]?.aliases.map((a) => a.kind)).toEqual(["all", "alias", "alias"]);
    const order = f.entities[1];
    expect(order?.relations.map((r) => [r.kind, r.relEntity, r.fkName])).toEqual([
      ["one", "ToyCustomer", "TOY_ORD_CUST"],
      ["one", "Uom", "TOY_ORD_UOM"],
      ["many", "ToyOrderItem", null],
    ]);
    expect(order?.relations[0]?.keyMaps).toEqual([
      { field: "customerId", rel: "customerId", line: lineOf('field-name="customerId"', lineOf("TOY_ORD_CUST")) },
    ]);
  });
});

// The real checkout is git-ignored and only on the machine that cloned it: the measurements of the demonstrator.
// OFBIZ_CODEBASE points at it from a worktree, which has no codebases/ folder of its own.
const realRoot = process.env.OFBIZ_CODEBASE ?? join(ROOT, "codebases/ofbiz");
describe.skipIf(!existsSync(join(realRoot, "applications")))("the real OFBiz checkout", () => {
  it("gives a valid delta, with the components, entities and views the clone holds", { timeout: 60_000 }, () => {
    const r = buildDelta(input(readOfbiz(realRoot)));
    expect(checkDelta(r.header, r.items)).toEqual({
      errors: [],
      warnings: 0,
      duplicateKeys: [],
      missingEndpoints: [],
      endpointErrors: [],
      linksToGapWithoutGap: [],
    });
    expect(r.counts.entities).toBeGreaterThan(800);
    expect(r.counts.views).toBeGreaterThan(250);
    expect(r.counts.typesUnmapped).toEqual({});
    expect(node(r.items, "table:OrderHeader")?.attributes).toMatchObject({
      sql_name: "ORDER_HEADER",
      component: "datamodel",
    });
    expect(links(r.items, "column_references", "column:OrderItem.orderId", "column:OrderHeader.orderId").length).toBe(
      1,
    );
  });
});
