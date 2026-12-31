import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { SubmissionHeader } from "../../src/contract/index.ts";
import {
  catalogFromFiles,
  checkEndpoint,
  endpointShape,
  graphIdFits,
  graphIdFor,
  linkClass,
  validateHeader,
} from "../../src/ontology/index.ts";
import { at, CATALOG_DIR, demoDocument, principal, yamlOf } from "./helpers.ts";

vi.mock(import("../../src/core/index.ts"), async (importOriginal) => {
  const { coreWithFallback } = await import("./core-shim.ts");
  return coreWithFallback(await importOriginal());
});

const shipped = ["anchors", "governance", "technical"].map((name) => {
  const file = join(CATALOG_DIR, name, "1.0.0.yaml");
  return { file, text: readFileSync(file, "utf8") };
});

/** The demo ontology with several graphs per scope, one per part: multi/<application>[-<part>]. */
function multiDocument(): Record<string, unknown> {
  const d: Record<string, unknown> = { ...demoDocument(), ontology: "multi" };
  Object.assign(at(d, "graph"), { cardinality: "many_per_scope", id_pattern: "multi/{application}[-{part}]" });
  return d;
}
const catalog = catalogFromFiles([
  ...shipped,
  { file: "catalog/demo/1.0.0.yaml", text: yamlOf(demoDocument()) },
  { file: "catalog/multi/1.0.0.yaml", text: yamlOf(multiDocument()) },
]);
const technical = catalog.get("technical");
const multi = catalog.get("multi");
const governance = catalog.get("governance");
const anchors = catalog.get("anchors");
const demo = catalog.get("demo");

describe("checkEndpoint", () => {
  const node = (graph_id: string, ontology: string, type: string, anchor_type?: string) => ({
    graph_id,
    ontology,
    type,
    anchor_type: anchor_type ?? null,
  });

  it("accepts bare names only in the same graph", () => {
    const m = node("technical/pilot", "technical@1.0.0", "method");
    expect(checkEndpoint(technical, "calls", "target", m, "technical/pilot")).toBeNull();
    const e = checkEndpoint(
      technical,
      "calls",
      "target",
      node("technical/billing", "technical", "method"),
      "technical/pilot",
    );
    expect(e).toEqual(expect.objectContaining({ code: "endpoint_not_allowed", path: "target" }));
    expect(e?.message).toContain("(same graph)");
    expect(
      checkEndpoint(
        technical,
        "calls",
        "target",
        node("technical/pilot", "technical", "unresolved_reference"),
        "technical/pilot",
      ),
    ).toEqual(expect.objectContaining({ code: "endpoint_not_allowed" }));
    expect(
      checkEndpoint(
        technical,
        "unresolved_calls",
        "target",
        node("technical/pilot", "technical", "unresolved_reference"),
        "technical/pilot",
      ),
    ).toBeNull();
  });

  it("accepts <ontology>/<type> in any graph", () => {
    const m = node("technical/pilot", "technical", "method");
    expect(checkEndpoint(demo, "implements_rule", "source", m, "demo/pilot")).toBeNull();
    expect(
      checkEndpoint(demo, "implements_rule", "source", node("technical/pilot", "technical", "class"), "demo/pilot"),
    ).toEqual(expect.objectContaining({ code: "endpoint_not_allowed", path: "source" }));
    expect(checkEndpoint(demo, "implements_rule", "target", node("demo/other", "demo", "rule"), "demo/pilot")).toEqual(
      expect.objectContaining({ code: "endpoint_not_allowed" }),
    );
    // demo/* designates any node type of demo in any graph
    expect(checkEndpoint(demo, "tagged", "target", node("demo/other", "demo", "screen"), "demo/pilot")).toBeNull();
    expect(checkEndpoint(demo, "tagged", "source", node("demo/other", "demo", "screen"), "demo/pilot")).not.toBeNull();
  });

  it("accepts anchors/* and anchors/<type>, and an unresolved_anchor of the submitting graph instead", () => {
    const app = node("anchors", "anchors", "application");
    expect(checkEndpoint(governance, "proposal_concerns", "target", app, "governance")).toBeNull();
    expect(
      checkEndpoint(governance, "proposal_concerns", "target", node("anchors", "anchors", "team"), "governance"),
    ).toBeNull();
    expect(checkEndpoint(demo, "about", "target", app, "demo/pilot")).toBeNull();
    expect(checkEndpoint(demo, "about", "target", node("anchors", "anchors", "team"), "demo/pilot")).not.toBeNull();
    const ua = node("demo/pilot", "demo", "unresolved_anchor", "application");
    expect(checkEndpoint(demo, "about", "target", ua, "demo/pilot")).toBeNull();
    expect(checkEndpoint(demo, "about", "target", { ...ua, anchor_type: "team" }, "demo/pilot")).not.toBeNull();
    expect(checkEndpoint(demo, "about", "target", ua, "demo/other")).not.toBeNull();
    expect(
      checkEndpoint(
        governance,
        "proposal_concerns",
        "target",
        node("governance", "governance", "unresolved_anchor", "project"),
        "governance",
      ),
    ).toBeNull();
  });

  it("checks the anchors graph's own links", () => {
    const app = node("anchors", "anchors", "application");
    const repo = node("anchors", "anchors", "repository");
    expect(checkEndpoint(anchors, "application_has_repository", "target", repo, "anchors")).toBeNull();
    expect(checkEndpoint(anchors, "application_has_repository", "target", app, "anchors")).not.toBeNull();
    expect(checkEndpoint(anchors, "same_anchor", "source", node("anchors", "anchors", "team"), "anchors")).toBeNull();
  });

  it("reports an unknown link type", () => {
    expect(
      checkEndpoint(technical, "invokes", "source", node("technical/x", "technical", "method"), "technical/x"),
    ).toEqual(expect.objectContaining({ code: "unknown_type" }));
  });
});

