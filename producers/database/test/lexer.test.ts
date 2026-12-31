// Tokenizer and statement splitter: the SQL*Plus rules pilot scripts rely on.
import { describe, expect, it } from "vitest";
import { tokenize } from "../src/lexer.ts";
import { type ScriptUnit, splitScript, sqlPlusCommand } from "../src/split.ts";
import { decode } from "../src/text.ts";

const heads = (units: ScriptUnit[]) =>
  units.map((u) =>
    u.kind === "sqlplus"
      ? `${u.command} ${u.args}`
      : `${u.plsql ? "plsql" : "sql"}:${u.end}:${u.tokens
          .slice(0, 3)
          .map((t) => t.value)
          .join(" ")}`,
  );

describe("tokenize", () => {
  it("skips comments, unescapes strings and keeps quoted identifiers", () => {
    const t = tokenize(`-- a comment\nSELECT 'd''un' /* block\n comment */, "PILDBA"."Pays", q'[it's]' FROM dual;`);
    expect(t.map((x) => [x.type, x.value])).toEqual([
      ["word", "SELECT"],
      ["string", "d'un"],
      ["op", ","],
      ["qident", "PILDBA"],
      ["op", "."],
      ["qident", "Pays"],
      ["op", ","],
      ["string", "it's"],
      ["word", "FROM"],
      ["word", "DUAL"],
      ["op", ";"],
    ]);
    expect(t[0]?.line).toBe(2);
    expect(t[3]?.line).toBe(3);
  });

  it("reads binds, substitution variables, two-character operators and the slash line", () => {
    const t = tokenize("x := :NEW.a || &&schema..t\n  /\n/ 24");
    expect(t.map((x) => `${x.type}:${x.value}`)).toEqual([
      "word:X",
      "op::=",
      "bind:NEW",
      "op:.",
      "word:A",
      "op:||",
      "subst:SCHEMA",
      "op:.",
      "word:T",
      "slash:/",
      "op:/",
      "number:24",
    ]);
  });
});

describe("sqlPlusCommand", () => {
  it("recognizes commands and their abbreviations, not SQL", () => {
    expect(sqlPlusCommand("prompt 'vacti.tab'")).toEqual({ command: "PROMPT", args: "'vacti.tab'" });
    expect(sqlPlusCommand("start $PILOT_BASE/Tables/vacti.tab")?.command).toBe("START");
    expect(sqlPlusCommand("@@other.sql")).toEqual({ command: "@@", args: "other.sql" });
    expect(sqlPlusCommand("exec PKG.P(1);")).toEqual({ command: "EXECUTE", args: "PKG.P(1)" });
    expect(sqlPlusCommand("set serveroutput on")?.command).toBe("SET");
    expect(sqlPlusCommand("SET TRANSACTION READ ONLY")).toBeNull();
    expect(sqlPlusCommand("DELETE FROM CNTRY")).toBeNull();
    expect(sqlPlusCommand("start_date := 1")).toBeNull();
    expect(sqlPlusCommand("start.snotif.sql")).toBeNull();
  });
});

describe("splitScript", () => {
  it("ends SQL at ';' or '/', PL/SQL units at '/' only, and type specs at ';'", () => {
    const text = [
      "prompt x",
      "create table A (B number)",
      "/",
      "comment on column A.B is 'b';",
      "/",
      "CREATE OR REPLACE PACKAGE P IS",
      "  PROCEDURE Q;",
      "END P;",
      "/",
      "CREATE TYPE T AS TABLE OF NUMBER;",
      "begin P.Q; end;",
      "/",
    ].join("\n");
    expect(heads([...splitScript(text)])).toEqual([
      "PROMPT x",
      "sql:slash:CREATE TABLE A",
      "sql:semicolon:COMMENT ON COLUMN",
      "plsql:slash:CREATE OR REPLACE",
      "sql:semicolon:CREATE TYPE T",
      "plsql:slash:BEGIN P .",
    ]);
  });

  it("starts a new statement where a ';' was forgotten, but not inside ALTER TABLE", () => {
    const text = [
      "alter table ISSU add ISSU_INDI_CERT_BKA VARCHAR2(1) default 'N'",
      "",
      "comment on column ISSU.ISSU_INDI_CERT_BKA is 'x'",
      "ALTER TABLE ENGA",
      "RENAME COLUMN MVT_ID TO FLUX_IDEN;",
    ].join("\n");
    expect(heads([...splitScript(text)])).toEqual([
      "sql:recovery:ALTER TABLE ISSU",
      "sql:recovery:COMMENT ON COLUMN",
      "sql:semicolon:ALTER TABLE ENGA",
    ]);
  });
});

describe("decode", () => {
  it("reads strict UTF-8 as UTF-8 and anything else as Latin-1", () => {
    expect(decode(Buffer.from("Libellé", "utf8"))).toEqual({ text: "Libellé", encoding: "utf-8" });
    expect(decode(Buffer.from("Libellé", "latin1"))).toEqual({ text: "Libellé", encoding: "iso-8859-1" });
  });
});
