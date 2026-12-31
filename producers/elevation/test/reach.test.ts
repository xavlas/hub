// The traversal follows executed code from the executable's files: its own containment, calls, never includes and
// never a hypothesis link; a call through a member object is bridged from the member's declaration.
import { describe, expect, it } from "vitest";
import { baseClass, classOf, MemberResolver, memberCall, memberType } from "../src/members.ts";
import { pathNames, reachFrom } from "../src/reach.ts";
import { SourceFiles } from "../src/search.ts";
import { BATCH, codebase, file, link, MAIN, node, pilot, SOURCES, symbol, T } from "./fixture.ts";

const OPTIONS = { technicalGraph: T, maxDepth: 8, maxNodes: 1000, concurrency: 4, assertedOnly: true };

describe("reachFrom", () => {
  it("records the depth of every node, skips hypothesis links and stops at gaps", async () => {
    const { hub, nodes } = pilot();
    const starts = nodes.filter((n) => n.type === "file");
    const r = await reachFrom(hub, "Executables_server/XPILCA05/", starts, OPTIONS);
    const depth = (k: string) => r.nodes.get(k)?.depth;
    expect(depth(`file:${MAIN}`)).toBe(0);
    expect(depth(`function:${MAIN}#main`)).toBe(1);
    expect(depth(`method:${BATCH}#CBatchTransfer::Traiter`)).toBe(1);
    expect(depth("method:Libraries/LibMstDll/Mstdll/CBranch.cpp#CBranch::Lire")).toBe(2);
    expect(depth("unresolved:m_oData.SelectCle")).toBe(3);
    expect(r.nodes.has("method:Libraries/LibX/CWeak.cpp#CWeak::Guess")).toBe(false);
    expect(r.skippedHypothesis).toBe(1);
    expect(r.depthReached).toBe(3);
  });

  it("does not follow the containment of library code", async () => {
    const lib = file("Libraries/L/C.cpp");
    const m = symbol("method", "Libraries/L/C.cpp", "C::f", 1, 2);
    const other = symbol("method", "Libraries/L/C.cpp", "C::g", 3, 4);
    const own = file("Executables_server/X/X.cpp");
    const main = symbol("function", "Executables_server/X/X.cpp", "main", 1, 3);
    const { MemoryHub } = await import("../src/hub.ts");
    const hub = new MemoryHub(
      [lib, m, other, own, main],
      [
        link(T, "contains", own, main),
        link(T, "calls", main, m),
        link(T, "contains", lib, other),
        link(T, "imports", own, lib),
      ],
    );
    const r = await reachFrom(hub, "Executables_server/X/", [own], OPTIONS);
    expect([...r.nodes.keys()].sort()).toEqual([own.natural_key, main.natural_key, m.natural_key].sort());
  });

  it("bridges a member call through the declaration in the caller's header", async () => {
    const { hub, nodes } = pilot();
    const root = codebase(SOURCES);
    const members = new MemberResolver(hub, new SourceFiles(root), T);
    const starts = nodes.filter((n) => n.type === "file");
    const r = await reachFrom(hub, "Executables_server/XPILCA05/", starts, {
      ...OPTIONS,
      resolveMember: (caller, name) => members.resolve(caller, name),
    });
    const select = r.nodes.get("method:Libraries/LibMstDll/Mstdll/DBBranch.cpp#DBBranch::SelectCle");
    expect(select).toMatchObject({ depth: 3, via: "member_call", bridge: "Libraries/LibMstDll/Mstdll/CBranch.h:4" });
    expect(pathNames(r, select?.key ?? "")).toBe(
      "CBatchTransfer.cpp > CBatchTransfer::Traiter > CBranch::Lire > DBBranch::SelectCle (call on a variable declared at CBranch.h:4)",
    );
    expect(members).toMatchObject({ attempts: 1, bridged: 1 });
  });
});

