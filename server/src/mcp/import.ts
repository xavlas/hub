// `kanopai import` (section 9): an MCP client of the target instance. One submission per graph, anchors first,
// then the graphs in dependency order; deterministic ids make a second import of the same file a no-op.
import { createReadStream } from "node:fs";
import { createGunzip } from "node:zlib";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import pkg from "../../package.json" with { type: "json" };
import {
  ANCHORS_GRAPH_ID,
  DEFAULT_HINTS,
  type DeltaItem,
  type ErrorCode,
  LIMITS,
  type SubmissionHeader,
  type SubmissionSummary,
  type ToolName,
  type ToolOutputs,
} from "../contract/index.ts";
import {
  dependencyOrder,
  EXPORT_FORMAT,
  type ExportedGraph,
  type ExportGraphLine,
  type ExportHeaderLine,
  type ExportLine,
  type ExportLinkStateLine,
} from "./export.ts";

export interface ToolCaller {
  call(name: ToolName, args: Record<string, unknown>): Promise<unknown>;
}

/** A ToolError returned by the target instance. */
export class RemoteToolError extends Error {
  readonly code: ErrorCode | string;
  readonly hint: string;
  readonly details: unknown;
  constructor(code: ErrorCode | string, message: string, hint: string, details?: unknown) {
    super(`${code}: ${message}`);
    this.name = "RemoteToolError";
    this.code = code;
    this.hint = hint;
    this.details = details;
  }
}

const SETTLED: ReadonlySet<string> = new Set([
  "applied",
  "invalid",
  "rejected",
  "withdrawn",
  "failed",
  "pending_review",
]);
const MAX_WAIT_MS = 3 * 60 * 60 * 1000;
/** Room left in an append request for the JSON-RPC envelope. */
const BYTES_MARGIN = 0.9;

/** Lines of a gzip NDJSON export, streamed; errors of the file or the gzip stream reach the caller. */
export async function* readExport(file: string): AsyncGenerator<ExportLine> {
  const gunzip = createGunzip();
  const input = createReadStream(file);
  input.on("error", (e) => gunzip.destroy(e));
  input.pipe(gunzip);
  let rest = "";
  for await (const chunk of gunzip) {
    rest += (chunk as Buffer).toString("utf8");
    let at = rest.indexOf("\n");
    while (at >= 0) {
      const line = rest.slice(0, at).trim();
      rest = rest.slice(at + 1);
      if (line !== "") yield JSON.parse(line) as ExportLine;
      at = rest.indexOf("\n");
    }
  }
  if (rest.trim() !== "") yield JSON.parse(rest) as ExportLine;
}

interface ScannedSection {
  line: ExportGraphLine;
  items: number;
  deps: Set<string>;
}

/** Links whose state the import loses (VISION 4.3), with the first few of each kind for the operator. */
export interface LinkStateLoss {
  /** Links with a retired endpoint: not in the file, the target will not hold them. */
  dropped: number;
  /** Derived links that are in the file: the target writes them intact. */
  replayed: number;
  sample: ExportLinkStateLine[];
}

interface Scan {
  header: ExportHeaderLine;
  sections: Map<string, ScannedSection>;
  linkStates: LinkStateLoss;
}

const LINK_STATE_SAMPLE = 10;

function refGraph(ref: unknown): string | null {
  if (typeof ref !== "object" || ref === null) return null;
  const r = ref as { graph?: unknown; anchor?: unknown };
  if (typeof r.anchor === "string") return ANCHORS_GRAPH_ID;
  return typeof r.graph === "string" ? r.graph : null;
}

