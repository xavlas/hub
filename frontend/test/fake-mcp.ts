// A fake KanopAI hub over HTTP on 127.0.0.1 for the frontend tests (the pattern of producers/*/test/fake-mcp.ts):
// POST /mcp answers JSON-RPC tools/call as the real server does (stateless, JSON responses, errors as isError with
// {"error": {code, message, hint}} in the text), GET /health, GET /app/branding (+ /logo), GET /app/source, all on the
// synthetic application of fixtures/toyapp.ts. The writes the workshop closure needs (submission_open,
// submission_append, submission_close, get_submission) are kept in memory: a workshop submission holding a
// contradicts link stops at pending_review, and so does a submission depositing human evidence that contradicts (an
// arbitration that refutes, as the kernel reviews an introduced refuted); every other one is applied.
//
// Use: const hub = await startFakeMcp(); setHubOrigin(hub.origin); storeKey(FAKE_KEY); ... await hub.close().
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import {
  type DeltaItem,
  type ElementView,
  type ErrorCode,
  LIMITS,
  type Ref,
  type SubmissionHeader,
  type SubmissionSummary,
  type ToolName,
  type ToolOutputs,
  type ViewElementRef,
} from "@kanopai/server/contract";
import "./fixtures/process-view.ts";
import * as toy from "./fixtures/toyapp.ts";

export const FAKE_KEY = "fake-person-key";

