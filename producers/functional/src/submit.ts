// validate_delta in batches, then the chunked submission of producers/database/src/submit.ts (open, append with seq
// from 0, close, poll get_submission) and a diff summary written for the reviewer of a pending submission.
import type {
  DeltaItem,
  GraphDiff,
  SubmissionHeader,
  SubmissionStatus,
  SubmissionSummary,
  ToolOutputs,
  ValidationError,
  ValidationWarning,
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
/** Room left in a call for the envelope (submission id, seq, header, JSON-RPC framing). */
const ENVELOPE_BYTES = 64 * 1024;
const LOGGED = 20;

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Splits the items into batches bounded by item count and serialized size; offset is the index of the first. */
export function batches(
  items: readonly DeltaItem[],
  maxItems: number,
  maxBytes: number,
): { offset: number; items: DeltaItem[] }[] {
  const out: { offset: number; items: DeltaItem[] }[] = [];
  let chunk: DeltaItem[] = [];
  let offset = 0;
  let bytes = 2;
  for (let i = 0; i < items.length; i++) {
    const item = items[i] as DeltaItem;
    const size = Buffer.byteLength(JSON.stringify(item), "utf8") + 1;
    if (size + 2 > maxBytes)
      throw new Error(`item ${i} is ${size} bytes, more than one call accepts (${maxBytes} bytes)`);
    if (chunk.length > 0 && (chunk.length >= maxItems || bytes + size > maxBytes)) {
      out.push({ offset, items: chunk });
      chunk = [];
      offset = i;
      bytes = 2;
    }
    chunk.push(item);
    bytes += size;
  }
  if (chunk.length > 0) out.push({ offset, items: chunk });
  return out;
}

/** Maps the index of an item in a call to its index in the delta file. */
type IndexOf = (i: number) => number;

/** "line N" of the delta file for an item (line 1 is the header). */
function where(e: { index: number | null; key: string | null }, indexOf: IndexOf): string {
  return `${e.index === null ? "header" : `line ${indexOf(e.index) + 2}`}${e.key ? ` ${e.key}` : ""}`;
}

export function describeError(e: ValidationError, indexOf: IndexOf = (i) => i): string {
  return `${where(e, indexOf)}: ${e.code} at ${e.path}: ${e.message}${e.hint ? ` (hint: ${e.hint})` : ""}`;
}

/**
 * Batches for validate_delta, as indices into the delta. validate_delta checks each call alone, so a link whose
 * endpoint is a node of another call would be reported as unknown: when the nodes fit in one call with room to
 * spare, every batch repeats all the nodes and adds a slice of the other items. Otherwise the delta is cut in
 * plain consecutive batches (crossBatch: true) and such links can be reported as not found.
 */
export function validationBatches(
  items: readonly DeltaItem[],
  maxItems: number,
  maxBytes: number,
): { batches: number[][]; repeatedNodes: number; crossBatch: boolean } {
  const size = items.map((it) => Buffer.byteLength(JSON.stringify(it), "utf8") + 1);
  const all = items.map((_, i) => i);
  const total = size.reduce((a, b) => a + b, 2);
  if (items.length <= maxItems && total <= maxBytes) return { batches: [all], repeatedNodes: 0, crossBatch: false };
  const nodes = all.filter((i) => items[i]?.op === "upsert_node");
  const others = all.filter((i) => items[i]?.op !== "upsert_node");
  const nodeBytes = nodes.reduce((a, i) => a + (size[i] ?? 0), 2);
  const roomItems = maxItems - nodes.length;
  const roomBytes = maxBytes - nodeBytes;
  const fits = others.every((i) => (size[i] ?? 0) <= roomBytes);
  if (roomItems < 1 || !fits) {
    return {
      batches: batches(items, maxItems, maxBytes).map((b) => b.items.map((_, j) => b.offset + j)),
      repeatedNodes: 0,
      crossBatch: true,
    };
  }
  const out: number[][] = [];
  let slice: number[] = [];
  let bytes = 0;
  for (const i of others) {
    const s = size[i] ?? 0;
    if (slice.length > 0 && (slice.length >= roomItems || bytes + s > roomBytes)) {
      out.push([...nodes, ...slice]);
      slice = [];
      bytes = 0;
    }
    slice.push(i);
    bytes += s;
  }
  out.push([...nodes, ...slice]);
  return { batches: out, repeatedNodes: nodes.length, crossBatch: false };
}

export interface ValidationSummary {
  valid: boolean;
  batches: number;
  /** Nodes repeated in every batch (0 when the delta fits in one call). */
  repeatedNodes: number;
  crossBatch: boolean;
  errors: string[];
  errorCount: number;
  warnings: Record<string, number>;
  warningSample: string[];
  unknownAnchors: string[];
  missingEndpoints: number;
  /** "declared->effective (resolution)": count, e.g. "document->document (resolved)". */
  evidence: Record<string, number>;
}

/** validate_delta over the whole delta, in batches of at most LIMITS.validateItems items (validationBatches). */
export async function validateDelta(
  client: McpCallClient,
  header: SubmissionHeader,
  items: readonly DeltaItem[],
): Promise<ValidationSummary> {
  const plan = validationBatches(items, LIMITS.validateItems, LIMITS.appendBytes - ENVELOPE_BYTES);
  const s: ValidationSummary = {
    valid: true,
    batches: 0,
    repeatedNodes: plan.repeatedNodes,
    crossBatch: plan.crossBatch,
    errors: [],
    errorCount: 0,
    warnings: {},
    warningSample: [],
    unknownAnchors: [],
    missingEndpoints: 0,
    evidence: {},
  };
  const anchors = new Set<string>();
  for (const indices of plan.batches) {
    const r = await client.call("validate_delta", { header, items: indices.map((i) => items[i] as DeltaItem) });
    const first = s.batches === 0;
    s.batches++;
    s.valid &&= r.valid;
    const indexOf: IndexOf = (i) => indices[i] ?? i;
    // Header errors and the repeated nodes come back in every batch: count them in the first one only.
    const repeated = (i: number | null) => !first && (i === null || i < plan.repeatedNodes);
    for (const e of r.errors) {
      if (repeated(e.index)) continue;
      s.errorCount++;
      if (s.errors.length < LOGGED) s.errors.push(describeError(e, indexOf));
    }
    for (const w of r.warnings as ValidationWarning[]) {
      if (repeated(w.index)) continue;
      s.warnings[w.code] = (s.warnings[w.code] ?? 0) + 1;
      if (s.warningSample.length < LOGGED) s.warningSample.push(`${where(w, indexOf)}: ${w.code}: ${w.message}`);
    }
    for (const a of r.unknown_anchors) anchors.add(a);
    s.missingEndpoints += r.endpoint_resolution.filter((x) => !x.exists).length;
    for (const x of r.evidence_resolution) {
      if (repeated(x.index)) continue;
      const k = `${x.declared}->${x.effective} (${x.resolution})`;
      s.evidence[k] = (s.evidence[k] ?? 0) + 1;
    }
  }
  s.unknownAnchors = [...anchors].sort();
  return s;
}

export function validationLines(s: ValidationSummary): string[] {
  const fmt = (m: Record<string, number>) =>
    Object.entries(m)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => `${k} ${v}`)
      .join(", ") || "none";
  const lines = [
    `validate_delta: ${s.valid ? "valid" : "INVALID"} (${s.batches} batch${s.batches === 1 ? "" : "es"}` +
      `${s.repeatedNodes > 0 ? `, the ${s.repeatedNodes} nodes repeated in each` : ""}), ` +
      `${s.errorCount} errors, ${Object.values(s.warnings).reduce((a, b) => a + b, 0)} warnings (${fmt(s.warnings)})`,
    `evidence declared->effective: ${fmt(s.evidence)}`,
    `link endpoints not found: ${s.missingEndpoints}`,
    `unknown anchors: ${s.unknownAnchors.length > 0 ? s.unknownAnchors.join(", ") : "none"}`,
  ];
  if (s.crossBatch) {
    lines.push(
      "note: each batch is validated alone, so a link whose endpoint is in another batch is reported as not found",
    );
  }
  for (const e of s.errors) lines.push(`  error ${e}`);
  for (const w of s.warningSample) lines.push(`  warning ${w}`);
  return lines;
}

