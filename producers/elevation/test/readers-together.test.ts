// The readers put together as a hub chains them, on a small shared repository written here: the shop of
// producers/data-access/test/spring-shop (the orders service), a second service that calls it through a home-made
// address helper, and a Spring Cloud Gateway. The technical graph is the one CodeGraph 1.6.2 writes, a route node for
// every Spring mapping: web_ui then writes no entry point of its own for them (one URL, one element), and the calls,
// the gateway routes and the chain must reach those technical routes. Written after the merge of lot 2, where each
// reader was green alone and the gateway and the calls found nothing together.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DeltaItem, ElementView, SubmissionHeader } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DatabaseIndex, MemoryTechnicalIndex, type TechFile, type TechSymbol } from "../../data-access/src/hub.ts";
import { scanToDelta } from "../../data-access/src/pipeline.ts";
import { SHOP_CALLS, SHOP_ROOT, shopTechnicalFiles } from "../../data-access/test/spring-shop.ts";
import { configFromEnv as webUiConfig } from "../../web-ui/src/config.ts";
import { codegraphQualifiedName, readJava } from "../../web-ui/src/java.ts";
import { parseToDelta } from "../../web-ui/src/pipeline.ts";
import { type ChainResult, chainScan, chainSettingsFromEnv, shortName } from "../src/chain.ts";
import { configFromEnv } from "../src/config.ts";
import { MemoryHub } from "../src/hub.ts";
import { link as fixtureLink, node } from "./fixture.ts";

const T = "technical/shop";
const W = "web_ui/shop";
const DA = "data_access/shop";
const NOW = new Date("2026-12-17T10:00:00Z");

const EXTRA: Record<string, string> = {
  "reports/src/main/java/reports/ReportController.java": `package reports;
@RestController
@RequestMapping("/reports")
public class ReportController {
  private RestTemplate restTemplate;
  private String getServiceUrl(String serviceName) {
    return "http://" + serviceName;
  }
  @GetMapping("/{id}")
  public Report get(@PathVariable String id) {
    return restTemplate.getForObject(getServiceUrl("orders") + "/orders/" + id, Report.class);
  }
}
`,
  "gateway/src/main/resources/application.yml": `spring:
  cloud:
    gateway:
      routes:
        - id: orders
          uri: lb://\${ORDERS_HOST:orders}
          predicates:
            - Path=/orders/**
`,
};
const MAP = JSON.stringify({
  applications: { orders: ["src/"], reports: ["reports/"], gateway: ["gateway/"] },
});

