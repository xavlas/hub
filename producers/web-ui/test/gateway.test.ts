// web_ui@1.4.0 on a toy shared repository written here: two services, a Spring Cloud Gateway declared in YAML and in
// properties, a home-made address helper, an nginx file. With the map of its parts (APPLICATION_PATHS): the routes go
// to the entry points of the part their uri names, asserted; the helper's calls are asserted; every element carries
// its application. Without the map and without a gateway, the delta is the one 1.3.0 writes.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { MemoryTechnicalIndex, type TechFile, type TechSymbol } from "@kanopai/producer-data-access/hub";
import type { DeltaItem, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigError, configFromEnv } from "../src/config.ts";
import { writesGateway } from "../src/delta.ts";
import { hostOfUri, parseYaml, propertiesRoutes, underPattern, yamlRoutes } from "../src/gateway.ts";
import { codegraphQualifiedName, readJava } from "../src/java.ts";
import { parseToDelta } from "../src/pipeline.ts";
import { scopeOf } from "../src/remote.ts";
import { checkDelta, toolPrincipal } from "./kernel.ts";
import { parseFront, toyRemoteEntries } from "./toy-front.ts";

const FILES: Record<string, string> = {
  "orders-service/src/main/java/com/toy/orders/OrdersController.java": `package com.toy.orders;
@RestController
@RequestMapping("/api/v1/orders")
public class OrdersController {
  @GetMapping("/{id}")
  public Order get(@PathVariable String id) { return null; }
  @PostMapping("/refund")
  public Order refund(@RequestBody Order o) { return null; }
}
`,
  "billing-service/src/main/java/com/toy/billing/BillingService.java": `package com.toy.billing;
public class BillingService {
  private RestTemplate restTemplate;
  private String getServiceUrl(String serviceName) {
    return "http://" + serviceName;
  }
  public Order order(String id) {
    String orders = getServiceUrl("orders-service");
    return restTemplate.getForObject(orders + "/api/v1/orders/" + id, Order.class);
  }
  public Order refund(Order o) {
    return restTemplate.postForObject(getServiceUrl("orders-service") + "/api/v1/orders/refund", o, Order.class);
  }
}
`,
  "billing-service/src/main/java/com/toy/billing/AuditClient.java": `package com.toy.billing;
public class AuditClient {
  private RestTemplate restTemplate;
  private String getServiceUrl(String serviceName) {
    return "http://" + serviceName + ":8080";
  }
  public Order audit(Order o) {
    return restTemplate.postForObject(getServiceUrl("orders-service") + "/api/v1/orders/refund", o, Order.class);
  }
}
`,
  "billing-service/src/main/java/com/toy/billing/BillingController.java": `package com.toy.billing;
@RestController
public class BillingController {
  @PostMapping("/api/v1/billing/pay")
  public String pay(@RequestBody String o) { return null; }
}
`,
  "gateway/src/main/resources/application.yml": `server:
  port: 8080
spring:
  cloud:
    gateway:
      routes:
        - id: orders
          uri: lb://\${ORDERS_HOST:orders-service}
          predicates:
            - Path=/api/v1/orders/**
        - id: billing-short
          uri: lb://billing-service
          predicates:
            - name: Path
              args:
                pattern: /billing/**
          filters:
            - StripPrefix=1
        - id: legacy
          uri: http://legacy.example:8080
          predicates: [Path=/api/v1/billing/**, Method=POST]
        - id: by-host
          uri: lb://billing-service
          predicates:
            - Host=billing.example
`,
  "gateway/src/main/resources/application-alt.properties": `spring.cloud.gateway.routes[0].id=pay
spring.cloud.gateway.routes[0].uri=lb://billing-service
spring.cloud.gateway.routes[0].predicates[0]=Path=/api/v1/billing/pay
`,
  "deploy/nginx.conf": "server {\n  location / { proxy_pass http://gateway:8080; }\n}\n",
};

const MAP = JSON.stringify({
  applications: {
    "orders-service": ["orders-service/"],
    "billing-service": ["billing-service/"],
    gateway: ["gateway/"],
  },
});

