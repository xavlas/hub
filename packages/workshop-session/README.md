# packages/workshop-session

`@kanopai/workshop-session`: the workshop session of `producers/workshop` (`docs/FOUNDATIONS-BRIEF.md` 1.ter), shared
by the CLI and the frontend (`docs/FRONTEND-BUILD-BRIEF.md`, "Workshop logic" and 1.bis "Workshop question kinds"). It
holds the session model, its operations, the closure batch and the MCP calls that submit it. No Node-only dependency:
the session is a plain JSON object, the holder stores it (the CLI in `runs/<application>/<session id>.json`, the
frontend in `localStorage`), and the MCP is reached through a call function the holder injects. The only import is the
shared contract (`@kanopai/server/contract`, which imports nothing).

## The model (`src/session.ts`)

```ts
interface Session {
  format: "kanopai-workshop-session/1";
  application: string;           // pilot
  id: string;                    // <application>-<date>-<n>
  title: string; expert: string; audience: "business" | "technical" | "governance";
  date: string;                  // YYYY-MM-DD
  state: "open" | "closed";      // closed once every submission of the batch is applied
  questions: SessionQuestion[];  // q1, q2, ...: kind, origin, element (or null), nature, reason, text, answer
  notes: SessionNote[];          // n1, n2, ...: text, reason, element, question
  batch: BatchEntry[];           // the submissions sent, one per graph: id, status, review reasons
  closed_at: string | null;
}
```

