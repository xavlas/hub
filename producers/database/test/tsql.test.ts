// The T-SQL dialect (DIALECT=tsql, docs/FIELD-ADAPT-BRIEF.md decision 1) on fixtures/toy-webapp/db-tsql: two
// releases of incremental deliveries replayed in order, with the pilot's Oracle reading left as it was.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runProducer } from "../src/cli.ts";
import { ConfigError, configFromEnv } from "../src/config.ts";
import { Lexer, tokenize } from "../src/lexer.ts";
import { countLines, openDelta, type ParseResult, parseSchema } from "../src/pipeline.ts";
import { deliveryOrder } from "../src/reader.ts";
import { splitTsql } from "../src/split.ts";
import { readTsqlStatement } from "../src/tsql.ts";
import { startFakeMcp } from "./fake-mcp.ts";
import { checkDelta } from "./ontology-check.ts";
import { Recorder } from "./recorder.ts";
import { diff, summary } from "./summaries.ts";

const TOY = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "fixtures", "toy-webapp");
const R1 = "db-tsql/2025-1/sybase/orders/release";
const R2 = "db-tsql/2025-2/sybase/orders/release";
const R3 = "db-tsql/2026-3/release";
const INITIAL = "db-tsql/initial";
/** The initial directory first, then the releases: a rollback directory matches neither pattern. */
const PATTERNS = ["^initial/", "^\\d{4}-\\d+/(?:[^/]+/)*release/"];

let dir: string;
let result: ParseResult;
let header: SubmissionHeader;
const items: DeltaItem[] = [];

const node = (key: string) => items.find((i): i is UpsertNodeItem => i.op === "upsert_node" && i.key === key);
const nodeKeys = (prefix: string) =>
  items.flatMap((i) => (i.op === "upsert_node" && i.key.startsWith(prefix) ? [i.key] : [])).sort();
