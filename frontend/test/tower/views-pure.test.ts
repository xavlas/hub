// The computations of the Views screens: loops and floors of the applications, the values a view runs with, its French
// title and lines, and the paths and map forms. The map's layout is tested in map.test.ts.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ViewElementRef } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import type { MapLink } from "../../src/tower/api/mcp.ts";
import { floorsOf, loopsOf } from "../../src/tower/explorer/model.ts";
import { chainsOf, mapGroups } from "../../src/tower/views/shapes.ts";
import { missionLine, openPath } from "../../src/tower/views/ViewsPage.tsx";
import { byLine, parseParameters, runValues, VIEW_TITLES, viewTitle } from "../../src/tower/views/views.ts";

const link = (source: string, target: string, l: string = "calls_remote", level = "asserted", count = 1): MapLink =>
  ({ source, target, link: l, level, count }) as MapLink;

// a front over a gateway that routes to two services; seat and travel call each other; both use the station
const LINKS = [
  link("ui", "gateway", "calls_ajax"),
  link("gateway", "preserve", "routes_to"),
  link("gateway", "station", "routes_to"),
  link("preserve", "seat"),
  link("preserve", "travel", "calls_remote", "asserted", 2),
  link("seat", "travel", "calls_remote", "hypothesis"),
  link("travel", "seat"),
  link("seat", "station"),
  link("travel", "station"),
  link("preserve", "notify", "queue"),
];
const SLUGS = ["gateway", "notify", "preserve", "seat", "station", "travel", "ui"];

// the floors view takes its loops and floors from the Explorer: these are the cases it draws
describe("loops and floors", () => {
  it("finds the strongly connected groups of two or more", () => {
    expect(loopsOf(SLUGS, LINKS)).toEqual([["seat", "travel"]]);
    expect(loopsOf(["a"], [link("a", "a")])).toEqual([]);
  });

  it("puts an application one floor above the highest it depends on, a loop on one floor", () => {
    const f = floorsOf(SLUGS, LINKS);
    expect(Object.fromEntries(f)).toEqual({
      station: 0,
      notify: 0,
      seat: 1,
      travel: 1,
      preserve: 2,
      gateway: 3,
      ui: 4,
    });
  });

  it("gives floor 0 to everything when nothing links", () => {
    expect([...floorsOf(["a", "b"], []).values()]).toEqual([0, 0]);
  });
});

describe("a view's values and words", () => {
  it("reads the declared parameters", () => {
    expect(parseParameters(["application:anchor", "limit:integer?"])).toEqual([
      { name: "application", type: "anchor", optional: false },
      { name: "limit", type: "integer", optional: true },
    ]);
  });

  it("types the values of the address and fills the application with the platform", () => {
    const p = parseParameters(["application:anchor", "depth:integer", "all:boolean?", "rule:string"]);
    expect(runValues(p, new URLSearchParams("depth=2&all=true"), "application:shop")).toEqual({
      values: { application: "application:shop", depth: 2, all: true },
      missing: ["rule"],
    });
    expect(runValues(p, new URLSearchParams("depth=x&rule=r1"), null).missing).toEqual(["application", "depth"]);
  });

  it("names a shipped view in French and keeps a mission view's own name", () => {
    expect(viewTitle({ key: "view:parts_status", name: "Parts status" })).toBe("État des applications");
    expect(viewTitle({ key: "view:dependency_floors", name: "Étages de dépendance" })).toBe("Étages de dépendance");
  });

  it("says who wrote it", () => {
    const now = new Date("2026-12-18T16:00:00");
    const at = new Date("2026-12-18T11:15:00").toISOString();
    expect(byLine({ author: "agent", created_at: at, shipped: false }, now)).toBe("par l'agent, 11 h 15");
    expect(byLine({ author: "operator", created_at: at, shipped: false }, now)).toBe("par operator, 11 h 15");
    expect(byLine({ author: "kanopai", created_at: at, shipped: true }, now)).toBe("livrée avec le hub");
    expect(missionLine(0)).toBe("aucune écrite ici");
    expect(missionLine(2)).toBe("2 pour cette mission");
  });

  it("opens the map of the applications in the Explorer, any other view at its address", () => {
    expect(openPath({ key: "view:parts_map" })).toBe("/");
    expect(openPath({ key: "view:dependency_floors" })).toBe("/vues/dependency_floors");
  });
});

const ref = (id: string, kind: "node" | "link", type: string, label = id, ends: [string, string] | null = null) =>
  ({
    id,
    kind,
    graph_id: "g",
    type,
    natural_key: `${type}:${id}`,
    label,
    status: null,
    source_id: ends?.[0] ?? null,
    target_id: ends?.[1] ?? null,
  }) as ViewElementRef;

describe("paths and map forms", () => {
  it("groups the chains by their first element, a link cell as the way to the next", () => {
    const t = ref("t1", "node", "task", "Valider");
    const s = ref("s1", "node", "screen", "Écran");
    const c = ref("c1", "node", "code", "Code");
    const l = ref("l1", "link", "realised_by");
    const groups = chainsOf(
      ["task", "link", "screen", "code"],
      [
        [t, l, s, c],
        [t, l, s, c],
        [t, null, null, null],
      ],
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]?.chains).toHaveLength(1);
    expect(groups[0]?.chains[0]?.steps.map((x) => [x.ref.label, x.via])).toEqual([
      ["Écran", "realised_by"],
      ["Code", null],
    ]);
  });

  it("puts the nodes of a map by type, the most linked first", () => {
    const groups = mapGroups({
      nodes: [ref("a", "node", "table"), ref("b", "node", "screen"), ref("c", "node", "screen")],
      links: [ref("x", "link", "reads", "x", ["c", "a"]), ref("y", "link", "reads", "y", ["c", "a"])],
    });
    expect(groups.map((g) => [g.type, g.nodes.map((n) => `${n.ref.id}:${n.links}`)])).toEqual([
      ["screen", ["c:2", "b:0"]],
      ["table", ["a:2"]],
    ]);
  });
});

describe("shipped views", () => {
  it("gives a French title to every view shipped with the hub", () => {
    const file = resolve(process.cwd(), "compose/config/seed-views.ndjson");
    const keys = readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map((line) => (JSON.parse(line) as { key?: string }).key)
      .filter((key): key is string => typeof key === "string" && key.startsWith("view:"));
    expect(keys.length).toBeGreaterThan(20);
    expect(keys.filter((key) => VIEW_TITLES[key] === undefined)).toEqual([]);
  });
});
