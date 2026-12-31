# Lot 2 design: separating the applications, the guided set-up, the missing reads, `landscape` and `batch`

> Answered by the product owner on 2026-12-17: choice 1, the application on each element; choices 2 and 4, everything in
> this lot, in three stages; choice 3, yes, and the read says when it leaves applications out; choice 5, as recommended.
> Where this document and `AGENTIC-BRIEF.md` differ, the brief wins.

Design step of lot 2 (docs/AGENTIC-BRIEF.md). No product code. Measured on a copy of Train Ticket in
`scratchpad/lot2/a/tt` (git history removed) with CodeGraph 1.6.0 (the hub pins 1.6.2; counts may differ by a few
percent), and the web_ui reader run offline on that copy with an in-memory technical index built from the CodeGraph
database (`scratchpad/lot2/tools/webui.ts`). No hub, no Neo4j, no podman were used.

## 1. Facts measured

**The kernel and the launcher today**

| Fact | Where | Verified |
|---|---|---|
| Graph ids are `<family>/{application}`, scope `[application, repository]`, one graph per scope | catalog/technical/1.1.0.yaml:33-38, web_ui 1.3.0:57-63, data_access 1.3.0:105-110 | yes |
| A shared repository is read once with `APP=<platform>`; the split by application is left to path prefixes at read time | DECISIONS 28.1 | yes (decision text) |
| `kanopai app add <name> --in <platform> [--own-repo]`, one application per call, two launcher stewards approve | bin/kanopai.ts:1283-1407 | yes |
| One level of containment; reads that take a platform aggregate at most **50** contained applications | server/src/read/containment.ts:11 `CONTAINED_MAX = 50`, used by pending.ts:617 | yes: at 80 applications, 30 are silently left out |
| `traverse` reads at most **20** graphs | server/src/contract/vocabulary.ts:405, read/traverse.ts:51 | yes |
| A technical link can never leave its graph | DESIGN.md:337 | yes |
| `find_elements` filters only on attributes the ontology declares; a free-enrichment attribute is accepted on write but cannot be filtered | read/api.ts:283-318, DESIGN.md:352 | yes |
| A view must start from an equality on `graph_id` (or `IN`), then may filter any property | read/run-view.ts:98-184 | yes |
| `calls_remote` matches calls against the entry points of this graph too (`own`), so one platform graph links services to each other | web-ui/src/pipeline.ts:96-108 | yes, run below |
| The anchors graph is `replace: none`, `always_review: true`: a graph in 1.1.0 can never move to a 1.2.0 | catalog/anchors/1.1.0.yaml:22-25, 48-54 | yes |

**Train Ticket, one index of the whole repository (what happens today)**

- 867 files, 16,614 nodes (13,696 under the 46 services and `ts-common`), 42,134 edges, 49,742 unresolved references.
  CodeGraph: **4.8 s**, peak memory **1.08 GB** (`/usr/bin/time -l`).
- **244 links between two services that do not depend on each other** (no service depends on another one in its
  `pom.xml`: 39 depend on `ts-service`, 40 on `ts-common`): 193 calls, 61 pairs of services, 74 from test code. Example:
  `ts-user-service` tests resolved to `adminuser.dto::UserDto` of `ts-admin-user-service`. CodeGraph resolves a name
  across the whole folder; in one graph these false links are shown as facts. 1,416 more links touch folders that are
  no application (`old-docs` alone: 2,886 nodes, wrongly the target of 51 `@Test` decorations per service).
- 4,360 links from services to `ts-common` (calls 1,978, instantiates 1,119, references 836, imports 424): real ones.

**One graph per application (option a), measured**

- 46 separate indexes, each with `ts-common` copied in when the survey says the service uses it (40 of 46):
  **23 s** in total, **64,708 nodes** and 89,480 edges, 165 MB of indexes: 3.9 times the nodes of the single index,
  `ts-common` (1,308 nodes) being held 40 times. Without the library copy, `ts-order-service` alone has 460 nodes and
  1,306 unresolved references instead of 1,111: every call into the library becomes a gap.

**The web_ui reader on the whole repository, offline**