const links = (type: string, source?: string, target?: string) =>
  items.filter(
    (i): i is UpsertLinkItem =>
      i.op === "upsert_link" &&
      i.type === type &&
      (source === undefined || (i.source as { key: string }).key === source) &&
      (target === undefined || (i.target as { key: string }).key === target),
  );

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "kanopai-database-tsql-"));
  result = parseSchema({
    app: "toyapp",
    repo: "toyapp",
    codebase: TOY,
    schemaDir: "db-tsql",
    owner: "DBO",
    dialect: "tsql",
    patterns: PATTERNS,
    scratch: null,
    deltaFile: join(dir, "delta.ndjson"),
    onBehalfOf: null,
    now: new Date("2026-10-20T12:00:00Z"),
  });
  const d = await openDelta(result.deltaFile);
  header = d.header;
  for await (const item of d.items) items.push(item);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the T-SQL delta of the toy", () => {
  it("passes the kernel's validation against database@1.1.0, in the application's graph", () => {
    expect(header).toMatchObject({
      graph: "database/toyapp",
      ontology: "database@1.1.0",
      scope: ["application:toyapp", "repository:toyapp"],
      replace_scope: "graph",
    });
    expect(header.title).toContain("T-SQL schema DBO of toyapp");
    expect(checkDelta(header, items)).toEqual({
      errors: [],
      warnings: 0,
      duplicateKeys: [],
      missingEndpoints: [],
      endpointErrors: [],
    });
    expect(items).toHaveLength(result.counts.items);
  });

  it("reads the files in release order and counts every statement, with no parse failure", () => {
    expect(result.read).toMatchObject({ files: 8, sqlFiles: 8, failedFiles: 0, unparsed: 0, dialect: "tsql" });
    expect(nodeKeys("file:")).toEqual(
      [
        `${INITIAL}/01_tables.sql`,
        `${R1}/01_tables.sql`,
        `${R1}/02_procedures.sql`,
        `${R2}/01_changes.sql`,
        `${R2}/02_procedures.sql`,
        `${R3}/01_changes.sql`,
        `${R3}/02_two_procedures.sql`,
        `${R3}/03_session.sql`,
      ]
        .map((p) => `file:${p}`)
        .sort(),
    ); // no file of 2026-3/rollback
    expect(countLines(result)).toContain("statements: 50 (0 not understood, 17 outside the subset, of which 3 INSERT)");
  });

  it("folds ALTER TABLE ADD, DROP and MODIFY into the table the last release leaves", () => {
    expect(nodeKeys("column:ORDERS.")).toEqual([
      "column:ORDERS.AMOUNT",
      "column:ORDERS.CUSTOMER_ID",
      "column:ORDERS.DELIVERY_NOTE",
      "column:ORDERS.ORDER_ID",
      "column:ORDERS.SHIPPED_ON",
      "column:ORDERS.STATUS",
    ]); // LEGACY_FLAG, created in 2025-1, is dropped in 2025-2
    expect(node("column:ORDERS.LEGACY_FLAG")).toBeUndefined();
    expect(node("column:ORDERS.STATUS")?.attributes).toMatchObject({
      data_type: "VARCHAR",
      data_length: 20, // MODIFY in 2025-2 replaced the VARCHAR(10) of 2025-1
      nullable: false,
      defined_by: "create_table",
      source_file: `${R2}/01_changes.sql`,
    });
    expect(node("column:ORDERS.AMOUNT")?.attributes).toMatchObject({
      data_type: "NUMERIC",
      data_precision: 12,
      data_scale: 2,
      source_file: `${R1}/01_tables.sql`,
    });
    expect(node("column:ORDERS.DELIVERY_NOTE")?.attributes).toMatchObject({
      defined_by: "alter_table",
      data_length: 200,
      nullable: true,
      source_file: `${R2}/01_changes.sql`,
    });
    expect(node("table:ORDERS")?.attributes).toMatchObject({ primary_key_columns: ["ORDER_ID"] });
    expect(links("contains", "table:ORDERS")).toHaveLength(6);
    expect(
      links("column_references", "column:ORDERS.CUSTOMER_ID", "column:CUSTOMER.CUSTOMER_ID")[0]?.attributes,
    ).toMatchObject({ basis: "foreign_key", constraint_name: "FK_ORDERS_CUSTOMER" }); // added by an ALTER TABLE ADD CONSTRAINT
  });

  it("makes the file of the last change the defining file, and the creating file a toucher", () => {
    expect(node("table:ORDERS")?.attributes?.source_file).toBe(`${R2}/01_changes.sql`);
    expect(links("defines", `file:${R2}/01_changes.sql`, "table:ORDERS")[0]?.attributes).toMatchObject({
      statement: "alter table add",
    });
    expect(links("defines", `file:${R1}/01_tables.sql`, "table:ORDERS")).toHaveLength(0);
    expect(links("touches", `file:${R1}/01_tables.sql`, "table:ORDERS")[0]?.attributes).toMatchObject({
      operations: ["create"],
    });
    // CUSTOMER: created in 2025-1, widened twice in 2025-2 (one ADD inside an IF NOT EXISTS block)
    expect(nodeKeys("column:CUSTOMER.")).toEqual([
      "column:CUSTOMER.CREDIT_LIMIT",
      "column:CUSTOMER.CUSTOMER_ID",
      "column:CUSTOMER.EMAIL",
      "column:CUSTOMER.NAME",
    ]);
    expect(node("column:CUSTOMER.EMAIL")?.attributes).toMatchObject({ defined_by: "alter_table" });
    expect(node("table:CUSTOMER")?.attributes).toMatchObject({
      source_file: `${R2}/01_changes.sql`,
      primary_key_columns: ["CUSTOMER_ID"],
    });
  });

  it("reads brackets, the dbo owner, IDENTITY and DEFAULT", () => {
    expect(node("table:AUDIT_LOG")?.attributes).toMatchObject({ source_file: `${R2}/01_changes.sql` });
    expect(node("column:AUDIT_LOG.ID")?.attributes).toMatchObject({
      data_type: "INT",
      position: 1,
      in_primary_key: true,
    });
    expect(node("column:AUDIT_LOG.MESSAGE")?.attributes).toMatchObject({ data_type: "VARCHAR", data_length: 255 });
    expect(node("column:AUDIT_LOG.LOGGED_AT")?.attributes).toMatchObject({
      default_value: "getdate()",
      nullable: false,
    });
    expect(node("schema:DBO")?.attributes).toEqual({ name: "DBO", is_public: false });
  });

  it("reads the indexes and the view, the later definition of a name winning", () => {
    expect(node("index:IX_ORDERS_CUSTOMER")?.attributes).toMatchObject({
      table_name: "ORDERS",
      unique: false,
      columns: ["CUSTOMER_ID"],
    });
    expect(links("indexes_column", "index:IX_ORDERS_STATUS", "column:ORDERS.STATUS")[0]?.attributes).toMatchObject({
      descending: true,
    });
    expect(node("view:V_OPEN_ORDERS")?.attributes?.query_text).toContain("where status = 'OPEN'");
    expect(links("derived_column", "column:V_OPEN_ORDERS.AMOUNT", "column:ORDERS.AMOUNT")).toHaveLength(1);
  });

  it("links a stub to the body it executes, with usage call; the later redelivery of the stub wins", () => {
    expect(node("procedure:GET_ORDER")?.attributes).toMatchObject({
      source_file: `${R2}/02_procedures.sql`,
      signature: "(IN VARCHAR(20))",
      parameters: ["@ID IN VARCHAR(20)"],
      visibility: "standalone",
    });
    expect(links("references", "procedure:GET_ORDER", "procedure:GET_ORDER_003")[0]?.attributes).toMatchObject({
      usages: ["call"],
    });
    expect(links("references", "procedure:GET_ORDER", "procedure:GET_ORDER_002")).toHaveLength(0);
    // a stub of 2025-1 that was never redelivered still runs the body of 2025-1, through "dbo."
    expect(links("references", "procedure:GET_ORDER_SUMMARY", "procedure:GET_ORDER_002")[0]).toMatchObject({
      attributes: { usages: ["call"] },
    });
    expect(links("references", "procedure:GET_ORDER_SUMMARY", "procedure:GET_ORDER_002")[0]?.gap).toBeUndefined();
    // the delivery that dropped and recreated the stub touches it
    expect(links("touches", `file:${R2}/02_procedures.sql`, "procedure:GET_ORDER")[0]?.attributes).toMatchObject({
      operations: ["drop"],
    });
    expect(links("touches", `file:${R1}/02_procedures.sql`, "procedure:GET_ORDER")[0]?.attributes).toMatchObject({
      operations: ["create"],
    });
  });

  it("keeps an undefined routine as a gap, and a call through a variable as a dynamic_call gap", () => {
    const undefinedBody = links("references", "procedure:GET_INVOICE", "undefined:GET_INVOICE_007")[0];
    expect(undefinedBody).toMatchObject({ attributes: { usages: ["call"] }, gap: { reason: "unresolved_target" } });
    expect(node("undefined:GET_INVOICE_007")).toMatchObject({ gap: { reason: "unresolved_target" } });

    const key = "undefined:dynamic_call:procedure:GET_CUSTOMER:@P";
    expect(node(key)).toMatchObject({
      attributes: { name: "@P", expected_kinds: ["function", "procedure"] },
      gap: { reason: "unresolved_target", detail: expect.stringMatching(/^dynamic_call: .*variable @P/) },
    });
    expect(links("references", "procedure:GET_CUSTOMER", key)[0]).toMatchObject({
      attributes: { usages: ["call"] },
      gap: { reason: "unresolved_target" },
    });
    // the table the stub reads its callee from is defined by no release: a gap too
    expect(links("references", "procedure:GET_CUSTOMER", "undefined:PROC_MAP")).toHaveLength(1);
  });

  it("skips the INSERT statements of a delivery, and counts them", () => {
    expect(result.read.inserts).toBe(3);
    expect(node("table:PARAM")).toBeUndefined();
    expect(nodeKeys("undefined:")).not.toContain("undefined:PARAM");
    expect(items.some((i) => i.op === "upsert_link" && (i.target as { key: string }).key === "table:PARAM")).toBe(
      false,
    );
    expect(header.perimeter?.excludes?.join(" ")).toContain("3 INSERT statements");
    // the patterns left files out: the perimeter does not say « every file »
    expect(header.perimeter?.covers).toMatch(/^The files under .* that SCHEMA_PATTERN keeps \(\d+ files, /);
  });

  it("ignores temp tables and the server's own procedures and tables", () => {
    expect(nodeKeys("table:")).toEqual([
      "table:AUDIT_LOG",
      "table:CUSTOMER",
      "table:ORDERS",
      "table:SHIPMENT",
      "table:ZONE", // created as REGION in the initial directory, renamed by 2026-3
    ]);
    expect(items.some((i) => JSON.stringify(i).includes("#"))).toBe(false);
    expect(nodeKeys("undefined:").sort()).toEqual([
      "undefined:GET_INVOICE_007",
      "undefined:LEGACY_NOTES",
      "undefined:OTHERSERVER.REMOTEDB.DBO.AUDIT_TOTALS",
      "undefined:PROC_MAP",
      "undefined:REMOTEDB.DBO.AUDIT_SHIPMENT",
      "undefined:dynamic_call:procedure:GET_CUSTOMER:@P",
      "undefined:dynamic_sql:procedure:SHIP_ORDER",
    ]); // no sp_recompile, no syscolumns, no #totals
    // the body of refresh_totals still names the real table it updates
    expect(links("references", "procedure:REFRESH_TOTALS", "table:ORDERS")[0]?.attributes).toMatchObject({
      usages: expect.arrayContaining(["update"]),
    });
  });
});

