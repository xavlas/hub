// The services reader on the toy OFBiz component (fixtures/toy-ofbiz): the kinds, the checks, the ECA actions and the
// next_step, the code links and the Groovy gap, and the whole delta checked by the kernel's validation.

import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { beforeAll, describe, expect, it } from "vitest";
import { checkDelta, toolPrincipal } from "../../../../producers/web-ui/test/kernel.ts";
import { buildHeader, buildItems } from "../src/delta.ts";
import { type ScanResult, scanServices } from "../src/scan.ts";
import { GROOVY, JAVA, TECHNICAL_GRAPH, TOY_ROOT, technicalType, toyTechnical } from "./toy.ts";

let scan: ScanResult;
let items: DeltaItem[];
let header: SubmissionHeader;

const nodes = (type?: string) =>
  items.filter((i): i is UpsertNodeItem => i.op === "upsert_node" && (type === undefined || i.type === type));
const links = (type: string) => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link" && i.type === type);
const keyOf = (x: unknown) => (x as { key: string }).key;
const node = (key: string) => nodes().find((n) => n.key === key) as UpsertNodeItem;
const link = (type: string, source: string, target: string) =>
  links(type).find((l) => keyOf(l.source) === source && keyOf(l.target) === target);

beforeAll(async () => {
  scan = await scanServices({ codebase: TOY_ROOT, app: "ofbiz-toy", components: null, technical: toyTechnical() });
  const built = buildItems(scan, TECHNICAL_GRAPH, "kanopai-tx:test?rev=none");
  items = built.items;
  header = buildHeader({
    app: "ofbiz-toy",
    repo: "ofbiz",
    technicalGraph: TECHNICAL_GRAPH,
    runId: "test",
    stats: scan.stats,
    nodes: built.counts.nodes,
    unresolved: built.counts.nodes.unresolved_reference ?? 0,
    onBehalfOf: "operator",
  });
});

describe("a service is a transaction with one step", () => {
  it("writes a transaction and an invoke step per service, in the order of the file", () => {
    expect(nodes("transaction").map((n) => n.key)).toEqual([
      "transaction:archiveToyOrder",
      "transaction:createToyItem",
      "transaction:createToyOrder",
      "transaction:notifyToyOrder",
      "transaction:purgeToyOrder",
      "transaction:runToyFlow",
      "transaction:toyPermission",
      "transaction:updateToyOrder",
    ]);
    expect(nodes("step")).toHaveLength(8);
    expect(link("has_step", "transaction:createToyOrder", "step:createToyOrder/invoke")?.attributes).toEqual({
      order: 1,
    });
    expect(links("has_step")).toHaveLength(8);
  });

  it("keeps the engine, the location, the invoke, the flags, the description and the entities as attributes", () => {
    expect(node("transaction:createToyOrder").attributes).toMatchObject({
      bean_id: "createToyOrder",
      code: "createToyOrder",
      class: "org.apache.ofbiz.toy.service.ToyServices::createToyOrder",
      engine: "java",
      location: "org.apache.ofbiz.toy.service.ToyServices",
      invoke: "createToyOrder",
      auth: true,
      description: "Create a toy order",
      entities: ["ToyOrder"],
      declared_in: "applications/toy/servicedef/services.xml",
      line: 6,
      steps: 1,
      component: "toy",
    });
    expect(node("transaction:updateToyOrder").attributes).toMatchObject({
      use_transaction: false,
      entities: ["ToyOrder"],
    });
    // An engine with no location is its own class; the entity of an entity-auto service is default-entity-name.
    expect(node("transaction:createToyItem").attributes).toMatchObject({
      class: "entity-auto",
      engine: "entity-auto",
      invoke: "create",
      entities: ["ToyItem"],
    });
    expect(node("transaction:createToyItem").attributes).not.toHaveProperty("location");
    expect(node("transaction:runToyFlow").attributes).toMatchObject({
      class: "group",
      invokes: ["createToyOrder", "notifyToyOrder"],
    });
    expect(node("step:createToyOrder/invoke").attributes).toMatchObject({ line: 6, name: "invoke" });
  });

  it("cites the file and line of every item as tool evidence", () => {
    const ev = (key: string) =>
      (nodes().find((n) => n.key === key)?.evidence ?? []) as { family: string; citation: string }[];
    expect(ev("transaction:createToyOrder")).toEqual([
      {
        family: "tool",
        target: { uri: "kanopai-tx:test?rev=none" },
        citation: "applications/toy/servicedef/services.xml:6",
      },
    ]);
    expect(ev("action:createToyOrder/invoke/externalAudit")[0]?.citation).toBe(
      "applications/toy/servicedef/secas.xml:10",
    );
    for (const i of items)
      expect((i.op === "upsert_node" || i.op === "upsert_link") && i.evidence.length > 0).toBe(true);
  });
});

