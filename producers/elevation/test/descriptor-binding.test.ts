// The traversal follows the descriptor_binding links of data_access@1.2.0 (producers/descriptors): from an operation of
// a DB class to the Pro*C function its JSON descriptor names, then the embedded_sql of that function reaches columns.
import { describe, expect, it } from "vitest";
import { AccessIndex, usesOf } from "../src/access.ts";
import { MemoryHub } from "../src/hub.ts";
import { MemberResolver } from "../src/members.ts";
import { pathNames, reachFrom } from "../src/reach.ts";
import { SourceFiles } from "../src/search.ts";
import { codebase, DA, DB, file, link, node, symbol, T } from "./fixture.ts";

const EXE = "Executables_server/XBRANCH01/Xbranch01/XBranch01.cpp";
const LIB = "Libraries/LibMstDll/Mstdll";
const PC = `${LIB}/PCbranch.pc`;
const OPTIONS = { technicalGraph: T, maxDepth: 8, maxNodes: 1000, concurrency: 4, assertedOnly: true };

function graph() {
  const n = {
    exe: file(EXE),
    main: symbol("function", EXE, "main", 1, 8),
    lire: symbol("method", `${LIB}/CBranch.cpp`, "CBranch::Lire", 1, 4),
    lireRef: node(T, "unresolved_reference", "unresolved:m_oData.SelectCle", {
      reference_name: "m_oData.SelectCle",
    }),
    // DBBranch defines GetSequence itself: the method is the source of its binding.
    sequence: symbol("method", `${LIB}/DBBranch.cpp`, "DBBranch::GetSequence", 1, 5),
    header: file(`${LIB}/DBBranch.h`),
    inherited: symbol("method", "Libraries/LibPlsdll/Plsdll/PlDBClass.h", "PlDBClass::SelectCle", 1, 30),
    pcSequence: symbol("function", PC, "PCBRANCHGetSequence", 10, 20),
    pcSelect: symbol("function", PC, "PCBRANCHSelectCle", 30, 60),
    pcInsert: symbol("function", PC, "PCBRANCHInsert", 70, 90),
    gone: node(DA, "unresolved_object", "unresolved:PCBRANCHGone", { name: "PCBRANCHGone" }, "gap"),
    seq: node(DB, "sequence", "sequence:BRANCH_SEQ"),
    seuil: node(DB, "column", "column:BRANCH.BRANCH_MONTANT_SEUIL_CRI"),
    format: node(DB, "column", "column:BRANCH.BRANCH_FORMAT_VIR"),
    branch: node(DB, "table", "table:BRANCH"),
  };
  const bind = (from: (typeof n)["header"], to: (typeof n)["pcSelect"], nom: string) =>
    link(DA, "descriptor_binding", from, to, { nom, pc_fonction: to.label, objet: "Branch" });
  const links = [
    link(T, "contains", n.exe, n.main),
    link(T, "calls", n.main, n.sequence),
    link(T, "calls", n.main, n.lire),
    link(T, "unresolved_calls", n.lire, n.lireRef, {}, "gap"),
    bind(n.sequence, n.pcSequence, "GetSequence"),
    bind(n.header, n.pcSelect, "SelectCle"),
    bind(n.header, n.pcInsert, "Insert"),
    { ...bind(n.header, n.gone, "Lire"), status: "gap" as const },
    link(DA, "embedded_sql", n.pcSequence, n.seq, { sites: [`${PC}:12`], operations: ["nextval"] }),
    link(DA, "embedded_sql", n.pcSelect, n.seuil, { sites: [`${PC}:41`], operations: ["select"] }),
    link(DA, "embedded_sql", n.pcInsert, n.format, { sites: [`${PC}:80`], operations: ["insert"] }),
    // The header's own constant: not a use of the executable, the header is reached only for its bindings.
    link(DA, "header_constant", n.header, n.branch, { sites: [`${LIB}/DBBranch.h:3`] }),
  ];
  const root = codebase({
    [`${LIB}/CBranch.cpp`]: ["void CBranch::Lire(int n)", "{", "  m_oData.SelectCle(n);", "}"].join("\n"),
    [`${LIB}/CBranch.h`]: ["class _MSTEXPORT CBranch : public CMetier", "{", "    DBBranch   m_oData;", "};"].join(
      "\n",
    ),
    [`${LIB}/DBBranch.h`]: [
      "class _MSTEXPORT DBBranch : public PlDBClass<SC_branch,SI_branch,CBranch>",
      "{",
      "};",
    ].join("\n"),
  });
  const hub = new MemoryHub(Object.values(n), links);
  const members = new MemberResolver(hub, new SourceFiles(root), T);
  return { n, links, hub, members };
}

