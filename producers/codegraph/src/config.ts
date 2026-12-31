// Adapter configuration from the environment (DESIGN.md 8.2) and the CodeGraph version pin (8.1).
import { join } from "node:path";
import { APPLICATION_PATHS_ENV, type ApplicationPaths, LIMITS, parseApplicationPaths } from "@kanopai/server/contract";
import { DEFAULT_MACRO_PATTERN, macroRegExp } from "./export-macros.ts";

export interface AdapterConfig {
  app: string;
  repo: string;
  codebase: string;
  workdir: string;
  mcpUrl: string;
  apiKey: string;
  reuseIndex: boolean;
  /** ADOPT_INDEX (default 0): copy the codebase's own .codegraph/ into the work copy and skip CodeGraph when it is valid. */
  adoptIndex: boolean;
  /** SUBMIT_EXCLUDE_DIRS: directory names or paths (from CODEBASE) whose files, symbols and edges the submit command drops. */
  submitExcludeDirs: string[];
  /** APPLICATION_PATHS: the parts of a shared repository (empty map when unset: the graph is read as before). */
  applicationPaths: ApplicationPaths;
  /** PROC_BRIDGE (default 1): write the Pro*C shadow files before indexing (proc-bridge.ts); 0 removes them. */
  procBridge: boolean;
  /** EXPORT_MACROS (default 1): blank export macros in the C++ files of the work copy (export-macros.ts). */
  exportMacros: boolean;
  /** EXPORT_MACRO_PATTERN: regular expression a whole identifier matches to count as such a macro. */
  exportMacroPattern: string;
  /** COPY_TOOL: rsync (default) or node, the built-in copy of the field zip and of Windows, where rsync is absent. */
  copyTool: "rsync" | "node";
  lowConfidenceThreshold: number;
  chunkSize: number;
  onBehalfOf: string | null;
  anchorWaitSeconds: number;
  submissionTimeoutSeconds: number;
  pollSeconds: number;
}

/** The only CodeGraph index the adapter reads: anything else exits 4 (decision D20). */
export const SUPPORTED: { readonly version: "1.6.2"; readonly schema: 11; readonly extraction: "27" } = {
  version: "1.6.2",
  schema: 11,
  extraction: "27",
};

/** CodeGraph 1.6.2 NODE_KINDS minus "file" (files come from the files table), from lib/dist/types.d.ts. */
export const SYMBOL_KINDS: ReadonlySet<string> = new Set([
  "module",
  "class",
  "struct",
  "interface",
  "trait",
  "protocol",
  "function",
  "method",
  "property",
  "field",
  "variable",
  "constant",
  "enum",
  "enum_member",
  "type_alias",
  "namespace",
  "parameter",
  "import",
  "export",
  "route",
  "component",
  "union",
]);

/** CodeGraph 1.6.2 EDGE_KINDS: each is a link type of technical@1.0.0. */
export const EDGE_KINDS: ReadonlySet<string> = new Set([
  "contains",
  "calls",
  "imports",
  "exports",
  "extends",
  "implements",
  "references",
  "type_of",
  "returns",
  "instantiates",
  "overrides",
  "decorates",
  "navigates",
]);

/** CodeGraph 1.6.2 ReferenceKind = EdgeKind | "function_ref": each has an unresolved_<kind> link type. */
export const REFERENCE_KINDS: ReadonlySet<string> = new Set([...EDGE_KINDS, "function_ref"]);

export const ONTOLOGY_REF = "technical@1.2.0";

const SLUG = /^[a-z0-9][a-z0-9._-]{0,62}$/;

export class ConfigError extends Error {
  override name = "ConfigError";
}

function text(env: Readonly<Record<string, string | undefined>>, name: string, fallback: string): string {
  const v = env[name];
  return v === undefined || v.trim() === "" ? fallback : v.trim();
}

function number(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  fallback: number,
  check: { min: number; max: number; integer: boolean },
): number {
  const raw = text(env, name, "");
  if (raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || (check.integer && !Number.isInteger(n)) || n < check.min || n > check.max) {
    throw new ConfigError(
      `${name}=${raw} is invalid: expected ${check.integer ? "an integer" : "a number"} between ${check.min} and ${check.max}`,
    );
  }
  return n;
}

function flag(env: Readonly<Record<string, string | undefined>>, name: string, fallback = "0"): boolean {
  const v = text(env, name, fallback).toLowerCase();
  if (v === "1" || v === "true" || v === "yes") return true;
  if (v === "0" || v === "false" || v === "no") return false;
  throw new ConfigError(`${name}=${v} is invalid: expected 0 or 1`);
}

