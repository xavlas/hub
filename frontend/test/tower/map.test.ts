// « Qui appelle qui »: where the boxes stand and how the lines run, on the maps of the two rehearsal hubs as the data
// pack recorded them (Train Ticket: 46 applications, 7 floors, 4 read in part; OFBiz: ten components, one loop of
// nine, the Technical platform every other one calls). Floors in columns with sub-columns, the rank of a monolith,
// the shared component on its band, and lines that never run over a box.
import { describe, expect, it } from "vitest";
import type { PartsMap } from "../../src/tower/api/mcp.ts";
import { buildModel, strongestEdges } from "../../src/tower/explorer/model.ts";
import {
  edgeWidth,
  familyOf,
  type MapBox,
  type MapLayout,
  mapLayout,
  type Point,
  type Route,
  rankNeeded,
  routeEdges,
  sharedOf,
} from "../../src/tower/views/map/layout.ts";

const TT_APPS: [string, string][] = [
  ["ts-gateway-service", "service"],
  ["ts-preserve-other-service", "service"],
  ["ts-preserve-service", "service"],
  ["ts-travel-plan-service", "service"],
  ["ts-admin-travel-service", "service"],
  ["ts-food-service", "service"],
  ["ts-route-plan-service", "service"],
  ["ts-admin-user-service", "service"],
  ["ts-cancel-service", "service"],
  ["ts-rebook-service", "service"],
  ["ts-travel-service", "service"],
  ["ts-travel2-service", "service"],
  ["ts-admin-order-service", "service"],
  ["ts-execute-service", "service"],
  ["ts-inside-payment-service", "service"],
  ["ts-seat-service", "service"],
  ["ts-security-service", "service"],
  ["ts-user-service", "service"],
  ["ts-admin-basic-info-service", "service"],
  ["ts-admin-route-service", "service"],
  ["ts-auth-service", "service"],
  ["ts-basic-service", "service"],
  ["ts-consign-service", "service"],
  ["ts-food-delivery-service", "service"],
  ["ts-order-other-service", "service"],
  ["ts-order-service", "service"],
  ["ts-assurance-service", "service"],
  ["ts-config-service", "service"],
  ["ts-consign-price-service", "service"],
  ["ts-contacts-service", "service"],
  ["ts-delivery-service", "worker"],
  ["ts-notification-service", "service"],
  ["ts-payment-service", "service"],
  ["ts-price-service", "service"],
  ["ts-route-service", "service"],
  ["ts-station-food-service", "service"],
  ["ts-station-service", "service"],
  ["ts-train-food-service", "service"],
  ["ts-train-service", "service"],
  ["ts-ui-dashboard", "front"],
  ["ts-verification-code-service", "service"],
  ["ts-wait-order-service", "service"],
  ["ts-avatar-service", "service"],
  ["ts-common", "library"],
  ["ts-news-service", "service"],
  ["ts-ticket-office-service", "service"],
  ["ts-voucher-service", "service"],
];
const TT_PARTIAL: string[] = ["ts-avatar-service", "ts-news-service", "ts-ticket-office-service", "ts-voucher-service"];
const TT_LINKS: [string, string, string, number, string][] = [
  ["ts-gateway-service", "ts-admin-basic-info-service", "routes_to", 21, "a"],
  ["ts-gateway-service", "ts-order-other-service", "routes_to", 16, "a"],
  ["ts-gateway-service", "ts-order-service", "routes_to", 16, "a"],
  ["ts-gateway-service", "ts-travel-service", "routes_to", 13, "a"],
  ["ts-gateway-service", "ts-travel2-service", "routes_to", 12, "a"],
  ["ts-gateway-service", "ts-assurance-service", "routes_to", 9, "a"],
  ["ts-gateway-service", "ts-food-service", "routes_to", 9, "a"],
  ["ts-gateway-service", "ts-inside-payment-service", "routes_to", 9, "a"],
  ["ts-gateway-service", "ts-station-service", "routes_to", 9, "a"],
  ["ts-gateway-service", "ts-contacts-service", "routes_to", 8, "a"],
  ["ts-gateway-service", "ts-train-service", "routes_to", 8, "a"],
  ["ts-gateway-service", "ts-notification-service", "routes_to", 7, "a"],
  ["ts-gateway-service", "ts-price-service", "routes_to", 7, "a"],
  ["ts-gateway-service", "ts-route-service", "routes_to", 7, "a"],
  ["ts-gateway-service", "ts-user-service", "routes_to", 7, "a"],
  ["ts-gateway-service", "ts-auth-service", "routes_to", 6, "a"],
  ["ts-gateway-service", "ts-config-service", "routes_to", 6, "a"],
  ["ts-gateway-service", "ts-consign-service", "routes_to", 6, "a"],
  ["ts-gateway-service", "ts-security-service", "routes_to", 6, "a"],
  ["ts-admin-basic-info-service", "ts-station-service", "calls_remote", 5, "a"],
  ["ts-gateway-service", "ts-admin-order-service", "routes_to", 5, "a"],
  ["ts-gateway-service", "ts-admin-travel-service", "routes_to", 5, "a"],
  ["ts-gateway-service", "ts-admin-user-service", "routes_to", 5, "a"],
  ["ts-gateway-service", "ts-consign-price-service", "routes_to", 5, "a"],
  ["ts-gateway-service", "ts-station-food-service", "routes_to", 5, "a"],
  ["ts-gateway-service", "ts-travel-plan-service", "routes_to", 5, "a"],
  ["ts-admin-basic-info-service", "ts-config-service", "calls_remote", 4, "a"],
  ["ts-admin-basic-info-service", "ts-contacts-service", "calls_remote", 4, "a"],
  ["ts-admin-basic-info-service", "ts-train-service", "calls_remote", 4, "a"],
  ["ts-admin-order-service", "ts-order-other-service", "calls_remote", 4, "a"],
  ["ts-admin-order-service", "ts-order-service", "calls_remote", 4, "a"],
  ["ts-admin-user-service", "ts-user-service", "calls_remote", 4, "a"],
  ["ts-gateway-service", "ts-admin-route-service", "routes_to", 4, "a"],
  ["ts-gateway-service", "ts-basic-service", "routes_to", 4, "a"],
  ["ts-gateway-service", "ts-payment-service", "routes_to", 4, "a"],
  ["ts-gateway-service", "ts-route-plan-service", "routes_to", 4, "a"],
  ["ts-admin-basic-info-service", "ts-price-service", "calls_remote", 3, "a"],
  ["ts-admin-route-service", "ts-route-service", "calls_remote", 3, "a"],
  ["ts-basic-service", "ts-station-service", "calls_remote", 3, "a"],
  ["ts-gateway-service", "ts-cancel-service", "routes_to", 3, "a"],
  ["ts-gateway-service", "ts-execute-service", "routes_to", 3, "a"],
  ["ts-gateway-service", "ts-rebook-service", "routes_to", 3, "a"],
  ["ts-gateway-service", "ts-seat-service", "routes_to", 3, "a"],
  ["ts-gateway-service", "ts-train-food-service", "routes_to", 3, "a"],
  ["ts-travel-plan-service", "ts-route-plan-service", "calls_remote", 3, "a"],
  ["ts-basic-service", "ts-price-service", "calls_remote", 2, "a"],
  ["ts-basic-service", "ts-route-service", "calls_remote", 2, "a"],
  ["ts-basic-service", "ts-train-service", "calls_remote", 2, "a"],
  ["ts-cancel-service", "ts-order-other-service", "calls_remote", 2, "a"],
  ["ts-cancel-service", "ts-order-service", "calls_remote", 2, "a"],
  ["ts-consign-service", "ts-consign-price-service", "calls_remote", 2, "a"],
  ["ts-execute-service", "ts-order-other-service", "calls_remote", 2, "a"],
  ["ts-execute-service", "ts-order-service", "calls_remote", 2, "a"],
  ["ts-gateway-service", "ts-preserve-other-service", "routes_to", 2, "a"],
  ["ts-gateway-service", "ts-preserve-service", "routes_to", 2, "a"],
  ["ts-gateway-service", "ts-verification-code-service", "routes_to", 2, "a"],
  ["ts-inside-payment-service", "ts-payment-service", "calls_remote", 2, "a"],
  ["ts-rebook-service", "ts-inside-payment-service", "calls_remote", 2, "a"],
  ["ts-route-plan-service", "ts-route-service", "calls_remote", 2, "a"],
  ["ts-route-plan-service", "ts-travel-service", "calls_remote", 2, "a"],
  ["ts-route-plan-service", "ts-travel2-service", "calls_remote", 2, "a"],
  ["ts-seat-service", "ts-order-other-service", "calls_remote", 2, "a"],
  ["ts-seat-service", "ts-order-service", "calls_remote", 2, "a"],
  ["ts-travel-service", "ts-basic-service", "calls_remote", 2, "a"],
  ["ts-travel2-service", "ts-basic-service", "calls_remote", 2, "a"],
  ["ts-user-service", "ts-auth-service", "calls_remote", 2, "a"],
  ["ts-admin-route-service", "ts-station-service", "calls_remote", 1, "a"],
  ["ts-admin-travel-service", "ts-route-service", "calls_remote", 1, "a"],
  ["ts-admin-travel-service", "ts-station-service", "calls_remote", 1, "a"],
  ["ts-admin-travel-service", "ts-train-service", "calls_remote", 1, "a"],
  ["ts-admin-travel-service", "ts-travel-service", "calls_remote", 1, "a"],
  ["ts-admin-travel-service", "ts-travel2-service", "calls_remote", 1, "a"],
  ["ts-auth-service", "ts-verification-code-service", "calls_remote", 1, "a"],
  ["ts-cancel-service", "ts-inside-payment-service", "calls_remote", 1, "a"],
  ["ts-cancel-service", "ts-notification-service", "calls_remote", 1, "a"],
  ["ts-cancel-service", "ts-user-service", "calls_remote", 1, "a"],
  ["ts-food-delivery-service", "ts-station-food-service", "calls_remote", 1, "a"],
  ["ts-food-service", "ts-delivery-service", "queue", 1, "a"],
  ["ts-food-service", "ts-station-food-service", "calls_remote", 1, "a"],
  ["ts-food-service", "ts-train-food-service", "calls_remote", 1, "h"],
  ["ts-food-service", "ts-travel-service", "calls_remote", 1, "a"],
  ["ts-inside-payment-service", "ts-order-other-service", "calls_remote", 1, "a"],
  ["ts-inside-payment-service", "ts-order-service", "calls_remote", 1, "a"],
  ["ts-order-other-service", "ts-station-service", "calls_remote", 1, "a"],
  ["ts-order-service", "ts-station-service", "calls_remote", 1, "a"],
  ["ts-preserve-other-service", "ts-assurance-service", "calls_remote", 1, "h"],
  ["ts-preserve-other-service", "ts-basic-service", "calls_remote", 1, "a"],
  ["ts-preserve-other-service", "ts-consign-service", "calls_remote", 1, "a"],
  ["ts-preserve-other-service", "ts-contacts-service", "calls_remote", 1, "h"],
  ["ts-preserve-other-service", "ts-food-service", "calls_remote", 1, "a"],
  ["ts-preserve-other-service", "ts-notification-service", "queue", 1, "a"],
  ["ts-preserve-other-service", "ts-order-other-service", "calls_remote", 1, "a"],
  ["ts-preserve-other-service", "ts-seat-service", "calls_remote", 1, "a"],
  ["ts-preserve-other-service", "ts-security-service", "calls_remote", 1, "a"],
  ["ts-preserve-other-service", "ts-station-service", "calls_remote", 1, "a"],
  ["ts-preserve-other-service", "ts-travel2-service", "calls_remote", 1, "a"],
  ["ts-preserve-other-service", "ts-user-service", "calls_remote", 1, "a"],
  ["ts-preserve-service", "ts-assurance-service", "calls_remote", 1, "h"],
  ["ts-preserve-service", "ts-basic-service", "calls_remote", 1, "a"],
  ["ts-preserve-service", "ts-consign-service", "calls_remote", 1, "a"],
  ["ts-preserve-service", "ts-contacts-service", "calls_remote", 1, "h"],
  ["ts-preserve-service", "ts-food-service", "calls_remote", 1, "a"],
  ["ts-preserve-service", "ts-notification-service", "queue", 1, "a"],
  ["ts-preserve-service", "ts-order-service", "calls_remote", 1, "a"],
  ["ts-preserve-service", "ts-seat-service", "calls_remote", 1, "a"],
  ["ts-preserve-service", "ts-security-service", "calls_remote", 1, "a"],
  ["ts-preserve-service", "ts-station-service", "calls_remote", 1, "a"],
  ["ts-preserve-service", "ts-travel-service", "calls_remote", 1, "a"],
  ["ts-preserve-service", "ts-user-service", "calls_remote", 1, "a"],
  ["ts-rebook-service", "ts-route-service", "calls_remote", 1, "a"],
  ["ts-rebook-service", "ts-seat-service", "calls_remote", 1, "a"],
  ["ts-rebook-service", "ts-train-service", "calls_remote", 1, "a"],
  ["ts-seat-service", "ts-config-service", "calls_remote", 1, "a"],
  ["ts-security-service", "ts-order-other-service", "calls_remote", 1, "a"],
  ["ts-security-service", "ts-order-service", "calls_remote", 1, "a"],
  ["ts-travel-plan-service", "ts-seat-service", "calls_remote", 1, "a"],
  ["ts-travel-plan-service", "ts-train-service", "calls_remote", 1, "a"],
  ["ts-travel-plan-service", "ts-travel-service", "calls_remote", 1, "a"],
  ["ts-travel-plan-service", "ts-travel2-service", "calls_remote", 1, "a"],
  ["ts-travel-service", "ts-route-service", "calls_remote", 1, "a"],
  ["ts-travel-service", "ts-seat-service", "calls_remote", 1, "a"],
  ["ts-travel-service", "ts-train-service", "calls_remote", 1, "a"],
  ["ts-travel2-service", "ts-route-service", "calls_remote", 1, "a"],
  ["ts-travel2-service", "ts-seat-service", "calls_remote", 1, "a"],
  ["ts-travel2-service", "ts-train-service", "calls_remote", 1, "a"],
];
const OF_COMPONENTS: [string, string[]][] = [
  [
    "Technical platform",
    ["applications/commonext", "applications/datamodel", "applications/securityext", "framework", "themes"],
  ],
  ["Sales orders", ["applications/order"]],
  ["Catalogue and stock", ["applications/product"]],
  ["Finance", ["applications/accounting"]],
  ["Documents and content", ["applications/content"]],
  ["Customers and suppliers", ["applications/party"]],
  ["Production", ["applications/manufacturing"]],
  ["Planning and tasks", ["applications/workeffort"]],
  ["Campaigns", ["applications/marketing"]],
  ["Staff", ["applications/humanres"]],
];
const OF_PAIRS: [string, string, number, string][] = [
  ["Sales orders", "Technical platform", 5628, "a"],
  ["Catalogue and stock", "Technical platform", 5594, "a"],
  ["Finance", "Technical platform", 4304, "a"],
  ["Documents and content", "Technical platform", 3373, "a"],
  ["Customers and suppliers", "Technical platform", 1421, "a"],
  ["Production", "Technical platform", 1253, "a"],
  ["Planning and tasks", "Technical platform", 867, "a"],
  ["Finance", "Sales orders", 251, "a"],
  ["Sales orders", "Catalogue and stock", 227, "a"],
  ["Campaigns", "Technical platform", 205, "a"],
  ["Catalogue and stock", "Documents and content", 59, "a"],
  ["Staff", "Technical platform", 41, "a"],
  ["Technical platform", "Planning and tasks", 41, "h"],
  ["Finance", "Catalogue and stock", 40, "a"],
  ["Technical platform", "Documents and content", 28, "h"],
  ["Sales orders", "Documents and content", 25, "a"],
  ["Sales orders", "Customers and suppliers", 21, "a"],
  ["Sales orders", "Finance", 16, "a"],
  ["Catalogue and stock", "Customers and suppliers", 15, "a"],
  ["Production", "Catalogue and stock", 15, "a"],
  ["Customers and suppliers", "Documents and content", 14, "a"],
  ["Planning and tasks", "Documents and content", 8, "a"],
  ["Finance", "Customers and suppliers", 7, "a"],
  ["Planning and tasks", "Technical platform", 7, "h"],
  ["Campaigns", "Customers and suppliers", 6, "a"],
  ["Catalogue and stock", "Technical platform", 6, "h"],
  ["Documents and content", "Catalogue and stock", 6, "h"],
  ["Technical platform", "Documents and content", 6, "a"],
  ["Documents and content", "Technical platform", 5, "h"],
  ["Technical platform", "Catalogue and stock", 5, "a"],
  ["Catalogue and stock", "Sales orders", 4, "a"],
  ["Production", "Sales orders", 4, "a"],
  ["Sales orders", "Technical platform", 3, "h"],
  ["Staff", "Customers and suppliers", 3, "a"],
  ["Campaigns", "Catalogue and stock", 2, "a"],
  ["Documents and content", "Customers and suppliers", 2, "h"],
  ["Documents and content", "Planning and tasks", 2, "h"],
  ["Sales orders", "Campaigns", 2, "a"],
  ["Sales orders", "Production", 2, "a"],
  ["Technical platform", "Catalogue and stock", 2, "h"],
  ["Technical platform", "Customers and suppliers", 2, "a"],
  ["Catalogue and stock", "Documents and content", 1, "h"],
  ["Catalogue and stock", "Finance", 1, "a"],
  ["Customers and suppliers", "Technical platform", 1, "h"],
  ["Documents and content", "Sales orders", 1, "h"],
  ["Finance", "Documents and content", 1, "a"],
  ["Finance", "Technical platform", 1, "h"],
  ["Planning and tasks", "Catalogue and stock", 1, "a"],
];

