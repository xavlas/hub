// What reaches one table, on a real Neo4j: the screens and their buttons, both ways round, and a list longer than one
// page read whole; and what the map and « le fil » say of the same links. Invented names only.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { RelationClass } from "../../src/contract/index.ts";
import { anchorNodeId, linkId, nodeId } from "../../src/core/index.ts";
import { storeViewExecutor } from "../../src/read/run-view.ts";
import type { LinkRow, NodeRow, Store } from "../../src/store/index.ts";
import * as store from "../../src/store/index.ts";
import { resetDb, testStore } from "../neo4j/harness.ts";

const cypherOf = (key: string): string => {
  for (const line of readFileSync(new URL("../../../compose/config/seed-views.ndjson", import.meta.url), "utf8").split(
    "\n",
  )) {
    if (line.trim() === "") continue;
    const v = JSON.parse(line) as { key: string; attributes: { cypher: string } };
    if (v.key === key) return v.attributes.cypher;
  }
  throw new Error(`no seed view ${key}`);
};

const APP = "application:depot";
const T = "technical/depot";
const W = "web_ui/depot";
const DB = "database/depot";
const DA = "data_access/depot";
const C = "chain/depot";
const B = "batch/depot";

type Link = { cls: RelationClass; row: LinkRow };
const node = (graph: string, key: string, type: string, extra: Record<string, unknown> = {}): NodeRow => ({
  id: graph === "anchors" ? anchorNodeId(key) : nodeId(graph, key),
  anchor: graph === "anchors",
  props: { graph_id: graph, natural_key: key, type, label: key, status: "asserted", retired: false, ...extra },
});
function link(
  graph: string,
  cls: RelationClass,
  type: string,
  from: [string, string],
  to: [string, string],
  extra: Record<string, unknown> = {},
): Link {
  const key = `${type}(${from[1]}->${to[1]})`;
  const props = {
    graph_id: graph,
    natural_key: key,
    link_type: type,
    status: "asserted",
    confidence: "asserted",
    retired: false,
    ...extra,
  };
  return {
    cls,
    row: { id: linkId(graph, cls, key), source_id: nodeId(from[0], from[1]), target_id: nodeId(to[0], to[1]), props },
  };
}

async function write(s: Store, nodes: NodeRow[], links: Link[]): Promise<void> {
  for (let i = 0; i < nodes.length; i += 500)
    await store.writeTx(s, (tx) => store.writeNodes(tx, nodes.slice(i, i + 500)));
  for (const cls of new Set(links.map((l) => l.cls))) {
    const rows = links.filter((l) => l.cls === cls).map((l) => l.row);
    for (let i = 0; i < rows.length; i += 500)
      await store.writeTx(s, (tx) => store.writeLinks(tx, cls, rows.slice(i, i + 500)));
  }
}

/** Every row of a view, read page after page as a screen reads it. */
async function whole(s: Store, view: string, table: string, take = 1000): Promise<Record<string, unknown>[]> {
  const executor = storeViewExecutor(s);
  const out: Record<string, unknown>[] = [];
  for (let skip = 0; ; skip += take) {
    const page = await executor.run(cypherOf(view), { application: APP, table }, { timeoutMs: 10_000, skip, take });
    for (const r of page.rows) out.push(Object.fromEntries(page.columns.map((c, i) => [c, r[i]])));
    if (page.rows.length < take) return out;
  }
}
const keyOf = (v: unknown): string =>
  String((v as { $node: { props: Record<string, unknown> } }).$node.props.natural_key);

const SHARED = "function:batch/run.cpp#main";
const [reader, writer] = ["method:lib/ledger.cpp#Ledger::Read", "method:lib/ledger.cpp#Ledger::Write"];

