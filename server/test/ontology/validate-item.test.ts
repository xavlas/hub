import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { DeltaItem, EvidenceSpec, UpsertLinkItem, UpsertNodeItem } from "../../src/contract/index.ts";
import { type Catalog, catalogFromFiles, type ItemContext, validateItem } from "../../src/ontology/index.ts";
import { CATALOG_DIR, demoDocument, principal, yamlOf } from "./helpers.ts";

vi.mock(import("../../src/core/index.ts"), async (importOriginal) => {
  const { coreWithFallback } = await import("./core-shim.ts");
  return coreWithFallback(await importOriginal());
});

const shipped = ["anchors", "governance", "technical"].map((name) => {
  const file = join(CATALOG_DIR, name, "1.0.0.yaml");
  return { file, text: readFileSync(file, "utf8") };
});
const catalog: Catalog = catalogFromFiles([
  ...shipped,
  { file: "catalog/demo/1.0.0.yaml", text: yamlOf(demoDocument()) },
]);

const evidenceCatalog: Record<string, EvidenceSpec> = {
  run: { family: "tool", target: { uri: "codegraph://demo?version=1.6.2" } },
  bad: { family: "tool", target: { element: { key: "method:a.cpp#A::f" } } },
};

function ctx(ontology: string, over: Partial<ItemContext> = {}): ItemContext {
  const o = catalog.get(ontology);
  return {
    ontology: o,
    catalog,
    graphId: ontology === "technical" ? "technical/demo" : ontology === "demo" ? "demo/demo" : ontology,
    seq: 3,
    index: 7,
    evidenceCatalog,
    principal: principal(),
    importing: false,
    ...over,
  };
}

function method(over: Partial<UpsertNodeItem> = {}, attributes: Record<string, unknown> = {}): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: "method:a.cpp#A::f",
    type: "method",
    attributes: {
      name: "f",
      qualified_name: "A::f",
      file_path: "a.cpp",
      language: "cpp",
      start_line: 10,
      end_line: 20,
      codegraph_id: "method:abc",
      ...(attributes as Record<string, never>),
    },
    evidence: [{ ref: "run" }],
    ...over,
  };
}

function rule(over: Partial<UpsertNodeItem> = {}, attributes: Record<string, unknown> = {}): UpsertNodeItem {
  return {
    op: "upsert_node",
    key: "rule:r1",
    type: "rule",
    attributes: { name: "R1", ...(attributes as Record<string, never>) },
    evidence: [{ family: "inference", target: { uri: "kanopai://workshop/1" } }],
    ...over,
  };
}

function codes(item: DeltaItem, c: ItemContext) {
  return validateItem(item, c).errors.map((e) => `${e.code}@${e.path}`);
}

