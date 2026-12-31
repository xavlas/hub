import { beforeEach, describe, it, vi } from "vitest";
import { fakeInspector } from "./fake-inspector.ts";
import { fakeStore, resetFakeDb } from "./fake-store.ts";
import { service } from "./helpers.ts";
import { vision10 } from "./scenario.ts";

vi.mock("../../src/store/index.ts", async () => await import("./fake-store.ts"));

beforeEach(() => {
  resetFakeDb();
});

describe("VISION 10 re-index scenario (DESIGN.md 12.3) on the in-memory store", () => {
  it("keeps, derives and orphans the links of the functional graph, then re-targets them", async () => {
    await vision10(await service(fakeStore()), fakeInspector());
  });
});
