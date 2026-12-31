import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/core/index.ts", () => import("./fakes/core.ts"));
vi.mock("../../src/ontology/index.ts", () => import("./fakes/ontology.ts"));

const { toElementView } = await import("../../src/read/index.ts");
const { explain } = await import("./fakes/core.ts");
const { fakeCatalog } = await import("./fakes/ontology.ts");
const { evidenceView, graphView, historyEntry, createdEntry } = await import("../../src/read/views.ts");
const { linkProps, nodeProps, graphProps, NOW } = await import("./helpers.ts");

import { RESERVED_PROPERTIES } from "../../src/contract/index.ts";
import type { StoredElement } from "../../src/store/index.ts";

const node = (p: Record<string, unknown>): StoredElement => ({
  id: String(p.id),
  kind: "node",
  class: null,
  source_id: null,
  target_id: null,
  props: p,
});

describe("toElementView", () => {
  beforeEach(() => {
    explain.mockClear();
  });

  it("keeps ontology attributes and drops reserved and underscore properties", () => {
    const v = toElementView(node(nodeProps({ aliases: ["REG"], _internal: 1 })), fakeCatalog);
    expect(v.attributes).toEqual({ file_path: "a.cpp", start_line: 10, end_line: 20, aliases: ["REG"] });
    for (const reserved of RESERVED_PROPERTIES) expect(v.attributes).not.toHaveProperty(reserved);
    expect(Object.keys(v.attributes).some((k) => k.startsWith("_"))).toBe(false);
  });

  it("takes its explanation from core.explain, fed with the stored facts", () => {
    const p = nodeProps({ contradicted: true, contrary_evidence: false, fragile: true, status: "contradiction" });
    const v = toElementView(node(p), fakeCatalog);
    expect(explain).toHaveBeenCalledTimes(1);
    expect(explain.mock.calls[0]?.[0]).toMatchObject({
      kind: "node",
      support_family: "tool",
      contrary_evidence: false,
      contradicted_by_link: true,
      declared_gap: false,
      fragile: true,
      partial_floor: false,
      was_confirmed: false,
      confidence: "asserted",
      status: "contradiction",
    });
    expect(v.explanation).toEqual({
      level_basis: "tool",
      caps: [],
      status_rule: "fake:contradiction",
      next_step: null,
    });
  });

  it("serves the recorded arbitration and explains with it, never as an attribute", () => {
    const arbitration = { evidence_id: "e-h", polarity: "contradicts", by: "operator", at: "2026-10-15T09:31:19Z" };
    const p = nodeProps({
      status: "refuted",
      contrary_evidence: true,
      contradicted: true,
      arbitrated: true,
      arbitrated_by: "operator",
      arbitrated_at: "2026-10-15T09:31:19Z",
      arbitration_evidence_id: "e-h",
      arbitration_polarity: "contradicts",
    });
    const v = toElementView(node(p), fakeCatalog);
    expect(v.status).toBe("refuted");
    expect(v.arbitration).toEqual(arbitration);
    expect(explain.mock.calls[0]?.[0]).toMatchObject({ arbitration, status: "refuted" });
    expect(Object.keys(v.attributes).filter((k) => k.startsWith("arbitrat"))).toEqual([]);
    expect(toElementView(node(nodeProps()), fakeCatalog).arbitration).toBeUndefined();
  });

  it("does not count contrary evidence twice as a contradicts link", () => {
    toElementView(node(nodeProps({ contradicted: true, contrary_evidence: true })), fakeCatalog);
    expect(explain.mock.calls[0]?.[0]).toMatchObject({ contrary_evidence: true, contradicted_by_link: false });
  });

  it("builds the node fields, origin and gap", () => {
    const v = toElementView(
      node(
        nodeProps({
          anchor_ref: "application:demo",
          declared_gap: true,
          gap_reason: "unresolved_target",
          gap_detail: "strcmp",
          status: "gap",
          origin_person: "alice",
          origin_imported_from: "local-1",
        }),
      ),
      fakeCatalog,
    );
    expect(v).toMatchObject({
      id: "n-000000000000000000000001",
      kind: "node",
      graph_id: "technical/demo",
      ontology: "technical",
      type: "method",
      natural_key: "method:a.cpp#A::f",
      label: "A::f",
      status: "gap",
      confidence: "asserted",
      anchor_ref: "application:demo",
      gap: { reason: "unresolved_target", detail: "strcmp" },
      evidence_count: 1,
      updated_at: NOW,
      retired: false,
      origin: {
        submission_id: "s-20261013T100000Z-0001",
        principal: "codegraph-demo",
        team: "team-demo",
        person: "alice",
        tool: "codegraph",
        tool_version: "1.6.2",
        graph_version: 1,
        at: NOW,
        imported_from: "local-1",
      },
    });
    expect(v.class).toBeUndefined();
    expect(v.link_state).toBeUndefined();
  });

  it("falls back to the natural key as label", () => {
    const { label: _l, ...p } = nodeProps();
    expect(toElementView(node(p), fakeCatalog).label).toBe("method:a.cpp#A::f");
  });

  it("builds a link view with class, states, derived_to and endpoints", () => {
    const source = node(nodeProps());
    const target = node(
      nodeProps({ id: "n-000000000000000000000002", natural_key: "k2", label: "B::g", retired: true }),
    );
    const link: StoredElement = {
      id: "l-depends_on-000000000000000000000001",
      kind: "link",
      class: "depends_on",
      source_id: source.id,
      target_id: target.id,
      props: linkProps({ link_state: "orphaned", target_state: "orphaned", target_derived_to: "n-x", status: "gap" }),
    };
    const v = toElementView(link, fakeCatalog, { source, target });
    expect(v).toMatchObject({
      kind: "link",
      type: "calls",
      class: "depends_on",
      link_state: "orphaned",
      source_state: "intact",
      target_state: "orphaned",
      derived_to: { target: "n-x" },
      source: {
        id: source.id,
        graph_id: "technical/demo",
        type: "method",
        natural_key: "method:a.cpp#A::f",
        label: "A::f",
        retired: false,
      },
      target: { id: target.id, natural_key: "k2", label: "B::g", retired: true },
    });
    expect(v.attributes).toEqual({ line: 12 });
    expect(v.anchor_ref).toBeUndefined();
    expect(explain.mock.calls.at(-1)?.[0]).toMatchObject({ kind: "link", link_state: "orphaned" });
  });

  it("shows why each end is not intact and since when, and explains a changed body", () => {
    const link: StoredElement = {
      id: "l-implements-000000000000000000000001",
      kind: "link",
      class: "implements",
      source_id: "n-000000000000000000000001",
      target_id: "n-000000000000000000000002",
      props: linkProps({
        link_state: "derived",
        source_state: "derived",
        source_state_cause: "code_changed",
        target_state: "intact",
        target_state_cause: "created",
        link_state_since: "s-reread",
        link_state_since_version: 2,
        status: "to_confirm",
      }),
    };
    const v = toElementView(link, fakeCatalog);
    expect(v.state_causes).toEqual({ source: "code_changed" });
    expect(v.state_since).toEqual({ submission_id: "s-reread", graph_version: 2 });
    expect(explain.mock.calls.at(-1)?.[0]).toMatchObject({ kind: "link", link_state: "derived", code_changed: true });

    const intact: StoredElement = {
      ...link,
      props: linkProps({ link_state: "intact", source_state_cause: "created", target_state_cause: "reaffirmed" }),
    };
    const w = toElementView(intact, fakeCatalog);
    expect(w.state_causes).toBeUndefined();
    expect(w.state_since).toBeUndefined();
    expect(explain.mock.calls.at(-1)?.[0]).toMatchObject({ code_changed: false });
  });

  it("shows why a tombstone was retired, for each of the three causes, and nothing otherwise", () => {
    const link: StoredElement = {
      id: "l-implements-000000000000000000000001",
      kind: "link",
      class: "implements",
      source_id: "n-000000000000000000000001",
      target_id: "n-000000000000000000000002",
      props: linkProps({ link_state: "intact" }),
    };
    for (const cause of ["replace_scope", "removed", "endpoint_removed"])
      expect(
        toElementView({ ...link, props: { ...link.props, retired: true, retired_cause: cause } }, fakeCatalog),
      ).toMatchObject({ retired: true, retired_cause: cause });
    expect(
      toElementView({ ...link, props: { ...link.props, retired: true } }, fakeCatalog).retired_cause,
    ).toBeUndefined();
    expect(
      toElementView({ ...link, props: { ...link.props, retired: true, retired_cause: "other" } }, fakeCatalog)
        .retired_cause,
    ).toBeUndefined();
    expect(toElementView(link, fakeCatalog).retired_cause).toBeUndefined();
  });

  it("derives a link's class from the catalog when the stored element has none", () => {
    const link: StoredElement = {
      id: "l-depends_on-000000000000000000000001",
      kind: "link",
      class: null,
      source_id: null,
      target_id: null,
      props: linkProps({ link_type: "contains" }),
    };
    expect(toElementView(link, fakeCatalog).class).toBe("contains");
  });
});

