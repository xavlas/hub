// The sample delta of the CLI tests holds real shapes: every item passes the kernel's own item validation (M2
// validateItem) against catalog/functional/1.0.0.yaml, so the tests do not drift from the published ontology.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Principal } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { catalogFromFiles, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import { HEADER, ITEMS } from "./sample.ts";

const CATALOG = fileURLToPath(new URL("../../../catalog/", import.meta.url));

const PRINCIPAL: Principal = {
  id: "functional-pilot",
  kind: "tool",
  team: "team-pilot",
  roles: [],
  evidence_families: ["document", "inference"],
  write: { graphs: ["functional/pilot"], anchors: ["application:pilot", "repository:pilot"] },
  acts_for: ["operator", "team-pilot"],
};

describe("sample delta", () => {
  it("validates against the published functional ontology", () => {
    const catalog = catalogFromFiles(
      readdirSync(CATALOG).flatMap((dir) =>
        readdirSync(join(CATALOG, dir))
          .filter((f) => f.endsWith(".yaml"))
          .map((f) => ({ file: join(CATALOG, dir, f), text: readFileSync(join(CATALOG, dir, f), "utf8") })),
      ),
    );
    const ontology = catalog.get("functional", "1.0.0");
    expect(validateHeader(HEADER, catalog, PRINCIPAL)).toEqual([]);
    const errors = ITEMS.flatMap(
      (item, index) =>
        validateItem(item, {
          ontology,
          catalog,
          graphId: HEADER.graph,
          seq: 0,
          index,
          evidenceCatalog: {},
          principal: PRINCIPAL,
          importing: false,
        }).errors,
    );
    expect(errors).toEqual([]);
  });
});