describe("validateItem: nodes", () => {
  it("accepts a valid technical method and a valid rule", () => {
    expect(validateItem(method(), ctx("technical"))).toEqual({ errors: [], warnings: [] });
    expect(validateItem(rule({ anchor_ref: "application:demo" }), ctx("demo"))).toEqual({ errors: [], warnings: [] });
  });

  it("fills seq, index and key on every error", () => {
    const [e] = validateItem(method({ type: "methd" }), ctx("technical")).errors;
    expect(e).toEqual(
      expect.objectContaining({ seq: 3, index: 7, key: "method:a.cpp#A::f", code: "unknown_type", path: "type" }),
    );
    expect(e?.hint).toContain('did you mean "method"?');
  });

  it("rejects an unknown type with the list of known types", () => {
    const [e] = validateItem(method({ type: "widget" }), ctx("technical")).errors;
    expect(e?.code).toBe("unknown_type");
    expect(e?.hint).toMatch(/Known node types: /);
  });

  it("rejects wrong attribute types", () => {
    expect(codes(method({}, { start_line: "10" }), ctx("technical"))).toEqual([
      "invalid_attribute_type@attributes.start_line",
    ]);
    expect(codes(method({}, { start_line: 10.5 }), ctx("technical"))).toEqual([
      "invalid_attribute_type@attributes.start_line",
    ]);
    expect(codes(method({}, { is_static: "yes" }), ctx("technical"))).toEqual([
      "invalid_attribute_type@attributes.is_static",
    ]);
    expect(codes(method({}, { decorators: ["a", 1] }), ctx("technical"))).toEqual([
      "invalid_attribute_type@attributes.decorators",
    ]);
    expect(codes(rule({}, { ratio: Number.NaN }), ctx("demo"))).toEqual(["invalid_attribute_type@attributes.ratio"]);
    expect(codes(rule({}, { lines: [1, 2.5] }), ctx("demo"))).toEqual(["invalid_attribute_type@attributes.lines"]);
    expect(codes(rule({}, { since: "13/10/2026" }), ctx("demo"))).toEqual(["invalid_attribute_type@attributes.since"]);
    expect(codes(rule({}, { since: "2026-02-30T25:00" }), ctx("demo"))).toEqual([
      "invalid_attribute_type@attributes.since",
    ]);
    expect(codes(rule({}, { since: "2026-10-13", ratio: 0.5, active: true, lines: [1, 2] }), ctx("demo"))).toEqual([]);
    expect(codes(rule({}, { since: "2026-10-13T15:30:12Z" }), ctx("demo"))).toEqual([]);
    expect(codes(rule({}, { name: null }), ctx("demo"))).toEqual(["missing_attribute@attributes.name"]);
  });

  it("rejects a value outside the enum", () => {
    expect(codes(rule({}, { kind: "legal" }), ctx("demo"))).toEqual(["value_not_allowed@attributes.kind"]);
    expect(codes(rule({}, { kind: 3 }), ctx("demo"))).toEqual(["invalid_attribute_type@attributes.kind"]);
    expect(codes(rule({}, { kind: "business" }), ctx("demo"))).toEqual([]);
  });

  it("enforces max_length, and 100,000 characters for text", () => {
    expect(codes(rule({}, { name: "x".repeat(21) }), ctx("demo"))).toEqual(["too_long@attributes.name"]);
    expect(codes(rule({}, { tags: ["ok", "toolong"] }), ctx("demo"))).toEqual(["too_long@attributes.tags"]);
    expect(codes(rule({}, { body: "x".repeat(51) }), ctx("demo"))).toEqual(["too_long@attributes.body"]);
    expect(codes(method({}, { docstring: "x".repeat(4001) }), ctx("technical"))).toEqual([
      "too_long@attributes.docstring",
    ]);
    const ua: UpsertNodeItem = {
      op: "upsert_node",
      key: "unresolved_anchor:application:billing",
      type: "unresolved_anchor",
      attributes: { anchor_type: "application", name: "Billing", hint: "x".repeat(100_001) },
      gap: { reason: "unresolved_anchor" },
      evidence: [{ ref: "run" }],
    };
    expect(codes(ua, ctx("technical"))).toEqual(["too_long@attributes.hint"]);
  });

  it("rejects missing required attributes", () => {
    const m = method();
    delete m.attributes?.qualified_name;
    expect(codes(m, ctx("technical"))).toEqual(["missing_attribute@attributes.qualified_name"]);
    expect(codes(rule({ attributes: undefined }), ctx("demo"))).toEqual(["missing_attribute@attributes.name"]);
    expect(codes(rule({ attributes: [] as never }), ctx("demo"))).toEqual(["invalid_attributes@attributes"]);
  });

  it("applies the gap rules", () => {
    expect(codes(method({ gap: { reason: "parse_failure" } }), ctx("technical"))).toEqual(["gap_not_allowed@gap"]);
    const ref: UpsertNodeItem = {
      op: "upsert_node",
      key: "unresolved:strcmp",
      type: "unresolved_reference",
      attributes: {
        reference_name: "strcmp",
        reference_kinds: ["calls"],
        declared_in_repository: false,
        occurrences: 3,
        referencing_symbols: 2,
      },
      evidence: [{ ref: "run" }],
    };
    expect(codes(ref, ctx("technical"))).toEqual(["gap_required@gap"]);
    expect(codes({ ...ref, gap: { reason: "external_dependency" } }, ctx("technical"))).toEqual([]);
    expect(codes({ ...ref, gap: { reason: "unknown" as never } }, ctx("technical"))).toEqual([
      "invalid_gap@gap.reason",
    ]);
    expect(codes({ ...ref, gap: { reason: "other", detail: 3 as never } }, ctx("technical"))).toEqual([
      "invalid_gap@gap.detail",
    ]);
    expect(codes(rule({ gap: { reason: "missing_source", detail: "not read yet" } }), ctx("demo"))).toEqual([]);
  });

  it("applies the anchor rules", () => {
    const mod: UpsertNodeItem = {
      op: "upsert_node",
      key: "module:m1",
      type: "module",
      gap: { reason: "other" },
      evidence: [{ ref: "run" }],
    };
    expect(codes(mod, ctx("demo"))).toEqual(["anchor_ref_required@anchor_ref"]);
    expect(codes({ ...mod, anchor_ref: "repository:demo" }, ctx("demo"))).toEqual([]);
    expect(codes({ ...mod, anchor_ref: "team:demo" }, ctx("demo"))).toEqual(["anchor_type_not_allowed@anchor_ref"]);
    expect(codes({ ...mod, anchor_ref: "pilot" }, ctx("demo"))).toEqual(["invalid_anchor_ref@anchor_ref"]);
    expect(codes(rule(), ctx("demo"))).toEqual([]);
    expect(codes(method({ anchor_ref: "application:demo" }), ctx("technical"))).toEqual([
      "anchor_ref_not_allowed@anchor_ref",
    ]);
  });

  it("checks natural keys: syntax, length, pattern, anchor ids", () => {
    expect(codes(rule({ key: "rule:R 1" }), ctx("demo"))).toEqual(["key_pattern_mismatch@key"]);
    expect(codes(rule({ key: "" }), ctx("demo"))).toEqual(["invalid_key@key"]);
    expect(codes(method({ key: "m".repeat(2049) }), ctx("technical"))).toEqual(["key_too_long@key"]);
    const app: UpsertNodeItem = {
      op: "upsert_node",
      key: "application:pilot",
      type: "application",
      attributes: { name: "Pilot" },
      evidence: [{ family: "human", target: { uri: "kanopai://seed" } }],
    };
    expect(codes(app, ctx("anchors"))).toEqual([]);
    expect(codes({ ...app, key: "application:Pilot" }, ctx("anchors"))).toEqual(["key_pattern_mismatch@key"]);
    expect(codes({ ...app, type: "repository" }, ctx("anchors"))).toEqual(["key_pattern_mismatch@key"]);
  });

  it("enforces writers, also on imports", () => {
    const screen: UpsertNodeItem = { op: "upsert_node", key: "screen:s1", type: "screen", evidence: [{ ref: "run" }] };
    expect(codes(screen, ctx("demo"))).toEqual(["forbidden_type@type"]);
    expect(codes(screen, ctx("demo", { principal: principal({ roles: ["steward"] }) }))).toEqual([]);
    expect(codes(screen, ctx("demo", { importing: true }))).toEqual(["forbidden_type@type"]);
    const importer = principal({ roles: ["importer", "steward"] });
    expect(codes(screen, ctx("demo", { importing: true, principal: importer }))).toEqual([]);
    const decision: UpsertNodeItem = {
      op: "upsert_node",
      key: "decision:20261015T100000Z-a01b",
      type: "decision",
      attributes: { outcome: "approved", rationale: "Needed." },
      evidence: [{ family: "human", target: { uri: "kanopai://proposal/s-1" } }],
    };
    expect(codes(decision, ctx("governance"))).toEqual(["forbidden_type@type"]);
    const imported = {
      ...decision,
      origin: {
        principal: "steward",
        principal_kind: "person" as const,
        team: "platform",
        submission_id: "s-1",
        at: "2026-10-15T10:00:00Z",
        instance: "hub",
      },
    };
    expect(
      codes(imported, ctx("governance", { importing: true, principal: principal({ roles: ["importer"] }) })),
    ).toEqual(["forbidden_type@type"]);
  });

  it("rejects reserved and malformed free attributes, accepts free enrichment", () => {
    expect(codes(method({}, { status: "ok" }), ctx("technical"))).toEqual(["reserved_attribute@attributes.status"]);
    expect(codes(method({}, { _hash: "x" }), ctx("technical"))).toEqual(["invalid_attribute_name@attributes._hash"]);
    expect(codes(method({}, { "Client-Code": "x" }), ctx("technical"))).toEqual([
      "invalid_attribute_name@attributes.Client-Code",
    ]);
    expect(codes(method({}, { owner: { team: "a" } }), ctx("technical"))).toEqual([
      "invalid_attribute_value@attributes.owner",
    ]);
    expect(codes(method({}, { mixed: ["a", 1] }), ctx("technical"))).toEqual([
      "invalid_attribute_value@attributes.mixed",
    ]);
    expect(codes(method({}, { nothing: null }), ctx("technical"))).toEqual([
      "invalid_attribute_value@attributes.nothing",
    ]);
    const free = validateItem(
      method(
        {},
        { client_classification: "core banking", criticality: 3, regulated: true, systems: ["swift"], scores: [1, 2] },
      ),
      ctx("technical"),
    );
    expect(free).toEqual({ errors: [], warnings: [] });
  });

  it("warns possible_typo for an attribute close to a declared one", () => {
    const m = method();
    delete m.attributes?.qualified_name;
    const r = validateItem({ ...m, attributes: { ...m.attributes, qualifed_name: "A::f" } }, ctx("technical"));
    expect(r.errors.map((e) => e.code)).toEqual(["missing_attribute"]);
    expect(r.warnings).toEqual([
      expect.objectContaining({
        seq: 3,
        index: 7,
        key: "method:a.cpp#A::f",
        code: "possible_typo",
        path: "attributes.qualifed_name",
        hint: 'did you mean "qualified_name"?',
      }),
    ]);
  });

  it("checks evidence", () => {
    expect(codes(method({ evidence: [] }), ctx("technical"))).toEqual(["evidence_required@evidence"]);
    expect(codes(method({ evidence: undefined as never }), ctx("technical"))).toEqual(["evidence_required@evidence"]);
    expect(codes(method({ evidence: [{ ref: "nope" }] }), ctx("technical"))).toEqual([
      "unknown_evidence_ref@evidence.0.ref",
    ]);
    expect(codes(method({ evidence: [{ ref: "bad" }] }), ctx("technical"))).toEqual([
      "shared_evidence_element_target@evidence.0.ref",
    ]);
    expect(codes(method({ evidence: [{ family: "magic" as never, target: { uri: "x" } }] }), ctx("technical"))).toEqual(
      ["invalid_evidence@evidence.0.family"],
    );
    expect(
      codes(method({ evidence: [{ family: "code", target: { element: { key: "" } } }] }), ctx("technical")),
    ).toEqual(["invalid_evidence@evidence.0.target.element"]);
    expect(codes(method({ evidence: [{ family: "code", target: { file: "a" } as never }] }), ctx("technical"))).toEqual(
      ["invalid_evidence@evidence.0.target"],
    );
    expect(
      codes(
        method({
          evidence: [
            {
              family: "code",
              polarity: "contradicts",
              target: { element: { key: "file:a.cpp" } },
              citation: "a.cpp:10",
            },
            { family: "human", target: { uri: "kanopai://workshop/1", section: "2" }, overrules: ["e-1"], note: "ok" },
          ],
        }),
        ctx("technical"),
      ),
    ).toEqual([]);
  });

  it("accepts deposited_by on an evidence only from an import", () => {
    const evidence = [
      { family: "tool" as const, target: { uri: "x" }, deposited_by: { principal: "codegraph-pilot", team: "t" } },
    ];
    expect(codes(method({ evidence }), ctx("technical"))).toEqual(["invalid_evidence@evidence.0.deposited_by"]);
    expect(codes(method({ evidence }), ctx("technical", { importing: true }))).toEqual([]);
    const bad = [{ ...evidence[0], deposited_by: { principal: "x" } }] as never;
    expect(codes(method({ evidence: bad }), ctx("technical", { importing: true }))).toEqual([
      "invalid_evidence@evidence.0.deposited_by",
    ]);
  });

  it("accepts origin only from an import", () => {
    const origin = {
      principal: "codegraph-pilot",
      principal_kind: "tool" as const,
      team: "team-pilot",
      submission_id: "s-1",
      at: "2026-10-13T00:00:00Z",
      instance: "local-1",
    };
    expect(codes(method({ origin }), ctx("technical"))).toEqual(["origin_not_allowed@origin"]);
    expect(codes(method({ origin }), ctx("technical", { importing: true }))).toEqual([]);
    expect(
      codes(method({ origin: { ...origin, principal_kind: "robot" as never } }), ctx("technical", { importing: true })),
    ).toEqual(["invalid_origin@origin"]);
  });

  it("checks label and previous_keys", () => {
    expect(codes(method({ label: 3 as never }), ctx("technical"))).toEqual(["invalid_label@label"]);
    expect(codes(method({ previous_keys: ["method:a.cpp#A::g"] }), ctx("technical"))).toEqual([]);
    expect(codes(method({ previous_keys: ["method:a.cpp#A::f"] }), ctx("technical"))).toEqual([
      "invalid_previous_keys@previous_keys.0",
    ]);
    expect(codes(method({ previous_keys: "x" as never }), ctx("technical"))).toEqual([
      "invalid_previous_keys@previous_keys",
    ]);
  });
});

