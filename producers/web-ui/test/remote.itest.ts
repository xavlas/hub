// calls_remote against a real Neo4j: a platform and its two parts declared as the launcher's --own-repo does, the entry
// points of web_ui/toyapp with the code that implements them, the code graph of the front, then web_ui/toyfront as the
// reader writes it. The kernel applies the cross-graph links to the other part's entry points, and keeps the unmatched
// calls as declared gaps; view:chain_coverage and view:code_reach_up see the links as written.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TechFile } from "@kanopai/producer-data-access/hub";
import type { DeltaItem, Principal, SubmissionHeader, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ownRepositoryPartItems } from "../../../scripts/package/template/bin/kanopai.ts";
import { LIMITS } from "../../../server/src/contract/index.ts";
import { planViolations, storeViewExecutor } from "../../../server/src/read/run-view.ts";
import { type LayerValue, runRead, type Store } from "../../../server/src/store/index.ts";
import { resetDb, testStore } from "../../../server/test/neo4j/harness.ts";
import { anchorItems, P, registry, service } from "../../../server/test/submission/helpers.ts";
import { configFromEnv } from "../src/config.ts";
import { buildHeader, buildItems } from "../src/delta.ts";
import { scanCodebase } from "../src/scan.ts";
import { FRONT_GRAPH, frontTechnicalFiles, parseFront, toyRemoteEntries } from "./toy-front.ts";
import { TOY_ROOT, toyTechnical, toyTechnicalFiles } from "./toy-technical.ts";

