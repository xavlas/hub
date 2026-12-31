# OFBiz demo brief: the sizeable monolith of the EIL demonstrator, read by demo-only producers

Decided by the product owner on 2026-10-21, after the EIL demonstrator on the toy (`docs/DEMO-EIL.md`, `v0.17`). The
monolith support is Apache OFBiz, chosen on 2026-10-19 (`docs/OFBIZ-BRIEF.md` on `feat/ofbiz-onboarding` wrote the
first plan for the podman stack; this brief replaces it). Four decisions of the product owner frame the chantier:

1. **Scope**: the technical part in full (the index, the entity model, the screens and controllers, the services and
   their rules, the data accesses) by deterministic readers, then the **order-to-cash service map** by one agent run,
   validated by the product owner in a workshop. The functional specification (business rules from the OFBiz
   documentation) comes later.
2. **Nothing OFBiz-specific ships in the field zip**: the OFBiz readers live under **`demo/ofbiz/`**, workspace packages
   that reuse the producers' libraries and write the same ontologies; the zip packages `app/producers/<dir>` from an
   explicit list, so `demo/` never enters it, and the field producers are not touched.
3. **The hub is the darwin zip on this Mac** (as the rehearsals), unzipped in a demo folder, Neo4j at 2 GB; the readers
   run from the repository with Node against it.
4. **Anchors**: `application:ofbiz` (with `repository:ofbiz`) is the platform that carries `technical/ofbiz`,
   `database/ofbiz` (one entity model, one database) and `data_access/ofbiz`; one application anchor per business
   component of `applications/` (`application:ofbiz-order`, `-accounting`, `-party`, `-product`, `-manufacturing`,
   `-humanres`, `-marketing`, `-workeffort`, `-content`) and `application:ofbiz-framework` for the framework's webapps
   (webtools, common), each carrying its `web_ui/<app>` and `transaction_engine/<app>`, every one linked to
   `repository:ofbiz` (`application_has_repository`). The several-applications support of the demonstrator comes with it.

## 1. The codebase (measured on 2026-10-21)

`codebases/ofbiz/` (git-ignored, `.gitignore`), a shallow clone of `apache/ofbiz-framework` at branch `release24.09`
(commit `a12cafc`), 116 MB: 1,147 Java, 473 Groovy, 528 FreeMarker (`.ftl`), 399 JavaScript, 1,051 XML among which
14 `entitydef/entitymodel*.xml`, 117 `servicedef/services*.xml`, 10 `servicedef/secas.xml`, 177 `widget/*Screens.xml`,
139 `widget/*Forms.xml`, 18 `webapp/*/WEB-INF/controller.xml`; 215 AsciiDoc documents (`*.adoc`). Components:
`framework/` (base, common, entity, entityext, service, webapp, widget, webtools, security, catalina, datafile,
minilang, resources, start, testtools) and `applications/` (accounting, content, datamodel, humanres, manufacturing,
marketing, order, party, product, workeffort, commonext, securityext). Each component declares its resources in
`ofbiz-component.xml` (`entity-resource`, `service-resource type="model" | "eca"`, `webapp name mount-point location`).

What the OFBiz shapes are, for the readers:

- **Entity model**: `<entity entity-name package-name title>` with `<field name type>`, `<prim-key field>`,
  `<relation type="one" | "many" rel-entity-name fk-name>` with `<key-map field-name rel-field-name>`; `<view-entity>`
  with `<member-entity entity-alias entity-name>`, `<alias>`, `<view-link>`; `<extend-entity>` adds fields to an entity
  of another component. Field types are logical (`id`, `description`, `currency-amount`...), mapped to SQL types by
  `fieldtype*.xml` of `framework/entity`.
- **Services**: `<service name engine="java" | "groovy" | "simple" | "entity-auto" | "group" location invoke auth
  use-transaction>` with `<description>`, `<implements service>`, `<auto-attributes entity-name include mode optional>`,
  `<attribute name type mode optional>`, `<permission-service service-name main-action>`, `<override>`; `secas.xml`:
  `<eca service event="invoke" | "commit" | "return" ...> <condition field-name operator value/> <action service mode
  run-as-user/> </eca>`.
