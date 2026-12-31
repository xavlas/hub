import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import type { DeltaItem, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterEach, describe, expect, it } from "vitest";
import { configFromEnv, parseExcludeDirs } from "../src/config.ts";
import {
  KeyCollisionError,
  type OpenIndex,
  openIndex,
  pathIsExcluded,
  UnsupportedIndexError,
} from "../src/index-db.ts";
import { buildHeader, edgeEvidenceRef, fileGap, items, unresolvedKey } from "../src/mapping.ts";
import { SyntheticIndex } from "./synthetic.ts";

const open: SyntheticIndex[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.remove();
});

function synthetic(meta?: ConstructorParameters<typeof SyntheticIndex>[0]): SyntheticIndex {
  const s = new SyntheticIndex(meta);
  open.push(s);
  return s;
}

function run(s: SyntheticIndex, env: Record<string, string> = {}): DeltaItem[] {
  const path = s.done();
  const idx = openIndex(path, s.scratch());
  try {
    return [...items(idx, configFromEnv({ WORKDIR: s.dir, ...env }))];
  } finally {
    idx.close();
  }
}

const nodes = (all: DeltaItem[]) => all.filter((i): i is UpsertNodeItem => i.op === "upsert_node");
const links = (all: DeltaItem[]) => all.filter((i): i is UpsertLinkItem => i.op === "upsert_link");
const byKey = (all: DeltaItem[], key: string) => nodes(all).find((n) => n.key === key);

describe("natural keys", () => {
  it("composes kind, file and qualified name, with ~n ordinals by position, and file:<path> for files", () => {
    const s = synthetic();
    s.file("src/a.cpp");
    s.node({ kind: "method", name: "f", qualified_name: "A::f", file_path: "src/a.cpp", start_line: 30 });
    s.node({ kind: "method", name: "f", qualified_name: "A::f", file_path: "src/a.cpp", start_line: 10 });
    s.node({
      kind: "method",
      name: "f",
      qualified_name: "A::f",
      file_path: "src/a.cpp",
      start_line: 10,
      start_column: 4,
    });
    s.node({ kind: "method", name: "~A", qualified_name: "A::~A", file_path: "src/a.cpp", start_line: 50 });
    s.node({ kind: "function", name: "f", qualified_name: "A::f", file_path: "src/a.cpp", start_line: 60 });
    const all = run(s);
    const keys = nodes(all).map((n) => n.key);
    expect(keys).toEqual([
      "file:src/a.cpp",
      "function:src/a.cpp#A::f",
      "method:src/a.cpp#A::f",
      "method:src/a.cpp#A::f~1",
      "method:src/a.cpp#A::f~2",
      "method:src/a.cpp#A::~A",
    ]);
    expect(byKey(all, "method:src/a.cpp#A::f")?.attributes?.start_line).toBe(10);
    expect(byKey(all, "method:src/a.cpp#A::f")?.attributes?.start_column).toBe(0);
    expect(byKey(all, "method:src/a.cpp#A::f~1")?.attributes).toMatchObject({
      start_line: 10,
      start_column: 4,
      key_ordinal: 1,
    });
    expect(byKey(all, "method:src/a.cpp#A::f~2")?.attributes).toMatchObject({ start_line: 30, key_ordinal: 2 });
    expect(byKey(all, "method:src/a.cpp#A::f")?.attributes).not.toHaveProperty("key_ordinal");
    expect(byKey(all, "method:src/a.cpp#A::~A")?.attributes).not.toHaveProperty("key_ordinal");
    expect(byKey(all, "file:src/a.cpp")?.attributes?.codegraph_id).toBe("file:src/a.cpp");
  });

  it("refuses two symbols that compose the same key", () => {
    const s = synthetic();
    s.file("a.cpp");
    s.node({ kind: "method", name: "f", qualified_name: "A::f", file_path: "a.cpp", start_line: 1 });
    s.node({ kind: "method", name: "f", qualified_name: "A::f", file_path: "a.cpp", start_line: 2 });
    s.node({ kind: "method", name: "f~1", qualified_name: "A::f~1", file_path: "a.cpp", start_line: 3 });
    const path = s.done();
    expect(() => openIndex(path, s.scratch())).toThrow(KeyCollisionError);
    try {
      openIndex(path, s.scratch());
    } catch (e) {
      expect((e as KeyCollisionError).keys).toEqual([{ key: "method:a.cpp#A::f~1", count: 2 }]);
    }
  });

  it("keeps names up to 512 characters and shortens longer ones with a hash", () => {
    expect(unresolvedKey("strcmp")).toBe("unresolved:strcmp");
    const n512 = "x".repeat(512);
    expect(unresolvedKey(n512)).toBe(`unresolved:${n512}`);
    const long = `${"y".repeat(600)}`;
    const hash = createHash("sha256").update(long).digest("hex").slice(0, 16);
    expect(unresolvedKey(long)).toBe(`unresolved:${"y".repeat(480)}…#${hash}`);
    expect(unresolvedKey(`${long}a`)).not.toBe(unresolvedKey(`${long}b`));
    // Characters, not UTF-16 units: a name of 600 emoji keeps 480 whole emoji.
    const emoji = "😀".repeat(600);
    expect(Array.from(unresolvedKey(emoji).slice("unresolved:".length)).slice(0, 480).join("")).toBe("😀".repeat(480));
  });

  it("uses the shortened key for the gap node and the gap links of a long name", () => {
    const s = synthetic();
    s.file("a.cpp");
    const m = s.node({ kind: "method", name: "f", file_path: "a.cpp" });
    const name = `ns::${"T".repeat(1875)}`;
    s.unresolved(m, name, "calls", { tail: "T".repeat(1875) });
    const all = run(s);
    const gap = nodes(all).find((n) => n.type === "unresolved_reference");
    expect(gap?.key).toBe(unresolvedKey(name));
    // The label the attribute gives is cut like the key (a minified script can be one 180,000-character reference).
    expect(gap?.attributes?.reference_name).toBe(`${Array.from(name).slice(0, 480).join("")}…`);
    expect(gap?.attributes?.reference_name_length).toBe(Array.from(name).length);
    expect(links(all).find((l) => l.type === "unresolved_calls")?.target).toEqual({ key: unresolvedKey(name) });
  });
});

