// Code scanner of the pilot: links technical nodes to database nodes in a data_access@1.2.0 graph.
export { runProducer } from "./cli.ts";
export { configFromEnv, type ProducerConfig } from "./config.ts";
export { aggregate, buildHeader, buildItems, ONTOLOGY_REF } from "./delta.ts";
export {
  DatabaseIndex,
  discoverDatabaseGraphs,
  loadDatabaseIndex,
  McpTechnicalIndex,
  MemoryTechnicalIndex,
} from "./hub.ts";
export { countLines, openDelta, scanToDelta } from "./pipeline.ts";
export { Resolver } from "./resolve.ts";
export { scanCodebase } from "./scan.ts";
