// The C and C++ call targets CodeGraph gets wrong in a repository of several programs (src/programs.ts): a class of
// the same name in another executable, and a namesake of the project for a method of a framework without sources.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { UpsertLinkItem } from "@kanopai/server/contract";
import { afterEach, describe, expect, it } from "vitest";
import { configFromEnv } from "../src/config.ts";
import { blank, readFile, readLocals } from "../src/cpp.ts";
import { type OpenIndex, openIndex } from "../src/index-db.ts";
import { buildHeader, items } from "../src/mapping.ts";
import { readProject } from "../src/programs.ts";
import { SyntheticIndex } from "./synthetic.ts";
import { checkItems, loadTechnical } from "./technical-ontology.ts";

const open: SyntheticIndex[] = [];
afterEach(() => {
  for (const s of open.splice(0)) s.remove();
});

/** A repository on disk and its index: sources are given as text, methods and calls by the line that holds them. */
class Repository {
  readonly index = new SyntheticIndex();
  readonly sources = new Map<string, string[]>();
  constructor(files: Record<string, string>) {
    open.push(this.index);
    for (const [path, text] of Object.entries(files)) {
      const at = join(this.index.dir, "shop", path);
      mkdirSync(dirname(at), { recursive: true });
      writeFileSync(at, text);
      if (!/\.(cpp|h|java)$/.test(path)) continue;
      this.sources.set(path, text.split("\n"));
      this.index.file(path, { language: path.endsWith(".java") ? "java" : "cpp" });
      this.index.db
        .prepare("UPDATE files SET content_hash = ? WHERE path = ?")
        .run(createHash("sha256").update(text).digest("hex"), path);
    }
  }
  symbol(path: string, qualified: string, kind = "method"): string {
    const language = path.endsWith(".java") ? "java" : "cpp";
    const name = qualified.split("::").at(-1) as string;
    return this.index.node({ kind, name, qualified_name: qualified, file_path: path, language });
  }
  /** A call written on the first line of the file that holds the text, at the column where it starts. */
  call(from: string, path: string, written: string, to: string): void {
    const lines = this.sources.get(path) as string[];
    const line = lines.findIndex((l) => l.includes(written));
    if (line < 0) throw new Error(`${written} is not in ${path}`);
    this.index.edge(from, to, "calls", { line: line + 1, col: (lines[line] as string).indexOf(written) });
  }
  read(withSources = true) {
    const path = this.index.done();
    const c = configFromEnv({ WORKDIR: this.index.dir, APP: "shop" });
    const dir = withSources ? join(this.index.dir, "shop") : null;
    const idx = openIndex(path, this.index.scratch(), [], { parts: [] }, dir);
    try {
      const all = [...items(idx, c)];
      const links = all.filter((i): i is UpsertLinkItem => i.op === "upsert_link");
      const key = (r: UpsertLinkItem["source"]) => ("key" in r ? r.key : "");
      return {
        all,
        links,
        calls: links.filter((l) => l.type === "calls").map((l) => `${key(l.source)} > ${key(l.target)}`),
        gaps: links.filter((l) => l.type === "unresolved_calls"),
        gapNames: links.filter((l) => l.type === "unresolved_calls").map((l) => key(l.target)),
        counts: (idx as OpenIndex).programCounts,
        header: buildHeader(idx, c),
      };
    } finally {
      idx.close();
    }
  }
}

const exe = (...files: string[]) =>
  `<Project><PropertyGroup><ConfigurationType>Application</ConfigurationType></PropertyGroup><ItemGroup>${files
    .map((f) => `<ClCompile Include="${f}" />`)
    .join("")}</ItemGroup></Project>`;
const dll = (...files: string[]) => exe(...files).replace("Application", "DynamicLibrary");

