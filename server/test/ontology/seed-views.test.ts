// The seed views of compose/config/seed-views.ndjson pass the kernel's own header and item validation against
// catalog/view/1.0.0.yaml, as the steward submits them (FOUNDATIONS-BRIEF F3).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { DeltaItem, Principal, SubmissionHeader } from "../../src/contract/index.ts";
import { loadCatalog, validateHeader, validateItem } from "../../src/ontology/index.ts";
import { CATALOG_DIR } from "./helpers.ts";

const STEWARD: Principal = {
  id: "steward",
  kind: "person",
  team: "platform",
  roles: ["steward", "importer"],
  evidence_families: ["human", "document", "code", "configuration", "contract", "inference"],
  write: { graphs: ["*"], anchors: ["*"] },
  acts_for: [],
};

const lines = readFileSync(join(CATALOG_DIR, "..", "compose", "config", "seed-views.ndjson"), "utf8")
  .split("\n")
  .filter((l) => l.trim() !== "")
  .map((l) => JSON.parse(l) as unknown);
const HEADER = (lines[0] as { header: SubmissionHeader }).header;
const ITEMS = lines.slice(1) as DeltaItem[];

describe("seed views", () => {
  it("validate against the published view ontology", () => {
    const catalog = loadCatalog(CATALOG_DIR);
    expect(validateHeader(HEADER, catalog, STEWARD)).toEqual([]);
    const errors = ITEMS.flatMap(
      (item, index) =>
        validateItem(item, {
          ontology: catalog.get("view", "1.1.0"),
          catalog,
          graphId: HEADER.graph,
          seq: 0,
          index,
          evidenceCatalog: HEADER.evidence_catalog ?? {},
          principal: STEWARD,
          importing: false,
        }).errors,
    );
    expect(errors).toEqual([]);
    expect(ITEMS).toHaveLength(41);
    expect((ITEMS as { key: string }[]).slice(-18).map((i) => i.key)).toEqual([
      "view:parts_map",
      "view:part_components",
      "view:part_types",
      "view:type_methods",
      "view:remote_sequence",
      "view:code_sequence",
      "view:sequence_entries",
      "view:process_flow",
      "view:tables_reached",
      "view:table_reach",
      "view:table_use",
      "view:screen_reach",
      "view:map_elements",
      "view:map_links",
      "view:map_members",
      "view:map_search",
      "view:map_thread",
      "view:map_points",
    ]);
    const bad = { ...(ITEMS[0] as DeltaItem & { attributes: Record<string, unknown> }) };
    bad.attributes = { ...bad.attributes, presentation: "chart" };
    const ctx = {
      ontology: catalog.get("view", "1.1.0"),
      catalog,
      graphId: HEADER.graph,
      seq: 0,
      index: 0,
      evidenceCatalog: HEADER.evidence_catalog ?? {},
      principal: STEWARD,
      importing: false,
    };
    expect(validateItem(bad as DeltaItem, ctx).errors).not.toEqual([]);
  });

  it("need view@1.1.0: the presentation diagram of the platform views is an error in view@1.0.0", () => {
    const catalog = loadCatalog(CATALOG_DIR);
    const diagrams = ITEMS.filter(
      (i) => (i as DeltaItem & { attributes: { presentation?: string } }).attributes?.presentation === "diagram",
    );
    expect(diagrams.map((i) => (i as { key: string }).key)).toEqual([
      "view:system_map",
      "view:application_layers",
      "view:parts_map",
      "view:part_components",
    ]);
    expect(HEADER.ontology).toBe("view@1.1.0");
    for (const [version, ok] of [
      ["1.0.0", false],
      ["1.1.0", true],
    ] as const) {
      const errors = diagrams.flatMap(
        (item, index) =>
          validateItem(item, {
            ontology: catalog.get("view", version),
            catalog,
            graphId: HEADER.graph,
            seq: 0,
            index,
            evidenceCatalog: HEADER.evidence_catalog ?? {},
            principal: STEWARD,
            importing: false,
          }).errors,
      );
      expect(errors.length === 0, version).toBe(ok);
    }
  });

  it("tells a shared program by one rule: the change view and the map views carry the same text", () => {
    const text = (key: string) =>
      (ITEMS as unknown as { key: string; attributes: { cypher: string } }[])
        .find((i) => i.key === `view:${key}`)
        ?.attributes.cypher.replace(/\s+/g, " ") ?? "";
    // which programs are shared, whose own code proves a path, and how far it is followed
    const rule = [
      /launched >= \d+ AND launched \* \d+ >= jobs/,
      /any\(k IN r\.path WHERE k IN shared\)/,
      /MATCH \(m:Node\)-\[a:DEPENDS_ON\]->\(d\) WHERE left\(a\.graph_id, 12\) = 'data_access\/'[^{]*?m\.retired = false/,
      /MATCH p = ANY SHORTEST \(m\).*?\(c:Node WHERE c IN own\)/,
    ].map((r) => r.exec(text("table_use"))?.[0] ?? "absent");
    expect(rule).not.toContain("absent");
    const block = (key: string) => {
      const c = text(key);
      return c.slice(
        c.indexOf("CALL () { MATCH (g:Graph) WHERE g.id >= '' AND g.ontology = 'batch'"),
        c.indexOf("AS lent }"),
      );
    };
    for (const key of ["map_links", "map_members", "map_thread"])
      for (const part of rule) expect(block(key), key).toContain(part);
    const same = (key: string) =>
      block(key)
        .replace("CALL (shared, reaches)", "CALL (shared)")
        .replace(/size\(shared\) > 0.*?(?= MATCH)/, "size(shared) > 0");
    expect(same("map_members")).toBe(same("map_links"));
    expect(same("map_thread")).toBe(same("map_links"));
  });
});
