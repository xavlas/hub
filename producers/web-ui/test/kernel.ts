// A delta checked by the kernel's own validation, as producers/data-access/test/fixture.ts does: the header
// (validateHeader), every item (validateItem) against the shipped catalog, and every link endpoint against the type
// it resolves to (checkEndpoint): a local node of the delta, or a node of the toy's technical graph. Shared by the
// tests of the field producers.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, Principal, SubmissionHeader, ValidationError } from "@kanopai/server/contract";
import { catalogFromFiles, checkEndpoint, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import { TOY_TECHNICAL_GRAPH, toyTechnicalFiles } from "./toy-technical.ts";

const CATALOG = fileURLToPath(new URL("../../../catalog", import.meta.url));

export function catalog() {
  return catalogFromFiles(
    readdirSync(CATALOG).flatMap((name) =>
      readdirSync(join(CATALOG, name))
        .filter((f) => f.endsWith(".yaml"))
        .map((f) => ({ file: join(CATALOG, name, f), text: readFileSync(join(CATALOG, name, f), "utf8") })),
    ),
  );
}

export function toolPrincipal(
  id: string,
  graph: string,
  anchors: string[],
  families = ["tool", "inference"],
): Principal {
  return {
    id,
    kind: "tool",
    team: "project",
    roles: [],
    evidence_families: families as Principal["evidence_families"],
    write: { graphs: [graph], anchors },
    acts_for: ["operator"],
  };
}

/** The type of a node of the toy's technical graph, by natural key. */
export function toyTechnicalType(key: string): string | null {
  for (const f of Object.values(toyTechnicalFiles())) {
    const s = f.symbols.find((x) => x.key === key);
    if (s) return s.type;
  }
  return key.startsWith("file:") ? "file" : null;
}

export function checkDelta(
  header: SubmissionHeader,
  items: readonly DeltaItem[],
  principal: Principal,
  other: (ref: { key: string; graph: string }) => { ontology: string; type: string } | null = (ref) =>
    ref.graph === TOY_TECHNICAL_GRAPH && toyTechnicalType(ref.key) !== null
      ? { ontology: "technical", type: toyTechnicalType(ref.key) as string }
      : null,
): { errors: ValidationError[]; endpointErrors: string[]; missing: string[] } {
  const cat = catalog();
  const ref = cat.parseRef(header.ontology);
  const ontology = cat.get(ref.name, ref.version);
  const errors = [...validateHeader(header, cat, principal)];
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
      principal,
      importing: false,
    });
    errors.push(...v.errors);
    if (item.op !== "upsert_link") return;
    for (const end of ["source", "target"] as const) {
      const r = item[end] as { key?: string; graph?: string };
      const t =
        r.graph === undefined
          ? local.has(r.key ?? "")
            ? { graph: header.graph, ontology: ref.name, type: local.get(r.key ?? "") as string }
            : null
          : (() => {
              const o = other({ key: r.key ?? "", graph: r.graph });
              return o ? { graph: r.graph, ...o } : null;
            })();
      if (t === null) {
        missing.push(`${item.type} ${end} ${JSON.stringify(r)}`);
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
