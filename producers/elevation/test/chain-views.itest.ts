// Integration (lot L5 of docs/SOLO-BRIEF.md): the chain of the toy application against a real server on the test
// Neo4j. The graphs of test/chain-fixture.ts are submitted by the steward, the seed views by the steward and approved by
// the second one, then the chain producer reads the hub through the MCP with its own key, submits chain/toyapp, and the
// two chain views run on it: their plans pass the plan check on a real EXPLAIN, and their rows are the chain.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient, type McpCallClient, submitDelta, waitForSubmission } from "@kanopai/producer-functional";
import type { AttrValue, DeltaItem, ElementView, SubmissionHeader, ViewElementRef } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { serve } from "../../../server/src/mcp/index.ts";
import { resetDb, testStore, testStoreConfig } from "../../../server/test/neo4j/harness.ts";
import { chainScan, chainSettingsFromEnv } from "../src/chain.ts";
import { configFromEnv } from "../src/config.ts";
import { McpHub } from "../src/hub.ts";
import { DAT, DBT, detailJsp, EP, ORDERS, resourceCancel, serviceCancel, TT, toyChain, W } from "./chain-fixture.ts";
import { link, node } from "./fixture.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const KEYS = {
  KANOPAI_KEY_STEWARD: "itest-chain-steward",
  KANOPAI_KEY_STEWARD2: "itest-chain-steward2",
  KANOPAI_KEY_OPERATOR: "itest-chain-operator",
  KANOPAI_KEY_ELEVATION: "itest-chain-elevation",
  KANOPAI_KEY_READER: "itest-chain-reader",
};
const PRINCIPALS = `principals:
  - { id: steward, kind: person, team: platform, display_name: Steward, roles: [steward, importer], api_key_env: KANOPAI_KEY_STEWARD, write: { graphs: ["*"], anchors: ["*"] } }
  - { id: steward-2, kind: person, team: platform, display_name: Second steward, roles: [steward], api_key_env: KANOPAI_KEY_STEWARD2, write: { graphs: ["*"], anchors: ["*"] } }
  - { id: operator, kind: person, team: project, display_name: Operator, roles: [], api_key_env: KANOPAI_KEY_OPERATOR, write: { graphs: ["*"], anchors: ["*"] } }
  - { id: elevation, kind: tool, team: project, display_name: Elevation and chain, roles: [], api_key_env: KANOPAI_KEY_ELEVATION, evidence_families: [code, configuration, inference], write: { graphs: ["chain/*"], anchors: ["application:*"] }, acts_for: [operator, project] }
  - { id: reader, kind: tool, team: platform, display_name: Reader, roles: [], api_key_env: KANOPAI_KEY_READER, evidence_families: [inference], write: { graphs: [], anchors: [] } }
`;
const SEED = `title: Anchors of the chain itest
evidence_catalog:
  seed: { family: human, target: { uri: "file:///itest/chain-seed.yaml" } }
items:
  - { op: upsert_node, key: "application:toyapp", type: application, attributes: { name: Toy app }, evidence: [{ ref: seed }] }
  - { op: upsert_node, key: "repository:toyapp", type: repository, attributes: { name: toyapp }, evidence: [{ ref: seed }] }
  - { op: upsert_link, type: application_has_repository, source: { key: "application:toyapp" }, target: { key: "repository:toyapp" }, evidence: [{ ref: seed }] }
`;
const SCOPE = ["application:toyapp", "repository:toyapp"];

/** An entry point implemented by code that reaches no table (OrderService.cancel only calls the engine). */
const DELETE = node(W, "entry_point", "entry_point:DELETE:/ws/orders/{id}");

