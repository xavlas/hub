import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { Principal } from "../../src/contract/index.ts";
import { DEFAULT_FAMILIES_BY_KIND } from "../../src/contract/index.ts";
import {
  canReview,
  canWriteGraph,
  familyAllowed,
  globMatch,
  hasRole,
  isKanopaiError,
  loadPrincipals,
  mayActFor,
  parsePrincipals,
  SYSTEM_PRINCIPAL,
  sha256Hex,
} from "../../src/core/index.ts";

// compose/config/principals.yaml (DESIGN.md 10.4) plus a hashed-key principal and a team principal.
const FILE = `
principals:
  - id: steward
    kind: person
    team: platform
    display_name: Dev catalog steward
    roles: [steward, importer]
    api_key_env: KANOPAI_KEY_STEWARD
    write: { graphs: ["*"], anchors: ["*"] }
  - id: operator
    kind: person
    team: team-pilot
    display_name: Dev operator of the pilot team (owner of technical/pilot)
    roles: []
    api_key_env: KANOPAI_KEY_OPERATOR
    write: { graphs: ["*"], anchors: ["application:pilot", "repository:pilot"] }
  - id: codegraph-pilot
    kind: tool
    team: team-pilot
    display_name: CodeGraph producer for pilot
    roles: []
    api_key_env: KANOPAI_KEY_CODEGRAPH
    evidence_families: [tool, inference]
    write: { graphs: ["technical/pilot"], anchors: ["application:pilot", "repository:pilot"] }
    acts_for: [operator, team-pilot]
  - id: agent
    kind: tool
    team: platform
    display_name: Dev analysis agent (LLM skills)
    roles: []
    api_key_env: KANOPAI_KEY_AGENT
    evidence_families: [inference, document, code, configuration, contract]
    write: { graphs: ["landscape/*", "functional/*", "vocabulary/*", "workshop/*", "migration/*"], anchors: ["*"] }
    acts_for: [operator]
  - id: reader
    kind: tool
    team: platform
    display_name: Read-only agent
    roles: []
    api_key_env: KANOPAI_KEY_READER
    evidence_families: [inference]
    write: { graphs: [], anchors: [] }
  - id: billing
    kind: team
    team: team-billing
    api_key_sha256: ${sha256Hex("billing-key").toUpperCase()}
`;

const ENV = {
  KANOPAI_KEY_STEWARD: "dev-steward-key",
  KANOPAI_KEY_OPERATOR: "dev-operator-key",
  KANOPAI_KEY_CODEGRAPH: "dev-codegraph-key",
  KANOPAI_KEY_AGENT: "dev-agent-key",
  KANOPAI_KEY_READER: "dev-reader-key",
};

function errorOf(f: () => unknown): string {
  try {
    f();
  } catch (e) {
    if (isKanopaiError(e)) return `${e.code} ${e.message}`;
    throw e;
  }
  throw new Error("expected an error");
}

function principal(over: Partial<Principal> = {}): Principal {
  return {
    id: "p",
    kind: "person",
    team: "team-a",
    roles: [],
    evidence_families: [...DEFAULT_FAMILIES_BY_KIND.person],
    write: { graphs: [], anchors: [] },
    acts_for: [],
    ...over,
  };
}

