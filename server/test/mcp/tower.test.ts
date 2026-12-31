// The routes of the control tower under /app/api (docs/AGENTIC-BRIEF.md section 8), on a context of fakes: the
// status of the hub, the catalog with its example requests, the list of views, the deletion and the export of a view.
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ElementView, GraphView, SubmissionSummary } from "../../src/contract/index.ts";
import { type AppContext, createHttpServer } from "../../src/mcp/index.ts";
import { DELETE_GO, exportHtml, type HubStatus, loadExamples, type TowerView } from "../../src/mcp/tower.ts";
import { loadCatalog } from "../../src/ontology/index.ts";
import { CATALOG_DIR } from "../ontology/helpers.ts";
import {
  type Call,
  CONFIG,
  fakeContext,
  fakeRegistry,
  GRAPH,
  KEYS,
  NODE,
  PERSON,
  READ_RESULTS,
  SUMMARY,
} from "./fakes.ts";

type Views = { mission: TowerView[]; shipped: TowerView[] };

const REPO_CONFIG = join(CATALOG_DIR, "..", "compose", "config");

function configDir(withSeed = true): string {
  const dir = mkdtempSync(join(tmpdir(), "tower-"));
  copyFileSync(join(REPO_CONFIG, "examples.yaml"), join(dir, "examples.yaml"));
  if (withSeed) copyFileSync(join(REPO_CONFIG, "seed-views.ndjson"), join(dir, "seed-views.ndjson"));
  return dir;
}

const graph = (id: string, ontology: string, extra: Partial<GraphView> = {}): GraphView => ({
  ...GRAPH,
  id,
  ontology,
  ontology_version: "1.0.0",
  ...extra,
});

const viewElement = (key: string, principal: string, at: string, attrs: Record<string, unknown> = {}): ElementView => ({
  ...NODE,
  graph_id: "views",
  ontology: "view@1.1.0",
  type: "view",
  natural_key: key,
  label: key,
  attributes: {
    name: `Name of ${key}`,
    description: "What it shows",
    presentation: "table",
    scope: "anchor",
    parameters: ["application:anchor", "limit:integer?"],
    language: "fr",
    ...attrs,
  } as ElementView["attributes"],
  origin: { ...NODE.origin, principal, person: null, at },
  updated_at: at,
});

