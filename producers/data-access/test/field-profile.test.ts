// The Java profile configured for the field (docs/FIELD-ADAPT-BRIEF.md, decision 4): procedure classes
// (PROCEDURE_BASE_CLASSES), the database graph of each Hibernate mapping (HIBERNATE_CONFIGS), the graph of the JPA
// entities (JPA_GRAPH). Run on the toy application with both of its schemas loaded.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem } from "@kanopai/server/contract";
import { afterAll, describe, expect, it } from "vitest";
import { checkDelta, toolPrincipal, toyTechnicalType } from "../../web-ui/test/kernel.ts";
import { TOY_ROOT, TOY_TECHNICAL_GRAPH, toyTechnical } from "../../web-ui/test/toy-technical.ts";
import { ConfigError, configFromEnv } from "../src/config.ts";
import { MemoryTechnicalIndex } from "../src/hub.ts";
import { scanToDelta } from "../src/pipeline.ts";
import { readProcedureClasses } from "../src/procedure.ts";
import { TOY_AUDIT_GRAPH, TOY_DATABASE_GRAPH, toyAuditNodes, toyDatabaseNodes, toyDatabases } from "./toy-database.ts";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "da-field-"));
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

const H = "src/main/resources/hibernate";
const J = "src/main/java/com/toyapp";
const BASE = "com.toyapp.dao.ProcedureBase";
const SPRING = "org.springframework.jdbc.object.StoredProcedure";
const CFG_MAIN = `${H}/hibernate.cfg.xml`;
const CFG_AUDIT = `${H}/hibernate-audit.cfg.xml`;

const keyOf = (r: unknown) => (r as { key: string }).key;
const graphOf = (r: unknown) => (r as { graph?: string }).graph;

async function runToy(env: Record<string, string>) {
  const c = configFromEnv({ APP: "toyapp", CODEBASE: TOY_ROOT, PROFILE: "java", ...env });
  const dir = tmp();
  const r = await scanToDelta({
    ...c,
    technical: toyTechnical(),
    database: toyDatabases(),
    deltaFile: join(dir, "delta.ndjson"),
    now: new Date("2026-10-20T12:00:00Z"),
  });
  const lines = readFileSync(r.deltaFile, "utf8").trim().split("\n");
  const header = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
  const items = lines.slice(1).map((l) => JSON.parse(l) as DeltaItem);
  const links = (type: string) => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link" && i.type === type);
  const link = (type: string, source: string, target: string) =>
    links(type).find((l) => keyOf(l.source) === source && keyOf(l.target) === target);
  return { header, items, links, link, stats: r.stats };
}

describe("the configuration of the field profile", () => {
  it("defaults to Spring's StoredProcedure, no cfg file and every graph for JPA", () => {
    expect(configFromEnv({ PROFILE: "java" })).toMatchObject({
      procedureBaseClasses: [SPRING],
      procedureNameMethods: ["getProcedureName"],
      hibernateConfigs: [],
      jpaGraph: null,
      jpaUnits: [],
    });
  });

  it("reads PROCEDURE_NAME_METHODS and JPA_UNITS", () => {
    expect(
      configFromEnv({
        APP: "toyapp",
        PROFILE: "java",
        PROCEDURE_NAME_METHODS: "procedureName, getProcedureName,procedureName",
        JPA_UNITS: "audit=database/toyapp-audit, orders.v2=database/toyapp",
      }),
    ).toMatchObject({
      procedureNameMethods: ["procedureName", "getProcedureName"],
      jpaUnits: [
        { unit: "audit", graph: "database/toyapp-audit" },
        { unit: "orders.v2", graph: "database/toyapp" },
      ],
    });
  });

  it("reads PROCEDURE_BASE_CLASSES, HIBERNATE_CONFIGS and JPA_GRAPH", () => {
    expect(
      configFromEnv({
        APP: "toyapp",
        PROFILE: "java",
        PROCEDURE_BASE_CLASSES: `${SPRING}, ${BASE},${BASE}`,
        HIBERNATE_CONFIGS: `/${CFG_MAIN}=database/toyapp, ${CFG_AUDIT}=database/toyapp-audit`,
        JPA_GRAPH: "database/toyapp-audit",
      }),
    ).toMatchObject({
      procedureBaseClasses: [SPRING, BASE],
      hibernateConfigs: [
        { path: CFG_MAIN, graph: "database/toyapp" },
        { path: CFG_AUDIT, graph: "database/toyapp-audit" },
      ],
      jpaGraph: "database/toyapp-audit",
    });
  });

  it("refuses a malformed value", () => {
    for (const env of [
      { HIBERNATE_CONFIGS: "conf/a.cfg.xml" },
      { HIBERNATE_CONFIGS: "conf/a.cfg.xml=toyapp" },
      { HIBERNATE_CONFIGS: "=database/toyapp" },
      { JPA_GRAPH: "toyapp" },
      { PROCEDURE_BASE_CLASSES: "not a class" },
      { PROCEDURE_NAME_METHODS: "get name" },
      { JPA_UNITS: "audit" },
      { JPA_UNITS: "audit=toyapp" },
      { JPA_UNITS: "=database/toyapp" },
    ]) {
      expect(() => configFromEnv({ PROFILE: "java", ...env })).toThrow(ConfigError);
    }
  });
});

