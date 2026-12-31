// Fakes of the modules M6 sits on (M1 registry, M2 catalog, M3 store, M4 submissions, M5 reads) and fixtures
// typed by the shared contract, so that a fixture that compiles is a value the other modules may return.
import type {
  ElementView,
  EndpointView,
  GraphDiff,
  GraphView,
  Principal,
  SubmissionSummary,
  ToolInputs,
  ToolOutputs,
} from "../../src/contract/index.ts";
import { DEFAULT_FAMILIES_BY_KIND } from "../../src/contract/index.ts";
import type { PrincipalRegistry } from "../../src/core/index.ts";
import { KanopaiError } from "../../src/core/index.ts";
import type { AppContext, ServerConfig } from "../../src/mcp/index.ts";
import type { Catalog } from "../../src/ontology/index.ts";
import type { ReadApi } from "../../src/read/index.ts";
import type { Store } from "../../src/store/index.ts";
import type { SubmissionService } from "../../src/submission/index.ts";

export const PERSON: Principal = {
  id: "operator",
  kind: "person",
  team: "team-pilot",
  display_name: "Operator",
  roles: [],
  evidence_families: [...DEFAULT_FAMILIES_BY_KIND.person],
  write: { graphs: ["*"], anchors: ["application:pilot"] },
  acts_for: [],
};
export const IMPORTER: Principal = { ...PERSON, id: "steward", team: "platform", roles: ["steward", "importer"] };
export const KEYS: Record<string, Principal> = { "dev-operator-key": PERSON, "dev-steward-key": IMPORTER };

export function fakeRegistry(keys: Record<string, Principal> = KEYS): PrincipalRegistry {
  return {
    authenticate: (bearer) => (bearer === undefined ? null : (keys[bearer] ?? null)),
    get: (id) => Object.values(keys).find((p) => p.id === id),
    all: () => Object.values(keys),
  };
}

export const ENDPOINT: EndpointView = {
  id: "n-000000000000000000000002",
  graph_id: "technical/pilot",
  type: "method",
  natural_key: "method:b.cpp#Y::g",
  label: "Y::g",
  retired: false,
};

export const NODE: ElementView = {
  id: "n-000000000000000000000001",
  kind: "node",
  graph_id: "technical/pilot",
  ontology: "technical@1.0.0",
  type: "method",
  natural_key: "method:a.cpp#X::f",
  label: "X::f",
  status: "asserted",
  confidence: "asserted",
  explanation: { level_basis: "tool", caps: [], status_rule: "asserted", next_step: null },
  anchor_ref: "application:pilot",
  attributes: { file_path: "a.cpp", start_line: 10, end_line: 20, is_static: false, decorators: ["x"] },
  evidence_count: 1,
  origin: {
    submission_id: "s-20261013T153012Z-3f9a",
    principal: "codegraph-pilot",
    team: "team-pilot",
    person: "operator",
    tool: "codegraph",
    tool_version: "1.6.2",
    graph_version: 1,
    at: "2026-10-13T15:30:12.000Z",
    imported_from: null,
  },
  updated_at: "2026-10-13T15:30:12.000Z",
  retired: false,
};

export const LINK: ElementView = {
  ...NODE,
  id: "l-depends_on-000000000000000000000003",
  kind: "link",
  type: "calls",
  class: "depends_on",
  natural_key: "calls(method:a.cpp#X::f->method:b.cpp#Y::g)",
  label: "calls",
  link_state: "intact",
  source_state: "intact",
  target_state: "intact",
  source: { ...ENDPOINT, id: NODE.id, natural_key: NODE.natural_key, label: NODE.label },
  target: ENDPOINT,
  attributes: {},
};

