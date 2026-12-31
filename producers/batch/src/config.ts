// Producer configuration from the environment, like the other producers (DESIGN.md 8.2). Copied from
// producers/transaction-engine/src/config.ts, with SERVICE_GRAPHS and the map of the platform's parts.
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { APPLICATION_PATHS_ENV, type ApplicationPaths, LIMITS, parseApplicationPaths } from "@kanopai/server/contract";
import { type JobQueueProfile, readJobQueueProfile } from "./job-profile.ts";

export interface ProducerConfig {
  app: string;
  repo: string;
  codebase: string;
  exclude: string[];
  technicalGraph: string;
  /** transaction_engine graphs that hold the services an OFBiz job names (SERVICE_GRAPHS); empty: none is looked up. */
  serviceGraphs: string[];
  /** The map of the platform's parts (APPLICATION_PATHS); empty: no element carries an application. */
  parts: ApplicationPaths;
  /** A job queue kept in database tables, described by a JSON file (JOB_QUEUE_PROFILE); null: none is read. */
  jobQueue: JobQueueProfile | null;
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

export function configFromEnv(env: Env): ProducerConfig {
  const app = text(env, "APP", "");
  if (app === "") throw new ConfigError("APP is required: the application anchor slug (application:<APP>)");
  const repo = text(env, "REPO", app);
  for (const [name, value] of [
    ["APP", app],
    ["REPO", repo],
  ] as const) {
    if (!SLUG.test(value)) {
      throw new ConfigError(`${name}=${value} is invalid: an anchor slug uses a-z, 0-9, '.', '_' and '-' (VISION 4.4)`);
    }
  }
  const technicalGraph = text(env, "TECHNICAL_GRAPH", `technical/${app}`);
  if (!GRAPH.test(technicalGraph)) throw new ConfigError(`TECHNICAL_GRAPH=${technicalGraph} is not a graph id`);
  const workdir = text(env, "WORKDIR", tmpdir());
  const onBehalfOf = text(env, "ON_BEHALF_OF", "");
  const serviceGraphs = text(env, "SERVICE_GRAPHS", "")
    .split(",")
    .map((g) => g.trim())
    .filter((g) => g !== "");
  for (const g of serviceGraphs)
    if (!GRAPH.test(g)) throw new ConfigError(`SERVICE_GRAPHS names ${g}, which is not a graph id`);
  let parts: ApplicationPaths;
  try {
    parts = parseApplicationPaths(env[APPLICATION_PATHS_ENV]);
  } catch (e) {
    throw new ConfigError((e as Error).message);
  }
  const profile = text(env, "JOB_QUEUE_PROFILE", "");
  let jobQueue: JobQueueProfile | null = null;
  try {
    if (profile !== "") jobQueue = readJobQueueProfile(resolve(profile));
  } catch (e) {
    throw new ConfigError(`JOB_QUEUE_PROFILE=${profile}: ${(e as Error).message}`);
  }
  return {
    app,
    repo,
    codebase: resolve(text(env, "CODEBASE", "/codebase")),
    // Test code starts nothing in production: src/test is left out unless EXCLUDE_DIRS says otherwise.
    // SUBMIT_EXCLUDE_DIRS (the hub's exclusions, passed by the launcher) is added, never instead.
    exclude:
      `${text(env, "EXCLUDE_DIRS", "node_modules,target,build,dist,.git,.codegraph,src/test")},${text(env, "SUBMIT_EXCLUDE_DIRS", "")}`
        .split(",")
        .map((d) => d.trim().replace(/^\/+|\/+$/g, ""))
        .filter((d) => d !== ""),
    technicalGraph,
    serviceGraphs,
    parts,
    jobQueue,
    workdir,
    deltaFile: text(env, "DELTA_FILE", join(workdir, `batch-${app}.ndjson`)),
    mcpUrl: text(env, "KANOPAI_MCP_URL", "http://localhost:3000/mcp"),
    apiKey: text(env, "KANOPAI_API_KEY", ""),
    chunkSize: number(env, "CHUNK_SIZE", LIMITS.appendItems, { min: 1, max: LIMITS.appendItems, integer: true }),
    onBehalfOf: onBehalfOf === "" ? null : onBehalfOf,
    anchorWaitSeconds: number(env, "ANCHOR_WAIT_SECONDS", 600, { min: 0, max: 86_400, integer: true }),
    submissionTimeoutSeconds: number(env, "SUBMISSION_TIMEOUT_SECONDS", 3600, { min: 1, max: 86_400, integer: true }),
    pollSeconds: number(env, "POLL_SECONDS", 5, { min: 0.01, max: 3600, integer: false }),
  };
}
