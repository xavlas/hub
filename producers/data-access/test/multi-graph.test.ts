// One database graph per schema (docs/PRE-FIELD-BRIEF.md decisions 4 and 5): the scanner searches the graphs in order,
// a name found in two graphs is an ambiguity gap that names both, and on the toy application the table the DAO writes
// to (ORDER_AUDIT, defined by the second schema only) resolves once that schema is loaded.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkDelta, toolPrincipal, toyTechnicalType } from "../../web-ui/test/kernel.ts";
import { TOY_ROOT, TOY_TECHNICAL_GRAPH, toyTechnical } from "../../web-ui/test/toy-technical.ts";
import { configFromEnv } from "../src/config.ts";
import { DatabaseIndex, type DbNode } from "../src/hub.ts";
import { scanToDelta } from "../src/pipeline.ts";
import { Resolver } from "../src/resolve.ts";
import {
  TOY_AUDIT_GRAPH,
  TOY_DATABASE_GRAPH,
  toyAuditNodes,
  toyDatabase,
  toyDatabaseNodes,
  toyDatabases,
} from "./toy-database.ts";

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const DAO = "src/main/java/com/toyapp/dao/OrderDao.java#com.toyapp.dao::OrderDao";
const keyOf = (r: unknown) => (r as { key: string }).key;

async function scan(database: DatabaseIndex) {
  const dir = mkdtempSync(join(tmpdir(), "da-multi-"));
  dirs.push(dir);
  const c = configFromEnv({ APP: "toyapp", CODEBASE: TOY_ROOT, PROFILE: "java", ON_BEHALF_OF: "operator" });
  const r = await scanToDelta({
    ...c,
    technical: toyTechnical(),
    database,
    deltaFile: join(dir, "delta.ndjson"),
    now: new Date("2026-10-20T12:00:00Z"),
  });
  const lines = readFileSync(r.deltaFile, "utf8").trim().split("\n");
  const header = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
  const items = lines.slice(1).map((l) => JSON.parse(l) as DeltaItem);
  const links = (type: string) => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link" && i.type === type);
  const nodes = (type: string) => items.filter((i): i is UpsertNodeItem => i.op === "upsert_node" && i.type === type);
  return { header, items, links, nodes };
}

describe("DATABASE_GRAPH", () => {
  it("is a comma-separated list of graphs, in order, and null when unset", () => {
    expect(configFromEnv({}).databaseGraphs).toBeNull();
    expect(
      configFromEnv({ DATABASE_GRAPH: " database/toyapp , database/toyapp-audit,database/toyapp " }).databaseGraphs,
    ).toEqual(["database/toyapp", "database/toyapp-audit"]);
    expect(() => configFromEnv({ DATABASE_GRAPH: "database/toyapp,nowhere" })).toThrow(/DATABASE_GRAPH=nowhere/);
  });
});

describe("the toy application with its two schemas", () => {
  let one: Awaited<ReturnType<typeof scan>>;
  let two: Awaited<ReturnType<typeof scan>>;
  beforeAll(async () => {
    one = await scan(toyDatabase());
    two = await scan(toyDatabases());
  });

  it("leaves the embedded_sql link to ORDER_AUDIT a gap while only the first schema is loaded", () => {
    const l = one.links("embedded_sql").find((x) => keyOf(x.target) === "unresolved:ORDER_AUDIT");
    expect(l?.gap?.reason).toBe("unresolved_target");
    expect(l?.gap?.detail).toContain(`not in ${TOY_DATABASE_GRAPH}`);
    expect(one.header.perimeter?.covers).toContain(`targets in ${TOY_DATABASE_GRAPH}`);
  });

  it("resolves it to database/toyapp-audit once the second schema is loaded, with the columns the DAO writes", () => {
    const fromAudit = two.links("embedded_sql").filter((x) => keyOf(x.source) === `method:${DAO}::audit`);
    expect(fromAudit.map((l) => l.target)).toEqual(
      expect.arrayContaining([
        { key: "table:ORDER_AUDIT", graph: TOY_AUDIT_GRAPH },
        { key: "column:ORDER_AUDIT.ORDER_ID", graph: TOY_AUDIT_GRAPH },
        { key: "column:ORDER_AUDIT.AT", graph: TOY_AUDIT_GRAPH },
      ]),
    );
    expect(fromAudit.every((l) => l.gap === undefined)).toBe(true);
    expect(two.nodes("unresolved_object").some((n) => n.key === "unresolved:ORDER_AUDIT")).toBe(false);
    expect(two.header.perimeter?.covers).toContain(`targets in ${TOY_DATABASE_GRAPH}, ${TOY_AUDIT_GRAPH}`);
  });

  it("keeps each other target in the graph of its own schema", () => {
    const orders = two.links("embedded_sql").find((x) => keyOf(x.target) === "table:ORDERS");
    expect(orders?.target).toEqual({ key: "table:ORDERS", graph: TOY_DATABASE_GRAPH });
    const first = (items: Awaited<ReturnType<typeof scan>>) =>
      items
        .links("embedded_sql")
        // Everything that reaches ORDER_AUDIT (OrderDao.audit, the entity accesses of the audit mapping) differs.
        .filter((x) => keyOf(x.source) !== `method:${DAO}::audit` && !keyOf(x.target).includes("ORDER_AUDIT"))
        .map((x) => x.target);
    expect(first(two)).toEqual(first(one));
  });

  it("passes the kernel's validation of data_access@1.3.0 with both graphs", () => {
    const db = new Map(
      [...toyDatabaseNodes(), ...toyAuditNodes()].map((n) => [`${n.graph}::${n.key}`, n.type] as const),
    );
    const { errors, endpointErrors, missing } = checkDelta(
      two.header,
      two.items,
      toolPrincipal(
        "scan",
        "data_access/toyapp",
        ["application:toyapp", "repository:toyapp"],
        ["code", "tool", "inference"],
      ),
      (ref) => {
        if (ref.graph === TOY_TECHNICAL_GRAPH && toyTechnicalType(ref.key))
          return { ontology: "technical", type: toyTechnicalType(ref.key) as string };
        const type = db.get(`${ref.graph}::${ref.key}`);
        return type === undefined ? null : { ontology: "database", type };
      },
    );
    expect(errors).toEqual([]);
    expect(endpointErrors).toEqual([]);
    expect(missing).toEqual([]);
  });
});

