// CLI of the entity-model reader: parse | submit | run, with the exit codes of the other producers. The submission
// client, the delta file reader and the polling are the ones of producers/database.
import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, openSync, realpathSync, renameSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  createClient,
  type McpCallClient,
  openDelta,
  submitStream,
  waitForSubmission,
} from "@kanopai/producer-database";
import type { AnchorType, SubmissionStatus } from "@kanopai/server/contract";
import { LIMITS } from "@kanopai/server/contract";
import { type BuildResult, buildDelta, countLines } from "./build.ts";
import { DEFAULT_FIELD_TYPE_FILE, OfbizRootError, readOfbiz } from "./reader.ts";

export const EXIT = { applied: 0, failure: 1, pendingReview: 3, unreadableInput: 4, anchorsMissing: 5 } as const;

const USAGE = `usage: kanopai-ofbiz-entity-model <command> [delta.ndjson]
  parse    read the entity model of CODEBASE and write the delta as NDJSON (default DELTA_FILE); print the counts (dry run)
  submit   submit a delta file to its graph (DATABASE_GRAPH) through the MCP and wait for its instruction
  run      parse, then submit
environment: CODEBASE (an OFBiz checkout: applications/, framework/, plugins/), APP (ofbiz), REPO (APP), SCHEMA_OWNER
  (OFBIZ, the name of the schema node), FIELD_TYPE_FILE (${DEFAULT_FIELD_TYPE_FILE}, relative to CODEBASE or absolute),
  DATABASE_GRAPH (database/<APP>), KANOPAI_MCP_URL, KANOPAI_API_KEY, WORKDIR, DELTA_FILE, CHUNK_SIZE, ON_BEHALF_OF,
  ANCHOR_WAIT_SECONDS, SUBMISSION_TIMEOUT_SECONDS, POLL_SECONDS
exit codes: 0 applied (or parsed), 3 pending_review, 4 codebase or delta file unreadable, 5 anchors missing, 1 anything else`;

export class ConfigError extends Error {
  override name = "ConfigError";
}
class AnchorsMissingError extends Error {
  override name = "AnchorsMissingError";
}
class DeltaFileError extends Error {
  override name = "DeltaFileError";
}

type Env = Readonly<Record<string, string | undefined>>;
type Log = (m: string) => void;

export interface Config {
  app: string;
  repo: string;
  codebase: string;
  owner: string;
  fieldTypeFile: string;
  graph: string;
  deltaFile: string;
  mcpUrl: string;
  apiKey: string;
  chunkSize: number;
  onBehalfOf: string | null;
  anchorWaitSeconds: number;
  submissionTimeoutSeconds: number;
  pollSeconds: number;
}

