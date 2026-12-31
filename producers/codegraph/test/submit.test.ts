import type { DeltaItem, SubmissionHeader, ToolInputs, ToolName, ToolOutputs } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { type McpCallClient, ToolCallError } from "../src/client.ts";
import { chunks, diffSummary, SETTLED, submitStreamWith, waitForSubmission } from "../src/submit.ts";
import { diff, summary } from "./summaries.ts";

const header: SubmissionHeader = { graph: "technical/pilot", ontology: "technical@1.0.0", title: "t" };

function node(i: number, extra = ""): DeltaItem {
  return { op: "upsert_node", key: `file:f${i}${extra}`, type: "file", evidence: [{ ref: "run" }] };
}

type Script = { [N in ToolName]?: (args: ToolInputs[N], n: number) => ToolOutputs[N] | Promise<ToolOutputs[N]> };

function fakeClient(script: Script): McpCallClient & { calls: { tool: ToolName; args: unknown }[] } {
  const calls: { tool: ToolName; args: unknown }[] = [];
  const counts = new Map<ToolName, number>();
  return {
    calls,
    async call<N extends ToolName>(tool: N, args: ToolInputs[N]): Promise<ToolOutputs[N]> {
      calls.push({ tool, args: structuredClone(args) });
      const n = (counts.get(tool) ?? 0) + 1;
      counts.set(tool, n);
      const f = script[tool] as ((a: ToolInputs[N], n: number) => ToolOutputs[N]) | undefined;
      if (!f) throw new Error(`unexpected call ${tool}`);
      return f(args, n);
    },
    async close() {},
  };
}

const opened = (appendItems = 5000, appendBytes = 8 * 1024 * 1024) => ({
  submission_id: "s-1",
  limits: { append_items: appendItems, append_bytes: appendBytes, submission_items: 2_000_000 },
});

function appendOk(args: ToolInputs["submission_append"], totals: { n: number }): ToolOutputs["submission_append"] {
  totals.n += args.items.length;
  return {
    seq: args.seq,
    accepted: args.items.length,
    total_items: totals.n,
    errors: [],
    error_count: 0,
    warnings: [],
    warning_count: 0,
  };
}

describe("chunks", () => {
  it("cuts by item count and by serialized size, and refuses an item larger than an append", () => {
    const items = Array.from({ length: 7 }, (_, i) => node(i));
    expect([...chunks(items, 3, 1_000_000)].map((c) => c.length)).toEqual([3, 3, 1]);
    const size = Buffer.byteLength(JSON.stringify(node(0))) + 1;
    expect([...chunks(items, 100, 2 + size * 2)].map((c) => c.length)).toEqual([2, 2, 2, 1]);
    expect(() => [...chunks([node(0, "x".repeat(500))], 10, 100)]).toThrow(/more than an append accepts/);
    expect([...chunks([], 10, 100)]).toEqual([]);
  });
});