describe("a class of the same name in several programs", () => {
  const main = "int main() {\n  CLoader oLoader;\n  oLoader.ReadFile();\n}\n";
  const body = "void CLoader::ReadFile() {}\n";
  const files = {
    "jobs/a/a.vcxproj": exe("main.cpp", "Loader.cpp"),
    "jobs/a/main.cpp": main,
    "jobs/a/Loader.cpp": body,
    "jobs/b/CMakeLists.txt": 'add_executable(b "main.cpp" "Loader.cpp")\n',
    "jobs/b/main.cpp": main,
    "jobs/b/Loader.cpp": body,
    "jobs/c/c.dsp": '# TARGTYPE "Win32 (x86) Console Application" 0x0103\nSOURCE=.\\main.cpp\n',
    "jobs/c/main.cpp": main,
  };

  it("goes to the class of the caller's own program, and stays unresolved in a program without one", async () => {
    const r = new Repository(files);
    const wrong = r.symbol("jobs/a/Loader.cpp", "CLoader::ReadFile");
    r.symbol("jobs/b/Loader.cpp", "CLoader::ReadFile");
    for (const p of ["a", "b", "c"]) {
      const path = `jobs/${p}/main.cpp`;
      r.call(r.symbol(path, "main", "function"), path, "oLoader.ReadFile", wrong);
    }
    const { calls, gaps, gapNames, all, counts, header } = r.read();
    expect(calls).toEqual([
      "function:jobs/a/main.cpp#main > method:jobs/a/Loader.cpp#CLoader::ReadFile",
      "function:jobs/b/main.cpp#main > method:jobs/b/Loader.cpp#CLoader::ReadFile",
    ]);
    expect(gapNames).toEqual(["unresolved:ReadFile"]);
    expect(gaps[0]).toMatchObject({
      source: { key: "function:jobs/c/main.cpp#main" },
      gap: { reason: "unresolved_target" },
      attributes: { resolved_elsewhere: ["method:jobs/a/Loader.cpp#CLoader::ReadFile"] },
    });
    expect(counts).toMatchObject({ executables: 3, libraries: 0, moved_edges: 1, unresolved_edges: 1 });
    expect(header.evidence_catalog?.run?.note).toContain("1 moved");
    expect(checkItems(await loadTechnical(), all)).toEqual([]);
  });

  it("changes nothing without the sources, nor in a repository without a project file", () => {
    const build = (kept: Record<string, string>) => {
      const r = new Repository(kept);
      const wrong = r.symbol("jobs/a/Loader.cpp", "CLoader::ReadFile");
      r.call(r.symbol("jobs/b/main.cpp", "main", "function"), "jobs/b/main.cpp", "oLoader.ReadFile", wrong);
      return r;
    };
    const expected = ["function:jobs/b/main.cpp#main > method:jobs/a/Loader.cpp#CLoader::ReadFile"];
    expect(build(files).read(false).calls).toEqual(expected);
    const sources = Object.fromEntries(Object.entries(files).filter(([p]) => p.endsWith(".cpp")));
    expect(build(sources).read().calls).toEqual(expected);
  });
});

