// APPLICATION_PATHS in the code reader: the part of each file on its nodes, links between parts that do not depend on
// each other submitted as unresolved references, and nothing changed without a map.
import type { DeltaItem, Ref, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterEach, describe, expect, it } from "vitest";
import { ConfigError, configFromEnv } from "../src/config.ts";
import { type OpenIndex, openIndex } from "../src/index-db.ts";
import { buildHeader, items } from "../src/mapping.ts";
import { SyntheticIndex } from "./synthetic.ts";
import { checkItems, loadTechnical } from "./technical-ontology.ts";

const MAP = JSON.stringify({
  applications: { "ts-user": ["ts-user-service/"], "ts-admin": ["ts-admin-service"], nested: ["ts-user-service/job/"] },
  libraries: { common: { paths: ["ts-common/"], used_by: ["ts-user"] } },
});

const open: SyntheticIndex[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.remove();
});

/** Two services, a nested job, a library used by one service only (in used_by), and a folder of no part. */
function repository(): SyntheticIndex {
  const s = new SyntheticIndex({ discovered: 5, accounted: 5 });
  open.push(s);
  for (const p of ["ts-user-service/U.java", "ts-user-service/job/J.java", "ts-admin-service/A.java"]) {
    s.file(p, { language: "java" });
  }
  s.file("ts-common/C.java", { language: "java" });
  s.file("old-docs/D.java", { language: "java" });
  return s;
}

function read(s: SyntheticIndex, env: Record<string, string> = {}) {
  const path = s.done();
  const c = configFromEnv({ WORKDIR: s.dir, APP: "tt", ...env });
  const idx = openIndex(path, s.scratch(), c.submitExcludeDirs, c.applicationPaths);
  try {
    return { all: [...items(idx, c)], header: buildHeader(idx, c), counts: (idx as OpenIndex).partCounts };
  } finally {
    idx.close();
  }
}

const nodes = (all: DeltaItem[]) => all.filter((i): i is UpsertNodeItem => i.op === "upsert_node");
const links = (all: DeltaItem[]) => all.filter((i): i is UpsertLinkItem => i.op === "upsert_link");
const key = (r: Ref) => ("key" in r ? r.key : JSON.stringify(r));

function withSymbols(s: SyntheticIndex) {
  const fn = (name: string, file: string) =>
    s.node({ kind: "method", name, qualified_name: `X.${name}`, file_path: file, language: "java" });
  const user = fn("user", "ts-user-service/U.java");
  const job = fn("job", "ts-user-service/job/J.java");
  const admin = fn("admin", "ts-admin-service/A.java");
  const dto = fn("dto", "ts-admin-service/A.java");
  const common = fn("common", "ts-common/C.java");
  const doc = fn("doc", "old-docs/D.java");
  s.edge(user, dto, "calls", { line: 4, col: 2 });
  s.edge(user, dto, "calls", { line: 9, col: 2 });
  s.edge(admin, user, "references", { line: 3, col: null });
  s.edge(user, common, "calls");
  s.edge(admin, common, "calls");
  s.edge(common, user, "calls");
  s.edge(job, user, "calls");
  s.edge(user, job, "calls");
  s.edge(doc, user, "calls");
  s.edge(admin, dto, "calls");
  s.unresolved(user, "dto", "calls", { line: 20, col: 1, tail: "dto" });
  return s;
}

