// docs/examples/ontology-drafts: the two drafts of use cases 2 and 5 stay valid for the catalog's loader, without
// being in catalog/. A draft that stops loading (a grammar change, a renamed technical type) fails here.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkDraft, loadCatalog, parseOntology } from "../../src/ontology/index.ts";
import { CATALOG_DIR } from "./helpers.ts";

const DRAFTS_DIR = fileURLToPath(new URL("../../../docs/examples/ontology-drafts/", import.meta.url));
const catalog = loadCatalog(CATALOG_DIR);

describe.each([
  ["dependencies", "dependencies-1.0.0.yaml"],
  ["contributions", "contributions-1.0.0.yaml"],
])("draft %s", (name, file) => {
  const text = readFileSync(`${DRAFTS_DIR}${file}`, "utf8");

  it("is not in the catalog", () => {
    expect(catalog.has(name)).toBe(false);
  });

  it("has no issue against the catalog's loader and its technical ontology", () => {
    expect(checkDraft(text, catalog)).toEqual([]);
    const ontology = parseOntology(text, file);
    expect(ontology.ref).toBe(`${name}@1.0.0`);
  });

  it("links into the technical graph through technical/file", () => {
    expect(text).toContain('"technical/file"');
  });
});

describe("draft contributions", () => {
  const text = readFileSync(`${DRAFTS_DIR}contributions-1.0.0.yaml`, "utf8");
  it("accepts only a hexadecimal pseudonym as a contributor key", () => {
    const pattern = /contributor:\{pseudonym\}.*pattern: '(.+)'/.exec(text)?.[1];
    expect(pattern).toBeDefined();
    const re = new RegExp(pattern as string);
    expect(re.test("contributor:3fa9c01d5e7b24a8")).toBe(true);
    expect(re.test("contributor:jane.doe@example.org")).toBe(false);
    expect(re.test("contributor:Jane Doe")).toBe(false);
  });
});
