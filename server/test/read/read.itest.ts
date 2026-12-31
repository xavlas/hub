// M5 integration tests against a real Neo4j: fixtures written with the M3 writers (no M4), then every read
// operation, its bounds, its query plans (EXPLAIN: an index seek, never AllNodesScan or NodeByLabelScan), the
// reader-driver rule, the read-layer drift test and the example queries of docs/READ-LAYER.md.
import { fileURLToPath } from "node:url";
import neo4j from "neo4j-driver";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { GraphCounts, Principal, RelationClass } from "../../src/contract/index.ts";
import { RESERVED_PROPERTIES } from "../../src/contract/index.ts";
import { anchorNodeId, linkId, nodeId } from "../../src/core/index.ts";
import { loadCatalog } from "../../src/ontology/index.ts";
import type { ReadApi } from "../../src/read/index.ts";
import { createReadApi } from "../../src/read/index.ts";
import type { EventRow, EvidenceRow, LinkRow, NodeRow, Store, SubmissionRecord } from "../../src/store/index.ts";
import * as store from "../../src/store/index.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";
import { cypherExamples, documentedTokens, readLayerDoc } from "./read-layer-doc.ts";

vi.mock("../../src/store/index.ts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../src/store/index.ts")>();
  return { ...original, runRead: vi.fn(original.runRead) };
});

const T = "technical/demo";
const F = "functional/demo";
const APP = "application:demo";
const REPO = "repository:demo";
const SID = "s-20261013T100000Z-0001";
const AT = "2026-10-13T10:00:00.000Z";
const RESERVED = new Set<string>(RESERVED_PROPERTIES);

const methodKey = (i: number) => `method:a.cpp#A::m${i}~0`;
const m = (i: number) => nodeId(T, methodKey(i));
const RETIRED_KEY = "method:a.cpp#A::gone~0";
const RETIRED = nodeId(T, RETIRED_KEY);
const GAP_KEY = "unresolved:strcmp";
const GAP = nodeId(T, GAP_KEY);
const FILE = nodeId(T, "file:a.cpp");
const RULE = nodeId(F, "rule:r1");

function counts(over: Partial<GraphCounts>): string {
  return JSON.stringify({ nodes: 0, links: 0, by_status: {}, by_type: {}, by_class: {}, by_gap_reason: {}, ...over });
}

/** Every element property of section 2.2, so the drift test sees them all at least once. */
function element(graphId: string, key: string, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: nodeId(graphId, key),
    graph_id: graphId,
    natural_key: key,
    ontology: "technical",
    ontology_version: "1.0.0",
    label: key,
    confidence: "asserted",
    status: "asserted",
    support_family: "tool",
    contradicted: false,
    contrary_evidence: false,
    fragile: false,
    partial_floor: false,
    was_confirmed: false,
    declared_gap: false,
    evidence_ids: ["e-run"],
    origin_submission: SID,
    origin_principal: "codegraph-demo",
    origin_team: "team-demo",
    origin_person: "alice",
    origin_tool: "codegraph",
    origin_tool_version: "1.6.2",
    origin_graph_version: 1,
    created_at: AT,
    updated_in_submission: SID,
    updated_by: "codegraph-demo",
    updated_at: AT,
    retired: false,
    _content_hash: "c",
    _form_hash: "f",
    ...over,
  };
}

function node(graphId: string, key: string, type: string, over: Record<string, unknown> = {}): NodeRow {
  return { id: nodeId(graphId, key), anchor: graphId === "anchors", props: element(graphId, key, { type, ...over }) };
}

function link(
  graphId: string,
  cls: RelationClass,
  linkType: string,
  source: string,
  target: string,
  key: string,
  over: Record<string, unknown> = {},
): { cls: RelationClass; row: LinkRow } {
  const id = linkId(graphId, cls, key);
  return {
    cls,
    row: {
      id,
      source_id: source,
      target_id: target,
      props: element(graphId, key, {
        id,
        link_type: linkType,
        link_state: "intact",
        source_state: "intact",
        target_state: "intact",
        source_state_cause: "created",
        target_state_cause: "created",
        ...over,
      }),
    },
  };
}