let s: Store;
beforeAll(async () => {
  s = await testStore();
  await resetDb(s);
  await store.writeTx(s, async (tx) => {
    for (const id of [T, W, DB, DA, C, B])
      await tx.run("MERGE (g:Graph {id: $id}) SET g += $props", {
        id,
        props: { name: id, ontology: id.split("/")[0], scope: [APP] },
      });
  });
  const nodes = [node("anchors", APP, "application", { anchor_type: "application" })];
  const links: Link[] = [];
  const table = (name: string) => nodes.push(node(DB, `table:${name}`, "table", { name }));
  /** A button, the method behind it, and what that method does to the table. */
  const button = (name: string, tableName: string, operations: string[]) => {
    const method = `method:ui/${name}.cpp#Dlg::${name}`;
    nodes.push(
      node(W, `entry_point:${name}`, "entry_point", { kind: "windows_command", control_labels: [name] }),
      node(T, method, "method", { file_path: `ui/${name}.cpp` }),
    );
    links.push(
      link(W, "implements", "code_implements", [T, method], [W, `entry_point:${name}`]),
      link(DA, "depends_on", "embedded_sql", [T, method], [DB, `table:${tableName}`], { operations }),
      link(C, "depends_on", "reaches_data", [W, `entry_point:${name}`], [DB, `table:${tableName}`], {
        operations,
        path: [`entry_point:${name}`, method, `table:${tableName}`],
        hops: 1,
      }),
    );
  };
  const screen = (name: string, buttons: string[]) => {
    nodes.push(node(W, `template:${name}`, "template", { title: `The ${name}`, path: `ui/${name}.rc` }));
    for (const b of buttons)
      links.push(link(W, "depends_on", "navigates", [W, `template:${name}`], [W, `entry_point:${b}`]));
  };
  table("STOCK");
  button("Save", "STOCK", ["update"]);
  button("Cancel", "STOCK", ["select"]);
  button("Orphan", "STOCK", ["select"]);
  screen("item", ["Save", "Cancel"]);
  screen("list", ["Save"]);
  table("BUSY");
  for (let i = 0; i < 1300; i++) button(`Row${i}`, "BUSY", ["select"]);
  for (let i = 0; i < 40; i++)
    screen(
      `busy${i}`,
      Array.from({ length: 60 }, (_, k) => `Row${(i * 30 + k) % 1300}`),
    );

  // Batch jobs on LEDGER: twelve launch run.cpp, which chooses its branch from the job; some have a program of their own.
  table("LEDGER");
  const code = (key: string) => nodes.push(node(T, key, key.split(":")[0] as string));
  const calls = (from: string, to: string) => links.push(link(T, "depends_on", "calls", [T, from], [T, to]));
  const uses = (method: string, operations: string[]) =>
    links.push(link(DA, "depends_on", "embedded_sql", [T, method], [DB, "table:LEDGER"], { operations }));
  for (const k of [SHARED, reader, writer, "function:batch/post.cpp#main", "function:batch/print.cpp#main"]) code(k);
  code("function:batch/mail.cpp#main");
  uses(reader, ["select"]);
  uses(writer, ["update"]);
  calls(SHARED, reader);
  calls(SHARED, writer);
  calls("function:batch/post.cpp#main", writer);
  calls("function:batch/print.cpp#main", reader);
  const reaches = (from: [string, string], path: string[], operations: string[]) =>
    links.push(
      link(C, "depends_on", "reaches_data", from, [DB, "table:LEDGER"], {
        operations,
        path: [from[1], ...path, "table:LEDGER"],
        hops: path.length,
      }),
    );
  const job = (name: string, programs: string[], reached: string[] | null, operations: string[] = []) => {
    const key = `start_point:job:${name}`;
    nodes.push(node(B, key, "start_point", { trigger: "job", path: "batch/jobs.sql" }));
    for (const p of programs) links.push(link(B, "implements", "code_implements", [T, p], [B, key]));
    if (reached !== null) reaches([B, key], reached, operations);
  };
  job("own", ["function:batch/post.cpp#main"], ["function:batch/post.cpp#main", writer], ["update"]);
  job("shared", [SHARED, "function:batch/mail.cpp#main"], [SHARED, writer], ["select", "update"]);
  job("both", [SHARED, "function:batch/print.cpp#main"], [SHARED, writer], ["select", "update"]);
  job("none", [SHARED], [SHARED, writer], ["select", "update"]);
  for (let i = 0; i < 9; i++) job(`other${i}`, [SHARED], null);
  // three jobs launch multi.cpp, too few to be "shared"; two of them have a program of their own as well
  const MULTI = "function:batch/multi.cpp#main";
  const [post, print] = ["function:batch/post2.cpp#main", "function:batch/print2.cpp#main"];
  for (const k of [MULTI, post, print]) code(k);
  calls(MULTI, writer);
  calls(post, writer);
  calls(print, reader);
  job("few", [MULTI], [MULTI, writer], ["update"]);
  job("fewAndWrites", [MULTI, post], [MULTI, writer], ["update"]);
  job("fewAndReads", [MULTI, print], [MULTI, writer], ["update"]);
  // two buttons that ask for a job of the shared program; the second one also reads the table itself
  for (const [name, own] of [
    ["Ask", false],
    ["AskAndRead", true],
  ] as const) {
    const method = `method:ui/${name}.cpp#Dlg::${name}`;
    code(method);
    if (own) calls(method, reader);
    nodes.push(node(W, `entry_point:${name}`, "entry_point", { kind: "windows_command", control_labels: [name] }));
    links.push(link(W, "implements", "code_implements", [T, method], [W, `entry_point:${name}`]));
    reaches(
      [W, `entry_point:${name}`],
      [method, "channel:other:none", "start_point:job:none", SHARED, writer],
      ["select", "update"],
    );
  }
  // two that ask for a job of multi.cpp; the second one also writes the table itself
  for (const [name, own] of [
    ["AskFew", false],
    ["AskFewAndWrite", true],
  ] as const) {
    const method = `method:ui/${name}.cpp#Dlg::${name}`;
    code(method);
    if (own) calls(method, writer);
    nodes.push(node(W, `entry_point:${name}`, "entry_point", { kind: "windows_command", control_labels: [name] }));
    links.push(link(W, "implements", "code_implements", [T, method], [W, `entry_point:${name}`]));
    reaches(
      [W, `entry_point:${name}`],
      [method, "channel:other:few", "start_point:job:few", MULTI, writer],
      ["update"],
    );
  }
  screen("ledger", ["Ask", "AskAndRead", "AskFew", "AskFewAndWrite"]);
  // a button of one form, that only asks for a job of the shared program
  table("ASKED");
  nodes.push(
    node(W, "template:askForm", "template", { title: "Ask" }),
    node(W, "entry_point:Blind", "entry_point", { name: "Blind", label: "Blind", control: "IDC_BLIND" }),
  );
  links.push(
    link(W, "depends_on", "submits_to", [W, "template:askForm"], [W, "entry_point:Blind"]),
    link(C, "depends_on", "reaches_data", [W, "entry_point:Blind"], [DB, "table:ASKED"], {
      operations: ["select"],
      path: ["entry_point:Blind", "start_point:job:none", SHARED, "table:ASKED"],
      hops: 2,
    }),
  );
  await write(s, nodes, links);
});
afterAll(async () => {
  if (s) await resetDb(s);
  await s?.close();
});

