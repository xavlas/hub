# @kanopai/producer-process

The CLI of the process producer (`docs/PROCESS-BRIEF.md`). As for `producers/functional`, the producer itself is an
**agent run**: an agent reads the code and the specifications, resolves every functional, technical and database name
through the MCP (search before create), and writes a delta file for graph `process/<application>`
(`catalog/process/1.0.0.yaml`). This CLI checks and submits that file as principal `process-pilot`, and turns a
process graph of the hub into a BPMN 2.0 diagram and a standalone HTML page with the evidence of every step.

## The delta header: perimeter

The delta is written by an agent run, so the run declares what it covered, as `producers/database` and
`producers/codegraph` do for their graphs. The header carries a `perimeter`, and `validate` stops with exit 2 when it
is missing or incomplete (the error shows the expected shape):

```json
{"graph": "process/pilot", "ontology": "process@1.2.0", "title": "...", "scope": ["application:pilot"],
 "perimeter": {
   "covers": "The settlement of a stock order read in SPEC564B sections 2.1.4 and 2.3.4, XSord01 and XSord02, the workshop of 2026-10-15",
   "excludes": ["the processes not modelled"],
   "depth": "lanes, tasks, events, gateways, flows; links to functional, technical and database nodes",
   "coverage": "partial"},
 "replace_scope": "graph", "tool": {"name": "kanopai-process", "version": "0.1.0"}}
```

`covers` (text) and `depth` (text) are required, `excludes` is a list (empty when nothing is left out), `coverage` is
`complete` or `partial`. The perimeter text is client material: keep it in the git-ignored delta.

## Language

Labels (`title`), descriptions and notes are in the **client's language** (French for pilot); identifiers, natural
keys, types and code stay in English (`docs/PRODUCER-GUIDE.md` 4.1). The language is fixed at discovery, in
`producers/process/DISCOVERY.md`: the graph is `replace: graph`, so a translation applied by a later delta would be
undone by the next run. `CLIENT_LANGUAGE` (default `fr`) tells `validate` which language to expect: it warns when a task
title contains an English function word (the, of, and, for, from, with, to, is, by, on, an). That is a hint only: it
misses short English titles and can flag a French title that quotes English; it is never an error. `CLIENT_LANGUAGE=en`
turns it off.

## Commands

```sh
# write: principal process-pilot, on behalf of the person who ran the agent
KANOPAI_KEY_PROCESS=dev-process-key ON_BEHALF_OF=operator \
  node producers/process/src/main.ts validate producers/process/runs/settlement.ndjson
KANOPAI_KEY_PROCESS=dev-process-key ON_BEHALF_OF=operator DIFF_FILE=/tmp/settlement.diff.json \
  node producers/process/src/main.ts submit producers/process/runs/settlement.ndjson

# read: the reader key is enough
KANOPAI_KEY_READER=dev-reader-key node producers/process/src/main.ts export-bpmn process/pilot
KANOPAI_KEY_READER=dev-reader-key node producers/process/src/main.ts render process/pilot settlement-stock-order
```

- `validate` runs offline process checks first: the header must target a process graph (`process/<application>`,
  `process@<version>`) and declare its perimeter, or the command stops with exit 2 before any call. It then warns, with the line in the file,
  about what the completeness constraints of the ontology will report after the submission: an element whose
  `process` attribute does not match its key, a flow node in no lane, a process without start or end event, a task or
  gateway without incoming or outgoing sequence flow, a task with no `realizes` or `implemented_by` (not even a
  declared gap), a sequence flow to a key that is not in the delta. Then it runs `validate_delta` and prints what
  `producers/functional` prints (counts, errors by line, unknown anchors, missing endpoints, effective evidence
  families).
- `submit` does the same, then opens a submission, appends in chunks, closes, polls `get_submission` and prints the
  diff with its `diff_hash`. The submission code is the one of `producers/functional` (the package depends on it, as
  `producers/elevation` does), so both producers submit the same way.
