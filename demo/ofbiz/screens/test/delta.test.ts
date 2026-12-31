// biome-ignore-all lint/suspicious/noTemplateCurlyInString: the perimeter text names an expression
// The delta of the toy OFBiz fixture checked by the kernel's own validation: the header, every item and every link
// endpoint in web_ui@1.2.0, and what web_ui@1.1.0 refuses of it.
import type { UpsertLinkItem } from "@kanopai/server/contract";
import { afterEach, describe, expect, it } from "vitest";
import { buildHeader, buildItems, ONTOLOGY_REF, runIdOf } from "../src/delta.ts";
import { type HubDirectory, MemoryHubDirectory } from "../src/hub.ts";
import { scanCodebase } from "../src/scan.ts";
import { catalog, checkDelta, toolPrincipal } from "./kernel.ts";
import { TECHNICAL_GRAPH, type Toy, technical, toy } from "./toy.ts";

const toys: Toy[] = [];
afterEach(() => {
  for (const t of toys.splice(0)) t.cleanup();
});

const PRINCIPAL = toolPrincipal("web-ui", "web_ui/ofbiz-toy", ["application:ofbiz-toy", "repository:ofbiz"]);

async function delta(withCommon = false, hub?: HubDirectory) {
  const t = toy({}, withCommon);
  toys.push(t);
  const scan = await scanCodebase({
    codebase: t.root,
    app: "ofbiz-toy",
    technical: technical(t.root),
    ...(hub ? { hub } : {}),
  });
  const header = buildHeader({
    app: "ofbiz-toy",
    repo: "ofbiz",
    technicalGraph: TECHNICAL_GRAPH,
    components: scan.components.map((c) => c.name),
    webapps: scan.stats.webapps,
    runId: runIdOf(scan.snapshot, new Date("2026-10-21T10:00:00Z")),
    rev: "abc123",
    stats: scan.stats,
    onBehalfOf: "operator",
  });
  const { items, counts } = buildItems(scan, TECHNICAL_GRAPH);
  return { t, scan, header, items, counts };
}

describe("the header", () => {
  it("scopes the graph on the application and the repository, in web_ui@1.2.0, replaced as a whole", async () => {
    const d = await delta();
    expect(ONTOLOGY_REF).toBe("web_ui@1.2.0");
    expect(d.header).toMatchObject({
      graph: "web_ui/ofbiz-toy",
      ontology: "web_ui@1.2.0",
      scope: ["application:ofbiz-toy", "repository:ofbiz"],
      replace_scope: "graph",
      on_behalf_of: { person: "operator" },
      tool: { name: "kanopai-ofbiz-screens", version: "0.1.0" },
    });
    expect(d.header.tool?.run_id).toMatch(/^[0-9a-f]{16}-20261021T100000Z$/);
    expect(d.header.title).toContain("3 requests, 3 widgets, 2 FreeMarker templates");
    expect(d.header.evidence_catalog?.run).toMatchObject({
      family: "tool",
      target: { uri: expect.stringContaining("kanopai-ofbiz-screens:") },
    });
    expect(d.header.evidence_catalog?.guess?.family).toBe("inference");
  });

  it("says what is read and what is not, partially", async () => {
    const d = await delta();
    const p = d.header.perimeter;
    expect(p?.coverage).toBe("partial");
    expect(p?.covers).toContain("web applications: toy");
    expect(p?.covers).toContain("4 service actions, 2 scripts");
    const excludes = (p?.excludes ?? []).join("\n");
    expect(excludes).toContain("conditions of screens");
    expect(excludes).toContain("entity actions of widgets");
    expect(excludes).toContain("screenfop");
    expect(excludes).toContain("the themes (themes/)");
    expect(excludes).toContain("targets and locations built at run time");
  });
});

