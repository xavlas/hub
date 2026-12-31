// Closing a session builds a batch of submissions (docs/FOUNDATIONS-BRIEF.md 1.ter): one on workshop/<application>
// holding the session, its questions, answers and notes with their contains, concerns, decides and contradicts
// links, and the question node of each re-asked question re-sent with state answered; then one evidence-only
// submission per graph touched by an answer that deposits human evidence (a yes, a confirming open answer, an
// arbitration), whose citation names the session key and the question id. A submission targets one graph, so there
// is no multi-graph submission: the closure sends them in order. What the batch needs from the hub (the re-asked
// question nodes, the evidence an arbitration overrules, the version of the workshop graph) is read first by
// readBatchContext; buildBatch stays pure.
import type { AttrValue, DeltaItem, EvidenceSpec, SubmissionHeader, ToolOutputs } from "@kanopai/server/contract";
import { LIMITS } from "@kanopai/server/contract";
import {
  answerEffects,
  answerKey,
  type ElementRef,
  isLink,
  isWorkshopQuestion,
  noteKey,
  type Polarity,
  questionKey,
  questionState,
  type Session,
  sessionKey,
  sessionUri,
  toRef,
  workshopGraph,
} from "./session.ts";
import { type McpCall, toolErrorCode } from "./submit.ts";

/** The version a new workshop graph starts at; an existing graph is written in its own version (readBatchContext). */
export const WORKSHOP_ONTOLOGY = "workshop@1.1.0";
export const TOOL = { name: "kanopai-workshop", version: "0.1.0" } as const;

export interface BatchOptions {
  /** An applied submission that already carries the answers as human evidence: cited, nothing re-deposited. */
  citeSubmission: string | null;
  /** Deposit no evidence on the elements (the workshop submission only). */
  noEvidence: boolean;
  /** Person recorded in the origin (header.on_behalf_of). */
  onBehalfOf: string | null;
}

/** A node read back from the hub, to be re-sent whole. */
export interface StoredNode {
  natural_key: string;
  type: string;
  attributes: Record<string, AttrValue>;
}

/** What the closure reads from the hub before building the batch (readBatchContext). */
export interface BatchContext {
  /** The question node each re-asked question came from, by question id (absent when the hub no longer holds it). */
  origins: Record<string, StoredNode>;
  /** The evidence ids each arbitration overrules (the other side of the element), by question id. */
  overrules: Record<string, string[]>;
  /**
   * The ontology of the workshop submission: the version of the existing workshop graph, else WORKSHOP_ONTOLOGY. A
   * graph changes version only by a replace, which workshop forbids, so a graph written in 1.0.0 stays in 1.0.0.
   */
  ontology: string;
}

export const NO_CONTEXT: BatchContext = { origins: {}, overrules: {}, ontology: WORKSHOP_ONTOLOGY };

/** An evidence-only submission on the graph of the elements; its header's ontology comes from get_graph. */
export interface EvidencePart {
  graph: string;
  title: string;
  items: DeltaItem[];
}

export interface Batch {
  workshop: { header: SubmissionHeader; items: DeltaItem[] };
  evidence: EvidencePart[];
}

const SHARED = [{ ref: "session" }];
/** Pages of get_evidence read for one arbitration (LIMITS.evidencePageMax each). */
const EVIDENCE_PAGES = 20;

/** The mark a re-asked question's node receives in its reason once answered. */
export const answeredIn = (sid: string) => `répondue en séance ${sid}`;

function elementAttributes(e: ElementRef | null): Record<string, AttrValue> {
  if (e === null) return {};
  const out: Record<string, AttrValue> = { element_graph: e.graph };
  if (e.key !== undefined) out.element_key = e.key;
  if (e.id !== undefined) out.element_id = e.id;
  if (e.link_type !== undefined) out.element_link_type = e.link_type;
  return out;
}

const node = (key: string, type: string, attributes: Record<string, AttrValue>): DeltaItem => ({
  op: "upsert_node",
  key,
  type,
  attributes,
  evidence: SHARED,
});

const link = (type: string, source: string, target: ElementRef | string): DeltaItem => ({
  op: "upsert_link",
  type,
  source: { key: source },
  target: typeof target === "string" ? { key: target } : toRef(target),
  evidence: SHARED,
});

