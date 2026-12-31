# demo/ofbiz/screens: the screens and requests of Apache OFBiz, read by a demo-only reader

Part of the EIL demonstrator on a sizeable monolith (`docs/OFBIZ-DEMO-BRIEF.md`, decision 3). **Demo only: this package is
not in the field zip** (the zip packages `app/producers/<dir>` from an explicit list, `demo/` never enters it) and the
field producers are not touched. It writes the same ontology as `producers/web-ui`, in its version 1.2.0
(`catalog/web_ui/1.2.0.yaml`, proposal 16), which is the only piece that reaches the zip because the catalog is generic.

It reads, for the components of one application anchor, the front controller's request maps, the widget files (screens,
forms, grids, menus) and the FreeMarker templates they show, resolves the services and Java methods they name in the
technical graph, and submits one graph `web_ui/<application>` replaced as a whole on every run.

## What it reads

| In the repository | In the graph |
|---|---|
| `ofbiz-component.xml` of a component: its `webapp` elements (name, `mount-point`, `location`), its `service-resource type="model"` files | which web applications to read; the service definitions used to resolve `<service>` actions and events |
| `WEB-INF/controller.xml` of each web application (or the `controllerConfigURL` of its `web.xml`), with the controllers it `<include>`s | one `entry_point` of kind `controller_request` per `request-map`: url `<mount-point>/control/<uri>`, `http_method` `ANY`, `handler` the event (`service:<name>`, `service-multi:<name>`, `java:<class>::<method>`, `groovy:<path>`, `simple:<path>#<method>`), `declared_in` the controller file and the line |
| a `response type="view"` and its `view-map` (`type="screen"` with `page="component://.../X.xml#Name"`, `type="ftl"`) | `renders` from the request to the widget or the FreeMarker template (mechanism `view_response`) |
| a `response type="request"` (also `request-redirect`) | `navigates` between requests of the web application (mechanism `response_request`) |
| the XML files of `<component>/widget/` whose root is `screens`, `forms` or `menus` | one `template` of engine `widget` per named `screen`, `form`, `grid`, `menu`: key `template:<path>#<name>`, attributes `widget_kind`, `widget_name`, `title` (a literal title), `lines`, `content_hash` (of the widget's own lines); role `page` when a controller view shows it, `fragment` otherwise |
| `decorator-screen`, `include-screen`, `include-form`, `include-grid`, `include-menu`, `html-template` | `includes` between templates (mechanisms `decorator_screen`, `include_screen`, `include_form`, `include_grid`, `include_menu`, `html_template`); a missing `location` means the same file |
| the FreeMarker file an `html-template` or an `ftl` view names | a `template` of engine `freemarker`, read by the reader of `producers/web-ui` (imported: `readTemplate`): its `#include`/`#import` (`includes`), forms (`submits_to`), links (`navigates`), Ajax calls (`calls_ajax`) |
| `<service service-name>` actions | `calls_code` to the technical method that the service definition's `location` and `invoke` name (engine `java`; a `groovy` service resolves to the method named by `invoke` in the technical graph, else to the file node of its script: a top-level def is a `function`, which no `calls_code` or `code_implements` ends on) |
| `<script location>` actions | `calls_code` to the file node of the Groovy script when the technical graph has it |
| `form target`, `alt-target`, `link`, `hyperlink`, `lookup target-form-name` | `submits_to` (forms, method `POST`, with the form's fields) and `navigates` to the request, by name (`updateToy`, `updateToy/view`) or by absolute path (`/toy/control/main`) |
| a request's event (`type="service"`, `type="java"`) | `code_implements` from the technical method that implements it to the request |

The `<@ofbizUrl>request</@ofbizUrl>` macro of FreeMarker (with its `controlPath`) is replaced by the URL it holds before
the FreeMarker reader sees the template.

## What it does not read (the header's perimeter says so, `coverage: partial`)

Conditions of screens, sections, menus and menu items; the field definitions of forms; entity actions of widgets
(`entity-one`, `entity-condition`: the entity accesses are in `data_access`); the views of type `screenfop`, `screencsv`,
`screenxml`, `screenxls`, `screentext`; `include-portal-page`, `include-tree`, `html-template-decorator`; forms that
`extends` another; the themes and plugins; handlers, filters and preprocessors of the controllers.

## What it declares as a gap (never guessed)

| Case | Gap |
|---|---|
| a request of a web application of **another component** than the selected ones | `external_dependency`: read by the run of that component's application |
| a widget or FreeMarker template of **another component** (a decorator, an include, a view page, an `html-template`) whose application has a `web_ui` graph on the hub with that node | no gap: a cross-graph link `{key, graph: web_ui/<application>}` (`includes`, `renders`; `web_ui@1.2.0` admits `web_ui/template` there). A graph or node the hub does not hold: `unresolved_target` naming the graph, never a failed run. A component that no application covers (themes, plugins): `external_dependency` |
| a location, name or target built at run time (`${...}`), except `${parameters.X}` given by a `context-param` of a `web.xml` | `unresolved_target`, the name kept as written |
| a view, screen, template, request or service that nothing declares | `unresolved_target` |
| a service of an engine without code (`entity-auto`, `group`, `simple`, `interface`...) or a script that is not Groovy, a Groovy script the technical graph has no file for | `unsupported_format` |
| a request name that several web applications of the component answer | resolved to the web application whose controller shows the widget file, else the first declared, as a **guess** (inference evidence, level hypothesis) |

A `${parameters.mainDecoratorLocation}` location is resolved through the `context-param` of the `web.xml` of the
component's web applications; it is also a guess, since another web application could show the widget.

A request that an *included* controller of another component declares (the common controller included by every web
application) is an entry point of the web application, so that URLs that name it resolve, but what it shows and calls is left to
the run of that component.

## Running it

One run per application anchor, against a hub whose technical graph (`technical/ofbiz`) is loaded. From the repository:

```sh
APP=ofbiz-order REPO=ofbiz CODEBASE=codebases/ofbiz \
KANOPAI_MCP_URL=http://localhost:3000/mcp KANOPAI_API_KEY=... \
node demo/ofbiz/screens/src/main.ts run
```

Commands: `parse` (reads the technical graph through the MCP, writes the delta, prints counts: the dry run), `submit
[delta.ndjson]`, `run` (both). Exit codes as the other producers: 0 applied or parsed, 3 pending review, 4 codebase,
technical graph or delta unreadable, 5 anchors missing, 1 anything else.

| Variable | Default | |
|---|---|---|
| `APP` | required | the application anchor slug: `ofbiz-<component>` for a component of `applications/`, `ofbiz-framework` for the components of `framework/` |
| `REPO` | `ofbiz` | the repository anchor |
| `CODEBASE` | `/codebase` | root of the repository (paths are relative to it, as in the technical graph) |
| `COMPONENTS` | the components of `APP` | component names to read instead |
| `WEBAPP` | every web application of the components | web application names to read |
| `TECHNICAL_GRAPH` | `technical/<REPO>` | where methods and Groovy files are resolved |
| `KANOPAI_MCP_URL`, `KANOPAI_API_KEY`, `ON_BEHALF_OF`, `WORKDIR`, `DELTA_FILE`, `CHUNK_SIZE`, `ANCHOR_WAIT_SECONDS`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS`, `EXCLUDE_DIRS` | as the other producers | |

The principal is `web-ui` (`["tool", "inference"]`, graphs `web_ui/*`). A graph that already exists in 1.1.0 is migrated by a
replace that a steward reviews (`ontology_version_change`).

## Tests

`pnpm exec vitest run --project unit demo/ofbiz/screens`: the scan on `fixtures/toy-ofbiz/` (a copy in a temporary
directory, with the service definitions, Java sources and scripts that belong to the other areas of the fixture written
by the tests themselves), the delta checked by the kernel's own validation in `web_ui@1.2.0` (and refused in 1.1.0), and the
CLI against a fake MCP server (`test/fake-mcp.ts`, `test/hub.ts`). Nothing needs a hub, podman or `codebases/`.

## Structure

`src/codebase.ts` components, locations, services, Java classes by path; `src/controller.ts` controllers; `src/widgets.ts`
widget files; `src/scan.ts` the resolution; `src/delta.ts` the header and the items; `src/pipeline.ts` parse; `src/cli.ts`.
The MCP client, the chunked submission and the delta file reader are those of `producers/database`; the technical index
is that of `producers/data-access/hub`; the FreeMarker reader is that of `producers/web-ui`. The XML reader and the delta
merge are copies (a reader is copied, as the MCP client is).
