// « Par domaine » as a browser draws it, at the three sizes it is shown at, on an invented application as large as a
// real one: no text out of its box or over another, the width used, both sides on one scale.
import { fileURLToPath } from "node:url";
import type { ViewCell } from "@kanopai/server/contract";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FAKE_KEY, type FakeMcp, startFakeMcp } from "../fake-mcp.ts";
import { fakeTower, hubGraph, nodeRef } from "../tower/fake-tower.ts";
import { action, folder, job, largeUse, USE, withTotal } from "../tower/table-use-rows.ts";
import { CHROME, type Chrome, startChrome } from "./chrome.ts";
import { type Geometry, geometry } from "./geometry.ts";

const NAMES = [
  "Stock",
  "Orders and deliveries",
  "Billing",
  "Fleet",
  "Human resources and apprenticeships",
  "Suppliers",
  "Maintenance of the vehicles (workshop)",
  "Quality",
  "Claims",
  "Tax",
  "Archives",
  "Planning",
  "Customers",
  "Shared base",
];
const TABLES: Record<string, ViewCell[][]> = {
  STOCK_MOVEMENT_OF_THE_DAY: largeUse(),
  FEW: withTotal([
    action({ id: "a", screen: "Entry", title: "Stock entry", domain: 1, writes: true }),
    job({ id: "NIGHT", domain: 2 }),
  ]),
  NO_JOB: withTotal([
    action({ id: "a", kind: "http", button: null, domain: 1, writes: true }),
    action({ id: "b", kind: "http", button: null, domain: 2 }),
  ]),
};

const MAP = ["source", "target", "label", "count", "kind", "link", "level"];
function runView(a: Record<string, unknown>) {
  const page = (columns: string[], all: ViewCell[][]) => {
    const from = Number(a.cursor ?? 0);
    const to = from + Number(a.limit ?? 1000);
    const more = to < all.length;
    return {
      view: { key: String(a.view) },
      columns,
      rows: all.slice(from, to),
      truncated: more,
      next_cursor: more ? String(to) : null,
      elapsed_ms: 1,
    };
  };
  switch (a.view) {
    case "view:parts_map":
      return page(MAP, [["depot", null, "Depot", 0, "server", null, null]]);
    case "view:parts_status":
      return page(["part", "kind", "technologies", "gaps"], [["depot", "server", ["cpp"], 9]]);
    case "view:tables_reached":
      return page(
        ["data", "name", "entries", "code"],
        Object.keys(TABLES).map((t): ViewCell[] => [nodeRef("table", `table:${t}`, t), t, 1, 1]),
      );
    case "view:table_reach":
      return page(
        ["layer", "element", "file", "part", "below", "hops", "operations", "writes", "level", "total"],
        (TABLES.FEW as ViewCell[][]).map((r): ViewCell[] => [
          "entry",
          r[1] as ViewCell,
          null,
          "depot",
          r[USE.indexOf("code")] as ViewCell,
          2,
          ["update"],
          true,
          "asserted",
          2,
        ]),
      );
    case "view:table_use":
      return page(USE, TABLES[String((a.parameters as Record<string, unknown>).table)] ?? []);
    default:
      return page(["x"], []);
  }
}

let hub: FakeMcp;
let app: ViteDevServer;
let chrome: Chrome;

