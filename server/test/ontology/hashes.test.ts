import { describe, expect, it, vi } from "vitest";
import type { UpsertLinkItem, UpsertNodeItem } from "../../src/contract/index.ts";
import {
  contentHash,
  fallbackKeyHashes,
  formHash,
  labelKey,
  labelOf,
  loadCatalog,
  locatorOf,
  suggestAttribute,
  volatileAttributes,
} from "../../src/ontology/index.ts";
import { CATALOG_DIR } from "./helpers.ts";

vi.mock(import("../../src/core/index.ts"), async (importOriginal) => {
  const { coreWithFallback } = await import("./core-shim.ts");
  return coreWithFallback(await importOriginal());
});

const catalog = loadCatalog(CATALOG_DIR);
const technical = catalog.get("technical");
const anchors = catalog.get("anchors");

const attrs = {
  name: "f",
  qualified_name: "A::f",
  file_path: "a.cpp",
  language: "cpp",
  signature: "int f()",
  start_line: 10,
  end_line: 20,
  codegraph_id: "method:abc",
};
const node: UpsertNodeItem = {
  op: "upsert_node",
  key: "method:a.cpp#A::f",
  type: "method",
  attributes: attrs,
  evidence: [{ ref: "run" }],
};

describe("formHash", () => {
  it("ignores attributes outside form", () => {
    const h = formHash(technical, "node", "method", attrs);
    expect(h).toMatch(/^[0-9a-f]{24}$/);
    expect(
      formHash(technical, "node", "method", { ...attrs, start_line: 99, docstring: "new", qualified_name: "B::f" }),
    ).toBe(h);
    expect(formHash(technical, "node", "method", { ...attrs, signature: "int f(int)" })).not.toBe(h);
  });

  it("depends on the type and the anchor", () => {
    const h = formHash(anchors, "node", "application", { name: "Pilot" }, null);
    expect(formHash(anchors, "node", "application", { name: "Pilot (renamed)" })).toBe(h);
    expect(formHash(anchors, "node", "application", { name: "Pilot" }, "team:x")).not.toBe(h);
    expect(formHash(technical, "node", "function", attrs)).not.toBe(formHash(technical, "node", "method", attrs));
    expect(formHash(technical, "link", "calls", { occurrences: 1 })).toBe(
      formHash(technical, "link", "calls", { occurrences: 9 }),
    );
    expect(() => formHash(technical, "node", "widget", {})).toThrow(
      expect.objectContaining({ code: "VALIDATION_FAILED" }),
    );
  });
});

describe("contentHash", () => {
  it("ignores evidence and origin, and sees everything else", () => {
    const h = contentHash(node);
    expect(contentHash({ ...node, evidence: [{ family: "human", target: { uri: "x" } }] })).toBe(h);
    expect(
      contentHash({
        ...node,
        origin: { principal: "p", principal_kind: "tool", team: "t", submission_id: "s", at: "a", instance: "i" },
      }),
    ).toBe(h);
    expect(contentHash({ ...node, attributes: { ...attrs, start_line: 11 } })).not.toBe(h);
    expect(contentHash({ ...node, label: "f" })).not.toBe(h);
    expect(contentHash({ ...node, gap: { reason: "other" } })).not.toBe(h);
    expect(contentHash({ ...node, previous_keys: ["method:a.cpp#A::g"] })).not.toBe(h);
    expect(contentHash({ ...node, attributes: { ...attrs, extra: true } })).not.toBe(h);
  });

  it("includes the endpoint ids of a link", () => {
    const link: UpsertLinkItem = {
      op: "upsert_link",
      type: "calls",
      source: { key: "a" },
      target: { key: "b" },
      attributes: { occurrences: 1, strong_occurrences: 1 },
      evidence: [{ ref: "run" }],
    };
    const h = contentHash(link, { source_id: "n-1", target_id: "n-2" });
    expect(contentHash({ ...link, evidence: [] }, { source_id: "n-1", target_id: "n-2" })).toBe(h);
    expect(contentHash(link, { source_id: "n-1", target_id: "n-3" })).not.toBe(h);
  });
});

