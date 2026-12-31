// The URL and template readers on small inputs: what is a run-time part, what is dropped, the servlet
// specification's order, the masking of JSP blocks, and the Java the scriptlets name.
import { describe, expect, it } from "vitest";
import { type JavaType, readJava } from "../src/java.ts";
import {
  applicationPath,
  clientPortTypes,
  isWebServiceClient,
  jaxrsRoutes,
  mountOf,
  pathTemplate,
  soapOperations,
  webService,
} from "../src/server-side.ts";
import { type CodeRef, javaUses, readExpression, readTemplate } from "../src/templates.ts";
import { parseUrl, resolveRequest, splitExpressions, type UrlTable } from "../src/urls.ts";

const url = (text: string, velocity = false) => parseUrl(splitExpressions(text, velocity));

describe("parseUrl", () => {
  it("drops a leading context path, keeps literal parameters and cuts a value continued at run time", () => {
    expect(url("${pageContext.request.contextPath}/order.do?task=edit&id=${o.id}")).toMatchObject({
      kind: "local",
      segments: ["order.do"],
      relative: false,
      dynamic: false,
      params: { task: "edit" },
    });
    expect(url("$link.contextPath/order.do?task=print", true).segments).toEqual(["order.do"]);
  });

  it("tells ignored, external and run-time URLs apart", () => {
    expect(url("#top").kind).toBe("ignored");
    expect(url("mailto:a@b.c").kind).toBe("ignored");
    expect(url("javascript:void(0)").kind).toBe("ignored");
    expect(url("https://other.example/x").kind).toBe("external");
    expect(url("//cdn.example/x.js").kind).toBe("external");
    expect(url("${next}").dynamic).toBe(true);
    expect(url("/orders/x${n}/edit").dynamic).toBe(true);
    expect(url("/orders/${id}/edit")).toMatchObject({ dynamic: false, segments: ["orders", "*", "edit"] });
    expect(url("../list.do")).toMatchObject({ relative: true, segments: ["..", "list.do"] });
  });

  it("reads JavaScript and Java expressions: literals, concatenations, template literals", () => {
    const e = (s: string) => readExpression(s, 0, false).parts;
    expect(e(`"/customer.do?command=edit&id=" + this.id;`)).toEqual([
      { lit: "/customer.do?command=edit&id=" },
      { expr: "this.id" },
    ]);
    expect(e("`/customers/search?q=${encodeURIComponent(n)}`)")).toEqual([
      { lit: "/customers/search?q=" },
      { expr: "encodeURIComponent(n)" },
    ]);
    expect(e(`ctx + '/x.do', function () {})`)).toEqual([{ expr: "ctx" }, { lit: "/x.do" }]);
  });
});

