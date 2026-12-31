// The lexical readers on synthetic sources written in the pilot formats (Pro*C, C++, headers, JPA).
import { describe, expect, it } from "vitest";
import { readConstHeader, readDbHeader, readHostStructHeader, readPrototypes } from "../src/headers.ts";
import { defaultColumnNames, readJpa } from "../src/jpa.ts";
import { execSqlStatements, groupLine, literalGroups, readSource, topLevelFunctions } from "../src/source.ts";
import { endsOpen, hasPlaceholder, isStatement, looksLikeSql, sqlNames } from "../src/sql.ts";

const names = (text: string, fragment?: boolean) =>
  sqlNames(text, fragment).map((n) => `${n.form}:${n.a}${n.b ? `.${n.b}` : ""}/${n.usage}`);

describe("readSource", () => {
  it("blanks comments, keeps lines, and reads literals with escapes, splices and raw strings", () => {
    const text = 'int a; // l\'adresse "x"\n/* SELECT * FROM X */ s = "A \\"b\\" \\\nc";\nq = R"(FROM t\n WHERE 1)";\n';
    const src = readSource(text, "cpp");
    expect(src.code.length).toBe(text.length);
    expect(src.code).not.toContain("adresse");
    expect(src.code).not.toContain("SELECT");
    expect(src.literals.map((l) => [l.value, l.line, l.raw])).toEqual([
      ['A "b" c', 2, false],
      ["FROM t\n WHERE 1", 4, true],
    ]);
  });

  it("groups adjacent literals and Java concatenations, and maps offsets back to lines", () => {
    const src = readSource('x("SELECT a "\n  "FROM PAYT ");\ny = "WHERE " + id + " AND b";', "java");
    const groups = literalGroups(src, "java");
    expect(groups.map((g) => [g.value, g.concatenated])).toEqual([
      ["SELECT a FROM PAYT ", false],
      ["WHERE ", true],
      [" AND b", true],
    ]);
    expect(groupLine(groups[0] as never, 10)).toBe(2);
  });

  it("marks literals that are annotation arguments", () => {
    const src = readSource('@NamedQuery(name="P.findAll", query="SELECT p FROM Cntry p")\nclass P {}', "java");
    expect(literalGroups(src, "java").every((g) => g.inAnnotation)).toBe(true);
  });
});

describe("EXEC SQL and functions of a Pro*C file", () => {
  const pc = [
    "EXEC SQL BEGIN DECLARE SECTION;",
    "static SI_branch sHost;",
    "EXEC SQL END DECLARE SECTION;",
    "int PCBRANCHUpdate(SI_branch &rSource)",
    "{",
    "\tEXEC SQL UPDATE BRANCH SET",
    "\t\tbranch_iden = :sHost.branch_iden:sHost.i_branch_iden, // a comment; with a semicolon",
    "\t\tbranch_libe = 'a;b'",
    "\tWHERE branch_iden = :rHostCle.branch_iden;",
    "\tif (x) { return 1; }",
    "\treturn 0;",
    "}",
    "int PCBRANCHRun()",
    "{",
    "\texec sql EXECUTE BEGIN PKG_PIL.MAJ(:a); END; END-EXEC;",
    '\tstrcpy(c, "EXEC SQL is not here");',
    "\treturn 0;",
    "}",
  ].join("\n");
  const src = readSource(pc, "proc");

  it("finds statements up to their ';' outside comments and quotes, and EXECUTE blocks up to END-EXEC", () => {
    const stmts = execSqlStatements(src);
    expect(stmts.map((s) => [s.verb, s.line, s.endLine])).toEqual([
      ["BEGIN", 1, 1],
      ["END", 3, 3],
      ["UPDATE", 6, 9],
      ["EXECUTE", 15, 15],
    ]);
    expect(stmts[3]?.text).toContain("PKG_PIL.MAJ");
  });

  it("finds the functions defined at top level with their line ranges", () => {
    expect(topLevelFunctions(src)).toEqual([
      { name: "PCBRANCHUpdate", line: 4, endLine: 12 },
      { name: "PCBRANCHRun", line: 13, endLine: 18 },
    ]);
  });
});

