# demo/ofbiz/entity-model

Demo-only reader of the Apache OFBiz entity model. It writes the graph `database/ofbiz` in `database@1.1.0`, scoped on
`application:ofbiz` and `repository:ofbiz`. It is **not** part of the field zip: the zip packages `app/producers/<dir>`
from an explicit list and `demo/` is not in it.

In OFBiz there is no DDL: the entity model (`entitymodel*.xml`) is the database. This package reads it the way
`producers/database` reads DDL, and reuses that producer as a library (MCP client, chunked submission, polling of the
instruction, delta file reader). Nothing of `producers/` is modified.

## What it reads

- **Components**: every `ofbiz-component.xml` one level under `applications/`, `framework/` and `plugins/` (not the
  templates nor the test resources deeper down) and each of its `entity-resource type="model"` files.
- **`<entity>`** is a `table`, **`<field>`** a `column`, **`<prim-key>`** the table's `primary_key_columns`.
- **`<extend-entity>`** is folded into its entity: its fields are columns with `defined_by: alter_table` and
  `extended_by: <component>`, its relations are read as the entity's own. An extend of an entity nobody defines is a gap.
- **`<relation type="one">`** gives one `column_references` link per `<key-map>` (`basis: foreign_key`,
  `constraint_name` the `fk-name`, tool evidence). **`one-nofk`** gives the same link with `basis: naming_convention`
  and inference evidence (declared, but no constraint guarantees it). **`many`** is not written (it is a join on a
  shared field name, and the foreign key, when there is one, is the `one` of the other entity): it is counted.
- **`<view-entity>`** is a `view`: each `<alias>` and each field of an `<alias-all>` (minus the `<exclude>`s, with the
  `prefix`) is a column, a plain alias has a `derived_column` link to the member's column, and each member entity has a
  `references` link. The view-links are the attribute `joins`, the members the attribute `members`.
- **Field types**: the logical type (`id`, `currency-amount`...) is `logical_type`; `data_type`, `data_length`,
  `data_precision`, `data_scale` and `type_text` come from `framework/entity/fieldtype/fieldtypepostgres.xml` (change
  it with `FIELD_TYPE_FILE`). A type absent from that file keeps the logical type as `data_type` and is counted.
- **Gaps**: an entity that a relation, an extend or a view names and no file defines is a `table` gap
  (`unresolved_target`, name kept) with a `column` gap for the field aimed at, and the link declares the gap. A field
  a relation names and the entity lacks is a `column` gap under the entity.

Keys keep the OFBiz names: `table:OrderHeader`, `column:OrderHeader.orderId`, `view:OrderHeaderAndItems`. The SQL name
OFBiz derives (`ORDER_HEADER`, or the explicit `table-name`) is the attribute `sql_name`. The schema node is
`schema:OFBIZ` (`SCHEMA_OWNER`).

Every node and link carries a `tool` evidence (`inference` for `one-nofk`) citing `<file>:<line>` of its declaration.
The perimeter header lists what is not read: data and ECA resources, `many` relations, relations on view entities,
indexes, the field types of other databases, anything the code adds at run time.

## Run

```
# from the repository, against an OFBiz checkout
CODEBASE=codebases/ofbiz node demo/ofbiz/entity-model/src/main.ts parse            # dry run: writes the delta, prints counts
CODEBASE=codebases/ofbiz KANOPAI_MCP_URL=http://localhost:3000/mcp KANOPAI_API_KEY=<key of the ddl principal> \
  ON_BEHALF_OF=operator node demo/ofbiz/entity-model/src/main.ts run
```

`parse [delta file]`, `submit [delta file]`, `run [delta file]` as `producers/database`. Environment: `CODEBASE`
(`/codebase`), `APP` (`ofbiz`), `REPO` (`APP`), `SCHEMA_OWNER` (`OFBIZ`), `FIELD_TYPE_FILE`, `DATABASE_GRAPH`
(`database/<APP>`), `KANOPAI_MCP_URL`, `KANOPAI_API_KEY`, `WORKDIR`, `DELTA_FILE`, `CHUNK_SIZE`, `ON_BEHALF_OF`,
`ANCHOR_WAIT_SECONDS`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS`. Exit codes: 0 applied (or parsed), 3
`pending_review`, 4 codebase or delta file unreadable, 5 anchors missing, 1 anything else.

The anchors `application:ofbiz` and `repository:ofbiz` must exist, and the principal must write `database/ofbiz`. The
graph is replaced as a whole by each run (`replace_scope: graph`).

The log gives the counts: components, entities, fields, extends, relations by type, links written, views, view columns,
`references` and `derived_column` links, field types mapped and kept, gaps by reason. On the `release24.09` clone of
2026-10-21 (commit `a12cafc`): 852 entities, 268 views, 5,543 fields, 2,468 `column_references`, 38,829 items, a 20 MB
delta, 0.2 s, no gap.

## Tests

`demo/ofbiz/entity-model/test`, on `fixtures/toy-ofbiz` (three entities, one extend-entity, one view entity, a relation
to an entity no file defines, a field type the type file lacks): the delta is validated by the kernel's own rules
(`test/ontology-check.ts`), the counts, the extend folding, the types and the gap are asserted, and the CLI runs against
a fake MCP server. When a real checkout is at `codebases/ofbiz` (or `OFBIZ_CODEBASE`), the same validation runs on it.

```
pnpm exec vitest run --project unit demo/ofbiz/entity-model
```