describe("parsePrincipals", () => {
  const reg = parsePrincipals(FILE, ENV);

  it("loads every principal without key material", () => {
    expect(reg.all().map((p) => p.id)).toEqual([
      "steward",
      "operator",
      "codegraph-pilot",
      "agent",
      "reader",
      "billing",
    ]);
    expect(reg.get("codegraph-pilot")).toEqual({
      id: "codegraph-pilot",
      kind: "tool",
      team: "team-pilot",
      display_name: "CodeGraph producer for pilot",
      roles: [],
      evidence_families: ["tool", "inference"],
      write: { graphs: ["technical/pilot"], anchors: ["application:pilot", "repository:pilot"] },
      acts_for: ["operator", "team-pilot"],
    });
    expect(JSON.stringify(reg.all())).not.toMatch(/key|sha256/i);
    expect(reg.get("nobody")).toBeUndefined();
  });

  it("defaults families by kind, roles, write and acts_for", () => {
    expect(reg.get("steward")?.evidence_families).toEqual(DEFAULT_FAMILIES_BY_KIND.person);
    const billing = reg.get("billing");
    expect(billing?.evidence_families).toEqual(DEFAULT_FAMILIES_BY_KIND.team);
    expect(billing).toMatchObject({ roles: [], write: { graphs: [], anchors: [] }, acts_for: [] });
    expect("display_name" in (billing as object)).toBe(false);
    const tool = parsePrincipals("principals: [{id: t, kind: tool, team: x, api_key_env: K}]", { K: "k" });
    expect(tool.get("t")?.evidence_families).toEqual(DEFAULT_FAMILIES_BY_KIND.tool);
  });

  it("returns frozen principals", () => {
    const p = reg.get("steward") as Principal;
    expect(Object.isFrozen(p)).toBe(true);
    expect(Object.isFrozen(p.write.graphs)).toBe(true);
  });

  it("authenticates by api_key_env and by api_key_sha256", () => {
    expect(reg.authenticate("dev-operator-key")?.id).toBe("operator");
    expect(reg.authenticate("dev-codegraph-key")?.id).toBe("codegraph-pilot");
    expect(reg.authenticate("billing-key")?.id).toBe("billing");
  });

  it("refuses unknown, empty and missing keys", () => {
    expect(reg.authenticate("wrong")).toBeNull();
    expect(reg.authenticate("")).toBeNull();
    expect(reg.authenticate(undefined)).toBeNull();
  });

  it("loads a principal whose api_key_env is unset or empty, which cannot authenticate", () => {
    const partial = parsePrincipals(FILE, { ...ENV, KANOPAI_KEY_READER: undefined, KANOPAI_KEY_AGENT: "" });
    expect(partial.get("reader")).toBeDefined();
    expect(partial.get("agent")).toBeDefined();
    expect(partial.authenticate("dev-reader-key")).toBeNull();
    expect(partial.authenticate("")).toBeNull();
    expect(partial.authenticate("dev-steward-key")?.id).toBe("steward");
  });

  it("never authenticates the system principal and reserves its id", () => {
    expect(reg.all().some((p) => p.id === SYSTEM_PRINCIPAL.id)).toBe(false);
    expect(
      errorOf(() => parsePrincipals("principals: [{id: kanopai, kind: tool, team: x, api_key_env: K}]", {})),
    ).toMatch(/reserved/);
  });

  it.each([
    [
      "duplicate ids",
      "principals: [{id: a, kind: tool, team: x, api_key_env: K}, {id: a, kind: tool, team: y, api_key_env: L}]",
      /duplicate principal id "a"/,
    ],
    [
      "shared keys",
      "principals: [{id: a, kind: tool, team: x, api_key_env: K}, {id: b, kind: tool, team: y, api_key_env: L}]",
      /same API key/,
    ],
    ["no key", "principals: [{id: a, kind: tool, team: x}]", /exactly one of api_key_env or api_key_sha256/],
    [
      "two keys",
      `principals: [{id: a, kind: tool, team: x, api_key_env: K, api_key_sha256: "${"0".repeat(64)}"}]`,
      /exactly one of/,
    ],
    [
      "an unquoted all-digit sha256",
      `principals: [{id: a, kind: tool, team: x, api_key_sha256: ${"1".repeat(64)}}]`,
      /must be a quoted string/,
    ],
    [
      "a short sha256",
      "principals: [{id: a, kind: tool, team: x, api_key_sha256: abc}]",
      /api_key_sha256: must be 64 hex/,
    ],
    ["a bad id", "principals: [{id: A, kind: tool, team: x, api_key_env: K}]", /principals\.0\.id/],
    ["a bad kind", "principals: [{id: a, kind: robot, team: x, api_key_env: K}]", /principals\.0\.kind/],
    ["an unknown role", "principals: [{id: a, kind: tool, team: x, api_key_env: K, roles: [admin]}]", /roles/],
    [
      "an unknown family",
      "principals: [{id: a, kind: tool, team: x, api_key_env: K, evidence_families: [magic]}]",
      /evidence_families/,
    ],
    [
      "an unknown field",
      "principals: [{id: a, kind: tool, team: x, api_key_env: K, api_key: secret}]",
      /principals\.0/,
    ],
    ["a missing list", "other: []", /\(root\)|principals/],
    ["invalid YAML", "principals: [", /not valid YAML/],
    ["duplicate YAML keys", "principals: []\nprincipals: []", /not valid YAML/],
  ])("rejects %s", (_name, yaml, message) => {
    const err = errorOf(() => parsePrincipals(yaml, { K: "same", L: "same" }));
    expect(err).toMatch(/^INVALID_ARGUMENT principals file: /);
    expect(err).toMatch(message);
  });
});