describe("endpointShape", () => {
  it("reports typical and atypical shapes", () => {
    expect(endpointShape(technical, "calls", "method", "function")).toEqual({
      shape: "method->function",
      typical: true,
    });
    expect(endpointShape(technical, "calls", "method", "type_alias")).toEqual({
      shape: "method->type_alias",
      typical: false,
    });
    expect(endpointShape(technical, "contains", "file", "method").typical).toBe(true);
    expect(endpointShape(technical, "extends", "class", "method").typical).toBe(false);
    expect(endpointShape(technical, "references", "method", "enum")).toEqual({ shape: "method->enum", typical: true });
    expect(() => endpointShape(technical, "invokes", "a", "b")).toThrow(
      expect.objectContaining({ code: "VALIDATION_FAILED" }),
    );
  });
});

describe("linkClass and graphIdFor", () => {
  it("returns the class or throws VALIDATION_FAILED", () => {
    expect(linkClass(technical, "calls")).toBe("depends_on");
    expect(linkClass(technical, "contains")).toBe("contains");
    expect(linkClass(governance, "decides_proposal")).toBe("decides");
    expect(() => linkClass(technical, "invokes")).toThrow(expect.objectContaining({ code: "VALIDATION_FAILED" }));
  });

  it("fills the id pattern from the scope", () => {
    expect(graphIdFor(technical, ["repository:pilot-src", "application:pilot"])).toBe("technical/pilot");
    expect(graphIdFor(anchors, [])).toBe("anchors");
    expect(() => graphIdFor(technical, ["repository:pilot"])).toThrow(
      expect.objectContaining({ code: "INVALID_ARGUMENT" }),
    );
  });
});

