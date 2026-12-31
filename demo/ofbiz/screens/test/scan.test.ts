// biome-ignore-all lint/suspicious/noTemplateCurlyInString: FreeMarker and widget expressions are plain strings here
// The scan on the toy OFBiz fixture (fixtures/toy-ofbiz): the controller requests, the widgets and FreeMarker templates,
// what they render, include, call and submit to, and the gaps that say what could not be resolved.
import { MemoryTechnicalIndex, type TechSymbol } from "@kanopai/producer-data-access/hub";
import type { AttrValue, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterEach, describe, expect, it } from "vitest";
import { buildItems } from "../src/delta.ts";
import { type HubDirectory, MemoryHubDirectory } from "../src/hub.ts";
import { flattenUrlMacros, ScanError, type ScanResult, scanCodebase } from "../src/scan.ts";
import { COMMON_COMPONENT_XML, TECHNICAL_GRAPH, type Toy, technical, toy } from "./toy.ts";

const toys: Toy[] = [];
afterEach(() => {
  for (const t of toys.splice(0)) t.cleanup();
});

const SCREENS = "applications/toy/widget/ToyScreens.xml";
const FORMS = "applications/toy/widget/ToyForms.xml";
const CONTROLLER = "applications/toy/webapp/toy/WEB-INF/controller.xml";
const DETAIL = "applications/toy/webapp/toy/template/detail.ftl";
const FOOTER = "applications/toy/webapp/toy/template/footer.ftl";
const COMMON_DECORATOR = "template:framework/common/widget/CommonScreens.xml#GlobalDecorator";
const entry = (uri: string) => `entry_point:ANY:/toy/control/${uri}`;
const widget = (file: string, name: string) => `template:${file}#${name}`;
const method = (cls: string, name: string) =>
  `method:applications/toy/src/main/java/org/apache/ofbiz/toy/${cls}.java#org.apache.ofbiz.toy::${cls}::${name}`;

type KeyRef = { key: string; graph?: string };
type Node = Omit<UpsertNodeItem, "attributes"> & { attributes: Record<string, AttrValue> };
type Link = Omit<UpsertLinkItem, "source" | "target" | "attributes"> & {
  source: KeyRef;
  target: KeyRef;
  attributes: Record<string, AttrValue>;
};

async function run(
  extra: Record<string, string> = {},
  opts: {
    withCommon?: boolean;
    app?: string;
    components?: string[];
    webapps?: string[];
    groovy?: string[];
    groovySymbols?: Record<string, TechSymbol[]>;
    hub?: HubDirectory;
  } = {},
) {
  const t = toy(extra, opts.withCommon ?? false);
  toys.push(t);
  const scan = await scanCodebase({
    codebase: t.root,
    app: opts.app ?? "ofbiz-toy",
    technical: technical(t.root, opts.groovy, opts.groovySymbols),
    ...(opts.hub ? { hub: opts.hub } : {}),
    ...(opts.components ? { components: opts.components } : {}),
    ...(opts.webapps ? { webapps: opts.webapps } : {}),
  });
  const { items, counts } = buildItems(scan, TECHNICAL_GRAPH);
  const nodes: Node[] = items
    .filter((i): i is UpsertNodeItem => i.op === "upsert_node")
    .map((n) => ({ ...n, attributes: n.attributes ?? {} }));
  const links: Link[] = items
    .filter((i): i is UpsertLinkItem => i.op === "upsert_link")
    .map((l) => ({ ...l, source: l.source as KeyRef, target: l.target as KeyRef, attributes: l.attributes ?? {} }));
  const node = (key: string) => nodes.find((n) => n.key === key);
  const find = (type: string, source: string, target: string | RegExp) =>
    links.find(
      (l) =>
        l.type === type &&
        l.source.key === source &&
        (typeof target === "string" ? l.target.key === target : target.test(l.target.key)),
    );
  const from = (type: string, source: string) => links.filter((l) => l.type === type && l.source.key === source);
  return { t, scan, items, counts, nodes, links, node, find, from };
}

