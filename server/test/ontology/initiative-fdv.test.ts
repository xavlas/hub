// initiative@1.1.0 (docs/FDV-BRIEF.md, decision 1): the Fast Design View types and links, through the real loader and
// the item validator, as an agent's delta meets them.
import { describe, expect, it } from "vitest";
import type { DeltaItem, EvidenceSpec, Principal, UpsertLinkItem, UpsertNodeItem } from "../../src/contract/index.ts";
import { checkEndpoint, type ItemContext, loadCatalog, validateItem } from "../../src/ontology/index.ts";
import { CATALOG_DIR } from "./helpers.ts";

const AGENT: Principal = {
  id: "agent",
  kind: "tool",
  team: "platform",
  roles: [],
  evidence_families: ["document", "inference"],
  write: { graphs: ["*"], anchors: ["*"] },
  acts_for: [],
};

const catalog = loadCatalog(CATALOG_DIR);
const GRAPH = "initiative/order-cancel";
const evidenceCatalog: Record<string, EvidenceSpec> = {
  hub: { family: "inference", target: { uri: "kanopai-hub:search_existing" }, note: "found by find_elements" },
};

const ctx = (): ItemContext => ({
  ontology: catalog.get("initiative", "1.1.0"),
  catalog,
  graphId: GRAPH,
  seq: 1,
  index: 0,
  evidenceCatalog,
  principal: AGENT,
  importing: false,
});

const codes = (item: DeltaItem) => validateItem(item, ctx()).errors.map((e) => `${e.code}@${e.path}`);

const anchoringPoint = (attributes: Record<string, unknown> = {}): UpsertNodeItem => ({
  op: "upsert_node",
  key: "anchoring_point:cancel-checks-open-shipments",
  type: "anchoring_point",
  anchor_ref: "application:toyapp",
  attributes: {
    title: "Cancel checks open shipments",
    kind: "service",
    coverage: "partial",
    scenario: "extend_service",
    rationale: "The shipment service lists open shipments but not their carrier status.",
    ...attributes,
  } as UpsertNodeItem["attributes"],
  evidence: [{ ref: "hub" }],
});

const epic = (attributes: Record<string, unknown> = {}): UpsertNodeItem => ({
  op: "upsert_node",
  key: "epic:cancel-an-order-online",
  type: "epic",
  attributes: {
    title: "Cancel an order online",
    order: 1,
    acceptance_criteria: "A cancelled order is refunded.",
    ...attributes,
  } as UpsertNodeItem["attributes"],
  evidence: [{ ref: "hub" }],
});

const story = (attributes: Record<string, unknown> = {}): UpsertNodeItem => ({
  op: "upsert_node",
  key: "user_story:cancel-button-on-the-order-page",
  type: "user_story",
  attributes: {
    title: "Cancel button on the order page",
    kind: "screen",
    change_kind: "modify",
    complexity: "M",
    ...attributes,
  } as UpsertNodeItem["attributes"],
  evidence: [{ ref: "hub" }],
});

describe("initiative 1.1.0: nodes", () => {
  it("accepts an anchoring point, an epic and a user story", () => {
    expect(validateItem(anchoringPoint(), ctx())).toEqual({ errors: [], warnings: [] });
    expect(validateItem(epic(), ctx())).toEqual({ errors: [], warnings: [] });
    expect(validateItem(story(), ctx())).toEqual({ errors: [], warnings: [] });
  });

  it("refuses a scenario, a coverage or a kind outside the enum", () => {
    expect(codes(anchoringPoint({ scenario: "rewrite_everything" }))).toEqual([
      "value_not_allowed@attributes.scenario",
    ]);
    expect(codes(anchoringPoint({ coverage: "most" }))).toEqual(["value_not_allowed@attributes.coverage"]);
    expect(codes(anchoringPoint({ kind: "screen" }))).toEqual(["value_not_allowed@attributes.kind"]);
  });

  it("refuses an anchoring point without title, kind, coverage or scenario", () => {
    for (const attribute of ["title", "kind", "coverage", "scenario"]) {
      const item = anchoringPoint();
      delete (item.attributes as Record<string, unknown>)[attribute];
      expect(codes(item), attribute).toEqual([`missing_attribute@attributes.${attribute}`]);
    }
  });

  it("refuses a user story without kind or change kind, and an epic without title", () => {
    const noKind = story();
    delete (noKind.attributes as Record<string, unknown>).kind;
    expect(codes(noKind)).toEqual(["missing_attribute@attributes.kind"]);
    const noChange = story();
    delete (noChange.attributes as Record<string, unknown>).change_kind;
    expect(codes(noChange)).toEqual(["missing_attribute@attributes.change_kind"]);
    expect(codes(story({ complexity: "XL" }))).toEqual(["value_not_allowed@attributes.complexity"]);
    const noTitle = epic();
    delete (noTitle.attributes as Record<string, unknown>).title;
    expect(codes(noTitle)).toEqual(["missing_attribute@attributes.title"]);
  });

  it("accepts a user story without complexity (not estimated yet)", () => {
    const item = story();
    delete (item.attributes as Record<string, unknown>).complexity;
    expect(codes(item)).toEqual([]);
  });

  it("enforces the natural keys", () => {
    expect(codes({ ...anchoringPoint(), key: "anchoring_point:Cancel Checks" })).toEqual(["key_pattern_mismatch@key"]);
    expect(codes({ ...epic(), key: "epic:3" })).toEqual([]);
    expect(codes({ ...story(), key: "story:cancel-button" })).not.toEqual([]);
  });

  it("never lets these types be a gap", () => {
    const gap = { reason: "unresolved_target" } as UpsertNodeItem["gap"];
    expect(codes({ ...anchoringPoint(), gap })).not.toEqual([]);
    expect(codes({ ...epic(), gap })).not.toEqual([]);
    expect(codes({ ...story(), gap })).not.toEqual([]);
  });
});

