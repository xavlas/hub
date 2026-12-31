// What a version brings, computed from the delivered ontology files themselves (read as get_ontology serves them:
// merge keys resolved), and how far behind a graph is.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  diffDetail,
  diffSentence,
  lagOf,
  marksOf,
  newSentences,
  type OntologySchema,
  readSchema,
  removedOf,
  sortVersions,
  versionDiff,
} from "../../src/tower/catalog/versions.ts";

// The frontend has no YAML reader; the server's one reads the files the hub serves.
const { parse } = createRequire(resolve(process.cwd(), "server/package.json"))("yaml") as {
  parse: (text: string, options: { merge: boolean }) => unknown;
};
const schema = (name: string, version: string): OntologySchema =>
  readSchema(parse(readFileSync(resolve(process.cwd(), `catalog/${name}/${version}.yaml`), "utf8"), { merge: true }));

describe("versions", () => {
  it("orders versions by number, not as text, and says how far behind a graph is", () => {
    expect(sortVersions(["1.10.0", "1.2.0", "1.9.1", "0.9.0"])).toEqual(["0.9.0", "1.2.0", "1.9.1", "1.10.0"]);
    const versions = ["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0"];
    expect(lagOf("1.4.0", versions)).toBe(0);
    expect(lagOf("1.3.0", versions)).toBe(1);
    expect(lagOf("1.0.0", versions)).toBe(4);
    expect(lagOf("0.1.0", versions)).toBeNull();
  });

  it("data_access 1.2.0 brings one type and two links, nothing removed", () => {
    const before = schema("data_access", "1.1.0");
    const after = schema("data_access", "1.2.0");
    const diff = versionDiff(before, after);
    expect(diff.types.added).toEqual(["descriptor"]);
    expect(diff.links.added.sort()).toEqual(["descriptor_binding", "descriptor_declares"]);
    expect(diffSentence(diff)).toBe("+ 1 type, + 2 liens");
    expect(diffDetail(diff, after)).toBe(
      "Ajoute le type descriptor et les liens descriptor_binding et descriptor_declares.",
    );
    expect(removedOf(diff)).toEqual([]);
    const marks = marksOf(diff);
    expect(marks.newTypes.has("descriptor")).toBe(true);
    expect(marks.newLinks.has("descriptor_binding")).toBe(true);
    expect(marksOf(null).newTypes.size).toBe(0);
  });

  it("web_ui 1.2.0 adds attributes to template and widens enums, counted as modifications", () => {
    const before = schema("web_ui", "1.1.0");
    const after = schema("web_ui", "1.2.0");
    const diff = versionDiff(before, after);
    expect(diff.attributes.template?.added.sort()).toEqual(["widget_kind", "widget_name"]);
    expect(diffSentence(diff)).toMatch(/^\+ 2 attributs, \d+ modifications$/);
    expect(diffDetail(diff, after)).toMatch(/^Le type template gagne widget_kind et widget_name ; /);
    expect(marksOf(diff).added.get("template")?.sort()).toEqual(["widget_kind", "widget_name"]);
    expect(marksOf(diff).modified.has("template")).toBe(true);
  });

  it("a first version and an unchanged schema say so", () => {
    const first = schema("batch", "1.0.0");
    expect(diffSentence(versionDiff(null, first))).toBe("première version");
    expect(diffDetail(versionDiff(null, first), first)).toBe("Première version : 3 types, 3 liens.");
    const same = versionDiff(schema("database", "1.0.0"), schema("database", "1.1.0"));
    expect(diffSentence(same)).toBe("aucun changement du schéma");
  });

  it("hides unresolved_anchor, which the schema never draws", () => {
    expect(schema("anchors", "1.1.0").types.map((t) => t.name)).not.toContain("unresolved_anchor");
  });

  it("keeps what the description adds for the version: the whole sentences that name the version", () => {
    const before = "A part. It has a name.";
    expect(newSentences(before, "A part. It has a name. Since 1.1.0 a part lists its components.", "1.1.0")).toEqual([
      "Since 1.1.0 a part lists its components.",
    ]);
    expect(
      newSentences(
        "A part, with its paths.",
        "A part, with its paths and, since 1.1.0, the components it declares.",
        "1.1.0",
      ),
    ).toEqual(["A part, with its paths and, since 1.1.0, the components it declares."]);
    expect(newSentences(before, "A part. It has a name. It may be deployed.", "1.2.0")).toEqual([
      "It may be deployed.",
    ]);
    expect(newSentences(null, "A part.", "1.0.0")).toEqual([]);
  });
});
