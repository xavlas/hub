# Pilot: the pilot Oracle schema read by producers/database

Measurements of the DDL producer (`producers/database`, `kanopai-database`) on the pilot test codebase. Later sections (submission, cross-graph links) are added by the stages that run them. Sections 1 to 4 describe the first runs; section 5 gives the counts of the graphs after the fixes of the part 1 review (database/pilot version 3, data_access/pilot version 3), which supersede them where they differ.

## 1. Dry run over `codebasetest/Bases/Dev` (2026-10-14)

Command, on the host (macOS, Apple Silicon, Node 24.18.0), no server involved:

```sh
CODEBASE=$PWD/codebasetest SCHEMA_DIR=Bases/Dev WORKDIR=<scratch> node producers/database/src/main.ts parse <scratch>/delta-pilot.ndjson
```

The same run is the unit test `producers/database/test/bases-dev.test.ts` (it runs only where `codebasetest/` is present), which also checks every item with the kernel's own validation (M2 `validateItem` and `checkEndpoint`) against `catalog/database/1.0.0.yaml`: **0 errors, 0 warnings, no duplicate key, every link endpoint is a node of the delta**.

### Input

| What | Count |
|---|---|
| Files under `Bases/Dev` | 2,064 |
| Read as SQL*Plus scripts (`.sql`, `.tab`, `.trg`, ...) | 2,047 (1,108 strict UTF-8, ASCII included; 939 ISO-8859-1) |
| Not SQL (`.sh`, `.txt`, `.TXT`, `.bak`, lists without extension): `unsupported_format` | 17 |
| Statements | 263,895 (of which about 225,000 `INSERT` of data scripts) |
| Statements not understood (`parse_failure` on their file) | 65, in 40 files (0.025 %) |
| Statements outside the subset, recognized and counted (`COMMIT`, `ALTER SESSION`, `GRANT` of system privileges, ...) | 649 |
| SQL*Plus commands (`PROMPT`, `START`, `@`, `SET`, `EXECUTE`, ...) | 7,203 |

### Time and memory

| Measure | Value |
|---|---|
| Wall time of `parse` (read, resolve, write the NDJSON) | 2.3 s (reading 1.6 s, resolution 0.3 s, writing 0.3 s) |
| Peak RSS | 420 MB with the default heap; the run completes with `--max-old-space-size=48` (RSS 320 MB, mostly runtime and SQLite page cache): files are read one at a time and the facts go to a scratch SQLite file |
| Delta file | 96,904 items, 29 MB of NDJSON |

### Output: the `database/pilot` delta

Nodes: **15,710**.

| Node type | Count | Of which gaps |
|---|---|---|
| `schema` | 2 (`PILDBA`, `PUBLIC`) | 0 |
| `sql_file` | 2,143 (2,064 read, 79 started by a script but absent) | 40 `parse_failure`, 17 `unsupported_format`, 79 `missing_source` |
| `table` | 548 | 61 `missing_source` (named by an index, an `ALTER TABLE`, a trigger or a comment, created in no file) |
| `column` | 10,260 | 1,000 `missing_source` (named by a comment, an index, a `%TYPE`, an `INSERT` list, an `UPDATE` list or `TABLE.COLUMN` in code, defined nowhere) |
| `view` | 129 | 0 (14 with an incomplete column list, `columns_complete: false`) |
| `materialized_view` | 6 | 0 |
| `index` | 677 | 0 |
| `sequence` | 77 | 0 |
| `synonym` | 685 (public synonyms of `PUBLIC`) | 0 |
| `object_type` | 58 | 0 |
| `trigger` | 131 | 0 |
| `package` / `package_body` | 44 / 44 | 0 (every body followed to its `END`) |
| `procedure` | 331 (102 standalone, 213 public members, 16 private) | 0 |
| `function` | 411 (114 standalone, 264 public members, 33 private) | 0 |
| `scheduler_job` | 4 | 0 |
| `undefined_object` | 160 | 101 `unresolved_target`, 59 `external_dependency` (`DBMS_*`, `UTL_*`, `DBA_*`, `V$*`, other owners) |

Every public package member was matched with its body (`defined_in_body: true` for all 477).

Links: **81,194**.

