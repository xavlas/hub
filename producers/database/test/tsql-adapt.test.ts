// The field adaptation of the T-SQL dialect, second round (docs/FIELD-ADAPT-2-BRIEF.md decision 1): ordered patterns,
// batches without "go", run-time SQL, names of another database or server, sp_rename, the statements counted and
// skipped, and a table that is only ever altered. The toy is fixtures/toy-webapp/db-tsql (initial/ and 2026-3/).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigError, configFromEnv, splitPatterns } from "../src/config.ts";
import { countLines, openDelta, type ParseResult, parseSchema } from "../src/pipeline.ts";
import { readSchema } from "../src/reader.ts";
import { splitTsql } from "../src/split.ts";
import { Store } from "../src/store.ts";
import { readTsqlStatement } from "../src/tsql.ts";
import { checkDelta } from "./ontology-check.ts";
import { Recorder } from "./recorder.ts";

const TOY = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "fixtures", "toy-webapp");
const PATTERNS = ["^initial/", "^\\d{4}-\\d+/(?:[^/]+/)*release/"];
const R3 = "db-tsql/2026-3/release";

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "kanopai-database-tsql2-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

interface Run {
  result: ParseResult;
  items: DeltaItem[];
  node: (key: string) => UpsertNodeItem | undefined;
  keys: (prefix: string) => string[];
  links: (type: string, source?: string, target?: string) => UpsertLinkItem[];
}

async function run(codebase: string, schemaDir: string, patterns: readonly string[], name: string): Promise<Run> {
  const result = parseSchema({
    app: "toyapp",
    repo: "toyapp",
    codebase,
    schemaDir,
    owner: "DBO",
    dialect: "tsql",
    patterns,
    scratch: null,
    deltaFile: join(dir, `${name}.ndjson`),
    onBehalfOf: null,
    now: new Date("2026-10-21T12:00:00Z"),
  });
  const items: DeltaItem[] = [];
  const d = await openDelta(result.deltaFile);
  for await (const i of d.items) items.push(i);
  return {
    result,
    items,
    node: (key) => items.find((i): i is UpsertNodeItem => i.op === "upsert_node" && i.key === key),
    keys: (prefix) => items.flatMap((i) => (i.op === "upsert_node" && i.key.startsWith(prefix) ? [i.key] : [])).sort(),
    links: (type, source, target) =>
      items.filter(
        (i): i is UpsertLinkItem =>
          i.op === "upsert_link" &&
          i.type === type &&
          (source === undefined || (i.source as { key: string }).key === source) &&
          (target === undefined || (i.target as { key: string }).key === target),
      ),
  };
}

/** A codebase of a few delivery files, written under <tmp>/<name>/db. */
function codebaseOf(name: string, files: Record<string, string>): string {
  const root = join(dir, name);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, "db", path)), { recursive: true });
    writeFileSync(join(root, "db", path), text);
  }
  return root;
}

const heads = (text: string): string[] =>
  [...splitTsql(text)].map(
    (s) =>
      `${s.end}:${s.plsql ? "routine:" : ""}${s.tokens
        .slice(0, 3)
        .map((t) => t.value)
        .join(" ")}`,
  );

