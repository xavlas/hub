// The scan of fixtures/toy-ofbiz on fakes: the accesses with their usage and tables, the unknown entity as a gap, the
// source of a Java access (the technical method) and of a Groovy one (the file node, else an unindexed_file), the XML
// accesses recorded only on an indexed XML file, and the delta checked by the kernel against data_access@1.3.0.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { MemoryTechnicalIndex } from "@kanopai/producer-data-access/hub";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkDelta, toolPrincipal } from "../../../../producers/web-ui/test/kernel.ts";
import { configFromEnv } from "../src/config.ts";
import { scanToDelta } from "../src/pipeline.ts";
import { walk } from "../src/scan.ts";
import {
  ORDER_SERVICES,
  TOY_DATABASE_GRAPH,
  TOY_EXCLUDE,
  TOY_ORDERS,
  TOY_ROOT,
  TOY_TECHNICAL_GRAPH,
  toyDatabase,
  toyDatabaseNodes,
  toyTechnical,
  toyTechnicalFiles,
} from "./fakes.ts";

type Run = Awaited<ReturnType<typeof scanToDelta>> & { header: SubmissionHeader; items: DeltaItem[] };

let dir: string;
const keyOf = (r: unknown) => (r as { key: string }).key;
const links = (items: DeltaItem[]) => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link");
const nodes = (items: DeltaItem[], type: string) =>
  items.filter((i): i is UpsertNodeItem => i.op === "upsert_node" && i.type === type);
const lineOf = (path: string, needle: string) =>
  readFileSync(join(TOY_ROOT, path), "utf8")
    .split("\n")
    .findIndex((l) => l.includes(needle)) + 1;

