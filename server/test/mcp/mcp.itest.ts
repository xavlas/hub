// M6 integration (DESIGN 12.2, MODULES.json M6 tests): a real server on a random port against the test Neo4j,
// driven through the official SDK client. Written by M6 before the merge; run by the integration agent.
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DeltaItem, SubmissionHeader, ToolError, ToolOutputs } from "../../src/contract/index.ts";
import { REPO_ROOT } from "../../src/mcp/config.ts";
import { doctor, exportGraphs, importFile, loadServerConfig, type ServerConfig, serve } from "../../src/mcp/index.ts";
import { setLogSink } from "../../src/mcp/log.ts";
import type { Store } from "../../src/store/index.ts";
import { resetDb, testStore, testStoreConfig } from "../neo4j/harness.ts";

const KEYS = {
  steward: "itest-steward-key",
  steward2: "itest-steward2-key",
  operator: "itest-operator-key",
  codegraph: "itest-codegraph-key",
  reader: "itest-reader-key",
};

const PRINCIPALS = `principals:
  - id: steward
    kind: person
    team: platform
    roles: [steward, importer]
    api_key_env: KANOPAI_ITEST_KEY_STEWARD
    write: { graphs: ["*"], anchors: ["*"] }
  - id: steward2
    kind: person
    team: platform
    roles: [steward]
    api_key_env: KANOPAI_ITEST_KEY_STEWARD2
    write: { graphs: ["*"], anchors: ["*"] }
  - id: operator
    kind: person
    team: team-demo
    roles: []
    api_key_env: KANOPAI_ITEST_KEY_OPERATOR
    write: { graphs: ["*"], anchors: ["application:demo", "repository:demo"] }
  - id: codegraph-demo
    kind: tool
    team: team-demo
    roles: []
    api_key_env: KANOPAI_ITEST_KEY_CODEGRAPH
    evidence_families: [tool, inference]
    write: { graphs: ["technical/demo"], anchors: ["application:demo", "repository:demo"] }
    acts_for: [operator, team-demo]
  - id: reader
    kind: tool
    team: platform
    roles: []
    api_key_env: KANOPAI_ITEST_KEY_READER
    evidence_families: [inference]
    write: { graphs: [], anchors: [] }
`;

const SEED = `title: Seed of the M6 integration test
evidence_catalog:
  seed:
    family: human
    target: { uri: "file:///itest/seed.yaml" }
items:
  - op: upsert_node
    key: "application:demo"
    type: application
    attributes: { name: Demo, aliases: [demo] }
    evidence: [{ ref: seed }]
  - op: upsert_node
    key: "repository:demo"
    type: repository
    attributes: { name: demo }
    evidence: [{ ref: seed }]
  - op: upsert_link
    type: application_has_repository
    source: { key: "application:demo" }
    target: { key: "repository:demo" }
    evidence: [{ ref: seed }]
`;

function symbol(kind: string, file: string, q: string, line: number): DeltaItem {
  return {
    op: "upsert_node",
    key: `${kind}:${file}#${q}`,
    type: kind,
    attributes: {
      name: q.split("::").at(-1) as string,
      qualified_name: q,
      file_path: file,
      language: "cpp",
      start_line: line,
      end_line: line + 5,
      codegraph_id: `${kind}:${line}`,
    },
    evidence: [{ ref: "run" }],
  };
}

const TECHNICAL_HEADER: SubmissionHeader = {
  graph: "technical/demo",
  ontology: "technical@1.0.0",
  title: "CodeGraph run on demo",
  scope: ["application:demo", "repository:demo"],
  perimeter: { covers: "demo repository", coverage: "complete" },
  replace_scope: "graph",
  on_behalf_of: { person: "operator" },
  tool: { name: "codegraph", version: "1.6.2" },
  evidence_catalog: { run: { family: "tool", target: { uri: "codegraph://itest/run/1" } } },
};