describe("SQL names", () => {
  it("reads relations, SET columns and unqualified columns of a one-relation statement, not host variables", () => {
    expect(names("UPDATE BRANCH SET branch_iden = :h.branch_iden:h.i WHERE branch_cle = :k.x", false)).toEqual([
      "rel:BRANCH/update",
      "column:BRANCH.BRANCH_IDEN/update",
      "implicit_column:BRANCH.BRANCH_CLE/select",
    ]);
  });

  it("reads an array INSERT and a cursor declaration as statements", () => {
    expect(names("FOR :n INSERT INTO MVMT (MVMT_IDEN) VALUES (:t.x)", false)).toEqual([
      "rel:MVMT/insert",
      "column:MVMT.MVMT_IDEN/insert",
    ]);
    expect(names("DECLARE c CURSOR FOR SELECT p.PAYT_MONT FROM PAYT p", false)).toEqual([
      "rel:PAYT/select",
      "column:PAYT.PAYT_MONT/select",
    ]);
  });

  it("reads a fragment inside a pseudo statement, and keeps CTE names local", () => {
    expect(names("FROM rest ")).toEqual(["rel:REST/select"]);
    expect(names("WITH t AS (SELECT a FROM TITU), u AS (SELECT a FROM t) SELECT * FROM u")).toEqual([
      "rel:TITU/select",
      "implicit_column:TITU.A/select",
    ]);
  });

  it("classifies texts", () => {
    expect(looksLikeSql("Pick a date from the list")).toBe(false);
    expect(looksLikeSql(" AND x IN (SELECT a FROM T)")).toBe(true);
    expect(looksLikeSql("DELETE FROM OPER WHERE a = :1")).toBe(true);
    expect(looksLikeSql("DELETE OPER WHERE a = :1")).toBe(true);
    expect(looksLikeSql("DELETE OPER o WHERE o.a = :1")).toBe(true);
    // Messages, not statements: a DELETE without FROM needs a WHERE after the table.
    expect(looksLikeSql("DELETE USER SUCCESS")).toBe(false);
    expect(looksLikeSql("Delete success")).toBe(false);
    expect(looksLikeSql("Delete failed, Reason unKnown with this routeId")).toBe(false);
    expect(looksLikeSql("Delete trip:")).toBe(false);
    expect(isStatement("  (SELECT 1 FROM DUAL)")).toBe(true);
    expect(isStatement("WHERE a = 1")).toBe(false);
    expect(hasPlaceholder("SEC_ID = '%s' AND n = %ld")).toBe(true);
    expect(hasPlaceholder("x LIKE 'A%'")).toBe(false);
    expect(endsOpen("SELECT a FROM BRANCH WHERE ")).toBe(true);
    expect(endsOpen("SELECT a FROM BRANCH")).toBe(false);
  });
});