describe("view:table_reach", () => {
  it("gives a screen all its buttons, and a button on two screens to both", async () => {
    const rows = (await whole(s, "view:table_reach", "STOCK")).filter((r) => r.layer === "screen");
    expect(rows.map((r) => [keyOf(r.element), r.below])).toEqual([
      ["template:item", ["entry_point:Cancel", "entry_point:Save"]],
      ["template:list", ["entry_point:Save"]],
    ]);
    expect(rows.map((r) => Number(r.total))).toEqual([2, 2]);
  });

  it("is complete beyond one page, screens included", async () => {
    const rows = await whole(s, "view:table_reach", "BUSY");
    const of = (layer: string) => rows.filter((r) => r.layer === layer);
    for (const layer of ["entry", "screen", "access"]) {
      expect(new Set(of(layer).map((r) => keyOf(r.element))).size, layer).toBe(Number(of(layer)[0]?.total));
    }
    expect(of("entry")).toHaveLength(1300);
    expect(of("screen").flatMap((r) => r.below as string[])).toHaveLength(40 * 60);
  });
});

describe("view:table_use", () => {
  it("gives a button once per screen, with the button's label and the screen's title", async () => {
    const rows = await whole(s, "view:table_use", "STOCK");
    expect(rows.map((r) => [r.button, r.screen_title, r.writes, r.confirmed])).toEqual([
      ["Cancel", "The item", false, true],
      ["Orphan", null, false, true],
      ["Save", "The item", true, true],
      ["Save", "The list", true, true],
    ]);
    expect(rows.map((r) => Number(r.total))).toEqual([4, 4, 4, 4]);
  });

  it("confirms a job by a path of its own, never by what a shared program lends to every job", async () => {
    const rows = await whole(s, "view:table_use", "LEDGER");
    const jobs = rows.filter((r) => r.layer === "job");
    expect(
      Object.fromEntries(
        jobs.map((r) => [keyOf(r.element).slice(16), [r.confirmed, r.writes, r.may_write, r.program]]),
      ),
    ).toEqual({
      both: [true, false, true, "function:batch/print.cpp#main"],
      few: [true, true, true, "function:batch/multi.cpp#main"],
      fewAndReads: [true, true, true, "function:batch/multi.cpp#main"],
      fewAndWrites: [true, true, true, "function:batch/multi.cpp#main"],
      none: [false, true, true, null],
      own: [true, true, true, "function:batch/post.cpp#main"],
      shared: [false, true, true, "function:batch/mail.cpp#main"],
    });
    const buttons = rows.filter((r) => r.layer === "action");
    expect(buttons.map((r) => [r.button, r.confirmed, r.writes, r.may_write])).toEqual([
      ["Ask", false, true, true],
      ["AskAndRead", true, false, true],
      ["AskFew", true, true, true],
      ["AskFewAndWrite", true, true, true],
    ]);
  });

  it("keeps what goes through a program common to a few jobs, and says how many unless a path of its own does the same", async () => {
    const rows = await whole(s, "view:table_use", "LEDGER");
    const said = rows.filter((r) => r.launchers !== null);
    expect(said.map((r) => [r.layer === "job" ? keyOf(r.element) : r.button, Number(r.launchers)]).sort()).toEqual([
      ["AskFew", 3],
      ["start_point:job:few", 3],
      ["start_point:job:fewAndReads", 3],
    ]);
    expect(said.every((r) => r.confirmed)).toBe(true);
  });

  it("is complete beyond one page", async () => {
    const rows = await whole(s, "view:table_use", "BUSY");
    expect(rows).toHaveLength(Number(rows[0]?.total));
    expect(rows.filter((r) => r.screen !== null)).toHaveLength(40 * 60);
    expect(new Set(rows.map((r) => keyOf(r.element))).size).toBe(1300);
  });
});

