import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem } from "@kanopai/server/contract";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { countDelta, countLines, DeltaFileError, readDelta } from "../src/delta.ts";
import { batches, validationBatches } from "../src/submit.ts";
import { HEADER, ITEMS, writeDelta } from "./sample.ts";

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-functional-delta-"));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe("readDelta", () => {
  it("reads the header line and every item, skipping blank lines", () => {
    const path = join(tmp, "d.ndjson");
    writeDelta(path);
    writeFileSync(path, "\n\n", { flag: "a" });
    const d = readDelta(path);
    expect(d.header).toEqual(HEADER);
    expect(d.items).toEqual(ITEMS);
  });

  it("refuses a file without a header, a header without a graph, a line that is not JSON or not an item", () => {
    const cases: [string, RegExp][] = [
      ['{"op":"upsert_node"}\n', /first line must be \{"header": \.\.\.\}/],
      ['{"header":{"ontology":"functional@1.0.0","title":"t"}}\n', /:1: header\.graph is required/],
      [`${JSON.stringify({ header: HEADER })}\nnot json\n`, /:2: not a JSON item/],
      [`${JSON.stringify({ header: HEADER })}\n\n{"op":"upsert"}\n`, /:3: op must be one of/],
    ];
    for (const [text, message] of cases) {
      const path = join(tmp, "bad.ndjson");
      writeFileSync(path, text);
      expect(() => readDelta(path)).toThrow(message);
    }
    expect(() => readDelta(join(tmp, "missing.ndjson"))).toThrow(DeltaFileError);
  });
});

describe("countDelta", () => {
  it("counts nodes and links by type, link targets by graph, declared gaps and evidence by family and target", () => {
    const c = countDelta({ header: HEADER, items: ITEMS });
    expect(c.nodes).toEqual({ document: 1, requirement: 1, unresolved_reference: 1 });
    expect(c.links).toEqual({ document_part: 1, concerns: 2 });
    expect(c.linkTargets).toEqual({ "functional/pilot": 2, "database/pilot": 1 });
    expect(c.gaps).toEqual({ "node unresolved_target": 1, "link unresolved_target": 1 });
    expect(c.evidence).toEqual({ "document/element": 5, "inference/uri": 1 });
    const lines = countLines("d.ndjson", { header: HEADER, items: ITEMS });
    expect(lines[0]).toBe(
      "delta d.ndjson: 6 items for functional/pilot (functional@1.0.0): 3 nodes, 3 links, 0 add_evidence, 0 removes",
    );
    expect(lines).toContain("links by target graph: database/pilot 1, functional/pilot 2");
  });
});

describe("batches", () => {
  it("bounds each batch by items and bytes and keeps the offset of its first item", () => {
    const items = ITEMS as DeltaItem[];
    expect(batches(items, 4, 1 << 20).map((b) => [b.offset, b.items.length])).toEqual([
      [0, 4],
      [4, 2],
    ]);
    const largest = Math.max(...items.slice(0, 2).map((i) => Buffer.byteLength(JSON.stringify(i)) + 1));
    expect(batches(items.slice(0, 2), 10, largest + 3).map((b) => b.items.length)).toEqual([1, 1]);
    expect(() => batches(items, 10, 10)).toThrow(/more than one call accepts/);
  });
});

describe("validationBatches", () => {
  const node = (i: number): DeltaItem => ({
    op: "upsert_node",
    key: `requirement:R_${i}`,
    type: "requirement",
    evidence: [{ family: "document", target: { element: { key: "document:SPEC900" } } }],
  });
  const link = (i: number): DeltaItem => ({
    op: "upsert_link",
    type: "document_part",
    source: { key: "document:SPEC900" },
    target: { key: `requirement:R_${i}` },
    evidence: [{ family: "document", target: { element: { key: "document:SPEC900" } } }],
  });

  it("sends a delta that fits in one call as one batch", () => {
    expect(validationBatches(ITEMS, 5000, 1 << 20)).toEqual({
      batches: [[0, 1, 2, 3, 4, 5]],
      repeatedNodes: 0,
      crossBatch: false,
    });
  });

  it("repeats every node in each batch so that links never miss an endpoint of the delta", () => {
    const items = [node(0), link(0), node(1), link(1), link(2), link(3)];
    const plan = validationBatches(items, 4, 1 << 20);
    expect(plan).toEqual({
      batches: [
        [0, 2, 1, 3],
        [0, 2, 4, 5],
      ],
      repeatedNodes: 2,
      crossBatch: false,
    });
  });

  it("falls back to consecutive batches when the nodes alone fill a call", () => {
    const items = [node(0), node(1), node(2), link(0)];
    const plan = validationBatches(items, 3, 1 << 20);
    expect(plan).toEqual({ batches: [[0, 1, 2], [3]], repeatedNodes: 0, crossBatch: true });
  });
});
