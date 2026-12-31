// Demo-only reader of the services of an OFBiz checkout: transaction_engine@1.0.0 graphs, one per application.
export { EXIT, runProducer } from "./cli.ts";
export { discoverComponents, selectComponents } from "./components.ts";
export { ConfigError, configFromEnv, type ServicesConfig } from "./config.ts";
export { buildHeader, buildItems, ONTOLOGY_REF } from "./delta.ts";
export { countLines, parseToDelta } from "./pipeline.ts";
export { scanServices } from "./scan.ts";
