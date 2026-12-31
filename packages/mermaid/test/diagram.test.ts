// toMermaidDiagram: the rows of a `diagram` view (source, target, label, count, kind) as a flowchart.
import { describe, expect, it } from "vitest";
import { toMermaidDiagram } from "../src/index.ts";

const rows = [
  { source: "Order", target: "Billing", label: "calls", count: 12, kind: "calls" },
  { source: "Order", target: "Billing", label: "reads", count: 3, kind: "reads" },
  { source: "Billing", target: "", label: "", count: 40, kind: "layer" },
  { source: 'A "b"', target: "Order", label: "", count: null, kind: "x" },
];

describe("toMermaidDiagram", () => {
  it("draws one node per name and one labelled edge per row", () => {
    const text = toMermaidDiagram(rows);
    expect(text.startsWith("flowchart LR\n")).toBe(true);
    expect(text).toContain('  n_billing["Billing (40)"]');
    expect(text).toContain('  n_order["Order"]');
    expect(text).toContain('  n_order -->|"calls (12)"| n_billing');
    expect(text).toContain('  n_order -->|"reads (3)"| n_billing');
    expect(text).toContain("  n_a_b --> n_order");
    expect(text).toContain('["A #quot;b#quot;"]');
  });

  it("is deterministic whatever the order of the rows, and gives colliding names their own id", () => {
    expect(toMermaidDiagram([...rows].reverse())).toBe(toMermaidDiagram(rows));
    const text = toMermaidDiagram([{ source: "a-b", target: "a_b", label: "", count: null, kind: "k" }]);
    expect(text).toContain('n_a_b["a-b"]');
    expect(text).toContain('n_a_b_2["a_b"]');
    expect(text).toContain("n_a_b --> n_a_b_2");
  });
});
