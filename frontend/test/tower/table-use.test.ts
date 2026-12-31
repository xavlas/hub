// « Par domaine » (VIEWS-BRIEF 8.4), its pure part: which row a screen or a job falls in, what is counted and what is
// only named, and the sentence above the rows.
import type { ViewCell, ViewElementRef } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { changeLayers, confirmedRows, readReachRows } from "../../src/tower/views/change/layers.ts";
import {
  actWords,
  barLabel,
  certaintyOf,
  citedBy,
  headline,
  JOB,
  readTableUse,
  screenLine,
  sum,
  type TableUse,
} from "../../src/tower/views/change/use.ts";
import { nodeRef } from "./fake-tower.ts";
import { action, folder, job, largeUse, USE, withTotal } from "./table-use-rows.ts";

const COMPONENTS = Array.from({ length: 14 }, (_, i) => ({
  name: `Domain ${i + 1}`,
  paths: [folder(i + 1)],
}));
function read(rows: ViewCell[][], components: Parameters<typeof readTableUse>[1] = COMPONENTS, truncated = false) {
  const use = readTableUse({ columns: USE, rows, truncated }, components);
  if (use === null) throw new Error("the fixture has the columns of view:table_use");
  return use;
}
const said = (use: TableUse) =>
  headline(use, "STOCK")
    .map((p) => p.text)
    .join(" ");

describe("an absence", () => {
  const row = (side: string, step: number, link: string, type: string) => ({ side, step, link, type });

  it("is what the hub sees, and says when code of the database names the table", () => {
    const readers = read([job({ id: "J", domain: 1 })]);
    expect(headline(readers, "STOCK", true).map((p) => p.text)).toEqual([
      "Le hub ne voit aucun traitement écrire dans STOCK.",
      "Du code de la base la cite : à vérifier.",
      "1 traitement peut la lire.",
    ]);
    const writers = read([job({ id: "J", domain: 1, writes: true })]);
    expect(headline(writers, "STOCK", true).map((p) => p.text)).toHaveLength(1);
  });

  it("counts a procedure, a function, a package or a trigger that names it, nothing else", () => {
    for (const type of ["procedure", "function", "package", "trigger"])
      expect(citedBy([row("into", 1, "references", type)])).toBe(true);
    expect(citedBy([row("into", 1, "references", "view"), row("into", 1, "column_references", "table")])).toBe(false);
    expect(citedBy([row("out", 1, "references", "procedure"), row("into", 2, "references", "procedure")])).toBe(false);
  });
});

describe("a job", () => {
  const use = read([
    job({ id: "OWN", domain: 2, writes: true }),
    job({ id: "BOTH", domain: 3, mayWrite: true }),
    job({ id: "SHARED", domain: 4, confirmed: false }),
    job({ id: "NONE" }),
  ]);

  it("is in the component of its own program, shared or not beside it", () => {
    expect(use.rows.map((r) => [r.domain, r.jobs.map((j) => j.sub)])).toEqual([
      ["Domain 2", ["OWN"]],
      ["Domain 3", ["BOTH"]],
    ]);
  });

  it("reached only through a shared program is named apart and counted nowhere else", () => {
    expect(use.doubtful.jobs.map((j) => [j.sub, j.domain])).toEqual([
      ["NONE", null],
      ["SHARED", "Domain 4"],
    ]);
    expect(sum(use, "jobs")).toBe(2);
    expect(said(use)).toBe(
      "1 traitement peut écrire dans STOCK, dans 1 des 2 domaines concernés. 1 autre traitement peut la lire.",
    );
  });

  it("does not write because a shared program might", () => {
    const both = use.rows[1]?.jobs[0];
    expect(both?.writes).toBe(false);
    expect(both?.acts[0]?.mayWrite).toBe(true);
  });

  it("without a component is in one last row, whatever it writes", () => {
    const rows = read([
      ["job", ...job({ id: "LOST", writes: true, confirmed: true }).slice(1)],
      job({ id: "A", domain: 1 }),
    ]).rows;
    expect(rows.map((r) => r.domain)).toEqual(["Domain 1", null]);
  });
});