describe("the controller of a web application", () => {
  it("makes an entry point of kind controller_request of each request map, with its event as handler", async () => {
    const r = await run();
    expect(r.scan.entries.map((e) => e.key)).toEqual([entry("findToys"), entry("main"), entry("updateToy")]);
    expect(r.node(entry("findToys"))).toMatchObject({
      type: "entry_point",
      label: "ANY /toy/control/findToys",
      attributes: {
        kind: "controller_request",
        url: "/toy/control/findToys",
        http_method: "ANY",
        handler: "service:findToys",
        declared_in: CONTROLLER,
        line: 9,
      },
    });
    expect(r.node(entry("updateToy"))?.attributes.handler).toBe("java:org.apache.ofbiz.toy.ToyEvents::updateToy");
    expect(r.node(entry("main"))?.attributes.handler).toBeUndefined();
    expect(r.scan.stats.events).toEqual({ service: 1, java: 1 });
  });

  it("links the method that implements the event: a Java event, and the Java method of a service", async () => {
    const r = await run();
    const java = r.find("code_implements", method("ToyEvents", "updateToy"), entry("updateToy"));
    expect(java).toMatchObject({ source: { graph: TECHNICAL_GRAPH }, attributes: { first_line: 17 } });
    expect(java?.attributes.basis).toContain("java event org.apache.ofbiz.toy.ToyEvents::updateToy");
    const service = r.find("code_implements", method("ToyServices", "findToys"), entry("findToys"));
    expect(service?.attributes.basis).toContain(
      "service findToys (applications/toy/servicedef/services.xml:3, engine java)",
    );
    expect(r.links.filter((l) => l.type === "code_implements")).toHaveLength(2);
    expect(r.scan.stats.codeImplements).toEqual({ linked: 2, notLinked: {} });
  });

  it("renders the screen or the FreeMarker template of a view response, and gaps a view that no view map names", async () => {
    const r = await run();
    expect(r.find("renders", entry("main"), widget(SCREENS, "ToyList"))).toMatchObject({
      attributes: { mechanisms: ["view_response"], views: ["main"], first_line: 7 },
    });
    expect(r.find("renders", entry("findToys"), widget(SCREENS, "ToyList"))).toBeDefined();
    expect(r.find("renders", entry("findToys"), `template:${DETAIL}`)).toBeDefined();
    const gap = r.find("renders", entry("updateToy"), "unresolved:view:noSuchView");
    expect(gap?.gap).toMatchObject({ reason: "unresolved_target" });
    expect(r.node("unresolved:view:noSuchView")).toMatchObject({
      attributes: { expected_kind: "view", name: "noSuchView" },
      gap: { reason: "unresolved_target" },
    });
    expect(r.scan.stats.views).toEqual({ resolved: 3, gaps: 1 });
  });

  it("navigates to the request that a request response names", async () => {
    const r = await run();
    expect(r.find("navigates", entry("updateToy"), entry("findToys"))).toMatchObject({
      attributes: { mechanisms: ["response_request"], urls: ["findToys"], first_line: 18 },
    });
    expect(r.scan.stats.responses).toEqual({ resolved: 1, gaps: 0, ignored: {} });
  });

  it("follows the controllers it includes: its own request wins, a missing include is counted", async () => {
    const own = `<?xml version="1.0"?>
<site-conf>
    <include location="component://toy/webapp/toy/WEB-INF/extra-controller.xml"/>
    <include location="component://toy/webapp/toy/WEB-INF/nothing.xml"/>
    <request-map uri="main">
        <response name="success" type="view" value="own"/>
    </request-map>
    <view-map name="own" type="screen" page="component://toy/widget/ToyScreens.xml#ToyList"/>
</site-conf>
`;
    const extra = `<?xml version="1.0"?>
<site-conf>
    <include location="component://toy/webapp/toy/WEB-INF/controller.xml"/>
    <request-map uri="main">
        <response name="success" type="view" value="elsewhere"/>
    </request-map>
    <request-map uri="extra">
        <response name="success" type="request" value="main"/>
    </request-map>
</site-conf>
`;
    const r = await run({
      [CONTROLLER]: own,
      "applications/toy/webapp/toy/WEB-INF/extra-controller.xml": extra,
    });
    expect(r.scan.entries.map((e) => e.key)).toEqual([entry("extra"), entry("main")]);
    expect(r.node(entry("extra"))?.attributes.declared_in).toBe(
      "applications/toy/webapp/toy/WEB-INF/extra-controller.xml",
    );
    expect(r.node(entry("main"))?.attributes.declared_in).toBe(CONTROLLER);
    expect(r.find("renders", entry("main"), widget(SCREENS, "ToyList"))).toBeDefined();
    expect(r.scan.stats.controllers).toEqual({ included: 1, includesMissing: 1, includesCyclic: 1 });
  });

  it("reads the controller named by controllerConfigURL", async () => {
    const web = `<web-app>
  <context-param><param-name>controllerConfigURL</param-name><param-value>/WEB-INF/other.xml</param-value></context-param>
</web-app>
`;
    const other = `<site-conf><request-map uri="only"><response name="success" type="request" value="only"/></request-map></site-conf>`;
    const r = await run({
      "applications/toy/webapp/toy/WEB-INF/web.xml": web,
      "applications/toy/webapp/toy/WEB-INF/other.xml": other,
    });
    expect(r.scan.entries.map((e) => e.key)).toEqual([entry("only")]);
    expect(r.find("navigates", entry("only"), entry("only"))).toBeDefined();
  });

  it("counts the responses and views it does not follow, and leaves a request included from another component to it", async () => {
    const own = `<site-conf>
    <include location="component://common/webapp/common/WEB-INF/controller.xml"/>
    <request-map uri="go">
        <response name="success" type="view-last"/>
        <response name="error" type="view" value="doc"/>
    </request-map>
    <view-map name="doc" type="screenfop" page="component://toy/widget/ToyScreens.xml#ToyList"/>
</site-conf>
`;
    const r = await run({ [CONTROLLER]: own }, { withCommon: true });
    expect(r.scan.entries.map((e) => e.key)).toEqual([entry("go"), entry("main")]);
    expect(r.scan.stats.responses.ignored).toEqual({ "view-last": 1 });
    expect(r.scan.stats.ignored).toMatchObject({ view_type_screenfop: 1, request_included_from_another_component: 1 });
    expect(r.from("renders", entry("main"))).toEqual([]);
  });
});