describe("symbol attributes", () => {
  it("maps booleans, JSON lists, docstrings and drops NULL and empty optional values", () => {
    const s = synthetic();
    s.file("a.ts", { language: "typescript" });
    s.node({
      kind: "method",
      name: "run",
      qualified_name: "A.run",
      file_path: "a.ts",
      language: "typescript",
      start_line: 3,
      end_line: 9,
      start_column: 2,
      end_column: 3,
      docstring: `${"d".repeat(3999)}😀tail`,
      signature: "",
      visibility: "public",
      is_exported: 1,
      is_async: 1,
      decorators: JSON.stringify(["Input", { name: "Output" }, 3]),
      type_parameters: "[]",
      return_type: "Promise<void>",
    });
    const all = run(s);
    const m = byKey(all, "method:a.ts#A.run");
    expect(m?.type).toBe("method");
    expect(m?.label).toBeUndefined();
    expect(m?.evidence).toEqual([{ ref: "run" }]);
    expect(m?.gap).toBeUndefined();
    const a = m?.attributes ?? {};
    expect(a).toMatchObject({
      name: "run",
      qualified_name: "A.run",
      file_path: "a.ts",
      language: "typescript",
      start_line: 3,
      end_line: 9,
      start_column: 2,
      end_column: 3,
      visibility: "public",
      is_exported: true,
      is_async: true,
      is_static: false,
      is_abstract: false,
      decorators: ["Input", '{"name":"Output"}', "3"],
      return_type: "Promise<void>",
    });
    expect(a.codegraph_id).toMatch(/^method:/);
    expect(a).not.toHaveProperty("signature");
    expect(a).not.toHaveProperty("type_parameters");
    // 4000 UTF-16 units at most, and the surrogate pair at the boundary is not split.
    expect(typeof a.docstring === "string" && a.docstring.length).toBe(3999);
  });

  it("emits file nodes from the files table, including files without a file node", () => {
    const s = synthetic();
    s.file("big.cpp", {
      errors: [{ message: "File exceeds max size (2000000 > 1048576)", severity: "warning", code: "size_exceeded" }],
      noNode: true,
    });
    s.file("broken.h", {
      language: "c",
      errors: [{ message: "broken.h: parse produced no symbols", severity: "warning", code: "parse_error" }],
      generated: 1,
    });
    s.file("ok.cpp");
    const all = run(s);
    expect(nodes(all).map((n) => n.key)).toEqual(["file:big.cpp", "file:broken.h", "file:ok.cpp"]);
    expect(byKey(all, "file:big.cpp")).toMatchObject({
      type: "file",
      gap: { reason: "unsupported_format", detail: "File exceeds max size (2000000 > 1048576)" },
      attributes: {
        path: "big.cpp",
        language: "cpp",
        content_hash: "hash-of-big.cpp",
        index_errors: ["size_exceeded"],
      },
    });
    expect(byKey(all, "file:big.cpp")?.attributes).not.toHaveProperty("codegraph_id");
    expect(byKey(all, "file:broken.h")).toMatchObject({
      gap: { reason: "parse_failure", detail: "broken.h: parse produced no symbols" },
      attributes: { generated: true, index_errors: ["parse_error"], codegraph_id: "file:broken.h" },
    });
    expect(byKey(all, "file:ok.cpp")?.gap).toBeUndefined();
    expect(byKey(all, "file:ok.cpp")?.attributes).not.toHaveProperty("index_errors");
  });
});