function submission(over: Partial<SubmissionRecord> = {}): SubmissionRecord {
  return {
    id: SID,
    graph_id: T,
    status: "applied",
    principal: "codegraph-demo",
    principal_kind: "tool",
    team: "team-demo",
    on_behalf_of_person: null,
    on_behalf_of_team: null,
    tool: "codegraph",
    tool_version: "1.6.2",
    tool_run_id: "run-1",
    title: "CodeGraph index of demo",
    ontology: "technical",
    ontology_version: "1.0.0",
    replace_mode: "graph",
    replace_scope: [],
    creates_graph: true,
    keep_contributions: false,
    expected_base_version: null,
    base_version: 0,
    imported_from: null,
    created_at: AT,
    closed_at: AT,
    instructed_at: AT,
    instructed_at_seq: 0,
    review_required: false,
    review_reasons: [],
    review_mode: "auto",
    decided_by: "kanopai",
    decided_at: AT,
    decision_comment: "auto",
    approved_diff_hash: "h",
    applied_at: AT,
    graph_version_after: 1,
    item_count: 20,
    error_count: 0,
    warning_count: 0,
    impacted_graphs: [],
    shared_evidence_ids: ["e-run"],
    diff_json: "{}",
    diff_hash: "h",
    reinstructed_count: 0,
    apply_step: "finish",
    apply_offset: 0,
    failure: null,
    ...over,
  };
}

