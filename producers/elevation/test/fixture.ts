// A small pilot in the shapes the hub returns: a functional graph (a treatment, its requirement, uses_data and
// concerns links, code_implements), a technical graph (an executable calling a library), data_access links, the
// database names, and the source files on disk for the bounded text search.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { AttrValue, ElementView, EndpointView, Status } from "@kanopai/server/contract";
import { MemoryHub } from "../src/hub.ts";

export const F = "functional/pilot";
export const T = "technical/pilot";
export const DA = "data_access/pilot";
export const DB = "database/pilot";
/** A second schema of the same application: a database graph of its own. */
export const DB2 = "database/pilot-extra";

let seq = 0;
const ids = new Map<string, string>();

export function idOf(graph: string, key: string): string {
  const k = `${graph}\u0000${key}`;
  let id = ids.get(k);
  if (id === undefined) {
    id = `n-${String(++seq).padStart(4, "0")}`;
    ids.set(k, id);
  }
  return id;
}

function base(graph: string, kind: "node" | "link", type: string, key: string, status: Status): ElementView {
  return {
    id: kind === "node" ? idOf(graph, key) : `l-${idOf(graph, key)}`,
    kind,
    graph_id: graph,
    ontology: graph.split("/")[0] as string,
    type,
    natural_key: key,
    label: key,
    status,
    confidence: status === "asserted" ? "asserted" : "hypothesis",
    explanation: { level_basis: null, caps: [], status_rule: status, next_step: null },
    attributes: {},
    evidence_count: 1,
    origin: {
      submission_id: "s-1",
      principal: "p",
      team: "t",
      person: null,
      tool: null,
      tool_version: null,
      graph_version: 1,
      at: "2026-10-14T00:00:00Z",
      imported_from: null,
    },
    updated_at: "2026-10-14T00:00:00Z",
    retired: false,
  };
}

export function node(
  graph: string,
  type: string,
  key: string,
  attributes: Record<string, AttrValue> = {},
  status: Status = "asserted",
): ElementView {
  const label = typeof attributes.qualified_name === "string" ? attributes.qualified_name : key;
  return { ...base(graph, "node", type, key, status), label, attributes };
}

function endpoint(n: ElementView): EndpointView {
  return { id: n.id, graph_id: n.graph_id, type: n.type, natural_key: n.natural_key, label: n.label, retired: false };
}

export function link(
  graph: string,
  type: string,
  source: ElementView,
  target: ElementView,
  attributes: Record<string, AttrValue> = {},
  status: Status = "asserted",
): ElementView {
  const canon = (n: ElementView) => (n.graph_id === graph ? n.natural_key : `${n.graph_id}::${n.natural_key}`);
  const key = `${type}(${canon(source)}->${canon(target)})`;
  return { ...base(graph, "link", type, key, status), attributes, source: endpoint(source), target: endpoint(target) };
}

export function symbol(type: string, file: string, qualified: string, start: number, end: number): ElementView {
  const name = qualified.slice(qualified.lastIndexOf("::") + 2 || 0);
  return node(T, type, `${type}:${file}#${qualified}`, {
    name: qualified.includes("::") ? name : qualified,
    qualified_name: qualified,
    file_path: file,
    start_line: start,
    end_line: end,
  });
}

export function file(path: string): ElementView {
  return { ...node(T, "file", `file:${path}`, { path }), label: path };
}

/** Writes files under a fresh directory and returns its path. */
export function codebase(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "kanopai-elevation-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), Buffer.from(text, "latin1"));
  }
  return root;
}

export const MAIN = "Executables_server/XPILCA05/Xpilca05/XPilca05.cpp";
export const BATCH = "Executables_server/XPILCA05/Xpilca05/CBatchTransfer.cpp";
export const BRANCH_CPP = "Libraries/LibMstDll/Mstdll/CBranch.cpp";
export const BRANCH_H = "Libraries/LibMstDll/Mstdll/CBranch.h";
export const DBBRANCH = "Libraries/LibMstDll/Mstdll/DBBranch.cpp";

export const SOURCES: Record<string, string> = {
  [MAIN]: ["int main(int argc, char** argv)", "{", "  CBatchTransfer o;", "  o.Traiter();", "  return 0;", "}"].join(
    "\n",
  ),
  [BATCH]: [
    "void CBatchTransfer::Traiter()",
    "{",
    "  // oBranch.GetBranchFlagTRGT2() in a comment does not count",
    "  if (strcmp(oBranch.GetBranchFlagTRGT2(), FLG_Y) == 0) {",
    '    strcat(cWhere, " and cntry.cntry_iden = Payt.bank_cntry_iden");',
    "  }",
    "  SI_payt* pSIPayt = Lire();",
    "  spCntry = GetCntry(pSIPayt[n].bank_cntry_iden);",
    "}",
  ].join("\n"),
  [BRANCH_CPP]: ["void CBranch::Lire(int n)", "{", "  m_oData.SelectCle(n);", "}"].join("\n"),
  [BRANCH_H]: ["class _MSTEXPORT CBranch : public CMetier", "{", "  protected:", "    DBBranch   m_oData;", "};"].join(
    "\n",
  ),
  [DBBRANCH]: [
    "void DBBranch::SelectCle(int n)",
    "{",
    "  p->branch_montant_seuil_cri = rs->getDouble(BRANCH_RANG(branch_montant_seuil_CRI));",
    "}",
  ].join("\n"),
};

