import { describe, expect, it } from "vitest";
import type { EvidenceSpec, RelationClass } from "../../src/contract/index.ts";
import { RELATION_CLASSES } from "../../src/contract/index.ts";
import {
  anchorNodeId,
  canonicalJson,
  canonRef,
  classOfLinkId,
  defaultLinkKey,
  eventId,
  evidenceId,
  isKanopaiError,
  isNodeId,
  KanopaiError,
  linkId,
  newGovernanceKey,
  newSubmissionId,
  nodeId,
  parseAnchorId,
  refToId,
  sha256Hex,
  stableHash,
} from "../../src/core/index.ts";

describe("canonicalJson", () => {
  it("sorts object keys at every depth and writes no whitespace", () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: "x" } })).toBe(
      '{"a":{"c":"x","d":[3,{"y":2,"z":1}]},"b":1}',
    );
  });

  it("gives the same text whatever the insertion order", () => {
    expect(canonicalJson({ x: 1, y: [1, 2] })).toBe(canonicalJson({ y: [1, 2], x: 1 }));
  });

  it("keeps arrays in order", () => {
    expect(canonicalJson([3, 1, 2])).toBe("[3,1,2]");
  });

  it("drops undefined in objects and writes null for undefined in arrays", () => {
    expect(canonicalJson({ a: undefined, b: null, c: 1 })).toBe('{"b":null,"c":1}');
    expect(canonicalJson([1, undefined, 2])).toBe("[1,null,2]");
  });

  it("writes scalars like JSON", () => {
    expect(canonicalJson('é"\n')).toBe(JSON.stringify('é"\n'));
    expect(canonicalJson(true)).toBe("true");
    expect(canonicalJson(false)).toBe("false");
    expect(canonicalJson(null)).toBe("null");
    expect(canonicalJson(-0)).toBe("0");
    expect(canonicalJson(1.5e-7)).toBe("1.5e-7");
  });

  it("uses toJSON (dates)", () => {
    expect(canonicalJson({ at: new Date("2026-10-13T00:00:00.000Z") })).toBe('{"at":"2026-10-13T00:00:00.000Z"}');
  });

  it("allows a shared, non-cyclic reference", () => {
    const shared = { a: 1 };
    expect(canonicalJson({ x: shared, y: shared })).toBe('{"x":{"a":1},"y":{"a":1}}');
  });

  it.each([NaN, Infinity, -Infinity])("rejects %s", (n) => {
    expect(() => canonicalJson({ n })).toThrow(TypeError);
  });

  it("rejects cycles, undefined at the top, functions, symbols and bigints", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => canonicalJson(cyclic)).toThrow(/cyclic/);
    const arr: unknown[] = [];
    arr.push(arr);
    expect(() => canonicalJson(arr)).toThrow(/cyclic/);
    expect(() => canonicalJson(undefined)).toThrow(TypeError);
    expect(() => canonicalJson({ f: () => 1 })).toThrow(TypeError);
    expect(() => canonicalJson(Symbol("s"))).toThrow(TypeError);
    expect(() => canonicalJson(1n)).toThrow(TypeError);
  });
});

