// The writer of one journey on the toy (docs/examples/journey-create-order.json, the order creation of fixtures/toy-webapp):
// two pure deltas that pass the kernel's item validation against functional@1.1.0 and process@1.2.0, bounded to the
// process, citing only symbols and columns the toy has; the rule key found again on the method at a second pass; an
// element another writer holds left alone; the graph of functional@1.0.0; a method the technical graph lacks.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeltaItem, Principal, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { catalogFromFiles, validateHeader, validateItem } from "../../../server/src/ontology/index.ts";
import { checkProcessDelta } from "../../process/src/checks.ts";
import { toyTechnicalFiles } from "../../web-ui/test/toy-technical.ts";
import {
  buildJourney,
  type HubFacts,
  type Journey,
  JourneyError,
  linkId,
  methodScope,
  norm,
  parseJourney,
  readJourney,
  ruleKey,
} from "../src/journey.ts";

const CATALOG = fileURLToPath(new URL("../../../catalog/", import.meta.url));
const FIXTURE = fileURLToPath(new URL("../../../docs/examples/journey-create-order.json", import.meta.url));
const SCHEMA = fileURLToPath(new URL("../../../fixtures/toy-webapp/db/schema.sql", import.meta.url));

const catalog = catalogFromFiles(
  readdirSync(CATALOG).flatMap((dir) =>
    readdirSync(join(CATALOG, dir))
      .filter((f) => f.endsWith(".yaml"))
      .map((f) => ({ file: join(CATALOG, dir, f), text: readFileSync(join(CATALOG, dir, f), "utf8") })),
  ),
);

/** The analysis agent of the field principals: it may declare code, and writes functional/* and process/*. */
const AGENT: Principal = {
  id: "agent",
  kind: "tool",
  team: "platform",
  roles: [],
  evidence_families: ["inference", "document", "code", "configuration", "contract"],
  write: { graphs: ["functional/*", "process/*"], anchors: ["*"] },
  acts_for: ["operator"],
};

const AMOUNT =
  "method:src/main/java/com/toyapp/engine/checks/AmountPositiveCheck.java#com.toyapp.engine.checks::AmountPositiveCheck::verify";
const AMOUNT_RULE = "rule:amountpositivecheck-verify:the-amount-of-an-order-is-strictly-positive";
const P = "create-an-order";

const journey = () => readJourney(FIXTURE);

function facts(j: Journey, over: Partial<HubFacts> = {}): HubFacts {
  return {
    functionalVersion: null,
    processVersion: null,
    methods: new Map(j.rules.map((r) => [r.method, []])),
    writers: new Map(),
    processKeys: [],
    ...over,
  };
}

function errorsOf(items: DeltaItem[], ontology: string, version: string, graphId: string) {
  const o = catalog.get(ontology, version);
  return items.flatMap(
    (item, index) =>
      validateItem(item, {
        ontology: o,
        catalog,
        graphId,
        seq: 0,
        index,
        evidenceCatalog: {},
        principal: AGENT,
        importing: false,
      }).errors,
  );
}

const nodes = (items: DeltaItem[]) => items.filter((i): i is UpsertNodeItem => i.op === "upsert_node");
const links = (items: DeltaItem[]) => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link");
const keyOf = (r: unknown) => (r as { key: string }).key;
const graphOf = (r: unknown) => (r as { graph?: string }).graph;

