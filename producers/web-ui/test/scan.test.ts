// The whole parse on the toy fixture: what it finds (counts and keys), the evidence and gaps it writes, and the delta
// checked by the kernel's own validation against catalog/web_ui/1.1.0.yaml.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configFromEnv } from "../src/config.ts";
import { countLines, type ParseResult, parseToDelta } from "../src/pipeline.ts";
import { checkDelta, toolPrincipal } from "./kernel.ts";
import { TOY_ROOT, TOY_TECHNICAL_GRAPH, toyTechnical } from "./toy-technical.ts";

let dir: string;
let r: ParseResult;
let header: SubmissionHeader;
let items: DeltaItem[];

const W = "src/main/webapp";
const J = "src/main/java/com/toyapp";
const T = (p: string) => `template:${W}/${p}`;
const nodes = () => items.filter((i): i is UpsertNodeItem => i.op === "upsert_node");
const links = () => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link");
const node = (key: string) => nodes().find((n) => n.key === key);
const link = (type: string, source: string, target: string) =>
  links().find(
    (l) =>
      l.type === type && (l.source as { key: string }).key === source && (l.target as { key: string }).key === target,
  );
const count = (type: string) => links().filter((l) => l.type === type).length;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "web-ui-scan-"));
  const c = configFromEnv({
    APP: "toyapp",
    CODEBASE: TOY_ROOT,
    ON_BEHALF_OF: "operator",
    OPENAPI_CONTRACTS: "**/openapi/*.json",
  });
  r = await parseToDelta({
    ...c,
    deltaFile: join(dir, "delta.ndjson"),
    technical: toyTechnical(),
    now: new Date("2026-10-19T12:00:00Z"),
  });
  const lines = readFileSync(r.deltaFile, "utf8").trim().split("\n");
  header = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
  items = lines.slice(1).map((l) => JSON.parse(l) as DeltaItem);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the header", () => {
  it("replaces web_ui/toyapp under the two scope anchors, with the reader's tool and inference evidence", () => {
    expect(header).toMatchObject({
      graph: "web_ui/toyapp",
      ontology: "web_ui@1.4.0",
      scope: ["application:toyapp", "repository:toyapp"],
      replace_scope: "graph",
      keep_contributions: true,
      on_behalf_of: { person: "operator" },
      tool: { name: "kanopai-web-ui", version: "0.1.0" },
      perimeter: { coverage: "complete" },
    });
    expect(header.evidence_catalog?.run?.family).toBe("tool");
    expect(header.evidence_catalog?.guess?.family).toBe("inference");
    expect(header.perimeter?.excludes?.[0]).toMatch(/JavaScript files/);
  });

  it("says the CXF endpoints are read and what of them is not", () => {
    expect(header.perimeter?.covers).toContain(
      "the JAX-RS resources and JAX-WS services that a CXF servlet of web.xml mounts",
    );
    expect(header.perimeter?.covers).toContain(
      "the CXF endpoints declared in Spring XML (2 read) and the routes of OpenAPI contracts (2 in 1 contracts, 1 without an implementing class)",
    );
    expect(header.perimeter?.excludes?.at(-1)).toBe(
      "JAX-RS sub-resource locators and paths built from constants, CXF endpoints of Spring XML or of OpenAPI contracts whose address, bean or class cannot be resolved: not read (0 seen)",
    );
  });
});

