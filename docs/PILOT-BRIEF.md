# Pilot: database schema and functional specifications of pilot

This brief drives the first pilot after the MVP build. Read `VISION.md` first (the contract), then `docs/MVP-BRIEF.md` (build decisions and rules), `docs/DESIGN.md` for the sections you need, `docs/MVP-STATUS.md` (what exists and what is missing), and this file. When files disagree, the most recent wins: this brief, then MVP-STATUS, then DESIGN, then MVP-BRIEF. Report disagreements in your decisions.

Everything is in English except the two documents addressed to the product owner (`docs/DECISIONS.md`, `docs/PILOT-REPORT.md`), which are French.

## 1. Goal

Prove, on the real pilot codebase (the pilot application, a C++/Oracle back-office system of a financial institution), the part of the vision the MVP has not exercised yet:

1. **The proposal path** (VISION 7.3, DESIGN 5.11): two new ontologies enter the catalog through `propose`, `record_proposal_instruction` and `decide_proposal` with a production commitment, then a YAML file. This has never run end to end.
2. **A second kind of producer**: a deterministic DDL reader for the Oracle schema of pilot (`database` ontology), which CodeGraph does not cover.
3. **Real cross-graph links**: code that reads and writes tables (`technical` → `database`), with `code` evidence that resolves to technical nodes, hence `asserted`.
4. **The functional graph** (VISION 2.4, the third ontology): two real SPEC documents (spécifications fonctionnelles détaillées) read by an agent and poured into a `functional` graph with `document` evidence, hence `hypothesis`, linked to executables of the technical graph and to columns of the database graph.
5. **Elevation**: a skill that looks for the cited columns in the code reachable from the cited executables and deposits `code` evidence; links that hold rise to `asserted`, the others stay hypotheses to confirm in a workshop. This is the core claim of VISION 6.3 on a real case.
6. **The exit criteria of VISION 12** (E1 a review held by a responsible, E2 a mission run locally then submitted, E3 a re-index that loses nothing costly), measured with these real cross-graph links.

## 2. Decisions already taken

| Topic | Decision |
|---|---|
| Database scope | `codebasetest/Bases/Dev` only: Tables, Index, Procedures, Packages, Triggers, Types, Vue_materialisee, Sequences, Synonymes, Scheduler, plus `Scripts/` (752 mixed DDL/DML files) indexed as file nodes with the objects they create or alter. `Bases/Custom` (client variants) is out of scope; design the ontology so that a variant can later be a separate graph scoped on a client anchor. |
| SQL reading | A **tolerant DDL parser written in TypeScript** in `producers/database/`, for the pilot subset: `CREATE TABLE` with columns, types, nullability, defaults, constraints (primary, unique, foreign keys, checks); `COMMENT ON TABLE/COLUMN`; `CREATE [OR REPLACE] VIEW`, `MATERIALIZED VIEW`, `SEQUENCE`, `INDEX` (columns, uniqueness), `SYNONYM`, `TYPE`, `TRIGGER` (table, timing, events), `PROCEDURE`, `FUNCTION`, `PACKAGE` and `PACKAGE BODY` (declared procedures and functions). What it does not understand becomes a `gap` (`parse_failure`) on the file node; it never invents. References between objects found by name inside PL/SQL bodies (a trigger or package that names a table or another package) are links with `inference` evidence; DDL structure (table contains column, index on table, trigger on table, foreign key) is `tool` evidence. |
| Proposal path | Both ontologies go through the MCP: `propose` with the justification, the draft, the relation classes, the anchors and the interfaces; `record_proposal_instruction` with a real verdict on "is this an enrichment of an existing ontology?"; `decide_proposal` by the steward with a `commitment`; then the YAML file in `catalog/<name>/1.0.0.yaml` with `proposal:` naming the proposal key, server restart, and the `ontology_release` node with `released_from` visible in the governance graph. Every defect of this path is a finding of the pilot. |
| Where cross-graph links live | VISION 4.3: in the graph of the producer that found them. The DDL producer replaces its graph (`replace_scope`), so links found by the code scanner must **not** live in the DDL producer's graph, or they would be retired at the next DDL replace. The ontology designer decides the shape (for example a `data_access` ontology whose links go from `technical` nodes to `database` nodes, or link types of `database` with `any-graph` sources in a separate graph) and records the decision. |
| Functional producer | An **agent run**, not a parser. The agent reads the two SPEC texts, writes a delta file (NDJSON of `DeltaItem`s) and submits it through the MCP with a small generic CLI shipped in `producers/functional/` (open, append, close, poll, print the diff). The delta file is kept so the run can be replayed and reviewed. Every element cites `document` evidence with the SPEC path and section as target `{uri, section}`. References to executables, screens, tables and columns are resolved **mechanically** with `search_existing` and `find_elements` before any link is written (VISION 4.2 "search before create"); a reference that resolves to nothing becomes a declared `gap` (`unresolved_target`) with the name kept, never an invented node. |
| Confidentiality | The SPEC documents are client material. **Never commit their text, their Markdown conversion or the delta files that contain it.** Keep them in the scratchpad or in a git-ignored directory (`producers/functional/runs/` is git-ignored). Evidence targets may cite the document path and section. The hub database is local to this machine. |
| Branch | `feat/pilot-run`, branched from `feat/mvp-kernel`. Same commit rules as the MVP brief. Never commit `codebasetest/`. |
| Models and containers | Only one agent at a time starts or stops the compose stack; module-development agents do not touch it. The podman machine has 3.7 GB: never run a CodeGraph index next to a Neo4j apply. |