async function writeFixtures(s: Store): Promise<void> {
  const graphs = [
    {
      id: T,
      name: T,
      ontology: "technical",
      ontology_version: "1.0.0",
      owner: "team-demo",
      contributors: ["codegraph-demo"],
      scope: [APP, REPO],
      perimeter_covers: "the demo repository",
      perimeter_excludes: ["vendor/"],
      perimeter_depth: "symbols",
      coverage: "complete",
      version: 1,
      version_at: AT,
      created_at: AT,
      created_in_submission: SID,
      state: "active",
      applying_submission: SID,
      last_replace_submission: SID,
      last_replace_at: AT,
      node_count: 14,
      link_count: 13,
      counts_json: counts({
        nodes: 14,
        links: 13,
        by_status: { asserted: 25, gap: 2 },
        by_class: { contains: 10, depends_on: 4 },
        by_gap_reason: { unresolved_target: 2 },
      }),
    },
    {
      id: F,
      name: F,
      ontology: "technical",
      ontology_version: "1.0.0",
      owner: "team-functional",
      contributors: ["agent"],
      scope: [APP],
      coverage: "partial",
      version: 1,
      version_at: AT,
      created_at: AT,
      created_in_submission: "s-20261013T110000Z-0002",
      state: "applying",
      node_count: 1,
      link_count: 2,
      counts_json: counts({ nodes: 1, links: 2, by_status: { gap: 1, hypothesis: 2 }, by_class: { depends_on: 2 } }),
    },
    {
      id: "anchors",
      name: "anchors",
      ontology: "anchors",
      ontology_version: "1.0.0",
      owner: "role:steward",
      contributors: [],
      scope: [],
      coverage: "complete",
      version: 1,
      version_at: AT,
      created_at: AT,
      created_in_submission: SID,
      state: "active",
      counts_json: counts({ nodes: 2, links: 1, by_class: { contains: 1 } }),
    },
    {
      id: "governance",
      name: "governance",
      ontology: "governance",
      ontology_version: "1.0.0",
      owner: "role:steward",
      contributors: [],
      scope: [],
      coverage: "complete",
      version: 1,
      version_at: AT,
      created_at: AT,
      created_in_submission: SID,
      state: "active",
      counts_json: counts({ nodes: 1 }),
    },
  ];
  const nodes: NodeRow[] = [
    node("anchors", APP, "application", {
      anchor_type: "application",
      label: "Demo application",
      label_key: "demo application",
      aliases: ["DMO"],
      name: "Demo application",
      ontology: "anchors",
    }),
    node("anchors", REPO, "repository", {
      anchor_type: "repository",
      label: "demo",
      label_key: "demo",
      name: "demo",
      ontology: "anchors",
    }),
    node(T, "file:a.cpp", "file", { path: "a.cpp", language: "cpp" }),
    ...Array.from({ length: 10 }, (_, i) =>
      node(T, methodKey(i), "method", {
        file_path: "a.cpp",
        start_line: 10 * i + 1,
        end_line: 10 * i + 9,
        ...(i === 1
          ? {
              previous_keys: ["method:a.cpp#A::old~0"],
              evidence_ids: ["e-run", "e-human", "e-old"],
              contradicted: true,
            }
          : {}),
      }),
    ),
    // Created by a pure delta after the replace SID (graph version 2), and revived after it.
    node(T, "file:b.cpp", "file", { path: "b.cpp", language: "cpp", origin_graph_version: 2 }),
    node(T, "file:c.cpp", "file", { path: "c.cpp", language: "cpp" }),
    node(T, RETIRED_KEY, "method", { retired: true, retired_in_submission: "s-20261014T100000Z-0003", retired_at: AT }),
    node(T, GAP_KEY, "unresolved_reference", {
      label: "strcmp",
      status: "gap",
      confidence: "hypothesis",
      support_family: "inference",
      declared_gap: true,
      gap_reason: "unresolved_target",
      gap_detail: "strcmp",
      reference_name: "strcmp",
      occurrences: 3,
      referencing_symbols: 2,
    }),
    node(F, "rule:r1", "rule", {
      anchor_ref: APP,
      status: "gap",
      confidence: "hypothesis",
      fragile: true,
      partial_floor: true,
      was_confirmed: true,
      origin_imported_from: "local-1",
      origin_imported_by: "importer",
    }),
    node("governance", "ontology_release:technical@1.0.0", "ontology_release", {
      ontology: "governance",
      ref: "technical@1.0.0",
      sha256: "abc",
    }),
  ];
  const links = [
    link(
      "anchors",
      "contains",
      "application_has_repository",
      anchorNodeId(APP),
      anchorNodeId(REPO),
      "application_has_repository(@application:demo->@repository:demo)",
      { ontology: "anchors" },
    ),
    ...Array.from({ length: 10 }, (_, i) =>
      link(T, "contains", "contains", FILE, m(i), `contains(file:a.cpp->${methodKey(i)})`),
    ),
    ...[0, 1, 2].map((i) =>
      link(T, "depends_on", "calls", m(i), m(i + 1), `calls(${methodKey(i)}->${methodKey(i + 1)})`),
    ),
    link(T, "depends_on", "unresolved_calls", m(0), GAP, `unresolved_calls(${methodKey(0)}->${GAP_KEY})`, {
      status: "gap",
      declared_gap: true,
      gap_reason: "unresolved_target",
    }),
    link(F, "depends_on", "calls", RULE, m(0), "rule_uses_m0", {
      cross_graph_target: T,
      partial_floor: true,
      status: "hypothesis",
    }),
    link(F, "depends_on", "calls", RULE, RETIRED, "rule_uses_gone", {
      cross_graph_target: T,
      status: "gap",
      link_state: "orphaned",
      target_state: "orphaned",
      target_state_cause: "removed",
      target_derived_to: m(9),
      source_derived_to: m(8),
      overruled: false,
    }),
  ];
  const evidence: EvidenceRow[] = [
    {
      id: "e-run",
      props: {
        id: "e-run",
        graph_id: T,
        family: "tool",
        declared_family: "tool",
        polarity: "supports",
        target_kind: "uri",
        target_ref: '{"uri":"codegraph://run/1"}',
        target_uri: "codegraph://run/1",
        section: "index",
        resolution: "not_applicable",
        overrules: [],
        shared: true,
        submission_id: SID,
        principal: "codegraph-demo",
        team: "team-demo",
        created_at: AT,
      },
    },
    {
      id: "e-human",
      props: {
        id: "e-human",
        graph_id: T,
        family: "human",
        declared_family: "human",
        polarity: "contradicts",
        target_kind: "element",
        target_ref: `{"element":{"id":"${m(1)}"}}`,
        target_element_id: m(1),
        citation: "workshop 1",
        note: "not called any more",
        resolution: "not_applicable",
        overrules: ["e-old"],
        shared: false,
        holder_id: m(1),
        holder_kind: "node",
        submission_id: SID,
        principal: "alice",
        team: "team-demo",
        created_at: AT,
      },
    },
    {
      id: "e-old",
      props: {
        id: "e-old",
        graph_id: T,
        family: "inference",
        declared_family: "code",
        polarity: "supports",
        target_kind: "uri",
        target_ref: '{"uri":"src/a.cpp"}',
        target_uri: "src/a.cpp",
        resolution: "unresolved",
        overrules: [],
        overruled_by: "e-human",
        shared: false,
        holder_id: m(1),
        holder_kind: "node",
        submission_id: SID,
        principal: "agent",
        team: "team-functional",
        created_at: AT,
      },
    },
  ];
  const events: EventRow[] = [
    {
      id: "v-1",
      props: {
        id: "v-1",
        element_id: m(1),
        element_kind: "node",
        graph_id: T,
        submission_id: "s-2",
        at: "2026-10-14T10:00:00.000Z",
        kind: "updated",
        reason: "updated",
        principal: "codegraph-demo",
        before_json: '{"start_line":1}',
        after_json: '{"start_line":2}',
      },
    },
    {
      id: "v-2",
      props: {
        id: "v-2",
        element_id: m(1),
        element_kind: "node",
        graph_id: T,
        submission_id: "s-3",
        at: "2026-10-15T10:00:00.000Z",
        kind: "status_changed",
        reason: "status_changed",
        principal: "alice",
        from_status: "asserted",
        to_status: "contradiction",
        from_confidence: "asserted",
        to_confidence: "hypothesis",
      },
    },
    {
      id: "v-3",
      props: {
        id: "v-3",
        element_id: linkId(F, "depends_on", "rule_uses_gone"),
        element_kind: "link",
        graph_id: F,
        submission_id: "s-3",
        at: "2026-10-15T10:00:00.000Z",
        kind: "link_state_changed",
        reason: "link_state_changed",
        principal: "codegraph-demo",
        from_link_state: "intact",
        to_link_state: "orphaned",
        derived_to: m(9),
      },
    },
    {
      id: "v-r1",
      props: {
        id: "v-r1",
        element_id: nodeId(T, "file:c.cpp"),
        element_kind: "node",
        graph_id: T,
        submission_id: "s-4",
        at: "2026-10-14T10:00:00.000Z",
        kind: "revived",
        reason: "upsert",
        principal: "codegraph-demo",
      },
    },
    {
      id: "v-n1",
      props: {
        id: "v-n1",
        element_id: SID,
        element_kind: "submission",
        graph_id: F,
        submission_id: SID,
        at: AT,
        kind: "notification",
        // As M4 writes it (apply.ts notificationRow): the message is the event's reason (DESIGN 2.2).
        reason: "technical/demo was replaced",
        principal: "kanopai",
        audience: "team-functional",
        topic: "impacted_by",
      },
    },
  ];
  await store.writeTx(s, async (tx) => {
    for (const g of graphs) await tx.run("CREATE (g:Graph) SET g = $props", { props: g });
  });
  await store.writeTx(s, (tx) => store.writeEvidence(tx, evidence));
  await store.writeTx(s, (tx) => store.writeNodes(tx, nodes));
  for (const { cls, row } of links) await store.writeTx(s, (tx) => store.writeLinks(tx, cls, [row]));
  await store.writeTx(s, (tx) => store.writeEvents(tx, events));
  await store.saveSubmission(s, submission());
  await store.saveSubmission(
    s,
    submission({
      id: "s-20261013T110000Z-0002",
      graph_id: F,
      status: "applying",
      principal: "agent",
      replace_mode: "none",
      tool: null,
      tool_version: null,
    }),
  );
}

