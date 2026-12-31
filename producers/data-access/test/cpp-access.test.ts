// C++ access classes: the method that makes an access, to the table its access class names. Synthetic code only.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem } from "@kanopai/server/contract";
import { afterEach, describe, expect, it } from "vitest";
import { ConfigError, configFromEnv } from "../src/config.ts";
import { type CppAccessSettings, DEFAULT_CPP_ACCESS, readCppAccess } from "../src/cpp-access.ts";
import { readCpp } from "../src/cpp-model.ts";
import { MemoryTechnicalIndex, type TechSymbol } from "../src/hub.ts";
import { scanToDelta } from "../src/pipeline.ts";
import { checkDelta, databaseIndex, FILES } from "./fixture.ts";

const LIB = "Libraries/LibMstDll/Mstdll";
const BASE = `
template<class SC, class SI, class CLASS>
class PlDBClass {
public:
  virtual std::string GetTable() = 0;
  virtual void SelectKey(SC& sc);
  virtual void Insert();
  virtual void Update();
  virtual void DeleteKey(SC& sc);
  virtual void LockKey(SC& sc);
  virtual bool ExistSequence(std::string s);
  int Rechercher(SI*& p, int n, const char* szFrom, const char* cWhere);
};
template<class SC, class SI, class CLASS>
inline bool PlDBClass<SC, SI, CLASS>::ExistSequence(std::string s)
{
  Statement st("all_objects", s);
  return st.Run();
}
`;
const access = (cls: string, table: string, more = "") => `
#include "PlDBClass.h"
class ${cls} : public PlDBClass<SC_x, SI_x, C${cls.slice(2)}> {
public:
  std::string GetTable() override { return "${table}"; }
${more}
};
#define ${cls}Here ${cls} oVar; oVar
`;
const HEADERS: Record<string, string> = {
  [`${LIB}/PlDBClass.h`]: BASE,
  [`${LIB}/DBBranchX.h`]: access("DBBranch", "BRANCH", "  void Close(int n);\n"),
  [`${LIB}/DBPayt.h`]: access("DBPayt", "PAYT"),
  [`${LIB}/DBPaytVoucher.h`]: `
class DBPaytVoucher : public DBPayt {
public:
  std::string GetTable() override { return "VOUCHER"; }
};
`,
  [`${LIB}/CBranch.h`]: `
class MSTEXPORT CBranch {
public:
  void Save();
  int Rechercher(SI_x*& p, int n, const char* szFrom, const char* cWhere);
private:
  DBBranch m_oData;
  DBPayt* GetPayt();
};
`,
};

const isRelation = (n: string) => ["BRANCH", "PAYT", "CNTRY", "VOUCHER"].includes(n.toUpperCase());
const read = (body: string, settings: Partial<CppAccessSettings> = {}, more: Record<string, string> = {}) => {
  const files = { ...HEADERS, ...more, [`${LIB}/CBranch.cpp`]: body };
  const r = readCppAccess(
    Object.entries(files).map(([path, text]) => ({ path, text })),
    { ...DEFAULT_CPP_ACCESS, ...settings },
    isRelation,
  );
  const lines = r.accesses.map(
    (a) => `${a.fn.cls ? `${a.fn.cls}::` : ""}${a.fn.name} ${a.operation} ${a.table}${a.guess ? " ?" : ""}`,
  );
  return { ...r, lines: [...new Set(lines)].sort() };
};

describe("the light C++ reader", () => {
  it("reads classes behind an export macro, their bases and fields, and the functions of a file", () => {
    const m = readCpp(
      "a.cpp",
      `// class CNo { };
class MSTEXPORT CBranch : public CItem {
  DBBranch m_oData;
  int m_n;
};
#if 0
void CBranch::Dead() {}
#endif
void CBranch::Save(int nMode) { m_oData.Insert(); }
`,
    );
    expect(m.classes.map((c) => [c.name, c.bases])).toEqual([["CBranch", ["CItem"]]]);
    expect([...(m.classes[0]?.fields.keys() ?? [])]).toEqual(["m_oData", "m_n"]);
    expect(m.functions.map((f) => `${f.cls}::${f.name}`)).toEqual(["CBranch::Save"]);
  });
});