/** First pass: checks the format and counts, and collects the dependencies between graph sections. */
export async function scanExport(file: string): Promise<Scan> {
  let header: ExportHeaderLine | null = null;
  const sections = new Map<string, ScannedSection>();
  let end: { graphs: number; items: number; link_states: number } | null = null;
  let items = 0;
  const linkStates: LinkStateLoss = { dropped: 0, replayed: 0, sample: [] };
  for await (const line of readExport(file)) {
    if (header === null) {
      if (line.kind !== "export" || line.format !== EXPORT_FORMAT) {
        throw new Error(`${file} is not a ${EXPORT_FORMAT} file`);
      }
      header = line;
      continue;
    }
    if (line.kind === "graph") {
      if (sections.has(line.graph.id)) throw new Error(`graph ${line.graph.id} appears twice in ${file}`);
      sections.set(line.graph.id, { line, items: 0, deps: new Set() });
    } else if (line.kind === "item") {
      const section = sections.get(line.graph);
      if (section === undefined) throw new Error(`item of graph ${line.graph} before its graph line`);
      section.items += 1;
      items += 1;
      if (line.item.op === "upsert_link") {
        for (const g of [refGraph(line.item.source), refGraph(line.item.target)]) {
          if (g !== null && g !== line.graph) section.deps.add(g);
        }
      }
    } else if (line.kind === "link_state") {
      if (!sections.has(line.graph)) throw new Error(`link state of graph ${line.graph} before its graph line`);
      if (line.replayed) linkStates.replayed += 1;
      else linkStates.dropped += 1;
      if (linkStates.sample.length < LINK_STATE_SAMPLE) linkStates.sample.push(line);
    } else if (line.kind === "end") {
      end = { graphs: line.graphs, items: line.items, link_states: line.link_states };
    }
  }
  if (header === null) throw new Error(`${file} is empty`);
  if (end === null) throw new Error(`${file} is truncated: no end line`);
  if (
    end.items !== items ||
    end.graphs !== sections.size ||
    end.link_states !== linkStates.dropped + linkStates.replayed
  ) {
    throw new Error(
      `${file} is inconsistent: the end line announces ${end.graphs} graphs, ${end.items} items and ${end.link_states} link states`,
    );
  }
  return { header, sections, linkStates };
}

/** Anchors first (they are reviewed), then a graph after the graphs it points to. */
export function importOrder(sections: ReadonlyMap<string, { deps: ReadonlySet<string> }>): string[] {
  const rest = [...sections.entries()]
    .filter(([id]) => id !== ANCHORS_GRAPH_ID)
    .map(([id, x]) => ({ id, deps: x.deps }));
  return [...(sections.has(ANCHORS_GRAPH_ID) ? [ANCHORS_GRAPH_ID] : []), ...dependencyOrder(rest)];
}

async function* itemsOf(file: string, graphId: string): AsyncGenerator<DeltaItem> {
  for await (const line of readExport(file)) if (line.kind === "item" && line.graph === graphId) yield line.item;
}

/** Groups items into appends that respect both the item and the byte limit of the target. */
export async function* batches(
  items: AsyncIterable<DeltaItem> | Iterable<DeltaItem>,
  maxItems: number,
  maxBytes: number,
): AsyncGenerator<DeltaItem[]> {
  let batch: DeltaItem[] = [];
  let bytes = 0;
  for await (const item of items) {
    const size = Buffer.byteLength(JSON.stringify(item)) + 1;
    if (batch.length > 0 && (batch.length >= maxItems || bytes + size > maxBytes)) {
      yield batch;
      batch = [];
      bytes = 0;
    }
    batch.push(item);
    bytes += size;
  }
  if (batch.length > 0) yield batch;
}

function isNotFound(e: unknown): boolean {
  return e instanceof RemoteToolError && e.code === "NOT_FOUND";
}

async function exists(caller: ToolCaller, ref: Record<string, unknown>): Promise<boolean> {
  try {
    await caller.call("get_element", { ref });
    return true;
  } catch (e) {
    if (isNotFound(e)) return false;
    throw e;
  }
}

/** The anchors of the file that the target does not hold yet: anchors are always reviewed, so never resubmitted. */
async function missingAnchorItems(caller: ToolCaller, items: AsyncIterable<DeltaItem>): Promise<DeltaItem[]> {
  const out: DeltaItem[] = [];
  for await (const item of items) {
    if (item.op === "upsert_node") {
      if (!(await exists(caller, { anchor: item.key }))) out.push(item);
    } else if (item.op === "upsert_link" && item.key !== undefined) {
      if (!(await exists(caller, { key: item.key, graph: ANCHORS_GRAPH_ID, link_type: item.type }))) out.push(item);
    } else {
      out.push(item);
    }
  }
  return out;
}

async function replaceRule(
  caller: ToolCaller,
  ontology: string,
  cache: Map<string, string | null>,
): Promise<string | null> {
  const cached = cache.get(ontology);
  if (cached !== undefined) return cached;
  const [name, version] = ontology.split("@");
  const result = (await caller.call("get_ontology", { name, version, format: "json" })) as ToolOutputs["get_ontology"];
  const doc = result.document as { graph?: { replace?: unknown } } | undefined;
  const rule = typeof doc?.graph?.replace === "string" ? doc.graph.replace : null;
  cache.set(ontology, rule);
  return rule;
}

