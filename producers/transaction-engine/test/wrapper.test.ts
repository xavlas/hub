// Profile v2 on the toy's wrapper-style graph (engine/wrapper/refund-transactions.xml): transactions hold a list of
// wrapper beans whose property holds the real step, checks are recognised by a class prefix, order comes from the
// dependency lists, flags become attributes and a step that runs a script is marked. Read with the toy's profile
// (fixtures/toy-webapp/tx-profile-wrapper.json), the whole delta is checked by the kernel.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MemoryTechnicalIndex } from "@kanopai/producer-data-access/hub";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkDelta, toolPrincipal } from "../../web-ui/test/kernel.ts";
import { TOY_ROOT, toyTechnical } from "../../web-ui/test/toy-technical.ts";
import { configFromEnv } from "../src/config.ts";
import { countLines, type ParseResult, parseToDelta } from "../src/pipeline.ts";
import { DEFAULT_PROFILE, kindOfClass, mergeProfile, ProfileError } from "../src/profile.ts";
import { scanCodebase } from "../src/scan.ts";

const FILE = "src/main/resources/engine/wrapper/refund-transactions.xml";
let dir: string;
let r: ParseResult;
let header: SubmissionHeader;
let items: DeltaItem[];

const nodes = (type?: string) =>
  items.filter(
    (i): i is UpsertNodeItem =>
      i.op === "upsert_node" &&
      (type === undefined || i.type === type) &&
      (i.attributes?.declared_in === FILE || i.type === "unresolved_reference"),
  );
