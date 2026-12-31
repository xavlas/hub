// The functional delta of the toy (fixtures/toy-webapp/spec/functional-toyapp.ndjson), the one an agent run of the
// functional producer would write from SPEC-TOY.md: every item passes the kernel's item validation against
// catalog/functional/1.0.0.yaml, as sample.test.ts does, and the names it cites exist in the toy: its technical
// symbols, its database columns and the sections and requirement ids of the specification.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, Principal, SubmissionHeader } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { catalogFromFiles, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import { toyTechnicalFiles } from "../../web-ui/test/toy-technical.ts";
import { readDelta } from "../src/delta.ts";

const CATALOG = fileURLToPath(new URL("../../../catalog/", import.meta.url));
const SPEC_DIR = fileURLToPath(new URL("../../../fixtures/toy-webapp/spec/", import.meta.url));
const SCHEMA = fileURLToPath(new URL("../../../fixtures/toy-webapp/db/schema.sql", import.meta.url));

const spec = readFileSync(join(SPEC_DIR, "SPEC-TOY.md"), "utf8");
const lines = readFileSync(join(SPEC_DIR, "functional-toyapp.ndjson"), "utf8").trim().split("\n");
const HEADER = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
const ITEMS = lines.slice(1).map((l) => JSON.parse(l) as DeltaItem);

// The same items, read as the file writes them (the delta types are unions the assertions would have to narrow).
interface KeyRef {
  key: string;
  graph?: string;
}
interface Written {
  op: "upsert_node" | "upsert_link";
  type: string;
  key: string;
  attributes?: Record<string, unknown>;
  gap?: { reason: string };
  source: KeyRef;
  target: KeyRef;
  evidence: { family?: string; citation?: string }[];
}
const WRITTEN = lines.slice(1).map((l) => JSON.parse(l) as Written);

const PRINCIPAL: Principal = {
  id: "functional",
  kind: "tool",
  team: "project",
  roles: [],
  evidence_families: ["document", "inference"],
  write: { graphs: ["functional/*"], anchors: ["application:*", "repository:*"] },
  acts_for: ["operator"],
};

const catalog = catalogFromFiles(
  readdirSync(CATALOG).flatMap((dir) =>
    readdirSync(join(CATALOG, dir))
      .filter((f) => f.endsWith(".yaml"))
      .map((f) => ({ file: join(CATALOG, dir, f), text: readFileSync(join(CATALOG, dir, f), "utf8") })),
  ),
);

const nodes = WRITTEN.filter((i) => i.op === "upsert_node");
const links = WRITTEN.filter((i) => i.op === "upsert_link");
const count = (type: string) => nodes.filter((n) => n.type === type).length;
const countLinks = (type: string) => links.filter((l) => l.type === type).length;

