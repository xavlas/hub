// The tower's data layer against the fake hub: the HTTP routes with the key and their refusals as KanopaiError, the
// views the Explorer reads as typed rows, and granting on Hub on the diff the hub holds.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KanopaiError } from "../../src/mcp/client.ts";
import { readKey, storeKey } from "../../src/mcp/key.ts";
import {
  createKey,
  deleteView,
  exportView,
  fetchCatalog,
  fetchHealth,
  fetchHubStatus,
  fetchKeys,
  fetchViews,
  revokeKey,
} from "../../src/tower/api/http.ts";
import {
  decideProposal,
  GRANT_COMMENT,
  partsMap,
  readComponentsMap,
  readPartsMap,
  reviewSubmission,
  rowsOf,
} from "../../src/tower/api/mcp.ts";
import { FAKE_KEY, type FakeMcp, type Handler, startFakeMcp } from "../fake-mcp.ts";
import { reviewSubmission as toySubmission } from "../fixtures/toyapp.ts";
import { connectTo } from "../render.tsx";
import { type FakeTower, fakeTower, PARTS_MAP, PLATFORM } from "./fake-tower.ts";

let hub: FakeMcp;
let tower: FakeTower;
const start = async (tools: Record<string, Handler> = {}) => {
  tower = fakeTower();
  hub = await startFakeMcp({ http: tower.http, tools });
  connectTo(hub);
};
beforeEach(() => start());
afterEach(() => hub.close());

async function refusal(p: Promise<unknown>): Promise<KanopaiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof KanopaiError) return e;
    throw e;
  }
  throw new Error("expected a refusal");
}

describe("tower HTTP routes", () => {
  it("reads the hub status, the catalog and the views with the person key", async () => {
    const s = await fetchHubStatus();
    expect(s.pending.total).toBe(2);
    expect((await fetchCatalog()).ontologies.map((o) => o.name)).toEqual(["landscape", "process"]);
    expect((await fetchViews()).mission[0]?.key).toBe("view:dependency_floors");
    expect(hub.requests.map((r) => [r.method, r.url, r.authorization])).toEqual([
      ["GET", "/app/api/hub", `Bearer ${FAKE_KEY}`],
      ["GET", "/app/api/catalog", `Bearer ${FAKE_KEY}`],
      ["GET", "/app/api/views", `Bearer ${FAKE_KEY}`],
    ]);
  });

  it("gives a refused key back to the key gate", async () => {
    storeKey("revoked");
    const e = await refusal(fetchHubStatus());
    expect(e.code).toBe("UNAUTHENTICATED");
    expect(readKey()).toBeNull();
  });

  it("says a hub that does not answer as NETWORK, and health as null", async () => {
    await hub.close();
    expect((await refusal(fetchViews())).code).toBe("NETWORK");
    expect(await fetchHealth()).toBeNull();
    await start();
  });

  it("creates a key, shows its value once, and refuses a taken name", async () => {
    const created = await createKey("reader", "read");
    expect(created.value).toMatch(/^kp_/);
    expect(created.key).toMatchObject({ name: "reader", source: "hub", rights: "read", revoked_at: null });
    expect((await fetchKeys()).keys.map((k) => k.name)).toEqual(["operator", "agent", "reader"]);
    const taken = await refusal(createKey("reader", "read_propose"));
    expect([taken.code, taken.status]).toEqual(["CONFLICT", 409]);
    expect(taken.hint).toBe("hint for CONFLICT");
  });

  it("revokes a created key, never a key of the file, and only for the referent", async () => {
    await createKey("reader", "read");
    expect((await revokeKey("reader")).revoked_at).not.toBeNull();
    expect((await refusal(revokeKey("operator"))).code).toBe("INVALID_STATE");
    tower.state.referent = false;
    expect(await refusal(fetchKeys())).toMatchObject({ code: "FORBIDDEN", details: { referent: "operator" } });
    expect((await refusal(createKey("other", "read"))).code).toBe("FORBIDDEN");
  });

  it("deletes a mission view at once, says when it waits, refuses a shipped one", async () => {
    tower.state.deletionWaits = true;
    expect(await deleteView("view:dependency_floors")).toMatchObject({ deleted: false });
    tower.state.deletionWaits = false;
    expect(await deleteView("dependency_floors")).toMatchObject({ deleted: true });
    expect((await fetchViews()).mission).toEqual([]);
    expect((await refusal(deleteView("view:parts_map"))).code).toBe("INVALID_STATE");
    expect((await refusal(deleteView("view:nowhere"))).code).toBe("NOT_FOUND");
  });

  it("exports a view as a file download with its parameters and the key in a header", async () => {
    const created = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:view");
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    let anchor: HTMLAnchorElement | undefined;
    click.mockImplementation(function (this: HTMLAnchorElement) {
      anchor = this;
    });
    await exportView("view:parts_map", { application: PLATFORM });
    expect(hub.requests.at(-1)).toMatchObject({
      method: "GET",
      url: "/app/api/views/parts_map/export?application=application%3Ashop",
      authorization: `Bearer ${FAKE_KEY}`,
    });
    expect(anchor?.download).toBe("parts_map.html");
    expect(created).toHaveBeenCalledOnce();
    vi.restoreAllMocks();
  });
});

