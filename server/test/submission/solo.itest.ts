// Solo review mode against a real Neo4j (DESIGN.md 5.7): the delegated go is stored with the submission and read
// back by a fresh service; without the mode the reviewer's own submission stays refused.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Principal } from "../../src/contract/index.ts";
import { OUTPUTS } from "../../src/mcp/schemas.ts";
import type { Store } from "../../src/store/index.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";
import { anchorItems, anchorsHeader, P, registry, service } from "./helpers.ts";

const AGENT: Principal = {
  ...P.agent,
  id: "consultant-agent",
  write: { graphs: ["*"], anchors: ["*"] },
  acts_for: ["steward"],
};
const ALL = [...Object.values(P), AGENT];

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

describe("solo review mode", () => {
  it("stores a delegated go on an agent's submission and reads it back through the tool output schema", async () => {
    const svc = await service(store, { principals: { ...registry(ALL), soloReviewer: "steward" } });
    const r = await svc.submit(AGENT, anchorsHeader("anchors by the agent"), anchorItems());
    expect(r.status).toBe("pending_review");
    const go = "Go, the anchors match the repositories we listed.";
    await svc.review(P.steward, r.id, "approve", go, r.diff_hash ?? "");
    await svc.idle();
    const fresh = await service(store, { principals: registry(ALL) });
    const done = await fresh.get(r.id);
    expect(done.status).toBe("applied");
    expect(done.review).toMatchObject({ mode: "delegated_go", decided_by: "steward", comment: go });
    expect(OUTPUTS.get_submission.safeParse(done).success).toBe(true);
  });

  it("keeps refusing the reviewer's own submission when the mode is not declared", async () => {
    const svc = await service(store, { principals: registry(ALL) });
    const r = await svc.submit(AGENT, anchorsHeader("anchors by the agent"), anchorItems());
    await expect(svc.review(P.steward, r.id, "approve", "go", r.diff_hash ?? "")).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await svc.review(P.steward2, r.id, "approve", "checked", r.diff_hash ?? "");
    await svc.idle();
    expect((await svc.get(r.id)).review).toMatchObject({ mode: "human", decided_by: "steward2" });
  });
});
