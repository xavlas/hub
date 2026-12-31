// The journey command end to end against a fake MCP server: it reads what the hub holds (graph versions, the rules a
// method implements and the line their evidence cites, the elements of the process and their last writer), then
// writes the two deltas, which the CLI reads back as it reads any delta file. Read calls only: nothing is submitted.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runCli } from "../src/cli.ts";
import { readDelta } from "../src/delta.ts";
import { type FakeMcp, FakeToolError, startFakeMcp } from "./fake-mcp.ts";

const KEY = "dev-agent-key";
const FIXTURE = fileURLToPath(new URL("../../../docs/examples/journey-create-order.json", import.meta.url));
const P = "create-an-order";
const AMOUNT =
  "method:src/main/java/com/toyapp/engine/checks/AmountPositiveCheck.java#com.toyapp.engine.checks::AmountPositiveCheck::verify";
const CREDIT =
  "method:src/main/java/com/toyapp/engine/checks/CreditLimitCheck.java#com.toyapp.engine.checks::CreditLimitCheck::verify";

let tmp: string;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "kanopai-journey-cli-"));
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
  vi.spyOn(console, "error").mockImplementation((m: unknown) => void out.push(`ERR ${String(m)}`));
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fake?.close();
  fake = null;
  rmSync(tmp, { recursive: true, force: true });
});

function view(id: string, graph: string, type: string, key: string, tool: string | null, over: object = {}) {
  return {
    id,
    kind: "node",
    graph_id: graph,
    type,
    natural_key: key,
    label: key,
    attributes: {},
    retired: false,
    // As the hub records it: the authenticated principal, and the submission that carries the declared tool name.
    origin: {
      tool: tool === null ? null : "agent",
      principal: tool === null ? "operator" : "agent",
      submission_id: `sub:${tool}`,
    },
    ...over,
  };
}

const submissionTool = (a: Record<string, unknown>) => ({ tool: { name: String(a.submission_id).slice(4) } });

const notFound = () => {
  throw new FakeToolError("NOT_FOUND", "no such element");
};

const env = (over: Record<string, string> = {}) => ({
  KANOPAI_MCP_URL: fake?.url,
  KANOPAI_API_KEY: KEY,
  OUT_DIR: tmp,
  ...over,
});

