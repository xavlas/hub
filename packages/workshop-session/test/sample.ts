// Sessions of the tests on the toy application. sampleSession: validations only, one per answer, a question on a
// link, a question left to do, and a note of the consultant. kindsSession: the open and arbitration questions. Their
// texts are invented (no client vocabulary in git).
import {
  addNote,
  addQuestion,
  answerQuestion,
  openSession,
  type QuestionOrigin,
  type Session,
} from "../src/session.ts";

export const APP = "toyapp";
export const SID = "toyapp-2026-10-15-1";
export const AT = "2026-10-15T14:00:00.000Z";
export const TASK = (t: string) => ({ graph: "process/toyapp", key: `task:settle-toy-order/${t}` });
export const REQUIREMENT = { graph: "functional/toyapp", key: "requirement:TOY-010" };
export const FLOW = {
  graph: "process/toyapp",
  key: "sequence_flow(task:settle-toy-order/book->task:settle-toy-order/pay)",
  link_type: "sequence_flow",
};

/** q1 yes (process), q2 no (process), q3 unknown, q4 free, q5 yes (functional), q6 no on a link, q7 to do; n1 note. */
export function sampleSession(): Session {
  const s = openSession({
    application: APP,
    title: "Séance de test",
    expert: "Expert of the toy",
    audience: "business",
    date: "2026-10-15",
    n: 1,
  });
  addQuestion(s, TASK("book"), "Is booking the first step?");
  addQuestion(s, TASK("pay"), "Is payment done by the back office?");
  addQuestion(s, TASK("check"), "Who checks the order?");
  addQuestion(s, TASK("archive"), "What happens to old orders?");
  addQuestion(s, REQUIREMENT, "Does TOY-010 still apply?");
  addQuestion(s, FLOW, "Does payment follow booking directly?");
  addQuestion(s, null, "Is there a sub-process for refunds?");
  answerQuestion(s, "q1", "yes", "", AT);
  answerQuestion(s, "q2", "no", "Payment is automatic, by the batch.", AT);
  answerQuestion(s, "q3", "unknown", "", AT);
  answerQuestion(s, "q4", "free", "They are purged after ten years.", AT);
  answerQuestion(s, "q5", "yes", "Still applies.", AT);
  answerQuestion(s, "q6", "no", "A control step sits between them.", AT);
  addNote(s, "The refund sub-process is to be described.", null);
  return s;
}

/** A question of an earlier session of the toy, as the queue names it (the origin of a re-asked question). */
export const OLD_QUESTION = (qid: string): QuestionOrigin => ({
  pending_id: `n-old-${qid}`,
  kind: "node",
  type: "question",
  natural_key: `question:toyapp-2026-10-14-1/${qid}`,
  graph_id: "workshop/toyapp",
});

const fromElement = (e: { key: string }, id: string): QuestionOrigin => ({
  pending_id: id,
  kind: "node",
  type: "task",
  natural_key: e.key,
  graph_id: "process/toyapp",
});

/**
 * q1 open re-asked (an answer that confirms the archive step), q2 open re-asked without element (Sans objet), q3 open
 * (unknown), q4 arbitration where the code is right, q5 arbitration where the expert is right, q6 validation yes.
 */
export function kindsSession(): Session {
  const s = openSession({
    application: APP,
    title: "Séance des trois sortes",
    expert: "Expert of the toy",
    audience: "business",
    date: "2026-10-15",
    n: 1,
  });
  const open = { kind: "open" as const };
  addQuestion(s, TASK("archive"), "What happens to old orders?", "question_to_ask", null, {
    ...open,
    origin: OLD_QUESTION("q3"),
  });
  addQuestion(s, null, "Is there a sub-process for refunds?", "question_to_ask", null, {
    ...open,
    origin: OLD_QUESTION("q5"),
  });
  addQuestion(s, TASK("notify"), "Who tells the broker?", "question_to_ask", null, open);
  const arbitration = (e: { key: string }, id: string) => ({
    kind: "arbitration" as const,
    origin: fromElement(e, id),
  });
  addQuestion(
    s,
    TASK("pay"),
    "Pay: who is right?",
    "question_to_ask",
    "contradiction",
    arbitration(TASK("pay"), "n-pay"),
  );
  addQuestion(
    s,
    TASK("check"),
    "Check: who is right?",
    "question_to_ask",
    "contradiction",
    arbitration(TASK("check"), "n-check"),
  );
  addQuestion(s, TASK("book"), "Is booking the first step?");
  answerQuestion(s, "q1", "answer", "They are purged after ten years.", AT, { confirms: true });
  answerQuestion(s, "q2", "not_applicable", "", AT);
  answerQuestion(s, "q3", "unknown", "", AT);
  answerQuestion(s, "q4", "code_right", "", AT);
  answerQuestion(s, "q5", "expert_right", "The back office checks by hand.", AT);
  answerQuestion(s, "q6", "yes", "", AT);
  return s;
}

export const TEMPLATE = { graph: "web_ui/toyapp", key: "template:src/main/webapp/order/list.jsp" };
export const CHECK = { graph: "transaction_engine/toyapp", key: "check:saveOrder/validate/amountPositive" };
export const IMPACT = { graph: "initiative/order-tracking", key: "impact:order-list-shows-status" };

/**
 * The questions of a brief assessment (workshop@1.1.0): q1 yes on a screen, q2 no on a check, q3 yes on an initiative
 * impact, q4 free on the same impact; n1 a note of the consultant on the screen.
 */
export function fieldSession(): Session {
  const s = openSession({
    application: APP,
    title: "Séance d'évaluation",
    expert: "Expert of the toy",
    audience: "business",
    date: "2026-10-20",
    n: 1,
  });
  addQuestion(s, TEMPLATE, "Is the order list the screen the clerk works on?");
  addQuestion(s, CHECK, "Is a zero amount refused?");
  addQuestion(s, IMPACT, "Must the order list show the status?");
  addQuestion(s, IMPACT, "Which statuses must it show?");
  answerQuestion(s, "q1", "yes", "", AT);
  answerQuestion(s, "q2", "no", "A zero amount is accepted for free samples.", AT);
  answerQuestion(s, "q3", "yes", "", AT);
  answerQuestion(s, "q4", "free", "Booked, paid and shipped.", AT);
  addNote(s, "Ask for a screenshot of the list.", TEMPLATE);
  return s;
}