describe("resolveRequest", () => {
  const table: UrlTable = {
    servlets: [
      {
        pattern: "/order.do",
        entry: "entry_point:ANY:/order.do",
        dispatch: { parameter: "task", values: new Map([["list", "entry_point:ANY:/order.do?task=list"]]) },
      },
      { pattern: "/admin/*", entry: "entry_point:ANY:/admin/*", dispatch: null },
      { pattern: "*.do", entry: "entry_point:ANY:/*.do", dispatch: null },
    ],
    frontPrefixes: [""],
    routes: [
      {
        path: "/orders/{id}",
        methods: ["GET"],
        target: { own: true, key: "entry_point:GET:/orders/{id}", type: "entry_point" },
      },
      {
        path: "/orders/new",
        methods: ["GET"],
        target: { own: true, key: "entry_point:GET:/orders/new", type: "entry_point" },
      },
      {
        path: "/orders/{id}",
        methods: ["POST"],
        target: { own: true, key: "entry_point:POST:/orders/{id}", type: "entry_point" },
      },
    ],
    templates: new Map([["/help.jsp", "template:web/help.jsp"]]),
  };

  it("follows the servlet specification: exact, path prefix, extension, the JSP mapping, then the routes", () => {
    expect(resolveRequest(table, ["order.do"], { task: "list" }, "GET")).toMatchObject({
      kind: "entry",
      key: "entry_point:ANY:/order.do?task=list",
    });
    expect(resolveRequest(table, ["order.do"], { task: "zap" }, "GET")).toMatchObject({
      kind: "entry",
      key: "entry_point:ANY:/order.do",
      why: "task=zap is not dispatched",
    });
    expect(resolveRequest(table, ["admin", "x.do"], {}, "GET")).toMatchObject({ key: "entry_point:ANY:/admin/*" });
    expect(resolveRequest(table, ["other.do"], {}, "GET")).toMatchObject({ key: "entry_point:ANY:/*.do" });
    expect(resolveRequest(table, ["help.jsp"], {}, "GET")).toMatchObject({
      kind: "template",
      key: "template:web/help.jsp",
    });
  });

  it("prefers a literal route, the declared method, and makes a run-time segment a guess", () => {
    expect(resolveRequest(table, ["orders", "new"], {}, "GET")).toMatchObject({
      kind: "route",
      target: { key: "entry_point:GET:/orders/new" },
      guess: false,
    });
    expect(resolveRequest(table, ["orders", "42"], {}, "POST")).toMatchObject({
      target: { key: "entry_point:POST:/orders/{id}" },
      guess: false,
    });
    expect(resolveRequest(table, ["orders", "*"], {}, "GET")).toMatchObject({
      target: { key: "entry_point:GET:/orders/{id}" },
      guess: true,
    });
    expect(resolveRequest(table, ["nothing", "here"], {}, "GET")).toMatchObject({ kind: "none" });
  });
});

describe("readTemplate", () => {
  it("masks JSP blocks so that their Java never breaks a tag, and keeps the source lines", () => {
    const r = readTemplate(
      [
        '<%@ page import="a.b.Svc, a.c.*" %>',
        "<% if (x > 1) { %>",
        '<a href="<%= request.getContextPath() %>/list.do?task=list">L</a>',
        "<% } %>",
        "<a href=\"<c:url value='/c.do'/>\">C</a>",
        '<jsp:include page="part.jspf"/>',
      ].join("\r\n"),
      "jsp",
    );
    expect(r.imports).toEqual(["a.b.Svc", "a.c.*"]);
    expect(r.scriptlets).toBe(3);
    expect(r.requests.map((x) => [x.line, x.mechanism, x.url])).toEqual([
      [3, "href", [{ expr: "<%= request.getContextPath() %>" }, { lit: "/list.do?task=list" }]],
      [5, "href", [{ lit: "/c.do" }]],
    ]);
    expect(r.includes).toEqual([{ written: "part.jspf", mechanism: "jsp_include", line: 6, templateName: false }]);
    expect(r.problems).toEqual([]);
  });

  it("reports an unclosed JSP block as a problem and keeps what it read", () => {
    const r = readTemplate('<a href="a.do">a</a>\n<% int x = 1;', "jsp");
    expect(r.problems).toEqual(["unclosed JSP block at line 2"]);
    expect(r.requests).toHaveLength(1);
  });

  it("reads Velocity references, FreeMarker includes and the children of a Vue component", () => {
    const vm = readTemplate('#parse("a/b.vt")\n<a href="$base/x.do?task=$t">x</a>', "velocity");
    expect(vm.includes[0]).toMatchObject({ written: "a/b.vt", mechanism: "velocity_parse", templateName: true });
    expect(vm.requests[0]?.url).toEqual([{ expr: "base" }, { lit: "/x.do?task=" }, { expr: "t" }]);
    const ftl = readTemplate('<#import "lib.ftl" as l>\n<#-- <a href="no.do"> -->', "freemarker");
    expect(ftl.includes.map((i) => i.mechanism)).toEqual(["freemarker_import"]);
    expect(ftl.requests).toEqual([]);
    const vue = readTemplate(
      '<template><child-box/></template>\n<script>\nimport ChildBox from "./ChildBox.vue";\naxios.post("/api/x");\n</script>',
      "vue",
    );
    expect(vue.components).toEqual([{ tag: "child-box", line: 1 }]);
    expect(vue.vueImports).toEqual([{ written: "./ChildBox.vue", line: 3 }]);
    expect(vue.requests.map((x) => [x.mechanism, x.httpMethod, x.line])).toEqual([["axios", "POST", 4]]);
  });
});