/** Network failures and 5xx are retried with the same seq (the server makes it a no-op); tool errors are not. */
function retryable(e: unknown): boolean {
  if (e instanceof ToolCallError) return false;
  const code = (e as { code?: unknown }).code;
  return !(typeof code === "number" && code >= 400 && code < 500);
}

export async function submitDelta(
  client: McpCallClient,
  header: SubmissionHeader,
  items: readonly DeltaItem[],
  chunkSize: number,
  log: (m: string) => void,
  retryDelayMs = 2000,
): Promise<SubmissionSummary> {
  const opened = await client.call("submission_open", { header });
  const id = opened.submission_id;
  const maxItems = Math.max(1, Math.min(chunkSize, opened.limits.append_items, LIMITS.appendItems));
  const maxBytes = Math.min(opened.limits.append_bytes, LIMITS.appendBytes) - ENVELOPE_BYTES;
  log(`submission ${id} opened on ${header.graph} (${header.ontology}), appending chunks of at most ${maxItems} items`);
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
  let seq = 0;
  let total = 0;
  let errors = 0;
  let logged = 0;
  const started = Date.now();
  for (const part of batches(items, maxItems, maxBytes)) {
    const r = await retrying(`append seq ${seq} (retried with the same seq)`, () =>
      client.call("submission_append", { submission_id: id, seq, items: part.items }),
    );
    total = r.total_items;
    errors += r.error_count;
    for (const e of r.errors) {
      if (logged++ >= LOGGED) break;
      log(`validation error: ${describeError(e, (i) => part.offset + i)}`);
    }
    seq++;
  }
  log(`appended ${total} items in ${seq} chunks (${((Date.now() - started) / 1000).toFixed(1)} s): ${errors} errors`);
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
  log(`submission ${id} closed: ${closed.status}`);
  return closed;
}

