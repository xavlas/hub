// The field adaptation of the front, second round (docs/FIELD-ADAPT-2-BRIEF.md, decision 4): the URLs a JavaScript
// file writes become requests of the pages that include it, constants of other classes give the views of a
// controller, a render tag is found by the URI of its tag library, and the fallback rule works on the first segment.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ConfigError, configFromEnv, parseRenderTags } from "../src/config.ts";
import { ConstantsIndex, constantViews } from "../src/constants.ts";
import { readJava } from "../src/java.ts";
import { inLibraryDir, readJavaScript, withoutContext } from "../src/javascript.ts";
import { type ParseResult, parseToDelta } from "../src/pipeline.ts";
import { fallbackName, readTemplate } from "../src/templates.ts";
import { resolvePrefix, type UrlTable } from "../src/urls.ts";
import { TOY_ROOT, toyTechnical } from "./toy-technical.ts";

const W = "src/main/webapp";
const T = (p: string) => `template:${W}/${p}`;
const LIST = T("WEB-INF/jsp/order/list.jsp");
const JS = `${W}/js/orders.js`;
const keyOf = (r: unknown) => (r as { key: string }).key;

let dir: string;

async function parse(env: Record<string, string>) {
  const c = configFromEnv({ APP: "toyapp", CODEBASE: TOY_ROOT, ON_BEHALF_OF: "operator", ...env });
  const r: ParseResult = await parseToDelta({
    ...c,
    deltaFile: join(dir, `${Object.keys(env).length}-${Math.random().toString(36).slice(2)}.ndjson`),
    technical: toyTechnical(),
    now: new Date("2026-10-21T12:00:00Z"),
  });
  const items = readFileSync(r.deltaFile, "utf8")
    .trim()
    .split("\n")
    .slice(1)
    .map((l) => JSON.parse(l) as DeltaItem);
  return {
    r,
    nodes: items.filter((i): i is UpsertNodeItem => i.op === "upsert_node"),
    links: items.filter((i): i is UpsertLinkItem => i.op === "upsert_link"),
  };
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "web-ui-js-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the JavaScript reader", () => {
  it("reads the calls and the string literals that are application paths, and nothing in comments", () => {
    const src = [
      "var ctx = window.APP_CONTEXT;",
      '// $.get("/in/comment.do")',
      '/* "/in/block.do" */',
      'var SEARCH = "/customers/search?q=";',
      '$.get(ctx + "/order.do?task=count");',
      'location.href = "/home";',
      'var re = /"\\/x\\.do"/; var asset = "/img/logo.png"; var root = "/"; var text = "a/b";',
      "var u = `${base}/orders/${id}/edit.do`;",
    ].join("\n");
    const read = readJavaScript(src).requests;
    expect(read.map((r) => [r.line, r.kind, r.mechanism, r.literal])).toEqual([
      [4, "ajax", "js_literal", true],
      [5, "ajax", "jquery", false],
      [6, "navigate", "location", false],
      [8, "ajax", "js_literal", true],
    ]);
    expect(read[1]?.url).toEqual([{ lit: "/order.do?task=count" }]);
    expect(read[3]?.url).toEqual([{ lit: "/orders/" }, { expr: "id" }, { lit: "/edit.do" }]);
  });

  it("drops a context path written as a name before the path, and only that", () => {
    expect(withoutContext([{ expr: "ctx" }, { lit: "/x.do" }])).toEqual([{ lit: "/x.do" }]);
    expect(withoutContext([{ expr: "a + b" }, { lit: "/x.do" }])).toEqual([{ expr: "a + b" }, { lit: "/x.do" }]);
    expect(withoutContext([{ expr: "dir" }, { lit: "x.do" }])).toEqual([{ expr: "dir" }, { lit: "x.do" }]);
  });

  it("keeps a literal that continues a concatenation with the first one", () => {
    const read = readJavaScript('var u = "/orders/" + id + "/edit.do";').requests;
    expect(read).toHaveLength(1);
    expect(read[0]?.url).toEqual([{ lit: "/orders/" }, { expr: "id" }, { lit: "/edit.do" }]);
  });

  it("tells a library directory by a folder name, or by a path from the webapp root or the repository", () => {
    const dirs = ["lib", "vendor", "static/third"];
    expect(inLibraryDir("js/lib/chart.js", `${W}/js/lib/chart.js`, dirs)).toBe(true);
    expect(inLibraryDir("vendor/a.js", `${W}/vendor/a.js`, dirs)).toBe(true);
    expect(inLibraryDir("static/third/a.js", `${W}/static/third/a.js`, dirs)).toBe(true);
    expect(inLibraryDir("js/orders.js", `${W}/js/orders.js`, dirs)).toBe(false);
    expect(inLibraryDir("js/lib.js", `${W}/js/lib.js`, dirs)).toBe(false);
  });
});

