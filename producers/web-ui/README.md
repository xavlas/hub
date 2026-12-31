# @kanopai/producer-web-ui

The deterministic reader of the web user interface of a server-rendered Java web application (`docs/FIELD-BRIEF.md`,
decision 3). It reads what CodeGraph 1.6.2 does not read (JSP, JSPF and tag files, FreeMarker and Velocity templates,
the servlets of `web.xml` and the request parameter they dispatch on), resolves the Java those name in the technical
graph through the MCP, and submits a `web_ui` graph, replaced as a whole on every run: `web_ui@1.4.0`
(`catalog/web_ui/1.4.0.yaml`, the latest version it writes) for a new graph, the version of the graph when it already exists (see "CXF endpoints").
Besides the servlets and the Spring MVC routes it reads the REST resources (JAX-RS) and the SOAP services (JAX-WS) that
Apache CXF mounts. Principal of the field zip: `web-ui` (tool, `[tool, inference]`).

## Commands

```sh
node producers/web-ui/src/main.ts parse [delta.ndjson]    # read the code, resolve the Java through the MCP (reads only), write the delta
node producers/web-ui/src/main.ts submit [delta.ndjson]   # open, append in chunks, close, poll, print the diff
node producers/web-ui/src/main.ts run [delta.ndjson]      # parse, then submit the file it wrote
kanopai producer web-ui parse                             # the same from the field zip
```

`parse` needs the hub: the technical graph is its input and must exist (exit 4 otherwise). The delta file is NDJSON:
`{"header": SubmissionHeader}`, then one `DeltaItem` per line.

