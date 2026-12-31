// The Pro*C bridge: shadow text (line fidelity), shadow files of a copy, and the reading of shadow rows as .pc rows.
// Six synthetic .pc files of Libraries/LibCatDll/Catdll in fixtures/proc (92 KB), written in the shape of the Pro*C of the pilot.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterEach, describe, expect, it, vi } from "vitest";
import { execSqlStatements, readSource } from "../../data-access/src/source.ts";
import { configFromEnv, paths } from "../src/config.ts";
import { KeyCollisionError, openIndex } from "../src/index-db.ts";
import { buildHeader, items } from "../src/mapping.ts";
import {
  originalPathOf,
  PROC_BRIDGE_VERSION,
  type ProcBridgeManifest,
  readProcManifest,
  SHADOW_SUFFIX,
  shadowPathOf,
  shadowSource,
  writeShadows,
} from "../src/proc-bridge.ts";
import { prepareWorkdir, runCodegraph } from "../src/workdir.ts";
import { SyntheticIndex } from "./synthetic.ts";
import { checkItems, loadTechnical } from "./technical-ontology.ts";

const FIXTURES = fileURLToPath(new URL("fixtures/proc", import.meta.url));
const REL = "Libraries/LibCatDll/Catdll";

/** Per fixture: embedded statements blanked, and function definitions the reference regex counts. */
const EXCERPT: Record<string, { statements: number; functions: number }> = {
  "PCHolder2ChoiceTaxHolder.pc": { statements: 22, functions: 18 },
  "PCNatu.pc": { statements: 25, functions: 19 },
  "PCOrg.pc": { statements: 22, functions: 18 },
  "PCUsxRepo.pc": { statements: 22, functions: 18 },
  "PCVEligibilityControlMobility.pc": { statements: 11, functions: 9 },
  "PCbankleftbank2sec.pc": { statements: 10, functions: 5 },
};

/**
 * The reference count of function definitions, independent of CodeGraph: outside comments, a line starting at
 * column 0 with a return type and a name, a parameter list, then "{" (pilot's Pro*C functions are written so;
 * on the 357 .pc files of pilot it counts 6,439 definitions, all of which CodeGraph finds through the bridge).
 */
const FUNCTION_DEFINITION = /^[A-Za-z_][\w \t*&:<>,]*?[\s*&](\w+)\s*\([^;{}]*\)\s*(?:const\s*)?\{/gm;
const NOT_FUNCTIONS = new Set(["if", "for", "while", "switch"]);
const COMMENT = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;

function regexFunctions(source: string): { name: string; line: number }[] {
  const text = source.replace(COMMENT, (c) => c.replace(/[^\n]/g, " "));
  return [...text.matchAll(FUNCTION_DEFINITION)]
    .filter((m) => !NOT_FUNCTIONS.has(m[1] as string))
    .map((m) => ({ name: m[1] as string, line: text.slice(0, m.index).split("\n").length }));
}

const excerpt = (name: string) => readFileSync(join(FIXTURES, REL, name), "latin1");
const lines = (text: string) => text.split("\n");

const tmps: string[] = [];
const open: SyntheticIndex[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const d of tmps.splice(0)) rmSync(d, { recursive: true, force: true });
  for (const s of open.splice(0)) s.remove();
});
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), "kanopai-proc-"));
  tmps.push(d);
  return d;
}

