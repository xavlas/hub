// A workshop session is a plain JSON object kept by its holder until its closure (docs/FOUNDATIONS-BRIEF.md 1.ter):
// the CLI keeps it in a local file, the frontend in localStorage; the hub sees nothing before the batch. This module
// holds its shape, the natural keys of workshop (1.0.0 and 1.1.0), its operations (open, question, answer, note, recap) and the
// three kinds of question (docs/FRONTEND-BUILD-BRIEF.md 1.bis): the kind lives in the session, never in the hub. No
// Node-only import: the browser runs the same code.
import { AUDIENCES, type Audience, PENDING_NATURES, type PendingNature, type Ref } from "@kanopai/server/contract";

/** Natures of a queue item (list_pending_decisions, F2) as the question attribute `nature` stores them. */
export const NATURES = PENDING_NATURES;
export type Nature = PendingNature;

/** What the hub stores on an answer node (workshop@1.0.0 and 1.1.0). */
export const VERDICTS = ["yes", "no", "unknown", "free"] as const;
export type Verdict = (typeof VERDICTS)[number];

/**
 * open: a question with its own text (a re-asked workshop question, or one the consultant typed), answered in words;
 * validation: is this element of the hub right as it stands (an element at hypothesis); arbitration: the code and
 * another source contradict each other on an element (status contradiction), who is right.
 */
