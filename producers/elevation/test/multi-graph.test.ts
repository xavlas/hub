// One database graph per schema (docs/PRE-FIELD-BRIEF.md decision 4): DATABASE_GRAPH is a comma-separated list, and
// when it is unset the elevation reads the database graphs scoped on the application. The elevation takes every
// graph together: a link already names the graph of its target, so a table of the second schema is raised like one
// of the first (the scanner is where a name found in two graphs becomes an ambiguity gap).
import { describe, expect, it } from "vitest";
import { configFromEnv } from "../src/config.ts";
import { McpHub, MemoryHub } from "../src/hub.ts";
import { databaseGraphsOf, scan } from "../src/pipeline.ts";
import { codebase, DB, DB2, pilot, SOURCES } from "./fixture.ts";

async function run(split: boolean, env: Record<string, string> = {}) {
  const { hub } = pilot({ split });
  const c = { ...configFromEnv({ CODEBASE: codebase(SOURCES), ON_BEHALF_OF: "operator", ...env }), concurrency: 2 };
  const log: string[] = [];
  const r = await scan(
    hub,
    c,
    [],
    (m) => log.push(m),
    () => new Date("2026-10-20T20:00:00Z"),
  );
  return { r, log, hub };
}

const outcomes = (rows: readonly { link: string; outcome: string; reason: string; depth?: number | null }[]) =>
  Object.fromEntries(
    rows.map((x) => [x.link.replaceAll(DB2, DB), [x.outcome, x.reason.replaceAll(`${DB}, ${DB2}`, DB), x.depth]]),
  );

describe("DATABASE_GRAPH", () => {
  it("is a list, in order, without duplicates; null when unset or empty", () => {
    expect(configFromEnv({}).databaseGraphs).toBeNull();
    expect(configFromEnv({ DATABASE_GRAPH: " , " }).databaseGraphs).toBeNull();
    expect(configFromEnv({ DATABASE_GRAPH: "database/a, database/b,database/a" }).databaseGraphs).toEqual([
      "database/a",
      "database/b",
    ]);
  });

  it("is read from the hub when unset: the database graphs scoped on the application, in id order", async () => {
    const { hub } = pilot({ split: true });
    const log: string[] = [];
    expect(await databaseGraphsOf(hub, configFromEnv({}), (m) => log.push(m))).toEqual([DB, DB2]);
    expect(log).toEqual([`database graphs of application:pilot: ${DB}, ${DB2}`]);
    // Another application's graphs are not listed, and an application without any falls back to database/<APP>.
    expect(await databaseGraphsOf(hub, configFromEnv({ APP: "other" }), () => {})).toEqual(["database/other"]);
    expect(await databaseGraphsOf(new MemoryHub([], []), configFromEnv({}), () => {})).toEqual([DB]);
  });

  it("is listed through the MCP with the application anchor and the database ontology, page by page", async () => {
    const calls: Record<string, unknown>[] = [];
    const pages = [
      { items: [{ id: "database/pilot-extra" }], next_cursor: "c1" },
      { items: [{ id: "database/pilot" }], next_cursor: null },
    ];
    const client = { call: async (_tool: string, args: Record<string, unknown>) => pages[calls.push(args) - 1] };
    const hub = new McpHub(client as unknown as ConstructorParameters<typeof McpHub>[0]);
    expect(await hub.databaseGraphs("pilot")).toEqual([DB, DB2]);
    expect(calls).toEqual([
      { anchor_id: "application:pilot", ontology: "database", limit: 100 },
      { anchor_id: "application:pilot", ontology: "database", limit: 100, cursor: "c1" },
    ]);
  });

  it("is used as given when set, without asking the hub", async () => {
    const { hub } = pilot({ split: true });
    const before = hub.calls;
    const c = configFromEnv({ DATABASE_GRAPH: `${DB2},${DB}` });
    expect(await databaseGraphsOf(hub, c, () => {})).toEqual([DB2, DB]);
    expect(hub.calls).toBe(before);
  });
});

describe("scan over two database graphs", () => {
  it("raises the same uses as over one graph, the targets of the second schema included", async () => {
    const one = await run(false);
    const two = await run(true);
    expect(outcomes(two.r.report.rows)).toEqual(outcomes(one.r.report.rows));
    expect(two.r.report.summary.by_outcome).toEqual(one.r.report.summary.by_outcome);
    expect(two.r.report.config.databaseGraphs).toEqual([DB, DB2]);
    expect(two.log).toContain(`database graphs of application:pilot: ${DB}, ${DB2}`);
    const payt = two.r.report.rows.find((x) => x.link.includes(`${DB2}::table:PAYT`));
    expect(payt?.outcome).toBe("raised");
    expect(two.r.items.length).toBe(one.r.items.length);
  });

  it("leaves out what lives in a graph DATABASE_GRAPH does not list", async () => {
    const all = await run(true);
    const only = await run(true, { DATABASE_GRAPH: DB });
    expect(only.r.report.config.databaseGraphs).toEqual([DB]);
    expect(only.r.report.summary.examined).toBeLessThan(all.r.report.summary.examined);
    expect(only.r.report.rows.some((x) => x.link.includes(DB2))).toBe(false);
  });

  it("stops when a listed graph does not exist", async () => {
    await expect(run(true, { DATABASE_GRAPH: `${DB},database/pilot-nowhere` })).rejects.toThrow(
      /graph database\/pilot-nowhere does not exist/,
    );
  });
});
