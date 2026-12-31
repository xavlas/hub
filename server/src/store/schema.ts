// Physical schema of DESIGN.md 2.3, the read-layer user (section 7) and the hub sequence.
import { REL_TYPE, RELATION_CLASSES } from "../contract/index.ts";
import { readKernel, run, runScalar, writeAutoCommit } from "./driver.ts";
import { toPlain } from "./plain.ts";
import type { SchemaReport, Store } from "./types.ts";

export const NODE_CONSTRAINTS: readonly [name: string, cypher: string][] = [
  ["graph_id", "CREATE CONSTRAINT graph_id IF NOT EXISTS FOR (g:Graph) REQUIRE g.id IS UNIQUE"],
  ["node_id", "CREATE CONSTRAINT node_id IF NOT EXISTS FOR (n:Node) REQUIRE n.id IS UNIQUE"],
  ["node_key", "CREATE CONSTRAINT node_key IF NOT EXISTS FOR (n:Node) REQUIRE (n.graph_id, n.natural_key) IS UNIQUE"],
  ["evidence_id", "CREATE CONSTRAINT evidence_id IF NOT EXISTS FOR (e:Evidence) REQUIRE e.id IS UNIQUE"],
  ["event_id", "CREATE CONSTRAINT event_id IF NOT EXISTS FOR (e:Event) REQUIRE e.id IS UNIQUE"],
  ["submission_id", "CREATE CONSTRAINT submission_id IF NOT EXISTS FOR (s:Submission) REQUIRE s.id IS UNIQUE"],
  ["hub_id", "CREATE CONSTRAINT hub_id IF NOT EXISTS FOR (h:_Hub) REQUIRE h.id IS UNIQUE"],
];

export const NODE_INDEXES: readonly [name: string, cypher: string][] = [
  ["node_scope", "CREATE INDEX node_scope IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.retired)"],
  ["node_graph_type", "CREATE INDEX node_graph_type IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.type, n.retired)"],
  [
    "node_graph_status",
    "CREATE INDEX node_graph_status IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.status, n.retired)",
  ],
  ["node_anchor_ref", "CREATE INDEX node_anchor_ref IF NOT EXISTS FOR (n:Node) ON (n.anchor_ref, n.retired)"],
  // Keyset pages: the same partitions ending with id, so a page reads its rows in id order from the index and stops
  // at LIMIT, instead of reading the whole partition into a Top at every page.
  ["node_scope_id", "CREATE INDEX node_scope_id IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.retired, n.id)"],
  [
    "node_graph_type_id",
    "CREATE INDEX node_graph_type_id IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.type, n.retired, n.id)",
  ],
  [
    "node_graph_status_id",
    "CREATE INDEX node_graph_status_id IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.status, n.retired, n.id)",
  ],
  [
    "node_anchor_ref_id",
    "CREATE INDEX node_anchor_ref_id IF NOT EXISTS FOR (n:Node) ON (n.anchor_ref, n.retired, n.id)",
  ],
  ["node_label_key", "CREATE INDEX node_label_key IF NOT EXISTS FOR (n:Node) ON (n.label_key)"],
  ["node_label_text", "CREATE TEXT INDEX node_label_text IF NOT EXISTS FOR (n:Node) ON (n.label)"],
  [
    "node_scoped_search",
    "CREATE FULLTEXT INDEX node_scoped_search IF NOT EXISTS FOR (n:Node) ON EACH [n.label, n.natural_key, n.graph_id, n.anchor_ref]",
  ],
  [
    "anchor_search",
    "CREATE FULLTEXT INDEX anchor_search IF NOT EXISTS FOR (n:Anchor) ON EACH [n.label, n.natural_key]",
  ],
  ["evidence_target", "CREATE INDEX evidence_target IF NOT EXISTS FOR (e:Evidence) ON (e.target_element_id)"],
  ["evidence_holder", "CREATE INDEX evidence_holder IF NOT EXISTS FOR (e:Evidence) ON (e.holder_id)"],
  ["event_element", "CREATE INDEX event_element IF NOT EXISTS FOR (e:Event) ON (e.element_id, e.at)"],
  ["event_audience", "CREATE INDEX event_audience IF NOT EXISTS FOR (e:Event) ON (e.audience, e.at)"],
  ["event_submission", "CREATE INDEX event_submission IF NOT EXISTS FOR (e:Event) ON (e.submission_id)"],
  ["submission_graph", "CREATE INDEX submission_graph IF NOT EXISTS FOR (s:Submission) ON (s.graph_id, s.status)"],
  ["submission_status", "CREATE INDEX submission_status IF NOT EXISTS FOR (s:Submission) ON (s.status)"],
];