describe("the journey description", () => {
  it("reads the toy's order creation", () => {
    const j = journey();
    expect([j.application, j.process, j.pass, j.lanes.length, j.steps.length, j.rules.length]).toEqual([
      "toyapp",
      P,
      1,
      2,
      6,
      3,
    ]);
    expect([j.technical_graph, j.functional_graph, j.process_graph]).toEqual([
      "technical/toyapp",
      "functional/toyapp",
      "process/toyapp",
    ]);
    expect(j.steps.find((s) => s.id === "order-valid")?.next).toEqual([
      { to: "order-created", condition: "every check passes" },
      { to: "order-refused", condition: "a check fails", default: true },
    ]);
  });

  it("refuses a description that does not hold, naming the field", () => {
    type Item = Record<string, unknown>;
    interface Raw {
      process: string;
      steps: Item[];
      rules: Item[];
    }
    const broken = (f: (o: Raw, step: (i: number) => Item, rule: (i: number) => Item) => void) => {
      const o = JSON.parse(readFileSync(FIXTURE, "utf8")) as Raw;
      f(
        o,
        (i) => o.steps[i] as Item,
        (i) => o.rules[i] as Item,
      );
      return () => parseJourney(o);
    };
    expect(broken((_, step) => (step(1).lane = "nobody"))).toThrow(/steps\[1\]\.lane nobody/);
    expect(broken((_, step) => (step(0).next = ["nowhere"]))).toThrow(/next nowhere is not a step/);
    expect(broken((_, __, rule) => (rule(0).citation = "AmountPositiveCheck.java"))).toThrow(/rules\[0\]\.citation/);
    expect(broken((_, __, rule) => delete rule(1).effect)).toThrow(/rules\[1\]\.effect/);
    expect(broken((_, __, rule) => (rule(2).steps = ["ghost"]))).toThrow(/rules\[2\]\.steps: ghost/);
    expect(broken((o) => (o.process = "Create an order"))).toThrow(/journey\.process/);
    expect(broken((o, step) => o.steps.push({ ...step(1) }))).toThrow(/used twice/);
    expect(() => readJourney("/nonexistent/journey.json")).toThrow(JourneyError);
  });

  it("gives a rule a key from its method and its title", () => {
    expect(methodScope(AMOUNT)).toBe("AmountPositiveCheck.verify");
    expect(methodScope("class:src/A.java#com.x::A")).toBe("A");
    expect(methodScope("method:src/A.java#com.x::A::run~1")).toBe("A.run");
    expect(norm("Écrire l'ordre, vite !")).toBe("ecrire-l-ordre-vite");
    expect(ruleKey("AmountPositiveCheck.verify", "The amount of an order is strictly positive")).toBe(AMOUNT_RULE);
  });
});

