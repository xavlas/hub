import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { UpsertLinkItem, UpsertNodeItem } from "../../src/contract/index.ts";
import {
  CompletenessEvaluator,
  type CompletenessProbe,
  type ConstraintDef,
  catalogFromFiles,
  completenessCypher,
} from "../../src/ontology/index.ts";
import { CATALOG_DIR, demoDocument, yamlOf } from "./helpers.ts";

vi.mock(import("../../src/core/index.ts"), async (importOriginal) => {
  const { coreWithFallback } = await import("./core-shim.ts");
  return coreWithFallback(await importOriginal());
});

const shipped = ["anchors", "technical"].map((name) => {
  const file = join(CATALOG_DIR, name, "1.0.0.yaml");
  return { file, text: readFileSync(file, "utf8") };
});
const catalog = catalogFromFiles([...shipped, { file: "catalog/demo/1.0.0.yaml", text: yamlOf(demoDocument()) }]);
const demo = catalog.get("demo");
const technical = catalog.get("technical");

const rule = (key: string, anchor_ref?: string): UpsertNodeItem => ({
  op: "upsert_node",
  key,
  type: "rule",
  attributes: { name: key },
  ...(anchor_ref ? { anchor_ref } : {}),
  evidence: [],
});
const screen = (key: string, title?: string): UpsertNodeItem => ({
  op: "upsert_node",
  key,
  type: "screen",
  attributes: title === undefined ? {} : { title },
  evidence: [],
});
const link = (type: string, source: string, target: string, gap = false): UpsertLinkItem => ({
  op: "upsert_link",
  type,
  source: { key: source },
  target: { key: target },
  ...(gap ? { gap: { reason: "unresolved_target" as const } } : {}),
  evidence: [],
});
const noProbe: CompletenessProbe = async () => {
  throw new Error("no probe expected");
};

function byId(results: Awaited<ReturnType<CompletenessEvaluator["finish"]>>) {
  return Object.fromEntries(results.map((r) => [r.constraint, r]));
}

