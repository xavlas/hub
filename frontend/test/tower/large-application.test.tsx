// One very large application of twenty declared components: what the three screens that read them
// show while it is read, when the hub refuses it (a timeout) and once it answers. A refusal is never drawn as an
// application without components, and a wait is never written as an error or a zero.
import type { ViewCell } from "@kanopai/server/contract";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeMcp, FakeToolError, startFakeMcp } from "../fake-mcp.ts";
import { connectTo, renderApp } from "../render.tsx";
import { fakeTower, hubGraph, nodeRef } from "./fake-tower.ts";
import { action, job, largeUse, USE, withTotal } from "./table-use-rows.ts";

const COMPONENTS = Array.from({ length: 20 }, (_, i) => `Domain ${String(i + 1).padStart(2, "0")}`);
const MAP = ["source", "target", "label", "count", "kind", "link", "level"];
const COMPONENT_ROWS: ViewCell[][] = [
  ...COMPONENTS.map((c, i): ViewCell[] => [c, null, c, 90, "libs", null, null, [`libs/d${i + 1}`], null]),
  ...COMPONENTS.slice(1).map((c, i): ViewCell[] => [
    c,
    COMPONENTS[i] as string,
    "code",
    40 + i,
    "depends_on",
    "code",
    "asserted",
    null,
    null,
  ]),
];
/** The same components, each linked both ways with every other. */
const TANGLED_ROWS: ViewCell[][] = [
  ...COMPONENT_ROWS.filter((r) => r[5] === null),
  ...COMPONENTS.flatMap((a, i) =>
    COMPONENTS.flatMap((b, j): ViewCell[][] =>
      a === b ? [] : [[a, b, "code", 10 + ((i * 7 + j * 3) % 40), "depends_on", "code", "asserted", null, null]],
    ),
  ),
];

const GRAPH = "technical/depot";
const method = (d: number, cls: string, name: string) => `method:libs/d${d}/${cls}.cpp#${cls}::${name}`;
const ENTRY = "entry_point:ANY:/libs/d1/StockDlg.cpp#StockDlg/BTN_SAVE";
const ref = (key: string, type = "method") => nodeRef(type, key, key.split("#")[1] ?? key, GRAPH);

/** Calls from the entry's method into classes spread over the components. */
const sequenceRows = (n: number): ViewCell[][] =>
  [
    [[], 0, ref(ENTRY, "entry_point"), ref(method(1, "StockDlg", "OnSave")), "code_implements"],
    ...Array.from({ length: n - 1 }, (_, i): ViewCell[] => [
      [i + 1],
      1,
      ref(method(1, "StockDlg", "OnSave")),
      ref(method((i % 16) + 2, `Class${i}`, "Run")),
      "calls",
    ]),
  ].map((r, i) => [...r, "depot", "depot", null, null, null, i, 1, null, "asserted"]);
const SEQUENCE = [
  "order_key",
  "depth",
  "caller",
  "callee",
  "link",
  "caller_part",
  "callee_part",
  "caller_file",
  "callee_file",
  "callee_handler",
  "line",
  "sites",
  "services",
  "level",
];

let hub: FakeMcp;
let asked: string[];
/**
 * What the read of the components does (view:part_components, or the card of the application): answers, is refused
 * after its time limit, or has not answered yet.
 */
let mode: "answer" | "refuse" | "wait";
let release: () => void;
let componentRows: ViewCell[][];
let sequence: ViewCell[][];
let reach: ViewCell[][];
let use: ViewCell[][];
/** What view:table_use does. */
let useMode: "answer" | "refuse" | "wait";
/** The rows of view:table_reach a page holds, and the cursor of each page asked. */
let reachPages: (string | null)[];

