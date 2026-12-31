// CLI of the descriptor producer (src/main.ts): scan | submit | run, with the exit codes of the other producers.
import type { SubmissionStatus } from "@kanopai/server/contract";
import { createClient, type McpCallClient } from "./client.ts";
import { ConfigError, configFromEnv, type ProducerConfig } from "./config.ts";
import { ONTOLOGY, ONTOLOGY_VERSION } from "./delta.ts";
import { type GraphState, graphState, type HubStats, McpTechnicalLookup, readPrevious } from "./hub.ts";
import { countLines, DeltaFileError, openDelta, scanToDelta } from "./pipeline.ts";
import { diffSummary, sleep, submitStream, waitForSubmission } from "./submit.ts";

export const EXIT = { applied: 0, failure: 1, pendingReview: 3, unreadableInput: 4 } as const;

const USAGE = `usage: kanopai-descriptors <command> [delta.ndjson]
  scan     read CODEBASE/DESCRIPTOR_DIR, resolve sources and targets in TECHNICAL_GRAPH through the MCP (reads only),
           write the delta as NDJSON (default DELTA_FILE) and print counts (dry run)
  submit   submit a delta file to DATA_ACCESS_GRAPH (a pure delta) through the MCP and wait for its instruction
  run      scan, then submit
environment: CODEBASE (/codebase), DESCRIPTOR_DIR (JSON), APP (pilot), REPO (APP), TECHNICAL_GRAPH
  (technical/<APP>), DATA_ACCESS_GRAPH (data_access/<APP>), KANOPAI_MCP_URL, KANOPAI_API_KEY, WORKDIR, DELTA_FILE,
  CHUNK_SIZE, ON_BEHALF_OF, WAIT_SECONDS, SUBMISSION_TIMEOUT_SECONDS, POLL_SECONDS
exit codes: 0 applied (or scanned), 3 pending_review, 4 codebase, graph or delta file unreadable (or the data-access
  graph not at ${ONTOLOGY}@${ONTOLOGY_VERSION} for submit), 1 anything else`;

class InputError extends Error {
  override name = "InputError";
}

type Log = (m: string) => void;

async function waitForHealth(c: ProducerConfig, log: Log): Promise<void> {
  const url = new URL("/health", c.mcpUrl);
  const deadline = Date.now() + c.waitSeconds * 1000;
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
      throw new Error(`${url.href} not healthy within WAIT_SECONDS=${c.waitSeconds} (${last})`);
    log(`waiting for ${url.href} (${last})`);
    await sleep(c.pollSeconds * 1000);
  }
}

async function requireGraph(client: McpCallClient, graph: string, stats: HubStats): Promise<GraphState> {
  const g = await graphState(client, graph, stats);
  if (g === null) throw new InputError(`graph ${graph} does not exist on the hub: run its producer first`);
  if (g.state !== "active") throw new InputError(`graph ${graph} is ${g.state}; wait until it is active`);
  return g;
}

/** The descriptor types exist from data_access@1.2.0; the data-access scanner migrates the graph (a reviewed replace). */
function migrationHint(graph: string, g: GraphState): string {
  return (
    `graph ${graph} is at ${g.ontology}@${g.version}, the descriptor types need ${ONTOLOGY}@${ONTOLOGY_VERSION}: ` +
    "run the data-access scanner at that version first (a replace that migrates the graph, reviewed by a steward)"
  );
}

async function scanCommand(c: ProducerConfig, deltaFile: string, log: Log): Promise<number> {
  if (c.apiKey === "")
    throw new ConfigError("KANOPAI_API_KEY is required: the scan reads the technical graph through the MCP");
  await waitForHealth(c, log);
  const client = await createClient(c.mcpUrl, c.apiKey);
  const stats: HubStats = { calls: 0 };
  try {
    await requireGraph(client, c.technicalGraph, stats);
    const da = await requireGraph(client, c.dataAccessGraph, stats);
    let previous = null;
    if (da.version === ONTOLOGY_VERSION) {
      previous = await readPrevious(client, c.dataAccessGraph, stats);
      log(
        `${c.dataAccessGraph}: ${previous.nodes.size} descriptor nodes and ${previous.links.length} links of an earlier run`,
      );
    } else {
      log(`warning: ${migrationHint(c.dataAccessGraph, da)}; submit refuses this delta until then`);
    }
    const started = Date.now();
    const r = await scanToDelta(
      {
        app: c.app,
        repo: c.repo,
        codebase: c.codebase,
        descriptorDir: c.descriptorDir,
        technical: new McpTechnicalLookup(client, c.technicalGraph, stats),
        dataAccessGraph: c.dataAccessGraph,
        previous,
        deltaFile,
        onBehalfOf: c.onBehalfOf,
      },
      log,
    );
    log(`hub reads: ${stats.calls} MCP calls in ${((Date.now() - started) / 1000).toFixed(1)} s`);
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
  if (header.replace_scope !== undefined) {
    throw new DeltaFileError(`${deltaFile} has a replace_scope: this producer only submits pure deltas`);
  }
  log(`delta ${deltaFile}: ${header.title}`);
  await waitForHealth(c, log);
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    const da = await requireGraph(client, header.graph, { calls: 0 });
    if (`${da.ontology}@${da.version}` !== header.ontology) throw new InputError(migrationHint(header.graph, da));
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
    console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
    if (e instanceof DeltaFileError || e instanceof InputError) return EXIT.unreadableInput;
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return EXIT.unreadableInput;
    return EXIT.failure;
  }
}
