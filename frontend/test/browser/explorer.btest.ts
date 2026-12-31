// The Explorer as a browser draws it, at the three sizes it is shown at, on invented hubs: no name out of the frame or
// over another, the width used, in every state of the map; and the gestures a test page cannot make by itself.
import { fileURLToPath } from "node:url";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FAKE_KEY, type FakeMcp, startFakeMcp } from "../fake-mcp.ts";
import { documentsOnly, type InventedHub, monolith, platform } from "../tower/explorer/invented.ts";
import { fakeTower } from "../tower/fake-tower.ts";
import { CHROME, type Chrome, startChrome } from "./chrome.ts";
import { type MapGeometry, mapGeometry } from "./map-geometry.ts";

const HUBS: Record<string, InventedHub> = { monolith: monolith(), platform: platform(), documents: documentsOnly() };

const SIZES = [
  [1440, 900],
  [1920, 1080],
  [2560, 1291],
] as const;
const STOCK = "dans=comp:/Stock";
const CLASS = `${STOCK}&dans=el:technical/depot|src/stock/stock01.cpp%23Stock01`;
/** Name, hub, address, and the part of the width a well filled map uses at least. */
const STATES: [string, string, string, number][] = [
  ["the starting map", "monolith", "", 0.6],
  ["a chosen component", "monolith", "component=Stock", 0.6],
  ["families", "monolith", "regrouper=familles", 0.6],
  ["levels", "monolith", "regrouper=etages", 0.4],
  ["loops", "monolith", "regrouper=boucles", 0.4],
  ["kinds", "monolith", "regrouper=genre", 0.5],
  ["contents", "monolith", "depth=2", 0.6],
  ["contents of contents", "monolith", "depth=3", 0.6],
  ["an opened component", "monolith", STOCK, 0.6],
  ["an opened component, twenty classes, every link", "monolith", `${STOCK}&largeur=20&liens=tous`, 0.55],
  ["the levels of an opened component", "monolith", `${STOCK}&largeur=20&regrouper=etages`, 0.4],
  ["an opened class", "monolith", CLASS, 0.3],
  ["the screens by clicks", "monolith", "dans=graph:web_ui/depot@&largeur=tous&regrouper=etages", 0.6],
  ["several applications", "platform", "application=orders", 0.5],
  ["documents only", "documents", "", 0.4],
];

let hub: FakeMcp;
let app: ViteDevServer;
let chrome: Chrome;
let shown = "monolith";

describe.skipIf(CHROME === undefined)("the Explorer in a browser", () => {
  beforeAll(async () => {
    const tower = fakeTower();
    tower.state.hub.parts_read_in_part = [];
    hub = await startFakeMcp({
      http: tower.http,
      tools: {
        run_view: (a) => (HUBS[shown] as InventedHub).runView(a),
        get_element: (a) => (HUBS[shown] as InventedHub).getElement(a),
      },
    });
    process.env.KANOPAI_HUB_URL = hub.origin;
    app = await createServer({
      root: fileURLToPath(new URL("../..", import.meta.url)),
      logLevel: "error",
      server: { port: 0, host: "127.0.0.1", hmr: false },
    });
    await app.listen();
    chrome = await startChrome(CHROME as string);
  });
  afterAll(async () => {
    await chrome?.close();
    await app?.close();
    await hub?.close();
  });

  const open = async (on: string, query: string, width: number, height: number) => {
    shown = on;
    const at = app.httpServer?.address() as { port: number };
    const page = await chrome.open(
      `http://127.0.0.1:${at.port}/app/?${query}`,
      width,
      height,
      // the state once settled, not the way there
      `sessionStorage.setItem("kanopai.key", ${JSON.stringify(FAKE_KEY)});
       const all = window.matchMedia.bind(window);
       window.matchMedia = (q) => q.includes("reduced-motion") ? { matches: true, addEventListener() {}, removeEventListener() {} } : all(q);`,
    );
    await page.until(
      `document.querySelector("svg[data-map] [data-circle]") && !document.body.innerText.includes("les liens arrivent")`,
    );
    await page.read("document.fonts.ready.then(() => new Promise((r) => setTimeout(() => r(true), 250)))");
    return { page, look: () => page.read<MapGeometry>(`(${mapGeometry.toString()})()`) };
  };

  describe.each(SIZES)("at %i x %i", (width, height) => {
    it.each(STATES)("%s: every name readable, the width used", async (_, on, query, least) => {
      const { page, look } = await open(on, query, width, height);
      const g = await look();
      expect({ outside: g.outside, over: g.over, covered: g.covered }).toEqual({ outside: [], over: [], covered: [] });
      expect(g.used).toBeGreaterThan(least);
      expect(g.circles).toBeGreaterThan(1);
      await page.close();
    });
  });

  it("drags a circle, zooms with the wheel, and comes back with « Recentrer »", async () => {
    const { page } = await open("monolith", "", 1440, 900);
    const at = `(() => { const r = document.querySelector('[data-circle="comp:/Billing"] circle').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2, r.width]; })()`;
    const before = await page.read<number[]>(at);
    await page.read(`(() => {
      const [x, y] = ${at};
      const g = document.querySelector('[data-circle="comp:/Billing"]');
      const send = (on, type, dx) => on.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x + dx, clientY: y }));
      send(g, "pointerdown", 0); send(g, "pointermove", 30); send(g, "pointermove", 60); send(g, "pointerup", 60);
    })()`);
    const dragged = await page.read<number[]>(at);
    expect((dragged[0] as number) - (before[0] as number)).toBeGreaterThan(40);
    await page.read(`(() => {
      const map = document.querySelector("svg[data-map]");
      const r = map.getBoundingClientRect();
      map.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -300, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
    })()`);
    const closer = await page.read<number[]>(at);
    expect(closer[2] as number).toBeGreaterThan((dragged[2] as number) * 1.5);
    await page.read(`document.querySelector('button[aria-label="Recentrer"]').click()`);
    await page.until(`Math.abs(${at}[2] - ${before[2]}) < 0.5`);
    await page.close();
  });
});
