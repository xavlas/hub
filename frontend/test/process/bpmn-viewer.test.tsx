// The BPMN viewer against the fake hub, bpmn-js mocked at its module boundary (fake-bpmn.ts): the XML it imports,
// the status markers and the contradiction badge, the filters, the data objects, the click to an element id, the
// centring with the focus marker, the zoom controls and the export of the built XML.
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_STATUSES, BpmnViewer, type BpmnViewerProps } from "../../src/components/bpmn/BpmnViewer.tsx";
import { buildDiagram, type Diagram } from "../../src/components/bpmn/diagram.ts";
import type { DisplayStatus } from "../../src/components/StatusChip.tsx";
import { ToastProvider } from "../../src/components/Toast.tsx";
import { type FakeMcp, FakeToolError, startFakeMcp } from "../fake-mcp.ts";
import { settlementNotice, writesNotice } from "../fixtures/process-view.ts";
import * as toy from "../fixtures/toyapp.ts";
import { connectTo } from "../render.tsx";
import FakeViewer from "./fake-bpmn.ts";

vi.mock("bpmn-js/lib/NavigatedViewer", () => import("./fake-bpmn.ts"));

let hub: FakeMcp;
beforeEach(async () => {
  FakeViewer.instances = [];
  hub = await startFakeMcp();
  connectTo(hub);
});
afterEach(() => hub.close());

const expected = buildDiagram({ nodes: toy.nodes, links: toy.links }, toy.PROCESS_GRAPH, toy.P) as Diagram;
const bpmnId = (elementId: string) => expected.bpmn.bpmnIds.get(elementId) as string;

// A wrapper, not renderWithToast: rerender keeps the providers.
const providers = ({ children }: { children: ReactNode }) => (
  <MemoryRouter>
    <ToastProvider>{children}</ToastProvider>
  </MemoryRouter>
);
const renderViewer = (ui: ReactNode) => render(ui, { wrapper: providers });

function Viewer(props: Partial<BpmnViewerProps>) {
  return <BpmnViewer graphId={toy.PROCESS_GRAPH} processId={toy.P} {...props} />;
}

async function drawn(props: Partial<BpmnViewerProps> = {}) {
  const view = renderViewer(<Viewer {...props} />);
  const viewer = FakeViewer.last();
  await waitFor(() => expect(viewer.zooms).toContainEqual(["fit-viewport", "auto"]));
  return { ...view, viewer };
}