describe("a name found in two graphs", () => {
  const dup = (graph: string, type: string, key: string): DbNode => ({ graph, key, type, gap: false, attributes: {} });
  const clashing = () =>
    new DatabaseIndex(
      [TOY_DATABASE_GRAPH, TOY_AUDIT_GRAPH],
      [
        ...toyDatabaseNodes(),
        ...toyAuditNodes(),
        dup(TOY_AUDIT_GRAPH, "table", "table:ORDERS"),
        dup(TOY_AUDIT_GRAPH, "sequence", "sequence:SEQ_ORDERS"),
        dup(TOY_AUDIT_GRAPH, "procedure", "procedure:RECALC"),
        dup(TOY_DATABASE_GRAPH, "procedure", "procedure:RECALC"),
      ],
    );

  it("is searched in the order of the graphs, and every graph that has it is listed", () => {
    const index = clashing();
    expect(index.get("table:ORDERS")?.graph).toBe(TOY_DATABASE_GRAPH);
    expect(index.all("table:ORDERS").map((n) => n.graph)).toEqual([TOY_DATABASE_GRAPH, TOY_AUDIT_GRAPH]);
    expect(index.all("table:ORDER_AUDIT").map((n) => n.graph)).toEqual([TOY_AUDIT_GRAPH]);
    expect(index.all("table:NOWHERE")).toEqual([]);
    expect(index.size).toBe(toyDatabaseNodes().length + toyAuditNodes().length + 4);
  });

  it("is an ambiguity gap with both candidates for a relation, a sequence and a routine", () => {
    const r = new Resolver(clashing(), "");
    const both = (key: string) => [`${TOY_DATABASE_GRAPH}::${key}`, `${TOY_AUDIT_GRAPH}::${key}`];
    expect(r.relation("ORDERS")).toMatchObject({
      kind: "unresolved",
      name: "ORDERS",
      expected: "relation",
      reason: "ambiguity",
      candidates: both("table:ORDERS"),
    });
    expect(r.sequence("SEQ_ORDERS")).toMatchObject({ reason: "ambiguity", candidates: both("sequence:SEQ_ORDERS") });
    expect(r.routine("RECALC")).toMatchObject({ reason: "ambiguity", candidates: both("procedure:RECALC") });
    // A relation that two graphs define is no relation to read columns of: the relation's own link carries the gap.
    expect(r.relationName("ORDERS")).toBeNull();
    expect(r.column("ORDERS", "AMOUNT")).toBeNull();
    // A name that one graph defines still resolves, to that graph.
    expect(r.relation("ORDER_AUDIT")).toMatchObject({ kind: "db", graph: TOY_AUDIT_GRAPH, key: "table:ORDER_AUDIT" });
    expect(r.relation("CUSTOMER")).toMatchObject({ kind: "db", graph: TOY_DATABASE_GRAPH, key: "table:CUSTOMER" });
  });

  it("is declared in the delta as an ambiguity gap naming both graphs", async () => {
    const { links, nodes } = await scan(clashing());
    const l = links("embedded_sql").find((x) => keyOf(x.target) === "unresolved:ORDERS");
    expect(l?.gap?.reason).toBe("ambiguity");
    expect(l?.gap?.detail).toContain(`${TOY_DATABASE_GRAPH}::table:ORDERS`);
    expect(l?.gap?.detail).toContain(`${TOY_AUDIT_GRAPH}::table:ORDERS`);
    const n = nodes("unresolved_object").find((x) => x.key === "unresolved:ORDERS");
    expect(n?.gap?.reason).toBe("ambiguity");
    expect(n?.attributes).toMatchObject({
      expected_kind: "relation",
      searched_graph: `${TOY_DATABASE_GRAPH}, ${TOY_AUDIT_GRAPH}`,
      candidates: [`${TOY_AUDIT_GRAPH}::table:ORDERS`, `${TOY_DATABASE_GRAPH}::table:ORDERS`],
    });
  });
});
