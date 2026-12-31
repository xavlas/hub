import { mkdtemp, rm, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DeltaItem, SubmissionHeader, ToolName } from "../../src/contract/index.ts";
import type { Runner } from "../../src/mcp/doctor.ts";
import {
  dependencyOrder,
  type ExportLine,
  endpointRef,
  exportWith,
  FALLBACK_PRINCIPAL_KIND,
} from "../../src/mcp/export.ts";
import {
  batches,
  importHeader,
  importOrder,
  importWith,
  RemoteToolError,
  readExport,
  scanExport,
  type ToolCaller,
} from "../../src/mcp/import.ts";
import { createHttpServer, importFile } from "../../src/mcp/index.ts";
import { setLogSink } from "../../src/mcp/log.ts";
import { INPUTS } from "../../src/mcp/schemas.ts";
import { type Call, fakeCatalog, fakeContext, SUMMARY } from "./fakes.ts";

type Props = Record<string, unknown>;

const ORIGIN = {
  origin_submission: "s-1",
  origin_principal: "codegraph-demo",
  origin_team: "team-demo",
  origin_person: "operator",
  origin_tool: "codegraph",
  origin_tool_version: "1.6.2",
  origin_graph_version: 1,
  created_at: "2026-10-13T10:00:00.000Z",
  updated_in_submission: "s-1",
  updated_at: "2026-10-13T10:00:00.000Z",
  retired: false,
  status: "asserted",
  confidence: "asserted",
};

const GRAPHS: Record<string, Props> = {
  anchors: {
    id: "anchors",
    ontology: "anchors",
    ontology_version: "1.0.0",
    owner: "role:steward",
    scope: [],
    version: 3,
  },
  "technical/demo": {
    id: "technical/demo",
    ontology: "technical",
    ontology_version: "1.0.0",
    owner: "team-demo",
    scope: ["application:demo"],
    perimeter_covers: "demo",
    perimeter_excludes: ["vendor/"],
    coverage: "partial",
    version: 2,
  },
  "functional/demo": {
    id: "functional/demo",
    ontology: "functional",
    ontology_version: "1.0.0",
    owner: "team-demo",
    scope: ["application:demo"],
    version: 1,
  },
};

function node(graph: string, id: string, key: string, type: string, extra: Props = {}): Props {
  return {
    ...ORIGIN,
    id,
    graph_id: graph,
    natural_key: key,
    type,
    label: key,
    ontology: GRAPHS[graph]?.ontology,
    ontology_version: "1.0.0",
    ...extra,
  };
}

const NODES: Props[] = [
  node("anchors", "n-app", "application:demo", "application", {
    anchor_type: "application",
    name: "Demo",
    aliases: ["demo"],
    label: "Demo",
    evidence_ids: ["e-seed"],
    origin_submission: "s-seed",
    origin_principal: "steward",
  }),
  node("anchors", "n-repo", "repository:demo", "repository", { anchor_type: "repository", evidence_ids: ["e-seed"] }),
  node("anchors", "n-other", "application:other", "application", { evidence_ids: ["e-seed"] }),
  node("technical/demo", "n-a", "method:a.cpp#A::keep", "method", {
    qualified_name: "A::keep",
    label: "A::keep",
    file_path: "a.cpp",
    start_line: 10,
    _content_hash: "h",
    label_key: "a::keep",
    evidence_ids: ["e-run", "e-missing"],
  }),
  node("technical/demo", "n-u", "unresolved:strcmp", "unresolved_reference", {
    declared_gap: true,
    gap_reason: "external_dependency",
    gap_detail: "libc",
    status: "gap",
    previous_keys: ["unresolved:old"],
    evidence_ids: ["e-run"],
  }),
  node("functional/demo", "n-r1", "rule:R1", "rule", {
    anchor_ref: "repository:demo",
    label: "Rule one",
    evidence_ids: ["e-inline"],
    origin_submission: "s-imported-elsewhere",
    origin_imported_from: "laptop",
  }),
];