describe("DIALECT, SCHEMA_PATTERN and the delivery order", () => {
  it("defaults to oracle; tsql defaults the owner to DBO", () => {
    expect(configFromEnv({}).dialect).toBe("oracle");
    expect(configFromEnv({}).owner).toBe("PILDBA");
    const c = configFromEnv({ DIALECT: "TSQL", APP: "toyapp" });
    expect(c).toMatchObject({ dialect: "tsql", owner: "DBO", schemaPattern: null });
    expect(configFromEnv({ DIALECT: "tsql", SCHEMA_OWNER: "sa" }).owner).toBe("SA");
  });

  it("refuses an unknown dialect and a pattern that is no regular expression", () => {
    expect(() => configFromEnv({ DIALECT: "mysql" })).toThrow(ConfigError);
    expect(() => configFromEnv({ SCHEMA_PATTERN: "(" })).toThrow(/SCHEMA_PATTERN/);
  });

  it("compares release directories digit run by digit run: 2025-2 before 2025-10", () => {
    const sorted = ["2025-10/a.sql", "2025-2/b.sql", "2024-12/c.sql", "2025-2/a.sql"].sort(deliveryOrder);
    expect(sorted).toEqual(["2024-12/c.sql", "2025-2/a.sql", "2025-2/b.sql", "2025-10/a.sql"]);
    expect(["2025-02/x", "2025-10/x", "2025-01/x"].sort(deliveryOrder)).toEqual([
      "2025-01/x",
      "2025-02/x",
      "2025-10/x",
    ]);
  });

  it("reads only the files that match SCHEMA_PATTERN", async () => {
    const r = parseSchema({
      app: "toyapp",
      repo: "toyapp",
      codebase: TOY,
      schemaDir: "db-tsql",
      owner: "DBO",
      dialect: "tsql",
      pattern: "^2025-1/",
      scratch: null,
      deltaFile: join(dir, "release1.ndjson"),
      onBehalfOf: null,
    });
    expect(r.read.files).toBe(2);
    expect(r.counts.nodes.sql_file).toBe(2);
    // without 2025-2: the original columns of ORDERS, and the stub that executes the version 002
    const d = await openDelta(r.deltaFile);
    const keys: string[] = [];
    for await (const i of d.items) if (i.op === "upsert_node") keys.push(i.key);
    expect(keys).toContain("column:ORDERS.LEGACY_FLAG");
    expect(keys).not.toContain("column:ORDERS.DELIVERY_NOTE");
  });
});

