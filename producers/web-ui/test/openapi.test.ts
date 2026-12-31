// The reader of OpenAPI and Swagger contracts: JSON, the minimal YAML reader of the paths section, and the names a
// generator makes of tags and operationIds.
import { describe, expect, it } from "vitest";
import { interfaceNamesOf, methodNameOf, readOpenApi, squash } from "../src/openapi.ts";

describe("readOpenApi on JSON", () => {
  const doc = JSON.stringify(
    {
      swagger: "2.0",
      paths: {
        "/a/{id}": {
          parameters: [{ name: "id" }],
          get: { operationId: "getA", tags: ["a", "b"] },
          put: { tags: "not a list" },
          trace: {},
        },
        "/b": { delete: { operationId: "" }, head: {}, options: {} },
        "/c": "not an object",
      },
    },
    null,
    2,
  );

  it("gives one route per path and verb with the line of the verb key, the tags and the operationId", () => {
    expect(readOpenApi(doc, "swagger.json")).toEqual([
      { path: "/a/{id}", httpMethod: "GET", operationId: "getA", tags: ["a", "b"], line: 10 },
      { path: "/a/{id}", httpMethod: "PUT", operationId: null, tags: [], line: 17 },
      { path: "/b", httpMethod: "DELETE", operationId: null, tags: [], line: 23 },
      { path: "/b", httpMethod: "ANY", operationId: null, tags: [], line: 26 },
      { path: "/b", httpMethod: "ANY", operationId: null, tags: [], line: 27 },
    ]);
  });

  it("is null for text that is not JSON or has no paths object, and empty for an empty paths", () => {
    expect(readOpenApi("{ nope", "openapi.json")).toBeNull();
    expect(readOpenApi('{"info":{}}', "openapi.json")).toBeNull();
    expect(readOpenApi('{"paths":[]}', "openapi.json")).toBeNull();
    expect(readOpenApi('{"paths":{}}', "openapi.json")).toEqual([]);
  });

  it("takes a JSON text whatever the file's extension", () => {
    expect(readOpenApi('{"paths":{"/x":{"get":{}}}}', "contract.yaml")).toHaveLength(1);
  });
});

describe("readOpenApi on YAML", () => {
  it("reads path keys, verbs, operationId and tags written as a flow or a block, comments and quotes aside", () => {
    const yaml = [
      "openapi: 3.0.3",
      "paths:",
      "  /a: # a path",
      "    get:",
      "      tags: [x, 'y']",
      '      operationId: "getA"',
      "    post:",
      "      tags:",
      "      - x",
      "      operationId: postA",
      "      requestBody:",
      "        content:",
      "          application/json:",
      "            example:",
      "              operationId: nested",
      "  '/b/{id}':",
      "    delete: {}",
      "    summary: not a verb",
      "components: {}",
    ].join("\r\n");
    expect(readOpenApi(yaml, "openapi.yaml")).toEqual([
      { path: "/a", httpMethod: "GET", operationId: "getA", tags: ["x", "y"], line: 4 },
      { path: "/a", httpMethod: "POST", operationId: "postA", tags: ["x"], line: 7 },
      { path: "/b/{id}", httpMethod: "DELETE", operationId: null, tags: [], line: 17 },
    ]);
  });

  it("is null without a paths section and ends the section at the next top-level key", () => {
    expect(readOpenApi("openapi: 3.0.3\ninfo:\n  title: x\n", "openapi.yaml")).toBeNull();
    expect(
      readOpenApi("paths:\n  /a:\n    get:\n      operationId: a\nother:\n  /b:\n    get:\n", "o.yaml"),
    ).toHaveLength(1);
    expect(readOpenApi("paths:\n", "openapi.yaml")).toEqual([]);
  });
});

describe("the names a generator makes", () => {
  it("makes a method name of an operationId", () => {
    expect(methodNameOf("getOrder")).toBe("getOrder");
    expect(methodNameOf("get-order")).toBe("getOrder");
    expect(methodNameOf("get_order_by_id")).toBe("getOrderById");
    expect(methodNameOf("Create Order")).toBe("createOrder");
    expect(methodNameOf("---")).toBe("");
  });

  it("makes the squashed interface names of a tag, and of no tag", () => {
    expect(squash("Order-Items_v2")).toBe("orderitemsv2");
    expect(interfaceNamesOf(["order-items"])).toEqual(["orderitemsapi", "orderitemsservice", "orderitemsresource"]);
    expect(interfaceNamesOf([])).toEqual(["defaultapi", "defaultservice", "defaultresource"]);
    expect(interfaceNamesOf(["a", "a"])).toHaveLength(3);
  });
});