describe("fileGap", () => {
  it("maps size_exceeded, parse_error and other codes, size first", () => {
    expect(fileGap(null)).toBeUndefined();
    expect(fileGap("[]")).toBeUndefined();
    expect(fileGap(JSON.stringify([{ code: "size_exceeded", message: "too big" }]))).toEqual({
      reason: "unsupported_format",
      detail: "too big",
    });
    expect(fileGap(JSON.stringify([{ code: "parse_error", message: "tree has errors" }]))).toEqual({
      reason: "parse_failure",
      detail: "tree has errors",
    });
    expect(
      fileGap(
        JSON.stringify([
          { code: "parse_error", message: "p" },
          { code: "size_exceeded", message: "s" },
        ]),
      ),
    ).toEqual({ reason: "unsupported_format", detail: "s" });
    expect(fileGap(JSON.stringify([{ code: "read_error", message: "EACCES" }]))).toEqual({
      reason: "other",
      detail: "read_error: EACCES",
    });
    expect(fileGap("not json")?.reason).toBe("other");
  });
});

describe("links", () => {
  function pair(s: SyntheticIndex) {
    s.file("a.cpp");
    const f = s.node({ kind: "method", name: "f", qualified_name: "A::f", file_path: "a.cpp", start_line: 1 });
    const g = s.node({ kind: "method", name: "g", qualified_name: "A::g", file_path: "a.cpp", start_line: 20 });
    return { f, g };
  }

  it("groups edge rows by kind, source key and target key, with sorted sites", () => {
    const s = synthetic();
    const { f, g } = pair(s);
    for (const [line, col] of [
      [12, 4],
      [3, 9],
      [3, 2],
      [40, 1],
      [41, 1],
      [42, 1],
      [43, 1],
      [44, 1],
      [45, 1],
    ] as const) {
      s.edge(f, g, "calls", { line, col, metadata: { confidence: 0.9, resolvedBy: "exact-match" } });
    }
    s.edge(f, g, "references", { line: 7, col: null, metadata: { confidence: 0.7, resolvedBy: "import" } });
    s.edge("file:a.cpp", f, "contains", { line: null, col: null, metadata: null });
    const all = links(run(s));
    expect(
      all.map((l) => `${l.type}:${(l.source as { key: string }).key}->${(l.target as { key: string }).key}`),
    ).toEqual([
      "calls:method:a.cpp#A::f->method:a.cpp#A::g",
      "contains:file:a.cpp->method:a.cpp#A::f",
      "references:method:a.cpp#A::f->method:a.cpp#A::g",
    ]);
    const calls = all[0] as UpsertLinkItem;
    expect(calls.key).toBeUndefined();
    expect(calls.gap).toBeUndefined();
    expect(calls.attributes).toEqual({
      occurrences: 9,
      strong_occurrences: 9,
      max_confidence: 0.9,
      min_confidence: 0.9,
      resolved_by: ["exact-match"],
      first_line: 3,
      sites: ["3:2", "3:9", "12:4", "40:1", "41:1", "42:1", "43:1", "44:1"],
    });
    expect(all[1]?.attributes).toEqual({ occurrences: 1, strong_occurrences: 1 });
    expect(all[2]?.attributes?.sites).toEqual(["7"]);
  });

  it("gives tool evidence to strong links and inference to weak ones at the 0.6 threshold", () => {
    const s = synthetic();
    s.file("a.cpp");
    const ids = ["a", "b", "c", "d", "e", "f", "g"].map((n, i) =>
      s.node({ kind: "function", name: n, file_path: "a.cpp", start_line: i + 1 }),
    );
    const [a, b, c, d, e, f, g] = ids as [string, string, string, string, string, string, string];
    s.edge(a, b, "calls", { metadata: { confidence: 0.6, resolvedBy: "exact-match" } });
    s.edge(a, c, "calls", { metadata: { confidence: 0.5, resolvedBy: "exact-match" } });
    s.edge(a, c, "calls", { line: 2, metadata: { confidence: 0.4, resolvedBy: "exact-match" } });
    s.edge(a, d, "calls", { metadata: { confidence: 0.5, resolvedBy: "exact-match" } });
    s.edge(a, d, "calls", { line: 2, metadata: { confidence: 0.9, resolvedBy: "exact-match" } });
    s.edge(a, e, "calls", { provenance: "heuristic", metadata: { confidence: 0.9, resolvedBy: "exact-match" } });
    s.edge(a, f, "calls", { metadata: { confidence: 0.95, resolvedBy: "fuzzy" } });
    s.edge(a, g, "calls", { metadata: {} });
    const path = s.done();
    const collect = (threshold: string) => {
      const idx = openIndex(path, s.scratch());
      try {
        const out = new Map<string, UpsertLinkItem>();
        for (const l of links([
          ...items(idx, configFromEnv({ WORKDIR: s.dir, LOW_CONFIDENCE_THRESHOLD: threshold })),
        ])) {
          out.set((l.target as { key: string }).key.replace(/^function:a.cpp#/, ""), l);
        }
        return out;
      } finally {
        idx.close();
      }
    };
    const at06 = collect("0.6");
    expect(at06.get("b")?.evidence).toEqual([{ ref: "run" }]);
    expect(at06.get("c")?.evidence).toEqual([{ ref: "run_weak" }]);
    expect(at06.get("c")?.attributes).toMatchObject({
      occurrences: 2,
      strong_occurrences: 0,
      max_confidence: 0.5,
      min_confidence: 0.4,
    });
    expect(at06.get("d")?.evidence).toEqual([{ ref: "run" }]);
    expect(at06.get("d")?.attributes).toMatchObject({ occurrences: 2, strong_occurrences: 1 });
    expect(at06.get("e")?.evidence).toEqual([{ ref: "run_weak" }]);
    expect(at06.get("e")?.attributes?.provenance).toBe("heuristic");
    expect(at06.get("f")?.evidence).toEqual([{ ref: "run_weak" }]);
    expect(at06.get("f")?.attributes?.resolved_by).toEqual(["fuzzy"]);
    expect(at06.get("g")?.evidence).toEqual([{ ref: "run" }]);
    const at04 = collect("0.4");
    expect(at04.get("c")?.evidence).toEqual([{ ref: "run" }]);
    expect(at04.get("e")?.evidence).toEqual([{ ref: "run_weak" }]);
  });

  it("edgeEvidenceRef: one strong occurrence is enough", () => {
    expect(edgeEvidenceRef(0)).toBe("run_weak");
    expect(edgeEvidenceRef(1)).toBe("run");
    expect(edgeEvidenceRef(25)).toBe("run");
  });
});

describe("unresolved references", () => {
  it("classifies names: external_dependency unless a declared symbol has the tail as its short name", () => {
    const s = synthetic();
    s.file("a.cpp");
    const f = s.node({ kind: "function", name: "f", file_path: "a.cpp" });
    s.node({ kind: "method", name: "Lire", qualified_name: "CBranch::Lire", file_path: "a.cpp", start_line: 5 });
    s.node({ kind: "import", name: "vector", file_path: "a.cpp", start_line: 6 });
    s.unresolved(f, "poSite.Lire", "calls", { line: 9, col: 3, tail: "Lire" });
    s.unresolved(f, "poSite.Lire", "calls", { line: 4, col: 1, tail: "Lire" });
    s.unresolved(f, "strcmp", "calls", { line: 2 });
    s.unresolved(f, "strcmp", "function_ref", { line: 3 });
    s.unresolved(f, "vector", "imports", { line: 1 });
    s.unresolved(f, "resolved_later", "calls", { status: "resolved" });
    const all = run(s);
    const gaps = nodes(all).filter((n) => n.type === "unresolved_reference");
    expect(gaps.map((g) => [g.key, g.gap?.reason])).toEqual([
      ["unresolved:poSite.Lire", "unresolved_target"],
      ["unresolved:strcmp", "external_dependency"],
      ["unresolved:vector", "external_dependency"],
    ]);
    expect(gaps[1]?.attributes).toEqual({
      reference_name: "strcmp",
      name_tail: "strcmp",
      reference_kinds: ["calls", "function_ref"],
      languages: ["cpp"],
      declared_in_repository: false,
      occurrences: 2,
      referencing_symbols: 1,
    });
    expect(gaps[0]?.evidence).toEqual([{ ref: "run" }]);
    const gapLinks = links(all).filter((l) => l.type.startsWith("unresolved_"));
    expect(gapLinks.map((l) => [l.type, (l.target as { key: string }).key, l.gap?.reason])).toEqual([
      ["unresolved_calls", "unresolved:poSite.Lire", "unresolved_target"],
      ["unresolved_calls", "unresolved:strcmp", "external_dependency"],
      ["unresolved_function_ref", "unresolved:strcmp", "external_dependency"],
      ["unresolved_imports", "unresolved:vector", "external_dependency"],
    ]);
    expect(gapLinks[0]?.attributes).toEqual({
      reference_kind: "calls",
      occurrences: 2,
      first_line: 4,
      sites: ["4:1", "9:3"],
    });
    expect(gapLinks[0]?.evidence).toEqual([{ ref: "run" }]);
  });

  it("keeps at most 10 candidates, stringified", () => {
    const s = synthetic();
    s.file("a.cpp");
    const f = s.node({ kind: "function", name: "f", file_path: "a.cpp" });
    s.unresolved(f, "g", "calls", {
      candidates: ["c0", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9", "c10", { id: 1 }],
    });
    const link = links(run(s))[0];
    expect(link?.attributes?.candidates).toEqual(["c0", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9"]);
  });

  it("refuses a reference kind that technical@1.0.0 does not declare", () => {
    const s = synthetic();
    s.file("a.cpp");
    const f = s.node({ kind: "function", name: "f", file_path: "a.cpp" });
    s.unresolved(f, "g", "teleports");
    const path = s.done();
    expect(() => openIndex(path, s.scratch())).toThrow(/reference_kind "teleports"/);
  });

  it("refuses unknown node and edge kinds instead of guessing a type", () => {
    const s = synthetic();
    s.file("a.cpp");
    const f = s.node({ kind: "macro", name: "M", file_path: "a.cpp" });
    s.edge(f, f, "expands");
    const path = s.done();
    expect(() => openIndex(path, s.scratch())).toThrow(/node kind "macro".*edge kind "expands"/);
  });
});

describe("version guard", () => {
  const cases: [string, ConstructorParameters<typeof SyntheticIndex>[0], RegExp][] = [
    ["schema 9", { schema: 9 }, /schema version 9/],
    ["extraction 25", { extraction: "25" }, /extraction version 25/],
    ["CodeGraph 1.6.0", { version: "1.6.0", schema: 9, extraction: "25" }, /indexed_with_version 1\.6\.0/],
    ["an index in progress", { state: "indexing" }, /index_state indexing/],
    ["no metadata", { version: null, extraction: null, state: null, schema: null }, /indexed_with_version absent/],
  ];
  for (const [label, meta, message] of cases) {
    it(`refuses ${label}`, () => {
      const s = synthetic(meta);
      const path = s.done();
      try {
        openIndex(path, s.scratch());
        expect.unreachable();
      } catch (e) {
        expect(e).toBeInstanceOf(UnsupportedIndexError);
        expect((e as Error).message).toMatch(message);
        expect((e as Error).message).toContain(
          "CodeGraph 1.6.2 indexes (schema 11, extraction 27, index_state complete)",
        );
        expect((e as UnsupportedIndexError).found.version).toBe(meta?.version === undefined ? "1.6.2" : meta.version);
      }
    });
  }

  it("fails clearly when there is no index", () => {
    const s = synthetic();
    expect(() => openIndex(`${s.dir}/missing.db`, s.scratch())).toThrow(/no CodeGraph index/);
  });
});

describe("header", () => {
  it("declares the graph, scope, replace scope, tool, evidence catalog and coverage", () => {
    const s = synthetic({ discovered: 2, accounted: 2 });
    s.file("a.cpp");
    s.file("b.cpp");
    const path = s.done();
    const idx = openIndex(path, s.scratch());
    try {
      const c = configFromEnv({ WORKDIR: s.dir, APP: "billing", REPO: "billing-core", ON_BEHALF_OF: "operator" });
      const h = buildHeader(idx, c);
      const snapshot = createHash("sha256").update("a.cpp:hash-of-a.cpp\nb.cpp:hash-of-b.cpp\n").digest("hex");
      expect(idx.meta).toMatchObject({
        version: "1.6.2",
        schema: 11,
        extraction: "27",
        index_state: "complete",
        files_discovered: 2,
        files_accounted: 2,
        snapshot,
        coverage: "complete",
        counts: { files: 2, nodes: 2, edges: 0, unresolved: 0 },
      });
      expect(h).toMatchObject({
        graph: "technical/billing",
        ontology: "technical@1.2.0",
        scope: ["application:billing", "repository:billing-core"],
        replace_scope: "graph",
        keep_contributions: true,
        on_behalf_of: { person: "operator" },
        tool: { name: "codegraph", version: "1.6.2" },
        perimeter: { coverage: "complete", excludes: [".git", ".codegraph"] },
      });
      expect(h.tool?.run_id).toMatch(new RegExp(`^${snapshot.slice(0, 16)}-\\d{8}T\\d{6}Z$`));
      const uri = `codegraph://billing?version=1.6.2&schema=11&extraction=27&snapshot=${snapshot}`;
      expect(h.evidence_catalog?.run).toMatchObject({ family: "tool", target: { uri } });
      expect(h.evidence_catalog?.run_weak).toMatchObject({ family: "inference", target: { uri } });
      expect(h.evidence_catalog?.run_weak?.note).toContain("below confidence 0.6");
      expect(h.evidence_catalog?.run?.note).not.toContain("built by");
    } finally {
      idx.close();
    }
  });

  it("is partial when CodeGraph accounted for fewer files than it discovered, and cites the run facts", () => {
    const s = synthetic({ discovered: 3, accounted: 2 });
    s.file("a.cpp");
    const path = s.done();
    writeFileSync(
      `${s.dir}/pilot.index.json`,
      JSON.stringify({ command: "init", duration_ms: 112_400, finished_at: "2026-10-13T15:00:00.000Z" }),
    );
    const idx = openIndex(path, s.scratch());
    try {
      const h = buildHeader(idx, configFromEnv({ WORKDIR: s.dir }));
      expect(idx.meta.coverage).toBe("partial");
      expect(h.perimeter?.coverage).toBe("partial");
      expect(h.on_behalf_of).toBeUndefined();
      expect(h.evidence_catalog?.run?.note).toContain('built by "codegraph init" in 112.4 s');
    } finally {
      idx.close();
    }
  });
});

describe("SUBMIT_EXCLUDE_DIRS", () => {
  function excluding(value: string) {
    const s = synthetic({ discovered: 5, accounted: 5 });
    for (const p of ["src/a.cpp", "src/b.cpp", "test/t.cpp", "src/test/z.cpp", "tools/gen/y.cpp", "myout/o.cpp"]) {
      s.file(p);
    }
    const fn = (name: string, file: string) => s.node({ kind: "function", name, file_path: file, start_line: 1 });
    const a = fn("a", "src/a.cpp");
    const b = fn("b", "src/b.cpp");
    const t = fn("t", "test/t.cpp");
    const z = fn("z", "src/test/z.cpp");
    const y = fn("y", "tools/gen/y.cpp");
    const o = fn("o", "myout/o.cpp");
    s.edge(a, b, "calls");
    s.edge(a, t, "calls", { line: 7, col: 2 });
    s.edge(a, t, "calls", { line: 9, col: 4 });
    s.edge(a, z, "references");
    s.edge(b, y, "calls");
    s.edge(b, o, "calls");
    s.edge(t, a, "calls");
    s.edge(t, z, "calls");
    s.unresolved(t, "only_dropped", "calls");
    s.unresolved(a, "shared", "calls");
    s.unresolved(t, "shared", "calls");
    const path = s.done();
    const idx = openIndex(path, s.scratch(), parseExcludeDirs(value));
    try {
      const c = configFromEnv({ WORKDIR: s.dir, SUBMIT_EXCLUDE_DIRS: value });
      return { all: [...items(idx, c)], header: buildHeader(idx, c), idx: idx as OpenIndex, config: c };
    } finally {
      idx.close();
    }
  }

  it("parses names, paths, separators and duplicates", () => {
    expect(parseExcludeDirs(" test, ./tools/gen/ ,,\\src\\x, test")).toEqual(["test", "tools/gen", "src/x"]);
    expect(configFromEnv({ SUBMIT_EXCLUDE_DIRS: "a,b/c" }).submitExcludeDirs).toEqual(["a", "b/c"]);
    expect(configFromEnv({}).submitExcludeDirs).toEqual([]);
  });

  it("matches a bare name on any directory segment and a path as a prefix, never a file name or a longer name", () => {
    expect(pathIsExcluded("src/test/z.cpp", ["test"])).toBe(true);
    expect(pathIsExcluded("test/t.cpp", ["test"])).toBe(true);
    expect(pathIsExcluded("src/test", ["test"])).toBe(false);
    expect(pathIsExcluded("myout/o.cpp", ["out"])).toBe(false);
    expect(pathIsExcluded("tools/gen/y.cpp", ["tools/gen"])).toBe(true);
    // A path entry also matches the same run of directories deeper in the tree (a monorepo's src/test under every module).
    expect(pathIsExcluded("src/tools/gen/y.cpp", ["tools/gen"])).toBe(true);
    expect(pathIsExcluded("applications/order/src/test/T.java", ["src/test"])).toBe(true);
    expect(pathIsExcluded("src/tester/gen/y.cpp", ["tools/gen"])).toBe(false);
    expect(pathIsExcluded("tools/generated/y.cpp", ["tools/gen"])).toBe(false);
  });

  it("changes nothing without an exclusion", () => {
    const { all, idx } = excluding("");
    expect(idx.excluded).toMatchObject({ dirs: [], files: 0, symbols: 0, edges: 0 });
    expect(nodes(all).filter((n) => n.type === "file")).toHaveLength(6);
    expect(links(all).filter((l) => l.type === "calls" || l.type === "references")).toHaveLength(7);
    expect(nodes(all).some((n) => n.key.startsWith("unresolved:excluded:"))).toBe(false);
  });

  it("drops the files, their symbols and the edges that touch them", () => {
    const { all, idx } = excluding("test,tools/gen");
    expect(nodes(all).map((n) => n.key)).not.toContain("file:test/t.cpp");
    const kept = nodes(all).filter((n) => n.type === "file" || n.type === "function");
    expect(kept.map((n) => n.key)).toEqual([
      "file:myout/o.cpp",
      "file:src/a.cpp",
      "file:src/b.cpp",
      "function:myout/o.cpp#o",
      "function:src/a.cpp#a",
      "function:src/b.cpp#b",
    ]);
    const real = links(all).filter((l) => !l.type.startsWith("unresolved_"));
    expect(
      real.map((l) => `${l.type} ${(l.source as { key: string }).key} ${(l.target as { key: string }).key}`),
    ).toEqual(["calls function:src/a.cpp#a function:src/b.cpp#b", "calls function:src/b.cpp#b function:myout/o.cpp#o"]);
    expect(idx.excluded).toEqual({
      dirs: ["test", "tools/gen"],
      files: 3,
      symbols: 3,
      edges: 6,
      edges_to_dropped: 4,
      unresolved: 2,
    });
  });

  it("turns an edge from a kept symbol to a dropped one into a missing_source unresolved reference with the path in hint", () => {
    const { all } = excluding("test,tools/gen");
    const gaps = links(all).filter((l) => l.gap?.reason === "missing_source");
    expect(
      gaps.map((l) => [
        l.type,
        (l.source as { key: string }).key,
        (l.target as { key: string }).key,
        l.attributes?.hint,
      ]),
    ).toEqual([
      ["unresolved_references", "function:src/a.cpp#a", "unresolved:excluded:src/test/z.cpp", "src/test/z.cpp"],
      ["unresolved_calls", "function:src/a.cpp#a", "unresolved:excluded:test/t.cpp", "test/t.cpp"],
      ["unresolved_calls", "function:src/b.cpp#b", "unresolved:excluded:tools/gen/y.cpp", "tools/gen/y.cpp"],
    ]);
    const toT = gaps.find((l) => (l.target as { key: string }).key === "unresolved:excluded:test/t.cpp");
    expect(toT?.attributes).toMatchObject({
      reference_kind: "calls",
      occurrences: 2,
      first_line: 7,
      sites: ["7:2", "9:4"],
    });
    const gapNode = byKey(all, "unresolved:excluded:test/t.cpp");
    expect(gapNode).toMatchObject({ type: "unresolved_reference", gap: { reason: "missing_source" } });
    expect(gapNode?.attributes).toMatchObject({ hint: "test/t.cpp", occurrences: 2, referencing_symbols: 1 });
  });

  it("drops the unresolved references of dropped symbols and counts a shared name for the kept ones only", () => {
    const { all } = excluding("test,tools/gen");
    expect(byKey(all, "unresolved:only_dropped")).toBeUndefined();
    expect(byKey(all, "unresolved:shared")?.attributes).toMatchObject({ occurrences: 1, referencing_symbols: 1 });
    const fromKept = links(all).filter((l) => l.type === "unresolved_calls" && l.gap?.reason !== "missing_source");
    expect(fromKept.map((l) => (l.source as { key: string }).key)).toEqual(["function:src/a.cpp#a"]);
  });

  it("is a different snapshot, and the header records the exclusion and its counts", () => {
    const whole = excluding("");
    const cut = excluding("test");
    expect(cut.idx.meta.snapshot).not.toBe(whole.idx.meta.snapshot);
    expect(cut.header.perimeter?.excludes).toEqual([".git", ".codegraph", "test"]);
    expect(cut.header.perimeter?.covers).toContain("except the 2 files under test");
    const note = cut.header.evidence_catalog?.run?.note ?? "";
    expect(note).toContain("SUBMIT_EXCLUDE_DIRS=test dropped 2 files, 2 symbols and 5 edges");
    expect(whole.header.evidence_catalog?.run?.note).not.toContain("SUBMIT_EXCLUDE_DIRS");
  });
});