const REACH = ["layer", "element", "file", "part", "below", "hops", "operations", "writes", "level", "total"];
const access: ViewCell[] = [
  "access",
  ref(method(3, "StockRow", "Save")),
  null,
  "depot",
  null,
  1,
  ["update"],
  true,
  "asserted",
  1,
];
/** `n` entry points reaching the table, the batch jobs last as in the view's own order. */
const entryRows = (requests: number, jobs: number, total = requests + jobs): ViewCell[][] => [
  ...Array.from({ length: requests }, (_, i): ViewCell[] => [
    "entry",
    nodeRef(
      "entry_point",
      `entry_point:/depot/${i}`,
      `Open the stock movement ${i} (StockMovementEntryDialog::OnButtonOpenMovement${i})`,
    ),
    null,
    "depot",
    method(3, "StockRow", "Save"),
    2,
    ["select"],
    false,
    "asserted",
    total,
  ]),
  ...Array.from({ length: jobs }, (_, i): ViewCell[] => [
    "entry",
    nodeRef("start_point", `start_point:job:night#${i}`, `NIGHT_${i}`),
    null,
    "depot",
    `function:batch/night${i}.cpp#main`,
    3,
    ["update"],
    true,
    "asserted",
    total,
  ]),
];

async function answerComponents() {
  if (mode === "refuse")
    throw new FakeToolError("LIMIT_EXCEEDED", "the view ran longer than 10000 ms", { refusal: "timeout" });
  if (mode === "wait")
    await new Promise<void>((r) => {
      release = r;
    });
}

/** The card of the application in the landscape, for a screen that needs no link between its components. */
async function getElement(a: Record<string, unknown>) {
  asked.push(`card ${(a.ref as { key: string }).key}`);
  await answerComponents();
  return { attributes: { components: COMPONENTS.map((c, i) => `${c}||libs/d${i + 1}`) } };
}

async function runView(a: Record<string, unknown>) {
  const view = String(a.view);
  asked.push(view);
  const page = (columns: string[], rows: ViewCell[][]) => ({
    view: { key: view },
    columns,
    rows,
    truncated: false,
    next_cursor: null,
    elapsed_ms: 1,
  });
  switch (view) {
    case "view:parts_map":
      return page(MAP, [["depot", null, "Depot", 0, "server", null, null]]);
    case "view:part_components":
      await answerComponents();
      return page([...MAP, "paths", "document"], componentRows);
    case "view:parts_status":
      return page(["part", "kind", "technologies", "gaps"], [["depot", "server", ["cpp"], 9]]);
    case "view:part_types":
      return page(
        ["graph", "key", "name", "kind", "file", "line", "members", "used_by"],
        [[GRAPH, "class:libs/d1/BaseText.h#BaseText", "BaseText", "class", "libs/d1/BaseText.h", 1, 2, 500]],
      );
    case "view:sequence_entries":
      return page(
        ["entry", "part", "remote", "methods", "areas"],
        [[nodeRef("entry_point", ENTRY, "Save (StockDialog::OnSave)"), "depot", 0, 900, []]],
      );
    case "view:code_sequence":
      return page(SEQUENCE, sequence);
    case "view:tables_reached":
      return page(["data", "name", "entries", "code"], [[nodeRef("table", "table:STOCK", "STOCK"), "STOCK", 1, 1]]);
    case "view:table_use":
    case "view:table_reach": {
      const cursor = typeof a.cursor === "string" ? a.cursor : null;
      if (view === "view:table_use") {
        if (useMode === "refuse")
          throw new FakeToolError("LIMIT_EXCEEDED", "the view ran longer than 10000 ms", { refusal: "timeout" });
        if (useMode === "wait")
          await new Promise<void>((r) => {
            release = r;
          });
      } else reachPages.push(cursor);
      const all = view === "view:table_use" ? use : reach;
      const from = Number(cursor ?? 0);
      const to = from + Number(a.limit);
      const more = to < all.length;
      return {
        ...page(view === "view:table_use" ? USE : REACH, all.slice(from, to)),
        truncated: more,
        next_cursor: more ? String(to) : null,
      };
    }
    case "view:map_thread":
      return page(["side", "step", "link", "type"], [["into", 1, "references", "procedure"]]);
    default:
      return page(["x"], []);
  }
}

beforeEach(async () => {
  asked = [];
  componentRows = COMPONENT_ROWS;
  mode = "answer";
  release = () => {};
  sequence = sequenceRows(20);
  reach = [access];
  use = [action({ id: "a", screen: "Entry", title: "Stock entry", writes: true })];
  useMode = "answer";
  reachPages = [];
  const tower = fakeTower();
  tower.state.hub.parts_read_in_part = [];
  tower.state.hub.graphs.push(hubGraph("database/depot", "database"));
  hub = await startFakeMcp({ http: tower.http, tools: { run_view: runView, get_element: getElement } });
  connectTo(hub);
});
afterEach(async () => {
  release();
  vi.useRealTimers();
  await hub.close();
});

