// The closing batch: one workshop submission (session, questions, answers, notes, contains / concerns / decides /
// contradicts links), one evidence-only submission per graph touched by a yes, no evidence for no, unknown and free;
// the three kinds (the question node of a re-asked question closed, Sans objet without note, a confirming open
// answer, an arbitration overruling the other side); and every item passes the kernel's own validation against the
// published catalog (workshop, process, functional), and the questions on screens, checks and impacts against
// workshop@1.1.0 (refused by 1.0.0).
import type { DeltaItem, EvidenceSpec } from "@kanopai/server/contract";
import { describe, expect, it } from "vitest";
import { type BatchContext, buildBatch, evidenceHeader, type StoredNode, WORKSHOP_ONTOLOGY } from "../src/batch.ts";
import { CHECK, fieldSession, IMPACT, kindsSession, SID, sampleSession, TEMPLATE } from "./sample.ts";
import { allows, crossGraphLinks, errorsOf } from "./validate.ts";

const opts = { citeSubmission: null, noEvidence: false, onBehalfOf: null };
const links = (items: readonly DeltaItem[], type: string) =>
  items.flatMap((i) => (i.op === "upsert_link" && i.type === type ? [i] : []));

describe("closing batch", () => {
  const s = sampleSession();
  const batch = buildBatch(s, opts);
  const w = batch.workshop.items;

  it("writes one workshop submission with the session closed, its questions, answers and notes", () => {
    expect(batch.workshop.header).toMatchObject({
      graph: "workshop/toyapp",
      ontology: "workshop@1.1.0",
      scope: ["application:toyapp"],
      evidence_catalog: { session: { family: "human", target: { uri: `kanopai-workshop:${SID}` } } },
    });
    const count = (t: string) => w.filter((i) => i.op === "upsert_node" && i.type === t).length;
    expect([count("session"), count("question"), count("answer"), count("note")]).toEqual([1, 7, 6, 4]);
    const session = w.find((i) => i.op === "upsert_node" && i.type === "session");
    expect(session).toMatchObject({ key: `session:${SID}`, attributes: { state: "closed", audience: "business" } });
    expect(w.find((i) => i.op === "upsert_node" && i.key === `question:${SID}/q7`)).toMatchObject({
      attributes: { state: "to_do", nature: "question_to_ask" },
    });
    expect(w.find((i) => i.op === "upsert_node" && i.key === `question:${SID}/q6`)).toMatchObject({
      attributes: {
        state: "contradiction",
        element_graph: "process/toyapp",
        element_link_type: "sequence_flow",
      },
    });
  });

  it("links a yes with decides, a no with contradicts, and never targets a link", () => {
    expect(links(w, "decides").map((l) => [l.source, l.target])).toEqual([
      [{ key: `answer:${SID}/q1` }, { key: "task:settle-toy-order/book", graph: "process/toyapp" }],
      [{ key: `answer:${SID}/q5` }, { key: "requirement:TOY-010", graph: "functional/toyapp" }],
    ]);
    expect(links(w, "contradicts").map((l) => [l.source, l.target])).toEqual([
      [{ key: `answer:${SID}/q2` }, { key: "task:settle-toy-order/pay", graph: "process/toyapp" }],
    ]);
    for (const l of links(w, "concerns")) expect("link_type" in l.target).toBe(false);
    expect(links(w, "concerns")).toHaveLength(5 + 3 + 2);
    expect(links(w, "contains")).toHaveLength(7 + 6 + 4);
  });

  it("opens a note for unknown (expert_to_find) and free (free_answer)", () => {
    const notes = w.flatMap((i) => (i.op === "upsert_node" && i.type === "note" ? [i.attributes] : []));
    expect(notes.map((a) => [a?.reason, a?.state, a?.question_id ?? null])).toEqual([
      ["expert_to_find", "open", "q3"],
      ["free_answer", "open", "q4"],
      ["follow_up", "open", "q6"],
      ["follow_up", "open", null],
    ]);
  });

  it("deposits human evidence for every yes only, one submission per touched graph", () => {
    expect(batch.evidence.map((p) => [p.graph, p.items.length])).toEqual([
      ["functional/toyapp", 1],
      ["process/toyapp", 1],
    ]);
    expect(batch.evidence[1]?.items[0]).toEqual({
      op: "add_evidence",
      ref: { key: "task:settle-toy-order/book", graph: "process/toyapp" },
      evidence: [
        {
          family: "human",
          polarity: "supports",
          target: { element: { key: `answer:${SID}/q1`, graph: "workshop/toyapp" } },
          citation: `session:${SID} q1`,
          note: "Is booking the first step?",
        },
      ],
    });
  });

  it("cites an applied submission instead of depositing evidence (session 1)", () => {
    const cited = buildBatch(s, { ...opts, citeSubmission: "s-20261015T140948Z-6a07a9815d29088c" });
    expect(cited.evidence).toEqual([]);
    const answer = cited.workshop.items.find((i) => i.op === "upsert_node" && i.key === `answer:${SID}/q5`);
    expect(answer).toMatchObject({
      attributes: {
        cites_submission: "s-20261015T140948Z-6a07a9815d29088c",
        text: "Still applies. [s-20261015T140948Z-6a07a9815d29088c]",
      },
    });
    expect(buildBatch(s, { ...opts, noEvidence: true }).evidence).toEqual([]);
    expect(errorsOf(cited.workshop.header, cited.workshop.items)).toEqual([]);
  });

  it("passes the kernel's validation against the published catalog", () => {
    expect(errorsOf(batch.workshop.header, w)).toEqual([]);
    const process = batch.evidence.find((p) => p.graph === "process/toyapp");
    const functional = batch.evidence.find((p) => p.graph === "functional/toyapp");
    if (!process || !functional) throw new Error("missing evidence part");
    expect(errorsOf(evidenceHeader(s, process, "process@1.0.0", "operator"), process.items)).toEqual([]);
    expect(errorsOf(evidenceHeader(s, functional, "functional@1.0.0", null), functional.items)).toEqual([]);
  });

  it("keeps the version of an existing workshop graph (a graph written in 1.0.0 cannot migrate)", () => {
    const old = buildBatch(s, opts, { origins: {}, overrules: {}, ontology: "workshop@1.0.0" });
    expect(old.workshop.header.ontology).toBe("workshop@1.0.0");
    expect(errorsOf(old.workshop.header, old.workshop.items)).toEqual([]);
  });

  it("is refused by the kernel when a verdict is not in the ontology", () => {
    const broken = w.map((i) =>
      i.op === "upsert_node" && i.type === "answer" ? { ...i, attributes: { ...i.attributes, verdict: "maybe" } } : i,
    );
    expect(errorsOf(batch.workshop.header, broken)).toHaveLength(6);
  });
});