let root: string;

function technical(): MemoryTechnicalIndex {
  const out: Record<string, Omit<TechFile, "key">> = {};
  for (const [path, text] of Object.entries(FILES)) {
    if (!path.endsWith(".java")) continue;
    const j = readJava(text);
    const symbols: TechSymbol[] = [];
    for (const t of j.types) {
      const qn = codegraphQualifiedName(j.pkg, t.name);
      symbols.push({
        key: `class:${path}#${qn}`,
        type: "class",
        name: t.name,
        qualifiedName: qn,
        startLine: t.startLine,
        endLine: t.endLine,
      });
      for (const m of t.methods) {
        const mq = codegraphQualifiedName(j.pkg, t.name, m.name);
        symbols.push({
          key: `method:${path}#${mq}`,
          type: "method",
          name: m.name,
          qualifiedName: mq,
          startLine: m.startLine,
          endLine: m.endLine,
        });
      }
    }
    out[path] = { symbols, truncated: false };
  }
  return new MemoryTechnicalIndex("technical/shop", out);
}

async function parse(env: Record<string, string>, ontology = "web_ui@1.4.0") {
  const c = configFromEnv({ APP: "shop", CODEBASE: root, ON_BEHALF_OF: "operator", ...env });
  const r = await parseToDelta({
    ...c,
    deltaFile: join(root, "..", `shop-${Object.keys(env).join("-")}-${ontology}.ndjson`),
    technical: technical(),
    ontology,
    now: new Date("2026-12-17T12:00:00Z"),
  });
  const ls = readFileSync(r.deltaFile, "utf8").trim().split("\n");
  const items = ls.slice(1).map((l) => JSON.parse(l) as DeltaItem);
  return {
    r,
    items,
    nodes: items.filter((i): i is UpsertNodeItem => i.op === "upsert_node"),
    links: items.filter((i): i is UpsertLinkItem => i.op === "upsert_link"),
  };
}

const key = (r: unknown) => (r as { key: string }).key;
const routes = (links: UpsertLinkItem[], from: string) =>
  links
    .filter((l) => l.type === "routes_to" && key(l.source) === from)
    .map((l) => [key(l.target), (l.evidence?.[0] as { ref?: string } | undefined)?.ref])
    .sort();
const remote = (links: UpsertLinkItem[]) =>
  links
    .filter((l) => l.type === "calls_remote")
    .map((l) => [
      key(l.source).replace(/^.*::/, ""),
      key(l.target),
      (l.evidence?.[0] as { ref?: string } | undefined)?.ref,
    ])
    .sort();

beforeAll(() => {
  root = join(mkdtempSync(join(tmpdir(), "web-ui-gateway-")), "shop");
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
});

afterAll(() => rmSync(dirname(root), { recursive: true, force: true }));