export class FakeToolError extends Error {
  readonly code: ErrorCode;
  readonly details: unknown;
  constructor(code: ErrorCode, message: string, details?: unknown) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export type Handler = (args: Record<string, unknown>) => unknown | Promise<unknown>;

export interface FakeBranding {
  client_name: string | null;
  accent: string | null;
  /** A logo is served at /app/branding/logo when true. */
  logo: boolean;
}

export interface FakeMcpOptions {
  key?: string;
  /** Replace or add tools (a handler may throw FakeToolError). */
  tools?: Partial<Record<ToolName, Handler>>;
  /** null: GET /app/branding answers 404 (the hub has no branding file). */
  branding?: FakeBranding | null;
  /** false: GET /app/source answers 404 as a hub without KANOPAI_SOURCE_ROOT. */
  sourceRoot?: boolean;
  /** Page size of the fake's own paging (find_elements, list_gaps, list_pending_decisions), to exercise cursors. */
  pageSize?: number;
  /** More HTTP routes (the tower's /app/api/* and /app/keys, see tower/fake-tower.ts), answered with the key only. */
  http?: HttpHandler;
}

export interface HttpAnswer {
  status: number;
  /** Sent as JSON. */
  body?: unknown;
  /** Sent as is, with `type` as its content type (an export). */
  text?: string;
  type?: string;
}

/** Answers a request, or undefined to fall through to 404. */
export type HttpHandler = (req: {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}) => HttpAnswer | undefined | Promise<HttpAnswer | undefined>;

export interface FakeMcp {
  /** http://127.0.0.1:<port>, for setHubOrigin. */
  origin: string;
  calls: { tool: string; args: Record<string, unknown>; authorization: string | undefined }[];
  /** Every HTTP request other than POST /mcp: method and path with its query. */
  requests: { method: string; url: string; authorization: string | undefined }[];
  health: { status: number; body: Record<string, unknown> };
  submissions: Map<string, { header: SubmissionHeader; items: DeltaItem[]; summary: SubmissionSummary }>;
  close(): Promise<void>;
}

const HINTS: Partial<Record<ErrorCode, string>> = {
  NOT_FOUND: "Check the id or natural key; find_elements and search_existing list what exists.",
  INVALID_ARGUMENT: "Check the operation's input schema in tools/list and describe_contract.",
  INVALID_STATE: "The submission is not in a state that allows this; get_submission shows its status.",
};

const all = (): ElementView[] => [...toy.nodes, ...toy.links];

/** The verdict filter of list_gaps and find_elements as the kernel applies it: none, unresolvable, resolved, any (default). */
const byVerdict = (e: ElementView, verdict: unknown): boolean =>
  verdict === undefined ||
  verdict === "any" ||
  (verdict === "none" ? e.verdict === undefined : e.verdict?.verdict === verdict);

function resolve(ref: unknown): ElementView {
  const r = ref as Ref;
  const found =
    "id" in r
      ? all().find((e) => e.id === r.id)
      : "anchor" in r
        ? toy.nodes.find((n) => n.graph_id === "anchors" && n.natural_key === r.anchor)
        : all().find((e) => e.natural_key === r.key && (r.graph === undefined || e.graph_id === r.graph));
  if (found === undefined) throw new FakeToolError("NOT_FOUND", `no element ${JSON.stringify(ref)}`);
  return found;
}

function page<T>(items: T[], args: Record<string, unknown>, size: number, max: number = LIMITS.pageMax) {
  const start = typeof args.cursor === "string" ? Number(args.cursor) : 0;
  const limit = Math.min(typeof args.limit === "number" ? args.limit : LIMITS.pageDefault, max, size);
  const end = start + limit;
  return { items: items.slice(start, end), next_cursor: end < items.length ? String(end) : null };
}

const meta = { applying_graphs: [] as string[] };

function readTools(size: number): Record<string, Handler> {
  return {
    whoami: () =>
      ({
        principal: {
          id: "operator",
          kind: "person",
          team: "team-toyapp",
          display_name: "Operator Toy",
          roles: [],
          evidence_families: ["code", "configuration", "contract", "document", "human", "inference"],
          write: { graphs: ["*"], anchors: [toy.APP] },
          acts_for: [],
        },
      }) satisfies ToolOutputs["whoami"],
    describe_contract: () => ({ meta_ontology_version: 1, limits: LIMITS, pending_natures: [], errors: [] }),
    get_catalog: () => ({
      ontologies: ["process", "technical", "workshop", "view"].map((name) => ({
        name,
        version: "1.0.0",
        ref: `${name}@1.0.0`,
        status: "published",
        description: `The ${name} ontology.`,
        audience: name === "technical" ? ["technical"] : ["business"],
        // the types the toy holds in this ontology, as the catalog would declare them
        node_types: [
          ...new Set(
            all()
              .filter((e) => e.kind === "node" && e.ontology === name)
              .map((e) => e.type),
          ),
        ].map((type) => ({ name: type, description: "", natural_key: { template: "", example: "" } })),
        link_types: [
          ...new Map(
            all()
              .filter((e) => e.kind === "link" && e.ontology === name && e.class !== undefined)
              .map((e) => [e.type, e.class] as const),
          ),
        ].map(([type, relation]) => ({ name: type, class: relation, description: "" })),
      })),
      relation_classes: [],
      evidence_families: [],
      anchor_types: ["application"],
      statuses: [],
      confidence_levels: [],
      audiences: ["business", "technical", "governance"],
    }),
    find_anchors: (a) => {
      const anchors = toy.anchors.filter(
        (n) =>
          (a.anchor_type === undefined || n.type === a.anchor_type) &&
          (typeof a.text !== "string" || n.label.toLowerCase().includes(a.text.toLowerCase())),
      );
      return { ...page(anchors, a, size), ...meta };
    },
    list_graphs: (a) => {
      const graphs = toy.graphs.filter(
        (g) =>
          (a.anchor_id === undefined || g.scope.includes(String(a.anchor_id))) &&
          (a.ontology === undefined || g.ontology === a.ontology),
      );
      return { ...page(graphs, a, size, LIMITS.graphsPageMax), ...meta };
    },
    get_graph: (a) => {
      const g = toy.graphs.find((x) => x.id === a.graph_id);
      if (g === undefined) throw new FakeToolError("NOT_FOUND", `no graph ${String(a.graph_id)}`);
      return { ...g, recent_submissions: [], ...meta };
    },
    find_elements: (a) => {
      if (typeof a.graph_id !== "string") throw new FakeToolError("INVALID_ARGUMENT", "graph_id is required");
      const attrs = (a.attributes ?? {}) as Record<string, unknown>;
      const selected = all().filter(
        (e) =>
          e.graph_id === a.graph_id &&
          (a.kind === undefined || e.kind === a.kind) &&
          (a.type === undefined || e.type === a.type) &&
          (a.class === undefined || e.class === a.class) &&
          (a.status === undefined || e.status === a.status) &&
          (a.confidence === undefined || e.confidence === a.confidence) &&
          byVerdict(e, a.verdict) &&
          (typeof a.natural_key_prefix !== "string" || e.natural_key.startsWith(a.natural_key_prefix)) &&
          (typeof a.label_contains !== "string" || e.label.toLowerCase().includes(a.label_contains.toLowerCase())) &&
          Object.entries(attrs).every(([k, v]) => e.attributes[k] === v),
      );
      return { ...page(selected, a, size), ...meta };
    },
    get_element: (a) => resolve(a.ref),
    get_evidence: (a) => {
      const e = resolve(a.ref);
      const ev = toy.evidence.get(e.id) ?? [];
      return {
        element_id: e.id,
        locator: e.type === "method" ? { file_path: e.attributes.file_path, start_line: e.attributes.start_line } : {},
        supports: ev.filter((x) => x.polarity === "supports"),
        contradicts: ev.filter((x) => x.polarity === "contradicts"),
        overruled: [],
        last_reaffirmed: null,
        next_cursor: null,
        ...meta,
      };
    },
    get_history: (a) => {
      const e = resolve(a.ref);
      return {
        items: [{ at: toy.AT, kind: "created", submission_id: "s-toy-1", principal: e.origin.principal, reason: "" }],
        next_cursor: null,
        ...meta,
      };
    },
    traverse: (a) => {
      const start = resolve(a.start);
      const classes = new Set((a.classes as string[] | undefined) ?? []);
      const direction = a.direction ?? "both";
      const depth = Math.min(Number(a.depth ?? 1), LIMITS.traverseDepth);
      // the kernel's scope: the graphs asked for, else the start graph and the anchors; a link whose own graph or
      // whose far end is outside it is not returned and is counted per outside graph in the frontier
      const graphs = new Set((a.graphs as string[] | undefined) ?? [start.graph_id, "anchors"]);
      const outside = new Set<ElementView>();
      const frontierCounts = new Map<string, number>();
      const seen = new Set([start.id]);
      const reached: ElementView[] = [];
      const taken: ElementView[] = [];
      const hops: { hop: number; nodes: number; links: number; frontier_links: number }[] = [];
      let frontier = [start.id];
      for (let hop = 1; hop <= depth && frontier.length > 0; hop++) {
        const next: string[] = [];
        let count = 0;
        let outsideLinks = 0;
        for (const l of toy.links) {
          if (l.class === undefined || !classes.has(l.class) || taken.includes(l) || outside.has(l)) continue;
          const out = direction !== "in" && frontier.includes(l.source?.id ?? "");
          const inn = direction !== "out" && frontier.includes(l.target?.id ?? "");
          if (!out && !inn) continue;
          const other = out ? l.target : l.source;
          const otherGraph = other?.graph_id ?? l.graph_id;
          if (!graphs.has(l.graph_id) || !graphs.has(otherGraph)) {
            outside.add(l);
            outsideLinks += 1;
            const g = graphs.has(l.graph_id) ? otherGraph : l.graph_id;
            frontierCounts.set(g, (frontierCounts.get(g) ?? 0) + 1);
            continue;
          }
          taken.push(l);
          count += 1;
          if (other !== undefined && !seen.has(other.id)) {
            seen.add(other.id);
            next.push(other.id);
            const n = toy.nodes.find((x) => x.id === other.id);
            if (n !== undefined) reached.push(n);
          }
        }
        hops.push({ hop, nodes: next.length, links: count, frontier_links: outsideLinks });
        frontier = next;
      }
      const frontierOut = [...frontierCounts.entries()]
        .sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))
        .map(([graph_id, links]) => ({ graph_id, links }));
      return { start, nodes: reached, links: taken, frontier: frontierOut, hops, truncated: false, ...meta };
    },
    run_view: (a) => {
      const node = toy.viewNodes.find((v) => v.natural_key === a.view || v.id === a.view);
      if (node === undefined) throw new FakeToolError("NOT_FOUND", `no view ${String(a.view)}`);
      const summary = toy.viewSummary(node);
      const given = (a.parameters ?? {}) as Record<string, unknown>;
      for (const name of Object.keys(given)) {
        if (!summary.parameters.some((p) => p.name === name)) {
          throw new FakeToolError("INVALID_ARGUMENT", `the view declares no parameter "${name}"`);
        }
      }
      for (const p of summary.parameters) {
        const v = given[p.name];
        if (v === undefined || v === null) {
          if (!p.optional)
            throw new FakeToolError("INVALID_ARGUMENT", `the view needs parameter ${p.name} (${p.type})`);
          continue;
        }
        const ok =
          p.type === "integer"
            ? Number.isSafeInteger(v)
            : p.type === "boolean"
              ? typeof v === "boolean"
              : typeof v === "string" && v !== "" && (p.type !== "anchor" || v.includes(":"));
        if (!ok) throw new FakeToolError("INVALID_ARGUMENT", `parameter ${p.name} must be a ${p.type}`);
      }
      const out = toy.runToyView(node.natural_key.replace(/^view:/, ""), given);
      const start = typeof a.cursor === "string" ? Number(a.cursor) : 0;
      const limit = Math.min(typeof a.limit === "number" ? a.limit : LIMITS.viewRows, LIMITS.viewRows);
      const rows = out.rows.slice(start, start + limit);
      const more = start + limit < out.rows.length;
      const refs = rows.flat(2).filter((c): c is ViewElementRef => typeof c === "object" && c !== null && "kind" in c);
      const nodes = [...new Map(refs.filter((r) => r.kind === "node").map((r) => [r.id, r])).values()];
      const ids = new Set(nodes.map((n) => n.id));
      const links = [...new Map(refs.filter((r) => r.kind === "link").map((r) => [r.id, r])).values()].filter(
        (l) => ids.has(l.source_id ?? "") && ids.has(l.target_id ?? ""),
      );
      return {
        view: summary,
        columns: out.columns,
        rows,
        ...(summary.presentation === "paths" || summary.presentation === "map"
          ? { elements: { nodes: nodes.slice(0, LIMITS.viewNodes), links } }
          : {}),
        ...(summary.presentation === "bpmn" ? { process_ids: out.process_ids ?? [] } : {}),
        truncated: more,
        next_cursor: more ? String(start + limit) : null,
        elapsed_ms: 3,
        ...meta,
      };
    },
    search_existing: (a) => {
      const text = typeof a.text === "string" ? a.text.toLowerCase() : "";
      const found = all()
        .filter((e) => e.kind === "node" && e.anchor_ref === a.anchor_id && e.label.toLowerCase().includes(text))
        .map((e) => ({
          id: e.id,
          graph_id: e.graph_id,
          type: e.type,
          natural_key: e.natural_key,
          label: e.label,
          status: e.status,
        }));
      return { ...page(found, a, size), ...meta };
    },
  };
}

