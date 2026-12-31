# Field chantier brief: web UI, transaction engine and initiative ontologies, their producers, the brief-assessment views

Decided by the product owner on 2026-10-19 after the analysis of a client's target delivery process (the analysis itself
stays in `local/`, client vocabulary). The repository is at `v0.10`: the hub, eight producers, the field zip, eight
generic skills. This chantier prepares the first field test, in two weeks, on a **server-rendered Java web
application** with a SOAP back-end: the hub must know the screens CodeGraph does not read, the back-end's configured
transactions, and hold an initiative (a business brief, its impacts, its workshops, its gates) next to the code.

Built in a cloud session on branch `feat/field-foundations` (no hub, no client code there: unit tests on a neutral toy
fixture only; the measurements on a hub are done locally afterwards and recorded in `docs/measurements/field.md`).

## 1. Decisions

| # | Decision | Why |
|---|---|---|
| 1 | **No kernel change.** Everything below is catalog files, producers, seed views, one skill. | The analysis showed the kernel holds the target process as it is: anchors (project, workshop), evidence, statuses, review, workshops, views. |
| 2 | Three new ontologies: **`web_ui@1.0.0`**, **`transaction_engine@1.0.0`**, **`initiative@1.0.0`**; two minor versions: **`process@1.1.0`**, **`data_access@1.3.0`**. All through the proposal path (`docs/proposals/README.md`), with their own section in `docs/DESIGN.md` 3. | Screens, configured transactions and initiatives are knowledge the current catalog cannot hold; the minor versions add a flag and three links to ontologies that otherwise fit. |
| 3 | Two new **deterministic** producers: `producers/web-ui` (JSP, JSPF, FreeMarker, Velocity, Vue single-file components, `web.xml` servlets with parameter dispatch, Spring MVC routes) and `producers/transaction-engine` (Spring XML transaction graphs: steps, checks, actions). A **Java profile** of `producers/data-access` (Hibernate `.hbm.xml` mappings, stored-procedure calls and native SQL in DAOs). | What CodeGraph 1.6.2 does not read, and where the business rules of such applications live (scriptlets, checks of the transaction engine). |
| 4 | The service map of the existing application is an **agent run** with the `kanopai-process` skill (one `process` per user journey), not a producer. | A journey is an interpretation of screens and entry points; it is validated in workshops, like the pilot's processes. |
| 5 | The brief of an initiative is read by a **project skill written on site** with `kanopai-project-skills`; this chantier gives it the ontology, the views and a generic skill `kanopai-brief-assessment` that says what to produce (need, impacts as hypotheses, gaps, open questions into a workshop session, the workshop support). | The brief format is the client's; the method is generic. |
| 6 | **Seed views** for the brief assessment: perimeter of an impact (map and table), where a datum lives (table), impacts of an initiative with their derived status (table), coverage of a target process by the existing one (table), resources of a perimeter by path prefix (table, prefixes as parameter). | The workshop support and the feasibility check are assembled from views; no new MCP operation. |
| 7 | The **workshop support** is a document assembled by an agent from the views (Markdown first; PPTX is a later consumer), versioned by the versions of the graphs it reads. The hub generates no document. | Keeps the kernel and the frontend out of document formats. |
| 8 | Models: Opus 5.5 at most on the ontology design and the `web-ui` producer; Sonnet on the rest. | Token budget. |

## 2. Facts to build on

- `catalog/<ontology>/<version>.yaml` grammar: `docs/DESIGN.md` section 3; a new ontology needs a description that says
  how to write to it, natural key templates with patterns, `gap` rules, link classes among the ten relation classes,
  `audience` key (`compose/config/audiences.yaml` has the defaults), and a mention in `docs/proposals/README.md`.
- `technical@1.0.0` already has `route` (Spring MVC routes read by CodeGraph) and `component` (Vue components) node
  types, and `file` nodes keyed by path: `web_ui` links to them, never duplicates them.
- `functional@1.0.0` has `screen`, `business_rule`, `webservice`, `document`, `change`, `requirement`: `initiative`
  reuses `document` semantics for the brief (a `brief` is a document of kind brief) only if the functional ontology is
  the right home; the agent decides and records why.
- `data_access@1.2.0` has the `descriptor` node and `descriptor_binding`/`descriptor_declares` links (the pilot's JSON
  descriptors): a Hibernate mapping file is a descriptor of the same kind.
- `process@1.0.0`: `process`, `lane`, `task`, `event`, `gateway`, `data_object`; `implemented_by` from technical and
  database programs, `realizes` from functional subjects, `uses_data` to database.
- `producers/process` and `producers/functional` are the models of an agent-run producer (delta validated and submitted
  by a CLI); `producers/database` and `producers/data-access` the models of a deterministic reader (parse, submit, run;
  chunks of 5,000; exit codes).
- The pilot measured that a code scanner resolves about 60 % of the calls written in templates and scriptlets: the
  remaining 40 % must be `gap` elements visible in the queue, never dropped.
- Templates: JSP files may be ISO-8859-1 with CRLF line endings; FreeMarker and Velocity templates are included from
  JSP by a tag or by `#parse`; a servlet dispatches on a request parameter (`task=`, `command=`, `action=`) to a method.
- The toy fixture for the tests: `fixtures/toy-webapp/` (a dozen JSP/JSPF, three FTL, three VT, two Vue components, a
  `web.xml` with four servlets, four Spring routes in Java, two `.hbm.xml`, a DAO with a stored-procedure call, two
  Spring XML transaction graphs). Written by the chantier, no client code, neutral vocabulary (`toyapp`).

## 3. What done means

- The five catalog files exist, validated by the server's ontology loader in unit tests (`server/test` has the
  pattern), described in `docs/DESIGN.md` 3.x and proposed in `docs/proposals/`.
- `producers/web-ui`: `parse`, `submit`, `run`; on the toy fixture it finds every screen, fragment, include, form,
  link and Ajax call, every servlet entry point and route, every scriptlet call to a Java class, and writes the
  `web_ui/toyapp` delta with `code_implements` links to `technical` nodes resolved through the MCP (mocked in tests)
  and `gap` elements for what it cannot resolve; unit tests assert the counts; a README states the rules and the limits.
- `producers/transaction-engine`: same shape on the two toy graphs (transactions, steps, checks, actions, links to the
  classes they name).
- `producers/data-access`: a Java profile with tests on the toy `.hbm.xml` and DAO.
- `compose/config/seed-views.ndjson` has the five views of decision 6, each with a unit test of its Cypher against the
  plan rules of `run_view` (`server/test` has the pattern).
- `skills/kanopai-brief-assessment/SKILL.md` and `skills/README.md` updated; `skills/kanopai-process` says how a
  journey of a web application maps to a process.
- `pnpm lint` and `pnpm test:unit` green; `docs/DECISIONS.md` part 14 records the agents' decisions in French;
  `docs/MVP-STATUS.md` section 12 (section 11 went to the frontend round 3, merged first) says what is built and what the local measurement must check (the field zip v0.11
  rebuilt with the new producers, the producers run on the toy fixture against a real hub, the views run).