describe("the templates", () => {
  it("are every JSP, JSPF, FreeMarker and Velocity file, and the Vue component the technical graph does not hold", () => {
    const templates = nodes().filter((n) => n.type === "template");
    expect(templates).toHaveLength(23);
    const by = (engine: string) => templates.filter((t) => t.attributes?.engine === engine).length;
    expect([by("jsp"), by("freemarker"), by("velocity"), by("vue")]).toEqual([15, 3, 4, 1]);
    expect(node(T("js/components/OrderStatus.vue"))).toBeUndefined();
    expect(node(T("js/components/CustomerBadge.vue"))?.attributes).toMatchObject({ engine: "vue", role: "fragment" });
  });

  it("tell pages from fragments: a .jspf, a template another one includes, a Vue component", () => {
    const fragments = nodes()
      .filter((n) => n.type === "template" && n.attributes?.role === "fragment")
      .map((n) => n.key.slice(`template:${W}/`.length))
      .sort();
    expect(fragments).toEqual([
      "WEB-INF/ftl/common/money.ftl",
      "WEB-INF/ftl/order/lines.ftl",
      "WEB-INF/jsp/common/footer.jspf",
      "WEB-INF/jsp/common/header.jspf",
      "WEB-INF/jsp/common/messages.jspf",
      "WEB-INF/jsp/order/summary.jsp",
      "WEB-INF/vm/invoice/layout.vt",
      "WEB-INF/vm/invoice/lines.vt",
      "WEB-INF/vm/invoice/totals.vt",
      "js/components/CustomerBadge.vue",
    ]);
  });

  it("read an ISO-8859-1 template with CRLF line endings, and keep literal titles", () => {
    expect(node(T("WEB-INF/jsp/order/edit.jsp"))).toMatchObject({
      label: "Edit an order",
      attributes: { encoding: "iso-8859-1", line_endings: "crlf", role: "page", forms: 1, scriptlets: 3 },
      evidence: [{ ref: "run" }],
    });
    expect(node(T("index.jsp"))?.attributes).toMatchObject({
      title: "Toyapp home",
      encoding: "utf-8",
      line_endings: "lf",
    });
    expect(node(T("WEB-INF/ftl/customer/card.ftl"))?.attributes).toMatchObject({
      title: "Customer card",
      role: "page",
    });
  });
});

describe("the entry points", () => {
  it("are the servlets of web.xml, their dispatch values, and the Spring routes the technical graph does not hold", () => {
    const entries = nodes()
      .filter((n) => n.type === "entry_point")
      .map((n) => n.key);
    expect(entries).toEqual([
      "entry_point:ANY:/customer.do",
      "entry_point:ANY:/customer.do?command=edit",
      "entry_point:ANY:/customer.do?command=list",
      "entry_point:ANY:/customer.do?command=save",
      "entry_point:ANY:/home",
      "entry_point:ANY:/home?action=help",
      "entry_point:ANY:/order.do",
      "entry_point:ANY:/order.do?task=count",
      "entry_point:ANY:/order.do?task=edit",
      "entry_point:ANY:/order.do?task=list",
      "entry_point:ANY:/order.do?task=print",
      "entry_point:ANY:/order.do?task=save",
      "entry_point:GET:/api/orders/status",
      "entry_point:GET:/orders/form",
      "entry_point:GET:/orders/open",
      "entry_point:GET:/orders/other",
      "entry_point:GET:/ws/orders/{id}/status",
      "entry_point:GET:/ws/rest/customers/{id}",
      "entry_point:GET:/ws/v2/orders/{id}",
      "entry_point:GET:/ws/v2/orders/{id}/history",
      "entry_point:POST:/customers/{id}/delete",
      "entry_point:POST:/ws/BillingPort#notifyCancellation",
      "entry_point:POST:/ws/orders/{id}/cancel",
      "entry_point:POST:/ws/shipping#quote",
      "entry_point:POST:/ws/shipping#track",
    ]);
    expect(node("entry_point:ANY:/order.do?task=save")?.attributes).toMatchObject({
      kind: "servlet_dispatch",
      url: "/order.do?task=save",
      dispatch_parameter: "task",
      dispatch_value: "save",
      handler: "com.toyapp.web.OrderServlet::save",
      declared_in: `${J}/web/OrderServlet.java`,
    });
    expect(node("entry_point:ANY:/order.do")?.attributes).toMatchObject({
      kind: "servlet",
      servlet_name: "order",
      servlet_class: "com.toyapp.web.OrderServlet",
      declared_in: `${W}/WEB-INF/web.xml`,
    });
    // The Spring DispatcherServlet fronts the routes: no entry point of its own.
    expect(entries.some((e) => e.endsWith(":/"))).toBe(false);
    expect(r.stats.front_controllers).toBe(1);
    expect(r.stats.technical_routes).toBe(2);
    // The CXF servlet fronts the endpoints the same way: none of its own.
    expect(entries.some((e) => e.includes("/ws/*"))).toBe(false);
    expect(r.stats.cxf_servlets).toBe(1);
  });

  it("are implemented by their Java code, one incoming implements hop", () => {
    expect(count("dispatches")).toBe(9);
    expect(count("code_implements")).toBe(26);
    expect(
      link(
        "code_implements",
        `method:${J}/web/CustomerServlet.java#com.toyapp.web::CustomerServlet::showEdit`,
        "entry_point:ANY:/customer.do?command=edit",
      )?.attributes,
    ).toMatchObject({ basis: "the method called when command equals edit" });
    const route = `route:${J}/web/CustomerController.java#GET /customers/search`;
    expect(
      link(
        "code_implements",
        `method:${J}/web/CustomerController.java#com.toyapp.web::CustomerController::search`,
        route,
      )?.source,
    ).toEqual({
      key: `method:${J}/web/CustomerController.java#com.toyapp.web::CustomerController::search`,
      graph: TOY_TECHNICAL_GRAPH,
    });
    expect(
      link("code_implements", `class:${J}/web/HomeServlet.java#com.toyapp.web::HomeServlet`, "entry_point:ANY:/home"),
    ).toBeDefined();
  });

  it("render the templates they forward to, a view name through the view prefixes as a guess", () => {
    expect(count("renders")).toBe(12);
    expect(
      link("renders", "entry_point:ANY:/order.do?task=edit", T("WEB-INF/jsp/order/edit.jsp"))?.attributes,
    ).toMatchObject({
      mechanisms: ["forward"],
      views: ["/WEB-INF/jsp/order/edit.jsp"],
    });
    expect(link("renders", "entry_point:ANY:/home", T("index.jsp"))).toBeDefined();
    const card = link(
      "renders",
      `route:${J}/web/CustomerController.java#GET /customers/{id}`,
      T("WEB-INF/ftl/customer/card.ftl"),
    );
    expect(card?.evidence).toEqual([{ ref: "guess" }]);
    expect(card?.attributes?.mechanisms).toEqual(["view_name"]);
  });
});

