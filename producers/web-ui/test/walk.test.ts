// EXCLUDE_DIRS follows the rule of the CodeGraph producer: a bare name or a path with "/" matches at any depth.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configFromEnv } from "../src/config.ts";
import { walk } from "../src/scan.ts";

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "walk-"));
  for (const f of [
    "pom.xml",
    "src/main/A.java",
    "src/test/RootTest.java",
    "applications/order/src/main/B.java",
    "applications/order/src/test/BTest.java",
    "applications/order/docs/readme.txt",
    "applications/billing/src/test/CTest.java",
    "applications/billing/generated/D.java",
    "tools/node_modules/E.js",
    "applications/order/src/main/out/F.java",
    "applications/order/src/test.txt",
  ]) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), "x");
  }
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("walk and EXCLUDE_DIRS", () => {
  it("excludes a path with a slash under a module, at depth, and from the root", () => {
    const files = walk(root, ["src/test"]);
    expect(files.filter((f) => f.includes("src/test/"))).toEqual([]);
    expect(files).toContain("applications/order/src/test.txt");
    expect(files).toContain("applications/order/src/main/B.java");
    expect(files).toContain("src/main/A.java");
  });

  it("excludes a bare name at any depth", () => {
    const files = walk(root, ["docs", "generated"]);
    expect(files).not.toContain("applications/order/docs/readme.txt");
    expect(files).not.toContain("applications/billing/generated/D.java");
    expect(files).toContain("applications/order/src/test/BTest.java");
  });

  it("does not exclude a file that bears an excluded name", () => {
    expect(walk(root, ["test.txt"])).toContain("applications/order/src/test.txt");
  });

  it("leaves test sources out by default and adds the hub's exclusions to EXCLUDE_DIRS", () => {
    expect(configFromEnv({ APP: "shop" }).exclude).toContain("src/test");
    const both = configFromEnv({
      APP: "shop",
      EXCLUDE_DIRS: "vendor",
      SUBMIT_EXCLUDE_DIRS: "old-docs,/static/",
    }).exclude;
    expect(both).toEqual(["vendor", "old-docs", "static"]);
  });
});
