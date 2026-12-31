// Checks a delta with the kernel's own validation (validateHeader, validateItem, checkEndpoint) against the catalog's
// database ontology: what the hub's server would answer, without a hub. Adapted from producers/database/test.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, Principal, Ref, SubmissionHeader, ValidationError } from "@kanopai/server/contract";
import {
  catalogFromFiles,
  checkEndpoint,
  validateHeader,
  validateItem,
} from "../../../../server/src/ontology/index.ts";

export const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const CATALOG = join(ROOT, "catalog");

export const PRINCIPAL: Principal = {
  id: "ddl",
  kind: "tool",
  team: "project",
  roles: [],
  evidence_families: ["tool", "inference"],
  write: { graphs: ["database/*"], anchors: ["application:*", "repository:*"] },
  acts_for: [],
};

function catalogFiles(): { file: string; text: string }[] {
  return readdirSync(CATALOG).flatMap((name) =>
    readdirSync(join(CATALOG, name))
      .filter((f) => f.endsWith(".yaml"))
      .map((f) => ({ file: join(CATALOG, name, f), text: readFileSync(join(CATALOG, name, f), "utf8") })),
  );
}

export interface CheckResult {
  errors: ValidationError[];
  warnings: number;
  duplicateKeys: string[];
  missingEndpoints: string[];
  endpointErrors: string[];
  /** Nodes and links of each declared gap, counted like the kernel's link_target_resolved_or_gap constraint. */
  linksToGapWithoutGap: string[];
}

/** Validates a whole delta: every item locally, then the link endpoints against the nodes of the delta. */
export function checkDelta(header: SubmissionHeader, items: Iterable<DeltaItem>, max = 50): CheckResult {
  const catalog = catalogFromFiles(catalogFiles());
  const { name, version } = catalog.parseRef(header.ontology);
  const ontology = catalog.get(name, version);
  const r: CheckResult = {
    errors: [],
    warnings: 0,
    duplicateKeys: [],
    missingEndpoints: [],
    endpointErrors: [],
    linksToGapWithoutGap: [],
  };
  r.errors.push(...validateHeader(header, catalog, PRINCIPAL));
  const nodes = new Map<string, { type: string; gap: boolean }>();
  const linkKeys = new Set<string>();
  const links: { type: string; source: Ref; target: Ref; gap: boolean }[] = [];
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
      if (nodes.has(item.key) && r.duplicateKeys.length < max) r.duplicateKeys.push(item.key);
      nodes.set(item.key, { type: item.type, gap: item.gap !== undefined });
    } else if (item.op === "upsert_link") {
      const key = `${item.type}|${JSON.stringify(item.source)}|${JSON.stringify(item.target)}`;
      if (linkKeys.has(key) && r.duplicateKeys.length < max) r.duplicateKeys.push(key);
      linkKeys.add(key);
      links.push({ type: item.type, source: item.source, target: item.target, gap: item.gap !== undefined });
    }
  }
  const resolved = new Set(
    ontology.constraints.filter((c) => c.kind === "link_target_resolved_or_gap").flatMap((c) => c.link_types),
  );
  for (const l of links) {
    for (const end of ["source", "target"] as const) {
      const ref = l[end] as { key?: string };
      const node = ref.key === undefined ? undefined : nodes.get(ref.key);
      if (node === undefined) {
        if (r.missingEndpoints.length < max) r.missingEndpoints.push(`${l.type} ${end} ${JSON.stringify(ref)}`);
        continue;
      }
      const e = checkEndpoint(
        ontology,
        l.type,
        end,
        { graph_id: header.graph, ontology: "database", type: node.type },
        header.graph,
      );
      if (e !== null && r.endpointErrors.length < max)
        r.endpointErrors.push(`${l.type} ${end} ${node.type}: ${e.message}`);
      if (end === "target" && node.gap && resolved.has(l.type) && !l.gap && r.linksToGapWithoutGap.length < max) {
        r.linksToGapWithoutGap.push(`${l.type} ${JSON.stringify(l.source)} -> ${ref.key}`);
      }
    }
  }
  return r;
}
