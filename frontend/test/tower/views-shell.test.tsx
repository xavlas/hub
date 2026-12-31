// The page every showcase view shares, seen through Schéma d'un processus: the sheet of a chosen element takes the
// left column's place, a second click or Escape closes it, full screen drops the left column and keeps the sheet at
// the drawing's left edge, Escape leaves full screen once no sheet is open.
import type { ViewCell } from "@kanopai/server/contract";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeMcp, startFakeMcp } from "../fake-mcp.ts";
import { connectTo, renderApp } from "../render.tsx";
import { fakeTower, hubGraph, nodeRef, PARTS_MAP, PROCESS_FLOW } from "./fake-tower.ts";

let hub: FakeMcp;
let runs: Record<string, unknown>[];

const answer = (key: string, columns: string[], rows: ViewCell[][]) => ({
  view: { id: key, natural_key: key, name: key, presentation: "table", scope: "platform", parameters: [] },
  columns,
  rows,
  truncated: false,
  next_cursor: null,
  elapsed_ms: 1,
});

const METHOD =
  "method:applications/order/src/main/java/org/apache/ofbiz/order/order/OrderServices.java#org.apache.ofbiz.order.order::OrderServices::createOrder";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T16:00:00.000Z"));
  const tower = fakeTower();
  tower.state.hub.graphs.push(hubGraph("process/shop", "process"));
  runs = [];
  hub = await startFakeMcp({
    http: tower.http,
    tools: {
      run_view: (a) => {
        runs.push(a);
        const key = String(a.view);
        if (key === "view:parts_map") return answer(key, PARTS_MAP.columns, PARTS_MAP.rows);
        if (key === "view:process_flow") return answer(key, PROCESS_FLOW.columns, PROCESS_FLOW.rows);
        if (key === "view:process_bpmn") return answer(key, ["process"], [[PROCESS_FLOW.rows[0]?.[0] ?? null]]);
        if (key === "view:task_code_paths")
          return answer(
            key,
            ["task", "realised_by", "realiser", "access", "data"],
            [
              [
                null,
                null,
                nodeRef("method", METHOD, "OrderServices::createOrder"),
                null,
                nodeRef("table", "table:OrderHeader", "OrderHeader"),
              ],
              [
                null,
                null,
                nodeRef("entry_point", "entry_point:/ordermgr/control/processorder", "/ordermgr/control/processorder"),
                null,
                null,
              ],
            ],
          );
        return answer(key, ["x"], []);
      },
    },
  });
  connectTo(hub);
});
afterEach(async () => {
  vi.useRealTimers();
  await hub.close();
});

const drawing = () => within(screen.getByRole("region", { name: "Dessin de la vue" }));

describe("the common page of a view", () => {
  it("shows the left column at rest, with the process read from the hub's process graph", async () => {
    renderApp("/vues/processus");
    expect(await screen.findByRole("button", { name: "Create the order" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Schéma d'un processusCreate a sales order in the order manager",
    );
    expect(screen.getByText(/Le hub ne tient que cette partie du processus/)).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Fiche de l'élément choisi" })).toBeNull();
    expect(runs.find((r) => r.view === "view:process_flow")).toMatchObject({ parameters: { graph: "process/shop" } });
    const crumbs = within(screen.getByRole("navigation", { name: "Fil d'Ariane" }));
    expect(crumbs.getByRole("link", { name: "Vues" })).toHaveAttribute("href", "/vues");
  });

  it("puts the sheet in place of the left column; a second click closes it", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/vues/processus");
    await user.click(await screen.findByRole("button", { name: "Create the order" }));
    const sheet = within(await screen.findByRole("complementary", { name: "Fiche de l'élément choisi" }));
    expect(sheet.getByText("Create the order")).toBeInTheDocument();
    expect(await sheet.findByText(/OrderServices\..*createOrder/)).toBeInTheDocument();
    expect(sheet.getByText("1 table atteinte")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(runs.find((r) => r.view === "view:task_code_paths")).toMatchObject({
      parameters: { graph: "process/shop", task: "task:create-a-sales-order/create" },
    });
    await user.click(drawing().getByRole("button", { name: "Create the order" }));
    expect(screen.queryByRole("complementary", { name: "Fiche de l'élément choisi" })).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("closes the sheet with Escape or its cross", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/vues/processus");
    await user.click(await screen.findByRole("button", { name: "Is the order on the denylist?" }));
    expect(await screen.findByText("Décidé par")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "Fiche de l'élément choisi" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Process the payment" }));
    await user.click(await screen.findByRole("button", { name: "Fermer la fiche" }));
    expect(screen.queryByRole("complementary", { name: "Fiche de l'élément choisi" })).toBeNull();
  });

  it("in full screen, drops the left column, keeps the sheet in the drawing, and Escape steps back", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/vues/processus");
    await screen.findByRole("button", { name: "Create the order" });
    await user.click(screen.getByRole("button", { name: "Plein écran" }));
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Create the order" }));
    expect(drawing().getByRole("complementary", { name: "Fiche de l'élément choisi" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "Fiche de l'élément choisi" })).toBeNull();
    expect(screen.getByRole("button", { name: "Quitter le plein écran" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument());
  });
});
