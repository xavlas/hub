// The CXF readers in the scanner, on small codebases written to a temporary directory: the mount (one CXF servlet,
// none, several), @ApplicationPath, an annotated interface and the class that implements it, the SOAP service shapes,
// the Spring XML declarations and what is counted as ignored. The toy fixture carries the plain cases (scan.test.ts).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { MemoryTechnicalIndex, type TechSymbol } from "@kanopai/producer-data-access/hub";
import { describe, expect, it } from "vitest";
import { type ScanInput, type ScanResult, scanCodebase } from "../src/scan.ts";

const CXF = "org.apache.cxf.transport.servlet.CXFServlet";

/** A web.xml with one CXF servlet per url-pattern. */
const webXml = (...patterns: string[]) =>
  `<web-app>${patterns
    .map(
      (p, i) =>
        `<servlet><servlet-name>cxf${i}</servlet-name><servlet-class>${CXF}</servlet-class></servlet>` +
        `<servlet-mapping><servlet-name>cxf${i}</servlet-name><url-pattern>${p}</url-pattern></servlet-mapping>`,
    )
    .join("")}</web-app>`;

const WEB = "src/main/webapp/WEB-INF/web.xml";

async function scan(
  files: Record<string, string>,
  technical: Record<string, TechSymbol[]> = {},
  over: Partial<ScanInput> = {},
): Promise<ScanResult> {
  const dir = mkdtempSync(join(tmpdir(), "web-ui-cxf-"));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    return await scanCodebase({
      codebase: dir,
      exclude: [],
      webappDirs: [],
      templateRoots: [],
      viewResolvers: [],
      dispatchParameters: [],
      frontControllers: [],
      cxfServlets: [CXF],
      technical: new MemoryTechnicalIndex(
        "technical/t",
        Object.fromEntries(Object.entries(technical).map(([path, symbols]) => [path, { symbols, truncated: false }])),
      ),
      ...over,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const method = (type: string, name: string): TechSymbol => ({
  key: `method:x#p::${type}::${name}`,
  type: "method",
  name,
  qualifiedName: `p::${type}::${name}`,
  startLine: 1,
  endLine: 99,
});

const keys = (r: ScanResult) => r.entries.map((e) => e.key).sort();
const implementers = (r: ScanResult) =>
  r.findings
    .filter((f) => f.type === "code_implements")
    .map((f) => [(f.source as { key: string }).key, (f.target as { key: string }).key]);

const RESOURCE = [
  "package p;",
  "import javax.ws.rs.*;",
  '@Path("/orders")',
  "public class OrderResource {",
  '  @GET @Path("/{id}") public String get(@PathParam("id") String id) { return ""; }',
  "}",
].join("\n");

const SERVICE = [
  "package p;",
  "import javax.jws.*;",
  '@WebService(name = "Billing")',
  "public interface Billing {",
  "  boolean ping();",
  "}",
].join("\n");

describe("the CXF mount", () => {
  it("is the url-pattern of the one CXF servlet of web.xml, and the servlet is no entry point", async () => {
    const r = await scan({
      [WEB]: webXml("/services/rest/*"),
      "p/OrderResource.java": RESOURCE,
      "p/Billing.java": SERVICE,
    });
    expect(keys(r)).toEqual([
      "entry_point:GET:/services/rest/orders/{id}",
      "entry_point:POST:/services/rest/Billing#ping",
    ]);
    expect(r.stats.cxf_servlets).toBe(1);
    expect(r.stats.ignored).toEqual({
      jaxrs_handler_without_technical_node: 1,
      soap_handler_without_technical_node: 1,
    });
  });

  it("is the root without a CXF servlet, and the resource is counted", async () => {
    const r = await scan({ "p/OrderResource.java": RESOURCE, "p/Billing.java": SERVICE });
    expect(keys(r)).toEqual(["entry_point:GET:/orders/{id}", "entry_point:POST:/Billing#ping"]);
    expect(r.stats.ignored).toMatchObject({ jaxrs_without_servlet_mount: 1, soap_without_servlet_mount: 1 });
  });

  it("is the root with several mounts, and the resource is counted", async () => {
    const r = await scan({
      [WEB]: webXml("/ws/*", "/rest/*"),
      "p/OrderResource.java": RESOURCE,
      "p/Billing.java": SERVICE,
    });
    expect(keys(r)).toEqual(["entry_point:GET:/orders/{id}", "entry_point:POST:/Billing#ping"]);
    expect(r.stats.ignored).toMatchObject({ jaxrs_mount_ambiguous: 1, soap_mount_ambiguous: 1 });
    expect(r.stats.cxf_servlets).toBe(2);
  });

  it("takes the class names of CXF_SERVLETS, and an extension mapping is no mount", async () => {
    const own = webXml("/ws/*").replaceAll(CXF, "com.acme.MyCxfServlet");
    const named = await scan(
      { [WEB]: own, "p/OrderResource.java": RESOURCE },
      {},
      { cxfServlets: ["com.acme.MyCxfServlet"] },
    );
    expect(keys(named)).toEqual(["entry_point:GET:/ws/orders/{id}"]);
    const other = await scan({ [WEB]: own, "p/OrderResource.java": RESOURCE });
    expect(other.entries.map((e) => [e.key, e.kind])).toEqual([
      ["entry_point:ANY:/ws/*", "servlet"],
      ["entry_point:GET:/orders/{id}", "jaxrs_route"],
    ]);
    const extension = await scan({ [WEB]: webXml("*.ws"), "p/OrderResource.java": RESOURCE });
    expect(keys(extension)).toEqual(["entry_point:GET:/orders/{id}"]);
    expect(extension.stats.ignored).toMatchObject({ jaxrs_without_servlet_mount: 1 });
  });

  it("is followed by the @ApplicationPath of the one Application of the repository", async () => {
    const app = [
      "package p;",
      "import javax.ws.rs.ApplicationPath;",
      '@ApplicationPath("/api")',
      "public class App extends Application {}",
    ].join("\n");
    const r = await scan({ [WEB]: webXml("/rest/*"), "p/OrderResource.java": RESOURCE, "p/App.java": app });
    expect(keys(r)).toEqual(["entry_point:GET:/rest/api/orders/{id}"]);
    const two = await scan({
      [WEB]: webXml("/rest/*"),
      "p/OrderResource.java": RESOURCE,
      "p/App.java": app,
      "q/Other.java": app.replace("package p", "package q").replace("App", "Other"),
    });
    expect(keys(two)).toEqual(["entry_point:GET:/rest/orders/{id}"]);
    expect(two.stats.ignored).toMatchObject({ jaxrs_application_path_ambiguous: 2 });
  });
});

describe("JAX-RS", () => {
  it("counts a path built from a constant and a sub-resource locator, and reads the other methods", async () => {
    const resource = [
      "package p;",
      "import javax.ws.rs.*;",
      '@Path("/orders")',
      "public class OrderResource {",
      '  @GET @Path(Paths.STATUS) public String status() { return ""; }',
      '  @Path("/{id}/lines") public Lines lines() { return null; }',
      '  @DELETE @Path("/{id: [0-9]+}") public void remove() {}',
      "}",
    ].join("\n");
    const r = await scan({ [WEB]: webXml("/ws/*"), "p/OrderResource.java": resource });
    expect(keys(r)).toEqual(["entry_point:DELETE:/ws/orders/{id}"]);
    expect(r.stats.ignored).toMatchObject({ jaxrs_path_not_literal: 1, jaxrs_subresource_locator: 1 });
  });

  it("is handled by the one class that implements an annotated interface, else by the interface", async () => {
    const api = [
      "package p;",
      "import javax.ws.rs.*;",
      '@Path("/items")',
      "public interface ItemApi {",
      "  @GET String list();",
      "}",
    ].join("\n");
    const impl = (name: string) =>
      ["package p;", `public class ${name} implements ItemApi {`, '  public String list() { return ""; }', "}"].join(
        "\n",
      );
    const files = { [WEB]: webXml("/ws/*"), "p/ItemApi.java": api };
    const technical = {
      "p/ItemImpl.java": [method("ItemImpl", "list")],
      "p/ItemApi.java": [method("ItemApi", "list")],
    };
    const one = await scan({ ...files, "p/ItemImpl.java": impl("ItemImpl") }, technical);
    expect(one.entries.map((e) => [e.key, e.handler])).toEqual([["entry_point:GET:/ws/items", "p.ItemImpl::list"]]);
    expect(implementers(one)).toEqual([["method:x#p::ItemImpl::list", "entry_point:GET:/ws/items"]]);
    // The implementation's method is not in the technical graph: the interface's method stands for it.
    const fallback = await scan(
      { ...files, "p/ItemImpl.java": impl("ItemImpl") },
      { "p/ItemApi.java": [method("ItemApi", "list")] },
    );
    expect(implementers(fallback)).toEqual([["method:x#p::ItemApi::list", "entry_point:GET:/ws/items"]]);
    const two = await scan(
      { ...files, "p/ItemImpl.java": impl("ItemImpl"), "p/ItemImpl2.java": impl("ItemImpl2") },
      technical,
    );
    expect(two.entries.map((e) => e.handler)).toEqual(["p.ItemApi::list"]);
    expect(two.stats.ignored).toMatchObject({ jaxrs_implementation_ambiguous: 1 });
    const none = await scan(files, technical);
    expect(none.entries.map((e) => e.handler)).toEqual(["p.ItemApi::list"]);
    expect(none.stats.ignored).toEqual({});
  });

  it("finds the technical method of a resource, and counts the one the technical graph does not hold", async () => {
    const r = await scan(
      { [WEB]: webXml("/ws/*"), "p/OrderResource.java": RESOURCE },
      { "p/OrderResource.java": [method("OrderResource", "get")] },
    );
    expect(implementers(r)).toEqual([["method:x#p::OrderResource::get", "entry_point:GET:/ws/orders/{id}"]]);
    expect(r.stats.ignored).toEqual({});
  });
});

describe("JAX-WS", () => {
  const impl = (extra = "", cls = "BillingImpl", iface = "Billing") =>
    [
      "package p;",
      "import javax.jws.WebService;",
      `@WebService(endpointInterface = "p.${iface}"${extra})`,
      `public class ${cls} implements ${iface} {`,
      "  public boolean ping() { return true; }",
      "}",
    ].join("\n");
  const files = { [WEB]: webXml("/ws/*"), "p/Billing.java": SERVICE };

  it("is named by the serviceName of the implementation first, then the interface's serviceName and name", async () => {
    const plain = await scan({ ...files, "p/BillingImpl.java": impl() });
    expect(keys(plain)).toEqual(["entry_point:POST:/ws/Billing#ping"]);
    expect(plain.entries[0]).toMatchObject({ handler: "p.BillingImpl::ping", declaredIn: "p/Billing.java" });
    const named = await scan({ ...files, "p/BillingImpl.java": impl(', serviceName = "BillingService"') });
    expect(keys(named)).toEqual(["entry_point:POST:/ws/BillingService#ping"]);
    const onInterface = SERVICE.replace('name = "Billing"', 'name = "Billing", serviceName = "Ledger"');
    const ledger = await scan({ ...files, "p/Billing.java": onInterface, "p/BillingImpl.java": impl() });
    expect(keys(ledger)).toEqual(["entry_point:POST:/ws/Ledger#ping"]);
    const unnamed = await scan({ ...files, "p/Billing.java": SERVICE.replace('(name = "Billing")', "") });
    expect(keys(unnamed)).toEqual(["entry_point:POST:/ws/Billing#ping"]);
  });

  it("reads the implementation's @WebService only once, with its interface", async () => {
    const r = await scan({ ...files, "p/BillingImpl.java": impl() });
    expect(r.entries).toHaveLength(1);
    // A class that implements an annotated interface without naming it in endpointInterface is covered too.
    const bare = impl().replace('(endpointInterface = "p.Billing")', "");
    expect((await scan({ ...files, "p/BillingImpl.java": bare })).entries).toHaveLength(1);
  });

  it("counts an endpointInterface the repository does not hold, and several implementations", async () => {
    const outside = await scan({
      [WEB]: webXml("/ws/*"),
      "p/BillingImpl.java": impl().replace("p.Billing", "com.vendor.Billing"),
    });
    expect(outside.entries).toEqual([]);
    expect(outside.stats.ignored).toEqual({ soap_endpoint_interface_outside_repository: 1 });
    const two = await scan({ ...files, "p/BillingImpl.java": impl(), "p/BillingImpl2.java": impl("", "BillingImpl2") });
    expect(two.entries.map((e) => e.handler)).toEqual(["p.Billing::ping"]);
    expect(two.stats.ignored).toMatchObject({ soap_implementation_ambiguous: 1 });
  });

  it("takes the interface of a class that names a plain interface, and the class itself when it has none", async () => {
    const plain = ["package p;", "public interface Ledger {", "  int total();", "}"].join("\n");
    const impl2 = [
      "package p;",
      "import javax.jws.WebService;",
      '@WebService(endpointInterface = "p.Ledger", serviceName = "Books")',
      "public class LedgerImpl implements Ledger {",
      "  public int total() { return 0; }",
      "}",
    ].join("\n");
    const viaClass = await scan({ [WEB]: webXml("/ws/*"), "p/Ledger.java": plain, "p/LedgerImpl.java": impl2 });
    expect(viaClass.entries.map((e) => [e.key, e.handler, e.declaredIn])).toEqual([
      ["entry_point:POST:/ws/Books#total", "p.LedgerImpl::total", "p/Ledger.java"],
    ]);
    const codeFirst = [
      "package p;",
      "import javax.jws.*;",
      '@WebService(serviceName = "Hello")',
      "public class Hello {",
      '  @WebMethod(operationName = "greet") public String hi() { return ""; }',
      '  public String hidden() { return ""; }',
      "}",
    ].join("\n");
    const first = await scan({ [WEB]: webXml("/ws/*"), "p/Hello.java": codeFirst });
    expect(first.entries.map((e) => [e.key, e.handler])).toEqual([["entry_point:POST:/ws/Hello#greet", "p.Hello::hi"]]);
  });

  it("skips the client stubs and the port interfaces they return, and counts them", async () => {
    const stub = [
      "package p.client;",
      "import javax.xml.ws.*;",
      '@WebServiceClient(name = "CarrierService") public class CarrierService extends Service {',
      '  @WebEndpoint(name = "CarrierPort") public CarrierPort getCarrierPort() { return null; }',
      "}",
    ].join("\n");
    const port = [
      "package p.client;",
      "import javax.jws.WebService;",
      '@WebService(name = "CarrierPort")',
      "public interface CarrierPort {",
      "  String track(String id);",
      "}",
    ].join("\n");
    const r = await scan({ ...files, "p/client/CarrierService.java": stub, "p/client/CarrierPort.java": port });
    expect(keys(r)).toEqual(["entry_point:POST:/ws/Billing#ping"]);
    expect(r.stats.ignored).toMatchObject({ soap_client_stub: 2 });
  });

  it("is handled by the technical method of the implementation, else of the interface", async () => {
    const technical = {
      "p/BillingImpl.java": [method("BillingImpl", "ping")],
      "p/Billing.java": [method("Billing", "ping")],
    };
    const r = await scan({ ...files, "p/BillingImpl.java": impl() }, technical);
    expect(implementers(r)).toEqual([["method:x#p::BillingImpl::ping", "entry_point:POST:/ws/Billing#ping"]]);
    const onlyInterface = await scan(
      { ...files, "p/BillingImpl.java": impl() },
      { "p/Billing.java": [method("Billing", "ping")] },
    );
    expect(implementers(onlyInterface)).toEqual([["method:x#p::Billing::ping", "entry_point:POST:/ws/Billing#ping"]]);
    const link = onlyInterface.findings.find((f) => f.type === "code_implements");
    expect(link?.basis).toBe("the interface method of the SOAP operation ping");
  });
});

const NS =
  'xmlns="http://www.springframework.org/schema/beans" xmlns:jaxws="http://cxf.apache.org/jaxws" xmlns:jaxrs="http://cxf.apache.org/jaxrs"';
const beansXml = (...body: string[]) => `<beans ${NS}>\n${body.join("\n")}\n</beans>`;

const BILLING_IMPL = [
  "package p;",
  "import javax.jws.WebService;",
  '@WebService(endpointInterface = "p.Billing")',
  "public class BillingImpl implements Billing {",
  "  public boolean ping() { return true; }",
  "}",
].join("\n");

describe("a <jaxws:endpoint> of Spring XML", () => {
  const files = { [WEB]: webXml("/ws/*"), "p/Billing.java": SERVICE, "p/BillingImpl.java": BILLING_IMPL };
  const wsXml = "src/main/webapp/WEB-INF/ws.xml";

  it("is mounted on the CXF servlet of its webapp at its address, with the operations of the interface", async () => {
    const r = await scan({
      ...files,
      [wsXml]: beansXml(
        '<bean id="billing" class="p.BillingImpl"/>',
        '<jaxws:endpoint id="b" implementor="#billing" address="/invoicing"/>',
      ),
    });
    expect(r.entries.map((e) => [e.key, e.kind, e.handler, e.declaredIn, e.line])).toEqual([
      ["entry_point:POST:/ws/invoicing#ping", "soap_operation", "p.BillingImpl::ping", wsXml, 3],
    ]);
    // The service is not mounted a second time under its annotated name.
    expect(r.stats.xml_endpoints).toBe(1);
    expect(r.stats.ignored).toEqual({ soap_handler_without_technical_node: 1 });
  });

  it("takes an implementor written as a class, an address without a slash, and the serviceClass of the endpoint", async () => {
    const r = await scan({
      ...files,
      "src/main/resources/ws.xml": beansXml(
        '<jaxws:endpoint implementor="p.BillingImpl" address="invoicing/v2"/>',
        '<jaxws:endpoint implementor="p.BillingImpl" serviceClass="p.Billing" address="/other"/>',
      ),
    });
    // Outside every webapp, the one CXF servlet of the repository stands in for the mount.
    expect(keys(r)).toEqual(["entry_point:POST:/ws/invoicing/v2#ping", "entry_point:POST:/ws/other#ping"]);
  });

  it("is found through a nested <jaxws:implementor> and through the parent of a bean", async () => {
    const r = await scan({
      ...files,
      [wsXml]: beansXml(
        '<bean id="base" abstract="true" class="p.BillingImpl"/>',
        '<bean id="billing" parent="base"/>',
        '<jaxws:endpoint address="/a" implementor="#billing"/>',
        '<jaxws:endpoint address="/b"><jaxws:implementor><bean class="p.BillingImpl"/></jaxws:implementor></jaxws:endpoint>',
      ),
    });
    expect(keys(r)).toEqual(["entry_point:POST:/ws/a#ping", "entry_point:POST:/ws/b#ping"]);
  });

  it("finds its bean in another Spring file that the web.xml names, or that the first one imports", async () => {
    const named = webXml("/ws/*").replace(
      "<web-app>",
      "<web-app><context-param><param-name>contextConfigLocation</param-name>" +
        "<param-value>classpath:spring/ws.xml</param-value></context-param>",
    );
    const r = await scan({
      ...files,
      [WEB]: named,
      "src/main/resources/spring/ws.xml": beansXml(
        '<import resource="beans.xml"/>',
        '<jaxws:endpoint implementor="#billing" address="/invoicing"/>',
      ),
      "src/main/resources/spring/beans.xml": beansXml('<bean id="billing" class="p.BillingImpl"/>'),
    });
    expect(keys(r)).toEqual(["entry_point:POST:/ws/invoicing#ping"]);
  });

  it("takes the mount of its own webapp when the repository holds several", async () => {
    const r = await scan({
      "a/WEB-INF/web.xml": webXml("/alpha/*"),
      "b/WEB-INF/web.xml": webXml("/beta/*"),
      "b/WEB-INF/ws.xml": beansXml(
        '<bean id="billing" class="p.BillingImpl"/>',
        '<jaxws:endpoint implementor="#billing" address="/invoicing"/>',
      ),
      "p/Billing.java": SERVICE,
      "p/BillingImpl.java": BILLING_IMPL,
    });
    expect(keys(r)).toEqual(["entry_point:POST:/beta/invoicing#ping"]);
    expect(r.stats.ignored).not.toHaveProperty("soap_xml_mount_ambiguous");
  });

  it("counts a bean it cannot find, a class outside the repository, and an address that is not a path", async () => {
    const r = await scan({
      ...files,
      [wsXml]: beansXml(
        '<bean id="vendor" class="com.vendor.Impl"/>',
        '<bean id="billing" class="p.BillingImpl"/>',
        '<jaxws:endpoint implementor="#missing" address="/a"/>',
        '<jaxws:endpoint implementor="#vendor" address="/b"/>',
        '<jaxws:endpoint implementor="#billing" address="${ws.base}/c"/>',
        '<jaxws:endpoint implementor="#billing" address="http://localhost:9000/d"/>',
        '<jaxws:endpoint implementor="#billing"/>',
      ),
    });
    // Only the annotated service is read, under its own name: no endpoint of the XML gave an operation.
    expect(keys(r)).toEqual(["entry_point:POST:/ws/Billing#ping"]);
    expect(r.stats.ignored).toEqual({
      soap_handler_without_technical_node: 1,
      soap_xml_bean_not_found: 1,
      soap_xml_class_outside_repository: 1,
      soap_xml_address_not_path: 3,
    });
  });

  it("counts a class that is no web service, and prefers the bean of the declaring file", async () => {
    const plain = "package p;\npublic class Plain {\n  public void run() {}\n}";
    const r = await scan({
      ...files,
      "p/Plain.java": plain,
      "src/main/webapp/WEB-INF/a.xml": beansXml('<bean id="x" class="p.Plain"/>'),
      "src/main/webapp/WEB-INF/b.xml": beansXml(
        '<bean id="x" class="p.BillingImpl"/>',
        '<jaxws:endpoint implementor="#x" address="/x"/>',
      ),
      "src/main/webapp/WEB-INF/c.xml": beansXml(
        '<bean id="y" class="p.Plain"/>',
        '<jaxws:endpoint implementor="#y" address="/y"/>',
      ),
    });
    // Two beans of one id in the files of a webapp: the one of the declaring file wins.
    expect(keys(r)).toEqual(["entry_point:POST:/ws/x#ping"]);
    expect(r.stats.ignored).toMatchObject({ soap_xml_implementor_not_webservice: 1 });
  });
});

describe("a <jaxrs:server> of Spring XML", () => {
  const wsXml = "src/main/webapp/WEB-INF/rest.xml";

  it("serves the @Path routes of its service beans under the mount and its address", async () => {
    const r = await scan({
      [WEB]: webXml("/ws/*"),
      "p/OrderResource.java": RESOURCE,
      [wsXml]: beansXml(
        '<bean id="orders" class="p.OrderResource"/>',
        '<jaxrs:server address="/rest"><jaxrs:serviceBeans><ref bean="orders"/></jaxrs:serviceBeans></jaxrs:server>',
      ),
    });
    expect(r.entries.map((e) => [e.key, e.kind, e.handler, e.declaredIn, e.line])).toEqual([
      ["entry_point:GET:/ws/rest/orders/{id}", "jaxrs_route", "p.OrderResource::get", wsXml, 3],
    ]);
    expect(r.stats.xml_endpoints).toBe(1);
  });

  it("takes an inner bean, several service beans and an empty address; the @Path of an interface goes to its implementation", async () => {
    const api = [
      "package p;",
      "import javax.ws.rs.*;",
      '@Path("/items")',
      "public interface ItemApi {",
      "  @GET String list();",
      "}",
    ].join("\n");
    const impl = [
      "package p;",
      "public class ItemImpl implements ItemApi {",
      '  public String list() { return ""; }',
      "}",
    ].join("\n");
    const r = await scan(
      {
        [WEB]: webXml("/ws/*"),
        "p/OrderResource.java": RESOURCE,
        "p/ItemApi.java": api,
        "p/ItemImpl.java": impl,
        [wsXml]: beansXml(
          '<jaxrs:server><jaxrs:serviceBeans><bean class="p.OrderResource"/><bean class="p.ItemImpl"/></jaxrs:serviceBeans></jaxrs:server>',
        ),
      },
      { "p/ItemImpl.java": [method("ItemImpl", "list")] },
    );
    expect(r.entries.map((e) => [e.key, e.handler])).toEqual([
      ["entry_point:GET:/ws/orders/{id}", "p.OrderResource::get"],
      ["entry_point:GET:/ws/items", "p.ItemImpl::list"],
    ]);
    expect(implementers(r)).toEqual([["method:x#p::ItemImpl::list", "entry_point:GET:/ws/items"]]);
    expect(r.stats.xml_endpoints).toBe(1);
  });

  it("counts a bean with no @Path, a class outside the repository, a server with no bean and an address that is a URL", async () => {
    const plain = "package p;\npublic class Plain {\n}";
    const r = await scan({
      [WEB]: webXml("/ws/*"),
      "p/Plain.java": plain,
      [wsXml]: beansXml(
        '<jaxrs:server address="/a"><jaxrs:serviceBeans><bean class="p.Plain"/><bean class="com.vendor.R"/></jaxrs:serviceBeans></jaxrs:server>',
        '<jaxrs:server address="/b"/>',
        '<jaxrs:server address="http://localhost:8080/c"><jaxrs:serviceBeans><bean class="p.Plain"/></jaxrs:serviceBeans></jaxrs:server>',
      ),
    });
    expect(r.entries).toEqual([]);
    expect(r.stats.ignored).toEqual({
      jaxrs_xml_bean_without_path: 1,
      jaxrs_xml_class_outside_repository: 1,
      jaxrs_xml_server_without_beans: 1,
      jaxrs_xml_address_not_path: 1,
    });
    expect(r.stats.xml_endpoints).toBe(0);
  });

  it("is mounted at the root, and counted, when the webapp has no CXF servlet", async () => {
    const r = await scan({
      [WEB]: "<web-app></web-app>",
      "p/OrderResource.java": RESOURCE,
      [wsXml]: beansXml(
        '<jaxrs:server address="/rest"><jaxrs:serviceBeans><bean class="p.OrderResource"/></jaxrs:serviceBeans></jaxrs:server>',
      ),
    });
    expect(keys(r)).toEqual(["entry_point:GET:/rest/orders/{id}"]);
    expect(r.stats.ignored).toMatchObject({ jaxrs_xml_without_servlet_mount: 1 });
  });
});

describe("the OpenAPI contracts", () => {
  const contract = (paths: Record<string, Record<string, object>>) =>
    JSON.stringify({ openapi: "3.0.3", paths }, null, 2);
  const get = (operationId: string, ...tags: string[]) => ({ get: { operationId, tags } });
  const API = [
    "package p;",
    "import com.gen.api.OrdersApi;",
    "public class OrdersApiImpl implements OrdersApi {",
    '  public String getOrder(String id) { return ""; }',
    "}",
  ].join("\n");
  const CONTRACT = "src/main/webapp/openapi/openapi.json";
  const orders = contract({
    "/v2/orders/{id}": get("getOrder", "orders"),
    "/v2/orders/{id}/lines": get("listLines", "orders"),
  });

  it("gives one route per path and method, handled by the class that implements the interface named after the tag", async () => {
    const r = await scan(
      { [WEB]: webXml("/api/*"), [CONTRACT]: orders, "p/OrdersApiImpl.java": API },
      { "p/OrdersApiImpl.java": [method("OrdersApiImpl", "getOrder")] },
    );
    expect(r.entries.map((e) => [e.key, e.kind, e.handler, e.declaredIn, e.line])).toEqual([
      ["entry_point:GET:/api/v2/orders/{id}", "jaxrs_route", "p.OrdersApiImpl::getOrder", CONTRACT, 5],
      ["entry_point:GET:/api/v2/orders/{id}/lines", "jaxrs_route", undefined, CONTRACT, 13],
    ]);
    expect(implementers(r)).toEqual([["method:x#p::OrdersApiImpl::getOrder", "entry_point:GET:/api/v2/orders/{id}"]]);
    expect(r.findings.find((f) => f.type === "code_implements")?.basis).toBe(
      `the method that implements the OpenAPI operation getOrder of ${CONTRACT}`,
    );
    expect(r.stats.ignored).toEqual({ openapi_without_implementation: 1 });
    expect([r.stats.openapi_contracts, r.stats.openapi_routes]).toEqual([1, 2]);
  });

  it("has no handler when no scanned class implements the interface, and counts every route", async () => {
    const r = await scan({ [WEB]: webXml("/api/*"), [CONTRACT]: orders });
    expect(r.entries.map((e) => e.handler)).toEqual([undefined, undefined]);
    expect(r.stats.ignored).toEqual({ openapi_without_implementation: 2 });
  });

  it("mounts on the CXF servlet of the webapp that holds the contract, else of the repository, else at the root", async () => {
    const two = await scan({
      "a/WEB-INF/web.xml": webXml("/alpha/*"),
      "b/WEB-INF/web.xml": webXml("/beta/*"),
      "b/openapi/openapi.json": contract({ "/x": get("x") }),
    });
    expect(keys(two)).toEqual(["entry_point:GET:/beta/x"]);
    const outside = await scan({ [WEB]: webXml("/api/*"), "contracts/openapi.json": contract({ "/x": get("x") }) });
    expect(keys(outside)).toEqual(["entry_point:GET:/api/x"]);
    const none = await scan({ "contracts/openapi.json": contract({ "/x": get("x") }) });
    expect(keys(none)).toEqual(["entry_point:GET:/x"]);
    expect(none.stats.ignored).toMatchObject({ openapi_without_servlet_mount: 1 });
    const several = await scan({
      [WEB]: webXml("/api/*", "/rest/*"),
      "contracts/openapi.json": contract({ "/x": get("x") }),
    });
    expect(keys(several)).toEqual(["entry_point:GET:/x"]);
    expect(several.stats.ignored).toMatchObject({ openapi_mount_ambiguous: 1 });
  });

  it("reads every verb, HEAD and OPTIONS as ANY, and keeps the first of two routes with one key", async () => {
    const all = contract({
      "/a": { get: {}, post: {}, put: {}, delete: {}, patch: {}, head: {}, options: {}, parameters: [] as never },
    });
    const r = await scan({ [WEB]: webXml("/api/*"), "openapi.json": all });
    expect(keys(r)).toEqual([
      "entry_point:ANY:/api/a",
      "entry_point:DELETE:/api/a",
      "entry_point:GET:/api/a",
      "entry_point:PATCH:/api/a",
      "entry_point:POST:/api/a",
      "entry_point:PUT:/api/a",
    ]);
    expect(r.stats.ignored).toMatchObject({ openapi_route_duplicate: 1 });
  });

  it("matches a tag to its interface by squashed name, a missing tag to the one Api implementation of the method", async () => {
    const dashed = [
      "package p;",
      "import com.gen.api.OrderItemsApi;",
      "public class Items implements OrderItemsApi {",
      '  public String get_item() { return ""; }',
      '  public String getItem() { return ""; }',
      "}",
    ].join("\n");
    const untagged = [
      "package p;",
      "import com.gen.api.DefaultApi;",
      "public class Misc implements DefaultApi {",
      '  public String ping() { return ""; }',
      "}",
    ].join("\n");
    const r = await scan({
      [WEB]: webXml("/api/*"),
      "openapi.json": contract({
        "/items/{id}": get("get-item", "order-items"),
        "/ping": get("ping"),
        "/other": get("unknown", "order-items"),
      }),
      "p/Items.java": dashed,
      "p/Misc.java": untagged,
    });
    expect(r.entries.map((e) => [e.url, e.handler])).toEqual([
      ["/api/items/{id}", "p.Items::getItem"],
      ["/api/ping", "p.Misc::ping"],
      ["/api/other", undefined],
    ]);
  });

  it("counts several implementations instead of choosing one", async () => {
    const r = await scan({
      [WEB]: webXml("/api/*"),
      "openapi.json": contract({ "/o": get("getOrder", "orders") }),
      "p/A.java": API.replace("OrdersApiImpl", "A"),
      "p/B.java": API.replace("OrdersApiImpl", "B"),
    });
    expect(r.entries.map((e) => e.handler)).toEqual([undefined]);
    expect(r.stats.ignored).toMatchObject({ openapi_implementation_ambiguous: 1, openapi_without_implementation: 1 });
  });

  it("is looked for with OPENAPI_CONTRACTS, and a document it cannot read is counted", async () => {
    const files = {
      [WEB]: webXml("/api/*"),
      "api/orders.json": contract({ "/o": get("getOrder") }),
      "docs/openapi.json": contract({ "/doc": get("doc") }),
      "api/broken.json": "{ not json",
      "api/other.json": '{ "info": {} }',
    };
    const custom = await scan(files, {}, { openapiContracts: ["api/*.json"] });
    expect(keys(custom)).toEqual(["entry_point:GET:/api/o"]);
    expect(custom.stats.ignored).toMatchObject({ openapi_contract_not_read: 2 });
    const defaults = await scan(files);
    expect(keys(defaults)).toEqual(["entry_point:GET:/api/doc"]);
  });

  it("reads a YAML contract through its paths section", async () => {
    const yaml = [
      "openapi: 3.0.3",
      "info:",
      "  title: Orders # not a path",
      "paths:",
      "  # the orders",
      "  /v2/orders/{id}:",
      "    parameters:",
      "      - name: id",
      "    get:",
      "      tags: [orders]",
      "      operationId: getOrder",
      "      responses:",
      "        '200':",
      "          description: ok",
      "    delete:",
      "      tags:",
      "        - orders",
      "      operationId: 'deleteOrder'",
      '  "/v2/orders":',
      "    post:",
      "      operationId: createOrder # inline comment",
      "components:",
      "  schemas:",
      "    get:",
      "      operationId: notARoute",
    ].join("\n");
    const impl = [
      "package p;",
      "import com.gen.api.OrdersApi;",
      "public class OrdersApiImpl implements OrdersApi {",
      '  public String getOrder(String id) { return ""; }',
      "  public void deleteOrder(String id) {}",
      "}",
    ].join("\n");
    const r = await scan({ [WEB]: webXml("/api/*"), "openapi.yaml": yaml, "p/OrdersApiImpl.java": impl });
    expect(r.entries.map((e) => [e.key, e.handler, e.line])).toEqual([
      ["entry_point:GET:/api/v2/orders/{id}", "p.OrdersApiImpl::getOrder", 9],
      ["entry_point:DELETE:/api/v2/orders/{id}", "p.OrdersApiImpl::deleteOrder", 15],
      ["entry_point:POST:/api/v2/orders", undefined, 20],
    ]);
  });

  it("resolves a request of a template to a route of a contract", async () => {
    const page = '<html><script>$.get("/api/v2/orders/" + id);</script></html>';
    const r = await scan({
      [WEB]: webXml("/api/*"),
      "src/main/webapp/openapi.json": contract({ "/v2/orders/{id}": get("getOrder", "orders") }),
      "src/main/webapp/index.jsp": page,
    });
    expect(
      r.findings.find(
        (f) => f.type === "calls_ajax" && f.target.graph === "own" && f.target.key.includes("/api/v2/orders"),
      ),
    ).toBeDefined();
  });
});

describe("a graph in web_ui@1.0.0", () => {
  const xml = beansXml(
    '<jaxws:endpoint id="a" implementor="#a" address="/A"/>',
    '<jaxws:endpoint id="b" implementor="#b" address="/B"/>',
    '<jaxrs:server address="/rest"><jaxrs:serviceBeans><ref bean="r"/></jaxrs:serviceBeans></jaxrs:server>',
  );

  it("leaves the graph as it was: the CXF servlet is a servlet and the endpoints are counted", async () => {
    const r = await scan(
      {
        [WEB]: webXml("/ws/*"),
        "p/OrderResource.java": RESOURCE,
        "p/Billing.java": SERVICE,
        "src/main/resources/ws.xml": xml,
        "openapi.json": JSON.stringify({ paths: { "/a": { get: {}, post: {} } } }),
      },
      {},
      { cxf: false },
    );
    expect(r.entries.map((e) => [e.key, e.kind])).toEqual([["entry_point:ANY:/ws/*", "servlet"]]);
    expect(r.stats.cxf_servlets).toBe(0);
    expect(r.stats.ignored).toEqual({
      servlet_class_outside_repository: 1,
      jaxrs_route_needs_1_1_0: 3,
      soap_operation_needs_1_1_0: 1,
      soap_xml_endpoint_needs_1_1_0: 2,
      jaxrs_xml_server_needs_1_1_0: 1,
    });
  });
});