- **Questions** carry their kind (below), the origin of their pending item (`{pending_id, kind, type, natural_key,
  graph_id}` of the item's own element: the question node of a re-asked workshop question, else the element), the
  element they are about (`{graph, key | id, link_type?}`), the nature of the queue item (`question_to_ask`,
  `material_to_provide`, `agent_work`, `governance_decision`) and its reason. Their state is derived from the answer
  (`questionState`): `to_do`, `answered`, `contradiction` (a no of a validation), `expert_to_find` (unknown). The kind
  lives in the session only: the workshop ontology has no kind attribute.
- **Notes** (`addNote`) have a reason (`expert_to_find`, `free_answer`, `follow_up`) and, on the hub, a state (`open`
  when the session is closed, `handled` once an agent's delta is applied and the consultant closes it; `NOTE_STATES`).
- **Operations**: `openSession` (from a list of pending decisions: one question per item), `addQuestion` (a
  validation unless `{kind}` says otherwise), `answerQuestion`, `addNote`, `recapData` (counts and question states for
  a screen) and `recap` (the CLI's text). Every operation refuses a closed session. `parsePending` reads a
  `list_pending_decisions` page or a selection of its items (a lot names no element and is refused: unfold it first)
  and gives every item its kind, its origin and the facts of its element; `parseSession` checks a stored session (a
  session stored before the kinds reads as validations); `nextSessionNumber` numbers the sessions of a day from the ids
  already held; `parseElementRef` reads `<graph>::<key>`.

## The three kinds of question

`deriveKind` gives the default from the pending item; the consultant can change it before the session opens.

| Kind | Origin (pending item) | Question text | Answers (`ANSWER_CHOICES`) | At closure (`answerEffects`) |
|---|---|---|---|---|
| `open` | a workshop `question` node (re-asked): its element is the element that question concerns, or none; or a question typed by the consultant | the question's own text (an open question on an element asks what a validation asks) | `answer` (text required; `free` is read as `answer`), `unknown`, `not_applicable` (Sans objet); the option `confirms` | verdict `free` and a note `free_answer`; `unknown`: a note `expert_to_find`; `not_applicable`: verdict `free`, text "Sans objet", no note; `confirms` adds the effects of a yes (`decides` + `human` evidence that supports) |
| `validation` | an element at `hypothesis` (task, gateway, event, data object, link, initiative impact), or anything else | generated in French (`validationText`, below) | `yes`, `no` (correction required), `unknown`, `free` (text required) | yes: `decides` + `human` evidence that supports; no: `contradicts` link + the correction (a note `follow_up` on a link); unknown: a note `expert_to_find`; free: a note `free_answer` |
| `arbitration` | an element in `contradiction` | "Le code et l'expert se contredisent sur « X » : qui a raison ?" | `code_right`, `expert_right` (text required), `unknown` | `human` evidence of the side chosen, with `overrules` listing the evidence ids of the other side (DESIGN 4.6); siding with the element (verdict `yes`) also writes `decides`; no `contradicts` link; unknown: a note `expert_to_find` |

Validation texts by element type: task "L'étape « X » ({task_kind}, lane Y) existe-t-elle ainsi dans la pratique ?",
gateway "La décision « X » est-elle prise ainsi, avec ces branches ?", event "L'événement « X » se produit-il ainsi
?", lane "Le couloir « X » existe-t-il ainsi, avec ces étapes ?", process "Le processus « X » se déroule-t-il ainsi ?", data object "L'objet « X » intervient-il ainsi ?", initiative impact "L'impact « X » est-il juste : le projet
change-t-il bien cela ?", web_ui template "L'écran « X » est-il utilisé ainsi dans la pratique ?", transaction_engine
check "Le contrôle « X » s'applique-t-il ainsi ?", link "Le lien {type} entre « A » et « B » est-il juste ?", any
other type "L'élément « X » ({type}) est-il juste ainsi ?". The facts come from the queue item (kind, type, label; a
link's endpoint keys from its natural key) and from the holder when it read more (`facts.task_kind`, `facts.lane`,
`facts.source`, `facts.target`); an absent fact is left out.

The verdict of an arbitration depends on the side the code is on: `answerQuestion(..., {codeSide})`, which the
frontend reads with `codeSide(get_evidence)` (contradicts when only the contrary evidence holds code, configuration,
contract or tool evidence). By default the code supports the element: `code_right` is a `yes` (the element holds),
`expert_right` a `no` (the element is refuted). When the code contradicts it, the verdicts swap. Both settle the
question: its state is `answered`.

## The batch (`src/batch.ts`, `src/close.ts`)

`readBatchContext(session, call, options)` reads what the batch needs from the hub: the version of the workshop graph
(`get_graph`; a graph not yet created starts at `WORKSHOP_ONTOLOGY`, `workshop@1.1.0`), the question node each re-asked
question came from (`get_element`, skipped when the hub no longer holds it), and for each arbitration the ids of the
evidence on the other side of the chosen one (`get_evidence`, every page; not read when no evidence is deposited).
`buildBatch(session, {citeSubmission, noEvidence, onBehalfOf}, context)` is pure and returns:

1. the workshop delta on `workshop/<application>` (scope `application:<application>`), in the version of the existing
   graph, else `workshop@1.1.0`: a graph changes version only by a replace, which `workshop` forbids, so a graph written
   in 1.0.0 stays in 1.0.0, and only a 1.1.0 graph accepts a question on a screen or an entry point (`web_ui`), a
   transaction, step, check or action (`transaction_engine`) or an initiative impact (`initiative`). The session
   written `closed`, its questions, answers and notes, the links `contains`, `concerns` (also from a re-asked question
   to the question it came from), `decides`, `contradicts`; the question node of each answered re-asked question,
   re-sent whole with `state: answered` and its `reason` suffixed " · répondue en séance <session id>", so that it
   leaves the queue. Every item cites one shared `human` evidence of target `kanopai-workshop:<session id>`;
2. one evidence-only part per graph touched by an answer that deposits evidence: an `add_evidence` per element,
   `human`, the polarity of `answerEffects`, `overrules` for an arbitration, target the answer node, citation
   `session:<id> q<n>` (none with `citeSubmission` or `noEvidence`).

`closeSession(session, call, {options, dryRun?, settings?, now?}, {log?, save?, onValidated?, onSettled?})` reads the
context, the ontology of each evidence graph with `get_graph`, then sends the submissions in order (`validate_delta`,
`submission_open`, `submission_append`, `submission_close`, `get_submission` polled) and stops at the first one that
is invalid, fails or waits for review: the human evidence never reaches the other graphs before the steward has
decided on the session that carries it. A `no` of a validation sends the workshop submission to review (it introduces
a contradiction); an arbitration that refutes an element sends its evidence submission to review. Each submission sent
is recorded in `session.batch` and `save` is called after every change. Run again, it resumes: an applied submission
is skipped; a `pending_review` one is re-read (approved: the batch goes on; still waiting: it stops again; rejected: it
is sent again, after the consultant has corrected the answers). The session becomes `closed` only once every
submission is applied. The outcome is `closed`, `valid` (dry run), `pending_review`, `invalid`, `failed` or
`already_closed`.

The injected call is `McpCall = (tool, args) => Promise<structured output>`, typed on the contract's `ToolInputs` and
`ToolOutputs`. A tool error must reject with an error whose `code` is the contract's `ErrorCode` (it is not retried);
anything else (network, 5xx) is retried for appends and polls. `sendSubmission` sends one submission alone (the CLI's
`handle` uses it).

Known limit: a contradiction carried only by a `contradicts` link (a no of an earlier session) has no contrary
evidence to overrule, so `code_right` deposits supporting evidence without `overrules` and the element stays in
contradiction until the link itself is arbitrated (DESIGN 4.6: human evidence that contradicts the link).

## How the frontend uses it

```ts
import { answerQuestion, closeSession, codeSide, openSession, parsePending, parseSession } from "@kanopai/workshop-session";

const call: McpCall = async (tool, args) => {
  const r = await fetch("/mcp", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
  });
  // read the JSON (or the SSE data line); on result.isError throw an error carrying {code} of the ToolError
};

// the kinds the consultant chose, and the facts read for the texts (a task's kind and lane, a link's endpoints)
const pending = parsePending(selectedItems).map((p, i) => ({ ...p, kind: chosen[i] ?? p.kind, facts: { ...p.facts, ...read[i] } }));
const s = openSession({ application, title, expert, audience, date, n, pending });
localStorage.setItem(`workshop:${s.id}`, JSON.stringify(s));               // after every operation
answerQuestion(s, "q1", "answer", "Purgés après dix ans.", new Date().toISOString(), { confirms: true });
answerQuestion(s, "q2", "code_right", "", new Date().toISOString(), { codeSide: codeSide(evidence) });
const outcome = await closeSession(s, call, { options: { citeSubmission: null, noEvidence: false, onBehalfOf: null } },
  { save: (x) => localStorage.setItem(`workshop:${x.id}`, JSON.stringify(x)) });
// pending_review: show the message to the steward and keep the session; "Clore la séance" again resumes it
```

The screen "Atelier" shows `recapData(s)` and `answerEffects` per question before the closure and `s.batch` after it.
The session stays in `localStorage` until `closed`; `parseSession` refuses anything else read back from it.