describe("shadowSource", () => {
  it("blanks a statement inside a function into an empty statement, keeping the columns around it", () => {
    const src = "int f()\n{\n   EXEC SQL CLOSE CUR_X; // close\n   return 0;\n}\n";
    const r = shadowSource(src);
    expect(lines(r.text)[2]).toBe(`   ;${" ".repeat("EXEC SQL CLOSE CUR_X;".length - 1)} // close`);
    expect(lines(r.text)[2]?.length).toBe(lines(src)[2]?.length);
    expect(r.text.replace(lines(r.text)[2] as string, "")).toBe(src.replace(lines(src)[2] as string, ""));
    expect(r.statements).toEqual([{ start_line: 3, end_line: 3, head: "EXEC SQL CLOSE", terminated: true }]);
  });

  it("blanks a multi-line statement line by line, with the empty statement on its first line", () => {
    const src = "int f()\n{\n  EXEC SQL SELECT a\n    INTO :x:i_x\n    FROM T;\n  n = 1;\n}\n";
    const r = shadowSource(src);
    expect(lines(r.text).slice(2, 6)).toEqual([`  ;${" ".repeat(16)}`, " ".repeat(15), " ".repeat(11), "  n = 1;"]);
    expect(r.statements).toEqual([{ start_line: 3, end_line: 5, head: "EXEC SQL SELECT", terminated: true }]);
  });

  it("leaves file-scope statements blank and keeps the host variables of a declare section", () => {
    const src = [
      "EXEC SQL BEGIN DECLARE SECTION;",
      "   static int nHostCount;",
      "EXEC SQL END DECLARE SECTION;",
      "EXEC SQL DECLARE CUR_X CURSOR FOR STA_X; // cursor",
      "EXEC SQL WHENEVER SQLERROR DO sqlerror((int)sqlca.sqlcode, sqlstm.stmt);",
      "",
    ].join("\n");
    const r = shadowSource(src);
    const out = lines(r.text);
    expect(out[0]?.trim()).toBe("");
    expect(out[1]).toBe("   static int nHostCount;");
    expect(out[2]?.trim()).toBe("");
    expect(out[3]?.trim()).toBe("// cursor");
    expect(out[4]?.trim()).toBe("");
    expect(r.statements.map((s) => s.head)).toEqual([
      "EXEC SQL BEGIN",
      "EXEC SQL END",
      "EXEC SQL DECLARE",
      "EXEC SQL WHENEVER",
    ]);
  });

  it("ends a PL/SQL block at the ';' after END-EXEC, and EXECUTE IMMEDIATE at its own ';'", () => {
    const src = [
      "int f()",
      "{",
      "  EXEC SQL EXECUTE",
      "  BEGIN",
      "    NextSequence(:cNom, :nSeq);",
      "  END;",
      "  END-EXEC;",
      "  EXEC SQL EXECUTE IMMEDIATE :cHostQuery;",
      "  return nSeq;",
      "}",
    ].join("\n");
    const r = shadowSource(src);
    expect(r.statements).toEqual([
      { start_line: 3, end_line: 7, head: "EXEC SQL EXECUTE BEGIN", terminated: true },
      { start_line: 8, end_line: 8, head: "EXEC SQL EXECUTE", terminated: true },
    ]);
    expect(
      lines(r.text)
        .slice(2, 9)
        .map((l) => l.trim()),
    ).toEqual([";", "", "", "", "", ";", "return nSeq;"]);
  });

  it("does not end a statement at a ';' in a SQL string, a quoted identifier or a comment", () => {
    const src = [
      "int f()",
      "{",
      "  EXEC SQL SELECT ';' INTO :x FROM \"T;\" -- l'index; done",
      "    WHERE a = 1 /* ; */ // c'est;",
      "    AND b = 'x';",
      "  return 0;",
      "}",
    ].join("\n");
    const r = shadowSource(src);
    expect(r.statements).toEqual([{ start_line: 3, end_line: 5, head: "EXEC SQL SELECT", terminated: true }]);
    expect(lines(r.text)[5]).toBe("  return 0;");
  });

  it("closes a stray quote at the end of its line instead of swallowing the file", () => {
    const src = "int f()\n{\n  EXEC SQL SELECT 'it\n    INTO :x FROM T;\n  return 0;\n}\n";
    expect(shadowSource(src).statements).toEqual([
      { start_line: 3, end_line: 4, head: "EXEC SQL SELECT", terminated: true },
    ]);
  });

  it("neutralises EXEC ORACLE and lower-case exec sql, and keeps EXEC SQL in comments, strings and directives", () => {
    const src = [
      "/* EXEC SQL COMMIT; */",
      "// EXEC SQL ROLLBACK;",
      '#define TRACE "EXEC SQL X;"',
      "#define MULTI \\",
      "  EXEC SQL COMMIT;",
      "int f()",
      "{",
      '  const char *s = "EXEC SQL COMMIT;";',
      "  EXEC ORACLE OPTION (SQLCHECK=SEMANTICS);",
      "  exec sql commit work;",
      "  return EXEC_SQL_DONE;",
      "}",
    ].join("\n");
    const r = shadowSource(src);
    expect(r.statements.map((s) => [s.start_line, s.head])).toEqual([
      [9, "EXEC ORACLE OPTION"],
      [10, "EXEC SQL COMMIT"],
    ]);
    const out = lines(r.text);
    expect(out.slice(0, 8)).toEqual(lines(src).slice(0, 8));
    expect(out[10]).toBe("  return EXEC_SQL_DONE;");
  });

  it("still sees a directive after a C literal left open at the end of its line", () => {
    const src = 'char *s = "open\n#define CLOSE EXEC SQL CLOSE C1;\n';
    expect(shadowSource(src)).toMatchObject({ text: src, statements: [] });
  });

  it("runs an unterminated statement to the end of the file and reports it", () => {
    const r = shadowSource("int f()\n{\n  EXEC SQL COMMIT\n}\n");
    expect(r.statements).toEqual([{ start_line: 3, end_line: 4, head: "EXEC SQL COMMIT", terminated: false }]);
    expect(lines(r.text)).toHaveLength(5);
  });

  it("types VARCHAR with a prelude on the first file-scope line that is not a directive, adding no line", () => {
    const src = "#include <sqlca.h>\n// host variables\nVARCHAR v[10];\nint f() { varchar w[3]; return 0; }\n";
    const r = shadowSource(src);
    expect(r.varchar).toBe(2);
    expect(r.prelude_line).toBe(2);
    expect(lines(r.text)).toHaveLength(lines(src).length);
    expect(lines(r.text)[0]).toBe("#include <sqlca.h>");
    expect(lines(r.text)[1]).toBe(
      "typedef struct { unsigned short len; unsigned char arr[1]; } VARCHAR; typedef VARCHAR varchar; // host variables",
    );
    expect(lines(r.text).slice(2)).toEqual(lines(src).slice(2));
    expect(shadowSource("int x;\n").prelude_line).toBeNull();
    expect(shadowSource("int x;\n").text).toBe("int x;\n");
  });

  it("keeps CRLF line ends and latin1 characters", () => {
    const src = "// données\r\nint f()\r\n{\r\n  EXEC SQL SELECT 1\r\n    INTO :x FROM DUAL;\r\n}\r\n";
    const r = shadowSource(src);
    expect(r.text.length).toBe(src.length);
    expect([...r.text].flatMap((c, i) => (c === "\r" ? [i] : []))).toEqual(
      [...src].flatMap((c, i) => (c === "\r" ? [i] : [])),
    );
    expect(lines(r.text)[0]).toBe("// données\r");
  });
});