export async function waitForSubmission(
  client: McpCallClient,
  submissionId: string,
  timeoutSeconds: number,
  pollSeconds: number,
): Promise<ToolOutputs["get_submission"]> {
  const deadline = Date.now() + timeoutSeconds * 1000;
  let lastError: unknown = null;
  for (;;) {
    try {
      const s = await client.call("get_submission", { submission_id: submissionId });
      if (SETTLED.has(s.status)) return s;
      lastError = null;
    } catch (e) {
      if (e instanceof ToolCallError) throw e;
      lastError = e;
    }
    if (Date.now() + pollSeconds * 1000 > deadline) {
      const why = lastError instanceof Error ? ` (last error: ${lastError.message})` : "";
      throw new Error(`submission ${submissionId} did not settle within ${timeoutSeconds} s${why}`);
    }
    await sleep(pollSeconds * 1000);
  }
}

function entries(m: Record<string, unknown> | undefined): string {
  const parts = Object.entries(m ?? {})
    .filter(([, v]) => v !== 0)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k} ${typeof v === "object" && v !== null ? `{${entries(v as Record<string, unknown>)}}` : v}`);
  return parts.length > 0 ? parts.join(", ") : "none";
}

/** The diff summary printed at the end of a run: what the owner reviews when the submission waits for review. */
export function diffSummary(s: SubmissionSummary & { diff: GraphDiff | null }): string[] {
  const lines = [
    `submission ${s.id} ${s.status} (graph ${s.graph_id}${s.graph_version_after === null ? "" : ` version ${s.graph_version_after}`})`,
  ];
  if (s.review.required !== null) {
    lines.push(
      `review: ${s.review.required ? `required (${s.review.reasons.join(", ")})` : "not required"}${s.review.mode ? `, mode ${s.review.mode}` : ""}`,
    );
  }
  if (s.diff_hash) lines.push(`diff_hash: ${s.diff_hash}`);
  if (s.failure) lines.push(`failure: ${s.failure}`);
  const d = s.diff;
  if (d === null) {
    lines.push(`items ${s.item_count}, errors ${s.error_count}, warnings ${s.warning_count}`);
    return lines;
  }
  lines.push(`items ${d.totals.items}; nodes: ${entries({ ...d.totals.nodes })}`);
  lines.push(
    `links: ${entries({ ...d.totals.links })}; evidence created ${d.totals.evidence.created}, re-resolved ${d.totals.evidence.reresolved}`,
  );
  lines.push(`by type: ${entries(d.by_type)}`);
  lines.push(`by class: ${entries(d.by_class)}`);
  lines.push(`introduced: ${entries(d.introduced)}; resolved: ${entries(d.resolved)}`);
  lines.push(`status transitions here: ${entries(d.status_transitions.this_graph)}`);
  lines.push(`status transitions elsewhere: ${entries(d.status_transitions.elsewhere)}`);
  lines.push(`gaps introduced by reason: ${entries(d.gaps_by_reason)}`);
  const l = d.link_states_elsewhere;
  lines.push(
    `link states elsewhere: examined ${l.examined}, intact ${l.intact}, derived ${l.derived}, orphaned ${l.orphaned}`,
  );
  lines.push(
    `breaks elsewhere: ${d.breaks_elsewhere.total}; removes other contributors: ${d.removes_other_contributors}`,
  );
  if (d.unknown_anchors.length > 0) lines.push(`unknown anchors: ${d.unknown_anchors.join(", ")}`);
  lines.push(`probable duplicates: ${d.probable_duplicates.count}`);
  for (const p of d.probable_duplicates.sample.slice(0, LOGGED))
    lines.push(`  ${p.type} ${p.key} "${p.label}" ~ ${p.existing_graph_id} ${p.existing_key} "${p.existing_label}"`);
  lines.push(`validation: ${d.validation.errors} errors, ${d.validation.warnings} warnings`);
  for (const e of d.validation.sample.slice(0, LOGGED))
    lines.push(`  seq ${e.seq ?? "-"} item ${e.index ?? "-"} ${e.key ?? ""}: ${e.code} at ${e.path}: ${e.message}`);
  for (const c of d.completeness) {
    const sample =
      c.sample.length > 0 ? ` (${c.sample.slice(0, 5).join(", ")}${c.sample.length > 5 ? ", ..." : ""})` : "";
    lines.push(`completeness ${c.constraint}: ${c.violations} violations${sample}`);
  }
  if (d.atypical_endpoints.count > 0)
    lines.push(`atypical endpoints: ${d.atypical_endpoints.count} (${entries(d.atypical_endpoints.by_link_type)})`);
  return lines;
}
