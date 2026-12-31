// runCli end to end against a fake MCP server over HTTP (the real SDK client): the local commands write the session
// file, close sends the batch in order with the person key (workshop first, then one evidence submission per graph),
// stops at the first failure or at a submission waiting for review and resumes there, and returns the exit codes of
// producers/process; notes lists the open notes for the agents and handle closes one with the consultant's key.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type {
  DeltaItem,
  ElementView,
  SubmissionHeader,
  SubmissionStatus,
  ValidationReport,
} from "@kanopai/server/contract";
import type { Session } from "@kanopai/workshop-session";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  APP,
  CHECK,
  fieldSession,
  IMPACT,
  SID,
  sampleSession,
  TEMPLATE,
} from "../../../packages/workshop-session/test/sample.ts";
import { allows, crossGraphLinks, errorsOf } from "../../../packages/workshop-session/test/validate.ts";
import { type FakeMcp, FakeToolError, startFakeMcp } from "../../functional/test/fake-mcp.ts";
import { diff, summary } from "../../functional/test/summaries.ts";
import { runCli } from "../src/cli.ts";
import { loadSession, saveSession } from "../src/files.ts";

const PERSON_KEY = "dev-operator-key";
const READER_KEY = "dev-reader-key";

let runs: string;
let fake: FakeMcp | null = null;
let out: string[];

beforeEach(() => {
  runs = mkdtempSync(join(tmpdir(), "kanopai-workshop-cli-"));
  out = [];
  vi.spyOn(console, "log").mockImplementation((m: unknown) => void out.push(String(m)));
  vi.spyOn(console, "error").mockImplementation((m: unknown) => void out.push(`ERR ${String(m)}`));
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fake?.close();
  fake = null;
  rmSync(runs, { recursive: true, force: true });
});

const env = (extra: Record<string, string> = {}) => ({
  KANOPAI_MCP_URL: fake?.url ?? "http://127.0.0.1:9/mcp",
  POLL_SECONDS: "0.01",
  RUNS_DIR: runs,
  ...extra,
});

const valid = (): ValidationReport => ({
  valid: true,
  errors: [],
  warnings: [],
  unknown_anchors: [],
  endpoint_resolution: [],
  evidence_resolution: [],
});

interface Hub {
  sent: { header: SubmissionHeader; items: DeltaItem[] }[];
}

/**
 * A hub that applies everything, holds a no for review, and can refuse one graph as invalid or failed. The element
 * graphs exist in 1.0.0; the workshop graph exists only in the version `workshop` gives (else it is created by the
 * first session, in WORKSHOP_ONTOLOGY).
 */
async function hub(
  key: string,
  opts: {
    invalid?: string;
    failed?: string;
    notes?: ElementView[];
    decided?: Record<string, SubmissionStatus>;
    workshop?: string;
  } = {},
): Promise<Hub> {
  const state: Hub = { sent: [] };
  const byId = new Map<string, { header: SubmissionHeader; items: DeltaItem[] }>();
  const statusOf = (s: { header: SubmissionHeader; items: DeltaItem[] }) =>
    s.header.graph === opts.failed
      ? "failed"
      : s.items.some((i) => i.op === "upsert_link" && i.type === "contradicts")
        ? "pending_review"
        : "applied";
  fake = await startFakeMcp(key, {
    get_graph: (a) => {
      const ontology = String(a.graph_id).split("/")[0];
      if (ontology !== "workshop") return { id: a.graph_id, ontology, ontology_version: "1.0.0" };
      if (opts.workshop === undefined) throw new FakeToolError("NOT_FOUND", `no graph ${String(a.graph_id)}`);
      return { id: a.graph_id, ontology, ontology_version: opts.workshop };
    },
    validate_delta: (a) =>
      (a.header as SubmissionHeader).graph === opts.invalid
        ? {
            ...valid(),
            valid: false,
            errors: [{ seq: null, index: 0, key: null, code: "unknown_type", path: "type", message: "bad", hint: "h" }],
          }
        : valid(),
    submission_open: (a) => {
      const id = `s-${state.sent.length + 1}`;
      const s = { header: a.header as SubmissionHeader, items: [] as DeltaItem[] };
      state.sent.push(s);
      byId.set(id, s);
      return {
        submission_id: id,
        limits: { append_items: 5000, append_bytes: 8 * 1024 * 1024, submission_items: 2_000_000 },
      };
    },
    submission_append: (a) => {
      const s = byId.get(String(a.submission_id));
      s?.items.push(...(a.items as DeltaItem[]));
      return {
        seq: a.seq,
        accepted: 1,
        total_items: s?.items.length ?? 0,
        errors: [],
        error_count: 0,
        warnings: [],
        warning_count: 0,
      };
    },
    submission_close: (a) => summary("instructing", { id: String(a.submission_id) }),
    get_submission: (a) => {
      const s = byId.get(String(a.submission_id));
      // `decided` answers for a submission of an earlier hub instance, as the steward's decision would.
      const decided = opts.decided?.[String(a.submission_id)];
      if (!s && decided === undefined) throw new Error("unknown submission");
      const status = s ? statusOf(s) : (decided as SubmissionStatus);
      return {
        ...summary(status, {
          id: String(a.submission_id),
          graph_id: s?.header.graph ?? "workshop/toyapp",
          diff_hash: "h",
        }),
        review: {
          required: status === "pending_review",
          reasons: status === "pending_review" ? ["introduces_contradiction"] : [],
          mode: null,
          decided_by: null,
          decided_at: null,
          comment: null,
        },
        diff: diff(),
      };
    },
    find_elements: (a) => {
      const all = (opts.notes ?? []).filter(
        (n) =>
          (a.attributes === undefined || n.attributes.state === (a.attributes as { state: string }).state) &&
          (a.natural_key_prefix === undefined || n.natural_key.startsWith(String(a.natural_key_prefix))),
      );
      return { items: all, next_cursor: null };
    },
  });
  return state;
}

