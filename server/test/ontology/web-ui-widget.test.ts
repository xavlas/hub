// web_ui@1.2.0 (docs/OFBIZ-DEMO-BRIEF.md, decision 1): a widget template and a controller request, through the real
// loader and the item validator, as the reader of demo/ofbiz/screens writes them.
import { describe, expect, it } from "vitest";
import type { DeltaItem, EvidenceSpec, Principal, UpsertLinkItem, UpsertNodeItem } from "../../src/contract/index.ts";
import { checkEndpoint, type ItemContext, loadCatalog, validateItem } from "../../src/ontology/index.ts";
import { CATALOG_DIR } from "./helpers.ts";

const TOOL: Principal = {
  id: "web-ui",
  kind: "tool",
  team: "project",
  roles: [],
  evidence_families: ["tool", "inference"],
  write: { graphs: ["web_ui/shop"], anchors: ["application:shop", "repository:shop"] },
  acts_for: ["operator"],
};

const catalog = loadCatalog(CATALOG_DIR);
const evidenceCatalog: Record<string, EvidenceSpec> = {
  run: { family: "tool", target: { uri: "kanopai-ofbiz-screens:run-1?rev=abc" } },
};

const ctx = (version: string): ItemContext => ({
  ontology: catalog.get("web_ui", version),
  catalog,
  graphId: "web_ui/shop",
  seq: 1,
  index: 0,
  evidenceCatalog,
  principal: TOOL,
  importing: false,
});

const codes = (item: DeltaItem, version: string) =>
  validateItem(item, ctx(version)).errors.map((e) => `${e.code}@${e.path}`);

const widget = (): UpsertNodeItem => ({
  op: "upsert_node",
  key: "template:applications/shop/widget/shop/ShopScreens.xml#Main",
  type: "template",
  label: "Main",
  attributes: {
    path: "applications/shop/widget/shop/ShopScreens.xml",
    engine: "widget",
    role: "page",
    widget_kind: "screen",
    widget_name: "Main",
    encoding: "utf-8",
    line_endings: "lf",
    content_hash: "0".repeat(64),
    lines: 12,
  },
  evidence: [{ ref: "run" }],
});

const request = (): UpsertNodeItem => ({
  op: "upsert_node",
  key: "entry_point:ANY:/shop/control/main",
  type: "entry_point",
  label: "ANY /shop/control/main",
  attributes: {
    kind: "controller_request",
    url: "/shop/control/main",
    http_method: "ANY",
    handler: "service:findOrders",
    declared_in: "applications/shop/webapp/shop/WEB-INF/controller.xml",
    line: 24,
  },
  evidence: [{ ref: "run" }],
});

const navigates = (): UpsertLinkItem => ({
  op: "upsert_link",
  type: "navigates",
  source: { key: "entry_point:ANY:/shop/control/main" },
  target: { key: "entry_point:ANY:/shop/control/orders" },
  attributes: { occurrences: 1, mechanisms: ["response_request"], urls: ["orders"] },
  evidence: [{ ref: "run" }],
});