function summary(id: string, header: SubmissionHeader, status: SubmissionSummary["status"]): SubmissionSummary {
  return {
    ...toy.reviewSubmission,
    id,
    graph_id: header.graph,
    status,
    title: header.title,
    tool: header.tool ?? null,
    item_count: 0,
    closed_at: null,
    instructed_at: null,
    applied_at: null,
    diff_hash: null,
    review: { required: null, reasons: [], mode: null, decided_by: null, decided_at: null, comment: null },
  };
}

function writeTools(submissions: FakeMcp["submissions"]): Record<string, Handler> {
  let seq = 0;
  const get = (id: unknown) => {
    const s = submissions.get(String(id));
    if (s === undefined) throw new FakeToolError("NOT_FOUND", `no submission ${String(id)}`);
    return s;
  };
  return {
    submission_open: (a) => {
      const header = a.header as SubmissionHeader;
      seq += 1;
      const id = `s-fake-${seq}`;
      submissions.set(id, { header, items: [], summary: summary(id, header, "open") });
      return {
        submission_id: id,
        limits: {
          append_items: LIMITS.appendItems,
          append_bytes: LIMITS.appendBytes,
          submission_items: LIMITS.submissionItems,
        },
      };
    },
    submission_append: (a) => {
      const s = get(a.submission_id);
      if (s.summary.status !== "open") throw new FakeToolError("INVALID_STATE", `${s.summary.id} is not open`);
      const items = (a.items as DeltaItem[]) ?? [];
      s.items.push(...items);
      s.summary = { ...s.summary, item_count: s.items.length };
      return {
        seq: Number(a.seq),
        accepted: items.length,
        total_items: s.items.length,
        errors: [],
        error_count: 0,
        warnings: [],
        warning_count: 0,
      };
    },
    submission_close: (a) => {
      const s = get(a.submission_id);
      if (s.summary.status !== "open") throw new FakeToolError("INVALID_STATE", `${s.summary.id} is not open`);
      const contradicts = s.items.some((i) => i.op === "upsert_link" && i.type === "contradicts");
      const refutes = s.items.some(
        (i) => i.op === "add_evidence" && i.evidence.some((e) => "polarity" in e && e.polarity === "contradicts"),
      );
      const review = (s.header.graph.startsWith("workshop/") && contradicts) || refutes;
      s.summary = {
        ...s.summary,
        status: review ? "pending_review" : "applied",
        closed_at: toy.AT,
        instructed_at: toy.AT,
        applied_at: review ? null : toy.AT,
        graph_version_after: review ? null : 4,
        review: {
          required: review,
          reasons: review ? ["introduces_contradiction"] : [],
          mode: review ? null : "auto",
          decided_by: null,
          decided_at: null,
          comment: null,
        },
      };
      return s.summary;
    },
    get_submission: (a) => {
      if (a.submission_id === toy.reviewSubmission.id) return { ...toy.reviewSubmission, diff: null };
      return { ...get(a.submission_id).summary, diff: null };
    },
    list_submissions: (a) => {
      const items = [toy.reviewSubmission, ...[...submissions.values()].map((s) => s.summary)].filter(
        (s) =>
          (a.graph_id === undefined || s.graph_id === a.graph_id) && (a.status === undefined || s.status === a.status),
      );
      return { items, next_cursor: null };
    },
  };
}