describe("shadows of the synthetic .pc excerpts (line fidelity)", () => {
  for (const [name, expected] of Object.entries(EXCERPT)) {
    it(`${name}: same lines, only statements blanked, every citation unchanged`, () => {
      const src = excerpt(name);
      const r = shadowSource(src);
      const before = lines(src);
      const after = lines(r.text);
      expect(r.statements).toHaveLength(expected.statements);
      expect(r.statements.every((s) => s.terminated)).toBe(true);
      expect(r.varchar).toBe(0);
      expect(after).toHaveLength(before.length);
      const inStatement = new Set(
        r.statements.flatMap((s) => Array.from({ length: s.end_line - s.start_line + 1 }, (_, k) => s.start_line + k)),
      );
      for (let n = 1; n <= before.length; n++) {
        const a = before[n - 1] as string;
        const b = after[n - 1] as string;
        if (!inStatement.has(n)) {
          expect(b, `line ${n}`).toBe(a);
          continue;
        }
        // A blanked line keeps its length; each changed character became a space or the empty statement.
        expect(b.length, `line ${n}`).toBe(a.length);
        for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) expect(" ;", `line ${n}:${k}`).toContain(b[k]);
      }
      for (const s of r.statements) {
        expect(before[s.start_line - 1], `statement at ${s.start_line}`).toMatch(/\bEXEC\s+(SQL|ORACLE)\b/i);
        expect(after[s.start_line - 1]).not.toMatch(/\bEXEC\b/);
      }
      // The shadow holds no embedded statement any more, and every function keeps its name and line.
      expect(shadowSource(r.text).statements).toEqual([]);
      expect(regexFunctions(src)).toHaveLength(expected.functions);
      expect(regexFunctions(r.text)).toEqual(regexFunctions(src));
    });
  }

  it("starts every EXEC SQL statement on the line where producers/data-access starts it", () => {
    for (const name of Object.keys(EXCERPT)) {
      const src = excerpt(name);
      const bridge = shadowSource(src)
        .statements.filter((s) => s.head.startsWith("EXEC SQL"))
        .map((s) => s.start_line);
      const scanner = execSqlStatements(readSource(src, "proc")).map((s) => s.line);
      expect(bridge, name).toEqual(scanner);
    }
  });
});

