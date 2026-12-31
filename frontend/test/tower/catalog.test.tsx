// The catalogue screen against the fake hub: the list, the versions of the chosen ontology read one by one with
// get_ontology, what the chosen version brings, the marks of what is new, how far behind the graphs here are, a
// type's and a link's sheet, the comparison switched off, the example requests and « Copier », and the empty and
// error states.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type FakeMcp, startFakeMcp } from "../fake-mcp.ts";
import { connectTo, renderApp } from "../render.tsx";
import { type FakeTower, fakeTower } from "./fake-tower.ts";

let hub: FakeMcp | undefined;
let tower: FakeTower;
const ontologyCalls: Record<string, unknown>[] = [];

const part = (extra: Record<string, unknown> = {}, kinds = ["app", "library"]) => ({
  natural_key: { template: "part:{slug}" },
  attributes: { name: { type: "string", required: true }, kind: { type: "enum", values: kinds }, ...extra },
});
// landscape 1.0.0, then 1.1.0 which gives part a list of components, a kind « service », and adds talks_to
const DOCS: Record<string, unknown> = {
  "landscape@1.0.0": {
    ontology: "landscape",
    version: "1.0.0",
    description: "The parts of a platform.",
    node_types: { part: part() },
    link_types: { uses_library: { class: "structural", source: ["part"], target: ["part"] } },
  },
  "landscape@1.1.0": {
    ontology: "landscape",
    version: "1.1.0",
    description: "The parts of a platform. Since 1.1.0 a part lists the components it declares.",
    node_types: { part: part({ components: { type: "string[]" } }, ["app", "library", "service"]) },
    link_types: {
      uses_library: { class: "structural", source: ["part"], target: ["part"] },
      talks_to: {
        class: "depends_on",
        source: ["part"],
        target: ["part"],
        attributes: { protocol: { type: "string" } },
      },
    },
  },
  "process@1.0.0": {
    ontology: "process",
    version: "1.0.0",
    description: "Business processes.",
    node_types: { task: { natural_key: { template: "task:{p}:{t}" }, attributes: {} } },
    link_types: {},
  },
};

async function start() {
  hub = await startFakeMcp({
    http: tower.http,
    tools: {
      get_ontology: (args) => {
        ontologyCalls.push(args);
        const ref = `${args.name}@${args.version}`;
        return { ref, sha256: "x", status: "published", audience: [], document: DOCS[ref] ?? {} };
      },
    },
  });
  connectTo(hub);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-18T16:00:00.000Z"));
  tower = fakeTower();
  const landscape = tower.state.ontologies[0];
  if (landscape !== undefined) {
    landscape.version = "1.1.0";
    landscape.versions = ["1.0.0", "1.1.0"];
  }
  ontologyCalls.length = 0;
});
afterEach(async () => {
  vi.useRealTimers();
  await hub?.close();
  hub = undefined;
});

const centre = async () => within(await screen.findByRole("region", { name: "Versions et schéma de l'ontologie" }));
const panel = async () => within(await screen.findByRole("complementary", { name: "L'ontologie" }));

