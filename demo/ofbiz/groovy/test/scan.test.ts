// The Groovy reader on the toy OFBiz checkout: file nodes, class nodes, method and function nodes with their lines, the
// contains links, the tool evidence citing the line, and the whole delta checked by the kernel's validation.
import type { DeltaItem, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterEach, describe, expect, it } from "vitest";
import { buildHeader, buildItems, ONTOLOGY_REF, runIdOf } from "../src/delta.ts";
import { scanGroovy } from "../src/scan.ts";
import { checkDelta, codegraphPrincipal } from "./kernel.ts";
import { HELPER, ORDERS, SCRIPTS, TEST_FILE, type Toy, toy } from "./toy.ts";

const toys: Toy[] = [];
afterEach(() => {
  for (const t of toys.splice(0)) t.cleanup();
});

const URI = "kanopai-demo-ofbiz-groovy:run-1?rev=abc";
const GRAPH = "technical/ofbiz";

function run(extra: Record<string, string> = {}) {
  const t = toy(extra);
  toys.push(t);
  const scan = scanGroovy({ codebase: t.root });
  const { items, counts } = buildItems(scan, URI);
  const nodes = items.filter((i): i is UpsertNodeItem => i.op === "upsert_node");
  const links = items.filter((i): i is UpsertLinkItem => i.op === "upsert_link");
  const node = (key: string) => nodes.find((n) => n.key === key);
  const link = (source: string, target: string) =>
    links.find((l) => (l.source as { key: string }).key === source && (l.target as { key: string }).key === target);
  return { t, scan, items, counts, nodes, links, node, link };
}

const fn = (path: string, name: string) => `function:${path}#${name}`;

describe("the files", () => {
  it("makes a file node, language groovy, of each .groovy file of a component, and none of src/test nor of a loose file", async () => {
    const r = run();
    expect(r.scan.files.map((f) => f.path)).toEqual([SCRIPTS, ORDERS, HELPER].sort());
    expect(r.scan.stats).toMatchObject({ files: 3, ignoredTests: 1, components: 2 });
    expect(r.node(`file:${TEST_FILE}`)).toBeUndefined();
    expect(r.node("file:tools/loose.groovy")).toBeUndefined();
    expect(r.node(`file:${ORDERS}`)).toMatchObject({
      type: "file",
      label: ORDERS,
      attributes: { path: ORDERS, language: "groovy", node_count: 0 },
    });
    expect(r.node(`file:${ORDERS}`)?.attributes?.content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.scan.stats.filesWithoutSymbol).toBe(1);
  });

  it("hashes the content, so that a changed file is a changed node and an unchanged one is not", () => {
    const a = run();
    const b = run({ [SCRIPTS]: "def other() { }\n" });
    expect(b.node(`file:${SCRIPTS}`)?.attributes?.content_hash).not.toBe(
      a.node(`file:${SCRIPTS}`)?.attributes?.content_hash,
    );
    expect(b.node(`file:${HELPER}`)?.attributes?.content_hash).toBe(a.node(`file:${HELPER}`)?.attributes?.content_hash);
    expect(b.scan.snapshot).not.toBe(a.scan.snapshot);
  });
});

describe("the symbols", () => {
  it("makes a function node of each top-level def of a script, with its lines, and ~n keys for a name that repeats", () => {
    const r = run();
    expect(r.node(fn(SCRIPTS, "archiveToys"))).toMatchObject({
      type: "function",
      label: "archiveToys",
      attributes: {
        name: "archiveToys",
        qualified_name: "archiveToys",
        file_path: SCRIPTS,
        language: "groovy",
        start_line: 4,
        end_line: 7,
        signature: "def archiveToys()",
      },
    });
    expect(r.node(fn(SCRIPTS, "createToy"))).toMatchObject({
      attributes: { start_line: 9, end_line: 11, return_type: "Map" },
    });
    const second = r.node(`${fn(SCRIPTS, "createToy")}~1`);
    expect(second).toMatchObject({ attributes: { start_line: 13, end_line: 15, key_ordinal: 1 } });
    expect(r.node(fn(SCRIPTS, "createToy"))?.attributes?.key_ordinal).toBeUndefined();
    expect(r.scan.stats.functions).toBe(3);
  });

  it("makes a class node and method nodes of a class, with the package in the qualified name", () => {
    const r = run();
    const cls = `class:${HELPER}#org.apache.ofbiz.toy::ToyHelper`;
    expect(r.node(cls)).toMatchObject({
      type: "class",
      label: "org.apache.ofbiz.toy::ToyHelper",
      attributes: { name: "ToyHelper", start_line: 3, end_line: 11, language: "groovy" },
    });
    expect(r.node(`method:${HELPER}#org.apache.ofbiz.toy::ToyHelper::label`)).toMatchObject({
      type: "method",
      attributes: {
        qualified_name: "org.apache.ofbiz.toy::ToyHelper::label",
        start_line: 4,
        end_line: 6,
        is_static: true,
        return_type: "String",
      },
    });
    expect(r.node(`method:${HELPER}#org.apache.ofbiz.toy::ToyHelper::describe`)).toMatchObject({
      attributes: { start_line: 8, end_line: 10, return_type: "Map<String, Object>" },
    });
    expect(r.scan.stats).toMatchObject({ classes: 1, methods: 2, byKind: { class: 1, method: 2, function: 3 } });
  });

  it("holds the attribute CodeGraph's ontology requires of a symbol, as an id of CodeGraph's own format", () => {
    const r = run();
    const id = r.node(fn(SCRIPTS, "archiveToys"))?.attributes?.codegraph_id;
    expect(id).toMatch(/^function:[0-9a-f]{64}$/);
    expect(run().node(fn(SCRIPTS, "archiveToys"))?.attributes?.codegraph_id).toBe(id);
  });
});

