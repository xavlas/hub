// The OFBiz demo readers live under demo/ and never enter the zip (docs/OFBIZ-DEMO-BRIEF.md decision 2).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkLayout, forbiddenPath, PRODUCER_DIRS } from "../layout.ts";

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-demo-package-"));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe("demo/ is not packaged", () => {
  it("is in no package list of the build", () => {
    expect(PRODUCER_DIRS.filter((d) => d.includes("demo") || d.includes("ofbiz"))).toEqual([]);
    const main = readFileSync(new URL("../main.ts", import.meta.url), "utf8");
    expect(main).not.toMatch(/["'`/]demo[/"'`]/);
  });

  it("is refused by the layout check anywhere in the folder", () => {
    for (const p of ["demo/ofbiz/load/mcp.ts", "app/demo/ofbiz/screens/src/main.ts", "demo"])
      expect(forbiddenPath(p), p).not.toBeNull();
    expect(forbiddenPath("app/producers/database/src/main.ts")).toBeNull();
    expect(forbiddenPath("docs/demonstrator.md")).toBeNull();
  });

  it("is reported when a staged folder contains it", () => {
    const file = join(tmp, "app", "demo", "ofbiz", "load", "anchors.ndjson");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, "x");
    const report = checkLayout(tmp, "darwin-arm64");
    expect(report.forbidden.some((f) => f.startsWith("app/demo"))).toBe(true);
  });
});