| Variable | Default | Meaning |
|---|---|---|
| `APP`, `REPO` | required, `APP` | scope anchors `application:<APP>`, `repository:<REPO>`; graph `web_ui/<APP>` |
| `CODEBASE` | `/codebase` | repository root; paths are relative to it, as in the technical graph |
| `EXCLUDE_DIRS` | `node_modules,target,build,dist,.git,.codegraph,.svn,src/test` | directories not read: a bare name matches a directory of that name at any depth, and a path with a `/` (`src/test`) matches that run of directories at any depth, like the CodeGraph producer's `SUBMIT_EXCLUDE_DIRS`. Test code is left out by default: its HTTP calls are not calls between services in production. Setting the variable replaces the default. `SUBMIT_EXCLUDE_DIRS` (the hub's exclusions, `KANOPAI_SUBMIT_EXCLUDE_DIRS` of `config/kanopai.env`, passed by the launcher) is added to it, never instead |
| `WEBAPP_DIRS` | every directory holding `WEB-INF/web.xml`, else `src/main/webapp` | webapp roots, relative to `CODEBASE` |
| `TEMPLATE_ROOTS` | `WEB-INF/ftl,WEB-INF/freemarker,WEB-INF/vm,WEB-INF/velocity,WEB-INF/templates,WEB-INF/views` | where FreeMarker and Velocity names are looked up, under each webapp root |
| `VIEW_RESOLVERS` | `/WEB-INF/jsp/:.jsp,/WEB-INF/views/:.jsp,/WEB-INF/ftl/:.ftl,/WEB-INF/templates/:.ftl,/WEB-INF/vm/:.vm,/WEB-INF/vm/:.vt` | `prefix:suffix` pairs that turn a view name returned by a controller into a template, tried in order |
| `RENDER_TAGS` | none | `prefix:tag:attribute[:suffix]`, comma-separated: a custom tag that renders the template its attribute names (`x:templateVelocity:source:.vt`: `<x:templateVelocity source="a/b"/>` renders `a/b.vt`). `includes` link, mechanism `render_tag`; the name is looked up like a Velocity or FreeMarker name. `uri=<tld uri>:<tag>:<attribute>[:<suffix>]` replaces the prefix by the URI of the tag library (`uri=http://host/tags:templateVelocity:source:.vt`): the prefix is the one each page declares for that URI (`<%@ taglib prefix uri %>` or `xmlns:prefix`), so pages that use another prefix are read too. The URI keeps its colons; a last field that is empty or starts with `.` is the suffix |
| `TEMPLATE_FALLBACK_SUFFIX` | none | e.g. `_default`: a template name found nowhere is retried as `<dir>/<first segment before "_">_<suffix without its leading underscore>.<ext>`: `order/list_detail.vt` then `order/list_default.vt`, and `a/b.vt` then `a/b_default.vt`, before it becomes a gap; counted in the `parse` summary |
| `JS_LIBRARY_DIRS` | `lib,libs,vendor,node_modules,dist` | folder names (or paths with a `/`, from the webapp root or the repository root) whose `.js` files are libraries: never read for URLs, counted as `js_library_files` |
| `EXTERNAL_TEMPLATE_ROOTS` | none | names of template roots that live outside the repository (delivery variables). When set, a FreeMarker, Velocity or render-tag name no repository root resolves is a gap `external_dependency`, not `unresolved_target`; those roots are never read |
| `DISPATCH_PARAMETERS` | `task,command,action,method,op,cmd` | request parameters a servlet may dispatch on |
| `FRONT_CONTROLLERS` | `org.springframework.web.servlet.DispatcherServlet` | servlet classes that front the Spring MVC routes |
| `CXF_SERVLETS` | `org.apache.cxf.transport.servlet.CXFServlet,org.apache.cxf.transport.servlet.CXFNonSpringServlet` | servlet classes of Apache CXF: their `url-pattern` (without its `/*`) is the mount of the JAX-RS and JAX-WS endpoints, and they are no entry point of their own |
| `OPENAPI_CONTRACTS` | `**/openapi.json,**/openapi.yaml,**/swagger.json` | globs, relative to `CODEBASE` (`*` inside a segment, `**` across directories), of the OpenAPI and Swagger contracts whose `paths` are CXF routes (see "CXF endpoints"); files under the excluded directories are never read |
| `REMOTE_GRAPHS` | none | `web_ui/<application>[=<context path>]`, comma-separated: the web_ui graphs of the other parts of the application whose entry points the HTTP calls of this repository are matched against (see "Calls to the other repositories"). `=/orders` says the context path the part is deployed under, `=/` that it is deployed at the root. The graphs must exist: run the reader on those parts first. Naming this application's own graph matches the calls against its own entry points (one application loaded from several repositories in one folder) |
| `APPLICATION_PATHS` | none | The parts of a shared repository, JSON (`server/src/contract/applications.ts`), set by the launcher. Since 1.4.0: `application` (or `library`) on every template and entry point, and the host a call or a gateway route names restricts its targets to that part (see "Gateway routes and named hosts"). Unset: nothing changes |
| `ONTOLOGY` | none: the version of the existing graph, else `web_ui@1.4.0`, or `web_ui@1.5.0` when Windows screens are read | `web_ui@<version>` to write; set `web_ui@1.1.0` to migrate a graph that exists in 1.0.0 (a replace the kernel puts under review) |
| `TECHNICAL_GRAPH` | `technical/<APP>` | graph the Java is resolved in |
| `WORKDIR`, `DELTA_FILE` | OS temp dir, `WORKDIR/web-ui-<APP>.ndjson` | where the delta is written |
| `KANOPAI_MCP_URL`, `KANOPAI_API_KEY` | `http://localhost:3000/mcp`, none | MCP endpoint and key |
| `MFC_SCREENS` | `auto` | Windows screens (see "Windows screens"): `auto` reads them when a `.rc` file outside `EXCLUDE_DIRS` declares a dialog or a menu, `1` always, `0` never |
| `MFC_PLACEHOLDER_CAPTIONS` | `Dialog,Dialogue,Dialog1,Caption,Title,Titre,Untitled,Sans titre` | captions that name nothing: kept in `caption`, flagged `caption_placeholder`, never used as the title. A caption of one character or without a letter always is one |
| `CHUNK_SIZE`, `ON_BEHALF_OF`, `ANCHOR_WAIT_SECONDS`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS` | 5000, none, 600, 3600, 5 | as in the other producers |

Exit codes: `0` parsed or applied, `3` pending_review, `4` codebase, technical graph or delta file unreadable, `5`
anchors missing, `1` anything else (no `APP`, no key).

## What it reads, and the rules

| Source | What it becomes |
|---|---|
| Every `.jsp`, `.jspf`, `.jspx`, `.tag`, `.ftl`, `.vm`, `.vt` file, and every `.vue` file the technical graph has no node for | a `template` node `template:<path>` (engine, role, literal title, encoding, line endings, forms, scriptlets). Role `fragment` for a `.jspf` or tag file, a Vue component, and any template another one includes; `page` otherwise |
| `WEB-INF/web.xml` | an `entry_point` per servlet (`entry_point:ANY:<first url-pattern>`); its class is resolved in the technical graph (`code_implements` from the class). The Spring `DispatcherServlet` (`FRONT_CONTROLLERS`) and the CXF servlets (`CXF_SERVLETS`) are not entry points: they front the routes and the endpoints |
| The servlet's Java: `String p = request.getParameter("task")` then `"x".equals(p)`, `p.equals("x")`, `equalsIgnoreCase`, or `case "x":` of a `switch (p)` | an `entry_point` per value (`entry_point:ANY:/order.do?task=save`), `dispatches` from the servlet, `code_implements` from the first method of the servlet called after the comparison |
| `getRequestDispatcher("...")` (or a `static final String` constant) `.forward` / `.include` in a dispatched method, or in the request handler itself | `renders` to the template (tool evidence) |
| `@Controller` and `@RestController` classes: `@RequestMapping` on the class, `@GetMapping`, `@PostMapping`, `@PutMapping`, `@DeleteMapping`, `@PatchMapping`, `@RequestMapping(method = ...)` on methods | the `technical/route` node CodeGraph made for it when one is in the method's lines and names the path; otherwise an `entry_point` of kind `spring_route` (`entry_point:GET:/customers/{id}`). `code_implements` from the handler method. A view name returned (`return "x"`, `new ModelAndView("x")`, `return Views.ORDER_LIST`, `return cond ? Views.A : "b"`) is resolved through `VIEW_RESOLVERS`: `renders`, inference (the prefixes are the reader's assumption). A constant is a `static final String` with one literal, in a class of the repository (qualified, imported, of the same package, inherited); an expression that is none of these (a local variable, a concatenation) is counted as `view_expression_not_read`. Redirects are counted, not read |
| `@Path` classes and interfaces of JAX-RS (`javax.ws.rs`, `jakarta.ws.rs`): `@GET`, `@POST`, `@PUT`, `@DELETE`, `@PATCH` methods, `@HEAD` and `@OPTIONS` as `ANY` | one `entry_point` of kind `jaxrs_route` per method: `entry_point:GET:/ws/orders/{id}/status`, `code_implements` from the method (the technical node of the implementing class's method when an annotated interface has exactly one implementation). See "CXF endpoints" |
| `@WebService` interfaces and classes of JAX-WS (`javax.jws`, `jakarta.jws`) | one `entry_point` of kind `soap_operation` per operation: `entry_point:POST:/ws/BillingPort#notifyCancellation`, `code_implements` from the implementation's method. See "CXF endpoints" |
| `<jaxws:endpoint>` and `<jaxrs:server>` of the Spring XML files (those under a webapp, the ones `web.xml` names in `contextConfigLocation` and the files they import, any other `.xml` that declares them) | the same `soap_operation` and `jaxrs_route` entry points, at the address the XML gives, `declared_in` the XML file. See "CXF endpoints" |
| The `paths` of the contracts of `OPENAPI_CONTRACTS` (JSON, and YAML through a minimal reader) | one `jaxrs_route` entry point per path and method, `declared_in` the contract, `handler` the method of the class that implements the generated interface when the repository holds one. See "CXF endpoints" |
| JSP `<%@ include file %>`, `<jsp:include page>`, `<c:import url>`, a tag with a `template`/`page`/`file`/`src`/`path` attribute naming a `.ftl`/`.vm`/`.vt`, FreeMarker `<#include>` and `<#import>`, Velocity `#parse` and `#include`, a custom element whose kebab-case name is a `.vue` file's, a Vue `import X from "./X.vue"` | `includes` to the template, or to the `technical/component` of a Vue component CodeGraph read. A path is tried relative to the including file, then under each template root, then from the webapp root |
| `<a href>`, `<area href>`, `<jsp:forward page>`, `<c:redirect url>`, `response.sendRedirect(...)` in a scriptlet, `location = ...`, `location.href = ...`, `location.assign(...)`, `window.open(...)` | `navigates` |
| `<form action method>` with its inputs (a hidden input named like the dispatch parameter selects the value) | `submits_to`, with the form names and the field names |
| `$.ajax({url})`, `$.get`, `$.post`, `$.getJSON`, `.load`, `fetch`, `axios.<method>`, `xhr.open` in `<script>` elements, event attributes and Vue scripts | `calls_ajax` |
| The `.js` files under a webapp root, outside `JS_LIBRARY_DIRS`: the calls above (`$.get`, `fetch`, `location = ...`) and any other string literal that is an application path or the beginning of one (`"/order.do?task=list"`, `"/mvc/orders/" + id`, `` `${ctx}/x.do` ``, `ctx + "/x.do"`: a plain name before the path is the context path and is dropped) | `calls_ajax` (`navigates` for a location change), from **every page that includes the script by `<script src>`**: the link's `sites` cite the `.js` file and line, the mechanism is the call's (`jquery`, `fetch`, `location`...) or `js_literal` for a literal no call names. A URL with a run-time part is a guess (inference): `"/order.do?task=" + task` reaches the servlet without a dispatch value, `"/customers/" + id` a route variable, `"/shop/api/" + name` the servlet mapped on `/shop/*`, `"/" + page + ".do"` the servlet mapped on `*.do`. A URL that reaches nothing is **counted, not declared as a gap** (`js_url_unresolved` for a call, `js_literal_unresolved` for a bare string); a script no page includes is counted (`js_files_without_page`, `js_urls_without_page`) |
| The Java of `<% %>`, `<%= %>` and `<%! %>`: declarations, `new X(`, `X.m(`, `v.m(` on a variable whose type is known, qualified names (casts, generic arguments), `<jsp:useBean class>` | `calls_code` to the technical method when the call names one the class has (its first overload), else to the class |