async function body(req: IncomingMessage): Promise<string> {
  const parts: Buffer[] = [];
  for await (const p of req) parts.push(p as Buffer);
  return Buffer.concat(parts).toString("utf8");
}

function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(value));
}

function httpError(res: ServerResponse, status: number, code: ErrorCode, message: string, hint = ""): void {
  json(res, status, { error: { code, message, hint: hint || (HINTS[code] ?? "") } });
}

const LOGO =
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#00828E"/></svg>';

export async function startFakeMcp(opts: FakeMcpOptions = {}): Promise<FakeMcp> {
  const key = opts.key ?? FAKE_KEY;
  const size = opts.pageSize ?? LIMITS.pageMax;
  const branding =
    opts.branding === undefined ? { client_name: "Toy Client", accent: "#00828E", logo: true } : opts.branding;
  const calls: FakeMcp["calls"] = [];
  const requests: FakeMcp["requests"] = [];
  const submissions: FakeMcp["submissions"] = new Map();
  const health = {
    status: 200,
    body: {
      ok: true,
      neo4j: true,
      queue_length: 0,
      catalog: ["process@1.0.0", "workshop@1.0.0"],
      version: "0.7.0",
    } as Record<string, unknown>,
  };
  const tools: Record<string, Handler> = { ...readTools(size), ...writeTools(submissions), ...opts.tools };

  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const authorization = req.headers.authorization;
    if (url.pathname !== "/mcp")
      requests.push({ method: req.method ?? "GET", url: `${url.pathname}${url.search}`, authorization });
    if (url.pathname === "/health") return json(res, health.status, health.body);
    if (url.pathname === "/app/branding") {
      if (branding === null) return httpError(res, 404, "NOT_FOUND", "no branding");
      return json(res, 200, {
        client_name: branding.client_name,
        accent: branding.accent,
        logo_url: branding.logo ? "/app/branding/logo" : null,
      });
    }
    if (url.pathname === "/app/branding/logo") {
      res.writeHead(200, { "content-type": "image/svg+xml" });
      return res.end(LOGO);
    }
    if (url.pathname === "/app/source") {
      if (authorization !== `Bearer ${key}`)
        return httpError(res, 401, "UNAUTHENTICATED", "unknown or missing API key");
      if (opts.sourceRoot === false) {
        return httpError(
          res,
          404,
          "NOT_FOUND",
          "code excerpts are not configured on this hub",
          "Set KANOPAI_SOURCE_ROOT.",
        );
      }
      const file = url.searchParams.get("file") ?? "";
      const lines = toy.SOURCES[file];
      if (lines === undefined)
        return httpError(res, 404, "NOT_FOUND", `"${file}" is not a file node of a technical graph`);
      const from = Number(url.searchParams.get("from") ?? 1);
      const to = Math.min(Number(url.searchParams.get("to") ?? from + 59), from + 59, lines.length);
      return json(res, 200, { file, from, to, lines: lines.slice(from - 1, to) });
    }
    if (url.pathname !== "/mcp" && opts.http !== undefined) {
      if (authorization !== `Bearer ${key}`)
        return httpError(res, 401, "UNAUTHENTICATED", "unknown or missing API key");
      const text = await body(req);
      const answer = await opts.http({
        method: req.method ?? "GET",
        path: url.pathname,
        query: url.searchParams,
        body: text === "" ? undefined : JSON.parse(text),
      });
      if (answer !== undefined) {
        if (answer.text !== undefined) {
          res.writeHead(answer.status, { "content-type": answer.type ?? "text/plain" });
          return res.end(answer.text);
        }
        return json(res, answer.status, answer.body ?? {});
      }
    }
    if (url.pathname !== "/mcp") return httpError(res, 404, "NOT_FOUND", `no route for ${req.method} ${url.pathname}`);
    if (req.method !== "POST") return httpError(res, 405, "INVALID_ARGUMENT", `${req.method} is not supported on /mcp`);
    if (authorization !== `Bearer ${key}`) {
      return httpError(res, 401, "UNAUTHENTICATED", "unknown or missing API key", "Send Authorization: Bearer <key>.");
    }
    const message = JSON.parse(await body(req)) as { id?: number; method: string; params?: Record<string, unknown> };
    const reply = (result: unknown) => json(res, 200, { result, jsonrpc: "2.0", id: message.id });
    if (message.method !== "tools/call") {
      return json(res, 200, { jsonrpc: "2.0", id: message.id, error: { code: -32601, message: "Method not found" } });
    }
    const name = String(message.params?.name);
    const args = (message.params?.arguments ?? {}) as Record<string, unknown>;
    calls.push({ tool: name, args, authorization });
    const handler = tools[name];
    if (handler === undefined) {
      return reply({ content: [{ type: "text", text: `MCP error -32602: Tool ${name} not found` }], isError: true });
    }
    try {
      const out = await handler(args);
      return reply({ content: [{ type: "text", text: JSON.stringify(out) }], structuredContent: out });
    } catch (e) {
      if (!(e instanceof FakeToolError)) throw e;
      const error = {
        code: e.code,
        message: e.message,
        hint: HINTS[e.code] ?? `hint for ${e.code}`,
        details: e.details,
      };
      return reply({ content: [{ type: "text", text: JSON.stringify({ error }) }], isError: true });
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    calls,
    requests,
    health,
    submissions,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
