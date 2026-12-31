// « Ce que touche un écran ou un traitement »: the reading of its rows, and the page, opened here on a view an agent
// wrote under a name of its own, since the columns alone say how a view is drawn. Every name is invented.
import type { ViewCell } from "@kanopai/server/contract";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { formOf } from "../../src/tower/views/form.ts";
import { reachHeadline, readSubjectReach, readSubjects } from "../../src/tower/views/reach/reach.ts";
import { parseParameters } from "../../src/tower/views/views.ts";
import { type FakeMcp, startFakeMcp } from "../fake-mcp.ts";
import { connectTo, renderApp } from "../render.tsx";
import { fakeTower, nodeRef } from "./fake-tower.ts";

const COLUMNS = [
  "layer", "element", "kind", "button", "title", "class", "widget", "file", "part", "count",
  "data", "confirmed", "operations", "writes", "may_write", "launchers", "program", "through", "code", "path", "place",
  "level",
]; // biome-ignore format: one line per group of columns
const row = (values: Record<string, ViewCell>): ViewCell[] => COLUMNS.map((c) => values[c] ?? null);

const COMPONENTS = [
  { name: "Orders", paths: ["libs/orders"] },
  { name: "Stock", paths: ["libs/stock"] },
];
const ORDER = nodeRef("template", "template:order.rc#Order", "Order");
const MENU = nodeRef("template", "template:main.rc#Main", "Main");
const NIGHT = nodeRef("start_point", "start_point:job:NIGHT", "NIGHT (Nightly run)");
const CHOICES = [
  row({ layer: "choice", element: MENU, widget: "menu", count: 9 }),
  row({ layer: "choice", element: NIGHT, count: 5 }),
  row({ layer: "choice", element: ORDER, title: "Order entry", class: "OrderDlg", widget: "dialog", count: 3 }),
];
const SAVE = nodeRef("entry_point", "entry_point:Save", "ID_SAVE (OrderDlg::OnSave)");
const PRINT = nodeRef("entry_point", "entry_point:Print", "ID_PRINT (OrderDlg::OnPrint)");
const table = (name: string) => nodeRef("table", `table:${name}`, name, "database/shop");
const ON_SAVE = "method:libs/orders/OrderDlg.cpp#OrderDlg::OnSave";
const RESERVE = "method:libs/stock/Stock.cpp#Stock::Reserve";
const way = (element: ViewCell, button: string, data: string, more: Record<string, ViewCell>) =>
  row({
    layer: "action",
    element,
    button,
    kind: "windows_command",
    part: "shop",
    data: table(data),
    confirmed: true,
    writes: false,
    may_write: false,
    operations: ["select"],
    path: [ON_SAVE],
    level: "asserted",
    ...more,
  });
const WAYS = [
  way(SAVE, "Save", "ORDERS", { writes: true, operations: ["update"] }),
  way(PRINT, "Print", "ORDERS", {}),
  way(SAVE, "Save", "STOCK_LINES", { writes: true, path: [ON_SAVE, RESERVE], level: "hypothesis" }),
  way(PRINT, "Print", "CLIENTS", {}),
  way(PRINT, "Print", "PRICES", { confirmed: false, launchers: 6 }),
];

describe("the rows of a subject", () => {
  const read = (rows: ViewCell[][], truncated = false) => {
    const r = readSubjectReach({ columns: COLUMNS, rows, truncated }, COMPONENTS);
    if (r === null) throw new Error("the fixture has the columns of the form");
    return r;
  };
  const said = (rows: ViewCell[][], truncated = false) =>
    reachHeadline(read(rows, truncated), "screen")
      .map((p) => p.text)
      .join(" ");

  it("lists the screens first, a window's menu after them, then the jobs", () => {
    expect(readSubjects({ columns: COLUMNS, rows: CHOICES }).map((s) => s.title)).toEqual([
      "Order entry",
      "Menu principal",
      "Nightly run",
    ]);
  });

  it("puts a table in the domain of the code that touches it, written before read, the shared program apart", () => {
    const r = read(WAYS);
    expect(r.rows.map((x) => [x.domain, x.left.map((t) => t.title), x.jobs.map((t) => t.title)])).toEqual([
      ["Orders", ["ORDERS"], ["CLIENTS"]],
      ["Stock", ["STOCK_LINES"], []],
    ]);
    expect(r.doubtful.map((t) => t.title)).toEqual(["PRICES"]);
    expect(said(WAYS)).toBe("Cet écran peut écrire dans 2 tables. Il peut en lire 1 autre.");
  });

  it("says an absence as what the hub sees, and a cut list as a least", () => {
    expect(said([])).toBe("Le hub ne voit cet écran atteindre aucune table de façon certaine.");
    expect(said([WAYS[3] as ViewCell[]])).toBe("Le hub ne voit cet écran écrire dans aucune table. Il peut en lire 1.");
    expect(said(WAYS, true)).toContain("dans au moins 2 tables");
  });
});

