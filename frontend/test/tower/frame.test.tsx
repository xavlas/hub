// The tower's frame against the fake hub: /app opens the Explorer, the rail and its drawer reach the four entries,
// the header names the platform, the status line sums up the hub and leads to Hub, the breadcrumb leads back.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { towerViewPath } from "../../src/tower/paths.ts";
import { type FakeMcp, startFakeMcp } from "../fake-mcp.ts";
import { connectTo, renderApp } from "../render.tsx";
import { type FakeTower, fakeTower, PLATFORM } from "./fake-tower.ts";

let hub: FakeMcp;
let tower: FakeTower;
beforeEach(async () => {
  // only Date is faked: the fake hub answers over real sockets
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T16:00:00.000Z"));
  tower = fakeTower();
  // the toy hub's applications: toyapp holds shop-like parts here, sampleapp stands alone
  hub = await startFakeMcp({ http: tower.http });
  connectTo(hub);
});
afterEach(async () => {
  vi.useRealTimers();
  await hub.close();
});

const rail = () => screen.findByRole("navigation", { name: "Entrées de la tour" });
const status = () => screen.findByRole("link", { name: /^État du hub/ });

describe("tower frame", () => {
  it("opens the Explorer at /app, with the four entries in the rail", async () => {
    renderApp("/");
    const nav = within(await rail());
    expect(nav.getAllByRole("link").map((l) => l.getAttribute("aria-label"))).toEqual([
      "Explorateur",
      "Vues",
      "Catalogue",
      "Hub",
    ]);
    expect(nav.getByRole("link", { name: "Explorateur" })).toHaveAttribute("aria-current", "page");
    const crumbs = within(screen.getByRole("navigation", { name: "Fil d'Ariane" }));
    expect(crumbs.getByText("Explorateur")).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Lu dans le hub");
  });

  it("names the platform in the header and switches to another", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/");
    await rail();
    const header = within(screen.getByRole("banner"));
    expect(await header.findByRole("button", { name: "toyapp" })).toHaveAttribute("aria-current", "true");
    expect(header.getByText("Toyapp")).toBeInTheDocument();
    await user.click(header.getByRole("button", { name: "sampleapp" }));
    expect(header.getByRole("button", { name: "sampleapp" })).toHaveAttribute("aria-current", "true");
    expect(localStorage.getItem("kanopai.platform")).toBe("application:sampleapp");
  });

  it("sums up the hub in the status line, and leads to Hub", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    tower.state.hub.parts_read_in_part = [
      {
        platform: "application:toyapp",
        part: "toy-admin",
        kind: "front",
        technologies: ["angular"],
        reason: "not_loaded",
      },
      {
        platform: "application:toyapp",
        part: "toy-batch",
        kind: "batch",
        technologies: ["cobol"],
        reason: "no_entry_point",
      },
      { platform: PLATFORM, part: "shop-admin", kind: "front", technologies: [], reason: "not_loaded" },
    ];
    renderApp("/");
    const line = await status();
    await waitFor(() => expect(line).toHaveAccessibleName("État du hub : code relu il y a 2 h, 2 en attente"));
    await user.click(line);
    expect(within(await rail()).getByRole("link", { name: "Hub" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByRole("heading", { level: 1, name: /graphes? remplis?/ })).toBeInTheDocument();
  });

  it("counts the lots to sort apart from what waits for a person", async () => {
    const lot = { graph_id: "web_ui/shop", type: null, count: 5, status: "gap" };
    const items = [{ lot }, { lot }, { lot: null }].map((x, i) => ({ id: `i${i}`, nature: "agent_work", ...x }));
    tower.state.hub.pending = { total: 3, by_nature: {}, items: items as never };
    renderApp("/");
    const line = await status();
    await waitFor(() => expect(line).toHaveAccessibleName(/, 1 en attente, 2 lots à trier$/));
  });

  it("says « hub injoignable » when its database does not answer", async () => {
    tower.state.hub.neo4j = false;
    renderApp("/");
    const line = await status();
    await waitFor(() => expect(line).toHaveTextContent("hub injoignable"));
    expect(within(line).getByText("hub injoignable")).toHaveClass("kt-strip-alert");
  });

  it("opens the drawer with one line per entry, and closes it with Escape", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/");
    await user.click(within(await rail()).getByRole("button", { name: "Ouvrir le menu" }));
    const drawer = within(screen.getByRole("navigation", { name: "Menu de la tour" }));
    expect(drawer.getAllByRole("link")).toHaveLength(4);
    expect(drawer.getByText("Les ontologies et leurs types")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("navigation", { name: "Menu de la tour" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Ouvrir le menu" }));
    await user.click(
      within(screen.getByRole("navigation", { name: "Menu de la tour" })).getByRole("link", { name: /Catalogue/ }),
    );
    expect(screen.queryByRole("navigation", { name: "Menu de la tour" })).toBeNull();
    expect(within(await rail()).getByRole("link", { name: "Catalogue" })).toHaveAttribute("aria-current", "page");
  });

  it("leads back from an opened view to the gallery through the breadcrumb", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp(towerViewPath("view:dependency_floors"));
    // the crumbs are drawn again once the view is found, under its title
    const trail = () => within(screen.getByRole("navigation", { name: "Fil d'Ariane" }));
    await waitFor(() => expect(trail().getByText("Étages de dépendance")).toHaveAttribute("aria-current", "page"));
    const crumbs = trail();
    expect(within(await rail()).getByRole("link", { name: "Vues" })).toHaveAttribute("aria-current", "page");
    await user.click(crumbs.getByRole("link", { name: "Vues" }));
    expect(await screen.findByRole("heading", { level: 1, name: /^Les vues/ })).toBeInTheDocument();
  });
});