/** The required attributes the itest fills for each element type of the fixture (the unit tests do not need them). */
function nodeAttributes(n: ElementView): Record<string, AttrValue> {
  const a = n.attributes;
  if (n.graph_id === TT) return { ...a, language: "java", codegraph_id: n.natural_key } as Record<string, AttrValue>;
  if (n.type === "entry_point") {
    const [, method, url] = n.natural_key.split(":") as [string, string, string];
    return { kind: method === "ANY" ? "servlet" : "jaxrs_route", url, http_method: method, declared_in: "web.xml" };
  }
  if (n.type === "template")
    return { path: n.natural_key.slice("template:".length), engine: "jsp", role: "page", content_hash: "x" };
  const name = n.natural_key.slice(n.natural_key.indexOf(":") + 1);
  if (n.type === "procedure" || n.type === "function")
    return { name, qualified_name: name, visibility: name.includes(".") ? "public" : "standalone" };
  return { name };
}

function linkAttributes(l: ElementView): Record<string, AttrValue> {
  if (l.graph_id === TT) return { occurrences: 1, strong_occurrences: 1 };
  if (l.type === "calls_ajax") return { occurrences: 1, mechanisms: ["jquery"] };
  return l.attributes;
}

const ref = (e: { natural_key: string; graph_id: string }, graph: string) =>
  e.graph_id === graph ? { key: e.natural_key } : { key: e.natural_key, graph: e.graph_id };

function deltaOf(graph: string, ontology: string, nodes: ElementView[], links: ElementView[]) {
  const header: SubmissionHeader = {
    graph,
    ontology,
    title: `chain itest: ${graph}`,
    scope: SCOPE,
    replace_scope: "graph",
    evidence_catalog: { run: { family: "human", target: { uri: "file:///itest/chain" } } },
  };
  const items: DeltaItem[] = [
    ...nodes
      .filter((n) => n.graph_id === graph)
      .map((n) => ({
        op: "upsert_node",
        key: n.natural_key,
        type: n.type,
        attributes: nodeAttributes(n),
        evidence: [{ ref: "run" }],
      })),
    ...links
      .filter((l) => l.graph_id === graph)
      .map((l) => ({
        op: "upsert_link",
        type: l.type,
        source: ref(l.source as ElementView, graph),
        target: ref(l.target as ElementView, graph),
        attributes: linkAttributes(l),
        // The status of OrderResource.status is a guess: a document evidence caps it at hypothesis.
        evidence:
          l.status === "hypothesis"
            ? [{ family: "document", target: { uri: "file:///itest/guess" }, note: "matched by name" }]
            : [{ ref: "run" }],
      })),
  ] as DeltaItem[];
  return { header, items };
}

