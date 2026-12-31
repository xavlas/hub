# @kanopai/producer-database

The DDL producer of the pilot (`docs/PILOT-BRIEF.md` section 2): a tolerant reader of the Oracle DDL and SQL*Plus scripts of one repository, which submits a `database@1.1.0` graph (`catalog/database/1.1.0.yaml`: the types of 1.0.0, and several graphs per application, one per schema) as principal `ddl-pilot`.

## Commands

```sh
node producers/database/src/main.ts parse [delta.ndjson]   # dry run: read, resolve, write the delta, print counts
node producers/database/src/main.ts submit [delta.ndjson]  # open, append in chunks, close, poll, print the diff
node producers/database/src/main.ts run [delta.ndjson]     # parse, then submit the file it wrote
node producers/database/src/main.ts check [delta.ndjson]   # read-only: which graphs to read again after this schema
```

The delta file is NDJSON: the first line is `{"header": SubmissionHeader}`, then one `DeltaItem` per line. It is the record of what was submitted and can be submitted again.

| Variable | Default | Meaning |
|---|---|---|
| `CODEBASE` | `/codebase` | repository root; file keys are relative to it |
| `SCHEMA_DIR` | `Bases/Dev` | DDL root, relative to `CODEBASE` (or absolute inside it) |
| `SCHEMA_OWNER` | `PILDBA` | schema owner; `PILDBA.X` is `X` |
| `APP`, `REPO` | `pilot`, `APP` | scope anchors `application:<APP>`, `repository:<REPO>` |
| `DATABASE_GRAPH` | `database/<APP>` | the graph this run replaces (`replace_scope: graph`): `database/<APP>` or `database/<APP>-<schema>`, anything else refused before reading; see "One graph per schema" |
| `WORKDIR` | the OS temp directory | scratch SQLite file of a run (deleted at the end) and default delta file |
| `DELTA_FILE` | `WORKDIR/database-<APP>.ndjson` (named after `DATABASE_GRAPH` without `database/`) | delta file when the command line names none |
| `KANOPAI_MCP_URL`, `KANOPAI_API_KEY` | `http://localhost:3000/mcp`, none | MCP endpoint and key (`dev-ddl-key` in the dev compose) |
| `CHUNK_SIZE`, `ON_BEHALF_OF`, `ANCHOR_WAIT_SECONDS`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS` | 5000, none, 600, 3600, 5 | as in `producers/codegraph` |

### One graph per schema

A run replaces the whole graph it names, so a second schema read into `database/<APP>` would erase the first. An application with several schemas gets one graph per schema, named `database/<app>-<schema>` with the schema owner in lower case (`database/toyapp-audit`), one run each:

```sh
APP=toyapp SCHEMA_DIR=db SCHEMA_OWNER=TOYAPP node producers/database/src/main.ts run
APP=toyapp SCHEMA_DIR=db-audit SCHEMA_OWNER=AUDIT DATABASE_GRAPH=database/toyapp-audit node producers/database/src/main.ts run
```

The scope of the delta stays the application's anchors, so the views collect every database graph of the application. The code scanner (`producers/data-access`) and the elevation search all of them (their `DATABASE_GRAPH` takes a comma-separated list; unset, they read the database graphs scoped on `application:<APP>`), whatever their ontology version.

The kernel accepts several graphs for one scope because `database@1.1.0` declares `cardinality: many_per_scope` with the id pattern `database/{application}[-{schema}]`: the id the scope gives (`database/toyapp`), or that id followed by `-` and a suffix of `a-z`, `0-9` and `-` (`database/toyapp-audit`). `database@1.0.0` allowed only `database/<APP>`, which is why the rehearsal of the second schema was refused (`docs/measurements/field-rehearsal.md` section 4). The principal also needs the graph in its `write.graphs` (`database/*` for `ddl` in the field zip).

### Version

Every run writes `database@1.1.0`. A graph written in `database@1.0.0` by an earlier version of this producer (`database/pilot`) migrates at its next run: the submission replaces the whole graph in the new version, which the kernel allows with `replace_scope: "graph"` and never auto-approves (review reason `ontology_version_change`). That one run exits `3` (pending_review) until a steward approves it with `review_submission`; the runs after it are reviewed by the usual rules.

Exit codes: `0` parsed or applied, `3` pending_review, `4` schema directory or delta file unreadable, `5` anchors missing, `1` anything else.

## How it reads

1. **One file at a time**, sorted by path. Strict UTF-8 when the bytes decode as such, ISO-8859-1 otherwise. A file whose extension is not a SQL*Plus script is an `unsupported_format` gap.
2. A tokenizer (comments, `'...'` and `q'[...]'` strings, quoted names, binds, `&` variables, the `/` line) and a splitter that ends SQL at `;` or `/` and PL/SQL units at `/`, recognizes SQL*Plus commands at the start of a statement, and starts a new statement where a `;` was forgotten.
3. Statement parsers (`src/ddl.ts`) for `CREATE TABLE`, `COMMENT ON`, `[MATERIALIZED] VIEW`, `SEQUENCE`, `INDEX`, `SYNONYM`, `TYPE [BODY]`, `TRIGGER`, `PROCEDURE`, `FUNCTION`, `PACKAGE [BODY]` (members found by matching `BEGIN`/`IF`/`LOOP`/`CASE` with `END`), `ALTER TABLE`, `DROP`, `TRUNCATE`, `RENAME`, `GRANT ON`, top-level DML and anonymous blocks (with `DBMS_SCHEDULER.CREATE_JOB`). A statement of another kind is counted as skipped; a statement not understood makes its file a `parse_failure` gap, and what was read stays.
4. A name scanner (`src/refs.ts`) for code: relations in `FROM`, `JOIN`, `INTO`, `UPDATE`, `MERGE`, `USING`, their aliases, `TABLE.COLUMN`, `%TYPE`, `%ROWTYPE`, calls, `INSERT` column lists, `UPDATE` set lists, and unqualified columns of statements that name one relation. Names a unit declares (variables, records, parameters, cursor `FOR` loop records) are local: `rec.FIELD` of a local is never read as `TABLE.COLUMN`, and pseudo-columns (`ROWID`, `ROWNUM`, collection methods) never as columns.
5. Facts go to a scratch SQLite store (`src/store.ts`); `src/resolve.ts` then picks the defining file of each object (the file of its kind folder named after it, else the first in path order; the others touch it with `create`), keys package members (`procedure:PKG.NAME[~n]`), resolves names, and declares `missing_source` objects and columns, or `undefined_object` names, instead of inventing them. A column the DDL lacks becomes a `missing_source` node only when a statement needs it to exist (`COMMENT ON COLUMN`, an index, a foreign key, `ALTER TABLE`, a `%TYPE`, an `INSERT` column list, an `UPDATE` set list); any other `TABLE.NAME` of code or of a view query names the relation, or the column when one of these declares it. A procedure call statement (`NAME(...);` or `NAME;` at the start of a statement) whose routine the DDL lacks becomes an `undefined_object` with a `references` link of usage `call`, so that a stub relaying to a versioned body, or a routine of another schema, stays a visible gap; a call inside an expression (`COUNT(*)`, `NVL(...)`) is a built-in or a local function and names nothing.

Structure read from top-level statements cites the run's `tool` evidence (`kanopai-ddl:<run>?rev=<commit or sha256:snapshot>`); names found in code and naming-convention foreign keys cite its `inference` evidence (`#name-resolution`).

### What the scripts remove

Both dialects replay what the scripts take out (`src/replay.ts`, `docs/READER-REPLAY-BRIEF.md`): `DROP`, `RENAME`, `ALTER TABLE ... DROP | RENAME`, `ALTER INDEX | TRIGGER ... RENAME`. A dropped table leaves with its columns, indexes and triggers, a package with its members. The path of a file says nothing about its order, so a removal applies only when one of these says it comes after the creation (`src/order.ts`): the line in one file, a script that runs both, a version number in both names or folders, a number at the start of two files of one folder, and in T-SQL the order stated with `SCHEMA_PATTERNS`. Otherwise the object stays and the removal is a doubt: a gap of reason `ambiguity` on the `touches` link of the script, which names both places. A file named after its object states what the object is today: another script never removes it.

A name that code still uses after its removal stays as a gap (`missing_source`, or `undefined_object`) that says which script dropped it. The old scripts that filled a dropped table do not bring it back. The dry run prints `scripts replayed: ...` with the removals, the doubts and the statements left without a link.

### Graphs to read again

A reading that defines a name the code graphs keep as unknown does not move their links. `submit` and `run` end with one line per graph to read again, `check` says it from a delta file without writing (any key that reads is enough).

## T-SQL dialect

`DIALECT=tsql` reads the deliveries of a Sybase ASE or SQL Server base (`docs/FIELD-ADAPT-BRIEF.md`, decision 1): incremental scripts, one release after the other, with no consolidated DDL. The ontology is the same `database@1.1.0` (a dialect is a reading, not a type) and `DIALECT=oracle`, the default, reads exactly what it always read.

```sh
DIALECT=tsql APP=toyapp CODEBASE=fixtures/toy-webapp SCHEMA_DIR=db-tsql DATABASE_GRAPH=database/toyapp-orders \
  SCHEMA_PATTERNS='^initial/,^\d{4}-\d+/(?:[^/]+/)*release/' node producers/database/src/main.ts run
```

| Variable | Default with `DIALECT=tsql` | Meaning |
|---|---|---|
| `DIALECT` | `oracle` | `oracle` or `tsql` |
| `SCHEMA_OWNER` | `DBO` | the owner `dbo.` stands for: `dbo.orders` and `orders` are the same table |
| `SCHEMA_PATTERN` | all files | a regular expression on the path relative to `SCHEMA_DIR` (both dialects): when one root holds the releases of several bases (`<release>/<engine>/<base>/release/*.sql`), `^[^/]+/sybase/orders/release/` reads one base; give each base its own `DATABASE_GRAPH` |
| `SCHEMA_PATTERNS` | none | the ordered form of the same filter (`docs/FIELD-ADAPT-2-BRIEF.md`, decision 1): comma-separated regular expressions, a comma inside `{}`, `[]` or `()` belonging to its pattern. The files of the first pattern are read first, then those of the second that the first did not take, and so on; a file no pattern matches is not read. Refused together with `SCHEMA_PATTERN` (which stays as the form with one pattern). Typical: `^initial/,^\d{4}-\d+/(?:[^/]+/)*release/` reads the undated directory that holds the initial DDL first, then the dated releases, and leaves the `rollback/` and `validate/` directories out |

**Order.** Without patterns, the files are read in the order of their path relative to `SCHEMA_DIR`, segment by segment, digit runs compared as numbers (`2025-2` before `2025-10`, which the lexical order would reverse), and replayed in that order: a later definition wins. With `SCHEMA_PATTERNS`, that order applies inside each pattern and the patterns come one after the other: a directory that does not sort by date (the initial DDL, a migration directory without a date) is placed by naming it first or last, and the order matters because a `create table` read after the `alter table` that adds to it starts the table over.

**Statements.** A batch ends at a `go` line (alone, with an optional count or comment) or at the end of the file, and inside a batch a statement ends at `;` or where the next one visibly starts. There is no `/` and no SQL\*Plus command. A `create procedure | proc | function | view` runs to the end of its batch, which for a file without any `go` is where the next statement visibly starts: a `create | alter` of a procedure, function, trigger or view always ends the body before it (they can only open a batch), and so do, in a procedure, a `grant`, `revoke`, `setuser` or `use`, a `create table` / `alter table` / `drop table | procedure | view | index` of a permanent object (`#temp` tables stay in the body), and, once a body wrapped in `begin ... end` has ended, any `create | alter | drop | grant | insert | exec`. An `if exists (...) drop procedure p` followed by `create procedure p` with no `go` is cut in two the same way (a statement ended this way is of `end: recovery`). A series of `grant` lines is a series of statements. Read:

- `create table` (columns with `identity`, `null | not null`, `default`, inline and table constraints, `[bracketed]` names) and `alter table ... add | drop [column] | modify | alter column`, folded into the table (see below); `drop constraint`, `lock`, `with check` and other table options are accepted and not read;
- `create [unique] [clustered | nonclustered] index`, `create view`, `create synonym`;
- `create | alter procedure | function`, with their parameters (`@name type [output]`) and the names found in the body; `alter view`;
- `drop table | view | procedure | function | index | synonym` and `truncate table`, as touches of the file, applied by the replay (see What the scripts remove);
- `sp_rename 'old', 'new'` with literal arguments (see Renames below);
- DDL inside `if ... begin ... end` (the idempotent deliveries), found by looking through the block; an `if exists (...) drop ...` has its drop applied (a touch) like any other.

Counted and skipped: `insert` (counted apart: the dry run prints `of which N INSERT`), `update`, `delete`, `select`, `set`, `use`, `print`, `declare`, `grant`, `revoke`, `setuser`, `raiserror`, the statements of a cursor (`declare ... cursor`, `open`, `fetch`, `close`, `deallocate`), triggers. A statement of another kind is a `parse_failure` of its file, as in Oracle. Each statement of these kinds is counted under its kind, and the dry run prints the counts (`statements by kind, counted and not read for structure: cursor 5, grant 2, ...`; `ReadStats.kinds`): the head of the statement in lower case, `cursor` for the five cursor statements, plus `truncate` and `if_exists_drop`, whose effect is applied (a `truncate table` keeps its touch) and which are counted all the same, and `sp_rename` (applied) or `sp_rename_not_applied`.

**Folding.** A table is replayed from its creations, `alter table add`, `drop` and `modify`/`alter column` in delivery order: it has the columns the last release leaves it, a dropped column is gone, a modified column has its new type and nullability. The table's file (`source_file`, the `defines` link) is the file of its last change; the file that created it touches it with `create`. A table named by an `alter table` (or a drop, or a truncate) but created by no file read is an `undefined_object` (`undefined:<TABLE>`, reason `unresolved_target`) with `defined_by: alter_only` and `referenced_columns` the columns the alterations add, drop or modify; it has no `table:` node and no column nodes, since no file says what the table is. The bodies that read it, the indexes and the touches of the files that alter it point at that same node. The list of these tables is what to ask the DBA for (`view:tables_without_ddl` lists the `undefined_object` that stand for a table). `ReadStats` / the dry run print `N tables altered and created by no file read (alter_only)`.

**Renames.** `exec sp_rename 'old', 'new'` (also without `exec`, with `@objname = ...` named arguments, with `[brackets]` and with unquoted names) is applied when its arguments are literals: `'t'` renames a table (a view, a procedure or a function) and `'t.c'` or `'dbo.t.c'` a column, as does a third argument `'COLUMN'`; `'OBJECT'` is the object form. Everything read **before** the statement moves to the new name (the definition, the columns, the constraints and the keys that reference them, the indexes and their columns, the touches), everything after already uses it; the file that renames touches the object with `rename`. Not applied, and counted as `sp_rename_not_applied`: a variable argument, a target that is a `#temp` name, an index, user type or statistics rename, a name of another owner. The code that was read before the rename keeps naming the old object (it is stale: it shows as an undefined name).

**Calls.** `execute | exec [@r =] <proc> <args>` in a body (or at the top of a script) is a `references` link of usage `call`: to the procedure when a file defines it, to an `undefined_object` otherwise (`unresolved_target`), so that a stub relaying to a versioned body `<name>_NNN` that no release delivers stays a visible gap. `dbo.p` is `p`. `exec @r = @proc` and `exec @proc`, a procedure named by a variable, are an `undefined_object` per calling object and variable, `undefined:dynamic_call:<caller key>:@<VARIABLE>`, of reason `unresolved_target`, `form: dynamic_call` and a detail that starts with `dynamic_call:` (the kernel has no reason of that name). `exec (@sql)`, `exec ('...' + @x)` and `execute(@a + @b)` are SQL built at run time, a gap of their own kind: one `undefined_object` per calling object, `undefined:dynamic_sql:<caller key>`, reason `unresolved_target`, `form: dynamic_sql`, a detail that starts with `dynamic_sql:`, usage `other`. They are counted apart from `dynamic_call` (`ResolveStats.dynamicSql` and `dynamicCalls`; the dry run prints `run-time SQL: N exec(<expression>) (dynamic_sql gaps), apart from M procedures run through a variable (dynamic_call gaps)`). `sp_executesql` is not read as run-time SQL (it is a server procedure: no link, no gap). A procedure named with three or four parts (`db.owner.proc`, `server.db.owner.proc`) is another database's or server's: a `references` link to `undefined:DB.OWNER.PROC`, reason `external_dependency`, and the same for two parts whose first is not the schema owner. `sp_*` and `xp_*` procedures and the `sys*` catalog tables are the server's own: no link, no gap.

**Names.** `#temp` and `##global` tables (created, filled, queried or dropped) are no object of the schema and appear nowhere in the graph. `db..table` reads as `db.table` and is another schema's object (an `external_dependency` gap when a body names it). Table hints (`with (nolock)`) are ignored, `insert t` without `into` is read, and the statements of a body are told apart without `;`. `"double quotes"` are strings (the Sybase default).

**Limits.** The index of one table can share its name with another table's: the older takes the key `index:<NAME>_<TABLE>`. Triggers are not read.

The toy is `fixtures/toy-webapp/db-tsql/` (read it with `SCHEMA_PATTERNS='^initial/,^\d{4}-\d+/(?:[^/]+/)*release/'`): an `initial/` directory with the `create table` of the tables a release then alters, two releases of 2025 (a create then `alter table` add, drop and modify, an index, a view, inserts to skip, a procedure with a temp table, stubs that execute a versioned body directly, through `dbo.`, through a variable and to a body no release delivers) and `2026-3/` with a `release/` (an `alter table` on a table no script creates, two `sp_rename`, a file of two procedures and two grants with no `go`, `exec (@sql)`, a three-part and a four-part procedure name, a session file of `setuser`, `use`, `set`, `print`, cursor, `truncate`, `if exists ... drop`, `revoke` and `raiserror`) and a `rollback/` that the patterns leave out. `test/tsql.test.ts` asserts the folding, the stub chain, the skipped inserts and the ignored temp tables, and checks the delta with the kernel's validation and through the CLI against a fake hub; `test/tsql-adapt.test.ts` asserts the read order (initial first, rollback ignored), the splitter on files without `go`, the run-time SQL gap, the external names, the renames, the counts by kind and the alter-only table.

## Tests

`pnpm test:unit` runs the parsers and the whole pipeline on synthetic Oracle DDL and SQL*Plus files in `test/fixtures/pilot/Bases/Dev`, checks the delta with the kernel's validation (`test/ontology-check.ts`), drives the CLI against a fake MCP server, and runs a dry run over a local `codebasetest/Bases/Dev` when one is present (`test/bases-dev.test.ts`). Measurements: `docs/measurements/pilot-database.md`.