const SCREENS = [
  ["Qui appelle qui", "/vues/appels", "view:part_components"],
  ["Séquence d'un parcours", "/vues/parcours", "view:part_components"],
  ["Ce qu'un changement touche", "/vues/changement", "card part:depot"],
] as const;

// each test mounts the whole tower and reads it through the network: more than five seconds on a loaded machine
vi.setConfig({ testTimeout: 20_000 });

describe("the components of a very large application", () => {
  it.each(SCREENS)("%s says that they are being read, not that there is an error", async (_, path, read) => {
    mode = "wait";
    renderApp(path);
    await waitFor(() => expect(asked).toContain(read));
    expect(await screen.findByText("Lecture des composants…")).toBeInTheDocument();
    expect(screen.queryByText(/ne rend pas les colonnes/)).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    release();
    await waitFor(() => expect(screen.queryByText("Lecture des composants…")).toBeNull());
  });

  it.each(SCREENS)("%s shows a refusal with a retry, then the components", async (_, path) => {
    const user = userEvent.setup();
    mode = "refuse";
    renderApp(path);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Le hub a dépassé le temps accordé à cette lecture.");
    // nothing read as « an application without components »: neither its types nor the calls between applications
    expect(asked).not.toContain("view:part_types");
    expect(asked).not.toContain("view:remote_sequence");
    mode = "answer";
    await user.click(within(alert).getByRole("button", { name: "Réessayer" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect((await screen.findAllByText(/Domain \d\d/)).length).toBeGreaterThan(0);
  });

  it("draws the twenty components in « Qui appelle qui »", async () => {
    renderApp("/vues/appels");
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("20 composants"));
  });

  it("draws every link of the chosen component only, never all of them at once, whatever the address asks", async () => {
    const user = userEvent.setup();
    componentRows = TANGLED_ROWS;
    renderApp("/vues/appels?liens=tous");
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("20 composants"));
    expect(screen.queryByRole("group", { name: "Liens" })).toBeNull();
    expect(screen.getByText(/Choisissez un composant pour voir tous ses liens/)).toBeInTheDocument();
    const drawn = () => document.querySelectorAll("[data-edge]").length;
    const atRest = drawn();
    await user.click(screen.getByRole("button", { name: `${COMPONENTS[5]}, composant` }));
    expect(drawn()).toBeGreaterThan(atRest);
  });
});

describe("a sequence cut at the view's row limit", () => {
  it("says so beside its counts, which become minimums", async () => {
    sequence = sequenceRows(1000);
    renderApp("/vues/parcours");
    expect(await screen.findByRole("note")).toHaveTextContent("Parcours coupé : le hub en a rendu les 1000 premières");
    expect(screen.getByText("1000+")).toBeInTheDocument();
    expect(asked).toContain("view:code_sequence");
  });

  it("says nothing when it is whole", async () => {
    renderApp("/vues/parcours");
    expect(await screen.findByText("services")).toBeInTheDocument();
    expect(screen.queryByRole("note")).toBeNull();
  });
});

describe("a journey that starts on a button", () => {
  it("is named by the button's caption, and asks its entry points without waiting for the components", async () => {
    mode = "wait";
    renderApp("/vues/parcours");
    await waitFor(() => expect(asked).toContain("view:part_components"));
    await waitFor(() => expect(asked).toContain("view:sequence_entries"));
    release();
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Save"));
    expect(screen.getByText("« Save »")).toBeInTheDocument();
  });
});

describe("a table reached by more entry points than one page holds", () => {
  it("counts every request and every job, read page after page", async () => {
    reach = [access, ...entryRows(1200, 250)];
    renderApp("/vues/changement?vue=schema");
    expect(await screen.findByText("1200")).toBeInTheDocument();
    expect(screen.getByText("Traitements · 250")).toBeInTheDocument();
    expect(reachPages).toEqual([null, "1000"]);
    expect(screen.queryByRole("note")).toBeNull();
    // the drawing keeps what fits and opens the rest as a list; a job starting a program keeps its own name
    expect(screen.getByRole("button", { name: "NIGHT_0" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "NIGHT_249" })).toBeNull();
  });

  it("never writes a zero for a list the hub cut", async () => {
    reach = [access, ...entryRows(700, 0, 950)];
    renderApp("/vues/changement?vue=schema");
    expect(await screen.findByRole("note")).toHaveTextContent("Liste coupée");
    expect(screen.getByText("700+")).toBeInTheDocument();
    expect(screen.getByText("Traitements · ?")).toBeInTheDocument();
    expect(screen.queryByText("aucun traitement vu")).toBeNull();
  });
});

describe("« Par domaine »", () => {
  const PAGE = "/vues/changement";
  const headline = () => document.querySelector("[data-headline]")?.textContent?.trim();
  const rows = () =>
    [...document.querySelectorAll("button[aria-expanded][aria-label^='Domain ']")].map((b) =>
      b.getAttribute("aria-label"),
    );

  it("counts what is confirmed only, page after page, and names the rest in a closed group", async () => {
    const user = userEvent.setup();
    use = largeUse();
    renderApp(PAGE);
    expect(await screen.findByText("180 écrans")).toBeInTheDocument();
    expect(screen.getByText("150 traitements")).toBeInTheDocument();
    expect(headline()).toMatch(
      /^60 écrans et 60 traitements peuvent écrire dans STOCK, dont 6 écrans et 9 traitements à confirmer, dans .* domaines concernés\./,
    );
    expect(headline()).toMatch(
      /120 autres écrans et 90 autres traitements peuvent la lire, dont 11 écrans et 13 traitements à confirmer\.$/,
    );
    // why « peuvent », once on the screen
    expect(screen.getAllByText(/Le hub suit les appels du code, pas les conditions/)).toHaveLength(1);
    // the drawing's own reading is not asked for here
    expect(asked).not.toContain("view:table_reach");
    // nor the count of every link between the components, long to compute and not shown here
    expect(asked).not.toContain("view:part_components");
    const group = screen.getByRole("button", { name: /Seulement par un programme partagé, à confirmer/ });
    expect(group).toHaveTextContent("80 écrans, 150 traitements");
    expect(group).toHaveAttribute("aria-expanded", "false");
    await user.click(group);
    expect(screen.getByRole("button", { name: "+ 142 autres" })).toBeInTheDocument();
  });

  it("opens one row at a time, from the keyboard, eight names at first, then a sheet Escape closes", async () => {
    const user = userEvent.setup();
    use = withTotal([
      ...Array.from({ length: 11 }, (_, i) => job({ id: `J${i}`, domain: 1, writes: i === 10 })),
      action({ id: "a", screen: "Entry", title: "Stock entry", domain: 1, writes: true, level: "hypothesis" }),
      job({ id: "K", domain: 2, through: "J3" }),
    ]);
    renderApp(PAGE);
    const first = await screen.findByRole("button", { name: /^Domain 01 : / });
    first.focus();
    await user.keyboard("{Enter}");
    expect(first).toHaveAttribute("aria-expanded", "true");
    const jobs = within(screen.getByRole("region", { name: "Traitements" }));
    expect(jobs.getAllByRole("button")[0]).toHaveTextContent("Nightly run J10");
    expect(jobs.getAllByRole("button")).toHaveLength(9);
    await user.click(jobs.getByRole("button", { name: "+ 3 autres" }));
    expect(jobs.getAllByRole("button")).toHaveLength(11);

    await user.click(screen.getByRole("button", { name: /Stock entry/ }));
    const sheet = within(screen.getByRole("complementary", { name: "Fiche de l'élément choisi" }));
    expect(sheet.getByText("Domaine : Domain 01")).toBeInTheDocument();
    // once in sight, once in the closed part for developers
    expect(sheet.getAllByText("Save")).toHaveLength(2);
    expect(sheet.getByText("· à confirmer")).toBeInTheDocument();
    expect(sheet.getByText("Pour le développeur").closest("details")).not.toHaveAttribute("open");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "Fiche de l'élément choisi" })).toBeNull();

    await user.click(screen.getByRole("button", { name: /^Domain 02 : / }));
    expect(first).toHaveAttribute("aria-expanded", "false");
    await user.click(screen.getByRole("button", { name: /Nightly run K/ }));
    expect(screen.getByText("Par un traitement qu'il demande : Nightly run J3.")).toBeInTheDocument();
  });

  it("shows only what writes on demand", async () => {
    const user = userEvent.setup();
    use = withTotal([
      job({ id: "W", domain: 1, writes: true }),
      job({ id: "R", domain: 1 }),
      job({ id: "S", domain: 2 }),
    ]);
    renderApp(PAGE);
    await screen.findByText("3 traitements");
    expect(rows()).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Ce qui peut écrire" }));
    expect(screen.getByText("1 traitement qui peut écrire")).toBeInTheDocument();
    expect(rows()).toEqual(["Domain 01 : 1 peut écrire (traitements)"]);
  });

  it("leads to the technical drawing and back, on the same confirmed numbers", async () => {
    const user = userEvent.setup();
    const [own, shared] = [job({ id: "OWN", domain: 1 }), job({ id: "SHARED" })];
    use = [own, shared];
    reach = [
      access,
      ...[own, shared].map((j): ViewCell[] => [
        "entry",
        j[1] as ViewCell,
        null,
        "depot",
        null,
        3,
        ["update"],
        true,
        "asserted",
        2,
      ]),
    ];
    renderApp(PAGE);
    // the heading of the column and the count of the closed group
    expect(await screen.findAllByText("1 traitement")).toHaveLength(2);
    await user.click(screen.getByRole("button", { name: "Schéma technique" }));
    expect(await screen.findByText("Traitements · 1")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /1 à confirmer, non compté/ }));
    expect(screen.getByText("SHARED (Nightly run SHARED)")).toBeInTheDocument();
    // the sheet is still open: it leaves the toggle in place
    await user.click(screen.getByRole("button", { name: "Par domaine" }));
    expect(await screen.findAllByText("1 traitement")).toHaveLength(2);
  });

  it("shows a wait, never a zero", async () => {
    useMode = "wait";
    renderApp(PAGE);
    await waitFor(() => expect(asked).toContain("view:table_use"));
    expect(headline()).toBeUndefined();
    expect(screen.queryByText(/Aucun|aucun/)).toBeNull();
    release();
    expect(await screen.findByText("1 écran")).toBeInTheDocument();
  });

  it("says a refusal, and reads again on demand", async () => {
    const user = userEvent.setup();
    useMode = "refuse";
    renderApp(PAGE);
    const alert = await screen.findByRole("alert");
    expect(headline()).toBeUndefined();
    useMode = "answer";
    await user.click(within(alert).getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("1 écran")).toBeInTheDocument();
  });

  it("says a cut list, and an empty table", async () => {
    use = withTotal([job({ id: "J", domain: 1 })], 40);
    renderApp(PAGE);
    expect(await screen.findByRole("note")).toHaveTextContent("Liste coupée");
    expect(headline()).toMatch(/^Dans ce qu'il a rendu, le hub ne voit/);
  });

  it("says beside an absence that code of the database names the table, and reads it only then", async () => {
    use = [job({ id: "J", domain: 1 })];
    renderApp(PAGE);
    expect(await screen.findByText("Du code de la base la cite : à vérifier.")).toBeInTheDocument();
    expect(headline()).toMatch(/^Le hub ne voit aucun traitement écrire dans STOCK\./);
  });

  it("does not ask who names a table something writes to", async () => {
    renderApp(PAGE);
    expect(await screen.findByText("1 écran")).toBeInTheDocument();
    expect(asked).not.toContain("view:map_thread");
  });

  it("says a table nothing reaches", async () => {
    use = [];
    renderApp(PAGE);
    expect(await screen.findByText(/ne relie aucun écran ni aucun traitement à STOCK/)).toBeInTheDocument();
  });

  it("has one side only when the application has no job, and speaks of requests when it has no screen", async () => {
    use = [action({ id: "a", kind: "http", button: null, writes: true })];
    renderApp(PAGE);
    expect(await screen.findByText("1 requête")).toBeInTheDocument();
    expect(screen.getByText("ce que l'application reçoit")).toBeInTheDocument();
    expect(screen.queryByText(/traitement/)).toBeNull();
  });
});