export interface Pilot {
  hub: MemoryHub;
  nodes: ElementView[];
  links: ElementView[];
}

/**
 * The fixture hub: XPILCA05 with five cited columns, one screen claim, one gap, and XADM41 implementing another batch.
 * With `split`, PAYT and its columns belong to a second database graph (database/pilot-extra), as when an application
 * has several schemas; both graphs are scoped on application:pilot.
 */
export function pilot(opts: { split?: boolean } = {}): Pilot {
  const DBX = opts.split ? DB2 : DB;
  const n = {
    treatment: node(F, "treatment", "treatment:XPILCA05", { program: "XPilca05.exe" }, "hypothesis"),
    screen: node(F, "screen", "screen:detail-branch", { title: "Détail agence" }, "hypothesis"),
    req: node(F, "requirement", "requirement:S_PIL_600_010", { requirement_id: "S_PIL_600_010" }, "hypothesis"),
    gap: node(F, "unresolved_reference", "unresolved:column:BRANCH.BRANCH_INCONNU", { expected_kind: "column" }, "gap"),
    main: file(MAIN),
    batch: file(BATCH),
    mainFn: symbol("function", MAIN, "main", 1, 6),
    traiter: symbol("method", BATCH, "CBatchTransfer::Traiter", 1, 9),
    lire: symbol("method", BRANCH_CPP, "CBranch::Lire", 1, 4),
    select: symbol("method", DBBRANCH, "DBBranch::SelectCle", 1, 4),
    selectRef: node(
      T,
      "unresolved_reference",
      "unresolved:m_oData.SelectCle",
      { reference_name: "m_oData.SelectCle" },
      "gap",
    ),
    weak: symbol("method", "Libraries/LibX/CWeak.cpp", "CWeak::Guess", 1, 2),
    trgt2: node(DB, "column", "column:BRANCH.BRANCH_FLAG_TRGT2"),
    seuil: node(DB, "column", "column:BRANCH.BRANCH_MONTANT_SEUIL_CRI"),
    cntryIden: node(DBX, "column", "column:PAYT.CNTRY_IDEN"),
    bankCntryIden: node(DBX, "column", "column:PAYT.BANK_CNTRY_IDEN"),
    paytMontVirt: node(DBX, "column", "column:PAYT.PAYT_MONT_VIRT"),
    payt: node(DBX, "table", "table:PAYT"),
    branch: node(DB, "table", "table:BRANCH"),
    cntry: node(DB, "table", "table:CNTRY"),
  };
  const links = [
    link(F, "code_implements", n.main, n.treatment, { basis: "executable directory name" }, "hypothesis"),
    link(F, "uses_data", n.treatment, n.trgt2, { access: "read" }, "hypothesis"),
    link(F, "uses_data", n.treatment, n.seuil, { access: "read" }, "hypothesis"),
    link(F, "uses_data", n.treatment, n.cntryIden, { access: "read" }, "hypothesis"),
    link(F, "uses_data", n.treatment, n.paytMontVirt, { access: "read" }, "hypothesis"),
    link(F, "uses_data", n.treatment, n.payt, { access: "read" }, "hypothesis"),
    link(F, "concerns", n.req, n.treatment, { role: "subject" }, "hypothesis"),
    link(F, "concerns", n.req, n.trgt2, { role: "cited" }, "hypothesis"),
    link(F, "uses_data", n.screen, n.trgt2, { access: "unknown" }, "hypothesis"),
    link(F, "uses_data", n.treatment, n.gap, { access: "read" }, "gap"),
    link(T, "contains", n.main, n.mainFn),
    link(T, "contains", n.batch, n.traiter),
    link(T, "calls", n.mainFn, n.traiter),
    link(T, "calls", n.traiter, n.lire),
    link(T, "calls", n.traiter, n.weak, {}, "hypothesis"),
    link(T, "unresolved_calls", n.lire, n.selectRef, {}, "gap"),
    link(DA, "embedded_sql", n.traiter, n.paytMontVirt, {
      sites: [`${BATCH}:7`],
      operations: ["select"],
      occurrences: 1,
    }),
  ];
  const nodes = Object.values(n);
  const graphs = {
    [F]: { ontology: "functional@1.0.0", version: 3 },
    [T]: { ontology: "technical@1.0.0", version: 7 },
    [DA]: { ontology: "data_access@1.1.0", version: 3 },
    [DB]: { ontology: "database@1.0.0", version: 3, scope: ["application:pilot"] },
    // The second schema's graph is in database@1.1.0 (one graph per schema), next to a graph still in 1.0.0.
    ...(opts.split ? { [DB2]: { ontology: "database@1.1.0", version: 1, scope: ["application:pilot"] } } : {}),
  };
  return { hub: new MemoryHub(nodes, links, graphs), nodes, links };
}
