// Demo reader of the OFBiz entity accesses: data_access/ofbiz in data_access@1.3.0. Demo only: not in the field zip.
export { type Call, readCalls } from "./calls.ts";
export { runProducer } from "./cli.ts";
export { configFromEnv, type DemoConfig } from "./config.ts";
export { buildHeader, buildItems, ONTOLOGY_REF } from "./delta.ts";
export { countLines, scanToDelta } from "./pipeline.ts";
export { EntityLookup, scanCodebase, walk } from "./scan.ts";
export { readServiceAccesses, readWidgetActions } from "./xml.ts";
