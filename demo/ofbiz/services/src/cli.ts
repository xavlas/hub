// CLI of the OFBiz services reader (src/main.ts): parse | submit | run, with the exit codes of the field producers.
// Copied in shape from producers/transaction-engine/src/cli.ts; the client, the chunked submission and the polling are
// the library of producers/database.
import { McpTechnicalIndex } from "@kanopai/producer-data-access/hub";
import { createClient, type McpCallClient, submitStream, waitForSubmission } from "@kanopai/producer-database";
import { DeltaFileError } from "@kanopai/producer-web-ui";
import type { AnchorType, GraphDiff, SubmissionStatus, SubmissionSummary } from "@kanopai/server/contract";
import { ConfigError, configFromEnv, type ServicesConfig } from "./config.ts";
import { countLines, openDelta, parseToDelta } from "./pipeline.ts";

export const EXIT = { applied: 0, failure: 1, pendingReview: 3, unreadableInput: 4, anchorsMissing: 5 } as const;

const USAGE = `usage: kanopai-demo-ofbiz-services <command> [delta.ndjson]
  parse    read the service definitions and service ECAs of the components of APP under CODEBASE, resolve the Java
           classes in TECHNICAL_GRAPH through the MCP (reads only), write the delta as NDJSON (default DELTA_FILE)
           and print counts (dry run)
  submit   submit a delta file as transaction_engine/<APP> through the MCP and wait for its instruction
  run      parse, then submit
environment: APP (required: ofbiz-order, ofbiz-accounting... or ofbiz-framework for the components of framework/),
  COMPONENTS (component names, comma-separated; default: the ones APP stands for), REPO (ofbiz),
  CODEBASE (codebases/ofbiz), TECHNICAL_GRAPH (technical/ofbiz), KANOPAI_MCP_URL, KANOPAI_API_KEY, WORKDIR, DELTA_FILE,
  CHUNK_SIZE, ON_BEHALF_OF, ANCHOR_WAIT_SECONDS, SUBMISSION_TIMEOUT_SECONDS, POLL_SECONDS
exit codes: 0 applied (or parsed), 3 pending_review, 4 codebase, technical graph or delta file unreadable,
  5 anchors missing, 1 anything else`;

class AnchorsMissingError extends Error {
  override name = "AnchorsMissingError";
}

class InputError extends Error {
  override name = "InputError";
}

type Log = (m: string) => void;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** A NOT_FOUND tool error, by name and code: the client belongs to producers/database, its class is not exported. */
function notFound(e: unknown): boolean {
  return e instanceof Error && e.name === "ToolCallError" && (e as { code?: unknown }).code === "NOT_FOUND";
}

async function waitForHealth(c: ServicesConfig, deadline: number, log: Log): Promise<void> {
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
    if (!(e instanceof Error && e.name === "ToolCallError")) throw e;
  }
  try {
    const el = await client.call("get_element", { ref: { anchor: anchorId } });
    return !el.retired;
  } catch (e) {
    if (notFound(e)) return false;
    throw e;
  }
}

async function waitForAnchors(client: McpCallClient, anchors: string[], c: ServicesConfig, deadline: number, log: Log) {
  for (;;) {
    const present = await Promise.all(anchors.map((a) => anchorExists(client, a)));
    const missing = anchors.filter((_, i) => !present[i]);
    if (missing.length === 0) return;
    if (Date.now() >= deadline) {
      throw new AnchorsMissingError(
        `anchors ${missing.join(", ")} do not exist after ${c.anchorWaitSeconds} s: load demo/ofbiz/load/anchors.ndjson first, then run the reader again`,
      );
    }
    log(`waiting for anchors ${missing.join(", ")}`);
    await sleep(c.pollSeconds * 1000);
  }
}

/** The technical graph must exist: the reader links the services to its classes, it never stands in for it. */
async function requireGraph(client: McpCallClient, graph: string): Promise<void> {
  try {
    const g = await client.call("get_graph", { graph_id: graph });
    if (g.state !== "active") throw new InputError(`graph ${graph} is ${g.state}; wait until it is active`);
  } catch (e) {
    if (notFound(e))
      throw new InputError(
        `graph ${graph} does not exist on the hub: index the code first (kanopai index, kanopai submit)`,
      );
    throw e;
  }
}

async function parseCommand(c: ServicesConfig, deltaFile: string, log: Log): Promise<number> {
  if (c.apiKey === "")
    throw new ConfigError("KANOPAI_API_KEY is required: parse reads the technical graph through the MCP");
  await waitForHealth(c, Date.now() + c.anchorWaitSeconds * 1000, log);
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    await requireGraph(client, c.technicalGraph);
    const stats = { database_pages: 0, technical_calls: 0, technical_truncated: 0 };
    const technical = new McpTechnicalIndex(client, c.technicalGraph, stats);
    const r = await parseToDelta({ ...c, deltaFile, technical }, log);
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

function summaryLines(s: SubmissionSummary & { diff: GraphDiff | null }): string[] {
  const lines = [
    `submission ${s.id} ${s.status} (graph ${s.graph_id}${s.graph_version_after === null ? "" : ` version ${s.graph_version_after}`})`,
  ];
  if (s.failure) lines.push(`failure: ${s.failure}`);
  const d = s.diff;
  if (d === null) {
    lines.push(`items ${s.item_count}, errors ${s.error_count}, warnings ${s.warning_count}`);
    return lines;
  }
  const gaps = Object.entries(d.gaps_by_reason).map(([k, v]) => `${k} ${v}`);
  lines.push(`items ${d.totals.items}; gaps by reason: ${gaps.length > 0 ? gaps.join(", ") : "none"}`);
  lines.push(`validation: ${d.validation.errors} errors, ${d.validation.warnings} warnings`);
  for (const e of d.validation.sample.slice(0, 20))
    lines.push(`  seq ${e.seq ?? "-"} ${e.key ?? ""}: ${e.code} at ${e.path}: ${e.message}`);
  for (const k of d.completeness) lines.push(`completeness ${k.constraint}: ${k.violations} violations`);
  return lines;
}

async function submitCommand(c: ServicesConfig, deltaFile: string, log: Log): Promise<number> {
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
    for (const line of summaryLines(final)) log(line);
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