describe("view:screen_reach", () => {
  const FIELDS = ["confirmed", "operations", "writes", "may_write", "launchers", "program", "through", "code", "level"];
  const idOf = (v: unknown): string => String((v as { $node: { props: Record<string, unknown> } }).$node.props.id);
  const said = (r: Record<string, unknown>): string => JSON.stringify(FIELDS.map((f) => r[f]));
  const reach = async (subject: string | null): Promise<Record<string, unknown>[]> => {
    const bounds = { timeoutMs: 10_000, skip: 0, take: 20_000 };
    const r = await storeViewExecutor(s).run(cypherOf("view:screen_reach"), { application: APP, subject }, bounds);
    return r.rows.map((row) => Object.fromEntries(r.columns.map((c, i) => [c, row[i]])));
  };

  it("says of every screen, job and entry point what the change view says of the tables, no more and no less", async () => {
    const choices = await reach(null);
    const here = new Map<string, string>();
    for (const c of choices) {
      const subject = idOf(c.element);
      const rows = await reach(subject);
      expect(new Set(rows.map((r) => keyOf(r.data))).size, keyOf(c.element)).toBe(c.count);
      for (const r of rows) here.set([subject, idOf(r.element), keyOf(r.data)].join(" "), said(r));
    }
    const there = new Map<string, string>();
    for (const table of ["STOCK", "BUSY", "LEDGER", "ASKED"])
      for (const r of await whole(s, "view:table_use", table))
        there.set([idOf(r.screen ?? r.element), idOf(r.element), `table:${table}`].join(" "), said(r));
    expect(there.size).toBeGreaterThan(1000);
    expect([...here].sort()).toEqual([...there].sort());
  });

  it("offers an entry point only when no screen leads to it", async () => {
    const keys = (await reach(null)).map((r) => keyOf(r.element));
    expect(keys).toContain("entry_point:Orphan");
    expect(keys).not.toContain("entry_point:Save");
    expect(keys).toContain("template:item");
  });
});

