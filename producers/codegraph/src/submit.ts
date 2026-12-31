// Chunked, idempotent submission through the MCP and polling of its instruction (DESIGN.md 5.2, 8.2).
import type {
  DeltaItem,
  GraphDiff,
  SubmissionHeader,
  SubmissionStatus,
  SubmissionSummary,
  ToolOutputs,
  ValidationError,
} from "@kanopai/server/contract";
import { LIMITS } from "@kanopai/server/contract";
import { type McpCallClient, ToolCallError } from "./client.ts";

/** Statuses after which polling stops: terminal, or waiting for a human. */
export const SETTLED: ReadonlySet<SubmissionStatus> = new Set([
  "invalid",
  "pending_review",
  "applied",
  "rejected",
  "withdrawn",
  "failed",
]);

const APPEND_ATTEMPTS = 5;
/** Room left in an append for the envelope (submission id, seq, JSON-RPC framing). */
const ENVELOPE_BYTES = 64 * 1024;
const LOGGED_ERRORS = 20;

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Network failures and 5xx are retried with the same seq (the server makes it a no-op); tool errors are not. */
function retryable(e: unknown): boolean {
  if (e instanceof ToolCallError) return false;
  const code = (e as { code?: unknown }).code;
  return !(typeof code === "number" && code >= 400 && code < 500);
}

/** Splits the stream into appends bounded by item count and serialized size. */
export function* chunks(stream: Iterable<DeltaItem>, maxItems: number, maxBytes: number): Generator<DeltaItem[]> {
  let chunk: DeltaItem[] = [];
  let bytes = 2;
  for (const item of stream) {
    const size = Buffer.byteLength(JSON.stringify(item), "utf8") + 1;
    if (size + 2 > maxBytes) {
      throw new Error(`one item is ${size} bytes, more than an append accepts (${maxBytes} bytes)`);
    }
    if (chunk.length > 0 && (chunk.length >= maxItems || bytes + size > maxBytes)) {
      yield chunk;
      chunk = [];
      bytes = 2;
    }
    chunk.push(item);
    bytes += size;
  }
  if (chunk.length > 0) yield chunk;
}

function describeError(e: ValidationError): string {
  return `seq ${e.seq ?? "-"} item ${e.index ?? "-"} ${e.key ?? ""}: ${e.code} at ${e.path}: ${e.message}${e.hint ? ` (hint: ${e.hint})` : ""}`;
}

export function submitStream(
  client: McpCallClient,
  header: SubmissionHeader,
  stream: Iterable<DeltaItem>,
  chunkSize: number,
  log: (m: string) => void,
): Promise<SubmissionSummary> {
  return submitStreamWith(client, header, stream, chunkSize, log, 2000);
}

/** submitStream with the first retry delay as a parameter (doubled at each attempt), for tests. */
export async function submitStreamWith(
  client: McpCallClient,
  header: SubmissionHeader,
  stream: Iterable<DeltaItem>,
  chunkSize: number,
  log: (m: string) => void,
  retryDelayMs: number,
): Promise<SubmissionSummary> {
  const opened = await client.call("submission_open", { header });
  const id = opened.submission_id;
  const maxItems = Math.max(1, Math.min(chunkSize, opened.limits.append_items, LIMITS.appendItems));
  const maxBytes = Math.min(opened.limits.append_bytes, LIMITS.appendBytes) - ENVELOPE_BYTES;
  log(`submission ${id} opened on ${header.graph} (${header.ontology}), appending chunks of at most ${maxItems} items`);
  let seq = 0;
  let total = 0;
  let errors = 0;
  let warnings = 0;
  let loggedErrors = 0;
  const started = Date.now();
  const retrying = async <T>(label: string, f: (attempt: number) => Promise<T>): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await f(attempt);
      } catch (e) {
        if (attempt >= APPEND_ATTEMPTS || !retryable(e)) throw e;
        log(`${label} failed (${(e as Error).message}); retry ${attempt}/${APPEND_ATTEMPTS - 1}`);
        await sleep(retryDelayMs * 2 ** (attempt - 1));
      }
    }
  };
  for (const items of chunks(stream, maxItems, maxBytes)) {
    const result = await retrying(`append seq ${seq} (retried with the same seq)`, () =>
      client.call("submission_append", { submission_id: id, seq, items }),
    );
    total = result.total_items;
    errors += result.error_count;
    warnings += result.warning_count;
    for (const e of result.errors) {
      if (loggedErrors >= LOGGED_ERRORS) break;
      loggedErrors++;
      log(`validation error: ${describeError(e)}`);
    }
    if (seq % 20 === 0) {
      log(
        `appended seq ${seq}: ${total} items, ${errors} errors, ${warnings} warnings (${((Date.now() - started) / 1000).toFixed(1)} s)`,
      );
    }
    seq++;
  }
  log(
    `appended ${total} items in ${seq} chunks (${((Date.now() - started) / 1000).toFixed(1)} s): ${errors} errors, ${warnings} warnings`,
  );
  const closed = await retrying("close", async (attempt) => {
    try {
      return await client.call("submission_close", { submission_id: id });
    } catch (e) {
      // A retried close whose first attempt reached the server finds the submission already closed.
      if (attempt > 1 && e instanceof ToolCallError && e.code === "INVALID_STATE") {
        const { diff: _diff, ...summary } = await client.call("get_submission", { submission_id: id });
        return summary;
      }
      throw e;
    }
  });
  log(
    `submission ${id} closed: ${closed.status}${closed.queue_position === null ? "" : `, queue position ${closed.queue_position}`}`,
  );
  return closed;
}

