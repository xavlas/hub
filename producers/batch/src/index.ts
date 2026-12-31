// Deterministic reader of the start points of an application that are not HTTP requests (schedules, message
// consumers, commands, mains) and of the message channels between its parts: a batch@1.0.0 graph.
export { EXIT, runProducer } from "./cli.ts";
export { ConfigError, configFromEnv, type ProducerConfig } from "./config.ts";
export { buildHeader, buildItems, ONTOLOGY_REF } from "./delta.ts";
export { countLines, parseToDelta } from "./pipeline.ts";
export { type ServiceIndex, scanCodebase, serviceKey } from "./scan.ts";
export { McpServiceIndex, MemoryServiceIndex } from "./services.ts";