describe("SCHEMA_PATTERNS", () => {
  it("splits on the commas between patterns, not on the ones inside {}, [] or ()", () => {
    expect(splitPatterns("^initial/, ^\\d{4,5}-\\d+/.*release/ ,(a|b,c)/x,[,]y,z\\,w")).toEqual([
      "^initial/",
      "^\\d{4,5}-\\d+/.*release/",
      "(a|b,c)/x",
      "[,]y",
      "z\\,w",
    ]);
    expect(splitPatterns(" , ")).toEqual([]);
  });

  it("is the ordered form of SCHEMA_PATTERN, and the two together are refused", () => {
    expect(configFromEnv({ SCHEMA_PATTERNS: PATTERNS.join(",") }).schemaPatterns).toEqual(PATTERNS);
    expect(configFromEnv({ SCHEMA_PATTERN: "^a/" })).toMatchObject({ schemaPattern: "^a/", schemaPatterns: ["^a/"] });
    expect(configFromEnv({})).toMatchObject({ schemaPattern: null, schemaPatterns: [] });
    expect(() => configFromEnv({ SCHEMA_PATTERN: "^a/", SCHEMA_PATTERNS: "^b/" })).toThrow(ConfigError);
    expect(() => configFromEnv({ SCHEMA_PATTERNS: "^a/,(" })).toThrow(/SCHEMA_PATTERNS/);
  });

  it("reads the initial directory first, then the releases in order, and never a rollback", () => {
    const store = new Store(null);
    const base = { codebase: TOY, schemaDir: "db-tsql", owner: "DBO", dialect: "tsql" } as const;
    try {
      readSchema({ ...base, patterns: PATTERNS }, store);
      const order = (store.db.prepare("SELECT path FROM files ORDER BY ord").all() as { path: string }[]).map(
        (r) => r.path,
      );
      expect(order).toEqual([
        "db-tsql/initial/01_tables.sql",
        "db-tsql/2025-1/sybase/orders/release/01_tables.sql",
        "db-tsql/2025-1/sybase/orders/release/02_procedures.sql",
        "db-tsql/2025-2/sybase/orders/release/01_changes.sql",
        "db-tsql/2025-2/sybase/orders/release/02_procedures.sql",
        `${R3}/01_changes.sql`,
        `${R3}/02_two_procedures.sql`,
        `${R3}/03_session.sql`,
      ]);
    } finally {
      store.close();
    }
  });

  it("without patterns reads every file, the rollback after its release and the initial directory last", () => {
    const store = new Store(null);
    try {
      const stats = readSchema({ codebase: TOY, schemaDir: "db-tsql", owner: "DBO", dialect: "tsql" }, store);
      const order = (store.db.prepare("SELECT path FROM files ORDER BY ord").all() as { path: string }[]).map(
        (r) => r.path,
      );
      expect(stats.files).toBe(9);
      expect(order.slice(-3)).toEqual([
        `${R3}/03_session.sql`,
        "db-tsql/2026-3/rollback/01_changes.sql",
        "db-tsql/initial/01_tables.sql",
      ]);
    } finally {
      store.close();
    }
  });

  it("reads a file once, at the first pattern that takes it, and skips a pattern that matches nothing", () => {
    const store = new Store(null);
    try {
      const stats = readSchema(
        {
          codebase: TOY,
          schemaDir: "db-tsql",
          owner: "DBO",
          dialect: "tsql",
          patterns: ["^2025-2/", "^nothing/", "^2025-", "^initial/"],
        },
        store,
      );
      const order = (store.db.prepare("SELECT path FROM files ORDER BY ord").all() as { path: string }[]).map(
        (r) => r.path,
      );
      expect(stats.files).toBe(5);
      expect(order.map((p) => p.split("/")[1])).toEqual(["2025-2", "2025-2", "2025-1", "2025-1", "initial"]);
    } finally {
      store.close();
    }
  });

  it("makes the replay depend on the order: the initial directory last loses what was added before its CREATE", async () => {
    const good = await run(TOY, "db-tsql", PATTERNS, "order-good");
    const bad = await run(TOY, "db-tsql", ["^\\d{4}-\\d+/(?:[^/]+/)*release/", "^initial/"], "order-bad");
    expect(good.node("column:SHIPMENT.TRACKING_CODE")?.attributes).toMatchObject({ defined_by: "alter_table" });
    expect(good.node("column:SHIPMENT.CARRIER_CODE")).toBeDefined();
    expect(bad.node("column:SHIPMENT.TRACKING_CODE")).toBeUndefined();
  });

  it("reads the toy's rollback as the undoing of its release when no pattern excludes it", async () => {
    const all = await run(TOY, "db-tsql", [], "no-patterns");
    expect(all.node("column:SHIPMENT.TRACKING_CODE")).toBeUndefined(); // dropped by the rollback, then re-created by initial/
  });
});

