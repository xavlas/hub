# The EIL demonstrator: from code and documents to a question answered

A ten-minute, read-only demonstration on the toy application (`fixtures/toy-webapp`), played on the field zip. It answers
the framing note of an "enterprise intelligence layer" demonstrator: show how code and documentation become structured,
queryable knowledge that understands an application, analyses a change and prepares a modernisation. **The graph is a
means, not the product shown**: the demonstration shows answers and deliverables, never the whole graph.

Built by the EIL chantier (`docs/EIL-DEMO-BRIEF.md`, 2026-10-21) and rehearsed on a fresh zip hub; the three
deliverables of the rehearsal are in `docs/examples/eil/`.

## 1. The five levels, what the hub shows at each, what it cost

| Level | What is shown | What produced it | Effort |
|---|---|---|---|
| 1. Sources | the repository on one side (33 source files of the toy), a functional specification on the other (`fixtures/toy-webapp/spec/SPEC-TOY.md`: three screens, two treatments, four business rules) | nothing yet: the sources as they are | none |
| 2. Code graph | `technical/toyapp` in the explorer: files, classes, methods, calls, 254 unresolved references declared as gaps | CodeGraph 1.6.2 through `kanopai index` and `submit`, deterministic | seconds; minutes on a large repository (the index can be adopted when it exists) |
| 3. Technical analysis | screens and entry points (`web_ui`: JSP, FreeMarker, Velocity, servlets, Spring and CXF routes, OpenAPI), the transaction engine (`transaction_engine`: transactions, steps, checks, actions), where the Java reaches the data (`data_access`: SQL strings, procedures, Hibernate entities), the bases (`database`: one graph per schema); the cross-graph views `task_code_paths`, `datum_whereabouts`, `perimeter_resources`, `unread_material` | the deterministic readers, each with its evidence (file, line) and its declared gaps | seconds per reader on the toy; minutes on a large repository; a day of configuration per new technology |
| 4. Functional analysis | `functional/toyapp`: the specification's requirements, screens, treatments and **business rules**, each rule linked to the screen that applies it, the code that implements it, the data it reads; the service map `process/toyapp`; the rules confirmed or refuted in workshops | an agent run with `skills/kanopai-rules` (here the delta of `fixtures/toy-webapp/spec/functional-toyapp.ndjson`), the workshops | an hour of agent per document; one workshop per journey |
| 5. Linked graphs | one question answered across every graph: `view:rule_perimeter` lists what a rule reaches at one and two hops in the functional, technical, web UI, engine, data access and database graphs; `view:rule_map` draws it | the catalog of versioned ontologies whose links cross the graphs, the anchors that scope them | none at demonstration time: it is the kernel |

The distinction the note asks to clarify: the **code graph** is the index as CodeGraph produces it (symbols and calls);
the **technical analysis** is what the deterministic readers add on top (screens, routes, transactions, data accesses,
schemas) and link to it.

## 2. The guiding journey: "I must change this business rule"

The question: *an order is cancelled only while it is open and not invoiced; I must change this rule: where does it
apply, what must be changed or retested?* Played with the skill `skills/kanopai-impact` as the agent, the Views screen
as the room's display.

| Step of the note | What is done | What the room sees |
|---|---|---|
| 1. Start from a screen or a rule | `search_existing` on "cancel" finds the rule `rule:order-details:cancel-only-an-open-order-that-is-not-invoiced` (and the screen `screen:order-details`, the treatment `ORDER_CANCEL`) | the rule and its requirements, with their status `hypothesis`: the document says so, nobody has confirmed it yet |
| 2. Find the components and the data | `view:rule_perimeter` on `application:toyapp` and the rule | 31 rows in 150 ms: the screen and the treatment that apply the rule, the method `OrderService.cancel` and the route `POST /ws/orders/{id}/cancel` that implement it, the check `CustomerActiveCheck` of the engine, the columns `ORDERS.STATUS` and `CUSTOMER.IS_ACTIVE`, two **gaps**: the check `OrderOpenCheck` and the column `ORDERS.INVOICED_AT` the specification names and the code lacks |
| 3. Explore the useful dependencies | `view:rule_map` on the same parameters; the Mermaid action of the Views screen | a map of 32 elements and 37 links, the rule in red; the Mermaid text copied in one click |
| 4. Report the impacts | the skill's reading rule: a row is *to change* (it applies, implements, runs or stores the rule) or *only reached* (it calls or shows the code: retested, not modified) | 8 elements to change, 13 only reached, 2 gaps, 3 questions for the experts |
| 5. Produce a deliverable | the three files assembled from the rows: `IMPACT.md`, `DEPENDENCIES.md`, `TEST-BOOK.md` | `docs/examples/eil/`: the impact analysis with its sources and statuses, the diagram, a test book of nine tests by screen, entry point and transaction, two of them "not testable yet" because of the gaps |

