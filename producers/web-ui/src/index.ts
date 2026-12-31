// Deterministic reader of the web user interface of a Java web application: a web_ui graph (1.1.0 for a new one).
export { EXIT, runProducer } from "./cli.ts";
export { ConfigError, configFromEnv, type ProducerConfig } from "./config.ts";
export { buildHeader, buildItems, ONTOLOGY_REF, writesCxf } from "./delta.ts";
export * from "./java.ts";
export { countLines, DeltaFileError, openDelta, parseToDelta, revisionOf } from "./pipeline.ts";
export { scanCodebase } from "./scan.ts";
export { readTemplate } from "./templates.ts";
export { parseUrl, resolveRequest } from "./urls.ts";