export function importHeader(
  graph: ExportedGraph,
  evidenceCatalog: ExportGraphLine["evidence_catalog"],
  from: ExportHeaderLine,
  replace: string | null,
): SubmissionHeader {
  const header: SubmissionHeader = {
    graph: graph.id,
    ontology: graph.ontology,
    title: `Import of ${graph.id} from ${from.instance} (exported ${from.exported_at})`,
    // The owner is the one the graph has on the source: the target keeps it when it creates the graph, instead of
    // giving the graph to the importer's team.
    imported_from: {
      instance: from.instance,
      exported_at: from.exported_at,
      ...(graph.owner === "" ? {} : { owner: graph.owner }),
    },
  };
  if (graph.scope.length > 0) header.scope = [...graph.scope];
  if (graph.perimeter !== null) header.perimeter = graph.perimeter;
  if (replace === "graph" && graph.id !== ANCHORS_GRAPH_ID) header.replace_scope = "graph";
  if (Object.keys(evidenceCatalog).length > 0) header.evidence_catalog = evidenceCatalog;
  return header;
}

function summaryOnly(s: SubmissionSummary & { diff?: unknown }): SubmissionSummary {
  const { diff: _diff, ...summary } = s;
  return summary;
}

export interface ImportOptions {
  dryRun: boolean;
  /** The operator accepts that orphaned and derived links do not keep their state on the target. */
  acceptLinkStateLoss?: boolean;
  log?: (m: string) => void;
  pollMs?: number;
}

function refText(ref: unknown): string {
  const r = ref as { key?: string; graph?: string; anchor?: string; id?: string };
  if (r.anchor !== undefined) return `@${r.anchor}`;
  if (r.id !== undefined) return r.id;
  return r.graph === undefined ? String(r.key) : `${r.graph}::${r.key}`;
}

/**
 * A submission replays a link as a new assertion: it cannot restore derived or orphaned, nor hold a link whose endpoint
 * is retired. The import says so and stops unless the operator accepts it, so the state is never lost in silence.
 */
function checkLinkStates(loss: LinkStateLoss, opts: ImportOptions, say: (m: string) => void): void {
  if (loss.dropped + loss.replayed === 0) return;
  if (loss.dropped > 0) {
    say(
      `${loss.dropped} links with a retired endpoint (orphaned or derived) are not in the file: the target will not hold them`,
    );
  }
  if (loss.replayed > 0) {
    say(
      `${loss.replayed} derived links are in the file: the target writes them intact, against the current form of their endpoints`,
    );
  }
  for (const l of loss.sample) {
    const derived =
      l.derived_to === undefined ? "" : ` derived_to ${Object.values(l.derived_to).map(refText).join(", ")}`;
    say(
      `  ${l.graph} ${l.link.key}: ${l.link_state} (source ${l.source_state}, target ${l.target_state})${derived}${l.replayed ? "" : ", not in the file"}`,
    );
  }
  if (opts.dryRun || opts.acceptLinkStateLoss === true) return;
  throw new Error(
    `the file holds ${loss.dropped + loss.replayed} links whose state an import cannot keep; resolve them on the source (the owner re-submits or removes them), or run the import again with --accept-link-state-loss`,
  );
}