describe("the form of a view", () => {
  it("is told by its columns and its optional parameter, never by its name", () => {
    expect(formOf(COLUMNS, parseParameters(["application:anchor", "start:string?"]))).toEqual({
      drawing: "reach",
      subject: "start",
    });
    expect(formOf(COLUMNS, parseParameters(["application:anchor"]))).toBeNull();
    expect(formOf(["part", "files"], parseParameters(["start:string?"]))).toBeNull();
  });
});

describe("the page, on a view written by an agent", () => {
  let hub: FakeMcp;
  let asked: unknown[];
  beforeEach(async () => {
    const tower = fakeTower();
    tower.state.views.mission.push({
      ...(tower.state.views.mission[0] as (typeof tower.state.views.mission)[number]),
      key: "view:what_it_touches",
      name: "What it touches",
      description: "The tables a start touches. It leaves the reports out.",
      presentation: "table",
      parameters: ["application:anchor", "start:string?"],
      shipped: false,
    });
    asked = [];
    const answer = (columns: string[], rows: ViewCell[][]) => ({
      view: { id: "v", natural_key: "v", name: "v", presentation: "table", scope: "platform", parameters: [] },
      columns,
      rows,
      truncated: false,
      next_cursor: null,
      elapsed_ms: 1,
    });
    hub = await startFakeMcp({
      http: tower.http,
      tools: {
        run_view: (a) => {
          const p = (a.parameters ?? {}) as Record<string, unknown>;
          if (a.view === "view:part_components")
            return answer(
              ["source", "target", "label", "count", "kind", "link", "level", "paths", "document"],
              COMPONENTS.map((c) => [c.name, null, c.name, 1, "libs", null, null, c.paths, null]),
            );
          if (a.view !== "view:what_it_touches") return answer(["part"], []);
          asked.push(p.start ?? null);
          if (p.start === undefined || p.start === null) return answer(COLUMNS, CHOICES);
          return answer(COLUMNS, p.start === (ORDER as { id: string }).id ? WAYS : []);
        },
      },
    });
    connectTo(hub);
  });
  afterEach(() => hub.close());

  it("opens on a screen, answers « Par domaine », then draws the way from an action to a table", async () => {
    const user = userEvent.setup();
    renderApp("/vues/what_it_touches");
    await waitFor(() =>
      expect(document.querySelector("[data-headline]")).toHaveTextContent(
        "Dans cette vue, cet écran peut écrire dans 2 tables",
      ),
    );
    expect(screen.getByText("The tables a start touches.")).toBeInTheDocument();
    expect(screen.getByText("It leaves the reports out.")).not.toBeVisible();
    expect([...new Set(asked)]).toEqual([null, (ORDER as { id: string }).id]);
    expect(screen.getByRole("button", { name: "Exporter" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Schéma technique" }));
    const drawing = within(await screen.findByRole("region", { name: "Dessin de la vue" }));
    await user.click(await drawing.findByRole("button", { name: "STOCK_LINES" }));
    const sheet = within(screen.getByRole("complementary", { name: "Fiche de l'élément choisi" }));
    expect(sheet.getAllByText(/Save/).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "Fermer la fiche" }));
    await user.click(screen.getByRole("button", { name: "Traitements" }));
    expect(await screen.findByText(/Dans cette vue, le hub ne relie ce traitement à aucune table/)).toBeInTheDocument();
  });
});