describe("the widgets", () => {
  it("makes a template of engine widget of each screen and form, keyed by file and name", async () => {
    const r = await run();
    expect(r.node(widget(SCREENS, "ToyList"))).toMatchObject({
      type: "template",
      label: "ToyList",
      attributes: {
        path: SCREENS,
        engine: "widget",
        role: "page",
        widget_kind: "screen",
        widget_name: "ToyList",
        encoding: "utf-8",
        line_endings: "lf",
        lines: 27,
      },
    });
    expect(r.node(widget(SCREENS, "main-decorator"))?.attributes).toMatchObject({ role: "fragment", lines: 11 });
    expect(r.node(widget(FORMS, "FindToys"))).toMatchObject({
      label: "Find toys",
      attributes: { widget_kind: "form", role: "fragment", title: "Find toys", lines: 6 },
    });
    expect(r.scan.stats.files).toMatchObject({ widgetFiles: 2, widgets: { screen: 2, form: 1 }, freemarker: 2 });
    const hash = r.node(widget(SCREENS, "ToyList"))?.attributes.content_hash;
    const again = await run();
    expect(again.node(widget(SCREENS, "ToyList"))?.attributes.content_hash).toBe(hash);
  });

  it("makes the FreeMarker templates that widgets and views show nodes of engine freemarker, pages when a view shows them", async () => {
    const r = await run();
    expect(r.node(`template:${DETAIL}`)).toMatchObject({
      label: "Toy detail",
      attributes: { engine: "freemarker", role: "page", title: "Toy detail", forms: 1 },
    });
    expect(r.node(`template:${FOOTER}`)?.attributes).toMatchObject({ engine: "freemarker", role: "fragment" });
  });

  it("includes by decorator, form, screen and html-template, with the location of a context parameter as a guess", async () => {
    const r = await run();
    const list = widget(SCREENS, "ToyList");
    expect(r.find("includes", list, widget(FORMS, "FindToys"))).toMatchObject({
      attributes: {
        mechanisms: ["include_form"],
        written: [`component://toy/widget/ToyForms.xml#FindToys`],
        first_line: 28,
      },
      evidence: [{ ref: "run" }],
    });
    expect(r.find("includes", list, `template:${DETAIL}`)?.attributes.mechanisms).toEqual(["html_template"]);
    const decorator = r.find("includes", list, widget(SCREENS, "main-decorator"));
    expect(decorator?.attributes.mechanisms).toEqual(["decorator_screen"]);
    expect(decorator?.evidence).toEqual([{ ref: "guess" }]);
    expect(r.scan.findings.find((f) => f.guess)?.why).toContain("mainDecoratorLocation");
    expect(r.scan.stats.includes).toMatchObject({ viaParameter: 1 });
  });

  it("gaps an included screen that the file does not hold, and a decorator of a component that does not exist", async () => {
    const r = await run();
    const missing = r.find("includes", widget(SCREENS, "ToyList"), `unresolved:template:${SCREENS}#ToyEmpty`);
    expect(missing?.gap?.reason).toBe("unresolved_target");
    expect(r.node(`unresolved:template:${SCREENS}#ToyEmpty`)?.attributes.hint).toContain(
      "holds no screen named ToyEmpty",
    );
    const common = r.find("includes", widget(SCREENS, "main-decorator"), /^unresolved:template:component:\/\/common/);
    expect(common?.gap?.reason).toBe("unresolved_target");
    expect(
      r.node("unresolved:template:component://common/widget/CommonScreens.xml#GlobalDecorator")?.attributes.hint,
    ).toContain("component common is declared by no ofbiz-component.xml");
  });

  it("gaps a decorator whose location is a variable that no web.xml defines", async () => {
    const web = "<web-app/>\n";
    const r = await run({ "applications/toy/webapp/toy/WEB-INF/web.xml": web });
    const gap = r.find("includes", widget(SCREENS, "ToyList"), /^unresolved:template:main-decorator@/);
    expect(gap?.gap?.reason).toBe("unresolved_target");
    expect(gap?.target.key).toBe("unresolved:template:main-decorator@${parameters.mainDecoratorLocation}");
    expect(r.node(gap?.target.key ?? "")?.attributes.hint).toContain("mainDecoratorLocation is no context parameter");
  });

  it("links a decorator of another application's component to the node of that application's graph, when the hub holds both", async () => {
    const hub = new MemoryHubDirectory({ "web_ui/ofbiz-framework": [COMMON_DECORATOR] });
    const r = await run({}, { withCommon: true, hub });
    const link = r.find("includes", widget(SCREENS, "main-decorator"), COMMON_DECORATOR);
    expect(link).toMatchObject({
      source: { key: widget(SCREENS, "main-decorator") },
      target: { key: COMMON_DECORATOR, graph: "web_ui/ofbiz-framework" },
      attributes: {
        mechanisms: ["decorator_screen"],
        written: ["component://common/widget/CommonScreens.xml#GlobalDecorator"],
      },
      evidence: [{ ref: "run" }],
    });
    expect(link?.gap).toBeUndefined();
    expect(r.node(COMMON_DECORATOR)).toBeUndefined();
    expect(r.nodes.filter((n) => n.type === "unresolved_reference" && n.key.includes("common"))).toEqual([]);
    expect(r.scan.stats.siblings).toEqual({ resolved: 1, graphMissing: {}, nodeMissing: 0 });
    expect(r.scan.stats.external).toBe(0);
    expect(r.scan.stats.includes).toMatchObject({ resolved: 5, gaps: 2 });
    expect(r.counts.byTarget).toMatchObject({ "includes -> web_ui/ofbiz-framework/template": 1 });
  });

  it("falls back to a gap that names the graph when the hub does not hold it, and never fails the run", async () => {
    const hub = new MemoryHubDirectory({});
    const r = await run({}, { withCommon: true, hub });
    const link = r.find("includes", widget(SCREENS, "main-decorator"), /^unresolved:template:/);
    expect(link?.target.key).toBe("unresolved:template:component://common/widget/CommonScreens.xml#GlobalDecorator");
    expect(link?.gap?.reason).toBe("unresolved_target");
    expect(r.node(link?.target.key ?? "")?.attributes.hint).toContain(
      "web_ui/ofbiz-framework, a graph the hub does not hold yet",
    );
    expect(r.node(link?.target.key ?? "")?.attributes.searched).toContain("web_ui/ofbiz-framework");
    expect(r.scan.stats.siblings).toEqual({
      resolved: 0,
      graphMissing: { "web_ui/ofbiz-framework": 1 },
      nodeMissing: 0,
    });
    expect(r.scan.stats.includes).toMatchObject({ resolved: 4, gaps: 3 });
  });

  it("falls back to a gap when the graph exists but the run of that application did not write the node", async () => {
    const hub = new MemoryHubDirectory({ "web_ui/ofbiz-framework": ["template:framework/common/widget/Other.xml#X"] });
    const r = await run({}, { withCommon: true, hub });
    const link = r.find("includes", widget(SCREENS, "main-decorator"), /^unresolved:template:/);
    expect(link?.gap?.reason).toBe("unresolved_target");
    expect(r.node(link?.target.key ?? "")?.attributes.hint).toContain("holds no node");
    expect(r.scan.stats.siblings).toEqual({ resolved: 0, graphMissing: {}, nodeMissing: 1 });
  });

  it("asks the hub once per graph and once per node", async () => {
    const asked: string[] = [];
    const hub: HubDirectory = {
      hasGraph: async (g) => {
        asked.push(`graph ${g}`);
        return true;
      },
      hasNode: async (g, k) => {
        asked.push(`node ${g} ${k}`);
        return true;
      },
    };
    const second = `<screens><screen name="Second"><section><widgets>
      <decorator-screen name="GlobalDecorator" location="component://common/widget/CommonScreens.xml"/>
    </widgets></section></screen></screens>`;
    await run({ "applications/toy/widget/ToySecond.xml": second }, { withCommon: true, hub });
    expect(asked).toEqual(["graph web_ui/ofbiz-framework", `node web_ui/ofbiz-framework ${COMMON_DECORATOR}`]);
  });

  it("gaps the decorator as unresolved_target, naming the graph, when the run has no hub to ask", async () => {
    const r = await run({}, { withCommon: true });
    const link = r.find("includes", widget(SCREENS, "main-decorator"), /^unresolved:template:component:\/\/common/);
    expect(link?.gap?.reason).toBe("unresolved_target");
    expect(r.node(link?.target.key ?? "")?.attributes.hint).toContain("web_ui/ofbiz-framework");
  });

  it("links the view a controller request shows and the FreeMarker template a widget shows, when they are in another application's component", async () => {
    const ftl = "framework/common/webcommon/footer.ftl";
    const controller = `<site-conf>
    <request-map uri="go"><response name="success" type="view" value="v"/></request-map>
    <view-map name="v" type="screen" page="component://common/widget/CommonScreens.xml#GlobalDecorator"/>
    <request-map uri="plain"><response name="success" type="view" value="f"/></request-map>
    <view-map name="f" type="ftl" page="component://common/webcommon/footer.ftl"/>
</site-conf>
`;
    const hub = new MemoryHubDirectory({ "web_ui/ofbiz-framework": [COMMON_DECORATOR, `template:${ftl}`] });
    const r = await run({ [CONTROLLER]: controller, [ftl]: "<p>footer</p>\n" }, { withCommon: true, hub });
    expect(r.find("renders", entry("go"), COMMON_DECORATOR)?.target).toEqual({
      key: COMMON_DECORATOR,
      graph: "web_ui/ofbiz-framework",
    });
    expect(r.find("renders", entry("plain"), `template:${ftl}`)?.target).toEqual({
      key: `template:${ftl}`,
      graph: "web_ui/ofbiz-framework",
    });
    expect(r.node(`template:${ftl}`)).toBeUndefined();
    expect(r.scan.stats.views).toMatchObject({ resolved: 2, gaps: 0 });
    // A view that falls back to a gap moves from the resolved to the gaps.
    const none = await run(
      { [CONTROLLER]: controller, [ftl]: "<p>footer</p>\n" },
      { withCommon: true, hub: new MemoryHubDirectory({}) },
    );
    expect(none.scan.stats.views).toMatchObject({ resolved: 0, gaps: 2 });
    expect(none.find("renders", entry("go"), /^unresolved:template:/)?.gap?.reason).toBe("unresolved_target");
  });

  it("stays an external dependency for a component that no application covers", async () => {
    const component = `<ofbiz-component name="mytheme"><resource-loader name="main" type="component"/></ofbiz-component>\n`;
    const widgets = `<screens><screen name="Theme"><section><widgets/></section></screen></screens>\n`;
    const r = await run({
      "themes/mytheme/ofbiz-component.xml": component,
      "themes/mytheme/widget/ThemeScreens.xml": widgets,
      "applications/toy/widget/ToyTheme.xml": `<screens><screen name="UsesTheme"><section><widgets>
        <decorator-screen name="Theme" location="component://mytheme/widget/ThemeScreens.xml"/>
      </widgets></section></screen></screens>`,
    });
    const link = r.find(
      "includes",
      widget("applications/toy/widget/ToyTheme.xml", "UsesTheme"),
      /^unresolved:template:/,
    );
    expect(link?.gap?.reason).toBe("external_dependency");
    expect(r.node(link?.target.key ?? "")?.attributes.hint).toContain("no application anchor covers");
    expect(r.scan.stats.external).toBeGreaterThanOrEqual(1);
  });

  it("includes the FreeMarker templates a template includes, and gaps one that is not in the repository", async () => {
    const r = await run();
    expect(r.find("includes", `template:${DETAIL}`, `template:${FOOTER}`)?.attributes.mechanisms).toEqual([
      "freemarker_include",
    ]);
    const gap = r.find("includes", `template:${DETAIL}`, /missing\.ftl$/);
    expect(gap?.gap?.reason).toBe("unresolved_target");
    expect(gap?.target.key).toBe("unresolved:template:component://toy/webapp/toy/template/missing.ftl");
  });
});

