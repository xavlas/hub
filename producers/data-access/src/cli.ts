// CLI of the scanner (src/main.ts): scan | submit | run, with the exit codes of the other producers.
import type { AnchorType, SubmissionStatus } from "@kanopai/server/contract";
import { createClient, type McpCallClient, ToolCallError } from "./client.ts";
import { ConfigError, configFromEnv, type ProducerConfig } from "./config.ts";
import { discoverDatabaseGraphs, type HubStats, loadDatabaseIndex, McpTechnicalIndex } from "./hub.ts";
import { countLines, DeltaFileError, openDelta, scanToDelta } from "./pipeline.ts";
import { diffSummary, sleep, submitStream, waitForSubmission } from "./submit.ts";

export const EXIT = { applied: 0, failure: 1, pendingReview: 3, unreadableInput: 4, anchorsMissing: 5 } as const;

const USAGE = `usage: kanopai-data-access <command> [delta.ndjson]
  scan     read CODEBASE, resolve sources in TECHNICAL_GRAPH and targets in the DATABASE_GRAPH graphs through the MCP (reads
           only), write the delta as NDJSON (default DELTA_FILE) and print counts (dry run)
  submit   submit a delta file as data_access/<APP> through the MCP and wait for its instruction
  run      scan, then submit
environment: CODEBASE (/codebase), EXCLUDE_DIRS (Bases), SCHEMA_OWNER (PILDBA), APP (pilot), REPO (APP),
  TECHNICAL_GRAPH (technical/<APP>), DATABASE_GRAPH (comma-separated, one graph per schema; default: the database
  graphs scoped on application:<APP>, else database/<APP>), KANOPAI_MCP_URL, KANOPAI_API_KEY, WORKDIR,
  PROFILE (pilot, java), PROCEDURE_BASE_CLASSES, HIBERNATE_CONFIGS (<cfg path>=<graph>,...), JPA_GRAPH (java profile),
  PROC_BRIDGE (1; 0 leaves the Pro*C files out), CPP_TABLE_METHODS (GetTable), CPP_ACCESS_BASES, CPP_STATIC_USE_MACRO,
  CPP_ACCESS_OPERATIONS (<method>=<operation>,...), CPP_SEARCH_METHODS (pilot profile: C++ access classes),
  APPLICATION_PATHS (java profile: the parts of a shared repository, set by the launcher),
  DELTA_FILE, CHUNK_SIZE, ON_BEHALF_OF, ANCHOR_WAIT_SECONDS, SUBMISSION_TIMEOUT_SECONDS, POLL_SECONDS
exit codes: 0 applied (or scanned), 3 pending_review, 4 codebase, graph or delta file unreadable, 5 anchors missing,
  1 anything else`;

class AnchorsMissingError extends Error {
  override name = "AnchorsMissingError";
}

class InputError extends Error {
  override name = "InputError";
}

type Log = (m: string) => void;

async function waitForHealth(c: ProducerConfig, deadline: number, log: Log): Promise<void> {
  const url = new URL("/health", c.mcpUrl);
  let last = "";
  for (;;) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      await res.body?.cancel();
      if (res.ok) return;
      last = `HTTP ${res.status}`;
    } catch (e) {
      last = (e as Error).message;
    }
    if (Date.now() >= deadline)
      throw new Error(`${url.href} not healthy within ANCHOR_WAIT_SECONDS=${c.anchorWaitSeconds} (${last})`);
    log(`waiting for ${url.href} (${last})`);
    await sleep(c.pollSeconds * 1000);
  }
}

async function anchorExists(client: McpCallClient, anchorId: string): Promise<boolean> {
  const sep = anchorId.indexOf(":");
  try {
    const page = await client.call("find_anchors", {
      anchor_type: anchorId.slice(0, sep) as AnchorType,
      text: anchorId.slice(sep + 1),
      limit: 100,
    });
    if (page.items.some((e) => e.natural_key === anchorId && !e.retired)) return true;
  } catch (e) {
    if (!(e instanceof ToolCallError)) throw e;
  }
  try {
    const el = await client.call("get_element", { ref: { anchor: anchorId } });
    return !el.retired;
  } catch (e) {
    if (e instanceof ToolCallError && e.code === "NOT_FOUND") return false;
    throw e;
  }
}