describe("the gateway's configuration", () => {
  it("reads the routes of YAML, shortcut and expanded forms, flow lists and dotted keys", () => {
    const r = yamlRoutes("g.yml", FILES["gateway/src/main/resources/application.yml"] as string);
    expect(r.map((x) => [x.id, x.host, x.paths, x.filters, x.line])).toEqual([
      ["orders", "orders-service", ["/api/v1/orders/**"], [], 7],
      ["billing-short", "billing-service", ["/billing/**"], ["StripPrefix=1"], 11],
      ["legacy", "legacy.example", ["/api/v1/billing/**"], [], 19],
      ["by-host", "billing-service", [], [], 22],
    ]);
    const dotted = yamlRoutes(
      "d.yml",
      "---\nspring.cloud.gateway.routes:\n- id: a\n  uri: lb://x\n  predicates:\n  - Path=/a/**,/b\n",
    );
    expect(dotted.map((x) => [x.id, x.paths])).toEqual([["a", ["/a/**", "/b"]]]);
    expect(parseYaml("a: [x, 'y']\n")[0]).toMatchObject({ kind: "map" });
  });

  it("reads the routes of a properties file, the expanded predicate included", () => {
    const r = propertiesRoutes(
      "a.properties",
      "spring.cloud.gateway.routes[1].id=b\nspring.cloud.gateway.routes[1].uri=lb://y\n" +
        "spring.cloud.gateway.routes[1].predicates[0].name=Path\nspring.cloud.gateway.routes[1].predicates[0].args.pattern=/y/**\n" +
        "spring.cloud.gateway.routes[0].id=a\nspring.cloud.gateway.routes[0].uri=lb://x\nspring.cloud.gateway.routes[0].predicates[0]=Path=/x/**\n",
    );
    expect(r.map((x) => [x.id, x.host, x.paths])).toEqual([
      ["a", "x", ["/x/**"]],
      ["b", "y", ["/y/**"]],
    ]);
  });

  it("reads the host a uri names, a placeholder taking its default, and the paths a pattern serves", () => {
    expect(hostOfUri("lb://${X_HOST:ts-x-service}")).toBe("ts-x-service");
    expect(hostOfUri("lb:ws://chat")).toBe("chat");
    expect(hostOfUri("http://user@h:8080/p")).toBe("h");
    expect(hostOfUri("lb://${X_HOST}")).toBeNull();
    expect(hostOfUri("forward:/local")).toBeNull();
    expect(underPattern("/api/v1/orders/**", "/api/v1/orders/{id}")).toBe(true);
    expect(underPattern("/api/v1/orders/**", "/api/v1/orders")).toBe(true);
    expect(underPattern("/api/v1/orders/**", "/api/v1/ordersx/a")).toBe(false);
    expect(underPattern("/api/*/orders", "/api/v2/orders")).toBe(true);
    expect(underPattern("/api/v1/billing/pay", "/api/v1/billing/pay/now")).toBe(false);
    expect(underPattern("/a/**", "*.do")).toBe(false);
  });
});

describe("with the map of the parts", () => {
  let p: Awaited<ReturnType<typeof parse>>;
  beforeAll(async () => {
    p = await parse({ APPLICATION_PATHS: MAP, REMOTE_GRAPHS: "web_ui/shop" });
  });

  it("writes one gateway_route per Path predicate, linked to the entry points of the part its uri names", () => {
    const gw = p.nodes.filter((n) => n.attributes?.kind === "gateway_route");
    expect(gw.map((n) => [n.key, n.attributes?.route_id, n.attributes?.application])).toEqual([
      ["entry_point:ANY:/api/v1/billing/**", "legacy", "gateway"],
      ["entry_point:ANY:/api/v1/billing/pay", "pay", "gateway"],
      ["entry_point:ANY:/api/v1/orders/**", "orders", "gateway"],
      ["entry_point:ANY:/billing/**", "billing-short", "gateway"],
    ]);
    expect(routes(p.links, "entry_point:ANY:/api/v1/orders/**")).toEqual([
      ["entry_point:GET:/api/v1/orders/{id}", "run"],
      ["entry_point:POST:/api/v1/orders/refund", "run"],
    ]);
    expect(routes(p.links, "entry_point:ANY:/api/v1/billing/pay")).toEqual([
      ["entry_point:POST:/api/v1/billing/pay", "run"],
    ]);
  });

  it("matches on the path alone, a hypothesis, when the uri names no part; declares a gap when a filter rewrites", () => {
    expect(routes(p.links, "entry_point:ANY:/api/v1/billing/**")).toEqual([
      ["entry_point:POST:/api/v1/billing/pay", "guess"],
    ]);
    expect(routes(p.links, "entry_point:ANY:/billing/**")).toEqual([
      ["unresolved:url:ANY lb://billing-service/billing/**", "run"],
    ]);
    const gap = p.nodes.find((n) => n.key === "unresolved:url:ANY lb://billing-service/billing/**");
    expect(gap?.attributes?.hint).toMatch(/StripPrefix=1 rewrites the path, which is noted, not applied/);
    expect(p.r.stats.gateway).toEqual({
      routes: 5,
      paths: 4,
      linked: 3,
      guessed: 1,
      gaps: 1,
      links: 4,
      without_path: 1,
    });
  });

  it("asserts the calls through a helper whose body only builds scheme:// + its parameter, never another helper's", () => {
    expect(remote(p.links)).toEqual([
      ["audit", "entry_point:POST:/api/v1/orders/refund", "guess"],
      ["order", "entry_point:GET:/api/v1/orders/{id}", "run"],
      ["refund", "entry_point:POST:/api/v1/orders/refund", "run"],
    ]);
    expect(p.r.stats.remote).toMatchObject({ calls: 3, linked: 3, guessed: 1, host_named: 2 });
  });

  it("writes the application on every entry point, and counts what it saw and did not read", () => {
    const entries = p.nodes.filter((n) => n.type === "entry_point");
    expect(entries.every((n) => typeof n.attributes?.application === "string")).toBe(true);
    expect(entries.find((n) => n.key === "entry_point:POST:/api/v1/billing/pay")?.attributes?.application).toBe(
      "billing-service",
    );
    expect(p.r.stats.ignored.gateway_nginx_not_read).toBe(1);
    expect(p.r.header.perimeter?.excludes?.join("\n")).toMatch(/nginx, Kong, Istio/);
    expect(p.r.header.perimeter?.covers).toMatch(/Spring Cloud Gateway .*5 routes, 4 paths/);
  });

  it("writes a delta the kernel accepts", () => {
    const v = checkDelta(
      p.r.header,
      p.items,
      toolPrincipal("web-ui", "web_ui/shop", ["application:shop", "repository:shop"]),
      (ref) =>
        ref.graph === "technical/shop" ? { ontology: "technical", type: ref.key.slice(0, ref.key.indexOf(":")) } : null,
    );
    expect(v).toEqual({ errors: [], endpointErrors: [], missing: [] });
  });
});

