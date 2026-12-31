// Statement parsers on the synthetic Oracle DDL files of test/fixtures/pilot (one file per construct family).
import { describe, expect, it } from "vitest";
import { parseFixture } from "./recorder.ts";

describe("CREATE TABLE and COMMENT ON (Tables/cntry.tab)", () => {
  const { rec, outcomes } = parseFixture("Tables/cntry.tab");

  it("understands every statement", () => {
    expect(outcomes.filter((o) => o.status !== "parsed")).toEqual([]);
  });

  it("reads columns with their types, nullability and defaults", () => {
    const t = rec.def1("table", "CNTRY");
    expect(t.statement).toBe("create table");
    const col = (n: string) => rec.columns.find((c) => c.name === n);
    expect(rec.columns.filter((c) => c.defId === t.id)).toHaveLength(29);
    expect(col("CNTRY_IDEN")).toMatchObject({
      position: 1,
      definedBy: "create_table",
      attrs: { data_type: "VARCHAR2", data_length: 3, nullable: false, type_text: "VARCHAR2(3)" },
    });
    expect(col("CNTRY_ISO2")?.attrs).toMatchObject({ nullable: true });
    expect(col("CNTRY_INDI_DECL_UE")?.attrs).toMatchObject({ default_value: "'N'" });
    expect(col("CNTRY_INDI_ZONE_EURO")?.attrs).toMatchObject({ data_length: 1, length_semantics: "byte" });
    expect(col("CNTRY_IBAN_LONG")?.attrs).toMatchObject({ data_type: "NUMBER", data_precision: 2 });
    expect(col("DATE_ACCORD")?.attrs).toMatchObject({ data_type: "DATE" });
  });

  it("reads the primary key and every column comment, also of columns the CREATE lacks", () => {
    expect(rec.constraints).toEqual([
      expect.objectContaining({ type: "primary", name: "PK_CNTRY", columns: ["CNTRY_IDEN"], table: "CNTRY" }),
    ]);
    expect(rec.comments.find((c) => c.column === "CNTRY_INDI_SEPA")).toMatchObject({
      target: "column",
      table: "CNTRY",
      text: "Indicateur d'appartenance à la zone SEPA",
    });
    expect(rec.columns.some((c) => c.name === "CNTRY_INDI_SEPA")).toBe(false);
  });
});

describe("a file with a syntax error (Tables/natu.tab)", () => {
  const { rec, outcomes } = parseFixture("Tables/natu.tab");

  it("reports the statement as not understood and keeps what it read", () => {
    expect(outcomes[0]).toMatchObject({ status: "unparsed", issue: expect.stringContaining("without a comma") });
    expect(rec.def1("table", "NATU")).toBeDefined();
    expect(rec.columns.map((c) => c.name)).toEqual(["NATU_CODE", "NATU_LIBELLE", "NATU_RANG"]);
    expect(rec.constraints).toEqual([
      expect.objectContaining({ type: "primary", name: "PK_NATU", columns: ["NATU_CODE"] }),
    ]);
  });
});

describe("CREATE INDEX (Index/PAYT.sql)", () => {
  const { rec, outcomes } = parseFixture("Index/PAYT.sql");

  it("reads owner-qualified quoted names, uniqueness, columns and tablespace", () => {
    expect(outcomes.every((o) => o.status === "parsed")).toBe(true);
    expect(rec.defs.filter((d) => d.kind === "index")).toHaveLength(13);
    expect(rec.def1("index", "PK_PAYT").attrs).toEqual({
      table_name: "PAYT",
      unique: true,
      index_kind: "normal",
      columns: ["PAYT_IDEN"],
      tablespace: "PILINDEX",
    });
    const k = rec.def1("index", "IDX_PAYT_BATCH_2");
    expect(rec.indexColumns.filter((c) => c.defId === k.id).map((c) => [c.position, c.column])).toEqual([
      [1, "PAYT_NUME_CHEQ_THEO"],
      [2, "PAYT_NUME_CHEQ_REEL"],
      [3, "PAYT_INDI_EXTR"],
      [4, "PAYT_DATE_GENE_CRE"],
      [5, "PAYT_NUME_LOT"],
    ]);
  });
});