describe("routes /app/api", () => {
  const servers: Server[] = [];
  afterEach(async () => {
    for (const s of servers.splice(0)) {
      s.closeAllConnections();
      await new Promise((resolve) => s.close(resolve));
    }
  });

  async function start(ctx: AppContext) {
    const server = createHttpServer(ctx);
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return (method: string, path: string, key: string | undefined = "dev-operator-key") =>
      fetch(`${url}${path}`, { method, headers: key === undefined ? {} : { authorization: `Bearer ${key}` } });
  }

  function context(
    opts: Parameters<typeof fakeContext>[0] = {},
    dir = configDir(),
    extra: Partial<AppContext> = {},
  ): AppContext {
    const base = fakeContext(opts);
    return {
      ...base,
      catalog: loadCatalog(CATALOG_DIR),
      config: { ...CONFIG, audiencesFile: join(dir, "audiences.yaml") },
      ...extra,
    };
  }

  it("answers 401 without a known key, 404 on an unknown path, 405 on a wrong method", async () => {
    const call = await start(context());
    for (const path of ["/app/api/hub", "/app/api/catalog", "/app/api/views"])
      expect((await call("GET", path, "wrong")).status).toBe(401);
    expect((await call("GET", "/app/api/nothing")).status).toBe(404);
    const res = await call("POST", "/app/api/hub");
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET");
    expect((await call("GET", "/app/api/views/Bad%20Slug")).status).toBe(400);
  });

  describe("GET /app/api/hub", () => {
    it("gathers the graphs with their perimeter, the latest code read, the parts read in part, the queue and the activity", async () => {
      const calls: Call[] = [];
      const graphs = [
        graph("technical/shop", "technical", {
          version_at: "2026-12-18T14:30:00.000Z",
          last_replace: { submission_id: "s1", at: "2026-12-18T14:00:00.000Z" },
        }),
        graph("web_ui/shop", "web_ui", {
          version_at: "2026-12-18T15:00:00.000Z",
          perimeter: { covers: "shop", excludes: ["groovy scripts"], coverage: "partial", declared_by: "agent" },
        }),
        graph("functional/shop", "functional", { version_at: "2026-12-18T15:30:00.000Z" }),
        graph("landscape/shop", "landscape", { version_at: "2026-12-17T10:00:00.000Z" }),
      ];
      const columns = ["part", "kind", "anchor", "repository", "technologies", "files", "symbols", "entry_points"];
      const cols = [...columns, "start_points", "data_links", "gaps", "external_dependencies"];
      const asked: string[] = [];
      const ctx = context({
        calls,
        read: {
          listGraphs: async () => ({ items: graphs, next_cursor: null, applying_graphs: [] }),
          // One item waits in technical/shop; the other graphs have an empty queue.
          listPendingDecisions: async (i) => {
            const input = i as { graph_id: string; triage: string[] };
            asked.push(`${input.graph_id}:${input.triage.join(",")}`);
            return input.graph_id === "technical/shop"
              ? READ_RESULTS.listPendingDecisions
              : {
                  ...READ_RESULTS.listPendingDecisions,
                  items: [],
                  counts: { total: 0, by_nature: {}, by_audience: {}, by_triage: {} },
                };
          },
          runView: async () => ({
            ...READ_RESULTS.runView,
            columns: cols,
            rows: [
              ["order-service", "service", null, "shop", ["java"], 40, 400, 12, 0, 3, 0, 0],
              ["voucher-service", "service", null, "shop", ["python"], 8, 50, 0, 0, 0, 0, 0],
              ["mailer", "worker", null, "shop", ["java"], 0, 0, 0, 0, 0, 0, 0],
              ["shop-common", "library", null, "shop", ["java"], 10, 90, 0, 0, 0, 0, 0],
              ["front", "front", null, "front", ["vue"], 30, 100, 0, 0, 0, 0, 0],
            ],
          }),
        },
      });
      const res = await (await start(ctx))("GET", "/app/api/hub");
      expect(res.status).toBe(200);
      const body = (await res.json()) as HubStatus;
      expect(body).toMatchObject({
        version: CONFIG.version,
        neo4j: true,
        queue_length: 2,
        last_backup_at: null,
        code_read_at: "2026-12-18T14:00:00.000Z",
        parts_read_in_part: [
          {
            platform: "application:shop",
            part: "voucher-service",
            kind: "service",
            technologies: ["python"],
            reason: "no_entry_point",
          },
          {
            platform: "application:shop",
            part: "mailer",
            kind: "worker",
            technologies: ["java"],
            reason: "not_loaded",
          },
        ],
        parts_read_in_part_error: null,
        pending: { total: 1, by_nature: { material_to_provide: 1 } },
        recent_submissions: [{ id: SUMMARY.id }],
      });
      // The queue is read graph by graph, and only what waits for a person.
      expect(asked.sort()).toEqual(graphs.map((g) => `${g.id}:human`).sort());
      expect(body.pending.items).toHaveLength(1);
      expect(body.graphs.map((g: { id: string }) => g.id)).toEqual([
        "functional/shop",
        "landscape/shop",
        "technical/shop",
        "web_ui/shop",
      ]);
      expect(body.graphs[3]).toEqual({
        id: "web_ui/shop",
        ontology: "web_ui",
        ontology_version: "1.0.0",
        coverage: "partial",
        covers: "shop",
        excludes: ["groovy scripts"],
        declared_by: "agent",
        last_write_at: "2026-12-18T15:00:00.000Z",
        nodes: 1,
        links: 1,
      });
      expect(calls.find((c) => c.method === "runView")?.args[0]).toEqual({
        view: "view:parts_status",
        parameters: { application: "application:shop" },
        limit: 1000,
      });
    });

    it("keeps what a person grants when the queue is longer than what it lists", async () => {
      const page = READ_RESULTS.listPendingDecisions;
      const [one] = page.items as [(typeof page.items)[number]];
      const many = Array.from({ length: 120 }, (_, i) => ({ ...one, id: `q${i}`, nature: "question_to_ask" as const }));
      const ctx = context({
        read: {
          listGraphs: async () => ({
            items: [graph("governance", "governance"), graph("workshop/shop", "workshop")],
            next_cursor: null,
            applying_graphs: [],
          }),
          listPendingDecisions: async (i) => ({
            ...page,
            items:
              (i as { graph_id: string }).graph_id === "governance"
                ? [{ ...one, id: "grant", nature: "governance_decision" as const }]
                : many,
          }),
        },
      });
      const body = (await (await (await start(ctx))("GET", "/app/api/hub")).json()) as HubStatus;
      expect(body.pending.items).toHaveLength(100);
      expect(body.pending.items[0]?.id).toBe("grant");
    });

    it("says it does not know the parts read in part when view:parts_status cannot run", async () => {
      const ctx = context({
        read: {
          listGraphs: async () => ({
            items: [graph("landscape/shop", "landscape")],
            next_cursor: null,
            applying_graphs: [],
          }),
          runView: async () => {
            throw Object.assign(new Error("no view view:parts_status"), { code: "NOT_FOUND" });
          },
        },
      });
      const body = (await (await (await start(ctx))("GET", "/app/api/hub")).json()) as HubStatus;
      expect(body.parts_read_in_part).toBeNull();
      expect(body.parts_read_in_part_error).toBe("no view view:parts_status");
      expect(body.code_read_at).toBeNull();
    });

    it("maps a coded read error to its HTTP status", async () => {
      const ctx = context({
        read: {
          listGraphs: async () => {
            throw Object.assign(new Error("too big"), { code: "LIMIT_EXCEEDED" });
          },
        },
      });
      const res = await (await start(ctx))("GET", "/app/api/hub");
      expect(res.status).toBe(413);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("LIMIT_EXCEEDED");
    });
  });

  describe("GET /app/api/catalog", () => {
    it("lists every ontology with its types and ends, its graphs here, and the examples this hub can answer", async () => {
      const ctx = context({
        read: {
          listGraphs: async () => ({
            items: [graph("web_ui/shop", "web_ui", { perimeter: { covers: "shop", coverage: "partial" } })],
            next_cursor: null,
            applying_graphs: [],
          }),
          catalog: () => ({ ...READ_RESULTS.catalog, ontologies: [] }),
        },
      });
      const res = await (await start(ctx))("GET", "/app/api/catalog");
      expect(res.status).toBe(200);
      const { ontologies } = (await res.json()) as { ontologies: Record<string, unknown>[] };
      const names = ontologies.map((o) => o.name);
      expect(names).toHaveLength(15);
      const web = ontologies.find((o) => o.name === "web_ui") as {
        version: string;
        versions: string[];
        graphs: unknown[];
        node_types: { name: string }[];
        link_types: { name: string; class: string; sources: string[]; targets: string[] }[];
        examples: { request: string; answerable: boolean; missing: string[] }[];
      };
      expect(web.version).toBe("1.5.0");
      expect(web.versions).toEqual(["1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0", "1.5.0"]);
      expect(web.graphs).toEqual([{ id: "web_ui/shop", coverage: "partial", last_write_at: GRAPH.version_at }]);
      expect(web.node_types.map((t) => t.name)).toContain("entry_point");
      const routes = web.link_types.find((l) => l.name === "routes_to");
      expect(routes?.class).toBe("depends_on");
      expect(routes?.sources).toContain("entry_point");
      // An end in another ontology is named with it.
      expect(web.link_types.find((l) => l.name === "calls_ajax")?.targets).toContain("technical/route");
      // One example needs only web_ui, one also technical, which has no graph here.
      expect(web.examples.filter((x) => x.answerable)).toHaveLength(2);
      expect(web.examples.find((x) => !x.answerable)?.missing).toEqual(["technical"]);
      const technical = ontologies.find((o) => o.name === "technical") as { graphs: unknown[] };
      expect(technical.graphs).toEqual([]);
    });

    it("has no example when the file is absent, and refuses an invalid file with a hint", async () => {
      const empty = mkdtempSync(join(tmpdir(), "tower-"));
      const call = await start(context({}, empty));
      const { ontologies } = (await (await call("GET", "/app/api/catalog")).json()) as {
        ontologies: { examples: unknown[] }[];
      };
      expect(ontologies.every((o) => o.examples.length === 0)).toBe(true);
      writeFileSync(join(empty, "examples.yaml"), "kanopai_examples: 1\nexamples:\n  web_ui:\n    - request: x\n");
      await expect(loadExamples(join(empty, "examples.yaml"))).rejects.toThrow(/needs/);
    });
  });

  describe("views", () => {
    const VIEWS = [
      viewElement("view:parts_map", "steward", "2026-12-01T09:00:00.000Z"),
      viewElement("view:floors", "agent", "2026-12-18T11:15:00.000Z"),
      viewElement("view:shared_tables", "agent", "2026-12-17T10:00:00.000Z"),
    ];
    const read = {
      findElements: async (i: unknown) => {
        const prefix = (i as { natural_key_prefix?: string }).natural_key_prefix;
        const items = prefix === undefined ? VIEWS : VIEWS.filter((v) => v.natural_key.startsWith(prefix));
        return { items, next_cursor: null, applying_graphs: [] };
      },
      getGraph: async () => ({ ...READ_RESULTS.getGraph, id: "views", ontology: "view", ontology_version: "1.1.0" }),
    };

    it("lists the views written for the mission apart from the shipped ones, with form, author and date", async () => {
      const body = (await (await (await start(context({ read })))("GET", "/app/api/views")).json()) as Views;
      expect(body.mission.map((v: { key: string }) => v.key)).toEqual(["view:floors", "view:shared_tables"]);
      expect(body.shipped.map((v: { key: string }) => v.key)).toEqual(["view:parts_map"]);
      expect(body.mission[0]).toEqual({
        key: "view:floors",
        name: "Name of view:floors",
        description: "What it shows",
        presentation: "table",
        scope: "anchor",
        parameters: ["application:anchor", "limit:integer?"],
        language: "fr",
        author: "agent",
        on_behalf_of: null,
        created_at: "2026-12-18T11:15:00.000Z",
        updated_at: "2026-12-18T11:15:00.000Z",
        shipped: false,
      });
    });

    it("lists every view as a mission view when the hub has no seed file next to its config, none without a views graph", async () => {
      const body = (await (
        await (
          await start(context({ read }, configDir(false)))
        )("GET", "/app/api/views")
      ).json()) as Views;
      expect(body.mission).toHaveLength(3);
      const none = context({
        read: {
          findElements: async () => {
            throw Object.assign(new Error("no graph views"), { code: "NOT_FOUND" });
          },
        },
      });
      expect(await (await (await start(none))("GET", "/app/api/views")).json()).toEqual({ mission: [], shipped: [] });
    });

    it("deletes a mission view by a submission of the caller; the solo reviewer's click is his go", async () => {
      const calls: Call[] = [];
      const pending: SubmissionSummary = {
        ...SUMMARY,
        graph_id: "views",
        status: "pending_review",
        review: { ...SUMMARY.review, required: true, reasons: ["always_review"], mode: null },
      };
      const ctx = context(
        {
          calls,
          read,
          submissions: {
            submit: async () => ({ ...pending, diff: null }),
            review: async () => ({ ...pending, status: "approved" }),
            waitDone: async () => {},
            get: async () => ({ ...pending, status: "applied", diff: null }),
          },
        },
        configDir(),
        { principals: { ...fakeRegistry(), soloReviewer: PERSON.id } },
      );
      const res = await (await start(ctx))("DELETE", "/app/api/views/floors");
      expect(res.status).toBe(200);
      // it answers once the hub has applied the deletion, not when it was only granted
      expect(await res.json()).toMatchObject({ deleted: true, submission: { status: "applied" } });
      expect(calls.map((c) => c.method).filter((m) => ["review", "waitDone", "get"].includes(m))).toEqual([
        "review",
        "waitDone",
        "get",
      ]);
      const submit = calls.find((c) => c.method === "submit");
      expect(submit?.args[1]).toEqual({
        graph: "views",
        ontology: "view@1.1.0",
        title: "Delete view:floors from the control tower",
      });
      expect(submit?.args[2]).toEqual([
        { op: "remove", ref: { key: "view:floors" }, reason: "deleted from the control tower" },
      ]);
      expect(calls.find((c) => c.method === "review")?.args.slice(1)).toEqual([
        SUMMARY.id,
        "approve",
        DELETE_GO,
        SUMMARY.diff_hash,
      ]);
    });

    it("leaves the deletion pending for another person on a hub of several people (202)", async () => {
      const calls: Call[] = [];
      const ctx = context({
        calls,
        read,
        submissions: { submit: async () => ({ ...SUMMARY, status: "pending_review", diff: null }) },
      });
      const res = await (await start(ctx))("DELETE", "/app/api/views/floors");
      expect(res.status).toBe(202);
      expect(await res.json()).toMatchObject({ deleted: false, submission: { status: "pending_review" } });
      expect(calls.some((c) => c.method === "review")).toBe(false);
    });

    it("refuses a shipped view, an unknown one, and a key that reads only", async () => {
      const call = await start(context({ read }));
      expect((await call("DELETE", "/app/api/views/parts_map")).status).toBe(409);
      expect((await call("DELETE", "/app/api/views/nothing")).status).toBe(404);
      const readOnly = context({ read }, configDir(), {
        principals: fakeRegistry({ ...KEYS, "read-key": { ...PERSON, id: "reader", kind: "tool" } }),
        keys: { readOnly: (id: string) => id === "reader" } as unknown as AppContext["keys"],
      });
      expect((await (await start(readOnly))("DELETE", "/app/api/views/floors", "read-key")).status).toBe(403);
    });

    it("exports a view as a standalone HTML file, its parameters typed from the query string", async () => {
      const calls: Call[] = [];
      const ctx = context({
        calls,
        read: {
          ...read,
          runView: async () => ({
            ...READ_RESULTS.runView,
            columns: ["part", "node"],
            rows: [["<order>", READ_RESULTS.runView.rows[0]?.[2] ?? null]],
            truncated: true,
          }),
        },
      });
      const res = await (await start(ctx))("GET", "/app/api/views/floors/export?application=application:shop&limit=5");
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
      expect(res.headers.get("content-disposition")).toBe('attachment; filename="floors.html"');
      expect(calls.find((c) => c.method === "runView")?.args[0]).toEqual({
        view: "view:floors",
        parameters: { application: "application:shop", limit: 5 },
        limit: 1000,
      });
      const html = await res.text();
      expect(html).toMatch(/^<!DOCTYPE html>/);
      expect(html).toContain("<h1>Name of view:floors</h1>");
      expect(html).toContain("<td>&lt;order&gt;</td>");
      expect(html).toContain("<td>Settlement (process:settlement)</td>");
      expect(html).toContain("les suivantes ne sont pas dans ce fichier");
      expect(html).not.toMatch(/<script/);
    });
  });
});