describe("CompletenessEvaluator", () => {
  it("evaluates the four kinds on a full replace without probing", async () => {
    const ev = new CompletenessEvaluator(demo, "demo/x", true);
    ev.observeNode("n-r1", rule("rule:r1", "application:x"));
    ev.observeNode("n-r2", rule("rule:r2"));
    ev.observeNode("n-r3", rule("rule:r3", "repository:x"));
    ev.observeNode("n-s1", screen("screen:s1", "Home"));
    ev.observeNode("n-s2", screen("screen:s2", ""));
    ev.observeNode("n-s3", screen("screen:s3"));
    ev.observeLink("l-1", link("shows", "screen:s1", "rule:r1"), {
      source_id: "n-s1",
      target_id: "n-r1",
      target_status: "asserted",
    });
    // a link of another class does not satisfy node_has_link_of_class
    ev.observeLink("l-2", link("tagged", "screen:s1", "rule:r2"), {
      source_id: "n-s1",
      target_id: "n-r2",
      target_status: "asserted",
    });
    ev.observeLink("l-3", link("about", "rule:r1", "application:x"), {
      source_id: "n-r1",
      target_id: "n-a",
      target_status: "asserted",
    });
    ev.observeLink("l-4", link("about", "rule:r2", "application:y"), {
      source_id: "n-r2",
      target_id: "n-b",
      target_status: null,
    });
    ev.observeLink("l-5", link("implements_rule", "m", "rule:r3"), {
      source_id: "n-m",
      target_id: "n-r3",
      target_status: "gap",
    });
    ev.observeLink("l-6", link("implements_rule", "m", "rule:r2", true), {
      source_id: "n-m",
      target_id: "n-r2",
      target_status: "gap",
    });
    const r = byId(await ev.finish(noProbe, 20));
    expect(Object.keys(r)).toEqual(["rules_shown", "rules_anchored", "screens_titled", "implemented"]);
    expect(r.rules_shown).toEqual({
      constraint: "rules_shown",
      kind: "node_has_link_of_class",
      description: "Every rule is shown.",
      violations: 2,
      violations_before: null,
      sample: ["rule:r2", "rule:r3"],
    });
    expect(r.rules_anchored?.violations).toBe(2);
    expect(r.rules_anchored?.sample).toEqual(["rule:r2", "rule:r3"]);
    expect(r.screens_titled?.sample).toEqual(["screen:s2", "screen:s3"]);
    expect(r.implemented?.violations).toBe(2);
    expect(r.implemented?.sample).toEqual(["about(rule:r2->application:y)", "implements_rule(m->rule:r3)"]);
  });

  it("accepts links observed before their nodes, and limits the sample", async () => {
    const ev = new CompletenessEvaluator(demo, "demo/x", true);
    ev.observeLink("l-1", link("shows", "screen:s1", "rule:r1"), {
      source_id: "n-s1",
      target_id: "n-r1",
      target_status: "hypothesis",
    });
    for (let i = 1; i <= 5; i++) ev.observeNode(`n-r${i}`, rule(`rule:r${i}`));
    const r = byId(await ev.finish(noProbe, 2));
    expect(r.rules_shown?.violations).toBe(4);
    expect(r.rules_shown?.sample).toEqual(["rule:r2", "rule:r3"]);
    expect(r.rules_anchored?.violations).toBe(5);
  });

  it("probes existing links in a delta, and only for unsatisfied nodes", async () => {
    const ev = new CompletenessEvaluator(demo, "demo/x", false);
    ev.observeNode("n-r1", rule("rule:r1", "application:x"));
    ev.observeNode("n-r2", rule("rule:r2", "application:x"));
    ev.observeNode("n-r3", rule("rule:r3", "application:x"));
    ev.observeLink("l-1", link("shows", "screen:s1", "rule:r1"), {
      source_id: "n-s1",
      target_id: "n-r1",
      target_status: "asserted",
    });
    const calls: { c: ConstraintDef; ids: readonly string[] }[] = [];
    const probe: CompletenessProbe = async (c, ids) => {
      calls.push({ c, ids });
      return new Set(ids.filter((id) => id === "n-r2"));
    };
    const r = byId(await ev.finish(probe, 20));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.c.id).toBe("rules_shown");
    expect([...(calls[0]?.ids ?? [])].sort()).toEqual(["n-r2", "n-r3"]);
    expect(r.rules_shown?.violations).toBe(1);
    expect(r.rules_shown?.sample).toEqual(["rule:r3"]);
    expect(r.rules_anchored?.violations).toBe(0);
    // a delta only evaluates what it writes: no screen observed, no violation
    expect(r.screens_titled?.violations).toBe(0);
  });

  it("ignores retired elements and keeps the last observation of an id", async () => {
    const ev = new CompletenessEvaluator(demo, "demo/x", false);
    ev.observeNode("n-s1", screen("screen:s1"));
    ev.observeNode("n-s1", screen("screen:s1", "Now titled"));
    ev.observeNode("n-s2", screen("screen:s2"));
    ev.observeRetired("n-s2");
    ev.observeNode("n-r1", rule("rule:r1"));
    ev.observeRetired("n-r1");
    const r = byId(await ev.finish(async () => new Set(), 20));
    expect(r.screens_titled?.violations).toBe(0);
    expect(r.rules_shown?.violations).toBe(0);
    expect(r.rules_anchored?.violations).toBe(0);
  });

  it("evaluates the technical constraints: contained symbols, languages, resolved references", async () => {
    const ev = new CompletenessEvaluator(technical, "technical/x", true);
    const sym = (key: string, type: string): UpsertNodeItem => ({ op: "upsert_node", key, type, evidence: [] });
    ev.observeNode("n-f", { ...sym("file:a.cpp", "file"), attributes: { path: "a.cpp", language: "cpp" } });
    ev.observeNode("n-g", { ...sym("file:b.cpp", "file"), attributes: { path: "b.cpp" } });
    ev.observeNode("n-m", sym("method:a.cpp#A::f", "method"));
    ev.observeNode("n-o", sym("method:a.cpp#A::g", "method"));
    ev.observeNode("n-u", {
      ...sym("unresolved:strcmp", "unresolved_reference"),
      gap: { reason: "external_dependency" },
    });
    ev.observeLink("l-c", link("contains", "file:a.cpp", "method:a.cpp#A::f"), {
      source_id: "n-f",
      target_id: "n-m",
      target_status: "asserted",
    });
    ev.observeLink("l-x", link("calls", "method:a.cpp#A::f", "method:a.cpp#A::g"), {
      source_id: "n-m",
      target_id: "n-o",
      target_status: "asserted",
    });
    ev.observeLink("l-y", link("calls", "method:a.cpp#A::g", "unresolved:strcmp"), {
      source_id: "n-o",
      target_id: "n-u",
      target_status: "gap",
    });
    ev.observeLink("l-z", link("unresolved_calls", "method:a.cpp#A::f", "unresolved:strcmp", true), {
      source_id: "n-m",
      target_id: "n-u",
      target_status: "gap",
    });
    const r = byId(await ev.finish(noProbe, 20));
    expect(r.symbols_are_contained?.sample).toEqual(["method:a.cpp#A::g"]);
    expect(r.files_have_language?.sample).toEqual(["file:b.cpp"]);
    expect(r.references_resolved_or_gap?.sample).toEqual(["calls(method:a.cpp#A::g->unresolved:strcmp)"]);
  });
});