describe("solo_reviewer (single-workstation review mode, DESIGN.md 5.7)", () => {
  it("is unset unless the file declares it", () => {
    expect(parsePrincipals(FILE, ENV).soloReviewer).toBeUndefined();
  });

  it("names a person principal of the file", () => {
    expect(parsePrincipals(`solo_reviewer: steward\n${FILE}`, ENV).soloReviewer).toBe("steward");
  });

  it.each([
    ["a tool", "agent"],
    ["a team", "billing"],
    ["an unknown id", "nobody"],
  ])("refuses %s", (_name, id) => {
    expect(errorOf(() => parsePrincipals(`solo_reviewer: ${id}\n${FILE}`, ENV))).toMatch(
      new RegExp(`INVALID_ARGUMENT principals file: solo_reviewer "${id}" must name a person`),
    );
  });
});

describe("referent (who manages keys at run time, DESIGN.md 6.2)", () => {
  it("is unset when the file names neither a referent nor a solo reviewer", () => {
    expect(parsePrincipals(FILE, ENV).referent).toBeUndefined();
  });

  it("is the referent of the file, else its solo reviewer", () => {
    expect(parsePrincipals(`referent: operator\n${FILE}`, ENV).referent).toBe("operator");
    expect(parsePrincipals(`solo_reviewer: steward\n${FILE}`, ENV).referent).toBe("steward");
    expect(parsePrincipals(`referent: operator\nsolo_reviewer: steward\n${FILE}`, ENV).referent).toBe("operator");
  });

  it.each([
    ["a tool", "agent"],
    ["an unknown id", "nobody"],
  ])("refuses %s", (_name, id) => {
    expect(errorOf(() => parsePrincipals(`referent: ${id}\n${FILE}`, ENV))).toMatch(
      new RegExp(`INVALID_ARGUMENT principals file: referent "${id}" must name a person`),
    );
  });
});

describe("loadPrincipals", () => {
  const dir = mkdtempSync(join(tmpdir(), "kanopai-principals-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("reads the file and logs principals without a key", () => {
    const file = join(dir, "principals.yaml");
    writeFileSync(file, FILE);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const reg = loadPrincipals(file, { ...ENV, KANOPAI_KEY_READER: undefined });
    expect(reg.authenticate("dev-steward-key")?.id).toBe("steward");
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toMatch(/"reader"/);
    warn.mockRestore();
  });

  it("refuses to start with KANOPAI_REQUIRE_KEYS=1 when a key variable is unset or empty, naming the principals", () => {
    const file = join(dir, "require.yaml");
    writeFileSync(file, FILE);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const env = { ...ENV, KANOPAI_REQUIRE_KEYS: "1", KANOPAI_KEY_READER: "" };
    const err = errorOf(() => loadPrincipals(file, env));
    expect(err).toMatch(/^INVALID_ARGUMENT KANOPAI_REQUIRE_KEYS=1 .*reader/);
    expect(warn.mock.calls.map((c) => String(c[0])).join("\n")).toMatch(/"reader"/);
    expect(loadPrincipals(file, { ...env, KANOPAI_KEY_READER: "dev-reader-key" }).get("reader")).toBeDefined();
    expect(() => loadPrincipals(file, { ...env, KANOPAI_REQUIRE_KEYS: undefined })).not.toThrow();
    warn.mockRestore();
  });

  it("ships no key value in compose/config/principals.yaml", () => {
    const text = readFileSync(join(import.meta.dirname, "../../../compose/config/principals.yaml"), "utf8");
    expect(text).not.toMatch(/dev-[a-z]+-key/);
    expect(text).not.toMatch(/api_key_sha256/);
  });

  it("fails with INVALID_ARGUMENT when the file cannot be read", () => {
    expect(errorOf(() => loadPrincipals(join(dir, "missing.yaml"), {}))).toMatch(/^INVALID_ARGUMENT .*cannot read/);
  });
});

describe("SYSTEM_PRINCIPAL", () => {
  it("is the kanopai tool steward of the platform team, with tool evidence only", () => {
    expect(SYSTEM_PRINCIPAL).toMatchObject({
      id: "kanopai",
      kind: "tool",
      team: "platform",
      roles: ["steward"],
      evidence_families: ["tool"],
    });
    expect(Object.isFrozen(SYSTEM_PRINCIPAL)).toBe(true);
    expect(canWriteGraph(SYSTEM_PRINCIPAL, { id: "governance", scope: [] }, [])).toBe(true);
    expect(canReview(SYSTEM_PRINCIPAL, { id: "governance", owner: "role:steward" })).toBe(false);
  });
});

