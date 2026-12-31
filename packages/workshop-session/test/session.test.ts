// The session model and its operations, without files: open (from a list of pending decisions), question, answer,
// note, the notes an answer opens, the recap, the element refs and the session numbers; the three kinds of question:
// their derivation from the queue, the generated texts, the answers of each kind and their effects.
import { describe, expect, it } from "vitest";
import {
  addNote,
  addQuestion,
  answerEffects,
  answerQuestion,
  arbitrationText,
  codeSide,
  deriveKind,
  NOT_APPLICABLE_TEXT,
  nextSessionNumber,
  openSession,
  parseElementRef,
  parsePending,
  parseSession,
  questionState,
  recap,
  recapData,
  SessionInputError,
  validationText,
} from "../src/session.ts";
import { AT, kindsSession, OLD_QUESTION, SID, sampleSession } from "./sample.ts";

const base = { application: "toyapp", title: "T", expert: "E", audience: "business", date: "2026-10-15", n: 1 };

/** A list_pending_decisions item: its element (a PendingElementRef) and, for a workshop item, what it concerns. */
const ref = (
  kind: "node" | "link",
  graph: string,
  type: string,
  key: string,
  id: string,
  label = key,
  status = "",
) => ({
  id,
  kind,
  graph_id: graph,
  type,
  natural_key: key,
  label,
  status: status || "hypothesis",
});
const queueItem = { audience: ["business"], score: { total: 3 }, lot: null, submission: null, proposal: null };

describe("element refs", () => {
  it("reads <graph>::<key>, ids, links and -", () => {
    expect(parseElementRef("process/pilot::task:p/a")).toEqual({ graph: "process/pilot", key: "task:p/a" });
    expect(parseElementRef("process/pilot::id=n-abc")).toEqual({ graph: "process/pilot", id: "n-abc" });
    expect(parseElementRef("process/r::sequence_flow(task:p/a->task:p/b)")).toEqual({
      graph: "process/r",
      key: "sequence_flow(task:p/a->task:p/b)",
      link_type: "sequence_flow",
    });
    expect(parseElementRef("-")).toBeNull();
    expect(() => parseElementRef("task:p/a")).toThrow(SessionInputError);
  });
});

