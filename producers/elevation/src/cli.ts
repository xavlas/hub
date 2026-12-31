// CLI of the elevation (src/main.ts): scan | submit | run [delta.ndjson]. scan reads the hub and the files the
// traversal reaches and writes an evidence-only delta with its report; submit validates it and submits it with the
// chunked submission of producers/functional; run does both.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  createClient,
  DeltaFileError,
  diffSummary,
  readDelta,
  submitDelta,
  validateDelta,
  validationLines,
  waitForSubmission,
} from "@kanopai/producer-functional";
import type { SubmissionHeader, SubmissionStatus } from "@kanopai/server/contract";
import { type ChainSettings, chainScan, chainSettingsFromEnv, chainSummaryLines, writeChainOutputs } from "./chain.ts";
import { ConfigError, configFromEnv, type ElevationConfig } from "./config.ts";
import { McpHub } from "./hub.ts";
import { MissingGraphError, readJudgments, scan, summaryLines, writeOutputs } from "./pipeline.ts";

export const EXIT = { ok: 0, failure: 1, invalid: 2, pendingReview: 3, missingInput: 4 } as const;

const USAGE = `usage: kanopai-elevation <scan|submit|run> [delta.ndjson]
       kanopai-elevation chain <scan|submit|run> [delta.ndjson]
  scan    read GRAPH (functional/<app>, or process/<app>) and what it cites, traverse from the executable of each
          treatment or task (MAX_DEPTH hops, calls and
          containment, never includes), look for every cited table and column in the code reached (data_access
          links, then a text search bounded to the reached methods), and write the evidence-only delta and
          <delta>.report.json; nothing is submitted
  submit  validate the delta, open a submission, append, close, poll and print the diff (contrary evidence makes
          it wait for the owner's review_submission with the diff_hash)
  run     scan, then submit
  chain   the chain from the click to the data: for each entry point of WEB_UI_GRAPH (web_ui/<APP>), the tables its
          code reaches (code_implements, then the same traversal, then the data_access links and one step in the
          database graphs, and calls_remote to another repository's entry point when the hub holds one), written as
          reaches_data links of CHAIN_GRAPH (chain/<APP>) with replace_scope graph; reads the hub only, never the code;
          default delta file producers/elevation/runs/chain-<APP>.ndjson; REMOTE_GRAPHS: other graphs holding
          calls_remote links
default delta file: producers/elevation/runs/elevation-<APP>.ndjson for functional/<APP>, else
  elevation-<GRAPH with / as ->.ndjson (git-ignored)
environment: KANOPAI_MCP_URL, KANOPAI_API_KEY (required), APP (pilot), GRAPH (functional/<APP>), SUBJECT_TYPE,
  DATA_LINKS, IMPLEMENTED_BY_LINKS, REALIZED_BY_LINKS (override the link profile of the graph's ontology),
  DATABASE_GRAPH (comma-separated, one graph per schema; default: the database graphs scoped on application:<APP>,
  else database/<APP>), CODEBASE (codebasetest), MAX_DEPTH (8),
  MAX_NODES (20000), CONCURRENCY (8), JUDGMENTS_FILE (the agent's contradiction judgments), ON_BEHALF_OF,
  CHUNK_SIZE, SUBMISSION_TIMEOUT_SECONDS, POLL_SECONDS, DIFF_FILE
exit codes: 0 scanned or applied, 2 invalid, 3 pending_review, 4 a graph or the delta file is missing, 1 otherwise`;

type Log = (m: string) => void;

export function defaultChainPath(app: string): string {
  return fileURLToPath(new URL(`../runs/chain-${app}.ndjson`, import.meta.url));
}

export function defaultDeltaPath(app: string, graph = `functional/${app}`): string {
  const name = graph === `functional/${app}` ? app : graph.replaceAll("/", "-");
  return fileURLToPath(new URL(`../runs/elevation-${name}.ndjson`, import.meta.url));
}

function exitCodeOf(status: SubmissionStatus): number {
  if (status === "applied") return EXIT.ok;
  if (status === "pending_review") return EXIT.pendingReview;
  if (status === "invalid") return EXIT.invalid;
  return EXIT.failure;
}

async function runScan(c: ElevationConfig, path: string, log: Log): Promise<void> {
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    const result = await scan(new McpHub(client), c, readJudgments(c.judgmentsFile), log);
    const reportPath = writeOutputs(path, result);
    for (const line of summaryLines(result.report)) log(line);
    log(`delta written to ${path} (${result.items.length} add_evidence items), report to ${reportPath}`);
  } finally {
    await client.close();
  }
}

