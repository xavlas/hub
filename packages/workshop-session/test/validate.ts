// The kernel's own validation of a submission against the shipped catalog, for the tests of the closing batch here and
// in producers/workshop: the header (validateHeader) and every item (validateItem). Cross-graph endpoints are resolved
// by the kernel in the store, so `allows` checks a link's target graph against the link type's any_graph targets.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, Principal, SubmissionHeader } from "@kanopai/server/contract";
import { catalogFromFiles, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";

const CATALOG = fileURLToPath(new URL("../../../catalog/", import.meta.url));
export const catalog = catalogFromFiles(
  readdirSync(CATALOG).flatMap((dir) =>
    readdirSync(join(CATALOG, dir))
      .filter((f) => f.endsWith(".yaml"))
      .map((f) => ({ file: join(CATALOG, dir, f), text: readFileSync(join(CATALOG, dir, f), "utf8") })),
  ),
);

const OPERATOR: Principal = {
  id: "operator",
  kind: "person",
  team: "team-pilot",
  roles: [],
  evidence_families: ["code", "configuration", "contract", "document", "human", "inference"],
  write: { graphs: ["*"], anchors: ["application:toyapp"] },
  acts_for: [],
};

export function errorsOf(header: SubmissionHeader, items: readonly DeltaItem[]) {
  const ontology = catalog.get(header.ontology.split("@")[0] as string, header.ontology.split("@")[1]);
  return [
    ...validateHeader(header, catalog, OPERATOR),
    ...items.flatMap(
      (item, index) =>
        validateItem(item, {
          ontology,
          catalog,
          graphId: header.graph,
          seq: 0,
          index,
          evidenceCatalog: header.evidence_catalog ?? {},
          principal: OPERATOR,
          importing: false,
        }).errors,
    ),
  ];
}

/** Whether the link type of this ontology version accepts a target in that graph (by the graph's ontology). */
export const allows = (ontologyRef: string, type: string, graph: string): boolean => {
  const [name, version] = ontologyRef.split("@");
  return (catalog.get(name as string, version).link_types[type]?.target ?? []).some(
    (t) => t.scope === "any_graph" && t.ontology === graph.split("/")[0],
  );
};

/** The [link type, target graph] of every link of the items whose target is in another graph. */
export const crossGraphLinks = (items: readonly DeltaItem[]) =>
  items.flatMap((i) =>
    i.op === "upsert_link" && "graph" in i.target ? [[i.type, String(i.target.graph)] as const] : [],
  );
