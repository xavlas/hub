// A small synthetic codebase in the pilot formats, the database nodes and technical nodes it resolves against,
// and a check of a delta with the kernel's own validation (M2 validateItem, checkEndpoint) against the catalog.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, Principal, SubmissionHeader, ValidationError } from "@kanopai/server/contract";
import { catalogFromFiles, checkEndpoint, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import { DatabaseIndex, type DbNode, MemoryTechnicalIndex, type TechSymbol } from "../src/hub.ts";

export const FILES: Record<string, string> = {
  "Libraries/LibMstDll/Mstdll/PCbranch.pc": [
    "#include <sqlca.h>",
    "EXEC SQL BEGIN DECLARE SECTION;",
    "static SI_branch sHost;",
    "EXEC SQL END DECLARE SECTION;",
    "int PCBRANCHUpdate(SI_branch &rSource)",
    "{",
    "\t// update the site",
    "\tEXEC SQL UPDATE BRANCH SET",
    "\t\tbranch_iden = :sHost.branch_iden:sHost.i_branch_iden,",
    "\t\t// a comment inside the statement",
    "\t\tbranch_montant_seuil_CRI = :sHost.branch_montant_seuil_CRI,",
    "\t\tBRANCH_FORMAT_VIR = :sHost.x",
    "\tWHERE branch_iden = :rHostCle.branch_iden;",
    "\treturn 0;",
    "}",
    "int PCBRANCHCount(int &nCompt)",
    "{",
    "\tEXEC SQL SELECT COUNT(*) INTO :nHostCount FROM pildba.BRANCH WHERE ROWNUM < 2;",
    "\tEXEC SQL EXECUTE BEGIN PKG_PIL.MAJ(:a); PKG_ABSENT.RUN(:b); END; END-EXEC;",
    '\tstrcpy(cHostRequete, "SELECT branch_iden FROM BRANCH WHERE ");',
    "\treturn 0;",
    "}",
  ].join("\n"),
  "Libraries/LibMstDll/Mstdll/PCbranch.h": [
    "// Liste des fonctions :",
    "   int PCBRANCHUpdate(SI_branch&);",
    "   int PCBRANCHCount(int&);",
    "   int PCBRANCHAbsent(int&);",
  ].join("\n"),
  "Libraries/LibPilcadll/PilcaDll/CPaiement.cpp": [
    "void CPaiement::Lire()",
    "{",
    '\tstd::string s = "SELECT PAYT_MONT, CNTRY_IDEN FROM PAYT WHERE PAYT_IDEN = :1";',
    '\tsprintf(cWhere, " AND EXISTS(SELECT 1 FROM TITU WHERE TITU.ISSUER_ID = %s.ISSUER_ID)", cTable);',
    '\tconst char* q = R"(WITH t AS (SELECT a FROM PAYT) SELECT * FROM t, NOWHERE)";',
    '\tMessageBox("Pick a date from the list");',
    "}",
  ].join("\n"),
  "Tab/Tab/CONST_payt.h": [
    "// Table PAYT :",
    "#ifndef _CONST_PAYT",
    "#define _CONST_PAYT",
    "\t#define  LGMAX_PAYT_MONT   18",
    "\t#define  LGMAX_CNTRY_IDEN   3",
    "\t#define  DCMAX_PAYT_MONT   6",
    "\t#define  LGMAX_BANK_ACCT   11",
    "\t#define  LGMAX_CURR_ID   3",
    "\t#define  LGMAX_NOPE   2",
    "#endif",
  ].join("\n"),
  "Libraries/LibMstDll/Mstdll/DBBranch.h": [
    "#pragma once",
    '#define TABLE_BRANCH "BRANCH"',
    'constexpr const char* CLE_BRANCH = R"(branch_iden)";',
    "enum class NTUPLE_BRANCH : int{branch_iden = 1,",
    "branch_montant_seuil_CRI = 2,",
    "branch_unknown = 3,",
    "branch_rowid = 4",
    "};",
  ].join("\n"),
  "Tab/Tab/SI_payt.h": [
    "/* Table PAYT : */",
    "typedef struct",
    "   { double payt_iden; } SI_payt;",
    "typedef struct",
    "   { double payt_iden; } SC_payt;",
  ].join("\n"),
  "PlServeurWS/src/main/java/com/pilot/donnees/entity/Cntry.java": [
    "package com.pilot.donnees.entity;",
    "@Entity",
    '@Table(name="CNTRY")',
    "public class Cntry implements Serializable {",
    "\tprivate static final long serialVersionUID = 1L;",
    "\t@Id",
    '\t@Column(name="CNTRY_IDEN")',
    "\tprivate String cntryIden;",
    '\t@Column(name="CNTRY_INDI_SEPA")',
    "\tprivate String cntryIndiSepa;",
    "\tprivate String cntryLibe;",
    "}",
  ].join("\n"),
  "PlServeurWS/src/main/java/com/pilot/donnees/entity/Paiement.java": [
    "package com.pilot.donnees.entity;",
    '@Entity(name = "Payt")',
    "public class Paiement implements Serializable {",
    "\t@EmbeddedId",
    "\tprivate PaiementPK id;",
    '\t@Column(name="PAYT_MONT")',
    "\tprivate Double montant;",
    "}",
    "@Embeddable",
    "class PaiementPK implements Serializable {",
    '\t@Column(name="PAYT_IDEN")',
    "\tprivate Long paytIden;",
    "}",
  ].join("\n"),
  "Bases/Dev/Tables/branch.tab": "create table BRANCH (BRANCH_IDEN NUMBER);",
  "Libraries/LibPilcadll/PilcaDll/readme.txt": "SELECT * FROM NOTHING",
};

export function writeCodebase(): string {
  const root = mkdtempSync(join(tmpdir(), "kanopai-data-access-"));
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text, "latin1");
  }
  return root;
}

