// Checks delta items with the kernel's own validation (M2 validateHeader, validateItem, checkEndpoint) against the
// database ontology version the header names (catalog/database/<version>.yaml; the 1.0.0 proposal draft when the
// catalog has no database directory). Mapping mistakes show here, before a server's instruction does.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, Principal, Ref, SubmissionHeader, ValidationError } from "@kanopai/server/contract";
import { catalogFromFiles, checkEndpoint, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const CATALOG = join(ROOT, "catalog");

export const PRINCIPAL: Principal = {
  id: "ddl-pilot",
  kind: "tool",
  team: "team-pilot",
  roles: [],
  evidence_families: ["tool", "inference"],
  write: { graphs: ["database/pilot"], anchors: ["application:pilot", "repository:pilot"] },
  acts_for: [],
};

function catalogFiles(): { file: string; text: string }[] {
  const files = readdirSync(CATALOG).flatMap((name) =>
    readdirSync(join(CATALOG, name))
      .filter((f) => f.endsWith(".yaml"))
      .map((f) => ({ file: join(CATALOG, name, f), text: readFileSync(join(CATALOG, name, f), "utf8") })),
  );
  if (!existsSync(join(CATALOG, "database"))) {
    files.push({
      file: join(CATALOG, "database", "1.0.0.yaml"),
      text: readFileSync(join(ROOT, "docs/proposals/database.yaml"), "utf8"),
    });
  }
  return files;
}

export interface CheckResult {
  errors: ValidationError[];
  warnings: number;
  duplicateKeys: string[];
  missingEndpoints: string[];
  endpointErrors: string[];
}

/** Validates a whole delta: every item locally, then link endpoints against the nodes of the delta. */
export function checkDelta(header: SubmissionHeader, items: Iterable<DeltaItem>, max = 50): CheckResult {
  const catalog = catalogFromFiles(catalogFiles());
  const { name, version } = catalog.parseRef(header.ontology);
  const ontology = catalog.get(name, version);
  const r: CheckResult = { errors: [], warnings: 0, duplicateKeys: [], missingEndpoints: [], endpointErrors: [] };
  r.errors.push(...validateHeader(header, catalog, PRINCIPAL));
  const nodeTypes = new Map<string, string>();
  const linkKeys = new Set<string>();
  const links: { type: string; source: Ref; target: Ref }[] = [];
  let index = 0;
  for (const item of items) {
    const v = validateItem(item, {
      ontology,
      catalog,
      graphId: header.graph,
      seq: 0,
      index: index++,
      evidenceCatalog: header.evidence_catalog ?? {},
      principal: PRINCIPAL,
      importing: false,
    });
    for (const e of v.errors) if (r.errors.length < max) r.errors.push(e);
    r.warnings += v.warnings.length;
    if (item.op === "upsert_node") {
      if (nodeTypes.has(item.key) && r.duplicateKeys.length < max) r.duplicateKeys.push(item.key);
      nodeTypes.set(item.key, item.type);
    } else if (item.op === "upsert_link") {
      const key = `${item.type}|${JSON.stringify(item.source)}|${JSON.stringify(item.target)}`;
      if (linkKeys.has(key) && r.duplicateKeys.length < max) r.duplicateKeys.push(key);
      linkKeys.add(key);
      links.push({ type: item.type, source: item.source, target: item.target });
    }
  }
  for (const l of links) {
    for (const end of ["source", "target"] as const) {
      const ref = l[end] as { key?: string };
      const type = ref.key === undefined ? undefined : nodeTypes.get(ref.key);
      if (type === undefined) {
        if (r.missingEndpoints.length < max) r.missingEndpoints.push(`${l.type} ${end} ${JSON.stringify(ref)}`);
        continue;
      }
      const e = checkEndpoint(
        ontology,
        l.type,
        end,
        { graph_id: header.graph, ontology: "database", type },
        header.graph,
      );
      if (e !== null && r.endpointErrors.length < max) r.endpointErrors.push(`${l.type} ${end} ${type}: ${e.message}`);
    }
  }
  return r;
}