describe("views read by the Explorer", () => {
  it("reads view:parts_map as parts and links, with what was not drawn", async () => {
    const calls: Record<string, unknown>[] = [];
    await hub.close();
    await start({
      run_view: (a) => {
        calls.push(a);
        return {
          view: { key: "view:parts_map" },
          ...PARTS_MAP,
          truncated: false,
          next_cursor: null,
          elapsed_ms: 1,
        };
      },
    });
    const map = await partsMap("shop");
    expect(calls[0]).toEqual({ view: "view:parts_map", parameters: { application: PLATFORM }, limit: 1000 });
    expect(map.parts.map((p) => [p.slug, p.kind, p.count])).toEqual([
      ["shop-web", "front", 2],
      ["shop-api", "service", 3],
      ["shop-common", "library", 1],
    ]);
    expect(map.links[0]).toEqual({
      source: "shop-web",
      target: "shop-api",
      link: "calls_ajax",
      level: "hypothesis",
      count: 4,
    });
    expect(map.notDrawn).toBeNull();
    expect(map.noParts).toBe(false);
  });

  it("says a platform without parts and the parts beyond a map", () => {
    const columns = PARTS_MAP.columns;
    expect(readPartsMap({ columns, rows: [["no_parts", null, "no part", 0, "no_parts", null, null]] })).toMatchObject({
      parts: [],
      noParts: true,
    });
    expect(
      readPartsMap({ columns, rows: [["not_drawn", null, "3 parts beyond", 3, "not_drawn", null, null]] }).notDrawn,
    ).toBe("3 parts beyond");
  });

  it("keys any view's rows by column", () => {
    expect(rowsOf({ columns: ["a", "b"], rows: [[1], [2, "x"]] })).toEqual([
      { a: 1, b: null },
      { a: 2, b: "x" },
    ]);
  });
});

describe("granting on Hub", () => {
  it("grants a submission on the diff the hub holds, with the person's go as comment", async () => {
    await hub.close();
    const reviewed: Record<string, unknown>[] = [];
    await start({
      get_submission: () => ({ ...toySubmission, diff_hash: "abc", diff: null }),
      review_submission: (a) => {
        reviewed.push(a);
        return { ...toySubmission, status: "applied" };
      },
    });
    await reviewSubmission(toySubmission.id, "approve");
    expect(reviewed).toEqual([
      { submission_id: toySubmission.id, decision: "approve", comment: GRANT_COMMENT, diff_hash: "abc" },
    ]);
    expect(hub.calls.map((c) => c.tool)).toEqual(["get_submission", "review_submission"]);
  });

  it("decides a proposal", async () => {
    await hub.close();
    const decided: Record<string, unknown>[] = [];
    await start({
      decide_proposal: (a) => {
        decided.push(a);
        return { decision_id: "d1", submission_id: "s1", next_step: "" };
      },
    });
    await decideProposal("p1", "rejected", "Pas pour cette mission");
    expect(decided).toEqual([{ proposal: { id: "p1" }, outcome: "rejected", rationale: "Pas pour cette mission" }]);
  });
});

describe("the components of a monolith (view:part_components)", () => {
  const columns = ["source", "target", "label", "count", "kind", "link", "level", "paths", "document"];

  it("reads the components with their paths and document, the code links, and the links under no component", () => {
    const map = readComponentsMap({
      columns,
      rows: [
        ["base", null, "base", 7, "framework", null, null, ["framework/base"], null],
        ["accounting", null, "accounting", 7, "applications", null, null, ["applications/accounting"], "Arch, p. 3"],
        ["not_drawn", null, "4 code links with an end under no component", 4, "not_drawn", null, null, null, null],
        ["accounting", "base", "code", 7, "depends_on", "code", "asserted", null, null],
      ],
    });
    expect(map.components).toEqual([
      { name: "base", paths: ["framework/base"], document: null },
      { name: "accounting", paths: ["applications/accounting"], document: "Arch, p. 3" },
    ]);
    expect(map.parts.map((p) => [p.slug, p.kind])).toEqual([
      ["base", "framework"],
      ["accounting", "applications"],
    ]);
    expect(map.links).toEqual([{ source: "accounting", target: "base", link: "code", level: "asserted", count: 7 }]);
    expect(map.outside).toBe(4);
  });

  it("gives no component, and no node, for a part that declares none", () => {
    const map = readComponentsMap({
      columns,
      rows: [["no_components", null, "no component", 0, "no_components", null, null, null, null]],
    });
    expect(map.components).toEqual([]);
    expect(map.parts).toEqual([]);
  });
});