describe("member calls", () => {
  it("parses the call, the caller's class and the member's declared type", () => {
    expect(memberCall("m_oData.SelectCle")).toEqual({ member: "m_oData", method: "SelectCle" });
    expect(memberCall("this->m_pDb->Lire")).toEqual({ member: "m_pDb", method: "Lire" });
    expect(memberCall("a.b.Lire")).toBeNull();
    expect(memberCall("strcmp")).toBeNull();
    expect(classOf("method:a/CBranch.cpp#CBranch::Lire~1")).toBe("CBranch");
    expect(classOf("method:a/X.cpp#CPecSord ::CreateBreakdown")).toBe("CPecSord");
    expect(classOf("function:a/X.cpp#main")).toBeNull();
    expect(memberType(["  static  DBLOGT2   m_oData;"], "m_oData")).toEqual({ type: "DBLOGT2", line: 1 });
    expect(memberType(["  DBX* m_pDonnees ;"], "m_pDonnees")).toEqual({ type: "DBX", line: 1 });
    expect(memberType(["  return m_oData;"], "m_oData")).toBeNull();
    expect(memberType(["  CBatchComputeRateAllocation oCalc(oBatch);"], "oCalc")).toEqual({
      type: "CBatchComputeRateAllocation",
      line: 1,
    });
    expect(memberType(["void f(CSchedule& oEch, CBatch& oBatch) {"], "oBatch")).toEqual({ type: "CBatch", line: 1 });
    expect(memberType(["  oBatch.Lire();", "  x = oBatch;"], "oBatch")).toBeNull();
    expect(memberType(["a", "  CX o;"], "o", 1, 1)).toBeNull();
    expect(baseClass(["class _SORDEXPORT CCalcAlloc : public CCalc", "{"], "CCalcAlloc")).toEqual({
      base: "CCalc",
      line: 1,
    });
  });

  it("bridges a call on a local variable to a method its class inherits", async () => {
    const { MemoryHub } = await import("../src/hub.ts");
    const caller = symbol("function", "Executables_server/X/X.cpp", "Calcul", 1, 4);
    const inherited = symbol("method", "Libraries/L/CCalc.cpp", "CCalc::CreateAllRates", 1, 3);
    const header = file("Libraries/L/CCalcAlloc.h");
    const hub = new MemoryHub([caller, inherited, header], []);
    const root = codebase({
      "Executables_server/X/X.cpp": [
        "void Calcul(CBatch& oBatch) {",
        "  CCalcAlloc oCalc(oBatch);",
        "  oCalc.CreateAllRates(t);",
        "}",
      ].join("\n"),
      "Libraries/L/CCalcAlloc.h": ["class _SORDEXPORT CCalcAlloc : public CCalc", "{", "};"].join("\n"),
    });
    const members = new MemberResolver(hub, new SourceFiles(root), T);
    const b = await members.resolve(
      {
        id: caller.id,
        key: caller.natural_key,
        type: "function",
        depth: 1,
        parent: null,
        via: null,
        name: "Calcul",
        file: "Executables_server/X/X.cpp",
        startLine: 1,
        endLine: 4,
        gap: false,
      },
      "oCalc.CreateAllRates",
    );
    expect(b?.nodes.map((n) => n.natural_key)).toEqual([inherited.natural_key]);
    expect(b?.citation).toBe("Executables_server/X/X.cpp:2, Libraries/L/CCalcAlloc.h:1");
  });

  it("finds nothing when the member's type has no such method", async () => {
    const { hub } = pilot();
    const members = new MemberResolver(hub, new SourceFiles(codebase(SOURCES)), T);
    const caller = { ...node(T, "method", "method:Libraries/LibMstDll/Mstdll/CBranch.cpp#CBranch::Lire") };
    const r = await members.resolve(
      {
        id: caller.id,
        key: caller.natural_key,
        type: "method",
        depth: 1,
        parent: null,
        via: null,
        name: "Lire",
        file: "Libraries/LibMstDll/Mstdll/CBranch.cpp",
        startLine: 1,
        endLine: 4,
        gap: false,
      },
      "m_oData.Absente",
    );
    expect(r).toBeNull();
    expect(members).toMatchObject({ attempts: 1, bridged: 0 });
  });
});
