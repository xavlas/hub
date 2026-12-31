import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { REL_TYPE, RELATION_CLASSES } from "../../src/contract/index.ts";
import { ALL_REL_TYPES, chunks, classOfId, forClass, groupIds, perClass } from "../../src/store/cypher.ts";

const STORE_DIR = join(import.meta.dirname, "../../src/store");

describe("per-class static queries", () => {
  it("builds one query per relation class with the literal relationship type", () => {
    const q = perClass((R) => `MATCH ()-[r:${R} {id: $id}]->() RETURN r`);
    expect(Object.keys(q).sort()).toEqual([...RELATION_CLASSES].sort());
    for (const c of RELATION_CLASSES) expect(forClass(q, c)).toBe(`MATCH ()-[r:${REL_TYPE[c]} {id: $id}]->() RETURN r`);
    expect(Object.isFrozen(q)).toBe(true);
  });

  it("refuses a class outside the vocabulary", () => {
    const q = perClass((R) => R);
    expect(() => forClass(q, "calls" as never)).toThrow(/unknown relation class: calls/);
  });

  it("never lets a relationship type come from a parameter", () => {
    for (const file of readdirSync(STORE_DIR).filter((f) => f.endsWith(".ts"))) {
      const text = readFileSync(join(STORE_DIR, file), "utf8");
      // Cypher 5.26 dynamic types are written :$(expr); a type alternative built at run time would need a variable
      // other than the per-class R or ALL_REL_TYPES inside a relationship pattern.
      expect(text, file).not.toMatch(/:\s*\$\(/);
      expect(text, file).not.toMatch(/\[\w*:\$\{(?!R\}|ALL_REL_TYPES\})/);
    }
  });

  it("lists the ten relationship types for undirected kernel patterns", () => {
    expect(ALL_REL_TYPES.split("|")).toEqual(RELATION_CLASSES.map((c) => REL_TYPE[c]));
  });
});

describe("ids", () => {
  it("reads the class of a link id", () => {
    expect(classOfId("l-depends_on-0123456789abcdef01234567")).toBe("depends_on");
    expect(classOfId("l-derives_from-0123456789abcdef01234567")).toBe("derives_from");
    expect(classOfId("l-calls-0123")).toBe(null);
    expect(classOfId("n-0123")).toBe(null);
  });

  it("groups ids by kind and class and drops unknown forms", () => {
    const g = groupIds(["n-1", "l-contains-2", "l-contains-3", "l-same_as-4", "e-5", "garbage"]);
    expect(g.nodes).toEqual(["n-1"]);
    expect(Object.fromEntries(g.links)).toEqual({
      contains: ["l-contains-2", "l-contains-3"],
      same_as: ["l-same_as-4"],
    });
  });

  it("chunks", () => {
    expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunks([], 3)).toEqual([]);
  });
});
