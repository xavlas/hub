# frontend

The control tower of the KanopAI hub (docs/AGENTIC-BRIEF.md section 8): four entries, Explorer (landing), Views,
Catalog and Hub, in one frame. React 19, TypeScript, Vite 6, react-router. No backend of its own and no UI library:
the browser calls the hub's MCP endpoint (`POST /mcp`, JSON-RPC `tools/call`) and the tower routes under `/app/api/`
and `/app/keys` with the person key, and the static build is served by the KanopAI server under `/app`, same origin.
The look follows the tower mockups (kept outside the repository, `local/tour-maquettes/`): white board, one navy
panel per screen, Ubuntu, inline values; one French word and one encoding per meaning (`src/tower/words.ts`,
`src/tower/ui/text.tsx`).

## Layout

| Path | What |
|---|---|
| `src/mcp/client.ts` | `call(name, args)`: one MCP tool, typed on `ToolInputs` / `ToolOutputs` of `server/src/contract` (path alias `@kanopai/server/contract`, types and constants only, bundled). Bearer key from `sessionStorage`, page sizes and depths lowered to the contract's `LIMITS`. Every failure is a `KanopaiError` with `code` and `hint`. |
| `src/mcp/key.ts` | The person key in `sessionStorage` (never a cookie, never a URL); a key the hub refuses wakes the key gate. |
| `src/tower/KeyGate.tsx` | Asks the key once, checks it with `whoami`. |
| `src/tower/Frame.tsx`, `context.tsx`, `paths.ts` | The frame (bar, header with the platform pills, rail and drawer, breadcrumb and status line, provenance), the shared platform and hub status (`GET /app/api/hub`, every minute), the routes. |
| `src/tower/api/` | The tower's data: `http.ts` (hub status, catalog, views, delete and export a view, keys), `mcp.ts` (the views the screens run, grant and refuse), `hooks.ts` (`useLoad`, `useAction`, one hook per read). |
| `src/tower/ui/` | The shared components of the mockups with their exact values: text and colours by role, controls, panels and cards, the read states (`Await`), and `Gauges`: the indicators of the platform sheet (thick arc, rounded ends, coloured part for what is shown, dark grey for the rest: applications, elements and links shown out of the hub's, and how recent the last read of the code is over 30 days). |
| `src/tower/graph/draw.ts` | Node radii, edge width, node and label colours by state. |
| `src/tower/explorer/` | The Explorer (`docs/EXPLORER-BRIEF.md`): the map of every graph, opened circle by circle (`ExplorerMap`), the search, the thread from an element (`ThreadView`), « Tout voir » on a canvas (`EverythingMap`), families, floors and loops computed by the screen (`structure.ts`, `level.ts`), a seeded placement (no d3-force) and the side sheet. |
| `src/tower/views/` | The gallery, an opened view, the floors view and the forms (table, paths, map, diagram, process). |
| `src/tower/catalog/` | The ontology cards, the schema layout and drawing, the navy panel. |
| `src/tower/hub/` | The Hub tab (`docs/HUB-TAB-BRIEF.md`): the graphs with what their reader read and set aside, the activity, what waits with grant and refuse, the reading to sort, the keys panel (the list for the referent alone). |
| `src/components/bpmn/` | The BPMN viewer (bpmn-js and its minimap) and `LazyBpmnViewer`, used by the process form of an opened view; with `StatusChip`, `realisation.ts`, `Button`, `Toast` and `src/labels.ts`, which it needs. |
| `test/fake-mcp.ts`, `test/tower/fake-tower.ts` | A fake hub over HTTP, and the tower routes and views it answers for the screens' tests. |

Routes, under the router basename `/app`: `/` (Explorer; its address keeps the whole state, `docs/DESIGN.md` lists the parameters), `/vues`,
`/vues/<slug>?<parameter>=<value>`, `/catalogue?ontologie=<name>`, `/hub`. Any application name opens the Explorer
centred on it (`explorerPath`). bpmn-js, its minimap and their CSS are the chunk `bpmn` of the build, loaded only by
`LazyBpmnViewer`; `test/lazy-bpmn.test.ts` walks the static imports from `main.tsx` to keep the library out of the
entry.

## BPMN viewer

`src/components/bpmn/BpmnViewer.tsx` draws one process of a `process` graph: props `graphId` and `processId` (the
process attribute, the natural key or the element id of the process node). It reads the graph through `find_elements`
(the nodes, then one call per relation class for the links, as `producers/process/src/read.ts` does), groups it with
`processesOf` and writes the XML with `toBpmn` of `@kanopai/bpmn` (`diagram.ts`), and imports it in the bpmn-js
`NavigatedViewer` (17.11.1, the version `producers/process` loads from its CDN) with the minimap of
`diagram-js-minimap` (5.2.0, imported by its ESM path). Optional props: `centreOn` (an element id, centred at zoom 1
with the `kp-focus` marker), `highlighted` (ids marked `kp-picked`), `statuses` (the statuses whose markers are
painted), `hideDataObjects`, `onElementClick(elementId)`, `onLoad(diagram)` (the built diagram). Tasks,
gateways and events carry a marker `kp-st-<status>` (confirmed: border #00828E, asserted: border #0058AB,
hypothesis: fill #D4D3F1, gap: fill #FEB100, contradiction: border and a `kp-badge` overlay #FF816E); the toolbar has
zoom in, out, fit and "Exporter BPMN" (a download of the built XML). The evidence is the inspector's business, not
the viewer's.

In the tests, `test/process/fake-bpmn.ts` replaces `bpmn-js/lib/NavigatedViewer` at the module boundary
(`vi.mock("bpmn-js/lib/NavigatedViewer", () => import("./fake-bpmn.ts"))`): jsdom has no SVG geometry (`getBBox`,
`transform.baseVal`), so the real viewer cannot draw there. `test/process/bpmn-real.test.ts` still loads the real
bpmn-js with the minimap and parses the built XML with its own BPMN parser. The viewer catches a failure to
start, so a screen test that does not mock bpmn-js still renders.

## Run

With a hub on `http://localhost:3000` (the podman stack):

```sh
pnpm install
pnpm --filter frontend dev          # http://localhost:5173/app/
```

The dev server proxies `/mcp`, `/health`, `/app/api` and `/app/keys` to the hub (`KANOPAI_HUB_URL` to point elsewhere). Open `/app/`, type your person key (`compose/.env`); it stays in the tab's `sessionStorage`.

## Test

```sh
pnpm test:unit                       # the repo's unit tests, the frontend project included
pnpm exec vitest run --project frontend
```

The tests run in the `frontend` project of the root `vitest.config.ts` (jsdom, Testing Library) against `test/fake-mcp.ts`. A screen test starts the fake, points the client at it and renders the application at a path:

```ts
const tower = fakeTower();                 // the tower routes and views, state editable per test
const hub = await startFakeMcp({ http: tower.http });
connectTo(hub);                            // setHubOrigin + the fake key in sessionStorage
renderApp("/hub");
// hub.calls: every tools/call with its arguments; hub.requests: the plain HTTP requests; hub.submissions: the writes
await hub.close();
```

The tower's screens read the small platform of `test/tower/fake-tower.ts` (`application:shop`, its parts map, the hub status, catalog, views and keys). The older fixtures are a synthetic application (`application:toyapp`, the toy settlement process: 3 lanes, 6 tasks, 2 gateways, 2 events; a submission under review; four stored views in graph `views`, one per presentation, with what `run_view` returns for each: `runToyView`). The fake hub's `run_view` checks the declared parameters and pages the rows with `limit` and `cursor`. Test files add what they need in their own fixture files (`fixtures/process-view.ts`) or through `startFakeMcp({ tools })`. `test/setup.ts` gives every `findBy` 5 s: the lazy chunks load cold in each test file. No client vocabulary in tests or fixtures.

## Build and serving

```sh
pnpm --filter frontend build         # type check, then frontend/dist with base /app/
```

`frontend/dist` is not committed. The KanopAI server serves it under `/app` (built in the server image), and falls back to `index.html` for the screens' paths so that a reload of `/app/vues` works.

### Motion between screens

`frontend/public/kanopai-motion.js` is a plain script, copied to `dist` and loaded by `index.html` before the app. It hooks `history.pushState` and `replaceState` and animates the DOM with the Web Animations API, so the React screens stay untouched. By change of address: a deeper level zooms, another section slides, a change of grouping, width, depth, links, certainty or graph layer glides each circle to its new place, and choosing another element in the same graph (`choix`, `point`, `application`, `component`) glides the circles if the layout moves and fades the right-hand panel in with its new content. It does nothing under `prefers-reduced-motion`. Off for one browser: `localStorage.setItem("kanopai-motion", "off")`.
