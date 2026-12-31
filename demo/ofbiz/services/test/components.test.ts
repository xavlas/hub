// Several components in one checkout (built in a temp directory): the components an application slug stands for, ECA
// rules declared in one component for a service of another, duplicate service names and files that are not there.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { MemoryTechnicalIndex } from "@kanopai/producer-data-access/hub";
import type { UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { discoverComponents, locate, selectComponents } from "../src/components.ts";
import { configFromEnv } from "../src/config.ts";
import { buildItems } from "../src/delta.ts";
import { scanServices } from "../src/scan.ts";

let root: string;

function put(path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

const component = (name: string, extra = "") =>
  `<ofbiz-component name="${name}"><service-resource type="model" loader="main" location="servicedef/services.xml"/>` +
  `<service-resource type="eca" loader="main" location="servicedef/secas.xml"/>${extra}</ofbiz-component>`;

const services = (...defs: string[]) => `<services>${defs.join("\n")}</services>`;
const eca = (...rules: string[]) => `<service-eca>${rules.join("\n")}</service-eca>`;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "ofbiz-services-"));
  put("applications/alpha/ofbiz-component.xml", component("alpha"));
  put(
    "applications/alpha/servicedef/services.xml",
    services(
      '<service name="alphaOne" engine="simple" location="component://alpha/minilang/A.xml" invoke="alphaOne"/>',
      '<service name="alphaTwo" engine="interface"/>',
      '<service name="alphaOne" engine="entity-auto" default-entity-name="Alpha" invoke="create"/>',
    ),
  );
  put(
    "applications/alpha/servicedef/secas.xml",
    eca('<eca service="betaOne" event="commit"><action service="alphaTwo" mode="sync"/></eca>'),
  );
  put(
    "applications/beta/ofbiz-component.xml",
    component("beta", '<service-resource type="model" loader="main" location="servicedef/absent.xml"/>'),
  );
  put(
    "applications/beta/servicedef/services.xml",
    services('<service name="betaOne" engine="entity-auto" default-entity-name="Beta" invoke="update"/>'),
  );
  put(
    "applications/beta/servicedef/secas.xml",
    eca(
      '<eca service="alphaOne" event="invoke"><condition-field field-name="a" operator="equals" to-field-name="b"/><condition-service service-name="check"/><action service="betaOne" mode="async" persist="true"/></eca>',
      '<eca service="alphaOne" event="invoke"><action service="betaOne" mode="sync"/></eca>',
      '<eca service="alphaOne" event="return"><action service="betaOne" mode="sync"/></eca>',
    ),
  );
  put("framework/fw/ofbiz-component.xml", component("fw"));
  put(
    "framework/fw/servicedef/services.xml",
    services('<service name="fwOne" engine="http" location="main-http" invoke="x"/>'),
  );
  put("framework/fw/servicedef/secas.xml", eca());
  put("framework/other/ofbiz-component.xml", '<ofbiz-component name="other"/>');
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

const technical = () => new MemoryTechnicalIndex("technical/ofbiz", {});

describe("components", () => {
  it("are the directories of applications, framework and plugins that hold an ofbiz-component.xml", () => {
    const all = discoverComponents(root);
    expect(all.map((c) => [c.root, c.name, c.rel])).toEqual([
      ["applications", "alpha", "applications/alpha"],
      ["applications", "beta", "applications/beta"],
      ["framework", "fw", "framework/fw"],
      ["framework", "other", "framework/other"],
    ]);
    expect(all[0]?.serviceResources.map((r) => r.type)).toEqual(["model", "eca"]);
  });

  it("stand for an application slug: ofbiz-<name>, or ofbiz-framework for framework/; COMPONENTS overrides", () => {
    const all = discoverComponents(root);
    expect(selectComponents(all, "ofbiz-beta", null).map((c) => c.name)).toEqual(["beta"]);
    expect(selectComponents(all, "ofbiz-framework", null).map((c) => c.name)).toEqual(["fw", "other"]);
    expect(selectComponents(all, "ofbiz-framework", ["alpha", "fw"]).map((c) => c.name)).toEqual(["alpha", "fw"]);
    expect(() => selectComponents(all, "ofbiz-nothing", null)).toThrow(/no component for APP=ofbiz-nothing/);
    expect(() => selectComponents(all, "x", ["alpha", "gamma"])).toThrow(/gamma/);
  });

  it("locate component:// paths against the component that writes them or another one", () => {
    const all = discoverComponents(root);
    const [alpha, beta] = all;
    expect(locate("component://alpha/minilang/A.xml", beta as never, all)).toBe("applications/alpha/minilang/A.xml");
    expect(locate("component://fw/x.groovy", alpha as never, all)).toBe("framework/fw/x.groovy");
    expect(locate("component://nowhere/x.groovy", alpha as never, all)).toBeNull();
    expect(locate("org.example.Class", alpha as never, all)).toBeNull();
  });

  it("configure from the environment, with the defaults of the demonstrator", () => {
    const c = configFromEnv({ APP: "ofbiz-order", COMPONENTS: " order , product " });
    expect(c).toMatchObject({
      app: "ofbiz-order",
      repo: "ofbiz",
      technicalGraph: "technical/ofbiz",
      components: ["order", "product"],
    });
    expect(configFromEnv({ APP: "ofbiz-order" }).components).toBeNull();
    expect(() => configFromEnv({})).toThrow(/APP is required/);
    expect(() => configFromEnv({ APP: "Bad Slug" })).toThrow(/APP=Bad Slug is invalid/);
    expect(() => configFromEnv({ APP: "a", TECHNICAL_GRAPH: "nope" })).toThrow(/not a graph id/);
  });
});