const n = (type: string, key: string, gap = false, attributes: DbNode["attributes"] = {}): DbNode => ({
  graph: "database/pilot",
  key,
  type,
  gap,
  attributes,
});

export function databaseIndex(): DatabaseIndex {
  const columns = [
    "BRANCH.BRANCH_IDEN",
    "BRANCH.BRANCH_MONTANT_SEUIL_CRI",
    "PAYT.PAYT_IDEN",
    "PAYT.PAYT_MONT",
    "PAYT.CNTRY_IDEN",
    "CNTRY.CNTRY_IDEN",
    "CNTRY.CNTRY_INDI_SEPA",
    "CNTRY.CNTRY_LIBE",
    "TITU.ISSUER_ID",
    "RIB.BANK_ACCT",
    "DEVI.CURR_ID",
    "ACCT.CURR_ID",
  ];
  return new DatabaseIndex("database/pilot", [
    ...["BRANCH", "PAYT", "CNTRY", "TITU", "RIB", "DEVI", "ACCT"].map((t) => n("table", `table:${t}`)),
    ...columns.map((c) => n("column", `column:${c}`, c === "PAYT.CNTRY_IDEN")),
    n("package", "package:PKG_PIL"),
    n("procedure", "procedure:PKG_PIL.MAJ"),
  ]);
}

const sym = (type: string, key: string, name: string, qualifiedName: string, startLine: number, endLine: number) =>
  ({ type, key, name, qualifiedName, startLine, endLine }) satisfies TechSymbol;

const CNTRY = "PlServeurWS/src/main/java/com/pilot/donnees/entity/Cntry.java";
const PAIEMENT = "PlServeurWS/src/main/java/com/pilot/donnees/entity/Paiement.java";
const NS = "com.pilot.donnees.entity";

