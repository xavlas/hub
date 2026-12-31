# @kanopai/producer-descriptors

The reader of the JSON descriptors of the pilot data layer (`<codebase>/JSON/<Objet>.json`), decided by the product owner on 2026-10-15 after the Pro*C bridge (`docs/measurements/proc-bridge.md` sections 5.4 and 5.5). The bridge gave the 6,446 Pro*C functions technical nodes, but no executable reaches them: the C++ data layer (`DB<Objet>`, derived from the `PlDBClass` template) never calls a Pro*C function by name. The only place where an operation of a DB class meets its Pro*C function is the descriptor of the object:

```json
{ "objet": "Allowance", "si": "SI_allow", "table": "ALLOW", "fields": [...],
  "fonctions": [ { "nom": "SelectCle", "pcFonction": "PCALLOWSelectCle", "params": [...], "sortie": "void" }, ... ] }
```

The producer turns each such entry into a `descriptor_binding` link of `data_access@1.2.0` (`catalog/data_access/1.2.0.yaml`), from the technical node of the operation to the technical function node of the Pro*C function, and submits them to `data_access/<app>` as principal `scan-pilot` (the data-access scanner's principal, key `dev-scan-key` in the dev compose). The elevation (`producers/elevation`) follows these links, so a traversal goes executable → business class → DB class → Pro*C function → table or column.

**What a binding says.** It records what the descriptor declares: "operation `nom` of the DB class of `objet` is implemented by `pcFonction`". It is not a call read in the C++ code: in pilot `PlDBClass<SC, SI, CLASS>::SelectCle` builds its own `select ... from GetTable() where ...` and runs it through `IPlStatement`. The descriptor is the generator's mapping between the historical `T<Objet>` classes and the Pro*C functions; the table is the same, the statement text may differ.

## Commands

```sh
node producers/descriptors/src/main.ts scan [delta.ndjson]    # read the descriptors, resolve both ends through the MCP (reads only), write the delta
node producers/descriptors/src/main.ts submit [delta.ndjson]  # open, append in chunks, close, poll, print the diff
node producers/descriptors/src/main.ts run [delta.ndjson]     # scan, then submit the file it wrote
```

`scan` needs the hub: `technical/<app>` and `data_access/<app>` must exist (exit 4 otherwise; this producer never creates the data-access graph, the scanner does). On a data-access graph that is not at `data_access@1.2.0` yet, `scan` still writes the delta and says so, and `submit` refuses it with exit 4 before opening a submission.

| Variable | Default | Meaning |
|---|---|---|
| `CODEBASE` | `/codebase` | repository root; paths are relative to it, as in the technical graph |
| `DESCRIPTOR_DIR` | `JSON` | directory of the descriptors inside `CODEBASE` (every `*.json` file, not recursive) |
| `APP`, `REPO` | `pilot`, `APP` | scope anchors; graph `data_access/<APP>` |
| `TECHNICAL_GRAPH`, `DATA_ACCESS_GRAPH` | `technical/<APP>`, `data_access/<APP>` | where the ends are resolved, where the delta goes |
| `WORKDIR`, `DELTA_FILE` | OS temp dir, `WORKDIR/descriptors-<APP>.ndjson` | where the delta is written |
| `KANOPAI_MCP_URL`, `KANOPAI_API_KEY` | `http://localhost:3000/mcp`, none | MCP endpoint and key; `scan` only reads, so any key works for a dry run |
| `CHUNK_SIZE`, `ON_BEHALF_OF`, `WAIT_SECONDS`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS` | 5000, none, 600, 3600, 5 | as in the other producers (`WAIT_SECONDS`: how long to wait for `/health`) |

Exit codes: `0` scanned or applied, `3` pending_review, `4` a graph, the codebase or the delta file is missing (or the graph is not at 1.2.0, for `submit`), `1` anything else.

## Resolution

| End | Rule |
|---|---|
| Source | The class is `DB<objet>` (file names matched without case when no file has the exact spelling: `BANK` → `DBBank.h`, `Trail2` → `DBTRAIL2.h`). In each directory that holds `DB<objet>.h` or `DB<objet>.cpp` (one copy of the class): the method nodes `DB<objet>::<nom>` when the class defines the operation (an override such as `GetSequence`); else the class node, when CodeGraph made one; else the file node of `DB<objet>.h`. CodeGraph 1.6.2 makes no class node for `class _CATEXPORT DB<objet> : public PlDBClass<...>` (the export macro), which is why the header file is the usual source. No copy at all: the source is the descriptor node and the link is a gap of reason `missing_source`. |
| Target | The function nodes named `pcFonction` in `.pc` files (Pro*C bridge); when several `.pc` files define it, those in the directory of the source's class. No function: an `unresolved_object` node `unresolved:<pcFonction>` (`expected_kind: unknown`, `technical_kind: function`), and the link is a gap of reason `unresolved_target`. |

Reads: the function and file nodes of the technical graph once each (`find_elements` by type, 200 per page), then for each class copy its methods and class by natural key prefix (index-backed). The pilot dry run of 2026-10-15 made 1,108 MCP calls in 7 s.

Irregular values met in the 360 files: `SequenceBatch.json` names its object in `nom` (no `objet`), `RetRightMulti.json` has no `fonctions` (a view), `LedgerLine.json` writes `"PCLEDGInitArray, PCLEDGInitStruct"` (two bindings) and `"No PC function"` (counted, not bound). Several operations share one function (`InitRec` and `ArrayToStruct` → `PC<T>InitStruct`): each operation keeps its own link, keyed `descriptor_binding:<nom>(<source>-><target>)`.

## The delta

| Item | Type | Evidence |
|---|---|---|
| one node per descriptor with at least one bound operation, key `file:JSON/<Objet>.json` | `descriptor` (`objet`, `table`, `si`, `bindings`, `operations`, `content_hash`) | shared `descriptors` (tool) |
| one link per operation, source and target | `descriptor_binding` (`nom`, `pc_fonction`, `objet`, `descriptor`, `params`, `sortie`) | shared `descriptors` (tool) |
| one link per descriptor and technical source node | `descriptor_declares` (`operations`) | shared `descriptors` (tool) |
| one node per Pro*C name that matches no function | `unresolved_object` (gap) | shared `descriptors` (tool) |
| `remove` of what an earlier run of this producer wrote and this one does not (read from the graph when it is at 1.2.0) | | |

The header has no `replace_scope` and no `perimeter`: it is a pure delta, so it never retires the data-access scanner's links and keeps the graph's declared perimeter. The other way round does not hold: the scanner's replace retires every element it does not re-state, these included. **Run this producer again after every run of `producers/data-access`.** The attribute is `pc_fonction`, not `pcFonction`: attribute names are snake case in the grammar (`docs/DESIGN.md` 3.1).

## Tests

`pnpm test:unit` runs the reader on two synthetic descriptors in the shape of the pilot's (`test/fixtures/JSON/Allowance.json`, `SequenceBatch.json`) and on the irregular values above, the whole scan against an in-memory technical graph (method source, header source, same-directory target among two copies, unresolved target, missing source, removal of an earlier run), checks the delta with the kernel's own validation and endpoint rules against `catalog/data_access/1.2.0.yaml`, and drives the CLI against a fake MCP server with paged `find_elements` (exit codes, a graph not yet at 1.2.0).