describe("the T-SQL lexer and splitter", () => {
  it("reads [names], @variables, #temp tables and strings in double quotes", () => {
    const t = tokenize('select [My Col], @@rowcount, @x, #t."q" from ##g where a = "str" -- c', "tsql");
    expect(t.map((x) => [x.type, x.value])).toEqual([
      ["word", "SELECT"],
      ["qident", "MY COL"],
      ["op", ","],
      ["var", "ROWCOUNT"],
      ["op", ","],
      ["var", "X"],
      ["op", ","],
      ["word", "#T"],
      ["op", "."],
      ["string", "q"],
      ["word", "FROM"],
      ["word", "##G"],
      ["word", "WHERE"],
      ["word", "A"],
      ["op", "="],
      ["string", "str"],
    ]);
    // a line with a single "/" is a division in T-SQL, not the SQL*Plus buffer run
    const lx = new Lexer("select 1\n/\n2", "tsql");
    expect(tokenize("select 1\n/\n2", "tsql").map((x) => x.type)).toEqual(["word", "number", "op", "number"]);
    expect(lx.pos).toBe(0);
  });

  it("ends a batch at a go line, and a statement at ; or where the next visibly starts", () => {
    const heads = [
      ...splitTsql(
        [
          "create table a (x int)",
          "go",
          "alter table a add y int",
          "alter table a drop z",
          "insert into a values (1); insert into a values (2)",
          "update a",
          "  set x = 1",
          "GO 2 -- twice",
          "create procedure p as",
          "  select 1;",
          "  select 2",
          "go",
          "if exists (select 1 from a)",
          "  drop table a",
          "  create table a (x int)",
          "go",
        ].join("\n"),
      ),
    ].map(
      (s) =>
        `${s.end}:${s.plsql ? "routine:" : ""}${s.tokens
          .slice(0, 3)
          .map((t) => t.value)
          .join(" ")}`,
    );
    expect(heads).toEqual([
      "go:CREATE TABLE A",
      "recovery:ALTER TABLE A",
      "recovery:ALTER TABLE A",
      "semicolon:INSERT INTO A",
      "recovery:INSERT INTO A",
      "go:UPDATE A SET",
      "go:routine:CREATE PROCEDURE P",
      "go:IF EXISTS (",
    ]);
  });

  it("reads the EXECUTE calls of a body: by name, through a variable, and not SQL built at run time", () => {
    const rec = new Recorder();
    const text = [
      "create procedure p @n int as",
      "  exec dbo.q @n",
      "  exec @r = @callee @n",
      "  exec ('select 1')",
      "  insert t (a) values (1)",
      "  update t set a = 2",
      "go",
    ].join("\n");
    for (const st of splitTsql(text)) readTsqlStatement(st, { path: "x.sql", text, owner: "DBO", sink: rec });
    expect(
      rec.refs.filter((r) => r.form === "call" || r.form === "dynamic_call").map((r) => [r.form, r.a, r.call]),
    ).toEqual([
      ["call", "Q", true],
      ["dynamic_call", "CALLEE", undefined],
    ]);
    expect(rec.refs.filter((r) => r.form === "rel").map((r) => `${r.a} ${r.usage}`)).toEqual(["T insert", "T update"]);
  });

  it("reads the DDL of an IF block, whatever the block holds around it", () => {
    const rec = new Recorder();
    const text = "if exists (select 1 from a)\n  drop table a\ncreate table a (x int)\n";
    for (const st of splitTsql(text)) readTsqlStatement(st, { path: "x.sql", text, owner: "DBO", sink: rec });
    expect(rec.touches.map((t) => `${t.operation} ${t.name}`)).toEqual(["drop A"]);
    expect(rec.defs.map((d) => `${d.kind} ${d.name}`)).toEqual(["table A"]);
  });
});

