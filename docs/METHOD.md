# The KanopAI method: from the RFP to coverage

> **History.** Kept for the record of the first field versions; it is no longer shipped in the package and the skills no longer follow it. The current guidance is in `skills/`.

This is the one document a consultant and his agent follow on an engagement, from the documents of a won project to
graphs good enough for every use case the mission promised. It is written for an agent to follow step by step and for a
consultant to check what the agent does, without anyone from the product team. It is shipped in the field zip with
`docs/USE-CASE-CARDS.md` (one card per use case) and `docs/GUIDE-AGENT.md` (the guide of a first one-day trial, in
French).

Where a skill already says how to do a step, this document names the skill and does not repeat it. The skills are in
`<project>/.claude/skills/` once `kanopai skills install <project>` has run. The hub always wins over this file: call
`whoami`, `describe_contract` and `get_catalog` before acting, and check that a view exists on your hub
(`find_elements {graph_id: "views", type: "view"}`) before relying on it.

In this document, `<app>` is the application's name in the hub, `kanopai` is `kanopai.cmd` (Windows) or `kanopai.sh`
(macOS) in the hub folder, and "the mission" is the first field engagement, whose figures are quoted as orders of
magnitude.

## 1. The product in one page

- **The hub** is a central server, a kind of git for an Enterprise Intelligent Layer. It stores graphs of linked
  information, each element with its **evidence** (file and line, document and section, person and session) and a
  **level** the hub derives from that evidence: confirmed (a person), asserted (code, configuration, a contract, a
  reader), hypothesis (a document, a deduction). Linked and scored information is the value.
- **The catalog** holds ontologies ready to use (`get_catalog`): code (`technical`), screens and entry points
  (`web_ui`), data access (`data_access`), databases (`database`), transaction engines (`transaction_engine`), rules and
  requirements (`functional`), journeys (`process`), anchors, workshops, initiatives.
- **Connectors** (readers and producers) read a client's sources into those graphs. Reference connectors ship in
  `app/producers/`; whatever the client's technology needs beyond them is adapted or written on site.
- **The one rule**: a producer deposits evidence, never a confidence, never an invention. What it does not know is a
  **gap**, with its reason. A wrong link is worse than a gap.
- The use case decides what is loaded; once loaded, the graphs answer other questions too, without loading more.

### The five principles

| # | Principle | What it means on site |
|---|---|---|
| 1 | **Programmatic first** | Whatever a deterministic reader can establish is read by a reader, so that re-reading after a code change costs no tokens. An agent never does a reader's job. |
| 2 | **Agent completion by perimeter** | Where code is not enough (rules, journeys), an agent completes one perimeter at a time: one journey, one module. Never the whole application in one pass. |
| 3 | **Completion by peers** | What neither reader nor agent can settle goes to people: the queue, interviews, workshops. |
| 4 | **Balance of costs** | Load into the hub what is asked often; compute on demand, by an agent leaning on the hub, what is asked once. A question asked twenty times a day deserves a graph or a stored view; a question asked once deserves an analysis. |
| 5 | **Check before adding a graph** | Before loading a new graph, estimate its size, the work to make it reliable, the cost of linking it to what is there and how many existing nodes it touches (section 9). |

## 2. Framing: from the RFP to the graphs and the plan

After the project is won, the consultant holds the RFP, the proposal, the objectives of the KanopAI set-up and the
chosen use cases. From them the agent writes two things before any load:

1. **The list of graphs needed**: from the catalog first, extra ones only when no catalog graph can hold the
   information, each with its reader (reference, to adapt, to write) and its input (which source, who provides it).
2. **A macro adaptation plan**: lots in order, what is programmatic, what is agent work by perimeter, what goes to
   workshops, orders of magnitude of effort and tokens, the first perimeter, the witnesses, the cost check of each extra
   graph, the material to ask the client for.

