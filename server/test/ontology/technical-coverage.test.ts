// The technical ontology is frozen from CodeGraph 1.6.2 (DESIGN.md 3.4): one node type per NODE_KINDS entry plus
// unresolved_reference, one link type per EDGE_KINDS entry plus one unresolved_<kind> per ReferenceKind.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { loadCatalog } from "../../src/ontology/index.ts";
import { CATALOG_DIR } from "./helpers.ts";

vi.mock(import("../../src/core/index.ts"), async (importOriginal) => {
  const { coreWithFallback } = await import("./core-shim.ts");
  return coreWithFallback(await importOriginal());
});

const typesDts = readFileSync(new URL("./fixtures/codegraph-1.6.2-types.d.ts.txt", import.meta.url), "utf8");

function constArray(name: string): string[] {
  const m = new RegExp(`export declare const ${name}: readonly \\[([^\\]]*)\\];`).exec(typesDts);
  if (!m?.[1]) throw new Error(`${name} not found in the fixture`);
  return [...m[1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1] as string);
}

const NODE_KINDS = constArray("NODE_KINDS");
const EDGE_KINDS = constArray("EDGE_KINDS");
const extraReferenceKinds = (() => {
  const m = /export type ReferenceKind = EdgeKind((?: \| '[a-z_]+')*);/.exec(typesDts);
  if (!m) throw new Error("ReferenceKind not found in the fixture");
  return [...(m[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((x) => x[1] as string);
})();
const REFERENCE_KINDS = [...EDGE_KINDS, ...extraReferenceKinds];

describe("technical@1.0.0 covers CodeGraph 1.6.2", () => {
  const technical = loadCatalog(CATALOG_DIR).get("technical", "1.0.0");
  const declaredNodes = Object.values(technical.node_types)
    .filter((t) => !t.builtin)
    .map((t) => t.name);

  it("reads the kind lists of the fixture", () => {
    expect(NODE_KINDS).toHaveLength(23);
    expect(EDGE_KINDS).toHaveLength(13);
    expect(EDGE_KINDS).toContain("navigates");
    expect(extraReferenceKinds).toEqual(["function_ref"]);
  });

  it("has one node type per node kind, plus unresolved_reference", () => {
    expect([...declaredNodes].sort()).toEqual([...NODE_KINDS, "unresolved_reference"].sort());
    expect(technical.node_types.unresolved_reference?.gap).toBe("always");
  });

  it("has one link type per edge kind and one gap link type per reference kind", () => {
    const expected = [...EDGE_KINDS, ...REFERENCE_KINDS.map((k) => `unresolved_${k}`)];
    expect(Object.keys(technical.link_types).sort()).toEqual(expected.sort());
    for (const k of REFERENCE_KINDS) {
      const lt = technical.link_types[`unresolved_${k}`];
      expect(lt?.gap).toBe("always");
      expect(lt?.target).toEqual([{ scope: "same_graph", types: new Set(["unresolved_reference"]) }]);
    }
  });

  it("keeps the relation class of each edge kind for its unresolved twin (decision D10)", () => {
    for (const k of EDGE_KINDS) {
      expect(technical.link_types[`unresolved_${k}`]?.class).toBe(technical.link_types[k]?.class);
    }
    expect(technical.link_types.extends?.class).toBe("depends_on");
    expect(technical.link_types.overrides?.class).toBe("implements");
    expect(technical.link_types.unresolved_function_ref?.class).toBe("depends_on");
  });

  it("keeps every technical link inside its graph (VISION 4.3)", () => {
    for (const lt of Object.values(technical.link_types)) {
      for (const spec of [...lt.source, ...lt.target]) expect(spec.scope).toBe("same_graph");
    }
  });
});
