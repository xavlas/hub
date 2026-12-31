// The MCP calls that send one submission of the batch, through an injected call function: the CLI passes its SDK
// client, the browser a fetch over POST /mcp. validate_delta in batches, then open, append with seq from 0, close,
// and get_submission polled until the status settles. Ported from producers/functional/src/submit.ts without its
// Node-only parts (sizes come from TextEncoder), with the same log lines.
import type {
  DeltaItem,
  ErrorCode,
  SubmissionHeader,
  SubmissionStatus,
  SubmissionSummary,
  ToolInputs,
  ToolName,
  ToolOutputs,
  ValidationError,
  ValidationWarning,
} from "@kanopai/server/contract";
import { ERROR_CODES, LIMITS } from "@kanopai/server/contract";

/**
 * One MCP tool call (JSON-RPC tools/call) returning the tool's structured output. A tool error (isError, or an HTTP
 * refusal mapped to a ToolError) must reject with an error whose `code` is the ErrorCode: it is never retried.
 */
export type McpCall = <N extends ToolName>(tool: N, args: ToolInputs[N]) => Promise<ToolOutputs[N]>;

export type Log = (message: string) => void;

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
const encoder = new TextEncoder();

const byteLength = (v: unknown) => encoder.encode(JSON.stringify(v)).length;
export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** The ErrorCode of a rejected call when it is a tool error, else null (network failure, 5xx). */
export function toolErrorCode(e: unknown): ErrorCode | null {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code === "string" && (ERROR_CODES as readonly string[]).includes(code) ? (code as ErrorCode) : null;
}

/** Network failures and 5xx are retried with the same seq (the server makes it a no-op); tool errors are not. */
function retryable(e: unknown): boolean {
  if (toolErrorCode(e) !== null) return false;
  const code = (e as { code?: unknown } | null)?.code;
  return !(typeof code === "number" && code >= 400 && code < 500);
}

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
    const size = byteLength(item) + 1;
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

type IndexOf = (i: number) => number;

function where(e: { index: number | null; key: string | null }, indexOf: IndexOf): string {
  return `${e.index === null ? "header" : `line ${indexOf(e.index) + 2}`}${e.key ? ` ${e.key}` : ""}`;
}

export function describeError(e: ValidationError, indexOf: IndexOf = (i) => i): string {
  return `${where(e, indexOf)}: ${e.code} at ${e.path}: ${e.message}${e.hint ? ` (hint: ${e.hint})` : ""}`;
}

/**
 * Batches for validate_delta, as indices into the delta. validate_delta checks each call alone, so when the nodes fit
 * in one call with room to spare every batch repeats all the nodes and adds a slice of the other items; otherwise
 * plain consecutive batches (crossBatch: true), where a link to a node of another batch is reported as not found.
 */
export function validationBatches(
  items: readonly DeltaItem[],
  maxItems: number,
  maxBytes: number,
): { batches: number[][]; repeatedNodes: number; crossBatch: boolean } {
  const size = items.map((it) => byteLength(it) + 1);
  const all = items.map((_, i) => i);
  const total = size.reduce((a, b) => a + b, 2);
  if (items.length <= maxItems && total <= maxBytes) return { batches: [all], repeatedNodes: 0, crossBatch: false };
  const nodes = all.filter((i) => items[i]?.op === "upsert_node");
  const others = all.filter((i) => items[i]?.op !== "upsert_node");
  const nodeBytes = nodes.reduce((a, i) => a + (size[i] ?? 0), 2);
  const roomItems = maxItems - nodes.length;
  const roomBytes = maxBytes - nodeBytes;
  if (roomItems < 1 || !others.every((i) => (size[i] ?? 0) <= roomBytes)) {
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

/** The shape of producers/functional's ValidationSummary, so that its validationLines formats it. */
export interface ValidationSummary {
  valid: boolean;
  batches: number;
  repeatedNodes: number;
  crossBatch: boolean;
  errors: string[];
  errorCount: number;
  warnings: Record<string, number>;
  warningSample: string[];
  unknownAnchors: string[];
  missingEndpoints: number;
  /** "declared->effective (resolution)": count. */
  evidence: Record<string, number>;
}

/** validate_delta over the whole delta, in batches of at most LIMITS.validateItems items. */
export async function validateDelta(
  call: McpCall,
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
    const r = await call("validate_delta", { header, items: indices.map((i) => items[i] as DeltaItem) });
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

/** submission_open, submission_append in chunks (retried with the same seq), submission_close. */
export async function submitDelta(
  call: McpCall,
  header: SubmissionHeader,
  items: readonly DeltaItem[],
  chunkSize: number,
  log: Log,
  retryDelayMs = 2000,
): Promise<SubmissionSummary> {
  const opened = await call("submission_open", { header });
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
      call("submission_append", { submission_id: id, seq, items: part.items }),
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
      return await call("submission_close", { submission_id: id });
    } catch (e) {
      // A retried close whose first attempt reached the server finds the submission already closed.
      if (attempt > 1 && toolErrorCode(e) === "INVALID_STATE") {
        const { diff: _diff, ...summary } = await call("get_submission", { submission_id: id });
        return summary;
      }
      throw e;
    }
  });
  log(`submission ${id} closed: ${closed.status}`);
  return closed;
}