describe("batches without go", () => {
  it("ends the last batch at the end of the file, with no go at all", () => {
    expect(heads("create table a (x int)")).toEqual(["eof:CREATE TABLE A"]);
    expect(heads("create procedure p as\n  select 1\n")).toEqual(["eof:routine:CREATE PROCEDURE P"]);
    expect(heads("")).toEqual([]);
  });

  it("ends a procedure where the next procedure starts, and a procedure at its GRANT, however many follow", () => {
    expect(
      heads(
        [
          "create procedure a @x int",
          "as",
          "  select 1",
          "create procedure b",
          "as",
          "  select 2",
          "grant execute on a to public",
          "grant execute on b to public",
          "revoke execute on b from guest",
          "",
        ].join("\n"),
      ),
    ).toEqual([
      "recovery:routine:CREATE PROCEDURE A",
      "recovery:routine:CREATE PROCEDURE B",
      "recovery:GRANT EXECUTE ON",
      "recovery:GRANT EXECUTE ON",
      "eof:REVOKE EXECUTE ON",
    ]);
    // a function, a trigger and a view can only start a batch either
    expect(
      heads(
        "create procedure a as\n  select 1\ncreate function f() returns int as begin return 1 end\ncreate view v as select 1\ncreate trigger t on a for insert as select 2\n",
      ),
    ).toEqual([
      "recovery:routine:CREATE PROCEDURE A",
      "recovery:routine:CREATE FUNCTION F",
      "recovery:routine:CREATE VIEW V",
      "eof:routine:CREATE TRIGGER T",
    ]);
  });

  it("keeps EXEC, INSERT and temp tables in a bare body, and ends a body wrapped in BEGIN ... END at the next statement", () => {
    expect(
      heads(
        "create procedure a as\n  create table #t (x int)\n  insert #t values (1)\n  exec b\n  drop table #t\n  select case when 1 = 1 then 1 else 2 end\n",
      ),
    ).toEqual(["eof:routine:CREATE PROCEDURE A"]);
    expect(
      heads(
        [
          "create procedure a as",
          "begin",
          "  select case when 1 = 1 then 1 else 2 end",
          "  if 1 = 1",
          "  begin",
          "    exec b",
          "  end",
          "end",
          "exec c 1",
          "insert t values (1)",
        ].join("\n"),
      ),
    ).toEqual(["recovery:routine:CREATE PROCEDURE A", "recovery:EXEC C 1", "eof:INSERT T VALUES"]);
    // BEGIN TRAN is no block, and the procedure after it still starts a batch
    expect(
      heads("create procedure a as\n  begin tran\n  update t set x = 1\n  commit\ncreate procedure b as select 2\n"),
    ).toEqual(["recovery:routine:CREATE PROCEDURE A", "eof:routine:CREATE PROCEDURE B"]);
  });

  it("ends a bare body at a permanent table or procedure statement, not at a temp table", () => {
    expect(
      heads("create procedure a as\n  create table #t (x int)\n  drop table #t\ncreate table real_t (x int)\n"),
    ).toEqual(["recovery:routine:CREATE PROCEDURE A", "eof:CREATE TABLE REAL_T"]);
    expect(heads("create procedure a as\n  select 1\ndrop procedure b\nalter table t add y int\n")).toEqual([
      "recovery:routine:CREATE PROCEDURE A",
      "recovery:DROP PROCEDURE B",
      "eof:ALTER TABLE T",
    ]);
  });

  it("ends an IF block before the procedure it guards the drop of", () => {
    expect(
      heads(
        "if exists (select 1 from sysobjects where name = 'p')\n  drop procedure p\ncreate procedure p as\n  select 1\n",
      ),
    ).toEqual(["recovery:IF EXISTS (", "eof:routine:CREATE PROCEDURE P"]);
  });

  it("still ends a batch at go, whatever it holds", () => {
    expect(heads("create procedure a as\n  select 1\ngo\ncreate procedure b as\n  select 2\ngo\n")).toEqual([
      "go:routine:CREATE PROCEDURE A",
      "go:routine:CREATE PROCEDURE B",
    ]);
  });
});

