---
name: kanopai-answer
description: Answer a question about the client's system from a KanopAI hub, with the source and the level of every statement - where the logic of something lives, what breaks or must be retested if it changes, the path from a screen or a URL down to the tables, what is known of an application or of the whole platform, how complete the hub is and what it did not read, on what a statement rests, what the code says when the hub does not know - and turn it into a deliverable (a Markdown answer, a Mermaid picture, a standalone HTML page, a test list, the support of a workshop). French requests that call for it - « où est la logique de », « qu'est-ce qui casse si je change », « qu'est-ce qu'il faut retester », « montre-moi le chemin de l'écran aux tables », « qui écrit dans cette table », « qu'est-ce qu'on sait de cette application », « qu'est-ce que le hub n'a pas lu », « sur quoi c'est fondé », « documente ce parcours », « prépare l'atelier avec l'expert ». Read-only on the hub. Needs the hub's MCP server and any key.
---

# Answer from the hub

You answer with what the hub holds, and say where it stops. Every statement of an answer comes from a tool result of
this session, with its source (the evidence: `path:line`, a document section, a workshop answer) and its level. What
you add from your own reading of the code or a document is marked **"not from the hub"**. A gap, a truncation, a
missing graph is part of the answer, never hidden to make it look complete. Words and statuses: `kanopai`.

## 1. Before answering

- **Which application**: the one named, else `find_anchors {anchor_type: "application"}`; several fit: ask. The
  platform is the one with a `landscape/<platform>` graph, or that contains others (`anchor_neighbourhood`).
- **Which graphs exist** for the application: `list_graphs {anchor_id: "application:<app>"}` (on a shared repository,
  the code graphs hang on the platform: section 3). Note the version of each graph you read (`get_graph`): the answer
  holds for those versions only.
- **What was not read**: `run_view` `view:unread_material {application}`, each graph's `perimeter` (`coverage`,
  `excludes`), and `kanopai status --parts` (or `view:parts_status`) for a part with 0 files. A missing graph is a
  missing source: `web_ui` absent means no screen or URL is known, `data_access` or `database` absent means no data.
- **Reading `unread_material`**: its rows are gaps counted by reason, not calls the hub missed. `external_dependency`
  is code outside the repository (libraries, the language's runtime): nobody reads it. `unresolved_target` in
  `technical` is a name the repository also declares that the index could not pin, often a library method of the same
  name (`equals`, `append`): read the `examples` before calling it work. A part with files and 0 entry points or data
  links is a part whose stack is not read, not a part without calls: its `technologies` (`view:parts_status`) against
  the verdicts of `kanopai-read/references/readers.md` section 2 say which; name those parts in the answer.
- **Which views exist**: `find_elements {graph_id: "views", type: "view"}`. Reuse a view before composing a walk.
  `references/views-by-question.md` says which view answers which question, its parameters and how to read its rows.

## 2. From the client's words to elements

The views and walks take natural keys; never build a key from the words.

- Search in the client's words **and** in the code's language: labels of code, screens and tables are often in
  English or in abbreviations while the question is in French (« annulation »: cancel, annul).
- `search_existing {anchor_id, text}` across the graphs of the anchor, then `find_elements {graph_id, type,
  label_contains}` on the graph where the thing should be (a rule in `functional`, a check in `transaction_engine`, a
  screen in `web_ui` as `template` and in `functional` as `screen`, a URL as `entry_point`, a step in `process` as
  `task`, a table in `database`, a method in `technical` by `label_contains` or `file_path_prefix`).
- **One match**: read it (`get_element`, `get_evidence`). **Several**: list them with key, graph, label and status,
  and ask which one. **None**: say which graphs were searched; never take the nearest name.
- A business verb on a status (cancel, close, validate) often has no method of its name: it is a generic
  status-change entry point or service taking the target status as a parameter, with the allowed changes kept as
  reference data. Search the status value as well as the verb, in the code and in the data files.
- A screen the client names may be a file the web reader does not read while the templates it includes are: search
  the templates (`find_elements {type: "template", label_contains | file_path_prefix}`) before saying a screen has no
  link. `view:entry_point_chain` takes a template key as well as an entry point.
- A screen is not a rule: a screen applies several rules. Ask which behaviour changes before analysing all of them.
- The client's words may name something the code holds and nobody wrote as a rule: find the method in `technical` and
  start from it.
- A business area (« la comptabilité », « les commandes ») is a perimeter of paths: find its folders in the parts'
  `paths` or the files' paths (`find_elements {graph_id, type: "file", file_path_prefix}`), and confirm them with the
  consultant before counting anything in them.

## 3. One application, and the whole system

**Find the shape first.** `find_elements {graph_id: "landscape/<platform>", type: "part"}` gives the parts, their
`kind`, `paths` and `repository`. `anchor_neighbourhood` on the platform gives the applications it contains.

**A part of a shared repository** has no code graph of its own. Read the platform's graphs and cut:
- elements: `find_elements {graph_id: "technical/<platform>", type, attributes: {application: "<slug>"}}`; a library's
  elements carry `library` instead. `application` is on the code's nodes, the entry points and templates of `web_ui`,
  the start points of `batch`, and the links of `data_access` (`{kind: "link", type: "calls_repository"}`); the links
  of `technical` and `web_ui`, `unresolved_reference` and `unresolved_object` nodes do not carry it: their ends do, and a link's natural key holds both
  ends' keys. An "attribute not declared" refusal is about that type, not the graph;
- views: run them on the **platform** anchor, then keep the rows of the part: give the part's `paths` as `prefixes`
  where the view takes them (`view:chain_coverage`, `view:rules_coverage`, `view:perimeter_resources`), otherwise keep
  the rows whose keys are in the part's element list (a natural key of code holds its file path: the part is the
  longest of the `paths` that prefixes it);