Skill: **`kanopai-mission-plan`**. It reads the four documents, takes the needs of each chosen use case from
`docs/USE-CASE-CARDS.md`, and fills the template `skills/_kit/MISSION-PLAN.md` into `<project>/MISSION-PLAN.md`. The
plan stays on site (it holds the client's names); the consultant approves it before the first load.

## 3. The use case cards

`docs/USE-CASE-CARDS.md` has one card per use case: the graphs from the catalog, the extra graphs, the readers, the
views, the deliverable skill, what is ready today and what is not, orders of magnitude, the first perimeter to choose
and how to check the result. The framing skill reads it; read the card of each chosen case before the first load.

## 4. Install and wiring

Follow `docs/README-FIRST.md` and `kanopai-operate`. Three points the mission paid for:

- **The agent is wired by a `.mcp.json` at the root of the project, never by a key written in a file.**
  `kanopai skills install <project>` writes it with the port of `config/kanopai.env` (run it after the first start, or
  pass `--port N`; a reinstall moves its own entry to the new port). The key comes from the environment variable
  `KANOPAI_API_KEY` set in the agent's terminal:

  ```json
  {
    "mcpServers": {
      "kanopai": {
        "type": "http",
        "url": "http://127.0.0.1:3000/mcp",
        "headers": { "Authorization": "Bearer ${KANOPAI_API_KEY}" }
      }
    }
  }
  ```

  Then `whoami` must answer the principal `agent`. If the tool is missing, the variable is not set in that terminal or
  the server was not accepted: say so to the consultant, do not work around it.
- **The agent never prints a key.** A key never appears in a tool result, a log, a file of the project or a message:
  the route below says how an agent works with keys it never sees. `kanopai keys` without option shows names only.
- **The known traps**, checked before a heavy load:

  | Trap | What happens | What to do |
  |---|---|---|
  | Disk full during `submit` | the database stops in error without saying why | check free disk first (about 15 GB for 15,000 files and more); free space, then `kanopai start` |
  | Restart after a crash | `start` gives up after 3 minutes ("neo4j not ready") while the database repairs itself | wait a few minutes, run `kanopai start` again |
  | `kanopai index --adopt` | refused when the code has files that are not UTF-8 | index without `--adopt` |
  | Calls bound to the wrong class | in a multi-module Java code, part of the calls target a class of the same name in another module | measure it (section 10, call resolution) |
  | A reader variable added afterwards | the graph already loaded does not change | re-run the reader, then measure |
  | Copying the hub folder on Windows | the copy breaks the folder's links (junctions); the mission recreated them by hand | do not copy a running hub; there is no backup command in this version: write a gap if the mission needs one |

### An agent working alone

When nobody else is at the keyboard (a consultant who lets his agent run the hub, a rehearsal), this is the one route.

1. **Starting the hub.** With the consultant at the keyboard, he starts the hub; the agent stops and asks him. With
   nobody there, the agent may run `kanopai start [--port N --bolt-port N --http-port N]`. When standard
   output is not a terminal (an agent's tool, a pipe, a log), `start` never prints the operator key: the line gives the
   file that holds it, `config/kanopai.env`. `kanopai keys --show` follows the same rule. A hub older than v0.26 printed
   the key at its first start: on such a hub, the consultant runs the first start himself.
2. **The principal.** The agent works as `agent`, and only as `agent`: its MCP calls and the producers it runs from its
   terminal. It never uses `operator`, `steward`, `steward-2` or a producer's key to write. Approvals go through
   `kanopai review` and `kanopai decide` on the consultant's go (section 14): the launcher reads the solo reviewer's key
   itself, the agent never handles it.
3. **Where the key is.** `config/kanopai.env` of the hub folder, variable `KANOPAI_KEY_AGENT`. Normally the consultant
   sets `KANOPAI_API_KEY` in the agent's terminal before starting the agent, and `.mcp.json` reads it. With nobody to do
   it, the agent passes the key to one command at a time, read from the file inside the command and never shown:

   ```sh
   KANOPAI_API_KEY="$(sed -n 's/^KANOPAI_KEY_AGENT=//p' <hub>/config/kanopai.env)" <hub>/kanopai.sh producer ...
   ```

   For MCP calls without a client that expands `${KANOPAI_API_KEY}`, it writes a small script that reads the variable
   the same way, in its own process, and prints only the answers. The code (`kanopai submit`) and the shipped readers
   (`kanopai producer codegraph|database|data-access|descriptors|web-ui|transaction-engine`) always submit with their
   own key, read by the launcher from `config/kanopai.env`, whatever `KANOPAI_API_KEY` holds; the launcher says so in
   one line (`KANOPAI_PRODUCER_KEY` gives a reader another key). The journey writer, the process writer and the chain
   keep the caller's key, the agent's from its terminal (`skills/kanopai-rules` section 0).
4. **A new principal** (a reader written on site, `kanopai-adapt` rung 4): add its entry to `config/principals.yaml`,
   append its key without showing it, then restart (`kanopai-operate` section 3):

   ```sh
   <node> -e "console.log('KANOPAI_KEY_MYREADER='+require('crypto').randomBytes(24).toString('base64url'))" >> <hub>/config/kanopai.env
   <hub>/kanopai.sh stop && <hub>/kanopai.sh start
   ```

5. **What it must never print**: a key or a password; the content of `config/kanopai.env` (no `cat`, `grep`, `head` or
   editor view of it; `grep -q` to test a variable is there is fine); an `Authorization` header; a command traced with
   its expanded values (`set -x`, `bash -x`); `kanopai keys --show`. If a key reached its output by mistake, it says so
   to the consultant, who rotates it (`kanopai-operate` section 3).

## 5. Declaring the application and its repositories

The perimeter is always **one application**, never the whole information system. An application is often several
repositories (a front, a back end for the front, services, database scripts). What the launcher and the anchors do today:

- `kanopai app add <name>` creates two anchors, `application:<name>` and `repository:<name>`, linked, and makes `<name>`
  the current application (`KANOPAI_APP` in `config/kanopai.env`). `kanopai index` and `kanopai submit` take no
  application argument: they work on the current one.
- The code graph and the reader graphs are **one per application**: `technical/<app>`, `web_ui/<app>`,
  `data_access/<app>`, `transaction_engine/<app>`, `functional/<app>`, `process/<app>`; only `database` has one graph per
  schema (`database/<app>-<schema>`).
- `kanopai app add <name> --in <platform>` declares a sub-application contained in a platform and linked to **the
  platform's single repository**. It was made for a monorepo shared by several applications (`kanopai-codegraph`,
  "One repository, one index"); it fails when the platform has no repository or more than one.
- `kanopai app add <part> --in <platform> --own-repo` declares a part of the platform **with its own repository**
  (`application:<part>` and `repository:<part>`, contained by the platform): one part per repository, each with its own
  graphs. Shape 2 of the recipe below uses it.

### The recipe for one application on N repositories

Two shapes, both supported by the launcher: one folder indexed once (`kanopai app add <app>`), or one part per
repository (`kanopai app add <part> --in <platform> --own-repo`). Write the choice and the reason in the plan.

**Shape 1, one folder (the default).** Choose it when the repositories call each other in the same language (a
shared library, a module of another repository) or when you do not know yet.

1. **Gather the repositories side by side** in one parent folder, one subfolder per repository, named after the
   repository (a copy, never the client's own tree). Prune each subfolder as `kanopai-codegraph` says (dependencies,
   build output, generated bundles).
2. `kanopai app add <app>`, then `kanopai index <parent folder>` and `kanopai submit` once. CodeGraph sees every
   repository at once, so a call from one repository to a class or function of another **in the same language** is
   resolved, not a gap. The mission indexed 16 repositories (about 7,000 files) this way to follow calls from one
   repository to the next.
3. Run the other readers once, on the current application: they read the indexed copy by default.
4. **Write the repository table** in the plan and the journal: each repository, its subfolder (its path prefix), its
   technology, its role (front, back end for the front, service, database). The hub holds one `repository:<app>` anchor;
   the repositories are the path prefixes.
5. **Cut by repository at read time** with `run_view {view: "view:perimeter_resources", parameters: {application:
   "application:<app>", prefixes: "<repository>/"}}`, and give the same prefixes to every perimeter of agent work.
6. **The hop over HTTP** (a front calling a back-end URL, a service calling another service) is not a code call. Run
   the web UI reader with the application's own graph named: `REMOTE_GRAPHS=web_ui/<app> kanopai producer web-ui run`.
   It writes `calls_remote` from the calling method to the entry point of the same graph that serves the URL. A
   `web_ui/<app>` graph that already exists in an older version needs `ONTOLOGY=web_ui@1.3.0` once (a replace that
   goes through review); without it the calls are counted, not written.

**Shape 2, one part per repository.** Choose it when the repositories are separate deployables that talk over HTTP
only (a TypeScript front, a back end for the front, Java services). Each part has its own anchors and its own graphs
(`technical/<part>`, `web_ui/<part>`, ...), and the hop between parts is a cross-graph link.

1. `kanopai app add <platform>` once: the application that stands for the whole (it also gets a `repository:<platform>`
   anchor, which holds no code).
2. For each repository: `kanopai app add <part> --in <platform> --own-repo`. It creates `application:<part>` and
   `repository:<part>`, linked, has the platform contain the part, and makes the part the current application. Then
   `kanopai index <repository folder>`, `kanopai submit`, and the readers of that part. To come back to a part later,
   run the same `app add` again (it adds nothing that exists) or prefix a command with `APP=<part>`.
   Plain `--in <platform>` without `--own-repo` keeps its old meaning: a sub-application inside the platform's single
   repository (a monorepo cut by path prefix).
3. Load the **called** parts first (their `web_ui` graph holds the entry points), then each **calling** part with the
   graphs it calls: `APP=<part> REMOTE_GRAPHS=web_ui/<called>=/<context path> kanopai producer web-ui run`. Give the
   context path the called part is deployed under when you know it (`=/` for the root); without it, a first segment no
   entry point has is supposed to be the context path and the link is a guess. Several called parts: separate them by
   commas. A new `web_ui` graph starts at `web_ui@1.3.0`; a part whose `web_ui` graph already exists in an older version
   needs `ONTOLOGY=web_ui@1.3.0` once (a replace that goes through review, approved on the consultant's go).
4. The reader reads the caller's HTTP clients (RestTemplate, WebClient, `java.net.http`, Apache HttpClient, OkHttp,
   Feign; `fetch`, axios, Angular http) and the base URLs of its configuration files, and matches verb and path. One
   entry point: a `calls_remote` link. None or several: a declared gap whose hint lists the candidates, read with
   `list_gaps {graph_id: "web_ui/<part>"}`; settle each on a witness, never by choosing for the reader. Spring routes
   that CodeGraph read in the called part are not candidates yet: a call to one is a gap to settle by hand.
5. Re-run a calling part after a called part's `web_ui` graph changed: its links follow the entry points of that run.
6. Do not index one repository per application with plain `kanopai app add`: the parts are then not contained in the
   platform, and the platform map cannot count the links between them.

## 6. First load, programmatic first

Order: `kanopai index` and `kanopai submit` (code), then `kanopai producer database` (schemas), `web-ui` (screens and
entry points), `data-access` (after `database`: it needs its graph), `transaction-engine` if the client has an engine
declared in Spring XML. Before each reader, read `app/producers/<name>/README.md` (table "Variable"); run its dry run
first (`parse` or `scan`: it reads and prints counts, it submits nothing), then `run`. Skills: `kanopai-codegraph` for the
code, `kanopai-onboarding` for what the hub did not read.

A code base with no DDL (tables declared in another form, such as an entity XML) gives no `database` graph: the
`database` dry run then says one gap for the folder with the count by extension; `data-access` still runs and keeps
every table it names as a gap; the chain still runs and ends each entry point with the break `no_data`. All three say
what to run first. Section 17 lists what no shipped reader reads.

Then the chain, from each entry point down to the tables: `kanopai producer elevation chain run` (skill
`kanopai-chain`). It reads the hub only, never the code, so it costs no token and takes minutes; it replaces
`chain/<app>` as a whole with one derived link `reaches_data` per entry point and table it reaches. Re-run it after every
re-read of `technical`, `web_ui`, `data_access` or `database`. On shape 2, run it for the called parts first: a
`calls_remote` to another part adds that part's chain, read from its `chain/<part>`.

After the load, write in the journal: times, nodes and links, gaps by reason, and the first rows of
`run_view {view: "view:unread_material", parameters: {application: "application:<app>"}}` (the table "What the hub did
not read" of `kanopai-onboarding` says which reader or variable reads each row).

## 7. Witnesses

Before adapting anything, ask the client for **three to seven witness paths** it knows by heart: from an entry point
(screen, URL, API, batch) to the tables, with the classes or functions crossed and the tables read and written; and for
the rules of one journey, the expected rules. Write them, with the real names, in `<project>/kanopai-temoins.md`: this
file never leaves the site.

For each witness, search the answer **in the hub only**, without reading the code, and note its level:

| Level | What the hub finds |
|---|---|
| 0 | the entry point is not in the hub |
| 1 | the entry point is found |
| 2 | the hub follows to the expected classes or functions |
| 3 | the hub follows to a data access |
| 4 | the hub gives every expected table, and no wrong table |

Count apart the **wrong links**: what the hub asserts and the witness contradicts. Re-play every witness after each
adaptation and each re-read; a level that drops is a regression, found before a deliverable is built on it.

## 8. Coverage: measure, read the weakest link, pick the next action

Skill: **`kanopai-coverage`**. It runs, for the application:

- `view:chain_coverage` (`application`, optional `prefixes`): seven fixed rows, one per link of the chain, each with
  `total`, `linked`, `missing`, `ratio` and five `missing_examples`: 1 `screen_to_entry_point` (templates that request
  an entry point or call code), 2 `entry_point_called` (entry points a template, code or another repository requests,
  `calls_remote` included), 3 `entry_point_to_code` (`code_implements`), 4 `entry_point_to_data` (entry points with a
  `reaches_data`, written by the chain command of section 6; 0 until it ran), 5 `code_to_table` (data access links
  whose target is a defined table), 6 `rule_to_code`, 7 `task_realised`. A link to a gap never counts; the prefixes do
  not apply to rows 6 and 7;
- `view:rules_coverage` (`application`, optional `prefixes`): three findings to choose the next perimeter of rules and
  journeys, one row per element with the finding's total in `count`, each cut at 400: `rule_without_code` (rules no
  code implements), `method_without_rule` (methods that realise a journey step and implement no rule) and
  `outside_journey` (entry points, templates and engine transactions that belong to no journey);
- `view:unread_material` and `list_pending_decisions {anchor_id: "application:<app>"}` (`counts.by_triage`:
  `reader_to_improve` and `reader_to_add` are reader work, `agent_resolvable` is a `kanopai-resolve` lot, `human` is a
  workshop);
- the witnesses of section 7.

How to read it and choose:

1. Keep only the links the mission's chosen use cases need (the cards say which).
2. The **weakest link** is the needed link with the lowest ratio, or the first link where a witness stops.
3. The **next action** is the cheapest rung that raises it (section 10): a reader variable before a view, a view before a
   small producer, a producer before an ontology. A `reader_to_improve` lot is a reading rule, never an agent pass
   element by element.
4. Measure again after the action, write both numbers in the journal, re-play the witnesses.

Stop raising a link when its witnesses reach level 4 and the deliverables the mission promised come out with a source
for every element. Then move to the next perimeter (section 12). If `kanopai-coverage` or one of its views is missing
from your hub, do the same reading by hand from `view:unread_material`, the queue counts and the witnesses, and record
the missing piece as a gap.

## 9. The cost check before adding a graph

Before loading a graph that is not in the plan, or an extra ontology, fill this card and record the decision in the plan
and the journal. Every line can be measured today; none needs a change to the hub.

| Line | How to measure it | Where it comes from |
|---|---|---|
| **Size** | the dry run of the reader on the source (`parse`, `scan`: counts of nodes and links), or for an agent producer: elements per document × documents | reader README |
| **Target population** | `get_graph` counts of the graphs the new links point to | the ontology's link targets |
| **Linking yield** | `validate_delta` on a sample of about 200 items: endpoints resolved against unresolved | `kanopai-onboarding` |
| **Fan-out** | links per new node × existing nodes touched, from the two lines above; above a few thousand touched nodes, every re-read of those graphs costs more | computed |
| **Reliability work** | gaps by reason in the sample; a hand check of 20 links (wrong ones counted) | sample |
| **Effect on others** | after a first submit, the submission's diff: `totals`, `by_type`, `gaps_by_reason`, `link_states_elsewhere`, `breaks_elsewhere` | `get_submission` |
| **Tokens** | for agent work, the run report; by default the mission's figures below | journal |
| **Gain** | how many of the mission's questions, views and deliverables need it, and how often they are asked (principle 4) | the plan |

Orders of magnitude from the mission, to use until you have your own:

| Work | Order of magnitude |
|---|---|
| Rules of one journey, first agent pass | 27 rules of 47 in 12 minutes, about 130,000 tokens |
| Rules of one journey, two passes with a verifier | 40 to 43 rules of 47; 0.3 to 0.5 million tokens and about 1.5 hours of workflow |
| One journey described blind from the hub | 12 minutes; the 7 expected steps found |
| An ontology proposed, decided and loaded on site | 30 minutes to 1.5 hours |
| A small reader for a format no reader reads | 30 minutes (batch entries) to 1.5 hours (a database catalog) |
| Adapting the reference readers to a first real Java code | about 20 hours (section 10) |

Decide: **load** when the gain is recurring and the fan-out is bounded; **compute on demand** (an agent analysis that
leans on the hub, each answer with its evidence) when the question is asked once; **defer** when the linking yield of
the sample is low and no reading rule would raise it. When two options cost very differently, stop and ask the
consultant with both costs and a recommendation.

## 10. Adapting, and the Java recipe sheet

Skill: **`kanopai-adapt`**: the ladder of recourses (1 a reader's configuration, 2 a project skill, 3 a stored view,
4 a small producer or a delta, 5 an ontology proposal, 6 the fork of an existing tool), measure every step, the gaps
file, the journal, when to stop and ask. For each adaptation: the need in one sentence, the cheapest rung, a measure
before, a sample then the whole, a measure after, the witnesses re-played, 20 links checked by hand, and an independent
sub-agent asked to refute the result without being told the conclusion. Withdraw what it refutes.

### The Java recipe sheet

The mission spent about 20 hours adapting the reference readers to a real Java code. Most themes come back on any
multi-module Java application. The corrections written there do not ship in the product; this sheet says how to get
through each theme again, cheapest rung first. A rung-4 correction posed by hand in a reader's graph is erased by the next run
of that reader unless it is a contribution of the agent (section 11); keep it as a script in any case, to make it again on another hub.

| Theme | Will you meet it? | Rung | Measure before and after | Witness | Mission time |
|---|---|---|---|---|---|
| **Call resolution**: homonyms resolved through imports, the receiver's type of injected fields, variables and chained calls, factories, static call against field, overrides posted as calls | yes, any multi-module Spring code | 4 over `technical`, as a replayable script; only an import or a declared type is evidence, never a guess; several candidates stay an ambiguity gap | `list_gaps {graph_id: "technical/<app>", gap_reasons: ["unresolved_target"]}` count; share of calls between modules whose target is imported by the calling file | three controllers whose expected service is known; 20 links checked by hand | about 8 h |
| **Interface to implementation** | yes, every layered application | 4: a link from the implementation's method to the interface's method, signature checked | interface methods with an implementation link, over all interface methods | a witness whose path crosses an injected interface | about 1 h |
| **Entry points and URLs**: paths from constants, absolute URLs and context roots, servlet dispatch forms, computed URLs, Spring paths, dynamic includes | constants in paths: often; servlet dispatch: older applications | 1 first: `DISPATCH_PARAMETERS`, `VIEW_RESOLVERS`, `OPENAPI_CONTRACTS` (`app/producers/web-ui/README.md`); then 4, cross-checked with the published contract | the `ignored` counters of `kanopai producer web-ui parse` (such as `jaxrs_path_not_literal`); share of pages with a resolved target | the witnesses' entry points reach level 1 | about 5 h |
| **Data access and database**: helper DAOs, HQL, entity names, procedure classes, a database known only by its live catalog | catalog extraction: often; helper DAOs: older code | 1 first: `HIBERNATE_CONFIGS`, `JPA_UNITS`, `PROCEDURE_BASE_CLASSES` (`app/producers/data-access/README.md`); then 4; a live catalog read by a small reader (rung 4, read-only queries) | `view:tables_without_ddl`; methods to tables against a hand list | the witnesses reach level 4 | about 3.5 h |
| **Batch and scheduled entries** (`@Scheduled`, Quartz, job XML, `main`) | yes in most Java back ends | 4 with the existing entry point type when it can hold them, else 5 | entry points without a screen, against a hand count of jobs | one batch witness | about 0.5 h |
| **Set-up**: adoption, exclusions | yes | 1 (`kanopai-codegraph`: exclusions, `SUBMIT_EXCLUDE_DIRS`) | files and nodes indexed; `external_dependency` gaps | none | about 1 h |
| A client-specific transaction engine | no: specific to one client | out of this sheet: `kanopai-adapt` from the start | | | about 2.5 h |

## 11. Corrections in a reader's graph

A correction in a reader's graph is a contribution: a pure delta submitted by the agent (its key may write in the
reader graphs), adding what the reader missed (a node, a link). The reader's next run keeps it: the readers declare
`keep_contributions: true` in their header, so their replace of the graph retires only what they read before, never
what another principal posted since, and the number kept shows as `kept_contributions` in the diff. The links of other
graphs to a contributed node stay intact. A contribution on code that disappears is retired with it
(`retired_cause: endpoint_removed`).