describe("globMatch", () => {
  it.each([
    ["*", "", true],
    ["*", "anything/at all", true],
    ["technical/pilot", "technical/pilot", true],
    ["technical/pilot", "technical/pilot2", false],
    ["functional/*", "functional/billing", true],
    ["functional/*", "functional/", true],
    ["functional/*", "functionalx/billing", false],
    ["*/pilot", "technical/pilot", true],
    ["*/pilot", "technical/pilotx", false],
    ["a*b*c", "abc", true],
    ["a*b*c", "aXbYc", true],
    ["a*b*c", "acb", false],
    ["a*a", "a", false],
    ["ab*ba", "aba", false],
    ["*b*", "abc", true],
    ["*b*", "ac", false],
    ["a.b", "aXb", false],
    ["a?", "ab", false],
    ["application:*", "application:pilot", true],
    ["application:*", "repository:pilot", false],
  ])("%s matches %s: %s", (pattern, value, out) => {
    expect(globMatch(pattern, value)).toBe(out);
  });
});

describe("canWriteGraph", () => {
  const reg = parsePrincipals(FILE, ENV);
  const codegraph = reg.get("codegraph-pilot") as Principal;
  const agent = reg.get("agent") as Principal;
  const technical = { id: "technical/pilot", scope: ["application:pilot", "repository:pilot"] };

  it("requires a graph glob and every touched anchor", () => {
    expect(canWriteGraph(codegraph, technical, [])).toBe(true);
    expect(canWriteGraph(codegraph, technical, ["application:pilot"])).toBe(true);
    expect(canWriteGraph(codegraph, technical, ["application:billing"])).toBe(false);
    expect(canWriteGraph(codegraph, { ...technical, id: "technical/billing" }, [])).toBe(false);
    expect(canWriteGraph(codegraph, { ...technical, scope: ["application:billing", "repository:billing"] }, [])).toBe(
      false,
    );
  });

  it("checks the graph scope as touched anchors", () => {
    const operator = reg.get("operator") as Principal;
    expect(canWriteGraph(operator, { id: "functional/pilot", scope: ["application:pilot"] }, [])).toBe(true);
    expect(canWriteGraph(operator, { id: "functional/billing", scope: ["application:billing"] }, [])).toBe(false);
  });

  it("uses wildcards on graphs and anchors", () => {
    expect(canWriteGraph(agent, { id: "functional/billing", scope: ["application:billing"] }, ["team:x"])).toBe(true);
    expect(canWriteGraph(agent, { id: "technical/billing", scope: ["application:billing"] }, [])).toBe(false);
  });

  it("refuses everything to a principal without write rights", () => {
    const reader = reg.get("reader") as Principal;
    expect(canWriteGraph(reader, { id: "anchors", scope: [] }, [])).toBe(false);
  });
});

// PROCESS-GATEWAYS-BRIEF decision 3 (DECISIONS 26.1): the second agentic pass, which finds the code of a gateway or an
// event, records the link in the process graph as the principal agent, with code evidence.
describe("the shipped agent principal", () => {
  const FILES = {
    compose: join(import.meta.dirname, "../../../compose/config/principals.yaml"),
    zip: join(import.meta.dirname, "../../../scripts/package/template/config/principals.yaml"),
  };
  const keys = (text: string) =>
    Object.fromEntries([...text.matchAll(/api_key_env: (\w+)/g)].map((m) => [m[1], `test-${m[1]}`]));

  it.each(Object.entries(FILES))(
    "writes process/* and the reader graphs, with code evidence, in the %s file",
    (_, file) => {
      const text = readFileSync(file, "utf8");
      const agent = parsePrincipals(text, keys(text)).get("agent") as Principal;
      expect(agent.kind).toBe("tool");
      expect(agent.write.graphs).toContain("process/*");
      expect(familyAllowed(agent, "code")).toBe(true);
      expect(familyAllowed(agent, "configuration")).toBe(true);
      const order = { id: "process/ofbiz-order", scope: ["application:ofbiz-order"] };
      expect(canWriteGraph(agent, order, ["application:ofbiz-order"])).toBe(true);
      // the agent contributes to the graphs of the readers (keep_contributions) and still never reviews
      for (const id of ["technical/ofbiz", "web_ui/ofbiz-order", "transaction_engine/ofbiz-order", "database/ofbiz"])
        expect(canWriteGraph(agent, { id, scope: ["application:ofbiz"] }, ["application:ofbiz"]), id).toBe(true);
      expect(canReview(agent, { id: "technical/ofbiz", owner: "operator" })).toBe(false);
    },
  );
});

