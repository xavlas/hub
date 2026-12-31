# What KanopAI reads, and what an installation costs

Open this file when you write the verdicts and the estimate of the report. It describes **KanopAI v0.27 (December
2026)**, which adds to v0.26 the reads of Spring Data repositories, message queues, scheduled jobs and other starts,
gateway routes and home-made address helpers. If the consultant runs a later version, say in the report that the
verdicts come from v0.27 and may be out of date.

## 1. KanopAI in a few lines

KanopAI is a hub that holds what is known about a client's applications as graphs: the code, the screens and entry
points, the data access, the database, the configuration-driven engines, then the business rules and processes. Graphs
are filled by **readers** (deterministic programs, no AI, no tokens) and by agents. Every element carries its evidence;
what a reader cannot settle becomes a **gap**, never a guess. Applications are declared in the hub; the code is read
repository by repository. A repository shared by several applications is read once, and each element carries the
application its file belongs to, from the paths of `applications.json`: so a file belongs to one application only
(section 5 of the skill). Links between applications (who calls whom, who sends to which queue) are what
lets the hub group and navigate them.

A reader is **adapted** by a setting (a variable: a folder, a list of names) or extended by a small new reader or a
delta (a few dozen to a few hundred lines). Adapting is paid in workflow hours; reading is paid in seconds.

## 2. Readers in v0.27, per technology

