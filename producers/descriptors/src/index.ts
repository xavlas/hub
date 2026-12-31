// Descriptor reader of pilot: binds the operations of the DB classes to their Pro*C functions in data_access@1.2.0.
export { runProducer } from "./cli.ts";
export { configFromEnv, type ProducerConfig } from "./config.ts";
export { bindingKey, buildHeader, buildItems, ONTOLOGY_REF, resolveBindings } from "./delta.ts";
export { parseDescriptor, readDescriptors } from "./descriptors.ts";
export { McpTechnicalLookup, MemoryTechnicalLookup } from "./hub.ts";
export { countLines, openDelta, scanToDelta } from "./pipeline.ts";
