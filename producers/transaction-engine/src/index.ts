// Deterministic reader of the transactions a transaction engine is configured with in Spring XML: a
// transaction_engine@1.0.0 graph.
export { EXIT, runProducer } from "./cli.ts";
export { ConfigError, configFromEnv, type ProducerConfig } from "./config.ts";
export { buildHeader, buildItems, ONTOLOGY_REF } from "./delta.ts";
export { countLines, parseToDelta } from "./pipeline.ts";
export { DEFAULT_PROFILE, loadProfile, mergeProfile, type Profile } from "./profile.ts";
export { scanCodebase } from "./scan.ts";
export { parseXml } from "./xml.ts";