describe("javaUses", () => {
  it("finds declarations, new, static calls, calls on typed variables and qualified names, not names in strings", () => {
    const types = new Map<string, string>();
    const uses = (code: string) =>
      javaUses(code, 10, "scriptlet", types).map((u: CodeRef) => [u.written, u.member, u.line]);
    expect(uses('Svc s = new Svc();\ns.run("X.y()");\nUtil.fmt(a.b.Item.of(1));')).toEqual([
      ["Svc", null, 10],
      ["Svc", null, 10],
      ["Svc", "run", 11],
      ["Util", "fmt", 12],
      ["a.b.Item", "of", 12],
    ]);
    expect(uses("s.stop();")).toEqual([["Svc", "stop", 10]]);
  });
});

const java = (...lines: string[]) => {
  const file = readJava(lines.join("\n"));
  return { file, type: file.types[0] as JavaType };
};

describe("pathTemplate and mountOf", () => {
  it("reduces a regular expression in a variable to its name, nested braces and spaces included", () => {
    expect(pathTemplate("/orders/{id}")).toBe("/orders/{id}");
    expect(pathTemplate("/orders/{id: \\d+}/lines")).toBe("/orders/{id}/lines");
    expect(pathTemplate("/o/{ code : [A-Z]{3} }/{n:\\d{2,4}}")).toBe("/o/{code}/{n}");
    expect(pathTemplate("/a b/c")).toBe("/ab/c");
  });

  it("strips the /* of a servlet mapping, and gives no mount to an extension mapping", () => {
    expect(mountOf("/ws/*")).toBe("/ws");
    expect(mountOf("/services/rest/*")).toBe("/services/rest");
    expect(mountOf("/*")).toBe("");
    expect(mountOf("/ws")).toBe("/ws");
    expect(mountOf("*.ws")).toBeNull();
  });
});