describe("checks", () => {
  it("holds a check per implemented service and permission service, in the order of the file", () => {
    expect(
      links("has_check")
        .filter((l) => keyOf(l.source) === "step:createToyOrder/invoke")
        .map((l) => [keyOf(l.target), l.attributes?.order]),
    ).toEqual([
      ["check:createToyOrder/invoke/implements-toyOrderInterface", 1],
      ["check:createToyOrder/invoke/permission-service-toyPermission", 2],
    ]);
    expect(node("check:createToyOrder/invoke/permission-service-toyPermission").attributes).toMatchObject({
      class: "toyPermission",
      kind: "permission-service",
      main_action: "CREATE",
      declared_in: "applications/toy/servicedef/services.xml",
      line: 9,
    });
    expect(node("check:createToyOrder/invoke/implements-toyOrderInterface").attributes).toMatchObject({
      class: "toyOrderInterface",
      kind: "implements",
      optional: false,
    });
  });

  it("reads the required permissions with their join type", () => {
    expect(nodes("check").map((n) => n.key)).toEqual([
      "check:createToyOrder/invoke/implements-toyOrderInterface",
      "check:createToyOrder/invoke/permission-service-toyPermission",
      "check:updateToyOrder/invoke/required-permission-TOY_ADMIN_UPDATE",
      "check:updateToyOrder/invoke/required-permission-TOY_ORDER_UPDATE",
    ]);
    expect(node("check:updateToyOrder/invoke/required-permission-TOY_ADMIN_UPDATE").attributes).toMatchObject({
      class: "TOY_ADMIN_UPDATE",
      permission: "TOY_ADMIN",
      action: "_UPDATE",
      join_type: "OR",
    });
    expect(scan.stats.checks).toEqual({ implements: 1, "permission-service": 1, "required-permission": 2 });
  });
});

describe("ECA rules", () => {
  it("holds an action per rule action whose trigger is the service, with its event, mode and conditions as text", () => {
    const rows = links("has_action").map((l) => [keyOf(l.source), keyOf(l.target), l.attributes?.order]);
    expect(rows.sort((a, b) => (a[2] as number) - (b[2] as number))).toEqual([
      ["step:createToyOrder/invoke", "action:createToyOrder/invoke/notifyToyOrder", 1],
      ["step:createToyOrder/invoke", "action:createToyOrder/invoke/externalAudit", 2],
    ]);
    expect(node("action:createToyOrder/invoke/notifyToyOrder").attributes).toEqual({
      class: "notifyToyOrder",
      operation: "notifyToyOrder",
      declared_in: "applications/toy/servicedef/secas.xml",
      line: 6,
      kind: "eca",
      event: "commit",
      component: "toy",
      mode: "async",
      conditions: "statusId equals TOY_OPEN",
    });
    expect(node("action:createToyOrder/invoke/externalAudit").attributes).toMatchObject({
      event: "return",
      mode: "sync",
      run_on_error: true,
      run_as_user: "system",
    });
    expect(node("action:createToyOrder/invoke/externalAudit").attributes).not.toHaveProperty("conditions");
  });

  it("writes a next_step from the trigger's step to the action service's step when both are in the graph", () => {
    expect(links("next_step").map((l) => [keyOf(l.source), keyOf(l.target), l.attributes])).toEqual([
      [
        "step:createToyOrder/invoke",
        "step:notifyToyOrder/invoke",
        { transactions: ["transaction:createToyOrder"], condition: "commit async when statusId equals TOY_OPEN" },
      ],
    ]);
    // externalAudit is defined nowhere in the graph: only the action's code names it.
    expect(scan.stats.eca).toMatchObject({ actions: 2, actionsInGraph: 1, actionsElsewhere: 1 });
  });

  it("counts a rule whose trigger is no service of the repository and writes nothing for it", () => {
    expect(scan.stats.eca).toMatchObject({ rules: 3, held: 2, otherGraph: 0, triggerUnknown: 1 });
    expect(nodes("action")).toHaveLength(2);
  });
});

