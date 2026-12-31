// The elevation on a process graph (catalog/process/1.0.0.yaml): a task that realizes a functional treatment starts
// from the treatment's code_implements executable, which reaches a table through a Pro*C function its descriptor binds;
// a task implemented by the executable's main file starts there; a task with no code stays a hypothesis. The delta
// passes the kernel's item validation against the published process ontology.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, EvidenceSpec, Principal } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { catalogFromFiles, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import { ConfigError, configFromEnv, profileFor } from "../src/config.ts";
import { executableStarts } from "../src/elevate.ts";
import { MemoryHub } from "../src/hub.ts";
import { scan } from "../src/pipeline.ts";
import { codebase, DA, DB, F, file, link, node, symbol, T } from "./fixture.ts";

const P = "process/pilot";
const EXE = "Executables_server/XSord01/XSord01.cpp";
const LIB = "Libraries/LibSordDll/Sorddll";
const PC = `${LIB}/PCsord.pc`;
const ID = "settlement-stock-order";
const CATALOG = fileURLToPath(new URL("../../../catalog/", import.meta.url));
const PRINCIPAL: Principal = {
  id: "elevation-pilot",
  kind: "tool",
  team: "team-pilot",
  roles: [],
  evidence_families: ["code", "configuration", "inference"],
  write: { graphs: [], anchors: [] },
  acts_for: ["operator", "team-pilot"],
};

function task(id: string) {
  return node(P, "task", `task:${ID}/${id}`, { process: ID, title: id, task_kind: "script" }, "hypothesis");
}

function processGraph() {
  const n = {
    treatment: node(F, "treatment", "treatment:XSORD01", { program: "XSord01.exe" }, "hypothesis"),
    book: task("book-settlement"),
    record: task("record-execution"),
    check: task("check-order"),
    missing: node(
      P,
      "unresolved_reference",
      "unresolved:executable:XSord03",
      { name: "XSord03", expected_kind: "executable" },
      "gap",
    ),
    exe: file(EXE),
    main: symbol("function", EXE, "main", 1, 6),
    lire: symbol("method", `${LIB}/DBSord.cpp`, "DBSord::Lire", 1, 5),
    pcLire: symbol("function", PC, "PCSORDLire", 10, 40),
    sord: node(DB, "table", "table:SORD"),
    cess: node(DB, "table", "table:SALE"),
  };
  const links = [
    link(F, "code_implements", n.exe, n.treatment, { basis: "executable directory name" }, "hypothesis"),
    link(P, "realizes", n.treatment, n.book, { basis: "section 2.3.4" }, "hypothesis"),
    link(P, "uses_data", n.book, n.sord, { access: "read_write" }, "hypothesis"),
    link(P, "implemented_by", n.exe, n.record, { basis: "executable directory name" }, "hypothesis"),
    link(P, "uses_data", n.record, n.sord, { access: "read" }, "hypothesis"),
    link(P, "uses_data", n.check, n.cess, { access: "read" }, "hypothesis"),
    link(P, "implemented_by", n.missing, n.check, { basis: "named by the SPEC" }, "gap"),
    link(T, "contains", n.exe, n.main),
    link(T, "calls", n.main, n.lire),
    link(DA, "descriptor_binding", n.lire, n.pcLire, { nom: "Lire", pc_fonction: "PCSORDLire", objet: "Sord" }),
    link(DA, "embedded_sql", n.pcLire, n.sord, { sites: [`${PC}:22`], operations: ["select"] }),
  ];
  const graphs = {
    [P]: { ontology: "process@1.0.0", version: 1 },
    [F]: { ontology: "functional@1.0.0", version: 12 },
    [T]: { ontology: "technical@1.0.0", version: 11 },
    [DA]: { ontology: "data_access@1.2.0", version: 6 },
    [DB]: { ontology: "database@1.0.0", version: 3 },
  };
  return { n, links, hub: new MemoryHub(Object.values(n), links, graphs) };
}

async function run() {
  const { hub } = processGraph();
  const root = codebase({ [EXE]: ["int main()", "{", "  DBSord o;", "  o.Lire();", "  return 0;", "}"].join("\n") });
  const c = { ...configFromEnv({ GRAPH: P, CODEBASE: root, ON_BEHALF_OF: "operator" }), concurrency: 2 };
  return scan(
    hub,
    c,
    [],
    () => {},
    () => new Date("2026-10-15T12:00:00Z"),
  );
}

const ev = (items: DeltaItem[], key: string): EvidenceSpec | undefined => {
  const it = items.find((i) => i.op === "add_evidence" && i.ref && "key" in i.ref && i.ref.key === key);
  return it?.op === "add_evidence" ? (it.evidence[0] as EvidenceSpec) : undefined;
};

