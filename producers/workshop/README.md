# producers/workshop

The workshop producer (`docs/FOUNDATIONS-BRIEF.md`, package F1). A consultant prepares a session with an expert of an
application, records the answers and the notes in a local file, then closes the session into a batch of submissions.
The agents list the open notes and close them. Ontology: `catalog/workshop/1.1.0.yaml` (one graph
`workshop/<application>` per application, pure deltas, never replaced). A question or a note may concern an element of
`process`, `functional`, `technical`, `database`, `data_access`, and since 1.1.0 of `web_ui` (a screen, an entry point),
`transaction_engine` (a transaction, a check) and `initiative` (an impact to confirm or refute). A graph created in
1.0.0 stays in 1.0.0 (a graph changes version only by a replace, which `workshop` forbids): `close` writes to it in its
own version, and such a graph refuses a question on a screen, a transaction or an impact (`validate_delta`). The session model, the closure batch and its
submission live in the shared package `packages/workshop-session` (`@kanopai/workshop-session`, also used by the
frontend); this CLI keeps the session files and the commands.

```sh
W="node producers/workshop/src/main.ts"     # or pnpm exec kanopai-workshop
$W --help
```

## Commands

| Command | What it does | Hub |
|---|---|---|
| `open <application> <title> --expert <name> --audience business\|technical\|governance [--from <pending.json>] [--date YYYY-MM-DD]` | creates `runs/<application>/<application>-<date>-<n>.json`, one question per pending decision of the file | no |
| `question <session> <element ref\|-> <text> [--nature ...] [--kind open\|validation\|arbitration]` | adds a question (nature `question_to_ask` and kind `validation` by default) | no |
| `answer <session> <q id> <answer> [text] [--confirms] [--code-side supports\|contradicts]` | records or replaces an answer, one of the question's kind (below) | no |
| `note <session> <text> [--on <element ref>] [--question <q id>]` | adds a note of reason `follow_up` | no |
| `show <session>` | prints the recap | no |
| `close <session> [--cite-submission <id> \| --no-evidence] [--dry-run]` | sends the batch (below) with `KANOPAI_API_KEY` | yes |
| `notes <application>` | lists the open notes of `workshop/<application>` (`find_elements`, reader key) | yes |
| `handle <application> <note key> <text>` | re-sends the note whole with state `handled` (a delta, the consultant's `KANOPAI_API_KEY`) | yes |

`<session>` is a session id (`pilot-2026-10-15-1`) or the path of its file. An element ref is
`<graph>::<key>` (`process/pilot::task:settlement-stock-order/book-settlement`,
`web_ui/pilot::template:src/main/webapp/order/list.jsp`, `initiative/order-tracking::impact:order-list-shows-status`),
`<graph>::id=<kernel id>`, or `-` for none. A key of the default link form `<type>(<source>-><target>)` designates a link of that type.

Environment: `KANOPAI_MCP_URL` (`http://localhost:3000/mcp`); `KANOPAI_API_KEY`: for `close`, the consultant's
**person** key (the person signs the human evidence; a tool key would see `human` demoted to `inference`), and for
`handle` the same person key (decided 2026-10-16: the consultant closes the notes); `KANOPAI_KEY_READER` for `notes`
(`KANOPAI_API_KEY` overrides it); `ON_BEHALF_OF`;
`CHUNK_SIZE`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS` as in `producers/functional`; `RUNS_DIR` (session root,
default `producers/workshop/runs/`, git-ignored: sessions hold the client's questions and answers).

Exit codes, as `producers/process`: 0 done or applied, 2 validation errors or invalid, 3 `pending_review`, 4 session
file, pending file or element ref unreadable, 1 anything else.

## The session file and the pending decisions it starts from

A session lives in `runs/<application>/<session id>.json` until its closure; the hub sees nothing before the batch.
`open --from` reads a selection of pending decisions, a JSON array or `{items: [...]}`. A page of
`list_pending_decisions` (or a selection of its items) is read as is: the question is about the item's element, or,
for a workshop item, the element it `concerns`; a lot, a submission or a proposal names no element and is refused
(unfold the lot first). Each item gets its kind (below) and its origin (the item's id and own element); a re-asked
workshop question keeps its own text and concerns its element, or none. The simpler hand-written shape is, per item:

```ts
interface PendingDecisionInput {
  element: { graph: string; key?: string; id?: string; link_type?: string }; // key or id is required
  nature: "question_to_ask" | "material_to_provide" | "agent_work" | "governance_decision";
  reason?: string;   // one line; the question text when neither `question` nor `facts` is given
  question?: string; // the question to put, in the client's language
  kind?: "open" | "validation" | "arbitration";  // derived when absent: validation, or arbitration at status contradiction
  status?: string;   // the element's status
  facts?: { kind: "node" | "link"; type: string; label: string; task_kind?: string; lane?: string; source?: string; target?: string };
                     // what the generated French question says of the element
}
```

Other fields (score, audience, suggested action) are ignored.

## The three kinds of question

Decided 2026-10-16 (`docs/FRONTEND-BUILD-BRIEF.md` 1.bis). The kind lives in the session file, never in the hub: the
workshop ontology is unchanged.

| Kind | Default for | Question text | `answer` | What `close` writes |
|---|---|---|---|---|
| `open` | a re-asked workshop question (its own text) | the question's own text | `answer <text> [--confirms]`, `unknown`, `not_applicable` | answer: verdict `free` + a note `free_answer`; `--confirms` adds the effects of a yes; unknown: a note `expert_to_find`; not_applicable: verdict `free`, text "Sans objet", no note. The question node it came from is re-sent whole with `state: answered` and its reason suffixed " · répondue en séance <id>": it leaves the queue |
| `validation` | an element at hypothesis, anything else (an initiative impact among them) | generated in French by element type (task, gateway, event, data object, impact, template, check, link; `packages/workshop-session/README.md`) | `yes`, `no <correction>`, `unknown`, `free <text>` | yes: `decides` + human evidence that supports; no: `contradicts` + the correction; unknown: a note `expert_to_find`; free: a note `free_answer` |
| `arbitration` | an element in contradiction | "Le code et l'expert se contredisent sur « X » : qui a raison ?" | `code_right [text]`, `expert_right <text>`, `unknown` | human evidence of the side chosen with `overrules` listing the evidence of the other side (read with `get_evidence`), `decides` when it sides with the element; the element is confirmed or refuted |

`--code-side` says where the code's evidence is: by default it supports the element (`code_right` is a yes,
`expert_right` a no); with `--code-side contradicts` the verdicts swap. The Atelier reads it from `get_evidence`.

## Natural keys and attributes (`workshop@1.1.0`, as 1.0.0)

| Type | Key | Attributes |
|---|---|---|
| `session` | `session:<application>-<date>-<n>` | `session`, `title`, `audience`, `expert`, `date`, `state` (`open`, `closed`; a submitted session is `closed`) |
| `question` | `question:<session id>/q<n>` | `session`, `question_id`, `text`, `nature`, `reason?`, `state` (`to_do`, `answered`, `contradiction`, `expert_to_find`), `element_graph?`, `element_key?`, `element_link_type?`, `element_id?` |
| `answer` | `answer:<session id>/q<n>` | `session`, `question_id`, `verdict` (`yes`, `no`, `unknown`, `free`), `text?`, `by`, `at`, `cites_submission?` |
| `note` | `note:<session id>/n<n>` | `session`, `note_id`, `text`, `reason` (`expert_to_find`, `free_answer`, `follow_up`), `state` (`open`, `handled`), `question_id?`, `element_graph?`, `element_key?`, `element_link_type?`, `element_id?`, `handled_text?`, `handled_at?` |

Links: `contains` (session → question, question → answer, session → note), `concerns` (question or note → the element;
note → its question), `decides` (a yes → the element), `contradicts` (a no → the element). A link is never a link
endpoint: for an element that is a link, the reference stays in the `element_*` attributes and no link is written;
a no on a link opens a `follow_up` note carrying the correction instead of a `contradicts` link.

## What `close` sends

1. One submission on `workshop/<application>` (scope `application:<application>`, in the version of the existing graph
   read with `get_graph`, else `workshop@1.1.0`): the session
   (state `closed`), its questions, answers and notes, the links above, a `concerns` link from each re-asked question
   to the question it came from, and that question node re-sent answered (read first with `get_element`). Every item
   cites one shared `human` evidence of target `kanopai-workshop:<session id>`.
2. One evidence-only submission per graph touched by a **yes**, a confirming open answer or an arbitration
   (`process`, `functional`, `web_ui`, `transaction_engine`, `initiative/<project>`): an `add_evidence` item per element, `human`, polarity `supports` (or
   `contradicts` for an arbitration against the element), `overrules` for an arbitration, target the answer node,
   citation `session:<id> q<n>`. Its ontology is read with `get_graph`. A no, an unknown, a free or an open answer
   alone deposits nothing on the element.

A validation's no → `contradicts` + the correction: the element becomes `contradiction`, unsettled, and returns to
the queue as an arbitration. A session with such a no introduces a contradiction, so its workshop submission waits for
a second person (the steward) and `close` exits 3; an arbitration that refutes an element sends its evidence
submission to review the same way; other sessions auto-approve.

The submissions are sent in order and the batch stops at the first one that is invalid, fails or waits for review
(decided 2026-10-16: the `human` evidence of the "yes" answers never reaches the other graphs before the steward has
decided on the session that carries them). Each submission sent is recorded in the session file, so `close` run again
re-reads the status of the one that was waiting: approved, the rest of the batch is sent (an approval still being
applied is waited for, never sent twice); still waiting, it stops again (exit 3); rejected, the consultant corrects the answers (`answer`) and `close` sends the session again. The
session file is `closed` only once every submission is applied. One recap lists the submission ids and statuses. `--cite-submission <id>` writes the answers with `cites_submission` and
the id in their text and deposits no evidence (the answers are already applied by that submission);
`--no-evidence` deposits none either. `--dry-run` runs `validate_delta` on the whole batch and submits nothing.

## Notes for the agents

```sh
KANOPAI_KEY_READER=$KANOPAI_KEY_READER $W notes pilot
KANOPAI_API_KEY=$KANOPAI_KEY_OPERATOR $W handle pilot note:pilot-2026-10-15-1/n3 "<ce qui a été fait, soumission s-...>"
```

The agent reads the open notes, writes its delta on the element's graph citing the session, and reports what it did
and the submission id; it leaves the note open. The **consultant** then reads the applied delta and closes the note
with `handle` under the person key: the submission re-sends the note whole with `state: handled`, `handled_text` and
`handled_at`, citing an `inference` evidence, and auto-approves (the consultant wrote the note). Decided 2026-10-16:
with the agent's key the same submission would wait for a review (`removes_other_contributors`), one per note. The
procedure is in `skills/kanopai-write/references/rules-process-workshop.md`.

## Publishing `workshop@1.0.0` (local, before restarting the server on this catalog)

`catalog/workshop/1.0.0.yaml` was committed without its `proposal:` line by a cloud session without a hub. Run the
proposal path first: once the server has loaded `workshop@1.0.0`, `propose` reports it as already in the catalog and
the catalog sync records the release without its `released_from` link. Keys from `compose/.env`.

```sh
set -a; . compose/.env; set +a
export KANOPAI_MCP_URL=http://localhost:3000/mcp
mcp() { # mcp <key> <tool> <json arguments>
  curl -s "$KANOPAI_MCP_URL" -H "Authorization: Bearer $1" -H "Content-Type: application/json" \
    -H "Accept: application/json, text/event-stream" \
    -d "$(jq -n --arg n "$2" --argjson a "$3" '{jsonrpc:"2.0",id:1,method:"tools/call",params:{name:$n,arguments:$a}}')" \
    | jq '.result.structuredContent // .result'
}

# 1. propose (operator): the fields of docs/proposals/README.md, Proposal 5
mcp "$KANOPAI_KEY_OPERATOR" propose "$(jq -n --rawfile draft docs/proposals/workshop.yaml '{
  title: "workshop: sessions with the experts of an application, their questions, answers and notes",
  why: "The workshop of 2026-10-15 answered twelve of seventeen questions on process/pilot, but nothing recorded the session: the questions, the element each one was about, the answers, what stayed open for whom. The decision queue needs that record.",
  missing_today: "No ontology holds a session, a question, an answer or a note. The anchor type workshop names a series, not its content. A no as human evidence is an arbitration that refutes; an unknown or a free answer has no place.",
  proposed_name: "workshop",
  ontology_draft: $draft,
  anchor_types: ["application"],
  anchors: ["application:pilot"],
  interfaces: "Links stored in workshop/<app>: concerns (questions, notes -> process, functional, technical, database, data_access elements), decides (a yes -> the element), contradicts (a no -> the element). A yes also deposits human evidence on the element through an evidence-only submission on its graph.",
  producers: "producers/workshop: a CLI run by the consultant (person key) closing a local session into a batch of submissions and closing the notes the agents handled; agents list the open notes with it.",
  evidence_families: ["human", "inference"]
}')"
# -> proposal_key: proposal:<...>; draft_issues must be []
P='proposal:<key returned above>'