describe("what the templates request", () => {
  it("resolves links, forms and Ajax calls to dispatch values, servlets, routes and templates", () => {
    expect([count("navigates"), count("submits_to"), count("calls_ajax")]).toEqual([21, 7, 9]);
    // A context path written as an EL, a JSP expression or a JSTL url tag is dropped.
    for (const target of [
      "entry_point:ANY:/home",
      "entry_point:ANY:/order.do?task=list",
      "entry_point:ANY:/customer.do?command=list",
    ])
      expect(link("navigates", T("WEB-INF/jsp/common/header.jspf"), target)?.evidence).toEqual([{ ref: "run" }]);
    // A hidden input selects the dispatch value; the form's fields are kept.
    expect(
      link("submits_to", T("WEB-INF/jsp/order/edit.jsp"), "entry_point:ANY:/order.do?task=save")?.attributes,
    ).toMatchObject({
      http_methods: ["POST"],
      forms: ["orderForm"],
      fields: ["amount", "customer", "note", "priority", "task"],
    });
    // A dispatch value the servlet does not know reaches the servlet itself.
    expect(link("navigates", T("WEB-INF/jsp/order/list.jsp"), "entry_point:ANY:/order.do")?.attributes?.urls).toEqual([
      "order.do?task=detail&id=${o.id}",
    ]);
    // A relative form action of a page at the root reaches a Spring route the technical graph holds.
    expect(
      link("submits_to", T("index.jsp"), `route:${J}/web/CustomerController.java#GET /customers/search`)?.target,
    ).toEqual({ key: `route:${J}/web/CustomerController.java#GET /customers/search`, graph: TOY_TECHNICAL_GRAPH });
    // A path segment built at run time matches a route variable: a guess.
    expect(
      link("submits_to", T("WEB-INF/jsp/customer/edit.jsp"), "entry_point:POST:/customers/{id}/delete")?.evidence,
    ).toEqual([{ ref: "guess" }]);
    // A Vue component CodeGraph read is the source, as technical/component.
    const status = links().find(
      (l) => l.type === "calls_ajax" && (l.target as { key: string }).key === "entry_point:GET:/api/orders/status",
    );
    expect(status?.source).toEqual({
      key: `component:${W}/js/components/OrderStatus.vue#${W}/js/components/OrderStatus.vue::OrderStatus`,
      graph: TOY_TECHNICAL_GRAPH,
    });
    expect(status?.attributes).toMatchObject({
      mechanisms: ["axios"],
      http_methods: ["GET"],
      urls: ["/api/orders/status"],
    });
    expect(
      link("calls_ajax", T("WEB-INF/jsp/order/list.jsp"), "entry_point:ANY:/order.do?task=count")?.attributes
        ?.mechanisms,
    ).toEqual(["jquery"]);
    expect(
      link("navigates", T("WEB-INF/jsp/order/edit.jsp"), T("WEB-INF/jsp/error.jsp"))?.attributes?.mechanisms,
    ).toEqual(["forward"]);
  });

  it("declares what it cannot resolve as gaps with the URL as written, never drops it", () => {
    const gaps = nodes()
      .filter((n) => n.type === "unresolved_reference")
      .map((n) => [n.key, n.gap?.reason]);
    expect(gaps).toEqual([
      ["unresolved:class:CustomerHelper", "unresolved_target"],
      ["unresolved:template:invoice/tax.vt", "unresolved_target"],
      ["unresolved:url:${ctx}/order.do?task=print&id=${id}", "unresolved_target"],
      ["unresolved:url:${helpUrl}", "unresolved_target"],
      ["unresolved:url:/api/customers/${id}", "unresolved_target"],
      ["unresolved:url:https://billing.example.com/print?id=${invoice.order.id}", "external_dependency"],
      ["unresolved:url:reports/monthly", "unresolved_target"],
    ]);
    for (const l of links()) {
      const target = (l.target as { key: string }).key;
      if (target.startsWith("unresolved:"))
        expect(l.gap?.reason, `${l.type} -> ${target}`).toBe(node(target)?.gap?.reason);
      else expect(l.gap, `${l.type} -> ${target}`).toBeUndefined();
    }
    expect(r.stats.requests).toEqual({ resolved: 34, gaps: 5, ignored: 2, guessed: 7 });
    expect(r.stats.ignored).toMatchObject({ url_href: 2 });
  });
});