describe("pending decisions", () => {
  it("reads an array or {items} with element, nature, reason, question and kind", () => {
    const item = {
      element: { graph: "process/toyapp", key: "task:p/a" },
      nature: "question_to_ask",
      reason: "hypothesis read in a document",
      question: "Is A done by hand?",
      score: 12,
    };
    expect(parsePending({ items: [item, { ...item, question: undefined, kind: "open" }], next_cursor: null })).toEqual([
      {
        element: { graph: "process/toyapp", key: "task:p/a" },
        nature: "question_to_ask",
        kind: "validation",
        reason: "hypothesis read in a document",
        question: "Is A done by hand?",
      },
      {
        element: { graph: "process/toyapp", key: "task:p/a" },
        nature: "question_to_ask",
        kind: "open",
        reason: "hypothesis read in a document",
      },
    ]);
    expect(() => parsePending([{ ...item, nature: "chat" }], "sel.json")).toThrow(
      /^sel\.json: item 0: nature must be one of/,
    );
    expect(() => parsePending([{ ...item, kind: "quiz" }], "sel.json")).toThrow(/item 0: kind must be one of/);
    expect(() => parsePending({ nope: true })).toThrow(SessionInputError);
  });

  it("reads a list_pending_decisions page: each item's kind, origin and facts; no lots", () => {
    const task = ref("node", "process/toyapp", "task", "task:p/a", "n-1", "Book the order");
    const flow = ref("link", "process/toyapp", "sequence_flow", "sequence_flow(task:p/a->task:p/b)", "l-2");
    const question = ref("node", "workshop/toyapp", "question", "question:toyapp-2026-10-14-1/q1", "n-3", "Who pays?");
    const typed = ref("node", "workshop/toyapp", "question", "question:toyapp-2026-10-14-1/q2", "n-4", "Any refunds?");
    const contradicted = ref("node", "process/toyapp", "task", "task:p/c", "n-5", "Check", "contradiction");
    const page = {
      items: [
        { ...queueItem, id: "n-1", nature: "question_to_ask", element: task, concerns: null, reason: "at hypothesis" },
        { ...queueItem, id: "l-2", nature: "agent_work", element: flow, concerns: null, reason: "flow" },
        { ...queueItem, id: "n-3", nature: "question_to_ask", element: question, concerns: task, reason: "to do" },
        { ...queueItem, id: "n-4", nature: "question_to_ask", element: typed, concerns: null, reason: "to do" },
        { ...queueItem, id: "n-5", nature: "question_to_ask", element: contradicted, concerns: null, reason: "x" },
      ],
      next_cursor: null,
      counts: { total: 5 },
    };
    const origin = (e: ReturnType<typeof ref>) => ({
      pending_id: e.id,
      kind: e.kind,
      type: e.type,
      natural_key: e.natural_key,
      graph_id: e.graph_id,
    });
    expect(parsePending(page)).toEqual([
      {
        element: { graph: "process/toyapp", key: "task:p/a" },
        nature: "question_to_ask",
        kind: "validation",
        reason: "at hypothesis",
        origin: origin(task),
        status: "hypothesis",
        facts: { kind: "node", type: "task", label: "Book the order" },
      },
      {
        element: {
          graph: "process/toyapp",
          key: "sequence_flow(task:p/a->task:p/b)",
          link_type: "sequence_flow",
        },
        nature: "agent_work",
        kind: "validation",
        reason: "flow",
        origin: origin(flow),
        status: "hypothesis",
        facts: {
          kind: "link",
          type: "sequence_flow",
          label: "sequence_flow(task:p/a->task:p/b)",
          source: "task:p/a",
          target: "task:p/b",
        },
      },
      // a re-asked question: open, its own text, about the element it concerns, its origin the question node
      {
        element: { graph: "process/toyapp", key: "task:p/a" },
        nature: "question_to_ask",
        kind: "open",
        reason: "to do",
        question: "Who pays?",
        origin: origin(question),
        status: "hypothesis",
        facts: { kind: "node", type: "task", label: "Book the order" },
      },
      // a question typed in an earlier session concerns no element
      {
        element: null,
        nature: "question_to_ask",
        kind: "open",
        reason: "to do",
        question: "Any refunds?",
        origin: origin(typed),
        status: "hypothesis",
        facts: { kind: "node", type: "question", label: "Any refunds?" },
      },
      {
        element: { graph: "process/toyapp", key: "task:p/c" },
        nature: "question_to_ask",
        kind: "arbitration",
        reason: "x",
        origin: origin(contradicted),
        status: "contradiction",
        facts: { kind: "node", type: "task", label: "Check" },
      },
    ]);
    const lot = {
      ...queueItem,
      id: "lot:x",
      nature: "material_to_provide",
      element: null,
      concerns: null,
      reason: "g",
    };
    expect(() => parsePending({ items: [lot] })).toThrow(/names no element/);
  });

  it("derives the kind from the origin and the status", () => {
    expect(deriveKind({ origin: OLD_QUESTION("q1") })).toBe("open");
    expect(deriveKind({ origin: { ...OLD_QUESTION("q1"), type: "note" }, status: "contradiction" })).toBe(
      "arbitration",
    );
    expect(deriveKind({ status: "hypothesis" })).toBe("validation");
    expect(deriveKind({})).toBe("validation");
  });
});

