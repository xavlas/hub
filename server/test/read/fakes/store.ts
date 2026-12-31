// Stand-in for M3 store in M5 unit tests: runRead is routed to handlers registered by each test, and every
// call is recorded with its access mode so tests can assert that reads use the reader driver ("layer").
import { vi } from "vitest";
import type { SubmissionSummary } from "../../../src/contract/index.ts";
import type { Store, SubmissionRecord } from "../../../src/store/index.ts";

export interface RecordedQuery {
  mode: "kernel" | "layer";
  query: string;
  params: Record<string, unknown>;
}

export type Handler = (query: string, params: Record<string, unknown>) => Record<string, unknown>[] | undefined;

export const calls: RecordedQuery[] = [];
const handlers: Handler[] = [];

export function onQuery(handler: Handler): void {
  handlers.push(handler);
}

export function resetFakeStore(): void {
  calls.length = 0;
  handlers.length = 0;
  lastReplaceSubmission.mockReset();
  lastReplaceSubmission.mockResolvedValue(null);
  toSubmissionSummary.mockClear();
}

export const runRead = vi.fn(
  async (
    _s: Store,
    mode: "kernel" | "layer",
    query: string,
    params: Record<string, unknown> = {},
  ): Promise<Record<string, unknown>[]> => {
    calls.push({ mode, query, params });
    for (const h of handlers) {
      const rows = h(query, params);
      if (rows !== undefined) return rows;
    }
    return [];
  },
);

export const lastReplaceSubmission = vi.fn(
  async (_s: Store, _graphId: string, _anchors: readonly string[]): Promise<SubmissionRecord | null> => null,
);

export const toSubmissionSummary = vi.fn(
  (r: SubmissionRecord, queuePosition: number | null): SubmissionSummary =>
    ({ id: r.id, graph_id: r.graph_id, status: r.status, queue_position: queuePosition }) as SubmissionSummary,
);

export const fakeStore = { database: "neo4j" } as unknown as Store;

/** run_view's store executor; unit tests inject a fake ViewExecutor, so these only record that they were reached. */
export const explainLayer = vi.fn(async (_s: Store, query: string, _params: Record<string, unknown> = {}) => {
  calls.push({ mode: "layer", query: `EXPLAIN ${query}`, params: _params });
  return null;
});

export const runLayerBounded = vi.fn(
  async (_s: Store, query: string, params: Record<string, unknown>, _bounds: unknown) => {
    calls.push({ mode: "layer", query, params });
    return { columns: [], rows: [], more: false };
  },
);
