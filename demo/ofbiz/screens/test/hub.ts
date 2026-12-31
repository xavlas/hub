// A fake hub for the CLI tests: the toy's technical graph served through get_graph, get_element and traverse as the MCP
// serves them, the anchors, and a submission that settles. Follows producers/web-ui/test/toy-hub.ts.
import type { DeltaItem, SubmissionHeader, SubmissionStatus } from "@kanopai/server/contract";
import { FakeToolError, type Handler } from "./fake-mcp.ts";
import { diff, summary } from "./summaries.ts";
import { TECHNICAL_GRAPH, technicalFiles } from "./toy.ts";

export interface HubState {
  headers: SubmissionHeader[];
  appended: DeltaItem[];
}

export function hub(
  root: string,
  opts: { graphs?: string[]; anchors?: string[]; final?: SubmissionStatus; siblings?: Record<string, string[]> } = {},
): { state: HubState; handlers: Record<string, Handler> } {
  const graphs = new Set(opts.graphs ?? [TECHNICAL_GRAPH]);
  const anchors = new Set(opts.anchors ?? ["application:ofbiz-toy", "repository:ofbiz"]);
  const files = technicalFiles(root);
  const state: HubState = { headers: [], appended: [] };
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
      return { id: a.graph_id, state: "active" };
    },
    list_graphs: () => ({
      items: Object.keys(opts.siblings ?? {}).map((id) => ({ id, state: "active" })),
      next_cursor: null,
      applying_graphs: [],
    }),
    get_element: (a) => {
      const ref = a.ref as { key?: string; anchor?: string; graph?: string };
      if (ref.graph !== undefined && opts.siblings?.[ref.graph] !== undefined) {
        if (!opts.siblings[ref.graph]?.includes(ref.key as string))
          throw new FakeToolError("NOT_FOUND", `no node ${ref.key}`);
        return element(ref.key as string, "template");
      }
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