const OLD = "toyapp-2026-10-14-1";
/** The question node of the earlier session as get_element reads it (its ontology attributes). */
const oldQuestion = (qid: string, reason?: string): StoredNode => ({
  natural_key: `question:${OLD}/${qid}`,
  type: "question",
  attributes: {
    session: OLD,
    question_id: qid,
    text: `Old question ${qid}`,
    nature: "question_to_ask",
    state: "expert_to_find",
    element_graph: "process/toyapp",
    element_key: "task:settle-toy-order/archive",
    ...(reason === undefined ? {} : { reason }),
  },
});

describe("closing batch of the three kinds", () => {
  const s = kindsSession();
  const ctx: BatchContext = {
    origins: { q1: oldQuestion("q3", "expert to find"), q2: oldQuestion("q5") },
    overrules: { q4: ["e-contrary-1"], q5: ["e-code-1", "e-document-2"] },
    ontology: WORKSHOP_ONTOLOGY,
  };
  const batch = buildBatch(s, opts, ctx);
  const w = batch.workshop.items;
  const nodeOf = (key: string) => w.find((i) => i.op === "upsert_node" && i.key === key);

  it("re-sends the question a re-asked one came from, whole, answered and marked, so that it leaves the queue", () => {
    expect(nodeOf(`question:${OLD}/q3`)).toEqual({
      op: "upsert_node",
      key: `question:${OLD}/q3`,
      type: "question",
      attributes: {
        ...oldQuestion("q3").attributes,
        state: "answered",
        reason: `expert to find · répondue en séance ${SID}`,
      },
      evidence: [{ ref: "session" }],
    });
    expect(nodeOf(`question:${OLD}/q5`)).toMatchObject({
      attributes: { text: "Old question q5", state: "answered", reason: `répondue en séance ${SID}` },
    });
    // the new question concerns the old one
    expect(
      links(w, "concerns")
        .filter((l) => "key" in l.target && String(l.target.key).startsWith(`question:${OLD}`))
        .map((l) => [l.source, l.target]),
    ).toEqual([
      [{ key: `question:${SID}/q1` }, { key: `question:${OLD}/q3` }],
      [{ key: `question:${SID}/q2` }, { key: `question:${OLD}/q5` }],
    ]);
    // marked once, whatever the number of closures
    const again = buildBatch(s, opts, { ...ctx, origins: { q1: oldQuestion("q3", `x · répondue en séance ${SID}`) } });
    expect(again.workshop.items.find((i) => i.op === "upsert_node" && i.key === `question:${OLD}/q3`)).toMatchObject({
      attributes: { reason: `x · répondue en séance ${SID}` },
    });
    // without the context (the hub no longer holds it), nothing of the old question is written
    expect(
      buildBatch(s, opts).workshop.items.some(
        (i) => "key" in i && String(i.key).startsWith("question:toyapp-2026-10-14"),
      ),
    ).toBe(false);
  });

  it("writes Sans objet as a free answer with its fixed text and no note", () => {
    expect(nodeOf(`answer:${SID}/q2`)).toMatchObject({ attributes: { verdict: "free", text: "Sans objet" } });
    const notes = w.flatMap((i) => (i.op === "upsert_node" && i.type === "note" ? [i.attributes] : []));
    expect(notes.map((a) => [a?.reason, a?.question_id])).toEqual([
      ["free_answer", "q1"],
      ["expert_to_find", "q3"],
    ]);
  });

  it("gives a confirming open answer the effects of a yes, and an arbitration the side chosen over the other", () => {
    expect(links(w, "decides").map((l) => [l.source, l.target])).toEqual([
      [{ key: `answer:${SID}/q1` }, { key: "task:settle-toy-order/archive", graph: "process/toyapp" }],
      [{ key: `answer:${SID}/q4` }, { key: "task:settle-toy-order/pay", graph: "process/toyapp" }],
      [{ key: `answer:${SID}/q6` }, { key: "task:settle-toy-order/book", graph: "process/toyapp" }],
    ]);
    // the expert being right is a human verdict against the element, not a contradicts link
    expect(links(w, "contradicts")).toEqual([]);
    expect(
      [nodeOf(`question:${SID}/q4`), nodeOf(`question:${SID}/q5`)].map(
        (n) => n?.op === "upsert_node" && n.attributes?.state,
      ),
    ).toEqual(["answered", "answered"]);
    expect(batch.evidence.map((p) => p.graph)).toEqual(["process/toyapp"]);
    const deposits = (batch.evidence[0]?.items ?? []).flatMap((i) => {
      if (i.op !== "add_evidence") return [];
      const e = i.evidence[0] as EvidenceSpec;
      return [[i.ref, e.polarity, e.overrules ?? null, e.note]];
    });
    expect(deposits).toEqual([
      [
        { key: "task:settle-toy-order/archive", graph: "process/toyapp" },
        "supports",
        null,
        "They are purged after ten years.",
      ],
      [
        { key: "task:settle-toy-order/pay", graph: "process/toyapp" },
        "supports",
        ["e-contrary-1"],
        "Pay: who is right?",
      ],
      [
        { key: "task:settle-toy-order/check", graph: "process/toyapp" },
        "contradicts",
        ["e-code-1", "e-document-2"],
        "The back office checks by hand.",
      ],
      [{ key: "task:settle-toy-order/book", graph: "process/toyapp" }, "supports", null, "Is booking the first step?"],
    ]);
  });

  it("passes the kernel's validation against the published catalog", () => {
    expect(errorsOf(batch.workshop.header, w)).toEqual([]);
    const process = batch.evidence[0];
    if (!process) throw new Error("missing evidence part");
    expect(errorsOf(evidenceHeader(s, process, "process@1.0.0", "operator"), process.items)).toEqual([]);
  });
});

