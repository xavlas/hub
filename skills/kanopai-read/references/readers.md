# The shipped readers: what each reads, does not read, and leaves as a gap

Open this file to choose a reader for a source, to set it, or to explain a row of `view:unread_material`. Each reader
is in `app/producers/<name>/`; its README holds the full table of variables and its usage line the commands. The
launcher runs it: `kanopai producer <name> parse|scan|run` (the code reader: `kanopai index`, `kanopai submit`).
Every reader replaces its own graph as a whole and keeps what other principals contributed to it.

## 1. By reader

| Reader, graph | Reads | Does not read (no node, or a counted line of its perimeter) | Variables worth knowing |
|---|---|---|---|
| Code, CodeGraph 1.6.2 (`kanopai index`, `kanopai submit`), `technical` | about 30 languages by extension (Java, TypeScript, JavaScript, Python, Go, C#, C, C++, PHP, Ruby, Kotlin, Swift, Rust, COBOL...): files, symbols, calls, imports, inheritance; with the map of parts, the part of each element and the cut of links between parts that do not depend on each other | languages without a grammar (Groovy), templating languages, embedded SQL dialects, generator inputs, 4GL; files over 1 MB (`unsupported_format` on the file) and unparsable ones (`parse_failure`); calls by reflection, injection by configuration, names built from strings (unresolved references); XML and properties are file nodes without content. A language with no grammar leaves **no node and no gap**: count by extension | `KANOPAI_SUBMIT_EXCLUDE_DIRS` (in the terminal or the env file; every reader adds it to its own `EXCLUDE_DIRS`), `REUSE_INDEX`, `--adopt` (`ADOPT_INDEX`: an index built where the build ran, with generated classes), `PROC_BRIDGE` (Pro*C, on by default), `CODEGRAPH_PARSE_WORKERS` |
| `database`, `database/<app>-<schema>` | DDL scripts, Oracle dialect (tables, views, sequences, indexes, synonyms, types, triggers, packages, procedures, `DBMS_SCHEDULER` jobs) and T-SQL release scripts | other dialects (PostgreSQL, MySQL), a live catalog, migrations of an ORM, document stores; T-SQL triggers | `SCHEMA_DIR`, `SCHEMA_OWNER`, `DIALECT`, `SCHEMA_PATTERN(S)`, `DATABASE_GRAPH` (one per schema) |
| `data-access`, `data_access` | SQL in string literals and `EXEC SQL`; with `PROFILE=java`: Hibernate mappings and cfg, HQL and JPQL in calls, JPA entities and persistence units, `StoredProcedure` classes, Spring Data repositories (`manages_entity`, derived queries and `@Query` to the entity's table, `calls_repository` from the callers of inherited methods) | annotations' SQL (`@NamedQuery`), MyBatis and iBATIS mappers, `SimpleJdbcCall`, Specifications, Querydsl, Query by Example, custom repository fragments, MongoDB, non-Java data access; an access through a variable whose type the file does not say (a guess, hypothesis); without a database graph every table is an `unresolved_object` gap that keeps its name | `PROFILE`, `JPA_UNITS`, `JPA_GRAPH`, `HIBERNATE_CONFIGS`, `PROCEDURE_BASE_CLASSES`, `DATABASE_GRAPH` |
| `web-ui`, `web_ui` | JSP, FreeMarker, Velocity, `.vue` templates and their links; `web.xml` servlets and dispatch parameters; Spring MVC; JAX-RS and JAX-WS mounted by CXF; OpenAPI contracts; with `REMOTE_GRAPHS`, HTTP calls of Java and JS/TS code matched to entry points; Spring Cloud Gateway routes in YAML or properties (`gateway_route`, `routes_to`); a host helper recognised by its body (`return "http://" + name;`) | plain `.html` pages and their scripts, Angular and React component templates, Struts, JSF, Tiles, other stacks' routes (Python, Node, .NET, Go, Kotlin); gateways other than Spring Cloud Gateway in YAML (nginx, Kong, Istio, ingresses, Zuul, routes built in code or kept in a database: counted as `gateway_<kind>_not_read`); a URL with no readable path; a helper that builds the URL otherwise | `EXCLUDE_DIRS` (`src/test` by default), `WEBAPP_DIRS`, `TEMPLATE_ROOTS`, `VIEW_RESOLVERS`, `RENDER_TAGS`, `TEMPLATE_FALLBACK_SUFFIX`, `EXTERNAL_TEMPLATE_ROOTS`, `DISPATCH_PARAMETERS`, `CXF_SERVLETS`, `OPENAPI_CONTRACTS`, `JS_LIBRARY_DIRS`, `REMOTE_GRAPHS`, `ONTOLOGY` |
| `batch`, `batch` | start points: `@Scheduled`, Quartz (XML, `QuartzJobBean`), Spring task XML, crontab files, Kubernetes `CronJob`, `@RabbitListener`, `@KafkaListener`, `@JmsListener`, `CommandLineRunner`, `ApplicationRunner`, scripts that start a class, `main`, jobs kept as data records; channels (queue, topic, exchange) with `listens_to` and `publishes_to` from the Rabbit, Kafka and JMS templates | Spring Batch job definitions, Kafka or JMS consumer loops outside a listener annotation, AMQP bindings declared as beans, Quartz triggers built in code or kept in a database (a start with a gap), brokers and schedulers configured outside the repository, Kotlin, Groovy, Scala, test code; a channel name computed at run time is a gap with its name | `EXCLUDE_DIRS` (`src/test` by default), `SERVICE_GRAPHS` |
| `transaction-engine`, `transaction_engine` | an engine of transactions, steps, checks and actions declared in Spring XML `<beans>`, with a JSON profile saying which bean is what | engines declared by annotations or `@Configuration`, a transaction chosen at run time, any other engine format | `TX_PROFILE` |
| `elevation chain`, `chain` | derived, never from the code: from each HTTP entry point, technical route or batch start point, the tables its code reaches, through Spring Data, interfaces, gateway routes, a queue to its consumer, and `calls_remote` to another repository's chain | what the graphs above lack; a table without DDL is reached by name | `REMOTE_GRAPHS`, `BATCH_GRAPH`, `ASSERTED_ONLY` |

Agent-written graphs (`functional`, `process`) have no reader: they are paid in tokens (`kanopai-write`).

**Services of an engine.** No shipped reader writes the services of a home-made or framework engine declared outside
Spring XML (a service definition file in XML, a table of services): a job declared as data names its service, and
the chain stops at that job (`not_read` in the chain's report) until a small reader writes them as `transaction`
nodes of a `transaction_engine` graph: per service its name (the key the jobs use, `transaction:<name>`), its engine,
and a `code_implements` from its Java class (`class_name`) with the method it runs (`method`, and `method_key`, the
method's key in the code graph: the chain starts there; without it, at the whole class, as a hypothesis). Then run
batch with `SERVICE_GRAPHS` naming that graph, and the chain again.

## 2. By technology id

The ids are the survey's (`kanopai-survey/references/kanopai-reads.md`): its verdict per id is the default below.
`read_as_is`: the reader takes it with its defaults; `read_with_setting`: once a variable is set; `needs_new_reader`:
a small reader or a delta written on site; `not_useful`: reading it brings nothing the hub uses.

| Id | Verdict | Reader and setting |
|---|---|---|
| `java`, `kotlin`, `scala`, `typescript`, `javascript`, `python`, `go`, `csharp`, `c`, `cpp`, `php`, `ruby`, `rust`, `swift`, `cobol`, `proc` | read_as_is | code reader; structure only. Kotlin: a field note found files missing with no gap, check on a sample |
| `groovy`, `jcl` | needs_new_reader | no grammar in CodeGraph |
| `spring-mvc`, `jax-rs`, `jax-ws`, `servlet` | read_as_is | web-ui |
| `servlet-dispatch`, `cxf`, `openapi` | read_with_setting | web-ui: `DISPATCH_PARAMETERS`, `CXF_SERVLETS`, `OPENAPI_CONTRACTS` |
| `spring-boot` | not_useful | packaging; see `spring-mvc`, `spring-data`, `spring-scheduling`, `jpa` |
| `jsp`, `freemarker`, `velocity`, `vue` | read_as_is | web-ui |
| `html-pages` | needs_new_reader | plain pages and their inline scripts |
| `gateway-routes` | read_as_is | web-ui: Spring Cloud Gateway routes in YAML or properties |
| `gateway-other` | needs_new_reader | nginx, Kong, Istio, ingresses, Zuul, routes built in code: counted, not read |
| `angular`, `react`, `struts`, `jsf` | needs_new_reader | their HTTP calls are under `http-client` |
| `http-client` | read_with_setting | web-ui: `REMOTE_GRAPHS`; a host helper whose whole body is `return "<scheme>://" + name;` is read, one that builds the whole URL otherwise needs a delta |
| `feign` | read_with_setting | web-ui: `REMOTE_GRAPHS` |
| `jdbc` | read_as_is | data-access |
| `hibernate`, `jpa` | read_with_setting | data-access: `PROFILE=java`, `JPA_UNITS`, `HIBERNATE_CONFIGS` |
| `spring-data` | read_with_setting | data-access: `PROFILE=java`; without DDL the table is a name only |
| `mybatis`, `mongodb` | needs_new_reader | |
| `oracle-ddl` | read_as_is | database |
| `tsql-ddl` | read_with_setting | database: `DIALECT=tsql` |
| `postgresql-ddl`, `mysql-ddl` | needs_new_reader | |
| `orm-schema` | not_useful | the tables come from the entities; the chain reaches them by name |
| `messaging-rabbitmq`, `messaging-kafka`, `messaging-jms` | read_as_is | batch: listener annotations and templates |
| `messaging-cloud` | needs_new_reader | cloud queues are not read |
| `spring-scheduling`, `quartz`, `cron` | read_as_is | batch; a Quartz trigger built in code or kept in a database is a gap |
| `spring-batch` | needs_new_reader | a job started by a runner or a schedule is read through that start |
| `grpc`, `thrift` | needs_new_reader | |
| `python-web`, `python-data`, `node-web`, `node-data`, `dotnet-web`, `dotnet-data`, `go-web`, `go-data` | needs_new_reader | |
| `engine:<generic name>` | needs_new_reader | a Spring XML engine of `<beans>` is read_with_setting: transaction-engine, `TX_PROFILE` |
| `docker`, `compose`, `kubernetes`, `helm`, `ci` | not_useful | a Kubernetes `CronJob` is read by batch |

## 3. A row of `view:unread_material`, and what reads it

| Row (graph, kind, gap reason) | Meaning | What reads it |
|---|---|---|
| technical, `unresolved_reference`, `external_dependency` | a name no file of the repository declares: libraries, the language's runtime | nothing: not a gap to fill, never offered as work |
| technical, `unresolved_reference`, `unresolved_target` | a name the repository declares too, the index could not tell which one | read the `examples` first: a library method of the same name (`equals`, `append`) is noise; the rest are calls the index could not pin: they hide callers, no variable closes them |
| technical, `file`, `parse_failure` | CodeGraph could not parse it | nothing: check it is not generated or truncated; a few files are noise |
| technical, `file`, `unsupported_format` | over the 1 MB limit | nothing: exclude or accept; the count says if it matters |
| `perimeter.excludes` of technical names an extension | no grammar | a bridge or a reader (SKILL.md, the ladder) |
| data_access, `unindexed_file` | statements read in a file CodeGraph has no node for | a bridge for that extension (as `PROC_BRIDGE` for Pro*C) |
| web_ui, `unresolved_reference`, `external_dependency` on a template | a template root outside the repository | `EXTERNAL_TEMPLATE_ROOTS`, and the roots from the delivery |
| web_ui, `unresolved_target` on a template | a custom tag, suffix or fallback the reader does not know | `RENDER_TAGS`, `TEMPLATE_FALLBACK_SUFFIX`, `TEMPLATE_ROOTS`, `VIEW_RESOLVERS` |
| web_ui, `unresolved_target` on a URL | a call no entry point serves, or a URL built at run time | the called part's graph in `REMOTE_GRAPHS`; else a gap to keep |
| web_ui, `gateway_<kind>_not_read` in the perimeter | a gateway format not read | a small reader of that format |
| data_access, `unresolved_object` | a table, column or routine no DDL defines | DDL in Oracle or T-SQL (`database`), `PROCEDURE_BASE_CLASSES`; DDL in another dialect needs a reader first; `view:tables_without_ddl` names them |
| batch, `unresolved_reference` on a channel or schedule | a name computed at run time or kept outside the repository | a person who knows it (workshop), or the configuration from the delivery |
| transaction_engine, `unresolved_reference` on a class | the class is not in the code graph | `--adopt` with an index built after the build, or `TX_PROFILE` |
| any, `ambiguity` | several candidates | no reader: a question for a person |