export const GRAPH: GraphView = {
  id: "technical/pilot",
  ontology: "technical@1.0.0",
  ontology_version: "1.0.0",
  owner: "team-pilot",
  contributors: ["codegraph-pilot"],
  scope: ["application:pilot"],
  perimeter: { covers: "pilot", coverage: "complete" },
  version: 1,
  version_at: "2026-10-13T15:31:00.000Z",
  state: "active",
  counts: {
    nodes: 1,
    links: 1,
    by_status: { asserted: 2 },
    by_type: { method: 1, calls: 1 },
    by_class: { depends_on: 1 },
    by_gap_reason: {},
  },
  last_replace: { submission_id: "s-20261013T153012Z-3f9a", at: "2026-10-13T15:31:00.000Z" },
};

export const SUMMARY: SubmissionSummary = {
  id: "s-20261013T153012Z-3f9a",
  graph_id: "technical/pilot",
  status: "applied",
  title: "CodeGraph run",
  principal: "codegraph-pilot",
  team: "team-pilot",
  on_behalf_of: { person: "operator" },
  tool: { name: "codegraph", version: "1.6.2" },
  created_at: "2026-10-13T15:30:12.000Z",
  closed_at: "2026-10-13T15:30:20.000Z",
  instructed_at: "2026-10-13T15:30:40.000Z",
  applied_at: "2026-10-13T15:31:00.000Z",
  item_count: 2,
  error_count: 0,
  warning_count: 0,
  review: { required: false, reasons: [], mode: "auto", decided_by: null, decided_at: null, comment: null },
  diff_hash: "ab".repeat(32),
  graph_version_after: 1,
  reinstructed_count: 0,
  queue_position: null,
  failure: null,
};

const ZERO = { created: 0, updated: 0, unchanged: 0, reaffirmed: 0, revived: 0, retired: 0 };
export const DIFF: GraphDiff = {
  submission_id: SUMMARY.id,
  graph_id: SUMMARY.graph_id,
  graph_created: true,
  ontology: "technical@1.0.0",
  ontology_version_change: false,
  replace_scope: "graph",
  graph_version_before: 0,
  graph_version_after: 1,
  instructed_at_seq: 0,
  totals: {
    items: 2,
    nodes: { ...ZERO, created: 1 },
    links: { ...ZERO, created: 1 },
    evidence: { created: 1, reresolved: 0 },
  },
  by_type: { method: { created: 1 }, calls: { created: 1 } },
  by_class: { depends_on: { created: 1 } },
  by_anchor: { "@scope": { created: 2 } },
  status_transitions: { this_graph: { "new->asserted": 2 }, elsewhere: {} },
  introduced: { hypothesis: 0 },
  resolved: {},
  gaps_by_reason: {},
  link_states_elsewhere: { examined: 0, intact: 0, derived: 0, orphaned: 0 },
  breaks_elsewhere: { total: 0, by_graph: {}, sample: [] },
  to_review_elsewhere: { total: 0, by_graph: {} },
  removes_other_contributors: 0,
  kept_contributions: 0,
  unknown_anchors: [],
  probable_duplicates: { count: 0, sample: [] },
  atypical_endpoints: { count: 0, by_link_type: {} },
  completeness: [
    {
      constraint: "symbols_are_contained",
      kind: "node_has_link_of_class",
      description: "every symbol is contained",
      violations: 0,
      violations_before: null,
      sample: [],
    },
  ],
  validation: { errors: 0, warnings: 0, sample: [] },
  review: { required: false, reasons: [] },
};

const META = { applying_graphs: [] as string[] };

