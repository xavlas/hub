// M3 integration-test harness. global-setup.ts (default export, Vitest globalSetup) starts or reuses Neo4j and
// provides { uri, user, password } under the key "neo4j"; tests call testStore() and resetDb().
import { inject } from "vitest";
import {
  connect,
  ensureHub,
  ensureReaderUser,
  ensureSchema,
  type Store,
  type StoreConfig,
} from "../../src/store/index.ts";
import { TEST_NEO4J_IMAGE } from "./neo4j-target.ts";

export { TEST_NEO4J_IMAGE };

export const TEST_READER_USER = "kanopai_reader";
export const TEST_READER_PASSWORD = "kanopai-test-reader";

export function testStoreConfig(): StoreConfig {
  const n = inject("neo4j");
  return {
    uri: n.uri,
    user: n.user,
    password: n.password,
    readerUser: TEST_READER_USER,
    readerPassword: TEST_READER_PASSWORD,
    database: "neo4j",
    connectRetries: 30,
    retryDelayMs: 1000,
  };
}

let shared: Promise<Store> | null = null;

/**
 * connect + ensureSchema + ensureReaderUser + ensureHub, once per test file (Vitest isolates modules per file).
 * The caller closes it: `afterAll(() => store.close())`; a closed store is replaced on the next call.
 */
export function testStore(): Promise<Store> {
  if (shared === null) {
    const config = testStoreConfig();
    const pending = (async () => {
      const s = await connect(config);
      await ensureSchema(s);
      await ensureReaderUser(s, config.readerUser, config.readerPassword);
      await ensureHub(s);
      const store: Store = {
        writer: s.writer,
        get reader() {
          return s.reader;
        },
        database: s.database,
        async close() {
          if (shared === pending) shared = null;
          await s.close();
        },
      };
      return store;
    })();
    shared = pending;
    pending.catch(() => {
      if (shared === pending) shared = null;
    });
  }
  return shared;
}

/** Deletes every node and relationship in batches (CALL { ... } IN TRANSACTIONS), keeps the schema, re-creates _Hub. */
export async function resetDb(s: Store): Promise<void> {
  const session = s.writer.session({ database: s.database });
  try {
    // CALL { ... } IN TRANSACTIONS is allowed only in an auto-commit transaction (session.run). Relationships go
    // first: a DETACH DELETE batch also removes every relationship of its nodes, with all their index entries, and
    // exceeded the test server's 300 MB transaction pool after a volume run.
    await session.run("MATCH ()-[r]->() CALL { WITH r DELETE r } IN TRANSACTIONS OF 2000 ROWS");
    await session.run("MATCH (n) CALL { WITH n DETACH DELETE n } IN TRANSACTIONS OF 2000 ROWS");
  } finally {
    await session.close();
  }
  await ensureHub(s);
}