describe("what the widgets call", () => {
  const list = widget(SCREENS, "ToyList");

  it("resolves a service to the Java method of its definition", async () => {
    const r = await run();
    expect(r.find("calls_code", list, method("ToyServices", "findToys"))).toMatchObject({
      source: { key: list },
      target: { graph: TECHNICAL_GRAPH },
      attributes: { mechanisms: ["service"], members: ["findToys"], written: ["findToys"], first_line: 18 },
    });
  });

  it("gaps a service of an engine without code, and a service that no definition declares", async () => {
    const r = await run();
    const auto = r.find("calls_code", list, "unresolved:method:service:reindexToys");
    expect(auto?.gap?.reason).toBe("unsupported_format");
    expect(r.node("unresolved:method:service:reindexToys")?.attributes.hint).toContain(
      "the engine entity-auto has no code",
    );
    expect(r.node("unresolved:method:service:reindexToys")?.attributes.hint).toContain("entity Toy");
    const none = r.find("calls_code", list, "unresolved:method:service:noSuchToyService");
    expect(none?.gap?.reason).toBe("unresolved_target");
  });

  it("links a Groovy script and a Groovy service to their technical file node when the graph holds it, else a gap", async () => {
    const r = await run();
    expect(r.find("calls_code", list, "file:applications/toy/groovyScripts/ToyList.groovy")).toMatchObject({
      target: { graph: TECHNICAL_GRAPH },
      attributes: { mechanisms: ["script"], written: ["component://toy/groovyScripts/ToyList.groovy"] },
    });
    const archive = r.find("calls_code", list, /ArchiveToys\.groovy$/);
    expect(archive?.gap?.reason).toBe("unsupported_format");
    const withFile = await run(
      {},
      {
        groovy: ["applications/toy/groovyScripts/ToyList.groovy", "applications/toy/groovyScripts/ArchiveToys.groovy"],
      },
    );
    expect(withFile.find("calls_code", list, "file:applications/toy/groovyScripts/ArchiveToys.groovy")).toBeDefined();
  });

  it("ends a Groovy service on the method a Groovy reader found, and on the file when the service is a script's def", async () => {
    const archive = "applications/toy/groovyScripts/ArchiveToys.groovy";
    const sym = (type: string, qualifiedName: string): TechSymbol => ({
      key: `${type}:${archive}#${qualifiedName}`,
      type,
      name: "archiveToys",
      qualifiedName,
      startLine: 1,
      endLine: 2,
    });
    const asFunction = await run(
      {},
      { groovy: [archive], groovySymbols: { [archive]: [sym("function", "archiveToys")] } },
    );
    expect(asFunction.find("calls_code", list, `file:${archive}`)).toMatchObject({
      target: { graph: TECHNICAL_GRAPH },
      attributes: { members: ["archiveToys"] },
    });
    expect(asFunction.links.filter((l) => l.type === "code_implements")).toHaveLength(2);
    const asMethod = await run(
      {},
      { groovy: [archive], groovySymbols: { [archive]: [sym("method", "ArchiveToys::archiveToys")] } },
    );
    expect(asMethod.find("calls_code", list, `method:${archive}#ArchiveToys::archiveToys`)).toBeDefined();
  });

  it("gaps a script that is not Groovy: a simple method XML file", async () => {
    const r = await run();
    const legacy = r.find("calls_code", list, /toyLegacy\.xml/);
    expect(legacy?.gap?.reason).toBe("unsupported_format");
    expect(r.node(legacy?.target.key ?? "")?.attributes.hint).toContain("is a .xml script");
    expect(r.scan.stats.code).toEqual({ resolved: 2, gaps: 4, services: 4, scripts: 2 });
  });
});

