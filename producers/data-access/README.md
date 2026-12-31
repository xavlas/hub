# @kanopai/producer-data-access

The code scanner of the pilot (`docs/PILOT-BRIEF.md` sections 2 and 3.3), with a Java profile for the field (section "Java profile"): it finds where the code of one application reaches its Oracle schema and submits the links as a `data_access@1.2.0` graph (`catalog/data_access/1.2.0.yaml`; the scanner writes the types of 1.1.0, which 1.2.0 keeps unchanged, and 1.2.0 adds the descriptor types of `producers/descriptors`; 1.0.0, the version published from the proposal, is deprecated), as principal `scan-pilot`. Each link goes from the technical node that holds the statement (graph `technical/<app>`, made by CodeGraph) to a node of `database/<app>` (made by `producers/database`). Neither of those producers can hold these links: a replace of either graph would retire them (VISION 4.3), so they live in a third graph, replaced by this scanner alone.

## Commands

```sh
node producers/data-access/src/main.ts scan [delta.ndjson]    # read the code, resolve both ends through the MCP (reads only), write the delta
node producers/data-access/src/main.ts submit [delta.ndjson]  # open, append in chunks, close, poll, print the diff
node producers/data-access/src/main.ts run [delta.ndjson]     # scan, then submit the file it wrote
```

The delta file is NDJSON: `{"header": SubmissionHeader}`, then one `DeltaItem` per line. `scan` needs the hub, because the technical and database graphs are the scanner's input: both must exist (exit 4 otherwise).

