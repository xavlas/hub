// Configuration from the environment, with the names of the other producers (DESIGN.md 8.2). The defaults are those of
// the OFBiz demonstrator: application ofbiz, repository ofbiz, technical/ofbiz, database/ofbiz.
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { LIMITS } from "@kanopai/server/contract";

export interface DemoConfig {
  app: string;
  repo: string;
  /** Repository root: file keys are relative to it, as in the technical graph. */
  codebase: string;
  /** Directories relative to the codebase that are not read, besides build output and src/test. */
  exclude: string[];
  technicalGraph: string;
  databaseGraph: string;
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

function number(env: Env, name: string, fallback: number, min: number, max: number, integer: boolean): number {
  const raw = text(env, name, "");
  if (raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || (integer && !Number.isInteger(n)) || n < min || n > max) {
    throw new ConfigError(
      `${name}=${raw} is invalid: expected ${integer ? "an integer" : "a number"} from ${min} to ${max}`,
    );
  }
  return n;
}

export function configFromEnv(env: Env): DemoConfig {
  const app = text(env, "APP", "ofbiz");
  const repo = text(env, "REPO", app);
  for (const [name, value] of [
    ["APP", app],
    ["REPO", repo],
  ] as const) {
    if (!SLUG.test(value))
      throw new ConfigError(`${name}=${value} is invalid: an anchor slug uses a-z, 0-9, '.', '_' and '-'`);
  }
  const technicalGraph = text(env, "TECHNICAL_GRAPH", `technical/${app}`);
  const databaseGraph = text(env, "DATABASE_GRAPH", `database/${app}`);
  for (const [name, value] of [
    ["TECHNICAL_GRAPH", technicalGraph],
    ["DATABASE_GRAPH", databaseGraph],
  ] as const) {
    if (!GRAPH.test(value))
      throw new ConfigError(
        `${name}=${value} is not a graph id such as ${name === "TECHNICAL_GRAPH" ? "technical" : "database"}/${app}`,
      );
  }
  const workdir = text(env, "WORKDIR", tmpdir());
  const onBehalfOf = text(env, "ON_BEHALF_OF", "");
  return {
    app,
    repo,
    codebase: resolve(text(env, "CODEBASE", "/codebase")),
    exclude: text(env, "EXCLUDE_DIRS", "")
      .split(",")
      .map((d) => d.trim().replace(/^\/+|\/+$/g, ""))
      .filter((d) => d !== ""),
    technicalGraph,
    databaseGraph,
    workdir,
    deltaFile: text(env, "DELTA_FILE", join(workdir, `data-access-${app}.ndjson`)),
    mcpUrl: text(env, "KANOPAI_MCP_URL", "http://localhost:3000/mcp"),
    apiKey: text(env, "KANOPAI_API_KEY", ""),
    chunkSize: number(env, "CHUNK_SIZE", LIMITS.appendItems, 1, LIMITS.appendItems, true),
    onBehalfOf: onBehalfOf === "" ? null : onBehalfOf,
    anchorWaitSeconds: number(env, "ANCHOR_WAIT_SECONDS", 600, 0, 86_400, true),
    submissionTimeoutSeconds: number(env, "SUBMISSION_TIMEOUT_SECONDS", 3600, 1, 86_400, true),
    pollSeconds: number(env, "POLL_SECONDS", 5, 0.01, 3600, false),
  };
}