/** One valid result per read tool. */
export const READ_RESULTS = {
  catalog: {
    ontologies: [
      {
        name: "technical",
        version: "1.0.0",
        ref: "technical@1.0.0",
        status: "published",
        description: "Technical graph",
        audience: ["technical"],
        node_types: [
          {
            name: "method",
            description: "A method",
            natural_key: { template: "method:{file}#{q}", example: "method:a.cpp#X::f" },
          },
        ],
        link_types: [{ name: "calls", class: "depends_on", description: "A calls B" }],
      },
    ],
    relation_classes: ["depends_on"],
    evidence_families: ["tool"],
    anchor_types: ["application"],
    statuses: ["gap"],
    confidence_levels: ["asserted"],
    audiences: ["business", "technical", "governance"],
  },
  ontology: {
    ref: "technical@1.0.0",
    sha256: "cd".repeat(32),
    status: "published",
    audience: ["technical"],
    document: { graph: { replace: "graph" } },
  },
  listGraphs: { items: [GRAPH], next_cursor: null, ...META },
  getGraph: { ...GRAPH, recent_submissions: [SUMMARY], ...META },
  findAnchors: { items: [NODE], next_cursor: "abc", ...META },
  anchorNeighbourhood: {
    anchor: NODE,
    graphs_in_scope: [GRAPH],
    anchored: [{ graph_id: GRAPH.id, type: "method", count: 1 }],
    links: { items: [{ link: LINK, other_end: ENDPOINT, direction: "out" }], next_cursor: null },
    ...META,
  },
  traverse: {
    start: NODE,
    nodes: [NODE],
    links: [LINK],
    frontier: [{ graph_id: "functional/x", links: 2 }],
    hops: [{ hop: 1, nodes: 1, links: 1, frontier_links: 2 }],
    truncated: false,
    ...META,
  },
  findElements: { items: [NODE, LINK], next_cursor: null, ...META },
  getElement: {
    ...NODE,
    links_summary: [{ class: "depends_on", direction: "out", graph_id: GRAPH.id, count: 1 }],
    ...META,
  },
  getEvidence: {
    element_id: NODE.id,
    locator: { file_path: "a.cpp", start_line: 10 },
    supports: [
      {
        id: "e-000000000000000000000001",
        family: "tool",
        declared_family: "tool",
        polarity: "supports",
        resolution: "not_applicable",
        target: { uri: "codegraph://run/1" },
        target_element_id: null,
        citation: null,
        note: null,
        overrules: [],
        overruled_by: null,
        shared: true,
        origin: {
          submission_id: SUMMARY.id,
          principal: "codegraph-pilot",
          team: "team-pilot",
          at: SUMMARY.created_at,
        },
      },
    ],
    contradicts: [],
    overruled: [],
    last_reaffirmed: null,
    next_cursor: null,
    ...META,
  },
  getHistory: {
    items: [
      {
        at: SUMMARY.created_at,
        kind: "created",
        submission_id: SUMMARY.id,
        principal: "codegraph-pilot",
        reason: "created",
      },
    ],
    next_cursor: null,
    ...META,
  },
  listGaps: {
    items: { items: [NODE], next_cursor: null },
    counts: { by_status: { gap: 1 }, by_gap_reason: { unresolved_target: 1 } },
    ...META,
  },
  listPendingDecisions: {
    items: [
      {
        id: "lot:technical/pilot:material_to_provide:unresolved_target",
        nature: "material_to_provide",
        audience: ["technical"],
        triage: "human",
        resolve: null,
        score: {
          total: 1,
          direct_dependants: 0,
          chain_dependants: 0,
          path_bonus: 0,
          truncated: false,
          explanation: "the number of elements of the lot",
        },
        element: null,
        concerns: null,
        lot: {
          graph_id: GRAPH.id,
          kind: "both",
          type: null,
          status: "gap",
          gap_reason: "unresolved_target",
          state: null,
          count: 1,
          samples: [
            {
              id: NODE.id,
              kind: "node",
              graph_id: GRAPH.id,
              type: "method",
              natural_key: NODE.natural_key,
              label: NODE.label,
              status: "gap",
            },
          ],
          unfold: {
            operation: "list_gaps",
            arguments: { graph_id: GRAPH.id, statuses: ["gap"], gap_reasons: ["unresolved_target"] },
            cursor: null,
          },
        },
        submission: null,
        proposal: null,
        reason: "1 gaps unresolved_target in technical/pilot",
        suggested_action: "Provide the missing target and replay the producer; list_gaps unfolds the lot.",
      },
    ],
    next_cursor: null,
    counts: { total: 1, by_nature: { material_to_provide: 1 }, by_audience: { technical: 1 }, by_triage: { human: 1 } },
    ...META,
  },
  runView: {
    view: {
      id: "n-0000000000000000000000aa",
      natural_key: "view:process_bpmn",
      name: "Process diagram",
      presentation: "bpmn",
      scope: "graph",
      parameters: [{ name: "graph", type: "graph", optional: false }],
    },
    columns: ["process_id", "label", "node"],
    rows: [
      [
        "settlement",
        "Settlement",
        {
          id: NODE.id,
          kind: "node",
          graph_id: GRAPH.id,
          type: "process",
          natural_key: "process:settlement",
          label: "Settlement",
          status: "asserted",
          source_id: null,
          target_id: null,
        },
      ],
    ],
    process_ids: ["settlement"],
    truncated: false,
    next_cursor: null,
    elapsed_ms: 12,
    ...META,
  },
  completeness: { graph_id: GRAPH.id, results: DIFF.completeness, ...META },
  searchExisting: {
    items: [
      {
        id: NODE.id,
        graph_id: GRAPH.id,
        type: "method",
        natural_key: NODE.natural_key,
        label: NODE.label,
        status: "asserted",
      },
    ],
    next_cursor: null,
    ...META,
  },
  listNotifications: {
    items: [
      {
        id: "v-1",
        at: SUMMARY.applied_at as string,
        topic: "applied",
        audience: "operator",
        graph_id: GRAPH.id,
        submission_id: SUMMARY.id,
        message: "applied",
      },
    ],
    next_cursor: null,
  },
} satisfies {
  catalog: ToolOutputs["get_catalog"];
  ontology: ToolOutputs["get_ontology"];
  listGraphs: ToolOutputs["list_graphs"];
  getGraph: ToolOutputs["get_graph"];
  findAnchors: ToolOutputs["find_anchors"];
  anchorNeighbourhood: ToolOutputs["anchor_neighbourhood"];
  traverse: ToolOutputs["traverse"];
  findElements: ToolOutputs["find_elements"];
  getElement: ToolOutputs["get_element"];
  getEvidence: ToolOutputs["get_evidence"];
  getHistory: ToolOutputs["get_history"];
  listGaps: ToolOutputs["list_gaps"];
  listPendingDecisions: ToolOutputs["list_pending_decisions"];
  runView: ToolOutputs["run_view"];
  completeness: ToolOutputs["get_completeness"];
  searchExisting: ToolOutputs["search_existing"];
  listNotifications: ToolOutputs["list_notifications"];
};