describe("validateItem: links, remove, add_evidence", () => {
  const calls = (over: Partial<UpsertLinkItem> = {}): UpsertLinkItem => ({
    op: "upsert_link",
    type: "calls",
    source: { key: "method:a.cpp#A::f" },
    target: { key: "method:b.cpp#B::g" },
    attributes: { occurrences: 2, strong_occurrences: 2 },
    evidence: [{ ref: "run" }],
    ...over,
  });

  it("accepts a valid link", () => {
    expect(validateItem(calls(), ctx("technical"))).toEqual({ errors: [], warnings: [] });
    expect(codes(calls({ source: { key: "method:a.cpp#A::f", graph: "technical/demo" } }), ctx("technical"))).toEqual(
      [],
    );
  });

  it("rejects an unknown link type", () => {
    expect(codes(calls({ type: "invokes" }), ctx("technical"))).toEqual(["unknown_type@type"]);
  });

  it("keeps technical links in their graph: bare names only in the same graph", () => {
    expect(codes(calls({ target: { key: "method:x.cpp#X::h", graph: "technical/other" } }), ctx("technical"))).toEqual([
      "endpoint_not_allowed@target",
    ]);
    expect(codes(calls({ target: { anchor: "application:other" } }), ctx("technical"))).toEqual([
      "endpoint_not_allowed@target",
    ]);
  });

  it("allows cross-graph endpoints declared as <ontology>/<type>", () => {
    const impl: UpsertLinkItem = {
      op: "upsert_link",
      type: "implements_rule",
      source: { key: "method:a.cpp#A::f", graph: "technical/demo" },
      target: { key: "rule:r1" },
      evidence: [{ ref: "run" }],
    };
    expect(codes(impl, ctx("demo"))).toEqual([]);
    expect(codes({ ...impl, target: { key: "rule:r1", graph: "demo/other" } }, ctx("demo"))).toEqual([
      "endpoint_not_allowed@target",
    ]);
    const about: UpsertLinkItem = {
      op: "upsert_link",
      type: "about",
      source: { key: "rule:r1" },
      target: { anchor: "application:demo" },
      evidence: [{ ref: "run" }],
    };
    expect(codes(about, ctx("demo"))).toEqual([]);
    expect(codes({ ...about, target: { anchor: "team:demo" } }, ctx("demo"))).toEqual(["endpoint_not_allowed@target"]);
    // an unresolved_anchor of the same graph may stand for the anchor
    expect(codes({ ...about, target: { key: "unresolved_anchor:application:billing" } }, ctx("demo"))).toEqual([]);
  });

  it("rejects links to links and malformed refs", () => {
    expect(codes(calls({ target: { key: "calls(x->y)", link_type: "calls" } }), ctx("technical"))).toEqual([
      "endpoint_is_link@target",
    ]);
    expect(codes(calls({ target: { id: "l-depends_on-abc" } }), ctx("technical"))).toEqual(["endpoint_is_link@target"]);
    expect(codes(calls({ target: { id: "n-abc" } }), ctx("technical"))).toEqual([]);
    expect(codes(calls({ target: { anchor: "pilot" } }), ctx("technical"))).toEqual(["invalid_ref@target"]);
    expect(codes(calls({ target: { key: "x", graph: "Bad Graph" } }), ctx("technical"))).toEqual([
      "invalid_ref@target",
    ]);
    expect(codes(calls({ target: { name: "x" } as never }), ctx("technical"))).toEqual(["invalid_ref@target"]);
  });

  it("applies gap, attribute and writers rules to links", () => {
    expect(codes(calls({ gap: { reason: "ambiguity" } }), ctx("technical"))).toEqual(["gap_not_allowed@gap"]);
    const unresolved: UpsertLinkItem = {
      op: "upsert_link",
      type: "unresolved_calls",
      source: { key: "method:a.cpp#A::f" },
      target: { key: "unresolved:strcmp" },
      attributes: { reference_kind: "calls", occurrences: 1 },
      evidence: [{ ref: "run" }],
    };
    expect(codes(unresolved, ctx("technical"))).toEqual(["gap_required@gap"]);
    expect(codes({ ...unresolved, gap: { reason: "external_dependency" } }, ctx("technical"))).toEqual([]);
    expect(codes(calls({ attributes: { occurrences: 2 } }), ctx("technical"))).toEqual([
      "missing_attribute@attributes.strong_occurrences",
    ]);
    const tagged: UpsertLinkItem = {
      op: "upsert_link",
      type: "tagged",
      source: { key: "rule:r1" },
      target: { key: "rule:r2" },
      evidence: [{ ref: "run" }],
    };
    expect(codes(tagged, ctx("demo"))).toEqual(["forbidden_type@type"]);
    expect(codes(calls({ label: "x" } as never), ctx("technical"))).toEqual(["invalid_label@label"]);
  });

  it("checks remove and add_evidence items", () => {
    expect(codes({ op: "remove", ref: { key: "method:a.cpp#A::f" } }, ctx("technical"))).toEqual([]);
    expect(codes({ op: "remove", ref: { key: "calls(x->y)", link_type: "invokes" } }, ctx("technical"))).toEqual([
      "unknown_type@ref.link_type",
    ]);
    expect(
      codes({ op: "remove", ref: { key: "x", link_type: "foreign", graph: "other/x" } }, ctx("technical")),
    ).toEqual([]);
    expect(codes({ op: "remove", ref: {} as never }, ctx("technical"))).toEqual(["invalid_ref@ref"]);
    expect(codes({ op: "add_evidence", ref: { anchor: "application:demo" }, evidence: [] }, ctx("technical"))).toEqual([
      "evidence_required@evidence",
    ]);
    expect(
      codes(
        {
          op: "add_evidence",
          ref: { id: "l-depends_on-1" },
          evidence: [{ family: "human", polarity: "contradicts", target: { uri: "kanopai://w/1" } }],
        },
        ctx("technical"),
      ),
    ).toEqual([]);
    expect(codes({ op: "rename" } as never, ctx("technical"))).toEqual(["unknown_op@op"]);
  });
});
