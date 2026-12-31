# OFBiz fixtures

Payloads of the demo hub (Apache OFBiz, `kanopai-v0.19-darwin-arm64`, principal `agent`), recorded on 2026-10-22 with
`node demo/ofbiz/load/mcp.ts <hub dir> agent <tool> '<json>'`, which reads the key itself and never prints it. OFBiz is
public code; the files hold no key.

| File | Call |
|---|---|
| `anchors.json` | `find_anchors {anchor_type: "application", limit: 100}` |
| `containment.json` | `find_elements {graph_id: "anchors", kind: "link", type: "application_contains", limit: 100}` |
| `graphs.json` | `list_graphs {anchor_id, limit: 100}` for the platform and each of its ten components, by anchor |
| `task-element.json`, `task-evidence.json` | `get_element`, `get_evidence` of the task « Store the order » (re-recorded on the hub of 0095f95: its level basis is `realized_unverified`, 83 `implements` links being hypotheses) |
| `gateway-element.json`, `gateway-evidence.json` | the same for the gateway « Shipment packed » of `process/ofbiz-order`: two evidences declared `document` and counted `inference` |
| `submissions-ofbiz-order.json` | `list_submissions {graph_id: "process/ofbiz-order"}`: the one submission, applied (the hub has no review pending; the tests turn it into a `pending_review` one) |
| `submission-ofbiz-order.json` | `get_submission` of that submission: its summary and its structural diff, whose totals the steward page reads |
| `submission-diff-status-transitions.json` | `get_submission_diff` of that submission, section `status_transitions` (an empty page: an applied clean submission has no impact, no retired element, no transition elsewhere) |
| `traverse-task-default.json` | `traverse` from that task, depth 1, every class, both directions, no `graphs` (3 links, 13 on the frontier) |
| `traverse-task-scoped.json` | the same with `graphs` = `STORE_ORDER_GRAPHS` (16 links, the frontier empty) |
| `search-ofbiz.json`, `search-ofbiz-order.json` | `search_existing {text: "Store the order", limit: 20}` on the platform and on Order |
| `system-map.json` | `run_view {view: "view:system_map", parameters: {application: "application:ofbiz"}, limit: 200}`: 69 rows, 11 applications and 58 rows of edges that make 38 pairs |
| `catalog.json` | `get_catalog {}` cut to the six ontologies the graphs use (all their versions); every `description` emptied, the type names and link classes as the hub declares them |
| `graph-process.json`, `graph-technical.json` | `get_graph` of `process/ofbiz-order` and of `technical/ofbiz` |
| `processes.json` | `find_elements {graph_id: "process/ofbiz-order", kind: "node", type: "process", limit: 50}`: « Order to cash » |
| `technical-elements.json` | `find_elements {graph_id: "technical/ofbiz", kind: "node", limit: 50}`: the first page of the code graph, 28 known elements and 22 gaps |

**The anchors' names.** `anchors.json` and `containment.json` carry the readable names and one-line descriptions of
`demo/ofbiz/load/anchors.ndjson` (« Apache OFBiz » for the platform, « OFBiz Framework » for the shortened component).
The demo hub of 2026-10-22 holds the older ones (`ofbiz`, « Application ofbiz, declared on site with kanopai app add. »,
boilerplate descriptions), because the file was changed after it was loaded: only the `label`, `attributes.name` and
`attributes.description` of the eleven anchors and the two ends of the ten containment links were edited by hand, the rest
is as the hub answered. Reload the demo hub from the file to record them again.
Round 4 phase 4 (package 11): the eleven descriptions of `anchors.json` are the French ones of `anchors.ndjson` (text replaced by hand,
the names unchanged); `containment.json` carries only the ids of the ends, not their descriptions. The hub on the machine still
holds the English descriptions until it is reloaded from the file.


`picker-elements.json` and the tasks of the process graph by `type`, `label_contains` (any case) and `file_path_prefix`, as the
hub does over the whole graph: a page is a sample, so a search that the hub would answer from elsewhere in the graph finds
nothing here. The initiative views and the target-process view have no payload: no graph of the hub holds an initiative.