| Reader | Reads | Settings that matter | Does not read |
|---|---|---|---|
| Code (CodeGraph 1.6.2, tree-sitter) | About 30 languages by file extension: Java, TypeScript, JavaScript, Python, Go, Rust, C#, C, C++, PHP, Ruby, Swift, Kotlin, Scala, Dart, Vue, COBOL and others. Files, classes, functions, methods, calls, imports, inheritance. | excluded folders (applied when the index is submitted to the hub); files over 1 MB are skipped by the code reader | embedded SQL dialects, templating languages, code-generator inputs, 4GL and report languages, binaries, generated code absent from disk; calls by reflection, by configuration-driven injection, through a message bus or by names built from strings (gaps or absent). Groovy has no grammar: not read. Kotlin has a grammar, but a field note found `.kt` files and scripts missing with no gap: check on a sample before promising it. COBOL has a grammar (`.cbl .cob .cpy`; checked in the 1.6.0 copy of the code reader, check 1.6.2 on a sample); JCL is not read |
| Embedded SQL bridge | Pro*C (`.pc`) made readable for the code reader | on by default | other preprocessors (a bridge is the pattern to copy, a new reader) |
| Database | DDL scripts (`.sql`, `.tab`, `.trg`, `.pks`, `.pkb` and similar), Oracle dialect: tables, views, materialized views, sequences, indexes, synonyms, types, triggers, procedures, functions, packages, grants, `DBMS_SCHEDULER` jobs. Dialect `tsql` (Sybase ASE, SQL Server): release scripts in order, tables, indexes, views, synonyms, procedures and functions (parameters and names in the body) | schema folder, schema owner, dialect (only `oracle` and `tsql` exist) | T-SQL triggers (skipped); MySQL, PostgreSQL and other dialects (new reader); a live database catalog (needs a small reader with read-only queries); a model kept in another form (entity XML, migrations as code); document databases such as MongoDB (no reader, no graph) |
| Data access, profile `java` | `.java` and `.hbm.xml`: SQL in string literals (Hibernate, JPA native, JDBC), JDBC procedure calls, Spring `StoredProcedure` classes, entity accesses on a Hibernate session or a JPA entity manager (criteria, get/load/save/merge/persist, HQL and JPQL in a call), JPA `@Entity` classes (read as mappings to tables), `persistence.xml`, `hibernate*.cfg.xml`; Spring Data repositories (`CrudRepository`, `JpaRepository` and the like, directly or through a base interface of the code): the entity each manages, derived queries (`findByName`) and `@Query` to the entity's table, and the callers of the repository, inherited methods (`save`, `findById`) included. Without DDL (a schema generated at start), the table is known by its name only, and the path from a service still reaches it | persistence units, Hibernate configurations, procedure base classes, schema owner, excluded folders | any SQL or query in an annotation (`@NamedQuery`, `@NamedNativeQuery`, Spring Data `@Query`), `<sql-query>`, MyBatis and iBATIS mappers (CodeGraph sees the mapper XML, KanopAI links nothing to tables), SQL built from constants of other classes or at run time, `SimpleJdbcCall`; Spring Data Specifications, Querydsl, Query by Example and custom repository fragments; MongoDB (`@Document`, templates, Mongo repositories): nothing read; Kotlin and Groovy sources; any non-Java data access (Python ORMs, Entity Framework, Go, Node) |
| Data access, other profile | SQL in `EXEC SQL` and string literals of `.pc`, `.c`, `.cpp`, `.java` | | as above |
| Web screens and entry points | Templates `.jsp .jspf .jspx .tag .tagx`, FreeMarker `.ftl .ftlh`, Velocity `.vm .vt`, `.vue`; `web.xml` servlets and dispatch by request parameter; Spring `@Controller`/`@RestController` mappings (Java only); JAX-RS (`@Path`) and JAX-WS (`@WebService`), mounted on a CXF servlet of `web.xml` when there is one, else at the root (counted); CXF endpoints in Spring XML; OpenAPI/Swagger contracts. Links between screens: includes, forwards, form submits, AJAX calls (`$.ajax`, `fetch`, `axios`). Spring Cloud Gateway routes declared in YAML or properties: each path pattern is an entry point linked to the entry points of the application it routes to (a rewrite filter makes the link a guess) | webapp folders, template roots, view resolvers, dispatch parameter names, CXF servlets, contract files | plain `.html` pages: not templates, so their inline `<script>` (`$.ajax`, `fetch`) is not read and a `.js` file they load is counted as a script no page includes; Angular and React component templates (`.html` of components, `.tsx`, `.jsx`); Struts, JSF and Tiles configurations, servlet filters, redirects returned by controllers; server routes of Python, Go, Node (Express, Flask, FastAPI...), .NET controllers, Kotlin or Groovy controllers; non-literal `@Path`, sub-resource locators; gateways other than Spring Cloud Gateway in configuration (nginx, Kong, Istio, Kubernetes ingresses, Zuul) and routes built in Java or kept in a database: counted, not read |
| HTTP calls between applications | Java files only: RestTemplate (`getForObject`, `postForObject`, `exchange`; `put` and `delete` only on a receiver named like a rest client, template or client), WebClient, `java.net.http`, Apache HttpClient (`new HttpGet`...), OkHttp, Feign (`@FeignClient` with a verb mapping). `.js .mjs .cjs .jsx .ts .tsx` files (not `.vue`): `fetch`, `axios.get...`, Angular `http`/`httpClient` calls. Base URLs resolved from `@Value`, `getProperty`, `.properties`, `.yml`, `.env`, `environment.ts`. A call is matched by verb and path to the entry points of the other applications | on request, given the other applications' graphs (the matching target graphs) | calls from Python, Go, C#, Kotlin; a URL from a method call (a registry lookup, a method returning a constant): when the path is written as a literal after it the path is still matched and the link is a guess. A home-made helper whose whole body is `return "http://" + name;` is recognised by its body: called with an application's name, it gives the host, and the call is matched among that application's entry points only, not a guess. A helper that builds the whole URL otherwise is not read (counted as not read); a call whose path is not matched stays a gap, never a guess |
| Start points and queues (batch) | Java: `@Scheduled`, Quartz (XML, `QuartzJobBean`), Spring task XML, `@RabbitListener`, `@KafkaListener`, `@JmsListener`, `CommandLineRunner`, `ApplicationRunner`, `main` methods, and the queues, topics and exchanges with who sends (Rabbit, Kafka and JMS templates) and who listens; crontab files, Kubernetes `CronJob` manifests, shell and Windows scripts that start a class, jobs kept as data records of an application's own scheduler (one format read; check on a sample). A queue then links the sender to its consumer, and the chain from a start to its tables is computed like that of a screen | excluded folders (test code is left out by default) | Spring Batch job definitions; Kafka or JMS consumer loops outside a listener annotation; AMQP bindings declared as beans; Quartz triggers built in code or kept in a database (the start is read, its schedule is a gap); cloud queues (SQS, Pub/Sub, Service Bus); Kotlin, Groovy and Scala sources; brokers and schedulers configured outside the repository; a queue name computed at run time is a gap that keeps it |
| Transaction engine (configuration-driven) | Spring XML `<beans>` files that describe transactions, steps, checks and actions, with a profile (JSON) that says which bean is what | the profile (written per client) | engines defined by annotations or `@Configuration` (only `.xml` files whose root is `<beans>` and `.java` classes are read), a transaction chosen at run time. Any other engine (rules in XML, workflow definitions, service definitions in XML) needs a new reader (one was written on site for a public ERP; its time is not measured) |
| Agent-written graphs | Business rules, journeys and processes, written by an agent from code and documents; a later step adds code evidence to their links | | not a reader: paid in tokens (section 4) |

