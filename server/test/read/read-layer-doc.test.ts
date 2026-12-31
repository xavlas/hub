import { describe, expect, it } from "vitest";
import {
  REL_TYPE,
  RELATION_CLASS_DEFINITIONS,
  RELATION_CLASSES,
  RESERVED_PROPERTIES,
} from "../../src/contract/index.ts";
import {
  cypherExamples,
  designDoc,
  designLabelProperties,
  documentedTokens,
  normalizeCypher,
  READ_ONLY_SENTENCE,
  readLayerDoc,
} from "./read-layer-doc.ts";

const doc = readLayerDoc();
const design = designDoc();
const tokens = documentedTokens(doc);

describe("docs/READ-LAYER.md", () => {
  it("states the read-only convention in the words of DESIGN.md section 7", () => {
    expect(design.replace(/\s+/g, " ")).toContain(READ_ONLY_SENTENCE);
    expect(doc.replace(/\s+/g, " ")).toContain(READ_ONLY_SENTENCE);
  });

  it("documents every label and the ten relationship types with their definitions", () => {
    for (const label of ["Graph", "Node", "Anchor", "Evidence", "Event", "Submission", "_Hub"]) {
      expect(tokens, label).toContain(label);
    }
    for (const cls of RELATION_CLASSES) {
      expect(doc).toContain(`| \`${REL_TYPE[cls]}\` | \`${cls}\` | ${RELATION_CLASS_DEFINITIONS[cls]} |`);
    }
  });

  it("documents every element property of section 2.2", () => {
    const missing = [...RESERVED_PROPERTIES, "_content_hash", "_form_hash"].filter((k) => !tokens.has(k));
    expect(missing).toEqual([]);
  });

  it("documents every property of Graph, Evidence, Event and Submission of section 2.2", () => {
    for (const label of ["Graph", "Evidence", "Event", "Submission"]) {
      const properties = designLabelProperties(design, label);
      expect(properties.length, label).toBeGreaterThan(5);
      expect(
        properties.filter((p) => !tokens.has(p)),
        label,
      ).toEqual([]);
    }
  });

  it("states the query rules: retired filter, partition start, internal underscore names", () => {
    expect(doc).toContain("Filter `retired = false` unless you want tombstones");
    expect(doc).toContain("Start from a graph id, an anchor or an element id");
    expect(doc).toContain("`_`-prefixed labels and properties are internal and unstable");
  });

  it("lists exactly the example queries of DESIGN.md section 7", () => {
    const fromDesign = cypherExamples(design, "Example queries (also in READ-LAYER.md").map(normalizeCypher);
    const fromDoc = cypherExamples(doc, "## Example queries").map(normalizeCypher);
    expect(fromDesign).toHaveLength(5);
    expect(fromDoc).toEqual(fromDesign);
  });
});