function session(change: (s: Session) => void = () => undefined): Session {
  const s = sampleSession();
  change(s);
  saveSession(runs, s);
  return s;
}

describe("local commands", () => {
  it("open, question, answer, note and show write and read the session file", async () => {
    const pending = join(runs, "pending.json");
    writeFileSync(
      pending,
      JSON.stringify([
        { element: { graph: "process/toyapp", key: "task:p/a" }, nature: "question_to_ask", question: "A?" },
      ]),
    );
    expect(
      await runCli(
        ["open", APP, "Séance", "--expert", "E", "--audience", "business", "--from", pending, "--date", "2026-10-15"],
        env(),
      ),
    ).toBe(0);
    expect(existsSync(join(runs, APP, `${SID}.json`))).toBe(true);
    expect(await runCli(["question", SID, "functional/toyapp::requirement:R-1", "Still", "true?"], env())).toBe(0);
    expect(await runCli(["answer", SID, "q2", "free", "Only", "for", "shares"], env())).toBe(0);
    expect(
      await runCli(["note", SID, "Look at the batch", "--on", "process/toyapp::task:p/a", "--question", "Q1"], env()),
    ).toBe(0);
    expect(await runCli(["note", SID, "x", "--question", "q9"], env())).toBe(1);
    const s = loadSession(runs, SID);
    expect(s.questions.map((q) => [q.id, q.text, q.answer?.verdict ?? null])).toEqual([
      ["q1", "A?", null],
      ["q2", "Still true?", "free"],
    ]);
    expect(s.notes.map((n) => [n.id, n.reason, n.text, n.question])).toEqual([
      ["n1", "free_answer", "Only for shares", "q2"],
      ["n2", "follow_up", "Look at the batch", "q1"],
    ]);
    expect(await runCli(["show", SID], env())).toBe(0);
    expect(out).toContain("questions 2: yes 0, no 0, unknown 0, free 1, to do 1; notes 2");
    expect(
      await runCli(["open", APP, "Second", "--expert", "E", "--audience", "business", "--date", "2026-10-15"], env()),
    ).toBe(0);
    expect(existsSync(join(runs, APP, `${APP}-2026-10-15-2.json`))).toBe(true);
  });

  it("exits 4 on an unreadable session, pending file or element ref, 1 on a bad command", async () => {
    expect(await runCli(["show", "toyapp-2026-01-01-1"], env())).toBe(4);
    expect(
      await runCli(
        ["open", APP, "T", "--expert", "E", "--audience", "business", "--from", join(runs, "x.json")],
        env(),
      ),
    ).toBe(4);
    session();
    expect(await runCli(["question", SID, "no-graph-here", "Q?"], env())).toBe(4);
    expect(await runCli(["answer", SID, "q7", "maybe"], env())).toBe(1);
    expect(await runCli(["frobnicate"], env())).toBe(1);
  });

  it("adds a question of a kind and records the answers of that kind", async () => {
    session();
    const cli = (...argv: string[]) => runCli(argv, env());
    expect(
      await cli("question", SID, "process/toyapp::task:settle-toy-order/archive", "Old orders?", "--kind", "open"),
    ).toBe(0);
    expect(await cli("question", SID, "-", "Any refunds?", "--kind", "open")).toBe(0);
    expect(
      await cli("question", SID, "process/toyapp::task:settle-toy-order/pay", "Who?", "--kind", "arbitration"),
    ).toBe(0);
    expect(await cli("question", SID, "-", "x", "--kind", "quiz")).toBe(1);
    expect(out).toContain(`q8 (open) added to ${SID}`);
    expect(await cli("answer", SID, "q8", "answer", "Purged", "--confirms")).toBe(0);
    expect(out).toContain("q8 answered answer (free), confirms the element, note n5 opened");
    expect(await cli("answer", SID, "q9", "not_applicable")).toBe(0);
    expect(await cli("answer", SID, "q10", "yes")).toBe(1);
    expect(await cli("answer", SID, "q10", "code_right", "--code-side", "contradicts")).toBe(0);
    expect(await cli("answer", SID, "q10", "code_right", "--code-side", "sideways")).toBe(1);
    const s = loadSession(runs, SID);
    expect(
      s.questions.slice(7).map((q) => [q.id, q.kind, q.answer?.choice, q.answer?.verdict, q.answer?.text]),
    ).toEqual([
      ["q8", "open", "answer", "free", "Purged"],
      ["q9", "open", "not_applicable", "free", "Sans objet"],
      ["q10", "arbitration", "code_right", "no", ""],
    ]);
    expect(s.questions[7]?.answer?.confirms).toBe(true);
    expect(await cli("show", SID)).toBe(0);
    expect(out).toContain("     not_applicable (free): Sans objet");
  });
});