describe("headers", () => {
  it("CONST_<table>.h: the table of its comment, then of its file name; LGMAX_ and DCMAX_ constants", () => {
    const h = readConstHeader(
      "Tab/Tab/CONST_payt.h",
      "// Table PAYT :\n#ifndef _CONST_PAYT\n#define _CONST_PAYT\n\t#define  LGMAX_PAYT_MONT   18\n#define DCMAX_PAYT_MONT 6\n#define FLG_X 1\n#endif\n",
    );
    expect(h.relations).toEqual(["PAYT"]);
    expect(h.constants.map((c) => [c.name, c.role, c.columns[0], c.value, c.line])).toEqual([
      ["LGMAX_PAYT_MONT", "max_length", "PAYT_MONT", "18", 4],
      ["DCMAX_PAYT_MONT", "other", "PAYT_MONT", "6", 5],
    ]);
    expect(h.ignored).toBe(1);
  });

  it("DB<Table>.h: TABLE_, CLE_ key columns and the NTUPLE enum", () => {
    const h = readDbHeader(
      [
        "#pragma once",
        '#define TABLE_BRANCH "BRANCH"',
        'constexpr const char* CLE_BRANCH = R"(branch_iden,',
        'branch_cle)";',
        "enum class NTUPLE_BRANCH : int{branch_iden = 1,",
        "branch_montant_seuil_CRI = 2,",
        "branch_rowid = 3",
        "};",
      ].join("\n"),
    );
    expect(h.relation).toMatchObject({ name: "TABLE_BRANCH", value: "BRANCH", line: 2 });
    expect(h.keys.map((k) => [k.name, k.columns, k.line])).toEqual([["CLE_BRANCH", ["BRANCH_IDEN", "BRANCH_CLE"], 3]]);
    expect(h.enums[0]?.relation).toBe("BRANCH");
    expect(h.enums[0]?.members).toEqual([
      { name: "branch_iden", line: 5 },
      { name: "branch_montant_seuil_CRI", line: 6 },
      { name: "branch_rowid", line: 7 },
    ]);
  });

  it("SI_<table>.h: the row and key structures of its table", () => {
    const h = readHostStructHeader(
      "Tab/Tab/SI_payt.h",
      "/* Table PAYT : */\ntypedef struct\n { double payt_iden; } SI_payt;\ntypedef struct { int x; } SI_payt_export_so;\ntypedef struct { double payt_iden; } SC_payt;\n",
    );
    expect(h.relations).toEqual(["PAYT"]);
    expect(h.structs).toEqual([
      { name: "SI_payt", line: 3 },
      { name: "SC_payt", line: 5 },
    ]);
  });
});

describe("JPA entities", () => {
  it("reads @Table, @Column, @JoinColumn, @Id, default fields and embedded ids, not static or transient fields", () => {
    const java = [
      "package com.pilot.donnees.entity;",
      "@Entity",
      '@Table(name = "JOBQ", schema = "PILDBA")',
      '@NamedQuery(name="Jobq.findAll", query="SELECT a FROM Jobq a")',
      "public class Jobq implements Serializable {",
      "\tprivate static final long serialVersionUID = 1L;",
      "\t@Id",
      '\t@Column(name="JOBQ_IDEN")',
      "\tprivate long jobqIden;",
      "\t@ManyToOne",
      '\t@JoinColumn(name="FUNC_IDEN")',
      "\tprivate Func func;",
      "\tprivate String jobqStat;",
      "\t@Transient private String tmp;",
      "\t@EmbeddedId private JobqPK id;",
      "\tpublic long getJobqIden() { return this.jobqIden; }",
      "}",
    ].join("\n");
    const [c] = readJpa(java);
    expect(c).toMatchObject({ name: "Jobq", kind: "entity", table: "JOBQ", tableSchema: "PILDBA", line: 5 });
    expect(c?.fields.map((f) => [f.name, f.column, f.annotation, f.line, f.embeddedType])).toEqual([
      ["jobqIden", "JOBQ_IDEN", "Column", 9, null],
      ["func", "FUNC_IDEN", "JoinColumn", 12, null],
      ["jobqStat", null, "default", 13, null],
      ["id", null, "default", 15, "JobqPK"],
    ]);
    expect(defaultColumnNames("jobqStat")).toEqual(["JOBQSTAT", "JOBQ_STAT"]);
  });
});

describe("header prototypes", () => {
  it("are the free functions a header declares, not methods, calls or macros", () => {
    const text = [
      "// int PCXCommented(int);",
      "   int PCBRANCHUpdate(SI_branch&);",
      "   void PCBRANCHInitArray(SAI_branch&, int);",
      "#define PCBRANCHMacro(a) (a)",
      "class CBatch {",
      "  void InitStruct();",
      "  int Run() { return PCBRANCHCount(n); }",
      "};",
      'extern "C" {',
      "  long PCBRANCHNombre(int&);",
      "}",
    ].join("\n");
    expect([...readPrototypes(text)]).toEqual([
      ["PCBRANCHUpdate", 2],
      ["PCBRANCHInitArray", 3],
      ["PCBRANCHNombre", 10],
    ]);
  });
});
