// The placement of a schema, on the fifteen delivered ontologies at their current version with the positions fixed
// by hand: every type has its box, no two boxes overlap, no line runs through a box, every link is drawn or counted.
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { CatalogEntry } from "../../src/tower/api/types.ts";
import { placeSchema, type SchemaLayout } from "../../src/tower/catalog/placement.ts";
import { POSITIONS } from "../../src/tower/catalog/positions.ts";
import { chooseOntology } from "../../src/tower/catalog/schema.ts";
import { HIDDEN_TYPE, type OntologySchema, readSchema, sortVersions } from "../../src/tower/catalog/versions.ts";

const { parse } = createRequire(resolve(process.cwd(), "server/package.json"))("yaml") as {
  parse: (text: string, options: { merge: boolean }) => unknown;
};
const CATALOG = resolve(process.cwd(), "catalog");
const latest = (name: string): OntologySchema => {
  const versions = sortVersions(readdirSync(resolve(CATALOG, name)).map((f) => f.replace(/\.yaml$/, "")));
  const file = resolve(CATALOG, name, `${versions[versions.length - 1]}.yaml`);
  return readSchema(parse(readFileSync(file, "utf8"), { merge: true }));
};
const NAMES = readdirSync(CATALOG).filter((n) => !n.startsWith("."));

type Pt = readonly [number, number];
const crosses = (a: Pt, b: Pt, r: { x: number; y: number; w: number; h: number }) =>
  Math.max(a[0], b[0]) > r.x + 1 &&
  Math.min(a[0], b[0]) < r.x + r.w - 1 &&
  Math.max(a[1], b[1]) > r.y + 1 &&
  Math.min(a[1], b[1]) < r.y + r.h - 1;

function check(layout: SchemaLayout) {
  const { boxes } = layout;
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
      expect(apart, `${a.id} over ${b.id}`).toBe(true);
    }
    expect(a.x).toBeGreaterThanOrEqual(0);
    expect(a.y).toBeGreaterThanOrEqual(0);
    expect(a.x + a.w).toBeLessThanOrEqual(layout.width);
    expect(a.y + a.h).toBeLessThanOrEqual(layout.height);
  }
  for (const e of layout.edges) {
    for (const [i, p] of e.points.entries()) {
      const q = e.points[i + 1];
      if (q === undefined) continue;
      expect(p[0] === q[0] || p[1] === q[1], `${e.id} has a slanted segment`).toBe(true);
      for (const b of boxes) expect(crosses(p, q, b), `${e.id} runs through ${b.id}`).toBe(false);
    }
  }
}

describe("schema placement", () => {
  it.each(NAMES)("places %s readably", (name) => {
    const schema = latest(name);
    const layout = placeSchema(schema, POSITIONS[name] ?? {});
    const ids = new Set(layout.boxes.map((b) => b.id));
    for (const t of schema.types) expect(ids.has(t.name), t.name).toBe(true);
    expect(ids.has(HIDDEN_TYPE)).toBe(false);
    const drawn = layout.edges.flatMap((e) => e.links);
    for (const l of schema.links) expect(drawn.includes(l.name) || layout.undrawn.includes(l.name), l.name).toBe(true);
    check(layout);
    // every drawn link has its names somewhere
    for (const e of layout.edges) if (!e.dotted) expect(e.label, e.id).not.toBeNull();
  });

  it("honours the positions fixed by hand, and places a type they do not know", () => {
    const schema = latest("data_access");
    const extra: OntologySchema = {
      ...schema,
      types: [...schema.types, { name: "mission_type", key: null, attributes: [] }],
    };
    const layout = placeSchema(extra, POSITIONS.data_access);
    const at = (id: string) => layout.boxes.find((b) => b.id === id);
    expect(at("descriptor")?.y).toBeLessThan(at("onto:technical")?.y ?? 0);
    expect(at("onto:technical")?.x).toBeLessThan(at("onto:database")?.x ?? 0);
    expect(at("mission_type")).toBeDefined();
    check(layout);
  });

  it("draws a link between the pair fixed for it", () => {
    const layout = placeSchema(latest("landscape"), POSITIONS.landscape);
    const talks = layout.edges.find((e) => e.links.includes("talks_to"));
    expect([talks?.source, talks?.target]).toEqual(["part", "onto:anchors"]);
  });

  it("does not draw technical's links to the fallback target, and counts them", () => {
    const layout = placeSchema(latest("technical"), POSITIONS.technical);
    expect(layout.undrawn.length).toBe(14);
    expect(layout.undrawn.every((l) => l.startsWith("unresolved_"))).toBe(true);
  });
});

describe("chooseOntology", () => {
  const entry = (name: string, graphs: number) => ({ name, graphs: Array(graphs).fill({}) }) as unknown as CatalogEntry;
  const list = [entry("anchors", 0), entry("landscape", 1), entry("process", 0)];
  it("takes the asked one, else the first with a graph here, else the first", () => {
    expect(chooseOntology(list, "process")?.name).toBe("process");
    expect(chooseOntology(list, "nothing")?.name).toBe("landscape");
    expect(chooseOntology(list, null)?.name).toBe("landscape");
    expect(chooseOntology([entry("anchors", 0)], null)?.name).toBe("anchors");
    expect(chooseOntology([], null)).toBeNull();
  });
});
