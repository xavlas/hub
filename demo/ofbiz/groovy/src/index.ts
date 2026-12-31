// Demo-only reader of the Groovy files of an OFBiz checkout: file, class, method and function nodes of technical@1.2.0,
// added as a pure delta to the graph CodeGraph writes (it reads no Groovy). Never in the field zip.
export { EXIT, runProducer } from "./cli.ts";
export { ConfigError, configFromEnv, type GroovyConfig } from "./config.ts";
export { buildHeader, buildItems, ONTOLOGY_REF } from "./delta.ts";
export { countLines, parseToDelta } from "./pipeline.ts";
export { blank, declarationOf, type GroovyFile, type GroovySymbol, readGroovy } from "./read.ts";
export { type ScanResult, scanGroovy } from "./scan.ts";
