// The whole scan on the two fixtures: both ends of every binding, the delta it writes, that delta checked by the
// kernel against catalog/data_access/1.2.0.yaml, and the removal of what an earlier run wrote.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildItems, resolveBindings } from "../src/delta.ts";
import { readDescriptors } from "../src/descriptors.ts";
import { type ScanPipelineResult, scanToDelta } from "../src/pipeline.ts";
import { CODEBASE, checkDelta, FETCH, fn, HEADER, technical } from "./fixture.ts";

let out: string;
let r: ScanPipelineResult;
let header: SubmissionHeader;
let items: DeltaItem[];

const links = () => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link");
const nodes = () => items.filter((i): i is UpsertNodeItem => i.op === "upsert_node");
const bindings = () => links().filter((l) => l.type === "descriptor_binding");
const key = (ref: unknown) => (ref as { key: string }).key;
const binding = (nom: string, objet = "Allowance") =>
  bindings().filter((l) => l.attributes?.nom === nom && l.attributes?.objet === objet);

beforeAll(async () => {
  out = mkdtempSync(join(tmpdir(), "kanopai-descriptors-"));
  r = await scanToDelta({
    app: "pilot",
    repo: "pilot",
    codebase: CODEBASE,
    descriptorDir: "JSON",
    technical: technical(),
    dataAccessGraph: "data_access/pilot",
    previous: null,
    deltaFile: join(out, "delta.ndjson"),
    onBehalfOf: "operator",
    now: new Date("2026-10-15T12:00:00Z"),
  });
  const lines = readFileSync(r.deltaFile, "utf8").trim().split("\n");
  header = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
  items = lines.slice(1).map((l) => JSON.parse(l) as DeltaItem);
});

afterAll(() => rmSync(out, { recursive: true, force: true }));

describe("the header", () => {
  it("is a pure delta of data_access@1.2.0 with one shared tool evidence", () => {
    expect(header).toMatchObject({
      graph: "data_access/pilot",
      ontology: "data_access@1.2.0",
      scope: ["application:pilot", "repository:pilot"],
      tool: { name: "kanopai-descriptors", version: "0.1.0" },
      on_behalf_of: { person: "operator" },
    });
    expect(header.replace_scope).toBeUndefined();
    expect(header.perimeter).toBeUndefined();
    expect(Object.keys(header.evidence_catalog ?? {})).toEqual(["descriptors"]);
    expect(header.evidence_catalog?.descriptors).toMatchObject({ family: "tool" });
    expect((header.evidence_catalog?.descriptors?.target as { uri?: string } | undefined)?.uri).toMatch(
      /^kanopai-descriptors:[0-9a-f]{16}-20261015T120000Z\?rev=/,
    );
  });
});

describe("the counts", () => {
  it("counts the bindings and how their ends resolved", () => {
    expect(r.resolve).toMatchObject({
      descriptors_read: 2,
      descriptors_failed: 0,
      bindings: 17,
      resolved_both_ends: 14,
      source_unresolved: 2,
      target_unresolved: 2,
      target_ambiguous: 0,
      sources_by_type: { "technical/file": 14, "technical/method": 1, descriptor: 2 },
    });
    expect(r.counts.nodes).toEqual({ descriptor: 2, unresolved_object: 2 });
    expect(r.counts.links).toEqual({ descriptor_binding: 17, descriptor_declares: 2 });
    expect(r.counts.linkGaps).toEqual({ missing_source: 2, unresolved_target: 1 });
  });
});