describe("the reader of procedure classes", () => {
  const read = (body: string, bases: string[] = [SPRING]) => readProcedureClasses(body, bases);

  it("takes the name from super(), setSql() or a constant of the file, setSql winning", () => {
    const out = read(`
      public class A extends StoredProcedure { A(DataSource ds) { super(ds, "PKG.A"); } }
      public class B extends org.springframework.jdbc.object.StoredProcedure {
        B(DataSource ds) { super(ds); setSql("PKG.B"); }
      }
      public class C extends StoredProcedure {
        private static final String NAME = "PKG.C";
        C(DataSource ds) { super(ds, NAME); }
      }
      public class D<T> extends StoredProcedure { D(DataSource ds) { super(ds, "X"); setSql(Consts.OTHER); } }
      class Consts { static final String OTHER = "PKG.D"; }
    `);
    expect(out.map((c) => [c.name, c.procedure])).toEqual([
      ["A", "PKG.A"],
      ["B", "PKG.B"],
      ["C", "PKG.C"],
      ["D", "PKG.D"],
    ]);
  });

  it("takes a constant of the class itself, and gives no name for one the file defines twice outside the class", () => {
    const own = read(`
      class A extends StoredProcedure { static final String N = "PKG.A"; A() { super(ds, N); } }
      class B extends StoredProcedure { static final String N = "PKG.B"; B() { super(ds, N); } }
    `);
    expect(own.map((c) => c.procedure)).toEqual(["PKG.A", "PKG.B"]);
    const outside = read(`
      class A { static final String N = "PKG.A"; }
      class B { static final String N = "PKG.B"; }
      class C extends StoredProcedure { C() { super(ds, N); } }
    `);
    expect(outside.map((c) => c.procedure)).toEqual([null]);
  });

  it("gives no name for a parameter, a constant of another file or a method call, and skips other classes", () => {
    const out = read(`
      // class Commented extends StoredProcedure { Commented() { super("PKG.X"); } }
      public class P extends StoredProcedure { P(DataSource ds, String name) { super(ds, name); } }
      public class Q extends StoredProcedure { Q(DataSource ds) { super(ds, Names.of("PKG.Q")); } }
      public class R extends Thread { R() { super("PKG.R"); } }
    `);
    expect(out.map((c) => [c.name, c.procedure])).toEqual([
      ["P", null],
      ["Q", null],
    ]);
  });

  it("follows the bases it is given, by simple name, and reads the line of the name", () => {
    const text = 'package p;\n\npublic class A extends ProcedureBase {\n  A() {\n    super(ds, "PKG.A");\n  }\n}\n';
    expect(read(text)).toEqual([]);
    expect(read(text, [BASE])).toEqual([{ name: "A", line: 3, procedure: "PKG.A", procedureLine: 5 }]);
  });
});

