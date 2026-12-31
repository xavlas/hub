// Pro*C files that the technical graph may hold (CodeGraph read them through the Pro*C bridge of producers/codegraph):
// the source of an embedded_sql link is the function whose lines contain the statement, else the file node, and no
// unindexed_file is emitted. A file the technical graph does not hold keeps its unindexed_file gap.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { McpCallClient } from "../src/client.ts";
import { ToolCallError } from "../src/client.ts";
import { type HubStats, McpTechnicalIndex, MemoryTechnicalIndex, type TechSymbol } from "../src/hub.ts";
import { scanToDelta } from "../src/pipeline.ts";
import { checkDelta, databaseIndex } from "./fixture.ts";

const DIR = "Libraries/LibMstDll/Mstdll";
const A = `${DIR}/PCa.pc`;
const B = `${DIR}/PCb.pc`;
const C = `${DIR}/PCc.pc`;

// Same text for the three files: a statement before any function (line 1), one in each of two functions.
const PC = [
  "EXEC SQL DECLARE cur CURSOR FOR SELECT PAYT_MONT FROM PAYT;",
  "int PCSelect(int &n)",
  "{",
  "\tEXEC SQL SELECT COUNT(*) INTO :n FROM BRANCH;",
  "\treturn 0;",
  "}",
  "int PCUpdate(SI_branch &r)",
  "{",
  "\tEXEC SQL UPDATE BRANCH",
  "\t\tSET branch_iden = :r.branch_iden",
  "\t\tWHERE branch_iden = :r.branch_iden;",
  "\treturn 0;",
  "}",
].join("\n");

const sym = (path: string, name: string, startLine: number, endLine: number): TechSymbol => ({
  type: "function",
  key: `function:${path}#${name}`,
  name,
  qualifiedName: name,
  startLine,
  endLine,
});

function technical() {
  return new MemoryTechnicalIndex("technical/pilot", {
    [A]: { symbols: [sym(A, "PCSelect", 2, 6), sym(A, "PCUpdate", 7, 13)], truncated: false },
    // A file node without function nodes: the statements fall back to it.
    [B]: { symbols: [], truncated: false },
    // C has no node at all.
  });
}

let root: string;
let header: SubmissionHeader;
let items: DeltaItem[];
let counts: Awaited<ReturnType<typeof scanToDelta>>["counts"];
let stats: Awaited<ReturnType<typeof scanToDelta>>["stats"];

const links = () => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link");
const nodes = () => items.filter((i): i is UpsertNodeItem => i.op === "upsert_node");
const link = (source: string, target: string) =>
  links().find(
    (l) =>
      l.type === "embedded_sql" &&
      (l.source as { key: string }).key === source &&
      (l.target as { key: string }).key === target,
  );

async function scan(index: MemoryTechnicalIndex, deltaFile: string) {
  return scanToDelta({
    app: "pilot",
    repo: "pilot",
    codebase: root,
    exclude: [],
    owner: "PILDBA",
    technical: index,
    database: databaseIndex(),
    deltaFile,
    onBehalfOf: "operator",
    now: new Date("2026-10-15T12:00:00Z"),
  });
}

function read(deltaFile: string): { header: SubmissionHeader; items: DeltaItem[] } {
  const lines = readFileSync(deltaFile, "utf8").trim().split("\n");
  return {
    header: (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header,
    items: lines.slice(1).map((l) => JSON.parse(l) as DeltaItem),
  };
}

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "kanopai-data-access-proc-"));
  for (const path of [A, B, C]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), PC, "latin1");
  }
  const deltaFile = join(root, "out", "delta.ndjson");
  const r = await scan(technical(), deltaFile);
  counts = r.counts;
  stats = r.stats;
  ({ header, items } = read(deltaFile));
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("a Pro*C file whose functions the technical graph holds", () => {
  const SELECT = `function:${A}#PCSelect`;
  const UPDATE = `function:${A}#PCUpdate`;

  it("is the source of each embedded_sql link through the function whose lines contain the statement", () => {
    const select = link(SELECT, "table:BRANCH");
    expect(select?.source).toEqual({ key: SELECT, graph: "technical/pilot" });
    expect(select?.attributes).toMatchObject({ operations: ["select"], host: "proc", occurrences: 1, first_line: 4 });
    expect(link(UPDATE, "table:BRANCH")?.attributes).toMatchObject({ operations: ["update"], first_line: 9 });
    // A multi-line statement: the column is named on line 10, still inside PCUpdate.
    expect(link(UPDATE, "column:BRANCH.BRANCH_IDEN")?.attributes).toMatchObject({ first_line: 10, occurrences: 2 });
    expect(link(SELECT, "column:BRANCH.BRANCH_IDEN")).toBeUndefined();
  });

  it("cites code on that function, at the line of the statement, and does not repeat the function names", () => {
    expect(link(UPDATE, "table:BRANCH")?.evidence).toEqual([
      { family: "code", target: { element: { key: UPDATE, graph: "technical/pilot" } }, citation: `${A}:9` },
    ]);
    expect(link(UPDATE, "table:BRANCH")?.attributes?.functions).toBeUndefined();
  });

  it("falls back to the file node for a statement outside every function", () => {
    const l = link(`file:${A}`, "table:PAYT");
    expect(l?.source).toEqual({ key: `file:${A}`, graph: "technical/pilot" });
    expect(l?.evidence).toEqual([
      { family: "code", target: { element: { key: `file:${A}`, graph: "technical/pilot" } }, citation: `${A}:1` },
    ]);
  });

  it("emits no unindexed_file node for it", () => {
    expect(nodes().some((n) => n.key === `file:${A}`)).toBe(false);
    expect(links().some((l) => (l.target as { key: string }).key === `file:${A}`)).toBe(false);
  });
});