describe("the links and the evidence", () => {
  it("contains: the file holds its classes and defs, a class holds its methods", () => {
    const r = run();
    const cls = `class:${HELPER}#org.apache.ofbiz.toy::ToyHelper`;
    expect(r.link(`file:${HELPER}`, cls)).toMatchObject({
      type: "contains",
      attributes: { occurrences: 1, strong_occurrences: 1, first_line: 3 },
    });
    expect(r.link(cls, `method:${HELPER}#org.apache.ofbiz.toy::ToyHelper::label`)).toBeDefined();
    expect(r.link(`file:${SCRIPTS}`, fn(SCRIPTS, "archiveToys"))).toBeDefined();
    expect(r.link(`file:${HELPER}`, `method:${HELPER}#org.apache.ofbiz.toy::ToyHelper::label`)).toBeUndefined();
    expect(r.counts).toMatchObject({ nodes: { file: 3, class: 1, method: 2, function: 3 }, links: { contains: 6 } });
    expect(r.counts.items).toBe(r.items.length);
  });

  it("cites the tool run and the path and line each item was read at", () => {
    const r = run();
    expect(r.node(fn(SCRIPTS, "archiveToys"))?.evidence).toEqual([
      { family: "tool", target: { uri: URI }, citation: `${SCRIPTS}:4` },
    ]);
    expect(r.node(`file:${ORDERS}`)?.evidence).toEqual([
      { family: "tool", target: { uri: URI }, citation: `${ORDERS}:1` },
    ]);
    expect(r.link(`file:${SCRIPTS}`, fn(SCRIPTS, "archiveToys"))?.evidence).toEqual([
      { family: "tool", target: { uri: URI }, citation: `${SCRIPTS}:4` },
    ]);
  });
});

describe("the delta", () => {
  const delta = (items: DeltaItem[], stats: ReturnType<typeof scanGroovy>["stats"]) => ({
    header: buildHeader({
      app: "ofbiz",
      repo: "ofbiz",
      technicalGraph: GRAPH,
      runId: runIdOf("0".repeat(64), new Date("2026-10-22T10:00:00Z")),
      stats,
      onBehalfOf: "operator",
    }),
    items,
  });

  it("is a pure delta into the technical graph: no replace, no perimeter, the scope of the application and the repository", () => {
    const r = run();
    const { header } = delta(r.items, r.scan.stats);
    expect(ONTOLOGY_REF).toBe("technical@1.2.0");
    expect(header).toMatchObject({
      graph: "technical/ofbiz",
      ontology: "technical@1.2.0",
      scope: ["application:ofbiz", "repository:ofbiz"],
      on_behalf_of: { person: "operator" },
      tool: { name: "kanopai-demo-ofbiz-groovy", version: "0.1.0" },
    });
    expect(header.tool?.run_id).toMatch(/^0{16}-20261022T100000Z$/);
    expect(header.replace_scope).toBeUndefined();
    expect(header.perimeter).toBeUndefined();
    expect(header.title).toContain("3 files, 1 classes, 2 methods, 3 functions");
  });

  it("is refused when a symbol lacks codegraph_id: the check is the kernel's, not the test's", () => {
    const r = run();
    const { header, items } = delta(r.items, r.scan.stats);
    const bad = items.map((i) =>
      i.op === "upsert_node" && i.type === "function"
        ? { ...i, attributes: { ...i.attributes, codegraph_id: undefined } }
        : i,
    ) as DeltaItem[];
    const checked = checkDelta(header, bad, codegraphPrincipal(GRAPH, ["application:ofbiz", "repository:ofbiz"]));
    expect(checked.errors.length).toBeGreaterThan(0);
    expect(checked.errors[0]?.path).toContain("codegraph_id");
  });

  it("passes the kernel's validation of technical@1.2.0: items, evidence, every endpoint of the type its link admits", () => {
    const r = run();
    const { header, items } = delta(r.items, r.scan.stats);
    const checked = checkDelta(header, items, codegraphPrincipal(GRAPH, ["application:ofbiz", "repository:ofbiz"]));
    expect(checked).toEqual({ errors: [], endpointErrors: [], missing: [] });
  });
});