let root: string;
beforeAll(() => {
  root = join(mkdtempSync(join(tmpdir(), "readers-together-")), "shop");
  cpSync(SHOP_ROOT, root, { recursive: true });
  for (const [path, text] of Object.entries(EXTRA)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
});
afterAll(() => rmSync(dirname(root), { recursive: true, force: true }));

function read(file: string): { header: SubmissionHeader; items: DeltaItem[] } {
  const lines = readFileSync(file, "utf8").trim().split("\n");
  return {
    header: (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header,
    items: lines.slice(1).map((l) => JSON.parse(l) as DeltaItem),
  };
}

/** The symbols of every Java file, and with `routes` the route nodes CodeGraph 1.6.2 writes for the given mappings. */
function technicalFiles(routes: { path: string; url: string; method: string; line: number }[]) {
  const files: Record<string, Omit<TechFile, "key">> = shopTechnicalFiles();
  for (const [path, text] of Object.entries(EXTRA)) {
    if (!path.endsWith(".java")) continue;
    const j = readJava(text);
    const symbols: TechSymbol[] = [];
    for (const t of j.types) {
      const qn = codegraphQualifiedName(j.pkg, t.name);
      symbols.push({ key: `class:${path}#${qn}`, type: "class", name: t.name, qualifiedName: qn, ...lines(t) });
      for (const m of t.methods) {
        const mq = codegraphQualifiedName(j.pkg, t.name, m.name);
        symbols.push({ key: `method:${path}#${mq}`, type: "method", name: m.name, qualifiedName: mq, ...lines(m) });
      }
    }
    files[path] = { symbols, truncated: false };
  }
  const seen = new Map<string, number>();
  for (const r of routes) {
    const qn = `${r.path}::route:${r.url}`;
    // CodeGraph numbers a second symbol of the same qualified name (GET and DELETE of one path): ~1, ~2...
    const n = seen.get(qn) ?? 0;
    seen.set(qn, n + 1);
    (files[r.path] as Omit<TechFile, "key">).symbols.push({
      key: `route:${r.path}#${qn}${n > 0 ? `~${n}` : ""}`,
      type: "route",
      name: `${r.method} ${r.url}`,
      qualifiedName: qn,
      startLine: r.line,
      endLine: r.line,
    });
  }
  return files;
}
const lines = (x: { startLine: number; endLine: number }) => ({ startLine: x.startLine, endLine: x.endLine });

interface Run {
  webUi: { header: SubmissionHeader; items: DeltaItem[] };
  chain: ChainResult;
}

/** data_access, web_ui and the chain over one in-memory hub, the technical graph with or without its route nodes. */
async function run(withRoutes: boolean): Promise<Run> {
  const tag = withRoutes ? "routes" : "plain";
  const webEnv = { APP: "shop", CODEBASE: root, REMOTE_GRAPHS: W, APPLICATION_PATHS: MAP };
  // The mappings as web_ui reads them when the technical graph has no route node: where CodeGraph puts its routes.
  const first = await parseToDelta({
    ...webUiConfig({ ...webEnv, DELTA_FILE: join(root, "..", `probe-${tag}.ndjson`) }),
    technical: new MemoryTechnicalIndex(T, technicalFiles([])),
    now: NOW,
  });
  const mappings = first.scan.entries
    .filter((e) => e.kind === "spring_route")
    .map((e) => ({ path: e.declaredIn, url: e.url, method: e.httpMethod, line: e.line }));
  const files = technicalFiles(withRoutes ? mappings : []);
  const technical = () => new MemoryTechnicalIndex(T, files);
  const da = await scanToDelta({
    app: "shop",
    repo: "shop",
    codebase: root,
    exclude: [],
    owner: "",
    technical: technical(),
    database: new DatabaseIndex([], []),
    deltaFile: join(root, "..", `da-${tag}.ndjson`),
    onBehalfOf: null,
    profile: "java",
    now: NOW,
  });
  const wu = await parseToDelta({
    ...webUiConfig({ ...webEnv, DELTA_FILE: join(root, "..", `web-${tag}.ndjson`) }),
    technical: technical(),
    now: NOW,
  });

  const built = new Map<string, ElementView>();
  const keyed = (n: ElementView) => {
    built.set(`${n.graph_id}\u0000${n.natural_key}`, n);
    return n;
  };
  const end = (g: string, k: string) => built.get(`${g}\u0000${k}`) ?? keyed(node(g, "unknown", k));
  const nodes: ElementView[] = [];
  const links: ElementView[] = [];
  for (const [path, f] of Object.entries(files)) {
    nodes.push(keyed(node(T, "file", `file:${path}`, { path })));
    for (const s of f.symbols) {
      nodes.push(keyed(node(T, s.type, s.key, { name: s.name, qualified_name: s.qualifiedName, file_path: path })));
      const parent = f.symbols.find(
        (p) =>
          (p.type === "class" || p.type === "interface") &&
          p !== s &&
          s.qualifiedName.startsWith(`${p.qualifiedName}::`),
      );
      links.push(fixtureLink(T, "contains", end(T, parent ? parent.key : `file:${path}`), end(T, s.key)));
    }
  }
  for (const c of SHOP_CALLS) {
    if (c.type === "unresolved_calls") nodes.push(keyed(node(T, "unresolved_reference", c.target, {}, "gap")));
    links.push(
      fixtureLink(
        T,
        c.type,
        end(T, c.source),
        end(T, c.target),
        {},
        c.type === "unresolved_calls" ? "gap" : "asserted",
      ),
    );
  }
  const webUi = read(wu.deltaFile);
  const dataAccess = read(da.deltaFile);
  for (const [g, d] of [
    [W, webUi],
    [DA, dataAccess],
  ] as const) {
    for (const i of d.items)
      if (i.op === "upsert_node")
        nodes.push(keyed(node(g, i.type, i.key, (i.attributes ?? {}) as never, i.gap ? "gap" : "asserted")));
    for (const i of d.items) {
      if (i.op !== "upsert_link") continue;
      const s = i.source as { key: string; graph?: string };
      const t = i.target as { key: string; graph?: string };
      const guess = (i.evidence ?? []).some((e) => (e as { ref?: string }).ref === "guess");
      links.push(
        fixtureLink(
          g,
          i.type,
          end(s.graph ?? g, s.key),
          end(t.graph ?? g, t.key),
          (i.attributes ?? {}) as never,
          i.gap ? "gap" : guess ? "hypothesis" : "asserted",
        ),
      );
    }
  }
  const hub = new MemoryHub(nodes, links, {
    [T]: { ontology: "technical@1.1.0", version: 1 },
    [W]: { ontology: webUi.header.ontology, version: 1 },
    [DA]: { ontology: dataAccess.header.ontology, version: 1 },
  });
  const env = { APP: "shop", KANOPAI_API_KEY: "k" };
  const chain = await chainScan(
    hub,
    configFromEnv(env),
    chainSettingsFromEnv(env, "shop"),
    () => {},
    () => NOW,
  );
  return { webUi, chain };
}

const reaches = (r: ChainResult) =>
  r.items
    .filter((i) => i.op === "upsert_link")
    .map((i) => {
      const l = i as unknown as { source: { key: string }; target: { key: string }; attributes: { via: string[] } };
      return `${shortName(l.source.key)} -> ${l.target.key} via ${l.attributes.via.slice(0, 3).join(",")}`;
    })
    .sort();

describe("web_ui, data_access and the chain on one technical graph", () => {
  let plain: Run;
  let routes: Run;
  beforeAll(async () => {
    plain = await run(false);
    routes = await run(true);
  });

  it("writes one element per URL: a Spring mapping CodeGraph holds as a route is no web_ui entry point", () => {
    const kinds = (r: Run) =>
      r.webUi.items
        .filter((i) => i.op === "upsert_node" && i.type === "entry_point")
        .map((i) => (i as unknown as { attributes: { kind: string } }).attributes.kind);
    expect(kinds(plain).filter((k) => k === "spring_route")).toHaveLength(5);
    expect(kinds(routes)).toEqual(["gateway_route"]);
  });

  it("links the call and the gateway route to the technical route, asserted, as it links them to entry points", () => {
    const remote = (r: Run) =>
      r.webUi.items
        .filter((i) => i.op === "upsert_link" && (i.type === "calls_remote" || i.type === "routes_to"))
        .map((i) => {
          const l = i as { type: string; target: { key: string; graph?: string }; evidence?: { ref?: string }[] };
          return `${l.type} ${l.target.graph ?? W} ${shortName(l.target.key)} ${l.evidence?.[0]?.ref}`;
        })
        .sort();
    expect(remote(routes)).toEqual([
      "calls_remote technical/shop route:/orders/{id} run",
      "routes_to technical/shop route:/orders run",
      "routes_to technical/shop route:/orders/account/{accountId} run",
      "routes_to technical/shop route:/orders/{id} run",
      "routes_to technical/shop route:/orders/{id} run",
    ]);
    expect(remote(plain)).toHaveLength(5);
    expect(remote(plain).every((x) => x.includes(` ${W} `) && x.endsWith(" run"))).toBe(true);
  });

  it("takes the chain from the gateway and from the calling service to the table, the same tables either way", () => {
    const out = reaches(routes.chain);
    expect(out).toContain("ANY:/orders/** -> unresolved:ORDERS via routes_to,code_implements,calls");
    const report = out.find((o) => o.includes("/reports/{id} -> unresolved:ORDERS"));
    expect(report).toMatch(/via code_implements,calls_remote,code_implements$/);
    const tables = (r: Run) => [...new Set(reaches(r.chain).map((o) => o.replace(/^.* -> (\S+) via.*$/, "$1")))].sort();
    expect(tables(routes)).toEqual(tables(plain));
    expect(routes.chain.report.entry_points).toBe(plain.chain.report.entry_points);
    expect(routes.chain.report.by_outcome).toEqual(plain.chain.report.by_outcome);
  });
});