describe("closing batch of a brief assessment: a screen, a check and an impact (workshop@1.1.0)", () => {
  const s = fieldSession();
  const fid = s.id;
  const batch = buildBatch(s, opts);
  const w = batch.workshop.items;
  const ends = (type: string) => links(w, type).map((l) => [l.source, l.target]);

  it("writes concerns, decides and contradicts to the screen, the check and the impact", () => {
    expect(batch.workshop.header.ontology).toBe("workshop@1.1.0");
    expect(ends("decides")).toEqual([
      [{ key: `answer:${fid}/q1` }, TEMPLATE],
      [{ key: `answer:${fid}/q3` }, IMPACT],
    ]);
    expect(ends("contradicts")).toEqual([[{ key: `answer:${fid}/q2` }, CHECK]]);
    // q1..q4 on their element; the free answer's note on q4 and on the impact; the consultant's note on the screen
    expect(links(w, "concerns").map((l) => l.target)).toEqual([
      TEMPLATE,
      CHECK,
      IMPACT,
      IMPACT,
      { key: `question:${fid}/q4` },
      IMPACT,
      TEMPLATE,
    ]);
  });

  const crossGraph = crossGraphLinks(w);

  it("validates against workshop@1.1.0, whose links reach the screen, the check and the impact; 1.0.0 refuses them", () => {
    expect(errorsOf(batch.workshop.header, w)).toEqual([]);
    expect(crossGraph).toHaveLength(9);
    for (const [type, graph] of crossGraph) {
      expect(allows("workshop@1.1.0", type, graph), `${type} -> ${graph}`).toBe(true);
      expect(allows("workshop@1.0.0", type, graph), `${type} -> ${graph}`).toBe(false);
    }
  });

  it("deposits the human evidence of the yes answers on the screen's and the impact's graphs", () => {
    expect(batch.evidence.map((p) => [p.graph, p.items.length])).toEqual([
      ["initiative/order-tracking", 1],
      ["web_ui/toyapp", 1],
    ]);
    const [initiative, web] = batch.evidence;
    if (!initiative || !web) throw new Error("missing evidence part");
    expect(errorsOf(evidenceHeader(s, initiative, "initiative@1.0.0", "operator"), initiative.items)).toEqual([]);
    expect(errorsOf(evidenceHeader(s, web, "web_ui@1.0.0", "operator"), web.items)).toEqual([]);
  });
});