/** The question node of an earlier session, whole, with state answered and the session marked in its reason. */
function answeredOrigin(sid: string, origin: StoredNode): DeltaItem {
  const mark = answeredIn(sid);
  const old = typeof origin.attributes.reason === "string" ? origin.attributes.reason.trim() : "";
  const reason = old === "" ? mark : old.includes(mark) ? old : `${old} · ${mark}`;
  return node(origin.natural_key, origin.type, { ...origin.attributes, state: "answered", reason });
}

export function sessionHeader(
  s: Session,
  o: Pick<BatchOptions, "citeSubmission" | "onBehalfOf">,
  ontology: string = WORKSHOP_ONTOLOGY,
): SubmissionHeader {
  const session: EvidenceSpec = {
    family: "human",
    target: { uri: sessionUri(s.id) },
    note: `Workshop session ${s.id} with ${s.expert} on ${s.date}`,
    ...(o.citeSubmission === null ? {} : { citation: `answers applied by submission ${o.citeSubmission}` }),
  };
  return {
    graph: workshopGraph(s.application),
    ontology,
    title: `Workshop session ${s.id}: ${s.title}`,
    scope: [`application:${s.application}`],
    tool: { ...TOOL, run_id: s.id },
    evidence_catalog: { session },
    ...(o.onBehalfOf === null ? {} : { on_behalf_of: { person: o.onBehalfOf } }),
  };
}

/**
 * The workshop delta of a session, written with state closed. A re-asked question concerns the question node it came
 * from; once answered, that node is re-sent whole with state answered so that it leaves the queue.
 */
export function workshopItems(
  s: Session,
  o: Pick<BatchOptions, "citeSubmission">,
  ctx: BatchContext = NO_CONTEXT,
): DeltaItem[] {
  const sid = s.id;
  const sk = sessionKey(sid);
  const items: DeltaItem[] = [
    node(sk, "session", {
      session: sid,
      title: s.title,
      audience: s.audience,
      expert: s.expert,
      date: s.date,
      state: "closed",
    }),
  ];
  const links: DeltaItem[] = [];
  for (const q of s.questions) {
    const qk = questionKey(sid, q.id);
    items.push(
      node(qk, "question", {
        session: sid,
        question_id: q.id,
        text: q.text,
        nature: q.nature,
        state: questionState(q),
        ...(q.reason === null ? {} : { reason: q.reason }),
        ...elementAttributes(q.element),
      }),
    );
    links.push(link("contains", sk, qk));
    const onNode = q.element !== null && !isLink(q.element) ? q.element : null;
    if (onNode) links.push(link("concerns", qk, onNode));
    const origin = ctx.origins[q.id];
    if (origin !== undefined) links.push(link("concerns", qk, origin.natural_key));
    const a = q.answer;
    if (a === null) continue;
    const ak = answerKey(sid, q.id);
    let text = a.text;
    if (o.citeSubmission !== null && !text.includes(o.citeSubmission))
      text = `${text}${text === "" ? "" : " "}[${o.citeSubmission}]`;
    items.push(
      node(ak, "answer", {
        session: sid,
        question_id: q.id,
        verdict: a.verdict,
        by: s.expert,
        at: a.at,
        ...(text === "" ? {} : { text }),
        ...(o.citeSubmission === null ? {} : { cites_submission: o.citeSubmission }),
      }),
    );
    links.push(link("contains", qk, ak));
    const effects = answerEffects(q);
    if (onNode && effects.link !== null) links.push(link(effects.link, ak, onNode));
    if (origin !== undefined && effects.closesOrigin) items.push(answeredOrigin(sid, origin));
  }
  for (const n of s.notes) {
    const nk = noteKey(sid, n.id);
    items.push(
      node(nk, "note", {
        session: sid,
        note_id: n.id,
        text: n.text,
        reason: n.reason,
        state: "open",
        ...(n.question === null ? {} : { question_id: n.question }),
        ...elementAttributes(n.element),
      }),
    );
    links.push(link("contains", sk, nk));
    if (n.question !== null) links.push(link("concerns", nk, questionKey(sid, n.question)));
    if (n.element !== null && !isLink(n.element)) links.push(link("concerns", nk, n.element));
  }
  return [...items, ...links];
}

/**
 * One evidence-only part per graph touched by an answer that deposits human evidence (answerEffects): supports for a
 * yes and a confirming open answer; the chosen side for an arbitration, with overrules listing the evidence of the
 * other side (ctx). None with citeSubmission or noEvidence.
 */
