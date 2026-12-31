// The optional `audience` header key (FOUNDATIONS-BRIEF 1.ter), its normalisation by the loader, the default table
// of compose/config/audiences.yaml and the audienceOf fallback.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { documentHeaderSchema } from "../../src/ontology/grammar.ts";
import {
  audienceOf,
  CatalogError,
  catalogFromFiles,
  loadAudienceTable,
  loadCatalog,
  parseAudienceTable,
} from "../../src/ontology/index.ts";
import { CATALOG_DIR, demoDocument, yamlOf } from "./helpers.ts";

const AUDIENCES_FILE = fileURLToPath(new URL("../../../compose/config/audiences.yaml", import.meta.url));
const FILE = "catalog/demo/1.0.0.yaml";
const shipped = ["anchors", "technical"].map((name) => {
  const file = join(CATALOG_DIR, name, "1.0.0.yaml");
  return { file, text: readFileSync(file, "utf8") };
});

function header(audience: unknown) {
  const d = demoDocument();
  if (audience !== undefined) d.audience = audience;
  return documentHeaderSchema.safeParse(d);
}

function demoCatalog(audience?: unknown) {
  const d = demoDocument();
  if (audience !== undefined) d.audience = audience;
  return catalogFromFiles([...shipped, { file: FILE, text: yamlOf(d) }]);
}

describe("audience header key", () => {
  it("accepts no key, one value and a list of one or two distinct values", () => {
    expect(header(undefined).success).toBe(true);
    expect(header("business").success).toBe(true);
    expect(header(["technical"]).success).toBe(true);
    expect(header(["business", "technical"]).success).toBe(true);
  });

  it("refuses a third value, a duplicate, an unknown value and an empty list", () => {
    expect(header(["business", "technical", "governance"]).success).toBe(false);
    expect(header(["business", "business"]).success).toBe(false);
    expect(header("operations").success).toBe(false);
    expect(header(["business", "operations"]).success).toBe(false);
    expect(header([]).success).toBe(false);
  });

  it("is reported by the loader with its path", () => {
    try {
      demoCatalog(["business", "business"]);
      expect.unreachable("the duplicate must be refused");
    } catch (e) {
      expect(e).toBeInstanceOf(CatalogError);
      expect((e as CatalogError).issues.some((i) => i.file === FILE && i.path.startsWith("audience"))).toBe(true);
    }
  });

  it("is exposed by the loaded ontology as a list, empty when absent", () => {
    expect(demoCatalog().get("demo").audience).toEqual([]);
    expect(demoCatalog("governance").get("demo").audience).toEqual(["governance"]);
    expect(demoCatalog(["technical", "business"]).get("demo").audience).toEqual(["technical", "business"]);
  });
});

describe("audienceOf", () => {
  const table = parseAudienceTable("ontologies:\n  demo: business\n  technical: [technical, governance]\n");

  it("prefers the ontology's own key, then the table, then nothing", () => {
    expect(audienceOf(demoCatalog("governance"), table, "demo")).toEqual(["governance"]);
    expect(audienceOf(demoCatalog(), table, "demo")).toEqual(["business"]);
    expect(audienceOf(demoCatalog(), table, "technical")).toEqual(["technical", "governance"]);
    expect(audienceOf(demoCatalog(), table, "anchors")).toEqual([]);
    expect(audienceOf(demoCatalog(), table, "unknown")).toEqual([]);
    expect(audienceOf(demoCatalog(), {}, "demo")).toEqual([]);
  });

  it("reads the declared key of the version asked", () => {
    expect(audienceOf(demoCatalog("technical"), table, "demo", "1.0.0")).toEqual(["technical"]);
  });
});

describe("audiences table file", () => {
  const dir = mkdtempSync(join(tmpdir(), "kanopai-audiences-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("is an empty table when the file is absent or empty", () => {
    expect(loadAudienceTable(join(dir, "missing.yaml"))).toEqual({});
    expect(parseAudienceTable("")).toEqual({});
  });

  it("refuses a bad value, an unknown key and invalid YAML", () => {
    expect(() => parseAudienceTable("ontologies:\n  demo: operations\n")).toThrow(/audiences file/);
    expect(() => parseAudienceTable("ontologies:\n  demo: [business, business]\n")).toThrow(/distinct/);
    expect(() => parseAudienceTable("defaults: {}\n")).toThrow(/audiences file/);
    expect(() => parseAudienceTable("ontologies: [\n")).toThrow(/not valid YAML/);
  });

  it("loads a file", () => {
    const file = join(dir, "audiences.yaml");
    writeFileSync(file, "ontologies:\n  process: business\n");
    expect(loadAudienceTable(file)).toEqual({ process: ["business"] });
  });

  it("compose/config/audiences.yaml covers exactly the catalog's ontologies without their own audience key", () => {
    const table = loadAudienceTable(AUDIENCES_FILE);
    const names = [
      ...new Set(
        loadCatalog(CATALOG_DIR)
          .list()
          .filter((o) => o.audience.length === 0)
          .map((o) => o.name),
      ),
    ].sort();
    expect(Object.keys(table).sort()).toEqual(names);
    expect(table).toEqual({
      technical: ["technical"],
      database: ["technical"],
      data_access: ["technical"],
      functional: ["business"],
      process: ["business"],
      governance: ["governance"],
      anchors: ["governance"],
    });
  });
});