const BOOK_SORD = `uses_data(task:${ID}/book-settlement->database/pilot::table:SORD)`;
const RECORD_SORD = `uses_data(task:${ID}/record-execution->database/pilot::table:SORD)`;
const CHECK_SALE = `uses_data(task:${ID}/check-order->database/pilot::table:SALE)`;
const RECORD_IMPL = `implemented_by(technical/pilot::file:${EXE}->task:${ID}/record-execution)`;

describe("elevation of a process graph", () => {
  it("picks the profile of the graph's ontology, with overrides", () => {
    expect(profileFor("process@1.0.0")).toEqual({
      subject: "task",
      usesData: ["uses_data"],
      implementedBy: ["implemented_by"],
      realizedBy: ["realizes"],
    });
    expect(profileFor("functional@1.0.0").implementedBy).toEqual(["code_implements"]);
    expect(configFromEnv({ DATA_LINKS: "uses_data, reads" }).profileOverride).toEqual({
      usesData: ["uses_data", "reads"],
    });
    expect(() => profileFor("journey@1.0.0")).toThrow(ConfigError);
    expect(profileFor("journey@1.0.0", { subject: "step", usesData: ["uses_data"] }).subject).toBe("step");
  });

  it("starts from implemented_by on a file, else from the realized treatment's code_implements", () => {
    const { n, links } = processGraph();
    const realized = new Map([[`${F}::treatment:XSORD01`, n.exe.natural_key]]);
    const starts = executableStarts(links, T, profileFor("process"), realized);
    expect(starts.get(n.book.natural_key)).toMatchObject({
      key: n.exe.natural_key,
      basis: "realizes from treatment:XSORD01",
    });
    expect(starts.get(n.record.natural_key)).toMatchObject({
      key: n.exe.natural_key,
      basis: "implemented_by from file",
    });
    expect(starts.has(n.check.natural_key)).toBe(false);
  });

  it("raises a task's table through the Pro*C function its descriptor binds; a task with no code stays a hypothesis", async () => {
    const r = await run();
    const row = Object.fromEntries(r.report.rows.map((x) => [x.link, x]));
    expect(row[BOOK_SORD]).toMatchObject({
      outcome: "raised",
      reason: "embedded_sql",
      depth: 3,
      treatments: [`task:${ID}/book-settlement`],
      holder: `function:${PC}#PCSORDLire`,
      citation: `${PC}:22`,
      path: "XSord01.cpp > main > DBSord::Lire > PCSORDLire (Pro*C function its descriptor binds)",
    });
    expect(ev(r.items, BOOK_SORD)).toMatchObject({
      family: "code",
      target: { element: { key: `function:${PC}#PCSORDLire`, graph: T } },
      citation: `${PC}:22`,
    });
    expect(row[RECORD_SORD]?.outcome).toBe("raised");
    expect(row[RECORD_IMPL]).toMatchObject({
      outcome: "raised",
      reason: "entry point, cited data used by its own code",
    });
    expect(row[CHECK_SALE]).toMatchObject({ outcome: "no_code", treatments: [`task:${ID}/check-order`] });
    expect(ev(r.items, CHECK_SALE)).toBeUndefined();
    expect(Object.values(row).find((x) => x.link_type === "implemented_by" && x.outcome === "gap")).toBeDefined();
    // One traversal for the two tasks that share the executable.
    expect(r.report.executables.map((x) => [x.subject, x.basis])).toEqual([
      [`task:${ID}/book-settlement`, "realizes from treatment:XSORD01"],
      [`task:${ID}/record-execution`, "implemented_by from file"],
    ]);
    expect(r.report.executables[0]?.calls).toBe(r.report.executables[1]?.calls);
    expect(r.header).toMatchObject({ graph: P, ontology: "process@1.0.0", on_behalf_of: { person: "operator" } });
  });

  it("writes items the kernel accepts for the process ontology, as an evidence-only submission", async () => {
    const r = await run();
    const catalog = catalogFromFiles(
      readdirSync(CATALOG).flatMap((dir) =>
        readdirSync(join(CATALOG, dir))
          .filter((f) => f.endsWith(".yaml"))
          .map((f) => ({ file: join(CATALOG, dir, f), text: readFileSync(join(CATALOG, dir, f), "utf8") })),
      ),
    );
    const ontology = catalog.get("process", "1.0.0");
    expect(validateHeader(r.header, catalog, PRINCIPAL)).toEqual([]);
    expect(r.items.length).toBe(3);
    const errors = r.items.flatMap(
      (item, index) =>
        validateItem(item, {
          ontology,
          catalog,
          graphId: r.header.graph,
          seq: 0,
          index,
          evidenceCatalog: {},
          principal: PRINCIPAL,
          importing: false,
        }).errors,
    );
    expect(errors).toEqual([]);
  });
});