describe("shadow paths", () => {
  it("maps X.pc to X.pc.kanopai.cxx and back, and nothing else", () => {
    expect(SHADOW_SUFFIX).toBe(".kanopai.cxx");
    expect(shadowPathOf("Lib/PCA.pc")).toBe("Lib/PCA.pc.kanopai.cxx");
    expect(originalPathOf("Lib/PCA.pc.kanopai.cxx")).toBe("Lib/PCA.pc");
    expect(originalPathOf("Lib/PCA.pc")).toBeNull();
    expect(originalPathOf("Lib/a.kanopai.cxx")).toBeNull();
    // pilot's .gitignore ignores "*PC[a-zA-Z0-9]*.cpp", the files proc generates: a shadow must not match it.
    expect(shadowPathOf("Lib/PCA.pc").endsWith(".cpp")).toBe(false);
  });
});

const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

function copyExcerpt(): { dir: string; manifest: string } {
  const root = tmp();
  const dir = join(root, "pilot");
  cpSync(FIXTURES, dir, { recursive: true });
  return { dir, manifest: join(root, "pilot.proc-bridge.json") };
}

describe("writeShadows", () => {
  it("writes the shadow next to each .pc, never touches a .pc, and records the facts in the manifest", () => {
    const { dir, manifest } = copyExcerpt();
    const pcHashes = Object.keys(EXCERPT).map((n) => sha(readFileSync(join(dir, REL, n))));
    const r = writeShadows(dir, manifest, true);
    expect(r).toMatchObject({ files: 6, statements: 112, changes: 6 });
    expect(Object.keys(EXCERPT).map((n) => sha(readFileSync(join(dir, REL, n))))).toEqual(pcHashes);
    const m = readProcManifest(manifest) as ProcBridgeManifest;
    expect(m.version).toBe(PROC_BRIDGE_VERSION);
    expect(Object.keys(m.files)).toEqual(Object.keys(EXCERPT).map((n) => `${REL}/${n}`));
    const natu = m.files[`${REL}/PCNatu.pc`];
    const shadow = readFileSync(join(dir, REL, "PCNatu.pc.kanopai.cxx"));
    // CodeGraph's files.content_hash: sha256 of the file decoded as UTF-8.
    expect(natu).toEqual({
      content_hash: createHash("sha256").update(shadow.toString("utf8")).digest("hex"),
      statements: 25,
      plsql_blocks: 1,
      unterminated: 0,
      varchar: 0,
    });
    expect(shadow.length).toBe(readFileSync(join(dir, REL, "PCNatu.pc")).length);
  });

  it("changes nothing on a second run, follows edits and deletions, and removes everything when disabled", () => {
    const { dir, manifest } = copyExcerpt();
    writeShadows(dir, manifest, true);
    expect(writeShadows(dir, manifest, true).changes).toBe(0);
    writeFileSync(join(dir, REL, "PCNatu.pc"), `${excerpt("PCNatu.pc")}\nEXEC SQL COMMIT;\n`, "latin1");
    expect(writeShadows(dir, manifest, true)).toMatchObject({ statements: 113, changes: 1 });
    rmSync(join(dir, REL, "PCOrg.pc"));
    expect(writeShadows(dir, manifest, true)).toMatchObject({ files: 5, changes: 1 });
    expect(existsSync(join(dir, REL, "PCOrg.pc.kanopai.cxx"))).toBe(false);
    expect(writeShadows(dir, manifest, false)).toMatchObject({ files: 0, changes: 5, manifest: null });
    expect(readdirSync(join(dir, REL)).filter((f) => f.endsWith(SHADOW_SUFFIX))).toEqual([]);
    expect(existsSync(manifest)).toBe(false);
    expect(readProcManifest(manifest)).toBeNull();
  });
});

