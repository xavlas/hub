// CLI of the producer (src/main.ts): parse | submit | run | check, with the exit codes of the CodeGraph producer.
import type { AnchorType, SubmissionStatus } from "@kanopai/server/contract";
import { createClient, type McpCallClient, ToolCallError } from "./client.ts";
import { ConfigError, configFromEnv, type ProducerConfig, scratchPath } from "./config.ts";
import { countLines, DeltaFileError, openDelta, parseSchema } from "./pipeline.ts";
import { definedNames, staleGraphs, staleLines } from "./stale.ts";
import { diffSummary, sleep, submitStream, waitForSubmission } from "./submit.ts";

export const EXIT = { applied: 0, failure: 1, pendingReview: 3, unreadableInput: 4, anchorsMissing: 5 } as const;

const USAGE = `usage: kanopai-database <command> [delta.ndjson]
  parse    read SCHEMA_DIR under CODEBASE and write the delta as NDJSON (default DELTA_FILE); print counts (dry run)
  submit   submit a delta file to its graph (DATABASE_GRAPH) through the MCP and wait for its instruction
  run      parse, then submit
  check    compare a delta file with the hub, writing nothing: the graphs whose code names what this schema now defines
           (submit and run say it too)
environment: CODEBASE (/codebase), SCHEMA_DIR (Bases/Dev), SCHEMA_OWNER (PILDBA; DBO for tsql), APP (pilot), REPO (APP),
  DIALECT (oracle, or tsql for Sybase ASE and SQL Server deliveries replayed in release order), SCHEMA_PATTERN (a regular
  expression on the path under SCHEMA_DIR: only the files that match are read),
  DATABASE_GRAPH (database/<APP>; database/<app>-<schema> when the application has several schemas), KANOPAI_MCP_URL, KANOPAI_API_KEY, WORKDIR (scratch files), DELTA_FILE, CHUNK_SIZE, ON_BEHALF_OF,
  ANCHOR_WAIT_SECONDS, SUBMISSION_TIMEOUT_SECONDS, POLL_SECONDS
exit codes: 0 applied (or parsed), 3 pending_review, 4 schema directory or delta file unreadable, 5 anchors missing,
  1 anything else`;

class AnchorsMissingError extends Error {
  override name = "AnchorsMissingError";
}

class SchemaDirError extends Error {
  override name = "SchemaDirError";
}

type Log = (m: string) => void;

function parseCommand(c: ProducerConfig, deltaFile: string, log: Log): number {
  let r: ReturnType<typeof parseSchema>;
  try {
    r = parseSchema(
      {
        app: c.app,
        graph: c.graph,
        repo: c.repo,
        codebase: c.codebase,
        schemaDir: c.schemaDir,
        owner: c.owner,
        dialect: c.dialect,
        patterns: c.schemaPatterns,
        scratch: scratchPath(c),
        deltaFile,
        onBehalfOf: c.onBehalfOf,
      },
      log,
    );
  } catch (e) {
    if (e instanceof Error && /SCHEMA_DIR .* is not a directory/.test(e.message)) throw new SchemaDirError(e.message);
    throw e;
  }
  for (const line of countLines(r)) log(line);
  return EXIT.applied;
}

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
  const anchorType = anchorId.slice(0, sep) as AnchorType;
  try {
    const page = await client.call("find_anchors", {
      anchor_type: anchorType,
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

async function waitForAnchors(
  client: McpCallClient,
  anchors: string[],
  c: ProducerConfig,
  deadline: number,
  log: Log,
): Promise<void> {
  for (;;) {
    let missing = anchors;
    try {
      const present = await Promise.all(anchors.map((a) => anchorExists(client, a)));
      missing = anchors.filter((_, i) => !present[i]);
      if (missing.length === 0) return;
    } catch (e) {
      if (e instanceof ToolCallError && e.code !== "INTERNAL") throw e;
      log(`anchor lookup failed (${(e as Error).message}); retrying`);
    }
    if (Date.now() >= deadline) {
      throw new AnchorsMissingError(
        `anchors ${missing.join(", ")} do not exist after ${c.anchorWaitSeconds} s: ask a steward to create the anchors ` +
          "in graph anchors (find_anchors lists them), then run the producer again",
      );
    }
    log(`waiting for anchors ${missing.join(", ")}`);
    await sleep(c.pollSeconds * 1000);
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
    const code = exitCodeOf(final.status);
    if (code !== EXIT.failure) {
      // What is submitted is submitted: a hub that does not answer here only costs the signal.
      try {
        await logStale(c, client, deltaFile, log);
      } catch (e) {
        log(`graphs to read again: not checked (${(e as Error).message}); run the check command`);
      }
    }
    return code;
  } finally {
    await client.close();
  }
}

async function logStale(c: ProducerConfig, client: McpCallClient, deltaFile: string, log: Log): Promise<void> {
  const { header, items } = await openDelta(deltaFile);
  for (const line of staleLines(await staleGraphs(client, c.app, header.graph, await definedNames(items)))) log(line);
}

async function checkCommand(c: ProducerConfig, deltaFile: string, log: Log): Promise<number> {
  if (c.apiKey === "") throw new ConfigError("KANOPAI_API_KEY is required by the check command");
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    await logStale(c, client, deltaFile, log);
    return EXIT.applied;
  } finally {
    await client.close();
  }
}

/** CLI entry (src/main.ts): parse | submit | run | check. Returns the exit code. */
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
  if (command !== "parse" && command !== "submit" && command !== "run" && command !== "check") {
    console.error(command === undefined ? USAGE : `unknown command ${JSON.stringify(command)}\n${USAGE}`);
    return EXIT.failure;
  }
  try {
    const c = configFromEnv(env);
    const deltaFile = argv[1] ?? c.deltaFile;
    if (command === "parse") return parseCommand(c, deltaFile, log);
    if (command === "check") return await checkCommand(c, deltaFile, log);
    if (command === "submit") return await submitCommand(c, deltaFile, log);
    const parsed = parseCommand(c, deltaFile, log);
    return parsed === EXIT.applied ? await submitCommand(c, deltaFile, log) : parsed;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`error: ${message}`);
    if (e instanceof SchemaDirError || e instanceof DeltaFileError) return EXIT.unreadableInput;
    if (e instanceof AnchorsMissingError) return EXIT.anchorsMissing;
    return EXIT.failure;
  }
}