A URL is resolved in the servlet specification's order: exact mapping, longest path prefix, extension, the implicit
`*.jsp` mapping of the container, then the routes under the front controller's mapping (a literal route before a
route with variables, the request's HTTP method before another one). A context path written at the start (an EL, a
JSP expression or a Velocity reference that names `contextPath`, `<c:url>`) is dropped. A relative URL is relative to
the page; a template under `WEB-INF` is reached through an entry point at the root, so its base is `/`. A dispatch
value the servlet does not compare reaches the servlet itself.

A class is resolved by its qualified name, an explicit import, a wildcard import of a package of the repository, or,
as a guess (inference), the one class of the repository with that simple name. `java.lang`, the JSP default imports
and the packages `java.`, `javax.`, `jakarta.` are the platform: counted, never linked (as the scanner of
`data_access` ignores SQL built-ins).

## CXF endpoints

Since `web_ui@1.1.0` an `entry_point` may be of kind `jaxrs_route` or `soap_operation` (`docs/CXF-ENTRY-POINTS-BRIEF.md`).
The reader takes an annotation for JAX-RS or JAX-WS only when the file imports it from `javax.ws.rs`, `jakarta.ws.rs`,
`javax.jws`, `jakarta.jws`, `javax.xml.ws` or `jakarta.xml.ws`, or writes it qualified: the `@GET` of Retrofit or Feign is
never taken.