describe("validateHeader", () => {
  const base: SubmissionHeader = {
    graph: "technical/pilot",
    ontology: "technical@1.0.0",
    title: "CodeGraph index of pilot",
    scope: ["application:pilot", "repository:pilot"],
    replace_scope: "graph",
    evidence_catalog: { run: { family: "tool", target: { uri: "codegraph://pilot" } } },
  };
  const codes = (h: SubmissionHeader, p = principal()) =>
    validateHeader(h, catalog, p).map((e) => `${e.code}@${e.path}`);

  it("accepts a valid header", () => {
    expect(validateHeader(base, catalog, principal())).toEqual([]);
    expect(codes({ graph: "anchors", ontology: "anchors@1.0.0", title: "Seed" })).toEqual([]);
  });

  it("checks the ontology exists", () => {
    expect(codes({ ...base, ontology: "technical@2.0.0" })).toEqual(["unknown_ontology@header.ontology"]);
    expect(codes({ ...base, ontology: "technical" })).toEqual(["unknown_ontology@header.ontology"]);
  });

  it("checks the graph id syntax, the pattern and the scope", () => {
    expect(codes({ ...base, graph: "Technical/Pilot" })).toEqual(["invalid_graph_id@header.graph"]);
    expect(codes({ ...base, graph: "technical/billing" })).toEqual(["graph_id_mismatch@header.graph"]);
    expect(codes({ ...base, scope: ["application:pilot"] })).toEqual(["invalid_scope@header.scope"]);
    expect(codes({ ...base, scope: ["application:pilot", "pilot"] })).toEqual(["invalid_scope@header.scope.1"]);
    expect(codes({ graph: "anchor", ontology: "anchors@1.0.0", title: "x" })).toEqual([
      "graph_id_mismatch@header.graph",
    ]);
    expect(codes({ ...base, title: " " })).toEqual(["invalid_title@header.title"]);
  });

  it("accepts a suffix after the scope's graph id for many_per_scope only", () => {
    const m: SubmissionHeader = {
      graph: "multi/pilot",
      ontology: "multi@1.0.0",
      title: "x",
      scope: ["application:pilot"],
    };
    expect(graphIdFor(multi, ["application:pilot"])).toBe("multi/pilot");
    for (const graph of ["multi/pilot", "multi/pilot-audit", "multi/pilot-2", "multi/pilot-audit-2"])
      expect(codes({ ...m, graph }), graph).toEqual([]);
    for (const graph of ["multi/pilotaudit", "multi/pilot-", "multi/pilot-a_b", "multi/pilot-a.b", "multi/other-audit"])
      expect(codes({ ...m, graph }), graph).toEqual(["graph_id_mismatch@header.graph"]);
    expect(codes({ ...m, graph: "multi/pilot-Audit" })).toEqual(["invalid_graph_id@header.graph"]);
    const [mismatch] = validateHeader({ ...m, graph: "multi/other" }, catalog, principal());
    expect(mismatch?.message).toBe('a multi graph with this scope has id "multi/pilot[-<suffix>]", not "multi/other"');
    expect(mismatch?.hint).toContain('"multi/{application}[-{part}]"');
    // one_per_scope keeps exactly the id its scope gives.
    const d: SubmissionHeader = {
      graph: "demo/pilot-audit",
      ontology: "demo@1.0.0",
      title: "x",
      scope: ["application:pilot"],
    };
    expect(codes(d)).toEqual(["graph_id_mismatch@header.graph"]);
    expect(codes({ ...base, graph: "technical/pilot-audit" })).toEqual(["graph_id_mismatch@header.graph"]);
    expect(graphIdFits(multi, "multi/pilot", "multi/pilot-audit")).toBe(true);
    expect(graphIdFits(catalog.get("demo"), "demo/pilot", "demo/pilot-audit")).toBe(false);
  });

  it("checks replace_scope against the ontology", () => {
    expect(codes({ ...base, replace_scope: ["application:pilot"] })).toEqual([
      "replace_not_allowed@header.replace_scope",
    ]);
    expect(codes({ graph: "anchors", ontology: "anchors@1.0.0", title: "x", replace_scope: "graph" })).toEqual([
      "replace_not_allowed@header.replace_scope",
    ]);
    const d: SubmissionHeader = {
      graph: "demo/pilot",
      ontology: "demo@1.0.0",
      title: "x",
      scope: ["application:pilot"],
    };
    expect(codes({ ...d, replace_scope: ["application:pilot"] })).toEqual([]);
    expect(codes({ ...d, replace_scope: "graph" })).toEqual([]);
    expect(codes({ ...d, replace_scope: [] })).toEqual(["invalid_replace_scope@header.replace_scope"]);
    expect(codes({ ...d, replace_scope: ["pilot"] })).toEqual(["invalid_replace_scope@header.replace_scope.0"]);
  });

  it("accepts keep_contributions with a replace only (KERNEL-FRESHNESS point 2)", () => {
    const d: SubmissionHeader = {
      graph: "demo/pilot",
      ontology: "demo@1.0.0",
      title: "x",
      scope: ["application:pilot"],
    };
    expect(codes({ ...d, replace_scope: "graph", keep_contributions: true })).toEqual([]);
    expect(codes({ ...d, replace_scope: ["application:pilot"], keep_contributions: false })).toEqual([]);
    expect(codes({ ...d, keep_contributions: true })).toEqual([
      "keep_contributions_without_replace@header.keep_contributions",
    ]);
    expect(codes({ ...d, replace_scope: "graph", keep_contributions: "yes" as never })).toEqual([
      "invalid_keep_contributions@header.keep_contributions",
    ]);
  });

  it("requires catalog evidence to target a URI", () => {
    expect(
      codes({ ...base, evidence_catalog: { run: { family: "tool", target: { element: { key: "file:a.cpp" } } } } }),
    ).toEqual(["shared_evidence_element_target@header.evidence_catalog.run.target"]);
    expect(codes({ ...base, evidence_catalog: { run: { family: "magic" as never, target: { uri: "x" } } } })).toEqual([
      "invalid_evidence@header.evidence_catalog.run.family",
    ]);
  });

  it("accepts imported_from only from an importer", () => {
    const h = { ...base, imported_from: { instance: "local-1", exported_at: "2026-10-13T00:00:00Z" } };
    expect(codes(h)).toEqual(["importer_required@header.imported_from"]);
    expect(codes(h, principal({ roles: ["importer"] }))).toEqual([]);
  });

  it("checks the owner an import declares, and deposited_by in its evidence catalog", () => {
    const importer = principal({ roles: ["importer"] });
    const from = { instance: "local-1", exported_at: "2026-10-13T00:00:00Z" };
    expect(codes({ ...base, imported_from: { ...from, owner: "team-pilot" } }, importer)).toEqual([]);
    expect(codes({ ...base, imported_from: { ...from, owner: " " } }, importer)).toEqual([
      "invalid_owner@header.imported_from.owner",
    ]);
    const deposited = {
      run: { family: "tool" as const, target: { uri: "x" }, deposited_by: { principal: "scan", team: "t" } },
    };
    expect(codes({ ...base, evidence_catalog: deposited })).toEqual([
      "invalid_evidence@header.evidence_catalog.run.deposited_by",
    ]);
    expect(codes({ ...base, evidence_catalog: deposited, imported_from: from }, importer)).toEqual([]);
  });
});