interface Rel {
  cls: string;
  r: Props;
  s: string;
  t: string;
}
function link(
  graph: string,
  cls: string,
  id: string,
  key: string,
  type: string,
  s: string,
  t: string,
  extra: Props = {},
): Rel {
  return {
    cls,
    s,
    t,
    r: { ...ORIGIN, id, graph_id: graph, natural_key: key, link_type: type, evidence_ids: ["e-run"], ...extra },
  };
}
const RETIRED_NODE = node("technical/demo", "n-gone", "method:a.cpp#A::gone", "method", { retired: true });
const RELS: Rel[] = [
  link(
    "anchors",
    "CONTAINS",
    "l-c-1",
    "application_has_repository(application:demo->repository:demo)",
    "application_has_repository",
    "n-app",
    "n-repo",
    {
      evidence_ids: ["e-seed"],
    },
  ),
  link("technical/demo", "DEPENDS_ON", "l-d-1", "calls(a->strcmp)", "calls", "n-a", "n-u", { line: 12 }),
  // derived to a likely successor, but its target is retired: it cannot be replayed
  link("technical/demo", "DEPENDS_ON", "l-d-2", "calls(a->gone)", "calls", "n-a", "n-gone", {
    link_state: "derived",
    source_state: "intact",
    target_state: "derived",
    source_state_cause: "created",
    target_state_cause: "fallback_key_match",
    target_derived_to: "n-a",
  }),
  link("technical/demo", "CONTAINS", "l-c-2", "repo_contains(repo->a)", "repository_contains", "n-repo", "n-a"),
  link("functional/demo", "IMPLEMENTS", "l-i-1", "implements_rule(a->R1)", "implements_rule", "n-a", "n-r1", {
    evidence_ids: ["e-inline"],
    link_state: "derived",
    source_state: "derived",
    target_state: "intact",
    source_state_cause: "form_changed",
    target_state_cause: "created",
  }),
];

const EVIDENCE: Props[] = [
  {
    id: "e-run",
    family: "tool",
    declared_family: "tool",
    polarity: "supports",
    target_kind: "uri",
    target_ref: JSON.stringify({ uri: "codegraph://run/1" }),
    target_uri: "codegraph://run/1",
    shared: true,
    note: "CodeGraph run",
    principal: "codegraph-demo",
    team: "team-demo",
  },
  {
    id: "e-seed",
    family: "human",
    declared_family: "human",
    polarity: "supports",
    target_kind: "uri",
    target_uri: "file:///config/seed-anchors.yaml",
    shared: true,
  },
  {
    id: "e-inline",
    family: "inference",
    declared_family: "code",
    polarity: "supports",
    target_kind: "element",
    target_ref: JSON.stringify({ element: { key: "method:a.cpp#A::keep", graph: "technical/demo" } }),
    target_element_id: "n-a",
    citation: "a.cpp:10",
    shared: false,
    holder_id: "n-r1",
    overrules: [],
    principal: "scan-demo",
    team: "team-demo",
  },
];

const ALL_NODES = [...NODES, RETIRED_NODE];
const byId = new Map(ALL_NODES.map((n) => [String(n.id), n]));

function linkRows(rels: Rel[]): Props[] {
  return rels.map((x) => {
    const s = byId.get(x.s) as Props;
    const t = byId.get(x.t) as Props;
    return {
      r: x.r,
      sg: s.graph_id,
      sk: s.natural_key,
      sr: s.retired,
      tg: t.graph_id,
      tk: t.natural_key,
      tr: t.retired,
    };
  });
}

