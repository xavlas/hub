// CLI (src/main.ts): scan (alias parse) | submit | run, with the exit codes of the other producers.
import { type HubStats, loadDatabaseIndex, McpTechnicalIndex } from "@kanopai/producer-data-access/hub";
import {
  createClient,
  type McpCallClient,
  openDelta,
  submitStream,
  waitForSubmission,
} from "@kanopai/producer-database";
import type { AnchorType, SubmissionStatus } from "@kanopai/server/contract";
import { ConfigError, configFromEnv, type DemoConfig } from "./config.ts";
import { countLines, scanToDelta } from "./pipeline.ts";

export const EXIT = { applied: 0, failure: 1, pendingReview: 3, unreadableInput: 4, anchorsMissing: 5 } as const;

const USAGE = `usage: kanopai-demo-ofbiz-data-access <command> [delta.ndjson]
  scan     read CODEBASE (an OFBiz tree), resolve sources in TECHNICAL_GRAPH and targets in DATABASE_GRAPH through the MCP
           (reads only), write the delta as NDJSON (default DELTA_FILE) and print the counts (dry run); alias: parse
  submit   submit a delta file as data_access/<APP> through the MCP and wait for its instruction
  run      scan, then submit
environment: CODEBASE (/codebase), EXCLUDE_DIRS, APP (ofbiz), REPO (APP), TECHNICAL_GRAPH (technical/<APP>),
  DATABASE_GRAPH (database/<APP>), KANOPAI_MCP_URL, KANOPAI_API_KEY, WORKDIR, DELTA_FILE, CHUNK_SIZE, ON_BEHALF_OF,
  ANCHOR_WAIT_SECONDS, SUBMISSION_TIMEOUT_SECONDS, POLL_SECONDS
exit codes: 0 applied (or scanned), 3 pending_review, 4 codebase, graph or delta file unreadable, 5 anchors missing,
  1 anything else`;

class InputError extends Error {
  override name = "InputError";
}

class AnchorsMissingError extends Error {
  override name = "AnchorsMissingError";
}

type Log = (m: string) => void;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A tool error by name and code: the client class is the database producer's own. */
function toolCode(e: unknown): unknown {
  return e instanceof Error && e.name === "ToolCallError" ? (e as { code?: unknown }).code : undefined;
}

async function waitForHealth(c: DemoConfig, deadline: number, log: Log): Promise<void> {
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
    if (toolCode(e) === undefined) throw e;
  }
  try {
    return !(await client.call("get_element", { ref: { anchor: anchorId } })).retired;
  } catch (e) {
    if (toolCode(e) === "NOT_FOUND") return false;
    throw e;
  }
}

async function waitForAnchors(client: McpCallClient, anchors: string[], c: DemoConfig, deadline: number, log: Log) {
  for (;;) {
    const present = await Promise.all(anchors.map((a) => anchorExists(client, a)));
    const missing = anchors.filter((_, i) => !present[i]);
    if (missing.length === 0) return;
    if (Date.now() >= deadline) {
      throw new AnchorsMissingError(
        `anchors ${missing.join(", ")} do not exist after ${c.anchorWaitSeconds} s: load the anchors delta first (a steward creates them, a second steward approves), then run again`,
      );
    }
    log(`waiting for anchors ${missing.join(", ")}`);
    await sleep(c.pollSeconds * 1000);
  }
}

async function requireGraph(client: McpCallClient, graph: string): Promise<void> {
  try {
    const g = await client.call("get_graph", { graph_id: graph });
    if (g.state !== "active") throw new InputError(`graph ${graph} is ${g.state}; wait until it is active`);
  } catch (e) {
    if (toolCode(e) === "NOT_FOUND")
      throw new InputError(`graph ${graph} does not exist on the hub: load its producer first`);
    throw e;
  }
}

async function scanCommand(c: DemoConfig, deltaFile: string, log: Log): Promise<number> {
  if (c.apiKey === "") throw new ConfigError("KANOPAI_API_KEY is required: the scan reads both graphs through the MCP");
  await waitForHealth(c, Date.now() + c.anchorWaitSeconds * 1000, log);
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    await requireGraph(client, c.technicalGraph);
    await requireGraph(client, c.databaseGraph);
    const stats: HubStats = { database_pages: 0, technical_calls: 0, technical_truncated: 0 };
    const started = Date.now();
    const database = await loadDatabaseIndex(client, c.databaseGraph, stats);
    log(
      `read ${database.size} nodes of ${c.databaseGraph} in ${stats.database_pages} pages (${((Date.now() - started) / 1000).toFixed(1)} s)`,
    );
    const technical = new McpTechnicalIndex(client, c.technicalGraph, stats);
    const r = await scanToDelta(
      {
        app: c.app,
        repo: c.repo,
        codebase: c.codebase,
        exclude: c.exclude,
        technical,
        database,
        deltaFile,
        onBehalfOf: c.onBehalfOf,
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

async function submitCommand(c: DemoConfig, deltaFile: string, log: Log): Promise<number> {
  if (c.apiKey === "") throw new ConfigError("KANOPAI_API_KEY is required by the submit command");
  let delta: Awaited<ReturnType<typeof openDelta>>;
  try {
    delta = await openDelta(deltaFile);
  } catch (e) {
    if (e instanceof Error && e.name === "DeltaFileError") throw new InputError(e.message);
    throw new InputError(`cannot read the delta file ${deltaFile}: ${(e as Error).message}`);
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
    log(
      `submission ${final.id} ${final.status} (graph ${final.graph_id}${final.graph_version_after === null ? "" : ` version ${final.graph_version_after}`}): items ${final.item_count}, errors ${final.error_count}, warnings ${final.warning_count}`,
    );
    if (final.failure) log(`failure: ${final.failure}`);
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
  const command = argv[0] === "parse" ? "scan" : argv[0];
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
    console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
    if (e instanceof InputError || (e as NodeJS.ErrnoException).code === "ENOENT") return EXIT.unreadableInput;
    if (e instanceof AnchorsMissingError) return EXIT.anchorsMissing;
    return EXIT.failure;
  }
}