describe("the type of the receiver", () => {
  it("takes a field declared in another header, and the operation from the inherited method", () => {
    const r = read(`void CBranch::Save() {
  SC_x k;
  m_oData.SelectKey(k); m_oData.LockKey(k);
  if (m_old) m_oData.Update(); else m_oData.Insert();
  m_oData.DeleteKey(k);
}`);
    expect(r.lines).toEqual([
      "CBranch::Save delete BRANCH",
      "CBranch::Save insert BRANCH",
      "CBranch::Save lock BRANCH",
      "CBranch::Save select BRANCH",
      "CBranch::Save update BRANCH",
    ]);
  });

  it("takes a local, a parameter and a returned object, after a label too", () => {
    const r = read(`
void a() { DBPayt oPayt; oPayt.Insert(); }
void b(DBPayt& oPayt) { switch (n) { case 1: oPayt.Update(); } }
DBBranch* CBranch::GetOwn() { return new DBBranch(); }
void CBranch::Save() { GetOwn()->Insert(); }
`);
    expect(r.lines).toContain("a insert PAYT");
    expect(r.lines.some((l) => l.startsWith("b update PAYT"))).toBe(true);
    expect(r.lines).toContain("CBranch::Save insert BRANCH");
  });

  it("makes a hypothesis of each table when the object is chosen at run time", () => {
    const r = read(`
DBPayt* CBranch::GetPayt() { if (m_bVoucher) return new DBPaytVoucher(); return new DBPayt(); }
void CBranch::Save() { GetPayt()->Insert(); }
`);
    expect(r.lines).toEqual(["CBranch::Save insert PAYT ?", "CBranch::Save insert VOUCHER ?"]);
  });

  it("follows the static-use macro from its #define, and from the setting when no #define is read", () => {
    expect(read("void f() { SC_x k; DBPaytHere.DeleteKey(k); }").lines).toEqual(["f delete PAYT"]);
    const body = "void f() { SC_x k; USE_DBPayt.DeleteKey(k); }";
    expect(read(body).lines).toEqual([]);
    expect(read(body, { staticUse: "USE_{class}" }).lines).toEqual(["f delete PAYT"]);
  });
});

describe("the operation", () => {
  it("reads the body of a method the access class writes itself", () => {
    const r = read(`void DBBranch::Close(int n) {
  std::string s = "UPDATE " + GetTable() + " SET a = 1";
}
void CBranch::Save() { m_oData.Close(1); }`);
    expect(r.lines).toEqual(["CBranch::Save update BRANCH", "DBBranch::Close update BRANCH"]);
  });

  it("does not take a template method that never comes near the table for an access", () => {
    const r = read("void CBranch::Save() { m_oData.ExistSequence(sName); }");
    expect(r.lines).toEqual([]);
    expect(r.stats.unread.method_without_access).toBe(1);
  });
});

describe("a method of an access class that hands its own table over", () => {
  const LATE = "  bool SelectLate(int n);\n  std::string GetTable() override";
  const library = (body: string, derived = "") => ({
    [`${LIB}/DBPayt.h`]: (HEADERS[`${LIB}/DBPayt.h`] as string).replace("  std::string GetTable() override", LATE),
    [`${LIB}/DBPaytVoucher.h`]: (HEADERS[`${LIB}/DBPaytVoucher.h`] as string).replace("public:", `public:\n${derived}`),
    [`${LIB}/DBPayt.cpp`]: `bool DBPayt::SelectLate(int n) {\n${body}\n}\n`,
  });
  const CALLS = "void a() { DBPayt o; o.SelectLate(1); }\nvoid b() { DBPaytVoucher o; o.SelectLate(1); }\n";
  const callers = (r: { lines: string[] }) => r.lines.filter((l) => !l.startsWith("DBPayt"));

  it("gives each caller the table of the object it calls, not the one of the class that wrote the method", () => {
    const r = read(CALLS, {}, library('  return Rechercher<SI_x>(p, 1, GetTable(), "n = 1") > 0;'));
    expect(callers(r)).toEqual(["a select PAYT", "b select VOUCHER"]);
    // the method alone does not say which of the two it touches
    expect(r.lines).toContain("DBPayt::SelectLate select PAYT ?");
  });

  it("asserts the method's own link when no class inherits it with another table", () => {
    const own = "  bool SelectLate(int n) { return false; }\n";
    const r = read(CALLS, {}, library("  return Count(GetTable()) > 0;", own));
    expect(r.lines).toEqual(["DBPayt::SelectLate select PAYT", "a select PAYT"]);
  });

  it("reads a query object built on the table when its class is among the search methods", () => {
    const more = library('  CQuery oQuery({ "a", "b" }, GetTable(), "n = 1");\n  return oQuery.Run();');
    expect(callers(read(CALLS, {}, more))).toEqual([]);
    const settings = { searchMethods: [...DEFAULT_CPP_ACCESS.searchMethods, "CQuery"] };
    expect(callers(read(CALLS, settings, more))).toEqual(["a select PAYT", "b select VOUCHER"]);
    expect(read('void c() { CQuery oQuery({ "a" }, "CNTRY", "n = 1"); }', settings).lines).toEqual(["c select CNTRY"]);
  });

  it("counts, and does not guess, a use of the table it does not know", () => {
    const r = read(CALLS, {}, library("  return Audit(GetTable());"));
    expect(r.lines).toEqual([]);
    expect(r.stats.unread.own_table_use_not_read).toBeGreaterThan(0);
  });

  it("makes a hypothesis when one of the possible objects has a version that leaves its table alone", () => {
    const r = read(
      `DBPayt* CBranch::GetPayt() { if (m_b) return new DBPaytVoucher(); return new DBPayt(); }
void CBranch::Save() { GetPayt()->SelectLate(1); }
`,
      {},
      library("  return Count(GetTable()) > 0;", "  bool SelectLate(int n) { return false; }\n"),
    );
    expect(callers(r)).toEqual(["CBranch::Save select PAYT ?"]);
  });
});