describe("a screen", () => {
  it("is counted once whatever its buttons, and writes when one confirmed button does", () => {
    const use = read([
      action({ id: "a", screen: "Entry", title: "Stock entry", writes: true }),
      action({ id: "b", screen: "Entry", title: "Stock entry", button: "Close" }),
      action({ id: "c", screen: "Entry", title: "Stock entry", button: "Print", confirmed: false }),
    ]);
    const s = use.rows[0]?.left[0];
    expect(sum(use, "left")).toBe(1);
    expect(s?.title).toBe("Stock entry");
    expect(s && screenLine(s, use.offered)).toBe("2 actions, 1 peut écrire");
    expect(s?.acts.map((a) => [a.label, actWords(a)])).toEqual([
      ["Save", { word: "peut écrire", doubt: false }],
      ["Close", { word: "peut lire", doubt: false }],
      ["Print", { word: "peut lire", doubt: true }],
    ]);
  });

  it("without a title says so, with its class; a button without a caption never shows its method", () => {
    const use = read([action({ id: "a", screen: "Entry", button: null })]);
    const s = use.rows[0]?.left[0];
    expect([s?.title, s?.sub]).toEqual(["Écran sans titre", "EntryDlg"]);
    expect([s?.acts[0]?.label, s?.acts[0]?.id]).toEqual(["Action sans libellé", "ID_RUN"]);
  });

  it("whose every button needs a shared program is named apart", () => {
    const use = read([action({ id: "a", screen: "Entry", confirmed: false }), job({ id: "J", domain: 1 })]);
    expect(sum(use, "left")).toBe(0);
    expect(use.doubtful.left).toHaveLength(1);
    expect(said(use)).toBe("Le hub ne voit aucun traitement écrire dans STOCK. 1 traitement peut la lire.");
  });

  it("leaves apart the buttons no screen leads to", () => {
    const use = read([
      action({ id: "a", screen: "Entry" }),
      action({ id: "b" }),
      action({ id: "c", confirmed: false }),
      action({ id: "d", confirmed: false }),
    ]);
    // confirmed or not, none is lost
    expect([use.loose.length, use.doubtful.loose.length]).toEqual([1, 2]);
    expect(sum(use, "left")).toBe(1);
  });
});

describe("the rows", () => {
  it("are sorted by writers, then by all they count", () => {
    const use = read([
      ...[1, 2, 3].map((i) => job({ id: `R${i}`, domain: 5 })),
      job({ id: "W", domain: 6, writes: true }),
      job({ id: "R", domain: 7 }),
    ]);
    expect(use.rows.map((r) => r.domain)).toEqual(["Domain 6", "Domain 5", "Domain 7"]);
  });

  it("keep every number of a large table equal to the sum of its rows", () => {
    const use = read(largeUse());
    expect([sum(use, "left"), sum(use, "jobs")]).toEqual([180, 150]);
    expect([use.doubtful.left.length, use.doubtful.jobs.length]).toEqual([80, 150]);
    expect(use.doubtful.jobs.filter((j) => j.domain === null)).toHaveLength(100);
    expect(use.cut).toBe(false);
  });
});

describe("the sentence", () => {
  it("has a proper singular, and names no kind of access the application does not have", () => {
    expect(said(read([job({ id: "J", domain: 1, writes: true })]))).toBe("1 traitement peut écrire dans STOCK.");
  });

  it("speaks of requests when the application has no screen, and of applications by their part", () => {
    const use = read([action({ id: "/stock/save", kind: "http", button: null, writes: true })], null);
    expect(said(use)).toBe("1 requête peut écrire dans STOCK.");
    expect(use.rows[0]?.domain).toBe("depot");
    expect(use.rows[0]?.left[0]?.title).toContain("ID_RUN");
  });

  it("never states a zero on a list the hub cut", () => {
    expect(said(read(withTotal([job({ id: "J", domain: 1 })], 9)))).toBe(
      "Dans ce qu'il a rendu, le hub ne voit aucun traitement écrire dans STOCK. Au moins 1 traitement peut la lire.",
    );
    expect(said(read([job({ id: "J", domain: 1, writes: true })], COMPONENTS, true))).toMatch(/^Au moins 1 traitement/);
  });

  it("labels a bar in words", () => {
    expect([
      barLabel(17, 3, JOB),
      barLabel(4, 1, JOB),
      barLabel(2, 2, JOB),
      barLabel(1, 1, JOB),
      barLabel(5, 0, JOB),
      barLabel(0, 0, JOB),
    ]).toEqual([
      "17, dont 3 peuvent écrire",
      "4, dont 1 peut écrire",
      "2, tous peuvent écrire",
      "1, peut écrire",
      "5",
      "",
    ]);
  });
});

it("is not read when a column is missing", () => {
  expect(readTableUse({ columns: ["layer", "element"], rows: [] }, null)).toBeNull();
});

