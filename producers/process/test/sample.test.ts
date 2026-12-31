// The sample delta of the tests holds real shapes: every item passes the kernel's own item validation against
// catalog/process/1.0.0.yaml, and the offline process checks find nothing to say, so the tests do not drift from
// the published ontology.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, Principal, SubmissionHeader } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { catalogFromFiles, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import { checkProcessDelta } from "../src/checks.ts";
import { HEADER, ITEMS } from "./sample.ts";

const CATALOG = fileURLToPath(new URL("../../../catalog/", import.meta.url));
const DEMO = fileURLToPath(new URL("../../../demo/ofbiz/process/order-to-cash.ndjson", import.meta.url));

const PRINCIPAL: Principal = {
  id: "process-pilot",
  kind: "tool",
  team: "team-pilot",
  roles: [],
  evidence_families: ["document", "inference"],
  write: { graphs: ["process/*"], anchors: ["application:toyapp"] },
  acts_for: ["operator"],
};

const catalog = catalogFromFiles(
  readdirSync(CATALOG).flatMap((dir) =>
    readdirSync(join(CATALOG, dir))
      .filter((f) => f.endsWith(".yaml"))
      .map((f) => ({ file: join(CATALOG, dir, f), text: readFileSync(join(CATALOG, dir, f), "utf8") })),
  ),
);

function errorsOf(items: DeltaItem[], { version = "1.0.0", graphId = HEADER.graph, principal = PRINCIPAL } = {}) {
  const ontology = catalog.get("process", version);
  return items.flatMap(
    (item, index) =>
      validateItem(item, {
        ontology,
        catalog,
        graphId,
        seq: 0,
        index,
        evidenceCatalog: {},
        principal,
        importing: false,
      }).errors,
  );
}

describe("sample process delta", () => {
  it("validates against the published process ontology", () => {
    expect(validateHeader(HEADER, catalog, PRINCIPAL)).toEqual([]);
    expect(errorsOf(ITEMS)).toEqual([]);
  });

  it("has the size the tests rely on: 3 lanes, 6 tasks, 2 gateways", () => {
    const count = (t: string) => ITEMS.filter((i) => i.op === "upsert_node" && i.type === t).length;
    expect([count("lane"), count("task"), count("gateway"), count("event")]).toEqual([3, 6, 2, 2]);
  });

  it("passes the offline process checks without a warning", () => {
    expect(checkProcessDelta({ header: HEADER, items: ITEMS }, { language: "en" })).toEqual({
      errors: [],
      warnings: [],
    });
  });

  // PROCESS-GATEWAYS-BRIEF decision 4: the demonstrator's order to cash is written in the latest process ontology.
  it("validates the demonstrator's order to cash against process@1.2.0, the latest version", () => {
    const [first, ...rest] = readFileSync(DEMO, "utf8").trim().split("\n");
    const header = (JSON.parse(first as string) as { header: SubmissionHeader }).header;
    const items = rest.map((l) => JSON.parse(l) as DeltaItem);
    expect(header.ontology).toBe("process@1.2.0");
    expect(catalog.get("process").ref).toBe("process@1.2.0");
    const shipped: Principal = {
      ...PRINCIPAL,
      id: "process",
      write: { graphs: ["process/*"], anchors: ["application:*"] },
    };
    expect(validateHeader(header, catalog, shipped)).toEqual([]);
    expect(errorsOf(items, { version: "1.2.0", graphId: header.graph, principal: shipped })).toEqual([]);
    expect(checkProcessDelta({ header, items }, { language: "en" }).errors).toEqual([]);
  });

  it("is refused by the kernel when a task kind is not in the ontology", () => {
    const broken = ITEMS.map((i) =>
      i.op === "upsert_node" && i.type === "task" ? { ...i, attributes: { ...i.attributes, task_kind: "robot" } } : i,
    );
    expect(errorsOf(broken).length).toBe(6);
  });
});