describe("initiative 1.1.0: links", () => {
  const link = (type: string, over: Partial<UpsertLinkItem> = {}): UpsertLinkItem => ({
    op: "upsert_link",
    type,
    source: { key: "anchoring_point:cancel-checks-open-shipments" },
    target: { key: "step:cancel", graph: "transaction_engine/toyapp" },
    evidence: [{ ref: "hub" }],
    ...over,
  });
  const to = (ontology: string, type: string, graph_id = `${ontology}/toyapp`) => ({ graph_id, ontology, type });

  it("types the links by their relation class", () => {
    const v11 = catalog.get("initiative", "1.1.0");
    expect(
      Object.fromEntries(
        ["anchors_on", "equivalent_to", "concerns_step", "groups", "breaks_down", "delivers"].map((t) => [
          t,
          v11.link_types[t]?.class,
        ]),
      ),
    ).toEqual({
      anchors_on: "concerns",
      equivalent_to: "concerns",
      concerns_step: "concerns",
      groups: "contains",
      breaks_down: "contains",
      delivers: "implements",
    });
  });

  it("validates an anchors_on link to each legacy graph, with its basis", () => {
    expect(codes(link("anchors_on", { attributes: { basis: "view initiative_impact_perimeter" } }))).toEqual([]);
    for (const target of [
      { key: "table:ORDERS", graph: "database/toyapp" },
      { key: "method:a.java#A::f", graph: "technical/toyapp" },
      { key: "entry_point:ANY:/order.do", graph: "web_ui/toyapp" },
    ])
      expect(codes(link("anchors_on", { target })), target.key).toEqual([]);
    expect(codes(link("anchors_on", { attributes: { basis: 3 } as never }))).toEqual([
      "invalid_attribute_type@attributes.basis",
    ]);
  });

  it("allows a gap on anchors_on and equivalent_to, and none on the other links", () => {
    const gap = { reason: "unresolved_target" } as UpsertLinkItem["gap"];
    const missing = { key: "unresolved:class:ShipmentCarrier" };
    expect(codes(link("anchors_on", { target: missing, gap }))).toEqual([]);
    expect(codes(link("equivalent_to", { target: missing, gap }))).toEqual([]);
    const step = { key: "task:cancel-order", graph: "process/toyapp" };
    expect(codes(link("concerns_step", { target: step }))).toEqual([]);
    expect(codes(link("concerns_step", { target: step, gap }))).not.toEqual([]);
    expect(codes(link("delivers", { source: { key: "user_story:x" }, target: step, gap }))).not.toEqual([]);
  });

  it("checks the endpoints of each link in its own graph", () => {
    const check = (type: string, end: "source" | "target", e: ReturnType<typeof to>) =>
      checkEndpoint(catalog.get("initiative", "1.1.0"), type, end, e, GRAPH);
    const here = (type: string) => to("initiative", type, GRAPH);
    expect(check("anchors_on", "target", to("transaction_engine", "check"))).toBeNull();
    expect(check("anchors_on", "target", to("database", "column"))).toBeNull();
    expect(check("anchors_on", "target", to("process", "task"))).not.toBeNull();
    expect(check("anchors_on", "target", to("functional", "rule"))).not.toBeNull();
    expect(check("anchors_on", "source", here("anchoring_point"))).toBeNull();
    expect(check("anchors_on", "source", here("epic"))).not.toBeNull();
    expect(check("equivalent_to", "target", to("technical", "method", "technical/other-app"))).toBeNull();
    expect(check("equivalent_to", "target", here("unresolved_reference"))).toBeNull();
    expect(check("equivalent_to", "target", to("database", "table"))).not.toBeNull();
    expect(check("concerns_step", "target", to("process", "task"))).toBeNull();
    expect(check("concerns_step", "target", to("process", "gateway"))).not.toBeNull();
    expect(check("groups", "source", here("epic"))).toBeNull();
    expect(check("groups", "target", to("process", "task"))).toBeNull();
    expect(check("groups", "target", to("process", "event"))).not.toBeNull();
    expect(check("breaks_down", "source", here("epic"))).toBeNull();
    expect(check("breaks_down", "target", here("user_story"))).toBeNull();
    expect(check("breaks_down", "target", here("need"))).not.toBeNull();
    expect(check("delivers", "source", here("user_story"))).toBeNull();
    for (const [ontology, type] of [
      ["process", "task"],
      ["web_ui", "template"],
      ["web_ui", "entry_point"],
      ["transaction_engine", "step"],
    ] as const)
      expect(check("delivers", "target", to(ontology, type)), `${ontology}/${type}`).toBeNull();
    expect(check("delivers", "target", to("technical", "method"))).not.toBeNull();
  });
});