describe("the code of the services", () => {
  const technical = (path: string) => `class:${path}#org.apache.ofbiz.toy.service::ToyServices`;

  it("links the Java class from the technical graph and keeps the method as attributes", () => {
    const l = link("code_implements", technical(JAVA), "transaction:createToyOrder") as UpsertLinkItem;
    expect(l.source).toEqual({ key: technical(JAVA), graph: TECHNICAL_GRAPH });
    expect(l.attributes).toEqual({
      class_name: "org.apache.ofbiz.toy.service.ToyServices",
      method: "createToyOrder",
      method_key: `method:${JAVA}#org.apache.ofbiz.toy.service::ToyServices::createToyOrder`,
    });
    expect(l.gap).toBeUndefined();
    expect(link("code_implements", technical(JAVA), "transaction:toyPermission")).toBeDefined();
  });

  it("links the class even when it has no method of the invoke name, and says so by the missing method_key", () => {
    const l = link("code_implements", technical(JAVA), "transaction:purgeToyOrder") as UpsertLinkItem;
    expect(l.attributes).toEqual({ class_name: "org.apache.ofbiz.toy.service.ToyServices", method: "purgeToyOrder" });
    expect(scan.stats.code).toMatchObject({
      "java class linked": 3,
      "java method found": 2,
      "java method not found": 1,
    });
  });

  it("declares a gap for a Java class that the repository does not hold", () => {
    const gap = "unresolved:class:org.apache.ofbiz.toy.service.MissingServices";
    expect(node(gap)).toMatchObject({ type: "unresolved_reference", gap: { reason: "unresolved_target" } });
    expect(node(gap).attributes).toMatchObject({ expected_kind: "class", occurrences: 1 });
    expect(link("code_implements", gap, "transaction:notifyToyOrder")?.gap?.reason).toBe("unresolved_target");
  });

  it("declares a gap for a Groovy script: unsupported_format when indexed as a file, unresolved_target when absent", () => {
    const indexed = `unresolved:other:${GROOVY}`;
    expect(link("code_implements", indexed, "transaction:updateToyOrder")?.gap?.reason).toBe("unsupported_format");
    expect(node(indexed).attributes).toMatchObject({ expected_kind: "other", name: GROOVY });
    const absent = "unresolved:other:applications/toy/src/main/groovy/org/apache/ofbiz/toy/Archive.groovy";
    expect(link("code_implements", absent, "transaction:archiveToyOrder")?.gap?.reason).toBe("unresolved_target");
    // The script is a file and code_implements links classes: its path stays on the service and on the link.
    expect(node("transaction:updateToyOrder").attributes?.script_file).toBe(GROOVY);
    expect(link("code_implements", indexed, "transaction:updateToyOrder")?.attributes).toMatchObject({
      script_file: GROOVY,
    });
    expect(node("transaction:archiveToyOrder").attributes?.script_file).toBe(
      "applications/toy/src/main/groovy/org/apache/ofbiz/toy/Archive.groovy",
    );
    expect(node("transaction:createToyOrder").attributes?.script_file).toBeUndefined();
    expect(scan.stats.code).toMatchObject({
      groovy_script_service: 1,
      "groovy script not in the technical graph": 1,
    });
  });

  it("writes no code link for entity-auto and group services, and counts them by engine", () => {
    expect(
      links("code_implements")
        .map((l) => keyOf(l.target))
        .sort(),
    ).toEqual([
      "transaction:archiveToyOrder",
      "transaction:createToyOrder",
      "transaction:notifyToyOrder",
      "transaction:purgeToyOrder",
      "transaction:toyPermission",
      "transaction:updateToyOrder",
    ]);
    expect(scan.stats.code).toMatchObject({ "no code link: engine entity-auto": 1, "no code link: engine group": 1 });
    expect(scan.stats.services.byEngine).toEqual({ java: 4, groovy: 2, "entity-auto": 1, group: 1 });
  });
});

describe("the header", () => {
  it("scopes the graph on the component application and the repository and says what is not read", () => {
    expect(header.graph).toBe("transaction_engine/ofbiz-toy");
    expect(header.ontology).toBe("transaction_engine@1.0.0");
    expect(header.scope).toEqual(["application:ofbiz-toy", "repository:ofbiz"]);
    expect(header.replace_scope).toBe("graph");
    expect(header.perimeter?.excludes?.some((e) => e.includes("Groovy"))).toBe(true);
    expect(header.title).toContain("8 services");
  });
});

describe("kernel validation", () => {
  it("passes the validation of transaction_engine@1.0.0 for every item and every endpoint", () => {
    const principal = toolPrincipal("demo-ofbiz-services", "transaction_engine/ofbiz-toy", [
      "application:ofbiz-toy",
      "repository:ofbiz",
    ]);
    const { errors, endpointErrors, missing } = checkDelta(header, items, principal, (ref) => {
      const type = ref.graph === TECHNICAL_GRAPH ? technicalType(ref.key) : null;
      return type === null ? null : { ontology: "technical", type };
    });
    expect(errors).toEqual([]);
    expect(endpointErrors).toEqual([]);
    expect(missing).toEqual([]);
  });

  it("is deterministic: the same codebase gives the same items", async () => {
    const again = await scanServices({
      codebase: TOY_ROOT,
      app: "ofbiz-toy",
      components: null,
      technical: toyTechnical(),
    });
    expect(buildItems(again, TECHNICAL_GRAPH, "kanopai-tx:test?rev=none").items).toEqual(items);
    expect(again.snapshot).toBe(scan.snapshot);
  });
});
