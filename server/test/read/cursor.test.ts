import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/core/index.ts", () => import("./fakes/core.ts"));

const { decodeCursor, encodeCursor } = await import("../../src/read/index.ts");
const { decodeKeyset, decodeOffset, decodeTime } = await import("../../src/read/cursor.ts");
const { luceneQuery, pageLimit, relTypes, relationClasses } = await import("../../src/read/bounds.ts");
const { expectCode } = await import("./helpers.ts");

describe("cursors", () => {
  it("round-trip any JSON value as an opaque base64url string", () => {
    for (const value of [
      { k: "n:technical/demo", a: "n-0123" },
      { o: 50 },
      { at: "2026-10-13T10:00:00Z", id: "v-1" },
      "é€",
    ]) {
      const c = encodeCursor(value);
      expect(c).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(decodeCursor(c)).toEqual(value);
    }
  });

  it("treat an absent or empty cursor as the first page", () => {
    expect(decodeCursor(undefined)).toBeNull();
    expect(decodeCursor("")).toBeNull();
    expect(decodeKeyset(undefined)).toBeNull();
    expect(decodeOffset(undefined, 1000)).toBe(0);
    expect(decodeTime(undefined)).toBeNull();
  });

  it("reject a malformed cursor with INVALID_ARGUMENT", async () => {
    await expectCode(() => decodeCursor("not a cursor!"), "INVALID_ARGUMENT");
    await expectCode(() => decodeCursor(Buffer.from("{oops").toString("base64url")), "INVALID_ARGUMENT");
    await expectCode(() => decodeKeyset(encodeCursor({ o: 1 })), "INVALID_ARGUMENT");
    await expectCode(() => decodeTime(encodeCursor({ k: "x", a: "y" })), "INVALID_ARGUMENT");
    await expectCode(() => decodeOffset(encodeCursor({ o: -1 }), 1000), "INVALID_ARGUMENT");
  });

  it("refuse a fulltext offset above the maximum", async () => {
    expect(decodeOffset(encodeCursor({ o: 1000 }), 1000)).toBe(1000);
    await expectCode(() => decodeOffset(encodeCursor({ o: 1001 }), 1000), "LIMIT_EXCEEDED");
  });
});

describe("bounds", () => {
  it("default the page size and refuse sizes above the maximum", async () => {
    expect(pageLimit(undefined, 200)).toBe(50);
    expect(pageLimit(undefined, 20)).toBe(20);
    expect(pageLimit(undefined, 500, 500)).toBe(500);
    expect(pageLimit(200, 200)).toBe(200);
    await expectCode(() => pageLimit(201, 200), "LIMIT_EXCEEDED");
    await expectCode(() => pageLimit(0, 200), "INVALID_ARGUMENT");
    await expectCode(() => pageLimit(1.5, 200), "INVALID_ARGUMENT");
  });

  it("build relationship type alternations from validated classes only", async () => {
    expect(relTypes(["depends_on", "implements"])).toBe("DEPENDS_ON|IMPLEMENTS");
    expect(relationClasses(["depends_on", "depends_on"], true)).toEqual(["depends_on"]);
    expect(relationClasses(undefined, false)).toBeNull();
    await expectCode(() => relationClasses([], true), "INVALID_ARGUMENT");
    await expectCode(() => relationClasses(["calls"], true), "INVALID_ARGUMENT");
    await expectCode(() => relTypes(["DEPENDS_ON]->() DETACH DELETE n //" as never]), "INVALID_ARGUMENT");
  });

  it("escape fulltext input and add prefix matching", () => {
    expect(luceneQuery("Pilot")).toBe("pilot pilot*");
    expect(luceneQuery('a:b (c) "d" AND')).toBe('a\\:b a\\:b* \\(c\\) \\(c\\)* \\"d\\" \\"d\\"* and and*');
    expect(luceneQuery("   ")).toBeNull();
    expect(luceneQuery(undefined)).toBeNull();
  });
});
