// The whole parse on the toy fixture: the transactions, steps, checks and actions of its two Spring XML files, the
// classes behind them, the Java that runs them, the gaps, and the delta checked by the kernel.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DeltaItem, SubmissionHeader, UpsertLinkItem, UpsertNodeItem } from "@kanopai/server/contract";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkDelta, toolPrincipal } from "../../web-ui/test/kernel.ts";
import { TOY_ROOT, TOY_TECHNICAL_GRAPH, toyTechnical } from "../../web-ui/test/toy-technical.ts";
import { configFromEnv } from "../src/config.ts";
import { type ParseResult, parseToDelta } from "../src/pipeline.ts";

let dir: string;
let r: ParseResult;
let header: SubmissionHeader;
let items: DeltaItem[];

const J = "src/main/java/com/toyapp";
const nodes = (type?: string) =>
  items.filter((i): i is UpsertNodeItem => i.op === "upsert_node" && (type === undefined || i.type === type));
const links = (type: string) => items.filter((i): i is UpsertLinkItem => i.op === "upsert_link" && i.type === type);
const keyOf = (r: unknown) => (r as { key: string }).key;
const link = (type: string, source: string, target: string) =>
  links(type).find((l) => keyOf(l.source) === source && keyOf(l.target) === target);

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "tx-scan-"));
  const c = configFromEnv({
    APP: "toyapp",
    CODEBASE: TOY_ROOT,
    ON_BEHALF_OF: "operator",
    // The wrapper-style graph is read by wrapper.test.ts with its own profile.
    EXCLUDE_DIRS: "node_modules,target,build,dist,.git,.codegraph,src/main/resources/engine/wrapper",
  });
  r = await parseToDelta({ ...c, deltaFile: join(dir, "delta.ndjson"), technical: toyTechnical() });
  const lines = readFileSync(r.deltaFile, "utf8").trim().split("\n");
  header = (JSON.parse(lines[0] as string) as { header: SubmissionHeader }).header;
  items = lines.slice(1).map((l) => JSON.parse(l) as DeltaItem);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("the header", () => {
  it("replaces transaction_engine/toyapp with the reader's tool and inference evidence", () => {
    expect(header).toMatchObject({
      graph: "transaction_engine/toyapp",
      ontology: "transaction_engine@1.0.0",
      scope: ["application:toyapp", "repository:toyapp"],
      replace_scope: "graph",
      keep_contributions: true,
      on_behalf_of: { person: "operator" },
      tool: { name: "kanopai-transaction-engine", version: "0.1.0" },
    });
    expect(header.evidence_catalog?.run?.family).toBe("tool");
    expect(header.evidence_catalog?.guess?.family).toBe("inference");
  });
});

describe("the beans of the engine", () => {
  it("are the transactions, steps, checks and actions, inner beans keyed by their owner and class", () => {
    expect(nodes("transaction").map((n) => [n.key, n.attributes?.code, n.attributes?.steps])).toEqual([
      ["transaction:cancelOrderTransaction", "ORDER_CANCEL", 3],
      ["transaction:createOrderTransaction", "ORDER_CREATE", 3],
      ["transaction:issueInvoiceTransaction", "INVOICE_ISSUE", 2],
    ]);
    expect(nodes("step").map((n) => n.key)).toEqual([
      "step:billOrderStep",
      "step:cancelOrderTransaction/Step",
      "step:computeInvoiceStep",
      "step:saveOrderStep",
      "step:sendInvoiceStep",
      "step:validateOrderStep",
    ]);
    expect(nodes("check").map((n) => n.key)).toEqual([
      "check:creditLimitCheck",
      "check:validateOrderStep/AmountPositiveCheck",
      "check:validateOrderStep/CustomerActiveCheck",
      "check:validateOrderStep/FraudCheck",
    ]);
    expect(nodes("action").map((n) => n.key)).toEqual([
      "action:billOrderStep/CallBillingAction",
      "action:cancelOrderTransaction/Step/NotifyCustomerAction",
      "action:computeInvoiceStep/CallBillingAction",
      "action:saveOrderAction",
      "action:sendInvoiceStep/NotifyCustomerAction",
    ]);
    // A step inherits its class from its abstract parent bean, which is no node; services are no node either.
    expect(nodes().find((n) => n.key === "step:computeInvoiceStep")?.attributes).toMatchObject({
      bean_id: "computeInvoiceStep",
      class: "com.toyapp.engine.Step",
      name: "Compute the invoice",
      declared_in: "src/main/resources/engine/invoice-transactions.xml",
    });
    expect(nodes().some((n) => n.key.includes("baseStep") || n.key.includes("customerService"))).toBe(false);
    expect(nodes().find((n) => n.key === "check:creditLimitCheck")?.attributes?.message).toBe("customer.credit.limit");
    expect(nodes().find((n) => n.key === "action:billOrderStep/CallBillingAction")?.attributes?.operation).toBe(
      "CreateInvoice",
    );
    // read 24: the two beans of web-ui's WEB-INF/cxf-beans.xml (CXF endpoints in Spring XML) are bean files too.
    expect(r.stats.beans).toMatchObject({ read: 24, abstract: 1, other: 5 });
  });

  it("hold their steps in order, and say which step follows which in each transaction", () => {
    expect(links("has_step")).toHaveLength(8);
    expect(link("has_step", "transaction:createOrderTransaction", "step:billOrderStep")?.attributes).toEqual({
      order: 3,
    });
    expect(links("next_step").map((l) => [keyOf(l.source), keyOf(l.target), l.attributes?.transactions])).toEqual([
      ["step:computeInvoiceStep", "step:sendInvoiceStep", ["transaction:issueInvoiceTransaction"]],
      ["step:saveOrderStep", "step:billOrderStep", ["transaction:createOrderTransaction"]],
      ["step:validateOrderStep", "step:saveOrderStep", ["transaction:createOrderTransaction"]],
    ]);
    expect(links("has_check")).toHaveLength(5);
    expect(link("has_check", "step:validateOrderStep", "check:validateOrderStep/FraudCheck")?.attributes).toEqual({
      order: 4,
    });
    expect(link("has_check", "step:computeInvoiceStep", "check:creditLimitCheck")).toBeDefined();
    expect(links("has_action")).toHaveLength(5);
  });
});