describe("hashing", () => {
  it("sha256Hex is the standard digest", () => {
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("stableHash is a prefix of the digest of the canonical JSON", () => {
    expect(stableHash({ b: 1, a: 2 })).toBe(sha256Hex('{"a":2,"b":1}').slice(0, 24));
    expect(stableHash({ a: 2, b: 1 }, 8)).toHaveLength(8);
    expect(stableHash("x")).toHaveLength(24);
  });
});

describe("node and link ids", () => {
  it("are deterministic and follow section 5.1", () => {
    const expected = `n-${sha256Hex("technical/pilot\u0000method:a.cpp#X::f").slice(0, 24)}`;
    expect(nodeId("technical/pilot", "method:a.cpp#X::f")).toBe(expected);
    expect(nodeId("technical/pilot", "method:a.cpp#X::f")).toBe(expected);
    expect(linkId("technical/pilot", "depends_on", "k")).toBe(
      `l-depends_on-${sha256Hex("technical/pilot\u0000k").slice(0, 24)}`,
    );
  });

  it("separate graph and key so that concatenations do not collide", () => {
    expect(nodeId("ab", "c")).not.toBe(nodeId("a", "bc"));
    expect(nodeId("g", "k")).not.toBe(nodeId("h", "k"));
  });

  it("anchor ids live in graph anchors", () => {
    expect(anchorNodeId("application:pilot")).toBe(nodeId("anchors", "application:pilot"));
  });

  it("isNodeId recognises node ids only", () => {
    expect(isNodeId(nodeId("g", "k"))).toBe(true);
    expect(isNodeId(linkId("g", "contains", "k"))).toBe(false);
    expect(isNodeId("n-123")).toBe(false);
    expect(isNodeId(`${nodeId("g", "k")}0`)).toBe(false);
  });

  it.each(RELATION_CLASSES)("classOfLinkId round-trips %s", (cls) => {
    expect(classOfLinkId(linkId("g", cls, "k"))).toBe(cls);
  });

  it("classOfLinkId rejects what is not a link id", () => {
    expect(classOfLinkId(nodeId("g", "k"))).toBeNull();
    expect(classOfLinkId("l-calls-0123456789abcdef01234567")).toBeNull();
    expect(classOfLinkId("l-depends_on-xyz")).toBeNull();
    expect(classOfLinkId("")).toBeNull();
  });
});

describe("parseAnchorId", () => {
  it.each([
    ["application:pilot", { type: "application", slug: "pilot" }],
    ["external_system:sap-fi.v2", { type: "external_system", slug: "sap-fi.v2" }],
    ["team:team_pilot", { type: "team", slug: "team_pilot" }],
  ] as const)("%s", (id, out) => {
    expect(parseAnchorId(id)).toEqual(out);
  });

  it.each([
    "pilot",
    "application:",
    "application:Pilot",
    "application:-x",
    "database:pilot",
    "application:a:b",
    `application:${"a".repeat(64)}`,
  ])("rejects %s", (id) => {
    expect(parseAnchorId(id)).toBeNull();
  });
});

describe("canonRef and defaultLinkKey", () => {
  const g = "technical/pilot";

  it("canon gives the key, <graph>::<key>, @<anchor> or #<id>", () => {
    expect(canonRef({ key: "method:a" }, g)).toBe("method:a");
    expect(canonRef({ key: "method:a", graph: g }, g)).toBe("method:a");
    expect(canonRef({ key: "rule:r1", graph: "functional/billing" }, g)).toBe("functional/billing::rule:r1");
    expect(canonRef({ anchor: "application:pilot" }, g)).toBe("@application:pilot");
    expect(canonRef({ id: "n-0123456789abcdef01234567" }, g)).toBe("#n-0123456789abcdef01234567");
  });

  it("golden values", () => {
    expect(defaultLinkKey("calls", { key: "method:a.cpp#X::f" }, { key: "method:b.cpp#Y::g" }, g)).toBe(
      "calls(method:a.cpp#X::f->method:b.cpp#Y::g)",
    );
    expect(
      defaultLinkKey("implements_rule", { key: "method:a.cpp#X::f", graph: g }, { key: "rule:R1" }, "functional/demo"),
    ).toBe("implements_rule(technical/pilot::method:a.cpp#X::f->rule:R1)");
    expect(
      defaultLinkKey(
        "application_has_repository",
        { key: "application:pilot" },
        { anchor: "repository:pilot" },
        "anchors",
      ),
    ).toBe("application_has_repository(application:pilot->@repository:pilot)");
  });

  it("rejects a malformed ref", () => {
    expect(() => canonRef({} as never, g)).toThrow(KanopaiError);
    expect(() => canonRef(null as never, g)).toThrow(KanopaiError);
  });
});

describe("refToId", () => {
  const g = "functional/demo";
  const classes: Record<string, RelationClass> = { implements_rule: "implements", calls: "depends_on" };
  const linkClassOf = (_graph: string, type: string): RelationClass => {
    const c = classes[type];
    if (c === undefined) throw new Error(`unknown ${type}`);
    return c;
  };
  const code = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      return isKanopaiError(e) ? e.code : "other";
    }
    return null;
  };

  it("resolves a node by key in the submission graph", () => {
    expect(refToId({ key: "rule:R1" }, g, linkClassOf)).toBe(nodeId(g, "rule:R1"));
  });

  it("resolves a node by key in another graph", () => {
    expect(refToId({ key: "method:x", graph: "technical/demo" }, g, linkClassOf)).toBe(
      nodeId("technical/demo", "method:x"),
    );
  });

  it("resolves a link by key with link_type, asking its class for the right graph", () => {
    const seen: string[] = [];
    const id = refToId({ key: "calls(a->b)", graph: "technical/demo", link_type: "calls" }, g, (graph, type) => {
      seen.push(graph);
      return linkClassOf(graph, type);
    });
    expect(id).toBe(linkId("technical/demo", "depends_on", "calls(a->b)"));
    expect(seen).toEqual(["technical/demo"]);
  });

  it("without link_type a key designates a node", () => {
    expect(refToId({ key: "calls(a->b)" }, g, linkClassOf)).toBe(nodeId(g, "calls(a->b)"));
  });

  it("resolves an anchor", () => {
    expect(refToId({ anchor: "application:demo" }, g, linkClassOf)).toBe(anchorNodeId("application:demo"));
  });

  it("passes kernel ids through", () => {
    const n = nodeId("x", "y");
    const l = linkId("x", "same_as", "y");
    expect(refToId({ id: n }, g, linkClassOf)).toBe(n);
    expect(refToId({ id: l }, g, linkClassOf)).toBe(l);
  });

  it("throws INVALID_ARGUMENT on every malformed form", () => {
    expect(code(() => refToId({ id: "n-nope" }, g, linkClassOf))).toBe("INVALID_ARGUMENT");
    expect(code(() => refToId({ anchor: "pilot" }, g, linkClassOf))).toBe("INVALID_ARGUMENT");
    expect(code(() => refToId({ key: "" }, g, linkClassOf))).toBe("INVALID_ARGUMENT");
    expect(code(() => refToId({ key: "k", link_type: "unknown" }, g, linkClassOf))).toBe("INVALID_ARGUMENT");
    expect(code(() => refToId({ nothing: 1 } as never, g, linkClassOf))).toBe("INVALID_ARGUMENT");
  });

  it("keeps a KanopaiError thrown by linkClassOf", () => {
    const err = new KanopaiError("NOT_FOUND", "no such graph");
    expect(() =>
      refToId({ key: "k", link_type: "calls" }, g, () => {
        throw err;
      }),
    ).toThrow(err);
  });
});