describe("the two deltas of a first pass on an empty hub", () => {
  const j = journey();
  const out = buildJourney(j, facts(j));
  const f = out.functional;
  const p = out.process;

  it("are pure deltas of new graphs, scoped to the application, without a remove", () => {
    expect(f.header).toMatchObject({
      graph: "functional/toyapp",
      ontology: "functional@1.1.0",
      scope: ["application:toyapp"],
      tool: { name: "kanopai-journey", version: "0.1.0", run_id: `${P}-pass-1` },
    });
    expect(p.header).toMatchObject({
      graph: "process/toyapp",
      ontology: "process@1.2.0",
      scope: ["application:toyapp"],
    });
    for (const d of [f, p]) {
      expect(d.header.replace_scope).toBeUndefined();
      expect(d.items.some((i) => i.op === "remove")).toBe(false);
    }
  });

  it("pass the kernel's validation of functional@1.1.0 and process@1.2.0", () => {
    expect(validateHeader(f.header, catalog, AGENT)).toEqual([]);
    expect(validateHeader(p.header, catalog, AGENT)).toEqual([]);
    expect(errorsOf(f.items, "functional", "1.1.0", f.header.graph)).toEqual([]);
    expect(errorsOf(p.items, "process", "1.2.0", p.header.graph)).toEqual([]);
  });

  it("pass the checks of process submit, on a new graph and on one that exists", () => {
    expect(checkProcessDelta(p, { language: "en" }).errors).toEqual([]);
    const second = buildJourney(j, facts(j, { functionalVersion: "1.1.0", processVersion: "1.2.0" })).process;
    expect(checkProcessDelta(second, { language: "en" }).errors).toEqual([]);
  });

  it("write each rule with its condition, its effect and code evidence on the method", () => {
    const rules = nodes(f.items).filter((n) => n.type === "business_rule");
    expect(rules.map((r) => r.key)).toEqual([
      AMOUNT_RULE,
      "rule:customeractivecheck-verify:the-customer-of-an-order-is-active",
      "rule:creditlimitcheck-verify:a-credit-limit-is-set",
    ]);
    expect(rules[0]?.attributes).toEqual({
      title: "The amount of an order is strictly positive",
      scope: "AmountPositiveCheck.verify",
      module: "Orders",
      condition: "the order amount is zero or negative",
      effect: "the order is refused with the message order.amount.positive",
    });
    expect(rules[0]?.evidence).toEqual([
      {
        family: "code",
        target: { element: { key: AMOUNT, graph: "technical/toyapp" } },
        citation: "src/main/java/com/toyapp/engine/checks/AmountPositiveCheck.java:14",
      },
    ]);
    // rules_are_realized of functional@1.1.0: every rule has an incoming code_implements link.
    for (const r of rules)
      expect(links(f.items).some((l) => l.type === "code_implements" && keyOf(l.target) === r.key)).toBe(true);
    expect(
      links(f.items)
        .filter((l) => l.type === "uses_data")
        .map((l) => keyOf(l.target)),
    ).toEqual(["column:ORDERS.AMOUNT", "column:CUSTOMER.IS_ACTIVE"]);
  });

  it("cite only the toy's symbols and columns, and the lines of their conditions", () => {
    const files = toyTechnicalFiles();
    const symbols = new Map(Object.values(files).flatMap((x) => x.symbols.map((s) => [s.key, s] as const)));
    const columns = new Set(
      [...readFileSync(SCHEMA, "utf8").matchAll(/CREATE TABLE (\w+) \(([^;]*?)\);/g)].flatMap(([, t, body]) =>
        [...(body as string).matchAll(/^\s{2}(\w+)\s+(?:VARCHAR2|CHAR|NUMBER)/gm)].map((m) => `column:${t}.${m[1]}`),
      ),
    );
    for (const l of links([...f.items, ...p.items])) {
      for (const ref of [l.source, l.target]) {
        if (graphOf(ref) === "technical/toyapp") expect(symbols.has(keyOf(ref)), keyOf(ref)).toBe(true);
        if (graphOf(ref) === "database/toyapp" && keyOf(ref).startsWith("column:"))
          expect(columns.has(keyOf(ref)), keyOf(ref)).toBe(true);
      }
    }
    for (const r of j.rules) {
      const s = symbols.get(r.method);
      const line = Number(r.citation.split(":").at(-1));
      expect(line).toBeGreaterThanOrEqual(s?.startLine ?? Infinity);
      expect(line).toBeLessThanOrEqual(s?.endLine ?? -1);
    }
  });

  it("stay inside the one process", () => {
    const inProcess = (k: string) => k === `process:${P}` || k.includes(`:${P}/`);
    for (const n of nodes(p.items)) expect(inProcess(n.key), n.key).toBe(true);
    for (const l of links(p.items))
      expect(inProcess(keyOf(l.source)) || inProcess(keyOf(l.target)), `${l.type} ${keyOf(l.source)}`).toBe(true);
    const count = (t: string) => nodes(p.items).filter((n) => n.type === t).length;
    expect([count("process"), count("lane"), count("task"), count("gateway"), count("event")]).toEqual([1, 2, 2, 1, 3]);
  });

  it("tie the rules to the steps: a task is realized by its rule, the gateway is implemented by the checks", () => {
    const into = (key: string) =>
      links(p.items)
        .filter((l) => keyOf(l.target) === key)
        .map((l) => `${l.type} ${graphOf(l.source) ?? ""}::${keyOf(l.source)}`);
    expect(into(`gateway:${P}/order-valid`).filter((x) => x.startsWith("implemented_by"))).toEqual([
      `implemented_by technical/toyapp::${AMOUNT}`,
      "implemented_by technical/toyapp::method:src/main/java/com/toyapp/engine/checks/CustomerActiveCheck.java#com.toyapp.engine.checks::CustomerActiveCheck::verify",
      "implemented_by technical/toyapp::method:src/main/java/com/toyapp/engine/checks/CreditLimitCheck.java#com.toyapp.engine.checks::CreditLimitCheck::verify",
    ]);
    expect(into(`task:${P}/save-the-order`)).toEqual([
      "sequence_flow ::task:create-an-order/fill-the-order-form",
      "lane_member ::lane:create-an-order/toyapp",
      "ui_realizes web_ui/toyapp::entry_point:ANY:/order.do?task=save",
      "implemented_by technical/toyapp::method:src/main/java/com/toyapp/web/OrderServlet.java#com.toyapp.web::OrderServlet::save",
      "engine_realizes transaction_engine/toyapp::transaction:createOrderTransaction",
      "realizes functional/toyapp::rule:creditlimitcheck-verify:a-credit-limit-is-set",
    ]);
    const handler = links(p.items).find(
      (l) => l.type === "implemented_by" && keyOf(l.target) === `task:${P}/save-the-order`,
    );
    expect(handler?.evidence[0]).toMatchObject({
      family: "code",
      citation: "src/main/java/com/toyapp/web/OrderServlet.java:56",
    });
  });

  it("reports what it wrote", () => {
    expect(out.report[0]).toBe(
      `journey ${P} (pass 1): 6 steps in 2 lanes, 3 rules: 3 new, 0 found on their method, 0 given`,
    );
  });
});

