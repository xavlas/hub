// Demo-only reader of the Apache OFBiz entity model: writes database/ofbiz in database@1.1.0 (never in the field zip).
export { buildDelta, buildHeader, countLines, type ModelCounts, ONTOLOGY_REF, sqlNameOf } from "./build.ts";
export { type Config, configFromEnv, EXIT, parseToDelta, runCli } from "./cli.ts";
export { readModelFile } from "./model.ts";
export { discoverComponents, type Model, parseSqlType, readFieldTypes, readOfbiz } from "./reader.ts";
