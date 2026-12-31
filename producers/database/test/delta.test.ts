// The whole pipeline on the synthetic fixture files: read, resolve, write the NDJSON delta, then check it with the
// kernel's own validation against the database ontology.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDelta, type ParseResult, parseSchema } from "../src/pipeline.ts";
import { checkDelta } from "./ontology-check.ts";
import { FIXTURES } from "./recorder.ts";

let dir: string;
let result: ParseResult;
let header: SubmissionHeader;
const items: DeltaItem[] = [];

const node = (key: string) => items.find((i): i is UpsertNodeItem => i.op === "upsert_node" && i.key === key);
const links = (type: string, source?: string, target?: string) =>
  items.filter(
    (i): i is UpsertLinkItem =>
      i.op === "upsert_link" &&
      i.type === type &&
      (source === undefined || (i.source as { key: string }).key === source) &&
      (target === undefined || (i.target as { key: string }).key === target),
  );

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "kanopai-database-"));
  result = parseSchema({
    app: "pilot",
    repo: "pilot",
    codebase: FIXTURES,
    schemaDir: "Bases/Dev",
    owner: "PILDBA",
    scratch: null,
    deltaFile: join(dir, "delta.ndjson"),
    onBehalfOf: null,
    now: new Date("2026-10-14T12:00:00Z"),
  });
  const d = await openDelta(result.deltaFile);
  header = d.header;
  for await (const item of d.items) items.push(item);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the delta of the fixtures", () => {
  it("passes the kernel's validation, with unique keys and endpoints that exist", () => {
    const r = checkDelta(header, items);
    expect(r).toEqual({ errors: [], warnings: 0, duplicateKeys: [], missingEndpoints: [], endpointErrors: [] });
    expect(items).toHaveLength(result.counts.items);
  });

  it("replaces the whole graph and cites one tool and one inference evidence", () => {
    expect(header).toMatchObject({
      graph: "database/pilot",
      ontology: "database@1.1.0",
      scope: ["application:pilot", "repository:pilot"],
      replace_scope: "graph",
      keep_contributions: true,
      perimeter: { coverage: "complete" },
      tool: { name: "kanopai-ddl", version: "0.1.0" },
    });
    expect(header.evidence_catalog?.ddl).toMatchObject({
      family: "tool",
      target: { uri: expect.stringMatching(/^kanopai-ddl:[0-9a-f]{16}-20261014T120000Z\?rev=sha256:[0-9a-f]{64}$/) },
    });
    expect(header.evidence_catalog?.names).toMatchObject({
      family: "inference",
      target: { uri: expect.stringMatching(/#name-resolution$/) },
    });
    expect(result.counts.evidence).toEqual({ ddl: expect.any(Number), names: expect.any(Number) });
  });

  it("holds the schema, its tables with their columns, comments and keys", () => {
    expect(node("schema:PILDBA")?.attributes).toEqual({ name: "PILDBA", is_public: false });
    expect(node("table:CNTRY")?.attributes).toMatchObject({
      primary_key_columns: ["CNTRY_IDEN"],
      source_file: "Bases/Dev/Tables/cntry.tab",
    });
    expect(node("column:CNTRY.CNTRY_IDEN")?.attributes).toMatchObject({
      in_primary_key: true,
      nullable: false,
      data_type: "VARCHAR2",
      position: 1,
    });
    expect(links("contains", "schema:PILDBA", "table:CNTRY")).toHaveLength(1);
    expect(links("contains", "table:CNTRY", "column:CNTRY.CNTRY_IDEN")).toHaveLength(1);
    expect(links("defines", "file:Bases/Dev/Tables/cntry.tab", "column:CNTRY.CNTRY_IDEN")[0]?.attributes).toMatchObject(
      {
        statement: "create table",
      },
    );
  });

  it("declares a column named by a comment but defined nowhere as missing_source, with its comment", () => {
    expect(node("column:CNTRY.CNTRY_INDI_SEPA")).toMatchObject({
      attributes: { defined_by: "none", comment: "Indicateur d'appartenance à la zone SEPA" },
      gap: { reason: "missing_source" },
    });
  });

  it("defines the columns an ALTER TABLE ADD adds, on a table created in no file read", () => {
    expect(node("table:ISSU")?.gap?.reason).toBe("missing_source");
    expect(node("column:ISSU.ISSU_INDI_CERT_BKA")).toMatchObject({
      attributes: { defined_by: "alter_table", source_file: "Bases/Dev/Scripts/UpdateVersion/V27_1_init.sql" },
    });
    expect(node("column:ISSU.ISSU_INDI_CERT_BKA")?.gap).toBeUndefined();
    expect(links("touches", "file:Bases/Dev/Scripts/UpdateVersion/V27_1_init.sql", "table:ISSU")[0]).toMatchObject({
      attributes: { operations: ["alter"], occurrences: 2 },
      gap: { reason: "missing_source" },
    });
  });

  it("keys package members and links the body to its spec", () => {
    expect(node("procedure:ARCHIVERESTORETAX.ARCHIVE_TAX")?.attributes).toMatchObject({
      visibility: "public",
      defined_in_body: true,
      signature: "(IN INTEGER)",
      package_name: "ARCHIVERESTORETAX",
    });
    expect(node("procedure:ARCHIVE_TAX")?.attributes).toMatchObject({ visibility: "standalone" });
    expect(links("implements_package", "package_body:ARCHIVERESTORETAX", "package:ARCHIVERESTORETAX")).toHaveLength(1);
    expect(links("contains", "package:ARCHIVERESTORETAX", "procedure:ARCHIVERESTORETAX.ARCHIVE_TAX")).toHaveLength(1);
  });

  it("turns names found in code into references with inference evidence", () => {
    const fromTrigger = links("references", "trigger:PAYT_MOD_BRANCH");
    expect(fromTrigger.every((l) => (l.evidence[0] as { ref: string }).ref === "names")).toBe(true);
    expect(links("references", "trigger:PAYT_MOD_BRANCH", "column:PAYT.CNTRY_INDI_SEPA")[0]?.attributes).toMatchObject({
      usages: ["select", "update"],
      sites: ["Bases/Dev/Triggers/payt_mod_branch.trg:7", "Bases/Dev/Triggers/payt_mod_branch.trg:10"],
    });
    expect(links("references", "trigger:PAYT_MOD_BRANCH", "column:CNTRY.CNTRY_INDI_SEPA")[0]?.gap?.reason).toBe(
      "missing_source",
    );
    expect(links("references", "trigger:PAYT_MOD_BRANCH", "column:BRANCH.BRANCH_FORMAT_VIR")).toHaveLength(1);
    expect(links("references", "procedure:ARCHIVERESTORETAX.ARCHIVE_TAX", "column:FISC.FISC_EXER")).toHaveLength(1);
    expect(links("trigger_on", "trigger:PAYT_MOD_BRANCH", "table:BRANCH")).toHaveLength(1);
  });

  it("declares names defined nowhere as undefined objects: unresolved here, external for Oracle's own", () => {
    expect(node("undefined:VALU2MGR")).toMatchObject({
      attributes: { expected_kinds: ["synonym", "table", "view"], referenced_columns: ["MGR_IDEN"] },
      gap: { reason: "unresolved_target" },
    });
    expect(node("undefined:DBMS_OUTPUT")?.gap?.reason).toBe("external_dependency");
    expect(
      links("references", "procedure:ARCHIVERESTORETAX.ARCHIVE_TAX", "undefined:DBMS_OUTPUT")[0]?.gap?.reason,
    ).toBe("external_dependency");
  });

  it("reads indexes, sequences, types, synonyms and scheduler jobs", () => {
    expect(links("indexes", "index:PK_PAYT", "table:PAYT")).toHaveLength(1);
    expect(links("indexes_column", "index:PK_PAYT", "column:PAYT.PAYT_IDEN")[0]?.attributes).toEqual({ position: 1 });
    expect(node("sequence:SPAYT")?.attributes).toMatchObject({ cache: 0 });
    expect(node("object_type:ADDRESS_SPLIT_TAB")?.attributes).toMatchObject({ type_kind: "nested_table" });
    expect(links("contains", "schema:PUBLIC", "synonym:PUBLIC.UPDREVIEW")).toHaveLength(1);
    expect(links("synonym_for", "synonym:PUBLIC.UPDREVIEW", "undefined:UPDREVIEW")[0]?.gap?.reason).toBe(
      "unresolved_target",
    );
    expect(node("scheduler_job:UPD_MGR_ID")?.attributes).toMatchObject({
      program_type: "PLSQL_BLOCK",
      enabled: true,
    });
  });

  it("derives view columns and infers foreign keys from the naming convention", () => {
    expect(links("derived_column", "column:VPAYT.PAYT_IDEN", "column:PAYT.PAYT_IDEN")).toHaveLength(1);
    expect(links("column_references", "column:PAYT.CNTRY_IDEN", "column:CNTRY.CNTRY_IDEN")[0]).toMatchObject({
      attributes: { basis: "naming_convention" },
      evidence: [{ ref: "names" }],
    });
  });

  it("records a second CREATE as a touch, and resolves or declares the files a script starts", () => {
    expect(links("touches", "file:Bases/Dev/Tables/spayt.tab", "view:VPAYT")[0]?.attributes).toMatchObject({
      operations: ["create"],
    });
    expect(
      links("includes", "file:Bases/Dev/Sequences/creation_sequences.sql", "file:Bases/Dev/Sequences/spayt.sql"),
    ).toHaveLength(1);
    expect(node("file:Bases/Dev/Sequences/sagr.sql")?.gap?.reason).toBe("missing_source");
    expect(
      links("includes", "file:Bases/Dev/Sequences/creation_sequences.sql", "file:Bases/Dev/Sequences/sagr.sql")[0]?.gap
        ?.reason,
    ).toBe("missing_source");
  });

  it("declares a file with a statement not understood as parse_failure, and a shell script as unsupported_format", () => {
    expect(node("file:Bases/Dev/Tables/natu.tab")).toMatchObject({
      attributes: { encoding: "iso-8859-1", statements: 4, unparsed_statements: 1, header_dbms: "ORACLE Version 7.x" },
      gap: { reason: "parse_failure", detail: expect.stringContaining("line 10") },
    });
    expect(node("table:NATU")?.attributes).toMatchObject({ primary_key_name: "PK_NATU" });
    expect(node("file:Bases/Dev/Triggers/dos2unix_trg.sh")?.gap?.reason).toBe("unsupported_format");
    expect(node("file:Bases/Dev/Packages/archiverestoretax.sql")?.attributes).toMatchObject({
      encoding: "utf-8",
    });
  });

  it("counts items by type and gap reason for the dry run", () => {
    const c = result.counts;
    expect(Object.values(c.nodes).reduce((a, b) => a + b, 0) + Object.values(c.links).reduce((a, b) => a + b, 0)).toBe(
      c.items,
    );
    expect(c.nodes.table).toBe(12);
    expect(c.gaps).toMatchObject({ parse_failure: 2, unsupported_format: 1 });
    expect(result.read).toMatchObject({ files: 21, sqlFiles: 20, failedFiles: 2, unsupportedFiles: 1 });
  });
});

