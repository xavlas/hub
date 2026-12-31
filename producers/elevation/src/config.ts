// Configuration from the environment, with the names and defaults of the other producers.
import { LIMITS } from "@kanopai/server/contract";

/**
 * Which link types of a graph the elevation raises, by ontology. The subject is the node whose executable is searched
 * (a functional treatment, a process task); a data link speaks for a subject (from it, or from a requirement or change
 * whose concerns subject it is); an implemented-by link goes from code to the subject; a realized-by link goes from a
 * node of another graph (a functional treatment) to the subject, and that node's own implemented-by link, read with the
 * profile of its graph's ontology, gives the executable.
 */
export interface LinkProfile {
  subject: string;
  usesData: readonly string[];
  implementedBy: readonly string[];
  realizedBy: readonly string[];
}

export const PROFILES: Readonly<Record<string, LinkProfile>> = {
  functional: {
    subject: "treatment",
    usesData: ["uses_data", "concerns"],
    implementedBy: ["code_implements"],
    realizedBy: [],
  },
  process: { subject: "task", usesData: ["uses_data"], implementedBy: ["implemented_by"], realizedBy: ["realizes"] },
};

export interface ElevationConfig {
  mcpUrl: string;
  apiKey: string;
  app: string;
  /** The graph whose links are raised (GRAPH); its ontology picks the link profile. */
  graph: string;
  /** Overrides of the profile of the graph's ontology (SUBJECT_TYPE, DATA_LINKS, IMPLEMENTED_BY_LINKS, REALIZED_BY_LINKS). */
  profileOverride: Partial<LinkProfile>;
  /** The functional graph: the elevated graph by default, and where a realized-by treatment's code link is read. */
  functionalGraph: string;
  technicalGraph: string;
  dataAccessGraph: string;
  /**
   * The database graphs of the application, one per schema (DATABASE_GRAPH, comma-separated), or null when it is not
   * set: the scan then reads the database graphs scoped on application:<APP> from the hub.
   */
  databaseGraphs: string[] | null;
  /** Repository root on disk: the bounded text search reads the files the traversal reached, nothing else. */
  codebase: string;
  /** Hops of the traversal from the executable's file nodes (file = 0, its symbols = 1, what they call = 2, ...). */
  maxDepth: number;
  /** Technical nodes one executable may reach before the traversal stops (reported as exhausted). */
  maxNodes: number;
  /** traverse calls in flight. */
  concurrency: number;
  /** Follow only asserted technical links (a hypothesis link is a weak name match of CodeGraph). */
  assertedOnly: boolean;
  /** The agent's judgments on contradiction candidates (JSON), or null. */
  judgmentsFile: string | null;
  onBehalfOf: string | null;
  chunkSize: number;
  submissionTimeoutSeconds: number;
  pollSeconds: number;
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

function integer(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = text(env, name, "");
  if (raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new ConfigError(`${name}=${raw} is invalid: expected an integer between ${min} and ${max}`);
  return n;
}

function optional(env: Env, name: string): string | null {
  const v = text(env, name, "");
  return v === "" ? null : v;
}

function list(env: Env, name: string): string[] | null {
  const v = optional(env, name);
  return v === null
    ? null
    : v
        .split(",")
        .map((x) => x.trim())
        .filter((x) => x !== "");
}

/** The profile of an ontology ("process" or "process@1.0.0"), with the overrides of the environment. */
export function profileFor(ontology: string, override: Partial<LinkProfile> = {}): LinkProfile {
  const name = ontology.split("@")[0] as string;
  const base = PROFILES[name];
  const p = { ...(base ?? { subject: "", usesData: [], implementedBy: [], realizedBy: [] }), ...override };
  if (p.subject === "" || (p.usesData.length === 0 && p.implementedBy.length === 0))
    throw new ConfigError(
      `no link profile for ontology ${name}: set SUBJECT_TYPE and DATA_LINKS or IMPLEMENTED_BY_LINKS (known: ${Object.keys(PROFILES).join(", ")})`,
    );
  return p;
}

export function configFromEnv(env: Env): ElevationConfig {
  const app = text(env, "APP", "pilot");
  const functionalGraph = text(env, "FUNCTIONAL_GRAPH", `functional/${app}`);
  const override: Partial<LinkProfile> = {};
  const subject = optional(env, "SUBJECT_TYPE");
  if (subject !== null) override.subject = subject;
  const usesData = list(env, "DATA_LINKS");
  if (usesData !== null) override.usesData = usesData;
  const implementedBy = list(env, "IMPLEMENTED_BY_LINKS");
  if (implementedBy !== null) override.implementedBy = implementedBy;
  const realizedBy = list(env, "REALIZED_BY_LINKS");
  if (realizedBy !== null) override.realizedBy = realizedBy;
  const databaseGraphs = [...new Set(list(env, "DATABASE_GRAPH") ?? [])];
  const poll = Number(text(env, "POLL_SECONDS", "5"));
  if (!Number.isFinite(poll) || poll < 0.01 || poll > 3600)
    throw new ConfigError(`POLL_SECONDS=${env.POLL_SECONDS} is invalid: expected a number between 0.01 and 3600`);
  return {
    mcpUrl: text(env, "KANOPAI_MCP_URL", "http://localhost:3000/mcp"),
    apiKey: text(env, "KANOPAI_API_KEY", ""),
    app,
    graph: text(env, "GRAPH", functionalGraph),
    profileOverride: override,
    functionalGraph,
    technicalGraph: text(env, "TECHNICAL_GRAPH", `technical/${app}`),
    dataAccessGraph: text(env, "DATA_ACCESS_GRAPH", `data_access/${app}`),
    databaseGraphs: databaseGraphs.length > 0 ? databaseGraphs : null,
    codebase: text(env, "CODEBASE", "codebasetest"),
    maxDepth: integer(env, "MAX_DEPTH", 8, 1, 32),
    maxNodes: integer(env, "MAX_NODES", 20_000, 10, 1_000_000),
    concurrency: integer(env, "CONCURRENCY", 8, 1, 64),
    assertedOnly: text(env, "ASSERTED_ONLY", "1") !== "0",
    judgmentsFile: optional(env, "JUDGMENTS_FILE"),
    onBehalfOf: optional(env, "ON_BEHALF_OF"),
    chunkSize: integer(env, "CHUNK_SIZE", LIMITS.appendItems, 1, LIMITS.appendItems),
    submissionTimeoutSeconds: integer(env, "SUBMISSION_TIMEOUT_SECONDS", 3600, 1, 86_400),
    pollSeconds: poll,
    diffFile: optional(env, "DIFF_FILE"),
  };
}
