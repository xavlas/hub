// @vitest-environment jsdom
// The standalone page run in a browser-like document without network: its own script draws the diagram from the BPMN
// DI of the embedded XML (pool, lanes, every flow node coloured by its status, the flows), and a click on a step fills
// the panel with its evidence and links. Nothing is fetched.
import { toBpmn } from "@kanopai/bpmn";
import { afterEach, describe, expect, it, vi } from "vitest";
import { processesOf, readGraph } from "../src/read.ts";
import { renderHtml } from "../src/render.ts";
import { buildSidecar } from "../src/sidecar.ts";
import { fakeHub } from "./fake-hub.ts";
import { memoryClient } from "./read.test.ts";
import { HEADER, ITEMS, P } from "./sample.ts";

// The few DOM members the test reads, typed here: the repository's TypeScript settings hold no DOM library.
interface Node {
  textContent: string | null;
  innerHTML: string;
  getAttribute(name: string): string | null;
  querySelector(selector: string): Node | null;
  querySelectorAll(selector: string): ArrayLike<Node>;
  dispatchEvent(event: unknown): boolean;
  click(): void;
}
const dom = globalThis as unknown as {
  document: { body: Node; getElementById(id: string): Node | null; querySelector(s: string): Node | null };
  MouseEvent: new (type: string, init: object) => unknown;
};
const all = (n: Node | null | undefined, selector: string) => Array.from(n?.querySelectorAll(selector) ?? []);

async function page(): Promise<string> {
  const hub = fakeHub(HEADER, ITEMS);
  const read = await readGraph(memoryClient(hub.handlers), HEADER.graph);
  const [p] = processesOf(read);
  if (p === undefined) throw new Error("no process");
  const bpmn = toBpmn(p, HEADER.graph);
  return renderHtml(bpmn.xml, buildSidecar(read, p, bpmn.bpmnIds, "2026-12-02T12:00:00Z", { name: "t", version: "0" }));
}

/** Loads the page's body into the test document and runs its inline script, as a browser would. */
function open(html: string): void {
  dom.document.body.innerHTML = html.slice(html.indexOf("<body>") + 6, html.indexOf("</body>"));
  const scripts = all(dom.document.body, "script:not([type])");
  expect(scripts).toHaveLength(1);
  new Function(scripts[0]?.textContent ?? "")();
}

afterEach(() => {
  dom.document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("the standalone process page", () => {
  it("loads nothing from the network", async () => {
    const html = await page();
    expect(html).not.toMatch(/<(script|link|img|iframe)[^>]+(src|href)=/);
    expect(html).not.toMatch(/https?:\/\/(?!www\.(w3|omg)\.org\/)/);
  });

  it("draws the pool, the lanes, every flow node with its status, and the flows", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    open(await page());
    const svg = dom.document.querySelector("#canvas svg");
    expect(svg).not.toBeNull();
    expect(all(svg, "rect.pool")).toHaveLength(1);
    expect(all(svg, "rect.lane")).toHaveLength(3);
    const shapes = all(svg, "g.shape");
    // 6 tasks, 2 gateways, 2 events and the data object.
    expect(shapes).toHaveLength(11);
    expect(shapes.filter((g) => g.querySelector("rect.body"))).toHaveLength(6);
    expect(shapes.filter((g) => g.querySelector("polygon.body"))).toHaveLength(2);
    expect(shapes.filter((g) => g.querySelector("circle.body"))).toHaveLength(2);
    const book = svg?.querySelector('g[data-id="task_book-settlement"]');
    expect(book?.getAttribute("class")).toContain("kp-hypothesis");
    expect(
      all(book, "tspan")
        .map((t) => t.textContent)
        .join(" "),
    ).toBe("Book the settlement");
    expect(all(svg, "polyline.flow")).toHaveLength(10);
    expect(all(svg, "polyline.message")).toHaveLength(1);
    expect(all(svg, "text").some((t) => t.textContent === "order valid")).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("shows the process, then the evidence and links of a step clicked", async () => {
    open(await page());
    const panel = dom.document.getElementById("panel");
    expect(panel?.querySelector("h2")?.textContent).toBe("Settlement of a toy order");
    dom.document
      .querySelector('g[data-id="task_book-settlement"]')
      ?.dispatchEvent(new dom.MouseEvent("click", { bubbles: true }));
    expect(panel?.querySelector("h2")?.textContent).toBe("Book the settlement");
    expect(panel?.textContent).toContain(`task:${P}/book-settlement`);
    expect(panel?.textContent).toContain("§2.3.4 Book the settlement");
    expect(panel?.textContent).toContain("technical/toyapp::file:Executables_server/XToy01/XToy01.cpp");
    expect(panel?.textContent).toContain("database/toyapp::table:SORD");
    expect(dom.document.querySelector('g[data-id="task_book-settlement"]')?.getAttribute("class")).toContain(
      "selected",
    );
  });

  it("zooms with its buttons", async () => {
    open(await page());
    const svg = dom.document.querySelector("#canvas svg");
    const before = Number(svg?.getAttribute("width"));
    all(dom.document.body, ".zoom button")
      .find((b) => b.textContent === "+")
      ?.click();
    expect(Number(svg?.getAttribute("width"))).toBeCloseTo(before * 1.25, 5);
  });
});