describe("the code", () => {
  it("implements every bean, from its technical class, one incoming implements hop", () => {
    expect(links("code_implements")).toHaveLength(18);
    expect(
      link(
        "code_implements",
        `class:${J}/engine/checks/CreditLimitCheck.java#com.toyapp.engine.checks::CreditLimitCheck`,
        "check:creditLimitCheck",
      )?.source,
    ).toEqual({
      key: `class:${J}/engine/checks/CreditLimitCheck.java#com.toyapp.engine.checks::CreditLimitCheck`,
      graph: TOY_TECHNICAL_GRAPH,
    });
  });

  it("is used by the beans through the services and clients their properties refer to", () => {
    expect(
      links("uses_code").map((l) => [keyOf(l.source), keyOf(l.target).replace(/^class:.*#/, ""), l.attributes]),
    ).toEqual([
      [
        "action:billOrderStep/CallBillingAction",
        "com.toyapp.backend::BillingClient",
        { properties: ["client"], beans: ["billingClient"] },
      ],
      [
        "action:computeInvoiceStep/CallBillingAction",
        "com.toyapp.backend::BillingClient",
        { properties: ["client"], beans: ["billingClient"] },
      ],
      ["action:saveOrderAction", "com.toyapp.dao::OrderDao", { properties: ["dao"], beans: ["orderDao"] }],
      [
        "check:validateOrderStep/CustomerActiveCheck",
        "com.toyapp.service::CustomerService",
        { properties: ["customers"], beans: ["customerService"] },
      ],
    ]);
  });

  it("runs the transactions: an engine call is tool evidence, a constant's literal is inference", () => {
    const runs = links("runs_transaction").map((l) => [
      keyOf(l.source),
      keyOf(l.target),
      l.attributes?.calls ?? null,
      l.evidence,
    ]);
    expect(runs).toEqual([
      [
        `class:${J}/service/OrderService.java#com.toyapp.service::OrderService`,
        "transaction:cancelOrderTransaction",
        null,
        [{ ref: "guess" }],
      ],
      [
        `method:${J}/service/InvoiceService.java#com.toyapp.service::InvoiceService::issue`,
        "transaction:issueInvoiceTransaction",
        ["run"],
        [{ ref: "run" }],
      ],
      [
        `method:${J}/service/OrderService.java#com.toyapp.service::OrderService::create`,
        "transaction:createOrderTransaction",
        ["execute"],
        [{ ref: "run" }],
      ],
    ]);
    expect(
      link(
        "runs_transaction",
        `method:${J}/service/InvoiceService.java#com.toyapp.service::InvoiceService::issue`,
        "transaction:issueInvoiceTransaction",
      )?.attributes,
    ).toMatchObject({
      literals: ["INVOICE_ISSUE"],
      sites: [`${J}/service/InvoiceService.java:13`],
    });
  });
});

describe("gaps", () => {
  it("are declared with the name kept: a bean declared nowhere, a class absent from the code", () => {
    expect(nodes("unresolved_reference").map((n) => [n.key, n.gap?.reason])).toEqual([
      ["unresolved:bean:auditStep", "unresolved_target"],
      ["unresolved:class:com.toyapp.engine.checks.FraudCheck", "unresolved_target"],
    ]);
    expect(link("has_step", "transaction:cancelOrderTransaction", "unresolved:bean:auditStep")?.gap?.reason).toBe(
      "unresolved_target",
    );
    expect(
      link(
        "code_implements",
        "unresolved:class:com.toyapp.engine.checks.FraudCheck",
        "check:validateOrderStep/FraudCheck",
      )?.gap?.reason,
    ).toBe("unresolved_target");
  });
});

describe("the delta", () => {
  it("passes the kernel's validation of transaction_engine@1.0.0", () => {
    expect(items).toHaveLength(66);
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