describe("the resolution of code in the technical graph", () => {
  it("finds a method by its key when the traversal cut the symbols of a large class short", async () => {
    const t = toy();
    toys.push(t);
    const base = technical(t.root);
    const cut = {
      graph: TECHNICAL_GRAPH,
      file: (p: string) => base.file(p),
      node: (k: string) => base.node(k),
      symbols: async (p: string) => {
        const f = await base.symbols(p);
        return f && { ...f, symbols: f.symbols.filter((s) => s.type !== "method"), truncated: true };
      },
    };
    const scan = await scanCodebase({ codebase: t.root, app: "ofbiz-toy", technical: cut });
    expect(scan.findings.filter((f) => f.type === "code_implements")).toHaveLength(2);
  });

  it("gaps a method that the technical graph does not hold, and a service whose name is built at run time", async () => {
    const t = toy({
      "applications/toy/widget/ToyDyn.xml": `<screens><screen name="Dyn"><section><actions><service service-name="\${svc}"/></actions></section></screen></screens>`,
    });
    toys.push(t);
    const scan = await scanCodebase({
      codebase: t.root,
      app: "ofbiz-toy",
      technical: new MemoryTechnicalIndex(TECHNICAL_GRAPH, {}),
    });
    const gaps = scan.findings.filter((f) => f.target.graph === "gap").map((f) => (f.target as { hint: string }).hint);
    expect(gaps).toContain("the service name is built at run time (${svc})");
    expect(gaps).toContain(
      "applications/toy/src/main/java/org/apache/ofbiz/toy/ToyServices.java is in the repository but technical/ofbiz has no method findToys of ToyServices",
    );
    expect(scan.findings.filter((f) => f.type === "code_implements")).toHaveLength(0);
    expect(scan.stats.codeImplements.notLinked).toEqual({ unresolved_target: 2 });
  });
});

