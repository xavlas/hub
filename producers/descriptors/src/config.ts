// Producer configuration from the environment, with the names and defaults of producers/data-access.
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { LIMITS } from "@kanopai/server/contract";

export interface ProducerConfig {
  app: string;
  repo: string;
  /** Repository root: file keys are relative to it, as in the technical graph. */
  codebase: string;
  /** Directory of the descriptors, relative to the codebase. */
  descriptorDir: string;
  technicalGraph: string;
  dataAccessGraph: string;
  workdir: string;
  deltaFile: string;
  mcpUrl: string;
  apiKey: string;
  chunkSize: number;
  onBehalfOf: string | null;
  waitSeconds: number;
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

function number(env: Env, name: string, fallback: number, min: number, max: number, integer: boolean): number {
  const raw = text(env, name, "");
  if (raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || (integer && !Number.isInteger(n)) || n < min || n > max) {
    throw new ConfigError(
      `${name}=${raw} is invalid: expected ${integer ? "an integer" : "a number"} between ${min} and ${max}`,
    );
  }
  return n;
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
  const technicalGraph = text(env, "TECHNICAL_GRAPH", `technical/${app}`);
  const dataAccessGraph = text(env, "DATA_ACCESS_GRAPH", `data_access/${app}`);
  for (const [name, value] of [
    ["TECHNICAL_GRAPH", technicalGraph],
    ["DATA_ACCESS_GRAPH", dataAccessGraph],
  ] as const) {
    if (!GRAPH.test(value)) throw new ConfigError(`${name}=${value} is not a graph id such as technical/${app}`);
  }
  const descriptorDir = text(env, "DESCRIPTOR_DIR", "JSON").replace(/^\/+|\/+$/g, "");
  if (descriptorDir === "" || descriptorDir.split("/").includes("..")) {
    throw new ConfigError(`DESCRIPTOR_DIR=${env.DESCRIPTOR_DIR} must be a directory inside CODEBASE`);
  }
  const workdir = text(env, "WORKDIR", tmpdir());
  const onBehalfOf = text(env, "ON_BEHALF_OF", "");
  return {
    app,
    repo,
    codebase: resolve(text(env, "CODEBASE", "/codebase")),
    descriptorDir,
    technicalGraph,
    dataAccessGraph,
    workdir,
    deltaFile: text(env, "DELTA_FILE", join(workdir, `descriptors-${app}.ndjson`)),
    mcpUrl: text(env, "KANOPAI_MCP_URL", "http://localhost:3000/mcp"),
    apiKey: text(env, "KANOPAI_API_KEY", ""),
    chunkSize: number(env, "CHUNK_SIZE", LIMITS.appendItems, 1, LIMITS.appendItems, true),
    onBehalfOf: onBehalfOf === "" ? null : onBehalfOf,
    waitSeconds: number(env, "WAIT_SECONDS", 600, 0, 86_400, true),
    submissionTimeoutSeconds: number(env, "SUBMISSION_TIMEOUT_SECONDS", 3600, 1, 86_400, true),
    pollSeconds: number(env, "POLL_SECONDS", 5, 0.01, 3600, false),
  };
}