describe("descriptor_binding in the traversal", () => {
  it("reaches the Pro*C function a DB class method binds, and the column of its embedded SQL", async () => {
    const { n, links, hub } = graph();
    const r = await reachFrom(hub, "Executables_server/XBRANCH01/", [n.exe], { ...OPTIONS, dataAccessGraph: DA });
    const fn = r.nodes.get(n.pcSequence.natural_key);
    expect(fn).toMatchObject({ depth: 3, via: "descriptor_binding", parent: n.sequence.natural_key });
    expect(pathNames(r, n.pcSequence.natural_key)).toBe(
      "XBranch01.cpp > main > DBBranch::GetSequence > PCBRANCHGetSequence (Pro*C function its descriptor binds)",
    );
    const index = new AccessIndex(
      links.filter((l) => l.graph_id === DA && l.type !== "descriptor_binding"),
      [],
      [],
    );
    const uses = usesOf(r, index, DA);
    expect(uses.get("sequence:BRANCH_SEQ")?.[0]).toMatchObject({
      how: "embedded_sql",
      holder: { key: n.pcSequence.natural_key, graph: T, type: "function" },
      depth: 3,
      citation: `${PC}:12`,
    });
  });

  it("follows, from the class of a member whose method is inherited, only the binding of the operation called", async () => {
    const { n, links, hub, members } = graph();
    const r = await reachFrom(hub, "Executables_server/XBRANCH01/", [n.exe], {
      ...OPTIONS,
      dataAccessGraph: DA,
      resolveMember: (caller, name) => members.resolve(caller, name),
    });
    // The inherited PlDBClass method is reached as before; the header of DBBranch is reached for its bindings.
    expect(r.nodes.get(n.inherited.natural_key)).toMatchObject({ via: "member_call" });
    const holder = r.nodes.get(`${n.header.natural_key}|SelectCle`);
    expect(holder).toMatchObject({ via: "member_type", bindingsOf: "SelectCle", depth: 3 });
    expect(r.nodes.get(n.pcSelect.natural_key)).toMatchObject({ depth: 4, via: "descriptor_binding" });
    expect(r.nodes.has(n.pcInsert.natural_key)).toBe(false);
    expect(pathNames(r, n.pcSelect.natural_key)).toBe(
      "XBranch01.cpp > main > CBranch::Lire > DBBranch (type of the variable declared at CBranch.h:3; its descriptor binds SelectCle) > PCBRANCHSelectCle (Pro*C function its descriptor binds)",
    );
    const index = new AccessIndex(
      links.filter((l) => l.graph_id === DA && l.type !== "descriptor_binding"),
      [],
      [],
    );
    const uses = usesOf(r, index, DA);
    expect(uses.get("column:BRANCH.BRANCH_MONTANT_SEUIL_CRI")?.[0]).toMatchObject({ how: "embedded_sql", depth: 4 });
    expect(uses.has("column:BRANCH.BRANCH_FORMAT_VIR")).toBe(false);
    // The header's own header_constant is not a use: the header is not code the executable runs.
    expect(uses.has("table:BRANCH")).toBe(false);
  });

  it("stays in the technical graph without the data-access graph, and keeps the node budget", async () => {
    const { n, hub, members } = graph();
    const resolveMember = (caller: Parameters<MemberResolver["resolve"]>[0], name: string) =>
      members.resolve(caller, name);
    const off = await reachFrom(hub, "Executables_server/XBRANCH01/", [n.exe], { ...OPTIONS, resolveMember });
    expect(off.nodes.has(n.pcSequence.natural_key)).toBe(false);
    expect([...off.nodes.keys()].some((k) => k.includes("|"))).toBe(false);
    const small = await reachFrom(hub, "Executables_server/XBRANCH01/", [n.exe], {
      ...OPTIONS,
      maxNodes: 4,
      dataAccessGraph: DA,
      resolveMember,
    });
    expect(small.nodes.size).toBe(4);
    expect(small.exhausted).toBe(true);
  });
});