describe("the map and the thread, against the change view", () => {
  const run = async (view: string, parameters: Record<string, unknown>) => {
    const page = await storeViewExecutor(s).run(cypherOf(view), parameters, { timeoutMs: 10_000, skip: 0, take: 1000 });
    return page.rows.map((r) => Object.fromEntries(page.columns.map((c, i) => [c, r[i]])));
  };
  const threadOf = (graph: string, key: string, steps = 1, certainty: string | null = null) =>
    run("view:map_thread", { graph, key, steps, certainty, hidden: null });
  const keysOf = (rows: Record<string, unknown>[], shared: boolean) =>
    rows
      .filter((r) => r.link === "reaches_data" && (r.level === "shared") === shared)
      .flatMap((r) => (r.items as unknown[][]).map((i) => String(i[0])))
      .sort();
  const verdicts = async () => {
    const rows = await whole(s, "view:table_use", "LEDGER");
    const of = (confirmed: boolean) =>
      [...new Set(rows.filter((r) => r.confirmed === confirmed).map((r) => keyOf(r.element)))].sort();
    return { sure: of(true), shared: of(false) };
  };

  it("sets apart in the thread of a table exactly what the change view does not count", async () => {
    const { sure, shared } = await verdicts();
    expect(shared).toEqual(["entry_point:Ask", "start_point:job:none", "start_point:job:shared"]);
    const rows = await threadOf(DB, "table:LEDGER");
    expect(keysOf(rows, false)).toEqual(sure);
    expect(keysOf(rows, true)).toEqual(shared);
    expect(keysOf(await threadOf(DB, "table:LEDGER", 1, "sure"), true)).toEqual([]);
    expect(keysOf(await threadOf(DB, "table:LEDGER", 1, "hypothesis"), true)).toEqual(shared);
  });

  it("gives the links of the map the same verdict", async () => {
    const { sure, shared } = await verdicts();
    const rows = await run("view:map_links", { graph: C, links: null });
    const ends = (level: boolean) =>
      rows
        .filter((r) => r.link === "reaches_data" && (r.level === "shared") === level)
        .flatMap((r) => r.items as [string, [string, number][]][])
        .filter(([, to]) => to.some(([k]) => k === "table:LEDGER"))
        .map(([from]) => from)
        .sort();
    expect(ends(false)).toEqual(sure);
    expect(ends(true)).toEqual(shared);
  });

  it("proves nothing beyond a shared program for the jobs that launch it, either way", async () => {
    const far = (rows: Record<string, unknown>[], side: string, type: string) =>
      rows
        .filter((r) => r.side === side && Number(r.step) === 2 && r.type === type)
        .map((r) => [r.level, Number(r.total)]);
    // two of the jobs behind this method have a program of their own; the others only launch the shared one
    const method = await threadOf(T, reader, 2);
    expect(far(method, "into", "start_point")).toEqual([
      ["shared", 11],
      [null, 2],
    ]);
    // the shared program is known to be launched, what it calls is not known to be done for this job
    const job = await threadOf(B, "start_point:job:none", 2);
    expect(job.filter((r) => r.step === 1 && r.link === "code_implements").map((r) => [r.level, r.total])).toEqual([
      ["asserted", 1],
    ]);
    expect(far(job, "out", "method")).toEqual([["shared", 2]]);
    // from the program itself, both its jobs and what it calls are sure
    const program = await threadOf(T, SHARED);
    expect(program.filter((r) => r.level === "shared")).toEqual([]);
    const rows = await run("view:map_links", { graph: B, links: null });
    expect(rows.filter((r) => String(r.level).endsWith(" shared")).map((r) => [r.link, r.level])).toEqual([
      ["code_implements", "asserted shared"],
    ]);
  });

  it("leaves them out of the links of a member", async () => {
    const rows = await run("view:map_members", { graph: W, elements: "template:askForm" });
    expect(rows.flatMap((r) => r.items as unknown[][]).map((i) => [i[1], Number(i[5])])).toEqual([["Blind", 0]]);
  });
});
