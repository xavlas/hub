// Producer configuration from the environment, like producers/codegraph and producers/database (DESIGN.md 8.2).
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { APPLICATION_PATHS_ENV, type ApplicationPaths, LIMITS, parseApplicationPaths } from "@kanopai/server/contract";
import { type CppAccessSettings, DEFAULT_CPP_ACCESS } from "./cpp-access.ts";
import { DEFAULT_PROCEDURE_BASE_CLASSES, DEFAULT_PROCEDURE_NAME_METHODS } from "./procedure.ts";

/**
 * pilot: the pilot's reading (Pro*C, C++, headers, JPA; data_access@1.2.0). java: a Java application (SQL strings,
 * stored-procedure calls, JPA, Hibernate mappings; data_access@1.3.0).
 */
export type ScanProfile = "pilot" | "java";

export interface ProducerConfig {
  profile: ScanProfile;
  app: string;
  repo: string;
  /** Repository root: file keys are relative to it, as in the technical graph. */
  codebase: string;
  /** Directories relative to the codebase that are not scanned (the DDL root). */
  exclude: string[];
  owner: string;
  technicalGraph: string;
  /**
   * The database graphs searched, in order (DATABASE_GRAPH, comma-separated: one graph per schema), or null when it
   * is not set: the scan then reads the database graphs scoped on application:<APP> from the hub.
   */
  databaseGraphs: string[] | null;
  /** PROC_BRIDGE (default 1), as in producers/codegraph: 0 leaves the Pro*C files out of the reading. */
  proc: boolean;
  /** Pilot profile: the conventions of the C++ access classes (CPP_*). */
  cppAccess: CppAccessSettings;
  /** Java profile: classes whose subclasses call the stored procedure they name (PROCEDURE_BASE_CLASSES). */
  procedureBaseClasses: string[];
  /** Java profile: methods whose override in a procedure class returns the procedure name (PROCEDURE_NAME_METHODS). */
  procedureNameMethods: string[];
  /** Java profile: the database graph of the mappings each Hibernate cfg file lists (HIBERNATE_CONFIGS). */
  hibernateConfigs: { path: string; graph: string }[];
  /** Java profile: the database graph of the JPA entities (JPA_GRAPH); null searches every graph. */
  jpaGraph: string | null;
  /** Java profile: the database graph of the entities of each persistence unit (JPA_UNITS), before JPA_GRAPH. */
  jpaUnits: { unit: string; graph: string }[];
  /** Java profile: the parts of a shared repository (APPLICATION_PATHS, set by the launcher); empty without it. */
  applications: ApplicationPaths;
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
const JAVA_CLASS = /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/;
const JAVA_IDENT = /^[A-Za-z_$][\w$]*$/;
const UNIT = /^[A-Za-z0-9][\w.-]*$/;
const GRAPH = /^[a-z][a-z0-9_-]*\/[a-z0-9][a-z0-9._-]*$/;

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

const CPP_NAMES = /^[A-Za-z_*][\w*]*$/;

/** A comma-separated list of C++ names; "*" stands for any end. */
function cppNames(env: Env, name: string, fallback: readonly string[]): string[] {
  const list = text(env, name, fallback.join(","))
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x !== "");
  for (const x of list) if (!CPP_NAMES.test(x)) throw new ConfigError(`${name}: ${x} is not a C++ name`);
  return list;
}

const OPERATIONS = new Set(["select", "insert", "update", "delete", "merge", "lock"]);

function cppAccessFromEnv(env: Env): CppAccessSettings {
  const d = DEFAULT_CPP_ACCESS;
  const operations = text(
    env,
    "CPP_ACCESS_OPERATIONS",
    d.operations.map((o) => `${o.pattern}=${o.operation}`).join(","),
  )
    .split(",")
    .map((x) => x.trim())
    .filter((x) => x !== "")
    .map((x) => {
      const [pattern = "", operation = ""] = x.split("=").map((s) => s.trim());
      if (!CPP_NAMES.test(pattern) || !OPERATIONS.has(operation))
        throw new ConfigError(
          `CPP_ACCESS_OPERATIONS: ${x} is not <method>=<operation>, such as Load*=select (${[...OPERATIONS].join(", ")})`,
        );
      return { pattern, operation };
    });
  const staticUse = text(env, "CPP_STATIC_USE_MACRO", d.staticUse);
  if (staticUse !== "" && !/^\w*\{class\}\w*$/.test(staticUse))
    throw new ConfigError(`CPP_STATIC_USE_MACRO=${staticUse} is invalid: a macro name that holds {class}`);
  return {
    tableMethods: cppNames(env, "CPP_TABLE_METHODS", d.tableMethods),
    accessBases: cppNames(env, "CPP_ACCESS_BASES", d.accessBases),
    staticUse,
    operations,
    searchMethods: cppNames(env, "CPP_SEARCH_METHODS", d.searchMethods),
  };
}

