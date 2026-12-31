// closeSession through an in-memory MCP call (what the browser passes instead of the CLI's SDK client): the batch in
// order, the stop at a pending_review, the resume rules after the steward's decision, the dry run, the reads of the
// re-asked questions and of the evidence an arbitration overrules; and the package source imports nothing of Node.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type {
  DeltaItem,
  EvidenceSpec,
  SubmissionHeader,
  SubmissionStatus,
  ToolInputs,
  ToolName,
} from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { closeSession } from "../src/close.ts";
import type { Session } from "../src/session.ts";
import type { McpCall } from "../src/submit.ts";
import { kindsSession, sampleSession } from "./sample.ts";

const NOW = "2026-10-15T16:00:00.000Z";
const WS = "workshop/toyapp";
const options = { citeSubmission: null, noEvidence: false, onBehalfOf: "operator" };
const settings = { pollSeconds: 0.001, timeoutSeconds: 5 };

type Handler = (a: Record<string, unknown>) => unknown;

/** A hub in memory: applies everything, holds a contradiction for review; `decide` plays the steward. */
function memoryHub(reads: Record<string, Handler> = {}) {
  const subs = new Map<string, { header: SubmissionHeader; items: DeltaItem[]; status: SubmissionStatus }>();
  const calls: string[] = [];
  const args: { tool: string; args: Record<string, unknown> }[] = [];
  const valid = {
    valid: true,
    errors: [],
    warnings: [],
    unknown_anchors: [],
    endpoint_resolution: [],
    evidence_resolution: [],
  };
  const summary = (id: string) => {
    const s = subs.get(id);
    if (!s) throw Object.assign(new Error("unknown submission"), { code: "NOT_FOUND" });
    return {
      id,
      status: s.status,
      graph_id: s.header.graph,
      review: { reasons: s.status === "pending_review" ? ["introduces_contradiction"] : [] },
    };
  };
  const handlers: Record<string, (a: Record<string, unknown>) => unknown> = {
    // The element graphs exist in 1.0.0; the workshop graph does not exist yet (it starts at WORKSHOP_ONTOLOGY).
    get_graph: (a) => {
      const ontology = String(a.graph_id).split("/")[0];
      if (ontology === "workshop") throw Object.assign(new Error(`no graph ${a.graph_id}`), { code: "NOT_FOUND" });
      return { id: a.graph_id, ontology, ontology_version: "1.0.0" };
    },
    validate_delta: () => valid,
    submission_open: (a) => {
      const id = `s-${subs.size + 1}`;
      subs.set(id, { header: a.header as SubmissionHeader, items: [], status: "open" as SubmissionStatus });
      return {
        submission_id: id,
        limits: { append_items: 5000, append_bytes: 8 * 1024 * 1024, submission_items: 1e6 },
      };
    },
    submission_append: (a) => {
      const s = subs.get(String(a.submission_id));
      s?.items.push(...(a.items as DeltaItem[]));
      return { total_items: s?.items.length ?? 0, error_count: 0, errors: [] };
    },
    submission_close: (a) => {
      const s = subs.get(String(a.submission_id));
      if (s)
        s.status = s.items.some((i) => i.op === "upsert_link" && i.type === "contradicts")
          ? "pending_review"
          : "applied";
      return summary(String(a.submission_id));
    },
    get_submission: (a) => ({ ...summary(String(a.submission_id)), diff: null }),
    ...reads,
  };
  const call = (async (tool: ToolName, a: ToolInputs[ToolName]) => {
    calls.push(tool);
    args.push({ tool, args: a as Record<string, unknown> });
    const h = handlers[tool];
    if (!h) throw new Error(`unexpected ${tool}`);
    return h(a as Record<string, unknown>);
  }) as McpCall;
  const decide = (id: string, status: SubmissionStatus) => {
    const s = subs.get(id);
    if (s) s.status = status;
  };
  const graphs = () => [...subs.values()].map((s) => s.header.graph);
  const sent = (graph: string) => [...subs.values()].find((s) => s.header.graph === graph)?.items ?? [];
  return { call, calls, args, decide, graphs, sent };
}