describe("the page reader", () => {
  it("lists the local scripts a page includes, without their query and context path", () => {
    const src =
      '<script src="${ctx}/js/a.js?v=2"></script><script src="b.js"></script><script src="http://cdn/x.js"></script>' +
      '<script src="//cdn/y.js"></script><script src="${dyn}"></script><script>var x = 1;</script>';
    expect(readTemplate(src, "jsp").scripts).toEqual([
      { written: "/js/a.js", line: 1 },
      { written: "b.js", line: 1 },
    ]);
  });
});

describe("RENDER_TAGS by TLD URI", () => {
  it("parses uri=<tld uri>:<tag>:<attribute>[:<suffix>], the URI keeping its colons", () => {
    expect(parseRenderTags("uri=http://host:8080/tags:templateVelocity:source:.vt")).toEqual([
      { prefix: "", uri: "http://host:8080/tags", tag: "templateVelocity", attribute: "source", suffix: ".vt" },
    ]);
    expect(parseRenderTags("uri=http://host/tags:t:source, x:y:z")).toEqual([
      { prefix: "", uri: "http://host/tags", tag: "t", attribute: "source", suffix: "" },
      { prefix: "x", tag: "y", attribute: "z", suffix: "" },
    ]);
    expect(() => parseRenderTags("uri=a:b")).toThrow(ConfigError);
  });

  it("finds the tag under the prefix each page declares for the URI", () => {
    const tags = parseRenderTags("uri=/WEB-INF/toy.tld:render:name:.vt");
    const page = (prefix: string) =>
      `<%@ taglib prefix="${prefix}" uri="/WEB-INF/toy.tld" %>\n<${prefix}:render name="a/b"/>\n<other:render name="c"/>`;
    for (const prefix of ["toy", "ui"])
      expect(readTemplate(page(prefix), "jsp", tags).includes).toEqual([
        { written: "a/b", mechanism: "render_tag", line: 2, templateName: true, suffix: ".vt" },
      ]);
    // A page that does not declare the library has no such tag.
    expect(readTemplate('<ui:render name="a/b"/>', "jsp", tags).includes).toEqual([]);
    // An XML namespace declares a prefix as well.
    expect(
      readTemplate('<html xmlns:r="/WEB-INF/toy.tld"><r:render name="z"/></html>', "jsp", tags).includes.map(
        (i) => i.written,
      ),
    ).toEqual(["z"]);
  });
});

describe("the fallback rule", () => {
  it("applies the suffix to the first segment before an underscore, without its leading underscore", () => {
    expect(fallbackName("order/list_detail.vt", "_default")).toBe("order/list_default.vt");
    expect(fallbackName("invoice/footer.vt", "_default")).toBe("invoice/footer_default.vt");
    expect(fallbackName("a_b_c.ftl", "default")).toBe("a_default.ftl");
    expect(fallbackName("order/list", "_default")).toBeNull();
    expect(fallbackName("order/list.vt", "")).toBeNull();
  });
});

describe("a path built at run time", () => {
  const table: UrlTable = {
    servlets: [
      { pattern: "/shop/*", entry: "entry_point:ANY:/shop/*", dispatch: null },
      { pattern: "/shop/admin/*", entry: "entry_point:ANY:/shop/admin/*", dispatch: null },
      { pattern: "*.do", entry: "entry_point:ANY:*.do", dispatch: null },
    ],
    frontPrefixes: [],
    routes: [],
    templates: new Map(),
  };

  it("reaches the longest prefix mapping the written beginning falls under, as a guess", () => {
    expect(resolvePrefix(table, [{ lit: "/shop/admin/users/" }, { expr: "id" }])).toMatchObject({
      kind: "entry",
      key: "entry_point:ANY:/shop/admin/*",
      guess: true,
    });
    expect(resolvePrefix(table, [{ lit: "/shop/api/" }, { expr: "name" }])).toMatchObject({
      key: "entry_point:ANY:/shop/*",
    });
    // A beginning that stops inside a segment only has the segments before it.
    expect(resolvePrefix(table, [{ lit: "/shop/admin" }, { expr: "x" }])).toMatchObject({
      key: "entry_point:ANY:/shop/*",
    });
  });

  it("reaches the extension mapping the written end carries, else nothing", () => {
    expect(resolvePrefix(table, [{ lit: "/orders/" }, { expr: "id" }, { lit: ".do?x=1" }])).toMatchObject({
      kind: "entry",
      key: "entry_point:ANY:*.do",
      guess: true,
    });
    expect(resolvePrefix(table, [{ lit: "/orders/" }, { expr: "id" }]).kind).toBe("none");
    expect(resolvePrefix(table, [{ expr: "x" }]).kind).toBe("none");
  });
});