A wrong element of the reader is contradicted by evidence (`add_evidence`, polarity `contradicts`, settled by a human
arbitration when needed), not removed or re-submitted: evidence survives a re-run, a removal does not (the reader
revives the element at its next run). To know why something was retired, read `retired_cause` on the element
(`get_element`, or `find_elements` with `include_retired`): `replace_scope` (the reader no longer reads it, or a
replace retired it), `removed` (a principal's explicit decision), `endpoint_removed` (it followed an endpoint that was
retired). A tombstone made before this version has no cause; `get_history` still shows the reason of its event.

Rules for the work on site:

1. **Every contribution is made by a script** kept in `<project>/kanopai-runs/`, so that it can be made again on
   another hub. These scripts are not replayed after a re-run of a reader: the hub keeps the contributions.
2. **Count the contributions after each re-run**: the `kept_contributions` of the reader's diff. A count that drops
   without a code change is a lost contribution. Re-play the witnesses.
3. **Remove a contribution once the reader reads that fact itself**: a contribution keeps its agent origin and stays
   after the code drops the fact, unless the code under it disappears. The coverage statement lists the contributions
   kept per reader graph (`kanopai-coverage`).
4. A contribution posted by the agent is never an edit of the reader's own element: if the reader emits the key, the
   reader's next run overwrites the element.

