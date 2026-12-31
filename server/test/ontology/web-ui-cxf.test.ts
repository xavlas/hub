// web_ui@1.1.0 (docs/CXF-ENTRY-POINTS-BRIEF.md, decision 1): the two kinds of entry point that Apache CXF mounts, through
// the real loader and the item validator, as the reader of producers/web-ui meets them.
import { describe, expect, it } from "vitest";
import type { DeltaItem, EvidenceSpec, Principal, UpsertNodeItem } from "../../src/contract/index.ts";
import { type ItemContext, loadCatalog, validateItem } from "../../src/ontology/index.ts";
import { CATALOG_DIR } from "./helpers.ts";

const TOOL: Principal = {
  id: "web-ui",
  kind: "tool",
  team: "project",
  roles: [],
  evidence_families: ["tool", "inference"],
  write: { graphs: ["web_ui/toyapp"], anchors: ["application:toyapp", "repository:toyapp"] },
  acts_for: ["operator"],
};

const catalog = loadCatalog(CATALOG_DIR);
const evidenceCatalog: Record<string, EvidenceSpec> = {
  run: { family: "tool", target: { uri: "kanopai-web-ui:run-1?rev=abc" } },
};

const ctx = (version: string): ItemContext => ({
  ontology: catalog.get("web_ui", version),
  catalog,
  graphId: "web_ui/toyapp",
  seq: 1,
  index: 0,
  evidenceCatalog,
  principal: TOOL,
  importing: false,
});

const codes = (item: DeltaItem, version: string) =>
  validateItem(item, ctx(version)).errors.map((e) => `${e.code}@${e.path}`);

const rest = (): UpsertNodeItem => ({
  op: "upsert_node",
  key: "entry_point:GET:/ws/orders/{id}/status",
  type: "entry_point",
  label: "GET /ws/orders/{id}/status",
  attributes: {
    kind: "jaxrs_route",
    url: "/ws/orders/{id}/status",
    http_method: "GET",
    handler: "com.toyapp.web.OrderResource::status",
    declared_in: "src/main/java/com/toyapp/web/OrderResource.java",
    line: 17,
  },
  evidence: [{ ref: "run" }],
});

const soap = (): UpsertNodeItem => ({
  op: "upsert_node",
  key: "entry_point:POST:/ws/BillingPort#notifyCancellation",
  type: "entry_point",
  label: "POST /ws/BillingPort#notifyCancellation",
  attributes: {
    kind: "soap_operation",
    url: "/ws/BillingPort#notifyCancellation",
    http_method: "POST",
    handler: "com.toyapp.ws.BillingPortImpl::notifyCancellation",
    declared_in: "src/main/java/com/toyapp/ws/BillingPort.java",
    line: 12,
  },
  evidence: [{ ref: "run" }],
});

describe("web_ui 1.1.0: entry points of CXF", () => {
  it("accepts a JAX-RS route and a SOAP operation, keyed as every entry point is", () => {
    expect(validateItem(rest(), ctx("1.1.0"))).toEqual({ errors: [], warnings: [] });
    expect(validateItem(soap(), ctx("1.1.0"))).toEqual({ errors: [], warnings: [] });
  });

  it("1.0.0 refuses both kinds, and 1.5.0 is the latest version", () => {
    expect(catalog.get("web_ui").version).toBe("1.5.0");
    expect(codes(rest(), "1.0.0")).toEqual(["value_not_allowed@attributes.kind"]);
    expect(codes(soap(), "1.0.0")).toEqual(["value_not_allowed@attributes.kind"]);
    // Everything else of an entry point is the same in the two versions.
    const servlet = rest();
    servlet.key = "entry_point:ANY:/order.do";
    servlet.attributes = { ...servlet.attributes, kind: "servlet", url: "/order.do", http_method: "ANY" };
    expect(codes(servlet, "1.0.0")).toEqual([]);
    expect(codes(servlet, "1.1.0")).toEqual([]);
  });

  it("refuses a kind outside the enum, and a key that is not an entry point key", () => {
    const bad = rest();
    bad.attributes = { ...bad.attributes, kind: "rest_route" };
    expect(codes(bad, "1.1.0")).toEqual(["value_not_allowed@attributes.kind"]);
    const key = soap();
    key.key = "entry_point:SOAP:/ws/BillingPort#notifyCancellation";
    expect(codes(key, "1.1.0")).not.toEqual([]);
  });

  it("changes the kind of an entry point and its descriptions only", () => {
    const v10 = catalog.get("web_ui", "1.0.0");
    const v11 = catalog.get("web_ui", "1.1.0");
    expect(v11).toMatchObject({ version: "1.1.0", status: "published" });
    expect(v11.graph).toEqual(v10.graph);
    expect(v11.audience).toEqual(v10.audience);
    for (const t of Object.keys(v10.node_types))
      if (t !== "entry_point") expect(v11.node_types[t], t).toEqual(v10.node_types[t]);
    expect(Object.keys(v11.node_types)).toEqual(Object.keys(v10.node_types));
    expect(Object.keys(v11.link_types)).toEqual(Object.keys(v10.link_types));
    for (const t of Object.keys(v10.link_types)) {
      const { description: _a, attributes: a, ...old } = v10.link_types[t] as unknown as Record<string, unknown>;
      const { description: _b, attributes: b, ...now } = v11.link_types[t] as unknown as Record<string, unknown>;
      expect(now, t).toEqual(old);
      expect(Object.keys(b as object), t).toEqual(Object.keys(a as object));
    }
    expect(v11.constraints).toEqual(v10.constraints);
    const e10 = v10.node_types.entry_point;
    const e11 = v11.node_types.entry_point;
    expect(e10?.attributes.kind?.values).toEqual(["servlet", "servlet_dispatch", "spring_route"]);
    expect(e11?.attributes.kind?.values).toEqual([
      "servlet",
      "servlet_dispatch",
      "spring_route",
      "jaxrs_route",
      "soap_operation",
    ]);
    expect(e11?.natural_key).toEqual(e10?.natural_key);
    expect(Object.keys(e11?.attributes ?? {})).toEqual(Object.keys(e10?.attributes ?? {}));
    expect(e11?.description).toContain("JAX-RS");
    expect(e11?.description).toContain("JAX-WS");
  });
});