describe("the chain of the toy application on a real server", () => {
  let tmp: string;
  let stop: (() => Promise<void>) | null = null;
  let url: string;
  const saved: Record<string, string | undefined> = {};
  const clients: McpCallClient[] = [];

  async function client(key: string): Promise<McpCallClient> {
    const c = await createClient(url, key);
    clients.push(c);
    return c;
  }

  async function submit(key: string, header: SubmissionHeader, items: readonly DeltaItem[]) {
    const c = await client(key);
    const closed = await submitDelta(c, header, items, 500, () => {});
    return waitForSubmission(c, closed.id, 300, 0.5);
  }

  async function runView(view: string, parameters: Record<string, string>) {
    const c = await client(KEYS.KANOPAI_KEY_READER);
    return (await c.call("run_view", { view, parameters })) as {
      columns: string[];
      rows: (ViewElementRef | string | number | null | unknown[])[][];
    };
  }

  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), "kanopai-chain-itest-"));
    const store = await testStore();
    try {
      await resetDb(store);
    } finally {
      await store.close();
    }
    for (const [k, v] of Object.entries(KEYS)) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    writeFileSync(join(tmp, "principals.yaml"), PRINCIPALS);
    writeFileSync(join(tmp, "seed.yaml"), SEED);
    const started = await serve({
      port: 0,
      instance: "itest",
      readLayerUrl: testStoreConfig().uri,
      readerUser: testStoreConfig().readerUser,
      version: "itest",
      catalogDir: join(ROOT, "catalog"),
      dataDir: join(tmp, "data"),
      principalsFile: join(tmp, "principals.yaml"),
      audiencesFile: join(ROOT, "compose", "config", "audiences.yaml"),
      seedFile: join(tmp, "seed.yaml"),
      seedPrincipal: "steward",
      seedReviewer: "steward-2",
      store: testStoreConfig(),
    });
    stop = started.stop;
    url = `http://127.0.0.1:${(started.server.address() as AddressInfo).port}/mcp`;
    await started.ctx.submissions.idle();

    const t = toyChain();
    // Only what the itest needs: no columns, no audit schema, no dispatch entry point.
    const nodes = [
      ...t.nodes.filter(
        (n) => n.type !== "column" && n.graph_id !== "database/toyapp-audit" && !n.natural_key.includes("?"),
      ),
      DELETE,
    ];
    const keep = new Set(nodes.map((n) => `${n.graph_id}::${n.natural_key}`));
    const links = [
      ...t.links.filter(
        (l) =>
          keep.has(`${l.source?.graph_id}::${l.source?.natural_key}`) &&
          keep.has(`${l.target?.graph_id}::${l.target?.natural_key}`),
      ),
      link(W, "code_implements", serviceCancel, DELETE),
    ];
    for (const [graph, ontology] of [
      [DBT, "database@1.1.0"],
      [TT, "technical@1.0.0"],
      [W, "web_ui@1.2.0"],
      [DAT, "data_access@1.3.0"],
    ] as const) {
      const d = deltaOf(graph, ontology, nodes, links);
      const s = await submit(KEYS.KANOPAI_KEY_STEWARD, d.header, d.items);
      expect(s.status, `${graph}: ${JSON.stringify(s.diff?.validation ?? s.failure)}`).toBe("applied");
    }
    const seedLines = readFileSync(join(ROOT, "compose", "config", "seed-views.ndjson"), "utf8")
      .split("\n")
      .filter((l) => l.trim() !== "")
      .map((l) => JSON.parse(l));
    const views = await submit(KEYS.KANOPAI_KEY_STEWARD, seedLines[0].header, seedLines.slice(1));
    expect(views.status).toBe("pending_review");
    const reviewer = await client(KEYS.KANOPAI_KEY_STEWARD2);
    await reviewer.call("review_submission", {
      submission_id: views.id,
      decision: "approve",
      comment: "seed views",
      diff_hash: views.diff_hash ?? "",
    });
    expect((await waitForSubmission(reviewer, views.id, 300, 0.5)).status).toBe("applied");
  }, 600_000);

  afterAll(async () => {
    for (const c of clients) await c.close().catch(() => {});
    await stop?.();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(tmp, { recursive: true, force: true });
  });

  const env = { APP: "toyapp", KANOPAI_API_KEY: KEYS.KANOPAI_KEY_ELEVATION, ON_BEHALF_OF: "operator" };

  it("writes chain/toyapp through the MCP with the elevation's key, and a second run changes nothing", async () => {
    const c = await client(KEYS.KANOPAI_KEY_ELEVATION);
    const config = configFromEnv({ ...env, KANOPAI_MCP_URL: url });
    const r = await chainScan(new McpHub(c), config, chainSettingsFromEnv(env, "toyapp"));
    expect(r.report.by_outcome).toEqual({ complete: 3, no_code: 1, no_data: 1, code_elsewhere: 0, not_read: 0 });
    const applied = await submit(KEYS.KANOPAI_KEY_ELEVATION, r.header, r.items);
    expect(applied.status, `${applied.error_count} errors, ${JSON.stringify(applied.review)}`).toBe("applied");
    const again = await chainScan(new McpHub(c), config, chainSettingsFromEnv(env, "toyapp"));
    const second = await submit(KEYS.KANOPAI_KEY_ELEVATION, again.header, again.items);
    expect(second.status).toBe("applied");
    expect(second.diff?.totals.links).toMatchObject({ created: 0, retired: 0 });
  });

  it("view:entry_point_chain gives the chain of each entry point, the breaks, and the chain of a screen", async () => {
    const out = await runView("view:entry_point_chain", { application: "application:toyapp" });
    const col = (name: string) => out.columns.indexOf(name);
    const rows = out.rows.map((r) => ({
      entry: (r[col("entry_point")] as ViewElementRef).natural_key,
      data: (r[col("data")] as ViewElementRef | null)?.natural_key ?? null,
      reaches: r[col("reaches")] as ViewElementRef | null,
      hops: r[col("hops")],
      brk: r[col("break")],
    }));
    expect(rows.map((r) => [r.entry, r.data, r.hops, r.brk])).toEqual([
      [EP.home.natural_key, null, null, "no_code"],
      [EP.servlet.natural_key, ORDERS.natural_key, 5, null],
      [DELETE.natural_key, null, null, "no_data"],
      [EP.status.natural_key, ORDERS.natural_key, 5, null],
      [EP.cancel.natural_key, ORDERS.natural_key, 5, null],
    ]);
    expect(rows.find((r) => r.entry === EP.cancel.natural_key)?.reaches?.status).toBe("asserted");
    expect(rows.find((r) => r.entry === EP.status.natural_key)?.reaches?.status).toBe("hypothesis");
    const screen = await runView("view:entry_point_chain", {
      application: "application:toyapp",
      element: detailJsp.natural_key,
    });
    expect(screen.rows).toHaveLength(1);
    expect(((screen.rows[0] ?? [])[screen.columns.indexOf("screen")] as ViewElementRef).natural_key).toBe(
      detailJsp.natural_key,
    );
    expect(screen.rows[0]?.[screen.columns.indexOf("path")]).toEqual([
      EP.cancel.natural_key,
      resourceCancel.natural_key,
      "method:src/main/java/com/toyapp/service/OrderService.java#com.toyapp.service::OrderService::find",
      "method:src/main/java/com/toyapp/dao/OrderDao.java#com.toyapp.dao::OrderDao::find",
      "class:src/main/java/com/toyapp/model/Order.java#com.toyapp.model::Order",
      ORDERS.natural_key,
    ]);
  });

  it("view:chain_coverage counts reaches_data as the chain writes it in chain/toyapp", async () => {
    const out = await runView("view:chain_coverage", { application: "application:toyapp" });
    const col = (name: string) => out.columns.indexOf(name);
    const row = out.rows.find((r) => r[col("link")] === "entry_point_to_data");
    expect([row?.[col("total")], row?.[col("linked")]]).toEqual([5, 3]);
  });

  it("view:table_writers gives the entry points and screens that reach a table", async () => {
    const out = await runView("view:table_writers", { application: "application:toyapp", table: "ORDERS" });
    const col = (name: string) => out.columns.indexOf(name);
    expect(out.rows.map((r) => (r[col("entry_point")] as ViewElementRef).natural_key).sort()).toEqual(
      [EP.cancel.natural_key, EP.servlet.natural_key, EP.status.natural_key].sort(),
    );
    const cancel = out.rows.find(
      (r) => (r[col("entry_point")] as ViewElementRef).natural_key === EP.cancel.natural_key,
    );
    expect(((cancel ?? [])[col("screens")] as ViewElementRef[]).map((s) => s.natural_key)).toEqual([
      detailJsp.natural_key,
    ]);
    const servletRow = out.rows.find(
      (r) => (r[col("entry_point")] as ViewElementRef).natural_key === EP.servlet.natural_key,
    );
    expect(servletRow?.[col("operations")]).toEqual(["select"]);
    expect(servletRow?.[col("writes")]).toBe(false);
    // The same on every row: what a reader compares with the rows received to know whether the list is cut.
    expect(out.rows.map((r) => [r[col("total")], r[col("total_writers")]])).toEqual([
      [3, 0],
      [3, 0],
      [3, 0],
    ]);
  });
});