describe("a Pro*C file with a file node and no function node", () => {
  it("holds every statement on the file node, without an unindexed_file", () => {
    const l = link(`file:${B}`, "table:BRANCH");
    expect(l?.source).toEqual({ key: `file:${B}`, graph: "technical/pilot" });
    expect(l?.attributes).toMatchObject({ operations: ["select", "update"], occurrences: 2 });
    expect(l?.evidence[0]).toMatchObject({ family: "code", citation: `${B}:4` });
    expect(nodes().some((n) => n.key === `file:${B}`)).toBe(false);
  });
});

describe("a Pro*C file the technical graph does not hold", () => {
  it("keeps its unindexed_file gap, the tool evidence and the function names", () => {
    expect(nodes().find((n) => n.key === `file:${C}`)).toMatchObject({
      type: "unindexed_file",
      attributes: { language: "pro*c", functions: ["PCSelect", "PCUpdate"], statements: 3 },
      gap: { reason: "unsupported_format" },
    });
    const l = link(`file:${C}`, "table:BRANCH");
    expect(l?.source).toEqual({ key: `file:${C}` });
    expect(l?.evidence).toEqual([{ ref: "scan" }]);
    expect(l?.attributes).toMatchObject({ functions: ["PCSelect", "PCUpdate"] });
  });
});

describe("the delta as a whole", () => {
  it("counts the sources and the statements that stay unindexed", () => {
    expect(counts.bySourceType).toMatchObject({ "technical/function": 3, "technical/file": 6 });
    expect(counts.nodes.unindexed_file).toBe(1);
    expect(stats.files).toMatchObject({ proc: 3, proc_unindexed: 1 });
    expect(stats.exec_sql).toMatchObject({ statements: 9, in_unindexed_files: 3 });
    expect(header.evidence_catalog?.scan?.note).toContain("3 statements in 1 files");
  });

  it("passes the kernel's validation: functions and files are valid sources of embedded_sql", () => {
    const db = databaseIndex();
    const r = checkDelta(header, items, (ref) => {
      if (ref.graph === "database/pilot") {
        const node = db.get(ref.key ?? "");
        return node ? { graph: "database/pilot", ontology: "database", type: node.type } : null;
      }
      const key = ref.key ?? "";
      return { graph: "technical/pilot", ontology: "technical", type: key.slice(0, key.indexOf(":")) };
    });
    expect(r.errors).toEqual([]);
    expect(r.endpointErrors).toEqual([]);
    expect(r.missing).toEqual([]);
  });

  it("keeps the link keys of a file whose source did not change, and changes only the source that moved", async () => {
    // Same codebase, the technical graph now holds nothing: every Pro*C link goes back to an unindexed_file.
    const file = join(root, "out", "unindexed.ndjson");
    await scan(new MemoryTechnicalIndex("technical/pilot", {}), file);
    const before = read(file).items.filter((i): i is UpsertLinkItem => i.op === "upsert_link");
    const keyOf = (l: UpsertLinkItem) => `${l.type}|${JSON.stringify(l.source)}|${JSON.stringify(l.target)}`;
    const unindexedC = new Set(before.filter((l) => (l.source as { key: string }).key === `file:${C}`).map(keyOf));
    const keysNow = new Set(links().map(keyOf));
    // C is unindexed in both runs: its links are the same keys, byte for byte.
    for (const k of unindexedC) expect(keysNow.has(k)).toBe(true);
    // A and B moved to technical sources: their old links (no graph on the source) are gone.
    for (const l of before) {
      const s = l.source as { key: string; graph?: string };
      if (s.key === `file:${A}` || s.key === `file:${B}`) expect(keysNow.has(keyOf(l))).toBe(false);
    }
  });
});

describe("McpTechnicalIndex on a Pro*C file with more symbols than one traverse returns", () => {
  const D = `${DIR}/PCbig.pc`;
  const fn = (name: string, i: number) => ({
    natural_key: `function:${D}#${name}`,
    type: "function",
    attributes: { name, qualified_name: name, start_line: 10 * i + 1, end_line: 10 * i + 9 },
    retired: false,
  });

  function client(calls: { tool: string; args: Record<string, unknown> }[]): McpCallClient {
    const all = [fn("PCbigFetch", 0), fn("PCbigInsert", 1), fn("PCbigUpdate", 2)];
    return {
      async call(tool: string, args: Record<string, unknown>) {
        calls.push({ tool, args });
        if (tool === "traverse")
          return { start: { retired: false }, nodes: all.slice(0, 1), links: [], truncated: true };
        if (tool === "find_elements" && args.natural_key_prefix === `function:${D}#`)
          return { items: all, next_cursor: null };
        if (tool === "find_elements") return { items: [], next_cursor: null };
        throw new ToolCallError(tool, { code: "NOT_FOUND", message: "no", hint: "" });
      },
      async close() {},
    } as unknown as McpCallClient;
  }

  it("lists the functions of the file by key prefix once the traverse was truncated", async () => {
    const calls: { tool: string; args: Record<string, unknown> }[] = [];
    const stats: HubStats = { database_pages: 0, technical_calls: 0, technical_truncated: 0 };
    const index = new McpTechnicalIndex(client(calls), "technical/pilot", stats);
    const tree = await index.symbols(D);
    expect(tree?.truncated).toBe(true);
    expect(tree?.symbols.map((s) => [s.name, s.startLine, s.endLine])).toEqual([
      ["PCbigFetch", 1, 9],
      ["PCbigInsert", 11, 19],
      ["PCbigUpdate", 21, 29],
    ]);
    expect(stats.technical_truncated).toBe(1);
    expect(calls.some((c) => c.args.natural_key_prefix === `function:${D}#`)).toBe(true);
  });
});