export async function waitForSubmission(
  client: McpCallClient,
  submissionId: string,
  timeoutSeconds: number,
  pollSeconds: number,
  log: (m: string) => void = () => {},
): Promise<ToolOutputs["get_submission"]> {
  const deadline = Date.now() + timeoutSeconds * 1000;
  let lastError: unknown = null;
  for (;;) {
    try {
      const s = await client.call("get_submission", { submission_id: submissionId });
      if (lastError !== null) log(`the hub answers again: still waiting for ${submissionId}`);
      if (SETTLED.has(s.status)) return s;
      lastError = null;
    } catch (e) {
      // A transient failure while the server is busy is not the submission's outcome; a tool error is.
      if (e instanceof ToolCallError) throw e;
      // Said once per outage: a hub stopped during the wait looks like a hang otherwise.
      if (lastError === null)
        log(
          `the hub does not answer (${(e as Error).message}): is it stopped? "kanopai start" and the wait goes on ` +
            `until ${timeoutSeconds} s; the submission is kept by the hub`,
        );
      lastError = e;
    }
    if (Date.now() + pollSeconds * 1000 > deadline) {
      const why = lastError instanceof Error ? ` (last error: ${lastError.message})` : "";
      throw new Error(`submission ${submissionId} did not settle within ${timeoutSeconds} s${why}`);
    }
    await sleep(pollSeconds * 1000);
  }
}

function counts(c: Partial<GraphDiff["totals"]["nodes"]>): string {
  const order = ["created", "updated", "unchanged", "reaffirmed", "revived", "retired"] as const;
  return order.map((k) => `${k} ${c[k] ?? 0}`).join(", ");
}

/** The diff summary printed at the end of a run (DESIGN.md 8.2 step 4). */
export function diffSummary(s: SubmissionSummary & { diff: GraphDiff | null }): string[] {
  const lines = [
    `submission ${s.id} ${s.status} (graph ${s.graph_id}${s.graph_version_after === null ? "" : ` version ${s.graph_version_after}`})`,
  ];
  if (s.review.required !== null) {
    lines.push(
      `review: ${s.review.required ? `required (${s.review.reasons.join(", ")})` : "not required"}${s.review.mode ? `, mode ${s.review.mode}` : ""}`,
    );
  }
  if (s.failure) lines.push(`failure: ${s.failure}`);
  const d = s.diff;
  if (d === null) {
    lines.push(`items ${s.item_count}, errors ${s.error_count}, warnings ${s.warning_count}`);
    return lines;
  }
  lines.push(`items ${d.totals.items}; nodes: ${counts(d.totals.nodes)}`);
  lines.push(
    `links: ${counts(d.totals.links)}; evidence created ${d.totals.evidence.created}, re-resolved ${d.totals.evidence.reresolved}`,
  );
  const gaps = Object.entries(d.gaps_by_reason).map(([k, v]) => `${k} ${v}`);
  lines.push(`gaps by reason: ${gaps.length > 0 ? gaps.join(", ") : "none"}`);
  const l = d.link_states_elsewhere;
  lines.push(
    `link states elsewhere: examined ${l.examined}, intact ${l.intact}, derived ${l.derived}, orphaned ${l.orphaned}`,
  );
  lines.push(
    `breaks elsewhere: ${d.breaks_elsewhere.total}; removes other contributors: ${d.removes_other_contributors}`,
  );
  if (d.unknown_anchors.length > 0) lines.push(`unknown anchors: ${d.unknown_anchors.join(", ")}`);
  lines.push(`validation: ${d.validation.errors} errors, ${d.validation.warnings} warnings`);
  for (const e of d.validation.sample.slice(0, LOGGED_ERRORS)) lines.push(`  ${describeError(e)}`);
  for (const c of d.completeness) lines.push(`completeness ${c.constraint}: ${c.violations} violations`);
  if (d.atypical_endpoints.count > 0) lines.push(`atypical endpoints: ${d.atypical_endpoints.count}`);
  return lines;
}
