import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { UpsertNodeItem } from "@kanopai/server/contract";
import { afterEach, describe, expect, it } from "vitest";
import { configFromEnv, paths } from "../src/config.ts";
import { symbolFingerprint } from "../src/fingerprint.ts";
import { openIndex } from "../src/index-db.ts";
import { type FingerprintStats, items } from "../src/mapping.ts";
import { utf8Hash } from "../src/proc-bridge.ts";
import { SyntheticIndex } from "./synthetic.ts";

const SOURCE = ["class A {", "  int f(int x) {", "    return x + 1;", "  }", "", "  int g() { return 2; }", "}"].join(
  "\n",
);

describe("symbolFingerprint", () => {
  it("is 24 hex characters", () => {
    expect(symbolFingerprint(SOURCE, 2, 4)).toMatch(/^[0-9a-f]{24}$/);
  });

  it("ignores indentation, carriage returns and blank lines", () => {
    const h = symbolFingerprint(SOURCE, 2, 4);
    const reformatted = ["class A {", "int f(int x) {", "", "\t\treturn x + 1;   ", "", "}", "}"].join("\r\n");
    expect(symbolFingerprint(reformatted, 2, 6)).toBe(h);
  });

  it("changes on one changed character", () => {
    expect(symbolFingerprint(SOURCE.replace("x + 1", "x - 1"), 2, 4)).not.toBe(symbolFingerprint(SOURCE, 2, 4));
  });

  it("is stable under a line shift", () => {
    expect(symbolFingerprint(`\n\n${SOURCE}`, 4, 6)).toBe(symbolFingerprint(SOURCE, 2, 4));
  });

  it("reads only the lines of the symbol", () => {
    expect(symbolFingerprint(SOURCE, 6, 6)).toBe(symbolFingerprint("int g() { return 2; }", 1, 1));
    expect(symbolFingerprint(SOURCE.replace("return 2", "return 3"), 2, 4)).toBe(symbolFingerprint(SOURCE, 2, 4));
  });
});

describe("body_hash in the producer", () => {
  const open: SyntheticIndex[] = [];
  afterEach(() => {
    for (const s of open.splice(0)) s.remove();
  });

  function produce(write: (dir: string) => void): { nodes: UpsertNodeItem[]; stats: FingerprintStats } {
    const s = new SyntheticIndex();
    open.push(s);
    const c = configFromEnv({ WORKDIR: s.dir });
    for (const p of ["src/a.cpp", "src/b.cpp"]) {
      s.file(p);
      s.node({ kind: "method", name: "f", qualified_name: "A::f", file_path: p, start_line: 2, end_line: 4 });
    }
    s.node({ kind: "method", name: "g", qualified_name: "A::g", file_path: "src/a.cpp", start_line: 6, end_line: 6 });
    s.db.prepare("UPDATE files SET content_hash = ?").run(utf8Hash(Buffer.from(SOURCE)));
    write(paths(c).dir);
    const idx = openIndex(s.done(), s.scratch());
    try {
      const stats: FingerprintStats = { symbols: 0, fingerprinted: 0 };
      const all = [...items(idx, c, stats)];
      return { nodes: all.filter((i): i is UpsertNodeItem => i.op === "upsert_node"), stats };
    } finally {
      idx.close();
    }
  }

  const put = (dir: string, p: string, text: string) => {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    writeFileSync(join(dir, p), text);
  };
  const hashOf = (nodes: UpsertNodeItem[], key: string) => nodes.find((n) => n.key === key)?.attributes?.body_hash;

  it("fingerprints the symbols of a file that is what CodeGraph read", () => {
    const { nodes, stats } = produce((dir) => {
      put(dir, "src/a.cpp", SOURCE);
      put(dir, "src/b.cpp", SOURCE);
    });
    expect(hashOf(nodes, "method:src/a.cpp#A::f")).toBe(symbolFingerprint(SOURCE, 2, 4));
    expect(hashOf(nodes, "method:src/a.cpp#A::g")).toBe(symbolFingerprint(SOURCE, 6, 6));
    expect(hashOf(nodes, "method:src/b.cpp#A::f")).toBe(symbolFingerprint(SOURCE, 2, 4));
    expect(hashOf(nodes, "file:src/a.cpp")).toBeUndefined();
    expect(stats).toEqual({ symbols: 3, fingerprinted: 3 });
  });

  it("omits body_hash when the file's hash differs from the index, or the file is missing", () => {
    const { nodes, stats } = produce((dir) => put(dir, "src/a.cpp", `${SOURCE}\n// edited after indexing`));
    expect(hashOf(nodes, "method:src/a.cpp#A::f")).toBeUndefined();
    expect(hashOf(nodes, "method:src/a.cpp#A::g")).toBeUndefined();
    expect(hashOf(nodes, "method:src/b.cpp#A::f")).toBeUndefined();
    expect(stats).toEqual({ symbols: 3, fingerprinted: 0 });
  });
});
