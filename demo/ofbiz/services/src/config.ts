// Configuration of the reader from the environment, like the field producers (DESIGN.md 8.2), with the defaults of the
// OFBiz demonstrator: the checkout in codebases/ofbiz, the repository anchor "ofbiz", the technical graph technical/ofbiz.
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { LIMITS } from "@kanopai/server/contract";

export interface ServicesConfig {
  /** The application anchor slug (application:<APP>) and the graph transaction_engine/<APP>. */
  app: string;
  repo: string;
  codebase: string;
  /** COMPONENTS: component names; null reads the components the application slug stands for. */
  components: string[] | null;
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

export function configFromEnv(env: Env): ServicesConfig {
  const app = text(env, "APP", "");
  if (app === "")
    throw new ConfigError("APP is required: the application anchor slug (application:<APP>, e.g. ofbiz-order)");
  const repo = text(env, "REPO", "ofbiz");
  for (const [name, value] of [
    ["APP", app],
    ["REPO", repo],
  ] as const) {
    if (!SLUG.test(value)) {
      throw new ConfigError(`${name}=${value} is invalid: an anchor slug uses a-z, 0-9, '.', '_' and '-' (VISION 4.4)`);
    }
  }
  const technicalGraph = text(env, "TECHNICAL_GRAPH", "technical/ofbiz");
  if (!GRAPH.test(technicalGraph)) throw new ConfigError(`TECHNICAL_GRAPH=${technicalGraph} is not a graph id`);
  const workdir = text(env, "WORKDIR", tmpdir());
  const onBehalfOf = text(env, "ON_BEHALF_OF", "");
  const names = text(env, "COMPONENTS", "")
    .split(",")
    .map((n) => n.trim())
    .filter((n) => n !== "");
  return {
    app,
    repo,
    codebase: resolve(text(env, "CODEBASE", "codebases/ofbiz")),
    components: names.length === 0 ? null : names,
    technicalGraph,
    workdir,
    deltaFile: text(env, "DELTA_FILE", join(workdir, `ofbiz-services-${app}.ndjson`)),
    mcpUrl: text(env, "KANOPAI_MCP_URL", "http://localhost:3000/mcp"),
    apiKey: text(env, "KANOPAI_API_KEY", ""),
    chunkSize: number(env, "CHUNK_SIZE", LIMITS.appendItems, 1, LIMITS.appendItems, true),
    onBehalfOf: onBehalfOf === "" ? null : onBehalfOf,
    anchorWaitSeconds: number(env, "ANCHOR_WAIT_SECONDS", 600, 0, 86_400, true),
    submissionTimeoutSeconds: number(env, "SUBMISSION_TIMEOUT_SECONDS", 3600, 1, 86_400, true),
    pollSeconds: number(env, "POLL_SECONDS", 5, 0.01, 3600, false),
  };
}