export function evidenceParts(
  s: Session,
  o: Pick<BatchOptions, "citeSubmission" | "noEvidence">,
  ctx: BatchContext = NO_CONTEXT,
): EvidencePart[] {
  if (o.noEvidence || o.citeSubmission !== null) return [];
  const byGraph = new Map<string, DeltaItem[]>();
  for (const q of s.questions) {
    const deposit = answerEffects(q).evidence;
    if (deposit === null || q.answer === null || q.element === null) continue;
    const overrules = deposit.overrules ? (ctx.overrules[q.id] ?? []) : [];
    const evidence: EvidenceSpec = {
      family: "human",
      polarity: deposit.polarity,
      target: { element: { key: answerKey(s.id, q.id), graph: workshopGraph(s.application) } },
      citation: `${sessionKey(s.id)} ${q.id}`,
      note: (q.answer.text === "" ? q.text : q.answer.text).slice(0, 2000),
      ...(overrules.length === 0 ? {} : { overrules }),
    };
    const list = byGraph.get(q.element.graph) ?? [];
    list.push({ op: "add_evidence", ref: toRef(q.element), evidence: [evidence] });
    byGraph.set(q.element.graph, list);
  }
  return [...byGraph.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([graph, items]) => ({ graph, title: `Workshop session ${s.id}: human evidence of the answers`, items }));
}

/** The ids of the evidence on the other side of `polarity` (get_evidence, every page up to EVIDENCE_PAGES). */
async function otherSide(call: McpCall, e: ElementRef, polarity: Polarity): Promise<string[]> {
  const ids = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < EVIDENCE_PAGES; page++) {
    const r: ToolOutputs["get_evidence"] = await call("get_evidence", {
      ref: toRef(e),
      limit: LIMITS.evidencePageMax,
      ...(cursor === null ? {} : { cursor }),
    });
    for (const x of polarity === "supports" ? r.contradicts : r.supports) ids.add(x.id);
    cursor = r.next_cursor;
    if (cursor === null) break;
  }
  return [...ids];
}

/**
 * What the batch needs from the hub, read through the injected call: the version of this application's workshop graph
 * (get_graph; a graph not yet created starts at WORKSHOP_ONTOLOGY), the question node of each re-asked question of that
 * graph (get_element; one the hub no longer holds is skipped), and for each arbitration the ids of the evidence on the
 * other side of the chosen one (get_evidence), unless no evidence is deposited.
 */
export async function readBatchContext(
  s: Session,
  call: McpCall,
  o: Pick<BatchOptions, "citeSubmission" | "noEvidence">,
): Promise<BatchContext> {
  const graph = workshopGraph(s.application);
  const ctx: BatchContext = { origins: {}, overrules: {}, ontology: await workshopOntology(call, graph) };
  const deposits = !o.noEvidence && o.citeSubmission === null;
  for (const q of s.questions) {
    const origin = q.origin;
    if (origin !== null && isWorkshopQuestion(origin) && origin.graph_id === graph) {
      try {
        const e = await call("get_element", { ref: { key: origin.natural_key, graph } });
        if (e.kind === "node" && !e.retired)
          ctx.origins[q.id] = { natural_key: e.natural_key, type: e.type, attributes: e.attributes };
      } catch (err) {
        if (toolErrorCode(err) !== "NOT_FOUND") throw err;
      }
    }
    const deposit = answerEffects(q).evidence;
    if (deposits && deposit?.overrules === true && q.element !== null)
      ctx.overrules[q.id] = await otherSide(call, q.element, deposit.polarity);
  }
  return ctx;
}

/** The ontology ref of the workshop graph when it exists, else WORKSHOP_ONTOLOGY. */
async function workshopOntology(call: McpCall, graph: string): Promise<string> {
  try {
    const g = await call("get_graph", { graph_id: graph });
    return `${g.ontology}@${g.ontology_version}`;
  } catch (err) {
    if (toolErrorCode(err) !== "NOT_FOUND") throw err;
    return WORKSHOP_ONTOLOGY;
  }
}

export function evidenceHeader(
  s: Session,
  part: EvidencePart,
  ontology: string,
  onBehalfOf: string | null,
): SubmissionHeader {
  return {
    graph: part.graph,
    ontology,
    title: part.title,
    tool: { ...TOOL, run_id: s.id },
    ...(onBehalfOf === null ? {} : { on_behalf_of: { person: onBehalfOf } }),
  };
}

export function buildBatch(s: Session, o: BatchOptions, ctx: BatchContext = NO_CONTEXT): Batch {
  return {
    workshop: { header: sessionHeader(s, o, ctx.ontology), items: workshopItems(s, o, ctx) },
    evidence: evidenceParts(s, o, ctx),
  };
}
