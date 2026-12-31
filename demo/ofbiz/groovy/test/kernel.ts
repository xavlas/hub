// A delta checked by the kernel's own validation, as demo/ofbiz/screens/test/kernel.ts does: the header, every item against
// the shipped catalog, and every link endpoint against the type it resolves to (the nodes of the delta itself: the reader
// writes links between its own nodes only).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, Principal, SubmissionHeader, ValidationError } from "@kanopai/server/contract";
import {
  catalogFromFiles,
  checkEndpoint,
  validateHeader,
  validateItem,
} from "../../../../server/src/ontology/index.ts";

const CATALOG = fileURLToPath(new URL("../../../../catalog", import.meta.url));

export function catalog() {
  return catalogFromFiles(
    readdirSync(CATALOG).flatMap((name) =>
      readdirSync(join(CATALOG, name))
        .filter((f) => f.endsWith(".yaml"))
        .map((f) => ({ file: join(CATALOG, name, f), text: readFileSync(join(CATALOG, name, f), "utf8") })),
    ),
  );
}

export function codegraphPrincipal(graph: string, anchors: string[]): Principal {
  return {
    id: "codegraph",
    kind: "tool",
    team: "project",
    roles: [],
    evidence_families: ["tool", "inference"],
    write: { graphs: [graph], anchors },
    acts_for: ["operator"],
  };
}

export function checkDelta(
  header: SubmissionHeader,
  items: readonly DeltaItem[],
  principal: Principal,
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
      const key = (item[end] as { key?: string }).key ?? "";
      const type = local.get(key);
      if (type === undefined) {
        missing.push(`${item.type} ${end} ${key}`);
        continue;
      }
      const e = checkEndpoint(
        ontology,
        item.type,
        end,
        { graph_id: header.graph, ontology: ref.name, type },
        header.graph,
      );
      if (e) endpointErrors.push(`${item.type} ${end} ${ref.name}/${type}: ${e.message}`);
    }
  });
  return { errors, endpointErrors, missing };
}