describe("other views", () => {
  it("graphView reads counts_json and the perimeter", () => {
    const v = graphView(graphProps());
    expect(v.counts.by_gap_reason).toEqual({ unresolved_target: 1 });
    expect(v.perimeter).toEqual({ covers: "the demo repository", excludes: [], coverage: "complete" });
    expect(v.last_replace).toEqual({ submission_id: "s-20261013T100000Z-0001", at: NOW });
    expect(graphView(graphProps({ counts_json: undefined })).counts.nodes).toBe(3);
    expect(graphView(graphProps({ perimeter_by: "agent" })).perimeter?.declared_by).toBe("agent");
  });

  it("evidenceView parses the declared target", () => {
    const e = evidenceView({
      id: "e-1",
      family: "inference",
      declared_family: "code",
      polarity: "supports",
      resolution: "unresolved",
      target_kind: "element",
      target_ref: JSON.stringify({ element: { key: "method:x", graph: "technical/demo" } }),
      target_element_id: "n-1",
      shared: false,
      submission_id: "s-1",
      principal: "agent",
      team: "t",
      created_at: NOW,
    });
    expect(e).toMatchObject({
      family: "inference",
      declared_family: "code",
      target: { element: { key: "method:x", graph: "technical/demo" } },
      target_element_id: "n-1",
      citation: null,
      overrules: [],
      overruled_by: null,
      origin: { submission_id: "s-1", principal: "agent", team: "t", at: NOW },
    });
  });

  it("history entries come from events, the creation from the origin", () => {
    expect(createdEntry(nodeProps())).toEqual({
      at: NOW,
      kind: "created",
      submission_id: "s-20261013T100000Z-0001",
      principal: "codegraph-demo",
      reason: "created",
    });
    const h = historyEntry({
      id: "v-1",
      at: NOW,
      kind: "updated",
      submission_id: "s-2",
      principal: "p",
      reason: "updated",
      before_json: JSON.stringify({ name: "a" }),
      after_json: JSON.stringify({ name: "b" }),
      from_status: "asserted",
      to_status: "to_confirm",
    });
    expect(h).toEqual({
      at: NOW,
      kind: "updated",
      submission_id: "s-2",
      principal: "p",
      reason: "updated",
      from_status: "asserted",
      to_status: "to_confirm",
      before: { name: "a" },
      after: { name: "b" },
    });
  });
});
