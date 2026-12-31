// A fake hub for the CLI tests of the field producers: the toy's technical graph served through get_graph,
// get_element, traverse and find_elements as the MCP serves them, the anchors, and a submission that settles.
import type { DeltaItem, SubmissionHeader, SubmissionStatus } from "@kanopai/server/contract";
import { FakeToolError, type Handler } from "./fake-mcp.ts";
import { diff, summary } from "./summaries.ts";
import { TOY_TECHNICAL_GRAPH, toyTechnicalFiles } from "./toy-technical.ts";

export interface ToyHubState {
  headers: SubmissionHeader[];
  appended: DeltaItem[];
}

export function toyHub(
  opts: {
    graphs?: string[];
    anchors?: string[];
    final?: SubmissionStatus;
    graphOf?: string;
    /** The version of an existing web_ui/toyapp graph (get_graph answers its ontology); none: not created yet. */
    webUiVersion?: string;
  } = {},
): { state: ToyHubState; handlers: Record<string, Handler> } {
  const graphs = new Set(opts.graphs ?? [TOY_TECHNICAL_GRAPH]);
  if (opts.webUiVersion) graphs.add("web_ui/toyapp");
  const anchors = new Set(opts.anchors ?? ["application:toyapp", "repository:toyapp"]);
  const files = toyTechnicalFiles();
  const state: ToyHubState = { headers: [], appended: [] };
  const final = opts.final ?? "applied";
  const element = (key: string, type: string, attributes: Record<string, unknown> = {}) => ({
    natural_key: key,
    type,
    kind: "node",
    status: "asserted",
    attributes,
    retired: false,
  });
  const symbolsOf = (key: string) => {
    for (const f of Object.values(files)) {
      const s = f.symbols.find((x) => x.key === key);
      if (s) return s;
    }
    return null;
  };
  const view = (s: {
    key: string;
    type: string;
    name: string;
    qualifiedName: string;
    startLine: number;
    endLine: number;
  }) =>
    element(s.key, s.type, {
      name: s.name,
      qualified_name: s.qualifiedName,
      start_line: s.startLine,
      end_line: s.endLine,
    });
  const handlers: Record<string, Handler> = {
    get_graph: (a) => {
      if (!graphs.has(a.graph_id as string)) throw new FakeToolError("NOT_FOUND", `no graph ${a.graph_id}`);
      if (a.graph_id === "web_ui/toyapp")
        return { id: a.graph_id, state: "active", ontology: "web_ui", ontology_version: opts.webUiVersion };
      return { id: a.graph_id, state: "active" };
    },
    get_element: (a) => {
      const ref = a.ref as { key?: string; anchor?: string };
      if (ref.anchor) {
        if (!anchors.has(ref.anchor)) throw new FakeToolError("NOT_FOUND", `no anchor ${ref.anchor}`);
        return { natural_key: ref.anchor, retired: false, kind: "node" };
      }
      const key = ref.key as string;
      if (key.startsWith("file:") && files[key.slice("file:".length)]) return element(key, "file");
      const s = symbolsOf(key);
      if (!s) throw new FakeToolError("NOT_FOUND", `no node ${key}`);
      return view(s);
    },
    traverse: (a) => {
      const key = (a.start as { key: string }).key;
      const f = files[key.slice("file:".length)];
      if (!f) throw new FakeToolError("NOT_FOUND", `no node ${key}`);
      return {
        start: element(key, "file"),
        nodes: f.symbols.map(view),
        links: [],
        frontier: [],
        truncated: false,
        applying_graphs: [],
      };
    },
    find_elements: (a) => {
      const prefix = (a.natural_key_prefix as string | undefined) ?? "";
      const items = Object.values(files)
        .flatMap((f) => f.symbols)
        .filter((s) => (a.type === undefined || s.type === a.type) && s.key.startsWith(prefix))
        .map(view);
      return { items, next_cursor: null, applying_graphs: [] };
    },
    find_anchors: (a) => ({
      items: [...anchors]
        .filter((x) => x.startsWith(`${a.anchor_type}:`))
        .map((natural_key) => ({ natural_key, retired: false })),
      next_cursor: null,
      applying_graphs: [],
    }),
    submission_open: (a) => {
      state.headers.push(a.header as SubmissionHeader);
      return {
        submission_id: "s-1",
        limits: { append_items: 5000, append_bytes: 8 * 1024 * 1024, submission_items: 2_000_000 },
      };
    },
    submission_append: (a) => {
      const items = a.items as DeltaItem[];
      state.appended.push(...items);
      return {
        seq: a.seq,
        accepted: items.length,
        total_items: state.appended.length,
        errors: [],
        error_count: 0,
        warnings: [],
        warning_count: 0,
      };
    },
    submission_close: () => summary("instructing", { item_count: state.appended.length }),
    get_submission: () => ({
      ...summary(final, {
        ...(opts.graphOf ? { graph_id: opts.graphOf } : {}),
        item_count: state.appended.length,
        graph_version_after: final === "applied" ? 1 : null,
        review:
          final === "pending_review"
            ? {
                required: true,
                reasons: ["breaks_elsewhere"],
                mode: null,
                decided_by: null,
                decided_at: null,
                comment: null,
              }
            : { required: false, reasons: [], mode: "auto", decided_by: null, decided_at: null, comment: null },
      }),
      diff: diff(),
    }),
  };
  return { state, handlers };
}