export interface Call {
  method: string;
  args: unknown[];
}

/** A ReadApi returning the fixtures; `override` replaces one method (to throw, or to return a bad value). */
export function fakeRead(
  calls: Call[],
  override: Partial<Record<keyof ReadApi, (...a: unknown[]) => unknown>> = {},
): ReadApi {
  const r = READ_RESULTS;
  const base: Record<keyof ReadApi, (...a: unknown[]) => unknown> = {
    catalog: () => r.catalog,
    ontology: () => r.ontology,
    listGraphs: async () => r.listGraphs,
    getGraph: async () => r.getGraph,
    findAnchors: async () => r.findAnchors,
    anchorNeighbourhood: async () => r.anchorNeighbourhood,
    traverse: async () => r.traverse,
    findElements: async () => r.findElements,
    getElement: async () => r.getElement,
    getEvidence: async () => r.getEvidence,
    getHistory: async () => r.getHistory,
    listGaps: async () => r.listGaps,
    // As the real read does: the queue is refused without a partition.
    listPendingDecisions: async (i) => {
      const input = (i ?? {}) as { graph_id?: string; anchor_id?: string };
      if (!input.graph_id && !input.anchor_id) {
        throw new KanopaiError("PARTITION_REQUIRED", "list_pending_decisions needs graph_id or anchor_id");
      }
      return r.listPendingDecisions;
    },
    runView: async () => r.runView,
    completeness: async () => r.completeness,
    searchExisting: async () => r.searchExisting,
    listNotifications: async () => r.listNotifications,
  };
  const out = {} as Record<keyof ReadApi, (...a: unknown[]) => unknown>;
  for (const k of Object.keys(base) as (keyof ReadApi)[]) {
    out[k] = (...a: unknown[]) => {
      calls.push({ method: k, args: a });
      return (override[k] ?? base[k])(...a);
    };
  }
  return out as unknown as ReadApi;
}