describe("exportHtml", () => {
  it("escapes every text it writes", () => {
    const html = exportHtml(
      {
        key: "view:x",
        name: "<b>",
        description: '"quoted" & more',
        presentation: "table",
        scope: "hub",
        parameters: [],
        language: null,
        author: "agent",
        on_behalf_of: null,
        created_at: "2026-12-18T11:15:00.000Z",
        updated_at: "2026-12-18T11:15:00.000Z",
        shipped: false,
      },
      {},
      { columns: ["<c>"], rows: [[["a", "b"]]], truncated: false },
      new Date("2026-12-18T16:00:00.000Z"),
    );
    expect(html).toContain("<title>&lt;b&gt;</title>");
    expect(html).toContain("&quot;quoted&quot; &amp; more");
    expect(html).toContain("<th>&lt;c&gt;</th>");
    expect(html).toContain("<td>a, b</td>");
    expect(html).toContain("1 lignes.");
  });
});

describe("compose/config/examples.yaml", () => {
  it("gives two or three requests to every ontology of the catalog, each needing ontologies the catalog has", async () => {
    const catalog = loadCatalog(CATALOG_DIR);
    const names = [...new Set(catalog.list().map((o) => o.name))].sort();
    const examples = await loadExamples(join(REPO_CONFIG, "examples.yaml"));
    expect(Object.keys(examples).sort()).toEqual(names);
    for (const [name, list] of Object.entries(examples)) {
      expect(list.length, name).toBeGreaterThanOrEqual(2);
      expect(list.length, name).toBeLessThanOrEqual(3);
      for (const x of list) {
        expect(x.needs, x.request).toContain(name);
        for (const n of x.needs) expect(names, x.request).toContain(n);
        // Written in French for the tower: no request is left in English.
        expect(x.request, name).toMatch(
          /[àâçéèêëîïôûùü]|\b(Quel|Quelle|Quels|Quelles|Qui|Qu'|Dessine|Fais|Où|Depuis)\b/,
        );
      }
    }
    expect(readFileSync(join(REPO_CONFIG, "examples.yaml"), "utf8")).toMatch(/^# Example requests per ontology/);
  });
});