async function run(
  technical: MemoryTechnicalIndex,
  opts: { codebase?: string; exclude?: string[]; name?: string } = {},
): Promise<Run> {
  const r = await scanToDelta({
    app: "ofbiz",
    repo: "ofbiz",
    codebase: opts.codebase ?? TOY_ROOT,
    exclude: opts.exclude ?? TOY_EXCLUDE,
    technical,
    database: toyDatabase(),
    deltaFile: join(dir, `${opts.name ?? "delta"}.ndjson`),
    onBehalfOf: "operator",
    now: new Date("2026-10-21T12:00:00Z"),
  });
  const lines = readFileSync(r.deltaFile, "utf8").trim().split("\n");
  return {
    ...r,
    header: (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header,
    items: lines.slice(1).map((l) => JSON.parse(l) as DeltaItem),
  };
}

const principal = toolPrincipal(
  "scan",
  "data_access/ofbiz",
  ["application:ofbiz", "repository:ofbiz"],
  ["code", "tool", "inference"],
);

function validate(r: Run, technicalTypes: Map<string, string>) {
  const db = new Map(toyDatabaseNodes().map((n) => [n.key, n.type]));
  return checkDelta(r.header, r.items, principal, (ref) => {
    if (ref.graph === TOY_TECHNICAL_GRAPH && technicalTypes.has(ref.key))
      return { ontology: "technical", type: technicalTypes.get(ref.key) as string };
    if (ref.graph === TOY_DATABASE_GRAPH && db.has(ref.key))
      return { ontology: "database", type: db.get(ref.key) as string };
    return null;
  });
}

function technicalTypes(withGroovy: boolean): Map<string, string> {
  const m = new Map<string, string>();
  for (const [path, f] of Object.entries(toyTechnicalFiles(withGroovy))) {
    m.set(`file:${path}`, "file");
    for (const s of f.symbols) m.set(s.key, s.type);
  }
  return m;
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "ofbiz-da-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the toy component", () => {
  let r: Run;
  beforeAll(async () => {
    r = await run(toyTechnical());
  });

  it("walks the Java and the Groovy of the component and nothing of src/test; the widget file is the framework component's", () => {
    expect(r.stats.files).toMatchObject({ java: 2, groovy: 1, widget: 1, service: 0, with_accesses: 2 });
  });

  it("links each Java access from its technical method to the table of its entity, with usage, operations and forms", () => {
    const base = `method:${ORDER_SERVICES}#com.toy::OrderServices`;
    const sql = links(r.items).filter((l) => keyOf(l.source).startsWith("method:"));
    expect(sql.map((l) => [keyOf(l.source).slice(base.length + 2), keyOf(l.target), l.attributes])).toEqual([
      [
        "addOrderNote",
        "table:OrderNote",
        expect.objectContaining({
          usage: "write",
          operations: ["insert"],
          forms: ["makeValue"],
          host: "other",
          occurrences: 1,
        }),
      ],
      ["checkLegacyFlag", "unresolved:LegacyOrderFlag", expect.objectContaining({ usage: "read" })],
      [
        "getOrder",
        "table:OrderHeader",
        expect.objectContaining({ usage: "read", operations: ["select"], forms: ["EntityQuery.from"] }),
      ],
      [
        "getOrder",
        "table:OrderItem",
        expect.objectContaining({ usage: "read", operations: ["select"], forms: ["findList"] }),
      ],
    ]);
  });

  it("cites the call as code on the method, with its line and its text", () => {
    const l = links(r.items).find(
      (x) => keyOf(x.target) === "table:OrderHeader" && keyOf(x.source).startsWith("method:"),
    );
    const line = lineOf(ORDER_SERVICES, 'from("OrderHeader")');
    expect(l?.attributes).toMatchObject({
      first_line: line,
      sites: [`${ORDER_SERVICES}:${line}`],
      statement: 'EntityQuery.use(delegator).from("OrderHeader").where("orderId", orderId).queryOne()',
    });
    expect(l?.evidence).toEqual([
      {
        family: "code",
        target: { element: { key: keyOf(l?.source), graph: TOY_TECHNICAL_GRAPH } },
        citation: `${ORDER_SERVICES}:${line}`,
        note: `statement: EntityQuery.use(delegator).from("OrderHeader").where("orderId", orderId).queryOne()`,
      },
    ]);
    expect(l?.source).toEqual({
      key: `method:${ORDER_SERVICES}#com.toy::OrderServices::getOrder`,
      graph: TOY_TECHNICAL_GRAPH,
    });
    expect(l?.target).toEqual({ key: "table:OrderHeader", graph: TOY_DATABASE_GRAPH });
  });

  it("finds the method of a call on a later line of a chain that spans several lines", () => {
    const l = links(r.items).find((x) => keyOf(x.target) === "unresolved:LegacyOrderFlag");
    expect(keyOf(l?.source)).toBe(`method:${ORDER_SERVICES}#com.toy::OrderServices::checkLegacyFlag`);
    expect(l?.attributes?.first_line).toBe(lineOf(ORDER_SERVICES, '.from("LegacyOrderFlag")'));
  });

  it("makes the unknown entity an unresolved_object gap, and its link a gap of the same reason", () => {
    expect(nodes(r.items, "unresolved_object")).toEqual([
      expect.objectContaining({
        key: "unresolved:LegacyOrderFlag",
        gap: { reason: "unresolved_target", detail: expect.stringContaining("not in database/ofbiz") },
        attributes: {
          name: "LegacyOrderFlag",
          expected_kind: "relation",
          searched_graph: "database/ofbiz",
          occurrences: 1,
          referencing_code: 1,
        },
      }),
    ]);
    const gaps = links(r.items).filter((l) => l.gap);
    expect(gaps.map((l) => keyOf(l.target))).toEqual(["unresolved:LegacyOrderFlag"]);
    expect(gaps[0]?.gap?.reason).toBe("unresolved_target");
    expect(r.counts.linkGaps).toEqual({ unresolved_target: 1 });
  });

  it("holds a Groovy file the technical graph does not index as an unindexed_file source, with the scan's tool evidence", () => {
    expect(nodes(r.items, "unindexed_file")).toEqual([
      expect.objectContaining({
        key: `file:${TOY_ORDERS}`,
        attributes: expect.objectContaining({ path: TOY_ORDERS, language: "groovy", statements: 1 }),
        gap: { reason: "unsupported_format", detail: expect.stringContaining("technical/ofbiz has no node") },
      }),
    ]);
    const l = links(r.items).find((x) => keyOf(x.source) === `file:${TOY_ORDERS}`);
    expect(l).toMatchObject({
      source: { key: `file:${TOY_ORDERS}` },
      target: { key: "table:OrderHeader", graph: TOY_DATABASE_GRAPH },
      evidence: [{ ref: "scan" }],
      attributes: {
        usage: "read",
        forms: ["from"],
        statement: "from('OrderHeader').where('statusId', 'ORDER_CREATED').orderBy('orderDate').queryList()",
      },
    });
    expect(l?.gap).toBeUndefined();
  });

  it("does not read the access of a comment, and counts the call that takes a value", () => {
    expect(JSON.stringify(r.items)).not.toContain("OrderCommentOnly");
    expect(r.stats.without_literal).toEqual({ create: 1 });
  });

  it("counts the accesses by form and usage, and the links by usage, source and target", () => {
    expect(r.stats.forms).toEqual({
      "EntityQuery.from read": 2,
      "findList read": 1,
      "makeValue write": 1,
      "from read": 1,
    });
    expect(r.counts).toMatchObject({
      links: 5,
      resolved: 4,
      nodes: { unindexed_file: 1, unresolved_object: 1 },
      byUsage: { read: 4, write: 1 },
      bySourceType: { "technical/method": 4, unindexed_file: 1 },
      byTargetType: { "database/table": 4, unresolved_object: 1 },
    });
    expect(r.stats.sources).toEqual({ method: 4, file: 0, unindexed: 1, not_written: 0 });
    expect(r.stats.targets).toEqual({ resolved: 4, unresolved: 1 });
  });

  it("declares data_access@1.3.0 scoped on the platform anchors, replacing data_access/ofbiz", () => {
    expect(r.header).toMatchObject({
      graph: "data_access/ofbiz",
      ontology: "data_access@1.3.0",
      scope: ["application:ofbiz", "repository:ofbiz"],
      replace_scope: "graph",
      tool: { name: "kanopai-demo-ofbiz-data-access", version: "0.1.0" },
      on_behalf_of: { person: "operator" },
      perimeter: { coverage: "partial" },
    });
    expect(r.header.perimeter?.covers).toMatch(/EntityQuery\.use\(delegator\)\.from/);
    expect(r.header.perimeter?.excludes?.join(" ")).toMatch(/not a string literal/);
    expect(r.header.evidence_catalog?.scan?.target).toEqual({ uri: expect.stringMatching(/^kanopai-scan:/) });
  });

  it("passes the kernel's validation of data_access@1.3.0", () => {
    const { errors, endpointErrors, missing } = validate(r, technicalTypes(false));
    expect(errors).toEqual([]);
    expect(endpointErrors).toEqual([]);
    expect(missing).toEqual([]);
  }, 20_000);

  it("is the same delta for the same codebase", async () => {
    const again = await run(toyTechnical(), { name: "again" });
    expect(again.items).toEqual(r.items);
  });
});

describe("a Groovy script the technical graph indexes", () => {
  it("is the source by its file node, cited as code on it", async () => {
    const r = await run(toyTechnical(true), { name: "groovy-indexed" });
    expect(nodes(r.items, "unindexed_file")).toEqual([]);
    const l = links(r.items).find(
      (x) => keyOf(x.target) === "table:OrderHeader" && keyOf(x.source) === `file:${TOY_ORDERS}`,
    );
    expect(l?.source).toEqual({ key: `file:${TOY_ORDERS}`, graph: TOY_TECHNICAL_GRAPH });
    expect(l?.evidence).toEqual([
      expect.objectContaining({
        family: "code",
        target: { element: { key: `file:${TOY_ORDERS}`, graph: TOY_TECHNICAL_GRAPH } },
        citation: `${TOY_ORDERS}:${lineOf(TOY_ORDERS, "from('OrderHeader')")}`,
      }),
    ]);
    expect(r.stats.sources).toEqual({ method: 4, file: 1, unindexed: 0, not_written: 0 });
    const { errors, endpointErrors, missing } = validate(r, technicalTypes(true));
    expect([errors, endpointErrors, missing]).toEqual([[], [], []]);
  }, 20_000);
});

describe("a Java file the technical graph does not index", () => {
  it("is an unindexed_file of language java", async () => {
    const r = await run(new MemoryTechnicalIndex(TOY_TECHNICAL_GRAPH, {}), { name: "none" });
    expect(
      nodes(r.items, "unindexed_file").map((n) => [n.key, n.attributes?.language, n.attributes?.statements]),
    ).toEqual([
      [`file:${TOY_ORDERS}`, "groovy", 1],
      [`file:${ORDER_SERVICES}`, "java", 4],
    ]);
    expect(links(r.items)).toHaveLength(5);
  });

  it("falls back to the file node of a Java call outside every method", async () => {
    const files = toyTechnicalFiles();
    const f = files[ORDER_SERVICES] as { symbols: { type: string }[] };
    files[ORDER_SERVICES] = { ...f, symbols: f.symbols.filter((s) => s.type === "class") } as never;
    const r = await run(new MemoryTechnicalIndex(TOY_TECHNICAL_GRAPH, files), { name: "no-methods" });
    expect(r.stats.sources).toMatchObject({ method: 0, file: 4, unindexed: 1 });
    expect(links(r.items).filter((l) => keyOf(l.source) === `file:${ORDER_SERVICES}`)).toHaveLength(4);
  });
});

describe("widget and service definition files", () => {
  let root: string;
  const WIDGET = "applications/shop/widget/ShopScreens.xml";
  const SERVICES = "applications/shop/servicedef/services.xml";
  const OTHER = "applications/shop/widget/OtherScreens.xml";
  beforeAll(() => {
    root = mkdtempSync(join(dir, "xml-"));
    const put = (path: string, text: string) => {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    };
    put(
      WIDGET,
      `<screens><screen name="A"><section><actions>
  <entity-one entity-name="OrderHeader" value-field="h"/>
  <entity-condition entity-name="OrderItem" list="items"/>
</actions></section></screen></screens>
`,
    );
    put(
      OTHER,
      `<screens><screen name="B"><section><actions><entity-one entity-name="OrderNote" value-field="n"/></actions></section></screen></screens>\n`,
    );
    put(
      SERVICES,
      `<services>
  <service name="createOrderNote" default-entity-name="OrderNote" engine="entity-auto" invoke="create">
    <auto-attributes include="pk" mode="OUT" optional="false"/>
  </service>
</services>
`,
    );
    put(
      "applications/shop/src/test/java/ShopTest.java",
      `class ShopTest { void t() { delegator.makeValue("OrderHeader"); } }\n`,
    );
    put("applications/shop/build/gen/Gen.java", `class Gen { void t() { delegator.makeValue("OrderHeader"); } }\n`);
    put("applications/shop/config/notwidget.xml", `<entity-one entity-name="OrderHeader"/>\n`);
  });

  it("walks the widget and servicedef XML, the Java and the Groovy, and leaves out src/test, build and other XML", () => {
    expect(walk(root, [])).toEqual([
      { path: SERVICES, kind: "service" },
      { path: OTHER, kind: "widget" },
      { path: WIDGET, kind: "widget" },
    ]);
  });

  it("records the actions and the services on the technical file node of the XML when the graph has it", async () => {
    const technical = new MemoryTechnicalIndex(TOY_TECHNICAL_GRAPH, {
      [WIDGET]: { symbols: [], truncated: false },
      [SERVICES]: { symbols: [], truncated: false },
    });
    const r = await run(technical, { codebase: root, exclude: [], name: "xml" });
    const sql = links(r.items).map((l) => [keyOf(l.source), keyOf(l.target), l.attributes?.usage, l.attributes?.forms]);
    expect(sql).toEqual([
      [`file:${SERVICES}`, "table:OrderNote", "write", ["auto-attributes", "entity-auto"]],
      [`file:${WIDGET}`, "table:OrderHeader", "read", ["entity-one"]],
      [`file:${WIDGET}`, "table:OrderItem", "read", ["entity-condition"]],
    ]);
    expect(links(r.items)[0]?.attributes?.operations).toEqual(["insert"]);
    expect(r.stats.not_written).toEqual({ "entity-one read": 1 });
    expect(r.stats.sources).toEqual({ method: 0, file: 4, unindexed: 0, not_written: 1 });
  });

  it("counts them as not written when the graph has no node for the file, and writes no unindexed_file for them", async () => {
    const r = await run(new MemoryTechnicalIndex(TOY_TECHNICAL_GRAPH, {}), {
      codebase: root,
      exclude: [],
      name: "xml-none",
    });
    expect(r.items).toEqual([]);
    expect(r.stats.not_written).toEqual({
      "auto-attributes shape": 1,
      "entity-auto write": 1,
      "entity-condition read": 1,
      "entity-one read": 2,
    });
    expect(r.counts).toMatchObject({ links: 0, nodes: {} });
  });
});

describe("configuration", () => {
  it("defaults to the ofbiz application, its repository and its graphs", () => {
    expect(configFromEnv({ CODEBASE: "/x" })).toMatchObject({
      app: "ofbiz",
      repo: "ofbiz",
      technicalGraph: "technical/ofbiz",
      databaseGraph: "database/ofbiz",
      exclude: [],
      codebase: "/x",
    });
  });
  it("refuses a graph id that is not one", () => {
    expect(() => configFromEnv({ DATABASE_GRAPH: "ofbiz" })).toThrow(/not a graph id/);
  });
});