- 0.6 s, 254 MB. 262 entry points, 227 HTTP calls read, **222 linked, of which 142 by a guess**, 5 unmatched, 53 URLs
  not read. The 142 guesses come from the home-made helper: `getServiceUrl("ts-user-service")` returns
  `"http://" + serviceName` (e.g. ts-cancel-service/.../CancelServiceImpl.java:41-43), 154 call sites; the reader sees
  a base it cannot read and matches on the path alone.

**The three missing reads in Train Ticket (grep on the copy, `old-docs` and tests left out)**

| Read | Count | Today |
|---|---|---|
| Spring Data repositories | 27 interfaces (26 `CrudRepository`, 1 `JpaRepository`), 27 `@Entity`, 10 `@Query` | entity -> table by `row_mapping` only when a database graph exists; `ddl-auto: update` everywhere, one `db.sql`: tables end as `unresolved_object` gaps with their name |
| Calls into repositories | 467 resolved calls to methods the interface declares; **131 unresolved** calls to inherited methods (`save`, `findById`...) | the caller is not linked to the entity |
| RabbitMQ | 5 queue declarations, 2 queue names (`email`, `food_delivery`), 4 senders (`convertAndSend`), 2 `@RabbitListener` | not read |
| Kafka, JMS | 0 in Train Ticket; OFBiz: 5 Java files on JMS, one `jms-service` XML | not read |
| Gateway routes | 39 routes in ts-gateway-service/src/main/resources/application.yml (`uri: lb://${X_HOST:ts-x-service}`, `Path=/api/v1/xservice/**`) | not read |
| Other starts | 0 `@Scheduled`, 21 `CommandLineRunner`, 41 `main`; OFBiz: 26 XML files of scheduled jobs (`JobSandbox`), 5 `main` | not read (OFBiz jobs name services the transaction_engine reader holds) |

## 2. Separation of the applications of a shared repository

### Options

**(a) One graph per application.** `technical/<app>`, `web_ui/<app>`... for each of the 46.
- Launcher: `index`/`submit` loop over parts, each with a folder that holds the part and its libraries.
- Readers: unchanged code, but every cross-application link (calls_remote, queues, gateway) needs the list of the other
  graphs (`REMOTE_GRAPHS` with 45 entries) and a queue would exist in two graphs.
- Kernel: unchanged, but `CONTAINED_MAX = 50` cuts a platform of 80, and `traverseGraphs = 20` stops any path that
  crosses more than 4 applications (about 5 graphs each: technical, web_ui, data_access, batch, chain).
- Shared library: copied into each graph (x 3.9 nodes on Train Ticket), or a graph of its own whose calls become gaps
  (a technical link cannot leave its graph).
- Re-read one application: only its graphs (0.3 to 1 s of index). Load at 46: 46 x (index + submit), 23 s of index
  plus 46 submissions (5.9 s each on the field zip, docs/measurements/distribution.md:37), about 5 min.
- Migration of a hub already loaded as one platform: the platform graph is retired, every process `implemented_by`,
  workshop or functional link onto its keys becomes orphaned and must be re-targeted by hand.
- Consultant: 46 x 4 graphs in the lists.
- Upside: the false links disappear (each index sees only its classpath).