describe("close", () => {
  it("sends the workshop submission with the person key and stops on a no (exit 3); resumes after the approval", async () => {
    let state = await hub(PERSON_KEY);
    session();
    const code = await runCli(["close", SID], env({ KANOPAI_API_KEY: PERSON_KEY, ON_BEHALF_OF: "operator" }));
    expect(code).toBe(3);
    // The evidence submissions wait for the steward: nothing reaches the other graphs before the decision.
    expect(state.sent.map((s) => [s.header.graph, s.header.ontology])).toEqual([["workshop/toyapp", "workshop@1.1.0"]]);
    expect(state.sent[0]?.header.on_behalf_of?.person).toBe("operator");
    expect(new Set(fake?.calls.map((c) => c.authorization))).toEqual(new Set([`Bearer ${PERSON_KEY}`]));
    expect(out).toContain("workshop/toyapp: s-1 pending_review (introduces_contradiction)");
    expect(out.some((l) => l.startsWith("pending_review: the session introduces a contradiction"))).toBe(true);
    let s = loadSession(runs, SID);
    expect(s.state).toBe("open");
    expect(s.batch.map((b) => [b.graph, b.submission_id, b.status])).toEqual([
      ["workshop/toyapp", "s-1", "pending_review"],
    ]);

    // Still waiting: close stops again and sends nothing.
    await fake?.close();
    state = await hub(PERSON_KEY, { decided: { "s-1": "pending_review" } });
    expect(await runCli(["close", SID], env({ KANOPAI_API_KEY: PERSON_KEY }))).toBe(3);
    expect(state.sent).toEqual([]);
    expect(out).toContain("-- workshop/toyapp: s-1 still waits for review");

    // Approved: the evidence submissions follow, one per graph touched by a yes, and the session closes.
    await fake?.close();
    state = await hub(PERSON_KEY, { decided: { "s-1": "applied" } });
    expect(await runCli(["close", SID], env({ KANOPAI_API_KEY: PERSON_KEY, ON_BEHALF_OF: "operator" }))).toBe(0);
    expect(state.sent.map((s) => [s.header.graph, s.header.ontology])).toEqual([
      ["functional/toyapp", "functional@1.0.0"],
      ["process/toyapp", "process@1.0.0"],
    ]);
    expect(state.sent.every((s) => s.header.on_behalf_of?.person === "operator")).toBe(true);
    expect(state.sent[1]?.items.map((i) => i.op)).toEqual(["add_evidence"]);
    s = loadSession(runs, SID);
    expect(s.state).toBe("closed");
    expect(s.batch.map((b) => [b.graph, b.submission_id, b.status])).toEqual([
      ["workshop/toyapp", "s-1", "applied"],
      ["functional/toyapp", "s-1", "applied"],
      ["process/toyapp", "s-2", "applied"],
    ]);
    expect(await runCli(["close", SID], env({ KANOPAI_API_KEY: PERSON_KEY }))).toBe(0);
    expect(out).toContain(`session ${SID} is already closed`);
  });

  it("re-sends the workshop submission after a rejection", async () => {
    let state = await hub(PERSON_KEY);
    session();
    expect(await runCli(["close", SID], env({ KANOPAI_API_KEY: PERSON_KEY }))).toBe(3);
    await fake?.close();
    state = await hub(PERSON_KEY, { decided: { "s-1": "rejected" } });
    expect(await runCli(["close", SID], env({ KANOPAI_API_KEY: PERSON_KEY }))).toBe(3);
    expect(out).toContain("-- workshop/toyapp: s-1 was rejected; the submission is sent again");
    expect(state.sent.map((s) => s.header.graph)).toEqual(["workshop/toyapp"]);
    expect(loadSession(runs, SID).batch.map((b) => [b.graph, b.status])).toEqual([
      ["workshop/toyapp", "pending_review"],
    ]);
  });

  it("auto-approves a session without a no (exit 0), and cites an applied submission without evidence", async () => {
    const state = await hub(PERSON_KEY);
    session((s) => {
      s.questions = s.questions.filter((q) => q.answer?.verdict !== "no");
      s.notes = s.notes.filter((n) => n.question !== "q6");
    });
    const code = await runCli(
      ["close", SID, "--cite-submission", "s-20261015T140948Z-6a07a9815d29088c"],
      env({ KANOPAI_API_KEY: PERSON_KEY }),
    );
    expect(code).toBe(0);
    expect(state.sent.map((s) => s.header.graph)).toEqual(["workshop/toyapp"]);
  });

  it("writes to an existing workshop graph in its own version (a 1.0.0 graph cannot migrate)", async () => {
    const state = await hub(PERSON_KEY, { workshop: "1.0.0" });
    session();
    expect(await runCli(["close", SID], env({ KANOPAI_API_KEY: PERSON_KEY }))).toBe(3);
    expect(state.sent.map((s) => [s.header.graph, s.header.ontology])).toEqual([["workshop/toyapp", "workshop@1.0.0"]]);
  });

  it("closes a session on a screen, a check and an initiative impact into workshop@1.1.0", async () => {
    let state = await hub(PERSON_KEY);
    const s = fieldSession();
    saveSession(runs, s);
    const cli = (...argv: string[]) => runCli(argv, env({ KANOPAI_API_KEY: PERSON_KEY }));
    expect(await cli("question", s.id, `${IMPACT.graph}::${IMPACT.key}`, "Is", "it", "urgent?")).toBe(0);
    expect(await cli("close", s.id)).toBe(3);
    expect(state.sent.map((x) => [x.header.graph, x.header.ontology])).toEqual([["workshop/toyapp", "workshop@1.1.0"]]);
    const targets = (type: string) =>
      (state.sent[0]?.items ?? []).flatMap((i) => (i.op === "upsert_link" && i.type === type ? [i.target] : []));
    expect(targets("decides")).toEqual([TEMPLATE, IMPACT]);
    expect(targets("contradicts")).toEqual([CHECK]);
    expect(targets("concerns")).toContainEqual(IMPACT);
    // What was sent passes the kernel's validation against workshop@1.1.0, and 1.0.0 would refuse its links.
    const sent = state.sent[0];
    if (!sent) throw new Error("nothing sent");
    expect(errorsOf(sent.header, sent.items)).toEqual([]);
    for (const [type, graph] of crossGraphLinks(sent.items)) {
      expect(allows("workshop@1.1.0", type, graph), `${type} -> ${graph}`).toBe(true);
      expect(allows("workshop@1.0.0", type, graph), `${type} -> ${graph}`).toBe(false);
    }
    await fake?.close();
    state = await hub(PERSON_KEY, { decided: { "s-1": "applied" }, workshop: "1.1.0" });
    expect(await cli("close", s.id)).toBe(0);
    expect(state.sent.map((x) => [x.header.graph, x.header.ontology])).toEqual([
      ["initiative/order-tracking", "initiative@1.0.0"],
      ["web_ui/toyapp", "web_ui@1.0.0"],
    ]);
  });

  it("stops at the first failure and resumes there", async () => {
    let state = await hub(PERSON_KEY, { failed: "functional/toyapp" });
    // Without a no, the workshop submission applies at once and the batch goes on to the evidence submissions.
    session((s) => {
      s.questions = s.questions.filter((q) => q.answer?.verdict !== "no");
      s.notes = s.notes.filter((n) => n.question !== "q6");
    });
    expect(await runCli(["close", SID], env({ KANOPAI_API_KEY: PERSON_KEY }))).toBe(1);
    expect(state.sent.map((s) => s.header.graph)).toEqual(["workshop/toyapp", "functional/toyapp"]);
    expect(loadSession(runs, SID).state).toBe("open");
    await fake?.close();
    state = await hub(PERSON_KEY);
    expect(await runCli(["close", SID], env({ KANOPAI_API_KEY: PERSON_KEY }))).toBe(0);
    expect(state.sent.map((s) => s.header.graph)).toEqual(["functional/toyapp", "process/toyapp"]);
    expect(loadSession(runs, SID).state).toBe("closed");
  });

  it("exits 2 when validation fails and sends nothing after it; --dry-run validates only; a key is required", async () => {
    let state = await hub(PERSON_KEY, { invalid: "workshop/toyapp" });
    session();
    expect(await runCli(["close", SID], env({ KANOPAI_API_KEY: PERSON_KEY }))).toBe(2);
    expect(state.sent).toEqual([]);
    await fake?.close();
    state = await hub(PERSON_KEY);
    expect(await runCli(["close", SID, "--dry-run"], env({ KANOPAI_API_KEY: PERSON_KEY }))).toBe(0);
    expect(state.sent).toEqual([]);
    expect(fake?.calls.filter((c) => c.tool === "validate_delta")).toHaveLength(3);
    expect(loadSession(runs, SID).state).toBe("open");
    expect(await runCli(["close", SID], env())).toBe(1);
  });
});

