# Rules from the code, processes, workshops, the second pass

Open the section you need. The producers' READMEs (`app/producers/functional/README.md`, `process`, `workshop`) and
`kanopai producer <name>` without argument give the formats and options; this file gives what was learned using them.

## Business rules from the code

What the hub gives and what it does not, measured on a Java application: the readers give the **structure** of a
journey (99 % of the calls, 94 to 100 % of the table accesses, every step), never the **condition** of a rule. The hub
names the method and the constant that carry a rule; the condition is read in the code.

- **Perimeter**: one user journey (from the screen where the user starts to where he leaves) or one module, never the
  application. Size it before starting (entry points it crosses, methods reached, checks run); above about 100
  candidate rules or 15 entry points, cut it in two. Write what is in and what is out.
- **Budget**, measured: 0.3 to 0.5 million tokens and about 1.5 hours per journey, both passes and the verifier. Tell
  the consultant before, and stop at twice that with what is left listed.
- **Pass 1, the structure** (about 60 % of the rules): the steps, the code behind each (`traverse {start, classes:
  ["depends_on"], direction: "out", depth: 2}`, then read the code), the conditions of the main path that refuse, route,
  compute, number or set a state.
- **Pass 2, what pass 1 misses**, with its list in hand: every `throw`, error return and message key of the journey's
  methods; the conditions of its screens (a field shown, mandatory or read-only on a condition); the checks and actions
  of the engine transactions it runs; the branches of each dispatch. Same description file, `"pass": 2`.
- **The verifier**: a fresh context that did not write the rules (a sub-agent given the code, the rules as
  `find_elements` returns them and this section, nothing of the first pass). It draws 25 rules, reads each at its
  citation (`correct`, `wrong condition`, `wrong effect`, `wrong place`, `not a rule`, `duplicate`), and for 3 methods
  lists every condition and looks for its rule (a miss). No fresh context at all: the rules stay at their level and every
  deliverable says "not independently verified". Never the writer verifying itself.
- **Stop** when: at most 2 wrong on 25; pass 2's last run added under 10 %; no miss on 2 of the 3 methods; every task of
  the journey realised. Or the budget is spent twice. Never a third full pass.
- **A rule that compares with a setting** (a limit, a flag, a store's option): find where the value is set (start-up
  data, a script, a properties file) and write the delivered value with the rule; a limit set so high that it never
  refuses is a rule that does not act, and that is said. Not found: "value not read", never "configured elsewhere".
- **Naming**: `title` the rule in the client's business words, as what must hold, never a variable name; `condition`
  what the code tests, in business terms; `effect` what follows, with the message key or the state written; the method
  is the one that **decides** (holds the `if`), not the one that throws three calls later; a rule enforced in two
  places is written once, at the place that decides, and the other is named in the effect; two rules never share a title
  within one method; the citation is the line of the test, the same at every pass, so the next pass finds the rule again.