describe("the requests that widgets and templates name", () => {
  const list = widget(SCREENS, "ToyList");

  it("submits a form to its target and its alternative targets, with the form's fields", async () => {
    const r = await run();
    const form = widget(FORMS, "FindToys");
    expect(r.find("submits_to", form, entry("findToys"))).toMatchObject({
      attributes: {
        http_methods: ["POST"],
        forms: ["FindToys"],
        fields: ["name", "submitButton", "toyId"],
        urls: ["findToys"],
      },
    });
    expect(r.find("submits_to", form, entry("updateToy"))?.attributes.first_line).toBe(4);
    expect(r.find("submits_to", `template:${DETAIL}`, entry("updateToy"))).toMatchObject({
      attributes: { forms: ["UpdateToy"], fields: ["toyId", "toyName"], http_methods: ["POST"] },
    });
  });

  it("navigates by links: a request name, an absolute URL of the web application, and a target built at run time", async () => {
    const r = await run();
    expect(r.find("navigates", list, entry("main"))?.attributes).toMatchObject({
      mechanisms: ["link"],
      urls: ["main"],
    });
    expect(r.find("navigates", list, entry("findToys"))?.attributes.urls).toEqual([
      "/toy/control/findToys?name=${name}",
    ]);
    const dynamic = r.find("navigates", list, "unresolved:url:${nextRequest}");
    expect(dynamic?.gap?.reason).toBe("unresolved_target");
  });

  it("resolves the request of a FreeMarker template written with ofbizUrl, with a request and its view override, and gaps the rest", async () => {
    const r = await run();
    const detail = `template:${DETAIL}`;
    expect(r.find("navigates", detail, entry("findToys"))?.attributes).toMatchObject({
      mechanisms: ["href"],
      urls: ["findToys?toyId=${toyId}"],
    });
    expect(r.find("navigates", `template:${FOOTER}`, entry("main"))).toBeDefined();
    const other = r.find("navigates", detail, "unresolved:url:/other/control/viewThing");
    expect(other?.gap?.reason).toBe("unresolved_target");
    expect(r.node("unresolved:url:/other/control/viewThing")?.attributes.hint).toBe(
      "no web application of the repository is mounted at /other",
    );
    expect(r.find("navigates", detail, "unresolved:url:${dynamicRequest}")?.gap?.reason).toBe("unresolved_target");
  });

  it("reads a request/view override and a base URL expression in front of an absolute path", async () => {
    const ftl = `<a href="<@ofbizUrl>updateToy/main</@ofbizUrl>">a</a>
<a href="\${baseUrl}/toy/control/findToys">b</a>
<a href="<@ofbizUrl>findToys?x=1</@ofbizUrl>" onclick="$.ajax({url: '<@ofbizUrl>updateToy</@ofbizUrl>'})">c</a>
<a href="javascript:void(0)">d</a><a href="https://example.org/x">e</a><a href="#top">f</a>
`;
    const r = await run({ [DETAIL]: ftl });
    const detail = `template:${DETAIL}`;
    const links = r.from("navigates", detail);
    expect(links.map((l) => l.target.key).sort()).toEqual([entry("findToys"), entry("updateToy")]);
    expect(r.find("navigates", detail, entry("updateToy"))?.attributes.urls).toEqual(["updateToy/main"]);
    expect(r.find("calls_ajax", detail, entry("updateToy"))).toBeDefined();
    expect(r.scan.stats.targets.ignored).toMatchObject({ not_a_request: 2, external_url: 1 });
  });

  it("reads the grids, menus, hyperlinks and lookups of a widget file, and ignores plain and content targets", async () => {
    const menus = `<?xml version="1.0"?>
<menus>
    <menu name="ToyMenu" title="\${uiLabelMap.Toy}">
        <menu-item name="home"><link target="main"/></menu-item>
        <menu-item name="plain"><link target="static/index.html" target-type="plain"/></menu-item>
        <menu-item name="content"><link target="x" target-type="content"/></menu-item>
        <menu-item name="inter"><link target="/common/control/main" target-type="inter-app"/></menu-item>
    </menu>
</menus>
`;
    const grids = `<?xml version="1.0"?>
<forms>
    <grid name="ToyGrid" target="updateToy">
        <field name="toyId"><hyperlink target="findToys"/></field>
        <field name="name"><lookup target-form-name="/toy/control/main"/></field>
    </grid>
</forms>
`;
    const r = await run(
      { "applications/toy/widget/ToyMenus.xml": menus, "applications/toy/widget/ToyGrids.xml": grids },
      { withCommon: true },
    );
    const menu = widget("applications/toy/widget/ToyMenus.xml", "ToyMenu");
    expect(r.node(menu)).toMatchObject({ label: "ToyMenu", attributes: { widget_kind: "menu" } });
    expect(r.node(menu)?.attributes.title).toBeUndefined();
    expect(r.find("navigates", menu, entry("main"))).toBeDefined();
    const inter = r.find("navigates", menu, "unresolved:url:/common/control/main");
    expect(inter?.gap?.reason).toBe("external_dependency");
    expect(r.scan.stats.targets.ignored).toMatchObject({ target_type_plain: 1, target_type_content: 1 });
    const grid = widget("applications/toy/widget/ToyGrids.xml", "ToyGrid");
    expect(r.node(grid)?.attributes.widget_kind).toBe("grid");
    expect(r.find("submits_to", grid, entry("updateToy"))).toBeDefined();
    expect(r.find("navigates", grid, entry("findToys"))?.attributes.mechanisms).toEqual(["hyperlink"]);
    expect(r.find("navigates", grid, entry("main"))?.attributes.mechanisms).toEqual(["lookup"]);
  });

  it("attributes a request of several web applications to the one whose controller shows the widget file, as a guess", async () => {
    const component = `<ofbiz-component name="toy">
  <webapp name="toy" location="webapp/toy" mount-point="/toy"/>
  <webapp name="toy2" location="webapp/toy2" mount-point="/toy2"/>
</ofbiz-component>
`;
    const second = `<site-conf>
    <include location="component://toy/webapp/toy/WEB-INF/controller.xml"/>
    <request-map uri="only2"><response name="success" type="view" value="v"/></request-map>
    <view-map name="v" type="screen" page="component://toy/widget/ToyForms.xml#FindToys"/>
</site-conf>
`;
    const r = await run({
      "applications/toy/ofbiz-component.xml": component,
      "applications/toy/webapp/toy2/WEB-INF/controller.xml": second,
    });
    const form = widget(FORMS, "FindToys");
    // Both web applications answer findToys; only toy2's controller shows ToyForms.xml.
    const link = r.find("submits_to", form, "entry_point:ANY:/toy2/control/findToys");
    expect(link?.evidence).toEqual([{ ref: "guess" }]);
    expect(
      r.scan.findings.find((f) => f.type === "submits_to" && f.source.graph === "own" && f.source.key === form)?.why,
    ).toContain("toy2 is the only one whose controller shows");
    // Neither shows ToyScreens.xml's links in a way that tells them apart but the first declared one is chosen.
    expect(r.find("navigates", widget(SCREENS, "ToyList"), entry("main"))?.evidence).toEqual([{ ref: "guess" }]);
    expect(r.scan.entries.filter((e) => e.url.endsWith("/findToys")).map((e) => e.url)).toEqual([
      "/toy/control/findToys",
      "/toy2/control/findToys",
    ]);
  });
});