What the deliverables show that a reading of the code does not: the rule's **status** (a specification claim until a
workshop confirms it), the **gaps** (the invoiced condition exists nowhere in the code: the rule is only half enforced
today), and the **versions of the graphs read** (the analysis is reproducible and dated).

## 3. The ten-minute script

1. (1 min) The entry page `/parcours`: the four journeys; pick « Règles métier ».
2. (1 min) The explorer on `application:toyapp`: the graphs and their counts; open `functional/toyapp`, the rule.
3. (2 min) The Views screen, `view:rule_perimeter` with the rule: read the rows aloud by `via`; point at the two gaps.
4. (1 min) `view:rule_map`, the map, the **Mermaid** action: paste the text in any Markdown viewer.
5. (3 min) Open `docs/examples/eil/IMPACT.md` and `TEST-BOOK.md`: the sections, the statuses, the questions for the
   experts; say how the skill produced them from the rows and nothing else.
6. (2 min) The queue (« File de validation ») on the application: the rule and its requirements as questions for the
   business; « Préparer un entretien »: this is how a `hypothesis` becomes `confirmed`, and how a "no" becomes an
   arbitration.

## 3 bis. The ten-minute script on Apache OFBiz (the demo hub, from the home page)

Written after the browser tour of 2026-10-22 on the demo hub (`kanopai-v0.19-78-ge8a8ead`, round 4 of the frontend,
`docs/FRONTEND-ROUND4-BRIEF.md`). OFBiz has no functional graph: the business rules are the tasks of the order-to-cash
service map and the checks of the services.

1. (1 min) **Accueil** on « Apache OFBiz »: what it is made of (code, screens and URLs, services, data accesses,
   database, process, each with its known elements and its unresolved references apart), then **the system map**: the
   platform at the centre, its ten components around it, the thickness of a line is the number of links. Click
   « OFBiz Order ».
2. (1 min) Order's home: its process, its layers. « Ses couches »: Écrans 497, URL 772, Services 467, Code 103 methods,
   Tables 44, with the links between consecutive layers in French; each count opens the graph filtered on its type.
