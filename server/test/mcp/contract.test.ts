import { describe, expect, it } from "vitest";
import {
  ANCHOR_TYPES,
  COMPLETENESS_KINDS,
  CONFIDENCE_LEVELS,
  DEFAULT_HINTS,
  ERROR_CODES,
  EVIDENCE_FAMILIES,
  FAMILY_CAP,
  GAP_REASONS,
  LIMITS,
  LINK_STATES,
  META_ONTOLOGY_VERSION,
  REL_TYPE,
  RELATION_CLASSES,
  STATUSES,
  WRITE_CONTRACT_QUESTIONS,
} from "../../src/contract/index.ts";
import { McpToolError, toolErrorOf } from "../../src/mcp/errors.ts";
import { describeContract, loadServerConfig, TOOL_NAMES } from "../../src/mcp/index.ts";
import { OUTPUTS } from "../../src/mcp/schemas.ts";

const cfg = { readLayerUrl: "bolt://localhost:7687", readerUser: "kanopai_reader" };

describe("describeContract", () => {
  const d = describeContract(cfg);

  it("validates against its output schema", () => {
    expect(OUTPUTS.describe_contract.safeParse(d).success).toBe(true);
  });

  it("covers every value of the vocabulary, in order", () => {
    expect(d.meta_ontology_version).toBe(META_ONTOLOGY_VERSION);
    expect(d.relation_classes.map((c) => c.name)).toEqual([...RELATION_CLASSES]);
    for (const c of d.relation_classes) {
      expect(c.neo4j_type).toBe(REL_TYPE[c.name]);
      expect(c.definition.length).toBeGreaterThan(5);
    }
    expect(d.evidence_families.map((f) => f.name)).toEqual([...EVIDENCE_FAMILIES]);
    for (const f of d.evidence_families) {
      expect(f.cap).toBe(FAMILY_CAP[f.name]);
      expect(f.verified_by.length).toBeGreaterThan(5);
    }
    expect(d.confidence_levels).toEqual([...CONFIDENCE_LEVELS]);
    expect(d.statuses.map((s) => s.name)).toEqual([...STATUSES]);
    expect(d.link_states.map((s) => s.name)).toEqual([...LINK_STATES]);
    expect(d.link_state_causes).toContain("code_changed");
    expect(d.explanation_cases).toContain("code_changed_link");
    expect(d.retired_causes).toEqual(["replace_scope", "removed", "endpoint_removed"]);
    expect(d.gap_reasons).toEqual([...GAP_REASONS]);
    expect(d.anchor_types).toEqual([...ANCHOR_TYPES]);
    expect(d.completeness_kinds.map((k) => k.kind)).toEqual([...COMPLETENESS_KINDS]);
    expect(d.errors).toEqual(ERROR_CODES.map((code) => ({ code, hint: DEFAULT_HINTS[code] })));
    expect(d.write_contract).toHaveLength(9);
    expect(d.write_contract.map((q) => q.question)).toEqual(WRITE_CONTRACT_QUESTIONS.map((q) => q.question));
  });

  it("names only existing operations in the write contract", () => {
    for (const q of d.write_contract) {
      for (const op of q.answered_by) expect(TOOL_NAMES as readonly string[]).toContain(op);
    }
  });

  it("serves every limit in snake case", () => {
    expect(Object.keys(d.limits)).toHaveLength(Object.keys(LIMITS).length);
    expect(d.limits.append_items).toBe(LIMITS.appendItems);
    expect(d.limits.traverse_depth).toBe(LIMITS.traverseDepth);
    expect(d.limits.http_body_bytes).toBe(LIMITS.httpBodyBytes);
  });

  it("states the conventions and the read-layer access, read-only by convention", () => {
    for (const k of [
      "refs",
      "pagination",
      "partition",
      "retired",
      "applying_graphs",
      "errors",
      "arbitration",
      "proposals",
      "realization",
      "verdicts",
    ]) {
      expect(d.conventions[k], k).toBeTruthy();
    }
    expect(d.conventions.realization).toContain("Only a person confirms; the code may assert.");
    expect(d.conventions.verdicts).toContain('verdict "unresolvable"');
    expect(d.read_layer).toEqual({
      bolt_url: "bolt://localhost:7687",
      user: "kanopai_reader",
      documentation: "docs/READ-LAYER.md",
      read_only: "by convention only (Neo4j Community has no role-based access control)",
    });
  });
});