describe("web_ui 1.2.0: widgets and controller requests", () => {
  it("accepts a widget template and a controller request, keyed as every template and entry point is", () => {
    expect(validateItem(widget(), ctx("1.2.0"))).toEqual({ errors: [], warnings: [] });
    expect(validateItem(request(), ctx("1.2.0"))).toEqual({ errors: [], warnings: [] });
  });

  it("is refused in 1.1.0: no widget engine, no controller_request kind", () => {
    expect(codes(widget(), "1.1.0")).toEqual(["value_not_allowed@attributes.engine"]);
    expect(codes(request(), "1.1.0")).toEqual(["value_not_allowed@attributes.kind"]);
  });

  it("refuses a widget kind outside the enum", () => {
    const bad = widget();
    bad.attributes = { ...bad.attributes, widget_kind: "tree" };
    expect(codes(bad, "1.2.0")).toEqual(["value_not_allowed@attributes.widget_kind"]);
  });

  it("keeps every other entry point and template as it was", () => {
    const servlet = request();
    servlet.key = "entry_point:ANY:/order.do";
    servlet.attributes = { ...servlet.attributes, kind: "servlet", url: "/order.do" };
    expect(codes(servlet, "1.1.0")).toEqual([]);
    expect(codes(servlet, "1.2.0")).toEqual([]);
    const jsp = widget();
    jsp.key = "template:src/main/webapp/WEB-INF/jsp/list.jsp";
    jsp.attributes = {
      path: "src/main/webapp/WEB-INF/jsp/list.jsp",
      engine: "jsp",
      role: "page",
      content_hash: "0".repeat(64),
    };
    expect(codes(jsp, "1.1.0")).toEqual([]);
    expect(codes(jsp, "1.2.0")).toEqual([]);
  });

  it("accepts a link from an entry point to an entry point in navigates and a script file in calls_code, in 1.2.0 only", () => {
    expect(validateItem(navigates(), ctx("1.2.0"))).toEqual({ errors: [], warnings: [] });
    const own = { graph_id: "web_ui/shop", ontology: "web_ui", type: "entry_point" };
    const file = { graph_id: "technical/shop", ontology: "technical", type: "file" };
    const tpl = { graph_id: "web_ui/shop", ontology: "web_ui", type: "template" };
    for (const [version, ok] of [
      ["1.1.0", false],
      ["1.2.0", true],
    ] as const) {
      const o = catalog.get("web_ui", version);
      expect(checkEndpoint(o, "navigates", "source", own, "web_ui/shop") === null, `navigates ${version}`).toBe(ok);
      expect(checkEndpoint(o, "calls_code", "target", file, "web_ui/shop") === null, `calls_code ${version}`).toBe(ok);
      expect(checkEndpoint(o, "navigates", "source", tpl, "web_ui/shop")).toBeNull();
    }
  });

  it("lets includes and renders end on a template of another web_ui graph, in 1.2.0 only, and nothing else of the kind", () => {
    const other = { graph_id: "web_ui/common", ontology: "web_ui", type: "template" };
    const otherEntry = { graph_id: "web_ui/common", ontology: "web_ui", type: "entry_point" };
    const tpl = { graph_id: "web_ui/shop", ontology: "web_ui", type: "template" };
    for (const [version, ok] of [
      ["1.1.0", false],
      ["1.2.0", true],
    ] as const) {
      const o = catalog.get("web_ui", version);
      for (const link of ["includes", "renders"]) {
        expect(checkEndpoint(o, link, "target", other, "web_ui/shop") === null, `${link} ${version}`).toBe(ok);
        expect(checkEndpoint(o, link, "target", tpl, "web_ui/shop"), `${link} own ${version}`).toBeNull();
      }
      // The cross-graph reach is for templates: a request of another application's graph is still refused.
      for (const link of ["navigates", "submits_to", "calls_ajax"]) {
        expect(checkEndpoint(o, link, "target", other, "web_ui/shop"), `${link} ${version}`).not.toBeNull();
      }
      expect(
        checkEndpoint(o, "includes", "target", otherEntry, "web_ui/shop"),
        `includes entry ${version}`,
      ).not.toBeNull();
    }
    const link: UpsertLinkItem = {
      op: "upsert_link",
      type: "includes",
      source: { key: "template:applications/shop/widget/ShopScreens.xml#Main" },
      target: { key: "template:framework/common/widget/CommonScreens.xml#GlobalDecorator", graph: "web_ui/common" },
      attributes: { occurrences: 1, mechanisms: ["decorator_screen"] },
      evidence: [{ ref: "run" }],
    };
    expect(validateItem(link, ctx("1.2.0"))).toEqual({ errors: [], warnings: [] });
  });

  it("changes the engine, the kind, two optional attributes, four endpoints and descriptions only", () => {
    const v11 = catalog.get("web_ui", "1.1.0");
    const v12 = catalog.get("web_ui", "1.2.0");
    expect(v12).toMatchObject({ version: "1.2.0", status: "published" });
    expect(v12.graph).toEqual(v11.graph);
    expect(v12.audience).toEqual(v11.audience);
    expect(Object.keys(v12.node_types)).toEqual(Object.keys(v11.node_types));
    expect(Object.keys(v12.link_types)).toEqual(Object.keys(v11.link_types));
    expect(v12.node_types.unresolved_reference).toEqual(v11.node_types.unresolved_reference);
    const t11 = v11.node_types.template;
    const t12 = v12.node_types.template;
    expect(Object.keys(t12?.attributes ?? {})).toEqual([
      ...Object.keys(t11?.attributes ?? {}),
      "widget_kind",
      "widget_name",
    ]);
    expect(t12?.attributes.engine?.values).toEqual(["jsp", "freemarker", "velocity", "vue", "widget"]);
    expect(t12?.natural_key.pattern).toEqual(t11?.natural_key.pattern);
    expect(t12?.description).toContain("widget");
    const e11 = v11.node_types.entry_point;
    const e12 = v12.node_types.entry_point;
    expect(Object.keys(e12?.attributes ?? {})).toEqual(Object.keys(e11?.attributes ?? {}));
    expect(e12?.attributes.kind?.values?.at(-1)).toBe("controller_request");
    expect(e12?.natural_key).toEqual(e11?.natural_key);
    expect(e12?.description).toContain("controller_request");
    for (const t of Object.keys(v11.link_types)) {
      const {
        description: _a,
        attributes: a,
        source: sa,
        target: ta,
        typical: ya,
        ...old
      } = v11.link_types[t] as unknown as Record<string, unknown>;
      const {
        description: _b,
        attributes: b,
        source: sb,
        target: tb,
        typical: yb,
        ...now
      } = v12.link_types[t] as unknown as Record<string, unknown>;
      expect(now, t).toEqual(old);
      expect(Object.keys(b as object), t).toEqual(Object.keys(a as object));
      if (!["navigates", "calls_code", "includes", "renders"].includes(t)) {
        expect(sb, t).toEqual(sa);
        expect(tb, t).toEqual(ta);
        expect(yb, t).toEqual(ya);
      }
    }
    expect(v12.constraints.map((c) => [c.id, c.kind])).toEqual(v11.constraints.map((c) => [c.id, c.kind]));
  });
});