describe("what several programs share", () => {
  it("keeps a call to a source two projects compile and to a header another program's file includes", () => {
    const r = new Repository({
      "jobs/a/a.vcxproj": exe("main.cpp", "Clock.cpp"),
      "jobs/a/main.cpp": "int main() {}\n",
      "jobs/a/Clock.cpp": "void CClock::Now() {}\n",
      "jobs/a/Round.h": "class CRound {\n public:\n  void Up() {}\n};\n",
      "jobs/b/b.vcxproj": exe("main.cpp", "..\\a\\Clock.cpp"),
      "jobs/b/main.cpp": '#include "../a/Round.h"\nint main() {\n  oClock.Now();\n  oRound.Up();\n}\n',
    });
    const main = r.symbol("jobs/b/main.cpp", "main", "function");
    r.call(main, "jobs/b/main.cpp", "oClock.Now", r.symbol("jobs/a/Clock.cpp", "CClock::Now"));
    r.call(main, "jobs/b/main.cpp", "oRound.Up", r.symbol("jobs/a/Round.h", "CRound::Up"));
    const { calls, gaps } = r.read();
    expect(calls).toHaveLength(2);
    expect(gaps).toEqual([]);
  });

  it("keeps a call to a library, and prefers it to a namesake of another executable", () => {
    const r = new Repository({
      "jobs/a/a.vcxproj": exe("main.cpp"),
      "jobs/a/main.cpp": "int main() {\n  oOrder.Save();\n  oStock.Load();\n}\n",
      "jobs/b/b.vcxproj": exe("Order.cpp"),
      "jobs/b/Order.cpp": "void COrder::Save() {}\n",
      "libs/core/core.vcxproj": dll("Order.cpp", "Stock.cpp"),
      "libs/core/Order.cpp": "void COrder::Save() {}\n",
      "libs/core/Stock.cpp": "void CStock::Load() {}\n",
    });
    const main = r.symbol("jobs/a/main.cpp", "main", "function");
    r.symbol("libs/core/Order.cpp", "COrder::Save");
    r.call(main, "jobs/a/main.cpp", "oOrder.Save", r.symbol("jobs/b/Order.cpp", "COrder::Save"));
    r.call(main, "jobs/a/main.cpp", "oStock.Load", r.symbol("libs/core/Stock.cpp", "CStock::Load"));
    expect(r.read().calls).toEqual([
      "function:jobs/a/main.cpp#main > method:libs/core/Order.cpp#COrder::Save",
      "function:jobs/a/main.cpp#main > method:libs/core/Stock.cpp#CStock::Load",
    ]);
  });
});

describe("a call without a receiver", () => {
  const files = {
    "app/app.vcxproj": exe("Screen.cpp"),
    "app/Screen.h":
      "class CScreen : public CBaseScreen\n{\n  COther m_oOther;\n};\nclass COther\n#ifndef LIGHT\n  : public CStore\n#endif\n{\n};\n",
    "app/Screen.cpp": "void CScreen::OnOk() {\n  RefreshFields(TRUE);\n  this->SetMode(1);\n  Lock();\n}\n",
    "libs/ui/ui.vcxproj": dll("BaseScreen.cpp", "Store.cpp", "Report.cpp"),
    // the base of the base is a class of a framework whose sources are not in the repository
    "libs/ui/BaseScreen.h": "class UI_API CBaseScreen : public CFrameworkDialog {\n};\n",
    "libs/ui/BaseScreen.cpp": "void CBaseScreen::SetMode(int n) {}\n",
    "libs/ui/Store.h": "class CStore {\n};\n",
    "libs/ui/Store.cpp": "void CStore::SetMode(int n) {}\n",
    "libs/ui/Report.h": "class CReport {\n};\n",
    "libs/ui/Report.cpp": "void CReport::RefreshFields(int b) {}\nvoid CReport::SetMode(int n) {}\n",
  };

  it("leaves a method of an absent framework unresolved and finds the method of the declared base", () => {
    const r = new Repository(files);
    const from = r.symbol("app/Screen.cpp", "CScreen::OnOk");
    r.symbol("libs/ui/BaseScreen.cpp", "CBaseScreen::SetMode");
    r.symbol("libs/ui/Store.cpp", "CStore::SetMode");
    r.call(from, "app/Screen.cpp", "RefreshFields", r.symbol("libs/ui/Report.cpp", "CReport::RefreshFields"));
    r.call(from, "app/Screen.cpp", "this->SetMode", r.symbol("libs/ui/Report.cpp", "CReport::SetMode"));
    const { calls, gaps, gapNames } = r.read();
    expect(calls).toEqual(["method:app/Screen.cpp#CScreen::OnOk > method:libs/ui/BaseScreen.cpp#CBaseScreen::SetMode"]);
    expect(gapNames).toEqual(["unresolved:RefreshFields"]);
    expect(gaps[0]?.gap?.detail).toContain("not_a_base_class");
  });

  it("does not touch a free function, nor a call on an object", () => {
    const r = new Repository({
      ...files,
      "app/Screen.cpp": "void CScreen::OnOk() {\n  Lock();\n  p->SetMode(1);\n}\n",
    });
    const from = r.symbol("app/Screen.cpp", "CScreen::OnOk");
    r.call(from, "app/Screen.cpp", "Lock", r.symbol("libs/ui/Store.cpp", "Lock", "function"));
    r.call(from, "app/Screen.cpp", "p->SetMode", r.symbol("libs/ui/Report.cpp", "CReport::SetMode"));
    const { calls, gaps } = r.read();
    expect(calls).toHaveLength(2);
    expect(gaps).toEqual([]);
  });
});