/** A fake read layer answering the queries of exportWith from the tables above. */
function fakeNeo4j(seen: string[]): Runner {
  return async (q, p = {}) => {
    seen.push(q);
    const ids = (p.ids as string[] | undefined) ?? [];
    if (q.includes("$anchor IN g.scope")) {
      return Object.values(GRAPHS)
        .filter((g) => (g.scope as string[]).includes(String(p.anchor)))
        .map((g) => ({ id: g.id }));
    }
    if (q.includes("n.anchor_ref = $anchor")) {
      return [...new Set(NODES.filter((n) => n.anchor_ref === p.anchor).map((n) => n.graph_id))].map((id) => ({ id }));
    }
    if (q.startsWith("MATCH (g:Graph)")) return ids.filter((id) => GRAPHS[id]).map((id) => ({ g: GRAPHS[id] }));
    if (q.startsWith("MATCH (e:Evidence)"))
      return EVIDENCE.filter((e) => ids.includes(String(e.id))).map((e) => ({ e }));
    if (q.startsWith("MATCH (s:Submission)")) {
      return ids
        .filter((id) => id === "s-1" || id === "s-seed")
        .map((id) => ({ id, kind: id === "s-1" ? "tool" : "person" }));
    }
    if (q.startsWith("MATCH (n:Node) WHERE n.id IN $ids")) {
      return ALL_NODES.filter((n) => ids.includes(String(n.id))).map((n) => ({
        id: n.id,
        g: n.graph_id,
        k: n.natural_key,
      }));
    }
    if (q.includes("n.natural_key IN $keys")) {
      const keys = p.keys as string[];
      return NODES.filter((n) => n.graph_id === "anchors" && keys.includes(String(n.natural_key))).map((n) => ({ n }));
    }
    if (q.startsWith("MATCH (n:Node)")) {
      const limit = Number(p.limit);
      return NODES.filter((n) => n.graph_id === p.g && String(n.id) > String(p.after))
        .sort((a, b) => (String(a.id) < String(b.id) ? -1 : 1))
        .slice(0, limit)
        .map((n) => ({ n }));
    }
    const type = /\[r:([A-Z_]+)\]/.exec(q)?.[1];
    if (type !== undefined) {
      let rels = RELS.filter((x) => x.cls === type && x.r.graph_id === p.g);
      if (q.includes("s.natural_key IN $keys")) {
        const keys = p.keys as string[];
        rels = rels.filter(
          (x) => keys.includes(String(byId.get(x.s)?.natural_key)) && keys.includes(String(byId.get(x.t)?.natural_key)),
        );
      } else {
        rels = rels.filter((x) => String(x.r.id) > String(p.after)).slice(0, Number(p.limit));
      }
      return linkRows(rels);
    }
    throw new Error(`unexpected query ${q}`);
  };
}

let dir: string;
let restore: (line: string) => void;
const logs: string[] = [];
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "kanopai-m6-"));
  restore = setLogSink((l) => logs.push(l));
});
afterAll(async () => {
  setLogSink(restore);
  await rm(dir, { recursive: true, force: true });
});
beforeEach(() => {
  logs.length = 0;
});

async function lines(file: string): Promise<ExportLine[]> {
  const out: ExportLine[] = [];
  for await (const l of readExport(file)) out.push(l);
  return out;
}

async function exportDemo(file: string, selection: { graphs?: string[]; anchor?: string }, pageSize = 2) {
  const seen: string[] = [];
  const result = await exportWith(
    {
      run: fakeNeo4j(seen),
      catalog: fakeCatalog(),
      instance: "hub-dev",
      now: () => new Date("2026-10-13T12:00:00Z"),
      pageSize,
    },
    selection,
    file,
  );
  return { result, seen, lines: await lines(file) };
}

