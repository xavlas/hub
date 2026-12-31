// One failing fixture per loader rule of DESIGN.md 3.1, each with the expected file and path.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CatalogError, catalogFromFiles, checkDraft, loadCatalog } from "../../src/ontology/index.ts";
import { at, CATALOG_DIR, demoDocument, yamlOf } from "./helpers.ts";

vi.mock(import("../../src/core/index.ts"), async (importOriginal) => {
  const { coreWithFallback } = await import("./core-shim.ts");
  return coreWithFallback(await importOriginal());
});

const FILE = "catalog/demo/1.0.0.yaml";
const shipped = ["anchors", "technical"].map((name) => {
  const file = join(CATALOG_DIR, name, "1.0.0.yaml");
  return { file, text: readFileSync(file, "utf8") };
});

function issuesOf(text: string, file = FILE) {
  try {
    catalogFromFiles([...shipped, { file, text }]);
  } catch (e) {
    if (e instanceof CatalogError) return e.issues;
    throw e;
  }
  return [];
}

type Doc = Record<string, unknown>;
const rules: { rule: string; change: (d: Doc) => void; path: string; message?: RegExp; file?: string }[] = [
  {
    rule: "grammar version",
    change: (d) => {
      d.kanopai_ontology = 2;
    },
    path: "kanopai_ontology",
  },
  {
    rule: "unknown top-level key",
    change: (d) => {
      d.extra = true;
    },
    path: "extra",
    message: /unknown key/,
  },
  {
    rule: "ontology name syntax",
    change: (d) => {
      d.ontology = "Demo";
    },
    path: "ontology",
  },
  {
    rule: "ontology equals directory",
    change: (d) => {
      d.ontology = "other";
    },
    path: "ontology",
    message: /directory/,
  },
  {
    rule: "version equals file name",
    change: (d) => {
      d.version = "1.0.1";
    },
    path: "version",
    message: /file name/,
  },
  {
    rule: "version syntax",
    change: (d) => {
      d.version = "1.0";
    },
    path: "version",
  },
  {
    rule: "status",
    change: (d) => {
      d.status = "draft";
    },
    path: "status",
  },
  {
    rule: "proposal key",
    change: (d) => {
      d.proposal = "p-1";
    },
    path: "proposal",
  },
  {
    rule: "id_pattern placeholder",
    change: (d) => {
      at(d, "graph").id_pattern = "demo/{repository}";
    },
    path: "graph.id_pattern",
    message: /scope_anchor_types/,
  },
  {
    rule: "id_pattern gives a graph id",
    change: (d) => {
      at(d, "graph").id_pattern = "Demo {application}";
    },
    path: "graph.id_pattern",
  },
  {
    rule: "many_per_scope documents its suffix",
    change: (d) => {
      at(d, "graph").cardinality = "many_per_scope";
    },
    path: "graph.id_pattern",
    message: /many_per_scope requires a pattern ending with the suffix/,
  },
  {
    rule: "suffix placeholder syntax",
    change: (d) => {
      Object.assign(at(d, "graph"), { cardinality: "many_per_scope", id_pattern: "demo/{application}[-{Part}]" });
    },
    path: "graph.id_pattern",
    message: /suffix placeholder "\{Part\}"/,
  },
  {
    rule: "suffix only for many_per_scope",
    change: (d) => {
      at(d, "graph").id_pattern = "demo/{application}[-{part}]";
    },
    path: "graph.id_pattern",
    message: /requires cardinality many_per_scope/,
  },
  {
    rule: "single has no scope",
    change: (d) => {
      at(d, "graph").cardinality = "single";
    },
    path: "graph.scope_anchor_types",
  },
  {
    rule: "scope anchor type",
    change: (d) => {
      at(d, "graph").scope_anchor_types = ["server"];
    },
    path: "graph.scope_anchor_types.0",
  },
  {
    rule: "replace mode",
    change: (d) => {
      at(d, "graph").replace = "all";
    },
    path: "graph.replace",
  },
  {
    rule: "node type name",
    change: (d) => {
      at(d, "node_types").BadName = at(d, "node_types.screen");
    },
    path: "node_types.BadName",
  },
  {
    rule: "unresolved_anchor is reserved",
    change: (d) => {
      at(d, "node_types").unresolved_anchor = at(d, "node_types.screen");
    },
    path: "node_types.unresolved_anchor",
    message: /reserved/,
  },
  {
    rule: "node type description",
    change: (d) => {
      delete at(d, "node_types.screen").description;
    },
    path: "node_types.screen.description",
  },
  {
    rule: "unknown node type field",
    change: (d) => {
      at(d, "node_types.screen").colour = "red";
    },
    path: "node_types.screen.colour",
  },
  {
    rule: "anchor mode",
    change: (d) => {
      at(d, "node_types.screen").anchor = "maybe";
    },
    path: "node_types.screen.anchor",
  },
  {
    rule: "anchor self outside anchors",
    change: (d) => {
      Object.assign(at(d, "node_types.screen"), { anchor: "self", anchor_types: ["application"] });
    },
    path: "node_types.screen.anchor",
    message: /anchors ontology/,
  },
  {
    rule: "anchor required lists types",
    change: (d) => {
      at(d, "node_types.module").anchor_types = [];
    },
    path: "node_types.module.anchor_types",
  },
  {
    rule: "anchor inherit takes no types",
    change: (d) => {
      at(d, "node_types.screen").anchor_types = ["team"];
    },
    path: "node_types.screen.anchor_types",
  },
  {
    rule: "gap rule",
    change: (d) => {
      at(d, "node_types.screen").gap = "sometimes";
    },
    path: "node_types.screen.gap",
  },
  {
    rule: "resolves_evidence family",
    change: (d) => {
      at(d, "node_types.screen").resolves_evidence = ["magic"];
    },
    path: "node_types.screen.resolves_evidence.0",
  },
  {
    rule: "writers syntax",
    change: (d) => {
      at(d, "node_types.screen").writers = ["steward"];
    },
    path: "node_types.screen.writers.0",
  },
  {
    rule: "writers role",
    change: (d) => {
      at(d, "node_types.screen").writers = ["role:admin"];
    },
    path: "node_types.screen.writers.0",
  },
  {
    rule: "label_attribute declared",
    change: (d) => {
      at(d, "node_types.screen").label_attribute = "name";
    },
    path: "node_types.screen.label_attribute",
  },
  {
    rule: "form declared",
    change: (d) => {
      at(d, "node_types.rule").form = ["kind", "colour"];
    },
    path: "node_types.rule.form.1",
  },
  {
    rule: "fingerprint declared",
    change: (d) => {
      at(d, "node_types.rule").fingerprint = "hash";
    },
    path: "node_types.rule.fingerprint",
  },
  {
    rule: "fingerprint is a string attribute",
    change: (d) => {
      at(d, "node_types.rule").fingerprint = "weight";
    },
    path: "node_types.rule.fingerprint",
    message: /string attribute/,
  },
  {
    rule: "locator declared",
    change: (d) => {
      at(d, "node_types.rule").locator = ["file"];
    },
    path: "node_types.rule.locator.0",
  },
  {
    rule: "fallback key declared",
    change: (d) => {
      at(d, "node_types.rule").fallback_keys = [["name", "line"]];
    },
    path: "node_types.rule.fallback_keys.0.1",
  },
  {
    rule: "at most 3 fallback keys",
    change: (d) => {
      at(d, "node_types.rule").fallback_keys = [["name"], ["kind"], ["weight"], ["ratio"]];
    },
    path: "node_types.rule.fallback_keys",
  },
  {
    rule: "empty fallback key",
    change: (d) => {
      at(d, "node_types.rule").fallback_keys = [[]];
    },
    path: "node_types.rule.fallback_keys.0",
  },
  {
    rule: "natural key pattern compiles",
    change: (d) => {
      at(d, "node_types.rule.natural_key").pattern = "^rule:([";
    },
    path: "node_types.rule.natural_key.pattern",
  },
  {
    rule: "natural key example matches",
    change: (d) => {
      at(d, "node_types.rule.natural_key").example = "r1";
    },
    path: "node_types.rule.natural_key.example",
  },
  {
    rule: "natural key template",
    change: (d) => {
      delete at(d, "node_types.rule.natural_key").template;
    },
    path: "node_types.rule.natural_key.template",
  },
  {
    rule: "attribute name syntax",
    change: (d) => {
      at(d, "node_types.screen.attributes").Title = { type: "string" };
    },
    path: "node_types.screen.attributes.Title",
  },
  {
    rule: "attribute starting with _",
    change: (d) => {
      at(d, "node_types.screen.attributes")._hash = { type: "string" };
    },
    path: "node_types.screen.attributes._hash",
  },
  {
    rule: "reserved attribute",
    change: (d) => {
      at(d, "node_types.screen.attributes").status = { type: "string" };
    },
    path: "node_types.screen.attributes.status",
    message: /reserved/,
  },
  {
    rule: "attribute type",
    change: (d) => {
      at(d, "node_types.screen.attributes").title = { type: "str" };
    },
    path: "node_types.screen.attributes.title.type",
  },
  {
    rule: "enum lists values",
    change: (d) => {
      at(d, "node_types.screen.attributes").kind = { type: "enum" };
    },
    path: "node_types.screen.attributes.kind.values",
  },
  {
    rule: "values only on enum",
    change: (d) => {
      at(d, "node_types.screen.attributes").title = { type: "string", values: ["a"] };
    },
    path: "node_types.screen.attributes.title.values",
  },
  {
    rule: "max_length only on strings",
    change: (d) => {
      at(d, "node_types.screen.attributes").n = { type: "integer", max_length: 3 };
    },
    path: "node_types.screen.attributes.n.max_length",
  },
  {
    rule: "unknown attribute field",
    change: (d) => {
      at(d, "node_types.screen.attributes").title = { type: "string", optional: true };
    },
    path: "node_types.screen.attributes.title.optional",
  },
  {
    rule: "group member",
    change: (d) => {
      d.type_groups = { things: ["rule", "page"] };
    },
    path: "type_groups.things.1",
  },
  {
    rule: "nested group",
    change: (d) => {
      d.type_groups = { things: ["rule", "@missing"] };
    },
    path: "type_groups.things.1",
  },
  {
    rule: "group cycle",
    change: (d) => {
      d.type_groups = { things: ["rule", "@more"], more: ["@things"] };
    },
    path: "type_groups.things",
    message: /itself/,
  },
  {
    rule: "link type name",
    change: (d) => {
      at(d, "link_types")["Shows-Rule"] = at(d, "link_types.shows");
    },
    path: "link_types.Shows-Rule",
  },
  {
    rule: "link class required",
    change: (d) => {
      delete at(d, "link_types.shows").class;
    },
    path: "link_types.shows.class",
  },
  {
    rule: "link class valid",
    change: (d) => {
      at(d, "link_types.shows").class = "calls";
    },
    path: "link_types.shows.class",
  },
  {
    rule: "endpoints present",
    change: (d) => {
      at(d, "link_types.shows").source = [];
    },
    path: "link_types.shows.source",
  },
  {
    rule: "endpoint type",
    change: (d) => {
      at(d, "link_types.shows").source = ["page"];
    },
    path: "link_types.shows.source.0",
    message: /unknown node type/,
  },
  {
    rule: "endpoint group",
    change: (d) => {
      at(d, "link_types.shows").target = ["@nothing"];
    },
    path: "link_types.shows.target.0",
    message: /unknown type group/,
  },
  {
    rule: "endpoint ontology",
    change: (d) => {
      at(d, "link_types.implements_rule").source = ["functional/rule"];
    },
    path: "link_types.implements_rule.source.0",
    message: /unknown ontology/,
  },
  {
    rule: "endpoint type of another ontology",
    change: (d) => {
      at(d, "link_types.implements_rule").source = ["technical/@nothing"];
    },
    path: "link_types.implements_rule.source.0",
    message: /technical/,
  },
  {
    rule: "anchor endpoint type",
    change: (d) => {
      at(d, "link_types.about").target = ["anchors/server"];
    },
    path: "link_types.about.target.0",
  },
  {
    rule: "typical syntax",
    change: (d) => {
      at(d, "link_types.shows").typical = ["screen=>rule"];
    },
    path: "link_types.shows.typical.0",
  },
  {
    rule: "typical types",
    change: (d) => {
      at(d, "link_types.shows").typical = ["screen->page"];
    },
    path: "link_types.shows.typical.0",
  },
  {
    rule: "link locator declared",
    change: (d) => {
      at(d, "link_types.shows").locator = ["line"];
    },
    path: "link_types.shows.locator.0",
  },
  {
    rule: "link writers",
    change: (d) => {
      at(d, "link_types.shows").writers = ["anyone"];
    },
    path: "link_types.shows.writers.0",
  },
  {
    rule: "link attribute reserved",
    change: (d) => {
      at(d, "link_types.shows.attributes").link_state = { type: "string" };
    },
    path: "link_types.shows.attributes.link_state",
  },
  {
    rule: "constraint kind",
    change: (d) => {
      (d.constraints as Doc[]).push({ id: "x", kind: "node_is_nice", node_types: ["rule"], description: "x" });
    },
    path: "constraints.4.kind",
  },
  {
    rule: "constraint id syntax",
    change: (d) => {
      ((d.constraints as Doc[])[0] as Doc).id = "Rules";
    },
    path: "constraints.0.id",
  },
  {
    rule: "constraint id unique",
    change: (d) => {
      ((d.constraints as Doc[])[1] as Doc).id = "rules_shown";
    },
    path: "constraints.1.id",
    message: /duplicate/,
  },
  {
    rule: "constraint node type",
    change: (d) => {
      ((d.constraints as Doc[])[0] as Doc).node_types = ["rule", "page"];
    },
    path: "constraints.0.node_types.1",
  },
  {
    rule: "constraint group",
    change: (d) => {
      ((d.constraints as Doc[])[0] as Doc).node_types = ["@nothing"];
    },
    path: "constraints.0.node_types.0",
  },
  {
    rule: "constraint class",
    change: (d) => {
      ((d.constraints as Doc[])[0] as Doc).class = "calls";
    },
    path: "constraints.0.class",
  },
  {
    rule: "constraint direction",
    change: (d) => {
      delete ((d.constraints as Doc[])[0] as Doc).direction;
    },
    path: "constraints.0.direction",
  },
  {
    rule: "constraint anchor type",
    change: (d) => {
      ((d.constraints as Doc[])[1] as Doc).anchor_type = "server";
    },
    path: "constraints.1.anchor_type",
  },
  {
    rule: "constraint attribute declared",
    change: (d) => {
      ((d.constraints as Doc[])[2] as Doc).attribute = "subtitle";
    },
    path: "constraints.2.attribute",
  },
  {
    rule: "constraint link type",
    change: (d) => {
      ((d.constraints as Doc[])[3] as Doc).link_types = ["implements_rule", "calls"];
    },
    path: "constraints.3.link_types.1",
  },
  {
    rule: "constraint field of another kind",
    change: (d) => {
      ((d.constraints as Doc[])[3] as Doc).node_types = ["rule"];
    },
    path: "constraints.3.node_types",
  },
];

