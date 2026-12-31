// Producer configuration from the environment, like producers/codegraph (DESIGN.md 8.2).
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { LIMITS } from "@kanopai/server/contract";

/** "oracle": SQL*Plus scripts (the default). "tsql": Transact-SQL deliveries of Sybase ASE or SQL Server, replayed in release order. */
export type Dialect = "oracle" | "tsql";

export interface ProducerConfig {
  dialect: Dialect;
  /** Regular expression on the path relative to SCHEMA_DIR: only the files that match are read; null reads all. */
  schemaPattern: string | null;
  /**
   * The ordered patterns actually applied (SCHEMA_PATTERNS, or SCHEMA_PATTERN as a list of one): the files of the first
   * pattern are read first, then those of the second that the first did not take. Empty reads every file.
   */
  schemaPatterns: string[];
  app: string;
  repo: string;
  /** Repository root: file keys are relative to it. */
  codebase: string;
  /** DDL root relative to the repository root, with "/" separators. */
  schemaDir: string;
  owner: string;
  /** The graph the delta replaces: database/<APP>, or database/<app>-<schema> when an application has several schemas. */
  graph: string;
  workdir: string;
  deltaFile: string;
  mcpUrl: string;
  apiKey: string;
  chunkSize: number;
  onBehalfOf: string | null;
  anchorWaitSeconds: number;
  submissionTimeoutSeconds: number;
  pollSeconds: number;
}

const SLUG = /^[a-z0-9][a-z0-9._-]{0,62}$/;
const OWNER = /^[A-Za-z][A-Za-z0-9_$#]*$/;
const GRAPH = /^database\/[a-z0-9][a-z0-9._-]{0,125}$/;
/** What database@1.1.0 accepts after database/<APP>- (the kernel's many_per_scope suffix, DESIGN.md 3.1). */
const SUFFIX = /^[a-z0-9][a-z0-9-]*$/;

export class ConfigError extends Error {
  override name = "ConfigError";
}

type Env = Readonly<Record<string, string | undefined>>;

function text(env: Env, name: string, fallback: string): string {
  const v = env[name];
  return v === undefined || v.trim() === "" ? fallback : v.trim();
}

function number(
  env: Env,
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

/** Splits a comma-separated list of regular expressions; a comma inside (), [] or {} or after a backslash is the pattern's. */
export function splitPatterns(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let inClass = false;
  let cur = "";
  for (let i = 0; i < list.length; i++) {
    const c = list[i] as string;
    if (c === "\\") {
      cur += c + (list[i + 1] ?? "");
      i++;
      continue;
    }
    if (inClass) {
      if (c === "]") inClass = false;
    } else if (c === "[") inClass = true;
    else if (c === "(" || c === "{") depth++;
    else if ((c === ")" || c === "}") && depth > 0) depth--;
    else if (c === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += c;
  }
  out.push(cur.trim());
  return out.filter((x) => x !== "");
}

export function configFromEnv(env: Env): ProducerConfig {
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
  const dialect = text(env, "DIALECT", "oracle").toLowerCase();
  if (dialect !== "oracle" && dialect !== "tsql") {
    throw new ConfigError(`DIALECT=${dialect} is invalid: expected oracle (the default) or tsql`);
  }
  const rawPattern = text(env, "SCHEMA_PATTERN", "");
  if (rawPattern !== "") {
    try {
      new RegExp(rawPattern);
    } catch (e) {
      throw new ConfigError(`SCHEMA_PATTERN=${rawPattern} is not a regular expression: ${(e as Error).message}`);
    }
  }
  const rawPatterns = text(env, "SCHEMA_PATTERNS", "");
  if (rawPatterns !== "" && rawPattern !== "") {
    throw new ConfigError(
      "SCHEMA_PATTERN and SCHEMA_PATTERNS are both set: SCHEMA_PATTERNS is the ordered form, keep one",
    );
  }
  const schemaPatterns = rawPatterns === "" ? (rawPattern === "" ? [] : [rawPattern]) : splitPatterns(rawPatterns);
  for (const p of schemaPatterns) {
    try {
      new RegExp(p);
    } catch (e) {
      throw new ConfigError(`SCHEMA_PATTERNS entry ${p} is not a regular expression: ${(e as Error).message}`);
    }
  }
  const owner = text(env, "SCHEMA_OWNER", dialect === "tsql" ? "DBO" : "PILDBA").toUpperCase();
  if (!OWNER.test(owner)) throw new ConfigError(`SCHEMA_OWNER=${owner} is not an Oracle name`);
  const codebase = resolve(text(env, "CODEBASE", "/codebase"));
  const rawSchema = text(env, "SCHEMA_DIR", "Bases/Dev");
  const absSchema = isAbsolute(rawSchema) ? resolve(rawSchema) : resolve(codebase, rawSchema);
  const rel = relative(codebase, absSchema);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new ConfigError(
      `SCHEMA_DIR=${rawSchema} is not inside CODEBASE=${codebase}: file keys are relative to the repository root`,
    );
  }
  const schemaDir = rel.split(sep).join("/");
  const own = `database/${app}`;
  const graph = text(env, "DATABASE_GRAPH", own);
  const fits = graph === own || (graph.startsWith(`${own}-`) && SUFFIX.test(graph.slice(own.length + 1)));
  if (!GRAPH.test(graph) || !fits) {
    throw new ConfigError(
      `DATABASE_GRAPH=${graph} is invalid: a graph of application:${app} is ${own} or ${own}-<schema> (a-z, 0-9, '-'), such as ${own}-audit`,
    );
  }
  const workdir = text(env, "WORKDIR", tmpdir());
  const onBehalfOf = text(env, "ON_BEHALF_OF", "");
  return {
    dialect,
    schemaPattern: rawPattern === "" ? null : rawPattern,
    schemaPatterns,
    app,
    repo,
    codebase,
    schemaDir,
    owner,
    graph,
    workdir,
    deltaFile: text(env, "DELTA_FILE", join(workdir, `database-${graphSlug(graph)}.ndjson`)),
    mcpUrl: text(env, "KANOPAI_MCP_URL", "http://localhost:3000/mcp"),
    apiKey: text(env, "KANOPAI_API_KEY", ""),
    chunkSize: number(env, "CHUNK_SIZE", LIMITS.appendItems, { min: 1, max: LIMITS.appendItems, integer: true }),
    onBehalfOf: onBehalfOf === "" ? null : onBehalfOf,
    anchorWaitSeconds: number(env, "ANCHOR_WAIT_SECONDS", 600, { min: 0, max: 86_400, integer: true }),
    submissionTimeoutSeconds: number(env, "SUBMISSION_TIMEOUT_SECONDS", 3600, { min: 1, max: 86_400, integer: true }),
    pollSeconds: number(env, "POLL_SECONDS", 5, { min: 0.01, max: 3600, integer: false }),
  };
}

/** database/toyapp-audit -> toyapp-audit: the part of the graph id that names the files of a run in WORKDIR. */
function graphSlug(graph: string): string {
  return graph.slice("database/".length);
}

/** The scratch database of a run, next to nothing else in WORKDIR (one per graph: two schemas run side by side). */
export function scratchPath(c: Pick<ProducerConfig, "graph" | "workdir">): string {
  return join(c.workdir, `database-${graphSlug(c.graph)}.kanopai.db`);
}