describe("export", () => {
  it("selects by anchor the scoped and anchored graphs plus the anchors they reference, anchors first", async () => {
    const file = join(dir, "anchor.ndjson.gz");
    const { result, lines: out, seen } = await exportDemo(file, { anchor: "application:demo" });
    expect(out[0]).toEqual({
      kind: "export",
      format: "kanopai-export/1",
      instance: "hub-dev",
      exported_at: "2026-10-13T12:00:00.000Z",
      selection: { anchor: "application:demo" },
      catalog: ["anchors@1.0.0", "functional@1.0.0", "technical@1.0.0"],
    });
    const graphLines = out.filter((l) => l.kind === "graph");
    expect(graphLines.map((l) => l.graph.id)).toEqual(["anchors", "technical/demo", "functional/demo"]);
    expect(out.at(-1)).toEqual({ kind: "end", graphs: 3, items: result.items, link_states: 2 });
    expect(result.graphs).toBe(3);
    const items = out.filter((l) => l.kind === "item");
    expect(items).toHaveLength(result.items);
    // application:other is not referenced; the link to the retired n-gone is not an item
    const keys = items.map((l) => ("key" in l.item ? l.item.key : null));
    expect(keys).not.toContain("application:other");
    expect(keys).not.toContain("calls(a->gone)");
    expect(logs.some((l) => l.includes("endpoint is retired"))).toBe(true);
    expect(logs.some((l) => l.includes("derived links are exported"))).toBe(true);
    // keyset pages of pageSize were used
    expect(
      seen.filter((q) =>
        q.startsWith(
          "MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, retired, id) WHERE n.graph_id = $g AND n.retired = false AND n.id",
        ),
      ).length,
    ).toBeGreaterThan(1);
  });

  it("writes graph sections with their scope, perimeter, version and shared evidence catalog", async () => {
    const file = join(dir, "graphs.ndjson.gz");
    const { lines: out } = await exportDemo(file, { graphs: ["technical/demo"] });
    const technical = out.find((l) => l.kind === "graph" && l.graph.id === "technical/demo");
    expect(technical).toEqual({
      kind: "graph",
      graph: {
        id: "technical/demo",
        ontology: "technical@1.0.0",
        owner: "team-demo",
        scope: ["application:demo"],
        perimeter: { covers: "demo", coverage: "partial", excludes: ["vendor/"] },
        version: 2,
      },
      evidence_catalog: {
        "e-run": {
          family: "tool",
          polarity: "supports",
          target: { uri: "codegraph://run/1" },
          note: "CodeGraph run",
          deposited_by: { principal: "codegraph-demo", team: "team-demo" },
        },
      },
    });
    // the anchors this graph references come along (scope and the anchor endpoint of repository_contains)
    const anchors = out
      .filter((l) => l.kind === "item" && l.graph === "anchors")
      .map((l) => (l as { item: DeltaItem }).item);
    expect(anchors.map((i) => ("key" in i ? i.key : null)).sort()).toEqual([
      "application:demo",
      "application_has_repository(application:demo->repository:demo)",
      "repository:demo",
    ]);
  });

  it("writes items by natural key with origin, attributes, gaps and evidence, never internal properties", async () => {
    const file = join(dir, "items.ndjson.gz");
    const { lines: out } = await exportDemo(file, { anchor: "application:demo" });
    const items = out.filter((l) => l.kind === "item").map((l) => (l as { item: DeltaItem }).item);
    const get = (key: string) => items.find((i) => "key" in i && i.key === key) as unknown as Record<string, unknown>;
    expect(get("method:a.cpp#A::keep")).toEqual({
      op: "upsert_node",
      key: "method:a.cpp#A::keep",
      type: "method",
      attributes: { qualified_name: "A::keep", file_path: "a.cpp", start_line: 10 },
      evidence: [{ ref: "e-run" }],
      origin: {
        principal: "codegraph-demo",
        principal_kind: "tool",
        team: "team-demo",
        person: "operator",
        tool: "codegraph",
        tool_version: "1.6.2",
        submission_id: "s-1",
        at: "2026-10-13T10:00:00.000Z",
        instance: "hub-dev",
      },
    });
    expect(get("unresolved:strcmp")).toMatchObject({
      gap: { reason: "external_dependency", detail: "libc" },
      previous_keys: ["unresolved:old"],
    });
    expect(get("rule:R1")).toMatchObject({
      label: "Rule one",
      anchor_ref: "repository:demo",
      evidence: [
        {
          family: "code",
          polarity: "supports",
          target: { element: { key: "method:a.cpp#A::keep", graph: "technical/demo" } },
          citation: "a.cpp:10",
          // The evidence keeps its own depositor: the target verifies its family against that principal's rights.
          deposited_by: { principal: "scan-demo", team: "team-demo" },
        },
      ],
      origin: { principal_kind: FALLBACK_PRINCIPAL_KIND, instance: "laptop" },
    });
    expect(get("application:demo")).toMatchObject({ label: "Demo", attributes: { name: "Demo", aliases: ["demo"] } });
    expect(get("application:demo").origin).toMatchObject({ principal_kind: "person" });
    expect(get("implements_rule(a->R1)")).toMatchObject({
      op: "upsert_link",
      source: { key: "method:a.cpp#A::keep", graph: "technical/demo" },
      target: { key: "rule:R1" },
    });
    expect(get("repo_contains(repo->a)")).toMatchObject({
      source: { anchor: "repository:demo" },
      target: { key: "method:a.cpp#A::keep" },
    });
    expect(get("calls(a->strcmp)")).toMatchObject({ attributes: { line: 12 } });
    // every exported item is accepted by the MCP item schema
    for (const item of items) expect(INPUTS.submission_append.shape.items.element.safeParse(item).success).toBe(true);
  });

  it("records the links whose state an import cannot keep, with their endpoint states and successors by key", async () => {
    const file = join(dir, "states.ndjson.gz");
    const { lines: out } = await exportDemo(file, { anchor: "application:demo" });
    const states = out.filter((l) => l.kind === "link_state");
    expect(states).toEqual([
      {
        kind: "link_state",
        graph: "technical/demo",
        link: {
          key: "calls(a->gone)",
          type: "calls",
          source: { key: "method:a.cpp#A::keep" },
          target: { key: "method:a.cpp#A::gone" },
        },
        link_state: "derived",
        source_state: "intact",
        target_state: "derived",
        source_state_cause: "created",
        target_state_cause: "fallback_key_match",
        derived_to: { target: { key: "method:a.cpp#A::keep" } },
        replayed: false,
      },
      {
        kind: "link_state",
        graph: "functional/demo",
        link: {
          key: "implements_rule(a->R1)",
          type: "implements_rule",
          source: { key: "method:a.cpp#A::keep", graph: "technical/demo" },
          target: { key: "rule:R1" },
        },
        link_state: "derived",
        source_state: "derived",
        target_state: "intact",
        source_state_cause: "form_changed",
        target_state_cause: "created",
        replayed: true,
      },
    ]);
    // a derived link with active endpoints stays an item: only its state is out of reach of a submission
    expect(out.some((l) => l.kind === "item" && "key" in l.item && l.item.key === "implements_rule(a->R1)")).toBe(true);
  });

  it("refuses an empty or ambiguous selection and unknown graphs", async () => {
    const d = { run: fakeNeo4j([]), catalog: fakeCatalog(), instance: "x" };
    await expect(exportWith(d, {}, join(dir, "x.gz"))).rejects.toThrow(/--graph/);
    await expect(exportWith(d, { graphs: ["a"], anchor: "b" }, join(dir, "x.gz"))).rejects.toThrow(/--graph/);
    await expect(exportWith(d, { graphs: ["nope/x"] }, join(dir, "x.gz"))).rejects.toThrow(/unknown graph/);
    await expect(exportWith(d, { anchor: "application:none" }, join(dir, "x.gz"))).rejects.toThrow(/nothing to export/);
  });

  it("endpointRef and dependencyOrder", () => {
    expect(endpointRef("g", "k", "g")).toEqual({ key: "k" });
    expect(endpointRef("anchors", "application:x", "g")).toEqual({ anchor: "application:x" });
    expect(endpointRef("h", "k", "g")).toEqual({ key: "k", graph: "h" });
    expect(
      dependencyOrder([
        { id: "c", deps: new Set(["b"]) },
        { id: "b", deps: new Set(["a", "outside"]) },
        { id: "a", deps: new Set() },
      ]),
    ).toEqual(["a", "b", "c"]);
    expect(
      dependencyOrder([
        { id: "x", deps: new Set(["y"]) },
        { id: "y", deps: new Set(["x"]) },
      ]),
    ).toEqual(["x", "y"]);
  });
});