describe("the selection of what is read", () => {
  it("reads the components of the application, or the ones COMPONENTS names", async () => {
    const r = await run({}, { withCommon: true });
    expect(r.scan.stats.components).toEqual(["toy"]);
    const framework = await run({}, { withCommon: true, app: "ofbiz-framework" });
    expect(framework.scan.stats.components).toEqual(["common"]);
    expect(framework.scan.entries.map((e) => e.key)).toEqual(["entry_point:ANY:/common/control/main"]);
    expect(
      framework.node(widget("framework/common/widget/CommonScreens.xml", "GlobalDecorator"))?.attributes.role,
    ).toBe("page");
    const named = await run({}, { withCommon: true, app: "ofbiz-whatever", components: ["common", "toy"] });
    expect(named.scan.stats.components).toEqual(["common", "toy"]);
    expect(named.scan.entries).toHaveLength(4);
  });

  it("refuses an application without components and an unknown component name", async () => {
    const t = toy();
    toys.push(t);
    await expect(scanCodebase({ codebase: t.root, app: "ofbiz-order", technical: technical(t.root) })).rejects.toThrow(
      ScanError,
    );
    await expect(
      scanCodebase({ codebase: t.root, app: "x", components: ["nope"], technical: technical(t.root) }),
    ).rejects.toThrow(/COMPONENTS names nope/);
  });

  it("reads only the web applications that WEBAPP names", async () => {
    const r = await run({}, { webapps: ["nothing"] });
    expect(r.scan.entries).toEqual([]);
    expect(r.scan.stats.ignored).toMatchObject({ webapp_not_selected: 1 });
    expect(r.scan.stats.webapps).toEqual([]);
  });

  it("skips the components of test data and of skeletons", async () => {
    const r = await run({
      "applications/toy/src/test/resources/x/ofbiz-component.xml": COMMON_COMPONENT_XML.replace(
        'name="common"',
        'name="toy"',
      ),
      "framework/resources/templates/ofbiz-component.xml": COMMON_COMPONENT_XML.replace(
        'name="common"',
        'name="@component-name@"',
      ),
    });
    expect(r.scan.components.map((c) => c.name)).toEqual(["toy"]);
    expect(r.scan.stats.entries).toBe(3);
  });
});

describe("flattenUrlMacros", () => {
  it("replaces the URL macros of FreeMarker by the URL they hold", () => {
    expect(flattenUrlMacros('<a href="<@ofbizUrl>orderview?orderId=${orderId}</@ofbizUrl>">x</a>')).toBe(
      '<a href="orderview?orderId=${orderId}">x</a>',
    );
    expect(
      flattenUrlMacros('<@ofbizUrl fullPath="true" controlPath="/facility/control/">EditFacility</@ofbizUrl>'),
    ).toBe("/facility/control/EditFacility");
    expect(flattenUrlMacros('<img src="<@ofbizContentUrl>/images/a.png</@ofbizContentUrl>"/>')).toBe(
      '<img src="/images/a.png"/>',
    );
  });
});

export type { ScanResult };