describe("procedure classes on the toy application", () => {
  const dao = `class:${J}/dao`;
  const call = (r: Awaited<ReturnType<typeof runToy>>, cls: string, target: string) =>
    r.link("embedded_sql", `${dao}/${cls}.java#com.toyapp.dao::${cls}`, target);

  it("follows the extends chain up to Spring's StoredProcedure, and names the procedure by super() or setSql()", async () => {
    const r = await runToy({});
    // Seven classes reach the base: ProcedureBase (directly), RecalcProcedure (2 steps), OrderProcedureBase (2),
    // and Archive, Reopen and Step (3). Only Close and Recalc name a procedure the way the default reads.
    expect(r.stats.files.procedure_classes).toBe(7);
    expect(r.stats.ignored.procedure_class_without_literal_name).toBe(5);
    expect(call(r, "CloseOrderProcedure", "unresolved:PKG_ORDER.CLOSE_ORDER")).toMatchObject({
      attributes: { operations: ["call"], host: "jdbc", dynamic: false, first_line: 16 },
      gap: { reason: "unresolved_target" },
      evidence: [{ family: "code", citation: `${J}/dao/CloseOrderProcedure.java:16` }],
    });
    // RecalcProcedure extends the application's ProcedureBase, which is not declared: the chain finds it anyway.
    const recalc = call(r, "RecalcProcedure", "procedure:PKG_ORDER.RECALC");
    expect(recalc).toMatchObject({
      attributes: { operations: ["call"], host: "jdbc" },
      target: { key: "procedure:PKG_ORDER.RECALC", graph: TOY_DATABASE_GRAPH },
    });
    expect(recalc?.gap).toBeUndefined();
    expect(call(r, "ReopenOrderProcedure", "procedure:PKG_ORDER.RECALC")).toBeUndefined();
    // Declaring the helper as a base changes nothing: it is reached already.
    const both = await runToy({ PROCEDURE_BASE_CLASSES: `${SPRING},${BASE}` });
    expect(both.stats.files.procedure_classes).toBe(7);
    expect(both.links("embedded_sql")).toHaveLength(r.links("embedded_sql").length);
  });

  it("names the procedure by the override of PROCEDURE_NAME_METHODS: a constant, a literal, a prefix", async () => {
    const r = await runToy({ PROCEDURE_NAME_METHODS: "procedureName" });
    expect(r.stats.files.procedure_classes).toBe(7);
    // ProcedureBase and OrderProcedureBase name nothing (a parameter, an abstract method).
    expect(r.stats.ignored.procedure_class_without_literal_name).toBe(2);
    // A constant of the class returned by the override, through two intermediate classes of the application.
    expect(call(r, "ArchiveOrderProcedure", "unresolved:PKG_ORDER.ARCHIVE_ORDER")).toMatchObject({
      attributes: { operations: ["call"], host: "jdbc", dynamic: false },
      gap: { reason: "unresolved_target" },
      evidence: [{ family: "code", citation: `${J}/dao/ArchiveOrderProcedure.java:16` }],
    });
    // A literal.
    const reopen = call(r, "ReopenOrderProcedure", "procedure:PKG_ORDER.RECALC");
    expect(reopen).toMatchObject({
      attributes: { operations: ["call"], host: "jdbc", dynamic: false },
      evidence: [{ family: "code", citation: `${J}/dao/ReopenOrderProcedure.java:14` }],
    });
    // A concatenation: only the prefix "PKG_ORDER." is known, and one routine of the schema starts with it.
    const step = call(r, "StepOrderProcedure", "procedure:PKG_ORDER.RECALC");
    expect(step).toMatchObject({
      attributes: { operations: ["call"], host: "jdbc", dynamic: true },
      evidence: [{ family: "inference", note: expect.stringContaining("prefix PKG_ORDER.") }],
    });
    // The links of the earlier classes are still there.
    expect(call(r, "RecalcProcedure", "procedure:PKG_ORDER.RECALC")).toBeDefined();
    expect(call(r, "CloseOrderProcedure", "unresolved:PKG_ORDER.CLOSE_ORDER")).toBeDefined();
  });

  it("counts a procedure class the technical graph does not hold", async () => {
    const dir = tmp();
    mkdirSync(join(dir, "src"));
    writeFileSync(
      join(dir, "src", "Orphan.java"),
      'class Orphan extends StoredProcedure { Orphan(DataSource ds) { super(ds, "PKG_ORDER.RECALC"); } }\n',
    );
    const r = await scanToDelta({
      ...configFromEnv({ APP: "toyapp", PROFILE: "java", CODEBASE: dir }),
      technical: new MemoryTechnicalIndex(TOY_TECHNICAL_GRAPH, {}),
      database: toyDatabases(),
      deltaFile: join(dir, "delta.ndjson"),
    });
    expect(r.stats.ignored.procedure_class_without_technical_node).toBe(1);
    expect(r.counts.links).toEqual({});
  });
});