- **The journey writer** turns a description file (steps, rules, what realises each step) into two pure deltas, rules
  first then steps, and finds rules again on their method and line (no twins). The example is
  `docs/examples/journey-create-order.json`. Every key in it is found with `find_elements` or `search_existing`, never
  typed from memory.

  ```sh
  OUT_DIR=<project>/kanopai-runs/journeys/<process> kanopai producer functional journey <description.json>
  kanopai producer functional submit <out>/<process>.functional.ndjson
  kanopai producer process submit <out>/<process>.process.ndjson
  ```

  Run from your terminal: the journey, process and functional producers then write as the agent. Read the report:
  created, found again, `stale` (in the hub, no longer in the file: remove them yourself if they are really gone),
  `not restated` (another writer's element, linked but never rewritten), declared gaps.
- A rule enforced in a database procedure, by reflection or in generated code may have no method in the technical
  graph: cite the file read; the writer declares the method a gap.
- A rule read in a specification is `document` evidence on the `document:<reference>` node; found in both, it is one
  rule.

## Processes and journeys

`process/<app>` holds every process of the application as a small BPMN subset (`get_ontology {name: "process"}`):
`process`, `lane`, `task`, `event`, `gateway`, `data_object`, `unresolved_reference`; links `sequence_flow`,
`lane_member`, `starts_with`, `ends`, `uses_data`, and the links that point a step at what performs it (`realizes` from
a functional node, `implemented_by` from code, `ui_realizes` from a screen or URL, `engine_realizes` from an engine
transaction), stored from the performer to the step. Write new graphs in the latest `process` version.

- **One process per user journey** for a web application, read from its screens and URLs: a page the user fills is a
  `user` task realised by its template; the request it submits a `service` task realised by the URL and implemented by
  its handler method; a gateway is implemented by the method that holds its `if`, or by an engine check; an end event by
  the code that sets the state it names. Cite the line in the evidence, not in the description.
- A journey read from screens is an interpretation: `inference`, at `hypothesis`, until an expert confirms it.
- A lane and the process itself are never code: no link realises them; a person confirms them.
- A screen no entry point renders and no link reaches is not a journey: put it in `perimeter.excludes` or ask. A journey
  through a URL built at run time keeps the gap: the step is realised by the `unresolved_reference`, never by the
  closest screen.
- `replace_scope: "graph"` restates every process of the application: the delta must hold them all. A step whose key
  changes keeps the old one in `previous_keys`; a removed step is a `remove` with a `reason`, and the flows that
  pointed at it are restated or removed. A BPMN element the subset lacks is a new ontology version
  (`kanopai-ontology`); the subset is not a workflow engine. `kanopai producer process export-bpmn process/<app>`
  writes the `.bpmn` of each process for a diagram tool.
- The header needs a `perimeter` (`covers`, `excludes`, `depth`, `coverage`); say `partial` unless nothing relevant was
  skipped. `kanopai producer process validate <file>` checks lanes, flows and sourcing offline, then `validate_delta`.
- `replace_scope: "graph"` restates every process of the application: for one process, a pure delta.
- A target (to-be) process: another process id, `target: true`, `derives_from` to the as-is step with `change`; never a
  link to code that does not exist yet (a declared gap `missing_source` if the build must show).
- A step whose code is a `document` claim rises with `code` evidence: the elevation producer (`kanopai producer
  elevation scan`, then `submit`) checks the links in the code; what it cannot is the second pass's.
- `kanopai producer process render process/<app> <process id>` writes a standalone HTML page of the diagram with the
  evidence of each step: a support for a workshop.

## Workshops

A session puts questions to an expert and records the answers in a local file until the consultant closes it.

- **The questions** come from the queue: `list_pending_decisions {anchor_id: "application:<app>", natures:
  ["question_to_ask"], audiences: ["business"]}`, ordered by `score` (dependants still weak; it orders, it predicts
  nothing). A lot names no element: unfold it (`find_elements`, `list_gaps`) and choose elements. `agent_work` is not a
  question for an expert; a hypothesis of a process becomes one once an agent judged it unresolvable.
- **Three kinds**: `open` (its own text; an answer, unknown, not applicable), `validation` (an element at `hypothesis`:
  yes, no with a correction, unknown, free), `arbitration` (an element in `contradiction`: code right, expert right,
  unknown). Look at `get_evidence` before an arbitration: which side the code is on decides what "code right" means
  (`--code-side contradicts` when the code's evidence contradicts the element).
- **What the closure writes**: a yes is `human` evidence that supports (the element reaches `confirmed`); a no is a
  `contradicts` link and the correction, no evidence, and the element comes back as an arbitration; unknown is a note
  `expert_to_find`; a free answer a note `free_answer`; an arbitration is `human` evidence that overrules the other side.
- **The commands** (`app/producers/workshop/README.md` for the details): `open <app> <title> --expert <name>
  --audience business --from <pending.json>`, `question`, `answer <session> <q id> <choice> [text]`, `note`, `show`,
  then `close <session> --dry-run` and `close <session>`. The agent may prepare the session and record the answers the
  consultant reads out, word for word; the consultant runs `close` in his own terminal (it signs with his key).
- A session with a no waits for review (it introduces a contradiction): another person, or the consultant's go. Run
  `close` again after the review: the batch resumes where it stopped. The batch stops at the first submission that is
  invalid or waits, so no `human` evidence reaches another graph before the session that carries it is decided; always
  `close <session> --dry-run` first and read what it would demote to `inference`.
- An `unknown` answer creates its own note: do not add it twice. The generated texts of validation and arbitration
  questions are French whatever the client's language: give the item its own `question` text for another language.
  A gate of an initiative is pronounced by the person who decides, not asked in a workshop.
- **The notes** an agent handles: `find_elements {graph_id: "workshop/<app>", type: "note", attributes: {state:
  "open"}}`. Read the element, write the change in the element's graph citing the answer (`{family: "human", target:
  {element: {key: "answer:<session>/<q id>", graph: "workshop/<app>"}}, citation: "session:<session> <q id>"}`); from
  the agent's key it counts as `inference`, so say so or let the consultant submit it. Never close the note: the
  consultant runs `kanopai producer workshop handle <app> <note key> "<what was done, submission id>"`.
- Known limit: a contradiction born of a no is carried by a link; "code right" afterwards does not settle it until the
  link itself is arbitrated. Tell the consultant.

## The second pass on the queue

The queue sorts what is left by `triage`. Only `agent_resolvable` is agent work: the hypotheses of a process,
functional or initiative graph, and the realisations to verify. `reader_to_improve` (a reader's guesses and unresolved
calls) needs a reading rule, `reader_to_add` a reader, `out_of_perimeter` nothing, `human` a person.

- **A lot** comes with its `resolve.arguments` (`list_gaps` or `find_elements` and their arguments): call it with
  `verdict: "none"` and `limit: 50`. One run is 50 elements of one graph and one submission. A bigger lot is read page
  by page in later runs, never by raising the bound.
- **Per element**: the element and its evidence, then the hub (`search_existing`, `find_elements`, `traverse` one hop),
  then the code (`rg`, `codegraph explore`): a file and a line, never a memory of the application.
- **Three outcomes**: settled (`add_evidence` of family `code` or `configuration` on the element, its target the node
  that holds the code, the line in `citation`; a corrected link only if your key writes that graph, else a proposal in
  the report); unresolvable (`add_evidence` of family `inference`, `target: {uri: "kanopai-write:<run id>"}`, with
  `verdict: "unresolvable"` and a `verdict_note` another person can check: what was searched, where, the hits); left
  (not read, not agent work, blocked: no verdict).
- The verdict is accepted from a **tool** principal only, as the fields `verdict` (`unresolvable`, or `resolved` for an
  element your settling evidence did not move by itself) and `verdict_note` of an `inference` evidence; one submission
  per batch of 50, never one per element. A settle needs an element target, a `{uri}` is demoted. A gap a reader
  declared stays until the reader replays: evidence does not retire it, and you never `remove` it. A verdict is cleared
  when its element changes or something supports it.
- What settles each typical lot: an unresolved callee, by the definition in another module (`code` evidence on its
  node), or a registered string (`configuration` evidence on the node of the definition, citing the XML line), else a
  library without source or a name built at run time (verdict); a guessed screen link, by the routing file the written
  path really reaches; a process step no code realises, by an `implemented_by` link (the evidence alone is not enough:
  the graph's principal writes it, else it is a proposal in the report); a gateway or an event, by `implemented_by`
  from the method that holds the condition or sets the state, in a graph of `process@1.2.0`; a lane or the process
  node, never: a verdict whose note says what a person must confirm; a realisation to verify
  (`level_basis: realized_unverified`), by `code` evidence on the guessed link itself. Many callees sharing a pattern
  (every getter of a generated bean) are one line of the report for the reader, not fifty verdicts.
- In a process, functional or initiative graph, an element judged unresolvable comes back to a person as a question,
  with your note as its reason: write the note for the expert, in the client's language.
- Two runs in a row that settle nothing: stop, the rest of the lot looks the same; the advice is a reader (when a rule
  would settle them) or accepting the gaps. Measured: 30 of the first 50 unresolved calls of a lot were receivers of the
  JDK, a reader's job. A finding that contradicts the graph goes to a person, never as a contradiction by reflex.
- Report each run: read, settled (with `file:line`), unresolvable by cause, left, the submission, the lot's count before
  and after. A lot that did not shrink is said, not resubmitted.
