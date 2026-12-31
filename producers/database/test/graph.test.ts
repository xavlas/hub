// One database graph per schema (docs/PRE-FIELD-BRIEF.md decision 3, docs/DECISIONS.md 16.5): DATABASE_GRAPH names
// the graph the delta replaces, the second schema of the toy application is read into database/toyapp-audit, and the
// kernel accepts that id in database@1.1.0 (cardinality many_per_scope), not in 1.0.0.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem } from "@kanopai/server/contract";
import { afterAll, describe, expect, it } from "vitest";
import { ConfigError, configFromEnv, scratchPath } from "../src/config.ts";
import { ONTOLOGY_REF } from "../src/delta.ts";
import { openDelta, parseSchema } from "../src/pipeline.ts";
import { checkDelta } from "./ontology-check.ts";

const TOY = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "fixtures", "toy-webapp");
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

async function parse(schemaDir: string, owner: string, graph?: string) {
  const dir = mkdtempSync(join(tmpdir(), "db-graph-"));
  dirs.push(dir);
  const r = parseSchema({
    app: "toyapp",
    ...(graph === undefined ? {} : { graph }),
    repo: "toyapp",
    codebase: TOY,
    schemaDir,
    owner,
    scratch: null,
    deltaFile: join(dir, "delta.ndjson"),
    onBehalfOf: null,
    now: new Date("2026-10-20T12:00:00Z"),
  });
  const d = await openDelta(r.deltaFile);
  const items: DeltaItem[] = [];
  for await (const item of d.items) items.push(item);
  const keys = items.flatMap((item) => (item.op === "upsert_node" ? [item.key] : []));
  return { header: r.header, items, keys };
}

describe("DATABASE_GRAPH", () => {
  it("defaults to database/<APP>, with the files of a run named after it", () => {
    const c = configFromEnv({ APP: "toyapp", WORKDIR: "/w" });
    expect(c.graph).toBe("database/toyapp");
    expect(c.deltaFile).toBe("/w/database-toyapp.ndjson");
    expect(scratchPath(c)).toBe("/w/database-toyapp.kanopai.db");
  });

  it("names the graph of one schema, and keeps the files of two schemas apart", () => {
    const c = configFromEnv({ APP: "toyapp", DATABASE_GRAPH: "database/toyapp-audit", WORKDIR: "/w" });
    expect(c.graph).toBe("database/toyapp-audit");
    expect(c.deltaFile).toBe("/w/database-toyapp-audit.ndjson");
    expect(scratchPath(c)).toBe("/w/database-toyapp-audit.kanopai.db");
  });

  it("refuses a graph id that is not under the database ontology's glob", () => {
    expect(() => configFromEnv({ DATABASE_GRAPH: "technical/toyapp" })).toThrow(ConfigError);
    expect(() => configFromEnv({ DATABASE_GRAPH: "database/Toy App" })).toThrow(/DATABASE_GRAPH/);
  });

  it("refuses a graph id the kernel would refuse for the application: another application, another suffix", () => {
    for (const graph of ["database/other-audit", "database/toyappaudit", "database/toyapp_audit", "database/toyapp-"])
      expect(() => configFromEnv({ APP: "toyapp", DATABASE_GRAPH: graph }), graph).toThrow(
        "a graph of application:toyapp is database/toyapp or database/toyapp-<schema>",
      );
    expect(configFromEnv({ APP: "toyapp", DATABASE_GRAPH: "database/toyapp-audit-2" }).graph).toBe(
      "database/toyapp-audit-2",
    );
  });

  it("is the graph of the delta header, the scope staying the application's anchors", async () => {
    const { header, keys } = await parse("db-audit", "AUDIT", "database/toyapp-audit");
    expect(header).toMatchObject({
      graph: "database/toyapp-audit",
      scope: ["application:toyapp", "repository:toyapp"],
      replace_scope: "graph",
    });
    expect(header.title).toContain("Oracle schema AUDIT of toyapp");
    expect(keys).toEqual(expect.arrayContaining(["schema:AUDIT", "table:ORDER_AUDIT", "sequence:SEQ_AUDIT"]));
    expect(keys).not.toContain("table:ORDERS");
  });

  it("writes database@1.1.0, whose header and items pass the kernel's checks; 1.0.0 refused the second graph", async () => {
    const { header, items } = await parse("db-audit", "AUDIT", "database/toyapp-audit");
    expect(ONTOLOGY_REF).toBe("database@1.1.0");
    expect(header.ontology).toBe(ONTOLOGY_REF);
    expect(checkDelta(header, items)).toEqual({
      errors: [],
      warnings: 0,
      duplicateKeys: [],
      missingEndpoints: [],
      endpointErrors: [],
    });
    const before = checkDelta({ ...header, ontology: "database@1.0.0" }, items);
    expect(before.errors.map((e) => `${e.code}: ${e.message}`)).toEqual([
      'graph_id_mismatch: a database graph with this scope has id "database/toyapp", not "database/toyapp-audit"',
    ]);
  });

  it("keeps database/<app> for the first schema when no graph is given", async () => {
    const { header, keys } = await parse("db", "TOYAPP");
    expect(header.graph).toBe("database/toyapp");
    expect(keys).toContain("table:ORDERS");
    expect(keys).not.toContain("table:ORDER_AUDIT");
  });
});
