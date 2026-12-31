// What names read inside code may create: the pipeline on small synthetic schemas written to a temporary codebase.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DeltaItem, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, describe, expect, it } from "vitest";
import { openDelta, parseSchema } from "../src/pipeline.ts";

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

async function delta(files: Record<string, string>): Promise<DeltaItem[]> {
  const dir = mkdtempSync(join(tmpdir(), "kanopai-code-names-"));
  dirs.push(dir);
  for (const [path, text] of Object.entries(files)) {
    const abs = join(dir, "Bases", "Dev", path);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text, "latin1");
  }
  const r = parseSchema({
    app: "pilot",
    repo: "pilot",
    codebase: dir,
    schemaDir: "Bases/Dev",
    owner: "PILDBA",
    scratch: null,
    deltaFile: join(dir, "delta.ndjson"),
    onBehalfOf: null,
    now: new Date("2026-10-14T12:00:00Z"),
  });
  const d = await openDelta(r.deltaFile);
  const items: DeltaItem[] = [];
  for await (const item of d.items) items.push(item);
  return items;
}

const nodeKeys = (items: DeltaItem[]) =>
  items.filter((i): i is UpsertNodeItem => i.op === "upsert_node").map((i) => i.key);
const linksFrom = (items: DeltaItem[], type: string, source: string) =>
  items
    .filter(
      (i): i is UpsertLinkItem =>
        i.op === "upsert_link" && i.type === type && (i.source as { key: string }).key === source,
    )
    .map((i) => (i.target as { key: string }).key)
    .sort();

const COUR = `create table COUR (
  COUR_IDEN NUMBER(10) not null,
  COUR_DATE DATE,
  constraint PK_COUR primary key (COUR_IDEN)
);
`;

describe("pseudo-columns", () => {
  it("never become columns of the table that qualifies them (COUR.ROWID)", async () => {
    const items = await delta({
      "Tables/cour.tab": COUR,
      "Procedures/archiver_cours.sql": `CREATE OR REPLACE PROCEDURE ARCHIVER_COURS AS
  CURSOR c IS SELECT COUR.ROWID, COUR.COUR_IDEN, COUR.ORA_ROWSCN FROM COUR;
BEGIN
  FOR r IN c LOOP
    DELETE FROM COUR WHERE ROWID = r.ROWID;
  END LOOP;
END;
/
`,
    });
    const keys = nodeKeys(items);
    expect(keys.filter((k) => k.startsWith("column:COUR."))).toEqual([
      "column:COUR.COUR_DATE",
      "column:COUR.COUR_IDEN",
    ]);
    expect(linksFrom(items, "references", "procedure:ARCHIVER_COURS")).toEqual(["column:COUR.COUR_IDEN", "table:COUR"]);
  });
});

describe("a keyword where a name should be", () => {
  it("makes the statement a parse failure of its file, never an object keyed on the keyword", async () => {
    const items = await delta({
      "Tables/cour.tab": COUR,
      "Procedures/get_doublon.sql": `-- header comment
CREATE OR REPLACE PROCEDURE PROCEDURE GET_DOUBLON(
    nDeb NUMBER,
    nFin NUMBER)
AS
BEGIN
  UPDATE COUR SET COUR_DATE = SYSDATE WHERE COUR_IDEN BETWEEN nDeb AND nFin;
END;
/
`,
      "Packages/pkg.sql": `CREATE OR REPLACE PACKAGE PACKAGE PKG_X IS
  PROCEDURE P;
END;
/
`,
    });
    const keys = nodeKeys(items);
    expect(keys.filter((k) => /^(procedure|function|package):/.test(k))).toEqual([]);
    const file = items.find(
      (i): i is UpsertNodeItem => i.op === "upsert_node" && i.key === "file:Bases/Dev/Procedures/get_doublon.sql",
    );
    expect(file?.gap).toMatchObject({ reason: "parse_failure" });
    expect(file?.gap?.detail).toContain("line 2");
    expect(file?.gap?.detail).toContain("CREATE PROCEDURE PROCEDURE");
    const pkg = items.find(
      (i): i is UpsertNodeItem => i.op === "upsert_node" && i.key === "file:Bases/Dev/Packages/pkg.sql",
    );
    expect(pkg?.gap).toMatchObject({ reason: "parse_failure" });
  });
});

const TITU = `create table TITU (
  TITU_IDEN NUMBER(10) not null,
  TITU_NOM VARCHAR2(40),
  constraint PK_TITU primary key (TITU_IDEN)
);
`;

