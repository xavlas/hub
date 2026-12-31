// CLI of the web UI reader (src/main.ts): parse | submit | run, with the exit codes of the other producers.
import { McpTechnicalIndex } from "@kanopai/producer-data-access/hub";
import type { AnchorType, SubmissionStatus } from "@kanopai/server/contract";
import { createClient, type McpCallClient, ToolCallError } from "./client.ts";
import { ConfigError, configFromEnv, type ProducerConfig } from "./config.ts";
import { MFC_ONTOLOGY_REF, ONTOLOGY_REF, REMOTE_ONTOLOGY_REF, writesCxf, writesMfc, writesRemote } from "./delta.ts";
import { countLines, DeltaFileError, openDelta, parseToDelta, readsMfc } from "./pipeline.ts";
import { type RemoteEntry, type RemoteTarget, remoteEntryOf, technicalRouteOf } from "./remote.ts";
import { diffSummary, sleep, submitStream, waitForSubmission } from "./submit.ts";

export const EXIT = { applied: 0, failure: 1, pendingReview: 3, unreadableInput: 4, anchorsMissing: 5 } as const;

const USAGE = `usage: kanopai-web-ui <command> [delta.ndjson]
  parse    read the templates, web.xml and Java sources of CODEBASE, resolve the Java they name in TECHNICAL_GRAPH
           through the MCP (reads only), write the delta as NDJSON (default DELTA_FILE) and print counts (dry run)
  submit   submit a delta file as web_ui/<APP> through the MCP and wait for its instruction
  run      parse, then submit
environment: APP (required), REPO (APP), CODEBASE (/codebase), EXCLUDE_DIRS, WEBAPP_DIRS, TEMPLATE_ROOTS,
  VIEW_RESOLVERS, DISPATCH_PARAMETERS, FRONT_CONTROLLERS, CXF_SERVLETS, REMOTE_GRAPHS (web_ui/<app>[=<context path>],
  comma-separated: match the HTTP calls of the code to their entry points), APPLICATION_PATHS (the parts of a shared
  repository, JSON, set by the launcher: the application of each element, and the host a call or a gateway route
  names), MFC_SCREENS (auto: read the Windows dialogs when a .rc file declares one; 1, 0), MFC_PLACEHOLDER_CAPTIONS,
  ONTOLOGY (web_ui@<version>; unset: the version of the existing graph, else ${ONTOLOGY_REF}, ${REMOTE_ONTOLOGY_REF}
  with REMOTE_GRAPHS, ${MFC_ONTOLOGY_REF} with Windows screens), TECHNICAL_GRAPH (technical/<APP>), KANOPAI_MCP_URL, KANOPAI_API_KEY,
  WORKDIR, DELTA_FILE, CHUNK_SIZE, ON_BEHALF_OF, ANCHOR_WAIT_SECONDS, SUBMISSION_TIMEOUT_SECONDS, POLL_SECONDS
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

/** The technical graph must exist: the reader links the templates to it, it never stands in for it. */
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

/**
 * The ontology of the delta: ONTOLOGY when set, else the version of the existing web_ui graph (the kernel refuses another
 * version without a reviewed replace), else ONTOLOGY_REF for a graph not yet created.
 */
async function ontologyOf(client: McpCallClient, c: ProducerConfig, log: Log): Promise<string> {
  let ontology = c.ontologyRef;
  if (ontology === null) {
    try {
      const g = await client.call("get_graph", { graph_id: `web_ui/${c.app}` });
      ontology = `${g.ontology}@${g.ontology_version}`;
    } catch (e) {
      if (!(e instanceof ToolCallError && e.code === "NOT_FOUND")) throw e;
      ontology = c.remoteGraphs.length > 0 ? REMOTE_ONTOLOGY_REF : ONTOLOGY_REF;
      if (readsMfc(c)) ontology = MFC_ONTOLOGY_REF;
    }
  }
  if (!writesMfc(ontology) && readsMfc(c))
    log(
      `web_ui/${c.app} is written in ${ontology}: the Windows screens (MFC_SCREENS) are not written; ` +
        `ONTOLOGY=${MFC_ONTOLOGY_REF} migrates the graph by a replace a steward reviews`,
    );
  if (c.remoteGraphs.length > 0 && !writesRemote(ontology))
    log(
      `web_ui/${c.app} is written in ${ontology}: the HTTP calls to the other parts (REMOTE_GRAPHS) are counted, not ` +
        `written; ONTOLOGY=${REMOTE_ONTOLOGY_REF} migrates the graph by a replace a steward reviews`,
    );
  if (!writesCxf(ontology))
    log(
      `web_ui/${c.app} is written in ${ontology}: the CXF endpoints (JAX-RS, JAX-WS) are counted, not written; ` +
        `ONTOLOGY=${ONTOLOGY_REF} migrates the graph by a replace a steward reviews`,
    );
  return ontology;
}

/** The entry points of the other parts' web_ui graphs; a graph that does not exist yet stops the run (load it first). */
async function remoteEntries(client: McpCallClient, targets: readonly RemoteTarget[], app: string, log: Log) {
  const out: RemoteEntry[] = [];
  for (const t of targets) {
    if (t.graph === `web_ui/${app}`) continue;
    try {
      await requireGraph(client, t.graph);
    } catch (e) {
      if (!(e instanceof InputError)) throw e;
      throw new InputError(
        `${e.message.replace(/: index the code first.*$/, "")}: run the web UI reader on that part first (REMOTE_GRAPHS)`,
      );
    }
    let cursor: string | undefined;
    let count = 0;
    do {
      const page = await client.call("find_elements", {
        graph_id: t.graph,
        kind: "node",
        type: "entry_point",
        limit: 200,
        ...(cursor === undefined ? {} : { cursor }),
      });
      for (const e of page.items) {
        const entry = remoteEntryOf(t.graph, e);
        if (entry) {
          out.push(entry);
          count++;
        }
      }
      cursor = page.next_cursor ?? undefined;
    } while (cursor !== undefined);
    // The Spring mappings of that part are route nodes of its technical graph: web_ui writes no entry point for them.
    const technical = `technical/${t.graph.slice("web_ui/".length)}`;
    let routes = 0;
    let next: string | undefined;
    try {
      do {
        const page = await client.call("find_elements", {
          graph_id: technical,
          kind: "node",
          type: "route",
          limit: 200,
          ...(next === undefined ? {} : { cursor: next }),
        });
        for (const e of page.items) {
          const entry = technicalRouteOf(t.graph, technical, e);
          if (entry) {
            out.push(entry);
            routes++;
          }
        }
        next = page.next_cursor ?? undefined;
      } while (next !== undefined);
    } catch (e) {
      if (!(e instanceof ToolCallError && e.code === "NOT_FOUND")) throw e;
    }
    log(`remote ${t.graph}: ${count} entry points, ${routes} routes of ${technical}`);
  }
  return out;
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
    const ontology = await ontologyOf(client, c, log);
    const remote = await remoteEntries(client, c.remoteGraphs, c.app, log);
    const r = await parseToDelta({ ...c, deltaFile, technical, ontology, remoteEntries: remote }, log);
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
