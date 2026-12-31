// Spring Data repositories (data_access 1.4.0): the readers, the scan of the shop (test/spring-shop) with and without
// DDL, the application of each element from a map, the kernel's validation of the delta, and a Java code base without
// Spring Data (fixtures/toy-webapp) that keeps exactly the delta of 1.3.0.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type DeltaItem,
  parseApplicationPaths,
  type SubmissionHeader,
  type UpsertLinkItem,
} from "@kanopai/server/contract";
import { afterAll, describe, expect, it } from "vitest";
import { checkDelta, toolPrincipal } from "../../web-ui/test/kernel.ts";
import { TOY_ROOT, toyTechnical } from "../../web-ui/test/toy-technical.ts";
import { DatabaseIndex, type DbNode } from "../src/hub.ts";
import { readJpa } from "../src/jpa.ts";
import { scanToDelta } from "../src/pipeline.ts";
import { meaningOf, readRepositoryCalls, readRepositoryFile } from "../src/spring-data.ts";
import { S, SHOP_ROOT, SHOP_TECHNICAL_GRAPH, shopTechnical, shopTechnicalFiles } from "./spring-shop.ts";
import { toyDatabase } from "./toy-database.ts";

const dir = mkdtempSync(join(tmpdir(), "da-spring-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const NOW = new Date("2026-12-17T10:00:00Z");
const DB = "database/shop";

async function scan(opts: { ddl?: boolean; applications?: string; root?: string; auditTable?: string } = {}) {
  const ddl: DbNode[] = [
    { graph: DB, key: "table:ORDERS", type: "table", gap: false, attributes: {} },
    { graph: DB, key: "column:ORDERS.ACCOUNT_ID", type: "column", gap: false, attributes: {} },
    { graph: DB, key: `table:${opts.auditTable ?? "AUDIT_ENTRY"}`, type: "table", gap: false, attributes: {} },
  ];
  const r = await scanToDelta({
    app: "shop",
    repo: "shop",
    codebase: opts.root ?? SHOP_ROOT,
    exclude: [],
    owner: "",
    technical: shopTechnical(),
    database: opts.ddl ? new DatabaseIndex(DB, ddl) : new DatabaseIndex([], []),
    deltaFile: join(dir, `${Math.random().toString(36).slice(2)}.ndjson`),
    onBehalfOf: null,
    profile: "java",
    ...(opts.applications ? { applications: parseApplicationPaths(opts.applications) } : {}),
    now: NOW,
  });
  const lines = readFileSync(r.deltaFile, "utf8").trim().split("\n");
  const header = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
  const items = lines.slice(1).map((l) => JSON.parse(l) as DeltaItem);
  return { r, header, items };
}

const linksOf = (items: DeltaItem[], type: string) =>
  items.filter((i): i is UpsertLinkItem => i.op === "upsert_link" && i.type === type);
const key = (r: unknown) => (r as { key: string }).key;
const family = (l: UpsertLinkItem) => (l.evidence as { family?: string }[])[0]?.family;
const list = (l: UpsertLinkItem, name: string) => String(l.attributes?.[name] ?? "");

describe("the Spring Data readers", () => {
  it("reads a method name as Spring does", () => {
    expect(meaningOf("findByAccountIdAndStatusOrderByDateDesc")).toEqual({
      operations: ["select"],
      properties: ["accountId", "status"],
      derived: true,
    });
    expect(meaningOf("deleteByTravelDateLessThan")).toMatchObject({
      operations: ["delete"],
      properties: ["travelDate"],
    });
    expect(meaningOf("save")).toMatchObject({ operations: ["insert", "update"], derived: false });
    expect(meaningOf("countByStatusIn")?.properties).toEqual(["status"]);
    expect(meaningOf("recalculate")).toBeNull();
  });

  it("reads the interfaces, their type parameters, their methods and their @Query", () => {
    const base = readRepositoryFile(
      readFileSync(join(SHOP_ROOT, "src/main/java/shop/repository/BaseRepository.java"), "utf8"),
    );
    expect(base.interfaces[0]).toMatchObject({
      name: "BaseRepository",
      typeParams: ["T", "ID"],
      extends: [{ name: "JpaRepository", args: ["T", "ID"] }],
    });
    const orders = readRepositoryFile(
      readFileSync(join(SHOP_ROOT, "src/main/java/shop/repository/OrderRepository.java"), "utf8"),
    );
    const methods = orders.interfaces[0]?.methods ?? [];
    expect(methods.map((m) => [m.name, m.line, m.query?.native ?? null])).toEqual([
      ["findByAccountId", 10, null],
      ["withStatus", 13, false],
      ["open", 16, true],
    ]);
    expect(methods[1]?.query?.text).toBe("select o from Order o where o.status = ?1");
  });

  it("reads the calls on a variable of a repository type, declared or named after it", () => {
    const text = [
      "class A extends B {",
      "  private OrderRepository repo;",
      "  void f(OrderRepository other) {",
      "    repo.save(x); this.repo.findById(1); other.count();",
      "    auditRepository.delete(y); x.repo.save(z);",
      "  }",
      "}",
    ].join("\n");
    const calls = readRepositoryCalls(text, new Set(["OrderRepository", "AuditRepository"]));
    expect(calls.map((c) => `${c.type}.${c.method}${c.guessed ? " (guessed)" : ""}`)).toEqual([
      "OrderRepository.save",
      "OrderRepository.findById",
      "OrderRepository.count",
      "AuditRepository.delete (guessed)",
    ]);
  });
});

describe("the table of an entity", () => {
  it("is not the name of an index declared in @Table", () => {
    const text = [
      "@Entity",
      '@Table(indexes = {@Index(name = "account_idx", columnList = "account_id", unique = true)})',
      "public class Contacts { @Id private String id; }",
    ].join("\n");
    expect(readJpa(text)[0]?.table).toBeNull();
  });
});

describe("the default table name of an entity without @Table", () => {
  const managed = async (opts: Parameters<typeof scan>[0]) => {
    const { r, items } = await scan(opts);
    const audit = linksOf(items, "row_mapping").find((l) => key(l.source).endsWith("::AuditEntry"));
    return { naming: r.stats.jpa_naming.naming, table: key(audit?.target) };
  };

  it("is snake_case under Spring Boot, the class name when the configuration sets the standard strategy", async () => {
    expect(await managed({})).toEqual({ naming: "snake_case", table: "unresolved:AUDIT_ENTRY" });
    const root = join(dir, "standard");
    cpSync(SHOP_ROOT, root, { recursive: true });
    mkdirSync(join(root, "src/main/resources"), { recursive: true });
    writeFileSync(
      join(root, "src/main/resources/application.properties"),
      "spring.jpa.hibernate.naming.physical-strategy=org.hibernate.boot.model.naming.PhysicalNamingStrategyStandardImpl\n",
      { flag: "w" },
    );
    expect(await managed({ root })).toEqual({ naming: "class_name", table: "unresolved:AUDITENTRY" });
  });

  it("takes the other form when only it is a table of the schema", async () => {
    expect(await managed({ ddl: true, auditTable: "AUDITENTRY" })).toEqual({
      naming: "snake_case",
      table: "table:AUDITENTRY",
    });
  });
});

describe("the scan of a Spring Boot service", () => {
  it("links each repository to its entity, through a base interface of the code, and leaves MongoDB out", async () => {
    const { r, header, items } = await scan();
    expect(header).toMatchObject({ ontology: "data_access@1.4.0", tool: { version: "0.5.0" } });
    expect(r.stats.spring_data).toEqual({
      repositories: 2,
      base_interfaces: 1,
      mongo_repositories: 1,
      declared_methods: 3,
      derived_queries: 1,
      queries: 2,
      native_queries: 1,
      inherited_calls: 4,
      guessed_calls: 1,
      declared_calls: 1,
    });
    expect(linksOf(items, "manages_entity").map((l) => [key(l.source), key(l.target), l.attributes?.base])).toEqual([
      [
        S("repository/AuditRepository", "AuditRepository", "interface"),
        S("entity/AuditEntry", "AuditEntry"),
        "JpaRepository",
      ],
      [S("repository/OrderRepository", "OrderRepository", "interface"), S("entity/Order", "Order"), "CrudRepository"],
    ]);
  });

  it("links the callers of inherited methods to the repository, as a hypothesis when the receiver is guessed", async () => {
    const { items } = await scan();
    const calls = linksOf(items, "calls_repository").map(
      (l) =>
        `${key(l.source).slice(key(l.source).lastIndexOf("::") + 2)} -> ${key(l.target).slice(key(l.target).lastIndexOf("::") + 2)} ${list(l, "methods")} ${list(l, "operations")} ${family(l)}`,
    );
    expect(calls).toEqual([
      "cancel -> AuditRepository save insert,update inference",
      "cancel -> OrderRepository deleteById delete code",
      "create -> OrderRepository save insert,update code",
      "find -> OrderRepository findById select code",
    ]);
  });

  it("links the declared methods to the entity's table: derived query, JPQL and native @Query", async () => {
    const { items } = await scan();
    const sql = linksOf(items, "embedded_sql").map((l) => [
      key(l.source).slice(key(l.source).lastIndexOf("::") + 2),
      key(l.target),
      l.attributes?.host,
      l.attributes?.operations,
    ]);
    expect(sql).toEqual([
      ["findByAccountId", "unresolved:ORDERS", "spring_data", ["select"]],
      ["open", "unresolved:ORDERS", "jpa_native", ["select"]],
      ["withStatus", "unresolved:ORDERS", "jpql", ["select"]],
    ]);
  });

  it("with the DDL: the table resolves, and a derived query's column is a hypothesis", async () => {
    const { items } = await scan({ ddl: true });
    const derived = linksOf(items, "embedded_sql").filter((l) => key(l.source).endsWith("::findByAccountId"));
    expect(derived.map((l) => [key(l.target), family(l)])).toEqual([
      ["column:ORDERS.ACCOUNT_ID", "inference"],
      ["table:ORDERS", "code"],
    ]);
  });

  it("writes the application of each element from the map, and nothing without one", async () => {
    const map = JSON.stringify({
      applications: { orders: ["src/main/java/shop/web", "src/main/java/shop/service"] },
      libraries: {
        "shop-data": { paths: ["src/main/java/shop/repository", "src/main/java/shop/entity"], used_by: ["orders"] },
      },
    });
    const { items } = await scan({ applications: map });
    const calls = linksOf(items, "calls_repository");
    expect(calls.every((l) => l.attributes?.application === "orders")).toBe(true);
    expect(linksOf(items, "manages_entity").every((l) => l.attributes?.library === "shop-data")).toBe(true);
    const plain = await scan();
    expect(plain.items.some((i) => "application" in ((i as UpsertLinkItem).attributes ?? {}))).toBe(false);
  });

  it("passes the kernel's validation of data_access@1.4.0, endpoints included", async () => {
    const { header, items } = await scan({
      applications: JSON.stringify({ applications: { orders: ["src"] } }),
    });
    const types = new Map(
      Object.values(shopTechnicalFiles()).flatMap((f) => f.symbols.map((s) => [s.key, s.type] as const)),
    );
    const { errors, endpointErrors, missing } = checkDelta(
      header,
      items,
      toolPrincipal("scan", "data_access/shop", ["application:shop", "repository:shop"], ["code", "tool", "inference"]),
      (ref) =>
        ref.graph === SHOP_TECHNICAL_GRAPH && types.has(ref.key)
          ? { ontology: "technical", type: types.get(ref.key) as string }
          : null,
    );
    expect(errors).toEqual([]);
    expect(endpointErrors).toEqual([]);
    expect(missing).toEqual([]);
  });
});

describe("a Java code base without Spring Data", () => {
  it("keeps the delta of 1.3.0: same ontology, same tool version, no new type, host or attribute", async () => {
    const r = await scanToDelta({
      app: "toyapp",
      repo: "toyapp",
      codebase: TOY_ROOT,
      exclude: ["node_modules", "target", "build", "dist"],
      owner: "",
      technical: toyTechnical(),
      database: toyDatabase(),
      deltaFile: join(dir, "toy.ndjson"),
      onBehalfOf: "operator",
      profile: "java",
      procedureNameMethods: ["procedureName"],
      now: new Date("2026-10-19T12:00:00Z"),
    });
    expect(r.header).toMatchObject({ ontology: "data_access@1.3.0", tool: { version: "0.4.0" } });
    expect(r.stats.spring_data.repositories).toBe(0);
    const text = readFileSync(r.deltaFile, "utf8");
    for (const word of [
      "manages_entity",
      "calls_repository",
      '"spring_data"',
      '"jpql"',
      '"application"',
      "Spring Data",
    ])
      expect(text).not.toContain(word);
    expect(r.counts.items).toBe(55);
  });
});