describe("the toy of the second round", () => {
  let toy: Run;
  beforeAll(async () => {
    toy = await run(TOY, "db-tsql", PATTERNS, "toy2");
  });

  it("passes the kernel's validation and keeps the first round's counts apart", () => {
    expect(checkDelta(toy.result.header, toy.items)).toEqual({
      errors: [],
      warnings: 0,
      duplicateKeys: [],
      missingEndpoints: [],
      endpointErrors: [],
    });
    expect(toy.result.read).toMatchObject({ files: 8, failedFiles: 0, unparsed: 0, inserts: 3 });
  });

  it("reads the table created in the initial directory with the column a later release adds, and the renames", () => {
    expect(toy.keys("column:SHIPMENT.")).toEqual([
      "column:SHIPMENT.CARRIER_CODE", // sp_rename 'shipment.carrier', 'carrier_code', 'COLUMN'
      "column:SHIPMENT.ORDER_ID",
      "column:SHIPMENT.REGION_ID",
      "column:SHIPMENT.SHIPMENT_ID",
      "column:SHIPMENT.TRACKING_CODE", // alter table add in 2026-3
    ]);
    expect(toy.node("column:SHIPMENT.CARRIER_CODE")?.attributes).toMatchObject({
      data_type: "VARCHAR",
      data_length: 30,
      position: 4,
      source_file: "db-tsql/initial/01_tables.sql",
    });
    expect(toy.node("table:SHIPMENT")?.attributes?.source_file).toBe(`${R3}/01_changes.sql`);
    // sp_rename 'region', 'zone': the table, its columns, its index and the key it carries move to the new name
    expect(toy.node("table:REGION")).toBeUndefined();
    expect(toy.keys("column:ZONE.")).toEqual(["column:ZONE.LABEL", "column:ZONE.REGION_ID"]);
    expect(toy.node("table:ZONE")?.attributes).toMatchObject({ primary_key_columns: ["REGION_ID"] });
    expect(toy.node("index:IX_REGION_LABEL")?.attributes).toMatchObject({ table_name: "ZONE", columns: ["LABEL"] });
    expect(toy.links("indexes", "index:IX_REGION_LABEL", "table:ZONE")).toHaveLength(1);
    expect(toy.links("touches", `${"file:"}${R3}/01_changes.sql`, "table:ZONE")[0]?.attributes).toMatchObject({
      operations: ["rename"],
    });
    expect(toy.links("references", "procedure:LIST_ZONES", "table:ZONE")).toHaveLength(1);
    expect(toy.result.resolve.renames).toBe(2);
  });

  it("reads two procedures of a file that has no go, and the grants after them", () => {
    expect(toy.node("procedure:SHIP_ORDER")?.attributes).toMatchObject({
      source_file: `${R3}/02_two_procedures.sql`,
      parameters: ["@ID IN VARCHAR(20)"],
    });
    expect(toy.node("procedure:LIST_ZONES")?.attributes).toMatchObject({ source_file: `${R3}/02_two_procedures.sql` });
    // the second procedure's body is not the first's: it reads ZONE and calls SHIP_ORDER
    expect(toy.links("references", "procedure:LIST_ZONES", "procedure:SHIP_ORDER")[0]?.attributes).toMatchObject({
      usages: ["call"],
    });
    expect(toy.links("references", "procedure:SHIP_ORDER", "table:ZONE")).toHaveLength(0);
    expect(toy.result.read.kinds.grant).toBe(2);
  });

  it("declares EXEC (<expression>) as a dynamic_sql gap, apart from the procedure named by a variable", () => {
    const sql = toy.node("undefined:dynamic_sql:procedure:SHIP_ORDER");
    expect(sql).toMatchObject({
      attributes: { form: "dynamic_sql", occurrences: 1, referencing_objects: 1 },
      gap: { reason: "unresolved_target", detail: expect.stringMatching(/^dynamic_sql: procedure:SHIP_ORDER /) },
    });
    expect(
      toy.links("references", "procedure:SHIP_ORDER", "undefined:dynamic_sql:procedure:SHIP_ORDER")[0],
    ).toMatchObject({
      gap: { reason: "unresolved_target" },
    });
    expect(toy.node("undefined:dynamic_call:procedure:GET_CUSTOMER:@P")).toMatchObject({
      attributes: { form: "dynamic_call" },
      gap: { detail: expect.stringMatching(/^dynamic_call: /) },
    });
    expect(toy.result.resolve).toMatchObject({ dynamicSql: 1, dynamicCalls: 1 });
    expect(countLines(toy.result).join("\n")).toContain(
      "run-time SQL: 1 exec(<expression>) (dynamic_sql gaps), apart from 1 procedures run through a variable (dynamic_call gaps)",
    );
  });

  it("reads a three- or four-part procedure name as an external_dependency reference", () => {
    for (const name of ["REMOTEDB.DBO.AUDIT_SHIPMENT", "OTHERSERVER.REMOTEDB.DBO.AUDIT_TOTALS"]) {
      expect(toy.node(`undefined:${name}`)).toMatchObject({
        attributes: { name, expected_kinds: ["function", "procedure"] },
        gap: { reason: "external_dependency" },
      });
      expect(toy.links("references", "procedure:SHIP_ORDER", `undefined:${name}`)[0]).toMatchObject({
        attributes: { usages: ["call"] },
        gap: { reason: "external_dependency" },
      });
    }
  });

  it("counts the statements it recognizes and does not read, by kind", () => {
    expect(toy.result.read.kinds).toEqual({
      cursor: 5, // declare ... cursor, open, fetch, close, deallocate
      grant: 2,
      if_exists_drop: 2, // the drop inside the guard is applied
      insert: 3,
      print: 1,
      raiserror: 1,
      revoke: 1,
      set: 1,
      setuser: 1,
      sp_rename: 2,
      truncate: 1,
      update: 1,
      use: 1,
    });
    // Dropped by the delivery, created by no file and named by nothing else: not an unknown name.
    expect(toy.links("touches", `file:${R3}/03_session.sql`, "undefined:OLD_PROC")).toEqual([]);
    expect(toy.links("touches", `file:${R3}/03_session.sql`, "table:AUDIT_LOG")[0]?.attributes).toMatchObject({
      operations: ["truncate"],
    });
    expect(countLines(toy.result).join("\n")).toContain(
      "statements by kind, counted and not read for structure: cursor 5, grant 2, if_exists_drop 2, insert 3, print 1, raiserror 1, revoke 1, set 1, setuser 1, sp_rename 2, truncate 1, update 1, use 1",
    );
    // none of them is a parse failure
    expect(toy.result.read.unparsed).toBe(0);
  });

  it("makes a table that is only ever altered an undefined_object that carries its altered columns", () => {
    expect(toy.node("undefined:LEGACY_NOTES")).toMatchObject({
      attributes: {
        name: "LEGACY_NOTES",
        defined_by: "alter_only",
        expected_kinds: ["table"],
        referenced_columns: ["NOTED_ON", "NOTE_TEXT"],
        occurrences: 3, // two ALTER TABLE statements and the select of a procedure
        referencing_objects: 2,
      },
      gap: { reason: "unresolved_target", detail: expect.stringContaining("alter_only") },
    });
    expect(toy.node("table:LEGACY_NOTES")).toBeUndefined();
    expect(toy.keys("column:LEGACY_NOTES.")).toEqual([]);
    expect(toy.links("touches", `file:${R3}/01_changes.sql`, "undefined:LEGACY_NOTES")[0]).toMatchObject({
      attributes: { operations: ["alter"], occurrences: 2 },
      gap: { reason: "unresolved_target" },
    });
    expect(toy.links("references", "procedure:SHIP_ORDER", "undefined:LEGACY_NOTES")).toHaveLength(1);
    expect(toy.result.resolve.alterOnly).toBe(1);
    expect(countLines(toy.result).join("\n")).toContain(
      "2 sp_rename applied, 1 tables altered and created by no file read",
    );
  });
});