describe("closeSession", () => {
  it("stops at the pending_review of a no, waits, then sends the evidence once approved and closes", async () => {
    const hub = memoryHub();
    const s = sampleSession();
    const saved: Session[] = [];
    const save = (x: Session) => void saved.push(structuredClone(x));
    expect(await closeSession(s, hub.call, { options, settings, now: () => NOW }, { save })).toBe("pending_review");
    expect(hub.graphs()).toEqual(["workshop/toyapp"]);
    expect(s.batch).toEqual([
      {
        graph: "workshop/toyapp",
        submission_id: "s-1",
        status: "pending_review",
        review_reasons: ["introduces_contradiction"],
      },
    ]);
    expect(saved.at(-1)?.batch).toEqual(s.batch);
    expect(s.state).toBe("open");

    expect(await closeSession(s, hub.call, { options, settings }, { save })).toBe("pending_review");
    expect(hub.graphs()).toEqual(["workshop/toyapp"]);

    hub.decide("s-1", "applied");
    expect(await closeSession(s, hub.call, { options, settings, now: () => NOW }, { save })).toBe("closed");
    expect(hub.graphs()).toEqual(["workshop/toyapp", "functional/toyapp", "process/toyapp"]);
    expect(s.batch.map((b) => [b.graph, b.submission_id, b.status])).toEqual([
      ["workshop/toyapp", "s-1", "applied"],
      ["functional/toyapp", "s-2", "applied"],
      ["process/toyapp", "s-3", "applied"],
    ]);
    expect([s.state, s.closed_at]).toEqual(["closed", NOW]);
    expect(saved.at(-1)?.state).toBe("closed");
    expect(await closeSession(s, hub.call, { options, settings })).toBe("already_closed");
  });

  it("waits for a submission approved a moment ago (still applying) instead of sending it again", async () => {
    const hub = memoryHub();
    const s = sampleSession();
    await closeSession(s, hub.call, { options, settings });
    hub.decide("s-1", "applying");
    let polls = 0;
    const call = (async (tool: ToolName, a: ToolInputs[ToolName]) => {
      if (tool === "get_submission" && ++polls === 2) hub.decide("s-1", "applied");
      return hub.call(tool, a);
    }) as McpCall;
    expect(await closeSession(s, call, { options, settings, now: () => NOW })).toBe("closed");
    expect(hub.graphs()).toEqual(["workshop/toyapp", "functional/toyapp", "process/toyapp"]);
    expect(s.batch.map((b) => [b.graph, b.submission_id, b.status])).toEqual([
      ["workshop/toyapp", "s-1", "applied"],
      ["functional/toyapp", "s-2", "applied"],
      ["process/toyapp", "s-3", "applied"],
    ]);
  });

  it("sends the workshop submission again after a rejection", async () => {
    const hub = memoryHub();
    const s = sampleSession();
    await closeSession(s, hub.call, { options, settings });
    hub.decide("s-1", "rejected");
    expect(await closeSession(s, hub.call, { options, settings })).toBe("pending_review");
    expect(s.batch.map((b) => [b.graph, b.submission_id, b.status])).toEqual([
      ["workshop/toyapp", "s-2", "pending_review"],
    ]);
  });

  it("writes a new workshop graph in WORKSHOP_ONTOLOGY and an existing one in its own version", async () => {
    const fresh = memoryHub();
    await closeSession(sampleSession(), fresh.call, { options, settings });
    const header = (hub: typeof fresh) =>
      hub.args.find((x) => x.tool === "submission_open" && (x.args.header as SubmissionHeader).graph === WS)?.args
        .header as SubmissionHeader | undefined;
    expect(header(fresh)?.ontology).toBe("workshop@1.1.0");
    const old = memoryHub({
      get_graph: (a) => ({ id: a.graph_id, ontology: String(a.graph_id).split("/")[0], ontology_version: "1.0.0" }),
    });
    await closeSession(sampleSession(), old.call, { options, settings });
    expect(header(old)?.ontology).toBe("workshop@1.0.0");
    const down = memoryHub({
      get_graph: () => {
        throw Object.assign(new Error("hub down"), { code: "INTERNAL" });
      },
    });
    await expect(closeSession(sampleSession(), down.call, { options, settings })).rejects.toThrow("hub down");
  });

  it("validates the whole batch and submits nothing in a dry run", async () => {
    const hub = memoryHub();
    const s = sampleSession();
    expect(await closeSession(s, hub.call, { options, settings, dryRun: true })).toBe("valid");
    expect(hub.calls.filter((c) => c === "validate_delta")).toHaveLength(3);
    expect(hub.graphs()).toEqual([]);
    expect([s.state, s.batch]).toEqual(["open", []]);
  });

  it("reads the re-asked question nodes and the evidence an arbitration overrules, then sends them", async () => {
    const old = (qid: string) => `question:toyapp-2026-10-14-1/${qid}`;
    const task = (t: string) => `task:settle-toy-order/${t}`;
    const hub = memoryHub({
      get_element: (a) => {
        const key = (a.ref as { key: string }).key;
        if (key !== old("q3")) throw Object.assign(new Error(`no element ${key}`), { code: "NOT_FOUND" });
        return {
          id: "n-old-q3",
          kind: "node",
          type: "question",
          natural_key: key,
          retired: false,
          attributes: { session: "toyapp-2026-10-14-1", question_id: "q3", text: "Old?", nature: "question_to_ask" },
        };
      },
      // two pages: code and a human on the first, a document on the second
      get_evidence: (a) => {
        const key = (a.ref as { key: string }).key;
        const first = a.cursor === undefined;
        return {
          supports: first ? [{ id: `${key}#code`, family: "code" }] : [{ id: `${key}#document`, family: "document" }],
          contradicts: first ? [{ id: `${key}#human`, family: "human" }] : [],
          overruled: [],
          next_cursor: first ? "2" : null,
        };
      },
    });
    const s = kindsSession();
    expect(await closeSession(s, hub.call, { options, settings })).toBe("closed");
    expect(hub.args.filter((x) => x.tool === "get_element").map((x) => x.args.ref)).toEqual([
      { key: old("q3"), graph: "workshop/toyapp" },
      { key: old("q5"), graph: "workshop/toyapp" },
    ]);
    expect(
      hub.args
        .filter((x) => x.tool === "get_evidence")
        .map((x) => [(x.args.ref as { key: string }).key, x.args.cursor ?? null]),
    ).toEqual([
      [task("pay"), null],
      [task("pay"), "2"],
      [task("check"), null],
      [task("check"), "2"],
    ]);
    const workshop = hub.sent("workshop/toyapp");
    expect(workshop.flatMap((i) => (i.op === "upsert_node" && i.key === old("q3") ? [i.attributes] : []))).toEqual([
      {
        session: "toyapp-2026-10-14-1",
        question_id: "q3",
        text: "Old?",
        nature: "question_to_ask",
        state: "answered",
        reason: "répondue en séance toyapp-2026-10-15-1",
      },
    ]);
    // the hub no longer holds q5: nothing of it is written
    expect(workshop.some((i) => "key" in i && i.key === old("q5"))).toBe(false);
    expect(
      hub.sent("process/toyapp").flatMap((i) => {
        if (i.op !== "add_evidence") return [];
        const e = i.evidence[0] as EvidenceSpec;
        return [[(i.ref as { key: string }).key, e.polarity, e.overrules ?? null]];
      }),
    ).toEqual([
      [task("archive"), "supports", null],
      [task("pay"), "supports", [`${task("pay")}#human`]],
      [task("check"), "contradicts", [`${task("check")}#code`, `${task("check")}#document`]],
      [task("book"), "supports", null],
    ]);

    // no evidence deposited: nothing to overrule, nothing read for it
    const quiet = memoryHub({ get_element: () => ({ kind: "node", retired: true }) });
    await closeSession(kindsSession(), quiet.call, { options: { ...options, noEvidence: true }, settings });
    expect(quiet.calls.includes("get_evidence")).toBe(false);
  });
});

describe("package source", () => {
  it("imports nothing of Node (the browser runs it)", () => {
    const dir = fileURLToPath(new URL("../src/", import.meta.url));
    for (const f of readdirSync(dir)) {
      const text = readFileSync(`${dir}${f}`, "utf8");
      expect(text, f).not.toMatch(/from "node:|\bBuffer\b|\bprocess\./);
    }
  });
});