describe("a folder with no DDL", () => {
  it("is one unsupported_format gap for the folder, with the count by extension, and the delta stays valid", async () => {
    const code = mkdtempSync(join(tmpdir(), "kanopai-database-noddl-"));
    try {
      for (const f of ["a.xml", "b.xml", "c.java", "README"]) writeFileSync(join(code, f), "<x/>\n");
      const r = parseSchema({
        app: "pilot",
        repo: "pilot",
        codebase: code,
        schemaDir: ".",
        owner: "PILDBA",
        scratch: null,
        deltaFile: join(code, "delta.ndjson"),
        onBehalfOf: null,
        now: new Date("2026-10-14T12:00:00Z"),
      });
      const d = await openDelta(r.deltaFile);
      const all: DeltaItem[] = [];
      for await (const item of d.items) all.push(item);
      const gaps = all.filter((i): i is UpsertNodeItem => i.op === "upsert_node" && i.gap !== undefined);
      expect(gaps).toHaveLength(1);
      expect(gaps[0]?.key).toBe("file:./");
      expect(gaps[0]?.gap?.detail).toContain("4 files not read (.xml 2, (none) 1, .java 1)");
      expect(r.read).toMatchObject({ files: 4, sqlFiles: 0, unsupportedFiles: 4 });
      expect(checkDelta(d.header, all).errors).toEqual([]);
    } finally {
      rmSync(code, { recursive: true, force: true });
    }
  });
});