describe("the technical drawing", () => {
  it("counts the same: without what only a shared program leads to the table", () => {
    const use = [
      job({ id: "OWN", domain: 1 }),
      job({ id: "SHARED" }),
      action({ id: "a", screen: "S" }),
      action({ id: "b", screen: "T", confirmed: false }),
    ];
    const columns = ["layer", "element", "file", "part", "below", "hops", "operations", "writes", "level", "total"];
    const entry = (e: ViewCell, writes: boolean): ViewCell[] => [
      "entry",
      e,
      null,
      "depot",
      null,
      2,
      ["update"],
      writes,
      "asserted",
      4,
    ];
    const at = (r: ViewCell[] | undefined) => r?.[1] as ViewCell;
    const screenRow = (id: string, of: string): ViewCell[] => [
      "screen",
      nodeRef("screen", `screen:${id}`, id),
      null,
      "depot",
      [`entry_point:${of}`],
      3,
      null,
      null,
      "asserted",
      2,
    ];
    const rows = readReachRows({
      columns,
      rows: [...use.map((r) => entry(at(r), true)), screenRow("S", "a"), screenRow("T", "b")],
    });
    if (rows === null) throw new Error("the fixture has the columns of view:table_reach");
    const sure = confirmedRows(rows, certaintyOf({ columns: USE, rows: use }));
    expect([sure.doubtful.jobs.length, sure.doubtful.entries.length, sure.doubtful.screens]).toEqual([1, 1, ["T"]]);
    const layers = changeLayers(sure.rows, COMPONENTS, "STOCK", false);
    expect([layers.jobs.length, layers.requests.length, layers.screens.length]).toEqual([1, 1, 1]);
    // the view's link says it writes, through the shared program; its own code only reads
    expect(layers.jobs[0]?.writes).toBe(false);
    expect(layers.cut.size).toBe(0);
  });
});

describe("a job that only asks for another one", () => {
  it("names the job it asks for, or its code when that one is not in the rows", () => {
    const use = read([
      job({ id: "FIRST", domain: 2, through: "SECOND" }),
      job({ id: "SECOND", domain: 3, label: "SECOND (Month-end closing)" }),
      job({ id: "THIRD", domain: 4, through: "batch/night.sql#ELSEWHERE" }),
    ]);
    const through = Object.fromEntries(use.rows.flatMap((r) => r.jobs).map((j) => [j.key, j.through]));
    expect(through).toEqual({
      "start_point:job:FIRST": "Month-end closing",
      "start_point:job:SECOND": null,
      "start_point:job:THIRD": "ELSEWHERE",
    });
  });
});

describe("a program common to a few jobs", () => {
  const five = { launchers: 5 };
  it("stays counted, and the sentence says how many are to be confirmed", () => {
    const rows = [
      action({ id: "a", screen: "Entry", writes: true }),
      job({ id: "OWN", domain: 1, writes: true }),
      job({ id: "A", domain: 1, writes: true, ...five }),
      job({ id: "B", domain: 1, writes: true, ...five }),
      job({ id: "C", domain: 1, ...five }),
      job({ id: "D", domain: 1 }),
    ];
    expect(said(read(rows))).toBe(
      "1 écran et 3 traitements peuvent écrire dans STOCK, dont 2 traitements à confirmer. " +
        "2 autres traitements peuvent la lire, dont 1 traitement à confirmer.",
    );
  });

  it("words one, all, and both kinds", () => {
    expect(said(read([job({ id: "A", domain: 1, writes: true, ...five })]))).toBe(
      "1 traitement peut écrire dans STOCK, à confirmer.",
    );
    expect(said(read([1, 2].map((i) => job({ id: `A${i}`, domain: 1, ...five }))))).toBe(
      "Le hub ne voit aucun traitement écrire dans STOCK. 2 traitements peuvent la lire, tous à confirmer.",
    );
    const both = [
      action({ id: "a", screen: "Entry", writes: true, ...five }),
      action({ id: "b", screen: "Other", writes: true }),
      job({ id: "A", domain: 1, writes: true, ...five }),
    ];
    expect(said(read(both))).toContain(", dont 1 écran et 1 traitement à confirmer.");
  });

  it("does not make a screen doubtful when one of its buttons does the same for certain", () => {
    const of = (rows: ViewCell[][]) => read(rows).rows.flatMap((r) => r.left)[0]?.launchers;
    const write = action({ id: "a", screen: "Entry", writes: true, ...five });
    expect(of([write, action({ id: "b", screen: "Entry", writes: true })])).toBeNull();
    // the other one only reads: that the screen writes is still to be confirmed
    expect(of([write, action({ id: "b", screen: "Entry" })])).toBe(5);
    expect(of([action({ id: "a", screen: "Entry", ...five }), action({ id: "b", screen: "Entry" })])).toBeNull();
  });

  it("is said in the technical drawing too", () => {
    const use = [job({ id: "A", domain: 1, writes: true, ...five }), job({ id: "OWN", domain: 1, writes: true })];
    const rows = use.map((r) => ({
      layer: "entry" as const,
      element: r[1] as ViewElementRef,
      file: null,
      part: null,
      below: null,
      hops: 2,
      operations: null,
      writes: true,
      level: "asserted",
    }));
    const { jobs, figures } = changeLayers(
      confirmedRows(rows, certaintyOf({ columns: USE, rows: use })).rows,
      COMPONENTS,
      "STOCK",
    );
    expect(jobs.map((j) => j.launchers).sort()).toEqual([5, null]);
    expect([figures.jobWriters, figures.unsureJobWriters]).toEqual([2, 1]);
  });
});