describe("a second pass", () => {
  const j = journey();
  const existing = (over: Partial<{ key: string; title: string; line: number }> = {}) =>
    new Map(
      j.rules.map((r) => [
        r.method,
        r.method === AMOUNT
          ? [
              {
                key: over.key ?? "rule:amountpositivecheck-verify:positive-amount",
                title: over.title ?? "Positive amount",
                path: "src/main/java/com/toyapp/engine/checks/AmountPositiveCheck.java",
                line: over.line ?? 14,
                tool: "kanopai-journey",
              },
            ]
          : [],
      ]),
    );

  it("finds the rule again on its method at the same line, whatever its new title", () => {
    const out = buildJourney(j, facts(j, { functionalVersion: "1.1.0", processVersion: "1.2.0", methods: existing() }));
    const rules = nodes(out.functional.items)
      .filter((n) => n.type === "business_rule")
      .map((n) => n.key);
    expect(rules).toContain("rule:amountpositivecheck-verify:positive-amount");
    expect(rules).not.toContain(AMOUNT_RULE);
    expect(out.functional.header.scope).toBeUndefined();
    expect(out.functional.header.perimeter).toBeUndefined();
    expect(out.report).toContain(
      '  same rule: "The amount of an order is strictly positive" -> rule:amountpositivecheck-verify:positive-amount (same line on AmountPositiveCheck.verify)',
    );
  });

  it("finds it by its title at another line, and only reports a near rule with another title", () => {
    const byTitle = buildJourney(
      j,
      facts(j, {
        methods: existing({ key: AMOUNT_RULE, title: "The amount of an order is strictly positive", line: 15 }),
      }),
    );
    expect(byTitle.report[0]).toContain("2 new, 1 found on their method");
    const near = buildJourney(j, facts(j, { methods: existing({ line: 17 }) }));
    expect(nodes(near.functional.items).map((n) => n.key)).toContain(AMOUNT_RULE);
    expect(near.report.some((l) => l.includes("check:") && l.includes("at line 17"))).toBe(true);
  });

  it("refuses two rules of the description that are one rule", () => {
    const o = JSON.parse(readFileSync(FIXTURE, "utf8"));
    o.rules.push({ ...o.rules[0], title: "Amount above zero" });
    const twin = parseJourney(o);
    expect(() => buildJourney(twin, facts(twin, { methods: existing() }))).toThrow(/resolve to the same rule/);
  });

  it("never restates an element another writer holds, but still links to it", () => {
    const writers = new Map<string, string | null>([
      [`functional/toyapp::${AMOUNT_RULE}`, "kanopai-functional"],
      [`process/toyapp::task:${P}/fill-the-order-form`, null],
      [
        linkId(
          "ui_realizes",
          "web_ui/toyapp::entry_point:ANY:/order.do?task=save",
          `process/toyapp::task:${P}/save-the-order`,
        ),
        "kanopai-resolve",
      ],
    ]);
    const out = buildJourney(j, facts(j, { functionalVersion: "1.1.0", processVersion: "1.2.0", writers }));
    expect(nodes(out.functional.items).map((n) => n.key)).not.toContain(AMOUNT_RULE);
    expect(
      links(out.functional.items).some((l) => l.type === "code_implements" && keyOf(l.target) === AMOUNT_RULE),
    ).toBe(true);
    expect(links(out.functional.items).some((l) => l.type === "uses_data" && keyOf(l.source) === AMOUNT_RULE)).toBe(
      false,
    );
    expect(nodes(out.process.items).map((n) => n.key)).not.toContain(`task:${P}/fill-the-order-form`);
    expect(
      links(out.process.items).some((l) => l.type === "ui_realizes" && keyOf(l.target) === `task:${P}/save-the-order`),
    ).toBe(false);
    expect(out.report).toContain(
      `  not restated, another writer: functional/toyapp::${AMOUNT_RULE} (written by kanopai-functional)`,
    );
    expect(out.report).toContain(
      `  not restated, another writer: process/toyapp::task:${P}/fill-the-order-form (written by a person)`,
    );
  });

  it("reports the elements of the process the description no longer has, and removes none", () => {
    const out = buildJourney(
      j,
      facts(j, { processVersion: "1.2.0", processKeys: [`task:${P}/old-step`, `task:${P}/save-the-order`] }),
    );
    expect(out.report.filter((l) => l.includes("stale"))).toEqual([
      `  stale: task:${P}/old-step is in the hub and not in the description (not removed: remove it in a delta if it is gone)`,
    ]);
    expect(out.process.items.some((i) => i.op === "remove")).toBe(false);
  });
});