- **Screens, forms, controllers**: `<screens><screen name><section><condition/><actions>` (`<service>`, `<script
  location>`, `<entity-one entity-name>`, `<entity-condition entity-name>`, `<set>`) `<widgets>` (`<decorator-screen name
  location>`, `<include-screen name location>`, `<include-form name location>`, `<include-grid>`, `<include-menu>`,
  `<platform-specific><html><html-template location="component://..."/>`, `<container>`, `<link target>`,
  `<screenlet>`); forms: `<form name type target target-type>` with `<field name><hyperlink target>`, `<auto-fields-service
  service-name>`, `<auto-fields-entity entity-name>`; `controller.xml`: `<request-map uri><security https auth/><event
  type="service" | "java" | "groovy" | "simple" path invoke/><response name type="view" | "request" | "url"
  value/></request-map>`, `<view-map name type="screen" | "ftl" | "screenfop" page="component://.../widget/X.xml#Name"/>`;
  `component://<component>/...` locations resolve to `<root>/applications|framework|plugins/<component>/...`.
- **Data access**: Java `EntityQuery.use(delegator).from("Entity")...queryOne() | queryList()`,
  `delegator.findOne | findList | findByAnd | findCountByCondition("Entity", ...)`, `delegator.makeValue("Entity")`,
  `delegator.create | store | removeBy...`; Groovy `from("Entity").where(...).queryList()`, `makeValue("Entity")`;
  screens' `<entity-one>` and `<entity-condition>`; services' `auto-attributes entity-name` and `engine="entity-auto"`.

## 2. Decisions

