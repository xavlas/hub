// The Java profile on the toy application: Hibernate mappings, stored-procedure calls, the host of each SQL string,
// the gaps, and the delta checked by the kernel against data_access@1.3.0.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkDelta, toolPrincipal, toyTechnicalType } from "../../web-ui/test/kernel.ts";
import { TOY_ROOT, TOY_TECHNICAL_GRAPH, toyTechnical } from "../../web-ui/test/toy-technical.ts";
import { configFromEnv } from "../src/config.ts";
import { scanToDelta } from "../src/pipeline.ts";
import { TOY_DATABASE_GRAPH, toyDatabase, toyDatabaseNodes } from "./toy-database.ts";

let dir: string;
let header: SubmissionHeader;
let items: DeltaItem[];
let stats: Awaited<ReturnType<typeof scanToDelta>>["stats"];

const J = "src/main/java/com/toyapp";
const H = "src/main/resources/hibernate";
const links = (type: string) => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link" && i.type === type);
const nodes = (type: string) => items.filter((i): i is UpsertNodeItem => i.op === "upsert_node" && i.type === type);
const keyOf = (r: unknown) => (r as { key: string }).key;
const link = (type: string, source: string, target: string) =>
  links(type).find((l) => keyOf(l.source) === source && keyOf(l.target) === target);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "da-java-"));
  const c = configFromEnv({
    APP: "toyapp",
    CODEBASE: TOY_ROOT,
    PROFILE: "java",
    ON_BEHALF_OF: "operator",
    PROCEDURE_NAME_METHODS: "procedureName",
  });
  expect(c).toMatchObject({ profile: "java", owner: "", exclude: ["node_modules", "target", "build", "dist"] });
  const r = await scanToDelta({
    ...c,
    technical: toyTechnical(),
    database: toyDatabase(),
    deltaFile: join(dir, "delta.ndjson"),
    now: new Date("2026-10-19T12:00:00Z"),
  });
  stats = r.stats;
  const lines = readFileSync(r.deltaFile, "utf8").trim().split("\n");
  header = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
  items = lines.slice(1).map((l) => JSON.parse(l) as DeltaItem);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the Java profile", () => {
  it("declares data_access@1.3.0 and a Java perimeter, replacing data_access/toyapp", () => {
    expect(header).toMatchObject({
      graph: "data_access/toyapp",
      ontology: "data_access@1.3.0",
      scope: ["application:toyapp", "repository:toyapp"],
      replace_scope: "graph",
      keep_contributions: true,
      tool: { name: "kanopai-scan", version: "0.4.0" },
      on_behalf_of: { person: "operator" },
    });
    expect(header.perimeter?.excludes?.[0]).toMatch(/HQL and JPQL/);
    expect(stats.files).toMatchObject({
      hbm: 3,
      code_with_sql: 2,
      proc: 0,
      const_headers: 0,
      procedure_classes: 7,
      jpa: 1,
    });
    expect(stats.literals.procedure_calls).toBe(1);
  });

  it("reads each Hibernate mapping as a descriptor that declares the classes it maps", () => {
    expect(nodes("descriptor").map((n) => [n.key, n.attributes])).toEqual([
      [
        `file:${H}/Customer.hbm.xml`,
        expect.objectContaining({
          format: "hibernate_mapping",
          objet: "Customer",
          table: "CUSTOMER",
          classes: ["com.toyapp.model.Customer"],
          mappings: 5,
          encoding: "utf-8",
        }),
      ],
      [
        `file:${H}/Order.hbm.xml`,
        expect.objectContaining({ objet: "Order", table: "ORDERS", classes: ["com.toyapp.model.Order"], mappings: 6 }),
      ],
      [
        `file:${H}/OrderAudit.hbm.xml`,
        expect.objectContaining({ objet: "OrderAudit", table: "ORDER_AUDIT", mappings: 4 }),
      ],
    ]);
    expect(
      link("descriptor_declares", `file:${H}/Order.hbm.xml`, `class:${J}/model/Order.java#com.toyapp.model::Order`)
        ?.attributes,
    ).toEqual({ operations: ["amount", "customerId", "id", "note", "status"] });
  });

  it("maps classes to tables and fields to columns with the scanner's tool evidence, a default column as a guess", () => {
    // ORDER_AUDIT is in the second schema: with the first alone, the audit mapping is two gaps (class, sequence).
    expect(links("row_mapping")).toHaveLength(15);
    const order = `${J}/model/Order.java#com.toyapp.model::Order`;
    expect(link("row_mapping", `class:${order}`, "table:ORDERS")).toMatchObject({
      attributes: { mechanism: "hibernate_mapping", mapped_name: "ORDERS" },
      evidence: [{ ref: "scan" }],
    });
    expect(link("row_mapping", `field:${order}::amount`, "column:ORDERS.AMOUNT")?.target).toEqual({
      key: "column:ORDERS.AMOUNT",
      graph: TOY_DATABASE_GRAPH,
    });
    expect(link("row_mapping", `field:${order}::id`, "sequence:SEQ_ORDERS")).toBeDefined();
    expect(link("row_mapping", `field:${order}::status`, "column:ORDERS.STATUS")).toMatchObject({
      attributes: { defaulted: true },
      evidence: [{ ref: "scan_guess" }],
    });
    // A column the mapping names and the DDL does not define: a gap with the name kept.
    expect(link("row_mapping", `field:${order}::note`, "unresolved:ORDERS.DELIVERY_NOTE")?.gap?.reason).toBe(
      "unresolved_target",
    );
  });

  it("reads stored-procedure calls, and says the host of each SQL string by the call it is passed to", () => {
    const dao = `${J}/dao/OrderDao.java#com.toyapp.dao::OrderDao`;
    expect(link("embedded_sql", `method:${dao}::recalculate`, "procedure:PKG_ORDER.RECALC")?.attributes).toMatchObject({
      operations: ["call"],
      host: "jdbc",
    });
    expect(link("embedded_sql", `method:${dao}::findOpen`, "table:ORDERS")?.attributes?.host).toBe("hibernate");
    expect(link("embedded_sql", `method:${dao}::countLines`, "table:ORDER_LINE")?.attributes?.host).toBe("jdbc");
    expect(link("embedded_sql", `method:${dao}::audit`, "unresolved:ORDER_AUDIT")?.gap?.reason).toBe(
      "unresolved_target",
    );
    expect(
      link("embedded_sql", `method:${J}/dao/CustomerDao.java#com.toyapp.dao::CustomerDao::search`, "table:CUSTOMER")
        ?.attributes?.host,
    ).toBe("hibernate");
    // HQL names an entity: the mapping of Customer gives the table (test/entity-access.test.ts reads the rest).
    const all = link(
      "embedded_sql",
      `method:${J}/dao/CustomerDao.java#com.toyapp.dao::CustomerDao::all`,
      "table:CUSTOMER",
    );
    expect(all?.attributes).toMatchObject({ operations: ["select"], host: "hibernate" });
    expect(stats.ignored.hql_or_jpql_query).toBeUndefined();
    expect(links("embedded_sql")).toHaveLength(28);
  });

  it("passes the kernel's validation of data_access@1.3.0", () => {
    expect(items).toHaveLength(55);
    const db = new Map(toyDatabaseNodes().map((n) => [n.key, n.type]));
    const { errors, endpointErrors, missing } = checkDelta(
      header,
      items,
      toolPrincipal(
        "scan",
        "data_access/toyapp",
        ["application:toyapp", "repository:toyapp"],
        ["code", "tool", "inference"],
      ),
      (ref) => {
        if (ref.graph === TOY_TECHNICAL_GRAPH && toyTechnicalType(ref.key))
          return { ontology: "technical", type: toyTechnicalType(ref.key) as string };
        if (ref.graph === TOY_DATABASE_GRAPH && db.has(ref.key))
          return { ontology: "database", type: db.get(ref.key) as string };
        return null;
      },
    );
    expect(errors).toEqual([]);
    expect(endpointErrors).toEqual([]);
    expect(missing).toEqual([]);
  });
});