describe.skipIf(CHROME === undefined)("« Par domaine » in a browser", () => {
  beforeAll(async () => {
    const tower = fakeTower();
    tower.state.hub.parts_read_in_part = [];
    tower.state.hub.graphs.push(hubGraph("database/depot", "database"));
    hub = await startFakeMcp({
      http: tower.http,
      tools: {
        run_view: runView,
        get_element: () => ({ attributes: { components: NAMES.map((c, i) => `${c}||${folder(i + 1)}`) } }),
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

  const open = async (
    query: string,
    width: number,
    height: number,
    ready = `document.querySelector("[data-headline]")`,
  ) => {
    const at = app.httpServer?.address() as { port: number };
    const page = await chrome.open(
      `http://127.0.0.1:${at.port}/app/vues/changement?${query}`,
      width,
      height,
      `sessionStorage.setItem("kanopai.key", ${JSON.stringify(FAKE_KEY)})`,
    );
    await page.until(ready);
    await page.read("document.fonts.ready.then(() => true)");
    const look = () => page.read<Geometry>(`(${geometry.toString()})()`);
    const click = async (name: string, shown: string) => {
      await page.read(
        `[...document.querySelectorAll("section[aria-label='Dessin de la vue'] button")].find((b) => (b.ariaLabel ?? b.textContent).includes(${JSON.stringify(name)})).click()`,
      );
      await page.until(shown);
    };
    return { page, look, click };
  };
  const clean = (g: Geometry) => expect({ outside: g.outside, over: g.over }).toEqual({ outside: [], over: [] });

  describe.each([
    [1440, 900],
    [1920, 1080],
    [2560, 1291],
  ])("at %i x %i", (width, height) => {
    it("uses the width, both sides equal and on one scale, no text over another", async () => {
      const { page, look } = await open("table=STOCK_MOVEMENT_OF_THE_DAY", width, height);
      const g = await look();
      clean(g);
      expect(g.used).toBeGreaterThan(0.85);
      const [left, centre, right] = g.columns as [number, number, number];
      expect(Math.abs(left - right)).toBeLessThan(1);
      expect(centre).toBeCloseTo(Math.min(320, Math.max(210, width * 0.17)), 0);
      expect(g.scale.length).toBeGreaterThan(4);
      expect(Math.max(...g.scale) / Math.min(...g.scale)).toBeLessThan(1.02);
      await page.close();
    });

    it("stays readable with a row open, then its sheet, then the group to confirm", async () => {
      const { page, look, click } = await open("table=STOCK_MOVEMENT_OF_THE_DAY", width, height);
      await click("Human resources", `document.querySelector("section[aria-label='Écrans']")`);
      clean(await look());
      await click("actions", `document.querySelector("[aria-label=\\"Fiche de l'élément choisi\\"]")`);
      clean(await look());
      await click("programme partagé", `document.querySelectorAll("section[aria-label='Écrans']").length === 2`);
      clean(await look());
      await page.close();
    });

    it("keeps the toggle in sight and usable beside an open sheet of the technical drawing", async () => {
      const button = (name: string) =>
        `[...document.querySelectorAll("button")].find((b) => (b.ariaLabel ?? b.textContent).includes(${JSON.stringify(name)}))`;
      const { page, click } = await open("table=FEW&vue=schema", width, height, button("Nightly run NIGHT"));
      const place = `(() => { const r = ${button("Par domaine")}.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()`;
      const before = await page.read<number[]>(place);
      await click("Nightly run NIGHT", button("Fermer la fiche"));
      expect(await page.read<number[]>(place)).toEqual(before);
      // a pointer at each end of the two choices meets them, not the sheet
      const reached = await page.read<boolean>(`[${button("Par domaine")}, ${button("Schéma technique")}].every((b) => {
        const r = b.getBoundingClientRect();
        return [r.left + 3, r.right - 3].every((x) => b.contains(document.elementFromPoint(x, r.top + r.height / 2)));
      })`);
      expect(reached).toBe(true);
      const apart = await page.read<boolean>(`(() => {
        const sheet = document.querySelector("[aria-label=\\"Fiche de l'élément choisi\\"]").getBoundingClientRect();
        return ${button("Par domaine")}.getBoundingClientRect().bottom <= sheet.top && sheet.bottom <= innerHeight;
      })()`);
      expect(apart).toBe(true);
      await page.read(`${button("Par domaine")}.click()`);
      await page.until(`document.querySelector("[data-headline]")`);
      await page.close();
    });

    it.each(["FEW", "NO_JOB"])("draws the table %s", async (table) => {
      const { page, look } = await open(`table=${table}`, width, height);
      const g = await look();
      clean(g);
      expect(g.columns).toHaveLength(table === "FEW" ? 3 : 2);
      await page.close();
    });
  });
});