describe("without the map", () => {
  it("leaves the helper's calls guesses, the routes hypotheses, and writes no application", async () => {
    const p = await parse({ REMOTE_GRAPHS: "web_ui/shop" });
    expect(remote(p.links).map((x) => x[2])).toEqual(["guess", "guess", "guess"]);
    expect(routes(p.links, "entry_point:ANY:/api/v1/orders/**").map((x) => x[1])).toEqual(["guess", "guess"]);
    expect(p.nodes.some((n) => n.attributes?.application !== undefined)).toBe(false);
  });

  it("a graph without a gateway writes in 1.4.0 the delta 1.3.0 writes", async () => {
    const exclude = { EXCLUDE_DIRS: "gateway,deploy", REMOTE_GRAPHS: "web_ui/shop" };
    const now = await parse(exclude);
    const before = await parse(exclude, "web_ui@1.3.0");
    expect(now.items).toEqual(before.items);
    expect(now.r.stats.gateway).toBeUndefined();
    const entries = await toyRemoteEntries();
    const dir = mkdtempSync(join(tmpdir(), "web-ui-gateway-front-"));
    try {
      const a = await parseFront(dir, { REMOTE_GRAPHS: "web_ui/toyapp=/toyapp", ONTOLOGY: "web_ui@1.4.0" }, entries);
      const b = await parseFront(dir, { REMOTE_GRAPHS: "web_ui/toyapp=/toyapp", ONTOLOGY: "web_ui@1.3.0" }, entries);
      expect(a.items).toEqual(b.items);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("counts the routes of a graph written before 1.4.0 instead of writing them", async () => {
    const p = await parse({ APPLICATION_PATHS: MAP }, "web_ui@1.3.0");
    expect(p.nodes.some((n) => n.attributes?.kind === "gateway_route" || n.attributes?.application)).toBe(false);
    expect(p.r.stats.ignored.gateway_route_needs_1_4_0).toBe(5);
    expect(writesGateway("web_ui@1.3.0")).toBe(false);
    expect(writesGateway("web_ui@1.4.0")).toBe(true);
  });

  it("refuses a map that is not one", () => {
    expect(() => configFromEnv({ APP: "shop", APPLICATION_PATHS: "{" })).toThrow(ConfigError);
    expect(scopeOf("a.java", 'String h(String n) { return "https://" + n; }').hostHelpers.get("h")).toBe("https");
  });
});
