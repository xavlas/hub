// The batch reader on a small fixture written for it (test/fixtures/shop): three parts that talk through RabbitMQ,
// Kafka and JMS, scheduled jobs in Java, Spring XML, Quartz, a crontab, a CronJob and OFBiz-style job records, and the
// delta checked with the kernel's own validation against catalog/batch/1.0.0.yaml.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MemoryTechnicalIndex } from "@kanopai/producer-data-access/hub";
import type { DeltaItem, Principal, Ref, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { parseApplicationPaths } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { catalogFromFiles, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import { buildHeader, buildItems } from "../src/delta.ts";
import { scanCodebase } from "../src/scan.ts";
import { MemoryServiceIndex } from "../src/services.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SHOP = fileURLToPath(new URL("./fixtures/shop", import.meta.url));
const ORDERS = "orders/src/main/java/shop/orders";

const sym = (path: string, type: string, q: string, startLine: number, endLine: number) => ({
  key: `${type}:${path}#${q}`,
  type,
  name: q.slice(q.lastIndexOf(":") + 1),
  qualifiedName: q,
  startLine,
  endLine,
});

// Only the orders part is in the technical graph: the other parts' code ends on declared gaps.
const technical = new MemoryTechnicalIndex("technical/shop", {
  [`${ORDERS}/OrdersApplication.java`]: {
    symbols: [
      sym(`${ORDERS}/OrdersApplication.java`, "class", "OrdersApplication", 7, 25),
      sym(`${ORDERS}/OrdersApplication.java`, "method", "OrdersApplication::main", 8, 10),
      sym(`${ORDERS}/OrdersApplication.java`, "method", "OrdersApplication::seed", 12, 15),
      sym(`${ORDERS}/OrdersApplication.java`, "method", "OrdersApplication::purge", 17, 19),
      sym(`${ORDERS}/OrdersApplication.java`, "method", "OrdersApplication::heartbeat", 21, 23),
    ],
    truncated: false,
  },
  [`${ORDERS}/mq/MailSender.java`]: {
    symbols: [
      sym(`${ORDERS}/mq/MailSender.java`, "class", "MailSender", 6, 21),
      sym(`${ORDERS}/mq/MailSender.java`, "method", "MailSender::send", 13, 16),
      sym(`${ORDERS}/mq/MailSender.java`, "method", "MailSender::sendTo", 18, 20),
    ],
    truncated: false,
  },
});

const PARTS = parseApplicationPaths(
  JSON.stringify({ applications: { orders: ["orders"], mailer: ["mailer"], billing: ["billing"] } }),
);

async function read(serviceGraphs: string[] = ["transaction_engine/erp"]) {
  const services = new MemoryServiceIndex(serviceGraphs, { purgeOldJobs: "transaction_engine/erp" });
  const scan = await scanCodebase({ codebase: SHOP, exclude: ["src/test"], technical, services, parts: PARTS });
  const { items, counts } = buildItems(scan, "technical/shop");
  return { scan, items, counts };
}

const nodes = (items: DeltaItem[]) => items.filter((i): i is UpsertNodeItem => i.op === "upsert_node");
const keyOf = (r: Ref) => ("key" in r ? r.key : "");
const links = (items: DeltaItem[], type?: string) =>
  items
    .filter((i): i is UpsertLinkItem => i.op === "upsert_link" && (type === undefined || i.type === type))
    .map((l) => ({ ...l, sourceKey: keyOf(l.source), targetKey: keyOf(l.target) }));
const node = (items: DeltaItem[], key: string) => nodes(items).find((n) => n.key === key);

describe("batch reader on the shop fixture", () => {
  it("reads one start point per schedule, consumer, runner, main, job, CronJob, crontab line and script line", async () => {
    const { scan } = await read();
    expect(scan.stats.starts).toEqual({
      application_runner: 1,
      command_line_runner: 1,
      cron: 2,
      jms: 2,
      kafka: 2,
      kubernetes_cronjob: 1,
      main: 1,
      ofbiz_job: 2,
      quartz: 2,
      rabbit: 1,
      script: 2,
      spring_scheduled: 2,
      spring_task_xml: 1,
    });
    // src/test is left out: TestMain is no start point; the commented-out job record is not read.
    expect(scan.starts.some((s) => s.path.includes("src/test"))).toBe(false);
    expect(scan.starts.some((s) => s.service === "disabledService")).toBe(false);
  });

  it("names the channels through literals, constants and configuration, one node per broker and name", async () => {
    const { items } = await read();
    expect(
      nodes(items)
        .filter((n) => n.type === "channel")
        .map((n) => n.key),
    ).toEqual([
      "channel:jms:invoices",
      "channel:jms:invoices.done",
      "channel:kafka:orders.audit",
      "channel:kafka:orders.placed",
      "channel:rabbitmq:email",
    ]);
    expect(node(items, "channel:rabbitmq:email")?.attributes).toMatchObject({
      kind: "queue",
      name_source: "Queues.EMAIL",
      declared_in: ["orders/src/main/java/shop/orders/config/Queues.java:11"],
    });
    // The default profile wins over the second YAML document.
    expect(node(items, "channel:kafka:orders.placed")?.attributes?.name_source).toBe(
      "orders/src/main/resources/application.yml:orders.topic",
    );
  });

  it("links a sender of one part to the consumer of another through the channel", async () => {
    const { items } = await read();
    const send = links(items, "publishes_to").find((l) => l.targetKey === "channel:rabbitmq:email");
    expect(send?.source).toEqual({
      key: `method:${ORDERS}/mq/MailSender.java#MailSender::send`,
      graph: "technical/shop",
    });
    expect(send?.attributes).toMatchObject({ mechanisms: ["rabbit_template"], application: "orders" });
    expect(send?.gap).toBeUndefined();
    const listen = links(items, "listens_to").find((l) => l.targetKey === "channel:rabbitmq:email");
    expect(listen?.sourceKey).toBe(
      "start_point:queue:mailer/src/main/java/shop/mailer/MailListener.java#MailListener.onMail",
    );
    expect(node(items, listen?.sourceKey ?? "")?.attributes).toMatchObject({
      application: "mailer",
      framework: "rabbit",
    });
  });

  it("declares a gap for every name computed at run time and every code no graph holds", async () => {
    const { items } = await read();
    const gaps = nodes(items).filter((n) => n.type === "unresolved_reference");
    const keys = gaps.map((g) => g.key);
    expect(keys).toContain("unresolved:channel:queue");
    expect(keys).toContain('unresolved:channel:pattern "orders\\\\..*"');
    expect(keys).toContain("unresolved:channel:jmsTemplate.convertAndSend(id)");
    expect(keys).toContain("unresolved:code:shop-tools.jar");
    expect(keys).toContain("unresolved:channel:AuditListener (listener container)");
    expect(keys).toContain("unresolved:service:runSync");
    for (const g of gaps) expect(g.gap?.reason).toBeTruthy();
    for (const l of links(items))
      if (l.sourceKey.startsWith("unresolved:") || l.targetKey.startsWith("unresolved:")) expect(l.gap).toBeDefined();
    // A Quartz job whose trigger is not in the repository is a start point with a gap.
    const orphan = nodes(items).find((n) => n.label === "OrphanJob");
    expect(orphan?.gap?.reason).toBe("missing_source");
  });

  it("links an OFBiz job to the service another graph holds, and the code of starts by incoming code_implements", async () => {
    const { items } = await read();
    const impl = links(items, "code_implements");
    expect(impl.find((l) => l.targetKey === "start_point:job:erp/data/ScheduledServices.xml#PURGE")?.source).toEqual({
      key: "transaction:purgeOldJobs",
      graph: "transaction_engine/erp",
    });
    expect(node(items, "start_point:job:erp/data/ScheduledServices.xml#SYNC")?.attributes?.schedule).toBe(
      "MINUTELY every 2",
    );
    const purge = `start_point:schedule:${ORDERS}/OrdersApplication.java#OrdersApplication.purge`;
    expect(node(items, purge)?.attributes).toMatchObject({ schedule: "0 0 3 * * *", application: "orders" });
    expect(impl.find((l) => l.targetKey === purge)?.sourceKey).toBe(
      `method:${ORDERS}/OrdersApplication.java#OrdersApplication::purge`,
    );
    // The crontab line runs a script that starts the main method; the CronJob names the class itself.
    const main = `method:${ORDERS}/OrdersApplication.java#OrdersApplication::main`;
    expect(impl.find((l) => l.targetKey === "start_point:schedule:ops/crontab#line 3")?.sourceKey).toBe(main);
    expect(impl.find((l) => l.targetKey === "start_point:schedule:k8s/cleanup.yaml#cleanup")?.sourceKey).toBe(main);
  });

  it("says when no service graph is given instead of linking", async () => {
    const { items } = await read([]);
    const g = node(items, "unresolved:service:purgeOldJobs");
    expect(g?.attributes?.hint).toMatch(/SERVICE_GRAPHS/);
  });

  it("writes a delta the kernel accepts for batch@1.0.0", async () => {
    const { scan, items } = await read();
    const files = readdirSync(join(ROOT, "catalog")).flatMap((name) =>
      readdirSync(join(ROOT, "catalog", name))
        .filter((f) => f.endsWith(".yaml"))
        .map((f) => ({
          file: join(ROOT, "catalog", name, f),
          text: readFileSync(join(ROOT, "catalog", name, f), "utf8"),
        })),
    );
    const catalog = catalogFromFiles(files);
    const ontology = catalog.get("batch", "1.0.0");
    const principal: Principal = {
      id: "batch",
      kind: "tool",
      team: "team-shop",
      roles: [],
      evidence_families: ["tool", "inference"],
      write: { graphs: ["batch/shop"], anchors: ["application:shop", "repository:shop"] },
      acts_for: [],
    };
    const header = buildHeader({
      app: "shop",
      repo: "shop",
      technicalGraph: "technical/shop",
      serviceGraphs: ["transaction_engine/erp"],
      runId: "r1",
      rev: "sha256:x",
      stats: scan.stats,
      onBehalfOf: null,
    });
    expect(validateHeader(header, catalog, principal)).toEqual([]);
    const errors = items.flatMap(
      (item, index) =>
        validateItem(item, {
          ontology,
          catalog,
          graphId: header.graph,
          seq: 0,
          index,
          evidenceCatalog: header.evidence_catalog ?? {},
          principal,
          importing: false,
        }).errors,
    );
    expect(errors).toEqual([]);
  });
});
