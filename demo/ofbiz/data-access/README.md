# @kanopai/demo-ofbiz-data-access

Demo only. This package is not in the field zip: the zip packages `app/producers/<dir>` from an explicit list and
`demo/` is not on it (`docs/OFBIZ-DEMO-BRIEF.md`, decision 2). It reads Apache OFBiz and writes the graph
`data_access/ofbiz` in `data_access@1.3.0`: where the code touches the entities, without SQL, since OFBiz has none in
its sources (its entity engine builds the SQL at run time).

## What it reads

The Java and Groovy files of the repository (never `src/test`, `build`, `node_modules`) and the XML files of `widget/`
and `servicedef/` directories.

| Form (as counted in the log) | Where | Usage | Operations |
|---|---|---|---|
| `EntityQuery.from` | Java, Groovy: `EntityQuery.use(<delegator>)[.select(...)].from("Entity")...` | read | select |
| `from` | Groovy: the script's `from('Entity')`, `select(...).from('Entity')` | read | select |
| `findOne`, `findList`, `findByAnd`, `findAll`, `find`, `findCountByCondition` | `<...elegator...>.<method>("Entity", ...)` | read | select |
| `makeValue`, `makeValidValue`, `makeValueSingle`, `create`, `createSingle` | same, Groovy: also the script's own `makeValue('Entity')` | write | insert |
| `storeByCondition` | same | write | update |
| `removeAll`, `removeByAnd`, `removeByCondition` | same | write | delete |
| `entity-one`, `entity-condition` | widget XML actions | read | select |
| `entity-auto` | service definition, `engine="entity-auto"`: the entity is `default-entity-name`, else the first `<auto-attributes entity-name>`; `invoke` create, update, delete, createOrStore, expire (update), remove (delete) | write | by invoke |
| `auto-attributes` | service definition: the entity's fields are the service's parameters | shape | none |

A call counts when the receiver names a delegator (`delegator`, `getDelegator()`, `dctx.getDelegator()`,
`orderHeader.getDelegator()`, `this.delegator`...): `list.find("X")` is not an access. Comments are blanked first, so
an access in a comment or a Javadoc is not read; multi-line strings are blanked too.

`makeValue` is a write, as decided: it builds the value the code then stores. The entity must be a string literal in
PascalCase. What is not read is counted by form in the log and never guessed: a variable as the entity name
(`from(entityName)`), a call that takes a value and names no entity (`store`, `storeAll`, `createOrStore`,
`removeValue`, `removeByPrimaryKey`, `createSetNextSeqId`, and `create(value)`), `getRelated` and `getRelatedOne`
(a relation title), and a literal that is not an entity name.

## What it writes

One `embedded_sql` link per (code element, entity), in the graph `data_access/ofbiz`, scoped on `application:ofbiz`
and `repository:ofbiz` (`replace_scope: graph`):

- **Source**. Java: the technical method that holds the call, found in `technical/ofbiz` by file and line (the
  innermost `method` or `function` of the file's symbols, as `producers/data-access` does), else the file node.
  Groovy: the file node when CodeGraph indexed the file, else an `unindexed_file` node (a declared gap of reason
  `unsupported_format`, with the scan's tool evidence). A Java file that is not in the index is an `unindexed_file`
  too. XML (widget actions, services): the file node of the XML when the index has it; otherwise the accesses are
  **counted as not written** in the log, and no node is made for them.
- **Target**. The `table` (or the `view` of a view entity) of the same name in `database/ofbiz`; an entity that
  graph does not know is an `unresolved_object` node (`unresolved:<Entity>`, gap `unresolved_target`) and the link to
  it is a gap of the same reason. The name is also looked up in any case, in case the entity model keys upper-case
  names.
- **Attributes** (the ontology's `occurrences`, `first_line`, `sites`, `operations`, `host` = `other`, `dynamic` =
  false, plus `usage` = `read`, `write`, `read_write` or `shape`, `forms` the call forms, `statement` the first
  call's text on one line, 300 characters at most).
- **Evidence**: code evidence on the technical node, citing `path:line` of the first call, with the statement in its
  note; the shared `scan` tool evidence for an `unindexed_file` source.

Counts in the log: accesses read and written by form and usage, links by usage, source and target, links resolved and
gaps, accesses held by a method, a file node or an unindexed file, accesses to a table or an unknown entity, the XML
accesses not written, and what was not read.

## Run

Against a hub that has `technical/ofbiz` (`kanopai index` of the clone), `database/ofbiz` (the entity model reader)
and the anchors `application:ofbiz` and `repository:ofbiz`:

```sh
CODEBASE=codebases/ofbiz KANOPAI_API_KEY=<key of data-access> ON_BEHALF_OF=operator \
  node demo/ofbiz/data-access/src/main.ts run
```

`scan` (alias `parse`) only reads the hub and writes the delta file (`DELTA_FILE`, default
`$WORKDIR/data-access-ofbiz.ndjson`); `submit [delta]` sends a delta file; `run` does both. Environment: `CODEBASE`,
`EXCLUDE_DIRS` (relative directories, comma-separated), `APP` (`ofbiz`), `REPO` (`APP`), `TECHNICAL_GRAPH`
(`technical/<APP>`), `DATABASE_GRAPH` (`database/<APP>`), `KANOPAI_MCP_URL`, `KANOPAI_API_KEY`, `WORKDIR`, `CHUNK_SIZE`,
`ON_BEHALF_OF`, `ANCHOR_WAIT_SECONDS`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS`. Exit codes: 0 applied (or
scanned), 3 pending review, 4 a graph or the delta file is unreadable, 5 anchors missing, 1 anything else.

The key is the one of the data-access producer: a tool principal that writes `data_access/*`. The producer reuses the
libraries of `producers/data-access` (the technical index and the database graph read through the MCP) and of
`producers/database` (the client and the chunked submission); it changes neither.

## Measured

On the real clone (`release24.09`, 2,040 files read: 1,091 Java, 419 Groovy, 387 widget and 143 service definition
files): 4,249 accesses in Java and Groovy (1,835 `EntityQuery.from`, 1,612 Groovy `from`, 495 `makeValue`, 97 `create`,
the rest `find*` and `remove*`) naming 589 entities; 367 more calls that are not named by a literal and are counted
apart; about 0.5 s of reading, without the hub. Against a database graph that holds the entities of the entity model
files, 4,238 of the 4,249 accesses resolve and 11 go to 7 entities the model does not have (`Odbc*`, `PosTerminalState`,
`TestingTest`...). The widget actions (1,197) and the services (1,862 `entity-auto`, 3,660 `auto-attributes`) are
written only if CodeGraph indexes the XML files: the first load on the demo hub says which.

## Tests

`pnpm exec vitest run --project unit demo/ofbiz/data-access`. The unit tests read `fixtures/toy-ofbiz/` (an
`OrderServices.java` with two queries, one write and one unknown entity, and a Groovy script with one query) against a
fake technical index (the class and the methods of the Java, with their lines) and a fake database graph, check the
accesses, their usage and tables, the unknown-entity gap, the Groovy source in both cases, the XML accesses on an
indexed or an unindexed XML file, and validate the delta with the kernel against `data_access@1.3.0`; the CLI is run
end to end on a fake MCP server.