describe("jaxrsRoutes", () => {
  const resource = (...body: string[]) =>
    java("package a;", "import javax.ws.rs.*;", '@Path("/orders")', "public class R {", ...body, "}");

  it("gives one route per verb method: the class path and the method path, one slash, variables kept", () => {
    const { file, type } = resource(
      '  @GET @Path("/{id: \\\\d+}/status") public String status(@PathParam("id") String id) { return ""; }',
      '  @POST @Path("cancel/") public void cancel() {}',
      "  @PUT public void replace() {}",
      '  @DELETE @Path("/{id}") public void remove(@PathParam("id") String id) {}',
      '  @PATCH @Path("/{id}") public void amend(@PathParam("id") String id) {}',
      "  @HEAD public void head() {}",
      "  @OPTIONS public void options() {}",
      "  public void helper() {}",
    );
    const r = jaxrsRoutes(file, type);
    expect(r.routes.map((x) => [x.httpMethod, x.path, x.method.name])).toEqual([
      ["GET", "/orders/{id}/status", "status"],
      ["POST", "/orders/cancel", "cancel"],
      ["PUT", "/orders", "replace"],
      ["DELETE", "/orders/{id}", "remove"],
      ["PATCH", "/orders/{id}", "amend"],
      ["ANY", "/orders", "head"],
      ["ANY", "/orders", "options"],
    ]);
    expect(r.routes[0]?.line).toBe(5);
    expect([r.pathNotLiteral, r.locators]).toEqual([0, 0]);
  });

  it("gives nothing for a class path without verb method, and counts what it does not read", () => {
    const bare = resource("  public void helper() {}");
    expect(jaxrsRoutes(bare.file, bare.type).routes).toEqual([]);
    const { file, type } = resource(
      '  @Path("/{id}/lines") public Lines lines(@PathParam("id") String id) { return null; }',
      '  @GET @Path(Paths.STATUS) public String status() { return ""; }',
      '  @GET @Path("/ok" + SUFFIX) public String concatenated() { return ""; }',
      '  @GET @Path(value = "/named") public String named() { return ""; }',
    );
    const r = jaxrsRoutes(file, type);
    expect(r.routes.map((x) => x.path)).toEqual(["/orders/named"]);
    expect([r.pathNotLiteral, r.locators]).toEqual([2, 1]);
    // A constant as the class path: the whole resource is skipped, once.
    const constant = java(
      "import javax.ws.rs.*;",
      "@Path(Paths.ORDERS) public class R {",
      '  @GET public String s() { return ""; }',
      "}",
    );
    expect(jaxrsRoutes(constant.file, constant.type)).toEqual({ routes: [], pathNotLiteral: 1, locators: 0 });
  });

  it("reads a type whose methods carry the @Path, an interface, and a method with two verbs", () => {
    const methods = java(
      "import jakarta.ws.rs.GET;",
      "import jakarta.ws.rs.POST;",
      "import jakarta.ws.rs.Path;",
      "public interface Api {",
      '  @GET @POST @Path("/ping") String ping();',
      "}",
    );
    expect(jaxrsRoutes(methods.file, methods.type).routes.map((x) => [x.httpMethod, x.path])).toEqual([
      ["GET", "/ping"],
      ["POST", "/ping"],
    ]);
  });

  it("does not take the @GET of another library for JAX-RS, and takes a qualified annotation", () => {
    const retrofit = java(
      "import retrofit2.http.GET;",
      "import retrofit2.http.Path;",
      "public interface Client {",
      '  @GET("orders/{id}") Call<Order> get(@Path("id") String id);',
      "}",
    );
    expect(jaxrsRoutes(retrofit.file, retrofit.type).routes).toEqual([]);
    const qualified = java(
      '@javax.ws.rs.Path("/q") public class Q {',
      '  @javax.ws.rs.GET public String s() { return ""; }',
      "}",
    );
    expect(jaxrsRoutes(qualified.file, qualified.type).routes.map((x) => x.path)).toEqual(["/q"]);
  });

  it("reads @ApplicationPath", () => {
    const app = java(
      "import javax.ws.rs.ApplicationPath;",
      '@ApplicationPath("/api") public class App extends Application {}',
    );
    expect(applicationPath(app.file, app.type)).toEqual({ path: "/api" });
    const constant = java("import javax.ws.rs.ApplicationPath;", "@ApplicationPath(P) public class App {}");
    expect(applicationPath(constant.file, constant.type)).toEqual({ path: null });
    const none = resource();
    expect(applicationPath(none.file, none.type)).toBeNull();
  });
});