/** get_submission polled until the status settles (SETTLED); transport errors are retried until the deadline. */
export async function waitForSubmission(
  call: McpCall,
  submissionId: string,
  timeoutSeconds: number,
  pollSeconds: number,
): Promise<ToolOutputs["get_submission"]> {
  const deadline = Date.now() + timeoutSeconds * 1000;
  let lastError: unknown = null;
  for (;;) {
    try {
      const s = await call("get_submission", { submission_id: submissionId });
      if (SETTLED.has(s.status)) return s;
      lastError = null;
    } catch (e) {
      if (toolErrorCode(e) !== null) throw e;
      lastError = e;
    }
    if (Date.now() + pollSeconds * 1000 > deadline) {
      const why = lastError instanceof Error ? ` (last error: ${lastError.message})` : "";
      throw new Error(`submission ${submissionId} did not settle within ${timeoutSeconds} s${why}`);
    }
    await sleep(pollSeconds * 1000);
  }
}

export interface SendSettings {
  /** Items per submission_append (bounded by the server's limits). */
  chunkSize: number;
  timeoutSeconds: number;
  pollSeconds: number;
}

export const DEFAULT_SEND: SendSettings = { chunkSize: LIMITS.appendItems, timeoutSeconds: 3600, pollSeconds: 5 };

export interface SendHooks {
  log?: Log;
  /** The validation of the submission, before anything is sent (the CLI prints it with validationLines). */
  onValidated?: (summary: ValidationSummary) => void;
  /** The settled submission with its diff (the CLI prints it with diffSummary). */
  onSettled?: (submission: ToolOutputs["get_submission"]) => void;
}

export interface SendResult {
  /** The settled status, "invalid" when validate_delta refused it, "valid" for a dry run. */
  status: SubmissionStatus | "valid";
  id: string | null;
  reasons: string[];
}

/** Validates one submission, then (unless dryRun) sends it and waits for its settled status. */
export async function sendSubmission(
  call: McpCall,
  send: { header: SubmissionHeader; items: DeltaItem[] },
  settings: SendSettings,
  dryRun: boolean,
  hooks: SendHooks = {},
): Promise<SendResult> {
  const log = hooks.log ?? (() => undefined);
  log(`-- ${send.header.graph}: ${send.items.length} items`);
  const v = await validateDelta(call, send.header, send.items);
  hooks.onValidated?.(v);
  if (!v.valid) return { status: "invalid", id: null, reasons: [] };
  if (dryRun) return { status: "valid", id: null, reasons: [] };
  const closed = await submitDelta(call, send.header, send.items, settings.chunkSize, log);
  const final = await waitForSubmission(call, closed.id, settings.timeoutSeconds, settings.pollSeconds);
  hooks.onSettled?.(final);
  return { status: final.status, id: final.id, reasons: final.review.reasons };
}