describe("the table of a search", () => {
  const search = (code: string) =>
    read(`void f() { SI_x* p; DBPayt oPayt; ${code} oPayt.Rechercher(p, 1, szFrom, cWhere); }`).lines;

  it("reads a literal, a buffer and a formatted value", () => {
    expect(read('void f() { SI_x* p; DBPayt o; o.Rechercher(p, 1, "PAYT, VOUCHER", ""); }').lines).toEqual([
      "f select PAYT",
      "f select VOUCHER",
    ]);
    expect(search('char szFrom[99]; strcpy(szFrom, "CNTRY");')).toEqual(["f select CNTRY"]);
    expect(search('char szFrom[99]; sprintf(szFrom, " %s ", "CNTRY");')).toEqual(["f select CNTRY"]);
  });

  it("makes hypotheses of a buffer two branches fill differently", () => {
    expect(search('char szFrom[99]; if (b) { strcpy(szFrom, "CNTRY"); } else { strcpy(szFrom, "VOUCHER"); }')).toEqual([
      "f select CNTRY ?",
      "f select VOUCHER ?",
    ]);
  });

  it("makes a hypothesis of a default table the caller can replace", () => {
    const f = (code: string) =>
      read(`void f(const char* szFrom) { SI_x* p; DBPayt o; ${code} o.Rechercher(p, 1, sTable, ""); }`).lines;
    expect(f('std::string sTable = szFrom ? szFrom : "CNTRY";')).toEqual(["f select CNTRY ?"]);
    expect(f('const char* sTable = szFrom; if (szFrom == nullptr) { sTable = "CNTRY"; }')).toEqual([
      "f select CNTRY ?",
    ]);
    expect(f('std::string sTable = "CNTRY";')).toEqual(["f select CNTRY"]);
  });

  it("supposes the access class's own table when the table is the caller's argument", () => {
    const r = read(`int CBranch::Rechercher(SI_x*& p, int n, const char* szFrom, const char* cWhere) {
  return m_oData.Rechercher(p, n, szFrom, cWhere);
}`);
    expect(r.lines).toEqual(["CBranch::Rechercher select BRANCH ?"]);
    expect(r.accesses[0]?.why).toContain("argument");
  });

  it("counts, and never guesses, a table or a receiver it cannot read", () => {
    const r = read("void f(CUnknown& u) { u.oThing.Insert(); }");
    expect(r.lines).toEqual([]);
    expect(r.stats.unread.receiver_type_unknown).toBe(1);
  });
});

describe("the settings", () => {
  it("have documented defaults and can be replaced", () => {
    expect(configFromEnv({}).cppAccess).toEqual(DEFAULT_CPP_ACCESS);
    expect(configFromEnv({}).proc).toBe(true);
    const c = configFromEnv({
      CPP_TABLE_METHODS: "TableName",
      CPP_ACCESS_BASES: "PlDBI",
      CPP_STATIC_USE_MACRO: "USE_{class}",
      CPP_ACCESS_OPERATIONS: "Load*=select, Store=update",
      CPP_SEARCH_METHODS: "Query*",
      PROC_BRIDGE: "0",
    });
    expect(c.proc).toBe(false);
    expect(c.cppAccess).toEqual({
      tableMethods: ["TableName"],
      accessBases: ["PlDBI"],
      staticUse: "USE_{class}",
      operations: [
        { pattern: "Load*", operation: "select" },
        { pattern: "Store", operation: "update" },
      ],
      searchMethods: ["Query*"],
    });
  });

  it.each([
    { PROC_BRIDGE: "no" },
    { CPP_TABLE_METHODS: "Get Table()" },
    { CPP_ACCESS_OPERATIONS: "Load*=read" },
    { CPP_STATIC_USE_MACRO: "USE" },
  ])("refuses %o", (env) => {
    expect(() => configFromEnv(env)).toThrow(ConfigError);
  });
});