- `traverse` does not filter on `application`: walk on the platform's graphs and assign each node to its part.

**A part with its own repository** has its graphs under its own anchor: read them like any application.

**The whole system.** Views run on a platform read the graphs of the applications it contains (up to 200). Between
parts, the hub holds HTTP calls (`calls_remote` in `web_ui`), gateway routes (`routes_to`), queues (`publishes_to`
and `listens_to` on a `channel` in `batch`) and library use (`uses_library` in `landscape`): count and rank them per
part: list the links (`find_elements {graph_id, kind: "link", type}`, 200 a page), then give each end its part, from
the `application` attribute `find_elements` returns on the end's node (an entry point, a start point), or for code from
the longest part path that prefixes the file in its natural key. Traps:
- `view:parts_map {application: "application:<platform>"}` is the picture of the parts and what links them, whether
  they share one repository or not: an edge per pair of parts and kind of link (`calls_remote`, `routes_to`, `queue`,
  `uses_library`, `talks_to`) with its count, links at `hypothesis` counted apart, a `not_drawn` row for what it could
  not place. Start from it, then list the links above when a count must be checked. `view:system_map` counts only
  links between graphs of different applications: on a shared repository it shows none between its parts.
- A cut link (an unresolved reference with `resolved_elsewhere`) is what a single index of the folder guessed between
  parts that do not depend on each other: not a dependency, often test code or a homonym.
- A part at 0 may be a part no reader could read (another language, a static front): check its `technologies`, name it as
  not read, never as absent or isolated.
- A link at `hypothesis` (a URL matched on its path alone, a route whose target was guessed) is counted apart; when it
  changes the answer, open the calling code first: one search often settles it.
- A gateway forwards to every part it routes to: rank it apart, or every part looks called by it.
- A shared database, files, scheduled exchanges and anything else are not read: every count of links between parts is a
  lower bound, and a part with no link is not proven isolated.
- **Who calls a part**: the `calls_remote` links whose target entry point carries its `application`, the gateway
  routes to it, the senders on the channels it listens to; `view:code_reach_up` from one of its methods climbs remote
  callers too. A change to a part's data or interface is retested from its callers: count them in the answer.
- A count over hundreds of links is a stored view (`kanopai-view`, which can read `application` on both ends in one
  query), not hundreds of reads.

## 4. The questions, and the trap of each

Details, parameters and how to read the rows: `references/views-by-question.md`.

| Question | Start from | Trap to say in the answer |
|---|---|---|
| Where is the logic of X | the element found (section 2), `get_evidence`, `view:rule_perimeter` | a rule written from a document is a `hypothesis` until code realises it; a rule nobody wrote lives in a method |
| What breaks if X changes, what to retest | `view:rule_perimeter` (around the rule) and `view:code_reach_up` (what reaches its code) | neither gives the tables: run `view:entry_point_chain` on the entry points reached, or `view:table_writers` on a table, and name them; the perimeter never follows calls; the climb stops silently at a call made by name (a service engine, XML, reflection, a message bus), unless an agent added those links; 0 rows is not "nobody calls it": the key is wrong or no code was read for it, since a known method always returns its own row |
| From a screen or URL to the tables | `view:entry_point_chain`; mirror `view:table_writers` | one path per table (the shortest); a `no_data` is about the hub, not the application |
| What is known of this application, or how its parts hang together | `view:application_layers`, `view:component_map`, `view:parts_status`, `view:parts_map`, the processes of `process/<app>` | a layer with 0 elements is a reader not run or not able, not an empty layer |
| How complete, what was not read | `view:chain_coverage`, `view:rules_coverage`, `view:unread_material`, the queue's `counts.by_triage` | a link present is not a link right; the denominator is what the readers produced |
| On what is this based | `get_element` (`explanation`), `get_evidence`, `get_history` | a citation locates, it does not prove; `inference` is an agent's guess |
| What changed under the documented rules | `view:to_review` on `functional/<app>` and `process/<app>` | nothing listed means "nothing flagged", not "nothing changed" |
| Prepare a workshop | `list_pending_decisions {anchor_id, natures: ["question_to_ask"]}` | only `human` items go to an expert; `reader_to_*` items are not questions; an empty queue and the way answers come back: `references/views-by-question.md`, "A workshop" |

