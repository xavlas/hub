// The acceptance test of the kernel (DESIGN.md 12.3) against a real Neo4j, with the real M1, M2 and M3.
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import type { Store } from "../../src/store/index.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";
import { service } from "./helpers.ts";
import { neo4jInspector } from "./neo4j-inspector.ts";
import { vision10 } from "./scenario.ts";

let store: Store;

beforeAll(async () => {
  store = await testStore();
});

afterAll(async () => {
  await store.close();
});

beforeEach(async () => {
  await resetDb(store);
});

describe("VISION 10 re-index scenario on Neo4j", () => {
  it("keeps, derives and orphans the links of the functional graph, then re-targets them", async () => {
    await vision10(await service(store), neo4jInspector(store));
  });
});