function noteView(key: string, state: string): ElementView {
  return {
    id: `n-${key}`,
    graph_id: "workshop/toyapp",
    ontology: "workshop",
    type: "note",
    natural_key: key,
    status: "asserted",
    confidence: "confirmed",
    explanation: { level_basis: "human", caps: [], status_rule: "", next_step: null },
    origin: {
      submission_id: "s-1",
      principal: "operator",
      team: "team-pilot",
      person: null,
      tool: "kanopai-workshop",
      tool_version: "0.1.0",
      graph_version: 1,
      at: "2026-10-15T15:00:00Z",
      imported_from: null,
    },
    updated_at: "2026-10-15T15:00:00Z",
    retired: false,
    kind: "node",
    label: "x",
    attributes: {
      session: SID,
      note_id: key.slice(-2),
      text: "Purged after ten years",
      reason: "free_answer",
      state,
      question_id: "q4",
      element_graph: "process/toyapp",
      element_key: "task:settle-toy-order/archive",
    },
    evidence_count: 1,
  } as ElementView;
}

describe("notes and handle", () => {
  it("lists the open notes with the reader key", async () => {
    await hub(READER_KEY, { notes: [noteView(`note:${SID}/n2`, "open"), noteView(`note:${SID}/n9`, "handled")] });
    expect(await runCli(["notes", APP], env({ KANOPAI_KEY_READER: READER_KEY }))).toBe(0);
    expect(out).toContain("workshop/toyapp: 1 open note");
    expect(out).toContain(
      `note:${SID}/n2 [free_answer] on process/toyapp::task:settle-toy-order/archive (question q4): Purged after ten years`,
    );
  });

  it("handle re-sends the note whole with state handled, with the consultant's person key", async () => {
    const state = await hub(PERSON_KEY, { notes: [noteView(`note:${SID}/n2`, "open")], workshop: "1.0.0" });
    const code = await runCli(
      ["handle", APP, `note:${SID}/n2`, "Done", "in", "s-42"],
      env({ KANOPAI_API_KEY: PERSON_KEY }),
    );
    expect(code).toBe(0);
    expect(state.sent[0]?.header).toMatchObject({ graph: "workshop/toyapp", ontology: "workshop@1.0.0" });
    expect(state.sent[0]?.items[0]).toMatchObject({
      op: "upsert_node",
      key: `note:${SID}/n2`,
      type: "note",
      attributes: {
        state: "handled",
        handled_text: "Done in s-42",
        text: "Purged after ten years",
        reason: "free_answer",
      },
      evidence: [{ family: "inference" }],
    });
    expect(await runCli(["handle", APP, `note:${SID}/n7`, "x"], env({ KANOPAI_API_KEY: PERSON_KEY }))).toBe(1);
  });
});