function synthetic(): SyntheticIndex {
  const s = new SyntheticIndex({ discovered: 2, accounted: 2 });
  open.push(s);
  return s;
}

function read(s: SyntheticIndex): { all: DeltaItem[]; note: string; procFiles: number } {
  const idx = openIndex(s.done(), s.scratch());
  try {
    const c = configFromEnv({ WORKDIR: s.dir });
    return {
      all: [...items(idx, c)],
      note: buildHeader(idx, c).evidence_catalog?.run?.note ?? "",
      procFiles: idx.meta.proc_files,
    };
  } finally {
    idx.close();
  }
}

const node = (all: DeltaItem[], key: string) =>
  all.find((i): i is UpsertNodeItem => i.op === "upsert_node" && i.key === key);

/** A caller in a.cpp calls PCAFetch, defined in the shadow of PCA.pc, which calls an unresolved helper. */
function shadowIndex(s: SyntheticIndex): void {
  const shadow = "Lib/PCA.pc.kanopai.cxx";
  s.file("Lib/a.cpp");
  s.file(shadow);
  const caller = s.node({ kind: "function", name: "Lire", file_path: "Lib/a.cpp", start_line: 3 });
  const fetch = s.node({ kind: "function", name: "PCAFetch", file_path: shadow, start_line: 40, end_line: 60 });
  s.edge(`file:${shadow}`, fetch, "contains", { metadata: null, line: null, col: null });
  s.edge(caller, fetch, "calls", { line: 5, col: 4 });
  s.unresolved(fetch, "CText::Unpad", "calls", { line: 52 });
}

function writeManifest(s: SyntheticIndex, contentHash: string): void {
  const m: ProcBridgeManifest = {
    version: PROC_BRIDGE_VERSION,
    files: { "Lib/PCA.pc": { content_hash: contentHash, statements: 3, plsql_blocks: 0, unterminated: 0, varchar: 0 } },
  };
  writeFileSync(paths({ app: "pilot", workdir: s.dir }).procManifest, JSON.stringify(m));
}

describe("reading a shadow file of the index", () => {
  it("keys the shadow's file and symbols under the .pc path and marks the file node", async () => {
    const s = synthetic();
    shadowIndex(s);
    writeManifest(s, "hash-of-Lib/PCA.pc.kanopai.cxx");
    const { all, note, procFiles } = read(s);
    expect(procFiles).toBe(1);
    const file = node(all, "file:Lib/PCA.pc");
    expect(file?.attributes).toMatchObject({
      path: "Lib/PCA.pc",
      language: "cpp",
      proc_bridge: true,
      proc_sql_statements: 3,
      codegraph_id: "file:Lib/PCA.pc.kanopai.cxx",
    });
    expect(node(all, "file:Lib/a.cpp")?.attributes).not.toHaveProperty("proc_bridge");
    expect(node(all, "function:Lib/PCA.pc#PCAFetch")?.attributes).toMatchObject({
      file_path: "Lib/PCA.pc",
      start_line: 40,
      end_line: 60,
    });
    const call = all.find((i): i is UpsertLinkItem => i.op === "upsert_link" && i.type === "calls");
    expect(call).toMatchObject({
      source: { key: "function:Lib/a.cpp#Lire" },
      target: { key: "function:Lib/PCA.pc#PCAFetch" },
    });
    const gap = all.find((i): i is UpsertLinkItem => i.op === "upsert_link" && i.type === "unresolved_calls");
    expect(gap?.source).toEqual({ key: "function:Lib/PCA.pc#PCAFetch" });
    // The shadow path survives only in CodeGraph's own id of the file node (and in the synthetic content hashes).
    const masked = all.map((i) =>
      i.op === "upsert_node" ? { ...i, attributes: { ...i.attributes, codegraph_id: null, content_hash: null } } : i,
    );
    expect(JSON.stringify(masked)).not.toContain(SHADOW_SUFFIX);
    expect(checkItems(await loadTechnical(), all)).toEqual([]);
    expect(note).toContain(
      `Pro*C bridge ${PROC_BRIDGE_VERSION} (producers/codegraph/src/proc-bridge.ts): 1 Pro*C files`,
    );
    expect(note).toContain("(3 statements blanked)");
  });

  it("gives no statement count when the manifest does not describe the indexed shadow", () => {
    const s = synthetic();
    shadowIndex(s);
    writeManifest(s, "hash-of-another-shadow");
    const { all, note } = read(s);
    expect(node(all, "file:Lib/PCA.pc")?.attributes).toMatchObject({ proc_bridge: true });
    expect(node(all, "file:Lib/PCA.pc")?.attributes).not.toHaveProperty("proc_sql_statements");
    expect(note).toContain("Pro*C bridge of an unrecorded version");
    expect(note).toContain("describes 0 of the 1 shadow files");
  });

  it("refuses an index that holds both a .pc and its shadow", () => {
    const s = synthetic();
    shadowIndex(s);
    s.file("Lib/PCA.pc");
    expect(() => openIndex(s.done(), s.scratch())).toThrow(KeyCollisionError);
  });

  it("reads an index without shadow files as before", () => {
    const s = synthetic();
    s.file("Lib/a.kanopai.cxx");
    const { all, note, procFiles } = read(s);
    expect(procFiles).toBe(0);
    expect(node(all, "file:Lib/a.kanopai.cxx")?.attributes).not.toHaveProperty("proc_bridge");
    expect(note).not.toContain("Pro*C");
  });
});

