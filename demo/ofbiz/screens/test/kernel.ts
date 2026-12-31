// A delta checked by the kernel's own validation, as producers/web-ui/test/kernel.ts does: the header (validateHeader),
// every item (validateItem) against the shipped catalog, and every link endpoint against the type it resolves to
// (checkEndpoint): a local node of the delta, or a node of the toy's technical graph.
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
import { TECHNICAL_GRAPH, technicalFiles } from "./toy.ts";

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

export function toolPrincipal(id: string, graph: string, anchors: string[]): Principal {
  return {
    id,
    kind: "tool",
    team: "project",
    roles: [],
    evidence_families: ["tool", "inference"],
    write: { graphs: [graph], anchors },
    acts_for: ["operator"],
  };
}

/** The type of a node of the toy's technical graph, by natural key. */
export function technicalType(root: string, key: string): string | null {
  for (const f of Object.values(technicalFiles(root))) {
    const s = f.symbols.find((x) => x.key === key);
    if (s) return s.type;
  }
  return key.startsWith("file:") ? "file" : null;
}

export function checkDelta(
  root: string,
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
      const r = item[end] as { key?: string; graph?: string };
      let t: { graph: string; ontology: string; type: string } | null = null;
      if (r.graph === undefined) {
        if (local.has(r.key ?? ""))
          t = { graph: header.graph, ontology: ref.name, type: local.get(r.key ?? "") as string };
      } else if (r.graph === TECHNICAL_GRAPH) {
        const type = technicalType(root, r.key ?? "");
        if (type !== null) t = { graph: r.graph, ontology: "technical", type };
      } else if (r.graph.startsWith("web_ui/") && r.graph !== header.graph && (r.key ?? "").startsWith("template:")) {
        // A template of another application's graph: the hub holds it, the kernel checks the type its link admits.
        t = { graph: r.graph, ontology: "web_ui", type: "template" };
      }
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