**Nothing reads** in v0.27: cloud queues, Spring Batch job definitions, container and deployment files (Dockerfile,
compose, Kubernetes, Helm, CI) except a Kubernetes `CronJob`, gRPC and Thrift contracts, JCL, document databases, .NET
projects beyond the code reader's parse, gateways other than Spring Cloud Gateway.

## 3. Technologies: stable ids and default verdicts

Four verdicts: **read as is** (a reader takes it with its defaults), **read with a setting** (once a variable is set),
**needs a new reader** (a small reader or a delta written on site), **not useful** (reading it brings nothing the
mission needs). Use the ids below as they are, with their default verdict; change a verdict only with a file that
shows why, and say it. Create an id only for what the list does not hold, in the same style. A technology line is what
changes the reading; a utility library (logging, Lombok, a JSON mapper) is not one.

| Id | Default verdict | Note |
|---|---|---|
| `java`, `kotlin`, `scala`, `typescript`, `javascript`, `python`, `go`, `csharp`, `c`, `cpp`, `php`, `ruby`, `rust`, `swift`, `cobol`, `proc` | read as is | structure only: files, classes, calls; not routes, data access or screens. Kotlin: check on a sample |
| `groovy`, `jcl` | needs a new reader | |
| `spring-mvc`, `jax-rs`, `jax-ws`, `servlet` | read as is | routes and entry points of Java code |
| `servlet-dispatch`, `cxf`, `openapi` | read with a setting | |
| `spring-boot` | not useful | packaging; what it brings is under `spring-mvc`, `spring-data`, `spring-scheduling`, `jpa` |
| `jsp`, `freemarker`, `velocity`, `vue` | read as is | screens |
| `html-pages` | needs a new reader | plain pages and their inline scripts are not read (small delta: treat `.html` as a template); pages that load a framework are `html-pages` whatever the framework |
| `gateway-routes` | read as is | Spring Cloud Gateway routes in YAML or properties: each route linked to the application it routes to; a filter that rewrites the path makes the link a guess |
| `gateway-other` | needs a new reader | another gateway's routes (nginx, Kong, Istio, ingresses, Zuul, routes built in code or kept in a database): counted, not read; lost: the path from the front to the service |
| `angular`, `react`, `struts`, `jsf` | needs a new reader | their HTTP calls are under `http-client` |
| `http-client` | read with a setting | Java and JS/TS clients, matched to the other applications' entry points. A home-made helper whose whole body is `"http://" + name` is recognised by its body and gives the host: the call is matched among that application's entry points, not a guess. A helper that gives only the host with the path as a literal after it is read when its name holds `url`, `base`, `host`, `api`, `endpoint`, `server`, `service`, `gateway` or `backend`: path matched, host unknown, the link is a guess. A helper that builds the whole URL otherwise needs a small delta |
| `feign` | read with a setting | |
| `jdbc` | read as is | SQL in string literals |
| `hibernate`, `jpa` | read with a setting | entities mapped to tables, session and entity manager accesses |
| `spring-data` | read with a setting | the Java profile of the data access reader: repositories, derived queries and `@Query`, and their callers, down to the entity's table; Specifications, Querydsl, Query by Example and custom fragments are not read; Mongo repositories are under `mongodb` |
| `mybatis`, `mongodb` | needs a new reader | |
| `oracle-ddl` | read as is | |
| `tsql-ddl` | read with a setting | |
| `postgresql-ddl`, `mysql-ddl` | needs a new reader | |
| `orm-schema` | not useful | a schema created by the ORM with no DDL: the tables come from the entities through `jpa`, `hibernate` or `spring-data`, by name only (no columns, no constraints); no database reader is needed |
| `messaging-kafka`, `messaging-jms`, `messaging-rabbitmq` | read as is | Spring listener annotations and templates: queues, senders and consumers; a consumer loop outside a listener annotation, or bindings declared as beans, are not read |
| `messaging-cloud` | needs a new reader | cloud queues (SQS, Pub/Sub, Service Bus) |
| `spring-scheduling`, `quartz`, `cron` | read as is | start points of the batch reader; a Quartz trigger built in code or kept in a database leaves its schedule as a gap; a Kubernetes `CronJob` and crontab files are read too |
| `spring-batch` | needs a new reader | Spring Batch job definitions; a job started by a runner or a schedule is read through that start |
| `grpc`, `thrift` | needs a new reader | |
| `python-web`, `python-data`, `node-web`, `node-data`, `dotnet-web`, `dotnet-data`, `go-web`, `go-data` | needs a new reader | routes and data access of these stacks |
| `engine:<generic name>` | needs a new reader | a home-made or configuration-driven engine: one id per runtime that interprets the files (services, screens and entity model are separate engines when separate runtimes read them), whatever the number of formats; give the formats and the count of files per format in the note. A Spring XML engine of `<beans>` is read with a setting (a profile) |
| `docker`, `compose`, `kubernetes`, `helm`, `ci` | not useful | used by the survey, not read into the hub (a Kubernetes `CronJob` is read under `cron`) |

