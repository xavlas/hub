import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  connect,
  ensureHub,
  ensureReaderUser,
  ensureSchema,
  hubSeq,
  readLayer,
  runRead,
  type Store,
} from "../../src/store/index.ts";
import { SCHEMA_CONSTRAINT_NAMES, SCHEMA_INDEX_NAMES } from "../../src/store/schema.ts";
import { resetDb, testStore, testStoreConfig } from "../neo4j/harness.ts";

let s: Store;

beforeAll(async () => {
  s = await testStore();
  await resetDb(s);
});

afterAll(async () => {
  await s.close();
});

describe("ensureSchema", () => {
  it("is idempotent and creates every constraint and index of DESIGN.md 2.3", async () => {
    // A database created by an earlier schema still holds the superseded index; ensureSchema drops it.
    const session = s.writer.session({ database: s.database });
    try {
      await session.run(
        "CREATE FULLTEXT INDEX node_search IF NOT EXISTS FOR (n:Node) ON EACH [n.label, n.natural_key]",
      );
    } finally {
      await session.close();
    }
    const first = await ensureSchema(s);
    const second = await ensureSchema(s);
    expect(second).toEqual(first);
    expect(SCHEMA_CONSTRAINT_NAMES).toHaveLength(7 + 10);
    expect(SCHEMA_INDEX_NAMES).toHaveLength(19 + 80);
    for (const name of SCHEMA_CONSTRAINT_NAMES) expect(first.constraints).toContain(name);
    for (const name of SCHEMA_INDEX_NAMES) expect(first.indexes).toContain(name);

    const constraints = await runRead(
      s,
      "kernel",
      "SHOW CONSTRAINTS YIELD name, type, entityType, labelsOrTypes, properties RETURN *",
    );
    const byName = new Map(constraints.map((c) => [c.name as string, c]));
    expect(byName.get("node_key")).toMatchObject({
      type: "UNIQUENESS",
      entityType: "NODE",
      labelsOrTypes: ["Node"],
      properties: ["graph_id", "natural_key"],
    });
    expect(byName.get("link_id_depends_on")).toMatchObject({
      type: "RELATIONSHIP_UNIQUENESS",
      entityType: "RELATIONSHIP",
      labelsOrTypes: ["DEPENDS_ON"],
      properties: ["id"],
    });
    expect(byName.get("hub_id")).toMatchObject({ labelsOrTypes: ["_Hub"] });

    const indexes = await runRead(
      s,
      "kernel",
      "SHOW INDEXES YIELD name, type, state, labelsOrTypes, properties RETURN *",
    );
    const idx = new Map(indexes.map((i) => [i.name as string, i]));
    for (const name of SCHEMA_INDEX_NAMES) expect(idx.get(name)?.state, name).toBe("ONLINE");
    expect(idx.get("node_label_text")).toMatchObject({ type: "TEXT", properties: ["label"] });
    expect(idx.get("node_search")).toBeUndefined();
    expect(idx.get("node_scoped_search")).toMatchObject({
      type: "FULLTEXT",
      labelsOrTypes: ["Node"],
      properties: ["label", "natural_key", "graph_id", "anchor_ref"],
    });
    expect(idx.get("anchor_search")).toMatchObject({
      type: "FULLTEXT",
      labelsOrTypes: ["Anchor"],
      properties: ["label", "natural_key"],
    });
    expect(idx.get("node_graph_status")).toMatchObject({
      type: "RANGE",
      properties: ["graph_id", "status", "retired"],
    });
    expect(idx.get("link_xtgt_contradicts")).toMatchObject({
      labelsOrTypes: ["CONTRADICTS"],
      properties: ["cross_graph_target"],
    });
  });
});

describe("ensureReaderUser", () => {
  const user = `kanopai_reader_t${Date.now().toString(36)}`;
  const config = testStoreConfig();

  afterAll(async () => {
    const session = s.writer.session({ database: "system" });
    try {
      await session.run("DROP USER $user IF EXISTS", { user });
    } finally {
      await session.close();
    }
  });

  it("creates the user, then reports it exists, and the reader driver can read", async () => {
    expect(await ensureReaderUser(s, user, "first-password")).toBe("created");
    expect(await ensureReaderUser(s, user, "first-password")).toBe("exists");
    const r = await connect({ ...config, readerUser: user, readerPassword: "first-password" });
    try {
      const rows = await readLayer(
        r,
        async (tx) => (await tx.run("MATCH (h:_Hub {id: 'hub'}) RETURN h.id AS id")).records,
      );
      expect(rows.map((x) => x.get("id"))).toEqual(["hub"]);
      expect(await runRead(r, "layer", "RETURN 1 AS one")).toEqual([{ one: 1 }]);
    } finally {
      await r.close();
    }
  });

  it("resets the password when the configured one no longer authenticates", async () => {
    expect(await ensureReaderUser(s, user, "second-password")).toBe("exists");
    const ok = await s.writer.verifyAuthentication({
      auth: { scheme: "basic", principal: user, credentials: "second-password" },
    });
    expect(ok).toBe(true);
  });

  it("is what the store's reader driver uses (kanopai_reader of the test config)", async () => {
    const who = await runRead(s, "layer", "SHOW CURRENT USER YIELD user RETURN user");
    expect(who).toEqual([{ user: config.readerUser }]);
  });
});

describe("connect", () => {
  it("fails fast with an explicit message on a wrong password", async () => {
    const config = testStoreConfig();
    const started = Date.now();
    await expect(connect({ ...config, password: "wrong", connectRetries: 10, retryDelayMs: 1000 })).rejects.toThrow(
      /cannot connect to Neo4j at .* after 1 attempt\(s\)/,
    );
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it("retries an unreachable server the configured number of times", async () => {
    const config = testStoreConfig();
    await expect(
      connect({ ...config, uri: "bolt://127.0.0.1:1", connectRetries: 3, retryDelayMs: 10 }),
    ).rejects.toThrow(/after 3 attempt\(s\)/);
  });
});

describe("hub", () => {
  it("ensureHub is idempotent and the sequence starts at 0", async () => {
    await ensureHub(s);
    await ensureHub(s);
    expect(await hubSeq(s)).toBe(0);
    const hubs = await runRead(s, "kernel", "MATCH (h:_Hub) RETURN count(h) AS n");
    expect(hubs).toEqual([{ n: 1 }]);
  });
});

describe("runRead", () => {
  it("returns plain records", async () => {
    const rows = await runRead(
      s,
      "kernel",
      "RETURN 42 AS n, [1, 2] AS l, datetime('2026-10-13T15:30:12Z') AS at, {a: 1} AS m",
    );
    expect(rows).toEqual([{ n: 42, l: [1, 2], at: "2026-10-13T15:30:12Z", m: { a: 1 } }]);
  });
});