describe("TABLE.NAME read in code", () => {
  const files = {
    "Tables/titu.tab": TITU,
    "Procedures/a_lire_titu.sql": `CREATE OR REPLACE PROCEDURE A_LIRE_TITU(nTitu NUMBER) AS
  CURSOR curs IS SELECT TITU_IDEN AS NISSUIDEN, TITU_NOM FROM TITU;
  titu curs%rowtype;
  v NUMBER;
  v_nom TITU.TITU_NOM%TYPE;
BEGIN
  OPEN curs;
  FETCH curs INTO titu;
  v := titu.NISSUIDEN;
  SELECT TITU.TITU_AUTRE, TITU.TITU_TARD INTO v, v FROM TITU WHERE TITU_IDEN = nTitu;
  FOR rec IN (SELECT TITU_NOM FROM TITU) LOOP
    v := rec.NACTIIDEN;
  END LOOP;
  CLOSE curs;
END;
/
`,
    "Procedures/b_maj_titu.sql": `CREATE OR REPLACE PROCEDURE B_MAJ_TITU(nTitu NUMBER) AS
  v_tard TITU.TITU_TARD%TYPE;
BEGIN
  UPDATE TITU SET TITU_MAJ = 1 WHERE TITU_IDEN = nTitu;
  INSERT INTO TITU (TITU_IDEN, TITU_CREE) VALUES (nTitu, 1);
END;
/
`,
    "Procedures/c_record.sql": `CREATE OR REPLACE PROCEDURE C_RECORD AS
  CURSOR curs IS SELECT 1 AS NISSUIDEN FROM DUAL;
  titu curs%rowtype;
  v NUMBER;
BEGIN
  OPEN curs;
  FETCH curs INTO titu;
  v := titu.NISSUIDEN;
  INSERT INTO LOGS_X VALUES (titu.NISSUIDEN);
  CLOSE curs;
END;
/
`,
    "Views/vtitu.sql": `CREATE OR REPLACE VIEW VTITU AS SELECT TITU.TITU_IDEN, TITU.TITU_FANTOME FROM TITU;
`,
  };

  it("makes a missing column only from a %TYPE, an INSERT column list or an UPDATE SET list", async () => {
    const items = await delta(files);
    const missing = items
      .filter((i): i is UpsertNodeItem => i.op === "upsert_node" && i.type === "column" && i.gap !== undefined)
      .map((i) => i.key)
      .sort();
    expect(missing).toEqual(["column:TITU.TITU_CREE", "column:TITU.TITU_MAJ", "column:TITU.TITU_TARD"]);
  });

  it("links any other TABLE.NAME to a known column or to the relation, and skips names of local records", async () => {
    const items = await delta(files);
    expect(linksFrom(items, "references", "procedure:A_LIRE_TITU")).toEqual([
      "column:TITU.TITU_IDEN",
      "column:TITU.TITU_NOM",
      // declared by the %TYPE of B_MAJ_TITU, read after this file
      "column:TITU.TITU_TARD",
      "table:TITU",
    ]);
    expect(linksFrom(items, "references", "procedure:C_RECORD")).toEqual(["undefined:LOGS_X"]);
    expect(linksFrom(items, "derived_column", "column:VTITU.TITU_FANTOME")).toEqual([]);
    expect(linksFrom(items, "derived_column", "column:VTITU.TITU_IDEN")).toEqual(["column:TITU.TITU_IDEN"]);
  });
});

describe("a procedure call statement to a routine the DDL lacks", () => {
  it("becomes an undefined routine with a call reference; a built-in in an expression names nothing", async () => {
    const items = await delta({
      "Tables/COUR.sql": COUR,
      "Procedures/SPCLOSE.sql": `create or replace procedure SPCLOSE(p_iden in number) is
  v_count number;
begin
  select count(*) into v_count from COUR where COUR_IDEN = p_iden;
  if v_count > 0 then
    SPNOTIFY_012(p_iden);
  end if;
  SPREFRESH;
end;
/
`,
    });
    expect(linksFrom(items, "references", "procedure:SPCLOSE")).toEqual([
      "column:COUR.COUR_IDEN",
      "table:COUR",
      "undefined:SPNOTIFY_012",
      "undefined:SPREFRESH",
    ]);
    expect(nodeKeys(items).filter((k) => k.startsWith("undefined:"))).toEqual([
      "undefined:SPNOTIFY_012",
      "undefined:SPREFRESH",
    ]);
    const call = items.find(
      (i): i is UpsertLinkItem =>
        i.op === "upsert_link" &&
        i.type === "references" &&
        (i.target as { key: string }).key === "undefined:SPNOTIFY_012",
    );
    expect(call?.attributes).toMatchObject({ usages: ["call"], occurrences: 1 });
    expect(call?.gap).toMatchObject({ reason: "unresolved_target" });
  });
});