describe("loader rules", () => {
  it("accepts the unbroken demo document", () => {
    expect(issuesOf(yamlOf(demoDocument()))).toEqual([]);
  });

  it("accepts many_per_scope with a suffix placeholder that is not a scope anchor type", () => {
    const doc = demoDocument();
    Object.assign(at(doc, "graph"), { cardinality: "many_per_scope", id_pattern: "demo/{application}[-{schema}]" });
    expect(issuesOf(yamlOf(doc))).toEqual([]);
  });

  for (const r of rules) {
    it(`rejects: ${r.rule}`, () => {
      const doc = demoDocument();
      r.change(doc);
      const issues = issuesOf(yamlOf(doc), r.file ?? FILE);
      expect(issues).toContainEqual(
        expect.objectContaining({
          file: r.file ?? FILE,
          path: r.path,
          ...(r.message ? { message: expect.stringMatching(r.message) } : {}),
        }),
      );
    });
  }

  it("rejects duplicate keys and syntax errors with their position", () => {
    const issues = issuesOf("kanopai_ontology: 1\nontology: demo\nontology: demo\n");
    expect(issues).toContainEqual(expect.objectContaining({ file: FILE, path: "line 3, column 1" }));
    expect(issuesOf("kanopai_ontology: [1\n")[0]).toEqual(
      expect.objectContaining({ file: FILE, path: expect.stringMatching(/^line \d+, column \d+$/) }),
    );
  });

  it("rejects a document that is not a mapping", () => {
    expect(issuesOf("- a\n- b\n")).toContainEqual(expect.objectContaining({ path: "(document)" }));
  });

  it("expands merge keys and drops x- keys", () => {
    const text = [
      "x-base: &base",
      "  description: A screen.",
      "  natural_key: { template: 'screen:{id}', example: 'screen:s1' }",
      "  anchor: inherit",
      "  gap: never",
      yamlOf({ ...demoDocument(), node_types: undefined, link_types: {}, constraints: [], type_groups: {} }),
      "node_types:",
      "  screen:",
      "    <<: *base",
      "    description: Overridden.",
    ].join("\n");
    const catalog = catalogFromFiles([...shipped, { file: FILE, text }]);
    const demo = catalog.get("demo");
    expect(demo.node_types.screen?.description).toBe("Overridden.");
    expect(demo.node_types.screen?.gap).toBe("never");
    expect(Object.keys(demo.expanded as object)).not.toContain("x-base");
    expect(JSON.stringify(demo.expanded)).not.toContain("<<");
  });

  it("loads a catalog directory and reports a misnamed file with the other issues", () => {
    const dir = mkdtempSync(join(tmpdir(), "kanopai-catalog-"));
    try {
      for (const name of ["anchors", "technical"]) {
        mkdirSync(join(dir, name));
        copyFileSync(join(CATALOG_DIR, name, "1.0.0.yaml"), join(dir, name, "1.0.0.yaml"));
      }
      mkdirSync(join(dir, "demo"));
      writeFileSync(join(dir, "demo", "1.0.0.yaml"), yamlOf(demoDocument()));
      expect(
        loadCatalog(dir)
          .list()
          .map((o) => o.ref),
      ).toEqual(["anchors@1.0.0", "demo@1.0.0", "technical@1.0.0"]);
      writeFileSync(join(dir, "demo", "1.0.1.yml"), "x");
      const broken = demoDocument();
      broken.status = "draft";
      writeFileSync(join(dir, "demo", "1.0.0.yaml"), yamlOf(broken));
      let error: unknown;
      try {
        loadCatalog(dir);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(CatalogError);
      expect((error as CatalogError).issues).toEqual([
        expect.objectContaining({ file: join(dir, "demo", "1.0.1.yml"), path: "(file)" }),
        expect.objectContaining({ file: join(dir, "demo", "1.0.0.yaml"), path: "status" }),
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("checkDraft", () => {
  const catalog = catalogFromFiles(shipped);

  it("accepts a valid draft that links to loaded ontologies", () => {
    expect(checkDraft(yamlOf(demoDocument()), catalog)).toEqual([]);
  });

  it("lists the issues of a broken draft as path: message", () => {
    const doc = demoDocument();
    at(doc, "link_types.implements_rule").source = ["functional/rule"];
    at(doc, "node_types.rule").form = ["colour"];
    const issues = checkDraft(yamlOf(doc), catalog);
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^node_types\.rule\.form\.0: /),
        expect.stringMatching(/^link_types\.implements_rule\.source\.0: .*unknown ontology/),
      ]),
    );
  });

  it("never throws, even on text that is not YAML", () => {
    expect(checkDraft("{ not: yaml: at all", catalog).length).toBeGreaterThan(0);
    expect(checkDraft("", catalog).length).toBeGreaterThan(0);
  });

  it("flags a version already in the catalog", () => {
    const text = readFileSync(join(CATALOG_DIR, "anchors", "1.0.0.yaml"), "utf8");
    expect(checkDraft(text, catalog)).toEqual(["version: anchors@1.0.0 is already in the catalog"]);
  });
});