describe("completenessCypher", () => {
  const constraint = (id: string) => {
    const c = demo.constraints.find((x) => x.id === id);
    if (!c) throw new Error(id);
    return c;
  };

  it("puts graph_id, type and retired predicates on every node pattern", () => {
    for (const id of ["rules_shown", "rules_anchored", "screens_titled"]) {
      const q = completenessCypher(constraint(id), "demo/x", 20);
      for (const text of [q.count, q.sample]) {
        expect(text).toContain("MATCH (n:Node) USING INDEX SEEK n:Node(graph_id, type, retired)");
        expect(text).toContain("n.graph_id = $graphId");
        expect(text).toContain("n.type = t");
        expect(text).toContain("n.retired = false");
        expect(text).toContain("UNWIND $types AS t");
      }
      expect(q.count).toContain("count(*) AS violations");
      expect(q.sample).toContain("ORDER BY key LIMIT toInteger($sampleLimit)");
      expect(q.params).toEqual(
        expect.objectContaining({ graphId: "demo/x", sampleLimit: 20, types: constraint(id).node_types }),
      );
    }
  });

  it("matches the class and direction of node_has_link_of_class on links of the graph", () => {
    const q = completenessCypher(constraint("rules_shown"), "demo/x", 20);
    expect(q.count).toContain(
      "none(r IN [(n)<-[x:CONTAINS]-() | x] WHERE r.graph_id = $graphId AND r.retired = false)",
    );
    const anyDir = completenessCypher({ ...constraint("rules_shown"), direction: "any", class: "depends_on" }, "g", 5);
    expect(anyDir.count).toContain("[(n)-[x:DEPENDS_ON]-() | x]");
    const out = completenessCypher({ ...constraint("rules_shown"), direction: "out" }, "g", 5);
    expect(out.count).toContain("[(n)-[x:CONTAINS]->() | x]");
  });

  it("checks the anchor type and the anchor's existence", () => {
    const q = completenessCypher(constraint("rules_anchored"), "demo/x", 20);
    expect(q.params.anchorPrefix).toBe("application:");
    expect(q.count).toContain("a.graph_id = 'anchors' AND a.natural_key = n.anchor_ref AND a.retired = false");
  });

  it("treats empty strings and lists as missing attributes", () => {
    const q = completenessCypher(constraint("screens_titled"), "demo/x", 20);
    expect(q.params.attribute).toBe("title");
    expect(q.count).toContain("n[$attribute] IS NULL OR n[$attribute] IN ['', []]");
  });

  it("seeks links by graph_id, link_type and retired in every relationship type", () => {
    const q = completenessCypher(constraint("implemented"), "demo/x", 20);
    expect(q.params.linkTypes).toEqual(["implements_rule", "about"]);
    for (const rel of ["CONTAINS", "DEPENDS_ON", "IMPLEMENTS", "CONCERNS", "DENOTES"]) {
      expect(q.count).toContain(`MATCH ()-[r:${rel}]->(t) USING INDEX SEEK r:${rel}(graph_id, link_type, retired)`);
      expect(q.count).toContain("WHERE r.graph_id = $graphId AND r.link_type = lt AND r.retired = false");
    }
    expect(q.count).toContain("coalesce(r.declared_gap, false)");
    expect(q.count).toContain("t.retired = false AND coalesce(t.status, 'gap') <> 'gap'");
    expect(q.sample).toContain("r.natural_key AS key");
    // Endpoints stay unlabelled (section 2.3): a label on t invites a label scan when statistics are stale.
    expect(q.count).not.toContain("(t:Node)");
  });
});
