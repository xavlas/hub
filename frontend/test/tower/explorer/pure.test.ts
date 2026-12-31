// The Explorer's computations: floors, loops, pairs of a platform's map, distances, the geometry and the layout. Pure functions, on a small platform: a front calls the gateway, the gateway routes to three services, two
// of them call each other (a loop), one is read in part, a library is used by two.
import { describe, expect, it } from "vitest";
import type { MapLink, PartsMap } from "../../../src/tower/api/mcp.ts";
import { convexHull, edgePath, hullPath, placeLabels } from "../../../src/tower/explorer/geometry.ts";
import {
  buildModel,
  distancesFrom,
  floorsOf,
  loopsOf,
  mainDirection,
  neighbours,
  pairEdges,
  strongestEdges,
} from "../../../src/tower/explorer/model.ts";
import { initialLayout, type SimNode } from "../../../src/tower/explorer/physics.ts";
import { stronglyConnected } from "../../../src/tower/explorer/structure.ts";

const link = (
  source: string,
  target: string,
  l: MapLink["link"] = "calls_remote",
  level: MapLink["level"] = "asserted",
  count = 1,
): MapLink => ({
  source,
  target,
  link: l,
  level,
  count,
});

const MAP: PartsMap = {
  parts: [
    { slug: "web", label: "web", kind: "front", count: 1 },
    { slug: "gateway", label: "gateway", kind: "service", count: 4 },
    { slug: "order", label: "order", kind: "service", count: 5 },
    { slug: "travel", label: "travel", kind: "service", count: 4 },
    { slug: "seat", label: "seat", kind: "service", count: 3 },
    { slug: "voucher", label: "voucher", kind: "service", count: 0 },
    { slug: "common", label: "common", kind: "library", count: 2 },
  ],
  links: [
    link("web", "gateway", "calls_ajax", "hypothesis", 6),
    link("gateway", "order", "routes_to"),
    link("gateway", "travel", "routes_to"),
    link("gateway", "seat", "routes_to"),
    link("order", "travel", "calls_remote", "asserted", 3),
    link("order", "travel", "queue", "hypothesis", 1),
    link("travel", "seat", "calls_remote", "asserted", 2),
    link("seat", "travel", "calls_remote", "hypothesis", 1),
    link("order", "common", "uses_library"),
    link("travel", "common", "uses_library"),
  ],
  notDrawn: null,
  noParts: false,
};

describe("floors and loops", () => {
  it("finds strongly connected components, loops only from two members", () => {
    const ids = ["a", "b", "c", "d"];
    const edges = [
      { source: "a", target: "b" },
      { source: "b", target: "c" },
      { source: "c", target: "b" },
      { source: "c", target: "d" },
    ];
    expect(stronglyConnected(ids, edges).map((c) => [...c].sort())).toEqual([["d"], ["b", "c"], ["a"]]);
    expect(loopsOf(ids, edges)).toEqual([["b", "c"]]);
  });

  it("puts what depends on nothing at floor 0, the members of a loop on one floor, a node read in part on none", () => {
    const ids = ["a", "b", "c", "d", "p"];
    const edges = [
      { source: "a", target: "b" },
      { source: "b", target: "c" },
      { source: "c", target: "b" },
      { source: "c", target: "d" },
      { source: "a", target: "p" },
      { source: "p", target: "a" },
    ];
    const f = floorsOf(ids, edges, new Set(["p"]));
    expect(Object.fromEntries(f)).toEqual({ a: 2, b: 1, c: 1, d: 0, p: null });
  });

  it("parts a loop by the direction with more links, then by dropping the weakest links of a loop still closed", () => {
    const edge = (source: string, target: string, count: number) => ({ source, target, count });
    // sales ⇄ stock mostly runs down; stock → base → sales → stock stays a loop until its weakest link goes
    const edges = [
      edge("sales", "stock", 227),
      edge("stock", "sales", 4),
      edge("stock", "base", 90),
      edge("base", "sales", 3),
    ];
    const ids = ["sales", "stock", "base"];
    expect(mainDirection(ids, edges).map((e) => `${e.source}>${e.target}`)).toEqual(["sales>stock", "stock>base"]);
    expect(Object.fromEntries(floorsOf(ids, edges))).toEqual({ sales: 2, stock: 1, base: 0 });
    // the loop itself is still told
    expect(loopsOf(ids, edges)).toEqual([["base", "sales", "stock"]]);
    // links of equal strength say no direction: one floor
    expect(Object.fromEntries(floorsOf(["a", "b"], [edge("a", "b", 5), edge("b", "a", 5)]))).toEqual({ a: 0, b: 0 });
  });

  it("handles a long chain without overflowing", () => {
    const ids = Array.from({ length: 5000 }, (_, i) => `n${i}`);
    const edges = ids.slice(1).map((id, i) => ({ source: ids[i] as string, target: id }));
    expect(floorsOf(ids, edges).get("n0")).toBe(4999);
  });
});

