// CLI of the producer (src/main.ts): index | submit | run, with the exit codes of DESIGN.md 8.2.
import type { AnchorType, SubmissionStatus } from "@kanopai/server/contract";
import { createClient, type McpCallClient, ToolCallError } from "./client.ts";
import { type AdapterConfig, ConfigError, configFromEnv, paths } from "./config.ts";
import { asOpenIndex, KeyCollisionError, type OpenIndex, openIndex, UnsupportedIndexError } from "./index-db.ts";
import { buildHeader, type FingerprintStats, items } from "./mapping.ts";
import { diffSummary, sleep, submitStream, waitForSubmission } from "./submit.ts";
import {
  adoptIndex,
  prepareWorkdir,
  recordAdoption,
  removeStaleCodegraphLocks,
  runCodegraph,
  withCheckedIndex,
} from "./workdir.ts";

export const EXIT = { applied: 0, failure: 1, pendingReview: 3, unsupportedIndex: 4, anchorsMissing: 5 } as const;

const USAGE = `usage: kanopai-codegraph <command>
  index    copy CODEBASE into WORKDIR/<APP> and index it with CodeGraph (service codegraph-index)
  submit   submit the index as technical/<APP> through the MCP and wait for its instruction (service producer-codegraph)
  run      index, then submit
exit codes: 0 applied, 3 pending_review, 4 unsupported index or key collision, 5 anchors missing, 1 anything else`;

class AnchorsMissingError extends Error {
  override name = "AnchorsMissingError";
}

type Log = (m: string) => void;

function logIndex(idx: OpenIndex, log: Log): void {
  const m = idx.meta;
  log(
    `CodeGraph ${m.version} index (schema ${m.schema}, extraction ${m.extraction}, ${m.index_state}, coverage ${m.coverage}): ` +
      `${m.counts.files} files, ${m.counts.nodes} nodes, ${m.counts.edges} edges, ${m.counts.unresolved} unresolved references; ` +
      `snapshot ${m.snapshot}`,
  );
  if (m.proc_files > 0) log(`${m.proc_files} files read through the Pro*C bridge, reported under their .pc path`);
  const x = idx.excluded;
  if (x.dirs.length > 0) {
    log(
      `SUBMIT_EXCLUDE_DIRS=${x.dirs.join(",")}: ${x.files} files, ${x.symbols} symbols and ${x.edges} edges dropped ` +
        `(${x.edges_to_dropped} edges from kept symbols become unresolved references of reason missing_source, ` +
        `${x.unresolved} unresolved references of dropped symbols not submitted)`,
    );
  }
  const pc = idx.partCounts;
  if (pc.parts > 0)
    log(
      `APPLICATION_PATHS: ${pc.parts} parts holding ${pc.files_in_parts} files; ${pc.cut_edges} links cut between ` +
        "parts that do not depend on each other (unresolved references, reason resolved_elsewhere)",
    );
  const pr = idx.programCounts;
  if (pr.executables + pr.libraries > 0)
    log(
      `C and C++ calls checked against ${pr.executables} executables and ${pr.libraries} libraries: ` +
        `${pr.moved_edges} moved to the right target, ${pr.unresolved_edges} left unresolved, ` +
        `${pr.found_calls} found, ${pr.doubtful_calls} kept as a hypothesis; C++ bases: ${pr.bases} resolved, ` +
        `${pr.unresolved_bases} unresolved, ${pr.member_types} "extends" were the type of a member`,
    );
  if (idx.dangling.edges > 0 || idx.dangling.unresolved > 0) {
    log(
      `warning: ${idx.dangling.edges} edges and ${idx.dangling.unresolved} unresolved references point to symbols ` +
        "missing from the index; they are not submitted",
    );
  }
}

const INDEX_OUTCOME = {
  indexed: "CodeGraph finished",
  reused: "REUSE_INDEX=1: the index in the work volume passes the checks, CodeGraph not run",
  unchanged: "the copy is unchanged since its last complete index, which passes the checks: CodeGraph not run",
} as const;