/** A fake target instance: records the calls, answers like M4/M5 would. */
function fakeTarget(opts: { existing?: string[]; anchorsStatus?: string; importer?: boolean } = {}) {
  const calls: { name: ToolName; args: Record<string, unknown> }[] = [];
  const existing = new Set(opts.existing ?? []);
  const graphOf = new Map<string, string>();
  let n = 0;
  const caller: ToolCaller = {
    async call(name, args) {
      calls.push({ name, args });
      switch (name) {
        case "whoami":
          return { principal: { id: "steward", roles: opts.importer === false ? [] : ["steward", "importer"] } };
        case "get_element": {
          const ref = args.ref as { anchor?: string; key?: string };
          if (existing.has(ref.anchor ?? ref.key ?? "")) return { id: "n-x" };
          throw new RemoteToolError("NOT_FOUND", "no such element", "");
        }
        case "get_ontology":
          return {
            ref: `${args.name}@1.0.0`,
            sha256: "x",
            status: "published",
            document: { graph: { replace: args.name === "technical" ? "graph" : "none" } },
          };
        case "submission_open": {
          const id = `s-${++n}`;
          graphOf.set(id, (args.header as SubmissionHeader).graph);
          return {
            submission_id: id,
            limits: { append_items: 2, append_bytes: 8 * 1024 * 1024, submission_items: 100 },
          };
        }
        case "submission_append": {
          const items = args.items as unknown[];
          return {
            seq: args.seq,
            accepted: items.length,
            total_items: items.length,
            errors: [],
            error_count: 0,
            warnings: [],
            warning_count: 0,
          };
        }
        case "submission_close":
          return { ...SUMMARY, status: "instructing" };
        case "get_submission": {
          const id = String(args.submission_id);
          const graph = graphOf.get(id) as string;
          const status = graph === "anchors" && opts.anchorsStatus !== undefined ? opts.anchorsStatus : "applied";
          return {
            ...SUMMARY,
            id,
            graph_id: graph,
            status,
            review: { ...SUMMARY.review, reasons: status === "pending_review" ? ["always_review"] : [] },
            diff: null,
          };
        }
        case "validate_delta":
          return {
            valid: true,
            errors: [],
            warnings: [],
            unknown_anchors: [],
            endpoint_resolution: [],
            evidence_resolution: [],
          };
        default:
          throw new Error(`unexpected tool ${name}`);
      }
    },
  };
  return { caller, calls };
}