describe("the items", () => {
  it("passes the kernel's validation of web_ui@1.2.0: items, evidence, and every endpoint of the type its link type admits", async () => {
    const d = await delta();
    const checked = checkDelta(d.t.root, d.header, d.items, PRINCIPAL);
    expect(checked.errors).toEqual([]);
    expect(checked.endpointErrors).toEqual([]);
    expect(checked.missing).toEqual([]);
    expect(catalog().get("web_ui", "1.2.0").version).toBe("1.2.0");
  });

  it("passes with a decorator of another application's graph: the endpoint is a web_ui/template of another graph", async () => {
    const hub = new MemoryHubDirectory({
      "web_ui/ofbiz-framework": ["template:framework/common/widget/CommonScreens.xml#GlobalDecorator"],
    });
    const d = await delta(true, hub);
    const checked = checkDelta(d.t.root, d.header, d.items, PRINCIPAL);
    expect(checked).toEqual({ errors: [], endpointErrors: [], missing: [] });
    expect(d.counts.linkGaps).not.toHaveProperty("includes external_dependency");
    expect(d.counts.byTarget).toMatchObject({ "includes -> web_ui/ofbiz-framework/template": 1 });
  });

  it("is refused by web_ui@1.1.0 for the same link: the cross-graph template is a 1.2.0 endpoint", async () => {
    const hub = new MemoryHubDirectory({
      "web_ui/ofbiz-framework": ["template:framework/common/widget/CommonScreens.xml#GlobalDecorator"],
    });
    const d = await delta(true, hub);
    const checked = checkDelta(d.t.root, { ...d.header, ontology: "web_ui@1.1.0" }, d.items, PRINCIPAL);
    expect(checked.endpointErrors.some((e) => e.startsWith("includes target web_ui/template"))).toBe(true);
  });

  it("passes with the gap the link falls back to when the hub has no such graph, naming the graph", async () => {
    const d = await delta(true, new MemoryHubDirectory({}));
    const checked = checkDelta(d.t.root, d.header, d.items, PRINCIPAL);
    expect(checked).toEqual({ errors: [], endpointErrors: [], missing: [] });
    expect(d.counts.linkGaps).toMatchObject({ "includes unresolved_target": 3 });
    const gap = d.items.find(
      (i) =>
        i.op === "upsert_node" &&
        i.key === "unresolved:template:component://common/widget/CommonScreens.xml#GlobalDecorator",
    );
    expect(gap).toMatchObject({ gap: { reason: "unresolved_target" } });
  });

  it("is refused in web_ui@1.1.0: no widget engine, no controller_request kind, no technical file to call", async () => {
    const d = await delta();
    const old = { ...d.header, ontology: "web_ui@1.1.0" };
    const checked = checkDelta(d.t.root, old, d.items, PRINCIPAL);
    const codes = new Set(checked.errors.map((e) => `${e.code}@${e.path}`));
    expect(codes).toContain("value_not_allowed@attributes.engine");
    expect(codes).toContain("value_not_allowed@attributes.kind");
    expect(checked.endpointErrors.some((e) => e.startsWith("navigates source web_ui/entry_point"))).toBe(true);
    expect(checked.endpointErrors.some((e) => e.startsWith("calls_code target technical/file"))).toBe(true);
  });

  it("counts what it writes: nodes, links, gaps by reason, targets and expected levels", async () => {
    const d = await delta();
    expect(d.counts.nodes).toEqual({ template: 5, entry_point: 3, unresolved_reference: 11 });
    expect(d.counts.links).toEqual({
      code_implements: 2,
      renders: 4,
      includes: 7,
      navigates: 8,
      submits_to: 3,
      calls_code: 6,
    });
    expect(d.counts.nodeGaps).toEqual({ unresolved_target: 8, unsupported_format: 3 });
    expect(d.counts.byTarget).toMatchObject({
      "calls_code -> technical/method": 1,
      "calls_code -> technical/file": 1,
      "calls_code -> gap": 4,
      "code_implements -> own/entry_point": 2,
    });
    expect(d.counts.levels).toEqual({ asserted: 29, hypothesis: 1 });
    expect(d.counts.items).toBe(d.items.length);
  });

  it("merges the occurrences of a request into one link, with the first line and up to eight sites", async () => {
    const ftl = `${Array.from({ length: 10 }, (_, i) => `<a href="<@ofbizUrl>main</@ofbizUrl>">${i}</a>`).join("\n")}\n`;
    const t = toy({ "applications/toy/webapp/toy/template/footer.ftl": ftl });
    toys.push(t);
    const scan = await scanCodebase({ codebase: t.root, app: "ofbiz-toy", technical: technical(t.root) });
    const { items } = buildItems(scan, TECHNICAL_GRAPH);
    const link = items.find(
      (i): i is UpsertLinkItem =>
        i.op === "upsert_link" &&
        i.type === "navigates" &&
        (i.source as { key: string }).key === "template:applications/toy/webapp/toy/template/footer.ftl",
    );
    expect(link).toMatchObject({ attributes: { occurrences: 10, first_line: 1 } });
    expect(link?.attributes?.sites).toHaveLength(8);
  });
});
