// CLI of the batch reader (src/main.ts): parse | submit | run, with the exit codes of the other producers. Copied from
// producers/transaction-engine/src/cli.ts.
import { McpTechnicalIndex } from "@kanopai/producer-data-access/hub";
import { DeltaFileError } from "@kanopai/producer-web-ui";
import type { AnchorType, SubmissionStatus } from "@kanopai/server/contract";
import { createClient, type McpCallClient, ToolCallError } from "./client.ts";
import { ConfigError, configFromEnv, type ProducerConfig } from "./config.ts";
import { countLines, openDelta, parseToDelta } from "./pipeline.ts";
import { McpServiceIndex } from "./services.ts";
import { diffSummary, sleep, submitStream, waitForSubmission } from "./submit.ts";

export const EXIT = { applied: 0, failure: 1, pendingReview: 3, unreadableInput: 4, anchorsMissing: 5 } as const;

const USAGE = `usage: kanopai-batch <command> [delta.ndjson]
  parse    read the start points (schedules, message consumers, runners, mains, jobs, CronJobs, crontabs, scripts) and
           the message channels of CODEBASE, resolve their code in TECHNICAL_GRAPH and the services of OFBiz jobs in
           SERVICE_GRAPHS through the MCP (reads only), write the delta as NDJSON (default DELTA_FILE), print counts
  submit   submit a delta file as batch/<APP> through the MCP and wait for its instruction
  run      parse, then submit
environment: APP (required), REPO (APP), CODEBASE (/codebase), EXCLUDE_DIRS (src/test left out by default),
  TECHNICAL_GRAPH (technical/<APP>), SERVICE_GRAPHS (transaction_engine graphs, comma-separated), APPLICATION_PATHS
  (the map of the platform's parts), JOB_QUEUE_PROFILE (JSON file: a job queue kept in tables), KANOPAI_MCP_URL, KANOPAI_API_KEY, WORKDIR, DELTA_FILE, CHUNK_SIZE, ON_BEHALF_OF,
  ANCHOR_WAIT_SECONDS, SUBMISSION_TIMEOUT_SECONDS, POLL_SECONDS
exit codes: 0 applied (or parsed), 3 pending_review, 4 codebase, technical graph or delta file unreadable,
  5 anchors missing, 1 anything else`;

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
          "(kanopai app add <name> on a field hub), then run the reader again",
      );
    }
    log(`waiting for anchors ${missing.join(", ")}`);
    await sleep(c.pollSeconds * 1000);
  }
}

/** The technical graph must exist: the reader links the start points to its code, it never stands in for it. */
async function requireGraph(client: McpCallClient, graph: string): Promise<void> {
  try {
    const g = await client.call("get_graph", { graph_id: graph });
    if (g.state !== "active") throw new InputError(`graph ${graph} is ${g.state}; wait until it is active`);
  } catch (e) {
    if (e instanceof ToolCallError && e.code === "NOT_FOUND") {
      throw new InputError(
        `graph ${graph} does not exist on the hub: index the code first (kanopai index, kanopai submit)`,
      );
    }
    throw e;
  }
}

async function parseCommand(c: ProducerConfig, deltaFile: string, log: Log): Promise<number> {
  if (c.apiKey === "")
    throw new ConfigError("KANOPAI_API_KEY is required: parse reads the technical graph through the MCP");
  await waitForHealth(c, Date.now() + c.anchorWaitSeconds * 1000, log);
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    await requireGraph(client, c.technicalGraph);
    const stats = { database_pages: 0, technical_calls: 0, technical_truncated: 0 };
    const technical = new McpTechnicalIndex(client, c.technicalGraph, stats);
    const services = new McpServiceIndex(client, c.serviceGraphs);
    const r = await parseToDelta({ ...c, deltaFile, technical, services }, log);
    log(
      `technical reads: ${stats.technical_calls} calls to ${c.technicalGraph}, ${stats.technical_truncated} files truncated`,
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

/** CLI entry (src/main.ts): parse | submit | run. Returns the exit code. */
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
  if (command !== "parse" && command !== "submit" && command !== "run") {
    console.error(command === undefined ? USAGE : `unknown command ${JSON.stringify(command)}\n${USAGE}`);
    return EXIT.failure;
  }
  try {
    const c = configFromEnv(env);
    const deltaFile = argv[1] ?? c.deltaFile;
    if (command === "parse") return await parseCommand(c, deltaFile, log);
    if (command === "submit") return await submitCommand(c, deltaFile, log);
    const parsed = await parseCommand(c, deltaFile, log);
    return parsed === EXIT.applied ? await submitCommand(c, deltaFile, log) : parsed;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`error: ${message}`);
    if (e instanceof DeltaFileError || e instanceof InputError) return EXIT.unreadableInput;
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return EXIT.unreadableInput;
    if (e instanceof AnchorsMissingError) return EXIT.anchorsMissing;
    return EXIT.failure;
  }
}
