// The light Java reader on the toy sources: lines as CodeGraph counts them (a method starts at its first annotation
// or modifier), annotations with their string arguments, fields and string constants.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { annotationValues, codegraphQualifiedName, readJava } from "../src/java.ts";
import { TOY_ROOT, toyTechnicalFiles } from "./toy-technical.ts";

const read = (path: string) => readJava(readFileSync(join(TOY_ROOT, path), "utf8"));

describe("readJava", () => {
  it("reads a servlet: package, imports, its type and methods with their lines", () => {
    const j = read("src/main/java/com/toyapp/web/OrderServlet.java");
    expect(j.pkg).toBe("com.toyapp.web");
    expect(j.imports).toContain("com.toyapp.service.OrderService");
    expect(j.types.map((t) => [t.name, t.kind, t.extendsName, t.startLine, t.endLine])).toEqual([
      ["OrderServlet", "class", "HttpServlet", 12, 70],
    ]);
    const t = j.types[0];
    expect(t?.methods.map((m) => [m.name, m.startLine, m.line, m.endLine])).toEqual([
      ["doGet", 18, 19, 22],
      ["doPost", 24, 25, 41],
      ["list", 43, 43, 47],
      ["edit", 49, 49, 53],
      ["save", 55, 55, 58],
      ["count", 60, 60, 63],
      ["print", 65, 65, 69],
    ]);
    expect(t?.fields.map((f) => [f.name, f.type, f.isStatic, f.stringValue])).toEqual([
      ["VIEW_EDIT", "String", true, "/WEB-INF/jsp/order/edit.jsp"],
      ["orders", "OrderService", false, null],
    ]);
    expect(t?.methods[1]?.body).toContain('"save".equals(task)');
    expect(t?.methods[3]?.annotations).toEqual([]);
    expect(t?.methods[0]?.annotations.map((a) => a.name)).toEqual(["Override"]);
  });

  it("reads the annotations of a controller and their values", () => {
    const j = read("src/main/java/com/toyapp/web/CustomerController.java");
    const t = j.types[0];
    expect(t?.annotations.map((a) => [a.name, a.args])).toEqual([
      ["Controller", ""],
      ["RequestMapping", '"/customers"'],
    ]);
    expect(t?.methods.map((m) => [m.name, m.annotations.map((a) => a.name), m.startLine])).toEqual([
      ["search", ["GetMapping"], 19],
      ["card", ["GetMapping"], 25],
      ["delete", ["PostMapping"], 31],
    ]);
    expect(annotationValues(t?.methods[2]?.annotations[0]?.args ?? "")).toEqual(["/{id}/delete"]);
    expect(annotationValues('value = {"/a", "/b"}, method = RequestMethod.GET')).toEqual(["/a", "/b"]);
    expect(annotationValues('"/x"')).toEqual(["/x"]);
  });

  it("reads the annotations of a JAX-RS resource: the class path, the verbs, the paths and their arguments", () => {
    const j = read("src/main/java/com/toyapp/web/OrderResource.java");
    expect(j.imports).toContain("javax.ws.rs.GET");
    const t = j.types[0];
    expect(t?.annotations.map((a) => [a.name, a.args])).toEqual([["Path", '"/orders"']]);
    // The parameter annotations (@PathParam) belong to the parameters, not to the method.
    expect(t?.methods.map((m) => [m.name, m.annotations.map((a) => [a.name, a.args]), m.startLine])).toEqual([
      [
        "status",
        [
          ["GET", ""],
          ["Path", '"/{id}/status"'],
          ["Produces", '"application/json"'],
        ],
        17,
      ],
      [
        "cancel",
        [
          ["POST", ""],
          ["Path", '"/{id}/cancel"'],
        ],
        24,
      ],
    ]);
    expect(t?.methods.map((m) => [m.modifiers, m.returnType])).toEqual([
      [["public"], "String"],
      [["public"], "void"],
    ]);
  });

  it("reads a SOAP service interface, its implementation and a generated client stub", () => {
    const t = read("src/main/java/com/toyapp/ws/BillingPort.java").types[0];
    expect(t).toMatchObject({ name: "BillingPort", kind: "interface" });
    expect(t?.annotations.map((a) => [a.name, a.args])).toEqual([["WebService", 'name = "BillingPort"']]);
    expect(
      t?.methods.map((m) => [m.name, m.annotations.map((a) => [a.name, a.args]), m.modifiers, m.returnType]),
    ).toEqual([["notifyOrderCancelled", [["WebMethod", 'operationName = "notifyCancellation"']], [], "boolean"]]);
    expect(annotationValues(t?.methods[0]?.annotations[0]?.args ?? "", ["operationName"])).toEqual([
      "notifyCancellation",
    ]);
    const impl = read("src/main/java/com/toyapp/ws/BillingPortImpl.java").types[0];
    expect(impl?.implementsNames).toEqual(["BillingPort"]);
    expect(annotationValues(impl?.annotations[0]?.args ?? "", ["endpointInterface"])).toEqual([
      "com.toyapp.ws.BillingPort",
    ]);
    expect(impl?.methods.map((m) => [m.name, m.annotations.map((a) => a.name)])).toEqual([
      ["notifyOrderCancelled", ["Override"]],
    ]);
    const stub = read("src/main/java/com/toyapp/ws/client/CarrierService.java").types[0];
    expect(stub?.extendsName).toBe("Service");
    expect(stub?.annotations.map((a) => a.name)).toEqual(["WebServiceClient"]);
    expect(stub?.methods.map((m) => [m.annotations.map((a) => a.name), m.returnType])).toEqual([
      [["WebEndpoint"], "Object"],
    ]);
  });

  it("reads the modifiers and the return type of a method, generics and arrays left out", () => {
    const j = readJava(
      [
        "package a;",
        "public abstract class A {",
        "  public static final <T extends Comparable<T>> T max(T a, T b) { return a; }",
        "  protected abstract java.util.List<String>[] names();",
        "  A(int x) {}",
        "  @Deprecated private synchronized Map<String, List<Integer>> index() { return null; }",
        "}",
      ].join("\n"),
    );
    expect(j.types[0]?.methods.map((m) => [m.name, m.modifiers, m.returnType])).toEqual([
      ["max", ["public", "static", "final"], "T"],
      ["names", ["protected", "abstract"], "List"],
      ["A", [], ""],
      ["index", ["private", "synchronized"], "Map"],
    ]);
  });

  it("reads interfaces, constants and literals, with comments blanked", () => {
    const check = read("src/main/java/com/toyapp/engine/Check.java");
    expect(check.types[0]).toMatchObject({ name: "Check", kind: "interface" });
    expect(check.types[0]?.methods.map((m) => [m.name, m.line, m.body])).toEqual([["verify", 6, ""]]);
    const svc = read("src/main/java/com/toyapp/service/OrderService.java");
    expect(svc.types[0]?.fields.find((f) => f.name === "CANCEL")?.stringValue).toBe("cancelOrderTransaction");
    expect(svc.literals.map((l) => [l.value, l.line])).toEqual([
      ["cancelOrderTransaction", 13],
      ["createOrderTransaction", 28],
      ["id", 41],
      ["status", 41],
    ]);
  });

  it("gives the CodeGraph qualified names of Java symbols", () => {
    expect(codegraphQualifiedName("com.toyapp.web", "OrderServlet", "save")).toBe("com.toyapp.web::OrderServlet::save");
    const files = toyTechnicalFiles();
    const servlet = files["src/main/java/com/toyapp/web/OrderServlet.java"]?.symbols ?? [];
    expect(servlet.map((s) => s.key)).toContain(
      "method:src/main/java/com/toyapp/web/OrderServlet.java#com.toyapp.web::OrderServlet::save",
    );
    const controller = files["src/main/java/com/toyapp/web/CustomerController.java"]?.symbols ?? [];
    expect(controller.filter((s) => s.type === "route").map((s) => [s.name, s.startLine])).toEqual([
      ["/customers/search", 19],
      ["/customers/{id}", 25],
    ]);
  });
});