let s: Store;
let api: ReadApi;
const caller: Principal = {
  id: "bob",
  kind: "person",
  team: "team-functional",
  roles: [],
  evidence_families: ["human"],
  write: { graphs: [], anchors: [] },
  acts_for: [],
};

beforeAll(async () => {
  s = await testStore();
  await resetDb(s);
  await writeFixtures(s);
  // Only the reads of this file are checked for driver and plan, not the harness's own queries.
  vi.mocked(store.runRead).mockClear();
  const catalog = loadCatalog(fileURLToPath(new URL("../../../catalog", import.meta.url)));
  api = createReadApi({ store: s, catalog });
});

afterAll(async () => {
  await s?.close();
});

describe("read operations on fixtures", () => {
  it("enforces the limits", async () => {
    await expect(api.findElements({ graph_id: T, limit: 201 })).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });
    await expect(
      api.traverse({ start: { id: m(0) }, classes: ["depends_on"], direction: "out", depth: 5 }),
    ).rejects.toMatchObject({ code: "LIMIT_EXCEEDED" });
    await expect(api.listGaps({})).rejects.toMatchObject({ code: "PARTITION_REQUIRED" });
  });

  it("traverse respects depth, the node budget and the graph partition", async () => {
    const d1 = await api.traverse({ start: { id: m(0) }, classes: ["depends_on"], direction: "out", depth: 1 });
    expect(d1.nodes.map((n) => n.id).sort()).toEqual([m(1), GAP].sort());
    const d3 = await api.traverse({ start: { id: m(0) }, classes: ["depends_on"], direction: "out", depth: 3 });
    expect(d3.nodes.map((n) => n.id)).toContain(m(3));
    expect(d3.links.every((l) => l.class === "depends_on")).toBe(true);
    const budget = await api.traverse({
      start: { id: m(0) },
      classes: ["depends_on"],
      direction: "out",
      depth: 4,
      limit: 2,
    });
    expect(budget.truncated).toBe(true);
    // The budget counts nodes only (H4): links to reached nodes cost nothing.
    expect(budget.nodes.length).toBeLessThanOrEqual(2);
    // Incoming depends_on of m0 include the functional rule's link: another graph, counted in the frontier.
    const inbound = await api.traverse({ start: { id: m(0) }, classes: ["depends_on"], direction: "in", depth: 1 });
    expect(inbound.frontier).toEqual([{ graph_id: F, links: 1 }]);
    expect(inbound.nodes).toEqual([]);
  });

  it("never expands a retired node and shows it as the far end of an orphaned link", async () => {
    const t = await api.traverse({
      start: { id: RULE },
      classes: ["depends_on"],
      direction: "out",
      depth: 3,
      graphs: [F, T],
    });
    const retired = t.nodes.find((n) => n.id === RETIRED);
    expect(retired?.retired).toBe(true);
    const orphaned = t.links.find((l) => l.target?.id === RETIRED);
    expect(orphaned?.link_state).toBe("orphaned");
    expect(orphaned?.status).toBe("gap");
    expect(orphaned?.target?.retired).toBe(true);
    expect(orphaned?.derived_to).toEqual({ source: m(8), target: m(9) });
  });

  it("hides retired elements unless asked", async () => {
    const active = await api.findElements({ graph_id: T, type: "method", limit: 200 });
    expect(active.items.map((v) => v.id)).not.toContain(RETIRED);
    const all = await api.findElements({ graph_id: T, type: "method", include_retired: true, limit: 200 });
    expect(all.items.map((v) => v.id)).toContain(RETIRED);
  });

  it("pages stably and completely", async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await api.findElements({ graph_id: T, type: "method", limit: 3, cursor });
      seen.push(...page.items.map((v) => v.id));
      cursor = page.next_cursor ?? undefined;
    } while (cursor);
    expect(seen).toEqual(Array.from({ length: 10 }, (_, i) => m(i)).sort());
    const withRetired: string[] = [];
    cursor = undefined;
    do {
      const page = await api.findElements({ graph_id: T, type: "method", include_retired: true, limit: 3, cursor });
      withRetired.push(...page.items.map((v) => v.id));
      cursor = page.next_cursor ?? undefined;
    } while (cursor);
    expect(withRetired).toEqual([...seen, RETIRED]);
    const links: string[] = [];
    cursor = undefined;
    do {
      const page = await api.findElements({ graph_id: T, kind: "link", class: "contains", limit: 4, cursor });
      links.push(...page.items.map((v) => v.id));
      cursor = page.next_cursor ?? undefined;
    } while (cursor);
    expect(new Set(links).size).toBe(10);
  });

  it("finds by natural key prefix, file path and attributes in one call each", async () => {
    const one = await api.findElements({ graph_id: T, type: "method", natural_key_prefix: "method:a.cpp#A::m1" });
    expect(one.items.map((v) => v.id)).toEqual([m(1)]);
    const keys: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await api.findElements({ graph_id: T, natural_key_prefix: "method:a.cpp#", limit: 3, cursor });
      keys.push(...page.items.map((v) => v.natural_key));
      cursor = page.next_cursor ?? undefined;
    } while (cursor);
    expect(keys).toEqual(Array.from({ length: 10 }, (_, i) => methodKey(i)).sort());
    const withRetired = await api.findElements({
      graph_id: T,
      natural_key_prefix: "method:a.cpp#",
      include_retired: true,
    });
    expect(withRetired.items.map((v) => v.id)).toContain(RETIRED);
    const byPath = await api.findElements({
      graph_id: T,
      type: "method",
      file_path_prefix: "a.c",
      attributes: { start_line: 21 },
    });
    expect(byPath.items.map((v) => v.id)).toEqual([m(2)]);
    const files = await api.findElements({ graph_id: T, type: "file", file_path_prefix: "b" });
    expect(files.items.map((v) => v.natural_key)).toEqual(["file:b.cpp"]);
    const anyType = await api.findElements({ graph_id: T, file_path_prefix: "c.", limit: 200 });
    expect(anyType.items.map((v) => v.natural_key)).toEqual(["file:c.cpp"]);
    const links = await api.findElements({ graph_id: T, kind: "link", type: "calls", attributes: { occurrences: 99 } });
    expect(links.items).toEqual([]);
  });

  it("traverse excludes link types and reports what each hop added", async () => {
    const t = await api.traverse({
      start: { id: m(0) },
      classes: ["depends_on"],
      direction: "out",
      depth: 4,
      exclude_link_types: ["unresolved_calls"],
      limit: 2000,
    });
    expect(t.nodes.map((n) => n.id)).toEqual([m(1), m(2), m(3)]);
    expect(t.hops.map((h) => h.nodes)).toEqual([1, 1, 1, 0]);
    const only = await api.traverse({
      start: { id: m(0) },
      classes: ["depends_on"],
      direction: "out",
      depth: 1,
      include_link_types: ["unresolved_calls"],
    });
    expect(only.nodes.map((n) => n.id)).toEqual([GAP]);
  });

  it("search_existing searches a list of types", async () => {
    const r = await api.searchExisting({ anchor_id: APP, types: ["rule", "unresolved_reference"], limit: 200 });
    expect(r.items.map((x) => x.id).sort()).toEqual([GAP, RULE].sort());
    const text = await api.searchExisting({ anchor_id: APP, types: ["rule", "file"], text: "rule" });
    expect(text.items.map((x) => x.id)).toEqual([RULE]);
  });

  it("list_gaps lists nodes then links with the stored counts", async () => {
    const r = await api.listGaps({ graph_id: T });
    expect(r.items.items.map((v) => v.kind)).toEqual(["node", "link"]);
    expect(r.counts.by_gap_reason).toEqual({ unresolved_target: 2 });
    const byAnchor = await api.listGaps({ anchor_id: APP, limit: 200 });
    expect(byAnchor.items.items.map((v) => v.id)).toContain(RULE);
    expect(byAnchor.applying_graphs).toEqual([F]);
  });

  it("get_evidence returns the locator and the last reaffirmation", async () => {
    const r = await api.getEvidence({ ref: { key: methodKey(1), graph: T } });
    expect(r.locator).toEqual({ file_path: "a.cpp", start_line: 11, end_line: 19 });
    expect(r.supports.map((e) => e.id)).toEqual(["e-run"]);
    expect(r.contradicts.map((e) => e.id)).toEqual(["e-human"]);
    expect(r.overruled.map((e) => e.id)).toEqual(["e-old"]);
    expect(r.last_reaffirmed).toMatchObject({ submission_id: SID, tool: "codegraph", evidence_ids: ["e-run"] });
    // SID never saw a node created by a later delta, nor one revived since: no reaffirmation to name.
    expect((await api.getEvidence({ ref: { key: "file:b.cpp", graph: T } })).last_reaffirmed).toBeNull();
    expect((await api.getEvidence({ ref: { key: "file:c.cpp", graph: T } })).last_reaffirmed).toBeNull();
  });

  it("get_history starts with created", async () => {
    const h = await api.getHistory({ ref: { id: m(1) } });
    expect(h.items.map((e) => e.kind)).toEqual(["created", "updated", "status_changed"]);
  });

  it("answers the other reads", async () => {
    const graphs = await api.listGraphs({ anchor_id: APP });
    expect(graphs.items.map((g) => g.id)).toEqual([F, T]);
    expect(graphs.applying_graphs).toEqual([F]);
    const g = await api.getGraph({ graph_id: T });
    expect(g.recent_submissions.map((x) => x.id)).toEqual([SID]);
    const anchors = await api.findAnchors({ text: "dmo" });
    expect(anchors.items.map((a) => a.natural_key)).toEqual([APP]);
    const byText = await api.findAnchors({ text: "demo", anchor_type: "application" });
    expect(byText.items.map((a) => a.natural_key)).toEqual([APP]);
    const n = await api.anchorNeighbourhood({ anchor_id: APP });
    expect(n.links.items.map((l) => l.other_end.natural_key)).toEqual([REPO]);
    expect(n.anchored).toEqual([{ graph_id: F, type: "rule", count: 1 }]);
    const e = await api.getElement({ ref: { id: m(0) }, include_links_summary: true });
    expect(e.links_summary?.find((x) => x.graph_id === F)).toMatchObject({
      class: "depends_on",
      direction: "in",
      count: 1,
    });
    const c = await api.completeness({ graph_id: T });
    expect(c.results.map((x) => x.constraint)).toContain("symbols_are_contained");
    const existing = await api.searchExisting({ anchor_id: APP, type: "method", limit: 5 });
    expect(existing.items).toHaveLength(5);
    const found = await api.searchExisting({ anchor_id: APP, text: "strcmp" });
    expect(found.items.map((x) => x.id)).toEqual([GAP]);
    // The text matches label and natural key only, not the partition fields the index also holds.
    expect((await api.searchExisting({ anchor_id: APP, text: "technical" })).items).toEqual([]);
    // Graph governance is not scoped on the anchor: its release node matches the text but is outside the search.
    expect((await api.searchExisting({ anchor_id: APP, text: "ontology_release" })).items).toEqual([]);
    expect((await api.searchExisting({ anchor_id: APP, text: "rule" })).items.map((x) => x.id)).toEqual([RULE]);
    const inbox = await api.listNotifications({}, caller);
    expect(inbox.items.map((x) => x.message)).toEqual(["technical/demo was replaced"]);
  });
});