describe("evidenceId", () => {
  const spec: EvidenceSpec = { family: "code", target: { element: { key: "method:a" } }, citation: "a.cpp:10" };

  it("is equal for an inline spec with and without the default polarity", () => {
    expect(evidenceId({ holderId: "n-1", spec })).toBe(
      evidenceId({ holderId: "n-1", spec: { ...spec, polarity: "supports" } }),
    );
  });

  it("ignores undefined fields, empty overrules and the order of overrules", () => {
    const base = evidenceId({ holderId: "n-1", spec });
    expect(evidenceId({ holderId: "n-1", spec: { ...spec, note: undefined, overrules: [] } })).toBe(base);
    expect(evidenceId({ holderId: "n-1", spec: { ...spec, overrules: ["e-b", "e-a"] } })).toBe(
      evidenceId({ holderId: "n-1", spec: { ...spec, overrules: ["e-a", "e-b", "e-a"] } }),
    );
  });

  it("differs by holder, polarity and content", () => {
    const base = evidenceId({ holderId: "n-1", spec });
    expect(evidenceId({ holderId: "n-2", spec })).not.toBe(base);
    expect(evidenceId({ holderId: "n-1", spec: { ...spec, polarity: "contradicts" } })).not.toBe(base);
    expect(evidenceId({ holderId: "n-1", spec: { ...spec, citation: "a.cpp:11" } })).not.toBe(base);
  });

  it("shared evidence is identified by submission and catalog key", () => {
    const id = evidenceId({ submissionId: "s-20261013T153012Z-3f9a", ref: "run" });
    expect(id).toMatch(/^e-[0-9a-f]{24}$/);
    expect(evidenceId({ submissionId: "s-20261013T153012Z-3f9a", ref: "run" })).toBe(id);
    expect(evidenceId({ submissionId: "s-20261013T153012Z-3f9a", ref: "files" })).not.toBe(id);
    expect(evidenceId({ submissionId: "s-other", ref: "run" })).not.toBe(id);
  });

  it("does not mix shared and inline spaces", () => {
    expect(evidenceId({ submissionId: "n-1", ref: "x" })).not.toBe(
      evidenceId({ holderId: "n-1", spec: { family: "tool", target: { uri: "x" } } }),
    );
  });
});

describe("eventId", () => {
  it("is deterministic over (submission, element, kind, discriminator)", () => {
    const id = eventId("s-1", "n-1", "status_changed");
    expect(id).toMatch(/^v-[0-9a-f]{24}$/);
    expect(eventId("s-1", "n-1", "status_changed")).toBe(id);
    expect(eventId("s-1", "n-1", "level_changed")).not.toBe(id);
    expect(eventId("s-2", "n-1", "status_changed")).not.toBe(id);
    expect(eventId("s-1", "n-2", "status_changed")).not.toBe(id);
    expect(eventId("s-1", "n-1", "notification", "team-a")).not.toBe(eventId("s-1", "n-1", "notification", "team-b"));
    expect(eventId("s-1", "n-1", "notification", "team-a")).not.toBe(eventId("s-1", "n-1", "notification"));
  });
});

describe("submission ids and governance keys", () => {
  const now = new Date("2026-10-13T15:30:12.345Z");

  it("have the documented shape", () => {
    expect(newSubmissionId(now)).toMatch(/^s-20261013T153012Z-[0-9a-f]{16}$/);
    expect(newGovernanceKey("proposal", now)).toMatch(/^proposal:20261013T153012Z-[0-9a-f]{16}$/);
    expect(newGovernanceKey("commitment")).toMatch(/^commitment:\d{8}T\d{6}Z-[0-9a-f]{16}$/);
    expect(newSubmissionId()).toMatch(/^s-\d{8}T\d{6}Z-[0-9a-f]{16}$/);
  });

  it("do not collide within the same second", () => {
    const ids = new Set(Array.from({ length: 20000 }, () => newSubmissionId(now)));
    const keys = new Set(Array.from({ length: 20000 }, () => newGovernanceKey("proposal", now)));
    expect(ids.size).toBe(20000);
    expect(keys.size).toBe(20000);
  });

  it("sort by creation time", () => {
    const a = newSubmissionId(new Date("2026-10-13T09:59:59Z"));
    const b = newSubmissionId(new Date("2026-10-13T10:00:00Z"));
    const c = newSubmissionId(new Date("2027-01-01T00:00:00Z"));
    expect([c, a, b].sort()).toEqual([a, b, c]);
  });
});