describe("submitStream", () => {
  it("opens, appends chunks with consecutive seq, then closes", async () => {
    const totals = { n: 0 };
    const client = fakeClient({
      submission_open: () => opened(4),
      submission_append: (a) => appendOk(a, totals),
      submission_close: () => summary("instructing", { item_count: totals.n, queue_position: 0 }),
    });
    const logs: string[] = [];
    const items = Array.from({ length: 10 }, (_, i) => node(i));
    const closed = await submitStreamWith(client, header, items, 5000, (m) => logs.push(m), 1);
    expect(closed.status).toBe("instructing");
    expect(client.calls.map((c) => c.tool)).toEqual([
      "submission_open",
      "submission_append",
      "submission_append",
      "submission_append",
      "submission_close",
    ]);
    const appends = client.calls
      .filter((c) => c.tool === "submission_append")
      .map((c) => c.args as ToolInputs["submission_append"]);
    expect(appends.map((a) => [a.seq, a.items.length])).toEqual([
      [0, 4],
      [1, 4],
      [2, 2],
    ]);
    expect(appends.flatMap((a) => a.items)).toEqual(items);
    expect(client.calls[0]?.args).toEqual({ header });
    expect(logs.at(-1)).toContain("closed: instructing");
  });

  it("retries a failed append with the same seq and the same items", async () => {
    const totals = { n: 0 };
    const client = fakeClient({
      submission_open: () => opened(),
      submission_append: (a, n) => {
        if (n <= 2) throw new TypeError("fetch failed");
        return appendOk(a, totals);
      },
      submission_close: () => summary("instructing"),
    });
    const logs: string[] = [];
    await submitStreamWith(client, header, [node(1), node(2)], 5000, (m) => logs.push(m), 1);
    const appends = client.calls.filter((c) => c.tool === "submission_append");
    expect(appends).toHaveLength(3);
    expect(new Set(appends.map((c) => JSON.stringify(c.args))).size).toBe(1);
    expect(logs.filter((l) => l.includes("retry"))).toHaveLength(2);
  });

  it("does not retry a tool error, and gives up after five network failures", async () => {
    const conflict = fakeClient({
      submission_open: () => opened(),
      submission_append: () => {
        throw new ToolCallError("submission_append", { code: "CONFLICT", message: "other content", hint: "h" });
      },
    });
    await expect(submitStreamWith(conflict, header, [node(1)], 10, () => {}, 1)).rejects.toThrow(/CONFLICT/);
    expect(conflict.calls.filter((c) => c.tool === "submission_append")).toHaveLength(1);
    const down = fakeClient({
      submission_open: () => opened(),
      submission_append: () => {
        throw new TypeError("fetch failed");
      },
    });
    await expect(submitStreamWith(down, header, [node(1)], 10, () => {}, 1)).rejects.toThrow(/fetch failed/);
    expect(down.calls.filter((c) => c.tool === "submission_append")).toHaveLength(5);
  });

  it("retries a close lost on the network and accepts that the first one went through", async () => {
    const totals = { n: 0 };
    const client = fakeClient({
      submission_open: () => opened(),
      submission_append: (a) => appendOk(a, totals),
      submission_close: (_a, n) => {
        if (n === 1) throw new TypeError("socket hang up");
        throw new ToolCallError("submission_close", { code: "INVALID_STATE", message: "not open", hint: "h" });
      },
      get_submission: () => ({ ...summary("instructing", { item_count: 1 }), diff: null }),
    });
    const closed = await submitStreamWith(client, header, [node(1)], 10, () => {}, 1);
    expect(closed).toEqual(summary("instructing", { item_count: 1 }));
    expect(client.calls.map((c) => c.tool)).toEqual([
      "submission_open",
      "submission_append",
      "submission_close",
      "submission_close",
      "get_submission",
    ]);
  });

  it("honours the server's limits and logs validation errors", async () => {
    const totals = { n: 0 };
    const client = fakeClient({
      submission_open: () => opened(2),
      submission_append: (a) => ({
        ...appendOk(a, totals),
        errors: [
          {
            seq: a.seq,
            index: 0,
            key: "file:f0",
            code: "unknown_type",
            path: "type",
            message: "no type",
            hint: "see get_ontology",
          },
        ],
        error_count: 1,
      }),
      submission_close: () => summary("instructing"),
    });
    const logs: string[] = [];
    await submitStreamWith(client, header, [node(0), node(1), node(2)], 5000, (m) => logs.push(m), 1);
    expect(client.calls.filter((c) => c.tool === "submission_append")).toHaveLength(2);
    expect(logs.filter((l) => l.startsWith("validation error: seq 0 item 0 file:f0: unknown_type"))).toHaveLength(1);
    expect(logs.some((l) => l.includes("2 errors"))).toBe(true);
  });
});

describe("waitForSubmission", () => {
  it("polls until a settled status and tolerates transient failures", async () => {
    const client = fakeClient({
      get_submission: (_a, n) => {
        if (n === 2) throw new TypeError("fetch failed");
        return { ...summary(n < 4 ? "instructing" : "applied"), diff: null };
      },
    });
    const said: string[] = [];
    const s = await waitForSubmission(client, "s-1", 5, 0.01, (m) => said.push(m));
    expect(s.status).toBe("applied");
    expect(client.calls).toHaveLength(4);
    expect(said[0]).toMatch(/^the hub does not answer \(fetch failed\): is it stopped\? "kanopai start"/);
    expect(said[1]).toBe("the hub answers again: still waiting for s-1");
  });

  it("stops on pending_review and fails after the timeout", async () => {
    const pending = fakeClient({ get_submission: () => ({ ...summary("pending_review"), diff: null }) });
    expect((await waitForSubmission(pending, "s-1", 5, 0.01)).status).toBe("pending_review");
    const slow = fakeClient({ get_submission: () => ({ ...summary("applying"), diff: null }) });
    await expect(waitForSubmission(slow, "s-1", 0.05, 0.01)).rejects.toThrow(/did not settle within 0.05 s/);
    expect([...SETTLED].sort()).toEqual(["applied", "failed", "invalid", "pending_review", "rejected", "withdrawn"]);
  });
});

describe("diffSummary", () => {
  it("prints the status, review, totals, breaks elsewhere and link states", () => {
    const lines = diffSummary({
      ...summary("applied", {
        graph_version_after: 1,
        review: { required: false, reasons: [], mode: "auto", decided_by: null, decided_at: null, comment: null },
      }),
      diff: diff(),
    });
    expect(lines[0]).toBe("submission s-1 applied (graph technical/pilot version 1)");
    expect(lines).toContain("review: not required, mode auto");
    expect(lines).toContain("gaps by reason: external_dependency 3");
    expect(lines).toContain("link states elsewhere: examined 0, intact 0, derived 0, orphaned 0");
    expect(lines).toContain("breaks elsewhere: 0; removes other contributors: 0");
    expect(lines).toContain("completeness symbols_are_contained: 0 violations");
  });

  it("prints the review reasons and counts of a submission without diff", () => {
    const lines = diffSummary({
      ...summary("pending_review", {
        item_count: 3,
        review: {
          required: true,
          reasons: ["breaks_elsewhere"],
          mode: null,
          decided_by: null,
          decided_at: null,
          comment: null,
        },
      }),
      diff: null,
    });
    expect(lines).toEqual([
      "submission s-1 pending_review (graph technical/pilot)",
      "review: required (breaks_elsewhere)",
      "items 3, errors 0, warnings 0",
    ]);
  });
});
