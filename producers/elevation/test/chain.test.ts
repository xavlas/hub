// The chain on fixtures/toy-webapp: each entry point to the tables its code reaches, the path and its hops, the level
// of the weakest link, the breaks counted, calls_remote followed when the hub holds one, and a delta the kernel's own
// validation accepts against chain@1.0.0.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ElementView, Principal } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { catalogFromFiles, checkEndpoint, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import { CachedHub, type ChainResult, chainGraphOf, chainScan, chainSettingsFromEnv, shortName } from "../src/chain.ts";
import { configFromEnv } from "../src/config.ts";
import type { MemoryHub } from "../src/hub.ts";
import { MissingGraphError } from "../src/pipeline.ts";
import {
  AUD,
  DAT,
  DBT,
  daoFind,
  EP,
  engineExecute,
  homeGet,
  hubOf,
  ORDER_AUDIT,
  ORDER_AUDIT_ID,
  ORDER_LINE,
  ORDERS,
  ORDERS_STATUS,
  RECALC,
  resourceCancel,
  serviceCancel,
  serviceFind,
  type ToyChain,
  TT,
  toyChain,
  W,
} from "./chain-fixture.ts";
import { link, node } from "./fixture.ts";

const ENV = { APP: "toyapp", KANOPAI_API_KEY: "k" };
const config = (extra: Record<string, string> = {}) => configFromEnv({ ...ENV, ...extra });
const settings = (extra: Record<string, string> = {}) => chainSettingsFromEnv({ ...ENV, ...extra }, "toyapp");
const NOW = () => new Date("2026-12-02T10:00:00Z");

async function run(t: ToyChain, extra: Record<string, string> = {}): Promise<ChainResult> {
  return chainScan(hubOf(t), config(extra), settings(extra), () => {}, NOW);
}

type Ref = { key: string; graph: string };
type Link = {
  op: "upsert_link";
  source: Ref;
  target: Ref;
  attributes: Record<string, unknown>;
  evidence: Record<string, unknown>[];
};

function linksOf(r: ChainResult): Link[] {
  return r.items.filter((i) => i.op === "upsert_link") as unknown as Link[];
}

function linkOf(r: ChainResult, entry: ElementView, table: string): Link | undefined {
  return linksOf(r).find((l) => l.source.key === entry.natural_key && l.target.key === table);
}