// Set PROC_BRIDGE_CODEGRAPH_BIN to a CodeGraph 1.6.2 binary (npm install @colbymchenry/codegraph@1.6.2 in a scratch
// directory): the excerpt is copied, bridged, indexed and read end to end, and the functions CodeGraph finds on each
// .pc are compared with the reference regex.
const REAL_BIN = process.env.PROC_BRIDGE_CODEGRAPH_BIN;
const hasRsync = spawnSync("rsync", ["--version"]).status === 0;
describe.skipIf(!REAL_BIN || !hasRsync)("the excerpt indexed by CodeGraph 1.6.2 through the bridge", () => {
  it("finds every function definition of every .pc, under the .pc path, with the statement counts", async () => {
    const root = tmp();
    const codebase = join(root, "codebase");
    cpSync(FIXTURES, codebase, { recursive: true });
    // pilot's own rule for the files proc generates, which the shadow suffix must escape.
    writeFileSync(join(codebase, ".gitignore"), "*PC[a-zA-Z0-9]*.cpp\n");
    vi.stubEnv("CODEGRAPH_BIN", REAL_BIN as string);
    const c = configFromEnv({ CODEBASE: codebase, WORKDIR: join(root, "work") });
    // .gitignore, three directories and six .pc copied, six shadows written.
    expect(await prepareWorkdir(c)).toBe(10 + 6);
    expect(await runCodegraph(c)).toBe("indexed");
    const idx = openIndex(paths(c).db, join(root, "scratch.db"));
    let all: DeltaItem[];
    try {
      expect(idx.meta.proc_files).toBe(6);
      all = [...items(idx, c)];
    } finally {
      idx.close();
    }
    expect(checkItems(await loadTechnical(), all)).toEqual([]);
    let expected = 0;
    let found = 0;
    for (const [name, facts] of Object.entries(EXCERPT)) {
      const path = `${REL}/${name}`;
      const file = node(all, `file:${path}`);
      expect(file?.attributes).toMatchObject({ proc_bridge: true, proc_sql_statements: facts.statements });
      expect(file?.attributes).not.toHaveProperty("index_errors");
      const functions = all
        .filter((i): i is UpsertNodeItem => i.op === "upsert_node" && i.type === "function")
        .filter((i) => i.attributes?.file_path === path)
        .map((i) => ({ name: i.attributes?.name, line: i.attributes?.start_line }));
      const reference = regexFunctions(excerpt(name));
      expected += reference.length;
      found += functions.filter((f) => reference.some((r) => r.name === f.name && r.line === f.line)).length;
      expect(functions.map((f) => f.name).sort(), name).toEqual(reference.map((r) => r.name).sort());
    }
    console.log(`Pro*C bridge on the excerpt: CodeGraph found ${found} of ${expected} function definitions`);
    expect(found).toBe(expected);
  }, 300_000);
});
