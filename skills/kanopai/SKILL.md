---
name: kanopai
description: Find one's way in a KanopAI hub - what it holds, what it can and cannot know, what its words mean (evidence, levels, statuses, gaps, the queue, applications and parts), why it refused a call, which operation or skill comes next, and how to work out a request nothing was prepared for. Open it whenever the hub is involved and no other KanopAI skill obviously fits, when a tool result or a status is unclear, or before telling the consultant what the hub can do. French requests that call for it - « c'est quoi le hub », « qu'est-ce que le hub sait sur cette application », « par où je commence », « que veut dire ce statut », « pourquoi c'est refusé », « qu'est-ce qui attend dans la file », « est-ce que le hub peut répondre à ça », « quel skill pour ça ». Needs the hub's MCP server (kanopai in .mcp.json) and a key.
---

# KanopAI: find your way in the hub

**The one rule: a producer deposits evidence, never a confidence, never an invention; when it does not know, it deposits
a gap.** The hub derives levels and statuses the same way for everyone. Never write a level or a status yourself, never
fill a hole with the closest thing that exists. A fact you give the consultant comes from a tool result of this session.

The hub describes itself; this skill does not copy what it answers live. Ask it: `describe_contract` (vocabulary,
limits, error codes and hints), `whoami` (your key: kind, roles, families it may declare, graphs it may write),
`get_catalog` then `get_ontology {name}` (each ontology's `description` says how its graph is read and written).

## 1. The hub in ten lines

1. A **graph** is one ontology, one owner, a scope of anchors, a version: `technical/<app>`, `web_ui/<app>`,
   `data_access/<app>`, `database/<app>` (one per schema, `database/<app>-<schema>`), `batch/<app>`, `chain/<app>`,
   `functional/<app>`, `process/<app>`, `workshop/<app>`, `landscape/<platform>`, and the global `anchors`, `views`.
2. An **anchor** is a pivot shared by every graph (`application:<slug>`, `repository:<slug>`, `external_system:...`).
3. An **element** is a node or a link. The producer gives its natural key, the hub its id. Every link has one of ten
   relation **classes** (`contains`, `precedes`, `depends_on`, `implements`, `concerns`, `decides`, `contradicts`,
   `same_as`, `derives_from`, `denotes`): walk classes, not types.
4. A link that crosses graphs lives in the graph of whoever found it. A re-read never deletes what others placed: their
   links become `intact`, `derived` (to review) or `orphaned`.
5. Every element carries its origin and its **evidence** (`get_evidence`: family, target, citation `path:line`).
6. Nothing enters directly: a **submission** is validated, then applied, or held in `pending_review` for a **person**
   who is not its author (the reasons are in `get_submission`, `review.reasons`). Tools never review.
7. `anchors` and `views` are always reviewed; a submission that breaks nothing elsewhere is applied automatically.
8. Reads are open to every key and always bounded by a graph, an anchor or an element: the hub never scans itself.
9. A reader (codegraph, web-ui, data-access, database, batch, transaction-engine, descriptors) is a program: free to
   re-run, replaces its graph as a whole, keeps the contributions others placed on it.
10. Agent producers (functional, process, rules, a second pass) cost tokens and write hypotheses until code or a person
    supports them.

## 2. Evidence, levels, statuses

| Family | Ceiling | Counts as declared when |
|---|---|---|
| `tool`, `contract` | asserted | the key may declare it |
| `code`, `configuration` | asserted | its target resolves to an existing node that accepts it; otherwise silently `inference` |
| `document` | hypothesis | where the ontology resolves it, the target is a `document` node |
| `inference` | hypothesis | always: an agent's reasoning, and where every demoted family lands |
| `human` | confirmed | only from a `person` or `team` key; from a tool key it counts as `inference` |

Levels: `hypothesis` < `asserted` < `confirmed`. One contrary evidence lowers one level. Statuses, by priority:
`gap` (declared hole, or orphaned link), `refuted` (a person sided against it), `contradiction` (unsettled
disagreement), `to_confirm` (relies on a derived link), `asserted`, `hypothesis`. `get_element` returns an
`explanation` with `level_basis`, `caps`, `status_rule` and `next_step`: **quote `next_step`**, do not paraphrase it.

- **Realised by the code**: a node whose own evidence is a document or an inference starts at `asserted` when an
  `implements` link comes to it from code at `asserted` (`level_basis: realized`). If every realising link is a guess,
  `realized_unverified`: it is in the queue as agent work. The code may assert; only a person confirms.
- **Gaps are elements**, with a reason: `unresolved_target`, `external_dependency`, `missing_source`,
  `unsupported_format`, `parse_failure`, `ambiguity`, `unresolved_anchor`, `below_threshold`, `other`. A name nobody
  resolved is kept as written on an `unresolved_reference`.
- **Two sources that disagree** are both kept. A person settles it with `human` evidence (`overrules`); two people who
  disagree settle nothing. An expert's "no" in a workshop is a `contradicts` link, not an arbitration.
- `asserted` means "verified in the sources the hub read, at the version read", not "true in production".

## 3. Applications, parts and the whole system

- A **platform** (the macro application) contains **applications** (whatever starts on its own) and uses shared
  **libraries**. `landscape/<platform>` holds one `part` node per application or library, with its `paths`, `kind`,
  `technologies`, and `uses_library` links; `talks_to` there is an agent's hypothesis for a channel no reader reads.
- **A shared repository is read once**: its graphs are `<family>/<platform>` and every element of `technical`,
  `web_ui`, `data_access` and `batch` carries `application` (or `library`) from the path of its file (longest prefix
  of the parts' paths). A part has no code graph of its own: `list_graphs` on its anchor shows no code.
- **A repository per application** gives `<family>/<app>` graphs per application, contained in the platform.
- A link between two parts that do not depend on each other is cut: it becomes an unresolved reference, with
  `resolved_elsewhere` naming what one index of the whole folder had guessed. Those are not facts about the system.
- What the hub reads between parts: HTTP calls (`calls_remote`), gateway routes (`routes_to`, a route is an
  `entry_point` of kind `gateway_route`), message queues (`publishes_to` from code, `listens_to` from a consumer start
  point, one `channel` node per name), library use. A shared database, files and anything else are not read.
- How to read one part, and the whole: `kanopai-answer`, section 3.

## 4. The queue: what waits, for whom, and what it is not

`list_pending_decisions` takes exactly one of `anchor_id` or `graph_id` (filters `natures`, `audiences`, `triage`;
`out_of_perimeter` is hidden unless named), 100 items a page, `counts` of the whole queue. An item is one element or a
**lot** (a graph by status or gap reason, a count, 20 samples, an `unfold` to list the rest).

| Nature | Who acts |
|---|---|
| `question_to_ask` | a person: an expert in a workshop, business and technical together when code and a human disagree |
| `material_to_provide` | the client: missing code, DDL, document or access; then the reader is re-run |
| `agent_work` | an agent launched by the consultant: the second pass, open workshop notes, a producer to re-run |
| `governance_decision` | a person who is not the author: a submission to review, a proposal to decide |

**Triage** says what an item is worth: `human` (never settled by an agent, whatever its confidence),
`agent_resolvable` (a second pass from the code can probably settle it; what it cannot comes back as a question with
the agent's verdict `unresolvable` and its reason), `reader_to_improve` and `reader_to_add` (a reading rule or a reader
is missing: **not agent work**, an agent writing those links one by one never finishes and nothing says it is complete;
`triage_text` names the rule), `out_of_perimeter` (libraries, platform code). The **score** is a bounded structural
count: say "unblocks at least N elements", never a probability.

## 5. The operations, by intent

| You want to | Operations |
|---|---|
| know what this hub holds | `find_anchors {anchor_type: "application"}`, `anchor_neighbourhood`, `list_graphs {anchor_id}`, `get_graph`, `get_completeness` |
| find a thing by name | `search_existing {anchor_id, text}` (every graph of the anchor), `find_elements {graph_id, type, label_contains, natural_key_prefix, file_path_prefix, attributes}` |
| know what it is and on what it rests | `get_element {ref: {key, graph}, include_links_summary: true}`, `get_evidence`, `get_history` |
| follow links | `traverse {start, classes, direction, depth, graphs}`; a stored view with `run_view {view, parameters}` (list: `find_elements {graph_id: "views", type: "view"}`) |
| know what is missing | `list_gaps {anchor_id}`, `list_pending_decisions`, `run_view` `view:unread_material` |
| write | `validate_delta`, `submit` (or `submission_open`, `_append`, `_close`), `get_submission`, `withdraw_submission`: `kanopai-write` |
| review, govern | `list_submissions`, `get_submission_diff`, `review_submission`; `propose`, `record_proposal_instruction`, `decide_proposal` |

## 6. Bounds, and what cannot be stored

- `traverse`: depth 4, 500 nodes by default and 2,000 at most, 5,000 link rows, 100 graphs. It returns `hops`,
  `frontier` and `truncated`: say what it did not reach.
- `run_view`: 10 s, 1,000 rows a page, 200 nodes on a map. `find_elements` and `list_gaps`: 200 a page.
- A platform aggregates at most 200 applications; `view:parts_map` and `view:system_map` draw at most 200 nodes.
- A filter on `attributes` (such as `application`) is not index-backed: a scan of the graph, fine at tens of
  thousands of elements, not measured at a million.
- "Searched and not found" cannot be stored: write it in your answer or run report, never as a contradiction.
- `view:unread_material` is silent on files no reader indexes at all (a language CodeGraph does not parse): count the
  client's files by extension before saying everything was read.
- Every key reads everything; the reader account of the database is read-only by convention only. Never write to the
  database directly: everything enters through submissions.

## 7. Refusals: read the hint

Every refused call carries a `code`, a `message` and a `hint` that says what to do; read the hint before retrying.
`PARTITION_REQUIRED` (no graph or anchor given), `FORBIDDEN` (outside your `write`, a tool reviewing, approving your
own submission), `VALIDATION_FAILED` (one bad item makes the whole submission invalid), `UNKNOWN_ANCHORS` (create and
review the anchors first), `STALE_DIFF` (approve the diff you read), `LIMIT_EXCEEDED` (over 5,000 items in `submit`, a
view over 10 s: narrow it). A misspelt argument or a `null` value is refused before the hub as MCP error -32602 with no
hint: fix the argument, omit an attribute rather than send `null`. Not an error and as important: `validate_delta`
shows in `evidence_resolution` when your family was demoted to `inference`.

## 8. Where things are

In the unzipped folder: the launcher `kanopai.sh` (macOS, Linux) or `kanopai.cmd` (Windows) and `kanopai help`;
`kanopai status` (and `--parts`: one line per part, what is loaded and what is missing); `config/` holds the keys and
the principals (never open `config/kanopai.env`); `app/producers/<name>/README.md` says what each reader reads, its
variables and the gap it leaves; `data/work/<app>` is the indexed copy of the code; `skills/_kit/` holds the templates
of `KANOPAI-MANQUES.md` (what the hub could not do) and `JOURNAL-TERRAIN.md` (what was adapted on site).

## 9. Which skill next

| Open | When |
|---|---|
| `kanopai-answer` | a question about the client's system: where is the logic, what breaks, from the screen to the data, what is known, what was not read, on what a statement rests; any deliverable built from the hub |
| `kanopai-install` | install, start, declare the parts, load the code, keys, backups, re-read after a new code version |
| `kanopai-read` | something is not read, or read wrong: a reader's variable, a small producer, a bridge, a client's tool |
| `kanopai-ontology` | a kind of fact no ontology of the catalog can hold |
| `kanopai-view` | a question that will come back, or a count over many links: store it as a view |
| `kanopai-write` | write knowledge: rules, processes, workshop answers, the second pass on the queue |
| `kanopai-survey` | the hub is not installed and the code base must be surveyed first |

## 10. A request nothing prepared

No skill names your request: work it out, do not force it into the nearest prepared one.

1. **Say it in the hub's terms.** Which application or part, which kind of fact (code, data, screens, starts, links
   between parts, rules, processes, people's answers), which form for whom.
2. **Can a type hold it?** Look in `get_catalog` and `get_ontology` for a node or link type that carries that fact. If
   one does, ask whether the graph exists (`list_graphs`) and was read (`view:unread_material`, `get_graph`
   `perimeter`). A fact no type carries is not "unknown to the hub": the hub cannot hold it yet.
3. **Pick the route.** The hub holds it: answer with sources. It holds part: answer that part and list the rest. It
   cannot hold it: answer from the code or the documents, marked "not from the hub", and say what would make it lasting
   (a reader, an ontology, a view) with its cost. Asked again and again: a stored view.
4. **Count before acting** (elements, files, journeys), give a range, and ask for a go before work over ten minutes, a
   new ontology or a new reader.
5. **End with what was not read**, and one entry in `KANOPAI-MANQUES.md` when the product lacks something.