Limits: one principal reads several graphs in some hubs (data-access and descriptors share `scan`), so a contribution
is told from a reader's element only by its principal; an element posted earlier under another principal than the
reader's (an old principal name, a manual load with the operator's key) is now kept instead of retired. A hub
created before this version has an `agent` entry without write on the reader graphs: the consultant adds
`technical/*`, `web_ui/*`, `transaction_engine/*`, `data_access/*` and `database/*` to its `write.graphs` in
`config/principals.yaml` and restarts (`kanopai-operate` section 3); until then a contribution is refused. Its
readers keep the old behaviour until they run with this version's code.

### Following the code

After a re-read, the graph of rules and journeys tells which of them rest on code whose body changed while its key
stayed the same: the code reader fingerprints each symbol (`body_hash`, ontology `technical@1.1.0`) and the hub flags
the links of other graphs to a symbol whose fingerprint changed (`link_state` `derived`, cause `code_changed`, status
`to_confirm`). `view:to_review` (parameter `graph`: `functional/<app>` or `process/<app>`) lists the rules and steps
concerned with the code key, its citation and the technical graph version where the change was read
(`since_version`). The git comparison by hand is no longer needed. A flagged link goes away when the link is
re-submitted with fresh code evidence after the code was re-read (`kanopai-rules`); re-submitting without re-reading
clears the flag for nothing.

