# OFBiz demonstrator (demo only)

Apache OFBiz is the sizeable monolith of the EIL demonstrator (`docs/OFBIZ-DEMO-BRIEF.md`). Its readers live here, as
workspace packages that reuse the producers' libraries and write the same ontologies. **Nothing under `demo/` ships in
the field zip**: the zip packages `app/producers/<dir>` from an explicit list (`PRODUCER_DIRS` of
`scripts/package/layout.ts`), `checkLayout` refuses any `demo/` path, and `scripts/package/test/demo-not-packaged.test.ts`
proves it. The readers run from the repository with Node, against a hub that is the unzipped darwin zip.

| Package | Reads | Writes |
|---|---|---|
| `entity-model` | `entitydef/*.xml` of every component | `database/ofbiz` (`database@1.1.0`) |
| `groovy` | every `.groovy` file of the components (not `src/test`) | file, class, method and function nodes added to `technical/ofbiz` (`technical@1.0.0`, a pure delta) |
| `screens` | `controller.xml`, widget XML, FreeMarker, per component | `web_ui/ofbiz-<component>` (`web_ui@1.2.0`) |
| `services` | `servicedef/*.xml` and `secas.xml`, per component | `transaction_engine/ofbiz-<component>` |
| `data-access` | Java, Groovy, widget actions, service auto-attributes | `data_access/ofbiz` |
| `load` | (this package) the anchors, `mcp.ts`, `load.sh` | `docs/measurements/ofbiz.md` |

## Run

Prerequisites: the darwin zip unzipped in a demo folder and started (`./kanopai.sh start`, Neo4j at 2 GB in
`config/kanopai.env`), `pnpm install` done in the repository, and `codebases/ofbiz` (git-ignored) holding the clone of
`apache/ofbiz-framework` (branch `release24.09`).

```sh
demo/ofbiz/load/load.sh <hub dir> <repo dir>
```

The script stops at the first failure and prints the log path (logs in `<hub dir>/demo-logs/`). In order:

1. `kanopai app add ofbiz`: `application:ofbiz` and `repository:ofbiz` (steward, approved by steward-2).
2. `demo/ofbiz/load/anchors.ndjson`: the ten component applications `application:ofbiz-order`, `-accounting`, `-party`,
   `-product`, `-manufacturing`, `-humanres`, `-marketing`, `-workeffort`, `-content`, `-framework`, each with
   `application_has_repository` to `repository:ofbiz`, and ten `application_contains` links from the platform
   `application:ofbiz` to them (`anchors@1.1.0`: the anchors graph must be created in 1.1.0, which `kanopai app add`
   does on a fresh hub; a graph already written in 1.0.0 cannot take the link); submitted by the steward, approved by
   steward-2.
3. `kanopai index codebases/ofbiz` then `SUBMIT_EXCLUDE_DIRS=src/test kanopai submit`: `technical/ofbiz`.
   Then `groovy`, under the CodeGraph principal: CodeGraph reads no Groovy, so the Groovy files, classes and defs are added to
   `technical/ofbiz` as a pure delta (a re-submit of the index retires them until the next run, see `groovy/README.md`).
4. `entity-model` and `data-access`, once, on the platform `application:ofbiz`.
5. `screens` and `services`, for each of the ten components, **the framework first** (`COMPONENT` is `applications/<name>`, or
   `framework`): a decorator or a template that a component takes from another component is linked to the `web_ui` graph of
   the application that reads it (`web_ui/ofbiz-framework` for `common`), after the run has asked the hub (`list_graphs`
   once, `get_element` once per node) that the graph and the node exist; if they do not, the link is a gap
   `unresolved_target` that names the graph, and the run does not fail.

Each step is timed; times, items and gaps (grepped from the logs: "N items"/"N nodes", "N gaps") go into
`docs/measurements/ofbiz.md`, `n/a` when a log has no such figure.

Variables passed to a reader: `CODEBASE`, `APP`, `REPO` (`ofbiz`), `TECHNICAL_GRAPH` (`technical/ofbiz`),
`DATABASE_GRAPH` (`database/ofbiz`), `COMPONENT`, `KANOPAI_MCP_URL`, `KANOPAI_API_KEY` (the key of the matching
principal, read from `config/kanopai.env`: `ddl`, `scan`, `web-ui`, `transaction-engine`, and `codegraph` for the Groovy
reader), `ON_BEHALF_OF=operator`,
`WORKDIR`. If a reader names one of them otherwise, the orchestrator adjusts `reader()` in `load.sh` after the merge.

## The MCP helper

```sh
node demo/ofbiz/load/mcp.ts <hub dir> <principal> <tool> '<json>'    # prints structuredContent as JSON
node demo/ofbiz/load/mcp.ts <hub dir> <principal> submit <file>      # open, append from seq 0, close, poll
node demo/ofbiz/load/mcp.ts <hub dir> <principal> approve <id>       # review_submission with the diff_hash
```

The key is read from `<hub dir>/config/kanopai.env` (the variable named by `api_key_env` in `config/principals.yaml`)
and is never printed. `submit` exits 0 when applied, 3 when waiting for review; `approve` is run as `steward-2`.

## What is not shipped

The readers, the anchors file, `load.sh`, `mcp.ts`, the measurements and everything under `demo/`. The field producers
are unchanged. No OFBiz code enters the repository: `codebases/` is git-ignored.