describe("a graph per component", () => {
  it("holds, under the services of the component, the rules of any component that trigger them", async () => {
    const r = await scanServices({ codebase: root, app: "ofbiz-alpha", components: null, technical: technical() });
    const { items } = buildItems(r, "technical/ofbiz", "kanopai-tx:t");
    const keys = (type: string) =>
      items.filter((i): i is UpsertNodeItem => i.op === "upsert_node" && i.type === type).map((n) => n.key);
    // alphaOne is defined twice: the first definition is kept, the second counted.
    expect(keys("transaction")).toEqual(["transaction:alphaOne", "transaction:alphaTwo"]);
    expect(r.stats.services).toMatchObject({ read: 2, duplicates: 1, byEngine: { simple: 1, interface: 1 } });
    // Three rules of beta trigger alphaOne; the rule of alpha triggers betaOne, a service of beta's graph.
    expect(r.stats.eca).toMatchObject({ rules: 4, held: 3, otherGraph: 1, triggerUnknown: 0, actions: 3 });
    expect(keys("action")).toEqual([
      "action:alphaOne/invoke/betaOne",
      "action:alphaOne/invoke/betaOne~1",
      "action:alphaOne/invoke/betaOne~2",
    ]);
    const first = items.find(
      (i) => i.op === "upsert_node" && i.key === "action:alphaOne/invoke/betaOne",
    ) as UpsertNodeItem;
    expect(first.attributes).toMatchObject({
      declared_in: "applications/beta/servicedef/secas.xml",
      component: "beta",
      persist: true,
      conditions: "a equals field b and service check",
    });
    // betaOne is not a service of alpha's graph: no next_step, the action's code names it.
    expect(r.stats.nextSteps).toBe(0);
    expect(r.stats.files).toEqual({ model: 1, eca: 1, missing: 1 });
  });

  it("writes the next_step between two components read in one graph, merging the rules of one pair of steps", async () => {
    const r = await scanServices({
      codebase: root,
      app: "ofbiz-both",
      components: ["alpha", "beta"],
      technical: technical(),
    });
    const { items } = buildItems(r, "technical/ofbiz", "kanopai-tx:t");
    const next = items.filter((i): i is UpsertLinkItem => i.op === "upsert_link" && i.type === "next_step");
    expect(
      next.map((l) => [(l.source as { key: string }).key, (l.target as { key: string }).key, l.attributes]),
    ).toEqual([
      [
        "step:alphaOne/invoke",
        "step:betaOne/invoke",
        {
          transactions: ["transaction:alphaOne"],
          condition: "invoke async when a equals field b and service check; invoke sync; return sync",
        },
      ],
      [
        "step:betaOne/invoke",
        "step:alphaTwo/invoke",
        { transactions: ["transaction:betaOne"], condition: "commit sync" },
      ],
    ]);
    expect(r.stats.eca).toMatchObject({ rules: 4, held: 4, otherGraph: 0, actionsInGraph: 4 });
  });

  it("reads every component of framework/ for ofbiz-framework", async () => {
    const r = await scanServices({ codebase: root, app: "ofbiz-framework", components: null, technical: technical() });
    expect(r.stats.components).toEqual(["fw", "other"]);
    expect(r.stats.services.byEngine).toEqual({ http: 1 });
    expect(r.stats.code).toEqual({ "no code link: engine http": 1 });
  });
});