Always write **what is lost when it is not read**, in the mission's words. Examples: without a queue reader, an
application that only consumes messages looks isolated and the grouping of applications by what calls what misses
it; without the database reader, the path from a screen reaches table names but no column and no constraint; without the
screens reader, nothing starts from what a user does; without a scheduler reader, a batch has no entry point and its
code looks unreached.

## 4. Measured figures (anonymised)

Few references are measured. Cite them with their context, never extrapolate silently, and write "not measured" for
everything else.

**Code bases measured**

| Code base | Size | Measure |
|---|---|---|
| a back office in C++ with embedded SQL on Oracle | several thousand files | code index about 1.5 to 2 min on 5 CPUs, memory peak under 2 GB; loaded into the hub in about 2 min undisturbed; about 2,000 DDL files read in about 2 s; about 10,000 files scanned for data access in about 30 s |
| a public ERP (Java, Groovy, XML engines, FreeMarker), loaded as 10 parts for a demonstration (they start in one server: one application with 10 components by the rule of the survey) | about 3,000 files indexed; about 470 Groovy files not read by the code reader | code index 93 s, submission 57 s; whole load of 26 graphs in about 300 s; each engine or screens reader 5 to 12 s |
| a large client Java application, more than 10,000 Java files | over 30,000 files in all, over 1 million lines; an index of over 1 GB | index time not measured (an existing index was reused; a rebuild "takes hours", not timed) |
| a toy application | 34 files | each reader 3 to 6 s; first anchor to first deliverable in about 15 minutes |
| a multi-repository system (a TypeScript front and services) | size not given | indexed by the code reader in under 30 s, outside the hub |

**Adaptation on site (workflow hours, the mission on the Java application above)**