describe("CREATE VIEW (Tables/vpayt.tab)", () => {
  const { rec } = parseFixture("Tables/vpayt.tab");

  it("names the columns from the first SELECT and derives them from their relation", () => {
    const v = rec.def1("view", "VPAYT");
    expect(v.attrs.query_text).toMatch(/^select/);
    const cols = rec.columns.filter((c) => c.defId === v.id);
    expect(cols[0]).toMatchObject({ name: "PAYT_IDEN", position: 1, definedBy: "view_select" });
    expect(cols).toHaveLength(rec.deriveds.length);
    expect(rec.deriveds[0]).toMatchObject({ column: "PAYT_IDEN", relation: "PAYT", sourceColumn: "PAYT_IDEN" });
    expect(rec.refs.filter((r) => r.form === "rel").map((r) => r.a)).toEqual(["PAYT", "PAYT_ARC"]);
  });
});

describe("CREATE PACKAGE and PACKAGE BODY (Packages/archiverestoretax.sql)", () => {
  const { rec, outcomes } = parseFixture("Packages/archiverestoretax.sql");
  const spec = rec.def1("package", "ARCHIVERESTORETAX");
  const body = rec.def1("package_body", "ARCHIVERESTORETAX");

  it("reads the members of the spec and of the body, followed to the END of the body", () => {
    expect(outcomes.every((o) => o.status === "parsed")).toBe(true);
    expect(body.gap).toBeUndefined();
    expect(rec.members.map((m) => [m.defId === spec.id ? "spec" : "body", m.kind, m.name, m.signature])).toEqual([
      ["spec", "procedure", "ARCHIVE_TAX", "(IN INTEGER)"],
      ["body", "procedure", "ARCHIVE_TAX", "(IN INTEGER)"],
    ]);
    expect(rec.members[1]).toMatchObject({ parameters: ["DELAI IN INTEGER"], line: 18, endLine: 219 });
  });

  it("attributes the names of the body to the member, with their usage", () => {
    const member = rec.members[1]?.id;
    const mine = rec.refs.filter((r) => "member" in r.source && r.source.member === member);
    const rels = mine.filter((r) => r.form === "rel").map((r) => `${r.usage} ${r.a}`);
    expect(rels).toEqual(
      expect.arrayContaining([
        "select FISC",
        "select ISSU",
        "insert FISC_ARC",
        "delete FISC",
        "insert ACCT2FISC_ARC",
        "select ACCT2FISC",
      ]),
    );
    expect(mine).toContainEqual(
      expect.objectContaining({ form: "column", a: "FISC_ARC", b: "FISC_INDI_RES", usage: "insert" }),
    );
    expect(mine).toContainEqual(expect.objectContaining({ form: "column", a: "ISSU", b: "ISSU_EXER_FISC" }));
    expect(mine).toContainEqual(expect.objectContaining({ form: "rowtype", a: "CURSORFISC" }));
    expect(mine).toContainEqual(
      expect.objectContaining({ form: "dotted", a: "DBMS_OUTPUT", b: "PUT_LINE", call: true }),
    );
    // A declared name is not a reference to itself.
    expect(rec.refs.some((r) => r.a === "ARCHIVE_TAX")).toBe(false);
  });
});

describe("CREATE FUNCTION (Procedures/F_GET_MGR_VALUE.sql)", () => {
  const { rec } = parseFixture("Procedures/F_GET_MGR_VALUE.sql");

  it("reads the header and a %TYPE reference", () => {
    expect(rec.def1("function", "F_GET_MGR_VALUE").attrs).toMatchObject({
      qualified_name: "F_GET_MGR_VALUE",
      visibility: "standalone",
      return_type: "VARCHAR2",
      parameters: ["SVALUIDEN IN VARCHAR2", "DDATEOPER IN DATE"],
      signature: "(IN VARCHAR2, IN DATE) RETURN VARCHAR2",
    });
    expect(rec.refs).toContainEqual(expect.objectContaining({ form: "type_ref", a: "VALU2MGR", b: "MGR_IDEN" }));
  });
});

describe("CREATE TRIGGER (Triggers/payt_mod_branch.trg)", () => {
  const { rec } = parseFixture("Triggers/payt_mod_branch.trg");

  it("reads the table, timing and events, and the names of its body", () => {
    expect(rec.def1("trigger", "PAYT_MOD_BRANCH").attrs).toMatchObject({
      table_name: "BRANCH",
      timing: "after",
      events: ["update"],
      for_each_row: true,
    });
    expect(rec.refs).toContainEqual(expect.objectContaining({ form: "column", a: "BRANCH", b: "BRANCH_FORMAT_VIR" }));
    expect(rec.refs).toContainEqual(expect.objectContaining({ form: "rel", a: "PAYT", usage: "update" }));
    expect(rec.refs).toContainEqual(
      expect.objectContaining({ form: "column", a: "PAYT", b: "CNTRY_INDI_SEPA", usage: "update" }),
    );
    expect(rec.refs).toContainEqual(
      expect.objectContaining({ form: "column", a: "CNTRY", b: "CNTRY_INDI_SEPA", usage: "select" }),
    );
  });
});