describe("the bindings", () => {
  it("start from the method when the DB class defines the operation", () => {
    const [fetch] = binding("Fetch");
    expect(fetch?.source).toEqual({ key: FETCH, graph: "technical/pilot" });
    expect(fetch?.target).toEqual({ key: fn("PCALLOWFetch"), graph: "technical/pilot" });
    expect(fetch?.attributes).toMatchObject({
      nom: "Fetch",
      pc_fonction: "PCALLOWFetch",
      objet: "Allowance",
      descriptor: "file:JSON/Allowance.json",
    });
    expect(fetch?.evidence).toEqual([{ ref: "descriptors" }]);
    expect(fetch?.gap).toBeUndefined();
  });

  it("start from the header file when the class has no node and does not define the operation", () => {
    const [select] = binding("SelectCle");
    expect(key(select?.source)).toBe(HEADER);
    // The function next to the class, not the copy in another library.
    expect(key(select?.target)).toBe(fn("PCALLOWSelectCle"));
    expect(select?.attributes?.params).toEqual(["SC_allow"]);
  });

  it("keep two operations bound to one function apart, under keys that name the operation", () => {
    const both = [...binding("InitRec"), ...binding("ArrayToStruct")];
    expect(both.map((l) => key(l.target))).toEqual([fn("PCALLOWInitStruct"), fn("PCALLOWInitStruct")]);
    expect(both[0]?.key).toBe(
      `descriptor_binding:InitRec(technical/pilot::${HEADER}->technical/pilot::${fn("PCALLOWInitStruct")})`,
    );
    expect(new Set(both.map((l) => l.key)).size).toBe(2);
  });

  it("declare a gap with the Pro*C name kept when no .pc file defines the function", () => {
    const [existe] = binding("ExisteCle");
    expect(existe?.target).toEqual({ key: "unresolved:PCALLOWExiste" });
    expect(existe?.gap?.reason).toBe("unresolved_target");
    const gap = nodes().find((n) => n.key === "unresolved:PCALLOWExiste");
    expect(gap).toMatchObject({
      type: "unresolved_object",
      attributes: { name: "PCALLOWExiste", expected_kind: "unknown", technical_kind: "function" },
      gap: { reason: "unresolved_target" },
    });
  });

  it("start from the descriptor, as a missing_source gap, when the technical graph has no DB class", () => {
    const seq = bindings().filter((l) => l.attributes?.objet === "SequenceBatch");
    expect(seq.map((l) => [key(l.source), key(l.target), l.gap?.reason])).toEqual([
      [
        "file:JSON/SequenceBatch.json",
        fn("PCSQGetBatchSequence", "Libraries/LibOrdDll/Orddll/PCsq.pc"),
        "missing_source",
      ],
      ["file:JSON/SequenceBatch.json", "unresolved:PCSQGetBatchFileSequence", "missing_source"],
    ]);
  });
});

describe("the descriptors", () => {
  it("are nodes with their object, table and binding count", () => {
    expect(nodes().find((n) => n.key === "file:JSON/Allowance.json")).toMatchObject({
      type: "descriptor",
      attributes: { path: "JSON/Allowance.json", objet: "Allowance", table: "ALLOW", si: "SI_allow", bindings: 15 },
    });
    const seq = nodes().find((n) => n.key === "file:JSON/SequenceBatch.json");
    expect(seq?.attributes).not.toHaveProperty("table");
  });

  it("declare the technical nodes their bindings start from", () => {
    const declares = links().filter((l) => l.type === "descriptor_declares");
    expect(
      declares.map((l) => [key(l.source), key(l.target), (l.attributes?.operations as string[] | undefined)?.length]),
    ).toEqual([
      ["file:JSON/Allowance.json", HEADER, 14],
      ["file:JSON/Allowance.json", FETCH, 1],
    ]);
  });
});

describe("the kernel", () => {
  it("accepts the delta against catalog/data_access/1.2.0.yaml, endpoints included", () => {
    const { errors, endpointErrors, missing } = checkDelta(header, items);
    expect(errors).toEqual([]);
    expect(endpointErrors).toEqual([]);
    expect(missing).toEqual([]);
  });
});

describe("a later run", () => {
  it("removes what an earlier run wrote and the descriptors no longer declare, and nothing else", async () => {
    const { descriptors, failures } = readDescriptors(CODEBASE, "JSON");
    const { resolved } = await resolveBindings(descriptors, failures, technical());
    const kept = bindings()[0] as UpsertLinkItem;
    const previous = {
      nodes: new Map([
        ["file:JSON/Allowance.json", "descriptor"],
        ["file:JSON/Gone.json", "descriptor"],
      ]),
      links: [
        { key: kept.key as string, type: "descriptor_binding", target: "" },
        { key: "descriptor_binding:Old(a->unresolved:PCOLD)", type: "descriptor_binding", target: "unresolved:PCOLD" },
        {
          key: `descriptor_declares(file:JSON/Allowance.json->technical/pilot::${HEADER})`,
          type: "descriptor_declares",
          target: "",
        },
      ],
    };
    const { items: later, counts } = buildItems(resolved, "technical/pilot", previous);
    const removes = later.filter((i) => i.op === "remove");
    expect(removes.map((i) => (i.op === "remove" ? i.ref : null))).toEqual([
      { key: "descriptor_binding:Old(a->unresolved:PCOLD)", link_type: "descriptor_binding" },
      { key: "file:JSON/Gone.json" },
      { key: "unresolved:PCOLD" },
    ]);
    expect(counts.removed).toEqual({ descriptor: 1, descriptor_binding: 1, unresolved_object: 1 });
  });
});