export function technicalIndex(): MemoryTechnicalIndex {
  return new MemoryTechnicalIndex("technical/pilot", {
    "Libraries/LibPilcadll/PilcaDll/CPaiement.cpp": {
      symbols: [
        sym(
          "method",
          "method:Libraries/LibPilcadll/PilcaDll/CPaiement.cpp#CPaiement::Lire",
          "Lire",
          "CPaiement::Lire",
          1,
          7,
        ),
      ],
      truncated: false,
    },
    "Tab/Tab/CONST_payt.h": { symbols: [], truncated: false },
    "Libraries/LibMstDll/Mstdll/PCbranch.h": { symbols: [], truncated: false },
    "Libraries/LibMstDll/Mstdll/DBBranch.h": {
      symbols: [
        sym("enum", "enum:Libraries/LibMstDll/Mstdll/DBBranch.h#NTUPLE_BRANCH", "NTUPLE_BRANCH", "NTUPLE_BRANCH", 4, 8),
        ...["branch_iden", "branch_montant_seuil_CRI", "branch_unknown", "branch_rowid"].map((m, i) =>
          sym(
            "enum_member",
            `enum_member:Libraries/LibMstDll/Mstdll/DBBranch.h#NTUPLE_BRANCH::${m}`,
            m,
            `NTUPLE_BRANCH::${m}`,
            4 + i,
            4 + i,
          ),
        ),
      ],
      truncated: false,
    },
    "Tab/Tab/SI_payt.h": {
      symbols: [
        sym("struct", "struct:Tab/Tab/SI_payt.h#SI_payt", "SI_payt", "SI_payt", 2, 3),
        sym("struct", "struct:Tab/Tab/SI_payt.h#SC_payt", "SC_payt", "SC_payt", 4, 5),
      ],
      truncated: false,
    },
    [CNTRY]: {
      symbols: [
        sym("class", `class:${CNTRY}#${NS}::Cntry`, "Cntry", `${NS}::Cntry`, 2, 12),
        ...["cntryIden", "cntryIndiSepa", "cntryLibe"].map((f, i) =>
          sym("field", `field:${CNTRY}#${NS}::Cntry::${f}`, f, `${NS}::Cntry::${f}`, 8 + 2 * i, 8 + 2 * i),
        ),
      ],
      truncated: false,
    },
    [PAIEMENT]: {
      symbols: [
        sym("class", `class:${PAIEMENT}#${NS}::Paiement`, "Paiement", `${NS}::Paiement`, 2, 8),
        sym("field", `field:${PAIEMENT}#${NS}::Paiement::id`, "id", `${NS}::Paiement::id`, 5, 5),
        sym("field", `field:${PAIEMENT}#${NS}::Paiement::montant`, "montant", `${NS}::Paiement::montant`, 7, 7),
        sym("class", `class:${PAIEMENT}#${NS}::PaiementPK`, "PaiementPK", `${NS}::PaiementPK`, 10, 13),
        sym(
          "field",
          `field:${PAIEMENT}#${NS}::PaiementPK::paytIden`,
          "paytIden",
          `${NS}::PaiementPK::paytIden`,
          12,
          12,
        ),
      ],
      truncated: false,
    },
  });
}

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const CATALOG = join(ROOT, "catalog");

export const PRINCIPAL: Principal = {
  id: "scan-pilot",
  kind: "tool",
  team: "team-pilot",
  roles: [],
  evidence_families: ["code", "tool", "inference"],
  write: { graphs: ["data_access/pilot"], anchors: ["application:pilot", "repository:pilot"] },
  acts_for: ["operator"],
};

function catalog() {
  return catalogFromFiles(
    readdirSync(CATALOG).flatMap((name) =>
      readdirSync(join(CATALOG, name))
        .filter((f) => f.endsWith(".yaml"))
        .map((f) => ({ file: join(CATALOG, name, f), text: readFileSync(join(CATALOG, name, f), "utf8") })),
    ),
  );
}

/** Every item validated locally, then each link endpoint checked against the type it resolves to. */
export function checkDelta(
  header: SubmissionHeader,
  items: readonly DeltaItem[],
  endpointType: (ref: { key?: string; graph?: string }) => { graph: string; ontology: string; type: string } | null,
): { errors: ValidationError[]; endpointErrors: string[]; missing: string[] } {
  const cat = catalog();
  const ontology = cat.get("data_access", "1.2.0");
  const errors = [...validateHeader(header, cat, PRINCIPAL)];
  const endpointErrors: string[] = [];
  const missing: string[] = [];
  const local = new Map<string, string>();
  for (const i of items) if (i.op === "upsert_node") local.set(i.key, i.type);
  items.forEach((item, index) => {
    const v = validateItem(item, {
      ontology,
      catalog: cat,
      graphId: header.graph,
      seq: 0,
      index,
      evidenceCatalog: header.evidence_catalog ?? {},
      principal: PRINCIPAL,
      importing: false,
    });
    errors.push(...v.errors);
    if (item.op !== "upsert_link") return;
    for (const end of ["source", "target"] as const) {
      const ref = item[end] as { key?: string; graph?: string };
      const t =
        ref.graph === undefined
          ? local.has(ref.key ?? "")
            ? { graph: header.graph, ontology: "data_access", type: local.get(ref.key ?? "") as string }
            : null
          : endpointType(ref);
      if (t === null) {
        missing.push(`${item.type} ${end} ${JSON.stringify(ref)}`);
        continue;
      }
      const e = checkEndpoint(
        ontology,
        item.type,
        end,
        { graph_id: t.graph, ontology: t.ontology, type: t.type },
        header.graph,
      );
      if (e) endpointErrors.push(`${item.type} ${end} ${t.ontology}/${t.type}: ${e.message}`);
    }
  });
  return { errors, endpointErrors, missing };
}