async function indexCommand(c: AdapterConfig, log: Log): Promise<number> {
  log(`copying ${c.codebase} into ${paths(c).dir}`);
  const changes = await prepareWorkdir(c, log);
  log(`copy done: ${changes} paths created, updated or deleted`);
  const stale = removeStaleCodegraphLocks(c);
  if (stale.length > 0) log(`removed CodeGraph lock files left by an interrupted run: ${stale.join(", ")}`);
  if (c.adoptIndex) {
    const started = Date.now();
    const adoption = adoptIndex(c);
    if (adoption.adopted) {
      recordAdoption(c, Date.now() - started);
      log(
        `ADOPT_INDEX=1: the index of ${c.codebase} is valid and matches the copy (${adoption.files} files): CodeGraph not run`,
      );
      for (const w of adoption.warnings) log(`warning: ${w}`);
      withCheckedIndex(c, (idx) => logIndex(idx, log));
      return EXIT.applied;
    }
    // A silent reindex of a large index takes hours: the adoption is the reason the operator asked for ADOPT_INDEX.
    console.error(
      `error: ADOPT_INDEX=1: index not adopted (${adoption.reason}); run the command without ADOPT_INDEX to index the copy`,
    );
    return EXIT.unsupportedIndex;
  }
  const outcome = await runCodegraph(c, changes);
  log(INDEX_OUTCOME[outcome]);
  withCheckedIndex(c, (idx) => logIndex(idx, log));
  return EXIT.applied;
}

async function waitForHealth(c: AdapterConfig, deadline: number, log: Log): Promise<void> {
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
  // Exact lookup, in case the fulltext search ranks the anchor out of the page.
  try {
    const el = await client.call("get_element", { ref: { anchor: anchorId } });
    return !el.retired;
  } catch (e) {
    if (e instanceof ToolCallError && e.code === "NOT_FOUND") return false;
    throw e;
  }
}

async function waitForAnchors(client: McpCallClient, c: AdapterConfig, deadline: number, log: Log): Promise<void> {
  const wanted = [`application:${c.app}`, `repository:${c.repo}`];
  for (;;) {
    let missing = wanted;
    try {
      const present = await Promise.all(wanted.map((a) => anchorExists(client, a)));
      missing = wanted.filter((_, i) => !present[i]);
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

async function submitCommand(c: AdapterConfig, log: Log): Promise<number> {
  if (c.apiKey === "") throw new ConfigError("KANOPAI_API_KEY is required by the submit command");
  const p = paths(c);
  // The index is checked first: an unsupported index fails at once instead of after the server wait.
  const idx = asOpenIndex(openIndex(p.db, p.scratch, c.submitExcludeDirs, c.applicationPaths, p.dir));
  try {
    logIndex(idx, log);
    const deadline = Date.now() + c.anchorWaitSeconds * 1000;
    await waitForHealth(c, deadline, log);
    const client = await createClient(c.mcpUrl, c.apiKey);
    try {
      await waitForAnchors(client, c, deadline, log);
      const header = buildHeader(idx, c);
      const stats: FingerprintStats = { symbols: 0, fingerprinted: 0 };
      const closed = await submitStream(client, header, items(idx, c, stats), c.chunkSize, log);
      log(`fingerprints: ${stats.fingerprinted} of ${stats.symbols} symbols`);
      // The SQLite caches are not needed while the server instructs and applies.
      idx.close();
      log(`waiting for the instruction of ${closed.id} (polling every ${c.pollSeconds} s)`);
      const final = await waitForSubmission(client, closed.id, c.submissionTimeoutSeconds, c.pollSeconds, log);
      for (const line of diffSummary(final)) log(line);
      return exitCodeOf(final.status);
    } finally {
      await client.close();
    }
  } finally {
    idx.close();
  }
}

/** CLI entry (src/main.ts): index | submit | run. Returns the exit code of section 8.2. */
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
  if (command !== "index" && command !== "submit" && command !== "run") {
    console.error(command === undefined ? USAGE : `unknown command ${JSON.stringify(command)}\n${USAGE}`);
    return EXIT.failure;
  }
  try {
    const c = configFromEnv(env);
    if (command === "index") return await indexCommand(c, log);
    if (command === "submit") return await submitCommand(c, log);
    const indexed = await indexCommand(c, log);
    return indexed === EXIT.applied ? await submitCommand(c, log) : indexed;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (e instanceof UnsupportedIndexError || e instanceof KeyCollisionError) {
      console.error(`error: ${message}`);
      return EXIT.unsupportedIndex;
    }
    if (e instanceof AnchorsMissingError) {
      console.error(`error: ${message}`);
      return EXIT.anchorsMissing;
    }
    console.error(`error: ${message}`);
    return EXIT.failure;
  }
}
