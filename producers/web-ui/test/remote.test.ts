// The hop between two repositories of one application (web_ui@1.3.0, calls_remote): fixtures/toy-front calls the
// entry points of fixtures/toy-webapp over HTTP, from Java (RestTemplate, a Feign client) and from TypeScript (fetch,
// axios), its base URLs in a properties file and a .env file. The delta is checked by the kernel's own validation,
// the cross-graph targets resolved in web_ui/toyapp.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigError, parseRemoteGraphs } from "../src/config.ts";
import { writesRemote } from "../src/delta.ts";
import { countLines } from "../src/pipeline.ts";
import { callPath, matchCall, type RemoteEntry, readCalls, readConfig } from "../src/remote.ts";
import { checkDelta, toolPrincipal } from "./kernel.ts";
import { FRONT_GRAPH, parseFront as parse, toyRemoteEntries } from "./toy-front.ts";

const GW = "src/main/java/com/toyfront/gateway";
const TS = "web/src/api/orders.ts";

let dir: string;
let toyEntries: RemoteEntry[];
const parseFront = (env: Record<string, string>) => parse(dir, env, toyEntries);

const from = (l: UpsertLinkItem) => (l.source as { key: string }).key;
const to = (l: UpsertLinkItem) => l.target as { key: string; graph?: string };
const method = (cls: string, name: string, path = GW) =>
  `method:${path}/${cls}.java#com.toyfront.gateway::${cls}::${name}`;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "web-ui-remote-"));
  toyEntries = await toyRemoteEntries();
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("calls_remote on the two toy repositories", () => {
  let parsed: Awaited<ReturnType<typeof parseFront>>;
  const remote = () => parsed.links.filter((l) => l.type === "calls_remote");
  const linkFrom = (source: string) => remote().filter((l) => from(l) === source);

  beforeAll(async () => {
    parsed = await parseFront({ REMOTE_GRAPHS: "web_ui/toyapp=/toyapp" });
  });

  it("links a Java call to the entry point of the other repository, a run-time segment making it a guess", () => {
    const [l] = linkFrom(method("OrdersGateway", "status"));
    expect(to(l as UpsertLinkItem)).toEqual({ key: "entry_point:GET:/ws/orders/{id}/status", graph: "web_ui/toyapp" });
    expect(l?.attributes).toMatchObject({
      mechanisms: ["resttemplate"],
      http_methods: ["GET"],
      urls: ['ordersBase + "/ws/orders/" + id + "/status"'],
      bases: ["src/main/resources/application.properties:2 orders.base-url"],
      first_line: 19,
      sites: [`${GW}/OrdersGateway.java:19`],
    });
    expect(l?.evidence).toEqual([{ ref: "guess" }]);
  });

  it("reads the verb of an exchange, a URI variable and a constant of the class", () => {
    expect(to(linkFrom(method("OrdersGateway", "cancel"))[0] as UpsertLinkItem).key).toBe(
      "entry_point:POST:/ws/orders/{id}/cancel",
    );
    const [save] = linkFrom(method("OrdersGateway", "save"));
    expect(to(save as UpsertLinkItem)).toEqual({ key: "entry_point:ANY:/order.do?task=save", graph: "web_ui/toyapp" });
    expect(save?.evidence).toEqual([{ ref: "run" }]);
    expect(save?.attributes?.bases).toContain(`${GW}/OrdersGateway.java:11 SAVE`);
  });

  it("follows a Feign client to its url placeholder, itself a placeholder of another key", () => {
    const [l] = linkFrom(method("CustomersClient", "card"));
    expect(to(l as UpsertLinkItem)).toEqual({ key: "entry_point:GET:/ws/rest/customers/{id}", graph: "web_ui/toyapp" });
    expect(l?.attributes).toMatchObject({ mechanisms: ["feign"], http_methods: ["GET"] });
    expect(l?.evidence).toEqual([{ ref: "guess" }]);
    expect(l?.attributes?.bases).toEqual([
      "src/main/resources/application.properties:3 customers.base-url",
      "src/main/resources/application.properties:2 orders.base-url",
    ]);
  });

  it("links the TypeScript front through its .env base URL, fetch and axios", () => {
    const fn = (name: string) => `function:${TS}#${name}`;
    expect(to(linkFrom(fn("orderStatus"))[0] as UpsertLinkItem).key).toBe("entry_point:GET:/ws/orders/{id}/status");
    expect(to(linkFrom(fn("cancelOrder"))[0] as UpsertLinkItem).key).toBe("entry_point:POST:/ws/orders/{id}/cancel");
    const [card] = linkFrom(fn("customerCard"));
    expect(to(card as UpsertLinkItem).key).toBe("entry_point:ANY:/customer.do?command=edit");
    expect(card?.evidence).toEqual([{ ref: "run" }]);
    expect(card?.attributes?.bases).toContain(".env.development:1 VITE_ORDERS_API");
  });

  it("never chooses: several entry points or none make a declared gap that lists the candidates", () => {
    const gapOf = (name: string) => {
      const l = linkFrom(method("OrdersGateway", name))[0] as UpsertLinkItem;
      const n = parsed.items.find((i): i is UpsertNodeItem => i.op === "upsert_node" && i.key === to(l).key);
      return { l, n };
    };
    const quote = gapOf("quote");
    expect(quote.l.gap?.reason).toBe("ambiguity");
    expect(to(quote.l).key).toBe("unresolved:url:POST http://orders.internal:8080/toyapp/ws/shipping");
    expect(quote.n?.attributes).toMatchObject({ expected_kind: "url", searched: ["web_ui/toyapp"] });
    expect(quote.n?.attributes?.hint).toContain("entry_point:POST:/ws/shipping#quote");
    expect(quote.n?.attributes?.hint).toContain("entry_point:POST:/ws/shipping#track");
    const invoice = gapOf("invoice");
    expect(invoice.l.gap?.reason).toBe("unresolved_target");
    expect(invoice.n?.attributes?.hint).toMatch(/no entry point of web_ui\/toyapp serves/);
    const forget = gapOf("forget");
    expect(forget.l.gap?.reason).toBe("unresolved_target");
    expect(forget.n?.attributes?.hint).toMatch(/entry_point:GET:\/ws\/orders\/\{id\}\/status serve .* but not DELETE/);
  });

  it("counts what it read, and writes a delta the kernel accepts, the targets in web_ui/toyapp", () => {
    expect(parsed.r.stats.remote).toEqual({
      calls: 10,
      linked: 7,
      guessed: 5,
      unmatched: 2,
      ambiguous: 1,
      not_read: 0,
      without_code_node: 0,
      host_named: 0,
    });
    expect(countLines(parsed.r).join("\n")).toContain("remote calls: 10 read, 7 linked (5 by a guess)");
    expect(parsed.header).toMatchObject({ graph: "web_ui/toyfront", ontology: "web_ui@1.3.0" });
    expect(parsed.header.perimeter?.covers).toContain("the HTTP calls of its code");
    const types = new Map(toyEntries.map((e) => [e.key, "entry_point"]));
    const v = checkDelta(
      parsed.header,
      parsed.items,
      toolPrincipal("web-ui", "web_ui/toyfront", ["application:toyfront", "repository:toyfront"]),
      (ref) => {
        if (ref.graph === "web_ui/toyapp" && types.has(ref.key)) return { ontology: "web_ui", type: "entry_point" };
        if (ref.graph !== FRONT_GRAPH) return null;
        if (ref.key.startsWith("file:")) return { ontology: "technical", type: "file" };
        return { ontology: "technical", type: ref.key.slice(0, ref.key.indexOf(":")) };
      },
    );
    expect(v.errors).toEqual([]);
    expect(v.endpointErrors).toEqual([]);
    expect(v.missing).toEqual([]);
  });
});