describe("the constants index", () => {
  const files = {
    "com.app.Views":
      'package com.app;\npublic final class Views { public static final String LIST = "order/list"; String no = "x"; }',
    "com.app.Base": 'package com.app;\npublic class Base { protected static final String HOME = "home"; }',
    "com.other.Views": 'package com.other;\npublic class Views { public static final String LIST = "other/list"; }',
    "com.app.Ctl":
      "package com.app;\nimport com.other.Views;\npublic class Ctl extends Base {\n" +
      "  String a() { return Views.LIST; }\n" +
      "  String b() { return HOME; }\n" +
      '  String c(boolean f) { return f ? com.app.Views.LIST : "x/y"; }\n' +
      "  String d(String v) { return v; }\n" +
      '  String e() { return "redirect:" + HOME; }\n' +
      '  String g() { return "plain"; }\n' +
      "}",
  };
  const classes = Object.entries(files).map(([fqn, src]) => {
    const file = readJava(src);
    return { fqn, file, type: file.types[0] as NonNullable<(typeof file.types)[0]> };
  });
  const index = new ConstantsIndex(classes);
  const ctl = classes.find((c) => c.fqn === "com.app.Ctl") as (typeof classes)[0];
  const views = (name: string) => {
    const m = ctl.type.methods.find((x) => x.name === name) as (typeof ctl.type.methods)[0];
    const r = constantViews(index, ctl, m);
    return { written: r.views.map((v) => v.written), unresolved: r.unresolved };
  };

  it("indexes the static final String constants with one literal as value", () => {
    expect(index.size).toBe(3);
  });

  it("resolves a qualified constant through the imports, an inherited one, and the branches of a conditional", () => {
    expect(views("a")).toEqual({ written: ["other/list"], unresolved: 0 });
    expect(views("b")).toEqual({ written: ["home"], unresolved: 0 });
    expect(views("c")).toEqual({ written: ["order/list", "x/y"], unresolved: 0 });
  });

  it("counts an expression that is no constant, leaves literals to the route reader, and skips redirects", () => {
    expect(views("d")).toEqual({ written: [], unresolved: 1 });
    expect(views("e")).toEqual({ written: [], unresolved: 0 });
    expect(views("g")).toEqual({ written: [], unresolved: 0 });
  });
});