## 3. Facts measured on this machine

### 3.1 The stack

- `REUSE_INDEX=1 podman-compose -f compose/podman-compose.yml up -d` starts Neo4j, the server and the producer on the kept volumes without re-indexing (about 2 minutes until the producer exits 0). `podman-compose -f compose/podman-compose.yml down` stops it and keeps the volumes. The current hub holds `technical/pilot` at graph version 7, `anchors` with `application:pilot` and `repository:pilot`, and `governance` with the three `ontology_release` nodes.
- MCP at `http://localhost:3000/mcp`, health at `/health`. Dev principals and their key environment variables are in `compose/config/principals.yaml` and `compose/.env.example`; the README section "Connect an agent" shows a working `curl`. A steward principal exists for catalog decisions. New producers need their own principal with write rights on their graph and anchors: add them to `compose/config/principals.yaml` following the existing pattern (dev defaults, documented as dev-only).
- The catalog is loaded at startup: after writing a YAML file, restart the server container (`podman-compose ... up -d --no-deps kanopai-server` or `restart`) and check `GET /health` lists the new ontology, then query the governance graph for the `ontology_release` node.
- Read layer: Neo4j Browser at `http://localhost:7474`, user `kanopai_reader`, dev password in `.env.example`.
- `describe_contract`, `get_catalog` and `get_ontology` return everything an agent needs to write a delta. The ontology grammar is DESIGN.md section 3 and the three files in `catalog/`.

### 3.2 The database scripts

- Oracle, DDL written for "ORACLE Version 7.x" in 1998, maintained since. Files are **ISO-8859-1** (Latin-1), not UTF-8. Statements end with `;` or a line holding `/`. Comments `-- ...`.
- `Bases/Dev/Tables/`: 493 `.tab` files (one table each, `create table X ( ... constraint PK_X primary key (...) )` followed by `COMMENT ON COLUMN X.COL IS '...'` lines), 9 `.sql`, a `.bak` and a `.txt`. Column types: `VARCHAR2(n)`, `NUMBER(p[,s])`, `DATE`, `CHAR`, `CLOB`, etc. Table names are mostly four uppercase letters (`AGNT`, `CNTRY`, `BRANCH`, `PAYT`, `ACCT`), columns `<TABLE>_<WORD>_<WORD>` or foreign ids like `ISSU_ID`.
- `Index/` 350 files, `Procedures/` 168, `Packages/` 48 (specs and bodies with `CREATE OR REPLACE PACKAGE [BODY] Name IS ... END;`, `%TYPE` column references like `ACCT.ACCT_ID%TYPE`), `Triggers/` 135 (`*.trg`), `Types/` 21, `Vue_materialisee/` 7, `Sequences/` 74, `Synonymes/` 2, `Scheduler/` 3, `Scripts/` 752 (data fixes, migrations, mixed statements, e.g. `RepriseDonneesSPEC231.sql`).
- Counts of `CREATE OR REPLACE` found by grep over the whole codebase: function 64, package 32, procedure 66, trigger 82, type 36, view 82.

### 3.3 How the code reaches the database

- Executables are in `Executables_server/<NAME>/` (for example `Executables_server/XPILCA05/Xpilca05/`) and `Executables_client/`. They link the libraries in `Libraries/Lib*Dll/`.
- Embedded SQL is in the libraries: 119 files contain `EXEC SQL` (Pro*C `.pc` files: LibCatDll 73, LibTaxDll 44, LibSoDll 33, LibAcctDll 24, ...). CodeGraph indexed `.pc` files as C/C++ where it could; check what the technical graph holds for them (`find_elements` on type `file` with `label_contains: ".pc"`).
- `Tab/Tab/CONST_*.h` headers declare constants naming views and columns (for example `CONST_vpayt2vale.h` names `CNTRY_FLAG_SEPA`); 49 files use OCCI. `FROM <TABLE>` strings in `.cpp` and `.pc` files name tables directly (`FROM SALE` 40 occurrences, `FROM ACCF` 33, ...).
- The Java server `PlServerWS/src/main/java/com/pilot/donnees/entity/*.java` has one JPA entity per table (for example `Cntry.java` names `CNTRY_FLAG_SEPA`).
- Therefore the path from a requirement to a column is: requirement → executable (`Xpilca05`) → library methods it calls (`depends_on` in the technical graph) → Pro*C statements naming the table and column. The elevation skill must follow that path through the technical graph, not grep the whole repository, and cite the technical node it found as `code` evidence.