describe("the context path and the ontology", () => {
  it("supposes the context path when REMOTE_GRAPHS does not say it, and the link is then a guess", async () => {
    const { links } = await parseFront({ REMOTE_GRAPHS: "web_ui/toyapp" });
    const save = links.find((l) => l.type === "calls_remote" && from(l) === method("OrdersGateway", "save"));
    expect(to(save as UpsertLinkItem).key).toBe("entry_point:ANY:/order.do?task=save");
    expect(save?.evidence).toEqual([{ ref: "guess" }]);
  });

  it("reads no remote call without REMOTE_GRAPHS, and none in a graph written before 1.3.0", async () => {
    const none = await parseFront({});
    expect(none.links.filter((l) => l.type === "calls_remote")).toEqual([]);
    expect(none.r.stats.remote).toBeUndefined();
    const old = await parseFront({ REMOTE_GRAPHS: "web_ui/toyapp", ONTOLOGY: "web_ui@1.2.0" });
    expect(old.links.filter((l) => l.type === "calls_remote")).toEqual([]);
    expect(old.r.stats.ignored.calls_remote_needs_1_3_0).toBe(1);
  });

  it("matches the calls of one application loaded from several repositories against its own entry points", () => {
    const own = toyEntries.map((e) => ({ ...e, graph: "web_ui/shop", own: true }));
    const at = callPath([{ lit: "http://shop/ws/orders/" }, { expr: "id" }, { lit: "/status" }], true);
    if (at === null || at === "dynamic") throw new Error("not read");
    const m = matchCall({ ...at, verb: "GET" }, own, [{ graph: "web_ui/shop", context: "/" }]);
    expect(m).toMatchObject({ kind: "one", entry: { key: "entry_point:GET:/ws/orders/{id}/status", own: true } });
  });

  it("knows the versions that hold calls_remote", () => {
    expect(writesRemote("web_ui@1.3.0")).toBe(true);
    expect(writesRemote("web_ui@1.2.0")).toBe(false);
    expect(writesRemote("web_ui@2.0.0")).toBe(true);
  });
});