export const LINK_CONSTRAINTS: readonly [name: string, cypher: string][] = RELATION_CLASSES.map((c) => {
  const R = REL_TYPE[c];
  return [`link_id_${c}`, `CREATE CONSTRAINT link_id_${c} IF NOT EXISTS FOR ()-[r:${R}]-() REQUIRE r.id IS UNIQUE`];
});

export const LINK_INDEXES: readonly [name: string, cypher: string][] = RELATION_CLASSES.flatMap((c) => {
  const R = REL_TYPE[c];
  const on = (name: string, props: string): [string, string] => [
    `${name}_${c}`,
    `CREATE INDEX ${name}_${c} IF NOT EXISTS FOR ()-[r:${R}]-() ON (${props})`,
  ];
  return [
    on("link_scope", "r.graph_id, r.retired"),
    on("link_graph_type", "r.graph_id, r.link_type, r.retired"),
    on("link_graph_status", "r.graph_id, r.status, r.retired"),
    on("link_scope_id", "r.graph_id, r.retired, r.id"),
    on("link_graph_type_id", "r.graph_id, r.link_type, r.retired, r.id"),
    on("link_graph_status_id", "r.graph_id, r.status, r.retired, r.id"),
    on("link_xsrc", "r.cross_graph_source"),
    on("link_xtgt", "r.cross_graph_target"),
  ];
});

/**
 * Indexes of earlier schemas that a newer one replaces under another name (IF NOT EXISTS never redefines an index):
 * node_search had no partition fields, so its queries filtered the whole hub's hits (node_scoped_search).
 */
export const SUPERSEDED_INDEXES: readonly string[] = ["node_search"];

/** Names of every constraint and index ensureSchema creates. */
export const SCHEMA_CONSTRAINT_NAMES = [...NODE_CONSTRAINTS, ...LINK_CONSTRAINTS].map(([n]) => n);
export const SCHEMA_INDEX_NAMES = [...NODE_INDEXES, ...LINK_INDEXES].map(([n]) => n);

/** Section 2.3, idempotent, then db.awaitIndexes(300). */
export async function ensureSchema(s: Store): Promise<SchemaReport> {
  const statements = [...NODE_CONSTRAINTS, ...LINK_CONSTRAINTS, ...NODE_INDEXES, ...LINK_INDEXES];
  return writeAutoCommit(s, async (session) => {
    // Schema commands cannot share a transaction with each other's data effects; one auto-commit each.
    for (const name of SUPERSEDED_INDEXES) await run(session, `DROP INDEX ${name} IF EXISTS`);
    for (const [, cypher] of statements) await run(session, cypher);
    await run(session, "CALL db.awaitIndexes(300)");
    const constraints = await run(session, "SHOW CONSTRAINTS YIELD name RETURN name ORDER BY name");
    const indexes = await run(session, "SHOW INDEXES YIELD name RETURN name ORDER BY name");
    return {
      constraints: constraints.map((r) => String(r.get("name"))),
      indexes: indexes.map((r) => String(r.get("name"))),
    };
  });
}

/**
 * Creates the read-layer user on the system database when it is missing. When it exists and the configured
 * password no longer authenticates, the password is reset to the configured one, so the reader driver keeps working
 * after an operator changes KANOPAI_READER_PASSWORD.
 */
export async function ensureReaderUser(s: Store, user: string, password: string): Promise<"created" | "exists"> {
  const existing = await writeAutoCommit(
    s,
    (session) => run(session, "SHOW USERS YIELD user WHERE user = $user RETURN user", { user }),
    "system",
  );
  if (existing.length === 0) {
    await writeAutoCommit(
      s,
      (session) =>
        run(session, "CREATE USER $user IF NOT EXISTS SET PLAINTEXT PASSWORD $password CHANGE NOT REQUIRED", {
          user,
          password,
        }),
      "system",
    );
    return "created";
  }
  const ok = await s.writer.verifyAuthentication({ auth: { scheme: "basic", principal: user, credentials: password } });
  if (!ok) {
    await writeAutoCommit(
      s,
      (session) =>
        run(session, "ALTER USER $user SET PLAINTEXT PASSWORD $password CHANGE NOT REQUIRED", { user, password }),
      "system",
    );
  }
  return "exists";
}

export async function ensureHub(s: Store): Promise<void> {
  await writeAutoCommit(s, (session) => run(session, "MERGE (h:_Hub {id: 'hub'}) ON CREATE SET h.seq = 0"));
}

export async function hubSeq(s: Store): Promise<number> {
  const seq = await readKernel(s, (tx) =>
    runScalar(tx, "MATCH (h:_Hub) USING INDEX SEEK h:_Hub(id) WHERE h.id = 'hub' RETURN h.seq AS seq"),
  );
  if (seq === null) throw new Error("hub not initialized: call ensureHub first");
  return toPlain(seq) as number;
}
