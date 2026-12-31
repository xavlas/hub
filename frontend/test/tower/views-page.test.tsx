// An opened view against the fake hub: rows that link applications are drawn as the map of « Qui appelle qui », a table
// as a table, a view waits for its required values, and Exporter and Supprimer act on the view. The Vues screen itself
// is tested with the showcase cards.
import type { ViewCell } from "@kanopai/server/contract";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TowerView } from "../../src/tower/api/types.ts";
import { type FakeMcp, startFakeMcp } from "../fake-mcp.ts";
import { connectTo, renderApp } from "../render.tsx";
import { type FakeTower, fakeTower, PARTS_MAP } from "./fake-tower.ts";

const TOY = "application:toyapp";

const view = (slug: string, presentation: string, parameters: string[], shipped = false): TowerView => ({
  key: `view:${slug}`,
  name: slug,
  description: `What ${slug} answers.`,
  presentation,
  scope: "platform",
  parameters,
  language: "cypher",
  author: shipped ? "kanopai" : "agent",
  on_behalf_of: null,
  created_at: "2026-12-18T11:15:00.000Z",
  updated_at: "2026-12-18T11:15:00.000Z",
  shipped,
});

// the platform map, with an application read in part; the view drawn by floors carries only the links
const MAP_ROWS: ViewCell[][] = [...PARTS_MAP.rows, ["shop-admin", null, "shop-admin", 0, "front", null, null]];
const FLOOR_ROWS: ViewCell[][] = PARTS_MAP.rows.filter((r) => r[1] !== null);

let hub: FakeMcp;
let tower: FakeTower;
let runs: Record<string, unknown>[];
let write: { graphs: string[]; anchors: string[] };

const answer = (key: string, columns: string[], rows: ViewCell[][]) => ({
  view: { id: key, natural_key: key, name: key, presentation: "table", scope: "platform", parameters: [] },
  columns,
  rows,
  truncated: false,
  next_cursor: null,
  elapsed_ms: 1,
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T16:00:00.000Z"));
  tower = fakeTower();
  tower.state.views.mission.push(view("orders_table", "table", ["application:anchor"]));
  tower.state.views.mission.push(view("rule_paths", "table", ["rule:string"]));
  tower.state.views.mission[0] = view("dependency_floors", "diagram", ["application:anchor"]);
  tower.state.views.shipped.push(view("parts_status", "table", ["application:anchor"], true));
  tower.state.hub.parts_read_in_part = [
    { platform: TOY, part: "shop-admin", kind: "front", technologies: ["angular"], reason: "not_loaded" },
  ];
  runs = [];
  write = { graphs: ["*"], anchors: [] };
  hub = await startFakeMcp({
    http: tower.http,
    tools: {
      whoami: () => ({
        principal: {
          id: "lecteur",
          kind: "tool",
          team: "platform",
          display_name: "Reader",
          roles: [],
          evidence_families: [],
          write,
          acts_for: [],
        },
      }),
      run_view: (a) => {
        runs.push(a);
        const key = String(a.view);
        if (key === "view:parts_map") return answer(key, PARTS_MAP.columns, MAP_ROWS);
        if (key === "view:dependency_floors") return answer(key, PARTS_MAP.columns, FLOOR_ROWS);
        return answer(
          key,
          ["part", "files"],
          [
            ["shop-api", 12],
            ["shop-web", 3],
          ],
        );
      },
    },
  });
  connectTo(hub);
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await hub.close();
});

