import { describe, expect, it } from "vitest";
import { ConfigError, configFromEnv, paths, SUPPORTED } from "../src/config.ts";

describe("configFromEnv", () => {
  it("has the defaults of DESIGN.md 8.2", () => {
    expect(configFromEnv({})).toEqual({
      app: "pilot",
      repo: "pilot",
      codebase: "/codebase",
      workdir: "/work",
      mcpUrl: "http://localhost:3000/mcp",
      apiKey: "",
      reuseIndex: false,
      adoptIndex: false,
      submitExcludeDirs: [],
      applicationPaths: { parts: [] },
      procBridge: true,
      exportMacros: true,
      exportMacroPattern: "[A-Z0-9_]*[A-Z][A-Z0-9_]*|\\w*(?:EXPORT|Export)",
      copyTool: process.platform === "win32" ? "node" : "rsync",
      lowConfidenceThreshold: 0.6,
      chunkSize: 5000,
      onBehalfOf: null,
      anchorWaitSeconds: 600,
      submissionTimeoutSeconds: 3600,
      pollSeconds: 5,
    });
  });

  it("reads every variable", () => {
    const c = configFromEnv({
      APP: "billing",
      REPO: "billing-core",
      CODEBASE: "/src",
      WORKDIR: "/tmp/w",
      KANOPAI_MCP_URL: "http://kanopai-server:3000/mcp",
      KANOPAI_API_KEY: " dev-codegraph-key ",
      REUSE_INDEX: "1",
      PROC_BRIDGE: "0",
      EXPORT_MACROS: "0",
      EXPORT_MACRO_PATTERN: "XYZ_\\w+",
      LOW_CONFIDENCE_THRESHOLD: "0.5",
      CHUNK_SIZE: "1000",
      ON_BEHALF_OF: "operator",
      ANCHOR_WAIT_SECONDS: "60",
      SUBMISSION_TIMEOUT_SECONDS: "120",
      POLL_SECONDS: "1",
    });
    expect(c).toMatchObject({
      app: "billing",
      repo: "billing-core",
      codebase: "/src",
      workdir: "/tmp/w",
      mcpUrl: "http://kanopai-server:3000/mcp",
      apiKey: "dev-codegraph-key",
      reuseIndex: true,
      adoptIndex: false,
      procBridge: false,
      exportMacros: false,
      exportMacroPattern: "XYZ_\\w+",
      lowConfidenceThreshold: 0.5,
      chunkSize: 1000,
      onBehalfOf: "operator",
      anchorWaitSeconds: 60,
      submissionTimeoutSeconds: 120,
      pollSeconds: 1,
    });
    expect(paths(c)).toEqual({
      dir: "/tmp/w/billing",
      db: "/tmp/w/billing/.codegraph/codegraph.db",
      scratch: "/tmp/w/billing.kanopai.db",
      checkScratch: "/tmp/w/billing.index-check.db",
      runInfo: "/tmp/w/billing.index.json",
      copyPending: "/tmp/w/billing.copy-pending",
      procManifest: "/tmp/w/billing.proc-bridge.json",
      macroManifest: "/tmp/w/billing.export-macros.json",
      adoptStaging: "/tmp/w/billing.adopt",
    });
  });

  it("refuses invalid values with the variable named", () => {
    expect(() => configFromEnv({ APP: "Pilot" })).toThrow(ConfigError);
    expect(() => configFromEnv({ APP: "Pilot" })).toThrow(/APP=Pilot/);
    expect(() => configFromEnv({ LOW_CONFIDENCE_THRESHOLD: "1.5" })).toThrow(/LOW_CONFIDENCE_THRESHOLD/);
    expect(() => configFromEnv({ CHUNK_SIZE: "5001" })).toThrow(/CHUNK_SIZE=5001/);
    expect(() => configFromEnv({ CHUNK_SIZE: "10.5" })).toThrow(/an integer/);
    expect(() => configFromEnv({ REUSE_INDEX: "maybe" })).toThrow(/REUSE_INDEX/);
    expect(() => configFromEnv({ PROC_BRIDGE: "2" })).toThrow(/PROC_BRIDGE=2/);
    expect(() => configFromEnv({ EXPORT_MACRO_PATTERN: "(" })).toThrow(/EXPORT_MACRO_PATTERN/);
  });

  it("pins CodeGraph 1.6.2, schema 11, extraction 27", () => {
    expect(SUPPORTED).toEqual({ version: "1.6.2", schema: 11, extraction: "27" });
  });
});