const links = (type: string) => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link" && i.type === type);
const keyOf = (x: unknown) => (x as { key: string }).key;
const link = (type: string, source: string, target: string) =>
  links(type).find((l) => keyOf(l.source) === source && keyOf(l.target) === target);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "tx-wrapper-"));
  const c = configFromEnv({
    APP: "toyapp",
    CODEBASE: TOY_ROOT,
    ON_BEHALF_OF: "operator",
    TX_PROFILE: join(TOY_ROOT, "tx-profile-wrapper.json"),
  });
  r = await parseToDelta({ ...c, deltaFile: join(dir, "delta.ndjson"), technical: toyTechnical() });
  const lines = readFileSync(r.deltaFile, "utf8").trim().split("\n");
  header = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
  items = lines.slice(1).map((l) => JSON.parse(l) as DeltaItem);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the wrapper graph of the toy", () => {
  it("has transactions that count the wrappers as steps, and wrappers that are no node", () => {
    expect(nodes("transaction").map((n) => [n.key, n.attributes?.steps])).toEqual([
      ["transaction:closeRefundTransaction", 3],
      ["transaction:refundOrderTransaction", 4],
    ]);
    expect(r.stats.beans.wrappers).toBe(6);
    expect(nodes().some((n) => n.key.includes("Stage"))).toBe(false);
  });

  it("keys a step held inline by its transaction and its wrapper's key, a step held by reference by its bean id", () => {
    expect(nodes("step").map((n) => n.key)).toEqual([
      "step:closeRefundTransaction/ARCHIVE",
      "step:closeRefundTransaction/REVIEW",
      "step:notifyRefundStep",
      "step:refundOrderTransaction/CHECK_ORDER",
      "step:refundOrderTransaction/CREDIT_CUSTOMER",
      "step:refundOrderTransaction/RESTOCK",
    ]);
  });

  it("recognises the checks by their class prefix and keeps them under their step", () => {
    expect(nodes("check").map((n) => n.key)).toEqual([
      "check:closeRefundTransaction/REVIEW/VerifyRefundWindow",
      "check:refundOrderTransaction/CHECK_ORDER/VerifyOrderPaid",
      "check:refundOrderTransaction/CHECK_ORDER/VerifyRefundWindow",
    ]);
    expect(
      link(
        "has_check",
        "step:refundOrderTransaction/CHECK_ORDER",
        "check:refundOrderTransaction/CHECK_ORDER/VerifyRefundWindow",
      )?.attributes,
    ).toEqual({ order: 2 });
    expect(nodes("action").map((n) => n.key)).toEqual([
      "action:notifyRefundStep/NotifyCustomerAction",
      "action:refundOrderTransaction/CREDIT_CUSTOMER/CallBillingAction",
      "action:refundOrderTransaction/RESTOCK/SaveOrderAction",
    ]);
  });

  it("holds the steps in the order of the wrappers' list", () => {
    const rows = links("has_step")
      .filter((l) => /^transaction:(close|refund)/.test(keyOf(l.source)))
      .map((l) => [keyOf(l.source), keyOf(l.target), l.attributes?.order])
      .sort((a, b) => (`${a[0]}${String(a[2])}` < `${b[0]}${String(b[2])}` ? -1 : 1));
    expect(rows).toEqual([
      ["transaction:closeRefundTransaction", "step:closeRefundTransaction/REVIEW", 1],
      ["transaction:closeRefundTransaction", "step:notifyRefundStep", 2],
      ["transaction:closeRefundTransaction", "step:closeRefundTransaction/ARCHIVE", 3],
      ["transaction:refundOrderTransaction", "step:refundOrderTransaction/CHECK_ORDER", 1],
      ["transaction:refundOrderTransaction", "step:refundOrderTransaction/RESTOCK", 2],
      ["transaction:refundOrderTransaction", "step:refundOrderTransaction/CREDIT_CUSTOMER", 3],
      ["transaction:refundOrderTransaction", "step:notifyRefundStep", 4],
    ]);
  });

  it("gives next_step links from the dependency lists, per transaction, not from the list order", () => {
    const rows = links("next_step")
      .filter((l) => /Refund|refund/.test(keyOf(l.source)) && /Refund|refund/.test(keyOf(l.target)))
      .map((l) => [keyOf(l.source), keyOf(l.target), l.attributes?.transactions]);
    expect(rows).toEqual(
      expect.arrayContaining([
        [
          "step:refundOrderTransaction/CHECK_ORDER",
          "step:refundOrderTransaction/RESTOCK",
          ["transaction:refundOrderTransaction"],
        ],
        [
          "step:refundOrderTransaction/CHECK_ORDER",
          "step:refundOrderTransaction/CREDIT_CUSTOMER",
          ["transaction:refundOrderTransaction"],
        ],
        ["step:refundOrderTransaction/RESTOCK", "step:notifyRefundStep", ["transaction:refundOrderTransaction"]],
        [
          "step:refundOrderTransaction/CREDIT_CUSTOMER",
          "step:notifyRefundStep",
          ["transaction:refundOrderTransaction"],
        ],
        ["step:closeRefundTransaction/REVIEW", "step:notifyRefundStep", ["transaction:closeRefundTransaction"]],
        ["step:notifyRefundStep", "step:closeRefundTransaction/ARCHIVE", ["transaction:closeRefundTransaction"]],
      ]),
    );
    // CHECK_ORDER -> RESTOCK -> CREDIT_CUSTOMER (list order) is not a transition: RESTOCK and CREDIT_CUSTOMER are siblings.
    expect(
      link("next_step", "step:refundOrderTransaction/RESTOCK", "step:refundOrderTransaction/CREDIT_CUSTOMER"),
    ).toBeUndefined();
    expect(rows).toHaveLength(6);
  });

  it("carries the wrapper's key and flags and the script marker as attributes of the step", () => {
    const attrs = (key: string) => nodes("step").find((n) => n.key === key)?.attributes;
    expect(attrs("step:refundOrderTransaction/CHECK_ORDER")).toMatchObject({
      wrapper_key: "CHECK_ORDER",
      optional: false,
      audited: true,
      class: "com.toyapp.engine.Step",
      name: "Check the order",
    });
    expect(attrs("step:refundOrderTransaction/CHECK_ORDER")).not.toHaveProperty("script");
    expect(attrs("step:refundOrderTransaction/CREDIT_CUSTOMER")).toMatchObject({
      wrapper_key: "CREDIT_CUSTOMER",
      optional: true,
      audited: true,
      script: true,
    });
    expect(attrs("step:refundOrderTransaction/RESTOCK")).not.toHaveProperty("script");
    // A step held by reference by two transactions takes the flags of the first wrapper that holds it.
    expect(attrs("step:notifyRefundStep")).toMatchObject({ wrapper_key: "NOTIFY", optional: false, audited: false });
  });

  it("reads an item without the wrapper's property as a direct step, counted, with its own flags", () => {
    expect(r.stats.beans.direct_steps).toBe(1);
    const archive = nodes("step").find((n) => n.key === "step:closeRefundTransaction/ARCHIVE");
    expect(archive?.attributes).toMatchObject({ optional: true, name: "Archive the refund" });
    expect(archive?.attributes).not.toHaveProperty("wrapper_key");
    expect(countLines(r).join("\n")).toContain("1 direct steps");
  });

  it("leaves a class absent from the code as a declared gap", () => {
    expect(nodes("unresolved_reference").map((n) => n.key)).toEqual(
      expect.arrayContaining([
        "unresolved:class:com.toyapp.engine.checks.VerifyOrderPaid",
        "unresolved:class:com.toyapp.engine.checks.VerifyRefundWindow",
      ]),
    );
  });

  it("passes the kernel's validation of transaction_engine@1.0.0", () => {
    const principal = toolPrincipal("transaction-engine", "transaction_engine/toyapp", [
      "application:toyapp",
      "repository:toyapp",
    ]);
    const { errors, endpointErrors, missing } = checkDelta(header, items, principal);
    expect(errors).toEqual([]);
    expect(endpointErrors).toEqual([]);
    expect(missing).toEqual([]);
  });
});