it("leaves the other languages as they are, next to C++ programs", () => {
  const r = new Repository({
    "jobs/a/a.vcxproj": exe("main.cpp"),
    "jobs/a/main.cpp": "int main() {}\n",
    "web/A.java": "class A { void go() { save(); } }\n",
    "jobs/a/B.java": "class B { void save() {} }\n",
  });
  r.call(r.symbol("web/A.java", "A::go"), "web/A.java", "save", r.symbol("jobs/a/B.java", "B::save"));
  const { calls, counts } = r.read();
  expect(calls).toEqual(["method:web/A.java#A::go > method:jobs/a/B.java#B::save"]);
  expect(counts).toMatchObject({ moved_edges: 0, unresolved_edges: 0 });
});

describe("the facts read", () => {
  it("reads what a project builds, from which files", () => {
    expect(readProject("x.vcxproj", dll("a\\b.cpp"))).toMatchObject({ library: true, files: ["a/b.cpp"] });
    expect(readProject("x.vcproj", '<C ConfigurationType="4"/><File RelativePath=".\\a.cpp"/>')).toMatchObject({
      library: true,
      files: ["./a.cpp"],
    });
    expect(readProject("x.dsp", '# TARGTYPE "Win32 (x86) Dynamic-Link Library" 0x0102\n')?.library).toBe(true);
    const cmake = "# add_library(old x.cpp)\nset(ALL a.cpp $DIR/b.cpp)\nadd_executable(job $ALL)\n";
    expect(readProject("CMakeLists.txt", cmake)).toEqual({ library: false, files: ["a.cpp"], includeDirs: [] });
    expect(readProject("CMakeLists.txt", "add_subdirectory(a)\n")).toBeNull();
  });

  it("reads the classes a file defines with their bases, not a forward declaration nor a member", () => {
    const text = [
      "class CLater;",
      "class API(x) CForm final : public ns::CBase, private virtual TBox<CItem, 2> { CMember m_o; };",
      "// class CGhost : public CNone {",
      "struct SPlain {};",
    ].join("\n");
    const classes = readFile(blank(text)).classes.map((c) => [c.name, c.line, c.bases.map((b) => b.name)]);
    expect(classes).toEqual([
      ["CForm", 2, ["CBase", "TBox"]],
      ["SPlain", 4, []],
    ]);
  });

  it("reads the members and methods of a class, after a macro without a semicolon too", () => {
    const [c] = readFile(
      blank(
        [
          "class CForm : public CBase {",
          "  DECLARE_MAP()",
          "  CItem* m_pItem, m_oItem;",
          "public:",
          "  virtual ns::CDay Now() const;",
          "  void Go(int n) { CGhost oGhost; }",
          "  CItem m_aItems[4];",
          "  std::shared_ptr<CItem> m_spItem = nullptr;",
          "  T* operator->() const { return m_p; }",
          "};",
        ].join("\n"),
      ),
    ).classes;
    expect([...(c?.members ?? [])]).toEqual([
      ["m_pItem", { name: "CItem", pointer: true }],
      ["m_oItem", { name: "CItem", pointer: false }],
      ["m_aItems", { name: "CItem", pointer: true }],
      ["m_spItem", { name: "shared_ptr", pointer: false, arg: { name: "CItem", pointer: false } }],
    ]);
    expect(c?.methods.get("Now")).toEqual({ name: "CDay", pointer: false });
    expect(c?.methods.has("Go")).toBe(true);
    expect(c?.arrow).toBe(true);
  });

  it("reads the variables of a function, each where it is visible", () => {
    const code = blank(
      [
        "void CForm::Go(const CItem& oItem, CDay *pDay) {",
        '  CQuery oQuery("(", { 1, 2 });',
        "  auto p = new ns::CItem(3); auto q = Find();",
        "  if (oItem.Ok()) { CDay oItem; oItem.Now(); }",
        "  for (CItem* i = First(); i; i = Next()) i->Go();",
        "  return Close(oItem);",
        "}",
      ].join("\n"),
    );
    const locals = readLocals(code).map((l) => [l.name, l.type?.name ?? null, l.type?.pointer ?? null]);
    expect(locals).toEqual([
      ["oItem", "CItem", false],
      ["pDay", "CDay", true],
      ["oQuery", "CQuery", false],
      ["p", "CItem", true],
      ["q", null, null],
      ["oItem", "CDay", false],
      ["i", "CItem", true],
    ]);
    const inner = readLocals(code)[5];
    expect(code.slice(inner?.from, inner?.to)).toContain("oItem.Now");
    expect(code.slice(inner?.from, inner?.to)).not.toContain("for");
  });
});