| Link type | Count | Of which gaps (target is a gap) | Evidence |
|---|---|---|---|
| `contains` | 13,405 | — | tool |
| `defines` | 12,344 | — | tool |
| `references` | 30,645 | 2,413 `missing_source`, 342 `external_dependency`, 77 `unresolved_target` | inference |
| `touches` | 15,804 (1,843,130 occurrences) | 594 `missing_source`, 13 `unresolved_target`, 2 `external_dependency` | tool |
| `includes` | 2,693 (32 resolved by the unique file name of a `$PILOT_SCRIPT` path) | 100 `missing_source`, 62 `parse_failure` | tool |
| `derived_column` | 2,190 | 251 `missing_source`, 1 `unresolved_target` | inference |
| `indexes_column` | 1,506 | 197 `missing_source` | tool |
| `column_references` | 1,070 (20 declared foreign keys, 1,050 by the naming convention) | 0 | tool / inference |
| `synonym_for` | 685 | 24 `missing_source`, 27 `unresolved_target` | tool |
| `indexes` | 677 | 64 `missing_source` | tool |
| `trigger_on` | 131 | 3 `missing_source` | tool |
| `implements_package` | 44 | 0 | tool |

Gaps by reason over all items: `missing_source` 4,786, `unresolved_target` 219, `external_dependency` 403, `parse_failure` 102, `unsupported_format` 17. Evidence citations: 63,019 `ddl` (tool, level `asserted`), 33,885 `names` (inference, level `hypothesis`).

`references` by usage: select 19,264, insert 8,162, other 1,435, update 1,324, call 1,016, type_ref 824, delete 626, nextval 156, rowtype_ref 24, merge 21. Sources: procedures 13,954, script files 6,289, triggers 3,709, views 3,438, functions 3,080. Targets: columns 25,291, tables 3,893, undefined objects 419, functions 406, procedures 269, sequences 156, views 103, object types 91.

`touches` by operation: comment 10,796, insert 1,225, alter 1,042, update 867, grant 753, delete 571, create 548 (a second `CREATE` of an object defined in another file), drop 284, rename 48, truncate 13, merge 10.

Names found in code: 122,531 occurrences resolved to an object of the schema, 4,482 to undefined objects, 57,235 not schema names (local variables, built-in functions, record fields), which are not links.

### Completeness expected at instruction

