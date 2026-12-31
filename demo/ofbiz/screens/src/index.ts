// Demo-only reader of the screens of Apache OFBiz: the request maps of the controllers and the widgets (screens, forms,
// grids, menus) and FreeMarker templates of one application's components, as a web_ui@1.2.0 graph. Never in the field zip.
export { EXIT, runProducer } from "./cli.ts";
export { Codebase, type Component } from "./codebase.ts";
export { ConfigError, configFromEnv, type ProducerConfig } from "./config.ts";
export { buildHeader, buildItems, ONTOLOGY_REF } from "./delta.ts";
export { type HubDirectory, McpHubDirectory, MemoryHubDirectory } from "./hub.ts";
export { countLines, parseToDelta } from "./pipeline.ts";
export { flattenUrlMacros, ScanError, type ScanResult, scanCodebase } from "./scan.ts";
export { readWidgetFile } from "./widgets.ts";