| Work | Measured |
|---|---|
| adapting the reference readers to a first real Java code, in total | about 20 h |
| of which call resolution between modules (Spring injection, homonyms, factories) | about 8 h |
| of which entry points and URLs (constants in paths, dispatch, context roots) | about 5 h |
| of which data access and database (helper DAOs, HQL, live catalog) | about 3.5 h |
| of which interface to implementation | about 1 h |
| of which set-up (reuse of the index, exclusions) | about 1 h |
| of which batch and scheduled entries | about 0.5 h |
| a client-specific configuration-driven engine (profile and corrections) | about 2.5 h |
| a small new reader | 30 min (batch entries) to 1.5 h (a database catalog) |
| a new ontology proposed, decided and loaded | 30 min to 1.5 h |
| the whole repository read again on a newer revision | 4 h |
| installing the hub itself (unzip, start, declare, connect the agent) | a few minutes; zip of 313 MB, first start 22 s |

**Agent work (tokens)**

| Work | Measured |
|---|---|
| business rules of one journey, first agent pass | 27 rules of 47 in 12 minutes, about 130,000 tokens |
| the same with two passes and a verifier | 40 to 43 rules of 47, 0.3 to 0.5 million tokens, about 1.5 h |
| a second pass on 50 open items | about 10 minutes and 200,000 tokens |

**Not measured anywhere**: the index time of a code base above 10,000 files; the total tokens of an installation; the
wall clock of an end-to-end installation on a real client code; the cost of a second or third application on the same
hub; tokens spent while adapting a reader; memory of the hub with a large Java application. Readers cost no tokens.

**Machine**: the hub's database used about 0.75 GB alone and 1.6 GB with the C++ back office loaded; the code index peaked at
about 1.8 GB for 7,000 files; plan disk for a copy of the code, an index about the size of the source, and the hub's
data (an estimate, not measured: about 15 GB free for 15,000 files and more).

## 5. Building the estimate

The estimate is a visible sum: one line per item, a low and a high figure in workflow hours (hours of an agent working
with the consultant, not developer days), and the source of each figure: **measured** (cite the line of section 4) or
**judgement** (say on what). The total is the sum of the lines; never a global guess. Items, in this order:

| Item | Low to high | Source |
|---|---|---|
| Base: install the hub, declare the applications, index and load the code | 1 to 2 h up to 7,000 files; add a margin above 10,000 (index time not measured there) | measured (set-up about 1 h; index and load in minutes) |
| Correcting the list of applications with the consultant, and reading what was not read | 0.5 to 2 h; more with dozens of applications or several repositories | judgement (the set-up from this list is new in v0.27, not measured on a client) |
| Each technology "read with a setting" the mission needs | 0.5 to 1 h for the first application; near zero for the next ones built on the same model | judgement, from the measured themes |
| Each technology "needs a new reader" the mission needs | 0.5 to 1.5 h for a regular format; several hours for an engine with no grammar | measured for small readers; judgement for engines |
| Call resolution on a multi-module Java code (injection, homonyms, interfaces) | up to 8 + 1 h on a large code; scale down for a small or simple one; on services that share a repository, the links between them come from the readers (HTTP calls, gateway routes, queues), not from this work | measured on one large code |
| Entry points and URLs (constants in paths, dispatch, context roots) | up to 5 h; a home-made address helper of the recognised form costs nothing | measured on one large code |
| Data access and database | up to 3.5 h; Spring Data, queues and scheduled jobs are read since v0.27 and count as settings, not as new readers | measured on one large code; the v0.27 reads are not measured on a client |
| Agent work the mission asks for (rules of a journey, second passes) | per journey about 1.5 h and 0.3 to 0.5 million tokens | measured |

Tokens: readers spend none; give tokens only for agent work, and write "not measured" for adaptation work. Say what is
**left out and why** (a technology the mission does not need, an application not opened), then **what would move it**:
a repository missing, a DDL not given, a technology misjudged on a sample, the mission's need (the chain from screen
to table needs the screens, data access and database readers; a map of applications needs the HTTP calls and, if they
are used, the queues), the machine.