describe("the graphs the hub already has", () => {
  const j = journey();

  it("keeps a functional graph of 1.0.0 valid, without condition and effect, and says how to keep them", () => {
    const out = buildJourney(j, facts(j, { functionalVersion: "1.0.0" }));
    expect(out.functional.header.ontology).toBe("functional@1.0.0");
    expect(errorsOf(out.functional.items, "functional", "1.0.0", "functional/toyapp")).toEqual([]);
    expect(nodes(out.functional.items).some((n) => n.attributes?.condition !== undefined)).toBe(false);
    expect(out.report.some((l) => l.startsWith("warning: functional/toyapp is at functional@1.0.0"))).toBe(true);
  });

  it("declares a gap when the technical graph lacks the method, in both graphs", () => {
    const methods = new Map(j.rules.map((r) => [r.method, r.method === AMOUNT ? null : []]));
    const out = buildJourney(j, facts(j, { methods }));
    expect(errorsOf(out.functional.items, "functional", "1.1.0", "functional/toyapp")).toEqual([]);
    expect(errorsOf(out.process.items, "process", "1.2.0", "process/toyapp")).toEqual([]);
    const gap = nodes(out.functional.items).find((n) => n.type === "unresolved_reference");
    expect(gap).toMatchObject({
      key: "unresolved:method:AmountPositiveCheck.verify",
      gap: { reason: "unresolved_target" },
      attributes: { expected_kind: "method", searched_graphs: ["technical/toyapp"] },
    });
    const impl = links(out.functional.items).find(
      (l) => keyOf(l.target) === AMOUNT_RULE && l.type === "code_implements",
    );
    expect(impl).toMatchObject({
      source: { key: "unresolved:method:AmountPositiveCheck.verify" },
      gap: { reason: "unresolved_target" },
    });
    expect(nodes(out.functional.items).find((n) => n.key === AMOUNT_RULE)?.evidence[0]).toMatchObject({
      family: "inference",
    });
    expect(
      links(out.process.items).find(
        (l) => l.type === "implemented_by" && keyOf(l.source) === "unresolved:method:AmountPositiveCheck.verify",
      ),
    ).toMatchObject({ gap: { reason: "unresolved_target" } });
    expect(out.report.some((l) => l.startsWith("  gap: method"))).toBe(true);
  });
});