export const QUESTION_KINDS = ["open", "validation", "arbitration"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

/** The answers of each kind; answerQuestion derives the verdict the hub stores from the choice. */
export const ANSWER_CHOICES = {
  open: ["answer", "unknown", "not_applicable"],
  validation: ["yes", "no", "unknown", "free"],
  arbitration: ["code_right", "expert_right", "unknown"],
} as const satisfies Record<QuestionKind, readonly string[]>;
export type AnswerChoice = (typeof ANSWER_CHOICES)[QuestionKind][number];

/** The fixed text of an open question answered "Sans objet" (verdict free, no note). */
export const NOT_APPLICABLE_TEXT = "Sans objet";

/** The side of an evidence, or of a human verdict, on an element. */
export type Polarity = "supports" | "contradicts";

export const NOTE_REASONS = ["expert_to_find", "free_answer", "follow_up"] as const;
export type NoteReason = (typeof NOTE_REASONS)[number];

export const QUESTION_STATES = ["to_do", "answered", "contradiction", "expert_to_find"] as const;
export type QuestionState = (typeof QUESTION_STATES)[number];

/** States of a note node on the hub: written open at closure, handled once an agent's delta is applied. */
export const NOTE_STATES = ["open", "handled"] as const;
export type NoteState = (typeof NOTE_STATES)[number];

/** An element of another graph: its graph, and its natural key (link_type for a link) or its kernel id. */
export interface ElementRef {
  graph: string;
  key?: string;
  id?: string;
  link_type?: string;
}

/**
 * The pending item a question came from: the item's id and the item's own element. For a re-asked workshop question
 * that element is the question node, while the question's element is the element that question concerns.
 */
export interface QuestionOrigin {
  pending_id: string;
  kind: "node" | "link";
  type: string;
  natural_key: string;
  graph_id: string;
}

/**
 * What the generated question texts say of an element: its kind, type and label, and, when the holder has read them,
 * a task's task_kind and lane, a link's endpoint labels. An absent fact is left out of the text.
 */
export interface ElementFacts {
  kind: "node" | "link";
  type: string;
  label: string;
  task_kind?: string;
  lane?: string;
  /** The graph of the element: `initiative/*` makes an arbitration between the agent's proposal and the expert. */
  graph?: string;
  source?: string;
  target?: string;
}

/**
 * One item of the file `open --from` reads: a selection of pending decisions. The file is a JSON array of these, or an
 * object {items: [...]}. An item of a list_pending_decisions page is read too (parsePending maps it): its element is a
 * PendingElementRef ({id, kind, graph_id, type, natural_key, label, status}), and for a workshop item the element it
 * concerns.
 */
export interface PendingDecisionInput {
  /** null only for a re-asked question that concerns no element (a question typed in an earlier session). */
  element: ElementRef | null;
  nature: Nature;
  /** One-line reason of the queue item. */
  reason?: string;
  /** The question to put to the expert, in the client's language; generated from the kind and the facts when absent. */
  question?: string;
  /** The kind of question; parsePending derives it when absent (deriveKind). */
  kind?: QuestionKind;
  /** The queue item it came from. */
  origin?: QuestionOrigin;
  /** Status of the item's own element: a contradiction makes an arbitration. */
  status?: string;
  /** What the generated question text says of the element. */
  facts?: ElementFacts;
}

export interface SessionAnswer {
  /** The answer as chosen among the kind's ANSWER_CHOICES; not_applicable is the flag of a "Sans objet" (no note). */
  choice: AnswerChoice;
  /** What the hub stores on the answer node. */
  verdict: Verdict;
  text: string;
  /** ISO date-time of the answer. */
  at: string;
  /** Id of the note the answer opened (unknown, free, an open answer, a no on a link), or null. */
  note: string | null;
  /** An open answer that confirms the element as it stands: the effects of a yes are added at the closure. */
  confirms: boolean;
}

export interface SessionQuestion {
  /** q1, q2, ... */
  id: string;
  kind: QuestionKind;
  /** The queue item the question came from; null for a question added by hand. */
  origin: QuestionOrigin | null;
  element: ElementRef | null;
  nature: Nature;
  reason: string | null;
  text: string;
  answer: SessionAnswer | null;
}

export interface SessionNote {
  /** n1, n2, ... */
  id: string;
  text: string;
  reason: NoteReason;
  element: ElementRef | null;
  question: string | null;
}

/** One submission of the closing batch, recorded so that a failed closure resumes where it stopped. */
export interface BatchEntry {
  graph: string;
  submission_id: string;
  status: string;
  review_reasons: string[];
}

export interface Session {
  format: "kanopai-workshop-session/1";
  application: string;
  /** <application>-<date>-<n> */
  id: string;
  title: string;
  expert: string;
  audience: Audience;
  /** YYYY-MM-DD */
  date: string;
  state: "open" | "closed";
  questions: SessionQuestion[];
  notes: SessionNote[];
  batch: BatchEntry[];
  closed_at: string | null;
}

export const SESSION_FORMAT = "kanopai-workshop-session/1";

/** A session, a pending decisions list or an element ref that cannot be read (the CLI's exit code 4). */
export class SessionInputError extends Error {
  override name = "SessionInputError";
}

const APPLICATION = /^[a-z0-9][a-z0-9-]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const GRAPH = /^[a-z][a-z0-9_-]*(\/[a-z0-9][a-z0-9._-]*)?$/;
const DEFAULT_LINK_KEY = /^([a-z][a-z0-9_]*)\(.*\)$/s;

export const workshopGraph = (application: string) => `workshop/${application}`;
export const sessionKey = (sid: string) => `session:${sid}`;
export const questionKey = (sid: string, qid: string) => `question:${sid}/${qid}`;
export const answerKey = (sid: string, qid: string) => `answer:${sid}/${qid}`;
export const noteKey = (sid: string, nid: string) => `note:${sid}/${nid}`;
/** The URI of the shared human evidence every element of a session cites. */
export const sessionUri = (sid: string) => `kanopai-workshop:${sid}`;

/** A link is never a link endpoint: no concerns, decides or contradicts link is written to it. */
export function isLink(e: ElementRef): boolean {
  return e.link_type !== undefined || (e.key === undefined && e.id?.startsWith("l-") === true);
}

/** The origin is a question node of a workshop graph: the question is re-asked. */
export function isWorkshopQuestion(o: QuestionOrigin): boolean {
  return o.kind === "node" && o.type === "question" && o.graph_id.startsWith("workshop/");
}

export function toRef(e: ElementRef): Ref {
  if (e.key === undefined) return { id: e.id as string };
  return e.link_type === undefined
    ? { key: e.key, graph: e.graph }
    : { key: e.key, graph: e.graph, link_type: e.link_type };
}

export function formatElement(e: ElementRef | null): string {
  if (e === null) return "-";
  return `${e.graph}::${e.key ?? `id=${e.id}`}`;
}

function checkElement(e: unknown, where: string): ElementRef {
  const o = (typeof e === "object" && e !== null ? e : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);
  const graph = str(o.graph);
  const key = str(o.key);
  const id = str(o.id);
  const linkType = str(o.link_type);
  if (graph === undefined || !GRAPH.test(graph)) throw new SessionInputError(`${where}: element.graph is required`);
  if (key === undefined && id === undefined)
    throw new SessionInputError(`${where}: element.key or element.id is required`);
  const out: ElementRef = { graph };
  if (key !== undefined) out.key = key;
  else if (id !== undefined) out.id = id;
  const lt = linkType ?? (key === undefined ? undefined : DEFAULT_LINK_KEY.exec(key)?.[1]);
  if (lt !== undefined) out.link_type = lt;
  return out;
}

/**
 * `<graph>::<key>` (process/pilot::task:settlement-stock-order/book-settlement), `<graph>::id=<kernel id>`, or
 * `-` for none. A key of the default link form `<type>(<source>-><target>)` designates a link of that type.
 */
export function parseElementRef(text: string): ElementRef | null {
  if (text.trim() === "-") return null;
  const at = text.indexOf("::");
  if (at <= 0) throw new SessionInputError(`element ref ${JSON.stringify(text)}: expected <graph>::<key> or -`);
  const graph = text.slice(0, at).trim();
  const rest = text.slice(at + 2).trim();
  return checkElement(rest.startsWith("id=") ? { graph, id: rest.slice(3) } : { graph, key: rest }, "element ref");
}

// ---------------------------------------------------------------------------------------------------------------
// Kinds and question texts

/** The kind of a pending item: a re-asked workshop question is open, an element in contradiction an arbitration. */
export function deriveKind(p: { origin?: QuestionOrigin | null; status?: string }): QuestionKind {
  if (p.origin != null && isWorkshopQuestion(p.origin)) return "open";
  return p.status === "contradiction" ? "arbitration" : "validation";
}

/** How a hub type is said in a generated question; a type the caller does not name is written as the hub wrote it. */
export interface Wording {
  type?: (type: string) => string;
  link?: (type: string) => string;
}

/** The French question of a validation, by element type (docs/FRONTEND-BUILD-BRIEF.md 1.bis). */
export function validationText(f: ElementFacts, w: Wording = {}): string {
  const x = `« ${f.label} »`;
  if (f.kind === "link")
    return `Le lien ${w.link === undefined ? f.type : `« ${w.link(f.type)} »`} entre « ${f.source ?? "?"} » et « ${f.target ?? "?"} » est-il juste ?`;
  switch (f.type) {
    case "task": {
      const details = [f.task_kind, f.lane === undefined ? undefined : `couloir ${f.lane}`].filter(
        (d) => d !== undefined,
      );
      return `L'étape ${x}${details.length > 0 ? ` (${details.join(", ")})` : ""} existe-t-elle ainsi dans la pratique ?`;
    }
    case "gateway":
      return `La décision ${x} est-elle prise ainsi, avec ces branches ?`;
    case "event":
      return `L'événement ${x} se produit-il ainsi ?`;
    case "lane":
      return `Le couloir ${x} existe-t-il ainsi, avec ces étapes ?`;
    case "process":
      return `Le processus ${x} se déroule-t-il ainsi ?`;
    case "data_object":
      return `L'objet ${x} intervient-il ainsi ?`;
    case "impact":
      return `L'impact ${x} est-il juste : le projet change-t-il bien cela ?`;
    case "anchoring_point":
      return `Le point d'ancrage ${x} est-il juste : la fonction en dépend-elle bien ainsi, avec cette couverture et ce scénario ?`;
    case "epic":
      return `L'EPIC ${x} est-il juste : regroupe-t-il bien ces étapes et répond-il à ces critères d'acceptation ?`;
    case "template":
      return `L'écran ${x} est-il utilisé ainsi dans la pratique ?`;
    case "check":
      return `Le contrôle ${x} s'applique-t-il ainsi ?`;
    default:
      return `L'élément ${x} (${w.type?.(f.type) ?? f.type}) est-il juste ainsi ?`;
  }
}

export function arbitrationText(f: ElementFacts): string {
  if (f.graph?.startsWith("initiative/") === true)
    return `La proposition de l'agent et l'expert divergent sur « ${f.label} » : qui a raison ?`;
  return `Le code et l'expert se contredisent sur « ${f.label} » : qui a raison ?`;
}

/** The generated text of a question on an element: an open question on an element asks what a validation asks. */
export function questionText(kind: QuestionKind, f: ElementFacts, w: Wording = {}): string {
  return kind === "arbitration" ? arbitrationText(f) : validationText(f, w);
}

/** The endpoint keys of a link's default natural key `<type>(<source>-><target>)`, else null. */
function linkEnds(key: string): { source: string; target: string } | null {
  const m = DEFAULT_LINK_KEY.exec(key);
  if (m === null) return null;
  const inner = key.slice((m[1] as string).length + 1, -1);
  const at = inner.indexOf("->");
  return at < 0 ? null : { source: inner.slice(0, at), target: inner.slice(at + 2) };
}

// ---------------------------------------------------------------------------------------------------------------
// Reading pending decisions and sessions

type Raw = Record<string, unknown>;

const str = (v: unknown) => (typeof v === "string" && v.trim() !== "" ? v.trim() : undefined);

const pendingRef = (v: unknown): Raw | null =>
  typeof v === "object" && v !== null && typeof (v as Raw).graph_id === "string" ? (v as Raw) : null;

function refElement(e: Raw): unknown {
  const key = str(e.natural_key);
  return {
    graph: e.graph_id,
    ...(key === undefined ? { id: e.id } : { key }),
    ...(e.kind === "link" && typeof e.type === "string" ? { link_type: e.type } : {}),
  };
}

function refFacts(e: Raw): ElementFacts | undefined {
  const type = str(e.type);
  if (type === undefined) return undefined;
  const kind = e.kind === "link" ? "link" : "node";
  const key = str(e.natural_key) ?? "";
  const ends = kind === "link" ? linkEnds(key) : null;
  return { kind, type, label: str(e.label) ?? key, ...(ends ?? {}) };
}

function checkOrigin(v: unknown): QuestionOrigin | undefined {
  const o = (typeof v === "object" && v !== null ? v : {}) as Raw;
  const [pending_id, type, natural_key, graph_id] = [o.pending_id, o.type, o.natural_key, o.graph_id].map(str);
  if (pending_id === undefined || type === undefined || natural_key === undefined || graph_id === undefined)
    return undefined;
  return { pending_id, kind: o.kind === "link" ? "link" : "node", type, natural_key, graph_id };
}

function checkFacts(v: unknown): ElementFacts | undefined {
  const o = (typeof v === "object" && v !== null ? v : {}) as Raw;
  const type = str(o.type);
  const label = str(o.label);
  if (type === undefined || label === undefined) return undefined;
  const out: ElementFacts = { kind: o.kind === "link" ? "link" : "node", type, label };
  for (const k of ["task_kind", "lane", "source", "target"] as const) {
    const x = str(o[k]);
    if (x !== undefined) out[k] = x;
  }
  return out;
}

/**
 * A list_pending_decisions item ({id, nature, element, concerns, reason, ...}). The question is about the element a
 * workshop item concerns when there is one, else the item's element; a lot, a submission or a proposal names none.
 * A re-asked workshop question keeps its own text and concerns its element, or none.
 */
function fromQueue(o: Raw, where: string): Omit<PendingDecisionInput, "nature" | "reason" | "kind"> {
  const own = pendingRef(o.element);
  const concerns = pendingRef(o.concerns);
  const subject = concerns ?? own;
  if (subject === null) {
    throw new SessionInputError(
      `${where}: this pending decision names no element (a lot, a submission or a proposal): unfold a lot first ` +
        "(lot.unfold) and select its elements; a governance decision is not a workshop question",
    );
  }
  const origin =
    own === null
      ? undefined
      : checkOrigin({
          pending_id: str(o.id) ?? own.id,
          kind: own.kind,
          type: own.type,
          natural_key: own.natural_key,
          graph_id: own.graph_id,
        });
  const reAsked = origin !== undefined && isWorkshopQuestion(origin);
  const question = reAsked && own !== null ? str(own.label) : undefined;
  const facts = refFacts(subject);
  const status = own === null ? undefined : str(own.status);
  return {
    element: reAsked && concerns === null ? null : checkElement(refElement(subject), where),
    ...(origin === undefined ? {} : { origin }),
    ...(status === undefined ? {} : { status }),
    ...(facts === undefined ? {} : { facts }),
    ...(question === undefined ? {} : { question }),
  };
}

/** A hand-written item: {element: {graph, key | id}, origin?, status?, facts?}. */
function byHand(o: Raw, where: string): Omit<PendingDecisionInput, "nature" | "reason" | "kind"> {
  const origin = checkOrigin(o.origin);
  const status = str(o.status);
  const facts = checkFacts(o.facts);
  return {
    element: checkElement(o.element, where),
    ...(origin === undefined ? {} : { origin }),
    ...(status === undefined ? {} : { status }),
    ...(facts === undefined ? {} : { facts }),
  };
}

/**
 * A selection of pending decisions, already parsed from JSON: an array of PendingDecisionInput, or {items: [...]}; a
 * list_pending_decisions page (or a selection of its items) is read as is. Every item comes out with its kind, given
 * or derived. `where` names the source in the errors.
 */
export function parsePending(parsed: unknown, where = "pending decisions"): PendingDecisionInput[] {
  const list = Array.isArray(parsed) ? parsed : (parsed as { items?: unknown } | null)?.items;
  if (!Array.isArray(list)) throw new SessionInputError(`${where}: expected an array of items or {items: [...]}`);
  return list.map((raw, i) => {
    const o = (typeof raw === "object" && raw !== null ? raw : {}) as Raw;
    const at = `${where}: item ${i}`;
    if (!(NATURES as readonly unknown[]).includes(o.nature))
      throw new SessionInputError(`${at}: nature must be one of ${NATURES.join(", ")}`);
    if (o.kind !== undefined && !(QUESTION_KINDS as readonly unknown[]).includes(o.kind))
      throw new SessionInputError(`${at}: kind must be one of ${QUESTION_KINDS.join(", ")}`);
    const reason = str(o.reason);
    const fromQueueItem = typeof o.element !== "object" || o.element === null || !("graph" in o.element);
    const read = fromQueueItem ? fromQueue(o, at) : byHand(o, at);
    const question = str(o.question) ?? read.question;
    if (reason === undefined && question === undefined && read.facts === undefined)
      throw new SessionInputError(`${at}: a question text, a reason or the element's facts are required`);
    return {
      ...read,
      nature: o.nature as Nature,
      kind: (o.kind as QuestionKind | undefined) ?? deriveKind(read),
      ...(reason === undefined ? {} : { reason }),
      ...(question === undefined ? {} : { question }),
    };
  });
}

/** A question stored before the kinds (2026-10-16) is a validation; an answer's choice is then its verdict. */
function normaliseQuestion(q: SessionQuestion): SessionQuestion {
  const kind = (QUESTION_KINDS as readonly unknown[]).includes(q.kind) ? q.kind : "validation";
  const a = q.answer;
  return {
    ...q,
    kind,
    origin: q.origin ?? null,
    answer: a === null ? null : { ...a, choice: a.choice ?? a.verdict, confirms: a.confirms === true },
  };
}

/** A session read back from its holder (a file, localStorage): refused unless it is of SESSION_FORMAT. */
export function parseSession(value: unknown, where = "session"): Session {
  if ((value as Partial<Session> | null)?.format !== SESSION_FORMAT)
    throw new SessionInputError(`${where} is not a ${SESSION_FORMAT} file`);
  const s = value as Session;
  return { ...s, questions: (s.questions ?? []).map(normaliseQuestion) };
}

/** The id of the n-th session of an application on a date: <application>-<date>-<n>. */
export const sessionId = (application: string, date: string, n: number) => `${application}-${date}-${n}`;

/** The next n among the ids of the sessions already held (other applications and dates are ignored). */
export function nextSessionNumber(ids: Iterable<string>, application: string, date: string): number {
  const prefix = `${application}-${date}-`;
  let max = 0;
  for (const id of ids) {
    if (!id.startsWith(prefix)) continue;
    const n = Number(id.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return max + 1;
}

// ---------------------------------------------------------------------------------------------------------------
// Mutations

export interface OpenInput {
  application: string;
  title: string;
  expert: string;
  audience: string;
  date: string;
  n: number;
  pending?: readonly PendingDecisionInput[];
  /** How the generated questions say a type and a link type (the screens pass their French tables). */
  wording?: Wording;
}

/**
 * Opens a session with one question per pending decision: its kind (given, else derived), its text (given, else
 * generated from the kind and the element's facts, else the reason) and its origin.
 */
export function openSession(i: OpenInput): Session {
  if (!APPLICATION.test(i.application))
    throw new Error(`application ${JSON.stringify(i.application)} must match ${APPLICATION.source}`);
  if (!DATE.test(i.date)) throw new Error(`date ${JSON.stringify(i.date)} must be YYYY-MM-DD`);
  if (!(AUDIENCES as readonly string[]).includes(i.audience))
    throw new Error(`audience must be one of ${AUDIENCES.join(", ")}`);
  if (i.title.trim() === "" || i.expert.trim() === "") throw new Error("a title and an expert are required");
  const s: Session = {
    format: SESSION_FORMAT,
    application: i.application,
    id: sessionId(i.application, i.date, i.n),
    title: i.title.trim(),
    expert: i.expert.trim(),
    audience: i.audience as Audience,
    date: i.date,
    state: "open",
    questions: [],
    notes: [],
    batch: [],
    closed_at: null,
  };
  for (const p of i.pending ?? []) {
    const kind = p.kind ?? deriveKind(p);
    const text =
      p.question ??
      (p.facts === undefined
        ? (p.reason as string)
        : questionText(kind, { ...(p.element === null ? {} : { graph: p.element.graph }), ...p.facts }, i.wording));
    addQuestion(s, p.element, text, p.nature, p.reason ?? null, { kind, origin: p.origin ?? null });
  }
  return s;
}

function assertOpen(s: Session): void {
  if (s.state !== "open") throw new Error(`session ${s.id} is closed`);
}

/** Adds a question; a validation unless `extra.kind` says otherwise. */
export function addQuestion(
  s: Session,
  element: ElementRef | null,
  text: string,
  nature: Nature = "question_to_ask",
  reason: string | null = null,
  extra: { kind?: QuestionKind; origin?: QuestionOrigin | null } = {},
): SessionQuestion {
  assertOpen(s);
  if (text.trim() === "") throw new Error("a question needs a text");
  if (!(NATURES as readonly string[]).includes(nature)) throw new Error(`nature must be one of ${NATURES.join(", ")}`);
  const kind = extra.kind ?? "validation";
  if (!(QUESTION_KINDS as readonly string[]).includes(kind))
    throw new Error(`kind must be one of ${QUESTION_KINDS.join(", ")}`);
  const q: SessionQuestion = {
    id: `q${s.questions.length + 1}`,
    kind,
    origin: extra.origin ?? null,
    element,
    nature,
    reason,
    text: text.trim(),
    answer: null,
  };
  s.questions.push(q);
  return q;
}

function nextNoteId(s: Session): string {
  const n = s.notes.map((x) => Number(x.id.slice(1))).filter((x) => Number.isInteger(x));
  return `n${n.length === 0 ? 1 : Math.max(...n) + 1}`;
}

export function addNote(
  s: Session,
  text: string,
  element: ElementRef | null,
  reason: NoteReason = "follow_up",
  question: string | null = null,
): SessionNote {
  assertOpen(s);
  if (text.trim() === "") throw new Error("a note needs a text");
  if (question !== null && !s.questions.some((q) => q.id === question))
    throw new Error(`no question ${question} in ${s.id}`);
  const n: SessionNote = { id: nextNoteId(s), text: text.trim(), reason, element, question };
  s.notes.push(n);
  return n;
}

export interface AnswerOptions {
  /** An open answer that confirms the element as it stands (the effects of a yes are added). */
  confirms?: boolean;
  /**
   * Arbitration: the side the code's evidence is on (codeSide of get_evidence); supports when absent, as when the
   * code asserts the element and a human or a document contradicts it.
   */
  codeSide?: Polarity;
}

/** The answers that need a text, and what the text is. */
const NEEDS_TEXT: Partial<Record<AnswerChoice, string>> = {
  no: "the correction",
  free: "what the expert said",
  answer: "what the expert said",
  expert_right: "why the expert is right",
};

const KIND_ARTICLE: Record<QuestionKind, string> = {
  open: "an open",
  validation: "a validation",
  arbitration: "an arbitration",
};

function verdictOf(choice: AnswerChoice, codeSide: Polarity): Verdict {
  switch (choice) {
    case "answer":
    case "not_applicable":
      return "free";
    case "code_right":
      return codeSide === "supports" ? "yes" : "no";
    case "expert_right":
      return codeSide === "supports" ? "no" : "yes";
    default:
      return choice;
  }
}

/**
 * Records (or replaces) the answer to a question, one of the choices of its kind (ANSWER_CHOICES):
 * - open: answer (the text required; verdict free, a note free_answer; `confirms` adds the effects of a yes), unknown
 *   (a note expert_to_find), not_applicable (verdict free with the text "Sans objet", no note); "free" reads as answer;
 * - validation: yes, no (the correction required; on a link a note follow_up), unknown (a note expert_to_find), free
 *   (the text required, a note free_answer);
 * - arbitration: code_right (verdict yes when the code supports the element, no when it contradicts it, see
 *   `codeSide`), expert_right (the other verdict, the text required), unknown (a note expert_to_find).
 */
export function answerQuestion(
  s: Session,
  qid: string,
  choice: string,
  text: string,
  at: string,
  options: AnswerOptions = {},
): SessionAnswer {
  assertOpen(s);
  const q = s.questions.find((x) => x.id === qid.toLowerCase());
  if (q === undefined) throw new Error(`no question ${qid} in session ${s.id} (it has q1 to q${s.questions.length})`);
  const allowed: readonly string[] = ANSWER_CHOICES[q.kind];
  const c = q.kind === "open" && choice === "free" ? "answer" : choice;
  if (!allowed.includes(c))
    throw new Error(
      `${JSON.stringify(choice)} is not an answer to ${q.id}, ${KIND_ARTICLE[q.kind]} question: ${allowed.join(", ")}`,
    );
  const ch = c as AnswerChoice;
  const t = text.trim();
  const need = NEEDS_TEXT[ch];
  if (need !== undefined && t === "") throw new Error(`a ${ch} answer needs a text (${need})`);
  const confirms = options.confirms === true;
  if (confirms && ch !== "answer") throw new Error("only the answer to an open question confirms its element");
  if (confirms && q.element === null) throw new Error(`${q.id} concerns no element: there is nothing to confirm`);
  if (q.answer?.note) s.notes = s.notes.filter((n) => n.id !== q.answer?.note);
  const reason: NoteReason | null =
    ch === "unknown"
      ? "expert_to_find"
      : ch === "free" || ch === "answer"
        ? "free_answer"
        : ch === "no" && q.element && isLink(q.element)
          ? "follow_up"
          : null;
  const note = reason === null ? null : addNote(s, t === "" ? q.text : t, q.element, reason, q.id);
  q.answer = {
    choice: ch,
    verdict: verdictOf(ch, options.codeSide ?? "supports"),
    text: ch === "not_applicable" ? NOT_APPLICABLE_TEXT : t,
    at,
    note: note?.id ?? null,
    confirms,
  };
  return q.answer;
}

/** to_do, expert_to_find (unknown), contradiction (a no of a validation), else answered (an arbitration settles). */
export function questionState(q: SessionQuestion): QuestionState {
  const v = q.answer?.verdict;
  if (v === undefined) return "to_do";
  if (v === "unknown") return "expert_to_find";
  if (v === "no" && q.kind !== "arbitration") return "contradiction";
  return "answered";
}

export interface AnswerEffects {
  /** The link the closure writes from the answer node to the element (never to a link). */
  link: "decides" | "contradicts" | null;
  /** The human evidence the closure deposits on the element, and whether it overrules the evidence of the other side. */
  evidence: { polarity: Polarity; overrules: boolean } | null;
  /** The question node of a re-asked workshop question is re-sent with state answered and leaves the queue. */
  closesOrigin: boolean;
}

/**
 * What the closure writes for an answered question: a yes of a validation and a confirming open answer decide and
 * deposit human evidence that supports; a no of a validation contradicts (no evidence: the element is contradicted,
 * not settled); an arbitration deposits human evidence of the chosen side that overrules the other side (DESIGN 4.6),
 * with a decides link when it sides with the element. unknown, free and an open answer alone change nothing on the
 * element.
 */
export function answerEffects(q: SessionQuestion): AnswerEffects {
  const a = q.answer;
  if (a === null) return { link: null, evidence: null, closesOrigin: false };
  const closesOrigin = q.origin !== null && isWorkshopQuestion(q.origin);
  const onElement = q.element !== null;
  const onNode = q.element !== null && !isLink(q.element);
  if (q.kind === "arbitration" && (a.choice === "code_right" || a.choice === "expert_right")) {
    const holds = a.verdict === "yes";
    return {
      link: holds && onNode ? "decides" : null,
      evidence: onElement ? { polarity: holds ? "supports" : "contradicts", overrules: true } : null,
      closesOrigin,
    };
  }
  if (q.kind !== "arbitration" && (a.verdict === "yes" || a.confirms)) {
    return {
      link: onNode ? "decides" : null,
      evidence: onElement ? { polarity: "supports", overrules: false } : null,
      closesOrigin,
    };
  }
  if (q.kind === "validation" && a.verdict === "no") {
    return { link: onNode ? "contradicts" : null, evidence: null, closesOrigin };
  }
  return { link: null, evidence: null, closesOrigin };
}

/** Evidence families that read the system itself (the code side of an arbitration). */
const CODE_FAMILIES: ReadonlySet<string> = new Set(["code", "configuration", "contract", "tool"]);

/**
 * The side the code is on, from get_evidence: contradicts when only the contrary evidence holds code (code,
 * configuration, contract, tool), else supports (the code asserts the element, a human or a document contradicts it).
 */
export function codeSide(e: {
  supports: readonly { family: string }[];
  contradicts: readonly { family: string }[];
}): Polarity {
  const code = (list: readonly { family: string }[]) => list.some((x) => CODE_FAMILIES.has(x.family));
  return code(e.contradicts) && !code(e.supports) ? "contradicts" : "supports";
}

export interface RecapQuestion {
  id: string;
  state: QuestionState;
  kind: QuestionKind;
  origin: QuestionOrigin | null;
  element: ElementRef | null;
  nature: Nature;
  text: string;
  answer: SessionAnswer | null;
}

export interface RecapData {
  id: string;
  state: Session["state"];
  title: string;
  expert: string;
  date: string;
  audience: Audience;
  counts: { questions: number; yes: number; no: number; unknown: number; free: number; to_do: number; notes: number };
  questions: RecapQuestion[];
  notes: SessionNote[];
  batch: BatchEntry[];
}

/** What a recap shows (the CLI's `show`, the frontend's closure screen). */
export function recapData(s: Session): RecapData {
  const count = (v: Verdict) => s.questions.filter((q) => q.answer?.verdict === v).length;
  return {
    id: s.id,
    state: s.state,
    title: s.title,
    expert: s.expert,
    date: s.date,
    audience: s.audience,
    counts: {
      questions: s.questions.length,
      yes: count("yes"),
      no: count("no"),
      unknown: count("unknown"),
      free: count("free"),
      to_do: s.questions.filter((q) => q.answer === null).length,
      notes: s.notes.length,
    },
    questions: s.questions.map((q) => ({
      id: q.id,
      state: questionState(q),
      kind: q.kind,
      origin: q.origin,
      element: q.element,
      nature: q.nature,
      text: q.text,
      answer: q.answer,
    })),
    notes: s.notes,
    batch: s.batch,
  };
}

/** The recap as text lines (the CLI's `show`). */
export function recap(s: Session): string[] {
  const r = recapData(s);
  const c = r.counts;
  const lines = [
    `session ${r.id} (${r.state}) "${r.title}" with ${r.expert}, ${r.date}, audience ${r.audience}`,
    `questions ${c.questions}: yes ${c.yes}, no ${c.no}, unknown ${c.unknown}, free ${c.free}, ` +
      `to do ${c.to_do}; notes ${c.notes}`,
  ];
  for (const q of r.questions) {
    lines.push(`  ${q.id} [${q.state}] ${formatElement(q.element)} (${q.nature}, ${q.kind}): ${q.text}`);
    const a = q.answer;
    if (a) {
      const how = `${a.choice}${a.choice === a.verdict ? "" : ` (${a.verdict})`}${a.confirms ? ", confirms" : ""}`;
      lines.push(`     ${how}${a.text === "" ? "" : `: ${a.text}`}`);
    }
  }
  for (const n of r.notes)
    lines.push(`  ${n.id} [${n.reason}]${n.question ? ` (${n.question})` : ""} ${formatElement(n.element)}: ${n.text}`);
  for (const b of r.batch)
    lines.push(
      `  submitted ${b.graph}: ${b.submission_id} ${b.status}${b.review_reasons.length ? ` (${b.review_reasons.join(", ")})` : ""}`,
    );
  return lines;
}