describe("the JAX-WS reader", () => {
  it("reads @WebService: the name, the service name, the endpoint interface", () => {
    const { file, type } = java(
      "import javax.jws.WebService;",
      '@WebService(name = "Port", serviceName = "Svc", endpointInterface = "a.b.Port", portName = "P")',
      "public class Impl {}",
    );
    expect(webService(file, type)).toEqual({ name: "Port", serviceName: "Svc", endpointInterface: "a.b.Port" });
    const plain = java("@WebService public class X {}");
    expect(webService(plain.file, plain.type)).toBeNull();
  });

  it("takes every method of an interface but a static or default one, @WebMethod naming the operation and excluding", () => {
    const { file, type } = java(
      "import javax.jws.*;",
      "@WebService",
      "public interface Port {",
      '  @WebMethod(operationName = "notify") boolean send(@WebParam(name = "id") String id);',
      "  String ping();",
      "  @WebMethod(exclude = true) void internal();",
      "  default void helper() {}",
      "  static void util() {}",
      "}",
    );
    expect(soapOperations(file, type).map((o) => [o.name, o.method.name, o.line])).toEqual([
      ["notify", "send", 4],
      ["ping", "ping", 5],
    ]);
  });

  it("takes the public methods of a class, or only those annotated @WebMethod when one is", () => {
    const all = java(
      "import javax.jws.*;",
      "@WebService",
      "public class Svc {",
      "  public Svc() {}",
      "  public String a() { return null; }",
      "  public static String b() { return null; }",
      "  String c() { return null; }",
      "  @WebMethod(exclude = true) public String d() { return null; }",
      "}",
    );
    expect(soapOperations(all.file, all.type).map((o) => o.name)).toEqual(["a"]);
    const some = java(
      "import javax.jws.*;",
      "@WebService",
      "public class Svc {",
      "  public String a() { return null; }",
      '  @WebMethod(operationName = "bee") public String b() { return null; }',
      "}",
    );
    expect(soapOperations(some.file, some.type).map((o) => [o.name, o.method.name])).toEqual([["bee", "b"]]);
  });

  it("tells a client stub and the port types it returns", () => {
    const stub = java(
      "import javax.xml.ws.*;",
      '@WebServiceClient(name = "S") public class S extends Service {',
      '  @WebEndpoint(name = "P") public Port getP() { return null; }',
      "  public String other() { return null; }",
      "}",
    );
    expect(isWebServiceClient(stub.file, stub.type)).toBe(true);
    expect(clientPortTypes(stub.file, stub.type)).toEqual(["Port"]);
    const server = java("import javax.jws.WebService;", "@WebService public interface Port {}");
    expect(isWebServiceClient(server.file, server.type)).toBe(false);
  });
});

describe("resolveRequest and the CXF endpoints", () => {
  const entry = (key: string) => ({ own: true, key, type: "entry_point" });
  const table: UrlTable = {
    servlets: [{ pattern: "*.do", entry: "entry_point:ANY:/*.do", dispatch: null }],
    frontPrefixes: [""],
    routes: [{ path: "/orders/{id}", methods: ["GET"], target: entry("entry_point:GET:/orders/{id}") }],
    endpoints: [
      { path: "/ws/orders/{id}/status", methods: ["GET"], target: entry("entry_point:GET:/ws/orders/{id}/status") },
      { path: "/ws/orders/{id}/cancel", methods: ["POST"], target: entry("entry_point:POST:/ws/orders/{id}/cancel") },
    ],
    templates: new Map(),
  };

  it("sends a request under the mount to the route whose URL it matches, by method, and leaves the others alone", () => {
    expect(resolveRequest(table, ["ws", "orders", "42", "status"], {}, "GET")).toMatchObject({
      kind: "route",
      target: { key: "entry_point:GET:/ws/orders/{id}/status" },
      guess: false,
    });
    expect(resolveRequest(table, ["ws", "orders", "*", "cancel"], {}, "POST")).toMatchObject({
      target: { key: "entry_point:POST:/ws/orders/{id}/cancel" },
      guess: true,
    });
    // The method differs: the route still answers, as a guess.
    expect(resolveRequest(table, ["ws", "orders", "42", "cancel"], {}, "GET")).toMatchObject({
      target: { key: "entry_point:POST:/ws/orders/{id}/cancel" },
      guess: true,
    });
    expect(resolveRequest(table, ["orders", "42"], {}, "GET")).toMatchObject({
      target: { key: "entry_point:GET:/orders/{id}" },
    });
    expect(resolveRequest(table, ["ws", "nothing"], {}, "GET")).toMatchObject({ kind: "none" });
  });
});