describe("CREATE TYPE, a helper procedure and SQL*Plus EXECUTE (Types/ADDRESS_SPLIT.sql)", () => {
  const { rec } = parseFixture("Types/ADDRESS_SPLIT.sql");

  it("reads object and collection types, the procedure, its call and its drop", () => {
    expect(rec.def1("object_type", "ADDRESS_SPLIT").attrs).toEqual({
      type_kind: "object",
      attribute_names: ["BSPLITTABLE", "NSTREETNUM", "SSUFFIX", "SSTREETTYPE", "SSTREETNAME", "SREST"],
    });
    expect(rec.def1("object_type", "ADDRESS_SPLIT_TAB").attrs).toEqual({
      type_kind: "nested_table",
      element_type: "ADDRESS_SPLIT",
    });
    expect(rec.def1("procedure", "DROP_ADDRESS_SPLIT")).toBeDefined();
    expect(rec.refs).toContainEqual(
      expect.objectContaining({ form: "call", a: "DROP_ADDRESS_SPLIT", source: { file: true } }),
    );
    expect(rec.touches).toContainEqual(
      expect.objectContaining({ operation: "drop", kindHint: "procedure", name: "DROP_ADDRESS_SPLIT" }),
    );
    expect(rec.refs).toContainEqual(expect.objectContaining({ form: "type_name", a: "ADDRESS_SPLIT" }));
  });
});

describe("DBMS_SCHEDULER (Scheduler/create_scheduler_UpdateManagerId.sql)", () => {
  const { rec } = parseFixture("Scheduler/create_scheduler_UpdateManagerId.sql");

  it("reads the job, its program and the routine the program runs", () => {
    const job = rec.def1("scheduler_job", "UPD_MGR_ID");
    expect(job.attrs).toMatchObject({
      program_name: "PROG_UPD_MGR_ID",
      program_type: "PLSQL_BLOCK",
      repeat_interval: "FREQ=DAILY;BYHOUR=00;BYMINUTE=00;",
      enabled: true,
    });
    expect(rec.refs).toContainEqual(
      expect.objectContaining({ form: "call", a: "UPDATEMANAGERID", source: { def: job.id } }),
    );
    expect(rec.refs).toContainEqual(
      expect.objectContaining({ form: "rel", a: "DBA_SCHEDULER_JOBS", source: { file: true } }),
    );
  });
});

describe("a migration script (Scripts/UpdateVersion/V27_1_init.sql)", () => {
  const { rec, outcomes } = parseFixture("Scripts/UpdateVersion/V27_1_init.sql");

  it("reads ALTER TABLE ADD columns, touches, includes and statements whose ';' is missing", () => {
    expect(outcomes.every((o) => o.status === "parsed")).toBe(true);
    expect(rec.columns).toContainEqual(
      expect.objectContaining({
        table: "ISSU",
        name: "ISSU_INDI_CERT_BKA",
        definedBy: "alter_table",
        attrs: expect.objectContaining({ default_value: "'N'" }),
      }),
    );
    expect(rec.touches).toContainEqual(
      expect.objectContaining({ operation: "alter", kindHint: "table", name: "PAYT" }),
    );
    expect(rec.touches).toContainEqual(
      expect.objectContaining({ operation: "comment", name: "PAYT", column: "FBK_STAT_VALI" }),
    );
    expect(rec.includes.map((i) => i.asWritten)).toContain("$PILOT_BASE/Tables/proof.tab");
    expect(rec.def1("table", "SERV")).toBeDefined();
  });
});

describe("SQL*Plus includes (Sequences/creation_sequences.sql)", () => {
  const { rec, outcomes } = parseFixture("Sequences/creation_sequences.sql");

  it("reads START lines and reports a mistyped one as not understood", () => {
    expect(rec.includes[0]).toEqual({ asWritten: "sagr.sql", line: 7 });
    expect(outcomes).toEqual([expect.objectContaining({ status: "unparsed", line: 155 })]);
  });
});
