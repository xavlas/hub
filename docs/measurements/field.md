# Field foundations: measured on a real hub (2026-10-19)

The checks `docs/MVP-STATUS.md` section 12 asks for, run by the orchestrator on the **field zip rebuilt from
`feat/field-foundations` at 90873c2** (`kanopai-v0.10-48-g90873c2-darwin-arm64.zip`, 313.5 MB, built offline from the
download cache in 19 s), unzipped in a scratch folder and started on ports 3001/7688/7475 with fresh generated keys.
The toy application is `fixtures/toy-webapp` (neutral vocabulary). The pilot hub was not touched.

## 1. The zip

| Check | Result |
|---|---|
| `kanopai start` (first run) | Neo4j in 5.1 s, server in 7.0 s, `/app` and `/mcp` up; `config/kanopai.env` written with `KANOPAI_LANGUAGE=fr` |
| `kanopai app add toyapp` | the two anchors applied (steward, approved by steward-2) |
| `kanopai producer web-ui` and `transaction-engine` | present in the launcher's producer list and runnable (see 3) |
| RSS after the five producers | 955 MB for the two processes (Neo4j JVM and the server) |
| `data/` after the five graphs | 12 MB |

## 2. The proposal path

Run on the pilot hub (the catalog of the working tree is mounted into the server): the operator sent the five drafts
to `propose` in the order of `docs/proposals/README.md` (web_ui, transaction_engine, process 1.1.0, data_access 1.3.0,
initiative), the steward recorded the instruction (`new_graph_type` or `enrichment_of_existing`) and approved each
with its commitment, in 4 s for the five. Draft issues: none for web_ui, transaction_engine and data_access 1.3.0;
process 1.1.0 and initiative reported `unknown ontology "web_ui"` and `"transaction_engine"` because the running server
predated them (expected, as for workshop and view on 2026-10-16). The `proposal:` lines were added to the five catalog
files and the server restarted: `/health` lists `data_access@1.3.0`, `initiative@1.0.0`, `process@1.1.0`,
`transaction_engine@1.0.0` and `web_ui@1.0.0`; the keys are in `docs/proposals/README.md`.

## 3. The producers on the toy against a real hub

| Step | Command | Time | Result |
|---|---|---|---|
| CodeGraph | `kanopai index fixtures/toy-webapp`, `kanopai submit` | 5 s + 5 s | 34 files, 304 nodes, 421 edges, 254 unresolved references in the index; `technical/toyapp` v1: 426 nodes, 670 links; `KANOPAI_SOURCE_ROOT` set to the copy |
| DDL | `kanopai producer database run` (`SCHEMA_DIR=db SCHEMA_OWNER=TOYAPP APP=toyapp`) | 6 s | `database/toyapp` v1: 3 tables, 12 columns, 1 sequence, 1 procedure, 1 package and body; 68 items, 0 errors |
| web-ui | `kanopai producer web-ui run` (`APP=toyapp`) | 5 s | `web_ui/toyapp` v1: 19 templates (13 JSP, 3 FreeMarker, 3 Velocity; the 2 Vue components held by the technical graph), 16 entry points (3 servlets, 9 dispatches, 4 Spring routes), 7 unresolved references; 100 links; requests 27 resolved (2 by a guess), 5 gaps, 2 ignored (84 %); code calls 18 resolved, 1 gap, 3 to the Java platform (95 %); `code_implements` 16, all resolved against the real `technical/toyapp`; 142 items, 0 errors |
| transaction-engine | `kanopai producer transaction-engine run` (`APP=toyapp`) | 6 s | `transaction_engine/toyapp` v1: 3 transactions, 6 steps, 4 checks, 5 actions, 2 unresolved references; 46 links, `code_implements` 18; 4 gaps (`unresolved_target`); 66 items, 0 errors |
| data-access, Java profile | `kanopai producer data-access run` (`PROFILE=java APP=toyapp`) | 5 s | `data_access/toyapp` v1 (ontology 1.3.0): 2 descriptors (the `.hbm.xml`), 2 unresolved objects, `row_mapping` 12 (10 asserted, 1 gap, 1 hypothesis), `embedded_sql` 11 (10 asserted, 1 gap), `descriptor_declares` 2; 29 items, 0 errors |
| process (for the coverage view) | `kanopai producer process submit` of the toy settlement of `producers/process/test/sample.ts` | 3 s | `process/toyapp` v1 |

Every submission applied at once (no review): the deterministic producers deposit `tool` evidence and gaps, nothing
that breaks elsewhere. The Java keys CodeGraph 1.6.2 really produces (`com.toyapp.dao::OrderDao::findOpen`,
`com.toyapp.model::Order::amount`) resolved: the unit tests' in-memory technical graph matched the real one for every
`code_implements` and `row_mapping` link of the toy.

The queue of `application:toyapp` after the five graphs: 56 decisions (8 questions to ask, 4 materials to provide,
44 agent works; 10 business, 47 technical).

## 4. The views

Every one of the five new views passed the plan check of `run_view` (no refusal) and ran:

| View | Parameters | Rows | Time |
|---|---|---|---|
| `view:datum_whereabouts` | `application:toyapp`, `datum = ORDERS` | 3 (the procedure `PKG_ORDER.RECALC` at hypothesis, the DAO method by `embedded_sql`, the mapped class by `row_mapping`) | 58 ms |
| `view:datum_whereabouts` | same, `datum = ORDERS.AMOUNT` | 3 (procedure, DAO method, the mapped field) | 4 ms |
| `view:datum_whereabouts` | `datum = ORDER_AUDIT` (a table the DDL lacks) | 0: the name lives in the data_access graph as an `unresolved_object`, not in the database graph; `view:tables_without_ddl` is the view for it | 99 ms |
| `view:perimeter_resources` | `application:toyapp`, three path prefixes | 38 | 44 ms |
| `view:process_target_coverage` | `process/toyapp`, `toy-settlement` | 10 (every flow node `new`: the toy process has no `derives_from`) | 59 ms |
| `view:initiative_impacts` | `initiative/toyapp` (no such graph yet) | 0 | 60 ms |
| `view:initiative_impact_perimeter` | `initiative/toyapp`, `impact:x` | 0 | 56 ms |

## 5. A brief assessed end to end

Not done today: it needs a brief (a document) and an agent run with `skills/kanopai-brief-assessment`; it is the
first step of the field test itself (`docs/MVP-STATUS.md` 12).

## Commands

```
node scripts/package/main.ts --platform darwin-arm64 --out dist --offline
unzip -q dist/kanopai-<version>-darwin-arm64.zip -d <scratch>/zip-v011
cd <scratch>/zip-v011/kanopai-<version>-darwin-arm64
./kanopai.sh start --port 3001 --bolt-port 7688 --http-port 7475
./kanopai.sh app add toyapp
./kanopai.sh index <repo>/fixtures/toy-webapp && ./kanopai.sh submit
CODEBASE=<repo>/fixtures/toy-webapp SCHEMA_DIR=db SCHEMA_OWNER=TOYAPP APP=toyapp ./kanopai.sh producer database run
CODEBASE=<repo>/fixtures/toy-webapp APP=toyapp ./kanopai.sh producer web-ui run
CODEBASE=<repo>/fixtures/toy-webapp APP=toyapp ./kanopai.sh producer transaction-engine run
CODEBASE=<repo>/fixtures/toy-webapp APP=toyapp PROFILE=java ./kanopai.sh producer data-access run
# run_view through the MCP with the reader key: {"view": "view:datum_whereabouts", "parameters": {"application": "application:toyapp", "datum": "ORDERS"}}
./kanopai.sh stop
```