const VIEWS = Object.fromEntries(
  readFileSync(new URL("../../../compose/config/seed-views.ndjson", import.meta.url), "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .slice(1)
    .map((l) => JSON.parse(l) as { key: string; attributes: { cypher: string } })
    .map((v) => [v.key, v.attributes.cypher]),
);

const READER: Principal = {
  id: "web-ui",
  kind: "tool",
  team: "project",
  roles: [],
  evidence_families: ["tool", "inference"],
  write: { graphs: ["web_ui/*", "technical/*"], anchors: ["*"] },
  acts_for: ["operator"],
};

let store: Store;
let dir: string;

beforeAll(async () => {
  store = await testStore();
  await resetDb(store);
  dir = mkdtempSync(join(tmpdir(), "web-ui-remote-itest-"));
});

afterAll(async () => {
  await store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A code graph as the CodeGraph producer would submit it: files and their symbols. */
function technicalDelta(
  graph: string,
  app: string,
  files: Record<string, Omit<TechFile, "key">>,
  kinds: readonly string[],
): { header: SubmissionHeader; items: DeltaItem[] } {
  const items: DeltaItem[] = [];
  for (const [path, f] of Object.entries(files)) {
    const language = path.endsWith(".java") ? "java" : "typescript";
    items.push({
      op: "upsert_node",
      key: `file:${path}`,
      type: "file",
      attributes: { path, language, content_hash: `sha-${path}` },
      evidence: [{ ref: "run" }],
    });
    for (const s of f.symbols.filter((x) => kinds.includes(x.type))) {
      items.push({
        op: "upsert_node",
        key: s.key,
        type: s.type,
        attributes: {
          name: s.name,
          qualified_name: s.qualifiedName,
          file_path: path,
          language,
          start_line: s.startLine,
          end_line: s.endLine,
          codegraph_id: `${s.type}:${path}:${s.qualifiedName}:${s.startLine}`,
        },
        evidence: [{ ref: "run" }],
      });
    }
  }
  return {
    header: {
      graph,
      ontology: "technical@1.0.0",
      title: `Code of ${app}`,
      scope: [`application:${app}`, `repository:${app}`],
      perimeter: { covers: `the whole ${app}`, coverage: "complete" },
      replace_scope: "graph",
      tool: { name: "codegraph", version: "1.6.2" },
      evidence_catalog: { run: { family: "tool", target: { uri: `codegraph://${app}/run` } } },
    },
    items,
  };
}

describe("calls_remote between two parts of one application", () => {
  it("links the front's calls to the entry points of the other part, and keeps the others as gaps", async () => {
    const svc = await service(store, { principals: registry([...Object.values(P), READER]) });
    const seed = [{ ref: "seed" }];
    const anchors = await svc.submit(
      P.steward,
      {
        graph: "anchors",
        ontology: "anchors@1.1.0",
        title: "A platform and two parts with their own repositories",
        scope: [],
        evidence_catalog: { seed: { family: "human", target: { uri: "kanopai:launcher/app-add" } } },
      },
      [
        ...anchorItems("shop"),
        ...(ownRepositoryPartItems("toyapp", "shop", { app: false, repo: false }, seed) as DeltaItem[]),
        ...(ownRepositoryPartItems("toyfront", "shop", { app: false, repo: false }, seed) as DeltaItem[]),
      ],
    );
    await svc.review(P.steward2, anchors.id, "approve", "the parts we listed", anchors.diff_hash ?? "");
    await svc.idle();
    expect((await svc.get(anchors.id)).status).toBe("applied");

    // The code graph of the order application, so that view:code_reach_up can start from the code of an entry point.
    const toyTech = technicalDelta("technical/toyapp", "toyapp", toyTechnicalFiles(), [
      "class",
      "interface",
      "enum",
      "method",
      "route",
    ]);
    const tt = await svc.submit(READER, toyTech.header, toyTech.items);
    await svc.idle();
    expect((await svc.get(tt.id)).status, JSON.stringify((await svc.get(tt.id)).failure ?? "")).toBe("applied");

    // The entry points of the order application, as its reader writes them.
    const c = configFromEnv({ APP: "toyapp", CODEBASE: TOY_ROOT, OPENAPI_CONTRACTS: "**/openapi/*.json" });
    const scan = await scanCodebase({ ...c, technical: toyTechnical() });
    const entries = buildItems(
      {
        templates: [],
        entries: scan.entries,
        findings: scan.findings.filter((f) => f.type === "code_implements"),
      },
      "technical/toyapp",
    ).items;
    const toyHeader = buildHeader({
      app: "toyapp",
      repo: "toyapp",
      technicalGraph: "technical/toyapp",
      ontology: "web_ui@1.3.0",
      runId: "itest",
      rev: "sha256:itest",
      stats: scan.stats,
      webappRoots: scan.webappRoots,
      onBehalfOf: null,
    });
    const toy = await svc.submit(READER, toyHeader, entries);
    await svc.idle();
    expect((await svc.get(toy.id)).status).toBe("applied");

    const tech = technicalDelta(FRONT_GRAPH, "toyfront", frontTechnicalFiles(), ["method", "function"]);
    const t = await svc.submit(READER, tech.header, tech.items);
    await svc.idle();
    expect((await svc.get(t.id)).status).toBe("applied");

    const front = await parseFront(dir, { REMOTE_GRAPHS: "web_ui/toyapp=/toyapp" }, await toyRemoteEntries());
    const f = await svc.submit(READER, front.header, front.items);
    await svc.idle();
    expect((await svc.get(f.id)).status).toBe("applied");

    const rows = await runRead(
      store,
      "kernel",
      "MATCH (s:Node)-[r]->(t:Node) WHERE r.graph_id = 'web_ui/toyfront' AND r.link_type = 'calls_remote' " +
        "RETURN s.natural_key AS source, t.graph_id AS graph, t.natural_key AS target, r.status AS status, " +
        "r.link_state AS state ORDER BY source, target",
      {},
    );
    const links = rows;
    expect(links).toHaveLength(10);
    const linked = links.filter((l) => l.graph === "web_ui/toyapp");
    expect(linked.map((l) => l.target).sort()).toEqual([
      "entry_point:ANY:/customer.do?command=edit",
      "entry_point:ANY:/order.do?task=save",
      "entry_point:GET:/ws/orders/{id}/status",
      "entry_point:GET:/ws/orders/{id}/status",
      "entry_point:GET:/ws/rest/customers/{id}",
      "entry_point:POST:/ws/orders/{id}/cancel",
      "entry_point:POST:/ws/orders/{id}/cancel",
    ]);
    expect(new Set(linked.map((l) => l.status))).toEqual(new Set(["asserted", "hypothesis"]));
    const gaps = links.filter((l) => l.graph === "web_ui/toyfront");
    expect(gaps).toHaveLength(3);
    expect(new Set(gaps.map((l) => l.status))).toEqual(new Set(["gap"]));
    const unresolved = front.items.filter(
      (i): i is UpsertNodeItem => i.op === "upsert_node" && i.type === "unresolved_reference",
    );
    expect(unresolved).toHaveLength(3);

    // The seed views see calls_remote as the reader writes it (in web_ui/<caller>, from the caller's code).
    const coverage = await view("view:chain_coverage", { application: "application:toyapp", prefixes: null });
    const called = coverage.find((r) => r.link === "entry_point_called");
    expect(called).toMatchObject({ linked: 5 });
    const implementer = await runRead(
      store,
      "kernel",
      "MATCH (m:Node)-[r]->(e:Node) WHERE r.graph_id = 'web_ui/toyapp' AND r.link_type = 'code_implements' " +
        "AND e.natural_key = 'entry_point:POST:/ws/orders/{id}/cancel' AND m.type = 'method' " +
        "RETURN m.natural_key AS key ORDER BY key LIMIT 1",
      {},
    );
    expect(implementer).toHaveLength(1);
    const up = await view("view:code_reach_up", { application: "application:shop", element: implementer[0]?.key });
    const remote = up.filter((r) => r.via === "calls_remote");
    expect(remote.length).toBeGreaterThan(0);
    expect(new Set(remote.map((r) => r.graph))).toEqual(new Set(["technical/toyfront"]));
  });
});

/** A seed view of compose/config/seed-views.ndjson, through the plan check of run_view, on the reader account. */
async function view(key: string, params: Record<string, unknown>): Promise<Record<string, LayerValue>[]> {
  const cypher = VIEWS[key] as string;
  expect(cypher, key).toBeDefined();
  const executor = storeViewExecutor(store);
  const plan = await executor.explain(cypher, params);
  expect(plan, key).not.toBeNull();
  expect(planViolations(plan as NonNullable<typeof plan>), key).toEqual([]);
  const out = await executor.run(cypher, params, { timeoutMs: LIMITS.viewTimeoutMs, skip: 0, take: 1000 });
  return out.rows.map((r) => Object.fromEntries(out.columns.map((c, i) => [c, r[i] as LayerValue])));
}