export function fakeSubmissions(
  calls: Call[],
  override: Partial<Record<keyof SubmissionService, (...a: unknown[]) => unknown>> = {},
): SubmissionService {
  const withDiff = { ...SUMMARY, diff: DIFF };
  const base: Record<keyof SubmissionService, (...a: unknown[]) => unknown> = {
    open: async () => ({
      submission_id: SUMMARY.id,
      limits: { append_items: 5000, append_bytes: 8 * 1024 * 1024, submission_items: 2_000_000 },
    }),
    append: async (_p, _id, seq, items) => ({
      seq,
      accepted: (items as unknown[]).length,
      total_items: (items as unknown[]).length,
      errors: [],
      error_count: 0,
      warnings: [],
      warning_count: 0,
    }),
    close: async () => ({ ...SUMMARY, status: "instructing", queue_position: 1 }),
    submit: async () => withDiff,
    validateDelta: async () => ({
      valid: false,
      errors: [
        {
          seq: null,
          index: 0,
          key: "x",
          code: "unknown_type",
          path: "items[0].type",
          message: "unknown type",
          hint: "get_ontology",
        },
      ],
      warnings: [],
      unknown_anchors: [],
      endpoint_resolution: [{ index: 0, source_id: null, target_id: null, exists: false }],
      evidence_resolution: [{ index: 0, declared: "code", effective: "inference", resolution: "unresolved" }],
    }),
    get: async () => withDiff,
    list: async () => ({ items: [SUMMARY], next_cursor: null }),
    diffSection: async () => ({ items: [DIFF.validation.sample, { link_id: "l" }].flat(), next_cursor: null }),
    review: async () => SUMMARY,
    withdraw: async () => ({ ...SUMMARY, status: "withdrawn" }),
    propose: async () => ({
      proposal_id: "n-1",
      proposal_key: "proposal:20261013T153012Z-3f9a",
      submission_id: "s-2",
      draft_issues: [],
    }),
    recordInstruction: async () => ({ instruction_id: "n-2", submission_id: "s-3" }),
    decideProposal: async () => ({
      decision_id: "n-3",
      submission_id: "s-4",
      next_step: "publish catalog/x/1.0.0.yaml",
    }),
    syncCatalog: async () => ({ submitted: 0 }),
    seed: async () => ({ submission_id: null, anchors: 0 }),
    resume: async () => undefined,
    idle: async () => undefined,
    waitDone: async () => undefined,
    queueLength: () => 2,
  };
  const out = {} as Record<keyof SubmissionService, (...a: unknown[]) => unknown>;
  for (const k of Object.keys(base) as (keyof SubmissionService)[]) {
    out[k] = (...a: unknown[]) => {
      calls.push({ method: k, args: a });
      return (override[k] ?? base[k])(...a);
    };
  }
  return out as unknown as SubmissionService;
}

export function fakeStore(neo4jUp = true): Store {
  const writer = {
    getServerInfo: async () => {
      if (!neo4jUp) throw new Error("connection refused");
      return { address: "localhost:7687" };
    },
  };
  return { writer, reader: writer, database: "neo4j", close: async () => undefined } as unknown as Store;
}