it("reads the calls one at a time: a large repository passes in a small heap", () => {
  const r = new Repository({ "jobs/a/a.vcxproj": exe("main.cpp"), "jobs/a/main.cpp": "int main() { run(); }\n" });
  const main = r.symbol("jobs/a/main.cpp", "main", "function");
  const run = r.symbol("jobs/a/main.cpp", "run", "function");
  r.index.db
    .prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 300000)
       INSERT INTO edges (source, target, kind, line, col) SELECT ?, ?, 'calls', 1, i FROM n`,
    )
    .run(main, run);
  const open = fileURLToPath(new URL("../src/index-db.ts", import.meta.url));
  const code = `import { openIndex } from ${JSON.stringify(open)};
    const [db, scratch, dir] = process.argv.slice(1);
    const idx = openIndex(db, scratch, [], { parts: [] }, dir);
    console.log(idx.programCounts.executables);
    idx.close();`;
  const args = [r.index.done(), r.index.scratch(), join(r.index.dir, "shop")];
  const out = spawnSync(process.execPath, ["--max-old-space-size=48", "--input-type=module", "-e", code, ...args], {
    encoding: "utf8",
  });
  expect({ status: out.status, stdout: out.stdout.trim() }).toEqual({ status: 0, stdout: "1" });
}, 30_000);

const refOf = (l: UpsertLinkItem) => (l.evidence as { ref: string }[] | undefined)?.[0]?.ref;

/** One program over a library: the classes of the examples below. */
const SHOP = {
  "app/app.vcxproj": exe("Form.cpp"),
  "app/Form.h": [
    '#include "../libs/core/Item.h"',
    "enum EMode { READ };",
    "class CForm : public CScreen {",
    "  EMode m_eSort;",
    "  CItem m_oItem;",
    "  CPrice* m_pPrice;",
    "  TBox<CItem> m_crate;",
    "};",
  ].join("\n"),
  "libs/core/core.vcxproj": dll("Item.cpp", "Base.cpp", "Other.cpp"),
  "libs/core/Item.h": [
    "class CBase {",
    "public:",
    "  void Lock();",
    "  void Save();",
    "  virtual void Draw();",
    "};",
    "class CItem : public CBase {",
    "public:",
    "  void Save();",
    "  virtual void Draw();",
    "  CPrice* GetPrice();",
    "};",
    "class CPrice : public CItem {};",
    "class CScreen : public CFrameworkDialog {};",
    "typedef CPrice* PPRICE;",
    "template <class T> class TBox { public: T* operator->(); };",
  ].join("\n"),
  "libs/core/Item.cpp": '#include "Item.h"\nvoid CItem::Save() {}\n',
  "libs/core/Base.cpp": '#include "Item.h"\nvoid CBase::Lock() {}\nvoid CBase::Save() {}\nvoid CBase::Draw() {}\n',
  "libs/core/Other.cpp": "class COther { };\nvoid COther::Lock() {}\nvoid COther::Save() {}\nvoid COther::Draw() {}\n",
};
const FORM = "app/Form.cpp";
const LOCK = "method:libs/core/Base.cpp#CBase::Lock";

/** The one call of a function body, which CodeGraph gave to COther, and its verdict: [target, "run" | "run_weak"]. */
function verdict(body: string, written: string, method: string, extra: Record<string, string> = {}) {
  const r = new Repository({
    ...SHOP,
    ...extra,
    [FORM]: `#include "Form.h"\nvoid CForm::Go(CItem& oArg) {\n${body}\n}\n`,
  });
  const wrong = r.symbol("libs/core/Other.cpp", `COther::${method}`);
  for (const [path, name] of [
    ["libs/core/Base.cpp", "CBase::Lock"],
    ["libs/core/Base.cpp", "CBase::Save"],
    ["libs/core/Base.cpp", "CBase::Draw"],
    ["libs/core/Item.cpp", "CItem::Save"],
  ] as const)
    r.symbol(path, name);
  const from = r.index.node({
    kind: "method",
    name: "Go",
    qualified_name: "CForm::Go",
    file_path: FORM,
    language: "cpp",
    start_line: 2,
    end_line: 3 + body.split("\n").length,
  });
  r.call(from, FORM, written, wrong);
  const { links, gaps } = r.read();
  const call = links.find((l) => l.type === "calls");
  if (call === undefined) return gaps[0]?.gap?.detail;
  return ["key" in call.target ? call.target.key : "", refOf(call)];
}