| # | Decision | Why |
|---|---|---|
| 1 | **`web_ui@1.2.0`** (enriches 1.1.0, the only piece that reaches the zip because the catalog is generic): `template.engine` gains `widget` (an XML screen, form, grid or menu widget rendered by a widget engine) and `entry_point.kind` gains `controller_request` (a request of a front controller's request map, with its event as handler); draft, catalog file, proposal 16 section, loader and catalog tests as for 1.1.0. Nothing OFBiz-named in the ontology. | The existing enums cannot name a widget screen nor a controller request without lying. |
| 2 | **`demo/ofbiz/entity-model`** (`@kanopai/demo-ofbiz-entity-model`): reads every `entity-resource` of every `ofbiz-component.xml` (and `extend-entity`), writes `database/ofbiz` in `database@1.1.0` scoped on `application:ofbiz` and `repository:ofbiz`: an entity is a `table` (attributes `package_name`, `title`, `component`), a field a `column` (`type` the logical type, `sql_type` from `fieldtype*.xml` of the default `fieldtypepostgres.xml` when found), the primary key, a relation a `column_references` link per key-map (gap `unresolved_target` when the related entity is absent), a view entity a `view` with `references` to its member entities; evidence `configuration` citing file and line; `replace_scope: graph`; counts in the log. Tests on `fixtures/toy-ofbiz/entitydef/` (three entities, one extend, one view, one dangling relation). | The entity model is the database: no DDL files in OFBiz. |
| 3 | **`demo/ofbiz/screens`** (`@kanopai/demo-ofbiz-screens`): per component webapp (from `ofbiz-component.xml`), reads `controller.xml` (request maps → `entry_point` kind `controller_request`, url `<mount-point>/control/<uri>`, `handler` the event (`service:<name>`, `java:<class>::<method>`, `groovy:<path>`), `renders` to the view's screen or FTL, `navigates` for a `request` response), the widget files (`Screens`, `Forms`, `Grids`, `Menus` as `template` nodes of engine `widget`, key `template:<path>#<name>`, `includes` for decorator, include-screen, include-form, include-grid, include-menu, html-template (the FTL as a `template` of engine `freemarker`), `calls_code` for `<service>` actions (to the service's implementing method through `transaction_engine` is not an endpoint: to the technical method named by the service definition's `location` and `invoke` when the Java exists, else a gap), `<script location>` (the Groovy file node of the technical graph when CodeGraph indexed it, else a gap `unsupported_format`), `submits_to` / `navigates` for form targets and links (to the request entry point); the `.ftl` templates are read by the existing FreeMarker reader of `producers/web-ui` imported as a library (`includes`, forms, links, Ajax; if its API is not importable, a copy of the two functions with a note). Graph `web_ui/<application of the component>` in `web_ui@1.2.0`, scoped on the component application and `repository:ofbiz`, `TECHNICAL_GRAPH=technical/ofbiz`; the perimeter header says what is not read (menus' conditions, `screenfop`, the `common` theme). Tests on `fixtures/toy-ofbiz/widget/` and `webapp/` (two screens, one decorator, one form, one controller with three requests and two views, one FTL). | The screens and the navigation of the monolith, by component. |
| 4 | **`demo/ofbiz/services`** (`@kanopai/demo-ofbiz-services`): per component, reads `service-resource type="model"` files and `secas.xml`, writes `transaction_engine/<application of the component>` in `transaction_engine@1.0.0`: a service is a `transaction` (`code` the service name, `class` `<location>::<invoke>` or the engine, attributes `engine`, `auth`, `use_transaction`, `description`), with one `step` (`invoke`) that holds: a `check` per `permission-service` (`class` the permission service name) and per `implements` (`class` the implemented service), an `action` per SECA rule whose trigger is this service (`code` the action service, attributes `event`, `conditions` as text, `run_on_error`), `code_implements` from the technical method `location::invoke` (Java; a Groovy location is a file node when indexed) and `calls`-like links are not written (the ontology has none: the SECA action's target service is named in `code`, and a `next_step` link is written when the action service belongs to the same graph, from the trigger's step to the target's step); `auto-attributes entity-name` is recorded as an attribute `entities` on the transaction for the data access package. Tests on `fixtures/toy-ofbiz/servicedef/` (three services of three engines, an implements, a permission service, two SECA rules). | The services and their rules are the engine of OFBiz. |
| 5 | **`demo/ofbiz/data-access`** (`@kanopai/demo-ofbiz-data-access`): reads the Java and Groovy of the whole repository and the widget `<entity-one>` / `<entity-condition>` actions and the services' `auto-attributes` and `entity-auto` engine, writes `data_access/ofbiz` in `data_access@1.3.0` scoped on `application:ofbiz`: one `embedded_sql` per (code element, entity) with `host: other`, `usage` read or write by the call (`makeValue`, `create`, `store`, `remove*` write; `find*`, `from(...)` read), `statement` the call text, the source the technical method or file (resolved in `technical/ofbiz` through the MCP as `producers/data-access` does), the target the table of `database/ofbiz` (an unknown entity an `unresolved_object`); a widget action's source is the screen template of the `web_ui` graph is not an endpoint of `embedded_sql`: it is recorded on the technical file of the widget XML when CodeGraph indexed it, else counted as not written. Tests on `fixtures/toy-ofbiz/src/` (a Java with two queries and a write, a Groovy with a query). | Where the code touches the entities, without SQL. |
| 6 | **`demo/ofbiz/load`**: the anchors delta (`anchors.ndjson`: the platform's repository link, the ten component applications with `application_has_repository`), a `load.sh` that runs, against a hub whose URL and keys come from `config/kanopai.env` of the zip, the whole sequence (anchors by the steward with the second steward's approval, `kanopai index codebases/ofbiz` and `submit` with `SUBMIT_EXCLUDE_DIRS=src/test`, then the four readers component by component), writing times and counts to `docs/measurements/ofbiz.md`; a `README.md` of `demo/ofbiz/` that says what is demo-only and how to run it; `pnpm-workspace.yaml` gains `demo/ofbiz/*`; a packaging test asserts no `demo/` path in the zip layout. | One command for the orchestrator; the measurements the demonstrator needs. |
| 7 | **The order-to-cash service map**, after the load: one **Opus 5.5** agent with `skills/kanopai-process`, reading the OFBiz AsciiDoc documentation of the order, product, party and accounting components and the loaded graphs through the MCP of the demo hub, writes `demo/ofbiz/process/order-to-cash.ndjson` in `process@1.1.0` for `process/ofbiz-order` (tasks, lanes, gateways; `ui_realizes` to the screens, `engine_realizes` to the services, `uses_data` to the entities, `implemented_by` to the code; gaps declared); the orchestrator submits it and the product owner validates it in a workshop in `/app`. Run by the orchestrator as a second phase. | Level 4 of the demonstrator on the monolith; the only agentic step. |
| 8 | Models: Sonnet, effort high on packages 2 to 5, medium on 6; five agents in parallel worktrees; each records its decisions in `docs/DECISIONS.md` part 22 under its own heading; `docs/MVP-STATUS.md` section 19, `docs/DEMO-EIL.md` section 4 and `docs/measurements/ofbiz.md` are the orchestrator's after the load. | Budget. |

## 3. What done means

- The five packages have unit tests on `fixtures/toy-ofbiz/` and a README; `pnpm lint` and `pnpm test:unit` green;
  the packaging test proves `demo/` is not in the zip; `catalog/web_ui/1.2.0.yaml` validated by the loader tests.
- On the demo hub: `technical/ofbiz` loaded (time and memory measured), `database/ofbiz` with its entities, columns and
  relations, `web_ui/ofbiz-order` with the order component's screens and requests, `transaction_engine/ofbiz-order`
  with its services and SECA actions, `data_access/ofbiz` with the entity accesses; the same for the other components;
  `view:perimeter_resources`, `view:unread_material` and the explorer answer on `application:ofbiz-order`; the counts,
  times and gaps in `docs/measurements/ofbiz.md`.
- The order-to-cash process submitted and shown in `/app`, its tasks as questions in the queue.