| Variable | Default | Meaning |
|---|---|---|
| `PROFILE` | `pilot` | `pilot` (the pilot's reading, `data_access@1.2.0`) or `java` (section "Java profile", `data_access@1.3.0`; `1.4.0` with Spring Data or a map of parts, section "Spring Data") |
| `CODEBASE` | `/codebase` | repository root; paths are relative to it, as in the technical graph |
| `EXCLUDE_DIRS` | `Bases` (java: `node_modules,target,build,dist`) | comma-separated directories not scanned (the DDL root is the database graph itself): a bare name matches a directory of that name at any depth, and a path with a `/` (`src/test`) matches that run of directories at any depth, like the CodeGraph producer's `SUBMIT_EXCLUDE_DIRS`. `.git`, `.codegraph`, `node_modules`, `.svn`, `.vs`, `target`, `build` and `out` are always skipped at any depth. `SUBMIT_EXCLUDE_DIRS` (the hub's exclusions, `KANOPAI_SUBMIT_EXCLUDE_DIRS` of `config/kanopai.env`, passed by the launcher) is added to it, never instead |
| `SCHEMA_OWNER` | `PILDBA` (java: none) | schema owner; `PILDBA.X` is `X`, another owner is an `external_dependency`; without an owner, any `OWNER.X` is `X` |
| `APP`, `REPO` | `pilot`, `APP` | scope anchors; graph `data_access/<APP>` |
| `TECHNICAL_GRAPH` | `technical/<APP>` | graph the sources are resolved in |
| `DATABASE_GRAPH` | the database graphs of `application:<APP>` (`list_graphs`), else `database/<APP>` | comma-separated list: the graphs the targets are resolved in, searched in that order (one graph per schema, `database/<app>-<schema>`) |
| `PROCEDURE_BASE_CLASSES` | `org.springframework.jdbc.object.StoredProcedure` | java profile: comma-separated classes (fully qualified or simple names) whose direct subclasses call the procedure they name, see "Procedure classes" |
| `PROCEDURE_NAME_METHODS` | `getProcedureName` | java profile: comma-separated method names whose override returns the procedure name (a literal, a constant of the class, a concatenation), see "Procedure classes" |
| `HIBERNATE_CONFIGS` | none | java profile: `<cfg path>=<database graph>,...` (path relative to `CODEBASE`): the mapping resources a Hibernate cfg file lists belong to that graph, see "Hibernate cfg files" |
| `JPA_GRAPH` | none (every database graph is searched) | java profile: the one database graph the JPA entities are resolved in, for those no persistence unit of `JPA_UNITS` takes |
| `JPA_UNITS` | none | java profile: `<unit name>=<database graph>,...`: the entities a persistence unit lists or scans are resolved in that graph, see "Persistence units" |
| `PROC_BRIDGE` | `1` | pilot profile: `0` leaves out the `.pc` files and the headers that only declare their functions, like the same switch of `producers/codegraph` |
| `CPP_TABLE_METHODS`, `CPP_ACCESS_BASES`, `CPP_STATIC_USE_MACRO`, `CPP_ACCESS_OPERATIONS`, `CPP_SEARCH_METHODS` | see "C++ access classes" | pilot profile: the conventions of the C++ access classes |
| `WORKDIR`, `DELTA_FILE` | OS temp dir, `WORKDIR/data-access-<APP>.ndjson` | where the delta is written |
| `KANOPAI_MCP_URL`, `KANOPAI_API_KEY` | `http://localhost:3000/mcp`, none | MCP endpoint and key (`dev-scan-key` in the dev compose) |
| `CHUNK_SIZE`, `ON_BEHALF_OF`, `ANCHOR_WAIT_SECONDS`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS` | 5000, none, 600, 3600, 5 | as in the other producers |

Exit codes: `0` scanned or applied, `3` pending_review, `4` a graph, the codebase or the delta file is missing, `5` anchors missing, `1` anything else.

**The descriptor producer writes into the same graph.** `producers/descriptors` adds the bindings of the JSON
descriptors (`descriptor`, `descriptor_binding`, `descriptor_declares`) as a pure delta. This scanner's replace
(`replace_scope: "graph"`) retires every element it does not re-state, those included: run
`producers/descriptors` again after every run of this scanner. The first run at `data_access@1.2.0` on a graph of
1.1.0 is a migration, never auto-approved (`ontology_version_change`): a steward reviews it.

## What it reads

| Source | Link | From | Evidence |
|---|---|---|---|
| `EXEC SQL` statements of Pro*C files (`.pc`): relations after `FROM`, `JOIN`, `INTO`, `UPDATE`, `DELETE FROM`, `TABLE.COLUMN`, aliases, `INSERT` and `SET` column lists, unqualified columns of one-relation statements, `PKG.MEMBER(` calls of `EXECUTE` blocks, `SEQ.NEXTVAL` | `embedded_sql`, host `proc` | the function of the technical graph whose lines contain the statement, else the `file` node of the `.pc` (when `technical/<app>` holds the file, see *Pro\*C files* below); otherwise the `unindexed_file` node of the file, with the functions that hold the statements | `code` on the function or file node; shared `scan` (tool) for an `unindexed_file` |
| SQL in string literals of `.pc`, `.cpp`, `.c` and `.java` files (adjacent literals and `+` concatenations joined, raw strings, line splices) | `embedded_sql`, `dynamic: true` for a fragment | the innermost method or function whose lines hold the literal, else the file node | `code` on that node for a whole statement; `inference` for a fragment (no statement opener, a `printf` placeholder, a concatenation, or a text that ends open) |
| `Tab/Tab/CONST_<table>.h`: `LGMAX_<COLUMN>` and `DCMAX_<COLUMN>` | `header_constant` (`max_length`, `other`) | the header's file node | `code`; `inference` when the column is not in the header's table and exactly one other table has it |
| `DB<Table>.h`: `TABLE_<T> "<TABLE>"`, `CLE_<T>` key columns, `enum class NTUPLE_<TABLE>` | `header_constant` (`relation_name`, `key_columns`), `row_mapping` (`ntuple_enum`) | the file node; the enum and each enum member | `code` (Oracle names are case-insensitive, so `branch_iden` is `BRANCH_IDEN`) |
| `Tab/Tab/SI_<table>.h`, `SAI_<table>.h`: the structures `SI_`, `SAI_` and `SC_` of the table | `row_mapping` (`host_struct`) | the struct nodes (CodeGraph makes no node for their fields) | `code` |
| Headers (`.h`, `.hpp`) whose prototypes name functions a Pro*C file defines (`PCbranch.h` declares the `PCBRANCH...` functions of `PCbranch.pc`) | `declares` | the header's file node, to the `unindexed_file` | `code` on the header |
| JPA entities (`@Entity`, `@Embeddable`): `@Table`, `@Column`, `@JoinColumn`, `@SequenceGenerator`, fields without annotation | `row_mapping` (`jpa_entity`) | the class and field nodes | `code`; `inference` for a default table or column name (`defaulted: true`), and for every field of an entity without `@Table` (its table is the default name: `@Entity(name)`, else the class name), embeddables included |

A name the database graph does not hold becomes an `unresolved_object` gap with the name kept (`unresolved_target`; `ambiguity` when several other tables have a column, and when a table, sequence or routine name is defined in two database graphs (the gap names both: `database/a::table:X`, `database/b::table:X`); `external_dependency` for another owner or a database link), and the link to it is a declared gap. A link to a database node that is itself a gap (a column the DDL names but does not define) is not a gap: the constraint `access_targets_resolved_or_gap` counts it. Built-in SQL functions, host variables, pseudo-columns (`ROWID`, `ROWNUM`, ...) and unqualified names that are not columns of the single relation of their statement are counted and ignored, never linked.

**Resolution of the two ends, through the MCP.** Targets: every database node a link can target is read once with `find_elements` (by type, 200 per page) and matched by natural key (`table:X`, `column:T.C`, `procedure:PKG.NAME`, ...); a relation named through a synonym is the synonym, or for a mapping its table. Sources: `get_element` on `file:<path>` and `traverse(contains, out, depth 3)` from it, which gives the symbols of the file with their line ranges; a file that `traverse` truncates (500 elements, nodes and links counted) is read again container by container, then completed with `find_elements` on the methods labelled `<FileStem>::`, and a member it still misses is looked up by its natural key (`field:<path>#<namespace>::<Class>::<field>`). The SQL tokenizer and name scanner are those of `producers/database` (`@kanopai/producer-database/sql`), so that embedded SQL and PL/SQL are read alike.

## Pro*C files

CodeGraph 1.6.2 reads no `.pc` file by itself. `producers/codegraph` can give them technical nodes through its Pro*C bridge (`docs/PROC-BRIEF.md`): the `file` node keeps the `.pc` path (`file:Libraries/LibMstDll/Mstdll/PCbranch.pc`) and the `function` nodes keep the `.pc` line numbers (`function:Libraries/LibMstDll/Mstdll/PCbranch.pc#PCBRANCHUpdate`). The scanner needs no switch for that: for each `.pc` file it asks the technical graph for `file:<path>` and its symbols (the lookup that every other file type uses), and then:

| Technical graph | Source of the `embedded_sql` link | Evidence | `unindexed_file` node |
|---|---|---|---|
| holds the file and a function whose `[start_line, end_line]` contains the statement | that function (the innermost, if several) | `code` on the function, citing `<path>:<line>` | none |
| holds the file, but no function contains the statement (a statement at file level such as `DECLARE CURSOR`, a function the shadow parse missed, a file without functions) | the `file` node of the `.pc` | `code` on the file node | none |
| has no node for the file (bridge off, `PROC_BRIDGE=0`, or the file failed to parse) | the `unindexed_file` node `file:<path>` (same key a technical file node would have) | shared `scan` (tool) | one per file, as before, with its function names |

The line used is the line of the SQL name inside the statement (a multi-line `UPDATE` is held by the function that contains the line that names the table or column), and the cited line is that of the first occurrence read among those merged into the link. A link key is `(type, source, target)`: a link whose source did not change keeps its key from one run to the next, and the links of a `.pc` file that moves from the gap node to its functions are retired by the replace and created again under the new source. The functions of an indexed file are not copied into a `functions` attribute (that attribute is for `unindexed_file` sources only), and a `declares` link is only made to an `unindexed_file`: the technical graph resolves the calls to an indexed function itself.

When `traverse` truncates a `.pc` file (more than about 250 functions), the functions are completed with `find_elements` on the key prefix `function:<path>#` (flat functions, no container to descend into). The header's shared `scan` evidence says how many statements, and in how many files, are still read without a technical node; `scan` prints the same counts (`Pro*C N (M without a technical node)`).

With `PROC_BRIDGE=0` no `.pc` file is read, no header is searched for their prototypes, and `scan` prints how many files were left out.

## C++ access classes

An access class names its table in a method (`std::string GetTable() override { return "BRANCH"; }`) and usually inherits its reads and writes from a template. The code that uses it holds no SQL, so the scanner reads the C++ itself (`src/cpp-model.ts`, a light reader without a compiler; `src/cpp-access.ts`) and links:

| Link | From | To |
|---|---|---|
| `row_mapping`, mechanism `other` | the class node of the access class; its table method when the technical graph has no node for the class | its table |
| `embedded_sql`, host `other`, `dynamic: true` | the method that makes the call (`m_oData.Insert()`), or the file node when the technical graph lacks the method | the table, with `operations` |

The receiver's type comes from fields, locals, parameters, globals, returned objects and casts, across headers. A method the access class writes itself is read in its body: SQL text around the table method, a call to another access, or the table handed to a search (`Rechercher<DBItem>(GetTable(), ...)`) or to a query object (`CQuery oQuery(columns, GetTable(), ...)`). The caller of such a method is linked to the table of the object it calls, which a derived class may replace. An inherited method without a body says its operation by its name. A search that takes the table as an argument is linked to the tables of that argument (a literal, a constant, a buffer filled before the call, a callee that fills it).

| Variable | Default | Meaning |
|---|---|---|
| `CPP_TABLE_METHODS` | `GetTable` | methods that return the table name; a class that has or inherits one is an access class |
| `CPP_ACCESS_BASES` | none | bases of access classes that have no table method (searches and joins) |
| `CPP_STATIC_USE_MACRO` | none | macro that stands for an object of an access class, such as `USE_{class}`; a macro whose `#define` is in the code (`#define X DBBranch oVar; oVar`) needs no setting |
| `CPP_ACCESS_OPERATIONS` | `Select*=select,Exist*=select,Fetch*=select,Lock*=lock,Insert*=insert,Update*=update,Delete*=delete` | operation of an inherited method; the first match wins |
| `CPP_SEARCH_METHODS` | `Search*,Find*,Rechercher*,Count*` | methods that take the table as an argument, and classes whose constructor does (a query object: add its class name, such as `CQuery`) |

The link is a hypothesis (`inference`, the reason in the note) when the object or the table is chosen at run time (one link per candidate), when the table written is a default the caller can replace, when a method is inherited as it is by a class with another table (its own link only: its callers say which table), and when a method passes on a table it receives as an argument (the access class's own table is supposed). A table the schema does not hold is an `unresolved_object` gap. What cannot be read makes no link and is counted by reason (`receiver_type_unknown`, `search_table_not_read`, `own_table_use_not_read`...) in the line `C++ access classes` of `scan`.

Limits: templates are not instantiated, a table kept in a field or a structure is not followed, and the condition of a branch is not evaluated.

## Java profile

`PROFILE=java` is the reading of a Java application (`docs/FIELD-BRIEF.md`, decision 3): the delta declares
`data_access@1.3.0` (`catalog/data_access/1.3.0.yaml`), tool version 0.4.0, and the scanner reads `.java` files and
Hibernate mapping files only (the pilot conventions, Pro*C and the CONST, DB and SI headers, mean nothing there).

| Source | Link | From | Evidence |
|---|---|---|---|
| SQL in Java string literals | `embedded_sql`; host `hibernate` when the literal is passed to `createSQLQuery`, or to `createNativeQuery` in a file that imports `org.hibernate`; `jpa_native` for `createNativeQuery` otherwise; `jdbc` for anything else | the innermost technical method holding the literal | `code` on that method; `inference` for a fragment |
| A stored-procedure call: a JDBC call escape (`{call PKG.PROC(?, ?)}`, `{? = call FN(?)}`) or a `CALL X(` literal | `embedded_sql`, operation `call`, host `jdbc`, to the procedure or function (`unresolved_object` of expected kind routine when the schema has none) | the method | `code` |
| Entity accesses: `createCriteria(X.class)`, `get`, `load`, `save`, `update`, `delete`, `merge`, `persist`, `saveOrUpdate` with `X.class` or `new X(`, typed `createQuery(..., X.class)`, HQL and JPQL strings | `embedded_sql`, host `hibernate`, to the table of the entity (see "Entity accesses") | the innermost technical method holding the call | `code`, the call or the HQL in the note; `inference` for a JPA default table name or an HQL assembled with `+` |
| JPA entities | as the pilot profile (`row_mapping`, `jpa_entity`) | | |
| A Hibernate mapping file (`.hbm.xml`): `<hibernate-mapping package>`, `<class name table>` (subclasses too), `<id>`, `<property>`, `<many-to-one>`, `<key-property>` with `column=` or a nested `<column name>`, an id generator's `sequence` param | a `descriptor` node `file:<path>` (`format: hibernate_mapping`, `objet`, `table`, `classes`, `mappings`); `descriptor_declares` from it to the technical class of each mapped class (`operations`: the mapped property names, sorted); `row_mapping` of mechanism `hibernate_mapping`: the class to its table, each id or property to its column (from the technical field of that name, else from the class), the id to its sequence | the technical class and field nodes | the scanner's shared `tool` evidence (`scan`): a deterministic reading of a configuration file the technical indexer does not read, as the JSON descriptors; `scan_guess` (inference) for a property without a column, mapped by Hibernate's default to the column named like it (`defaulted: true`) |

A table or column the database graph does not hold is an `unresolved_object` gap and the link a declared gap. A mapped
class without a technical node is counted (`hbm_class_without_technical_node`) and skipped: a `row_mapping` starts
from code. `SCHEMA_OWNER` has no default: `OWNER.X` is read as `X` of the schema unless SCHEMA_OWNER names the owner.

Why the pilot profile stays on 1.2.0: `producers/descriptors` writes 1.2.0 deltas into the same graph, and a graph
follows one version; both move to 1.3.0 together, by a reviewed replace (`ontology_version_change`). A graph created by
the Java profile starts at 1.3.0.

### Procedure classes

A class that reaches one of the `PROCEDURE_BASE_CLASSES` (Spring's `StoredProcedure` by default, plus the helper base
classes of the application, which usually extend it themselves) calls the procedure it names. The `extends` chain is
followed through the scanned classes, by simple name, up to five steps: a subclass of a helper that extends the base,
or of a helper of a helper, is a procedure class without being declared in `PROCEDURE_BASE_CLASSES`. The reader
(`src/procedure.ts`) gives a class its name in one of two ways. In the class body, the first literal or constant among
the arguments of `super(...)`, then `setSql(...)`, which wins when both name one (Spring runs it after the constructor).
Or by the override of a method of `PROCEDURE_NAME_METHODS` (`getProcedureName` by default) whose body is a single
`return`: of a literal, of a constant, or of a concatenation (`"PKG_ORDER." + step`). A constant is a `String` field of
the class, else of the file; one defined twice with two values in the file is ambiguous and gives no name. A class that
writes no name takes the one of its nearest ancestor among the scanned classes that does (a helper that returns a default
name), and the evidence is then cited at the class line. The link is the one of a `{call ...}` literal: `embedded_sql`,
operation `call`, host `jdbc`, from the technical class node (the constructor has no node of its own; evidence `code`
cited at the line of the name) to the procedure of the database graph, or to an `unresolved_object` gap of expected kind
routine when the schema does not define it (a standalone `NAME` is matched against standalone procedures and functions,
`PKG.NAME` against the package's members). Nothing new in the ontology: `data_access@1.3.0` already has this link type
for a call.

A concatenation whose first parts are literals gives a prefix, not a name: the scanner looks for the routines of the
database graphs whose name starts with it. One routine is the target of an `inference` link (`dynamic: true`, the note
says the name method returns a concatenation), several are an `ambiguity` gap that lists up to ten of them, none an
`unresolved_target` gap named `PREFIX*`. A concatenation that starts with something that is not a literal gives no name.

Not read, and counted in the header's perimeter statistics: a class whose name is a parameter of its constructor (the
helper base classes themselves, and an abstract intermediate class, see `procedure_class_without_literal_name`), a
constant of another class, a name built at run time, a method with more than a `return`, a class without a technical
node (`procedure_class_without_technical_node`), and a chain longer than five steps.

### Entity accesses

An entity access is a call that reaches an entity without SQL. The reader (`src/entities.ts`, `src/hql.ts`) takes, in a
Java file that mentions a Hibernate session, a JPA entity manager or Spring's Hibernate support (`org.hibernate`,
`javax.persistence`, `Session`, `EntityManager`, `HibernateTemplate`, `getSession(` and the like):

| Call | Entity | Operation of the link |
|---|---|---|
| `createCriteria(X.class)`, `DetachedCriteria.forClass(X.class)`, `get`, `load`, `find`, `getReference`, `loadAll`, `refresh` with `X.class` | `X` | `select` |
| `save`, `persist` with `X.class` or `new X(` | `X` | `insert` |
| `update`, `merge`, `saveOrUpdate` with `X.class` or `new X(` | `X` | `update` |
| `delete`, `remove` with `X.class` or `new X(` | `X` | `delete` |
| `createQuery(..., X.class)`, `createNamedQuery(name, X.class)` | `X` | `select` |
| `createQuery`, `find`, `iterate`, `bulkUpdate` with an HQL or JPQL string (a literal, a concatenation, or a `String` constant of the file) | the entities of the statement | `select`; the entity after `update`, `delete`, `insert into` takes that verb |

An HQL statement names entities in `from A a, B b`, `join B b`, `update A`, `delete from A`, `insert into A`, and
associations in `join a.b`: the entity of the alias `a` is looked up, its mapping gives the entity that property `b`
holds (`many-to-one`, `one-to-one`, `one-to-many` and `many-to-many` of a `.hbm.xml`; `@ManyToOne`, `@OneToOne`,
`@OneToMany`, `@ManyToMany` of a JPA entity, with the type of the field, its generic argument or `targetEntity`), and
that entity's table is linked too. The `from` of `extract(year from d)` and `trim(both from x)` is skipped.

The entity is resolved to its table through the mapping the scanner already reads: the `<class table>` of a `.hbm.xml`
(a plain `<subclass>` takes its parent's table), or the `@Table` of a JPA entity (its default name is a guess, so the
link is `inference`). The graph is that of the mapping: the cfg file's for a Hibernate mapping (`HIBERNATE_CONFIGS`), the
persistence unit's for a JPA entity (`JPA_UNITS`, then `JPA_GRAPH`). An entity name that two mapped classes share is
told apart by the file's imports and package, else an `ambiguity` gap that names both. An entity no mapping covers is an
`unresolved_object` of expected kind relation, named as written in the code (`Invoice`), with a link that is a declared
gap: the code uses it as an entity, and nothing says which table it is.

The link is `embedded_sql`, host `hibernate`, from the innermost technical method that holds the call, one link per
method and table (`operations` merges a read and a write). The catalog has no attribute for "read or write" or for the
statement, so `operations` says it (`select` for a read; `insert`, `update` or `delete` for a write) and the evidence's
`note` holds the call (`statement: session.get(Customer.class, id)`) or the HQL, up to 240 characters. An HQL
statement assembled with `+` is read from its literal parts and is `dynamic: true`, `inference`.

Not read: a call on an entity held in a variable (`session.update(c)`; the type is not inferred), HQL kept in a constant
of another class or built at run time, named queries (`@NamedQuery`, `getNamedQuery`), `<sql-query>` elements, the
implicit joins of a path (`o.customer.name`), Criteria restrictions on association paths. The class literals of
`String`, boxed numbers, collections, `Date` and anything imported from `java.*`, `javax.*` (but `javax.persistence`),
`org.hibernate` or `org.springframework` are never taken for entities. A `get(X.class)` on a map in a file that mentions
a session would show as a gap for `X`.

### Persistence units

`JPA_UNITS=<unit name>=<database graph>,...` reads the `META-INF/persistence.xml` files of the codebase and gives the
entities of each named unit to its graph (the column and table links of the entity's own mapping included). A unit takes
the entities it lists in `<class>`, and, unless it says `<exclude-unlisted-classes>true`, those under its module: the
directory of the `META-INF`, with `src/main/resources` and the like dropped (the nearest unit wins). An entity no
named unit takes is resolved as before (`JPA_GRAPH`, else every graph). The data source of a unit is wired by Spring in
the field, not in the file, so nothing is read from it. A unit of a persistence.xml that `JPA_UNITS` does not name, and a
name in `JPA_UNITS` that no persistence.xml holds, are warnings; an entity listed by units of two graphs stays in the
first with a warning; a graph that is not among the database graphs searched stops the scan.

### Hibernate cfg files

A field application can have several `hibernate*.cfg.xml`, one per database, that list their mapping resources
(`<mapping resource="a/B.hbm.xml"/>`) out of a single mappings directory. With `HIBERNATE_CONFIGS` the scanner reads
each cfg file, finds the `.hbm.xml` of the codebase whose path ends with the listed resource, and resolves the tables,
columns and sequences of that mapping in the graph given for the cfg file only (not in the other graphs: a mapping given
to the wrong graph shows up as gaps). A mapping that no cfg lists is resolved in the first database graph searched, with
a `warning:` line (printed by `scan` and kept in `stats.warnings`); a mapping two cfg files give to two graphs stays in
the first one, with a warning; a cfg that lists a resource the codebase does not hold gets a warning too. A graph that is
not among the database graphs searched, or a cfg file that does not exist, stops the scan before anything is read.
Without `HIBERNATE_CONFIGS` every mapping is resolved in all the graphs, as before. `<mapping class="...">` elements
(annotated classes) are not read; JPA entities follow `JPA_GRAPH`.

Limits of the Java profile: named queries, the `<sql-query>` elements of the mappings, entities held in variables,
MyBatis and iBATIS mappers and SQL built from constants of other classes are not read (the header's perimeter lists
them); a stored procedure called through Spring's `SimpleJdbcCall` is not recognized.

### Spring Data

With `PROFILE=java` the scanner also reads Spring Data repositories (`src/spring-data.ts`): an interface that extends a
Spring Data base (`Repository`, `CrudRepository`, `JpaRepository`, the paging and list variants) directly or through a
base interface of the code. Its entity (the first type argument) is resolved through the mappings already read
(`@Entity`, `@Table`, `.hbm.xml`), and the delta gets:

| Source | Link | To |
|---|---|---|
| the repository interface | `manages_entity` | the technical class of its entity |
| a method it declares: a derived query (`findByAccountId`, `deleteByOrderId`...) or a CRUD method, its operation from the verb | `embedded_sql`, host `spring_data` | the entity's table |
| a `@Query` method | `embedded_sql`, host `jpql`, or `jpa_native` with `nativeQuery = true` | the tables of the statement |
| a method of the code that calls a method the repository inherits (`save`, `findById`...: the technical graph has no node for it) | `calls_repository`, operations from the method's name; a hypothesis when the variable's type is guessed from its name | the repository interface |

Not read: Specifications, Querydsl, Query by Example, custom repository fragments, a repository held in a variable of
another type, and MongoDB repositories (documents are no tables). Without a database graph every table is an
`unresolved_object` gap that keeps its name, which the chain still reaches.

The delta is written in `data_access@1.4.0` only when it needs it: a Spring Data repository was read, or the launcher
gave the map of the parts of a shared repository (`APPLICATION_PATHS`: 1.4.0 carries `application` on each element).
A Java code base without either keeps exactly its `1.3.0` delta: writing 1.4.0 without Spring Data is not needed, and
has no switch. A graph that exists in 1.3.0 and gets a 1.4.0 delta moves by a replace a person reviews
(`ontology_version_change`).

## Tests

`pnpm test:unit` runs the readers and the whole scan on a synthetic codebase in the pilot formats (`test/fixture.ts`), checks the delta with the kernel's own validation and endpoint rules against `catalog/data_access/1.2.0.yaml`, and drives the CLI against a fake MCP server; `test/proc-indexed.test.ts` covers the Pro*C cases (function found, fallback to the file node, file not indexed) with an in-memory technical lookup, and the completion of a truncated `.pc` file with a fake MCP client. Measurements: `docs/measurements/pilot-database.md`, section 3.

`test/cpp-access.test.ts` covers the C++ access classes on synthetic code: the receiver's type, the operations, the table of a search, the methods that hand their own table over, the settings, the delta with and without class nodes, and `PROC_BRIDGE=0`.

`test/multi-graph.test.ts` loads both schemas of the toy application (`db/schema.sql` as `database/toyapp`, `db-audit/schema.sql` as `database/toyapp-audit`): the `embedded_sql` link of `OrderDao.audit` to `ORDER_AUDIT` is a gap with one schema and resolves to `database/toyapp-audit` with both, and a name defined in two graphs is an `ambiguity` gap. `test/cli.test.ts` covers the discovery of the application's graphs and a `DATABASE_GRAPH` list through the fake MCP.

`test/field-profile.test.ts` covers the field configuration: the three variables, the procedure-class reader, the toy application read with both schemas (each mapping in the graph of its cfg file, a mapping listed nowhere, the procedure subclasses with and without the helper base class), the entities of `JPA_GRAPH`, and the kernel's validation of that delta.

`test/entity-access.test.ts` covers the field adaptation of the second round: the HQL reader, the entity access reader (class literals, instances, HQL strings, constants, the classes that are never entities), the mapping readers it relies on (associations, subclasses, persistence units), the toy application read with both schemas (a criteria, a class literal, an HQL string and a new instance with their tables, the writes, an entity no mapping covers, the persistence unit `audit` and `JPA_UNITS`), and small codebases written to a temporary directory (`test/synthetic.ts`) for joins through associations, two entities of the same name, typed and named queries, and units that scan or list entities. The procedure names through `PROCEDURE_NAME_METHODS` and through the intermediate `OrderProcedureBase` of the toy are in `test/field-profile.test.ts`.

`test/java-profile.test.ts` runs the Java profile on the toy application `fixtures/toy-webapp` (its technical graph from `producers/web-ui/test/toy-technical.ts`, its database graph from `test/toy-database.ts`, written after `db/schema.sql`), asserts the descriptors, mappings, procedure call and hosts, and checks the delta with the kernel against `catalog/data_access/1.3.0.yaml`.