describe("the model of a platform", () => {
  const model = buildModel(MAP, new Set(["voucher"]));

  it("sums the links of a pair into one edge, dashed only when every link is a hypothesis", () => {
    const e = pairEdges(MAP.links, new Set(["web", "gateway", "order", "travel", "seat"]));
    const of = (s: string, t: string) => e.find((x) => x.source === s && x.target === t);
    expect(of("order", "travel")).toMatchObject({ links: ["calls_remote", "queue"], level: "asserted", count: 4 });
    expect(of("web", "gateway")).toMatchObject({ level: "hypothesis", route: false, two: false });
    expect(of("gateway", "order")?.route).toBe(true);
    expect(of("travel", "seat")?.two).toBe(true);
    expect(e.some((x) => x.target === "common")).toBe(false);
  });

  it("leaves libraries off the map and names them with their users", () => {
    expect(model.apps.map((a) => a.id)).not.toContain("common");
    expect(model.libraries).toEqual([{ slug: "common", label: "common", users: 2 }]);
  });

  it("counts distinct neighbours, sizes by them, and computes floors and loops", () => {
    const travel = model.byId.get("travel");
    // travel calls seat twice, seat calls travel once: a loop, and travel stands above seat
    expect(travel).toMatchObject({ deps: 1, used: 3, floor: 1, loop: 0 });
    expect(model.byId.get("seat")).toMatchObject({ floor: 0, loop: 0 });
    expect(model.byId.get("order")?.floor).toBe(2);
    expect(model.byId.get("gateway")?.floor).toBe(3);
    expect(model.byId.get("web")?.floor).toBe(4);
    expect(model.byId.get("voucher")).toMatchObject({ partial: true, floor: null, r: 7 });
    expect(model.maxFloor).toBe(4);
    expect(model.upward).toBe(1);
    expect(model.loops).toEqual([["seat", "travel"]]);
    expect((travel?.r ?? 0) > (model.byId.get("web")?.r ?? 0)).toBe(true);
  });

  it("lists the neighbours of one application", () => {
    const n = neighbours(model, "order");
    expect(n.deps).toEqual([{ id: "travel", links: ["calls_remote", "queue"], level: "asserted", count: 4 }]);
    expect(n.users.map((u) => u.id)).toEqual(["gateway"]);
  });

  it("follows a gateway route only from the chosen node itself", () => {
    const fromOrder = distancesFrom("order", model.edges, 3);
    // order → gateway is a route to the chosen node; gateway → seat is not followed onward
    expect(fromOrder.get("gateway")).toBe(1);
    expect(fromOrder.get("seat")).toBe(2);
    expect(fromOrder.get("web")).toBe(2);
    const fromGateway = distancesFrom("gateway", model.edges, 1);
    expect([...fromGateway.keys()].sort()).toEqual(["gateway", "order", "seat", "travel", "web"]);
  });
});

describe("geometry", () => {
  it("starts and ends an edge on the rims", () => {
    const d = edgePath({ x: 0, y: 0, r: 10 }, { x: 100, y: 0, r: 5 });
    expect(d).toBe("M11.0,0.0 L93.5,0.0");
    expect(edgePath({ x: 0, y: 0, r: 10 }, { x: 12, y: 0, r: 5 })).toBe("");
    expect(edgePath({ x: 0, y: 0, r: 1 }, { x: 100, y: 0, r: 1 }, 18)).toMatch(/^M.* Q50\.0,18\.0 /);
  });

  it("wraps a group in its hull", () => {
    expect(
      convexHull([
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 1, y: 1 },
        { x: 1, y: 0.2 },
        { x: 0, y: 2 },
        { x: 2, y: 2 },
      ]),
    ).toHaveLength(4);
    expect(hullPath([{ x: 0, y: 0, r: 5 }])).toMatch(/^M.*Z$/);
    expect(hullPath([])).toBe("");
  });

  it("places a label left when its right covers a node, and drops a low priority label that would cover another", () => {
    const nodes = [
      { x: 100, y: 100, r: 5 },
      { x: 160, y: 100, r: 5 },
    ];
    const spots = placeLabels(
      [
        { id: "a", ...(nodes[0] as { x: number; y: number; r: number }), width: 80, priority: 1 },
        { id: "b", ...(nodes[1] as { x: number; y: number; r: number }), width: 400, priority: 5 },
      ],
      nodes,
      500,
    );
    expect(spots.get("a")).toEqual({ x: 90, y: 104, anchor: "end" });
    expect(spots.has("b")).toBe(false);
  });
});

describe("layout", () => {
  const nodes = (): SimNode[] =>
    ["a", "b", "c", "d"].map((id) => ({ id, x: 0, y: 0, vx: 0, vy: 0, r: 8, x0: 0, y0: 0 }));
  const bounds = { width: 900, height: 560 };

  it("lays out the same map the same way, inside the canvas", () => {
    const one = nodes();
    const two = nodes();
    const links = (n: SimNode[]) => [{ a: n[0] as SimNode, b: n[1] as SimNode }];
    initialLayout(one, links(one), bounds);
    initialLayout(two, links(two), bounds);
    expect(one.map((n) => [n.x, n.y])).toEqual(two.map((n) => [n.x, n.y]));
    for (const n of one) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x).toBeLessThanOrEqual(900);
      expect(n.x0).toBe(n.x);
    }
  });
});

describe("the strongest links of a dense map (components of a monolith)", () => {
  const e = (source: string, target: string, count: number) => ({
    source,
    target,
    count,
    links: ["code" as const],
    level: "asserted" as const,
    route: false,
    two: false,
  });

  it("keeps the k strongest edges of each node, either direction, so every linked node keeps a line", () => {
    const edges = [e("a", "b", 50), e("a", "c", 40), e("a", "d", 1), e("d", "e", 2), e("b", "a", 3)];
    const kept = strongestEdges(edges, 2).map((x) => `${x.source}>${x.target}`);
    // a keeps its two strongest; d keeps both of its own (a>d and d>e); b keeps b>a, its second
    expect(kept).toEqual(["a>b", "a>c", "a>d", "d>e", "b>a"]);
    expect(strongestEdges(edges, 1).map((x) => `${x.source}>${x.target}`)).toEqual(["a>b", "a>c", "d>e"]);
    // two is said again among the edges kept: a>b bows only while b>a is drawn
    expect(strongestEdges(edges, 2).find((x) => x.source === "a" && x.target === "b")?.two).toBe(true);
    expect(strongestEdges(edges, 1).find((x) => x.source === "a" && x.target === "b")?.two).toBe(false);
  });
});