describe("REMOTE_GRAPHS", () => {
  it("reads graphs and context paths, and refuses what is not a web_ui graph", () => {
    expect(parseRemoteGraphs("web_ui/orders=/orders/, web_ui/billing,web_ui/root=/")).toEqual([
      { graph: "web_ui/orders", context: "/orders" },
      { graph: "web_ui/billing", context: null },
      { graph: "web_ui/root", context: "/" },
    ]);
    expect(() => parseRemoteGraphs("technical/orders")).toThrow(ConfigError);
  });
});

describe("the readers of configuration and calls", () => {
  it("flattens YAML keys and keeps the lines", () => {
    const yaml = "orders:\n  base-url: http://orders:8080/app # the order service\n  timeout: 3\nother: x\n";
    expect(readConfig("src/main/resources/application.yml", yaml)).toEqual([
      { key: "orders.base-url", value: "http://orders:8080/app", path: "src/main/resources/application.yml", line: 2 },
      { key: "orders.timeout", value: "3", path: "src/main/resources/application.yml", line: 3 },
      { key: "other", value: "x", path: "src/main/resources/application.yml", line: 4 },
    ]);
    expect(
      readConfig("src/environments/environment.ts", "export const environment = { ordersApi: 'http://o' };"),
    ).toEqual([{ key: "ordersApi", value: "http://o", path: "src/environments/environment.ts", line: 1 }]);
  });

  it("finds the usual Java clients with their verbs, and leaves Map.put alone", () => {
    const java = [
      "class A {",
      '  void a() { HttpRequest r = HttpRequest.newBuilder(URI.create(base + "/x")).POST(body).build(); }',
      '  void b() { new HttpDelete(base + "/y"); }',
      '  void c() { webClient.put().uri(base + "/z").retrieve(); }',
      '  void d() { client.newCall(new Request.Builder().url(base + "/w").patch(body).build()); }',
      '  void e() { map.put("/k", v); }',
      "}",
    ].join("\n");
    expect(readCalls("A.java", java, "java").map((c) => [c.mechanism, c.verb, c.line])).toEqual([
      ["java_http_client", "POST", 2],
      ["apache_http", "DELETE", 3],
      ["webclient", "PUT", 4],
      ["okhttp", "PATCH", 5],
    ]);
  });

  it("leaves a relative URL of a page script to calls_ajax, and takes it in a front of its own", () => {
    expect(callPath([{ lit: "/order.do" }], false)).toBeNull();
    expect(callPath([{ lit: "/order.do" }], true)).toMatchObject({ segments: ["order.do"], baseUnknown: true });
    expect(callPath([{ expr: "url" }], true)).toBeNull();
    expect(callPath([{ lit: "http://h/a" }, { expr: "x" }, { lit: "b" }], true)).toBe("dynamic");
  });
});