- **Mount.** The `url-pattern` of the servlets of `web.xml` whose class is in `CXF_SERVLETS`, `/*` stripped (`/ws/*` is
  `/ws`). A resource or a service that finds no CXF servlet (a JAX-RS application without `web.xml`, a servlet registered in
  code) or several mounts is mounted at `/` and counted in `ignored` as `jaxrs_without_servlet_mount` or
  `jaxrs_mount_ambiguous` (`soap_...` for a service), once per resource or service. An `@ApplicationPath` on a type of the
  repository prefixes every resource when there is exactly one.
- **JAX-RS.** A type annotated `@Path` (or one whose methods are) gives one entry point per method with a verb: URL =
  mount + application path + class `@Path` + method `@Path`, one `/` between segments, `{variables}` kept and the regular
  expression of `{id: \\d+}` dropped (`{id}`); `http_method` is the verb (`ANY` for `@HEAD` and `@OPTIONS`); `handler` is
  `<class>::<method>`; `declared_in` and `line` are the file and the verb annotation. A class `@Path` with no verb method
  gives nothing. The template requests of the application (`$.post("/ws/orders/" + id + "/cancel")`) resolve to these routes
  by their whole URL, a run-time segment matching a `{variable}` as a guess, as for Spring routes.
- **JAX-WS.** The operations of a `@WebService` interface (every method but a `static` or `default` one) or, with no
  interface, of the class (its public methods, or only those annotated `@WebMethod` when one is); never a
  `@WebMethod(exclude = true)`. The operation is the `operationName` of `@WebMethod`, else the method name; the URL is
  `<mount>/<service>#<operation>` and `http_method` is `POST`. The service is the `serviceName` of the implementation's
  `@WebService`, else the interface's `serviceName`, else its `name`, else the type's simple name. An implementation is a
  class that `implements` the interface (or names it in `endpointInterface`) in the scanned Java; when exactly one exists its
  method is the `handler` and the source of `code_implements`, else the interface's method is (several implementations are
  counted as `soap_implementation_ambiguous`, not chosen). The class that names an annotated interface is read once, with
  it.
