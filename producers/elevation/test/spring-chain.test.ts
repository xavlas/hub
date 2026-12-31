// From an HTTP entry point of a Spring Boot service to the table it reads or writes, end to end without a hub: the
// shop of producers/data-access/test/spring-shop (controller, service interface and its implementation, repositories,
// entities) read by the real web_ui reader and the real data-access scanner, its technical graph as CodeGraph makes
// it, all loaded in an in-memory hub, then the chain. Also: the gateway routes and the batch start points the two other
// readers of lot 2 add, and a hub without them.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, ElementView, Principal, SubmissionHeader } from "@kanopai/server/contract";
import { afterAll, describe, expect, it } from "vitest";
import { catalogFromFiles, checkEndpoint, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import { DatabaseIndex, type DbNode } from "../../data-access/src/hub.ts";
import { scanToDelta } from "../../data-access/src/pipeline.ts";
import {
  S,
  SHOP_CALLS,
  SHOP_ROOT,
  SHOP_TECHNICAL_GRAPH,
  shopTechnical,
  shopTechnicalFiles,
} from "../../data-access/test/spring-shop.ts";
import { configFromEnv as webUiConfig } from "../../web-ui/src/config.ts";
import { parseToDelta } from "../../web-ui/src/pipeline.ts";
import { type ChainResult, chainScan, chainSettingsFromEnv, shortName } from "../src/chain.ts";
import { configFromEnv } from "../src/config.ts";
import { type MemoryGraph, MemoryHub } from "../src/hub.ts";
import { link as fixtureLink, node } from "./fixture.ts";

const T = SHOP_TECHNICAL_GRAPH;
const W = "web_ui/shop";
const DA = "data_access/shop";
const DB = "database/shop";
const BATCH = "batch/shop";
const NOW = new Date("2026-12-17T10:00:00Z");
const dir = mkdtempSync(join(tmpdir(), "spring-chain-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Every node built for one hub, by graph and key, so that a link names its ends by key. */
let built = new Map<string, ElementView>();
function keyed(n: ElementView): ElementView {
  built.set(`${n.graph_id}\u0000${n.natural_key}`, n);
  return n;
}
function end(graph: string, key: string): ElementView {
  return built.get(`${graph}\u0000${key}`) ?? keyed(node(graph, "unknown", key));
}
function link(
  graph: string,
  type: string,
  sg: string,
  sk: string,
  tg: string,
  tk: string,
  attributes: Record<string, unknown> = {},
  status: "asserted" | "hypothesis" | "gap" = "asserted",
): ElementView {
  return fixtureLink(graph, type, end(sg, sk), end(tg, tk), attributes as never, status);
}

async function readDelta(file: string): Promise<{ header: SubmissionHeader; items: DeltaItem[] }> {
  const lines = readFileSync(file, "utf8").trim().split("\n");
  const header = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
  return { header, items: lines.slice(1).map((l) => JSON.parse(l) as DeltaItem) };
}

/** The technical graph: the symbols of the files with their containment, and the calls of SHOP_CALLS. */
function technicalElements(): { nodes: ElementView[]; links: ElementView[] } {
  const nodes: ElementView[] = [];
  const links: ElementView[] = [];
  const contains: [string, string][] = [];
  for (const [path, f] of Object.entries(shopTechnicalFiles())) {
    nodes.push(keyed(node(T, "file", `file:${path}`, { path })));
    const types = f.symbols.filter((s) => s.type === "class" || s.type === "interface");
    for (const s of f.symbols) {
      nodes.push(
        keyed(
          node(T, s.type, s.key, {
            name: s.name,
            qualified_name: s.qualifiedName,
            file_path: path,
            start_line: s.startLine,
            end_line: s.endLine,
          }),
        ),
      );
      const parent = types.find((t) => t !== s && s.qualifiedName.startsWith(`${t.qualifiedName}::`));
      contains.push([parent ? parent.key : `file:${path}`, s.key]);
    }
  }
  for (const [a, b] of contains) links.push(link(T, "contains", T, a, T, b));
  for (const c of SHOP_CALLS) {
    if (c.type === "unresolved_calls")
      nodes.push(keyed(node(T, "unresolved_reference", c.target, { reference_name: c.target.slice(11) }, "gap")));
    links.push(link(T, c.type, T, c.source, T, c.target, {}, c.type === "unresolved_calls" ? "gap" : "asserted"));
  }
  return { nodes, links };
}

/** A delta as the hub would hold it once applied: nodes of the graph, links to them or to the technical graph. */
function applied(graph: string, items: readonly DeltaItem[]): { nodes: ElementView[]; links: ElementView[] } {
  const nodes: ElementView[] = [];
  const links: ElementView[] = [];
  for (const i of items) {
    if (i.op !== "upsert_node") continue;
    nodes.push(keyed(node(graph, i.type, i.key, (i.attributes ?? {}) as never, i.gap ? "gap" : "asserted")));
  }
  for (const i of items) {
    if (i.op !== "upsert_link") continue;
    const src = i.source as { key: string; graph?: string };
    const tgt = i.target as { key: string; graph?: string };
    const inference = (i.evidence ?? []).some((e) => (e as { family?: string }).family === "inference");
    links.push(
      link(
        graph,
        i.type,
        src.graph ?? graph,
        src.key,
        tgt.graph ?? graph,
        tgt.key,
        i.attributes ?? {},
        i.gap ? "gap" : inference ? "hypothesis" : "asserted",
      ),
    );
  }
  return { nodes, links };
}

const DB_NODES: DbNode[] = [
  { graph: DB, key: "table:ORDERS", type: "table", gap: false, attributes: {} },
  { graph: DB, key: "column:ORDERS.ACCOUNT_ID", type: "column", gap: false, attributes: {} },
  { graph: DB, key: "column:ORDERS.STATUS", type: "column", gap: false, attributes: {} },
  { graph: DB, key: "table:AUDIT_ENTRY", type: "table", gap: false, attributes: {} },
];

interface Shop {
  hub: MemoryHub;
  dataAccess: { header: SubmissionHeader; items: DeltaItem[] };
  webUi: { header: SubmissionHeader; items: DeltaItem[] };
}

async function shop(opts: {
  ddl: boolean;
  extra?: () => { nodes: ElementView[]; links: ElementView[] };
  batch?: boolean;
  graphs?: Record<string, MemoryGraph>;
}) {
  built = new Map();
  const tag = `${opts.ddl ? "ddl" : "noddl"}-${Math.random().toString(36).slice(2)}`;
  const da = await scanToDelta({
    app: "shop",
    repo: "shop",
    codebase: SHOP_ROOT,
    exclude: [],
    owner: "",
    technical: shopTechnical(),
    database: opts.ddl ? new DatabaseIndex(DB, DB_NODES) : new DatabaseIndex([], []),
    deltaFile: join(dir, `da-${tag}.ndjson`),
    onBehalfOf: null,
    profile: "java",
    now: NOW,
  });
  const wc = webUiConfig({ APP: "shop", CODEBASE: SHOP_ROOT, DELTA_FILE: join(dir, `web-${tag}.ndjson`) });
  const wu = await parseToDelta({ ...wc, technical: shopTechnical(), now: NOW });
  const dataAccess = await readDelta(da.deltaFile);
  const webUi = await readDelta(wu.deltaFile);
  const tech = technicalElements();
  const d = applied(DA, dataAccess.items);
  const w = applied(W, webUi.items);
  const db = opts.ddl ? DB_NODES.map((n) => keyed(node(DB, n.type, n.key))) : [];
  const extra = opts.extra?.() ?? { nodes: [], links: [] };
  const graphs: Record<string, MemoryGraph> = {
    [T]: { ontology: "technical@1.1.0", version: 1 },
    [W]: { ontology: webUi.header.ontology, version: 1 },
    [DA]: { ontology: dataAccess.header.ontology, version: 1 },
    ...(opts.ddl ? { [DB]: { ontology: "database@1.0.0", version: 1, scope: ["application:shop"] } } : {}),
    ...(opts.batch ? { [BATCH]: { ontology: "batch@1.0.0", version: 1 } } : {}),
    ...opts.graphs,
  };
  const hub = new MemoryHub(
    [...tech.nodes, ...d.nodes, ...w.nodes, ...db, ...extra.nodes],
    [...tech.links, ...d.links, ...w.links, ...extra.links],
    graphs,
  );
  return { hub, dataAccess, webUi } satisfies Shop;
}

async function chain(hub: MemoryHub): Promise<ChainResult> {
  const env = { APP: "shop", KANOPAI_API_KEY: "k" };
  return chainScan(
    hub,
    configFromEnv(env),
    chainSettingsFromEnv(env, "shop"),
    () => {},
    () => NOW,
  );
}

type Out = { entry: string; table: string; operations: string[]; via: string[]; weak: boolean; hops: number };

function reaches(r: ChainResult): Out[] {
  return r.items
    .filter((i) => i.op === "upsert_link")
    .map((i) => {
      const l = i as unknown as {
        source: { key: string };
        target: { key: string };
        attributes: { operations: string[]; via: string[]; hops: number };
        evidence: { family: string }[];
      };
      return {
        entry: shortName(l.source.key),
        table: l.target.key,
        operations: l.attributes.operations,
        via: l.attributes.via,
        weak: l.evidence[0]?.family === "inference",
        hops: l.attributes.hops,
      };
    });
}

const ENTRY = (method: string, path: string) => `entry_point:${method}:/orders${path}`;

describe("a Spring Boot service: from the entry point to the table", () => {
  it("reads the entry points and the repositories the chain needs", async () => {
    const s = await shop({ ddl: false });
    expect(s.dataAccess.header.ontology).toBe("data_access@1.4.0");
    const entries = s.webUi.items
      .filter((i) => i.op === "upsert_node" && i.type === "entry_point")
      .map((i) => (i as { key: string }).key);
    expect(entries).toEqual(
      expect.arrayContaining([
        ENTRY("GET", "/{id}"),
        ENTRY("POST", ""),
        ENTRY("GET", "/account/{accountId}"),
        ENTRY("DELETE", "/{id}"),
      ]),
    );
  });

  it("says which table each entry point reads or writes, without DDL (the table keeps the code's name)", async () => {
    const r = await chain((await shop({ ddl: false })).hub);
    expect(r.header.ontology).toBe("chain@1.1.0");
    const out = reaches(r).map(
      (o) => `${o.entry} -> ${o.table} ${o.operations.join(",")}${o.weak ? " (hypothesis)" : ""}`,
    );
    expect(out).toEqual([
      "DELETE:/orders/{id} -> unresolved:AUDIT_ENTRY insert,update (hypothesis)",
      "DELETE:/orders/{id} -> unresolved:ORDERS delete",
      "GET:/orders/account/{accountId} -> unresolved:ORDERS select",
      "GET:/orders/{id} -> unresolved:ORDERS select",
      "POST:/orders -> unresolved:ORDERS insert,update",
    ]);
    const get = reaches(r).find((o) => o.entry === "GET:/orders/{id}") as Out;
    // Controller -> interface method -> its implementation -> the repository it calls -> its entity -> the table.
    expect(get.via).toEqual([
      "code_implements",
      "calls",
      "implemented_by",
      "calls_repository",
      "manages_entity",
      "row_mapping",
    ]);
    const byAccount = reaches(r).find((o) => o.entry === "GET:/orders/account/{accountId}") as Out;
    expect(byAccount.via).toEqual(["code_implements", "calls", "implemented_by", "calls", "embedded_sql"]);
    expect(r.report.by_outcome).toMatchObject({ complete: 4, no_data: 0 });
  });

  it("reaches the tables of the database graph when the DDL is read", async () => {
    const r = await chain((await shop({ ddl: true })).hub);
    expect(r.header.ontology).toBe("chain@1.0.0");
    expect(reaches(r).map((o) => `${o.entry} -> ${o.table} ${o.operations.join(",")}`)).toEqual([
      "DELETE:/orders/{id} -> table:AUDIT_ENTRY insert,update",
      "DELETE:/orders/{id} -> table:ORDERS delete",
      "GET:/orders/account/{accountId} -> table:ORDERS select",
      "GET:/orders/{id} -> table:ORDERS select",
      "POST:/orders -> table:ORDERS insert,update",
    ]);
  });

  it("follows a gateway route, starts from a scheduled job and crosses a queue to its consumer", async () => {
    const route = "entry_point:ANY:/api/orders/**";
    const start =
      "start_point:schedule:src/main/java/shop/service/OrderServiceImpl.java#shop.service::OrderServiceImpl::cancel";
    const cancel = S("service/OrderServiceImpl", "OrderServiceImpl::cancel");
    const create = S("service/OrderServiceImpl", "OrderServiceImpl::create");
    const consumer = "start_point:queue:src/main/java/shop/service/OrderServiceImpl.java#OrderServiceImpl.cancel";
    const channel = "channel:rabbitmq:order.cancel";
    // The names of web_ui 1.4.0 (feat/l2-web) and batch 1.0.0 (feat/l2-batch).
    const extra = () => ({
      nodes: [
        keyed(node(W, "entry_point", route, { kind: "gateway_route" })),
        keyed(node(BATCH, "start_point", start, { trigger: "schedule" })),
        keyed(node(BATCH, "start_point", consumer, { trigger: "queue" })),
        keyed(node(BATCH, "channel", channel, { name: "order.cancel", broker: "rabbitmq", kind: "queue" })),
      ],
      links: [
        link(W, "routes_to", W, route, W, ENTRY("GET", "/{id}")),
        link(BATCH, "code_implements", T, cancel, BATCH, start),
        link(BATCH, "code_implements", T, cancel, BATCH, consumer),
        link(BATCH, "publishes_to", T, create, BATCH, channel),
        link(BATCH, "listens_to", BATCH, consumer, BATCH, channel),
      ],
    });
    const r = await chain((await shop({ ddl: false, extra, batch: true })).hub);
    const out = reaches(r);
    const viaRoute = out.find((o) => o.entry === shortName(route) && o.table === "unresolved:ORDERS") as Out;
    expect(viaRoute.via.slice(0, 2)).toEqual(["routes_to", "code_implements"]);
    expect(viaRoute.operations).toEqual(["select"]);
    const fromStart = out
      .filter((o) => o.entry === shortName(start))
      .map((o) => `${o.table} ${o.operations.join(",")}`);
    expect(fromStart).toEqual(["unresolved:AUDIT_ENTRY insert,update", "unresolved:ORDERS delete"]);
    const post = out.filter((o) => o.entry === "POST:/orders").map((o) => `${o.table} ${o.operations.join(",")}`);
    expect(post).toEqual(["unresolved:AUDIT_ENTRY insert,update", "unresolved:ORDERS delete,insert,update"]);
    const queued = out.find((o) => o.entry === "POST:/orders" && o.table === "unresolved:AUDIT_ENTRY") as Out;
    expect(queued.via.slice(0, 5)).toEqual([
      "code_implements",
      "calls",
      "implemented_by",
      "publishes_to",
      "listens_to",
    ]);
    expect(r.items.find((i) => i.op === "upsert_link" && (i.source as { key: string }).key === start)).toMatchObject({
      source: { key: start, graph: BATCH },
    });
  });

  it("follows an OFBiz job through the service it runs to the method that implements the service", async () => {
    const TE = "transaction_engine/shop";
    const job = "start_point:job:data/ShopJobs.xml#cancelStaleOrders";
    const service = "transaction:cancelOrder";
    const cls = S("service/OrderServiceImpl", "OrderServiceImpl", "class");
    const cancel = S("service/OrderServiceImpl", "OrderServiceImpl::cancel");
    const extra = () => ({
      nodes: [
        keyed(node(BATCH, "start_point", job, { trigger: "job" })),
        keyed(node(TE, "transaction", service, { code: "cancelOrder" })),
      ],
      links: [
        link(BATCH, "code_implements", TE, service, BATCH, job),
        link(TE, "code_implements", T, cls, TE, service, { method: "cancel", method_key: cancel }),
      ],
    });
    const te = { [TE]: { ontology: "transaction_engine@1.0.0", version: 1 } };
    const r = await chain((await shop({ ddl: false, extra, batch: true, graphs: te })).hub);
    const out = reaches(r).filter((o) => o.entry === shortName(job));
    expect(out.map((o) => `${o.table} ${o.operations.join(",")} ${o.weak ? "weak" : "strong"}`)).toEqual([
      "unresolved:AUDIT_ENTRY insert,update weak",
      "unresolved:ORDERS delete strong",
    ]);
    const orders = out.find((o) => o.table === "unresolved:ORDERS") as Out;
    expect(orders.via.slice(0, 2)).toEqual(["code_implements", "code_implements"]);
    const link0 = r.items.find(
      (i) => i.op === "upsert_link" && (i.source as { key: string }).key === job,
    ) as unknown as {
      attributes: { path: string[] };
    };
    expect(link0.attributes.path.slice(0, 3)).toEqual([job, service, cancel]);
  });

  it("reports a job whose service no reader read as not read, not as code in another graph", async () => {
    const job = "start_point:job:data/ShopJobs.xml#purgeOldCarts";
    const gap = "unresolved:service:purgeOldCarts";
    const extra = () => ({
      nodes: [
        keyed(node(BATCH, "start_point", job, { trigger: "job" })),
        keyed(node(BATCH, "unresolved_reference", gap, { name: "purgeOldCarts" })),
      ],
      links: [link(BATCH, "code_implements", BATCH, gap, BATCH, job)],
    });
    const r = await chain((await shop({ ddl: false, extra, batch: true })).hub);
    expect(r.report.rows.find((row) => row.entry_point === job)?.outcome).toBe("not_read");
    expect(r.report.by_outcome.code_elsewhere).toBe(0);
    expect(r.report.by_outcome.not_read).toBe(1);
  });

  it("writes a chain delta the kernel accepts against chain@1.1.0, a table without DDL included", async () => {
    const r = await chain((await shop({ ddl: false })).hub);
    const CATALOG = fileURLToPath(new URL("../../../catalog", import.meta.url));
    const catalog = catalogFromFiles(
      readdirSync(CATALOG).flatMap((name) =>
        readdirSync(join(CATALOG, name))
          .filter((f) => f.endsWith(".yaml"))
          .map((f) => ({ file: join(CATALOG, name, f), text: readFileSync(join(CATALOG, name, f), "utf8") })),
      ),
    );
    const principal: Principal = {
      id: "elevation",
      kind: "tool",
      team: "project",
      roles: [],
      evidence_families: ["code", "configuration", "inference"],
      write: { graphs: ["chain/*"], anchors: ["application:*"] },
      acts_for: ["operator"],
    };
    const ontology = catalog.get("chain", "1.1.0");
    expect(validateHeader(r.header, catalog, principal)).toEqual([]);
    const errors = r.items.flatMap(
      (item, index) =>
        validateItem(item, {
          ontology,
          catalog,
          graphId: r.header.graph,
          seq: 0,
          index,
          evidenceCatalog: {},
          principal,
          importing: false,
        }).errors,
    );
    expect(errors).toEqual([]);
    expect(
      checkEndpoint(
        ontology,
        "reaches_data",
        "target",
        { graph_id: DA, ontology: "data_access", type: "unresolved_object" },
        r.header.graph,
      ),
    ).toBeNull();
    expect(
      checkEndpoint(
        ontology,
        "reaches_data",
        "source",
        { graph_id: W, ontology: "web_ui", type: "entry_point" },
        r.header.graph,
      ),
    ).toBeNull();
  });
});