describe("toy specification delta", () => {
  it("validates against the published functional ontology", () => {
    const ontology = catalog.get("functional", "1.0.0");
    expect(validateHeader(HEADER, catalog, PRINCIPAL)).toEqual([]);
    const errors = ITEMS.flatMap(
      (item, index) =>
        validateItem(item, {
          ontology,
          catalog,
          graphId: HEADER.graph,
          seq: 0,
          index,
          evidenceCatalog: {},
          principal: PRINCIPAL,
          importing: false,
        }).errors,
    );
    expect(errors).toEqual([]);
  });

  it("has the shape of the demonstrator: three screens, two treatments, four rules, a document", () => {
    expect(HEADER.graph).toBe("functional/toyapp");
    expect(HEADER.scope).toEqual(["application:toyapp"]);
    expect(HEADER.perimeter?.covers).toBeTruthy();
    expect([count("document"), count("screen"), count("treatment"), count("business_rule")]).toEqual([1, 3, 2, 4]);
    expect(count("requirement")).toBe(11);
    expect(countLinks("realizes_rule")).toBe(7);
    expect(countLinks("rule_derives_from")).toBe(6);
    expect(countLinks("code_implements")).toBe(15);
  });

  it("is read by the CLI of the producer as it is", () => {
    const delta = readDelta(join(SPEC_DIR, "functional-toyapp.ndjson"));
    expect(delta.header.graph).toBe("functional/toyapp");
    expect(delta.items.length).toBe(ITEMS.length);
  });

  it("records the sha256 of the specification it was read from", () => {
    const doc = nodes.find((n) => n.key === "document:SPEC-TOY");
    expect(doc?.attributes?.sha256).toBe(createHash("sha256").update(spec).digest("hex"));
  });

  it("cites a section and a requirement id that the specification holds, on every item", () => {
    const sections = new Set([...spec.matchAll(/^#{2,4} (\d+(?:\.\d+)*)\.? /gm)].map((m) => m[1]));
    const ids = new Set([...spec.matchAll(/^\| (TOY-[A-Z]+-\d+) \|/gm)].map((m) => m[1]));
    const cited = WRITTEN.flatMap((item) => item.evidence)
      .filter((e) => e.family === "document")
      .map((e) => e.citation ?? "");
    for (const item of WRITTEN)
      expect(
        item.evidence.some((e) => e.family === "document"),
        JSON.stringify(item).slice(0, 120),
      ).toBe(true);
    for (const citation of cited.filter((c) => c !== "SPEC-TOY.md")) {
      for (const [, section] of citation.matchAll(/§(\d+(?:\.\d+)*)/g))
        expect(sections.has(section as string), citation).toBe(true);
      for (const [id] of citation.matchAll(/TOY-[A-Z]+-\d+/g)) expect(ids.has(id), citation).toBe(true);
    }
    for (const n of nodes.filter((n) => n.type === "requirement")) {
      expect(ids.has(String(n.attributes?.requirement_id))).toBe(true);
      expect(sections.has(String(n.attributes?.section))).toBe(true);
    }
  });

  it("points only at technical symbols and database columns that the toy has", () => {
    const symbols = new Set(Object.values(toyTechnicalFiles()).flatMap((f) => f.symbols.map((s) => s.key)));
    const schema = readFileSync(SCHEMA, "utf8");
    const toyColumns = new Set<string>();
    for (const [, table, body] of schema.matchAll(/CREATE TABLE (\w+) \(([^;]*?)\);/g))
      for (const [, column] of (body as string).matchAll(/^\s{2}(\w+)\s+(?:VARCHAR2|CHAR|NUMBER)/gm))
        toyColumns.add(`column:${table}.${column}`);
    const gaps = new Set(nodes.filter((n) => n.gap).map((n) => n.key));

    for (const l of links) {
      for (const ref of [l.source, l.target]) {
        if (ref.graph === "technical/toyapp") expect(symbols.has(ref.key), ref.key).toBe(true);
        else if (ref.graph === "database/toyapp") expect(toyColumns.has(ref.key), ref.key).toBe(true);
        else expect(ref.graph, ref.key).toBeUndefined();
      }
      const toGap = gaps.has(l.source.key) || gaps.has(l.target.key);
      expect(Boolean(l.gap), `${l.type} ${l.source.key} -> ${l.target.key}`).toBe(toGap);
    }
  });

  it("declares the two things the specification names and the toy lacks as gaps", () => {
    expect(nodes.filter((n) => n.gap).map((n) => n.key)).toEqual([
      "unresolved:column:ORDERS.INVOICED_AT",
      "unresolved:class:OrderOpenCheck",
    ]);
    const schema = readFileSync(SCHEMA, "utf8");
    expect(schema).not.toMatch(/INVOICED_AT/);
    const symbols = Object.values(toyTechnicalFiles()).flatMap((f) => f.symbols.map((s) => s.key));
    expect(symbols.some((k) => k.includes("OrderOpenCheck"))).toBe(false);
  });

  it("reaches the cancellation rule from the screen, the treatment, the service method and the check class", () => {
    const rule = "rule:order-details:cancel-only-an-open-order-that-is-not-invoiced";
    const into = (type: string) =>
      links.filter((l) => l.type === type && l.target.key === rule).map((l) => l.source.key);
    expect(into("realizes_rule")).toEqual(["screen:order-details", "treatment:ORDER_CANCEL"]);
    expect(into("code_implements")).toEqual([
      "method:src/main/java/com/toyapp/service/OrderService.java#com.toyapp.service::OrderService::cancel",
      "method:src/main/java/com/toyapp/web/OrderResource.java#com.toyapp.web::OrderResource::cancel",
      "class:src/main/java/com/toyapp/engine/checks/CustomerActiveCheck.java#com.toyapp.engine.checks::CustomerActiveCheck",
      "unresolved:class:OrderOpenCheck",
    ]);
    const used = links.filter((l) => l.type === "uses_data" && l.source.key === rule).map((l) => l.target.key);
    expect(used).toContain("column:ORDERS.STATUS");
  });
});