describe("a call through an object goes to the method of its class, else of its nearest parent", () => {
  it.each([
    ["a variable", "  CItem o;\n  o.Lock();", "o.Lock", "Lock", LOCK],
    ["a parameter", "  oArg.Lock();", "oArg.Lock", "Lock", LOCK],
    ["a member", "  m_oItem.Lock();", "m_oItem.Lock", "Lock", LOCK],
    ["a pointer, two parents up", "  m_pPrice->Lock();", "m_pPrice->Lock", "Lock", LOCK],
    [
      "the nearest parent first",
      "  m_pPrice->Save();",
      "m_pPrice->Save",
      "Save",
      "method:libs/core/Item.cpp#CItem::Save",
    ],
    ["a typedef of a pointer", "  PPRICE p = 0;\n  p->Lock();", "p->Lock", "Lock", LOCK],
    ["a smart pointer", "  std::unique_ptr<CItem> p;\n  p->Lock();", "p->Lock", "Lock", LOCK],
    ["a class with operator->", "  m_crate->Lock();", "m_crate->Lock", "Lock", LOCK],
    ["what a method returns", "  m_oItem.GetPrice()->Lock();", "m_oItem.GetPrice", "Lock", LOCK],
    ["a named parent", "  CItem::Lock();", "CItem::Lock", "Lock", LOCK],
    ["an auto set by a method", "  auto p = m_oItem.GetPrice();\n  p->Lock();", "p->Lock", "Lock", LOCK],
    ["an auto set by a constructor", "  auto o = CItem();\n  o.Lock();", "o.Lock", "Lock", LOCK],
    ["an auto that may be null", "  auto p = m_pPrice ? m_pPrice : nullptr;\n  p->Lock();", "p->Lock", "Lock", LOCK],
    ["an auto set by a cast", "  auto p = dynamic_cast<CItem*>(Find());\n  p->Lock();", "p->Lock", "Lock", LOCK],
    ["a cast", "  ((CItem*)Find())->Lock();", "((CItem*)Find())->Lock", "Lock", LOCK],
    ["the elements of a loop", "  std::vector<CItem> all;\n  for (auto& o : all) o.Lock();", "o.Lock", "Lock", LOCK],
    [
      "an iterator",
      "  std::list<CItem*> all;\n  for (auto it = all.begin(); it != all.end(); ++it) (*it)->Lock();",
      "(*it)->Lock",
      "Lock",
      LOCK,
    ],
    ["the parameter of a lambda", "  auto f = [](CItem& o) { o.Lock(); };", "o.Lock", "Lock", LOCK],
    ["a smart pointer opened", "  std::shared_ptr<CItem> p;\n  p.get()->Lock();", "p.get", "Lock", LOCK],
  ])("%s", (_, body, written, method, target) => {
    expect(verdict(body, written, method)).toEqual([target, "run"]);
  });

  const kept = (method: string) => [`method:libs/core/Other.cpp#COther::${method}`, "run_weak"];
  it("keeps a hypothesis when the type is unknown or outside the sources", () => {
    expect(verdict("  auto o = Find();\n  o.Lock();", "o.Lock", "Lock")).toEqual(kept("Lock"));
    expect(verdict("  CAbsent o;\n  o.Lock();", "o.Lock", "Lock")).toEqual(kept("Lock"));
    expect(verdict("  (*Find()).Lock();", "(*Find()).Lock", "Lock")).toEqual(kept("Lock"));
    // two branches of different types, a variable set from itself, a parameter outside its lambda
    const either = "  COther x;\n  auto p = m_pPrice ? m_pPrice : &x;\n  p->Lock();";
    expect(verdict(either, "p->Lock", "Lock")).toEqual(kept("Lock"));
    expect(verdict("  auto p = p->Next();\n  p->Lock();", "p->Lock", "Lock")).toEqual(kept("Lock"));
    expect(verdict("  auto f = [](CItem& o) {};\n  o.Lock();", "o.Lock", "Lock")).toEqual(kept("Lock"));
  });

  it("does not take a farther parent's method when a nearer class declares its own without a body", () => {
    expect(verdict("  CItem o;\n  o.Draw();", "o.Draw", "Draw")).toEqual(kept("Draw"));
  });

  it("keeps a hypothesis when two parents define the method, or two classes have the name", () => {
    const two = { "libs/core/Item.h": `${SHOP["libs/core/Item.h"]}\nclass CBoth : public CBase, public COther {};\n` };
    expect(verdict("  CBoth o;\n  o.Lock();", "o.Lock", "Lock", two)).toEqual(kept("Lock"));
    const twice = { "libs/core/Item.h": `${SHOP["libs/core/Item.h"]}\nnamespace old { class CItem {}; }\n` };
    expect(verdict("  CItem o;\n  o.Lock();", "o.Lock", "Lock", twice)).toEqual(kept("Lock"));
  });

  it("prefers the body of a method to its declaration in a header, whichever CodeGraph chose", () => {
    const r = new Repository({
      ...SHOP,
      [FORM]: '#include "Form.h"\nvoid CForm::Go(CItem& oArg) {\n  oArg.Lock();\n}\n',
    });
    r.symbol("libs/core/Item.h", "CBase::Lock");
    r.symbol("libs/core/Base.cpp", "CBase::Lock");
    const wrong = r.symbol("libs/core/Other.cpp", "COther::Lock");
    const node = { kind: "method", name: "Go", qualified_name: "CForm::Go", file_path: FORM, language: "cpp" };
    r.call(r.index.node({ ...node, start_line: 2, end_line: 4 }), FORM, "oArg.Lock", wrong);
    expect(r.read().calls).toEqual([`method:${FORM}#CForm::Go > ${LOCK}`]);
  });

  it("finds the target of a call CodeGraph left unresolved, only when the type says it", () => {
    const r = new Repository({
      ...SHOP,
      [FORM]: '#include "Form.h"\nvoid CForm::Go() {\n  m_oItem.Lock();\n  Find().Lock();\n}\n',
    });
    r.symbol("libs/core/Base.cpp", "CBase::Lock");
    const node = { kind: "method", name: "Go", qualified_name: "CForm::Go", file_path: FORM, language: "cpp" };
    const from = r.index.node({ ...node, start_line: 2, end_line: 5 });
    r.index.unresolved(from, "m_oItem.Lock", "calls", { line: 3, col: 2, language: "cpp", tail: "Lock" });
    r.index.unresolved(from, "Find().Lock", "calls", { line: 4, col: 2, language: "cpp", tail: "Lock" });
    const { calls, gapNames, counts } = r.read();
    expect(calls).toEqual([`method:${FORM}#CForm::Go > ${LOCK}`]);
    expect(gapNames).toEqual(["unresolved:Find().Lock"]);
    expect(counts.found_calls).toBe(1);
  });
});