const TECHNICAL_ITEMS: DeltaItem[] = [
  {
    op: "upsert_node",
    key: "file:src/a.cpp",
    type: "file",
    attributes: { path: "src/a.cpp", language: "cpp", content_hash: "h1" },
    evidence: [{ ref: "run" }],
  },
  symbol("method", "src/a.cpp", "A::keep", 10),
  symbol("method", "src/a.cpp", "A::other", 30),
  {
    op: "upsert_link",
    type: "contains",
    source: { key: "file:src/a.cpp" },
    target: { key: "method:src/a.cpp#A::keep" },
    attributes: { occurrences: 1, strong_occurrences: 1 },
    evidence: [{ ref: "run" }],
  },
  {
    op: "upsert_link",
    type: "contains",
    source: { key: "file:src/a.cpp" },
    target: { key: "method:src/a.cpp#A::other" },
    attributes: { occurrences: 1, strong_occurrences: 1 },
    evidence: [{ ref: "run" }],
  },
  {
    op: "upsert_link",
    type: "calls",
    source: { key: "method:src/a.cpp#A::keep" },
    target: { key: "method:src/a.cpp#A::other" },
    attributes: { occurrences: 2, strong_occurrences: 2 },
    evidence: [{ ref: "run" }],
  },
];

type Result<T> = { ok: true; value: T } | { ok: false; error: ToolError; text: string };