/** A comma-separated SUBMIT_EXCLUDE_DIRS value as entries: "/" separators, no leading "./" or "/", no trailing "/". */
export function parseExcludeDirs(value: string): string[] {
  const out: string[] = [];
  for (const raw of value.split(",")) {
    const entry = raw
      .trim()
      .replaceAll("\\", "/")
      .replace(/^(\.\/)+/, "")
      .replace(/^\/+|\/+$/g, "");
    if (entry !== "" && !out.includes(entry)) out.push(entry);
  }
  return out;
}

export function configFromEnv(env: Readonly<Record<string, string | undefined>>): AdapterConfig {
  const app = text(env, "APP", "pilot");
  const repo = text(env, "REPO", app);
  for (const [name, value] of [
    ["APP", app],
    ["REPO", repo],
  ] as const) {
    if (!SLUG.test(value)) {
      throw new ConfigError(`${name}=${value} is invalid: an anchor slug uses a-z, 0-9, '.', '_' and '-' (VISION 4.4)`);
    }
  }
  const onBehalfOf = text(env, "ON_BEHALF_OF", "");
  const copyTool = text(env, "COPY_TOOL", process.platform === "win32" ? "node" : "rsync");
  if (copyTool !== "rsync" && copyTool !== "node") {
    throw new ConfigError(`COPY_TOOL=${copyTool} is invalid: expected rsync or node`);
  }
  let applicationPaths: ApplicationPaths;
  try {
    applicationPaths = parseApplicationPaths(env[APPLICATION_PATHS_ENV]);
  } catch (e) {
    throw new ConfigError((e as Error).message);
  }
  const exportMacroPattern = text(env, "EXPORT_MACRO_PATTERN", DEFAULT_MACRO_PATTERN);
  try {
    macroRegExp(exportMacroPattern);
  } catch (e) {
    throw new ConfigError(`EXPORT_MACRO_PATTERN is not a regular expression: ${(e as Error).message}`);
  }
  return {
    app,
    repo,
    codebase: text(env, "CODEBASE", "/codebase"),
    workdir: text(env, "WORKDIR", "/work"),
    mcpUrl: text(env, "KANOPAI_MCP_URL", "http://localhost:3000/mcp"),
    apiKey: text(env, "KANOPAI_API_KEY", ""),
    reuseIndex: flag(env, "REUSE_INDEX"),
    adoptIndex: flag(env, "ADOPT_INDEX"),
    submitExcludeDirs: parseExcludeDirs(text(env, "SUBMIT_EXCLUDE_DIRS", "")),
    applicationPaths,
    procBridge: flag(env, "PROC_BRIDGE", "1"),
    exportMacros: flag(env, "EXPORT_MACROS", "1"),
    exportMacroPattern,
    copyTool,
    lowConfidenceThreshold: number(env, "LOW_CONFIDENCE_THRESHOLD", 0.6, { min: 0, max: 1, integer: false }),
    chunkSize: number(env, "CHUNK_SIZE", LIMITS.appendItems, { min: 1, max: LIMITS.appendItems, integer: true }),
    onBehalfOf: onBehalfOf === "" ? null : onBehalfOf,
    anchorWaitSeconds: number(env, "ANCHOR_WAIT_SECONDS", 600, { min: 0, max: 86_400, integer: true }),
    submissionTimeoutSeconds: number(env, "SUBMISSION_TIMEOUT_SECONDS", 3600, { min: 1, max: 86_400, integer: true }),
    pollSeconds: number(env, "POLL_SECONDS", 5, { min: 0.01, max: 3600, integer: false }),
  };
}

/** Where the adapter keeps its files inside WORKDIR (DESIGN.md 8.2). */
export function paths(c: Pick<AdapterConfig, "app" | "workdir">): {
  dir: string;
  db: string;
  scratch: string;
  checkScratch: string;
  runInfo: string;
  copyPending: string;
  procManifest: string;
  macroManifest: string;
  adoptStaging: string;
} {
  const dir = join(c.workdir, c.app);
  return {
    dir,
    db: join(dir, ".codegraph", "codegraph.db"),
    scratch: join(c.workdir, `${c.app}.kanopai.db`),
    checkScratch: join(c.workdir, `${c.app}.index-check.db`),
    runInfo: join(c.workdir, `${c.app}.index.json`),
    copyPending: join(c.workdir, `${c.app}.copy-pending`),
    procManifest: join(c.workdir, `${c.app}.proc-bridge.json`),
    macroManifest: join(c.workdir, `${c.app}.export-macros.json`),
    adoptStaging: join(c.workdir, `${c.app}.adopt`),
  };
}