# 2. instruction (steward)
mcp "$KANOPAI_KEY_STEWARD" record_proposal_instruction "$(jq -n --arg p "$P" '{proposal: {key: $p, graph: "governance"},
  verdict: "new_graph_type",
  summary: "Not an enrichment of process or functional: a session is about elements of five ontologies, written per session by a person, never replaced; process is replace: graph and would retire the answers."}')"

# 3. decision with the production commitment (steward)
mcp "$KANOPAI_KEY_STEWARD" decide_proposal "$(jq -n --arg p "$P" '{proposal: {key: $p, graph: "governance"},
  outcome: "approved",
  rationale: "Records the workshop sessions and their open notes; the four answers need no kernel change.",
  commitment: {producer: "producers/workshop (sessions closed and notes handled by operator; open notes read by agent)",
    team: "team-pilot", principal: "operator", evidence_families: ["human", "inference"]}}')"

# 4. publish: add the proposal line after "status: published" in the catalog copy, keep the draft unchanged
perl -pi -e "s/^status: published\n/status: published\nproposal: \"$P\"\n/" catalog/workshop/1.0.0.yaml
pnpm exec vitest run --project unit server/test/ontology/
# 5. restart the server (CLAUDE.md: remove the exited producer-codegraph and codegraph-index containers, then)
REUSE_INDEX=1 podman-compose -f compose/podman-compose.yml up -d
curl -s localhost:3000/health | jq '.ontologies'   # lists workshop@1.0.0
```

The commitment names `operator` only: `decide_proposal` requires every committed principal to be allowed every
committed family, and `agent` (a tool) may not deposit `human`. Record the proposal key in the table of
`docs/proposals/README.md`.

## Recording session 1 (2026-10-15)

Session 1 is the workshop of 2026-10-15 with the pilot expert (`docs/measurements/process-pilot.md`
section 6, `docs/DECISIONS.md` parts 9 and 11), recorded for the record in `workshop/pilot` only. Its question
texts and element keys are client vocabulary: they are typed locally (in French) from the workshop delta kept on the
product owner's Mac (`workshop-2026-10-15.ndjson`) and the orchestrator's question list, never committed.

Committed facts:

- 17 questions, `q1` to `q17` matching Q1 to Q17, each on the `process/pilot` element it was about.
- 11 answered **yes** and Q7 answered **unknown** (the expert did not know: state `expert_to_find`, its note created by the answer). The 2026-10-15 count of "12 answers" included Q7. The yes answers were applied by the submission `s-20261015T140948Z-6a07a9815d29088c` (by
  `operator`, approved by `steward`), which already carries one shared `human` evidence per answered question: the
  session cites it (`--cite-submission`) and re-deposits nothing on the process (it would duplicate the shared human
  evidence, DESIGN 4.1).
- Open notes (reason `follow_up`): Q4 ordering before the settlement; Q7 handling of a rejected instruction; Q9
  scheduling; Q12 old orders; Q14 a pending-accounting status; Q16 manual settlement controls; the accounting settlement
  sub-process (declared as a gap on the two accounting tasks); Q18, raised from the code: the code generates the direct
  debit (or sets a DEBIT FAILED status) at reconciliation, before the definitive accounting, and DEBIT FAILED
  prevents the SETTLED status (`CStockOrder.cpp:120-126`), whereas the model follows the product owner (direct
  debit after the definitive accounting); Q19, raised from the code: what moves a purchase from AWAITING PAYMENT
  to PROCESSED. Q18 and Q19 were not put to the expert: they are notes, not questions.
- Settled on 2026-10-16 from the delta: its `evidence_catalog` holds exactly 11 shared `human` evidence (Q1, Q2, Q3, Q5,
  Q6, Q8, Q10, Q11, Q13, Q15, Q17); Q7 is the `unknown` answer. 17 = 11 yes + 1 unknown + 5 to do (Q4, Q9, Q12, Q14, Q16).
  Recorded as `pilot-2026-10-15-1`, submission `s-20261016T063340Z-3ed8376a46dd7b5b` on `workshop/pilot`.

```sh
cd ~/kanopai-hub && set -a; . compose/.env; set +a
W="node producers/workshop/src/main.ts"
S=pilot-2026-10-15-1
$W open pilot "<titre de la séance>" --expert "<expert pilot>" --audience business --date 2026-10-15
# one line per question, in order (q1 = Q1 ... q17 = Q17); element = the process element the question was about
$W question $S "process/pilot::<key of the element of Q1>" "<texte de Q1>"
#   ... Q2 to Q17
# the twelve answers (text: what the expert said, in French)
$W answer $S q1 yes "<réponse>"
#   ... the other eleven answered questions
# the open notes
$W note $S "<Q4: ordering before the settlement>" --question q4 --on "process/pilot::<element of Q4>"
#   ... Q7, Q9, Q12, Q14, Q16 likewise
$W note $S "<accounting settlement sub-process>" --on "process/pilot::<the accounting task>"
$W note $S "<Q18: ...>" --on "process/pilot::<the direct debit task>"
$W note $S "<Q19: ...>" --on "process/pilot::<the AWAITING PAYMENT step>"
$W show $S      # 17 questions: yes 11, unknown 1, to do 5; notes 9 (the unknown answer creates the Q7 note itself: do not add it twice)
KANOPAI_API_KEY=$KANOPAI_KEY_OPERATOR $W close $S --cite-submission s-20261015T140948Z-6a07a9815d29088c --dry-run
KANOPAI_API_KEY=$KANOPAI_KEY_OPERATOR $W close $S --cite-submission s-20261015T140948Z-6a07a9815d29088c
# expected: one submission on workshop/pilot (creates the graph, owner team-pilot), applied (no "no", no
# evidence submission), exit 0; then:
KANOPAI_KEY_READER=$KANOPAI_KEY_READER $W notes pilot   # 9 open notes
```

Record the submission id in `docs/measurements/foundations.md`.