describe("APPLICATION_PATHS in the code reader", () => {
  it("writes the application or the library of each file on the file and its symbols", () => {
    const { all, counts } = read(withSymbols(repository()), { APPLICATION_PATHS: MAP });
    const part = (key: string) => {
      const a = nodes(all).find((n) => n.key === key)?.attributes ?? {};
      return { application: a.application, library: a.library };
    };
    expect(part("file:ts-user-service/U.java")).toEqual({ application: "ts-user", library: undefined });
    expect(part("method:ts-user-service/U.java#X.user")).toEqual({ application: "ts-user", library: undefined });
    expect(part("method:ts-user-service/job/J.java#X.job")).toEqual({ application: "nested", library: undefined });
    expect(part("file:ts-admin-service/A.java")).toEqual({ application: "ts-admin", library: undefined });
    expect(part("method:ts-common/C.java#X.common")).toEqual({ application: undefined, library: "common" });
    expect(part("file:old-docs/D.java")).toEqual({ application: undefined, library: undefined });
    expect(counts).toEqual({ parts: 4, files_in_parts: 4, cut_edges: 4 });
  });

  it("turns a link between two parts that do not depend on each other into an unresolved reference", () => {
    const { all, header } = read(withSymbols(repository()), { APPLICATION_PATHS: MAP });
    const pairs = links(all).map((l) => `${l.type} ${key(l.source)} -> ${key(l.target)}`);
    // Kept: inside a part, nested parts both ways, into a library (listed in used_by or not), from a file of no part.
    expect(pairs).toEqual(
      expect.arrayContaining([
        "calls method:ts-admin-service/A.java#X.admin -> method:ts-admin-service/A.java#X.dto",
        "calls method:ts-user-service/job/J.java#X.job -> method:ts-user-service/U.java#X.user",
        "calls method:ts-user-service/U.java#X.user -> method:ts-user-service/job/J.java#X.job",
        "calls method:ts-user-service/U.java#X.user -> method:ts-common/C.java#X.common",
        "calls method:ts-admin-service/A.java#X.admin -> method:ts-common/C.java#X.common",
        "calls method:old-docs/D.java#X.doc -> method:ts-user-service/U.java#X.user",
      ]),
    );
    expect(pairs.filter((p) => !p.startsWith("contains") && !p.startsWith("unresolved"))).toHaveLength(6);
    // Cut: service to service (both ways) and library to service; merged with what CodeGraph itself left unresolved.
    const cut = links(all).filter((l) => l.type.startsWith("unresolved_"));
    expect(cut.map((l) => [l.type, key(l.source), key(l.target), l.attributes])).toEqual([
      [
        "unresolved_references",
        "method:ts-admin-service/A.java#X.admin",
        "unresolved:user",
        {
          reference_kind: "references",
          occurrences: 1,
          first_line: 3,
          sites: ["3"],
          resolved_elsewhere: ["method:ts-user-service/U.java#X.user"],
        },
      ],
      [
        "unresolved_calls",
        "method:ts-common/C.java#X.common",
        "unresolved:user",
        {
          reference_kind: "calls",
          occurrences: 1,
          first_line: 1,
          sites: ["1:0"],
          resolved_elsewhere: ["method:ts-user-service/U.java#X.user"],
        },
      ],
      [
        "unresolved_calls",
        "method:ts-user-service/U.java#X.user",
        "unresolved:dto",
        {
          reference_kind: "calls",
          occurrences: 3,
          first_line: 4,
          sites: ["4:2", "9:2", "20:1"],
          resolved_elsewhere: ["method:ts-admin-service/A.java#X.dto"],
        },
      ],
    ]);
    const gap = nodes(all).find((n) => n.key === "unresolved:dto");
    expect(gap?.attributes).toMatchObject({ reference_name: "dto", occurrences: 3, declared_in_repository: true });
    expect(nodes(all).find((n) => n.key === "unresolved:user")?.attributes).toMatchObject({
      reference_kinds: ["calls", "references"],
      occurrences: 2,
    });
    expect(header.evidence_catalog?.run?.note).toContain("APPLICATION_PATHS declared 4 parts holding 4 files; 4 edges");
  });

  it("produces items technical@1.2.0 accepts", async () => {
    const { all } = read(withSymbols(repository()), { APPLICATION_PATHS: MAP });
    expect(checkItems(await loadTechnical(), all)).toEqual([]);
  });

  it("without a map, gives exactly the items and header of before", () => {
    const without = read(withSymbols(repository()));
    const empty = read(withSymbols(repository()), { APPLICATION_PATHS: "{}" });
    expect(JSON.stringify(empty.all)).toBe(JSON.stringify(without.all));
    expect(without.counts).toEqual({ parts: 0, files_in_parts: 0, cut_edges: 0 });
    expect(without.header.evidence_catalog?.run?.note).not.toContain("APPLICATION_PATHS");
    expect(nodes(without.all).some((n) => "application" in (n.attributes ?? {}))).toBe(false);
    expect(links(without.all).filter((l) => l.type === "calls")).toHaveLength(8);
    expect(links(without.all).find((l) => l.type === "unresolved_calls")?.attributes).toEqual({
      reference_kind: "calls",
      occurrences: 1,
      first_line: 20,
      sites: ["20:1"],
    });
  });

  it("refuses a map it cannot read", () => {
    expect(() => configFromEnv({ APPLICATION_PATHS: "{oops" })).toThrow(ConfigError);
  });
});