describe("catalogue", () => {
  it("lists the ontologies and opens on one with a graph, at its current version, with what it brings", async () => {
    await start();
    renderApp("/catalogue");
    expect(await screen.findByRole("heading", { name: /Le catalogue/ })).toHaveTextContent("1 sur 2 ont un graphe");
    const list = within(screen.getByRole("navigation", { name: "Ontologies" }));
    expect(list.getByRole("button", { name: /^landscape/ })).toHaveAttribute("aria-pressed", "true");
    expect(list.getByRole("button", { name: /^landscape/ })).toHaveTextContent("2 versions");
    const c = await centre();
    expect(await c.findByRole("button", { name: "part" })).toBeInTheDocument();
    expect(c.getByRole("heading", { name: "landscape" })).toBeInTheDocument();
    expect(c.getByRole("button", { name: "1.1.0" })).toHaveAttribute("aria-pressed", "true");
    expect(c.getByText("+ 1 lien, + 1 attribut, 1 modification")).toBeInTheDocument();
    expect(
      c.getByText("Ajoute le lien talks_to ; le type part gagne components ; et 1 autre changement."),
    ).toBeInTheDocument();
    expect(c.getByText("+ 1 attribut", { selector: "span" })).toBeInTheDocument();
    expect(c.getByText("Rien de retiré par cette version.")).toBeInTheDocument();
    // each version read on its own
    expect(ontologyCalls).toEqual(
      expect.arrayContaining([
        { name: "landscape", version: "1.0.0", format: "json" },
        { name: "landscape", version: "1.1.0", format: "json" },
      ]),
    );
    const p = await panel();
    expect(p.getByText("landscape/shop")).toBeInTheDocument();
    expect(p.getByText("une version de retard")).toBeInTheDocument();
    // the hub's own description is in English: closed until asked for
    expect(p.queryByText(/Since 1\.1\.0 a part lists/)).toBeNull();
    fireEvent.click(p.getByRole("button", { name: /en anglais/ }));
    expect(p.getByText(/Since 1\.1\.0 a part lists/)).toBeInTheDocument();
  });

  it("shows an older version chosen in the address, and the graph that follows it", async () => {
    await start();
    renderApp("/catalogue?ontologie=landscape&version=1.0.0");
    const c = await centre();
    expect(await c.findByText("première version")).toBeInTheDocument();
    expect(c.getByRole("button", { name: "1.0.0" })).toHaveAttribute("aria-pressed", "true");
    expect(c.getByRole("switch")).toBeDisabled();
    const p = await panel();
    expect(p.getByText(/la dernière|suit/)).toHaveTextContent("suit 1.0.0");
    expect(p.queryByText("une version de retard")).toBeInTheDocument();
  });

  it("picks a version on the rail", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await start();
    renderApp("/catalogue");
    const c = await centre();
    await user.click(await c.findByRole("button", { name: "1.0.0" }));
    expect(await c.findByText("Première version : 1 type, 1 lien.")).toBeInTheDocument();
  });

  it("drops the marks of what is new when the comparison is off", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await start();
    renderApp("/catalogue");
    const c = await centre();
    expect(await c.findByText("+ 1 attribut", { selector: "span" })).toBeInTheDocument();
    await user.click(c.getByRole("switch"));
    expect(c.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    expect(c.queryByText("+ 1 attribut", { selector: "span" })).toBeNull();
  });

  it("opens a type's sheet with its key and attributes, the new one marked, and closes it", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await start();
    renderApp("/catalogue");
    const c = await centre();
    await user.click(await c.findByRole("button", { name: "part" }));
    const p = await panel();
    expect(p.getByText("part:{slug}")).toBeInTheDocument();
    expect(p.getByText("components")).toBeInTheDocument();
    expect(p.getAllByText("requis").length).toBe(1);
    expect(p.getByText("3 valeurs")).toBeInTheDocument();
    expect(p.getByRole("img", { name: "nouveau" })).toBeInTheDocument();
    // a modified attribute is marked on its line, with what changed
    expect(p.getByRole("img", { name: "modifié" })).toBeInTheDocument();
    expect(p.getByText("accepte service")).toBeInTheDocument();
    await user.click(p.getByRole("button", { name: "fermer" }));
    expect((await panel()).getByText("Cette version")).toBeInTheDocument();
  });

  it("opens a link's sheet from its name on the schema", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await start();
    renderApp("/catalogue");
    const c = await centre();
    await user.click(await c.findByRole("button", { name: /^talks_to/ }));
    const p = await panel();
    expect(p.getByText("talks_to")).toBeInTheDocument();
    expect(p.getByText("depends_on")).toBeInTheDocument();
    expect(p.getByText("protocol")).toBeInTheDocument();
  });

  it("shows an ontology without a graph here, and greys the requests it cannot answer", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await start();
    renderApp("/catalogue");
    await user.click(await screen.findByRole("button", { name: /^process/ }));
    const c = await centre();
    expect(await c.findByRole("button", { name: "task" })).toBeInTheDocument();
    const p = await panel();
    expect(p.getByText("aucun graphe ici")).toBeInTheDocument();
    expect(p.getByText("Quelles étapes suit une commande ?")).toBeInTheDocument();
    expect(p.getByText(/sans graphe ici/)).toHaveTextContent("sans graphe ici : process");
    expect(p.queryByRole("button", { name: "Copier" })).toBeNull();
  });

  it("copies an example request, and leaves the place to a chosen type's sheet", async () => {
    const writeText = vi.fn(async () => {});
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await start();
    renderApp("/catalogue");
    const c = await centre();
    await c.findByRole("button", { name: "part" });
    const p = await panel();
    expect(p.getByText("À demander à l'agent")).toBeInTheDocument();
    await user.click(p.getByRole("button", { name: "Copier" }));
    expect(writeText).toHaveBeenCalledWith("Quelles applications utilisent la bibliothèque commune ?");
    expect(p.getByRole("button", { name: "Copié" })).toBeInTheDocument();
    await user.click(c.getByRole("button", { name: "part" }));
    expect((await panel()).queryByText("À demander à l'agent")).toBeNull();
  });

  it("says so when the hub publishes no ontology", async () => {
    tower.state.ontologies = [];
    await start();
    renderApp("/catalogue");
    expect(await screen.findByText("Le hub ne publie aucune ontologie.")).toBeInTheDocument();
  });

  it("shows the hub's refusal and retries", async () => {
    const http = tower.http;
    let fail = true;
    hub = await startFakeMcp({
      http: (req) =>
        req.path === "/app/api/catalog" && fail
          ? { status: 500, body: { error: { code: "INTERNAL", message: "boom", hint: "" } } }
          : http(req),
    });
    connectTo(hub);
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    renderApp("/catalogue");
    expect(await screen.findByRole("alert")).toHaveTextContent("INTERNAL · boom");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Réessayer" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: /Le catalogue/ })).toBeInTheDocument());
  });
});