describe("sp_rename", () => {
  const read = (text: string) => {
    const rec = new Recorder();
    const outcomes = [...splitTsql(text)].map((st) =>
      readTsqlStatement(st, { path: "x.sql", text, owner: "DBO", sink: rec }),
    );
    return { rec, outcomes };
  };

  it("renames an object or a column when its arguments are literals, in every way they can be written", () => {
    const { rec, outcomes } = read(
      [
        "exec sp_rename 'orders', 'orders_old'",
        "go",
        "sp_rename 'dbo.orders.status', 'state', 'COLUMN'",
        "go",
        "execute sp_rename 'orders.status', 'state'",
        "go",
        "exec sp_rename @objname = 'a', @newname = 'b'",
        "go",
        "exec @r = sp_rename [dbo].[a], [b]",
        "go",
        "exec sp_rename 'dbo.v', 'w', 'OBJECT'",
      ].join("\n"),
    );
    expect(rec.renames.map((r) => `${r.kind} ${r.table ?? "-"} ${r.from}>${r.to}`)).toEqual([
      "object - ORDERS>ORDERS_OLD",
      "column ORDERS STATUS>STATE",
      "column ORDERS STATUS>STATE",
      "object - A>B",
      "object - A>B",
      "object - V>W",
    ]);
    expect(outcomes.every((o) => o.status === "parsed" && o.kind === "sp_rename")).toBe(true);
    expect(rec.touches.map((t) => `${t.operation} ${t.kindHint ?? "-"} ${t.name} ${t.column ?? "-"}`)).toContain(
      "rename table ORDERS STATE",
    );
  });

  it("applies nothing, and says so, when an argument is a variable, the target is a temp table or the kind is another", () => {
    const { rec, outcomes } = read(
      [
        "exec sp_rename @old, 'b'",
        "go",
        "exec sp_rename 'a', @new",
        "go",
        "exec sp_rename 'a', '#b'",
        "go",
        "exec sp_rename 'orders.ix_a', 'ix_b', 'INDEX'",
        "go",
        "exec sp_rename 'other.a', 'b', 'OBJECT'",
        "go",
        "exec sp_rename 'a', 'b', 'COLUMN'",
      ].join("\n"),
    );
    expect(rec.renames).toEqual([]);
    expect(outcomes).toEqual(Array(6).fill({ status: "skipped", kind: "sp_rename_not_applied" }));
  });

  it("applies a rename to what was read before it and leaves what comes after", async () => {
    const codebase = codebaseOf("rename", {
      "1/a.sql": [
        "create table t (id int not null, name varchar(10) null, constraint pk_t primary key (id))",
        "go",
        "create index ix_t_name on t (name)",
        "go",
        "create table u (t_id int null, constraint fk_u_t foreign key (t_id) references t (id))",
        "go",
      ].join("\n"),
      "2/b.sql": [
        "exec sp_rename 't.name', 'label', 'COLUMN'",
        "go",
        "exec sp_rename 'id_unused', 'zzz'",
        "go",
        "exec sp_rename 't', 'tt'",
        "go",
        "alter table tt add extra int null",
        "go",
        "exec sp_rename 'tt.extra', 'more', 'column'",
        "go",
      ].join("\n"),
    });
    const r = await run(codebase, "db", [], "rename");
    expect(r.keys("table:")).toEqual(["table:TT", "table:U"]);
    expect(r.keys("column:TT.")).toEqual(["column:TT.ID", "column:TT.LABEL", "column:TT.MORE"]);
    expect(r.node("index:IX_T_NAME")?.attributes).toMatchObject({ table_name: "TT", columns: ["LABEL"] });
    expect(r.links("indexes_column", "index:IX_T_NAME", "column:TT.LABEL")).toHaveLength(1);
    expect(r.links("column_references", "column:U.T_ID", "column:TT.ID")[0]?.attributes).toMatchObject({
      basis: "foreign_key",
      constraint_name: "FK_U_T",
    });
    expect(r.node("table:TT")?.attributes).toMatchObject({ primary_key_columns: ["ID"] });
    expect(r.result.resolve.renames).toBe(4);
    expect(r.result.read.kinds.sp_rename).toBe(4);
  });
});

describe("EXEC of an expression", () => {
  it("reads exec (<expression>) in any form as run-time SQL, never as a call or a procedure named by a variable", () => {
    const rec = new Recorder();
    const text = [
      "create procedure p @n int as",
      "  exec (@sql)",
      "  exec ('select 1 from t' + @x)",
      "  execute(@a + @b)",
      "  exec @r = @callee @n",
      "  exec dbo.q @n",
      "  exec as user = 'x'",
      "go",
    ].join("\n");
    for (const st of splitTsql(text)) readTsqlStatement(st, { path: "x.sql", text, owner: "DBO", sink: rec });
    expect(
      rec.refs.filter((r) => r.form !== "rel" && r.form !== "implicit_column").map((r) => [r.form, r.a, r.usage]),
    ).toEqual([
      ["dynamic_sql", "EXEC", "other"],
      ["dynamic_sql", "EXEC", "other"],
      ["dynamic_sql", "EXEC", "other"],
      ["dynamic_call", "CALLEE", "call"],
      ["call", "Q", "call"],
    ]);
  });
});