describe("BPMN viewer", () => {
  it("imports the XML built from the process graph, with the minimap", async () => {
    const onLoad = vi.fn();
    const { viewer } = await drawn({ onLoad });
    expect(viewer.xml).toBe(expected.bpmn.xml);
    expect(viewer.options.additionalModules).toHaveLength(2);
    expect(viewer.options.minimap).toEqual({ open: true });
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(onLoad.mock.calls[0]?.[0]).toMatchObject({ model: { id: toy.P } });
    expect(screen.queryByText("Chargement du processus…")).toBeNull();
  });

  it("paints the statuses as markers and badges the contradiction", async () => {
    const { viewer } = await drawn();
    await waitFor(() => expect(viewer.hasMarker(bpmnId(toy.task("check-order").id), "kp-st-confirmed")).toBe(true));
    expect(viewer.hasMarker(bpmnId(toy.task("book-settlement").id), "kp-st-asserted")).toBe(true);
    expect(viewer.hasMarker(bpmnId(toy.task("reject-order").id), "kp-st-hypothesis")).toBe(true);
    expect(viewer.hasMarker(bpmnId(toy.gateway("order-valid").id), "kp-st-hypothesis")).toBe(true);
    const contradiction = bpmnId(toy.task("update-positions").id);
    expect(viewer.hasMarker(contradiction, "kp-st-contradiction")).toBe(true);
    const badges = viewer.overlays.filter((o) => o.type === "kp-badge");
    expect(badges.map((o) => [o.element, o.type])).toEqual([[contradiction, "kp-badge"]]);
    expect(badges[0]?.html.textContent).toBe("!");
    // lanes and flows are not painted
    const lane = bpmnId(toy.find(toy.PROCESS_GRAPH, `lane:${toy.P}/broker`).id);
    expect(viewer.markers.get(lane) ?? new Set()).toEqual(new Set());
  });

  it("drops the markers of a status filtered out, and the badge with the contradictions", async () => {
    const { viewer, rerender } = await drawn();
    const reject = bpmnId(toy.task("reject-order").id);
    await waitFor(() => expect(viewer.hasMarker(reject, "kp-st-hypothesis")).toBe(true));
    const shown = new Set<DisplayStatus>([...ALL_STATUSES].filter((s) => s !== "hypothesis" && s !== "contradiction"));
    rerender(<Viewer statuses={shown} />);
    await waitFor(() => expect(viewer.hasMarker(reject, "kp-st-hypothesis")).toBe(false));
    expect(viewer.hasMarker(bpmnId(toy.task("update-positions").id), "kp-st-contradiction")).toBe(false);
    expect(viewer.overlays.filter((o) => o.type === "kp-badge")).toEqual([]);
    expect(viewer.hasMarker(bpmnId(toy.task("check-order").id), "kp-st-confirmed")).toBe(true);
  });

  it("writes under a task what realises it, from the links of the process graph, and keeps it when a status is filtered out", async () => {
    const { viewer, rerender } = await drawn();
    const lines = () =>
      viewer.overlays.filter((o) => o.type === "kp-realised").map((o) => [o.element, o.html.textContent]);
    // the zoom drawn() waits for comes before React paints what lies on the diagram
    await waitFor(() =>
      expect(lines()).toEqual([
        [bpmnId(toy.task("book-settlement").id), "1 méthode"],
        [bpmnId(toy.task("notify-broker").id), "1 table"],
      ]),
    );
    // a task the code realises through an asserted link is not dashed
    const book = viewer.overlays.find(
      (o) => o.element === bpmnId(toy.task("book-settlement").id) && o.type === "kp-realised",
    );
    expect(book?.html.title).toBe("1 méthode");
    rerender(<Viewer statuses={new Set<DisplayStatus>(["confirmed"])} />);
    await waitFor(() => expect(viewer.hasMarker(bpmnId(toy.task("reject-order").id), "kp-st-hypothesis")).toBe(false));
    expect(lines()).toHaveLength(2);
  });

  it("marks the data objects and their associations, hidden on demand", async () => {
    const { viewer, rerender, container } = await drawn();
    const notice = bpmnId(settlementNotice.id);
    expect(viewer.hasMarker(notice, "kp-data")).toBe(true);
    expect(viewer.hasMarker(`${notice}_label`, "kp-data")).toBe(true);
    const association = [...viewer.elements.values()].find((e) => e.type === "bpmn:DataOutputAssociation");
    expect(association).toBeDefined();
    expect(viewer.hasMarker(association?.id ?? "", "kp-data")).toBe(true);
    expect(writesNotice.source?.id).toBe(toy.task("notify-broker").id);
    expect(container.querySelector(".bpmn-viewer")).not.toHaveClass("kp-hide-data");
    rerender(<Viewer hideDataObjects />);
    expect(container.querySelector(".bpmn-viewer")).toHaveClass("kp-hide-data");
  });

  it("gives the KanopAI id of a clicked element, of its label too, and nothing for the pool", async () => {
    const onElementClick = vi.fn();
    const { viewer } = await drawn({ onElementClick });
    const book = toy.task("book-settlement");
    viewer.click(bpmnId(book.id));
    viewer.click(`${bpmnId(toy.gateway("merge").id)}_label`);
    viewer.click("Participant_toy-settlement");
    expect(onElementClick.mock.calls).toEqual([[book.id], [toy.gateway("merge").id]]);
  });

  it("centres on an element at zoom 1 with the focus marker, and moves it", async () => {
    const book = toy.task("book-settlement");
    const { viewer, rerender } = await drawn({ centreOn: book.id });
    const box = expected.bpmn.layout.shapes.get(book.id);
    if (box === undefined) throw new Error("no box");
    await waitFor(() =>
      expect(viewer.viewboxes.at(-1)).toEqual({
        x: box.x + box.width / 2 - 400,
        y: box.y + box.height / 2 - 300,
        width: 800,
        height: 600,
      }),
    );
    expect(viewer.hasMarker(bpmnId(book.id), "kp-focus")).toBe(true);
    rerender(<Viewer centreOn={toy.task("check-order").id} />);
    await waitFor(() => expect(viewer.hasMarker(bpmnId(toy.task("check-order").id), "kp-focus")).toBe(true));
    expect(viewer.hasMarker(bpmnId(book.id), "kp-focus")).toBe(false);
  });

  it("marks the picked elements", async () => {
    const { viewer, rerender } = await drawn({ highlighted: [toy.task("check-order").id] });
    const check = bpmnId(toy.task("check-order").id);
    await waitFor(() => expect(viewer.hasMarker(check, "kp-picked")).toBe(true));
    rerender(<Viewer highlighted={[toy.task("notify-broker").id]} />);
    await waitFor(() => expect(viewer.hasMarker(check, "kp-picked")).toBe(false));
    expect(viewer.hasMarker(bpmnId(toy.task("notify-broker").id), "kp-picked")).toBe(true);
  });

  it("zooms in, out and to fit", async () => {
    const user = userEvent.setup();
    const { viewer } = await drawn();
    await user.click(screen.getByRole("button", { name: "Zoom avant" }));
    await user.click(screen.getByRole("button", { name: "Zoom arrière" }));
    await user.click(screen.getByRole("button", { name: "Ajuster" }));
    expect(viewer.zooms.slice(-3)).toEqual([
      [1.25, "auto"],
      [1, "auto"],
      ["fit-viewport", "auto"],
    ]);
  });

  it("downloads the built XML", async () => {
    const user = userEvent.setup();
    const blobs: Blob[] = [];
    const created = vi.fn((b: Blob) => {
      blobs.push(b);
      return "blob:toy";
    });
    const revoked = vi.fn();
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: revoked });
    const clicked: HTMLAnchorElement[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this);
    });
    await drawn();
    await user.click(screen.getByRole("button", { name: "Exporter BPMN" }));
    expect(clicked).toHaveLength(1);
    expect(clicked[0]?.download).toBe("toy-settlement.bpmn");
    expect(clicked[0]?.href).toBe("blob:toy");
    expect(await blobs[0]?.text()).toBe(expected.bpmn.xml);
    expect(revoked).toHaveBeenCalledWith("blob:toy");
    click.mockRestore();
  });

  it("says when the graph has no such process", async () => {
    renderViewer(<Viewer processId="no-such-process" />);
    expect(await screen.findByText(/n'est pas dans le graphe/)).toHaveTextContent(
      "Le processus no-such-process n'est pas dans le graphe process/toyapp.",
    );
    expect(FakeViewer.last().xml).toBeNull();
  });

  it("puts a failed read in the toast", async () => {
    await hub.close();
    hub = await startFakeMcp({
      tools: {
        find_elements: () => {
          throw new FakeToolError("NOT_FOUND", "no graph process/unknown");
        },
      },
    });
    connectTo(hub);
    renderViewer(<Viewer graphId="process/unknown" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("NOT_FOUND");
    expect(screen.getByText("Le diagramme n'a pas pu être construit.")).toBeInTheDocument();
  });

  it("destroys the bpmn-js viewer when it goes", async () => {
    const { viewer, unmount } = await drawn();
    unmount();
    expect(viewer.destroyed).toBe(true);
  });
});