describe("question texts", () => {
  it("asks a validation in French by element type, leaving out the facts the session does not have", () => {
    const task = { kind: "node" as const, type: "task", label: "Book the order" };
    expect(validationText({ ...task, task_kind: "user", lane: "Back office" })).toBe(
      "L'étape « Book the order » (user, couloir Back office) existe-t-elle ainsi dans la pratique ?",
    );
    expect(validationText({ ...task, task_kind: "script" })).toBe(
      "L'étape « Book the order » (script) existe-t-elle ainsi dans la pratique ?",
    );
    expect(validationText({ ...task, lane: "Back office" })).toBe(
      "L'étape « Book the order » (couloir Back office) existe-t-elle ainsi dans la pratique ?",
    );
    expect(validationText(task)).toBe("L'étape « Book the order » existe-t-elle ainsi dans la pratique ?");
    expect(validationText({ kind: "node", type: "gateway", label: "Order valid?" })).toBe(
      "La décision « Order valid? » est-elle prise ainsi, avec ces branches ?",
    );
    expect(validationText({ kind: "node", type: "event", label: "Order received" })).toBe(
      "L'événement « Order received » se produit-il ainsi ?",
    );
    expect(validationText({ kind: "node", type: "data_object", label: "Order" })).toBe(
      "L'objet « Order » intervient-il ainsi ?",
    );
    expect(validationText({ kind: "link", type: "sequence_flow", label: "x", source: "Book", target: "Pay" })).toBe(
      "Le lien sequence_flow entre « Book » et « Pay » est-il juste ?",
    );
    expect(validationText({ kind: "node", type: "lane", label: "Warehouse (Facility Manager)" })).toBe(
      "Le couloir « Warehouse (Facility Manager) » existe-t-il ainsi, avec ces étapes ?",
    );
    expect(validationText({ kind: "node", type: "process", label: "Order to cash" })).toBe(
      "Le processus « Order to cash » se déroule-t-il ainsi ?",
    );
    expect(validationText({ kind: "node", type: "impact", label: "Order list shows the status" })).toBe(
      "L'impact « Order list shows the status » est-il juste : le projet change-t-il bien cela ?",
    );
    expect(validationText({ kind: "node", type: "anchoring_point", label: "cancelOrder service" })).toBe(
      "Le point d'ancrage « cancelOrder service » est-il juste : la fonction en dépend-elle bien ainsi, avec cette couverture et ce scénario ?",
    );
    expect(validationText({ kind: "node", type: "epic", label: "Cancel an order" })).toBe(
      "L'EPIC « Cancel an order » est-il juste : regroupe-t-il bien ces étapes et répond-il à ces critères d'acceptation ?",
    );
    expect(validationText({ kind: "node", type: "template", label: "order/list.jsp" })).toBe(
      "L'écran « order/list.jsp » est-il utilisé ainsi dans la pratique ?",
    );
    expect(validationText({ kind: "node", type: "check", label: "amountPositive" })).toBe(
      "Le contrôle « amountPositive » s'applique-t-il ainsi ?",
    );
    expect(validationText({ kind: "node", type: "requirement", label: "TOY-010" })).toBe(
      "L'élément « TOY-010 » (requirement) est-il juste ainsi ?",
    );
    expect(arbitrationText({ kind: "node", type: "task", label: "Check" })).toBe(
      "Le code et l'expert se contredisent sur « Check » : qui a raison ?",
    );
  });

  it("says the arbitration of an initiative graph between the agent's proposal and the expert, and a type through the wording", () => {
    expect(arbitrationText({ kind: "node", type: "epic", label: "Cancel", graph: "initiative/refund" })).toBe(
      "La proposition de l'agent et l'expert divergent sur « Cancel » : qui a raison ?",
    );
    expect(arbitrationText({ kind: "node", type: "task", label: "Check", graph: "process/toyapp" })).toBe(
      "Le code et l'expert se contredisent sur « Check » : qui a raison ?",
    );
    const w = { type: (t: string) => (t === "user_story" ? "US" : t), link: (t: string) => `lien ${t}!` };
    expect(validationText({ kind: "node", type: "user_story", label: "As a clerk" }, w)).toBe(
      "L'élément « As a clerk » (US) est-il juste ainsi ?",
    );
    expect(validationText({ kind: "link", type: "realizes", label: "l", source: "A", target: "B" }, w)).toBe(
      "Le lien « lien realizes! » entre « A » et « B » est-il juste ?",
    );
  });

  it("opens a session with the generated text, the given text, else the reason, and keeps kind and origin", () => {
    const task = ref("node", "process/toyapp", "task", "task:p/a", "n-1", "Book the order");
    const contradicted = ref("node", "process/toyapp", "task", "task:p/c", "n-5", "Check", "contradiction");
    const question = ref("node", "workshop/toyapp", "question", "question:toyapp-2026-10-14-1/q1", "n-3", "Who pays?");
    const pending = parsePending([
      { ...queueItem, id: "n-1", nature: "question_to_ask", element: task, concerns: null, reason: "r1" },
      { ...queueItem, id: "n-5", nature: "question_to_ask", element: contradicted, concerns: null, reason: "r2" },
      { ...queueItem, id: "n-3", nature: "question_to_ask", element: question, concerns: task, reason: "r3" },
    ]);
    const facts = { ...(pending[0]?.facts as NonNullable<(typeof pending)[0]["facts"]>), task_kind: "user" };
    const s = openSession({
      ...base,
      pending: [
        { ...(pending[0] as (typeof pending)[0]), facts },
        pending[1] as (typeof pending)[0],
        pending[2] as (typeof pending)[0],
        // the consultant made the hypothesis an open question
        { ...(pending[0] as (typeof pending)[0]), kind: "open" },
        { element: { graph: "process/toyapp", key: "task:p/b" }, nature: "agent_work", reason: "no code found" },
      ],
    });
    expect(s.questions.map((q) => [q.id, q.kind, q.text, q.origin?.pending_id ?? null])).toEqual([
      ["q1", "validation", "L'étape « Book the order » (user) existe-t-elle ainsi dans la pratique ?", "n-1"],
      ["q2", "arbitration", "Le code et l'expert se contredisent sur « Check » : qui a raison ?", "n-5"],
      ["q3", "open", "Who pays?", "n-3"],
      ["q4", "open", "L'étape « Book the order » existe-t-elle ainsi dans la pratique ?", "n-1"],
      ["q5", "validation", "no code found", null],
    ]);
    expect(s.questions[2]?.element).toEqual({ graph: "process/toyapp", key: "task:p/a" });
    expect(s.questions[2]?.origin?.natural_key).toBe("question:toyapp-2026-10-14-1/q1");
  });
});