const LEVEL: Record<string, "hypothesis" | "asserted" | "confirmed"> = {
  h: "hypothesis",
  a: "asserted",
  c: "confirmed",
};

function ttMap(): PartsMap {
  return {
    parts: TT_APPS.map(([slug, kind]) => ({ slug, label: slug, kind, count: 0 })),
    links: TT_LINKS.map(([source, target, link, count, level]) => ({
      source,
      target,
      link: link as PartsMap["links"][number]["link"],
      level: LEVEL[level] ?? "asserted",
      count,
    })),
    notDrawn: null,
    noParts: false,
  };
}

function ofbizMap(): PartsMap {
  return {
    parts: OF_COMPONENTS.map(([name]) => ({ slug: name, label: name, kind: "component", count: 0 })),
    links: OF_PAIRS.map(([source, target, count, level]) => ({
      source,
      target,
      link: "code" as const,
      level: LEVEL[level] ?? "asserted",
      count,
    })),
    notDrawn: null,
    noParts: false,
  };
}

const SIZE = { width: 1030, height: 640 };

const overlap = (a: MapBox, b: MapBox) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** A segment crosses the inside of a box (its ends may touch the box's edge). */
function crosses(p: Point, q: Point, b: MapBox): boolean {
  const [x1, y1] = p;
  const [x2, y2] = q;
  const inX = (x: number) => x > b.x + 0.5 && x < b.x + b.w - 0.5;
  const inY = (y: number) => y > b.y + 0.5 && y < b.y + b.h - 0.5;
  if (Math.abs(y1 - y2) < 0.01) return inY(y1) && Math.max(x1, x2) > b.x + 0.5 && Math.min(x1, x2) < b.x + b.w - 0.5;
  return inX(x1) && Math.max(y1, y2) > b.y + 0.5 && Math.min(y1, y2) < b.y + b.h - 0.5;
}

function throughBoxes(layout: MapLayout, routes: readonly Route[]): string[] {
  const bad: string[] = [];
  for (const r of routes)
    for (let i = 0; i < r.points.length - 1; i++)
      for (const b of layout.boxes.values())
        if (crosses(r.points[i] as Point, r.points[i + 1] as Point, b))
          bad.push(`${r.edge.source}>${r.edge.target} over ${b.id}`);
  return bad;
}

describe("Train Ticket, by floors", () => {
  const model = buildModel(ttMap(), new Set(TT_PARTIAL));
  const layout = mapLayout(model, { ...SIZE, shared: sharedOf(model.edges) });

  it("finds no shared component on a platform of applications", () => {
    expect(sharedOf(model.edges)).toBeNull();
    expect(rankNeeded(model, null)).toBe(false);
  });

  it("puts one column per floor, the highest at the left, floor 0 in two sub-columns", () => {
    expect(layout.mode).toBe("floors");
    expect(layout.columns.map((c) => [c.floor, c.count])).toEqual([
      [6, 1],
      [5, 3],
      [4, 3],
      [3, 5],
      [2, 6],
      [1, 8],
      [0, 16],
    ]);
    const floor0 = [...layout.boxes.values()].filter((b) => model.byId.get(b.id)?.floor === 0);
    expect(new Set(floor0.map((b) => b.x)).size).toBe(2);
    expect(layout.rows).toBe(8);
  });

  it("puts the four applications read in part on the band at the bottom", () => {
    expect(layout.partial?.ids).toEqual([...TT_PARTIAL].sort());
    const lowest = Math.max(...[...layout.boxes.values()].filter((b) => !b.partial).map((b) => b.y + b.h));
    for (const id of TT_PARTIAL) expect(layout.boxes.get(id)?.y ?? 0).toBeGreaterThan(lowest);
  });

  it("fits the width, and no box overlaps another", () => {
    const boxes = [...layout.boxes.values()];
    expect(Math.max(...boxes.map((b) => b.x + b.w))).toBeLessThanOrEqual(SIZE.width);
    for (const a of boxes) for (const b of boxes) if (a !== b) expect(overlap(a, b)).toBe(false);
  });

  it("runs every line right-angled, and never over a box", () => {
    const routes = routeEdges(layout, model.edges);
    expect(routes).toHaveLength(model.edges.length);
    for (const r of routes)
      for (let i = 0; i < r.points.length - 1; i++) {
        const [x1, y1] = r.points[i] as Point;
        const [x2, y2] = r.points[i + 1] as Point;
        expect(Math.abs(x1 - x2) < 0.01 || Math.abs(y1 - y2) < 0.01).toBe(true);
      }
    expect(throughBoxes(layout, routes)).toEqual([]);
  });

  it("keeps the two strongest links of each application under « Forts »", () => {
    expect(strongestEdges(model.edges, 2)).toHaveLength(66);
    expect(model.edges).toHaveLength(125);
  });
});

describe("OFBiz, a monolith on a rank", () => {
  const model = buildModel(ofbizMap());
  const shared = sharedOf(model.edges);
  const layout = mapLayout(model, { ...SIZE, shared });

  it("names the Technical platform the shared component", () => {
    expect(shared).toBe("Technical platform");
  });

  it("lays the nine others on a rank of two rows, since one loop holds them all", () => {
    expect(rankNeeded(model, shared)).toBe(true);
    expect(layout.mode).toBe("rank");
    const boxes = [...layout.boxes.values()];
    expect(boxes).toHaveLength(9);
    // those that call stand on the upper row, those mostly called on the lower one
    const row = (col: number) =>
      boxes
        .filter((b) => b.col === col)
        .map((b) => b.id)
        .sort();
    expect(row(0)).toEqual(["Campaigns", "Finance", "Planning and tasks", "Production", "Sales orders"]);
    expect(row(1)).toEqual(["Catalogue and stock", "Customers and suppliers", "Documents and content", "Staff"]);
    for (const a of boxes) for (const b of boxes) if (a !== b) expect(overlap(a, b)).toBe(false);
    expect(layout.boxes.has("Technical platform")).toBe(false);
  });

  it("puts the shared component on a base band, one stub per caller, never over a box", () => {
    const band = layout.shared;
    expect(band?.id).toBe("Technical platform");
    const callers = model.edges.filter((e) => e.target === "Technical platform").map((e) => e.source);
    expect(band?.stubs.map((s) => s.id).sort()).toEqual([...callers].sort());
    const lowest = Math.max(...[...layout.boxes.values()].map((b) => b.y + b.h));
    expect(band?.y ?? 0).toBeGreaterThan(lowest);
    for (const s of band?.stubs ?? [])
      for (const b of layout.boxes.values())
        if (b.id !== s.id) expect(crosses(s.points[0] as Point, s.points[1] as Point, b)).toBe(false);
  });

  it("routes the links between components in the channel between the rows, never over a box", () => {
    const edges = model.edges.filter((e) => e.source !== shared && e.target !== shared);
    const routes = routeEdges(layout, edges);
    expect(routes).toHaveLength(edges.length);
    for (const r of routes) {
      const lane = (r.points[1] as Point)[1];
      expect(lane).toBeGreaterThan(layout.channel?.top ?? 0);
      expect(lane).toBeLessThan(layout.channel?.bottom ?? 0);
    }
    expect(throughBoxes(layout, routes)).toEqual([]);
  });
});

describe("a monolith of many components", () => {
  it.each([700, 1030, 1400])("leaves a gap between the boxes of a rank %i px wide", (width) => {
    const ids = Array.from({ length: 16 }, (_, i) => `Domain ${String(i + 1).padStart(2, "0")}`);
    const map: PartsMap = {
      parts: ids.map((id) => ({ slug: id, label: id, kind: "src", count: 2 })),
      links: ids.map((id, i) => ({
        source: id,
        target: ids[(i + 1) % ids.length] as string,
        link: "code",
        level: "asserted",
        count: 10 + i,
      })),
      notDrawn: null,
      noParts: false,
    };
    const layout = mapLayout(buildModel(map), { width, height: 640, shared: "Domain 01" });
    expect(layout.mode).toBe("rank");
    const boxes = [...layout.boxes.values()];
    expect(boxes).toHaveLength(15);
    for (const a of boxes) for (const b of boxes) if (a !== b) expect(overlap(a, b)).toBe(false);
    expect(Math.max(...boxes.map((b) => b.x + b.w))).toBeLessThanOrEqual(layout.width);
    // a card of 1030 px (a window of 1440) holds them without scrolling
    if (width >= 1030) expect(layout.width).toBe(width);
  });
});

describe("words and widths", () => {
  it("names the kind of a link in the screen's words", () => {
    expect(["routes_to", "calls_remote", "queue", "code"].map(familyOf)).toEqual(["route", "appel", "file", "code"]);
  });
  it("draws one link as a hairline and thousands at most five pixels wide", () => {
    expect(edgeWidth(1)).toBe(1);
    expect(edgeWidth(5628)).toBeLessThanOrEqual(5);
  });
});
