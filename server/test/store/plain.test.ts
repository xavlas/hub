import neo4j from "neo4j-driver";
import { describe, expect, it } from "vitest";
import { toPlain } from "../../src/store/index.ts";
import { toNeo4j, toNeo4jProps } from "../../src/store/plain.ts";

describe("toPlain", () => {
  it("leaves plain scalars alone", () => {
    expect(toPlain("a")).toBe("a");
    expect(toPlain(1.5)).toBe(1.5);
    expect(toPlain(true)).toBe(true);
    expect(toPlain(null)).toBe(null);
    expect(toPlain(undefined)).toBe(undefined);
  });

  it("converts Integer to number, recursively in lists and maps", () => {
    expect(toPlain(neo4j.int(42))).toBe(42);
    expect(toPlain([neo4j.int(1), neo4j.int(2)])).toEqual([1, 2]);
    expect(toPlain({ a: neo4j.int(3), b: { c: [neo4j.int(4)] } })).toEqual({ a: 3, b: { c: [4] } });
    expect(toPlain(neo4j.int("9007199254740991"))).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("converts temporal values to ISO strings", () => {
    const dt = new neo4j.types.DateTime(2026, 10, 13, 15, 30, 12, 0, 0);
    expect(toPlain(dt)).toBe("2026-10-13T15:30:12Z");
    expect(toPlain(new neo4j.types.Date(2026, 10, 13))).toBe("2026-10-13");
    expect(toPlain(new neo4j.types.LocalDateTime(2026, 1, 2, 3, 4, 5, 0))).toBe("2026-01-02T03:04:05");
    expect(toPlain(new neo4j.types.LocalTime(3, 4, 5, 0))).toBe("03:04:05");
    expect(toPlain(new neo4j.types.Duration(0, 1, 30, 0))).toBe("P0M1DT30S");
    expect(toPlain({ at: dt })).toEqual({ at: "2026-10-13T15:30:12Z" });
  });

  it("converts nodes and relationships to their plain properties", () => {
    const node = new neo4j.types.Node(neo4j.int(7), ["Node"], { id: "n-1", start_line: neo4j.int(10) }, "4:x:7");
    expect(toPlain(node)).toEqual({ id: "n-1", start_line: 10 });
    const rel = new neo4j.types.Relationship(
      neo4j.int(1),
      neo4j.int(2),
      neo4j.int(3),
      "DEPENDS_ON",
      { id: "l-depends_on-1", retired: false },
      "5:x:1",
      "4:x:2",
      "4:x:3",
    );
    expect(toPlain(rel)).toEqual({ id: "l-depends_on-1", retired: false });
    expect(toPlain([{ n: node }])).toEqual([{ n: { id: "n-1", start_line: 10 } }]);
  });

  it("converts points to coordinates", () => {
    expect(toPlain(new neo4j.types.Point(neo4j.int(7203), 1, 2))).toEqual({ srid: 7203, x: 1, y: 2 });
  });
});

describe("toNeo4j", () => {
  it("sends safe integers as Neo4j integers and keeps floats", () => {
    const v = toNeo4j({ line: 120, ratio: 0.7, big: 2 ** 60, s: "x", b: false, n: null }) as Record<string, unknown>;
    expect(neo4j.isInt(v.line)).toBe(true);
    expect(v.ratio).toBe(0.7);
    expect(v.big).toBe(2 ** 60);
    expect(v.s).toBe("x");
    expect(v.b).toBe(false);
    expect(v.n).toBe(null);
  });

  it("keeps numeric lists homogeneous", () => {
    const ints = toNeo4j([1, 2, 3]) as unknown[];
    expect(ints.every((x) => neo4j.isInt(x))).toBe(true);
    expect(toNeo4j([1, 2.5])).toEqual([1, 2.5]);
    expect(toNeo4j([])).toEqual([]);
  });

  it("converts parameter maps recursively and drops undefined", () => {
    const p = toNeo4j({ rows: [{ id: "a", props: { n: 1, u: undefined } }] }) as {
      rows: { props: Record<string, unknown> }[];
    };
    const props = p.rows[0]?.props ?? {};
    expect(neo4j.isInt(props.n)).toBe(true);
    expect("u" in props).toBe(false);
  });

  it("round-trips through toPlain", () => {
    const props = { a: 1, b: [1, 2], c: [0.5, 1], d: "x", e: ["y"], f: true };
    expect(toPlain(toNeo4j(props))).toEqual(props);
  });
});

describe("toNeo4jProps", () => {
  it("refuses maps and lists of maps, naming the property", () => {
    expect(() => toNeo4jProps({ meta: { a: 1 } }, "n-1")).toThrow(/n-1: property "meta" is a map/);
    expect(() => toNeo4jProps({ rows: [{ a: 1 }] })).toThrow(/property "rows" is a list of maps/);
  });

  it("accepts scalars, lists of scalars and null", () => {
    const p = toNeo4jProps({ a: "x", b: [1, 2], c: null, d: undefined });
    expect(Object.keys(p).sort()).toEqual(["a", "b", "c"]);
  });
});