describe("canReview", () => {
  const steward = principal({ id: "steward", team: "platform", roles: ["steward"] });

  it.each<{ name: string; p: Principal; owner: string; out: boolean }>([
    {
      name: "a person of the owner team",
      p: principal({ team: "team-pilot" }),
      owner: "team-pilot",
      out: true,
    },
    { name: "the owner person", p: principal({ id: "alice", team: "x" }), owner: "alice", out: true },
    { name: "a person of another team", p: principal({ team: "team-billing" }), owner: "team-pilot", out: false },
    {
      name: "a team principal that is the owner",
      p: principal({ kind: "team", id: "team-pilot", team: "platform" }),
      owner: "team-pilot",
      out: true,
    },
    {
      name: "a team principal of the owner team",
      p: principal({ kind: "team", id: "ops", team: "team-pilot" }),
      owner: "team-pilot",
      out: true,
    },
    {
      name: "a team principal of another team",
      p: principal({ kind: "team", id: "ops", team: "x" }),
      owner: "team-pilot",
      out: false,
    },
    { name: "a steward on any graph", p: steward, owner: "team-pilot", out: true },
    { name: "a steward on a steward graph", p: steward, owner: "role:steward", out: true },
    {
      name: "a non-steward on a steward graph",
      p: principal({ team: "role:steward" }),
      owner: "role:steward",
      out: false,
    },
    {
      name: "a tool of the owner team",
      p: principal({ kind: "tool", team: "team-pilot" }),
      owner: "team-pilot",
      out: false,
    },
    { name: "a steward tool", p: principal({ kind: "tool", roles: ["steward"] }), owner: "role:steward", out: false },
  ])("$name: $out", ({ p, owner, out }) => {
    expect(canReview(p, { id: "g", owner })).toBe(out);
  });
});

describe("hasRole and familyAllowed", () => {
  it("read the principal's lists", () => {
    const p = principal({ roles: ["importer"], evidence_families: ["tool", "inference"] });
    expect(hasRole(p, "importer")).toBe(true);
    expect(hasRole(p, "steward")).toBe(false);
    expect(familyAllowed(p, "tool")).toBe(true);
    expect(familyAllowed(p, "human")).toBe(false);
    expect(familyAllowed({ evidence_families: [...DEFAULT_FAMILIES_BY_KIND.person] }, "tool")).toBe(false);
  });
});

describe("mayActFor", () => {
  const tool = principal({
    id: "codegraph",
    kind: "tool",
    team: "team-pilot",
    acts_for: ["operator", "team-pilot"],
  });
  const person = principal({ id: "alice", kind: "person", team: "team-a", acts_for: ["bob"] });
  const team = principal({ id: "ops", kind: "team", team: "platform", acts_for: ["team-b"] });

  it.each<{ name: string; p: Principal; obo: { person?: string; team?: string } | undefined; out: boolean }>([
    { name: "nothing claimed", p: tool, obo: undefined, out: true },
    { name: "an empty claim", p: tool, obo: {}, out: true },
    { name: "a tool for a listed person", p: tool, obo: { person: "operator" }, out: true },
    {
      name: "a tool for a listed person and team",
      p: tool,
      obo: { person: "operator", team: "team-pilot" },
      out: true,
    },
    { name: "a tool for an unlisted person", p: tool, obo: { person: "mallory" }, out: false },
    { name: "a tool for an unlisted team", p: tool, obo: { person: "operator", team: "team-x" }, out: false },
    { name: "a team for a listed team", p: team, obo: { team: "team-b" }, out: true },
    { name: "a team for an unlisted person", p: team, obo: { person: "bob" }, out: false },
    { name: "a person for itself", p: person, obo: { person: "alice", team: "team-a" }, out: true },
    { name: "a person for another person, even listed", p: person, obo: { person: "bob" }, out: false },
    { name: "a person for another team", p: person, obo: { team: "team-b" }, out: false },
  ])("$name: $out", ({ p, obo, out }) => {
    expect(mayActFor(p, obo)).toBe(out);
  });
});