const SLUG = /^[a-z0-9][a-z0-9._-]{0,62}$/;
const OWNER = /^[A-Za-z][A-Za-z0-9_$#]*$/;

const text = (env: Env, name: string, fallback: string): string => {
  const v = env[name];
  return v === undefined || v.trim() === "" ? fallback : v.trim();
};

function number(env: Env, name: string, fallback: number, min: number, max: number, integer: boolean): number {
  const raw = text(env, name, "");
  if (raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || (integer && !Number.isInteger(n)) || n < min || n > max) {
    throw new ConfigError(
      `${name}=${raw} is invalid: expected ${integer ? "an integer" : "a number"} between ${min} and ${max}`,
    );
  }
  return n;
}

export function configFromEnv(env: Env): Config {
  const app = text(env, "APP", "ofbiz");
  const repo = text(env, "REPO", app);
  for (const [name, value] of [
    ["APP", app],
    ["REPO", repo],
  ] as const) {
    if (!SLUG.test(value))
      throw new ConfigError(`${name}=${value} is invalid: an anchor slug uses a-z, 0-9, '.', '_' and '-'`);
  }
  const owner = text(env, "SCHEMA_OWNER", "OFBIZ");
  if (!OWNER.test(owner)) throw new ConfigError(`SCHEMA_OWNER=${owner} is not a name the database ontology accepts`);
  const own = `database/${app}`;
  const graph = text(env, "DATABASE_GRAPH", own);
  if (graph !== own && !(graph.startsWith(`${own}-`) && /^[a-z0-9][a-z0-9-]*$/.test(graph.slice(own.length + 1)))) {
    throw new ConfigError(
      `DATABASE_GRAPH=${graph} is invalid: a graph of application:${app} is ${own} or ${own}-<schema>`,
    );
  }
  const workdir = text(env, "WORKDIR", tmpdir());
  const onBehalfOf = text(env, "ON_BEHALF_OF", "");
  return {
    app,
    repo,
    codebase: resolve(text(env, "CODEBASE", "/codebase")),
    owner,
    fieldTypeFile: text(env, "FIELD_TYPE_FILE", DEFAULT_FIELD_TYPE_FILE),
    graph,
    deltaFile: text(env, "DELTA_FILE", join(workdir, `ofbiz-entity-model-${graph.slice("database/".length)}.ndjson`)),
    mcpUrl: text(env, "KANOPAI_MCP_URL", "http://localhost:3000/mcp"),
    apiKey: text(env, "KANOPAI_API_KEY", ""),
    chunkSize: number(env, "CHUNK_SIZE", LIMITS.appendItems, 1, LIMITS.appendItems, true),
    onBehalfOf: onBehalfOf === "" ? null : onBehalfOf,
    anchorWaitSeconds: number(env, "ANCHOR_WAIT_SECONDS", 600, 0, 86_400, true),
    submissionTimeoutSeconds: number(env, "SUBMISSION_TIMEOUT_SECONDS", 3600, 1, 86_400, true),
    pollSeconds: number(env, "POLL_SECONDS", 5, 0.01, 3600, false),
  };
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** The commit of the checkout when CODEBASE is the root of its own git work tree, else the content snapshot. */
export function revisionOf(codebase: string, snapshot: string): string {
  const git = (...args: string[]) => {
    const r = spawnSync("git", ["-C", codebase, ...args], { encoding: "utf8" });
    return r.status === 0 ? r.stdout.trim() : "";
  };
  const top = git("rev-parse", "--show-toplevel");
  let same = false;
  try {
    same = top !== "" && realpathSync(top) === realpathSync(codebase);
  } catch {
    same = false;
  }
  const sha = same ? git("rev-parse", "--verify", "HEAD") : "";
  return /^[0-9a-f]{40}$/.test(sha) ? sha : `sha256:${snapshot}`;
}

export function runIdOf(snapshot: string, at: Date): string {
  return `${snapshot.slice(0, 16)}-${at.toISOString().replace(/[-:]|\.\d+/g, "")}`;
}

/** Reads the checkout and writes the delta (first line {"header": ...}, then one item per line). */
export function parseToDelta(
  c: Config,
  deltaFile: string,
  now = new Date(),
): BuildResult & { snapshot: string; fieldTypeFile: string; fieldTypeFileFound: boolean } {
  const model = readOfbiz(c.codebase, c.fieldTypeFile);
  const result = buildDelta({
    model,
    app: c.app,
    repo: c.repo,
    owner: c.owner,
    graph: c.graph,
    runId: runIdOf(model.snapshot, now),
    rev: revisionOf(c.codebase, model.snapshot),
    onBehalfOf: c.onBehalfOf,
  });
  mkdirSync(dirname(deltaFile), { recursive: true });
  const tmp = join(dirname(deltaFile), `.${Date.now()}.${process.pid}.tmp`);
  const fd = openSync(tmp, "w");
  try {
    writeSync(fd, `${JSON.stringify({ header: result.header })}\n`);
    let buffer: string[] = [];
    for (const item of result.items) {
      buffer.push(JSON.stringify(item));
      if (buffer.length >= 1000) {
        writeSync(fd, `${buffer.join("\n")}\n`);
        buffer = [];
      }
    }
    if (buffer.length > 0) writeSync(fd, `${buffer.join("\n")}\n`);
  } finally {
    closeSync(fd);
  }
  renameSync(tmp, deltaFile);
  return {
    ...result,
    snapshot: model.snapshot,
    fieldTypeFile: model.fieldTypeFile,
    fieldTypeFileFound: model.fieldTypeFileFound,
  };
}

function parseCommand(c: Config, deltaFile: string, log: Log): number {
  const started = Date.now();
  const r = parseToDelta(c, deltaFile);
  log(`read ${r.counts.modelFiles} model files in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  for (const line of countLines(r.counts, {
    snapshot: r.snapshot,
    deltaFile,
    fieldTypeFile: r.fieldTypeFile,
    fieldTypeFileFound: r.fieldTypeFileFound,
  })) {
    log(line);
  }
  return EXIT.applied;
}

async function waitForHealth(c: Config, deadline: number, log: Log): Promise<void> {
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

const isNotFound = (e: unknown): boolean => (e as { code?: unknown }).code === "NOT_FOUND";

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
    if ((e as { name?: unknown }).name !== "ToolCallError") throw e;
  }
  try {
    const el = await client.call("get_element", { ref: { anchor: anchorId } });
    return !el.retired;
  } catch (e) {
    if (isNotFound(e)) return false;
    throw e;
  }
}

async function waitForAnchors(
  client: McpCallClient,
  anchors: string[],
  c: Config,
  deadline: number,
  log: Log,
): Promise<void> {
  for (;;) {
    const present = await Promise.all(anchors.map((a) => anchorExists(client, a)));
    const missing = anchors.filter((_, i) => !present[i]);
    if (missing.length === 0) return;
    if (Date.now() >= deadline) {
      throw new AnchorsMissingError(
        `anchors ${missing.join(", ")} do not exist after ${c.anchorWaitSeconds} s: ask a steward to create the anchors in graph anchors, then run the reader again`,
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

async function submitCommand(c: Config, deltaFile: string, log: Log): Promise<number> {
  if (c.apiKey === "") throw new ConfigError("KANOPAI_API_KEY is required by the submit command");
  let delta: Awaited<ReturnType<typeof openDelta>>;
  try {
    delta = await openDelta(deltaFile);
  } catch (e) {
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
    log(
      `submission ${final.id} ${final.status} (graph ${final.graph_id}${final.graph_version_after === null ? "" : ` version ${final.graph_version_after}`})`,
    );
    if (final.review.required !== null) {
      log(
        `review: ${final.review.required ? `required (${final.review.reasons.join(", ")})` : "not required"}${final.review.mode ? `, mode ${final.review.mode}` : ""}`,
      );
    }
    if (final.failure) log(`failure: ${final.failure}`);
    const d = final.diff;
    if (d === null) {
      log(`items ${final.item_count}, errors ${final.error_count}, warnings ${final.warning_count}`);
    } else {
      const gaps = Object.entries(d.gaps_by_reason).map(([k, v]) => `${k} ${v}`);
      log(
        `items ${d.totals.items}; nodes created ${d.totals.nodes.created ?? 0}, updated ${d.totals.nodes.updated ?? 0}, retired ${d.totals.nodes.retired ?? 0}; links created ${d.totals.links.created ?? 0}, retired ${d.totals.links.retired ?? 0}`,
      );
      log(`gaps by reason: ${gaps.length > 0 ? gaps.join(", ") : "none"}`);
      log(`validation: ${d.validation.errors} errors, ${d.validation.warnings} warnings`);
      for (const e of d.validation.sample.slice(0, 20)) log(`  ${e.code} at ${e.path}: ${e.message}`);
    }
    return exitCodeOf(final.status);
  } finally {
    await client.close();
  }
}

/** CLI entry (src/main.ts): parse | submit | run. Returns the exit code. */
export async function runCli(argv: readonly string[], env: Env): Promise<number> {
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
    if (command === "parse") return parseCommand(c, deltaFile, log);
    if (command === "submit") return await submitCommand(c, deltaFile, log);
    const parsed = parseCommand(c, deltaFile, log);
    return parsed === EXIT.applied ? await submitCommand(c, deltaFile, log) : parsed;
  } catch (e) {
    console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
    if (e instanceof OfbizRootError || e instanceof DeltaFileError) return EXIT.unreadableInput;
    if (e instanceof AnchorsMissingError) return EXIT.anchorsMissing;
    return EXIT.failure;
  }
}