**A question no view answers** is composed from the read operations: `find_elements` with filters to bound the
population, `traverse` by class from each element, `get_element` to read attributes. Count the calls before you start;
above about a hundred reads, store a view instead (`kanopai-view`). An absence of link is never an absence in the code:
calls made by name, reflection, configuration, screens not read and unresolved calls (`unresolved_*` links that keep the
name) all hide callers. Code that implements an entry point, a service, a start point or a rule (its outgoing
`code_implements`, an incoming `implemented_by` or `calls_code`) is reached from outside the calls even with no caller.
`code_implements` exists only for what a reader or an agent wrote (screen entry points, start points, engine
transactions, written rules): a service declared in a file no reader reads has no node, so its implementation looks
uncalled; check such names in the code before dropping a candidate. A framework also writes what no file names: fields
of a form taken from a service or an entity, queries derived from a method name, default routes. Read the definition
they come from before saying a field is never shown or a table never read.
"Nothing calls it" is a candidate list to check in the code and with the consultant, never a verdict.

## 5. Read an answer correctly

- **Status and level first.** `asserted` is verified in the sources read, at that version, not "true in production";
  `hypothesis` is what a document or an agent says: never write it as a fact in a design, a test or a ticket.
- **A `contradiction` is two answers**: give both with their evidence, say nobody settled it.
- **A gap tells what to look for**: quote its reason and the name kept. Do not fill it with the nearest name.
- **Absence is not a result**: "not in the graphs read: X, Y" is the honest sentence, with what would read it.
- **Bounded results**: `truncated`, `frontier`, a `next_cursor`, a map cut at 200 nodes. Page through, or say the
  counts are lower bounds and ask whether to narrow the question.

## 6. When the hub does not know

1. Say it: what you asked, which graphs you read, what is missing and why (not read, not readable, no type for it).
2. Give the cost of filling it, with what changes the range, once you checked the remedy applies: the reader's
   verdict for that technology (`kanopai-read/references/readers.md` section 2) says whether a setting or a re-run
   closes it or a new reader comes first. Orders of magnitude: a reader's variable or a re-run is minutes; a small reader
   for a new format 0.5 to 1.5 h, once, and it then runs with no agent and no tokens; an ontology proposed, decided and loaded 0.5 to 1.5 h; the rules of one journey, two
   passes with a verifier, about 1.5 h and 0.3 to 0.5 million tokens; a whole application is never one pass, it is
   done journey by journey or module by module. Ask for a go before any of these.
3. Offer to answer now from the code or the documents (the client's checkout, or the indexed copy under
   `data/work/<app>`), every such line marked "not from the hub", with its file and line. Say which reader, ontology or
   view would make the answer lasting.
4. A case the hub cannot serve yet is written with its cost or taken out of the promise with the consultant; never
   silently dropped. When the product lacks something, one entry in `KANOPAI-MANQUES.md`, anonymised.

## 7. The deliverable

- **Form**: the one asked; otherwise Markdown with a source and a level on every line; a Mermaid picture under about 50
  nodes (`references/mermaid.md`); a standalone HTML file that opens without network beyond that; a stored view when
  the question will come back. Diagrams are drawn from view rows or walk results only, never completed from memory.
- **Header**: the question as asked, the application, the date, the graphs read with their versions, the code version
  when known (the commit of the indexed copy), the views run with their parameters, rows and truncation.
- **Every line**: the statement in the client's words, its citation, its level, its key `<graph>::<natural key>`.
  Before handing over, call `get_element` on every key cited: a key that does not resolve is removed or moved to gaps.
- **End**: graphs missing, truncations, levels below `asserted`, what was answered "not from the hub", the questions
  for experts (one per `hypothesis`, `to_confirm` or `contradiction` that matters).
- **Where**: the project's own folder (`deliverables/` unless the consultant says otherwise). Client text never leaves
  the machine, never enters the KanopAI repository. A document is a snapshot: regenerate it after a re-read and keep
  the previous one, it is the reference of the next `view:to_review`.

## 8. Stop and ask

- Several candidates for the client's words; a screen when a rule is meant; a name the hub holds nowhere.
- A truncated or cut result the answer depends on: give the counts, propose a narrower start.
- A missing graph that changes what the answer can claim: say the limit first, ask whether to go on.
- A contradiction on the path: it goes to an expert, you do not settle it.
- The answer needs work over ten minutes, a new reader, a new ontology, or a question that spans many parts by hand.
- Two ways to fill a gap that cost very differently: give both costs and your recommendation.
- The change asked is the opposite of what the requirement says: ask whether the specification will change too, its
  sources would then be out of date.
- A rule that crosses several applications: say it, and ask which application to analyse first.
- A rule the hub holds nowhere: write the name as the person wrote it and the graphs searched, and ask whether to record
  it as an unresolved reference or to look in a document first; never pick the nearest rule.