**(b) One graph of the platform, the application carried by each element.** What 28.1 does today, plus an attribute.
- Readers: the code reader (and web_ui, batch) write `application` on each node from the path of its file (longest
  prefix among the parts' paths); the code reader turns a link between two applications that do not depend on each
  other into the unresolved reference it would have been in a build of the source application alone (the 244).
- Ontologies: `application` declared on the node types of technical 1.2.0 (so `find_elements` can filter), web_ui
  1.4.0, batch 1.0.0. Not in `form`: changing it never makes other graphs' links derived.
- Kernel: no new mechanism. Traverse stays at 5 or 6 graphs whatever the number of applications; containment is used
  only for anchors-scoped reads.
- Shared library: held once; its files carry `application` = none and the library slug in `library`.
- Re-read one application: the whole repository is re-read (4.8 s of index on Train Ticket; the submission reaffirms
  what did not change: 163,642 nodes in 79 s on the pilot, smoke-pilot.md:21). Acceptable up to a few minutes.
- Load at 46: one index (4.8 s, 1.08 GB peak) and one submission per reader; 13.7 k nodes of services.
- Migration: none to do by hand; the next re-read of a hub in technical 1.1.0 is a replace in 1.2.0, reviewed once
  (`ontology_version_change`). OFBiz (one application, 31 components) gets one value everywhere.
- Consultant: the same 4 graphs as today; a part is a filter, a column of the map, a line of `kanopai status --parts`.
- Risk: a filter on `application` is not index-backed (a scan of the graph's partition). Fine at 16 k nodes; to be
  measured at 1 M. Avoiding it later = a composite index (graph_id, application): a kernel change, about 1 h, not now.

**(c) Nothing on the elements, prefixes at read time.** The parts' paths live in `landscape`; every view and every
agent request joins files to parts by `STARTS WITH`. Cheapest to build (no reader change), but every request
repeats the join, `find_elements` cannot filter, the 244 false links stay, and decision 11 ("each piece of code knows
its application") is not met.

### Recommendation: (b), decision L2.1 (attention)

(b) keeps today's loading, adds one attribute and one filter in the code reader, and never meets the 20-graph and
50-application limits. (a) multiplies graphs by 46, duplicates libraries 40 times, breaks a loaded hub, and still
needs a cross-graph matching for queues. The false links are the only thing (a) does better, and the filter of (b)
removes them using the survey's library list.

**Several repositories.** A repository holding one application is loaded under that application (today's
`--own-repo`): one graph set per repository, so a system of 80 repositories meets the two limits whatever we choose.
Raising `traverseGraphs` to 100 and `CONTAINED_MAX` to 200 is a change of two constants, bounded anyway by the node
and link budgets of each read (2,000 nodes, 5,000 links): choice 3 below. A second shared repository under one
platform gets an application named after the repository, contained in the platform, and its parts carry the
attribute: one level is kept. Not tried.

## 3. `landscape` and `batch`

What exists: `anchors` has `application`, `repository`, `external_system`, `application_contains`; technical has a
`route` symbol kind from CodeGraph; web_ui has `entry_point` (HTTP) and `calls_remote`; process has business `event`s
written by the agent and `implemented_by` / `engine_realizes` links; chain derives `reaches_data` from web_ui entry
points; transaction_engine holds OFBiz services. None says what kind a part is, where its code is, which libraries it
uses, or what starts it outside HTTP.

### `landscape` 1.0.0 (new ontology, not a new anchors version: anchors cannot change version, see 1)

- Graph `landscape/{application}`, scope `[application]` (the platform), one per platform, `replace: graph`, not
  always reviewed, written by the launcher.
- Node `part`, key `part:{slug}`, `anchor: optional`, `anchor_types: [application]` (an application part points to
  its anchor; a library has no anchor). Attributes: `name`, `kind` (service, batch, server_executable, front, library),
  `paths` (string[], relative to the repository), `repository`, `technologies` (string[]), `built`, `deployed`,
  `survey_status` (kept, merged, renamed), `evidence_files` (string[]).
- Link `uses_library` (depends_on, part -> part of kind library), from the survey's `used_by`; tool evidence on the
  survey file: asserted for a build dependency, hypothesis otherwise.
- Link `talks_to` (depends_on, part -> part or `anchors/external_system`), attribute `channel` (http, queue, gateway,
  shared_database, file, other), written **only by the agent** for a channel no reader reads, inference evidence
  (hypothesis). How the parts talk through what is read comes from the readers' links grouped by `application`, in a
  view: never copied here.
- Who writes: `kanopai app add --from <applications.json>` (below) writes anchors and landscape in one go.
- Serves (b): the `paths` of the parts are the map every reader receives (`APPLICATION_PATHS`, computed by the
  launcher from this graph with one `find_elements`); the hub is the single place they live.
- Size: one node type, two link types, about 70 lines of YAML. Tests: catalog load test, a launcher test that turns
  the Train Ticket `applications.json` (46 parts + 1 library) into items, a re-run that changes nothing.
- Migration: none (new graph). A hub declared by hand gets it from a JSON the agent writes from `kanopai status`.
- Does it change the choice? It strengthens (b): one landscape per platform holds the map; with (a) the map would be
  the same but each reader would still need the 45 other graphs.

### `batch` 1.0.0 (new ontology; also carries the queues)

- Graph `batch/{application}`, scope `[application, repository]`, one per scope, `replace: graph`, written by one
  reader `producers/batch` (Java first).
- Node `start_point`, key `start_point:{trigger}:{path}#{qualified_name}`; `trigger` (schedule, queue, command,
  main, job), `framework` (spring_scheduled, quartz, spring_batch, rabbit, kafka, jms, command_line_runner,
  ofbiz_job, main), `schedule` (cron or rate as written), `channel_name`, `application`, `path`, `first_line`.
- Node `channel`, key `channel:{broker}:{name}` (rabbitmq, kafka, jms, other), shared by all parts of the platform.
- Node `unresolved_reference` for a channel name the reader cannot read (gap allowed).
- Links: `start_code` (implements, start_point -> `technical/@code` or `transaction_engine/transaction` for an OFBiz
  job), `listens_to` (depends_on, start_point -> channel), `publishes_to` (depends_on, `technical/@code` -> channel).
- **A message consumer is a start_point of trigger queue** (what starts it is a message) with `listens_to` to the
  channel; the queue reader is this reader, so one producer writes both and there is no handover. Chain: sender method
  -publishes_to-> channel <-listens_to- start_point -start_code-> consumer method. In (b) the channel is one node of
  one graph; in (a) it would be duplicated per graph.
- Confidence: annotation with a literal or a constant of the same repository: code evidence, asserted (Train Ticket:
  `Queues.queueName` constants, 6 of 6). Name from configuration (`${...}` resolved in application.yml): asserted
  with the file cited. Name built at run time: gap. `main`: asserted.
- Process stays business: a process `event` may later be linked to a start_point by the agent (`implemented_by`).
- Size: three node types, three link types, about 120 lines of YAML. Tests: fixtures cut from Train Ticket (two
  `RabbitSend`, two `RabbitReceive`, one `CommandLineRunner`), a Kafka and a JMS listener written for the test, one
  OFBiz `JobSandbox` record; expected on Train Ticket: 2 channels, 4 `publishes_to`, 2 queue starts, 21 commands,
  41 mains.

## 4. The three missing reads and the helper

| Read | Producer | Carried by | Ontology cost | Confidence | Stays unread |
|---|---|---|---|---|---|
| Spring Data | data-access (Java profile; it reads JPA entities already) | data_access 1.4.0: `manages_entity` (depends_on, repository interface -> entity class, both technical), `calls_repository` (depends_on, caller method -> repository interface, for the 131 inherited calls); derived queries (`findByAccountId`) and `@Query` as `embedded_sql` with host `spring_data` / `jpql` | minor version, replace reviewed once per graph | `manages_entity` asserted (generic type read); `calls_repository` asserted when the field's declared type is the interface, else hypothesis; derived-query columns hypothesis (naming rule) | Specifications, Querydsl, repositories built at run time; tables without DDL stay `unresolved_object` with their name |
| Queues | new `producers/batch` | batch 1.0.0 (section 3) | new ontology | above | `RabbitTemplate` with a routing key computed at run time; brokers configured outside the repository |
| Gateway routes | web-ui | web_ui 1.4.0: `entry_point` gains kind `gateway_route` (key `entry_point:route:{path}`), link `routes_to` (depends_on, route -> entry points of the target part whose path starts with the predicate) | minor version | asserted when `uri` names a part (`lb://ts-x-service` = a part slug or its alias) and the prefix matches; hypothesis on prefix alone | nginx, Kong, Istio, routes in a database; filters that rewrite paths are noted, not applied |
| Address helper | web-ui `remote.ts` | existing `calls_remote` | none | asserted instead of guess when the helper returns `"scheme://" + parameter` and the argument names a part | helpers that read a registry at run time |

Helper rule: a private method whose body is one `return "<scheme>://" + <parameter>` (detected), or a name given in
`HOST_HELPERS`, makes its literal argument the host; a host equal to a part slug or alias restricts the candidates to
that part's entry points (through `application` on entry points). Expected on Train Ticket: most of the 142 guesses
become asserted; to be counted by the task.

Chain (`producers/elevation`) must follow the new links: `manages_entity`, `calls_repository` and the Spring Data
`embedded_sql` into its access index (elevation/src/access.ts), `routes_to` like `calls_remote`, and start from
batch start points as well as entry points. Without it the chain still stops before the data.

## 5. The guided set-up

Instructions in the install skill, plus three small commands where an agent is unreliable (steward keys, many
submissions, counting). No wizard.

1. **Correct the list.** The agent shows the survey's parts as a table and asks the consultant, by questions, what to
   merge, rename or discard; it edits `applications.json` (`status`: kept, discarded; `merged_into`; `name`).
   Check: every kept part has at least one path that exists in its repository; no path inside two parts; every
   library's `used_by` names kept parts. The command does it too.
2. `kanopai start`. Check: `kanopai status` says healthy.
3. **`kanopai app add --from applications.json [--check]`** (new option of the existing command). `--check` prints
   the plan and the errors, writes nothing. Without it: one anchors submission (platform, repositories, every kept
   part, `application_contains`, `application_has_repository`) approved by the launcher's two stewards, then one
   landscape submission. Idempotent: a re-run after a correction resubmits; the kernel merges anchors, landscape is
   replaced. A discarded part keeps its anchor (anchors are never retired by the launcher) and leaves landscape.
4. **Per repository**, in the order of `repositories`: `kanopai index <location>`, `kanopai submit`. The launcher
   passes `APPLICATION_PATHS` from landscape. Then the readers the survey's verdicts call for: `kanopai producer
   database run` when DDL exists, `web-ui run` with `REMOTE_GRAPHS` of its own graph, `data-access run`, `batch run`,
   then `elevation chain`. Each reader first with `parse` (dry run, counts), then `run`.
5. **`kanopai status --parts`** (new option, runs a seed view `view:parts_status`): one line per part: anchor,
   files, symbols, entry points, start points, data links, gaps. A part with 0 files has a wrong path: back to 1.
6. **Done**: every kept part has files in the technical graph and is visible by application in the explorer (the tower
   in lot 3); the list of what was not read = technologies with verdict `needs_new_reader` + `list_gaps` per graph,
   written by the agent at the end of the survey report.

Failure of one part among 46: with (b) loading is per repository, not per part. A file that does not parse is a
file gap, the rest loads. A reader that stops leaves the previous graph version in place; the agent fixes the setting
and re-runs the same step: every step is idempotent (replace by graph, anchors merged). Resume = `kanopai status
--parts` and `kanopai status`, then the first step whose check fails. With several repositories, one failed repository
does not stop the others; the agent lists it.

Expected time on Train Ticket: index 5 s, readers under 1 s of parse each, submissions under a minute each
(estimate, not measured on a hub); the half day of decision 10 goes to step 1 and to reading the gaps.

## 6. Tasks (parallel, no file touched by two tasks)

T1 writes the shared helper first (30 min), then all others start. Helper contract:
`parseApplicationPaths(text): ApplicationPaths`, `applicationOf(path, map): {application?: string, library?: string}`,
`dependsOn(from, to, map): boolean` in `server/src/contract/applications.ts` (+ one export line).

| Task | Files | Size | Model | Done when |
|---|---|---|---|---|
| T1 Code attribution | server/src/contract/applications.ts (new), server/src/contract/index.ts (export), catalog/technical/1.2.0.yaml, producers/codegraph/src/{mapping.ts,config.ts}, producers/codegraph/test/* | 2.5-3.5 h | opus | on the Train Ticket index: every file under a part carries it; the 244 cross-part links become unresolved references; the 4,360 links to ts-common stay; OFBiz unchanged except the attribute |
| T2 Landscape and set-up commands | catalog/landscape/1.0.0.yaml, scripts/package/template/bin/kanopai.ts, scripts/package/template/config/principals.yaml (landscape writer, `batch` principal and key), compose/config/seed-views.ndjson (`parts_status`), scripts/package/test/launcher.test.ts | 3-4 h | opus | `app add --from` on the Train Ticket JSON: `--check` lists 0 errors, then 46 parts + 1 library applied, re-run changes nothing; `status --parts` prints 46 lines; `PRODUCERS.batch` added |
| T3 web_ui: gateway, helper, attribute | catalog/web_ui/1.4.0.yaml, producers/web-ui/src/{remote.ts,gateway.ts (new),delta.ts,config.ts,cli.ts}, producers/web-ui/test/* | 3-4 h | opus | on Train Ticket: 39 routes, each with `routes_to`; guesses fall from 142 to under 20; entry points carry `application` |
| T4 Spring Data | catalog/data_access/1.4.0.yaml, producers/data-access/src/{spring-data.ts (new),scan.ts,delta.ts}, producers/data-access/test/*, producers/elevation/src/access.ts, producers/elevation/test/* | 3-4 h | opus | 27 `manages_entity`, 131 `calls_repository` (± what the field types allow), chain reaches a table name from a service entry point on a test hub |
| T5 Batch reader | catalog/batch/1.0.0.yaml, producers/batch/** (new), pnpm-workspace if needed | 3-4 h | opus | the counts of section 3 on Train Ticket, the OFBiz jobs linked to their services, Kafka and JMS fixtures |
| T6 Set-up instructions | skills/<install skill>/references/setup.md (new; the seven-skill rewrite owns SKILL.md) | 1-1.5 h | sonnet | the six steps, checks and resume rule, without procedures the agent can infer |
| T7 Rehearsal (after all) | none, measurements in docs/measurements/setup-lot2.md | 1.5-2 h | opus | from the zip to `status --parts` on Train Ticket and OFBiz, times and memory measured, `pnpm lint` and `pnpm test` green |
| T8 Limits (if choice 3 is yes) | server/src/contract/vocabulary.ts, server/src/read/containment.ts, their tests | 0.5 h | sonnet | 100 graphs, 200 contained, tests updated |

Total 17.5 to 23 workflow hours, against 9 to 11 announced for the whole of lot 2 with the seven skills. The reads
(T3 to T5) are 9 to 12 h of it.

## 7. Risks

- `application` filters scan the graph partition: fine on Train Ticket, unknown at a million nodes (measure in T7).
- The cross-part filter relies on the survey's library list: a library missing from it turns real calls into gaps.
  `kanopai status --parts` shows unresolved references per part; a sudden rise is the sign.
- Re-reading one part re-reads the repository: on a large monorepo (OFBiz-size), minutes, not seconds.
- Two shared repositories under one platform and the 80-repository case are designed, not tried.
- CodeGraph 1.6.0 was used to count; the hub reads 1.6.2.
- Submission times are estimates from earlier measurements; no hub was used.

## 8. Decisions taken in this design (attention = true)

- L2.1 One platform graph with `application` on each element (option b); one graph per application rejected (attention).
- L2.2 Cross-part links without a declared library dependency become unresolved references (attention).
- L2.3 `landscape` is a new ontology, not anchors 1.2.0, because anchors cannot change version (attention).
- L2.4 Message consumers are `batch` start points; one reader writes start points and channels (attention).
- L2.5 Spring Data goes in data_access 1.4.0, gateway routes and the helper in web_ui 1.4.0 (attention).
- L2.6 The set-up adds `--from`, `--check` and `status --parts` to the launcher, nothing else (attention).

## 9. Choices for the product owner

1. **How the code of a shared repository is split.** Stake: every map and request by application. Recommended: one
   graph per family for the whole repository, each element labelled with its application. Consequence: nothing to
   redo on a loaded hub, no limit met at 80 applications. Cost: about 3 h. The alternative (one graph per
   application) also removes the false links but multiplies the data by four and breaks hubs already loaded.
2. **Which reads go in this lot.** Stake: on a Spring Boot micro-services client the chain stops before the data.
   Recommended: all four (data repositories, queues, gateway, address helper), 9 to 12 h. Lighter: data repositories
   and the helper only (4 to 5 h), queues and gateway next lot; the map of a system that talks by messages then
   stays wrong.
3. **Raise two read limits** (graphs crossed in one request: 20 to 100; applications under a platform: 50 to 200).
   Stake: clients with one repository per application. Recommended: yes, half an hour; the per-request budgets still
   bound the work. Without it, at 80 applications 30 are left out of the platform's pending decisions.
4. **Lot 2 grows.** This design is 17.5 to 23 h against 9 to 11. Recommended: split lot 2 in two: 2a the separation,
   landscape and set-up (about 8 h), rehearsed on both codebases; 2b the reads and batch (about 10 h). The seven
   skills follow 2a.
5. **What the map shows for how parts talk.** Recommended: only what readers found, plus what the agent writes for a
   channel no reader reads, marked as a hypothesis. Alternative: also copy the survey's estimated links into the
   map at set-up, visible at once but approximate and duplicated.