describe("the database graph of each Hibernate mapping", () => {
  const CONFIGS = { HIBERNATE_CONFIGS: `${CFG_MAIN}=${TOY_DATABASE_GRAPH},${CFG_AUDIT}=${TOY_AUDIT_GRAPH}` };
  const order = `class:${J}/model/Order.java#com.toyapp.model::Order`;
  const audit = `class:${J}/model/OrderAudit.java#com.toyapp.model::OrderAudit`;

  it("resolves each mapping in the graph of the cfg file that lists it", async () => {
    const r = await runToy(CONFIGS);
    expect(r.stats.warnings).toEqual([]);
    const table = r.link("row_mapping", audit, "table:ORDER_AUDIT");
    expect(table?.target).toEqual({ key: "table:ORDER_AUDIT", graph: TOY_AUDIT_GRAPH });
    expect(table?.gap).toBeUndefined();
    const id = r.link(
      "row_mapping",
      `field:${J}/model/OrderAudit.java#com.toyapp.model::OrderAudit::id`,
      "sequence:SEQ_AUDIT",
    );
    expect(graphOf(id?.target)).toBe(TOY_AUDIT_GRAPH);
    expect(graphOf(r.link("row_mapping", order, "table:ORDERS")?.target)).toBe(TOY_DATABASE_GRAPH);
    expect(
      graphOf(
        r.link("row_mapping", `class:${J}/model/Customer.java#com.toyapp.model::Customer`, "table:CUSTOMER")?.target,
      ),
    ).toBe(TOY_DATABASE_GRAPH);
  });

  it("does not search the other graph: a mapping given to the wrong graph is a gap", async () => {
    const r = await runToy({
      HIBERNATE_CONFIGS: `${CFG_MAIN}=${TOY_DATABASE_GRAPH},${CFG_AUDIT}=${TOY_DATABASE_GRAPH}`,
    });
    expect(r.link("row_mapping", audit, "unresolved:ORDER_AUDIT")?.gap?.reason).toBe("unresolved_target");
    expect(r.link("row_mapping", audit, "table:ORDER_AUDIT")).toBeUndefined();
  });

  it("sends a mapping that no cfg lists to the first database graph, with a warning", async () => {
    const r = await runToy({ HIBERNATE_CONFIGS: `${CFG_AUDIT}=${TOY_AUDIT_GRAPH}` });
    expect(r.stats.warnings).toHaveLength(2);
    expect(r.stats.warnings[0]).toMatch(
      new RegExp(`Customer\\.hbm\\.xml is listed by no Hibernate cfg.*resolved in ${TOY_DATABASE_GRAPH}`),
    );
    expect(graphOf(r.link("row_mapping", order, "table:ORDERS")?.target)).toBe(TOY_DATABASE_GRAPH);
    expect(graphOf(r.link("row_mapping", audit, "table:ORDER_AUDIT")?.target)).toBe(TOY_AUDIT_GRAPH);
  });

  it("warns when a cfg lists a resource the codebase does not hold, and when two graphs claim one mapping", async () => {
    const dir = tmp();
    writeFileSync(
      join(dir, "a.cfg.xml"),
      '<hibernate-configuration><session-factory><mapping resource="x/Gone.hbm.xml"/><mapping resource="x/A.hbm.xml"/></session-factory></hibernate-configuration>',
    );
    writeFileSync(
      join(dir, "b.cfg.xml"),
      '<hibernate-configuration><session-factory><mapping resource="/x/A.hbm.xml"/></session-factory></hibernate-configuration>',
    );
    mkdirSync(join(dir, "x"));
    writeFileSync(join(dir, "x", "A.hbm.xml"), "<hibernate-mapping/>");
    const r = await scanToDelta({
      ...configFromEnv({
        APP: "toyapp",
        PROFILE: "java",
        CODEBASE: dir,
        HIBERNATE_CONFIGS: `a.cfg.xml=${TOY_DATABASE_GRAPH},b.cfg.xml=${TOY_AUDIT_GRAPH}`,
      }),
      technical: new MemoryTechnicalIndex(TOY_TECHNICAL_GRAPH, {}),
      database: toyDatabases(),
      deltaFile: join(dir, "delta.ndjson"),
    });
    expect(r.stats.warnings).toEqual([
      "a.cfg.xml lists 2 mapping resources, 1 found in the codebase",
      `x/A.hbm.xml is listed by cfg files of two graphs (${TOY_DATABASE_GRAPH}, ${TOY_AUDIT_GRAPH}): it stays in ${TOY_DATABASE_GRAPH}`,
    ]);
  });

  it("refuses a graph that is not among the database graphs searched, and a cfg file that does not exist", async () => {
    await expect(runToy({ HIBERNATE_CONFIGS: `${CFG_MAIN}=database/other` })).rejects.toThrow(
      /database\/other is not among the graphs searched/,
    );
    await expect(runToy({ HIBERNATE_CONFIGS: `${H}/missing.cfg.xml=${TOY_DATABASE_GRAPH}` })).rejects.toMatchObject({
      code: "ENOENT",
    });
  });

  it("passes the kernel's validation of data_access@1.3.0 with both schemas", async () => {
    const r = await runToy({ ...CONFIGS, PROCEDURE_BASE_CLASSES: `${SPRING},${BASE}` });
    const db = new Map([...toyDatabaseNodes(), ...toyAuditNodes()].map((n) => [`${n.graph}|${n.key}`, n.type]));
    const { errors, endpointErrors, missing } = checkDelta(
      r.header,
      r.items,
      toolPrincipal(
        "scan",
        "data_access/toyapp",
        ["application:toyapp", "repository:toyapp"],
        ["code", "tool", "inference"],
      ),
      (ref) => {
        if (ref.graph === TOY_TECHNICAL_GRAPH && toyTechnicalType(ref.key))
          return { ontology: "technical", type: toyTechnicalType(ref.key) as string };
        const type = db.get(`${ref.graph}|${ref.key}`);
        return type ? { ontology: "database", type } : null;
      },
    );
    expect(errors).toEqual([]);
    expect(endpointErrors).toEqual([]);
    expect(missing).toEqual([]);
  });
});