async function client(url: string, key: string): Promise<Client> {
  const c = new Client({ name: "m6-itest", version: "1" });
  await c.connect(
    new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${key}` } } }),
  );
  return c;
}

async function call<T>(c: Client, name: string, args: Record<string, unknown> = {}): Promise<Result<T>> {
  const r = (await c.callTool({ name, arguments: args })) as {
    isError?: boolean;
    structuredContent?: unknown;
    content: { type: string; text?: string }[];
  };
  const text = r.content.find((x) => x.type === "text")?.text ?? "";
  if (r.isError === true) {
    let error: ToolError = { code: "INTERNAL", message: text, hint: "" };
    try {
      error = (JSON.parse(text) as { error: ToolError }).error;
    } catch {
      // input validation errors are plain text
    }
    return { ok: false, error, text };
  }
  return { ok: true, value: r.structuredContent as T };
}

async function must<T>(c: Client, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const r = await call<T>(c, name, args);
  if (!r.ok) throw new Error(`${name} failed: ${r.text}`);
  return r.value;
}

async function settled(c: Client, id: string): Promise<ToolOutputs["get_submission"]> {
  for (let i = 0; i < 240; i++) {
    const s = await must<ToolOutputs["get_submission"]>(c, "get_submission", { submission_id: id });
    if (!["open", "instructing", "approved", "applying"].includes(s.status)) return s;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`submission ${id} did not settle`);
}

async function elementIds(c: Client, graphId: string, kind: "node" | "link"): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null = null;
  do {
    const args: Record<string, unknown> = { graph_id: graphId, kind, limit: 200 };
    if (kind === "link") args.class = "contains";
    if (cursor !== null) args.cursor = cursor;
    const page = await must<ToolOutputs["find_elements"]>(c, "find_elements", args);
    ids.push(...page.items.map((e) => e.id));
    cursor = page.next_cursor;
  } while (cursor !== null);
  return ids.sort();
}

let dir: string;
let cfg: ServerConfig;
let store: Store;
let running: Awaited<ReturnType<typeof serve>>;
let url: string;
let restoreLog: (l: string) => void;

async function start(): Promise<void> {
  running = await serve(cfg);
  await running.ctx.submissions.idle();
  url = `http://127.0.0.1:${(running.server.address() as AddressInfo).port}/mcp`;
  // The seed principal cannot approve its own seed (H2): a second steward does.
  const c = await client(url, KEYS.steward2);
  const pending = await must<ToolOutputs["list_submissions"]>(c, "list_submissions", {
    graph_id: "anchors",
    status: "pending_review",
  });
  for (const p of pending.items) {
    const s = await settled(c, p.id);
    await must(c, "review_submission", {
      submission_id: s.id,
      decision: "approve",
      comment: "seed",
      diff_hash: s.diff_hash,
    });
    await settled(c, s.id);
  }
  await c.close();
}

beforeAll(async () => {
  restoreLog = setLogSink(() => undefined);
  dir = await mkdtemp(join(tmpdir(), "kanopai-m6-itest-"));
  await writeFile(join(dir, "principals.yaml"), PRINCIPALS);
  await writeFile(join(dir, "seed.yaml"), SEED);
  process.env.KANOPAI_ITEST_KEY_STEWARD = KEYS.steward;
  process.env.KANOPAI_ITEST_KEY_STEWARD2 = KEYS.steward2;
  process.env.KANOPAI_ITEST_KEY_OPERATOR = KEYS.operator;
  process.env.KANOPAI_ITEST_KEY_CODEGRAPH = KEYS.codegraph;
  process.env.KANOPAI_ITEST_KEY_READER = KEYS.reader;
  store = await testStore();
  await resetDb(store);
  cfg = {
    ...loadServerConfig({}),
    port: 0,
    instance: "itest-a",
    catalogDir: join(REPO_ROOT, "catalog"),
    dataDir: join(dir, "data"),
    principalsFile: join(dir, "principals.yaml"),
    seedFile: join(dir, "seed.yaml"),
    seedPrincipal: "steward",
    seedReviewer: null,
    store: testStoreConfig(),
  };
  await start();
});

afterAll(async () => {
  await running?.stop();
  await store?.close();
  await rm(dir, { recursive: true, force: true });
  setLogSink(restoreLog);
});

describe("M6 against a real Neo4j", () => {
  it("answers /health and lists the 32 tools with input and output schemas", async () => {
    const health = await fetch(url.replace(/\/mcp$/, "/health"));
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ ok: true, neo4j: true });
    const c = await client(url, KEYS.reader);
    const { tools } = await c.listTools();
    expect(tools).toHaveLength(32);
    for (const t of tools) {
      expect(t.inputSchema.type, t.name).toBe("object");
      expect(t.outputSchema?.type, t.name).toBe("object");
      expect(typeof t.annotations?.readOnlyHint, t.name).toBe("boolean");
    }
    await c.close();
  });

  it("serves list_pending_decisions on an anchor with a result valid against its schema", async () => {
    const c = await client(url, KEYS.reader);
    await c.listTools(); // the client validates the structured result against the output schema
    const queue = await must<ToolOutputs["list_pending_decisions"]>(c, "list_pending_decisions", {
      anchor_id: "application:demo",
    });
    expect(queue.counts.total).toBeGreaterThanOrEqual(queue.items.length);
    for (const item of queue.items) expect(item.audience.length).toBeGreaterThan(0);
    await c.close();
  });

  it("seeded the anchors at startup", async () => {
    const c = await client(url, KEYS.reader);
    const anchors = await must<ToolOutputs["find_anchors"]>(c, "find_anchors", { anchor_type: "application" });
    expect(anchors.items.map((a) => a.natural_key)).toContain("application:demo");
    await c.close();
  });

  it("runs a full submit, then get_submission shows it applied with its diff", async () => {
    const c = await client(url, KEYS.codegraph);
    await c.listTools(); // the client validates every structured result against the output schemas
    const submitted = await must<ToolOutputs["submit"]>(c, "submit", {
      header: TECHNICAL_HEADER,
      items: TECHNICAL_ITEMS,
    });
    const s = await settled(c, submitted.id);
    expect(s.status).toBe("applied");
    expect(s.review.mode).toBe("auto");
    expect(s.diff?.totals.nodes.created).toBe(3);
    expect(s.diff?.totals.links.created).toBe(3);
    expect(s.on_behalf_of).toEqual({ person: "operator" });
    const graph = await must<ToolOutputs["get_graph"]>(c, "get_graph", { graph_id: "technical/demo" });
    expect(graph.owner).toBe("team-demo");
    // Who declared the perimeter is stored on the Graph node and read back (decision 32.21).
    expect(graph.perimeter?.declared_by).toBe("codegraph-demo");
    expect(graph.recent_submissions.map((r) => r.id)).toContain(submitted.id);
    const traversal = await must<ToolOutputs["traverse"]>(c, "traverse", {
      start: { key: "method:src/a.cpp#A::keep", graph: "technical/demo" },
      classes: ["depends_on"],
      direction: "out",
      depth: 1,
    });
    expect(traversal.links.map((l) => l.type)).toEqual(["calls"]);
    await c.close();
  });

  it("refuses a write without rights with FORBIDDEN", async () => {
    const c = await client(url, KEYS.reader);
    const r = await call(c, "submit", {
      header: { ...TECHNICAL_HEADER, on_behalf_of: undefined, title: "intrusion" },
      items: TECHNICAL_ITEMS,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.code).toBe("FORBIDDEN");
    await c.close();
  });

  it("lets the owner review and forbids a tool or the submitter to review", async () => {
    const steward = await client(url, KEYS.steward);
    const other = await client(url, KEYS.steward2);
    const tool = await client(url, KEYS.codegraph);
    const submitted = await must<ToolOutputs["submit"]>(steward, "submit", {
      header: { graph: "anchors", ontology: "anchors@1.1.0", title: "A new application" },
      items: [
        {
          op: "upsert_node",
          key: "application:other",
          type: "application",
          attributes: { name: "Other" },
          evidence: [{ family: "human", target: { uri: "file:///itest/workshop" } }],
        },
      ],
    });
    const pending = await settled(steward, submitted.id);
    expect(pending.status).toBe("pending_review");
    expect(pending.review.reasons).toContain("always_review");
    const byTool = await call(tool, "review_submission", {
      submission_id: submitted.id,
      decision: "approve",
      comment: "tools never review",
      diff_hash: pending.diff_hash,
    });
    expect(byTool.ok).toBe(false);
    if (!byTool.ok) expect(byTool.error.code).toBe("FORBIDDEN");
    const bySubmitter = await call(steward, "review_submission", {
      submission_id: submitted.id,
      decision: "approve",
      comment: "my own",
      diff_hash: pending.diff_hash,
    });
    expect(bySubmitter.ok).toBe(false);
    if (!bySubmitter.ok) expect(bySubmitter.error.code).toBe("FORBIDDEN");
    await must(other, "review_submission", {
      submission_id: submitted.id,
      decision: "approve",
      comment: "checked",
      diff_hash: pending.diff_hash,
    });
    expect((await settled(steward, submitted.id)).status).toBe("applied");
    await steward.close();
    await other.close();
    await tool.close();
  });

  it("exports a graph, imports it into an empty instance with the same ids, and a second import changes nothing", async () => {
    const reader = await client(url, KEYS.reader);
    const nodesBefore = await elementIds(reader, "technical/demo", "node");
    const linksBefore = await elementIds(reader, "technical/demo", "link");
    await reader.close();
    expect(nodesBefore).toHaveLength(3);
    const file = join(dir, "technical-demo.ndjson.gz");
    const exported = await exportGraphs(
      { store: running.ctx.store, catalog: running.ctx.catalog, instance: cfg.instance },
      { graphs: ["technical/demo"] },
      file,
    );
    expect(exported.items).toBeGreaterThanOrEqual(6);

    await running.stop();
    await resetDb(store);
    cfg = { ...cfg, instance: "itest-b", dataDir: join(dir, "data-b") };
    await start(); // re-seeds the demo anchors

    const first = await importFile(file, { url, apiKey: KEYS.steward }, { dryRun: false });
    expect(first.map((s) => [s.graph_id, s.status])).toEqual([["technical/demo", "applied"]]);
    const c = await client(url, KEYS.reader);
    expect(await elementIds(c, "technical/demo", "node")).toEqual(nodesBefore);
    expect(await elementIds(c, "technical/demo", "link")).toEqual(linksBefore);
    const keep = await must<ToolOutputs["get_element"]>(c, "get_element", {
      ref: { key: "method:src/a.cpp#A::keep", graph: "technical/demo" },
    });
    expect(keep.origin.principal).toBe("codegraph-demo");
    expect(keep.origin.imported_from).toBe("itest-a");
    // The graph keeps the owner it had on the source instead of going to the importer's team (platform).
    const graph = await must<ToolOutputs["get_graph"]>(c, "get_graph", { graph_id: "technical/demo" });
    expect(graph.owner).toBe("team-demo");

    const second = await importFile(file, { url, apiKey: KEYS.steward }, { dryRun: false });
    expect(second.map((s) => s.status)).toEqual(["applied"]);
    const again = await must<ToolOutputs["get_submission"]>(c, "get_submission", {
      submission_id: second[0]?.id as string,
    });
    for (const counts of [again.diff?.totals.nodes, again.diff?.totals.links]) {
      expect(counts?.created).toBe(0);
      expect(counts?.updated).toBe(0);
      expect(counts?.retired).toBe(0);
      expect(counts?.revived).toBe(0);
    }
    await c.close();
  });

  it("doctor reports a node written outside a submission", async () => {
    expect((await doctor(store)).ok).toBe(true);
    const session = store.writer.session({ database: store.database });
    try {
      await session.run(
        "CREATE (:Node {id: 'n-intruder', graph_id: 'technical/demo', natural_key: 'intruder', type: 'method', retired: false})",
      );
    } finally {
      await session.close();
    }
    const report = await doctor(store);
    expect(report.ok).toBe(false);
    expect(
      report.findings.some((f) => f.includes("written outside an applied submission") && f.includes("n-intruder")),
    ).toBe(true);
    expect(report.findings.some((f) => f.includes("nodes without evidence"))).toBe(true);
  });
});