describe("DIALECT=tsql through the CLI and a fake hub", () => {
  it("parses, submits to the hub and exits 0 when applied", async () => {
    const out: string[] = [];
    vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
    const appended: DeltaItem[] = [];
    const headers: SubmissionHeader[] = [];
    const anchors = new Set(["application:toyapp", "repository:toyapp"]);
    const fake = await startFakeMcp("dev-ddl-key", {
      find_anchors: (a) => ({
        items: [...anchors]
          .filter((x) => x.startsWith(`${a.anchor_type}:`))
          .map((natural_key) => ({ natural_key, retired: false })),
        next_cursor: null,
        applying_graphs: [],
      }),
      submission_open: (a) => {
        headers.push(a.header as SubmissionHeader);
        return {
          submission_id: "s-1",
          limits: { append_items: 5000, append_bytes: 8 * 1024 * 1024, submission_items: 2_000_000 },
        };
      },
      submission_append: (a) => {
        const batch = a.items as DeltaItem[];
        appended.push(...batch);
        return {
          seq: a.seq,
          accepted: batch.length,
          total_items: appended.length,
          errors: [],
          error_count: 0,
          warnings: [],
          warning_count: 0,
        };
      },
      submission_close: () => summary("instructing", { item_count: appended.length }),
      get_submission: () => ({
        ...summary("applied", {
          graph_id: "database/toyapp",
          item_count: appended.length,
          graph_version_after: 1,
          review: { required: false, reasons: [], mode: "auto", decided_by: null, decided_at: null, comment: null },
        }),
        diff: diff(),
      }),
    });
    try {
      const code = await runProducer(["run"], {
        DIALECT: "tsql",
        APP: "toyapp",
        CODEBASE: TOY,
        SCHEMA_DIR: "db-tsql",
        SCHEMA_PATTERNS: PATTERNS.join(","),
        WORKDIR: dir,
        DELTA_FILE: join(dir, "cli.ndjson"),
        KANOPAI_MCP_URL: fake.url,
        KANOPAI_API_KEY: "dev-ddl-key",
        POLL_SECONDS: "0.01",
        ANCHOR_WAIT_SECONDS: "2",
      });
      expect(code).toBe(0);
      expect(headers[0]).toMatchObject({ graph: "database/toyapp", ontology: "database@1.1.0" });
      expect(appended.length).toBe(result.counts.items);
      expect(out).toContainEqual(expect.stringContaining("of which 3 INSERT"));
      expect(out).toContainEqual(expect.stringMatching(/^submission s-1 applied/));
    } finally {
      vi.restoreAllMocks();
      await fake.close();
    }
  });
});