async function waitForAnchors(client: McpCallClient, anchors: string[], c: ProducerConfig, deadline: number, log: Log) {
  for (;;) {
    const present = await Promise.all(anchors.map((a) => anchorExists(client, a)));
    const missing = anchors.filter((_, i) => !present[i]);
    if (missing.length === 0) return;
    if (Date.now() >= deadline) {
      throw new AnchorsMissingError(
        `anchors ${missing.join(", ")} do not exist after ${c.anchorWaitSeconds} s: ask a steward to create the anchors ` +
          "in graph anchors (find_anchors lists them), then run the scanner again",
      );
    }
    log(`waiting for anchors ${missing.join(", ")}`);
    await sleep(c.pollSeconds * 1000);
  }
}

/**
 * The database graphs to search: DATABASE_GRAPH when set; otherwise those of the application on the hub (a graph of
 * ontology database scoped on application:<APP>, in id order), else database/<APP>, which requireGraph then reports
 * as missing.
 */
async function databaseGraphsOf(client: McpCallClient, c: ProducerConfig, log: Log): Promise<string[]> {
  if (c.databaseGraphs !== null) return c.databaseGraphs;
  const found = await discoverDatabaseGraphs(client, c.app);
  if (found.length === 0) return [`database/${c.app}`];
  log(`database graphs of application:${c.app}: ${found.join(", ")}`);
  return found;
}

/** Every graph must exist: the scanner links two graphs, it never stands in for either. */
async function requireGraph(client: McpCallClient, graph: string, first: string): Promise<void> {
  try {
    const g = await client.call("get_graph", { graph_id: graph });
    if (g.state !== "active") throw new InputError(`graph ${graph} is ${g.state}; wait until it is active`);
  } catch (e) {
    if (e instanceof ToolCallError && e.code === "NOT_FOUND") {
      throw new InputError(`graph ${graph} does not exist on the hub: run first ${first}`);
    }
    throw e;
  }
}

async function graphExists(client: McpCallClient, graph: string): Promise<boolean> {
  try {
    await client.call("get_graph", { graph_id: graph });
    return true;
  } catch (e) {
    if (e instanceof ToolCallError && e.code === "NOT_FOUND") return false;
    throw e;
  }
}

async function scanCommand(c: ProducerConfig, deltaFile: string, log: Log): Promise<number> {
  if (c.apiKey === "") throw new ConfigError("KANOPAI_API_KEY is required: the scan reads both graphs through the MCP");
  await waitForHealth(c, Date.now() + c.anchorWaitSeconds * 1000, log);
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    await requireGraph(client, c.technicalGraph, "kanopai index <code dir>, then kanopai submit");
    let databaseGraphs = await databaseGraphsOf(client, c, log);
    if (c.databaseGraphs === null && !(await graphExists(client, databaseGraphs[0] as string))) {
      // No schema on the hub (no DDL read yet, or a code base that declares its tables elsewhere): the scan still
      // writes what the code says, every table it names becoming a gap that keeps the name.
      log(
        `no database graph of application:${c.app} on the hub (${databaseGraphs[0]} does not exist): every table the code names is written as a gap (unresolved_target). Run first, when the DDL exists: kanopai producer database run, then this scan again.`,
      );
      databaseGraphs = [];
    }
    for (const g of databaseGraphs) await requireGraph(client, g, "kanopai producer database run");
    const stats: HubStats = { database_pages: 0, technical_calls: 0, technical_truncated: 0 };
    const started = Date.now();
    const database = await loadDatabaseIndex(client, databaseGraphs, stats);
    if (databaseGraphs.length > 0)
      log(
        `read ${database.size} nodes of ${databaseGraphs.join(", ")} in ${stats.database_pages} pages (${((Date.now() - started) / 1000).toFixed(1)} s)`,
      );
    const technical = new McpTechnicalIndex(client, c.technicalGraph, stats);
    const r = await scanToDelta(
      {
        app: c.app,
        repo: c.repo,
        codebase: c.codebase,
        exclude: c.exclude,
        owner: c.owner,
        technical,
        database,
        deltaFile,
        onBehalfOf: c.onBehalfOf,
        profile: c.profile,
        proc: c.proc,
        cppAccess: c.cppAccess,
        procedureBaseClasses: c.procedureBaseClasses,
        procedureNameMethods: c.procedureNameMethods,
        hibernateConfigs: c.hibernateConfigs,
        jpaGraph: c.jpaGraph,
        jpaUnits: c.jpaUnits,
        applications: c.applications,
      },
      log,
    );
    log(
      `technical reads: ${stats.technical_calls} calls to ${c.technicalGraph}, ${stats.technical_truncated} files still truncated after reading them container by container`,
    );
    for (const line of countLines(r)) log(line);
    return EXIT.applied;
  } finally {
    await client.close();
  }
}

