import { describe, expect, it } from "vitest";
import {
  APPLICATION_PATHS_ENV,
  applicationOf,
  dependsOn,
  normalisePath,
  parseApplicationPaths,
  partDependsOn,
  partOf,
} from "../../src/contract/index.ts";

const EXAMPLE = JSON.stringify({
  applications: {
    "order-service": ["order-service/"],
    "shop-web": ["web/"],
    "stock-sync": ["order-service/src/main/java/shop/stock/"],
  },
  libraries: { "shop-common": { paths: ["common/"], used_by: ["order-service", "stock-sync"] } },
});
const map = parseApplicationPaths(EXAMPLE);

describe("parseApplicationPaths", () => {
  it("names the environment variable", () => {
    expect(APPLICATION_PATHS_ENV).toBe("APPLICATION_PATHS");
  });

  it("reads applications and libraries", () => {
    expect(map.parts.map((p) => [p.slug, p.kind, p.paths])).toEqual([
      ["order-service", "application", ["order-service"]],
      ["shop-web", "application", ["web"]],
      ["stock-sync", "application", ["order-service/src/main/java/shop/stock"]],
      ["shop-common", "library", ["common"]],
    ]);
    expect(map.parts[3]?.usedBy).toEqual(["order-service", "stock-sync"]);
  });

  it("gives an empty map for no text, blank text or {}", () => {
    for (const text of [undefined, "", "  \n", "{}"]) expect(parseApplicationPaths(text).parts).toEqual([]);
  });

  it("accepts a slug holding any character", () => {
    const m = parseApplicationPaths('{"applications":{"a,b: \\"c\\"/d":["x/"]}}');
    expect(applicationOf("x/F.java", m)).toEqual({ application: 'a,b: "c"/d' });
  });

  it.each([
    ["not json", "not valid JSON"],
    ["[]", "must be a JSON object"],
    ['{"applications":[]}', "`applications` must be an object"],
    ['{"applications":{"a":"x/"}}', "must be an array of strings"],
    ['{"applications":{"":["x/"]}}', "empty slug"],
    ['{"applications":{"a":["x/"]},"libraries":{"a":{"paths":["y/"]}}}', "both an application and a library"],
    ['{"libraries":{"l":{"paths":["y/"],"used_by":["ghost"]}}}', "not an application"],
    ['{"applications":{"a":["x/"],"b":["./x"]}}', 'path "x" is in both "a" and "b"'],
  ])("throws on %s", (text, message) => {
    expect(() => parseApplicationPaths(text)).toThrow(message);
  });
});

describe("normalisePath", () => {
  it.each([
    ["order-service/", "order-service"],
    ["./order-service", "order-service"],
    ["/order-service//src/", "order-service/src"],
    ["order-service\\src\\A.java", "order-service/src/A.java"],
    [".", ""],
    ["", ""],
  ])("%s -> %s", (input, output) => {
    expect(normalisePath(input)).toBe(output);
  });
});

describe("applicationOf", () => {
  it("takes the longest prefix, so a nested part keeps its own files", () => {
    expect(applicationOf("order-service/src/main/java/shop/Order.java", map)).toEqual({ application: "order-service" });
    expect(applicationOf("order-service/src/main/java/shop/stock/Sync.java", map)).toEqual({
      application: "stock-sync",
    });
  });

  it("gives a library file the library, never an application", () => {
    expect(applicationOf("common/src/Money.java", map)).toEqual({ library: "shop-common" });
  });

  it("gives nothing to a file under no part", () => {
    expect(applicationOf("old-docs/README.md", map)).toEqual({});
  });

  it("matches whole segments only", () => {
    expect(applicationOf("web-legacy/index.html", map)).toEqual({});
    expect(applicationOf("web", map)).toEqual({ application: "shop-web" });
  });

  it("reads Windows separators and a leading ./", () => {
    expect(applicationOf("web\\src\\app.ts", map)).toEqual({ application: "shop-web" });
    expect(applicationOf("./web/src/app.ts", map)).toEqual({ application: "shop-web" });
  });

  it("is case-sensitive", () => {
    expect(applicationOf("Web/src/app.ts", map)).toEqual({});
  });

  it("lets a part of the whole repository take what no longer prefix takes", () => {
    const m = parseApplicationPaths('{"applications":{"root":["."],"tool":["tools/"]}}');
    expect(applicationOf("src/A.java", m)).toEqual({ application: "root" });
    expect(applicationOf("tools/B.java", m)).toEqual({ application: "tool" });
  });

  it("gives nothing on an empty map", () => {
    expect(applicationOf("web/src/app.ts", parseApplicationPaths(undefined))).toEqual({});
  });
});

describe("dependsOn", () => {
  const order = "order-service/src/main/java/shop/Order.java";
  const stock = "order-service/src/main/java/shop/stock/Sync.java";
  const web = "web/src/app.ts";
  const common = "common/src/Money.java";

  it("allows links inside one part", () => {
    expect(dependsOn(order, "order-service/src/main/java/shop/Line.java", map)).toBe(true);
  });

  it("cuts links between two applications that do not depend on each other", () => {
    expect(dependsOn(web, order, map)).toBe(false);
    expect(dependsOn(order, web, map)).toBe(false);
  });

  it("allows both ways between a nested part and its enclosing part", () => {
    expect(dependsOn(stock, order, map)).toBe(true);
    expect(dependsOn(order, stock, map)).toBe(true);
  });

  it("allows an application into a library, listed in used_by or not", () => {
    expect(dependsOn(order, common, map)).toBe(true);
    expect(dependsOn(stock, common, map)).toBe(true);
    expect(dependsOn(web, common, map)).toBe(true);
  });

  it("cuts a library reaching into an application, allows library to library", () => {
    expect(dependsOn(common, order, map)).toBe(false);
    const m = parseApplicationPaths('{"libraries":{"a":{"paths":["a/"]},"b":{"paths":["b/"]}}}');
    expect(dependsOn("a/X.java", "b/Y.java", m)).toBe(true);
  });

  it("allows any link touching a file under no part", () => {
    expect(dependsOn("old-docs/Test.java", order, map)).toBe(true);
    expect(dependsOn(order, "old-docs/Test.java", map)).toBe(true);
  });

  it("allows everything on an empty map", () => {
    expect(dependsOn(web, order, parseApplicationPaths(""))).toBe(true);
  });
});

describe("partOf and partDependsOn", () => {
  it("give the part of a file and the dependency between two parts", () => {
    const order = partOf("order-service/A.java", map);
    const web = partOf("web/a.ts", map);
    const common = partOf("common/B.java", map);
    expect(order?.slug).toBe("order-service");
    expect(partOf("old-docs/x", map)).toBeUndefined();
    if (!order || !web || !common) throw new Error("parts expected");
    expect(partDependsOn(order, web)).toBe(false);
    expect(partDependsOn(web, common)).toBe(true);
    expect(partDependsOn(common, web)).toBe(false);
    expect(partDependsOn(order, order)).toBe(true);
  });
});