describe("query plans and drivers", () => {
  it("runs every query on the reader driver and every plan starts from an index", async () => {
    const recorded = vi.mocked(store.runRead).mock.calls;
    expect(recorded.length).toBeGreaterThan(30);
    expect(recorded.filter((c) => c[1] !== "layer").map((c) => c[2])).toEqual([]);
    const session = s.reader.session({ database: s.database, defaultAccessMode: neo4j.session.READ });
    const bad: string[] = [];
    try {
      const seen = new Set<string>();
      for (const [, , query, params] of recorded) {
        if (seen.has(query)) continue;
        seen.add(query);
        const result = await session.run(`EXPLAIN ${query}`, params ?? {});
        const operators = planOperators(result.summary.plan);
        const scans = operators.filter((o) =>
          /AllNodesScan|NodeByLabelScan|RelationshipTypeScan|AllRelationshipsScan/.test(o),
        );
        const seek = operators.some((o) => /Seek|ProcedureCall/.test(o));
        // A keyset page names an index ending with id and reads its rows in that order: a Top or a Sort would read
        // the whole partition at every page.
        // A natural-key page (find_elements natural_key_prefix) is a range seek on node_key, in its order.
        const keyset = /USING INDEX SEEK \w+:\w+\([\w, ]+, (id|natural_key)\)/.test(query);
        const sorted = keyset && operators.some((o) => /Top|Sort/.test(o));
        if (scans.length > 0 || !seek || sorted) bad.push(`${operators.join(" < ")}\n${query}`);
      }
    } finally {
      await session.close();
    }
    expect(bad).toEqual([]);
    // The filters of the hardening sprint are among the plans checked above.
    const queries = recorded.map((c) => String(c[2]));
    for (const shape of [
      "USING INDEX SEEK n:Node(graph_id, natural_key)",
      "n.file_path STARTS WITH $filePath",
      "coalesce(n.file_path, n.path) STARTS WITH $filePath",
      "n[$attr0] = $value0",
      "r[$attr0] = $value0",
      "NOT r.link_type IN $exclude",
      "n.type IN $types",
    ]) {
      expect(
        queries.some((q) => q.includes(shape)),
        shape,
      ).toBe(true);
    }
  });
});

