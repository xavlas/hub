// CLI of the functional producer (src/main.ts): validate | submit <delta.ndjson>, and journey <description.json>.
// The delta is written by an agent run (docs/PILOT-BRIEF.md section 2); this CLI checks it with validate_delta and
// submits it through the MCP. journey writes the two pure deltas of one journey (rules, then steps) from a description
// file, after reading what the hub already holds (skills/kanopai-write).
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { SubmissionHeader, SubmissionStatus } from "@kanopai/server/contract";
import { createClient } from "./client.ts";
import { type CliConfig, ConfigError, configFromEnv } from "./config.ts";
import { countLines, type Delta, DeltaFileError, readDelta } from "./delta.ts";
import { buildJourney, JourneyError, readJourney } from "./journey.ts";
import { readHubFacts } from "./journey-hub.ts";
import { diffSummary, submitDelta, validateDelta, validationLines, waitForSubmission } from "./submit.ts";

export const EXIT = { applied: 0, failure: 1, invalid: 2, pendingReview: 3, unreadableInput: 4 } as const;

/** Default output root of journey: producers/functional/runs/ (git-ignored: the deltas hold client text). */
export const RUNS = fileURLToPath(new URL("../runs/", import.meta.url));

const USAGE = `usage: kanopai-functional <command> <file>
  validate <delta.ndjson>   count the delta, run validate_delta on it (nothing is created) and print errors,
             warnings, unknown anchors, missing link endpoints and the effective family of every evidence
  submit <delta.ndjson>     validate, then open a submission, append the items in chunks, close it, poll until it
             is applied or waits for review, and print the diff (with its diff_hash, which the reviewer approves)
  journey <description.json>  read what the hub holds (graph versions, rules of each cited method, last writer of
             each element), then write the two pure deltas of one journey to OUT_DIR (default
             producers/functional/runs/journeys/<process>/): <process>.functional.ndjson (rules) and
             <process>.process.ndjson (steps); submit them in that order with submit
The delta file is NDJSON: first line {"header": SubmissionHeader}, then one DeltaItem per line.
environment: KANOPAI_MCP_URL (http://localhost:3000/mcp), KANOPAI_API_KEY (required), ON_BEHALF_OF (person
  recorded in the origin, overrides the header), CHUNK_SIZE (5000), SUBMISSION_TIMEOUT_SECONDS (3600),
  POLL_SECONDS (5), DIFF_FILE (write the final submission and its diff as JSON)
  OUT_DIR (journey)
exit codes: 0 valid, applied or written, 2 validation errors, invalid or a description error, 3 pending_review,
  4 delta or description file unreadable, 1 anything else`;

type Log = (m: string) => void;

function withPerson(header: SubmissionHeader, person: string | null): SubmissionHeader {
  return person === null ? header : { ...header, on_behalf_of: { person } };
}

export function exitCodeOf(status: SubmissionStatus): number {
  if (status === "applied") return EXIT.applied;
  if (status === "pending_review") return EXIT.pendingReview;
  if (status === "invalid") return EXIT.invalid;
  return EXIT.failure;
}

async function run(command: "validate" | "submit", c: CliConfig, path: string, log: Log): Promise<number> {
  if (c.apiKey === "") throw new ConfigError(`KANOPAI_API_KEY is required by the ${command} command`);
  const read: Delta = readDelta(path);
  const delta = { ...read, header: withPerson(read.header, c.onBehalfOf) };
  for (const line of countLines(path, delta)) log(line);
  const client = await createClient(c.mcpUrl, c.apiKey);
  try {
    const v = await validateDelta(client, delta.header, delta.items);
    for (const line of validationLines(v)) log(line);
    if (!v.valid) return EXIT.invalid;
    if (command === "validate") return EXIT.applied;
    const started = Date.now();
    const closed = await submitDelta(client, delta.header, delta.items, c.chunkSize, log);
    log(`waiting for the instruction of ${closed.id} (polling every ${c.pollSeconds} s)`);
    const final = await waitForSubmission(client, closed.id, c.submissionTimeoutSeconds, c.pollSeconds);
    log(`settled in ${((Date.now() - started) / 1000).toFixed(1)} s`);
    for (const line of diffSummary(final)) log(line);
    if (c.diffFile !== null) {
      writeFileSync(c.diffFile, `${JSON.stringify(final, null, 2)}\n`);
      log(`submission and diff written to ${c.diffFile}`);
    }
    return exitCodeOf(final.status);
  } finally {
    await client.close();
  }
}

async function journey(c: CliConfig, path: string, outDir: string | null, log: Log): Promise<number> {
  if (c.apiKey === "") throw new ConfigError("KANOPAI_API_KEY is required by the journey command (it reads the hub)");
  const j = readJourney(path);
  const client = await createClient(c.mcpUrl, c.apiKey);
  let out: ReturnType<typeof buildJourney>;
  try {
    out = buildJourney(j, await readHubFacts(client, j));
  } finally {
    await client.close();
  }
  const dir = resolve(outDir ?? join(RUNS, "journeys", j.process));
  mkdirSync(dir, { recursive: true });
  const written: string[] = [];
  for (const [part, delta] of [
    ["functional", out.functional],
    ["process", out.process],
  ] as const) {
    const header = withPerson(delta.header, c.onBehalfOf);
    const file = join(dir, `${j.process}.${part}.ndjson`);
    writeFileSync(file, `${[{ header }, ...delta.items].map((x) => JSON.stringify(x)).join("\n")}\n`);
    written.push(file);
  }
  for (const line of out.report) log(line);
  for (const f of written) log(`wrote ${f}`);
  log(`next, in this order: submit ${written[0]}, then submit ${written[1]}`);
  return EXIT.applied;
}

/** CLI entry (src/main.ts). Returns the exit code. */
export async function runCli(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<number> {
  const log: Log = (m) => console.log(m);
  const [command, path] = argv;
  if (command === "--help" || command === "-h" || command === "help") {
    console.log(USAGE);
    return EXIT.applied;
  }
  if (command === "journey" && path !== undefined) {
    try {
      const outDir = env.OUT_DIR?.trim() ? env.OUT_DIR.trim() : null;
      return await journey(configFromEnv(env), path, outDir, log);
    } catch (e) {
      console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
      if (e instanceof JourneyError) return e.message.startsWith("cannot read") ? EXIT.unreadableInput : EXIT.invalid;
      return EXIT.failure;
    }
  }
  if ((command !== "validate" && command !== "submit") || path === undefined) {
    console.error(
      command === undefined || command === "validate" || command === "submit" || command === "journey"
        ? USAGE
        : `unknown command ${JSON.stringify(command)}\n${USAGE}`,
    );
    return EXIT.failure;
  }
  try {
    return await run(command, configFromEnv(env), path, log);
  } catch (e) {
    console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
    return e instanceof DeltaFileError ? EXIT.unreadableInput : EXIT.failure;
  }
}