export function fakeCatalog(): Catalog {
  const ontologies = [
    { ref: "anchors@1.0.0", name: "anchors", version: "1.0.0", node_types: {} },
    {
      ref: "technical@1.0.0",
      name: "technical",
      version: "1.0.0",
      node_types: { method: { label_attribute: "qualified_name" } },
    },
  ];
  return {
    list: () => ontologies,
    get: (name: string) => {
      const o = ontologies.find((x) => x.name === name);
      if (o === undefined) throw new Error(`unknown ontology ${name}`);
      return o;
    },
  } as unknown as Catalog;
}

export const CONFIG: ServerConfig = {
  port: 0,
  instance: "test",
  readLayerUrl: "bolt://localhost:7687",
  readerUser: "kanopai_reader",
  version: "0.1.0-test",
  catalogDir: "catalog",
  dataDir: "/tmp/unused",
  principalsFile: "unused.yaml",
  audiencesFile: "unused-audiences.yaml",
  seedFile: null,
  seedPrincipal: null,
  seedReviewer: null,
  store: {
    uri: "bolt://localhost:7687",
    user: "neo4j",
    password: "x",
    readerUser: "kanopai_reader",
    readerPassword: "y",
  },
};

export function fakeContext(
  opts: {
    calls?: Call[];
    read?: Partial<Record<keyof ReadApi, (...a: unknown[]) => unknown>>;
    submissions?: Partial<Record<keyof SubmissionService, (...a: unknown[]) => unknown>>;
    neo4jUp?: boolean;
  } = {},
): AppContext {
  const calls = opts.calls ?? [];
  return {
    store: fakeStore(opts.neo4jUp ?? true),
    catalog: fakeCatalog(),
    principals: fakeRegistry(),
    read: fakeRead(calls, opts.read),
    submissions: fakeSubmissions(calls, opts.submissions),
    config: CONFIG,
  };
}