### 3.4 The two SPEC documents

- `SPEC600 - Paiements via Target2 - Virements RTG - V1.0.docx` (639 KB, 1,100 words): one evolution of the payment generation treatment `XPilca05.exe`. Six requirements `S_PIL_PIL05_600_010` to `_060`, each citing columns `BRANCH.BRANCH_AMT_LIMIT_RTG`, `BRANCH.BRANCH_FLAG_TRGT2`, `CNTRY.CNTRY_FLAG_SEPA`, `PAYT.CNTRY_ID`, `PAYT.PAYT_AMT`, three business rules with a cost in jh, a cost table.
- `SPEC564B - Refonte de la saisie des ordres - V1.1.docx` (5.6 MB, 81,000 words): a large evolution across modules Référentiel, Administration, Stock-option, Ordre de bourse, Attribution: dozens of screens ("Ecran détail « Actionnaire »"), treatments (`XAdm06.exe`, `XSto02.exe`, `XSto11.exe`, `XAwd04.exe`, `XSord01.exe`, new `XAdm67.exe`, `XAdm68.exe`, `XAdm69.exe` with their `.sh`), webservices with call and return message formats, business rules, requirement tables with ids, and many table and column references (`BMVT`, `TRCH_ID`, `SECU_ID`, `SHLD_ID`, `OPLN`, `LEV`, `SORD`, `RATE_FORCED`, ...).
- Text conversions (headings, paragraphs, tables as pipe rows) are in the scratchpad: `<scratchpad>/spec/SPEC600.md` and `<scratchpad>/spec/SPEC564B.md`, made by `<scratchpad>/spec/docx2md.py` (stdlib only; `pandoc` is not installed). The orchestrator gives the scratchpad path in the task.
- SPEC structure to rely on: `# OBJECTIF ET PERIMETRE`, `# IMPACTS SUR LE SYSTEME` with `## Impacts sur les écrans`, `## Impacts sur les règles métiers`, `## Impacts traitement serveur`, `## Impacts sur les Webservices`, each `###`/`####` naming a screen, treatment or webservice and its cost; requirement tables `| ID | Description courte | Description | Source ID | Version |`; `# CHIFFRAGE`.

## 4. What "done" means for the pilot

1. `catalog/database/1.0.0.yaml` and `catalog/functional/1.0.0.yaml` (and any third ontology the designer adds for data access) exist, each with a `proposal:` key, and the governance graph holds their proposals, instructions, decisions with commitments and `ontology_release` nodes linked by `released_from`.
2. `producers/database/` reads `Bases/Dev` and submits `database/pilot`: counts of tables, columns, views, triggers, packages, procedures, functions, sequences, indexes, gaps by reason; unit tests on real files; `pnpm lint` and `pnpm test` green.
3. Cross-graph links from technical nodes to database tables and columns exist, with `code` evidence that resolved (level `asserted`), and `traverse` from an executable reaches tables.
4. `functional/pilot` (or the graph name the ontology defines) holds the two SPECs: documents, requirements with their ids, business rules, screens, treatments, webservices, with `concerns` / `implements` links to technical and database nodes, all at `hypothesis` on `document` evidence, and declared gaps for what did not resolve.
5. The elevation run deposited `code` evidence on the functional links it could verify; the measurement says how many rose to `asserted`, how many stayed `hypothesis`, how many are `gap`, and gives examples of each, including at least one case where the SPEC cites a column the code does not use (a contradiction or a gap, never silently accepted).
6. The exit criteria: E1, at least one submission that required review (breaks elsewhere, contrary evidence, or unknown anchors) was reviewed through `review_submission` with the `diff_hash`, by a principal of kind person acting as owner, and the pilot report says what the reviewer saw; E2, at least one graph was produced on a separate local instance (second compose project or a second server pointed at a second Neo4j) and imported into the hub with `kanopai export` / `kanopai import`; E3, a CodeGraph re-index of a **different revision** of pilot (the older checkout at `~/workspace/git/pilot`, indexed with CodeGraph 1.6.2 in the producer container by mounting that path as `CODEBASE`) was submitted, and the diff's `link_states_elsewhere` counted the functional and data-access links as `intact`, `derived` or `orphaned`, with the numbers in the report.
7. `docs/measurements/pilot-database.md`, `docs/measurements/pilot-functional.md` (English, numbers) and `docs/PILOT-REPORT.md` (French, for the product owner: what was tried, what worked, what did not, the E1 to E3 status, the defects found in the MVP, the decisions that need attention, and what to do next). `docs/DECISIONS.md` gets a new section for the pilot's decisions.

## 5. How every agent reports

As in the MVP brief, section 5: a `decisions` list with `title`, `decision`, `rationale`, `alternatives`, `attention`. Add a `defects` list for every defect of the MVP you hit (what, where, how you worked around it, whether you fixed it), because finding them is half the point of this pilot.