describe("session", () => {
  it("opens with one question per pending decision", () => {
    const pending = [
      { element: { graph: "process/toyapp", key: "task:p/a" }, nature: "question_to_ask" as const, question: "A?" },
      { element: { graph: "process/toyapp", key: "task:p/b" }, nature: "agent_work" as const, reason: "no code found" },
    ];
    const s = openSession({ ...base, pending });
    expect(s.id).toBe("toyapp-2026-10-15-1");
    expect(s.questions.map((q) => [q.id, q.text, q.nature, q.reason, q.kind, q.origin])).toEqual([
      ["q1", "A?", "question_to_ask", null, "validation", null],
      ["q2", "no code found", "agent_work", "no code found", "validation", null],
    ]);
    expect(parseSession(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(() => parseSession({ format: "other" }, "x.json")).toThrow(SessionInputError);
  });

  it("reads a session stored before the kinds as validations, the choice of an answer being its verdict", () => {
    const s = sampleSession();
    const old = JSON.parse(JSON.stringify(s));
    for (const q of old.questions) {
      delete q.kind;
      delete q.origin;
      if (q.answer !== null) {
        delete q.answer.choice;
        delete q.answer.confirms;
      }
    }
    expect(parseSession(old)).toEqual(s);
  });

  it("numbers the sessions of a day from the ids already held", () => {
    const ids = ["toyapp-2026-10-15-1", "toyapp-2026-10-15-3", "toyapp-2026-10-16-7", "other-2026-10-15-9"];
    expect(nextSessionNumber(ids, "toyapp", "2026-10-15")).toBe(4);
    expect(nextSessionNumber(ids, "toyapp", "2026-10-17")).toBe(1);
    expect(nextSessionNumber([], "toyapp", "2026-10-15")).toBe(1);
  });

  it("refuses a bad audience, application, date or kind", () => {
    expect(() => openSession({ ...base, audience: "everyone" })).toThrow(/audience/);
    expect(() => openSession({ ...base, application: "Toy App" })).toThrow(/application/);
    expect(() => openSession({ ...base, date: "15/10/2026" })).toThrow(/date/);
    const s = openSession(base);
    expect(() => addQuestion(s, null, "Q?", "question_to_ask", null, { kind: "quiz" as "open" })).toThrow(/kind/);
  });

  it("opens a note for unknown and free answers, replaces it when the answer changes", () => {
    const s = sampleSession();
    expect(s.id).toBe(SID);
    expect(s.questions.map(questionState)).toEqual([
      "answered",
      "contradiction",
      "expert_to_find",
      "answered",
      "answered",
      "contradiction",
      "to_do",
    ]);
    expect(s.notes.map((n) => [n.id, n.reason, n.question, n.text])).toEqual([
      ["n1", "expert_to_find", "q3", "Who checks the order?"],
      ["n2", "free_answer", "q4", "They are purged after ten years."],
      ["n3", "follow_up", "q6", "A control step sits between them."],
      ["n4", "follow_up", null, "The refund sub-process is to be described."],
    ]);
    answerQuestion(s, "q3", "yes", "", AT);
    expect(s.notes.map((n) => n.id)).toEqual(["n2", "n3", "n4"]);
    expect(() => answerQuestion(s, "q2", "no", "", AT)).toThrow(/needs a text/);
    expect(() => answerQuestion(s, "q9", "yes", "", AT)).toThrow(/no question q9/);
    expect(() => answerQuestion(s, "q1", "maybe", "", AT)).toThrow(/not an answer to q1, a validation question/);
    expect(() => addNote(s, "x", null, "follow_up", "q9")).toThrow(/no question q9/);
  });

  it("shows a recap and refuses changes once closed", () => {
    const s = sampleSession();
    expect(recap(s)[1]).toBe("questions 7: yes 2, no 2, unknown 1, free 1, to do 1; notes 4");
    expect(recap(s)[2]).toBe(
      "  q1 [answered] process/toyapp::task:settle-toy-order/book (question_to_ask, validation): Is booking the first step?",
    );
    expect(recapData(s).counts).toEqual({ questions: 7, yes: 2, no: 2, unknown: 1, free: 1, to_do: 1, notes: 4 });
    expect(recapData(s).questions.map((q) => q.state)).toEqual(s.questions.map(questionState));
    s.state = "closed";
    expect(() => answerQuestion(s, "q7", "yes", "", AT)).toThrow(/closed/);
  });
});

describe("the answers of each kind", () => {
  it("open: a text, Je ne sais pas, Sans objet without note, and the tick that confirms the element", () => {
    const s = kindsSession();
    const [q1, q2, q3] = s.questions;
    expect(q1?.answer).toEqual({
      choice: "answer",
      verdict: "free",
      text: "They are purged after ten years.",
      at: AT,
      note: "n1",
      confirms: true,
    });
    expect(q2?.answer).toMatchObject({
      choice: "not_applicable",
      verdict: "free",
      text: NOT_APPLICABLE_TEXT,
      note: null,
    });
    expect(q3?.answer).toMatchObject({ choice: "unknown", verdict: "unknown", note: "n2" });
    expect(s.notes.map((n) => [n.id, n.reason, n.question])).toEqual([
      ["n1", "free_answer", "q1"],
      ["n2", "expert_to_find", "q3"],
    ]);
    expect([q1, q2, q3].map((q) => q && questionState(q))).toEqual(["answered", "answered", "expert_to_find"]);
    // "free" reads as the open answer; the text is required; only that answer confirms, and only an element
    expect(answerQuestion(s, "q3", "free", "The broker reads the screen.", AT).choice).toBe("answer");
    expect(() => answerQuestion(s, "q3", "answer", " ", AT)).toThrow(/needs a text \(what the expert said\)/);
    expect(() => answerQuestion(s, "q3", "yes", "", AT)).toThrow(/not an answer to q3, an open question/);
    expect(() => answerQuestion(s, "q3", "unknown", "", AT, { confirms: true })).toThrow(/only the answer/);
    expect(() => answerQuestion(s, "q2", "answer", "None.", AT, { confirms: true })).toThrow(/concerns no element/);
    // Sans objet replaces the note the earlier answer opened
    answerQuestion(s, "q1", "not_applicable", "ignored", AT);
    expect(s.notes.some((n) => n.question === "q1")).toBe(false);
  });

  it("validation: the four answers, and no answer of another kind", () => {
    const s = kindsSession();
    expect(() => answerQuestion(s, "q6", "code_right", "", AT)).toThrow(
      /a validation question: yes, no, unknown, free/,
    );
    expect(() => answerQuestion(s, "q6", "answer", "x", AT)).toThrow(/not an answer/);
    expect(answerQuestion(s, "q6", "free", "Booking is second.", AT)).toMatchObject({
      choice: "free",
      verdict: "free",
    });
  });

  it("arbitration: the code's side gives the verdict, the expert's side needs a text, both settle the question", () => {
    const s = kindsSession();
    const [, , , q4, q5] = s.questions;
    expect(q4?.answer).toMatchObject({ choice: "code_right", verdict: "yes", text: "", note: null });
    expect(q5?.answer).toMatchObject({
      choice: "expert_right",
      verdict: "no",
      text: "The back office checks by hand.",
    });
    expect([q4, q5].map((q) => q && questionState(q))).toEqual(["answered", "answered"]);
    expect(() => answerQuestion(s, "q5", "expert_right", "", AT)).toThrow(/needs a text \(why the expert is right\)/);
    expect(() => answerQuestion(s, "q5", "no", "x", AT)).toThrow(/an arbitration question: code_right, expert_right/);
    // the code contradicts the element: the code being right refutes it, the expert being right confirms it
    expect(answerQuestion(s, "q4", "code_right", "", AT, { codeSide: "contradicts" }).verdict).toBe("no");
    expect(answerQuestion(s, "q5", "expert_right", "It is done.", AT, { codeSide: "contradicts" }).verdict).toBe("yes");
    expect(answerQuestion(s, "q5", "unknown", "", AT)).toMatchObject({ verdict: "unknown", note: "n3" });
  });

  it("says what the closure writes for each answer", () => {
    const s = kindsSession();
    expect(s.questions.map(answerEffects)).toEqual([
      { link: "decides", evidence: { polarity: "supports", overrules: false }, closesOrigin: true },
      { link: null, evidence: null, closesOrigin: true },
      { link: null, evidence: null, closesOrigin: false },
      { link: "decides", evidence: { polarity: "supports", overrules: true }, closesOrigin: false },
      { link: null, evidence: { polarity: "contradicts", overrules: true }, closesOrigin: false },
      { link: "decides", evidence: { polarity: "supports", overrules: false }, closesOrigin: false },
    ]);
    const sample = sampleSession();
    expect(sample.questions.map((q) => answerEffects(q).link)).toEqual([
      "decides",
      "contradicts",
      null,
      null,
      "decides",
      null,
      null,
    ]);
    // a yes on a link deposits evidence and writes no link
    answerQuestion(sample, "q6", "yes", "", AT);
    expect(answerEffects(sample.questions[5] as (typeof sample.questions)[5])).toMatchObject({
      link: null,
      evidence: { polarity: "supports" },
    });
  });

  it("finds the code's side of a contradiction in its evidence", () => {
    const e = (family: string) => ({ family });
    expect(codeSide({ supports: [e("code"), e("document")], contradicts: [e("human")] })).toBe("supports");
    expect(codeSide({ supports: [e("document")], contradicts: [e("code")] })).toBe("contradicts");
    expect(codeSide({ supports: [e("code")], contradicts: [e("configuration")] })).toBe("supports");
    expect(codeSide({ supports: [e("document")], contradicts: [e("human")] })).toBe("supports");
  });
});