describe("kanopai-functional journey", () => {
  it("writes the two deltas of a new journey on a hub without the graphs", async () => {
    fake = await startFakeMcp(KEY, {
      get_graph: notFound,
      get_element: (a) => {
        const ref = a.ref as { key: string };
        if (ref.key.startsWith("method:")) return view("n-m", "technical/toyapp", "method", ref.key, "codegraph");
        return notFound();
      },
    });
    expect(await runCli(["journey", FIXTURE], env({ ON_BEHALF_OF: "operator" }))).toBe(0);
    const f = readDelta(join(tmp, `${P}.functional.ndjson`));
    const p = readDelta(join(tmp, `${P}.process.ndjson`));
    expect(f.header).toMatchObject({
      graph: "functional/toyapp",
      ontology: "functional@1.1.0",
      on_behalf_of: { person: "operator" },
    });
    expect(p.header).toMatchObject({ graph: "process/toyapp", ontology: "process@1.2.0" });
    expect(f.items.filter((i) => i.op === "upsert_node")).toHaveLength(3);
    expect(out[0]).toBe(`journey ${P} (pass 1): 6 steps in 2 lanes, 3 rules: 3 new, 0 found on their method, 0 given`);
    expect(out.at(-1)).toBe(
      `next, in this order: submit ${join(tmp, `${P}.functional.ndjson`)}, then submit ${join(tmp, `${P}.process.ndjson`)}`,
    );
    expect(fake.calls.map((c) => c.tool).filter((t) => t !== "get_element")).toEqual(["get_graph", "get_graph"]);
  });

  it("finds an existing rule on its method, leaves another writer's link alone and reports a stale step", async () => {
    const amountRule = view(
      "n-r",
      "functional/toyapp",
      "business_rule",
      "rule:amountpositivecheck-verify:positive-amount",
      "kanopai-journey",
      {
        attributes: { title: "Positive amount" },
      },
    );
    fake = await startFakeMcp(KEY, {
      get_graph: (a) => ({
        id: a.graph_id,
        ontology: String(a.graph_id).split("/")[0],
        ontology_version: String(a.graph_id).startsWith("functional") ? "1.1.0" : "1.2.0",
      }),
      traverse: (a) => {
        const start = (a.start as { key: string }).key;
        if (start === CREDIT) return notFound();
        if (start !== AMOUNT) return { start: {}, nodes: [], links: [], frontier: [], hops: [], truncated: false };
        return {
          start: {},
          nodes: [amountRule],
          links: [
            view("l-1", "functional/toyapp", "code_implements", "code_implements(...)", "kanopai-journey", {
              kind: "link",
              source: { id: "n-m", graph_id: "technical/toyapp", natural_key: AMOUNT },
              target: { id: "n-r", graph_id: "functional/toyapp", natural_key: amountRule.natural_key },
            }),
          ],
          frontier: [],
          hops: [],
          truncated: false,
        };
      },
      get_evidence: () => ({
        element_id: "l-1",
        locator: {},
        supports: [{ citation: "src/main/java/com/toyapp/engine/checks/AmountPositiveCheck.java:14" }],
        contradicts: [],
        overruled: [],
      }),
      get_element: notFound,
      get_submission: submissionTool,
      find_elements: (a) => {
        // The real server validates the page size; the writer once asked for 500 and failed on any existing graph.
        if (typeof a.limit === "number" && a.limit > 200) throw new Error(`find_elements limit ${a.limit} above 200`);
        // The real server refuses a link query without type or class.
        if (a.kind === "link" && a.type === undefined && a.class === undefined)
          throw new Error("find_elements on links needs type or class");
        if (a.kind === "link" && a.class !== "implements") return { items: [], next_cursor: null };
        if (a.kind === "link")
          return {
            items: [
              view("l-2", "process/toyapp", "ui_realizes", "ui_realizes(...)", "kanopai-resolve", {
                kind: "link",
                source: { id: "x", graph_id: "web_ui/toyapp", natural_key: "entry_point:ANY:/order.do?task=save" },
                target: { id: "y", graph_id: "process/toyapp", natural_key: `task:${P}/save-the-order` },
              }),
            ],
            next_cursor: null,
          };
        if (a.natural_key_prefix === `task:${P}/`)
          return {
            items: [view("n-t", "process/toyapp", "task", `task:${P}/old-step`, "kanopai-journey")],
            next_cursor: null,
          };
        if (a.natural_key_prefix === `lane:${P}/`)
          return {
            items: [
              view("n-l", "process/toyapp", "lane", `lane:${P}/clerk`, "kanopai-journey"),
              view("n-l2", "process/toyapp", "lane", `lane:${P}/toyapp`, "kanopai-resolve"),
            ],
            next_cursor: null,
          };
        return { items: [], next_cursor: null };
      },
    });
    expect(await runCli(["journey", FIXTURE], env())).toBe(0);
    const f = readDelta(join(tmp, `${P}.functional.ndjson`));
    const p = readDelta(join(tmp, `${P}.process.ndjson`));
    expect(f.header.scope).toBeUndefined();
    const ruleKeys = f.items.flatMap((i) => (i.op === "upsert_node" ? [i.key] : []));
    expect(ruleKeys).toContain("rule:amountpositivecheck-verify:positive-amount");
    expect(ruleKeys).toContain("unresolved:method:CreditLimitCheck.verify");
    expect(
      p.items.some(
        (i) =>
          i.op === "upsert_link" &&
          i.type === "ui_realizes" &&
          (i.target as { key: string }).key === `task:${P}/save-the-order`,
      ),
    ).toBe(false);
    expect(out).toContain(
      '  same rule: "The amount of an order is strictly positive" -> rule:amountpositivecheck-verify:positive-amount (same line on AmountPositiveCheck.verify)',
    );
    expect(out.some((l) => l.includes(`stale: task:${P}/old-step`))).toBe(true);
    // Its own earlier run (the same declared tool, under the agent principal) is restated, and never stale.
    expect(p.items.some((i) => i.op === "upsert_node" && i.key === `lane:${P}/clerk`)).toBe(true);
    expect(out.some((l) => l.includes(`lane:${P}/clerk`))).toBe(false);
    // Another writer's lane is kept as it is, and it is still described: not stale.
    expect(out.some((l) => l.includes(`not restated`) && l.includes(`lane:${P}/toyapp`))).toBe(true);
    expect(out.some((l) => l.includes(`stale: lane:${P}/toyapp`))).toBe(false);
    expect(out.some((l) => l.includes("gap: method") && l.includes("CreditLimitCheck"))).toBe(true);
  });

  it("ties a rule to a declared gap when its method was removed from the code, and reports a rule to review", async () => {
    const rule = (id: string, key: string, title: string) =>
      view(id, "functional/toyapp", "business_rule", key, "kanopai-journey", { attributes: { title } });
    const amountRule = rule("n-r", "rule:amountpositivecheck-verify:positive-amount", "Positive amount");
    const creditRule = rule("n-c", "rule:creditlimitcheck-verify:credit-limit", "A credit limit is set");
    const implementsLink = (id: string, method: string, to: { id: string; natural_key: string }, state: object) =>
      view(id, "functional/toyapp", "code_implements", "code_implements(...)", "kanopai-journey", {
        kind: "link",
        source: { id: `m-${id}`, graph_id: "technical/toyapp", natural_key: method },
        target: { id: to.id, graph_id: "functional/toyapp", natural_key: to.natural_key },
        ...state,
      });
    const empty = { start: {}, nodes: [], links: [], frontier: [], hops: [], truncated: false };
    const cited: Record<string, string> = {
      "l-1": "src/main/java/com/toyapp/engine/checks/AmountPositiveCheck.java:14",
      "l-2": "src/main/java/com/toyapp/engine/checks/CreditLimitCheck.java:16",
    };
    fake = await startFakeMcp(KEY, {
      get_graph: (a) => ({
        id: a.graph_id,
        ontology: String(a.graph_id).split("/")[0],
        ontology_version: String(a.graph_id).startsWith("functional") ? "1.1.0" : "1.2.0",
      }),
      traverse: (a) => {
        const start = (a.start as { key: string }).key;
        // The hub keeps a method a later reading removed, retired, with the orphaned link of its rule: found by key,
        // refused as the endpoint of a new link.
        if (start === AMOUNT)
          return {
            ...empty,
            start: { retired: true },
            nodes: [amountRule],
            links: [
              implementsLink("l-1", AMOUNT, amountRule, {
                link_state: "orphaned",
                state_causes: { source: "removed" },
              }),
            ],
          };
        if (start === CREDIT)
          return {
            ...empty,
            nodes: [creditRule],
            links: [
              implementsLink("l-2", CREDIT, creditRule, {
                link_state: "derived",
                state_causes: { source: "code_changed" },
              }),
            ],
          };
        return empty;
      },
      get_evidence: (a) => {
        const id = (a.ref as { id: string }).id;
        return { element_id: id, locator: {}, supports: [{ citation: cited[id] }], contradicts: [], overruled: [] };
      },
      get_element: notFound,
      get_submission: submissionTool,
      find_elements: () => ({ items: [], next_cursor: null }),
    });
    expect(await runCli(["journey", FIXTURE], env())).toBe(0);
    const f = readDelta(join(tmp, `${P}.functional.ndjson`));
    const p = readDelta(join(tmp, `${P}.process.ndjson`));
    const sources = [...f.items, ...p.items].flatMap((i) =>
      i.op === "upsert_link" ? [(i.source as { key: string }).key] : [],
    );
    // No link starts from the retired method: the hub would refuse the whole delta (unknown endpoint).
    expect(sources).not.toContain(AMOUNT);
    expect(sources).toContain(CREDIT);
    // The rule keeps the key the hub knows it under, tied to the declared gap.
    const gapLink = f.items.find(
      (i) =>
        i.op === "upsert_link" && (i.source as { key: string }).key === "unresolved:method:AmountPositiveCheck.verify",
    );
    expect(gapLink).toMatchObject({
      type: "code_implements",
      target: { key: "rule:amountpositivecheck-verify:positive-amount" },
      gap: { reason: "unresolved_target" },
    });
    expect(
      out.some(
        (l) => l.includes("gap: method") && l.includes("AmountPositiveCheck") && l.includes("removed from the code"),
      ),
    ).toBe(true);
    expect(out.some((l) => l.includes("to review: rule:creditlimitcheck-verify:credit-limit"))).toBe(true);
    expect(out.some((l) => l.includes("to review") && l.includes("amountpositivecheck"))).toBe(false);
  });

  it("needs a key, and refuses a broken description with exit 2", async () => {
    expect(await runCli(["journey", FIXTURE], { OUT_DIR: tmp })).toBe(1);
    expect(out.at(-1)).toMatch(/KANOPAI_API_KEY is required by the journey command/);
    const bad = join(tmp, "bad.json");
    writeFileSync(bad, JSON.stringify({ application: "toyapp", process: "x", title: "X", lanes: [], steps: [] }));
    expect(await runCli(["journey", bad], { KANOPAI_API_KEY: KEY, OUT_DIR: tmp })).toBe(2);
    expect(out.at(-1)).toBe("ERR error: journey.lanes must hold at least one lane");
    expect(await runCli(["journey", join(tmp, "missing.json")], { KANOPAI_API_KEY: KEY, OUT_DIR: tmp })).toBe(4);
  });
});
