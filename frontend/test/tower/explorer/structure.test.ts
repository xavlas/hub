// The calculations on the shape of a graph, on graphs that are no code: steps, tables, people. Invented names only.
import { describe, expect, it } from "vitest";
import {
  familiesOf,
  type Link,
  levelsOf,
  louvain,
  structureOf,
  transverseOf,
} from "../../../src/tower/explorer/structure.ts";

const link = (source: string, target: string, weight = 1): Link => ({ source, target, weight });
/** Every node of the list linked to every other. */
const clique = (ids: string[]) => ids.flatMap((a, i) => ids.slice(i + 1).map((b) => link(a, b)));
const nodes = (ids: string[]) => ids.map((id) => ({ id }));
const [A, B] = ["a", "b"].map((p) => ["1", "2", "3", "4", "5"].map((n) => p + n)) as [string[], string[]];

describe("transverse nodes", () => {
  const users = Array.from({ length: 12 }, (_, i) => `u${i}`);
  const g = [...users.map((u) => link(u, "calendar")), ...users.map((u) => link(u, "client", 9))];

  it("are used by enough different nodes, whatever the weight of one link", () => {
    const all = nodes([...users, "calendar", "client", "note"]);
    expect(transverseOf(all, [...g, link("u1", "note", 500)])).toEqual([
      { group: null, members: ["calendar", "client"] },
    ]);
    expect(transverseOf(all, g, { least: 13 })).toEqual([]);
  });

  it("follow the size of the graph, and split by the group the caller gives", () => {
    const many = nodes([...users, "calendar", "client", ...Array.from({ length: 1000 }, (_, i) => `x${i}`)]);
    expect(transverseOf(many, g)).toEqual([]);
    expect(transverseOf([...nodes([...users, "calendar"]), { id: "client", group: "party" }], g)).toEqual([
      { group: null, members: ["calendar"] },
      { group: "party", members: ["client"] },
    ]);
  });
});

describe("families", () => {
  it("bring together what links to each other, and leave small groups out", () => {
    const f = familiesOf(
      [...A, ...B, "x", "y", "alone"],
      [...clique(A), ...clique(B), link("a1", "b1"), link("x", "y")],
    );
    expect(f.families.map((m) => [...m].sort())).toEqual([A, B]);
    expect(f.loose).toEqual(["x", "y", "alone"]);
    expect(familiesOf(["x", "y"], [link("x", "y")], { family: 2 }).families).toEqual([["x", "y"]]);
  });

  it("leave unlinked nodes alone", () => {
    expect(louvain(["a", "b"], [])).toEqual([0, 1]);
  });
});

describe("levels and loops", () => {
  it("put a node above all it leans on, a loop on one level", () => {
    const l = levelsOf(
      ["ship", "pack", "pay", "order"],
      [link("ship", "pack"), link("pack", "pay"), link("pay", "pack"), link("pay", "order")],
    );
    expect(Object.fromEntries(l.levelOf)).toEqual({ order: 0, pack: 1, pay: 1, ship: 2 });
    expect(l.count).toBe(3);
    expect(l.loops).toEqual([["pack", "pay"]]);
  });

  it("hold on a very long chain", () => {
    const ids = Array.from({ length: 20_000 }, (_, i) => `s${i}`);
    expect(
      levelsOf(
        ids,
        ids.slice(1).map((id, i) => link(id, ids[i] as string)),
      ).count,
    ).toBe(20_000);
  });
});

describe("the whole", () => {
  it("ignores links to itself, to unknown nodes and without weight, and sums the parallel ones", () => {
    const noise = [link("a1", "a1"), link("a1", "ghost"), link("a1", "b1", 0)];
    const clean = [...clique(A), link("a1", "a2")];
    expect(structureOf(nodes([...A, ...B]), [...clean, ...noise])).toEqual(
      structureOf(nodes([...A, ...B]), [...clique(A).slice(1), link("a1", "a2", 2)]),
    );
  });

  it("is the same whatever the order of nodes and links, and holds on an empty graph", () => {
    const all = [...clique(A), ...clique(B), link("b5", "b1"), link("a1", "b1")];
    const ids = nodes([...A, ...B]);
    expect(structureOf([...ids].reverse(), [...all].reverse())).toEqual(structureOf(ids, all));
    expect(structureOf([], [])).toEqual({
      transverse: [],
      families: [],
      loose: [],
      levelOf: new Map(),
      count: 0,
      loops: [],
    });
  });
});
