// Reader configuration from the environment, like the other producers (DESIGN.md 8.2). One run reads the web
// applications of the components of one application anchor: APP selects them (ofbiz-<component> for applications/,
// ofbiz-framework for framework/), COMPONENTS and WEBAPP narrow or replace that selection.
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { LIMITS } from "@kanopai/server/contract";

export interface ProducerConfig {
  app: string;
  repo: string;
  /** The repository root: paths are relative to it, as in the technical graph. */
  codebase: string;
  exclude: string[];
  /** Component names to read, instead of the components of APP; empty: the components of APP. */
  components: string[];
  /** Web application names to read; empty: every web application of the selected components. */
  webapps: string[];
  technicalGraph: string;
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

function list(env: Env, name: string, fallback: string): string[] {
  return text(env, name, fallback)
    .split(",")
    .map((d) => d.trim())
    .filter((d) => d !== "");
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

const trimSlashes = (d: string) => d.replace(/^\/+|\/+$/g, "");

export function configFromEnv(env: Env): ProducerConfig {
  const app = text(env, "APP", "");
  if (app === "")
    throw new ConfigError("APP is required: the application anchor slug (application:<APP>, for instance ofbiz-order)");
  const repo = text(env, "REPO", "ofbiz");
  for (const [name, value] of [
    ["APP", app],
    ["REPO", repo],
  ] as const) {
    if (!SLUG.test(value)) {
      throw new ConfigError(`${name}=${value} is invalid: an anchor slug uses a-z, 0-9, '.', '_' and '-' (VISION 4.4)`);
    }
  }
  const technicalGraph = text(env, "TECHNICAL_GRAPH", `technical/${repo}`);
  if (!GRAPH.test(technicalGraph)) throw new ConfigError(`TECHNICAL_GRAPH=${technicalGraph} is not a graph id`);
  const workdir = text(env, "WORKDIR", tmpdir());
  const onBehalfOf = text(env, "ON_BEHALF_OF", "");
  return {
    app,
    repo,
    codebase: resolve(text(env, "CODEBASE", "/codebase")),
    exclude: list(env, "EXCLUDE_DIRS", "node_modules,build,dist,.git,.codegraph,.svn").map(trimSlashes),
    components: list(env, "COMPONENTS", ""),
    webapps: list(env, "WEBAPP", ""),
    technicalGraph,
    workdir,
    deltaFile: text(env, "DELTA_FILE", join(workdir, `ofbiz-screens-${app}.ndjson`)),
    mcpUrl: text(env, "KANOPAI_MCP_URL", "http://localhost:3000/mcp"),
    apiKey: text(env, "KANOPAI_API_KEY", ""),
    chunkSize: number(env, "CHUNK_SIZE", LIMITS.appendItems, { min: 1, max: LIMITS.appendItems, integer: true }),
    onBehalfOf: onBehalfOf === "" ? null : onBehalfOf,
    anchorWaitSeconds: number(env, "ANCHOR_WAIT_SECONDS", 600, { min: 0, max: 86_400, integer: true }),
    submissionTimeoutSeconds: number(env, "SUBMISSION_TIMEOUT_SECONDS", 3600, { min: 1, max: 86_400, integer: true }),
    pollSeconds: number(env, "POLL_SECONDS", 5, { min: 0.01, max: 3600, integer: false }),
  };
}