export function configFromEnv(env: Env): ProducerConfig {
  const profile = text(env, "PROFILE", "pilot");
  if (profile !== "pilot" && profile !== "java")
    throw new ConfigError(`PROFILE=${profile} is invalid: pilot (the default) or java`);
  const java = profile === "java";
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
  // A Java application names its own schema's owner rarely: without SCHEMA_OWNER, OWNER.X is read as X of the schema.
  const owner = text(env, "SCHEMA_OWNER", java ? "" : "PILDBA").toUpperCase();
  if (owner !== "" && !OWNER.test(owner)) throw new ConfigError(`SCHEMA_OWNER=${owner} is not an Oracle name`);
  const technicalGraph = text(env, "TECHNICAL_GRAPH", `technical/${app}`);
  const rawDatabase = text(env, "DATABASE_GRAPH", "");
  const databaseGraphs =
    rawDatabase === ""
      ? null
      : [
          ...new Set(
            rawDatabase
              .split(",")
              .map((g) => g.trim())
              .filter((g) => g !== ""),
          ),
        ];
  for (const [name, value] of [
    ["TECHNICAL_GRAPH", technicalGraph],
    ...(databaseGraphs ?? []).map((g) => ["DATABASE_GRAPH", g] as const),
  ] as const) {
    if (!GRAPH.test(value)) throw new ConfigError(`${name}=${value} is not a graph id such as technical/${app}`);
  }
  const procedureBaseClasses = [
    ...new Set(
      text(env, "PROCEDURE_BASE_CLASSES", DEFAULT_PROCEDURE_BASE_CLASSES.join(","))
        .split(",")
        .map((c) => c.trim())
        .filter((c) => c !== ""),
    ),
  ];
  for (const c of procedureBaseClasses) {
    if (!JAVA_CLASS.test(c)) throw new ConfigError(`PROCEDURE_BASE_CLASSES: ${c} is not a Java class name`);
  }
  const procedureNameMethods = [
    ...new Set(
      text(env, "PROCEDURE_NAME_METHODS", DEFAULT_PROCEDURE_NAME_METHODS.join(","))
        .split(",")
        .map((m) => m.trim())
        .filter((m) => m !== ""),
    ),
  ];
  for (const m of procedureNameMethods) {
    if (!JAVA_IDENT.test(m)) throw new ConfigError(`PROCEDURE_NAME_METHODS: ${m} is not a Java method name`);
  }
  const hibernateConfigs = text(env, "HIBERNATE_CONFIGS", "")
    .split(",")
    .map((e) => e.trim())
    .filter((e) => e !== "")
    .map((e) => {
      const eq = e.lastIndexOf("=");
      const path = e.slice(0, eq).trim().replace(/^\/+/, "");
      const graph = e.slice(eq + 1).trim();
      if (eq <= 0 || path === "" || !GRAPH.test(graph)) {
        throw new ConfigError(
          `HIBERNATE_CONFIGS: ${e} is not <cfg path>=<database graph>, such as conf/a.cfg.xml=database/${app}`,
        );
      }
      return { path, graph };
    });
  const jpaGraph = text(env, "JPA_GRAPH", "");
  if (jpaGraph !== "" && !GRAPH.test(jpaGraph))
    throw new ConfigError(`JPA_GRAPH=${jpaGraph} is not a graph id such as database/${app}`);
  const jpaUnits = text(env, "JPA_UNITS", "")
    .split(",")
    .map((e) => e.trim())
    .filter((e) => e !== "")
    .map((e) => {
      const eq = e.lastIndexOf("=");
      const unit = e.slice(0, eq).trim();
      const graph = e.slice(eq + 1).trim();
      if (eq <= 0 || !UNIT.test(unit) || !GRAPH.test(graph)) {
        throw new ConfigError(`JPA_UNITS: ${e} is not <unit name>=<database graph>, such as orders=database/${app}`);
      }
      return { unit, graph };
    });
  // SUBMIT_EXCLUDE_DIRS (the hub's exclusions, passed by the launcher) is added to EXCLUDE_DIRS, never instead.
  const exclude =
    `${text(env, "EXCLUDE_DIRS", java ? "node_modules,target,build,dist" : "Bases")},${text(env, "SUBMIT_EXCLUDE_DIRS", "")}`
      .split(",")
      .map((d) => d.trim().replace(/^\/+|\/+$/g, ""))
      .filter((d) => d !== "");
  const procBridge = text(env, "PROC_BRIDGE", "1");
  if (procBridge !== "0" && procBridge !== "1") throw new ConfigError(`PROC_BRIDGE=${procBridge} is invalid: 0 or 1`);
  const workdir = text(env, "WORKDIR", tmpdir());
  let applications: ApplicationPaths;
  try {
    applications = parseApplicationPaths(env[APPLICATION_PATHS_ENV]);
  } catch (e) {
    throw new ConfigError((e as Error).message);
  }
  const onBehalfOf = text(env, "ON_BEHALF_OF", "");
  return {
    profile,
    app,
    repo,
    codebase: resolve(text(env, "CODEBASE", "/codebase")),
    exclude,
    owner,
    technicalGraph,
    databaseGraphs,
    proc: procBridge === "1",
    cppAccess: cppAccessFromEnv(env),
    procedureBaseClasses,
    procedureNameMethods,
    hibernateConfigs,
    jpaGraph: jpaGraph === "" ? null : jpaGraph,
    jpaUnits,
    applications,
    workdir,
    deltaFile: text(env, "DELTA_FILE", join(workdir, `data-access-${app}.ndjson`)),
    mcpUrl: text(env, "KANOPAI_MCP_URL", "http://localhost:3000/mcp"),
    apiKey: text(env, "KANOPAI_API_KEY", ""),
    chunkSize: number(env, "CHUNK_SIZE", LIMITS.appendItems, { min: 1, max: LIMITS.appendItems, integer: true }),
    onBehalfOf: onBehalfOf === "" ? null : onBehalfOf,
    anchorWaitSeconds: number(env, "ANCHOR_WAIT_SECONDS", 600, { min: 0, max: 86_400, integer: true }),
    submissionTimeoutSeconds: number(env, "SUBMISSION_TIMEOUT_SECONDS", 3600, { min: 1, max: 86_400, integer: true }),
    pollSeconds: number(env, "POLL_SECONDS", 5, { min: 0.01, max: 3600, integer: false }),
  };
}