Computed on the delta with the constraints of `catalog/database/1.0.0.yaml` (the server's instruction evaluates the same on the projected graph): `objects_have_a_definition` 1,061 violations (the 1,000 `missing_source` columns and 61 `missing_source` tables, by design), `files_have_an_encoding` 96 (the 17 files not read and the 79 started files that do not exist), every other constraint 0 (`columns_are_contained`, `objects_are_contained`, `indexes_index_a_relation`, `triggers_fire_on_something`, `bodies_implement_a_package`, `structure_resolved_or_gap`, `references_resolved_or_gap`).

### What the pilot's SPECs cite

| Column cited by SPEC600 | In the delta |
|---|---|
| `BRANCH.BRANCH_AMOUNT_LIMIT_URG`, `BRANCH.BRANCH_FLAG_TRGT2` | defined by `Tables/branch.tab` (`create_table`); `BRANCH_FLAG_TRGT2` is read by trigger `AUDT2_MOD_BRANCH` |
| `CNTRY.CNTRY_FLAG_SEPA` | defined by `ALTER TABLE ADD` in `Scripts/UpdateVersion/V15_1_init.sql` (not by `Tables/cntry.tab`, which only comments it); read by trigger `PAYT_MOD_BRANCH` |
| `PAYT.CNTRY_ID`, `PAYT.PAYT_AMT` | defined by `Tables/payt.tab`; `PAYT.CNTRY_ID` refers to `CNTRY.CNTRY_ID` by the naming convention |

### Statements not understood (65 in 40 files)

All are real defects of the client scripts, which Oracle would also refuse; the producer declares them as `parse_failure` on their file with the line and the reason, and keeps what it read before and after:

| Defect (first reason of the statement) | Statements | Files |
|---|---|---|
| `COMMENT ON COLUMN` without its table, or without `IS` | 24 | 8 |
| a column typo (`DAFAULT`, `N` for `NULL`, a qualified column name `MVPX.APF_ID_ANNU`, `INST QTY_INF_GROSS`, a missing type, `CONSTRAINTS`, a stray `NULL` item); the column is dropped when its name or type does not read as one | 13 | 13 |
| names built by a SQL*Plus substitution variable (`SACTV_&1`) or a placeholder (`<ORACLE_USER>`) | 8 | 3 |
| a constraint written after a column without a comma (`... NOT NULL constraint PK_X primary key (...)`), read as the constraint | 7 | 7 |
| text that is not SQL before a statement (`Modification : ...` without `--`, `//` notes, `###` banners); the statement after it is read | 6 | 5 |
| `TABLESPACE` on its own after the `;` of a `CREATE INDEX` | 4 | 4 |
| a stray `NOT NULL` item after a comma | 1 | 1 |
| `CREATE INDEX UNIQUE ...`, `start.snotif.sql` | 2 | 2 |

### Known limits of the reading

- Names are read, not resolved by Oracle: a local variable or record named like a table and used as `NAME.FIELD` is read as that table's column; dynamic SQL (`EXECUTE IMMEDIATE`, `DBMS_SQL.PARSE` strings) is not read at all.
- An unqualified identifier is a column reference only in a SQL statement that names exactly one relation, and only when that relation has the column.
- A call `PKG.NAME` to an overloaded member targets the first overload of that name (overloads cannot be told apart by name).
- A dropped object stays a node when a file creates it (`Types/ADDRESS_SPLIT.sql` creates and drops `DROP_ADDRESS_SPLIT`): statements are not executed in order.

## 2. Submission of `database/pilot` to the hub (2026-10-14)

The published ontology `catalog/database/1.0.0.yaml` is the proposal draft plus its `proposal:` line (`diff` of the two files shows nothing else), and the producer was written against it: the dry run above already validates against the published file. Nothing had to be reconciled, and the ontology was neither enriched nor bumped. The free-enrichment attributes the producer adds (`skipped_statements` and `sqlplus_commands` on `sql_file`, `columns_complete` on `view`) are accepted without a `possible_typo` warning.

Command, on the host against the compose stack (`REUSE_INDEX=1`, hub holding `technical/pilot` version 7):

```sh
CODEBASE=$PWD/codebasetest SCHEMA_DIR=Bases/Dev APP=pilot WORKDIR=<scratch> ON_BEHALF_OF=operator \
  node producers/database/src/main.ts parse <scratch>/delta-pilot.ndjson
CODEBASE=$PWD/codebasetest SCHEMA_DIR=Bases/Dev APP=pilot WORKDIR=<scratch> KANOPAI_API_KEY=dev-ddl-key \
  node producers/database/src/main.ts submit <scratch>/delta-pilot.ndjson
```

| Step | Value |
|---|---|
| Submission | `s-20261014T164055Z-a29610f6ee77ce0c`, principal `ddl-pilot` on behalf of `operator`, `replace_scope: "graph"` |
| Append | 96,904 items in 20 chunks of at most 5,000, 2.1 s, 0 errors, 0 warnings |
| Instruction | 2.0 s (closed 16:40:57.5, instructed 16:40:59.5) |
| Review | not required (new graph, nothing breaks elsewhere, no unknown anchor, no contradiction): auto-approved by `kanopai`. No person reviewed it, so this submission does not count for exit criterion E1 |
| Apply | 15.3 s (applied 16:41:14.8); graph `database/pilot` version 1, owner `team-pilot` (the submitter's team) |
| End to end | 23 s from `submission_open` to `applied` |

The diff: nodes created 15,710, links created 81,194, evidence created 2 (the two shared evidence nodes of the run: `ddl` and `names`), nothing updated, retired or revived; `link_states_elsewhere` examined 0 (no other graph links to `database/pilot` yet); breaks elsewhere 0. Completeness at instruction equals the dry run: `objects_have_a_definition` 1,061 and `files_have_an_encoding` 96 violations (the declared gaps), 0 for the seven other constraints.

### What the hub holds (read layer, `kanopai_reader`)

| Kind | Status `asserted` | Status `hypothesis` | Status `gap` | Total |
|---|---|---|---|---|
| Nodes | 14,353 | 0 | 1,357 | 15,710 |
| Links | 46,223 | 30,801 | 4,170 | 81,194 |
| All | 60,576 | 30,801 | 5,527 | 96,904 |

Confidence levels: every node is `asserted` (all cite the `ddl` tool evidence, gap nodes included: a declared gap keeps its level, its status says it is a gap). Links: 47,309 `asserted` (tool evidence) and 33,885 `hypothesis` (inference evidence: `references`, `derived_column` and the 1,050 naming-convention `column_references`), exactly the 63,019 / 33,885 split of the evidence citations above (the 15,710 nodes and 47,309 links cite `ddl`).

| Link type | Level | Status `asserted` / `hypothesis` | Status `gap` |
|---|---|---|---|
| `contains` | asserted | 13,405 | 0 |
| `defines` | asserted | 12,344 | 0 |
| `touches` | asserted | 15,195 | 609 |
| `includes` | asserted | 2,531 | 162 |
| `indexes_column` | asserted | 1,309 | 197 |
| `indexes` | asserted | 613 | 64 |
| `synonym_for` | asserted | 634 | 51 |
| `trigger_on` | asserted | 128 | 3 |
| `implements_package` | asserted | 44 | 0 |
| `column_references` (foreign key) | asserted | 20 | 0 |
| `column_references` (naming convention) | hypothesis | 1,050 | 0 |
| `references` | hypothesis | 27,813 | 2,832 |
| `derived_column` | hypothesis | 1,938 | 252 |

Gap nodes by type and reason: `column` `missing_source` 1,000; `table` `missing_source` 61; `sql_file` `missing_source` 79, `parse_failure` 40, `unsupported_format` 17; `undefined_object` `unresolved_target` 101, `external_dependency` 59. Gaps by reason over all elements (`Graph.counts_json`): `missing_source` 4,786, `external_dependency` 403, `unresolved_target` 219, `parse_failure` 102, `unsupported_format` 17.

### Re-submission after a fix of the name scanner (version 2)

The name scanner looked up common table expressions on the innermost statement only, so a CTE used inside a nested subquery was read as a table: 4 `undefined_object` gaps (`AVALF`, `MIN_TITU_ADDR_DATE`, `MVAL2ATTR`, `MVAL2EXER`) and 4 `references` links that did not exist. After the fix (`producers/database/src/refs.ts`, test `producers/database/test/refs.test.ts`), the same `Bases/Dev` was submitted again with `replace_scope: "graph"` (`s-20261014T165539Z-974caa468dfda0af`, 96,896 items): 15,706 nodes and 81,190 links reaffirmed, 4 nodes and 4 links retired, nothing created or updated, 2 shared evidence created (the new run), 0 errors, auto-approved, instructed in 5.6 s and applied in 0.5 s (8 s end to end). Graph version 2: 15,706 nodes, 81,190 links; status `asserted` 60,576, `hypothesis` 30,801, `gap` 5,519; gaps by reason `missing_source` 4,786, `external_dependency` 403, `unresolved_target` 211, `parse_failure` 102, `unsupported_format` 17. The section 1 counts are those of version 1 (`undefined_object` is now 156, `references` 30,641).

## 3. Code-to-database links: `data_access/pilot` (2026-10-14)

Producer `producers/data-access` (`kanopai-scan` 0.1.0), principal `scan-pilot` on behalf of `operator`, against the hub holding `technical/pilot` version 7 and `database/pilot` version 2:

```sh
CODEBASE=$PWD/codebasetest APP=pilot WORKDIR=<scratch> KANOPAI_API_KEY=dev-scan-key ON_BEHALF_OF=operator \
  node producers/data-access/src/main.ts scan <scratch>/delta-pilot.ndjson
CODEBASE=$PWD/codebasetest APP=pilot WORKDIR=<scratch> KANOPAI_API_KEY=dev-scan-key \
  node producers/data-access/src/main.ts submit <scratch>/delta-pilot.ndjson
```

### Input and reading

| What | Count |
|---|---|
| Files walked (the repository outside `Bases/`, `.git`, `.codegraph`) | 11,234 |
| Pro*C files with SQL (of 357 `.pc` files) | 356, none of them in `technical/pilot` |
| `EXEC SQL` statements | 8,006, of which 5,377 name a schema object. By verb: SELECT 2,704, FETCH 797, DECLARE 748, DELETE 623, PREPARE 377, OPEN 374, BEGIN/END DECLARE SECTION 372 each, WHENEVER 354, CLOSE 354, UPDATE 330, INSERT 309, ARRAYLEN 156, EXECUTE 108, ROLLBACK 12, SAVEPOINT 10, FOR (array insert) 3, CONNECT 2, COMMIT 1 |
| C, C++, Pro*C and Java files with SQL in string literals | 288 files, 911 literal groups: 181 whole statements, 730 fragments (no statement opener, a `printf` placeholder, a concatenation, or a text that ends open) |
| `CONST_*.h` headers (363 under `Tab/Tab`) | 371 with constants, 6,137 `LGMAX_` and `DCMAX_` constants |
| `DB<Table>.h` headers (`TABLE_`, `CLE_`, `NTUPLE_` enum) | 355 (3 with `TABLE_X ""`, a custom query: skipped) |
| `SI_<table>.h` / `SAI_<table>.h` host structure headers | 775 |
| JPA files (`@Entity`, `@Embeddable`) | 41 |
| Names read | 68,363 resolved to a database node, 1,712 declared gaps, 18,323 ignored: SQL functions and host calls 8,913, host variables `sHost.x` and `sqlca.x` 5,916, pseudo-columns 2,545, unqualified names that are not a column of the statement's single relation 432, `ROWID` positions of NTUPLE enums 318, other 199 |

Hub reads, all through the MCP with the scanner's key: 12,705 database nodes in 70 `find_elements` pages (1.0 s); 2,492 calls to `technical/pilot` (`get_element`, `traverse(contains)`, and `find_elements` by label for the 17 files whose symbols exceed one `traverse` budget). Of 6,604 SQL occurrences in indexed files, 6,596 are held by the method or function whose line range contains them and 8 by the file node. Wall time of `scan`: 27.3 s.

### The delta and the hub

Submission `s-20261014T172137Z-960ae27678f9fd71` (graph version 2, the final scan): 26,918 items in 6 chunks (0.9 s), 0 errors, 0 warnings, auto-approved (instructed in 2.3 s, applied in 1.0 s, 4.2 s end to end). Version 1 (`s-20261014T170918Z-36a0afca4f844e8a`, 25,789 items, 8.4 s) lacked the host structures and the method fallback; version 2 created 29 nodes and 1,281 links, updated 5 nodes and 153 links, retired 181 links, reaffirmed 1,584 nodes and 23,866 links. Completeness: `access_targets_resolved_or_gap` 1,155 violations (links to database nodes that are gaps of the DDL graph, by design), `unindexed_files_hold_access` 0, `unresolved_objects_are_used` 0. Atypical endpoints (shapes outside the `typical` lists, never blocking): 1,516, mostly links to `unresolved_object` gaps.

Nodes: **1,618**, all gaps: `unindexed_file` 330 (`unsupported_format`: 327 Pro*C files and 3 C++ files CodeGraph made no node for), `unresolved_object` 1,288 (`unresolved_target` 908, `ambiguity` 380).

Links: **25,300**.

| Link type | Level `asserted` | of which status `gap` | Level `hypothesis` | of which status `gap` | Total |
|---|---|---|---|---|---|
| `embedded_sql` | 7,860 | 41 | 2,534 | 7 | 10,394 |
| `header_constant` | 6,477 | 1,069 | 42 | 0 | 6,519 |
| `row_mapping` | 8,348 | 388 | 39 | 0 | 8,387 |
| All | 22,685 | 1,498 | 2,615 | 7 | 25,300 |

Resolved vs gap: 23,795 links reach a database node (1,155 of them a node that is a gap of the DDL graph: 1,004 columns, 148 tables, 3 undefined objects), 1,505 are declared gaps toward an `unresolved_object` (`unresolved_target` 1,093, `ambiguity` 412).

By source kind:

| Source | Links | Level `asserted` | Status `gap` | Evidence |
|---|---|---|---|---|
| `data_access/unindexed_file` (Pro*C) | 7,042 | 7,040 | 32 | shared `scan` (tool), 2 `scan_guess` |
| `technical/file` (`CONST_`, `DB` headers) | 6,527 | 6,481 | 1,069 | `code` on the file |
| `technical/enum_member` (NTUPLE) | 5,929 | 5,908 | 302 | `code` on the member |
| `technical/method` | 3,211 | 813 | 16 | `code` for whole statements, `inference` for fragments |
| `technical/struct` (`SI_`, `SAI_`, `SC_`) | 1,058 | 1,058 | 77 | `code` |
| `technical/field` (JPA) | 1,008 | 1,007 | 0 | `code`, `inference` for default names |
| `technical/enum` (NTUPLE) | 353 | 353 | 7 | `code` |
| `technical/function` | 133 | 3 | 0 | mostly `inference` (fragments) |
| `technical/class` (JPA) | 39 | 22 | 2 | `code` for `@Table`, `inference` for default table names |

By target type: `database/column` 20,729 (19,725 to columns defined by the DDL, 1,004 to `missing_source` columns), `database/table` 2,625 (148 to `missing_source` tables), `unresolved_object` 1,505, `database/view` 258, `database/procedure` 111, `database/sequence` 49, `database/function` 10, `database/materialized_view` 9, `database/undefined_object` 3, `database/synonym` 1.

Evidence: 15,501 inline `code` evidence (every one resolved to its technical node at instruction), 2,759 inline `inference`, the `scan` tool evidence cited by 7,040 links and 1,618 nodes. Level asserted vs hypothesis: the scan claims 22,541 / 2,759; the hub holds 22,685 / 2,615, because 144 links that version 1 cited with `code` and version 2 cites with `inference` (literals reclassified as fragments) keep their version 1 evidence (evidence accumulates; see the defect in the pilot report).

What the SPEC600 columns get: `BRANCH.BRANCH_AMOUNT_LIMIT_URG` 4 links (`PCbranch.pc`, `PCbranchserver.pc`, `CONST_branch.h`, member `NTUPLE_BRANCH::branch_amount_limit_urg` of `DBBranch.h`); `BRANCH.BRANCH_FLAG_TRGT2` 3 (the two Pro*C files and the NTUPLE member, but no `CONST_branch.h` constant); `CNTRY.CNTRY_FLAG_SEPA` 2 (`PCCntry.pc`, JPA field `Cntry::cntryFlagSepa`); `PAYT.CNTRY_ID` 2 (`CONST_payt.h`, `NTUPLE_PAYT::cntry_id`); `PAYT.PAYT_AMT` 4 (`CONST_payt.h`, `NTUPLE_PAYT::payt_amt`, `PCSettleSummary.pc`, a fragment in `DBSettleSummary::SelectSettleSummary`).

Facts the scan found about the code: no C or C++ file calls a function defined in a `.pc` file (the 2,312 Pro*C function names that appear elsewhere are declarations in `PC*.h` headers); the C++ code reaches the schema through the in-house layer (`DB<Table>` classes built on `TABLE_`, `CLE_` and `NTUPLE_`), through SQL strings, and through the host structures it extends or holds. `MY_TABLE_MOCK` (20 occurrences) and `TMP_*_AUTOTEST` tables come from test code.

### Known limits of the scan

- SQL assembled from variables is read only from its literal fragments (`dynamic: true`, inference). The `PlQuerySel` constructor arguments (a table name passed as its own string) and `strcpy(cTables, "PAYT, TITU")` lists are not read.
- Unqualified columns of a statement that names several relations are not attributed (only the relations are linked).
- The fields of `SI_` structures have no technical node (CodeGraph 1.6.2 extracts none for these typedefs), so only the structures are linked; `DBxxx::GetSelClause` column literals (`"branch_iden"_colint`) are not read.
- JPQL (`@NamedQuery`) is skipped; JPA default names are matched as written, then camelCase split with `_`.

## 4. Traversal from the executable XPILCA05 across three graphs

`traverse` with `classes: ["depends_on"]`, `direction: "out"`, `graphs: ["technical/pilot", "data_access/pilot", "database/pilot"]`, `limit: 500` (the maximum), as `reader`. The files of `Executables_server/XPILCA05/Xpilca05/` are `XPilca05.cpp` (the main file), `CBatchTransfer.cpp/.h`, `CTransfer.cpp/.h`, `sTransfer.h` and `StructureXML.h`.

| Start | Depth | Nodes / links | Truncated | Frontier | Database nodes reached |
|---|---|---|---|---|---|
| `sTransfer.h` | 2 | 99 / 99 | no | none | 87 columns of `PAYT` at hop 2 (`sTransfer.h -imports-> Tab/Tab/CONST_payt.h -header_constant-> column:PAYT.*`, including `PAYT_AMT` and `CNTRY_ID`), plus 11 `unresolved_object` gaps (`PAYT.BANK_ACCT`-like constants of joined columns) |
| `sTransfer.h`, `graphs` left to the default | 2 | 1 / 1 | no | `data_access/pilot`: 98 links | none: the links that leave the start's graph are counted, not followed (VISION 4.5) |
| class `CBatchTransfer` | 2 | 9 / 9 | no | none | tables `PAYT` and `RAST` at hop 2 (`class CBatchTransfer -extends-> struct SI_payt -row_mapping-> table:PAYT`; the `extends` links are CodeGraph `hypothesis`) |
| `CBatchTransfer.h`, classes `depends_on` and `contains`, `link_types` contains, extends, row_mapping, header_constant, embedded_sql | 3 | 24 / 24 | no | none | `PAYT` and `RAST` at hop 3 (file contains class, then the two hops above) |
| `XPilca05.cpp` | 4 | 217 / 283 | yes, at hop 3 | none | none: the 500-element budget is spent inside `technical/pilot` (106 files, 45 imports, 42 unresolved references, 23 methods) |
| `XPilca05.cpp`, `link_types` imports, header_constant, embedded_sql, row_mapping | 4 | 221 / 279 | yes | none | table `STLM` and 42 columns at hop 4 (`XPilca05.cpp -imports-> ... -header_constant->`) |

The cross-graph hops work as designed: a technical link, then a `data_access` link (stored in its own graph, endpoints in the two others), then the database node, each `depends_on`, in one call; links leaving the allowed graphs are counted in `frontier`. From the executable's main file, a single call cannot reach the tables: the include and call graph of pilot fans out too fast for a budget of 500 elements at depth 4. Chaining calls answers it. Following `imports` file by file from the 7 files of XPILCA05 (1,354 `traverse` calls of depth 1, none truncated, 7.7 s) reaches 1,354 files at hops 1 to 8 and, through 4,584 `header_constant` links, 245 relations and 3,296 columns of 248 tables. Hops counted from the nearest of the 7 files: `BRANCH` at hop 3 (`CBatchTransfer.h -> CBranch.h -> DBBranch.h -header_constant-> table:BRANCH`, so hop 4 from `XPilca05.cpp`), `BRANCH.BRANCH_AMOUNT_LIMIT_URG` at hop 3 (through `CONST_branch.h`), `PAYT` at hop 4, `PAYT.PAYT_AMT` and `PAYT.CNTRY_ID` at hop 2 (from `sTransfer.h`). Includes are a gross over-approximation (shared headers include most of the schema), so they bound what an executable can touch, they do not say what it uses. `BRANCH.BRANCH_FLAG_TRGT2` and `CNTRY.CNTRY_FLAG_SEPA` are not reached by includes alone: their links start at an NTUPLE enum member, a JPA field or a Pro*C file, which an elevation reaches through `contains` and calls, not through `imports`.

## 5. After the fixes of the part 1 review (2026-10-14)

The review of part 1 found that the DDL reader made columns that do not exist and that the kernel kept a withdrawn claim. After the fixes (commits `dc39568` to `be29e57` on `feat/pilot`), both producers were run again against the hub, whose server image was rebuilt with the kernel fixes and whose catalog holds `data_access@1.1.0` (`data_access@1.0.0` deprecated).

### What changed in the readers

| Fix | Effect on Bases/Dev |
|---|---|
| Pseudo-columns (`ROWID`, `ROWNUM`, `LEVEL`, `ORA_ROWSCN`, sequence pseudo-columns, collection methods) are never columns; one list shared with the code scanner | the 37 `missing_source` columns `<T>.ROWID` are gone |
| A DDL keyword where a name should be (`CREATE OR REPLACE PROCEDURE PROCEDURE GET_DUPLICATE_IFU_REF(`) is a `parse_failure` of the file | `procedure:PROCEDURE` is gone; `Procedures/GET_DUPLICATE_IFU_REF.sql` is a `parse_failure` gap (line 11); 66 statements not understood in 41 files |
| A column the DDL lacks becomes a `missing_source` node only from a statement that needs it (`COMMENT ON COLUMN`, an index, a foreign key, `ALTER TABLE`, a `%TYPE`, an `INSERT` column list, an `UPDATE` set list); any other `TABLE.NAME` of a PL/SQL body or a view query reaches a known column or the relation; names a unit declares (variables, records, parameters, cursor loop records) are local | `missing_source` columns 1,000 → 847 (209 still come from PL/SQL, all from `%TYPE`, `INSERT` or `UPDATE` lists); `undefined_object` 156 → 144; `references` 30,641 → 30,220; `derived_column` 2,190 → 2,131 |

### `database/pilot` version 3

Dry run: 96,095 items (15,540 nodes, 80,555 links). Nodes: `column` 10,107 (847 `missing_source`), `procedure` 330, `undefined_object` 144, other types unchanged from section 1. Links: `contains` 13,251, `defines` 12,343, `references` 30,220, `derived_column` 2,131, other types unchanged. Gaps by reason over all items: `missing_source` 4,167, `external_dependency` 401, `unresolved_target` 188, `parse_failure` 103, `unsupported_format` 17. Evidence citations: 62,694 `ddl` (tool), 33,401 `names` (inference). Names in code: 122,519 occurrences resolved, 4,121 to undefined objects, 43,654 not schema names (13,581 fewer than before: declared locals are no longer scanned as bare names).

Submission `s-20261014T181537Z-d3d609fed4a09194` (`replace_scope: "graph"`): nodes updated 20, reaffirmed 15,520, retired 166; links created 31, updated 123, reaffirmed 80,401, retired 666. Instruction 6.7 s. **Review required (`breaks_elsewhere`)**: `link_states_elsewhere` examined 23,795, intact 23,619, orphaned 176, all `data_access` links to 59 columns this version no longer makes (56 `embedded_sql`, 58 `header_constant`, 62 `row_mapping`; for example `MSVL.*` and `MSFX.*` columns made from the select lists of views on tables that only an index names, and `TITU.NISSRID` of a local record). Approved by `operator` (kind person, team `team-pilot`, owner of the graph) through `review_submission` with the `diff_hash`; applied 1.0 s after the decision. Completeness: `objects_have_a_definition` 908 (847 columns and 61 tables), `files_have_an_encoding` 96, the seven other constraints 0.

Hub (read layer): nodes 14,351 `asserted`, 1,189 `gap`; links 46,068 `asserted`, 30,800 `hypothesis`, 3,687 `gap`; link levels 47,154 `asserted` and 33,401 `hypothesis`, the split of the evidence citations.

### `data_access/pilot` version 3 (`data_access@1.1.0`)

| Fix | Effect |
|---|---|
| A re-statement under replace withdraws the producer's own inline evidence (kernel) | the hub holds exactly what the scan claims: 22,450 links `asserted`, 3,180 `hypothesis` (before: 22,685 / 2,615 against a claim of 22,541 / 2,759) |
| A JPA field of an entity without `@Table` is inference, `@Entity(name)` gives the default table | `technical/field` links 576 `asserted`, 432 `hypothesis` (before 1,007 / 1); `technical/class` 22 / 17 |
| `declares` (header to Pro*C file) and `unindexed_file` resolves code evidence | 330 `declares` links from 324 headers to 327 Pro*C files, by free function prototypes (`PCbranch.h` declares 19 functions of `PCbranch.pc` and of `PCbranchserver.pc`), code evidence on the header |
| Columns the DDL graph no longer makes | the 176 orphaned links now target 62 new `unresolved_object` gaps |

Scan: 30.5 s, 2,848 calls to `technical/pilot`, peak RSS 555 MB. Delta: 27,310 items (1,680 nodes: `unindexed_file` 330, `unresolved_object` 1,350 of which `unresolved_target` 972 and `ambiguity` 378; 25,630 links: `declares` 330, `embedded_sql` 10,394, `header_constant` 6,519, `row_mapping` 8,387). Submission `s-20261014T181845Z-9f821ec62f774da2`: nodes created 62, updated 13, reaffirmed 1,605; links created 506, updated 607, reaffirmed 24,517, retired 176; evidence created 901. **Review required (`ontology_version_change`**, the migration from 1.0.0 to 1.1.0), approved by `operator` with the `diff_hash`; instructed in 2.9 s, applied 0.9 s after the decision. Completeness: `access_targets_resolved_or_gap` 979 (was 1,155), the two others 0; atypical endpoints 1,690.

| Link type | Level `asserted` (status `asserted` / `gap`) | Level `hypothesis` (status `hypothesis` / `gap`) |
|---|---|---|
| `declares` | 330 / 0 | 0 / 0 |
| `embedded_sql` | 7,619 / 97 | 2,671 / 7 |
| `header_constant` | 5,356 / 1,126 | 37 / 0 |
| `row_mapping` | 7,473 / 449 | 465 / 0 |

What `declares` does not change: only 2 of the 324 declaring headers are included by C or C++ code (`CUser.cpp` includes `PCUser.h`, `RError.h` includes `PCError.h`); the others, `PCbranch.h` and `PCCntry.h` among them, are included only by their own `.pc` files, and no C or C++ file calls a Pro*C function (section 3). So `traverse` from `CUser.cpp` (depth 3, `imports`, `declares`, `embedded_sql`) now reaches `PCUser.pc` and the columns of `USR` and `USR2ISSR`, but a traversal from `XPILCA05` still reaches no Pro*C statement: in this codebase the Pro*C layer is not on the include path of the executables. An elevation that wants `BRANCH.BRANCH_FLAG_TRGT2` or `CNTRY.CNTRY_FLAG_SEPA` cites `PCbranch.pc` or `PCCntry.pc` directly (they now resolve code evidence) or the NTUPLE member and JPA field that map them.