describe("import", () => {
  let file: string;
  beforeAll(async () => {
    file = join(dir, "import.ndjson.gz");
    await exportDemo(file, { anchor: "application:demo" });
  });

  it("scans the file and orders anchors first, then graphs after the graphs they point to", async () => {
    const scan = await scanExport(file);
    expect(scan.header.instance).toBe("hub-dev");
    expect(scan.sections.get("functional/demo")?.deps).toEqual(new Set(["technical/demo"]));
    expect(importOrder(scan.sections)).toEqual(["anchors", "technical/demo", "functional/demo"]);
  });

  it("submits one submission per graph, as an import, and submits only the anchors the target lacks", async () => {
    const { caller, calls } = fakeTarget({ existing: ["application:demo"] });
    const said: string[] = [];
    const summaries = await importWith(caller, file, {
      dryRun: false,
      acceptLinkStateLoss: true,
      log: (m) => said.push(m),
      pollMs: 1,
    });
    expect(summaries.map((s) => [s.graph_id, s.status])).toEqual([
      ["anchors", "applied"],
      ["technical/demo", "applied"],
      ["functional/demo", "applied"],
    ]);
    expect(summaries[0]).not.toHaveProperty("diff");
    const opens = calls.filter((c) => c.name === "submission_open").map((c) => c.args.header as SubmissionHeader);
    expect(opens[0]).toEqual({
      graph: "anchors",
      ontology: "anchors@1.0.0",
      title: "Import of anchors from hub-dev (exported 2026-10-13T12:00:00.000Z)",
      imported_from: { instance: "hub-dev", exported_at: "2026-10-13T12:00:00.000Z", owner: "role:steward" },
      evidence_catalog: expect.any(Object),
    });
    expect(opens[1]).toMatchObject({
      graph: "technical/demo",
      scope: ["application:demo"],
      perimeter: { covers: "demo", coverage: "partial" },
      replace_scope: "graph",
      imported_from: { instance: "hub-dev", owner: "team-demo" },
      evidence_catalog: { "e-run": expect.any(Object) },
    });
    expect(opens[2]?.replace_scope).toBeUndefined();
    // application:demo exists on the target: only repository:demo and the anchor link are submitted
    const anchorItems = calls
      .filter((c) => c.name === "submission_append" && c.args.submission_id === "s-1")
      .flatMap((c) => c.args.items as DeltaItem[]);
    expect(anchorItems.map((i) => ("key" in i ? i.key : ""))).toEqual([
      "repository:demo",
      "application_has_repository(application:demo->repository:demo)",
    ]);
    // appends respect the target's limit of 2 items, with seq 0, 1, ...
    const technicalAppends = calls.filter((c) => c.name === "submission_append" && c.args.submission_id === "s-2");
    expect(technicalAppends.map((c) => c.args.seq)).toEqual(technicalAppends.map((_, i) => i));
    for (const c of technicalAppends) expect((c.args.items as unknown[]).length).toBeLessThanOrEqual(2);
    expect(said.some((m) => m.includes("in this order: anchors, technical/demo, functional/demo"))).toBe(true);
  });

  it("stops after a submission that waits for review, and says how to continue", async () => {
    const { caller, calls } = fakeTarget({ anchorsStatus: "pending_review" });
    const said: string[] = [];
    const summaries = await importWith(caller, file, {
      dryRun: false,
      acceptLinkStateLoss: true,
      log: (m) => said.push(m),
      pollMs: 1,
    });
    expect(summaries.map((s) => s.status)).toEqual(["pending_review"]);
    expect(calls.filter((c) => c.name === "submission_open")).toHaveLength(1);
    expect(said.some((m) => m.includes("import stopped at anchors") && m.includes("run the same import again"))).toBe(
      true,
    );
  });

  it("skips the anchors submission when the target already has every anchor", async () => {
    const { caller, calls } = fakeTarget({
      existing: [
        "application:demo",
        "repository:demo",
        "application_has_repository(application:demo->repository:demo)",
      ],
    });
    const summaries = await importWith(caller, file, { dryRun: false, acceptLinkStateLoss: true, pollMs: 1 });
    expect(summaries.map((s) => s.graph_id)).toEqual(["technical/demo", "functional/demo"]);
    expect(calls.filter((c) => c.name === "submission_open")).toHaveLength(2);
  });

  it("refuses a file with orphaned or derived links unless the operator accepts the loss of their state", async () => {
    const { caller, calls } = fakeTarget();
    const said: string[] = [];
    await expect(importWith(caller, file, { dryRun: false, log: (m) => said.push(m), pollMs: 1 })).rejects.toThrow(
      /2 links whose state an import cannot keep.*--accept-link-state-loss/,
    );
    expect(calls).toEqual([]);
    expect(said).toContain(
      "1 links with a retired endpoint (orphaned or derived) are not in the file: the target will not hold them",
    );
    expect(said.some((m) => m.startsWith("1 derived links are in the file: the target writes them intact"))).toBe(true);
    expect(said).toContain(
      "  technical/demo calls(a->gone): derived (source intact, target derived) derived_to method:a.cpp#A::keep, not in the file",
    );
  });

  it("validates without submitting in a dry run, and reports the link states without refusing", async () => {
    const { caller, calls } = fakeTarget();
    const said: string[] = [];
    expect(await importWith(caller, file, { dryRun: true, log: (m) => said.push(m), pollMs: 1 })).toEqual([]);
    expect(said.some((m) => m.includes("implements_rule(a->R1): derived"))).toBe(true);
    expect(calls.some((c) => c.name === "submission_open")).toBe(false);
    expect(calls.filter((c) => c.name === "validate_delta").length).toBeGreaterThanOrEqual(3);
  });

  it("refuses a principal without role importer, and files that are not exports", async () => {
    const accepted = { dryRun: false, acceptLinkStateLoss: true };
    await expect(importWith(fakeTarget({ importer: false }).caller, file, accepted)).rejects.toThrow(/importer/);
    const bad = join(dir, "bad.ndjson.gz");
    await writeFile(bad, gzipSync(`${JSON.stringify({ kind: "export", format: "other/1" })}\n`));
    await expect(scanExport(bad)).rejects.toThrow(/not a kanopai-export\/1/);
    const truncated = join(dir, "truncated.ndjson.gz");
    await writeFile(
      truncated,
      gzipSync(
        `${JSON.stringify({ kind: "export", format: "kanopai-export/1", instance: "x", exported_at: "t", selection: {}, catalog: [] })}\n`,
      ),
    );
    await expect(scanExport(truncated)).rejects.toThrow(/truncated/);
    const header = {
      kind: "export",
      format: "kanopai-export/1",
      instance: "x",
      exported_at: "t",
      selection: {},
      catalog: [],
    };
    const miscounted = join(dir, "miscounted.ndjson.gz");
    await writeFile(
      miscounted,
      gzipSync([header, { kind: "end", graphs: 0, items: 0, link_states: 1 }].map((l) => JSON.stringify(l)).join("\n")),
    );
    await expect(scanExport(miscounted)).rejects.toThrow(/1 link states/);
  });

  it("batches by item count and by bytes", async () => {
    const item = { op: "remove", ref: { key: "x".repeat(100) } } as DeltaItem;
    const byCount: DeltaItem[][] = [];
    for await (const b of batches([item, item, item], 2, 1e9)) byCount.push(b);
    expect(byCount.map((b) => b.length)).toEqual([2, 1]);
    const byBytes: DeltaItem[][] = [];
    for await (const b of batches([item, item, item], 100, 300)) byBytes.push(b);
    expect(byBytes.map((b) => b.length)).toEqual([2, 1]);
  });

  it("importHeader never replaces graph anchors", () => {
    const h = importHeader(
      { id: "anchors", ontology: "anchors@1.0.0", owner: "x", scope: [], perimeter: null, version: 1 },
      {},
      { kind: "export", format: "kanopai-export/1", instance: "i", exported_at: "t", selection: {}, catalog: [] },
      "graph",
    );
    expect(h.replace_scope).toBeUndefined();
    expect(h.scope).toBeUndefined();
  });
});

describe("importFile over HTTP", () => {
  let server: Server;
  let url: string;
  const calls: Call[] = [];
  beforeAll(async () => {
    server = createHttpServer(fakeContext({ calls }));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  });
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it("drives the target through the SDK client and maps its errors", async () => {
    const file = join(dir, "http.ndjson.gz");
    await exportDemo(file, { anchor: "application:demo" });
    // The fake target reports every anchor as existing and every submission as applied.
    const opts = { dryRun: false, acceptLinkStateLoss: true };
    const summaries = await importFile(file, { url, apiKey: "dev-steward-key" }, opts);
    expect(summaries.map((s) => s.status)).toEqual(["applied", "applied"]);
    expect(calls.filter((c) => c.method === "open")).toHaveLength(2);
    await expect(importFile(file, { url, apiKey: "dev-operator-key" }, opts)).rejects.toThrow(/importer/);
    await expect(importFile(file, { url, apiKey: "wrong" }, opts)).rejects.toThrow();
  });
});