describe("chainScan on the toy application", () => {
  it("writes one reaches_data per entry point and table, with the shortest path and its hops", async () => {
    const r = await run(toyChain());
    expect(r.header).toMatchObject({
      graph: "chain/toyapp",
      ontology: "chain@1.0.0",
      scope: ["application:toyapp"],
      replace_scope: "graph",
      tool: { name: "kanopai-chain", run_id: "chain-20261202T100000Z" },
    });
    expect(linksOf(r).map((l) => `${shortName(l.source.key)} -> ${l.target.key}`)).toEqual([
      "ANY:/order.do -> table:ORDERS",
      "ANY:/order.do?task=list -> table:ORDERS",
      "GET:/ws/orders/{id}/status -> table:ORDERS",
      "POST:/ws/orders/{id}/cancel -> table:ORDERS",
    ]);
    const cancel = linkOf(r, EP.cancel, "table:ORDERS") as Link;
    expect(cancel.target).toEqual({ key: "table:ORDERS", graph: DBT });
    expect(cancel.attributes).toMatchObject({
      hops: 5,
      via: ["code_implements", "calls", "calls", "references", "row_mapping"],
      access: ["row_mapping"],
      operations: [],
      remote_hops: 0,
      holder: "class:src/main/java/com/toyapp/model/Order.java#com.toyapp.model::Order",
    });
    expect((cancel.attributes.path as string[]).map(shortName)).toEqual([
      "POST:/ws/orders/{id}/cancel",
      "OrderResource::cancel",
      "OrderService::find",
      "OrderDao::find",
      "Order",
      "ORDERS",
    ]);
    expect(cancel.evidence).toEqual([
      expect.objectContaining({
        family: "code",
        target: {
          element: { key: "class:src/main/java/com/toyapp/model/Order.java#com.toyapp.model::Order", graph: TT },
        },
        note: expect.stringContaining("5 hops: POST:/ws/orders/{id}/cancel > OrderResource::cancel"),
      }),
    ]);
    const list = linkOf(r, EP.list, "table:ORDERS") as Link;
    expect(list.attributes).toMatchObject({
      hops: 4,
      via: ["code_implements", "calls", "calls", "embedded_sql"],
      operations: ["select"],
      citation: "src/main/java/com/toyapp/dao/OrderDao.java:21",
      paths: 1,
    });
  });

  it("follows the containment of a class that implements an entry point as a whole", async () => {
    const r = await run(toyChain());
    expect(linkOf(r, EP.servlet, "table:ORDERS")?.attributes).toMatchObject({
      hops: 5,
      via: ["code_implements", "contains", "calls", "calls", "embedded_sql"],
    });
  });

  it("writes inference when one link of the path is a hypothesis", async () => {
    const r = await run(toyChain());
    const status = linkOf(r, EP.status, "table:ORDERS") as Link;
    expect(status.evidence[0]).toMatchObject({ family: "inference" });
    expect(String(status.evidence[0]?.note)).toContain("one link of the path is a hypothesis");
    const t = toyChain();
    const guessed = t.links.map((l) => (l.type === "embedded_sql" ? { ...l, status: "hypothesis" as const } : l));
    const r2 = await run({ ...t, links: guessed });
    expect(linkOf(r2, EP.list, "table:ORDERS")?.evidence[0]).toMatchObject({ family: "inference" });
    expect(r2.report.hypothesis_links).toBeGreaterThanOrEqual(2);
  });

  it("ends the path on the write when a read is nearer, and never on a guess for that", async () => {
    const t = toyChain();
    const write = (status: "asserted" | "hypothesis") =>
      link(DAT, "embedded_sql", engineExecute, ORDERS, { operations: ["update"], occurrences: 1 }, status);
    const near = link(DAT, "embedded_sql", serviceFind, ORDERS, { operations: ["select"], occurrences: 1 });
    const r = await run({ ...t, links: [...t.links, near, write("asserted")] });
    expect(linkOf(r, EP.cancel, "table:ORDERS")?.attributes).toMatchObject({
      hops: 4,
      operations: ["select", "update"],
      holder: engineExecute.natural_key,
    });
    const guessed = await run({ ...t, links: [...t.links, near, write("hypothesis")] });
    expect(linkOf(guessed, EP.cancel, "table:ORDERS")?.attributes).toMatchObject({
      hops: 3,
      operations: ["select", "update"],
      holder: serviceFind.natural_key,
    });
  });

  it("keeps the commands of a shared handler apart", async () => {
    const t = toyChain();
    const at = (l: (typeof t.links)[number], sites: string[], occurrences = sites.length) => ({
      ...l,
      attributes: { ...l.attributes, sites, occurrences },
    });
    const others = (lines: string[]) =>
      t.links.map((l) =>
        l.type === "code_implements" && l.target?.natural_key === EP.cancel.natural_key
          ? { ...l, attributes: { ...l.attributes, other_command_lines: lines } }
          : l.type === "calls" && l.source?.natural_key === resourceCancel.natural_key
            ? at(l, l.target?.natural_key === serviceFind.natural_key ? ["40:3"] : ["50:3"])
            : l,
      );
    expect(linkOf(await run({ ...t, links: others(["38-45"]) }), EP.cancel, "table:ORDERS")).toBeUndefined();
    expect(linkOf(await run({ ...t, links: others(["46-60"]) }), EP.cancel, "table:ORDERS")).toBeDefined();
    // Occurrences that sites does not list may be anywhere: the call is kept.
    const capped = others(["38-45"]).map((l) =>
      l.type === "calls" && l.target?.natural_key === serviceFind.natural_key ? at(l, ["40:3"], 9) : l,
    );
    expect(linkOf(await run({ ...t, links: capped }), EP.cancel, "table:ORDERS")).toBeDefined();
    // An access of the handler itself, in another command's lines, is not this command's.
    const own = link(DAT, "embedded_sql", resourceCancel, ORDER_LINE, {
      operations: ["delete"],
      occurrences: 1,
      sites: ["src/main/java/com/toyapp/web/OrderResource.java:41"],
    });
    expect(
      linkOf(await run({ ...t, links: [...others(["38-45"]), own] }), EP.cancel, "table:ORDER_LINE"),
    ).toBeUndefined();
    expect(
      linkOf(await run({ ...t, links: [...others(["46-60"]), own] }), EP.cancel, "table:ORDER_LINE"),
    ).toBeDefined();
  });

  it("counts the breaks: no code, and code that reaches no table", async () => {
    const r = await run(toyChain());
    expect(r.report.by_outcome).toEqual({ complete: 4, no_code: 1, no_data: 1, code_elsewhere: 0, not_read: 0 });
    expect(r.report.rows.find((x) => x.entry_point === EP.home.natural_key)?.outcome).toBe("no_code");
    expect(r.report.rows.find((x) => x.entry_point === EP.help.natural_key)?.outcome).toBe("no_data");
    const run0 = r.items.find((i) => i.op === "upsert_node");
    expect(run0).toMatchObject({
      type: "chain_run",
      key: "chain_run:toyapp",
      attributes: { application: "toyapp", entry_points: 6, complete: 4, no_code: 1, no_data: 1, links: 4 },
      evidence: [{ family: "inference" }],
    });
  });

  it("folds a column to its table, in the database graph of the access", async () => {
    const t = toyChain();
    const onlyColumns = t.links.filter((l) => !(l.type === "embedded_sql" && l.target?.natural_key === "table:ORDERS"));
    // Added by the test: OrderDao.find inserting into the audit schema, named by a column only.
    onlyColumns.push(
      link(DAT, "embedded_sql", daoFind, ORDER_AUDIT_ID, { operations: ["insert"], host: "jdbc", occurrences: 1 }),
    );
    const r = await run({ ...t, links: onlyColumns });
    expect(linkOf(r, EP.list, "table:ORDERS")?.attributes).toMatchObject({
      via: ["code_implements", "calls", "calls", "embedded_sql", "column_of"],
      hops: 5,
    });
    expect(((linkOf(r, EP.list, "table:ORDERS") as Link).attributes.path as string[]).slice(-2)).toEqual([
      ORDERS_STATUS.natural_key,
      ORDERS.natural_key,
    ]);
    const audit = linkOf(r, EP.cancel, ORDER_AUDIT.natural_key) as Link;
    expect(audit.target).toEqual({ key: "table:ORDER_AUDIT", graph: AUD });
    expect(audit.attributes.operations).toEqual(["insert"]);
  });

  it("carries a routine the code calls to the tables its body names", async () => {
    const t = toyChain();
    // Added by the test: OrderDao.find calling PKG_ORDER.RECALC (the DDL's body reads ORDER_LINE).
    t.links.push(
      link(DAT, "embedded_sql", daoFind, RECALC, { operations: ["call"], host: "jdbc", occurrences: 1 }),
      link(DBT, "references", RECALC, ORDER_LINE),
    );
    const r = await run(t);
    expect(linkOf(r, EP.cancel, ORDER_LINE.natural_key)?.attributes).toMatchObject({
      via: ["code_implements", "calls", "calls", "embedded_sql", "references"],
      operations: ["call"],
    });
  });

  it("follows calls_remote to an entry point of another repository, through its chain graph", async () => {
    const t = toyChain();
    const billing = node("web_ui/billing", "entry_point", "entry_point:POST:/billing/invoices");
    const invoice = node("database/billing", "table", "table:INVOICE");
    // Added by the test: OrderService.cancel calling the billing service over HTTP.
    t.links.push(link(W, "calls_remote", serviceCancel, billing));
    const r0 = await run(t);
    expect(r0.report.remote_without_chain).toEqual(["web_ui/billing::entry_point:POST:/billing/invoices"]);
    t.nodes.push(billing, invoice);
    t.links.push(
      link("chain/billing", "reaches_data", billing, invoice, {
        hops: 3,
        path: [billing.natural_key, "method:Billing.java#Billing::create", invoice.natural_key],
        via: ["code_implements", "embedded_sql"],
        access: ["embedded_sql"],
        operations: ["insert"],
        remote_hops: 0,
      }),
    );
    t.graphs["chain/billing"] = { ontology: "chain@1.0.0", version: 1 };
    const r = await run(t);
    const l = linkOf(r, EP.cancel, "table:INVOICE") as Link;
    expect(l.target.graph).toBe("database/billing");
    expect(l.attributes).toMatchObject({
      via: ["code_implements", "calls", "calls_remote", "code_implements", "embedded_sql"],
      hops: 5,
      remote_hops: 1,
      operations: ["insert"],
      holder: serviceCancel.natural_key,
    });
    expect(l.evidence[0]).toMatchObject({ family: "code", target: { element: { key: serviceCancel.natural_key } } });
    expect(r.report.remote_calls).toBe(1);
    expect(r.report.remote_without_chain).toEqual([]);
  });

  it("follows calls_remote to an entry point of the same graph", async () => {
    const t = toyChain();
    // Added by the test: the help page calling the order list over HTTP.
    t.links.push(link(W, "calls_remote", homeGet, EP.list));
    const r = await run(t);
    expect(linkOf(r, EP.help, "table:ORDERS")?.attributes).toMatchObject({
      via: ["code_implements", "calls_remote", "code_implements", "calls", "calls", "embedded_sql"],
      remote_hops: 1,
    });
    expect(r.report.by_outcome.no_data).toBe(0);
  });

  it("reads each hop once across entry points that share code", async () => {
    const inner = hubOf(toyChain());
    const starts: string[] = [];
    const counting = Object.assign(Object.create(inner), {
      hop: (...a: Parameters<MemoryHub["hop"]>) => {
        starts.push(`${a[0]}|${a[2].join(",")}`);
        return inner.hop(...a);
      },
    }) as MemoryHub;
    await chainScan(counting, config(), settings(), () => {}, NOW);
    // OrderDao.find is reached from cancel and from status, OrderService.findOpen from three entry points; a method
    // of OrderServlet is read once for its calls and once more with its containment (from the class).
    expect(starts.length).toBeGreaterThan(0);
    expect(new Set(starts).size).toBe(starts.length);
    expect(new CachedHub(inner).calls).toBe(inner.calls);
  });

  it("reads no calls_remote from a web_ui graph whose version predates the link", async () => {
    const inner = hubOf(toyChain());
    const old = Object.assign(Object.create(inner), {
      list: (...a: Parameters<MemoryHub["list"]>) =>
        a[2] === "calls_remote"
          ? Promise.reject(
              new Error('find_elements: VALIDATION_FAILED: unknown link type "calls_remote" in web_ui@1.2.0'),
            )
          : inner.list(...a),
    }) as MemoryHub;
    const r = await chainScan(old, config(), settings(), () => {}, NOW);
    expect(r.report.by_outcome.complete).toBeGreaterThan(0);
  });

  it("stops when the web_ui or technical graph is missing", async () => {
    const t = toyChain();
    delete t.graphs[W];
    await expect(run(t)).rejects.toThrow(MissingGraphError);
  });

  it("writes the run and its breaks when no data graph exists, and says what to run first", async () => {
    const t = toyChain();
    for (const g of [DAT, DBT, AUD]) delete t.graphs[g];
    const lines: string[] = [];
    const r = await chainScan(hubOf(t), config(), settings(), (m) => void lines.push(m), NOW);
    expect(lines.join("\n")).toMatch(/each ends with the break no_data\. Run first: kanopai producer database run/);
    expect(r.report.by_outcome.complete ?? 0).toBe(0);
    expect(r.items.some((i) => i.op === "upsert_node")).toBe(true);
  });

  it("chains a part with no database of its own through its calls_remote", async () => {
    const t = toyChain();
    for (const g of [DAT, DBT, AUD]) delete t.graphs[g];
    const billing = node("web_ui/billing", "entry_point", "entry_point:POST:/billing/invoices");
    const invoice = node("database/billing", "table", "table:INVOICE");
    t.nodes.push(billing, invoice);
    t.links.push(
      link(W, "calls_remote", serviceCancel, billing),
      link("chain/billing", "reaches_data", billing, invoice, {
        hops: 2,
        path: [billing.natural_key, "method:Billing.java#Billing::create", invoice.natural_key],
        via: ["code_implements", "embedded_sql"],
        access: ["embedded_sql"],
        operations: ["insert"],
        remote_hops: 0,
      }),
    );
    t.graphs["chain/billing"] = { ontology: "chain@1.0.0", version: 1 };
    const r = await run(t);
    expect(linksOf(r).map((l) => `${shortName(l.source.key)} -> ${l.target.key}`)).toEqual([
      "POST:/ws/orders/{id}/cancel -> table:INVOICE",
    ]);
    const runNode = r.items.find((i) => i.op === "upsert_node") as unknown as { attributes: { graphs: string[] } };
    expect(runNode.attributes.graphs).not.toContain(DAT);
  });

  it("names the chain graph of a web_ui graph", () => {
    expect(chainGraphOf("web_ui/billing")).toBe("chain/billing");
    expect(settings({ REMOTE_GRAPHS: "web_ui/y=/ctx, web_ui/z" }).remoteGraphs).toEqual(["web_ui/y", "web_ui/z"]);
    expect(settings({ WEB_UI_GRAPH: "web_ui/x", REMOTE_GRAPHS: "integration/p, web_ui/y" })).toEqual({
      webUiGraph: "web_ui/x",
      chainGraph: "chain/toyapp",
      remoteGraphs: ["integration/p", "web_ui/y"],
      batchGraph: "batch/toyapp",
    });
  });
});

describe("the chain delta", () => {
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

  it("passes the kernel's validation against chain@1.0.0, endpoints included", async () => {
    const r = await run(toyChain());
    const ontology = catalog.get("chain", "1.0.0");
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
    const types: Record<string, [string, string]> = { [W]: ["web_ui", "entry_point"], [DBT]: ["database", "table"] };
    for (const l of linksOf(r)) {
      for (const end of ["source", "target"] as const) {
        const ref = l[end];
        const [ont, type] = types[ref.graph] as [string, string];
        expect(
          checkEndpoint(ontology, "reaches_data", end, { graph_id: ref.graph, ontology: ont, type }, r.header.graph),
        ).toBeNull();
      }
    }
    expect(
      checkEndpoint(
        ontology,
        "reaches_data",
        "target",
        { graph_id: DBT, ontology: "database", type: "column" },
        r.header.graph,
      ),
    ).not.toBeNull();
  });
});
