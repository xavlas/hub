# @kanopai/bpmn

The BPMN 2.0 export of a KanopAI process graph (`catalog/process/1.0.0.yaml`), as pure functions: a process model in,
BPMN 2.0 XML with its BPMN DI layout out. It was `producers/process/src/bpmn.ts`; it is now shared by the process
producer (`export-bpmn`, `render`) and by the frontend, which reads the process through the MCP (`get_graph`,
`find_elements`, `get_evidence`) and builds the XML in the browser for bpmn-js.

The package has no dependency and uses no Node API (no `fs`, `path`, `process`, `Buffer`): a unit test checks that
its sources import only their own modules. Nothing of the process ontology enters the server.

## API

| Export | What it does |
|---|---|
| `processesOf({ nodes, links })` | Groups the nodes and links of a process graph by process (`process` attribute): lanes, flow nodes, data objects, sequence flows, message flows, data associations, lane of each flow node. Generic: it returns the elements it was given, so an `ElementView` of the contract stays an `ElementView`. |
| `toBpmn(process, graphId, tool?)` | The XML, the BPMN id of each KanopAI element id (`bpmnIds`), and the layout. `tool` fills `exporter` and `exporterVersion` (default `kanopai-process` `0.1.0`). |
| `layout(process)`, `ranks(nodes, edges)` | The DI layout alone: pool, lanes, shapes (by element id), column of each flow node. |
| `boxOf(layout, id, processId?)`, `centreOf(layout, id, processId?)` | The box or centre of a flow node, data object or lane (the pool when `id` is `processId`), in diagram coordinates; `null` when the diagram does not draw it. To centre a viewer on the element of a question. |
| `diagramBounds(layout)` | The box of the whole diagram, data objects under the pool included, to fit a viewer. |
| `escapeXml`, `BPMN_NS`, `NO_LANE` | Helpers and constants. |
| types | `BpmnElement`, `BpmnEndpoint`, `AttrValue`, `ProcessModel<E>`, `Layout`, `Box`, `BpmnExport`. |

`BpmnElement` is structural (`id`, `type`, `natural_key`, `label`, `attributes`, and `source`/`target` with `id` and
`natural_key` for links): an `ElementView` of `server/src/contract` fits it as is, so the package does not import the
contract. In bpmn-js, the element of a KanopAI id is `elementRegistry.get(bpmnIds.get(id))`; the DI coordinates of
`boxOf` are the ones bpmn-js draws, so `canvas.scrollToElement` and `canvas.zoom` work on either.

The layout and the XML rules (column ranks along sequence flows with back edges removed, one row per lane, data
objects under the pool, element order of the XSD) are described in `producers/process/README.md`.

## Consuming it

The package ships its TypeScript sources: `exports` points at `./src/index.ts`, and the modules import each other with
`.ts` extensions and `import type`, with no `enum`, no namespace and no parameter property (`erasableSyntaxOnly` in the
root `tsconfig.json`).

- **Node 24** (the producer, the CLI, Vitest): add `"@kanopai/bpmn": "workspace:*"` to the dependencies and
  `import { toBpmn } from "@kanopai/bpmn"`. Node strips the types at load time; there is no build step, as for every
  package of the monorepo.
- **Vite** (the frontend): add the same workspace dependency and import `@kanopai/bpmn`. pnpm links the package
  into `node_modules`, Vite resolves `exports` to `src/index.ts` and transpiles it with esbuild like the app's own
  sources (`.ts` import specifiers are resolved by Vite). With `"moduleResolution": "bundler"` in the frontend's
  `tsconfig`, add `"allowImportingTsExtensions": true` so that type checking accepts the `.ts` specifiers. If a
  setup does not follow the symlink, an alias does the same: `resolve.alias: { "@kanopai/bpmn":
  fileURLToPath(new URL("../packages/bpmn/src/index.ts", import.meta.url)) }`. `sideEffects: false` lets Vite drop
  what the app does not use.

## Tests

`pnpm test:unit` runs `test/bpmn.test.ts` on a synthetic process (`test/sample.ts`: 3 lanes, 6 tasks, 2 gateways,
2 events, a data object, a message flow): the grouping, the XML structure (unique ids, every sequence flow resolved
and mirrored in `incoming`/`outgoing`, lanes covering every flow node, gateway default and condition, message flow,
data associations), the DI (a shape per element inside its lane, an edge per flow, left to right), `ranks` on a loop
and a join, the layout helpers, the browser-safety of the sources, and well-formedness with `xmllint` when it is
installed.