describe("an opened view", () => {
  it("draws rows that link applications by floors, read in part apart", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/vues/dependency_floors");
    const drawing = within(await screen.findByRole("region", { name: "Dessin de la vue" }));
    // the library and its uses stay out, as on the Explorer: two floors, not three
    expect(await drawing.findByText(/étage 1/)).toBeInTheDocument();
    expect(drawing.queryByText(/étage 2/)).toBeNull();
    expect(drawing.queryByRole("button", { name: /^shop-common,/ })).toBeNull();
    expect(drawing.getByText(/Sans étage/)).toBeInTheDocument();
    expect(drawing.getByRole("button", { name: "shop-admin, lue en partie" })).toBeInTheDocument();
    expect(runs.find((r) => r.view === "view:dependency_floors")).toMatchObject({
      parameters: { application: TOY },
      limit: 1000,
    });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/dependency_floors.*par l.agent, \d+ h 15/);
    expect(screen.getByRole("button", { name: "Exporter" })).toBeInTheDocument();

    await user.click(drawing.getByRole("button", { name: /^shop-web,/ }));
    expect(drawing.getByRole("button", { name: /^shop-web,/ })).toHaveAttribute("aria-pressed", "true");
    const sheet = within(screen.getByRole("complementary", { name: "Fiche de l'élément choisi" }));
    expect(sheet.getByText(/étage 1/)).toBeInTheDocument();
    expect(sheet.getByRole("button", { name: /shop-api.*hypothèse/ })).toBeInTheDocument();
    expect(sheet.queryByText(/shop-common/)).toBeNull();
    expect(sheet.getByRole("link", { name: /Voir dans l'Explorateur/ })).toHaveAttribute(
      "href",
      "/?application=shop-web",
    );
    expect(screen.getByRole("contentinfo")).toHaveTextContent("les étages sont calculés par l'écran");
  });

  it("draws a table view as a table, sortable", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/vues/orders_table");
    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    await user.click(within(table).getByRole("button", { name: "files" }));
    const first = within(table).getAllByRole("row")[1] as HTMLElement;
    expect(first).toHaveTextContent("shop-web3");
    expect(screen.queryByRole("region", { name: "Dessin de la vue" })).toBeNull();
  });

  it("waits for a required value, then runs with it", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/vues/rule_paths");
    expect(await screen.findByText("La vue attend une valeur pour rule.")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: /rule/ }), "R12");
    await user.click(screen.getByRole("button", { name: "Lancer" }));
    await screen.findByRole("table");
    expect(runs.find((r) => r.view === "view:rule_paths")).toMatchObject({ parameters: { rule: "R12" } });
  });

  it("says when the hub has no such view", async () => {
    renderApp("/vues/nothing_here");
    expect(await screen.findByText(/Ce hub n'a pas de vue/)).toHaveTextContent("view:nothing_here");
  });

  it("exports the view as a file", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const created = vi.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    renderApp("/vues/orders_table");
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Exporter" }));
    await waitFor(() => expect(created).toHaveBeenCalledOnce());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("deletes a mission view after a second click and goes back to the gallery", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/vues/orders_table");
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Supprimer" }));
    await user.click(screen.getByRole("button", { name: "Confirmer la suppression" }));
    await screen.findByRole("region", { name: "Écrites pour cette mission" });
    expect(tower.state.views.mission.map((v) => v.key)).not.toContain("view:orders_table");
  });

  it("says a deletion waits for another person", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    tower.state.deletionWaits = true;
    renderApp("/vues/orders_table");
    await screen.findByRole("table");
    await user.click(screen.getByRole("button", { name: "Supprimer" }));
    await user.click(screen.getByRole("button", { name: "Confirmer la suppression" }));
    expect(await screen.findByText("Suppression en attente d'une autre personne.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Supprimer" })).toBeNull();
  });

  it("offers no deletion to a key that only reads", async () => {
    write = { graphs: [], anchors: [] };
    renderApp("/vues/orders_table");
    await screen.findByRole("table");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Supprimer" })).toBeNull());
    expect(screen.getByRole("button", { name: "Exporter" })).toBeInTheDocument();
  });

  it("offers no deletion on a shipped view", async () => {
    renderApp("/vues/parts_status");
    await screen.findByRole("table");
    expect(screen.getByRole("button", { name: "Exporter" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Supprimer" })).toBeNull();
  });
});