The diff of the re-read counts these links in `to_review_elsewhere`; they are not breaks (`breaks_elsewhere`) and they
do not make the re-read reviewed.

What the hub does not flag, to say in the deliverable:

- a change in a comment or in a blank line inside the body: a comment counts as body and flags (blank lines and
  indentation do not);
- the shift of an overload (the `~n` of a key) after an overload is added or removed;
- new behaviour in new code: it is uncovered code, the job of the coverage;
- an element that cites the code only by evidence, with no link to it;
- a graph read at `technical@1.0.0`: its first re-read at 1.1.0 flags nothing (one reviewed submission,
  `ontology_version_change`); a change flags from the second re-read on;
- a file the reader could not read the same as CodeGraph did: its symbols have no `body_hash` (the run log says
  `fingerprints: <n> of <m> symbols`).

## 12. Agent completion by perimeter

Rules and journeys are completed by an agent **one perimeter at a time**: a journey or a module, given by its entry
points and its path prefixes (`view:perimeter_resources`). Never the whole application.

- **Rules of one journey**: skill **`kanopai-rules`**: rules written from the code in two passes, the second with a
  verifier sampling rules against the code, the writer bounded to one process and searching before creating. Budget per
  journey: section 9.
- **The journey itself**: `kanopai-process` (perimeter header with what it covers and excludes).
- **The queue after a pass**: `kanopai-resolve`, one lot of 50 elements at most, one family at a time.
- Report the tokens and the time of each perimeter in the journal; the next perimeter is planned from them.