export async function importWith(caller: ToolCaller, file: string, opts: ImportOptions): Promise<SubmissionSummary[]> {
  const say = opts.log ?? (() => undefined);
  const pollMs = opts.pollMs ?? 2000;
  const scan = await scanExport(file);
  checkLinkStates(scan.linkStates, opts, say);
  const who = (await caller.call("whoami", {})) as ToolOutputs["whoami"];
  if (!who.principal.roles.includes("importer")) {
    throw new Error(`principal ${who.principal.id} needs role importer on the target to import`);
  }
  const order = importOrder(scan.sections);
  say(`${file}: ${order.length} graphs from ${scan.header.instance}, in this order: ${order.join(", ")}`);
  const rules = new Map<string, string | null>();
  const summaries: SubmissionSummary[] = [];
  for (const graphId of order) {
    const section = scan.sections.get(graphId) as ScannedSection;
    let items: AsyncIterable<DeltaItem> | DeltaItem[] = itemsOf(file, graphId);
    let count = section.items;
    if (graphId === ANCHORS_GRAPH_ID) {
      items = await missingAnchorItems(caller, items);
      count = items.length;
      if (count === 0) {
        say(`anchors: the ${section.items} anchor items already exist on the target, nothing to submit`);
        continue;
      }
    }
    const replace = await replaceRule(caller, section.line.graph.ontology, rules);
    const header = importHeader(section.line.graph, section.line.evidence_catalog, scan.header, replace);
    if (opts.dryRun) {
      let errors = 0;
      let warnings = 0;
      for await (const batch of batches(items, LIMITS.validateItems, LIMITS.appendBytes * BYTES_MARGIN)) {
        const report = (await caller.call("validate_delta", { header, items: batch })) as ToolOutputs["validate_delta"];
        errors += report.errors.length;
        warnings += report.warnings.length;
        for (const e of report.errors.slice(0, 3))
          say(`  ${graphId} [${e.code}] ${e.key ?? ""} ${e.path}: ${e.message}`);
      }
      // Each batch is validated alone: links whose endpoint is in another batch can be reported as unknown.
      say(`${graphId}: ${count} items checked, ${errors} errors, ${warnings} warnings (dry run, nothing submitted)`);
      continue;
    }
    const opened = (await caller.call("submission_open", { header })) as ToolOutputs["submission_open"];
    const id = opened.submission_id;
    const maxItems = Math.min(opened.limits.append_items, LIMITS.appendItems);
    const maxBytes = Math.min(opened.limits.append_bytes, LIMITS.appendBytes) * BYTES_MARGIN;
    let seq = 0;
    let errorCount = 0;
    for await (const batch of batches(items, maxItems, maxBytes)) {
      const r = (await caller.call("submission_append", {
        submission_id: id,
        seq,
        items: batch,
      })) as ToolOutputs["submission_append"];
      errorCount += r.error_count;
      for (const e of r.errors.slice(0, 3)) say(`  ${graphId} [${e.code}] ${e.key ?? ""} ${e.path}: ${e.message}`);
      seq += 1;
    }
    await caller.call("submission_close", { submission_id: id });
    say(`${graphId}: submission ${id} closed with ${count} items in ${seq} appends (${errorCount} errors)`);
    const started = Date.now();
    let current = (await caller.call("get_submission", { submission_id: id })) as ToolOutputs["get_submission"];
    while (!SETTLED.has(current.status)) {
      if (Date.now() - started > MAX_WAIT_MS) throw new Error(`submission ${id} still ${current.status} after 3 h`);
      await new Promise((resolve) => setTimeout(resolve, pollMs));
      current = (await caller.call("get_submission", { submission_id: id })) as ToolOutputs["get_submission"];
    }
    summaries.push(summaryOnly(current));
    const totals = current.diff?.totals;
    say(
      `${graphId}: ${current.status}${totals === undefined ? "" : ` (nodes ${JSON.stringify(totals.nodes)}, links ${JSON.stringify(totals.links)})`}`,
    );
    if (current.status !== "applied") {
      const why =
        current.status === "pending_review"
          ? `it waits for the review of the owner of ${graphId} (reasons: ${current.review.reasons.join(", ")}); review it, then run the same import again: what is already there is unchanged`
          : `it ended ${current.status}${current.failure === null ? "" : `: ${current.failure}`}`;
      say(`import stopped at ${graphId}: ${why}`);
      break;
    }
  }
  return summaries;
}

function textOf(result: { content?: unknown }): string {
  const content = Array.isArray(result.content) ? result.content : [];
  const first = content.find((c): c is { type: "text"; text: string } => (c as { type?: unknown }).type === "text");
  return first?.text ?? "";
}

/** A ToolCaller over the official SDK client; error results become RemoteToolError. */
export function clientCaller(client: Client): ToolCaller {
  return {
    async call(name, args) {
      const result = (await client.callTool({ name, arguments: args })) as {
        content?: unknown;
        isError?: boolean;
        structuredContent?: unknown;
      };
      const text = textOf(result);
      if (result.isError === true) {
        let error: { code?: string; message?: string; hint?: string; details?: unknown } | undefined;
        try {
          error = (JSON.parse(text) as { error?: typeof error }).error;
        } catch {
          error = undefined;
        }
        if (error?.code !== undefined) {
          throw new RemoteToolError(error.code, error.message ?? "", error.hint ?? "", error.details);
        }
        throw new RemoteToolError("INVALID_ARGUMENT", text, DEFAULT_HINTS.INVALID_ARGUMENT);
      }
      if (result.structuredContent !== undefined) return result.structuredContent;
      return JSON.parse(text) as unknown;
    },
  };
}

export async function connectClient(url: string, apiKey: string, version: string): Promise<Client> {
  const client = new Client({ name: "kanopai-import", version });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${apiKey}` } },
  });
  await client.connect(transport);
  return client;
}

export async function importFile(
  file: string,
  target: { url: string; apiKey: string },
  opts: { dryRun: boolean; acceptLinkStateLoss?: boolean; log?: (m: string) => void },
): Promise<SubmissionSummary[]> {
  const client = await connectClient(target.url, target.apiKey, pkg.version);
  try {
    return await importWith(clientCaller(client), file, opts);
  } finally {
    await client.close();
  }
}