describe("planned actions of the toy", () => {
  const REGISTRY = "src/main/resources/engine/planned/planned-actions.xml";
  const planned = () =>
    items.filter((i): i is UpsertNodeItem => i.op === "upsert_node" && i.attributes?.declared_in === REGISTRY);

  it("reads the registry map into planned actions under a synthetic step of a synthetic transaction", () => {
    expect(planned().map((n) => [n.type, n.key])).toEqual([
      ["action", "action:planned-actions/planned/ARCHIVE_ORDER"],
      ["action", "action:planned-actions/planned/PURGE_CART"],
      ["action", "action:planned-actions/planned/SEND_RECEIPT"],
      ["step", "step:planned-actions/planned"],
      ["transaction", "transaction:planned-actions"],
    ]);
    expect(planned()[0]?.attributes).toMatchObject({
      kind: "planned",
      code: "ARCHIVE_ORDER",
      class: "com.toyapp.engine.planned.ArchiveOrderJob",
      declared_in: REGISTRY,
      line: 10,
    });
    expect(r.stats.beans.planned_actions).toBe(3);
    expect(countLines(r).join("\n")).toContain("3 planned actions");
    expect(link("has_step", "transaction:planned-actions", "step:planned-actions/planned")).toBeDefined();
    expect(
      links("has_action")
        .filter((l) => keyOf(l.source) === "step:planned-actions/planned")
        .map((l) => [keyOf(l.target), l.attributes?.order]),
    ).toEqual([
      ["action:planned-actions/planned/ARCHIVE_ORDER", 1],
      ["action:planned-actions/planned/PURGE_CART", 2],
      ["action:planned-actions/planned/SEND_RECEIPT", 3],
    ]);
  });

  it("links each planned action to the technical class that implements it", () => {
    const rows = links("code_implements")
      .filter((l) => keyOf(l.target).startsWith("action:planned-actions/"))
      .map((l) => [keyOf(l.source), (l.source as { graph?: string }).graph, keyOf(l.target)]);
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(row[0]).toMatch(/^class:src\/main\/java\/com\/toyapp\/engine\/planned\/\w+Job\.java#/);
      expect(row[1]).toBe("technical/toyapp");
    }
  });
});

describe("profile v2", () => {
  it("names a kind by class prefix, and refuses a wrapper without its list and property", () => {
    const p = mergeProfile({ check: { class_prefixes: ["Verify"] } });
    expect(kindOfClass(p, "a.b.VerifyStock")).toBe("check");
    expect(kindOfClass(p, "a.b.StockVerifier")).toBeNull();
    expect(kindOfClass(DEFAULT_PROFILE, "a.b.VerifyStock")).toBeNull();
    expect(mergeProfile({ wrapper: { list: "stages", property: "step" } }).wrapper).toEqual({
      list: "stages",
      property: "step",
      key_property: "key",
      dependencies_property: null,
      flag_properties: [],
    });
    expect(DEFAULT_PROFILE.wrapper).toBeNull();
    expect(mergeProfile({ wrapper: null }).wrapper).toBeNull();
    expect(() => mergeProfile({ wrapper: { list: "stages" } })).toThrow(ProfileError);
    expect(() => mergeProfile({ wrapper: { list: "stages", property: "step", unknown: 1 } })).toThrow(ProfileError);
    expect(() => mergeProfile({ transition_lists: "deps" })).toThrow(ProfileError);
  });

  it("reads planned_actions, refuses one without a file or with an unknown field", () => {
    expect(DEFAULT_PROFILE.planned_actions).toBeNull();
    expect(mergeProfile({ planned_actions: { file: "conf/registry.xml" } }).planned_actions).toEqual({
      file: "conf/registry.xml",
      map_property: null,
      class_prefixes: [],
    });
    expect(
      mergeProfile({ planned_actions: { file: "a.xml", map_property: "actions", class_prefixes: ["Do"] } })
        .planned_actions,
    ).toEqual({ file: "a.xml", map_property: "actions", class_prefixes: ["Do"] });
    expect(mergeProfile({ planned_actions: null }).planned_actions).toBeNull();
    expect(() => mergeProfile({ planned_actions: { map_property: "x" } })).toThrow(ProfileError);
    expect(() => mergeProfile({ planned_actions: { file: "a.xml", other: 1 } })).toThrow(ProfileError);
  });
});