/** A query on the reader account outside the read API, so it is not recorded with the API's queries. */
async function readerRun(query: string, params: Record<string, unknown> = {}): Promise<Record<string, unknown>[]> {
  const session = s.reader.session({ database: s.database, defaultAccessMode: neo4j.session.READ });
  try {
    const result = await session.run(query, params);
    return result.records.map((r) => store.toPlain(r.toObject()) as Record<string, unknown>);
  } finally {
    await session.close();
  }
}

function planOperators(plan: unknown): string[] {
  if (!plan || typeof plan !== "object") return [];
  const p = plan as { operatorType?: string; children?: unknown[] };
  return [p.operatorType ?? "", ...(p.children ?? []).flatMap(planOperators)];
}

describe("read layer documentation", () => {
  it("documents every property key present after writing every row type", async () => {
    const tokens = documentedTokens(readLayerDoc());
    const rows = await readerRun(
      [
        "MATCH (n) UNWIND keys(n) AS k RETURN DISTINCT 'node' AS kind, labels(n) AS labels, k",
        "UNION MATCH ()-[r]->() UNWIND keys(r) AS k RETURN DISTINCT 'link' AS kind, [] AS labels, k",
      ].join(" "),
    );
    const missing = new Set<string>();
    for (const row of rows) {
      const key = String(row.k);
      const labels = row.labels as string[];
      const isElement = row.kind === "link" || labels.includes("Node");
      // Ontology attributes of elements are documented by their ontology, not by the read layer.
      if (isElement && !RESERVED.has(key) && !key.startsWith("_")) continue;
      if (!tokens.has(key)) missing.add(`${labels.join(":") || "relationship"}.${key}`);
    }
    expect([...missing]).toEqual([]);
  });

  it("runs the example queries on the reader account", async () => {
    const examples = cypherExamples(readLayerDoc(), "## Example queries");
    expect(examples).toHaveLength(5);
    for (const q of examples) {
      const rows = await readerRun(q, { id: m(1) });
      expect(Array.isArray(rows)).toBe(true);
    }
    const history = await readerRun(examples[3] as string, { id: m(1) });
    expect(history[0]?.history).toHaveLength(2);
  });
});
