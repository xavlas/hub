// Configuration from the environment, with the names and defaults of producers/codegraph and producers/database.
import { LIMITS } from "@kanopai/server/contract";

export interface CliConfig {
  mcpUrl: string;
  apiKey: string;
  chunkSize: number;
  /** Person recorded in the origin; overrides header.on_behalf_of of the delta file when set. */
  onBehalfOf: string | null;
  submissionTimeoutSeconds: number;
  pollSeconds: number;
  /** Where submit writes the full get_submission result (summary and diff) as JSON, or null. */
  diffFile: string | null;
}

export class ConfigError extends Error {
  override name = "ConfigError";
}

type Env = Readonly<Record<string, string | undefined>>;

function text(env: Env, name: string, fallback: string): string {
  const v = env[name];
  return v === undefined || v.trim() === "" ? fallback : v.trim();
}

function number(env: Env, name: string, fallback: number, check: { min: number; max: number; integer: boolean }) {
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

export function configFromEnv(env: Env): CliConfig {
  const onBehalfOf = text(env, "ON_BEHALF_OF", "");
  const diffFile = text(env, "DIFF_FILE", "");
  return {
    mcpUrl: text(env, "KANOPAI_MCP_URL", "http://localhost:3000/mcp"),
    apiKey: text(env, "KANOPAI_API_KEY", ""),
    chunkSize: number(env, "CHUNK_SIZE", LIMITS.appendItems, { min: 1, max: LIMITS.appendItems, integer: true }),
    onBehalfOf: onBehalfOf === "" ? null : onBehalfOf,
    submissionTimeoutSeconds: number(env, "SUBMISSION_TIMEOUT_SECONDS", 3600, { min: 1, max: 86_400, integer: true }),
    pollSeconds: number(env, "POLL_SECONDS", 5, { min: 0.01, max: 3600, integer: false }),
    diffFile: diffFile === "" ? null : diffFile,
  };
}