async function runSubmit(c: ElevationConfig, path: string, log: Log): Promise<number> {
  const read = readDelta(path);
  const header: SubmissionHeader =
    c.onBehalfOf === null ? read.header : { ...read.header, on_behalf_of: { person: c.onBehalfOf } };
  if (read.items.some((it) => it.op !== "add_evidence")) throw new Error(`${path} holds items other than add_evidence`);
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    const v = await validateDelta(client, header, read.items);
    for (const line of validationLines(v)) log(line);
    if (!v.valid) return EXIT.invalid;
    const started = Date.now();
    const closed = await submitDelta(client, header, read.items, c.chunkSize, log);
    const final = await waitForSubmission(client, closed.id, c.submissionTimeoutSeconds, c.pollSeconds);
    log(`settled in ${((Date.now() - started) / 1000).toFixed(1)} s`);
    for (const line of diffSummary(final)) log(line);
    if (c.diffFile !== null) writeFileSync(c.diffFile, `${JSON.stringify(final, null, 2)}\n`);
    return exitCodeOf(final.status);
  } finally {
    await client.close();
  }
}

async function runChainScan(c: ElevationConfig, s: ChainSettings, path: string, log: Log): Promise<void> {
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    const result = await chainScan(new McpHub(client), c, s, log);
    const reportPath = writeChainOutputs(path, result);
    for (const line of chainSummaryLines(result.report)) log(line);
    log(`delta written to ${path} (${result.items.length} items), report to ${reportPath}`);
  } finally {
    await client.close();
  }
}

async function runChainSubmit(c: ElevationConfig, path: string, log: Log): Promise<number> {
  const read = readDelta(path);
  const header: SubmissionHeader =
    c.onBehalfOf === null ? read.header : { ...read.header, on_behalf_of: { person: c.onBehalfOf } };
  if (!header.graph.startsWith("chain/")) throw new Error(`${path} is not a chain delta (graph ${header.graph})`);
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    const v = await validateDelta(client, header, read.items);
    for (const line of validationLines(v)) log(line);
    if (!v.valid) return EXIT.invalid;
    const closed = await submitDelta(client, header, read.items, c.chunkSize, log);
    const final = await waitForSubmission(client, closed.id, c.submissionTimeoutSeconds, c.pollSeconds);
    for (const line of diffSummary(final)) log(line);
    if (c.diffFile !== null) writeFileSync(c.diffFile, `${JSON.stringify(final, null, 2)}\n`);
    return exitCodeOf(final.status);
  } finally {
    await client.close();
  }
}

async function runChain(argv: readonly string[], env: Readonly<Record<string, string | undefined>>, log: Log) {
  const [sub, file] = argv;
  if (sub !== "scan" && sub !== "submit" && sub !== "run") {
    console.error(`chain needs scan, submit or run\n${USAGE}`);
    return EXIT.failure;
  }
  const c = configFromEnv(env);
  if (c.apiKey === "") throw new ConfigError(`KANOPAI_API_KEY is required by the chain ${sub} command`);
  const path = file ?? defaultChainPath(c.app);
  if (sub !== "submit") await runChainScan(c, chainSettingsFromEnv(env, c.app), path, log);
  return sub === "scan" ? EXIT.ok : await runChainSubmit(c, path, log);
}

/** CLI entry (src/main.ts). Returns the exit code. */
export async function runCli(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  const log: Log = (m) => console.log(m);
  const [command, file] = argv;
  if (command === "--help" || command === "-h" || command === "help") {
    console.log(USAGE);
    return EXIT.ok;
  }
  if (command === "chain") {
    try {
      return await runChain(argv.slice(1), env, log);
    } catch (e) {
      console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
      return e instanceof MissingGraphError || e instanceof DeltaFileError ? EXIT.missingInput : EXIT.failure;
    }
  }
  if (command !== "scan" && command !== "submit" && command !== "run") {
    console.error(command === undefined ? USAGE : `unknown command ${JSON.stringify(command)}\n${USAGE}`);
    return EXIT.failure;
  }
  try {
    const c = configFromEnv(env);
    if (c.apiKey === "") throw new ConfigError(`KANOPAI_API_KEY is required by the ${command} command`);
    const path = file ?? defaultDeltaPath(c.app, c.graph);
    if (command !== "submit") await runScan(c, path, log);
    return command === "scan" ? EXIT.ok : await runSubmit(c, path, log);
  } catch (e) {
    console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
    return e instanceof MissingGraphError || e instanceof DeltaFileError ? EXIT.missingInput : EXIT.failure;
  }
}