describe("the delta", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const CPP = `${LIB}/CBranch.cpp`;
  const DB = `${LIB}/DBAbsent.h`;
  const files: Record<string, string> = {
    ...HEADERS,
    [CPP]: "void CBranch::Save()\n{\n  m_oData.Insert();\n  DBAbsent o;\n  o.Insert();\n}\n",
    [DB]: access("DBAbsent", "ABSENT"),
    [`${LIB}/PCbranch.pc`]: FILES[`${LIB}/PCbranch.pc`] as string,
    [`${LIB}/PCbranch.h`]: FILES[`${LIB}/PCbranch.h`] as string,
  };
  const symbol = (type: string, path: string, qn: string, startLine: number, endLine: number): TechSymbol => ({
    type,
    key: `${type}:${path}#${qn}`,
    name: qn.split("::").at(-1) as string,
    qualifiedName: qn,
    startLine,
    endLine,
  });

  async function scan(withClasses: boolean, proc: boolean) {
    const root = mkdtempSync(join(tmpdir(), "da-cpp-"));
    dirs.push(root);
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    const BR = `${LIB}/DBBranchX.h`;
    const technical: Record<string, { symbols: TechSymbol[]; truncated: boolean }> = {};
    for (const path of Object.keys(files))
      if (!path.endsWith(".pc")) technical[path] = { symbols: [], truncated: false };
    technical[CPP]?.symbols.push(symbol("method", CPP, "CBranch::Save", 1, 6));
    technical[BR]?.symbols.push(symbol("method", BR, "DBBranch::GetTable", 5, 5));
    if (withClasses) technical[BR]?.symbols.push(symbol("class", BR, "DBBranch", 3, 8));
    const r = await scanToDelta({
      ...configFromEnv({ APP: "pilot", CODEBASE: root, PROC_BRIDGE: proc ? "1" : "0" }),
      technical: new MemoryTechnicalIndex("technical/pilot", technical),
      database: databaseIndex(),
      deltaFile: join(root, "delta.ndjson"),
      now: new Date("2026-12-22T12:00:00Z"),
    });
    const [first, ...rest] = readFileSync(r.deltaFile, "utf8").trim().split("\n");
    const header = (JSON.parse(first as string) as { header: SubmissionHeader }).header;
    const items = rest.map((l) => JSON.parse(l) as DeltaItem);
    const links = items
      .filter((i): i is UpsertLinkItem => i.op === "upsert_link")
      .map((l) => ({
        type: l.type,
        from: (l.source as { key: string }).key,
        to: (l.target as { key: string }).key,
        attributes: l.attributes as Record<string, unknown>,
      }));
    return { header, items, links, stats: r.stats };
  }

  it.each([true, false])("is valid for the kernel, class nodes in the technical graph: %s", async (withClasses) => {
    const r = await scan(withClasses, false);
    const endpoint = (ref: { key?: string; graph?: string }) => {
      const graph = ref.graph ?? "";
      return { graph, ontology: graph.split("/")[0] as string, type: (ref.key ?? "").split(":")[0] as string };
    };
    expect(checkDelta(r.header, r.items, endpoint)).toEqual({ errors: [], endpointErrors: [], missing: [] });
    const save = `method:${CPP}#CBranch::Save`;
    expect(r.links.find((l) => l.from === save && l.to === "table:BRANCH")?.attributes).toMatchObject({
      operations: ["insert"],
      host: "other",
    });
    const mapped = r.links.find((l) => l.type === "row_mapping" && l.to === "table:BRANCH");
    expect(mapped?.from).toBe(
      withClasses ? `class:${LIB}/DBBranchX.h#DBBranch` : `method:${LIB}/DBBranchX.h#DBBranch::GetTable`,
    );
    // A table the schema does not hold stays a gap that keeps its name.
    const absent = r.links.find((l) => l.from === save && l.to !== "table:BRANCH");
    expect(absent?.to).toContain("ABSENT");
  });

  it("leaves out the Pro*C files and the headers that declare them with PROC_BRIDGE=0", async () => {
    const without = await scan(true, false);
    expect(JSON.stringify(without.items)).not.toContain("PCbranch");
    expect(without.stats.proc_skipped).toBe(1);
    const withProc = await scan(true, true);
    expect(JSON.stringify(withProc.items)).toContain("PCbranch.pc");
    expect(withProc.stats.proc_skipped).toBeNull();
  });
});
