// M7 producer: CodeGraph adapter (section 8), MCP client, smoke test (section 12.4).
// The public interface of DESIGN.md 11.2 (M7); the implementation lives in the files re-exported here.

export { runProducer } from "./cli.ts";
export { createClient, type McpCallClient } from "./client.ts";
export { type AdapterConfig, configFromEnv, SUPPORTED } from "./config.ts";
export { applyExportMacros, blankExportMacros, EXPORT_MACROS_VERSION } from "./export-macros.ts";
export { type CodegraphIndex, type IndexMeta, openIndex, UnsupportedIndexError } from "./index-db.ts";
export { buildHeader, edgeEvidenceRef, fileGap, items, unresolvedKey } from "./mapping.ts";
export { PROC_BRIDGE_VERSION, shadowSource, writeShadows } from "./proc-bridge.ts";
export { runSmoke, type SmokeCheck } from "./smoke-checks.ts";
export { submitStream, waitForSubmission } from "./submit.ts";
export { prepareWorkdir, runCodegraph } from "./workdir.ts";