### The status of what the agent writes

One wording, for every skill:

- **A statement read from code** (a rule whose condition the agent read at a `path:line`, a step realised by a method,
  a link to a method) is posted at once, with its witness level: the hub derives the level from the evidence, and code
  evidence from the `agent` principal gives `asserted`. No review is needed for it, and none is waited for.
- **A functional statement** (what a rule means for the business, a journey's steps and names, anything taken from a
  document or deduced) is a **hypothesis** until a workshop confirms it or the consultant gives his recorded go
  (section 14). The deliverables say so: an `asserted` rule is what the code checks, not yet what the business wants.

A rule that no independent verifier checked (`kanopai-rules` section 5) is still posted, with that fact in the journal
and the deliverables.

## 13. Completion by peers

What the code does not settle goes to people: the queue (`kanopai-resolve`), interviews and workshops
(`kanopai-workshop`): prepare the questions from the hub, hold the session, deposit the answers as evidence. A rule
confirmed in a workshop becomes confirmed; one refuted is marked so, with the session as evidence.

## 14. Approval when the consultant is alone

Tools never review, and nobody approves what was submitted by him or on his behalf. On a single workstation the agent
performs the approval **on the consultant's explicit go**, recorded in the consultant's name with his words, when the
hub is configured for it: the field zip's `config/principals.yaml` declares `solo_reviewer: operator` (the solo
review mode; `kanopai-operate` says how, and `kanopai keys` prints "solo review mode" when it is on). The record carries
`review_mode: "delegated_go"` and `decided_by: <the consultant>`.