- `export-bpmn <graph id> [process id]` reads the graph through the MCP read operations (`get_graph`, every node and
  link with `find_elements`, the evidence of each with `get_evidence`), and writes one `<process id>.bpmn` per process
  of the graph (or for the one process given).
- `render <graph id> [process id]` writes, per process, the `.bpmn`, a JSON sidecar `<process id>.json` and a
  standalone page `<process id>.html`.

Files go to `OUT_DIR`, by default `producers/process/runs/<graph id>/` (git-ignored).

| Variable | Default | Meaning |
|---|---|---|
| `KANOPAI_MCP_URL` | `http://localhost:3000/mcp` | MCP endpoint |
| `KANOPAI_KEY_PROCESS` | none | key of `process-pilot`, for `validate` and `submit` (`dev-process-key` in the dev compose) |
| `KANOPAI_KEY_READER` | none | key for `export-bpmn` and `render` (`dev-reader-key`) |
| `KANOPAI_API_KEY` | none | overrides both; the workshop submits its `human` evidence as a person (`dev-operator-key`) |
| `ON_BEHALF_OF`, `CHUNK_SIZE`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS`, `DIFF_FILE` | | as for `producers/functional` |
| `CLIENT_LANGUAGE` | `fr` | language of the labels, for the English-title hint of `validate` |
| `OUT_DIR` | `producers/process/runs/<graph id>/` | where `export-bpmn` and `render` write |
| `GENERATED_AT` | now | timestamp written in the sidecar (tests set it) |

Exit codes: `0` valid, applied or written, `2` validation errors (or instructed `invalid`), `3` pending_review, `4`
delta file unreadable, `1` anything else (no key, unknown graph or process, a graph of another ontology).

## The BPMN export

One BPMN 2.0 `definitions` per process: a collaboration with one participant (the pool) whose process holds a lane
set (one lane per `lane`, in `order`), the tasks (`task_kind` gives the BPMN task type: `userTask`, `serviceTask`,
`scriptTask`, `manualTask`, `sendTask`, `receiveTask`, `businessRuleTask`, `task`), the events (start, end,
intermediate catch for a message or timer trigger, intermediate throw otherwise; message and timer event
definitions), the gateways (exclusive with its `default` flow, parallel), the sequence flows (a condition becomes the
flow name and, out of a gateway, a `tFormalExpression`), the data objects (`dataObject` and `dataObjectReference`,
with data input and output associations from `uses_data` by `access`) and the message flows (in the
collaboration). Ids are NCNames derived from the natural keys (`task:p/book-settlement` gives `task_book-settlement`);
the sidecar maps each id back to its key.

The layout and the XML are computed by `packages/bpmn` (`@kanopai/bpmn`, shared with the frontend). The BPMN DI is a
simple layered layout: one row per lane from the top; flow nodes in columns by their longest path
from the start along sequence flows, left to right, after removing the back edges a depth-first search finds (a loop
is drawn under the nodes, back to the left); nodes of one lane in one column stack in sub-rows; data objects sit
under the pool, near the tasks that use them. Edges are orthogonal. A flow node in no lane goes to a lane
"(no lane)" so that the file stays valid and the defect stays visible.

**Validation.** The BPMN 2.0 XSD is not available offline on this machine, nor is bpmn-js or bpmn-moddle in the
package store, so the unit tests check what a viewer needs: unique ids, every sequence flow resolved and mirrored in
the `incoming` and `outgoing` of its ends, every flow node in exactly one lane, a DI shape for the pool, every lane,
flow node and data object, a DI edge with waypoints for every flow and association, shapes inside their lane and
left to right along the sequence, and well-formedness with `xmllint` when it is installed. Element order follows the
XSD (`documentation`, `incoming`, `outgoing`, `property`, data associations, event definitions). To validate against
the schema, download the OMG files (`BPMN20.xsd`, `Semantic.xsd`, `BPMNDI.xsd`, `DC.xsd`, `DI.xsd`) into one directory
and run `xmllint --noout --schema BPMN20.xsd <process>.bpmn`; or open the file in https://demo.bpmn.io or Camunda
Modeler. A message flow between two lanes of one pool is accepted by the schema and drawn by bpmn-js, but BPMN
semantics reserve message flows for different pools: a modeler's linter may flag it.

## The sidecar and the page

`<process id>.json` (`format: kanopai-process-sidecar/1`) holds the graph id and version, the process, counts, and
`elements`, keyed by BPMN id: for the process, each lane, flow node, data object and flow, its natural key, type and
kind, lane, `status`, `confidence`, `level_basis` and the kernel's next step, a declared gap, its attributes, its
evidence (family, declared family, polarity, citation, note, target as `<graph>::<key>` or URI, principal, date,
overruled), and its links that leave the diagram (`realizes`, `implemented_by`, `uses_data`, `message_flow`), each
with its status, level, gap, attributes (`basis`, `access`), evidence, and the node at the other end (graph, type,
natural key, label), grouped by layer: functional, technical, data_access, database, process, gap (an
`unresolved_reference`).

`<process id>.html` embeds the XML and the sidecar as JSON script blocks and draws the diagram itself from the BPMN DI
of the XML (inline SVG, no library). It loads nothing from the network: no server, no build step, it opens on a closed
workstation. Elements are coloured by status; a click on a task, an event or a gateway opens the side panel with its
status, level, evidence and links. Every text comes from the sidecar through `textContent`, never as HTML. A frontend
reads the `.bpmn` and `.json` files; `window.KanopaiProcess.show(id)` opens the panel of an element.

## Retranslating existing labels

The 20 task labels of `process/pilot` were written in English before the language rule. A catch-up delta restates
them in French; it is client vocabulary, so it stays in the git-ignored `producers/process/runs/`. Procedure:

1. Export the graph: `find_elements` on `process/pilot`, `kind: node`, `type: task`, 200 per page, with the reader
   key (`export-bpmn` and `render` read the same data). Keep each task's key, attributes and links.
2. Write `producers/process/runs/retranslate-labels.ndjson`: the header as above (same perimeter as the discovery run),
   then each task as a whole `upsert_node` (an upsert carries the complete state) with its French `title`; every other
   attribute and the natural key unchanged. Do not touch the lanes, events, flows or links. Keep the evidence other
   principals deposited as it is: the delta adds only its own evidence (the `document` citation of the retranslation),
   and does not use `replace_scope`.
3. `KANOPAI_KEY_PROCESS=dev-process-key ON_BEHALF_OF=operator node producers/process/src/main.ts validate <file>`; fix
   until there are no errors and no "looks English" warning on tasks.
4. `submit` the same file as `process-pilot` with `ON_BEHALF_OF=operator`. Rewriting a node another principal wrote
   may require a review (`removes_other_contributors`): a second person (`steward`) approves it.
5. A later re-discovery replaces the graph and must carry the French titles: give the discovery agent this delta's
   titles, or run `DISCOVERY.md` with the language rule, which makes it write them itself.

## Confidentiality

Process deltas and generated pages hold client text (task names, descriptions, citations). Keep them in
`producers/process/runs/`, which is git-ignored, or in a scratch directory; never commit them.

## Tests

`pnpm test:unit` covers a synthetic process (3 lanes, 6 tasks, 2 gateways, 2 events, a data object, a message flow,
links to functional, technical and database nodes, two declared gaps): the sample passes the kernel's item validation
against the published ontology and the offline checks (`test/sample.test.ts`, `test/checks.test.ts`), the paged
read and the grouping by process (`test/read.test.ts`), and the CLI end to end against a fake MCP over HTTP: the keys used, the
submission, the files written, the sidecar and the HTML page (`test/cli.test.ts`, `test/fake-hub.ts`).
The BPMN XML and DI structure are tested in `packages/bpmn` (`packages/bpmn/test/bpmn.test.ts`).