describe("the parents of a class", () => {
  const build = (files: Record<string, string>) => {
    const r = new Repository(files);
    const cls = (path: string, name: string, line: number) =>
      r.index.node({ kind: "class", name, qualified_name: name, file_path: path, language: "cpp", start_line: line });
    return { r, cls };
  };
  const linksOf = (r: Repository) => classLinks(r.read().links);
  const classLinks = (links: UpsertLinkItem[]) =>
    links
      .filter((l) => /extends|references/.test(l.type))
      .map((l) => `${l.type} ${"key" in l.target ? l.target.key : ""} ${refOf(l)}`)
      .sort();

  it("are those of its declaration; the type of a member is a reference", async () => {
    const { r, cls } = build({ ...SHOP, [FORM]: "" });
    const form = cls("app/Form.h", "CForm", 3);
    const screen = cls("libs/core/Item.h", "CScreen", 14);
    const item = cls("libs/core/Item.h", "CItem", 7);
    const mode = r.index.node({
      kind: "enum",
      name: "EMode",
      qualified_name: "EMode",
      file_path: "app/Form.h",
      language: "cpp",
    });
    r.index.edge(form, screen, "extends", { line: 3, metadata: { confidence: 0.4 } });
    r.index.edge(form, item, "extends", { line: 5 });
    r.index.edge(form, mode, "extends", { line: 4 });
    r.index.unresolved(form, "TBox", "extends", { line: 7, col: 2, language: "cpp" });
    r.index.unresolved(screen, "CFrameworkDialog", "extends", { line: 14, col: 0, language: "cpp" });
    // CodeGraph said nothing of the parent of CItem: the declaration does
    cls("libs/core/Item.h", "CBase", 1);
    const read = r.read();
    expect(classLinks(read.links)).toEqual([
      "extends class:libs/core/Item.h#CBase run",
      "extends class:libs/core/Item.h#CScreen run",
      "references class:libs/core/Item.h#CItem run",
      "references enum:app/Form.h#EMode run",
      "unresolved_extends unresolved:CFrameworkDialog run",
      "unresolved_references unresolved:TBox run",
    ]);
    expect(checkItems(await loadTechnical(), read.all)).toEqual([]);
  });

  const twoBases = {
    "jobs/a/a.vcxproj": exe("A.cpp"),
    "jobs/a/Base.h": "class CBase {};\n",
    "jobs/a/A.h": "class CJob : public CBase {};\n",
    "jobs/a/A.cpp": "",
    "jobs/b/b.vcxproj": exe("B.cpp"),
    "jobs/b/Base.h": "class CBase {};\n",
    "jobs/b/B.cpp": "",
  };
  it("follow the project rule: not a class of another executable", () => {
    const { r, cls } = build(twoBases);
    cls("jobs/a/Base.h", "CBase", 1);
    r.index.edge(cls("jobs/a/A.h", "CJob", 1), cls("jobs/b/Base.h", "CBase", 1), "extends", { line: 1 });
    expect(linksOf(r)).toEqual(["extends class:jobs/a/Base.h#CBase run"]);
  });

  it("stay unresolved when two classes of the program have the name, unless one is included", () => {
    const files = { ...twoBases, "jobs/a/old/Base.h": "class CBase {};\n" };
    const read = (text: string) => {
      const { r, cls } = build({ ...files, "jobs/a/A.h": text });
      const old = cls("jobs/a/old/Base.h", "CBase", 1);
      cls("jobs/a/Base.h", "CBase", 1);
      r.index.edge(cls("jobs/a/A.h", "CJob", text.split("\n").length), old, "extends", { line: 1 });
      return linksOf(r);
    };
    expect(read("class CJob : public CBase {};")).toEqual(["unresolved_extends unresolved:CBase run"]);
    expect(read('#include "Base.h"\nclass CJob : public CBase {};')).toEqual(["extends class:jobs/a/Base.h#CBase run"]);
  });
});