1. Show the consultant what waits: `get_submission` (the diff: totals, by type, gaps by reason, breaks elsewhere, the
   reasons it needs a review) or the proposal, and what approving or rejecting will do.
2. Ask for the go in one sentence. Only the consultant's own answer to that question is a go; a go covers one submission
   or one proposal.
3. Run the command with his words, quoted exactly:

   ```sh
   kanopai review <submission> approve --go "<the consultant's words>"
   kanopai review <submission> reject --go "<the consultant's words>"
   kanopai decide <proposal> approve --go "<the consultant's words>"
   kanopai decide <proposal> reject --go "<the consultant's words>"
   ```

4. Check with `get_submission` that `decided_by` is the consultant; write the approval, its reason and the go in the
   journal.

Never approve without a go, never read a key to approve, never use another principal's key. When the mode is not
configured (no `solo_reviewer` line in `config/principals.yaml`, so the commands above refuse), stop: the consultant
decides in the hub's "Revue" page. For a proposal, `kanopai decide ... approve` also takes `--producer`, `--principals`
and `--families`; the commitment defaults to the consultant's agent and the families the proposal names.

## 15. Exploiting and delivering

- **A question asked once**: answer it from the hub with the read tools (`find_elements`, `traverse`,
  `anchor_neighbourhood`, `get_evidence`, `run_view`; `kanopai-use`), each element with its source. Load nothing more.
- **A question that comes back**: a stored view (`kanopai-view`), approved as in section 14.
- **The deliverables**: `kanopai-impact` (use case 1), `kanopai-chain` (use case 3), `kanopai-document` (use case 4).
  Every statement carries its level; hypotheses are written as such.
- **Upward impact**: `view:code_reach_up` (`application`, `element`: a method, a class, or a rule, a screen or an engine
  step through the code that implements it) climbs the calls by a bounded shortest path (six calls, 2,000 callers at
  most), then to the entry points, the templates and remote callers (`calls_remote`) that request them, the engine
  transactions and the journey steps; one row per element with its layer and hops (used by `kanopai-impact`).
- **The chain**: `view:entry_point_chain` (`application`, optional `element`: an entry point or a screen) gives each
  table an entry point reaches, with hops, operations and path, or its break (`no_code`, `no_data`);
  `view:table_writers` (`application`, `table`) gives the entry points and screens that reach a table, writers first.
  Both read the derived link `reaches_data` of the chain command (skill `kanopai-chain`).
- **What goes back**: the journal (`skills/_kit/JOURNAL-TERRAIN.md`), the gaps file (`skills/_kit/KANOPAI-MANQUES.md`)
  and the inventory at the end of the journal (`kanopai-adapt` sections 5 and 6), anonymised from the first line.

## 16. Reflexes

1. Measure before and after every adaptation, and keep the old state aside before any write.
2. Try the cheapest rung first; keep every on-site tool replayable by one script, in a fixed order.
3. Calibrate a tool on a hand-judged sample (50 calls, 25 rules, 15 links) before letting it write.
4. Have a second agent try to refute every measure and every tool; on the mission it refused four of five coverage
   measures at the first pass.
5. Re-play the witnesses after each change; a coverage table with its history catches regressions.
6. Never choose among candidates: not found is an unresolved reference, several candidates is an ambiguity gap.
7. After every re-read, read the diff of each reader (`kept_contributions`, `to_review_elsewhere`, `breaks_elsewhere`),
   then `view:to_review`; re-read each flagged method before restating its rule.
