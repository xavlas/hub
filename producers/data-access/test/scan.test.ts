// The whole scan on a synthetic codebase: findings, the delta it writes, and that delta checked by the kernel.
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { scanToDelta } from "../src/pipeline.ts";
import { checkDelta, databaseIndex, technicalIndex, writeCodebase } from "./fixture.ts";

let root: string;
let header: SubmissionHeader;
let items: DeltaItem[];
let counts: Awaited<ReturnType<typeof scanToDelta>>["counts"];

const links = () => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link");
const nodes = () => items.filter((i): i is UpsertNodeItem => i.op === "upsert_node");
const family = (l: UpsertLinkItem | undefined) => (l?.evidence[0] as { family?: string } | undefined)?.family;
const link = (type: string, source: string, target: string) =>
  links().find(
    (l) =>
      l.type === type && (l.source as { key: string }).key === source && (l.target as { key: string }).key === target,
  );

beforeAll(async () => {
  root = writeCodebase();
  const deltaFile = join(root, "out", "delta.ndjson");
  const r = await scanToDelta({
    app: "pilot",
    repo: "pilot",
    codebase: root,
    exclude: ["Bases"],
    owner: "PILDBA",
    technical: technicalIndex(),
    database: databaseIndex(),
    deltaFile,
    onBehalfOf: "operator",
    now: new Date("2026-10-14T12:00:00Z"),
  });
  counts = r.counts;
  const lines = readFileSync(deltaFile, "utf8").trim().split("\n");
  header = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
  items = lines.slice(1).map((l) => JSON.parse(l) as DeltaItem);
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

const PC = "file:Libraries/LibMstDll/Mstdll/PCbranch.pc";
const METHOD = "method:Libraries/LibPilcadll/PilcaDll/CPaiement.cpp#CPaiement::Lire";

describe("the header", () => {
  it("replaces data_access/pilot under the two scope anchors, on behalf of the person", () => {
    expect(header).toMatchObject({
      graph: "data_access/pilot",
      ontology: "data_access@1.2.0",
      scope: ["application:pilot", "repository:pilot"],
      replace_scope: "graph",
      keep_contributions: true,
      on_behalf_of: { person: "operator" },
      tool: { name: "kanopai-scan", version: "0.3.0" },
    });
    expect(header.evidence_catalog?.scan?.family).toBe("tool");
    expect(header.evidence_catalog?.scan_guess?.family).toBe("inference");
  });
});

describe("Pro*C, unknown to the technical graph", () => {
  it("is an unindexed_file gap that lists its functions", () => {
    const f = nodes().find((x) => x.key === PC);
    expect(f).toMatchObject({
      type: "unindexed_file",
      attributes: { language: "pro*c", functions: ["PCBRANCHUpdate", "PCBRANCHCount"], statements: 5 },
      gap: { reason: "unsupported_format" },
      evidence: [{ ref: "scan" }],
    });
  });

  it("links its EXEC SQL to the table and columns with the scan's tool evidence, merged per target", () => {
    const table = link("embedded_sql", PC, "table:BRANCH");
    expect(table?.attributes).toMatchObject({
      operations: ["select", "update"],
      host: "proc",
      functions: ["PCBRANCHCount", "PCBRANCHUpdate"],
      dynamic: false,
      occurrences: 3,
    });
    expect(table?.evidence).toEqual([{ ref: "scan" }]);
    expect(link("embedded_sql", PC, "column:BRANCH.BRANCH_MONTANT_SEUIL_CRI")?.attributes?.operations).toEqual([
      "update",
    ]);
    expect(link("embedded_sql", PC, "procedure:PKG_PIL.MAJ")?.attributes?.operations).toEqual(["call"]);
  });

  it("declares what the schema does not define as gaps, and ignores pseudo-columns", () => {
    expect(link("embedded_sql", PC, "unresolved:BRANCH.BRANCH_FORMAT_VIR")?.gap?.reason).toBe("unresolved_target");
    expect(link("embedded_sql", PC, "unresolved:PKG_ABSENT.RUN")?.gap?.reason).toBe("unresolved_target");
    expect(links().some((l) => (l.target as { key: string }).key.includes("ROWNUM"))).toBe(false);
    expect(nodes().find((x) => x.key === "unresolved:BRANCH.BRANCH_FORMAT_VIR")).toMatchObject({
      type: "unresolved_object",
      attributes: { expected_kind: "column", searched_graph: "database/pilot" },
    });
  });
});

describe("SQL strings of C++ code", () => {
  it("are held by the method whose lines contain them, with code evidence on that method", () => {
    const l = link("embedded_sql", METHOD, "column:PAYT.PAYT_MONT");
    expect(l?.source).toEqual({ key: METHOD, graph: "technical/pilot" });
    expect(l?.target).toEqual({ key: "column:PAYT.PAYT_MONT", graph: "database/pilot" });
    expect(l?.evidence).toEqual([
      {
        family: "code",
        target: { element: { key: METHOD, graph: "technical/pilot" } },
        citation: "Libraries/LibPilcadll/PilcaDll/CPaiement.cpp:3",
      },
    ]);
  });

  it("make a fragment assembled at run time dynamic and inference", () => {
    const l = link("embedded_sql", METHOD, "table:TITU");
    expect(l?.attributes?.dynamic).toBe(true);
    expect(l?.evidence[0]).toMatchObject({ family: "inference", note: "a fragment of SQL assembled at run time" });
  });

  it("keep a CTE local, declare an unknown relation, and skip text that is not SQL", () => {
    expect(link("embedded_sql", METHOD, "unresolved:T")).toBeUndefined();
    expect(link("embedded_sql", METHOD, "unresolved:NOWHERE")?.gap?.reason).toBe("unresolved_target");
    expect(links().some((l) => (l.target as { key: string }).key.includes("NOTHING"))).toBe(false);
  });
});

describe("headers", () => {
  const CONST = "file:Tab/Tab/CONST_payt.h";
  it("CONST_<table>.h: each constant names a column of its table; LGMAX_ and DCMAX_ of one column make one link", () => {
    const l = link("header_constant", CONST, "column:PAYT.PAYT_MONT");
    expect(l?.attributes).toMatchObject({
      constant_name: "LGMAX_PAYT_MONT",
      constant_value: "18",
      constant_role: "max_length",
      other_constants: ["DCMAX_PAYT_MONT=6"],
      occurrences: 2,
    });
    expect(l?.evidence[0]).toMatchObject({ family: "code", citation: "Tab/Tab/CONST_payt.h:4" });
  });

  it("a column of another single table is a guess; several tables is an ambiguity gap; none is a gap", () => {
    expect(family(link("header_constant", CONST, "column:RIB.BANK_ACCT"))).toBe("inference");
    expect(link("header_constant", CONST, "unresolved:PAYT.CURR_ID")?.gap?.reason).toBe("ambiguity");
    expect(nodes().find((x) => x.key === "unresolved:PAYT.CURR_ID")?.attributes?.candidates).toEqual(["ACCT", "DEVI"]);
    expect(link("header_constant", CONST, "unresolved:PAYT.NOPE")?.gap?.reason).toBe("unresolved_target");
  });

  it("DB<Table>.h: TABLE_ and CLE_ from the file, NTUPLE from the enum and its members, ROWID positions skipped", () => {
    const DB = "file:Libraries/LibMstDll/Mstdll/DBBranch.h";
    expect(link("header_constant", DB, "table:BRANCH")?.attributes?.constant_role).toBe("relation_name");
    expect(link("header_constant", DB, "column:BRANCH.BRANCH_IDEN")?.attributes?.constant_role).toBe("key_columns");
    const ENUM = "enum:Libraries/LibMstDll/Mstdll/DBBranch.h#NTUPLE_BRANCH";
    expect(link("row_mapping", ENUM, "table:BRANCH")?.attributes).toMatchObject({ mechanism: "ntuple_enum" });
    expect(
      family(
        link(
          "row_mapping",
          `${ENUM.replace("enum:", "enum_member:")}::branch_montant_seuil_CRI`,
          "column:BRANCH.BRANCH_MONTANT_SEUIL_CRI",
        ),
      ),
    ).toBe("code");
    expect(
      link(
        "row_mapping",
        `${ENUM.replace("enum:", "enum_member:")}::branch_unknown`,
        "unresolved:BRANCH.BRANCH_UNKNOWN",
      )?.gap?.reason,
    ).toBe("unresolved_target");
    expect(links().some((l) => (l.source as { key: string }).key.endsWith("branch_rowid"))).toBe(false);
  });

  it("SI_<table>.h: the row and key structures map their table", () => {
    expect(link("row_mapping", "struct:Tab/Tab/SI_payt.h#SI_payt", "table:PAYT")?.attributes?.mechanism).toBe(
      "host_struct",
    );
    expect(link("row_mapping", "struct:Tab/Tab/SI_payt.h#SC_payt", "table:PAYT")).toBeDefined();
  });
});

describe("headers of Pro*C files", () => {
  it("declare the Pro*C file whose functions they prototype, with code evidence on the header", () => {
    const l = link(
      "declares",
      "file:Libraries/LibMstDll/Mstdll/PCbranch.h",
      "file:Libraries/LibMstDll/Mstdll/PCbranch.pc",
    );
    expect(l?.attributes).toEqual({ functions: ["PCBRANCHCount", "PCBRANCHUpdate"], first_line: 2 });
    expect(l?.source).toEqual({ key: "file:Libraries/LibMstDll/Mstdll/PCbranch.h", graph: "technical/pilot" });
    expect(family(l)).toBe("code");
    expect(counts.links.declares).toBe(1);
  });
});

describe("JPA entities", () => {
  const P = "PlServeurWS/src/main/java/com/pilot/donnees/entity/Cntry.java#com.pilot.donnees.entity::Cntry";
  it("map the class to its @Table and the fields to their @Column, with code evidence", () => {
    expect(link("row_mapping", `class:${P}`, "table:CNTRY")?.attributes).toMatchObject({
      mechanism: "jpa_entity",
      mapped_name: "CNTRY",
    });
    expect(family(link("row_mapping", `field:${P}::cntryIndiSepa`, "column:CNTRY.CNTRY_INDI_SEPA"))).toBe("code");
  });

  it("read every link that rests on a default table name as a guess, @Entity(name) giving that name", () => {
    const Q = "PlServeurWS/src/main/java/com/pilot/donnees/entity/Paiement.java#com.pilot.donnees.entity";
    const cls = link("row_mapping", `class:${Q}::Paiement`, "table:PAYT");
    expect(cls?.attributes).toMatchObject({ mapped_name: "Payt", defaulted: true });
    expect(family(cls)).toBe("inference");
    const column = link("row_mapping", `field:${Q}::Paiement::montant`, "column:PAYT.PAYT_MONT");
    expect(family(column)).toBe("inference");
    expect((column?.evidence[0] as { note?: string } | undefined)?.note).toContain("no @Table on Paiement");
    // An @Embeddable inherits the table of the entity that embeds it, and its provenance.
    expect(family(link("row_mapping", `field:${Q}::PaiementPK::paytIden`, "column:PAYT.PAYT_IDEN"))).toBe("inference");
  });

  it("map a field without @Column by JPA's default name, as a guess", () => {
    const l = link("row_mapping", `field:${P}::cntryLibe`, "column:CNTRY.CNTRY_LIBE");
    expect(l?.attributes).toMatchObject({ defaulted: true, mapped_name: "cntryLibe" });
    expect(family(l)).toBe("inference");
  });
});

describe("the delta as a whole", () => {
  it("never scans the DDL root and counts what it wrote", () => {
    expect(links().some((l) => JSON.stringify(l).includes("Bases/"))).toBe(false);
    expect(counts.links.embedded_sql).toBeGreaterThan(0);
    expect(counts.bySourceType.unindexed_file).toBeGreaterThan(0);
    expect(counts.levels.hypothesis).toBeGreaterThan(0);
    expect(counts.levels.asserted).toBeGreaterThan(counts.levels.hypothesis as number);
  });

  it("passes the kernel's validation against catalog/data_access/1.2.0.yaml, endpoints included", () => {
    const db = databaseIndex();
    const tech = technicalIndex();
    const techTypes = new Map<string, string>();
    for (const i of links()) {
      const s = i.source as { key: string; graph?: string };
      if (s.graph === "technical/pilot") techTypes.set(s.key, s.key.slice(0, s.key.indexOf(":")));
    }
    expect(tech.graph).toBe("technical/pilot");
    const r = checkDelta(header, items, (ref) => {
      if (ref.graph === "database/pilot") {
        const node = db.get(ref.key ?? "");
        return node ? { graph: "database/pilot", ontology: "database", type: node.type } : null;
      }
      const type = techTypes.get(ref.key ?? "");
      return type ? { graph: "technical/pilot", ontology: "technical", type } : null;
    });
    expect(r.errors).toEqual([]);
    expect(r.endpointErrors).toEqual([]);
    expect(r.missing).toEqual([]);
    const keys = links().map((l) => `${l.type}|${JSON.stringify(l.source)}|${JSON.stringify(l.target)}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