describe("profile v2 on small inputs", () => {
  let tmp: string;
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("reads transition lists of plain steps, class prefixes alone, and a script class", async () => {
    tmp = mkdtempSync(join(tmpdir(), "tx-v2-"));
    mkdirSync(join(tmp, "conf"));
    writeFileSync(
      join(tmp, "conf", "flows.xml"),
      [
        "<beans>",
        '  <bean id="payFlow" class="eng.PayTransaction"><property name="steps"><list>',
        '    <ref bean="load"/><ref bean="pay"/><ref bean="mail"/></list></property></bean>',
        '  <bean id="load" class="eng.PlainStep"/>',
        '  <bean id="pay" class="eng.PlainStep"><property name="after" value="load"/>',
        '    <property name="checks"><list><ref bean="VerifyFunds"/></list></property></bean>',
        '  <bean id="mail" class="eng.PlainStep"><property name="after"><list><ref bean="pay"/><value>nowhere</value></list></property>',
        '    <property name="actions"><list><bean class="eng.GroovyRunner"/></list></property></bean>',
        '  <bean id="VerifyFunds" class="eng.VerifyFunds"/>',
        '  <bean id="VerifyLooseEnd" class="eng.VerifyLooseEnd"/>',
        "</beans>",
      ].join("\n"),
    );
    const res = await scanCodebase({
      codebase: tmp,
      exclude: [],
      profile: mergeProfile({ check: { class_prefixes: ["Verify"] }, transition_lists: ["after"] }),
      technical: new MemoryTechnicalIndex("technical/x", {}),
    });
    // VerifyLooseEnd is in no list: the prefix alone makes it a check.
    expect(res.nodes.map((n) => n.key).sort()).toEqual([
      "action:mail/GroovyRunner",
      "check:VerifyFunds",
      "check:VerifyLooseEnd",
      "step:load",
      "step:mail",
      "step:pay",
      "transaction:payFlow",
    ]);
    expect(res.nodes.find((n) => n.key === "step:mail")?.extra).toEqual({ script: true });
    const next = res.findings
      .filter((f) => f.type === "next_step")
      .map((f) => [(f.source as { key: string }).key, (f.target as { key: string }).key]);
    expect(next).toEqual(
      expect.arrayContaining([
        ["step:load", "step:pay"],
        ["step:pay", "step:mail"],
      ]),
    );
    expect(res.stats.ignored.transition_to_an_unknown_step).toBe(1);
  });
});

