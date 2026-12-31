// Verbatim copy of the M3 interface (docs/MODULES.json), type-checked against the implementation by
// harness.test.ts. Type-only: never imported at run time.
// M3 integration-test harness. global-setup.ts (default export, Vitest globalSetup) starts or reuses Neo4j and
// provides { uri, user, password } under the key "neo4j"; tests call testStore() and resetDb().
import type { Store, StoreConfig } from "../../src/store/index.ts";
export declare const TEST_NEO4J_IMAGE: "docker.io/library/neo4j:5.26.30-community";
export declare function testStoreConfig(): StoreConfig;
/** connect + ensureSchema + ensureReaderUser + ensureHub, once per test file. */
export declare function testStore(): Promise<Store>;
/** Deletes every node and relationship in batches (CALL { ... } IN TRANSACTIONS), keeps the schema, re-creates _Hub. */
export declare function resetDb(s: Store): Promise<void>;