/** A documented, valid argument object for every tool. */
export const VALID_ARGS: { [N in keyof ToolInputs]: ToolInputs[N] } = {
  describe_contract: {},
  whoami: {},
  get_catalog: {},
  get_ontology: { name: "technical", version: "1.0.0", format: "yaml" },
  list_graphs: { anchor_id: "application:pilot", ontology: "technical", limit: 100 },
  get_graph: { graph_id: "technical/pilot" },
  find_anchors: { anchor_type: "application", text: "pilot", limit: 10 },
  anchor_neighbourhood: {
    anchor_id: "application:pilot",
    classes: ["depends_on"],
    direction: "both",
    graphs: ["anchors"],
    limit: 200,
  },
  traverse: {
    start: { key: "method:a.cpp#X::f", graph: "technical/pilot" },
    classes: ["depends_on"],
    direction: "out",
    depth: 2,
    graphs: ["technical/pilot"],
    link_types: ["calls"],
    limit: 500,
  },
  find_elements: {
    graph_id: "technical/pilot",
    kind: "node",
    type: "method",
    status: "asserted",
    confidence: "asserted",
    limit: 5,
  },
  get_element: { ref: { id: "n-000000000000000000000001" }, include_links_summary: true },
  get_evidence: { ref: { anchor: "application:pilot" }, limit: 500 },
  get_history: { ref: { key: "calls(a->b)", graph: "technical/pilot", link_type: "calls" }, limit: 100 },
  list_gaps: {
    graph_id: "technical/pilot",
    statuses: ["gap"],
    gap_reasons: ["unresolved_target"],
    kind: "both",
    limit: 20,
  },
  run_view: { view: "view:process_bpmn", parameters: { graph: "process/pilot" }, limit: 100 },
  list_pending_decisions: {
    anchor_id: "application:pilot",
    natures: ["question_to_ask", "material_to_provide"],
    audiences: ["business", "technical"],
    limit: 100,
  },
  get_completeness: { graph_id: "technical/pilot" },
  search_existing: { anchor_id: "application:pilot", ontology: "technical", type: "method", text: "f" },
  list_submissions: {
    graph_id: "technical/pilot",
    status: "applied",
    mine: true,
    since: "2026-10-01T00:00:00Z",
    limit: 100,
  },
  get_submission: { submission_id: SUMMARY.id },
  get_submission_diff: { submission_id: SUMMARY.id, section: "impacts", limit: 500 },
  list_notifications: { since: "2026-10-01T00:00:00Z", limit: 100 },
  validate_delta: {
    header: { graph: "technical/pilot", ontology: "technical@1.0.0", title: "t" },
    items: [
      { op: "upsert_node", key: "k", type: "nope", evidence: [{ family: "code", target: { uri: "file:///a" } }] },
    ],
  },
  submit: {
    header: {
      graph: "technical/pilot",
      ontology: "technical@1.0.0",
      title: "CodeGraph run",
      scope: ["application:pilot"],
      perimeter: { covers: "pilot", coverage: "complete" },
      replace_scope: "graph",
      on_behalf_of: { person: "operator" },
      tool: { name: "codegraph", version: "1.6.2", run_id: "r1" },
      evidence_catalog: { run: { family: "tool", target: { uri: "codegraph://run/1" }, note: "run" } },
      expected_base_version: 0,
    },
    items: [
      {
        op: "upsert_node",
        key: "method:a.cpp#X::f",
        type: "method",
        label: "X::f",
        anchor_ref: "application:pilot",
        attributes: { file_path: "a.cpp", start_line: 10, tags: ["a", "b"], lines: [1, 2], is_static: false },
        previous_keys: ["method:a.cpp#X::old"],
        evidence: [{ ref: "run" }],
      },
      {
        op: "upsert_link",
        type: "calls",
        source: { key: "method:a.cpp#X::f" },
        target: { key: "unresolved:strcmp" },
        gap: { reason: "unresolved_target", detail: "strcmp" },
        evidence: [
          {
            family: "inference",
            polarity: "supports",
            target: { element: { anchor: "application:pilot" } },
            citation: "a.cpp:12",
          },
        ],
      },
      { op: "remove", ref: { key: "method:a.cpp#X::gone" }, reason: "deleted" },
      {
        op: "add_evidence",
        ref: { id: "n-1" },
        evidence: [{ family: "human", target: { uri: "doc://x", section: "2" }, overrules: ["e-1"] }],
      },
    ],
  },
  submission_open: {
    header: {
      graph: "functional/pilot",
      ontology: "functional@1.0.0",
      title: "t",
      replace_scope: ["application:pilot"],
    },
  },
  submission_append: { submission_id: SUMMARY.id, seq: 0, items: [{ op: "remove", ref: { anchor: "application:x" } }] },
  submission_close: { submission_id: SUMMARY.id },
  withdraw_submission: { submission_id: SUMMARY.id },
  review_submission: {
    submission_id: SUMMARY.id,
    decision: "approve",
    comment: "ok",
    diff_hash: SUMMARY.diff_hash as string,
  },
  propose: {
    title: "Landscape",
    why: "no landscape",
    missing_today: "flows",
    proposed_name: "landscape",
    ontology_draft: "name: landscape\n",
    anchor_types: ["application"],
    interfaces: "MCP",
    producers: "agent",
    evidence_families: ["document"],
    enriches: "technical",
    anchors: ["application:pilot"],
  },
  record_proposal_instruction: {
    proposal: { key: "proposal:20261013T153012Z-3f9a", graph: "governance" },
    verdict: "new_graph_type",
    summary: "ok",
    supersedes: { id: "n-0123456789abcdef01234567" },
  },
  decide_proposal: {
    proposal: { id: "n-1" },
    outcome: "approved",
    rationale: "needed",
    commitment: {
      producer: "agent",
      team: "platform",
      principal: "agent",
      principals: ["agent", "elevation"],
      evidence_families: ["document"],
    },
  },
};
