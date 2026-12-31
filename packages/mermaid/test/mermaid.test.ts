// toMermaid on fixtures of both presentations: the map (nodes and links), the paths (rows of element cells), the
// class of each type, the escaping, the highlight, the dangling link, the identifier collisions and the determinism.
import { describe, expect, it } from "vitest";
import { classOf, escapeLabel, type MermaidCell, type MermaidRef, slug, toMermaid } from "../src/index.ts";

const node = (id: string, type: string, natural_key: string, label: string): MermaidRef => ({
  id,
  kind: "node",
  type,
  natural_key,
  label,
  source_id: null,
  target_id: null,
});
const link = (id: string, type: string, source: string, target: string): MermaidRef => ({
  id,
  kind: "link",
  type,
  natural_key: `${type}:${source}>${target}`,
  label: type,
  source_id: source,
  target_id: target,
});

const RULE = node("1", "business_rule", "rule:order-cancel", "Cancel only an open, uninvoiced order");
const SCREEN = node("2", "screen", "screen:order-list", "Order list");
const CHECK = node("3", "check", "check:toy.CancelCheck", "CancelCheck");
const METHOD = node("4", "method", "method:OrderService.cancelOrder", "OrderService.cancelOrder");
const COLUMN = node("5", "column", "column:TOY_ORDER.STATUS", "TOY_ORDER.STATUS");
const NODES = [METHOD, COLUMN, RULE, SCREEN, CHECK];
const L_SCREEN = link("l1", "realizes_rule", "2", "1");
const L_CODE = link("l2", "code_implements", "4", "1");
const L_DATA = link("l3", "uses_data", "1", "5");
const LINKS = [L_SCREEN, L_CODE, L_DATA];

describe("toMermaid, map presentation", () => {
  const text = toMermaid({ nodes: NODES, links: LINKS }, { highlight: "rule:order-cancel" });

  it("is a flowchart LR with one node per element, id from the slugged key, label 'type: label'", () => {
    expect(text.split("\n")[0]).toBe("flowchart LR");
    expect(text).toContain('  n_rule_order_cancel["business_rule: Cancel only an open, uninvoiced order"]');
    expect(text).toContain('  n_method_orderservice_cancelorder["method: OrderService.cancelOrder"]');
    expect(text.match(/\["/g)).toHaveLength(NODES.length);
  });

  it("has one edge per link, labelled with the link type, sorted", () => {
    const edges = text.split("\n").filter((l) => l.includes("-->"));
    expect(edges).toEqual([
      '  n_method_orderservice_cancelorder -->|"code_implements"| n_rule_order_cancel',
      '  n_rule_order_cancel -->|"uses_data"| n_column_toy_order_status',
      '  n_screen_order_list -->|"realizes_rule"| n_rule_order_cancel',
    ]);
  });

  it("has a classDef per element class and a class line per used class", () => {
    for (const c of [
      "rule",
      "screen",
      "entry_point",
      "transaction",
      "step",
      "check",
      "code",
      "table",
      "column",
      "other",
    ]) {
      expect(text).toMatch(new RegExp(`^ {2}classDef ${c} `, "m"));
    }
    expect(text).toContain("  class n_rule_order_cancel rule");
    expect(text).toContain("  class n_method_orderservice_cancelorder code");
    expect(text).toContain("  class n_check_toy_cancelcheck check");
    expect(text).not.toContain("class n_screen_order_list rule");
  });

  it("highlights the asked key, and nothing when it is absent or not asked", () => {
    expect(text).toContain("  class n_rule_order_cancel highlight");
    expect(toMermaid({ nodes: NODES, links: LINKS }, { highlight: "rule:none" })).not.toMatch(/ highlight$/m);
    expect(toMermaid({ nodes: NODES, links: LINKS })).not.toMatch(/^ {2}class .* highlight$/m);
  });

  it("is deterministic whatever the input order", () => {
    const shuffled = toMermaid(
      { nodes: [...NODES].reverse(), links: [...LINKS].reverse() },
      { highlight: "rule:order-cancel" },
    );
    expect(shuffled).toBe(text);
  });
});

describe("toMermaid, paths presentation", () => {
  const rows: MermaidCell[][] = [
    [SCREEN, L_SCREEN, RULE, [L_CODE], METHOD],
    [SCREEN, L_SCREEN, RULE, null, null],
  ];

  it("reads the elements from the cells, lists and repeats included", () => {
    const text = toMermaid({ rows });
    expect(text.match(/\["/g)).toHaveLength(3);
    expect(text.match(/-->/g)).toHaveLength(2);
    expect(text).toContain('n_screen_order_list -->|"realizes_rule"| n_rule_order_cancel');
  });

  it("is the union of the rows and the elements, without duplicates", () => {
    const both = toMermaid({ rows: [[SCREEN, L_SCREEN, RULE]], nodes: [RULE, CHECK], links: [] });
    expect(both.match(/\["/g)).toHaveLength(3);
    expect(both.match(/-->/g)).toHaveLength(1);
  });
});

describe("escaping, collisions, edge cases", () => {
  it("escapes the characters Mermaid reads inside a quoted label", () => {
    expect(escapeLabel('a "b" <c> & #d\ne')).toBe("a #quot;b#quot; #lt;c#gt; #amp; #35;d e");
    const text = toMermaid({ nodes: [node("1", "screen", "screen:x", 'Say "hi" <b>')], links: [] });
    expect(text).toContain('["screen: Say #quot;hi#quot; #lt;b#gt;"]');
  });

  it("slugs keys and gives a collision a suffix, in key order", () => {
    expect(slug("Check:Toy.Cancel-Check")).toBe("n_check_toy_cancel_check");
    const text = toMermaid({
      nodes: [node("1", "other", "a:b-c", "second"), node("2", "other", "a:b_c", "first")],
      links: [],
    });
    expect(text).toContain('  n_a_b_c["other: second"]');
    expect(text).toContain('  n_a_b_c_2["other: first"]');
  });

  it("leaves out a link whose endpoint is not a node of the result", () => {
    const text = toMermaid({
      nodes: [RULE],
      links: [link("x", "uses_data", "1", "404"), link("y", "uses_data", "1", "1")],
    });
    expect(text.match(/-->/g)).toHaveLength(1);
    expect(text).not.toContain("404");
  });

  it("maps types to classes, the unknown ones to other", () => {
    const types = [
      "business_rule",
      "screen",
      "entry_point",
      "transaction",
      "step",
      "check",
      "class",
      "table",
      "column",
      "task",
    ];
    expect(types.map(classOf)).toEqual([
      "rule",
      "screen",
      "entry_point",
      "transaction",
      "step",
      "check",
      "code",
      "table",
      "column",
      "other",
    ]);
  });

  it("gives just the header and the class definitions for an empty result", () => {
    const text = toMermaid({});
    expect(text.startsWith("flowchart LR\n  classDef rule ")).toBe(true);
    expect(text).not.toContain("-->");
  });
});