describe("direct steps and planned actions on small inputs", () => {
  let tmp: string;
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("reads a direct step by reference, and a registry map held by a bean property with beans and references", async () => {
    tmp = mkdtempSync(join(tmpdir(), "tx-direct-"));
    mkdirSync(join(tmp, "conf"));
    writeFileSync(
      join(tmp, "conf", "flows.xml"),
      [
        "<beans>",
        '  <bean id="payFlow" class="eng.PayTransaction"><property name="stages"><list>',
        '    <bean class="eng.Stage"><property name="key" value="LOAD"/><property name="step"><bean class="eng.LoadStep"/></property></bean>',
        '    <ref bean="payStep"/>',
        '    <bean class="eng.PlainStep"><property name="name" value="Mail"/></bean>',
        "  </list></property></bean>",
        '  <bean id="payStep" class="eng.PayStep"><property name="dependsOn"><list><value>LOAD</value></list></property></bean>',
        "</beans>",
      ].join("\n"),
    );
    writeFileSync(
      join(tmp, "conf", "registry.xml"),
      [
        "<beans>",
        '  <bean id="jobs" class="eng.Registry">',
        '    <property name="other"><map><entry key="X" value="eng.XJob"/></map></property>',
        '    <property name="jobs"><map>',
        '      <entry key="A" value="eng.AJob"/>',
        '      <entry key="B"><bean class="eng.BJob"/></entry>',
        '      <entry key="C" value-ref="cJob"/>',
        '      <entry key="D"><value>eng.Other</value></entry>',
        "      <entry><value>eng.NoKey</value></entry>",
        '      <entry key="A" value="eng.AJob"/>',
        "    </map></property>",
        "  </bean>",
        '  <bean id="cJob" class="eng.CJob"/>',
        "</beans>",
      ].join("\n"),
    );
    const res = await scanCodebase({
      codebase: tmp,
      exclude: [],
      profile: mergeProfile({
        wrapper: { list: "stages", property: "step", dependencies_property: "dependsOn" },
        planned_actions: { file: "conf/registry.xml", map_property: "jobs", class_prefixes: ["A", "B", "C"] },
      }),
      technical: new MemoryTechnicalIndex("technical/x", {}),
    });
    expect(res.stats.beans.direct_steps).toBe(2);
    expect(
      res.nodes
        .filter((n) => n.kind === "step")
        .map((n) => n.key)
        .sort(),
    ).toEqual(["step:payFlow/LOAD", "step:payFlow/Mail", "step:payStep", "step:planned-actions/planned"]);
    expect(res.nodes.filter((n) => n.kind === "transaction").find((n) => n.key === "transaction:payFlow")?.steps).toBe(
      3,
    );
    // The reference's dependency on LOAD is read from the step itself, once.
    expect(
      res.findings.filter((f) => f.type === "next_step" && (f.target as { key: string }).key === "step:payStep"),
    ).toHaveLength(1);
    expect(res.nodes.filter((n) => n.extra.kind === "planned").map((n) => [n.key, n.className])).toEqual([
      ["action:planned-actions/planned/A", "eng.AJob"],
      ["action:planned-actions/planned/B", "eng.BJob"],
      ["action:planned-actions/planned/C", "eng.CJob"],
      ["action:planned-actions/planned/A~1", "eng.AJob"],
    ]);
    expect(res.stats.ignored.planned_action_class_without_prefix).toBe(1);
    expect(res.stats.ignored.planned_action_without_code_or_class).toBe(1);
    // Without a map_property, the first map of the file is read; a missing file is counted, not fatal.
    const first = await scanCodebase({
      codebase: tmp,
      exclude: [],
      profile: mergeProfile({ planned_actions: { file: "conf/registry.xml" } }),
      technical: new MemoryTechnicalIndex("technical/x", {}),
    });
    expect(first.nodes.filter((n) => n.extra.kind === "planned").map((n) => n.extra.code)).toEqual(["X"]);
    // A map_property is also the id of a standalone util:map, even when it is not the first map of the file.
    writeFileSync(
      join(tmp, "conf", "standalone.xml"),
      [
        "<beans>",
        '  <util:map id="first"><entry key="F" value="eng.FJob"/></util:map>',
        '  <util:map id="second"><entry key="S" value="eng.SJob"/></util:map>',
        "</beans>",
      ].join("\n"),
    );
    const standalone = (map: string | null) =>
      scanCodebase({
        codebase: tmp,
        exclude: [],
        profile: mergeProfile({
          planned_actions: {
            file: "conf/standalone.xml",
            ...(map === null ? {} : { map_property: map }),
            class_prefixes: [],
          },
        }),
        technical: new MemoryTechnicalIndex("technical/x", {}),
      }).then((r) => r.nodes.filter((n) => n.extra.kind === "planned").map((n) => n.extra.code));
    expect(await standalone("second")).toEqual(["S"]);
    expect(await standalone(null)).toEqual(["F"]);
    expect(await standalone("absent")).toEqual([]);
    const gone = await scanCodebase({
      codebase: tmp,
      exclude: [],
      profile: mergeProfile({ planned_actions: { file: "conf/none.xml" } }),
      technical: new MemoryTechnicalIndex("technical/x", {}),
    });
    expect(gone.stats.ignored.planned_actions_file_unreadable).toBe(1);
  });
});
