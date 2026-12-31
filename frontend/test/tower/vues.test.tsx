// The Vues screen against the fake hub: four showcase cards, greyed with their reason when the hub cannot fill them
// (decision 11), the views written for the mission under them, and one line about the views that serve the agent.
import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MISSING_VIEW, showcaseReason } from "../../src/tower/views/showcase.ts";
import { type FakeMcp, startFakeMcp } from "../fake-mcp.ts";
import { connectTo, renderApp } from "../render.tsx";
import { type FakeTower, fakeTower, hubGraph, SHOWCASE_SLUGS, shippedView } from "./fake-tower.ts";

let hub: FakeMcp;
let tower: FakeTower;

// a hub like Train Ticket's: applications, screens and code, no process and no database
const TT = ["landscape", "web_ui", "technical"];
// a hub like OFBiz's: everything
const OFBIZ = [...TT, "process", "database"];

function withGraphs(ontologies: readonly string[]) {
  tower.state.hub.graphs = ontologies.map((o) => hubGraph(`${o}/shop`, o));
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T16:00:00.000Z"));
  tower = fakeTower();
  tower.state.views.shipped = [
    ...SHOWCASE_SLUGS.map(shippedView),
    shippedView("parts_status"),
    shippedView("to_review"),
  ];
  hub = await startFakeMcp({ http: tower.http });
  connectTo(hub);
});
afterEach(async () => {
  vi.useRealTimers();
  await hub.close();
});

describe("the showcase cards", () => {
  it("on a hub like Train Ticket's, greys Processus and Changement with their reason", async () => {
    withGraphs(TT);
    renderApp("/vues");
    expect(await screen.findByRole("link", { name: "Séquence d'un parcours" })).toHaveAttribute(
      "href",
      "/vues/parcours",
    );
    expect(screen.getByRole("link", { name: "Qui appelle qui" })).toHaveAttribute("href", "/vues/appels");
    const process = await screen.findByRole("article", { name: "Schéma d'un processus" });
    expect(process.tagName).toBe("ARTICLE");
    expect(process).toHaveAttribute("aria-disabled", "true");
    expect(within(process).getByText("aucun processus lu dans ce hub")).toBeInTheDocument();
    const change = await screen.findByRole("article", { name: "Ce qu'un changement touche" });
    expect(within(change).getByText("aucune base de données lue dans ce hub")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Séquence d'un parcours" })).toHaveAttribute("href", "/vues/parcours");
    expect(screen.getByRole("link", { name: "Qui appelle qui" })).toHaveAttribute("href", "/vues/appels");
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Les vues2 sur 5 à montrer"),
    );
  });

  it("on a hub like OFBiz's, greys none", async () => {
    withGraphs(OFBIZ);
    renderApp("/vues");
    expect(await screen.findByRole("link", { name: "Schéma d'un processus" })).toHaveAttribute(
      "href",
      "/vues/processus",
    );
    expect(screen.getByRole("link", { name: "Ce qu'un changement touche" })).toHaveAttribute(
      "href",
      "/vues/changement",
    );
    expect(screen.queryAllByRole("article")).toHaveLength(0);
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("5 sur 5 à montrer"));
  });

  it("greys a card whose view the hub does not hold yet, and says to update the hub", async () => {
    withGraphs(OFBIZ);
    tower.state.views.shipped = tower.state.views.shipped.filter((v) => v.key !== "view:table_reach");
    renderApp("/vues");
    const change = await screen.findByRole("article", { name: "Ce qu'un changement touche" });
    expect(within(change).getByText(MISSING_VIEW)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Schéma d'un processus" })).toBeInTheDocument();
  });
});

describe("under the cards", () => {
  it("lists the views written for the mission, and counts the others in one line", async () => {
    withGraphs(OFBIZ);
    renderApp("/vues");
    const mission = within(await screen.findByRole("region", { name: "Écrites pour cette mission" }));
    expect(await mission.findByRole("link", { name: /Étages de dépendance.*schéma.*agent/ })).toHaveAttribute(
      "href",
      "/vues/dependency_floors",
    );
    expect(screen.getByText("2 autres vues servent à l'agent ; elles ne s'affichent pas ici.")).toBeInTheDocument();
    expect(screen.queryByText("Livrées avec le hub")).toBeNull();
  });
});

describe("showcaseReason", () => {
  const all = new Set(SHOWCASE_SLUGS.map((s) => `view:${s}`));
  const status = (ontologies: string[]) => ({ graphs: ontologies.map((o) => hubGraph(o, o)) });

  it("says a missing graph before a missing view", () => {
    expect(showcaseReason("process", status(TT), new Set())).toBe("aucun processus lu dans ce hub");
    expect(showcaseReason("sequence", status(["landscape", "web_ui"]), all)).toBe(
      "aucun point d'entrée lu dans ce hub",
    );
    expect(showcaseReason("map", status([]), all)).toBe("aucune carte des applications dans ce hub");
  });

  it("is null when the hub can fill the card, and waits for the status and the views", () => {
    expect(showcaseReason("change", status(OFBIZ), all)).toBeNull();
    expect(showcaseReason("change", undefined, null)).toBeNull();
  });
});