export function exitCodeOf(status: SubmissionStatus): number {
  if (status === "applied") return EXIT.applied;
  if (status === "pending_review") return EXIT.pendingReview;
  return EXIT.failure;
}

async function submitCommand(c: ProducerConfig, deltaFile: string, log: Log): Promise<number> {
  if (c.apiKey === "") throw new ConfigError("KANOPAI_API_KEY is required by the submit command");
  let delta: Awaited<ReturnType<typeof openDelta>>;
  try {
    delta = await openDelta(deltaFile);
  } catch (e) {
    if (e instanceof DeltaFileError) throw e;
    throw new DeltaFileError(`cannot read the delta file ${deltaFile}: ${(e as Error).message}`);
  }
  const { header } = delta;
  log(`delta ${deltaFile}: ${header.title}`);
  const deadline = Date.now() + c.anchorWaitSeconds * 1000;
  await waitForHealth(c, deadline, log);
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    await waitForAnchors(client, header.scope ?? [], c, deadline, log);
    const closed = await submitStream(client, header, delta.items, c.chunkSize, log);
    log(`waiting for the instruction of ${closed.id} (polling every ${c.pollSeconds} s)`);
    const final = await waitForSubmission(client, closed.id, c.submissionTimeoutSeconds, c.pollSeconds);
    for (const line of diffSummary(final)) log(line);
    return exitCodeOf(final.status);
  } finally {
    await client.close();
  }
}

/** CLI entry (src/main.ts): scan | submit | run. Returns the exit code. */
export async function runProducer(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  const log: Log = (m) => console.log(m);
  const command = argv[0];
  if (command === "--help" || command === "-h" || command === "help") {
    console.log(USAGE);
    return EXIT.applied;
  }
  if (command !== "scan" && command !== "submit" && command !== "run") {
    console.error(command === undefined ? USAGE : `unknown command ${JSON.stringify(command)}\n${USAGE}`);
    return EXIT.failure;
  }
  try {
    const c = configFromEnv(env);
    const deltaFile = argv[1] ?? c.deltaFile;
    if (command === "scan") return await scanCommand(c, deltaFile, log);
    if (command === "submit") return await submitCommand(c, deltaFile, log);
    const scanned = await scanCommand(c, deltaFile, log);
    return scanned === EXIT.applied ? await submitCommand(c, deltaFile, log) : scanned;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`error: ${message}`);
    if (e instanceof DeltaFileError || e instanceof InputError) return EXIT.unreadableInput;
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return EXIT.unreadableInput;
    if (e instanceof AnchorsMissingError) return EXIT.anchorsMissing;
    return EXIT.failure;
  }
}