3. (2 min) **The process** « Order to cash » (under « Les processus » on Order's home): 19 tasks painted « affirmé », each with its line
   « 3 écrans · 3 URL · 3 méthodes · 4 tables »; click a task: « Réalisé par », the screens, URLs, Java methods and
   tables by name, and the sentence that says the link is a hypothesis an agent will verify.
4. (2 min) **Vues**: the questions the hub answers on this application. « Chemins vers le code »: one block per task,
   its code and its tables. « Périmètre d'une règle »: type « store », pick « Store the order »: the tables, methods and
   services at one hop, the code that touches the same tables at two; « Mermaid » on « Carte d'une règle ».
5. (2 min) **File de validation**: nothing is hidden and nothing is invented. 11 decisions out of perimeter (libraries:
   86,391 elements, hidden with their count), « Lecteur à améliorer » (67,826 elements a reader rule will settle, with the
   rule named), « Seconde passe d'agent » (three families of the service map, 278 elements): « Lancer la seconde passe »
   copies one prompt for a lead agent in Claude Code, which launches one sub-agent per family.
6. (2 min) What a person is asked: after a pass, what the agent could not settle comes back as a question for the
   business with the agent's note; « Préparer un entretien », the workshop, « Revue » for the steward. The questions
   section is empty until then, by design: the hub asks a person only what neither the code nor an agent settles.

## 4. Demonstrated, to build, exploratory

| Support | Journey 1: understand | Journey 2: dependencies and impacts | Journey 3: business rules | Journey 4: crossing technical and functional |
|---|---|---|---|---|
| Simple application (the toy) | **demonstrated** (explorer, perimeter, unread material) | **demonstrated** (rule perimeter, map, Mermaid, impact analysis, test book) | **demonstrated** (specification → rules → code and data; workshops) | **demonstrated** (cross-graph views, versions) |
| Sizeable monolith (Apache OFBiz, `docs/OFBIZ-DEMO-BRIEF.md`) | **demonstrated**: 26 graphs loaded in four minutes by demo-only readers (entity model, widget screens and controllers, services and SECA rules, entity accesses), the explorer and `unread_material` on `application:ofbiz-order` | **demonstrated** on the technical side (`perimeter_resources`, `datum_whereabouts`, `rule_perimeter` from a service's check); the business rules of the documentation are the next step | to build: the functional reading of the OFBiz documentation (the order-to-cash service map is the first agent run) | **demonstrated**: the cross-graph views on the loaded graphs |
| Several applications | **demonstrated** on OFBiz: one platform anchor (`application:ofbiz`) for the technical graph and the entity model, ten component applications with their own screens and services, cross-component SECA rules and shared entities visible from every component | same | same | same |
| Tickets, pull requests, commits, documentation | exploratory: evidence families and anchors hold them; a git reader is a small producer | exploratory | exploratory | exploratory |
| Run-time dependencies, environments | exploratory: the hub records only what a reader proves; a run-time trace would be one more reader | exploratory | exploratory | exploratory |

## 5. How to replay it

On the field zip (darwin or windows), with the repository's toy as the code:

```
kanopai start --port 3001 --bolt-port 7688 --http-port 7475
kanopai app add toyapp
kanopai index <repo>/fixtures/toy-webapp
kanopai submit
CODEBASE=<repo>/fixtures/toy-webapp APP=toyapp SCHEMA_DIR=db SCHEMA_OWNER=TOYAPP kanopai producer database run
CODEBASE=<repo>/fixtures/toy-webapp APP=toyapp SCHEMA_DIR=db-audit SCHEMA_OWNER=TOYAPP DATABASE_GRAPH=database/toyapp-audit kanopai producer database run
CODEBASE=<repo>/fixtures/toy-webapp APP=toyapp OPENAPI_CONTRACTS='**/openapi/*.json' RENDER_TAGS=toy:render:template:.vt TEMPLATE_FALLBACK_SUFFIX=_default EXTERNAL_TEMPLATE_ROOTS=charte,external kanopai producer web-ui run
CODEBASE=<repo>/fixtures/toy-webapp APP=toyapp TX_PROFILE=<repo>/fixtures/toy-webapp/tx-profile-wrapper.json kanopai producer transaction-engine run
CODEBASE=<repo>/fixtures/toy-webapp APP=toyapp PROFILE=java PROCEDURE_BASE_CLASSES=org.springframework.jdbc.object.StoredProcedure,com.toyapp.dao.ProcedureBase PROCEDURE_NAME_METHODS=procedureName HIBERNATE_CONFIGS=src/main/resources/hibernate/hibernate.cfg.xml=database/toyapp,src/main/resources/hibernate/hibernate-audit.cfg.xml=database/toyapp-audit JPA_UNITS=audit=database/toyapp-audit kanopai producer data-access run
kanopai producer functional submit <repo>/fixtures/toy-webapp/spec/functional-toyapp.ndjson
```

Then `/app/parcours`, and the skill `skills/kanopai-impact` with the rule above. The rehearsal of 2026-10-21 took
under two minutes from `start` to the functional graph, and the two views answered in 150 ms.
