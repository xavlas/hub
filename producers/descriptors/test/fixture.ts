// Two synthetic descriptors in the shape of the pilot's descriptors (fixtures/JSON), the technical nodes they resolve
// against, and a check of a delta with the kernel's own validation (M2 validateItem, checkEndpoint) against the catalog.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, Principal, SubmissionHeader, ValidationError } from "@kanopai/server/contract";
import { catalogFromFiles, checkEndpoint, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import { MemoryTechnicalLookup, type TechNode } from "../src/hub.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
/** A codebase root whose JSON/ holds Allowance.json and SequenceBatch.json. */
export const CODEBASE = join(HERE, "fixtures");
const CATALOG = join(HERE, "..", "..", "..", "catalog");

export const TAX = "Libraries/LibTaxDll/Taxdll";
export const HEADER = `file:${TAX}/DBAllowance.h`;
export const FETCH = `method:${TAX}/DBAllowance.cpp#DBAllowance::Fetch`;
export const fn = (name: string, file = `${TAX}/PCallow.pc`) => `function:${file}#${name}`;

const PCALLOW = [
  "PCALLOWInitStruct",
  "PCALLOWInitArray",
  "PCALLOWSelectRowid",
  "PCALLOWSelectCle",
  "PCALLOWOpen",
  "PCALLOWFetch",
  "PCALLOWClose",
  "PCALLOWUpdate",
  "PCALLOWInsert",
  "PCALLOWDeleteRowid",
  "PCALLOWDeleteCle",
  "PCALLOWSelockRowid",
  "PCALLOWSelockCle",
  // PCALLOWExiste is missing: a name no .pc file defines.
];

function file(path: string): TechNode {
  return { key: `file:${path}`, type: "file", file: path, name: path };
}

/** The technical nodes, as ElementView-like rows for the fake MCP and as TechNodes for the memory lookup. */
export const TECH_NODES: TechNode[] = [
  file(`${TAX}/DBAllowance.h`),
  file(`${TAX}/DBAllowance.cpp`),
  // DBAllowance defines Fetch itself (the other operations are PlDBClass's).
  { key: FETCH, type: "method", file: `${TAX}/DBAllowance.cpp`, name: "DBAllowance::Fetch" },
  {
    key: `method:${TAX}/DBAllowance.cpp#DBAllowance::GetTable`,
    type: "method",
    file: `${TAX}/DBAllowance.cpp`,
    name: "DBAllowance::GetTable",
  },
  file(`${TAX}/PCallow.pc`),
  ...PCALLOW.map((name) => ({ key: fn(name), type: "function", file: `${TAX}/PCallow.pc`, name })),
  // A copy of one function in another library: the one next to the class is chosen.
  {
    key: fn("PCALLOWSelectCle", "Libraries/LibOther/PCallow.pc"),
    type: "function",
    file: "Libraries/LibOther/PCallow.pc",
    name: "PCALLOWSelectCle",
  },
  // SequenceBatch has no DB class; one of its two functions exists.
  {
    key: fn("PCSQGetBatchSequence", "Libraries/LibOrdDll/Orddll/PCsq.pc"),
    type: "function",
    file: "Libraries/LibOrdDll/Orddll/PCsq.pc",
    name: "PCSQGetBatchSequence",
  },
  // A C function of the same name outside a .pc file is not a Pro*C function.
  { key: "function:Libraries/X/x.c#PCALLOWExiste", type: "function", file: "Libraries/X/x.c", name: "PCALLOWExiste" },
];

export function technical(): MemoryTechnicalLookup {
  return new MemoryTechnicalLookup("technical/pilot", TECH_NODES);
}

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

/** Every item validated locally against data_access@1.2.0, then each link endpoint checked against its type. */
export function checkDelta(
  header: SubmissionHeader,
  items: readonly DeltaItem[],
): { errors: ValidationError[]; endpointErrors: string[]; missing: string[] } {
  const cat = catalog();
  const ontology = cat.get("data_access", "1.2.0");
  const errors = [...validateHeader(header, cat, PRINCIPAL)];
  const endpointErrors: string[] = [];
  const missing: string[] = [];
  const local = new Map<string, string>();
  for (const i of items) if (i.op === "upsert_node") local.set(i.key, i.type);
  const tech = new Map(TECH_NODES.map((n) => [n.key, n.type]));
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
      const ref = item[end] as { key: string; graph?: string };
      const t =
        ref.graph === undefined
          ? local.has(ref.key)
            ? { graph: header.graph, ontology: "data_access", type: local.get(ref.key) as string }
            : null
          : tech.has(ref.key)
            ? { graph: ref.graph, ontology: "technical", type: tech.get(ref.key) as string }
            : null;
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
