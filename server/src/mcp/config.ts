// Server configuration from the environment (section 10.1). Defaults are the dev values of the compose file, so
// that `pnpm kanopai serve` works against a local Neo4j started with the same defaults.
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pkg from "../../package.json" with { type: "json" };
import { DEFAULT_LANGUAGE, isLanguage, LANGUAGES, type Language } from "../read/pending-messages.ts";
import type { ServerConfig } from "./types.ts";

/** Repository root, resolved from this file (server/src/mcp/config.ts). */
export const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

type Env = Readonly<Record<string, string | undefined>>;

function value(env: Env, name: string): string | undefined {
  const v = env[name];
  return v === undefined || v.trim() === "" ? undefined : v;
}

function integer(env: Env, name: string, fallback: number | undefined, min: number, max: number): number | undefined {
  const raw = value(env, name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}, got "${raw}"`);
  }
  return n;
}

/** KANOPAI_LANGUAGE, en or fr (case and spaces ignored); absent or empty: English. */
function language(env: Env): Language {
  const raw = value(env, "KANOPAI_LANGUAGE");
  if (raw === undefined) return DEFAULT_LANGUAGE;
  const v = raw.trim().toLowerCase();
  if (!isLanguage(v)) throw new Error(`KANOPAI_LANGUAGE must be one of ${LANGUAGES.join(", ")}, got "${raw}"`);
  return v;
}

export function loadServerConfig(env: Env): ServerConfig {
  const uri = value(env, "NEO4J_URI") ?? "bolt://localhost:7687";
  const readerUser = value(env, "KANOPAI_READER_USER") ?? "kanopai_reader";
  const instance = value(env, "KANOPAI_INSTANCE") ?? "local";
  const seedFile = value(env, "KANOPAI_SEED_FILE") ?? null;
  const seedPrincipal = value(env, "KANOPAI_SEED_PRINCIPAL") ?? null;
  const seedReviewer = value(env, "KANOPAI_SEED_REVIEWER") ?? null;
  if (seedFile !== null && seedPrincipal === null) {
    throw new Error("KANOPAI_SEED_PRINCIPAL is required when KANOPAI_SEED_FILE is set");
  }
  const store: ServerConfig["store"] = {
    uri,
    user: value(env, "NEO4J_USER") ?? "neo4j",
    password: value(env, "NEO4J_PASSWORD") ?? "kanopai-dev-neo4j",
    readerUser,
    readerPassword: value(env, "KANOPAI_READER_PASSWORD") ?? "kanopai-dev-reader",
  };
  const database = value(env, "NEO4J_DATABASE");
  if (database !== undefined) store.database = database;
  const retries = integer(env, "KANOPAI_CONNECT_RETRIES", undefined, 1, 10_000);
  if (retries !== undefined) store.connectRetries = retries;
  const delay = integer(env, "KANOPAI_CONNECT_RETRY_MS", undefined, 0, 600_000);
  if (delay !== undefined) store.retryDelayMs = delay;
  return {
    port: integer(env, "KANOPAI_PORT", 3000, 0, 65_535) ?? 3000,
    host: value(env, "KANOPAI_HOST") ?? null,
    instance,
    readLayerUrl: value(env, "KANOPAI_READ_LAYER_URL") ?? uri,
    readerUser,
    version: value(env, "KANOPAI_VERSION") ?? pkg.version,
    catalogDir: value(env, "KANOPAI_CATALOG") ?? join(REPO_ROOT, "catalog"),
    dataDir: value(env, "KANOPAI_DATA") ?? join(homedir(), ".kanopai", instance, "data"),
    principalsFile: value(env, "KANOPAI_PRINCIPALS") ?? join(REPO_ROOT, "compose", "config", "principals.yaml"),
    audiencesFile: value(env, "KANOPAI_AUDIENCES") ?? join(REPO_ROOT, "compose", "config", "audiences.yaml"),
    frontendDir: value(env, "KANOPAI_FRONTEND_DIR") ?? join(REPO_ROOT, "frontend", "dist"),
    sourceRoot: value(env, "KANOPAI_SOURCE_ROOT") ?? null,
    brandingFile: value(env, "KANOPAI_BRANDING") ?? join(REPO_ROOT, "compose", "config", "branding.yaml"),
    language: language(env),
    seedFile,
    seedPrincipal,
    seedReviewer,
    store,
  };
}