describe("toolErrorOf", () => {
  it("keeps the fields of a coded error and defaults the hint", () => {
    expect(toolErrorOf(new McpToolError("CONFLICT", "moved"))).toEqual({
      code: "CONFLICT",
      message: "moved",
      hint: DEFAULT_HINTS.CONFLICT,
    });
    const e = Object.assign(new Error("bad"), { code: "VALIDATION_FAILED", hint: "fix", details: [{ index: 1 }] });
    expect(toolErrorOf(e)).toEqual({ code: "VALIDATION_FAILED", message: "bad", hint: "fix", details: [{ index: 1 }] });
  });

  it("maps unknown codes, non-errors and plain errors to INTERNAL", () => {
    expect(toolErrorOf(Object.assign(new Error("x"), { code: "ENOENT" })).code).toBe("INTERNAL");
    expect(toolErrorOf("string").code).toBe("INTERNAL");
    expect(toolErrorOf(null).hint).toBe(DEFAULT_HINTS.INTERNAL);
  });
});

describe("loadServerConfig", () => {
  it("defaults to the dev compose values", () => {
    const c = loadServerConfig({});
    expect(c.port).toBe(3000);
    expect(c.instance).toBe("local");
    expect(c.store).toEqual({
      uri: "bolt://localhost:7687",
      user: "neo4j",
      password: "kanopai-dev-neo4j",
      readerUser: "kanopai_reader",
      readerPassword: "kanopai-dev-reader",
    });
    expect(c.readLayerUrl).toBe("bolt://localhost:7687");
    expect(c.catalogDir).toMatch(/catalog$/);
    expect(c.principalsFile).toMatch(/compose\/config\/principals\.yaml$/);
    expect(c.audiencesFile).toMatch(/compose\/config\/audiences\.yaml$/);
    expect(c.seedFile).toBeNull();
    expect(c.host).toBeNull();
    expect(c.version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("reads the environment of the compose file", () => {
    const c = loadServerConfig({
      NEO4J_URI: "bolt://neo4j:7687",
      NEO4J_USER: "neo4j",
      NEO4J_PASSWORD: "pw",
      NEO4J_DATABASE: "neo4j",
      KANOPAI_READER_USER: "reader",
      KANOPAI_READER_PASSWORD: "rpw",
      KANOPAI_READ_LAYER_URL: "bolt://localhost:7687",
      KANOPAI_PRINCIPALS: "/config/principals.yaml",
      KANOPAI_AUDIENCES: "/config/audiences.yaml",
      KANOPAI_SEED_FILE: "/config/seed-anchors.yaml",
      KANOPAI_SEED_PRINCIPAL: "steward",
      KANOPAI_SEED_REVIEWER: "steward-2",
      KANOPAI_CATALOG: "/app/catalog",
      KANOPAI_DATA: "/data",
      KANOPAI_PORT: "3000",
      KANOPAI_HOST: "127.0.0.1",
      KANOPAI_INSTANCE: "hub-dev",
      KANOPAI_CONNECT_RETRIES: "5",
      KANOPAI_CONNECT_RETRY_MS: "100",
    });
    expect(c).toMatchObject({
      port: 3000,
      host: "127.0.0.1",
      instance: "hub-dev",
      readLayerUrl: "bolt://localhost:7687",
      readerUser: "reader",
      catalogDir: "/app/catalog",
      dataDir: "/data",
      principalsFile: "/config/principals.yaml",
      audiencesFile: "/config/audiences.yaml",
      seedFile: "/config/seed-anchors.yaml",
      seedPrincipal: "steward",
      seedReviewer: "steward-2",
      store: {
        uri: "bolt://neo4j:7687",
        password: "pw",
        readerUser: "reader",
        readerPassword: "rpw",
        database: "neo4j",
        connectRetries: 5,
        retryDelayMs: 100,
      },
    });
  });

  it("refuses a bad port and a seed file without seed principal", () => {
    expect(() => loadServerConfig({ KANOPAI_PORT: "http" })).toThrow(/KANOPAI_PORT/);
    expect(() => loadServerConfig({ KANOPAI_PORT: "70000" })).toThrow(/KANOPAI_PORT/);
    expect(() => loadServerConfig({ KANOPAI_SEED_FILE: "/x.yaml" })).toThrow(/KANOPAI_SEED_PRINCIPAL/);
  });

  it("reads the language of the queue from KANOPAI_LANGUAGE, English by default", () => {
    expect(loadServerConfig({}).language).toBe("en");
    expect(loadServerConfig({ KANOPAI_LANGUAGE: "" }).language).toBe("en");
    expect(loadServerConfig({ KANOPAI_LANGUAGE: "fr" }).language).toBe("fr");
    expect(loadServerConfig({ KANOPAI_LANGUAGE: " FR " }).language).toBe("fr");
    expect(loadServerConfig({ KANOPAI_LANGUAGE: "en" }).language).toBe("en");
    expect(() => loadServerConfig({ KANOPAI_LANGUAGE: "de" })).toThrow(/KANOPAI_LANGUAGE must be one of en, fr/);
  });
});