describe("the toy application", () => {
  let out: Awaited<ReturnType<typeof parse>>;
  const find = (type: string, source: string, target: string) =>
    out.links.find((l) => l.type === type && keyOf(l.source) === source && keyOf(l.target) === target);
  beforeAll(async () => {
    out = await parse({});
  });

  it("attaches the URLs of orders.js to the page that includes it, citing the script and the line", () => {
    const count = find("calls_ajax", LIST, "entry_point:ANY:/order.do?task=count");
    expect(count?.attributes).toMatchObject({ mechanisms: ["jquery"] });
    expect(count?.attributes?.urls).toContain("/order.do?task=count");
    expect(count?.attributes?.sites).toEqual([`${W}/WEB-INF/jsp/order/list.jsp:28`, `${JS}:24`].sort());
    const edit = find("navigates", LIST, "entry_point:ANY:/order.do?task=edit");
    // The page's own link to the same entry point is merged with it.
    expect(edit?.attributes?.mechanisms).toContain("location");
    expect(edit?.attributes?.urls).toContain("/order.do?task=edit&id=${id}");
    expect(edit?.attributes?.sites).toContain(`${JS}:12`);
    // The bare literal of the search URL reaches the Spring route.
    const search = "route:src/main/java/com/toyapp/web/CustomerController.java#GET /customers/search";
    expect(find("calls_ajax", LIST, search)?.attributes).toMatchObject({
      mechanisms: ["js_literal"],
      urls: ["/customers/search?q="],
    });
  });

  it("guesses what a URL written only by its beginning reaches", () => {
    const refresh = find("calls_ajax", LIST, "entry_point:ANY:/order.do");
    expect(refresh?.evidence).toEqual([{ ref: "guess" }]);
    expect(refresh?.attributes?.urls).toEqual(["/order.do?task=${task}"]);
    const card = find(
      "calls_ajax",
      LIST,
      `route:src/main/java/com/toyapp/web/CustomerController.java#GET /customers/{id}`,
    );
    expect(card?.evidence).toEqual([{ ref: "guess" }]);
    expect(find("calls_ajax", LIST, "entry_point:POST:/customers/{id}/delete")?.attributes).toMatchObject({
      mechanisms: ["jquery"],
      http_methods: ["POST"],
    });
  });

  it("counts the scripts no page includes, the library files and the URLs that reach nothing", () => {
    expect(out.r.stats.ignored).toMatchObject({
      js_files_read: 2,
      js_files_without_page: 1,
      js_urls_without_page: 1,
      js_library_files: 1,
      js_literal_unresolved: 1,
    });
    // Nothing of the script nobody includes, nor of the library, is linked.
    const sites = out.links.flatMap((l) => (l.attributes?.sites as string[] | undefined) ?? []);
    expect(sites.some((s) => s.includes("unused.js") || s.includes("lib/chart.js"))).toBe(false);
    // And no gap comes from a script: an unresolved string is not a request.
    expect(out.nodes.some((n) => n.key.includes("/g"))).toBe(false);
  });

  it("is not read when the library directories say orders.js is one", async () => {
    const plain = await parse({ JS_LIBRARY_DIRS: "js" });
    expect(plain.r.stats.ignored.js_library_files).toBe(3);
    const sites = plain.links.flatMap((l) => (l.attributes?.sites as string[] | undefined) ?? []);
    expect(sites.some((s) => s.includes("orders.js"))).toBe(false);
  });

  it("renders a view returned as a constant of another class, and both branches of a conditional", () => {
    const open = "entry_point:GET:/orders/open";
    expect(find("renders", open, T("WEB-INF/jsp/order/list.jsp"))?.attributes).toMatchObject({
      mechanisms: ["view_name"],
      views: ["order/list"],
    });
    expect(find("renders", open, T("WEB-INF/jsp/order/list.jsp"))?.evidence).toEqual([{ ref: "guess" }]);
    const form = "entry_point:GET:/orders/form";
    expect(find("renders", form, T("WEB-INF/jsp/order/edit.jsp"))).toBeDefined();
    expect(find("renders", form, T("WEB-INF/jsp/order/list.jsp"))).toBeDefined();
    expect(out.r.stats.ignored.view_expression_not_read).toBe(1);
  });

  it("links a page that declares the render taglib under another prefix, and applies the fallback to the first segment", async () => {
    const env = { RENDER_TAGS: "uri=/WEB-INF/toy.tld:render:name:.vt", TEMPLATE_FALLBACK_SUFFIX: "_default" };
    const field = await parse(env);
    const statement = T("WEB-INF/jsp/invoice/statement.jsp");
    const inc = (target: string) =>
      field.links.find((l) => l.type === "includes" && keyOf(l.source) === statement && keyOf(l.target) === target);
    expect(inc(T("WEB-INF/vm/invoice/layout.vt"))?.attributes).toMatchObject({ mechanisms: ["render_tag"] });
    // invoice/footer_print.vt does not exist: footer_default.vt does.
    expect(inc(T("WEB-INF/vm/invoice/footer_default.vt"))?.attributes).toMatchObject({
      written: ["invoice/footer_print.vt"],
    });
    // The page that uses the prefix toy is found through the same URI.
    expect(
      field.links.some(
        (l) => l.type === "includes" && keyOf(l.source) === T("WEB-INF/jsp/invoice/receipt.jsp") && !l.gap,
      ),
    ).toBe(true);
    const without = await parse({});
    expect(without.links.some((l) => keyOf(l.source) === statement)).toBe(false);
  });
});