describe("includes and code", () => {
  it("resolves includes by path, template roots and Vue component tags", () => {
    expect(count("includes")).toBe(19);
    expect(
      link("includes", T("WEB-INF/jsp/order/list.jsp"), T("WEB-INF/ftl/order/lines.ftl"))?.attributes,
    ).toMatchObject({
      mechanisms: ["jsp_tag"],
      written: ["order/lines.ftl"],
    });
    expect(
      link("includes", T("WEB-INF/vm/invoice/layout.vt"), T("WEB-INF/vm/invoice/lines.vt"))?.attributes?.mechanisms,
    ).toEqual(["velocity_parse"]);
    expect(
      link("includes", T("WEB-INF/ftl/order/lines.ftl"), T("WEB-INF/ftl/common/money.ftl"))?.attributes?.mechanisms,
    ).toEqual(["freemarker_import"]);
    expect(
      link(
        "includes",
        T("WEB-INF/jsp/order/detail.jsp"),
        `component:${W}/js/components/OrderStatus.vue#${W}/js/components/OrderStatus.vue::OrderStatus`,
      )?.target,
    ).toEqual({
      key: `component:${W}/js/components/OrderStatus.vue#${W}/js/components/OrderStatus.vue::OrderStatus`,
      graph: TOY_TECHNICAL_GRAPH,
    });
    expect(
      link("includes", T("WEB-INF/jsp/customer/list.jsp"), T("js/components/CustomerBadge.vue"))?.attributes
        ?.mechanisms,
    ).toEqual(["vue_component"]);
  });

  it("links scriptlets to the technical classes and methods they call", () => {
    expect(count("calls_code")).toBe(15);
    const svc = `${J}/service/OrderService.java#com.toyapp.service::OrderService`;
    expect(link("calls_code", T("WEB-INF/jsp/order/list.jsp"), `method:${svc}::findOpen`)?.attributes).toMatchObject({
      mechanisms: ["scriptlet"],
      members: ["findOpen"],
    });
    expect(link("calls_code", T("WEB-INF/jsp/order/list.jsp"), `class:${svc}`)?.attributes?.occurrences).toBe(2);
    expect(
      link(
        "calls_code",
        T("WEB-INF/jsp/customer/edit.jsp"),
        `class:${J}/model/Customer.java#com.toyapp.model::Customer`,
      )?.attributes?.mechanisms,
    ).toEqual(["use_bean"]);
    // Format is not imported in error.jsp: one class of the repository has the name, a guess.
    expect(
      link("calls_code", T("WEB-INF/jsp/error.jsp"), `method:${J}/util/Format.java#com.toyapp.util::Format::amount`)
        ?.evidence,
    ).toEqual([{ ref: "guess" }]);
    // java.util.List, java.util.Date: the platform, counted, never linked.
    expect(r.stats.code).toEqual({ resolved: 18, gaps: 1, platform: 3, guessed: 1 });
    expect(links().some((l) => (l.target as { key: string }).key.includes("java.util"))).toBe(false);
  });
});