8. Let the hub give the structure and read the code for rule conditions; write a journey in two passes.
9. Check a source against an independent one (a published contract, an existing tool's analysis) before trusting a
   path or a count.
10. Before a heavy load, check disk, adoption and exclusions; keep the client's names out of scripts that travel.
11. Record every approval made on the consultant's go, with its reason, in the journal.

## 17. Known limits of v0.26

What the product does not do yet, with the way through. Read it before promising a deliverable.

| Limit | What you see | Way through |
|---|---|---|
| **Code files no reader indexes** (`.groovy`, `.ftl` outside the screens reader, `.kt`, scripts, any extension CodeGraph does not parse) | absent from `technical/<app>` with no gap, and silent in `view:unread_material` | count them by extension on the code copy and write the counts in the journal and the gaps file: `find <code dir> -type f \| sed -n 's/.*\.\([^./]*\)$/\1/p' \| sort \| uniq -c \| sort -rn`; compare with the files indexed (`get_graph` counts); a format that matters is a rung-4 reader (`kanopai-adapt`) |
| **Calls made by name** (a service engine dispatching on a service name, a message bus, reflection) | `view:code_reach_up` stops at the method that dispatches, without a warning; its rows look complete | search the name in the code, then run the view again from the callers found; write the hop in the deliverable as found by hand, not from the hub |
| **`view:code_reach_up` climbs one hop above an engine transaction** | from a rule held by an engine check, it gives the code that runs the transaction, not the entry points above that code | run the view again with that code as `element` |
| **A delete or an update on an entity held in a variable** (`session.delete(find(id))`, `Customer c = find(id); session.update(c)`) | the data-access reader has no types: the access reads as `select` only, or not at all | check the writers of a table by hand in the code before an impact statement on writes; a reading rule is reader work (gaps file) |
| **The chain does not follow the transaction engine** | an entry point whose service runs an engine transaction (`runs_transaction`) shows the tables the service reads, not those the transaction's steps write | read the transaction's steps and actions (`traverse` from the transaction in `transaction_engine/<app>`) and add the tables by hand, marked as such |
| **A class mapped to a table and only instantiated on the path** (`new Order(...)` of a class an entity mapping ties to `ORDERS`) | the chain reaches that table from the entry point with an empty operation list, as if it read or wrote it | treat that row as "the code builds an object of this table", not as an access; find the real reads and writes in the services and the transaction's actions, and write them by hand, marked as such |
| **`view:rule_perimeter` and `view:task_code_paths` do not cover a rule's impact** | for a rule held by an engine check, `rule_perimeter` gives a couple of rows and nothing of the journey task the rule realises; `task_code_paths` stops at the task's own code, not the engine steps behind it | read the rule's `realizes` links with `traverse` from the rule in `functional/<app>`, then run `view:code_reach_up` from the service method that runs the transaction (it climbs to the entry points, the templates and the front's calls) |
| **A corrected seed view never reaches an existing hub** | at each start the launcher submits only the seed views the hub does not hold, by key: a view corrected in a newer zip stays old on a hub that already has it | submit the view from the zip's `config/seed-views.ndjson` as a `views` submission (`kanopai-view`), approved on the consultant's go (section 14); or start on a new data folder |
| **A view refused with `PARTITION_REQUIRED` on one hub and accepted on another** (a hub started from an earlier v0.26 zip, or a view you wrote) | `run_view` refuses the view with `partition_scan`; the same view passes on another hub or later, because Neo4j planned it from other statistics | for a seed view, submit its text from the newest zip (the row above); in your own view, name the index of each start point (`USING INDEX SEEK n:Node(graph_id, natural_key)`) and filter what you reach by expansion with `NOT x.retired` instead of `x.retired = false` |
| **No `database` graph without DDL** | the database reader reads SQL scripts only | see section 6; a model in another form (an entity XML) is a rung-4 reader |
| **Readers that replace their graph** | what another principal posted in a reader's graph is kept by the reader's next run (`kept_contributions`); an element of the reader that was removed or re-submitted by hand is revived or overwritten | contribute by pure delta as the agent, contradict a reader's wrong element by evidence (section 11) |
| **"To review" after a code change** | a rule or step is flagged only when a link of it reaches code whose body fingerprint changed; a comment-only edit flags, an overload shift, new code and an element that cites the code only by evidence do not; a hub whose technical graph is still at `technical@1.0.0` flags from its second re-read at 1.1.0 | `view:to_review`, then the limits listed in section 11 |
| **A method removed from the code** | the rule that cited it becomes `to_confirm` with an `orphaned` link and is not in `view:to_review`; the journey writer's next pass ties the rule to a declared gap and reports it (`removed from the code`) | the diff of the re-read and the writer's report name it: cite in the description file the method that carries the rule now, or retire the rule (`skills/kanopai-rules`, section 12) |
12. Write the journal entry and the gap at once, anonymised from the start.