describe("the database graph of the JPA entities", () => {
  const entity = `package p;
import javax.persistence.*;
@Entity
@Table(name = "ORDER_AUDIT")
public class E {
  @Id
  @Column(name = "AUDIT_ID")
  private long id;
}
`;

  async function run(env: Record<string, string>) {
    const dir = tmp();
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src", "E.java"), entity);
    const technical = new MemoryTechnicalIndex(TOY_TECHNICAL_GRAPH, {
      "src/E.java": {
        symbols: [
          { key: "class:src/E.java#p::E", type: "class", name: "E", qualifiedName: "p::E", startLine: 5, endLine: 9 },
          {
            key: "field:src/E.java#p::E::id",
            type: "field",
            name: "id",
            qualifiedName: "p::E::id",
            startLine: 8,
            endLine: 8,
          },
        ],
        truncated: false,
      },
    });
    const r = await scanToDelta({
      ...configFromEnv({ APP: "toyapp", PROFILE: "java", CODEBASE: dir, ...env }),
      technical,
      database: toyDatabases(),
      deltaFile: join(dir, "delta.ndjson"),
    });
    const items = readFileSync(r.deltaFile, "utf8")
      .trim()
      .split("\n")
      .slice(1)
      .map((l) => JSON.parse(l) as DeltaItem);
    return items.filter((i): i is UpsertLinkItem => i.op === "upsert_link" && i.type === "row_mapping");
  }

  it("searches every graph without JPA_GRAPH", async () => {
    const links = await run({});
    expect(links.map((l) => [keyOf(l.target), graphOf(l.target)])).toEqual([
      ["table:ORDER_AUDIT", TOY_AUDIT_GRAPH],
      ["column:ORDER_AUDIT.AUDIT_ID", TOY_AUDIT_GRAPH],
    ]);
  });

  it("searches the one graph JPA_GRAPH names", async () => {
    const audit = await run({ JPA_GRAPH: TOY_AUDIT_GRAPH });
    expect(audit.map((l) => graphOf(l.target))).toEqual([TOY_AUDIT_GRAPH, TOY_AUDIT_GRAPH]);
    const first = await run({ JPA_GRAPH: TOY_DATABASE_GRAPH });
    expect(first).toHaveLength(1);
    expect(first[0]?.gap?.reason).toBe("unresolved_target");
    await expect(run({ JPA_GRAPH: "database/other" })).rejects.toThrow(/not among the graphs searched/);
  });
});