describe("the delta", () => {
  it("passes the kernel's validation of web_ui@1.4.0 (the version of a new graph), every endpoint of the type its link type admits", () => {
    expect(items).toHaveLength(173);
    const principal = toolPrincipal("web-ui", "web_ui/toyapp", ["application:toyapp", "repository:toyapp"]);
    const { errors, endpointErrors, missing } = checkDelta(header, items, principal);
    expect(errors).toEqual([]);
    expect(endpointErrors).toEqual([]);
    expect(missing).toEqual([]);
  });
});

describe("the CXF endpoints", () => {
  const status = "entry_point:GET:/ws/orders/{id}/status";
  const cancel = "entry_point:POST:/ws/orders/{id}/cancel";
  const soap = "entry_point:POST:/ws/BillingPort#notifyCancellation";
  const technical = (path: string, owner: string, method: string) => `method:${J}/${path}#${owner}::${method}`;

  it("reads a JAX-RS resource under the mount of the CXF servlet: verb, class path and method path", () => {
    expect(node(status)?.attributes).toEqual({
      kind: "jaxrs_route",
      url: "/ws/orders/{id}/status",
      http_method: "GET",
      handler: "com.toyapp.web.OrderResource::status",
      declared_in: `${J}/web/OrderResource.java`,
      line: 17,
    });
    expect(node(cancel)).toMatchObject({
      label: "POST /ws/orders/{id}/cancel",
      attributes: { kind: "jaxrs_route", http_method: "POST", line: 24 },
      evidence: [{ ref: "run" }],
    });
  });

  it("reads a SOAP operation of the service interface, named by @WebMethod, handled by the implementation", () => {
    expect(node(soap)).toMatchObject({
      label: "POST /ws/BillingPort#notifyCancellation",
      attributes: {
        kind: "soap_operation",
        url: "/ws/BillingPort#notifyCancellation",
        http_method: "POST",
        handler: "com.toyapp.ws.BillingPortImpl::notifyOrderCancelled",
        declared_in: `${J}/ws/BillingPort.java`,
        line: 11,
      },
    });
  });

  it("resolves each endpoint to the technical method that handles it", () => {
    const resource = technical("web/OrderResource.java", "com.toyapp.web::OrderResource", "status");
    expect(link("code_implements", resource, status)).toMatchObject({
      source: { key: resource, graph: TOY_TECHNICAL_GRAPH },
      attributes: { basis: "JAX-RS method annotated for GET /ws/orders/{id}/status" },
    });
    expect(
      link("code_implements", technical("web/OrderResource.java", "com.toyapp.web::OrderResource", "cancel"), cancel),
    ).toBeDefined();
    // The implementation's method, not the interface's: the technical graph links the two itself.
    const impl = technical("ws/BillingPortImpl.java", "com.toyapp.ws::BillingPortImpl", "notifyOrderCancelled");
    expect(link("code_implements", impl, soap)?.attributes).toMatchObject({
      basis: "the method that implements the SOAP operation notifyCancellation",
    });
    expect(
      links().some(
        (l) => l.type === "code_implements" && (l.source as { key: string }).key.includes("BillingPort.java"),
      ),
    ).toBe(false);
  });

  it("resolves a request of a template to the route that answers it, a run-time segment being a guess", () => {
    const l = link("calls_ajax", T("WEB-INF/jsp/order/detail.jsp"), cancel);
    expect(l?.evidence).toEqual([{ ref: "guess" }]);
    expect(l?.attributes).toMatchObject({ mechanisms: ["jquery"], http_methods: ["POST"] });
  });

  it("counts the client stub, skips it, and counts the servlets and the entry points by kind", () => {
    expect(r.stats.ignored).toMatchObject({ openapi_without_implementation: 1, soap_client_stub: 1, url_href: 2 });
    expect(r.stats.entries).toEqual({
      servlet: 3,
      servlet_dispatch: 9,
      spring_route: 5,
      jaxrs_route: 5,
      soap_operation: 3,
    });
    expect([r.stats.xml_endpoints, r.stats.openapi_contracts, r.stats.openapi_routes]).toEqual([2, 1, 2]);
    expect(nodes().some((n) => n.key.includes("Carrier"))).toBe(false);
    expect(countLines(r).find((x) => x.startsWith("CXF endpoints read:"))).toBe(
      "CXF endpoints read: 2 declared in Spring XML, 2 routes of 1 OpenAPI contracts (1 without an implementing class)",
    );
    expect(countLines(r).find((x) => x.startsWith("entry points:"))).toBe(
      "entry points: jaxrs_route 5, servlet 3, servlet_dispatch 9, soap_operation 3, spring_route 5; Spring routes held by the technical graph 2; front controllers 1; CXF servlets 1",
    );
  });

  it("keeps a graph written in web_ui@1.0.0 in that version: the endpoints are counted, the CXF servlet is a servlet", async () => {
    const old = await parseToDelta({
      ...configFromEnv({
        APP: "toyapp",
        CODEBASE: TOY_ROOT,
        ON_BEHALF_OF: "operator",
        OPENAPI_CONTRACTS: "**/openapi/*.json",
      }),
      deltaFile: join(dir, "old.ndjson"),
      technical: toyTechnical(),
      ontology: "web_ui@1.0.0",
      now: new Date("2026-10-19T12:00:00Z"),
    });
    const lines = readFileSync(old.deltaFile, "utf8").trim().split("\n");
    const oldHeader = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
    const oldItems = lines.slice(1).map((l) => JSON.parse(l) as DeltaItem);
    expect(oldHeader.ontology).toBe("web_ui@1.0.0");
    expect(old.stats.entries).toEqual({ servlet: 4, servlet_dispatch: 9, spring_route: 5 });
    expect(old.stats.ignored).toMatchObject({
      jaxrs_route_needs_1_1_0: 5,
      soap_operation_needs_1_1_0: 3,
      soap_xml_endpoint_needs_1_1_0: 1,
      jaxrs_xml_server_needs_1_1_0: 1,
    });
    expect(oldHeader.perimeter?.excludes?.at(-1)).toMatch(/the graph is web_ui@1\.0\.0.*\(10 seen/);
    expect(oldItems.some((i) => i.op === "upsert_node" && i.key === "entry_point:ANY:/ws/*")).toBe(true);
    const principal = toolPrincipal("web-ui", "web_ui/toyapp", ["application:toyapp", "repository:toyapp"]);
    const { errors, endpointErrors } = checkDelta(oldHeader, oldItems, principal);
    expect(errors).toEqual([]);
    expect(endpointErrors).toEqual([]);
  });
});

describe("the CXF endpoints declared in Spring XML and in an OpenAPI contract", () => {
  const xml = `${W}/WEB-INF/cxf-beans.xml`;
  const quote = "entry_point:POST:/ws/shipping#quote";
  const card = "entry_point:GET:/ws/rest/customers/{id}";
  const order = "entry_point:GET:/ws/v2/orders/{id}";
  const history = "entry_point:GET:/ws/v2/orders/{id}/history";
  const method = (path: string, owner: string, name: string) => `method:${J}/${path}#${owner}::${name}`;

  it("reads a <jaxws:endpoint> on a bean: the mount, the address, the operations of the interface, declared in the XML", () => {
    expect(node(quote)).toMatchObject({
      label: "POST /ws/shipping#quote",
      attributes: {
        kind: "soap_operation",
        url: "/ws/shipping#quote",
        http_method: "POST",
        handler: "com.toyapp.ws.ShippingServiceImpl::quote",
        declared_in: xml,
        line: 11,
      },
      evidence: [{ ref: "run" }],
    });
    expect(node("entry_point:POST:/ws/shipping#track")).toBeDefined();
    const impl = method("ws/ShippingServiceImpl.java", "com.toyapp.ws::ShippingServiceImpl", "quote");
    expect(link("code_implements", impl, quote)?.attributes?.basis).toBe(
      "the method that implements the SOAP operation quote, served by a <jaxws:endpoint> of Spring XML",
    );
    // The annotated reader does not mount the same service a second time under its name.
    expect(nodes().some((n) => n.key.startsWith("entry_point:POST:/ws/ShippingService"))).toBe(false);
  });

  it("reads the service beans of a <jaxrs:server> under the address, and the annotated reader skips the resource", () => {
    expect(node(card)?.attributes).toMatchObject({
      kind: "jaxrs_route",
      url: "/ws/rest/customers/{id}",
      http_method: "GET",
      handler: "com.toyapp.web.CustomerResource::card",
      declared_in: xml,
      line: 14,
    });
    expect(node("entry_point:GET:/ws/customers/{id}")).toBeUndefined();
    expect(
      link("code_implements", method("web/CustomerResource.java", "com.toyapp.web::CustomerResource", "card"), card),
    ).toBeDefined();
  });

  it("reads the paths and methods of a contract as routes mounted on the CXF servlet of the webapp that holds it", () => {
    expect(node(order)?.attributes).toEqual({
      kind: "jaxrs_route",
      url: "/ws/v2/orders/{id}",
      http_method: "GET",
      handler: "com.toyapp.web.OrdersApiImpl::getOrder",
      declared_in: `${W}/openapi/orders.json`,
      line: 6,
    });
    const impl = method("web/OrdersApiImpl.java", "com.toyapp.web::OrdersApiImpl", "getOrder");
    expect(link("code_implements", impl, order)?.attributes?.basis).toBe(
      `the method that implements the OpenAPI operation getOrder of ${W}/openapi/orders.json`,
    );
  });

  it("leaves the handler of a route without implementation absent, and counts it", () => {
    const attributes = node(history)?.attributes;
    expect(attributes).toMatchObject({ kind: "jaxrs_route", http_method: "GET", line: 14 });
    expect(attributes).not.toHaveProperty("handler");
    expect(r.stats.ignored.openapi_without_implementation).toBe(1);
    expect(links().some((l) => l.type === "code_implements" && (l.target as { key: string }).key === history)).toBe(
      false,
    );
  });

  it("reads no contract with the default patterns: the toy's contract is not named openapi.json", async () => {
    const plain = await parseToDelta({
      ...configFromEnv({ APP: "toyapp", CODEBASE: TOY_ROOT, ON_BEHALF_OF: "operator" }),
      deltaFile: join(dir, "plain.ndjson"),
      technical: toyTechnical(),
      now: new Date("2026-10-19T12:00:00Z"),
    });
    expect(plain.stats.openapi_contracts).toBe(0);
    expect(plain.scan.entries.some((e) => e.url.includes("/v2/"))).toBe(false);
    expect(plain.stats.xml_endpoints).toBe(2);
  });
});