- **Spring XML.** The `.xml` files that contain a `<bean` or a CXF namespace are read by a small XML reader (elements,
  attributes, namespaces, comments; nothing is executed, a `${placeholder}` stays one). A file belongs to the webapp that
  holds it, that names it in `contextConfigLocation` (or the `config-location` of a servlet; `classpath:`, `classpath*:`,
  `/WEB-INF/...` and `*` patterns are resolved against the files of the repository), or that imports it (`<import resource>`,
  followed transitively); its endpoints are mounted on the CXF servlet of that webapp. A file that belongs to no webapp takes
  the one CXF servlet of the repository, when there is exactly one. The prefix of the CXF elements is free, the namespace
  (`http://cxf.apache.org/jaxws`, `.../jaxrs`) is what counts.
  - `<jaxws:endpoint implementor="#bean" | "p.Class" address="/x">` (or a nested `<jaxws:implementor>` with a `<bean class>` or
    a `<ref bean>`): the implementation is the bean's class, found by id in the same file, then in the Spring files of the same
    webapp, then anywhere in the repository (a `parent` bean gives its class; two classes for one id are counted
    `cxf_xml_bean_ambiguous`). The operations come from the `serviceClass` of the endpoint, else the `endpointInterface` of the
    implementation's `@WebService`, else the `@WebService` interface it implements, else the class itself when it is a
    `@WebService`. URL = mount + `address` + `#<operation>`, `http_method` `POST`, `handler` the implementation's method.
  - `<jaxrs:server address="/x">` with `<jaxrs:serviceBeans>` (`<ref bean>`, an inner `<bean class>`) or a `serviceClass`: the
    routes of each service class (its `@Path`, else those of an interface it implements), URL = mount + `address` + class path
    + method path. The `@ApplicationPath` of the repository does not apply: a `jaxrs:server` is not an `Application`.
  - `declared_in` and `line` of these entry points are the XML file and the line of the element: that is where the address
    is. The types an XML endpoint covers are not read a second time by the annotation readers (no second entry point under the
    service's own name).
  - Counted, not read: a bean no file declares (`soap_xml_bean_not_found`, `jaxrs_xml_bean_not_found`), a class outside the
    repository (`..._class_outside_repository`), an address that is a placeholder, an absolute URL or missing
    (`soap_xml_address_not_path`, `jaxrs_xml_address_not_path`; a `jaxrs:server` may have no address), an implementation that is
    no `@WebService` (`soap_xml_implementor_not_webservice`), a server without bean (`jaxrs_xml_server_without_beans`), a bean
    with no `@Path` (`jaxrs_xml_bean_without_path`). `<jaxws:server serviceBean>`, `<jaxrs:client>` and programmatic
    `Endpoint.publish` are not read.
- **OpenAPI contracts.** `OPENAPI_CONTRACTS` (default `**/openapi.json`, `**/openapi.yaml`, `**/swagger.json`) names the
  contracts whose `paths` are REST routes of the application: the interfaces of such an API are generated at build
  (`openapi-generator`) and carry no `@Path` in the repository. Each path and HTTP method is a `jaxrs_route` entry point
  (`entry_point:GET:/ws/v2/orders/{id}`, `HEAD` and `OPTIONS` as `ANY`; a path-level `parameters` or `$ref` is no route),
  `declared_in` the contract and `line` the line of the method key, mounted on the CXF servlet of the webapp that holds the
  contract; a contract outside every webapp takes the one CXF servlet of the repository, else the root (counted
  `openapi_without_servlet_mount`, `openapi_mount_ambiguous`). `servers` and `basePath` are not added to the path: the
  generated interface is served at the mount.
  - **Handler.** The interface a generator makes is named after the tag (`orders` is `OrdersApi`; `order-items` is
    `OrderItemsApi`; no tag is `DefaultApi`; names are compared without case or punctuation, and `...Service` and `...Resource`
    are accepted) and its method after the `operationId` (`get-order` is `getOrder`). The handler is the public method of the
    one class of the repository that `implements` such an interface (written with or without its package: the interface is
    not in the repository, so it is found through the implementing class). Failing an interface named after a tag, the one
    class that implements any `...Api` interface and has the method. Several classes are counted
    (`openapi_implementation_ambiguous`), not chosen. With no handler the route is an entry point without `handler`, counted
    `openapi_without_implementation`; the perimeter header gives the number.
  - **YAML.** A JSON contract is parsed. A YAML contract goes through a minimal reader of its `paths` section, in block style:
    the path keys, the verb keys under each, and for each verb its `operationId` and its `tags` (a flow `[a, b]` or a block
    list), with comments and quotes. Anchors, `$ref` path items, multi-line scalars and flow-style paths are not read; a YAML
    document without a `paths` section, or a JSON one that does not parse, is counted `openapi_contract_not_read`.
  - Two routes with one key (two contracts for two versions of one path, `HEAD` and `OPTIONS` of one path) keep the first and
    count the others (`openapi_route_duplicate`).
- **Client stubs** generated by `wsdl2java` (`@WebServiceClient`) and the port interfaces their `@WebEndpoint` methods return
  are not endpoints: skipped and counted as `soap_client_stub`.
- **Not read, and counted in `ignored` when seen**: a `@Path` that is not one string literal (a constant, a concatenation:
  `jaxrs_path_not_literal`), a JAX-RS sub-resource locator (a method with `@Path` and no verb:
  `jaxrs_subresource_locator`; a sub-resource class whose methods carry `@Path` is read as if mounted at the root),
  several `@ApplicationPath` (`jaxrs_application_path_ambiguous`), an `endpointInterface` that is not in the repository
  (`soap_endpoint_interface_outside_repository`), and the cases of Spring XML and of contracts listed above. The perimeter
  header gives the total, the number of endpoints read from Spring XML, and the number of routes of the contracts.
- **Versions.** A new graph is written in `web_ui@1.4.0`, the latest (an older hub's graph keeps its version: `ONTOLOGY=web_ui@1.4.0` moves it once, a replace a person reviews). For an existing graph the producer asks the hub (`get_graph`) and
  keeps its version, as `packages/workshop-session` does. In 1.0.0 there is no kind for the endpoints: they are counted
  (`jaxrs_route_needs_1_1_0`, `soap_operation_needs_1_1_0`, `soap_xml_endpoint_needs_1_1_0`, `jaxrs_xml_server_needs_1_1_0`), the CXF
  servlet stays a servlet entry point as it was, and
  `parse` prints how to migrate. `ONTOLOGY=web_ui@1.1.0` writes 1.1.0 over a 1.0.0 graph: the kernel accepts it as a replace
  and puts it under review (`ontology_version_change`).

`parse` prints `entry points: jaxrs_route N, ..., soap_operation M; ...; CXF servlets K`, a line `CXF endpoints read: X declared in
Spring XML, Y routes of Z OpenAPI contracts (W without an implementing class)` and the `ignored` counters.

## Calls to the other repositories

Since `web_ui@1.3.0` (`catalog/web_ui/1.3.0.yaml`, `docs/SOLO-BRIEF.md` lot L6), with `REMOTE_GRAPHS` set, the reader
also reads the HTTP calls the code of the repository makes to another part of the same application, and writes one
`calls_remote` link per call site and entry point (`src/remote.ts`). Without `REMOTE_GRAPHS` nothing changes; a graph
written in an older version counts `calls_remote_needs_1_3_0` and writes none until `ONTOLOGY=web_ui@1.3.0` migrates it.

- **Calls read.** Java: RestTemplate (`getForObject`, `postForObject`, `exchange(url, HttpMethod.X, ...)`, `put` and
  `delete` on a receiver named like a REST client), WebClient (`.get().uri(...)`), `java.net.http` (`HttpRequest.newBuilder`,
  the verb of `.POST(...)`, GET otherwise), Apache HttpClient (`new HttpGet(...)`), OkHttp (`new Request.Builder().url(...)`),
  Feign interfaces (`@FeignClient(url = ...)` and the mapping of each method). JavaScript and TypeScript, outside the
  library directories: `fetch` (the `method` of its options, GET otherwise), `axios.<verb>`, the Angular and AngularJS http
  services (`this.http.get`, `$http.post`).
- **URLs read.** The argument as written (literals, concatenations, template literals), each name resolved when the
  file or the configuration gives its value: a constant or a variable of the file, a field injected by
  `@Value("${key}")`, `env.getProperty("key")`, `process.env.X`, `import.meta.env.X`, `environment.x`. The configuration
  is every `.properties`, `.yml`/`.yaml`, `.env`/`.env.*` and `environment*.ts` file of the repository, keys compared as
  Spring's relaxed binding does (`orders.base-url`, `ORDERS_BASE_URL`); a `${placeholder}` in a value is resolved in
  turn. Profiles that give several hosts for the same path agree; different paths are not chosen between. The host is
  dropped; the context path is dropped when `REMOTE_GRAPHS` says it, else a first segment that no entry point has is
  supposed to be it (a guess).
- **Matching.** The verb and the path against the entry points of the named graphs (`find_elements`, type
  `entry_point`): a dispatch value before its servlet, a literal path before a path with `{variables}`, then a path-prefix
  mapping, then an extension mapping; `ANY` accepts every verb. Exactly one entry point: the link, from the technical
  method, function or component that holds the call (the file node otherwise), to `web_ui/<other>` (a cross-graph target).
  None, or several: an `unresolved_reference` of `expected_kind` `url` named `<verb> <URL as resolved>`, the link a declared
  gap (`unresolved_target` or `ambiguity`) and the candidates in its hint. Never a choice.
- **Guesses.** A segment built at run time (or a URI variable `{id}`) matched to a route variable, a base the reader
  could not resolve (a name like `baseUrl` before a path), a verb the call does not say, a supposed context path: the
  link cites the inference evidence.
- **Left out.** A relative URL of a script under a webapp root (the page's own origin: `calls_ajax`); a URL with no
  readable path (a parameter): counted as `not read`; a file the technical graph does not hold: counted. Spring routes
  that CodeGraph read (`technical/route` of the other part) are not candidates: only the web_ui entry points are.

## Gateway routes and named hosts

Since `web_ui@1.4.0` (`catalog/web_ui/1.4.0.yaml`, `docs/AGENTIC-SETUP-DESIGN.md` task T3), `src/gateway.ts`:

- **Routes.** Spring Cloud Gateway routes declared in YAML (`spring.cloud.gateway[.server.webflux|.mvc].routes`, shortcut
  or expanded predicates, several documents) or in properties files (`...routes[0].predicates[0]=Path=/x/**`). Each Path
  pattern is an entry point of kind `gateway_route` (`entry_point:ANY:<pattern>`, `route_id`, `route_uri`,
  `route_filters`), linked by `routes_to` to every entry point served under the pattern. Its uri names a host once its
  placeholders take their default (`lb://${X_HOST:ts-x-service}` names `ts-x-service`): a part of `APPLICATION_PATHS` or
  an application of `REMOTE_GRAPHS` restricts the targets to its entry points, asserted; any other uri matches on the
  path alone, a hypothesis. A filter that rewrites the path (StripPrefix, RewritePath, PrefixPath, SetPath) is noted, not
  applied: the links are hypotheses, and when nothing is served under the original path the link is a declared gap.
  Routes without a Path predicate are counted. A graph written before 1.4.0 counts `gateway_route_needs_1_4_0`.
- **Not read, counted under `ignored` and named in the perimeter.** nginx (`proxy_pass`), Kong (`_format_version`),
  Istio (`VirtualService`), Kubernetes ingresses, Zuul, routes built in Java (`RouteLocatorBuilder`) or kept in a
  database (`RouteDefinitionRepository`): `gateway_<kind>_not_read`, with the first files in the log.
- **Named hosts.** A call whose URL writes a host (`http://ts-x-service:8080/...`) that names a part or an application
  of `REMOTE_GRAPHS` is matched among that part's entry points only, never a gateway route of another part. A method whose
  whole body is `return "<scheme>://" + <parameter>;` is a host helper, recognised by its body, never by its name: its
  call with a literal that names a part or an application (`getServiceUrl("ts-user-service")`) gives the host, and the
  call is asserted instead of a guess. A run-time segment matched to a route variable is no guess when no other entry
  point of the named part could take it. Without a map and without such an application, nothing changes.
- **Technical routes as targets.** A Spring mapping the technical graph holds as a route node (CodeGraph 1.6.2 writes
  one per mapping) gets no web_ui entry point (one URL, one element). Since 1.4.0 the calls and the gateway routes
  reach it there (`technical/route`, this part's technical graph or, through `REMOTE_GRAPHS`, `technical/<other>`,
  whose route nodes `cli.ts` reads). A graph written in 1.3.0 does not: its calls to such mappings stay gaps.

## Windows screens

Since `web_ui@1.5.0`, the reader takes the screens of a C++ MFC application from its `.rc` files (UTF-8, Windows-1252 or
UTF-16) and its message maps:

- **Dialog or menu**: a `template` (`engine: mfc`), `template:<file.rc>#IDD_ITEM`, with its line, caption, classes and the
  controls declared `NOT WS_VISIBLE`. A title the class sets on its own window (`SetWindowText` with a literal or a constant)
  is in `code_titles`.
- **Message map entry**: an `entry_point` of kind `windows_command`,
  `entry_point:ANY:/<file.cpp>#CItemDlg/IDC_BTN_SAVE/BN_CLICKED`. The key is a name, not an HTTP URL. `OnInitDialog`, `OnOK`,
  `OnCancel` and `OnCommand` overrides, and each `case` of a handler that serves a command range, are entry points too. Such a
  `case` says in `other_command_lines` which lines of the shared handler run for other commands only, so that the chain does
  not give it their tables (a case that falls through keeps the lines it falls into).
- **Links**: `submits_to` from the dialog or menu (identifiers, labels), `code_implements` from the handler's method,
  `navigates` to the dialog a handler opens (`dlg.DoModal()`, `Create(IDD_ITEM)`).

An identifier that several `.rc` files declare is resolved in the class's own library, by name then by its number in
`resource.h`; a choice between equals is a hypothesis. A dialog without a class, a button without an entry and a handler
without a method are gaps that keep their name; what MFC answers itself (`IDCANCEL`, `ID_APP_EXIT`) is counted, not a gap.

A new graph is created in 1.5.0 when Windows screens are read. A graph that exists in an older version gets none of them
(counted as `windows_screens_need_1_5_0`) until `ONTOLOGY=web_ui@1.5.0` migrates it, a replace the kernel puts under review.

Not read: controls created, shown or hidden by code; commands told apart by `if`; the pages of a property sheet; computed
titles (counted). Macros are not expanded and both branches of an `#if` are read. Window messages a base class answers stay
with that class.

## Evidence and gaps

The header's `evidence_catalog` holds `run` (`tool`, `kanopai-web-ui:<run id>?rev=<commit or sha256:snapshot>`, level
asserted) and `guess` (`inference`, hypothesis). Every node cites `run`; a link cites `guess` only when every
occurrence merged into it needed a guess. Default link keys merge the occurrences of one source requesting one target:
`occurrences`, `first_line`, up to 8 `sites` (`path:line`) and the URLs, paths or classes as written.

What cannot be resolved is an `unresolved_reference` gap with the name kept as written (`unresolved:url:${helpUrl}`,
`unresolved:class:CustomerHelper`, `unresolved:template:invoice/tax.vt`), and the link to it is a declared gap:
`unresolved_target` for a URL built at run time, a path nothing serves, a class or template absent from the
repository or the technical graph; `external_dependency` for another host or a library class; `ambiguity` for a
simple class name several classes of the repository have. The pilot measured that a code reader resolves about 60 %
of what templates call: the rest is in the queue, never dropped. `parse` prints the share it resolved.

## Limits

- JavaScript files are read for string literals only (see the table): a URL assembled from several variables, read
  from the DOM or a JSON file, or built by a function is counted, not linked. The library directories are never read.
  A script reaches the pages that include it directly by `<script src>`; a script a fragment includes belongs to the
  fragment, and a script loaded by another script or by a tag library is not followed. Every page that includes a script
  gets every URL of it (the inclusion is not conditional on what the page does).
- In a template, a URL built at run time is resolved only when each run-time part fills a whole path segment that a
  route variable accepts (a guess). A variable before the path (`ctx + "/x.do"`) is a gap there, even when it holds the
  context path; in a `.js` file a plain name before a path that starts with `/` is taken as the context path.
- The dispatch reader knows the forms above; a servlet that dispatches through a map, reflection or an
  `Action` class hierarchy is an entry point without dispatch values.
- One entry point per servlet, keyed by its first url-pattern; the other patterns are in `url_patterns`.
- JAX-RS sub-resource locators and a `@Path` built from a constant are not read, nor an address built from a property
  placeholder (see "CXF endpoints"). A JAX-RS type is read from its own annotations:
  the verbs on an interface and the class `@Path` on its implementation, or annotations inherited from a superclass, are not
  combined.
- What CodeGraph 1.6.2 makes of Spring routes (the node's name and lines) is assumed from its schema: the matching
  rule (a route node in the handler's lines whose name or qualified name holds the path) is to be measured on the first
  real index; without a match, the route is an entry point of this graph, never lost.
- Struts, JSF, Tiles configurations, servlet filters and security constraints are not read.

## Field variables

`RENDER_TAGS=toy:render:name:.vt TEMPLATE_FALLBACK_SUFFIX=_default EXTERNAL_TEMPLATE_ROOTS=/delivery/templates` on the
toy (`WEB-INF/jsp/invoice/receipt.jsp`): `<toy:render name="invoice/layout"/>` links to `layout.vt`,
`invoice/footer` to `footer_default.vt` (the only file delivered), and `branding/banner` is a gap
`external_dependency` (`test/render-tags.test.ts`). Without the variables the page has no link, as before.

`RENDER_TAGS=uri=/WEB-INF/toy.tld:render:name:.vt TEMPLATE_FALLBACK_SUFFIX=_default` reads both `receipt.jsp` (prefix `toy`)
and `statement.jsp` (prefix `ui`, same library): `invoice/footer_print` falls back to `footer_default.vt`, the first
segment of the name before its underscore plus the suffix (`test/javascript.test.ts`).

## Tests

`pnpm test:unit` runs the readers on small inputs (`test/readers.test.ts`, `test/java.test.ts`), the whole parse on
the toy application `fixtures/toy-webapp` against an in-memory technical graph built from its Java sources
(`test/toy-technical.ts`), with the counts and keys asserted and the delta checked by the kernel's validation
(`test/scan.test.ts`, `test/kernel.ts`), the CXF readers on small codebases written to a temporary directory (`test/cxf.test.ts`:
mounts, `@ApplicationPath`, interfaces and implementations, the service shapes, the Spring XML endpoints, the OpenAPI
routes with and without an implementation, the 1.0.0 graph), the XML and OpenAPI readers (`test/cxf-xml.test.ts`,
`test/openapi.test.ts`; the toy carries `WEB-INF/cxf-beans.xml` and `openapi/orders.json`, the contract being read with
`OPENAPI_CONTRACTS=**/openapi/*.json`), and the CLI against a fake MCP server (`test/cli.test.ts`, `test/toy-hub.ts`), and the front's second field round (JavaScript
URLs, constants of other classes, `RENDER_TAGS` by URI, the fallback rule, a path built at run time) in
`test/javascript.test.ts`. The Windows screens are read on a toy MFC repository in `test/mfc.test.ts`.