describe("fallbackKeyHashes", () => {
  it("gives one hash per fallback key, in order, and empty strings for missing attributes", () => {
    const hs = fallbackKeyHashes(technical, "method", attrs);
    expect(hs).toHaveLength(2);
    expect(hs[0]).toMatch(/^[0-9a-f]{24}$/);
    expect(hs[0]).not.toBe(hs[1]);
    const moved = fallbackKeyHashes(technical, "method", { ...attrs, file_path: "b.cpp" });
    expect(moved[0]).toBe(hs[0]);
    expect(moved[1]).not.toBe(hs[1]);
    const renamed = fallbackKeyHashes(technical, "method", { ...attrs, qualified_name: "A::g" });
    expect(renamed[0]).not.toBe(hs[0]);
    expect(renamed[1]).toBe(hs[1]);
    const { start_line: _drop, ...noLine } = attrs;
    expect(fallbackKeyHashes(technical, "method", noLine)).toEqual([hs[0], ""]);
    expect(fallbackKeyHashes(technical, "function", attrs)[0]).not.toBe(hs[0]);
    expect(fallbackKeyHashes(technical, "file", { content_hash: "abc" })).toHaveLength(1);
    expect(fallbackKeyHashes(anchors, "application", { name: "x" })).toEqual([]);
  });
});

describe("labels", () => {
  it("uses the item label, then the label attribute, then the key", () => {
    expect(labelOf(technical, { ...node, label: "My f" })).toBe("My f");
    expect(labelOf(technical, node)).toBe("A::f");
    expect(labelOf(technical, { ...node, attributes: { ...attrs, qualified_name: "" } })).toBe("method:a.cpp#A::f");
    const link: UpsertLinkItem = {
      op: "upsert_link",
      type: "calls",
      source: { key: "a" },
      target: { key: "b", graph: "technical/x" },
      evidence: [],
    };
    expect(labelOf(technical, link)).toBe("calls(a->technical/x::b)");
    expect(labelOf(technical, { ...link, key: "k" })).toBe("k");
  });

  it("normalizes label keys", () => {
    expect(labelKey("  Pilot   Core\tApp ")).toBe("pilot core app");
    expect(labelKey("ＰＩＬＯＴ")).toBe("pilot");
    expect(labelKey("Ŕégie")).toBe("ŕégie");
  });
});

describe("volatile and locator attributes", () => {
  it("lists volatile attributes", () => {
    expect([...volatileAttributes(technical, "node", "method")].sort()).toEqual(
      ["body_hash", "codegraph_id", "end_column", "end_line", "start_column", "start_line"].sort(),
    );
    expect([...volatileAttributes(technical, "link", "calls")].sort()).toEqual(
      ["first_line", "occurrences", "sites", "strong_occurrences"].sort(),
    );
    expect(volatileAttributes(technical, "node", "method")).toBe(volatileAttributes(technical, "node", "method"));
  });

  it("picks locator attributes", () => {
    expect(locatorOf(technical, "node", "method", { ...attrs, id: "n-1", retired: false })).toEqual({
      file_path: "a.cpp",
      start_line: 10,
      end_line: 20,
    });
    expect(locatorOf(technical, "link", "calls", { first_line: 3, sites: ["3:4"], other: 1 })).toEqual({
      first_line: 3,
      sites: ["3:4"],
    });
    expect(locatorOf(technical, "node", "file", { path: "a.cpp", weird: { x: 1 } })).toEqual({ path: "a.cpp" });
    expect(locatorOf(technical, "node", "widget", { path: "a" })).toEqual({});
  });
});

describe("suggestAttribute", () => {
  const known = ["name", "qualified_name", "file_path", "start_line"];
  it("suggests within Damerau-Levenshtein distance 2", () => {
    expect(suggestAttribute("qualifed_name", known)).toBe("qualified_name");
    expect(suggestAttribute("qualified_nmae", known)).toBe("qualified_name");
    expect(suggestAttribute("file_paht", known)).toBe("file_path");
    expect(suggestAttribute("nmae", known)).toBe("name");
    expect(suggestAttribute("start_lien", known)).toBe("start_line");
  });

  it("returns null for exact names and far names", () => {
    expect(suggestAttribute("name", known)).toBeNull();
    expect(suggestAttribute("criticality", known)).toBeNull();
    expect(suggestAttribute("x", [])).toBeNull();
  });
});

describe("labelOf caps a label the text index would refuse", () => {
  it("keeps a short label whole and cuts a 10,000-character one at MAX_LABEL_CHARS", async () => {
    const { labelOf, MAX_LABEL_CHARS } = await import("../../src/ontology/hashes.ts");
    const o = { node_types: { t: { label_attribute: "name" } } } as never;
    expect(labelOf(o, { op: "upsert_node", key: "t:a", type: "t", attributes: { name: "short" } } as never)).toBe(
      "short",
    );
    const long = "x".repeat(10_000);
    const label = labelOf(o, { op: "upsert_node", key: "t:b", type: "t", attributes: { name: long } } as never);
    expect(Array.from(label)).toHaveLength(MAX_LABEL_CHARS);
    expect(label.endsWith("…")).toBe(true);
  });
});
