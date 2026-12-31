---
name: kanopai-view
description: Create, change or retire a stored view of a KanopAI hub (a named read-only Cypher query of the graph "views", run with run_view and drawn in the hub's Vues screen). Use when a consultant asks to see something of the hub again or to show it - "make a view of", "keep this query", "a table of ... for every application", "what does this screen touch", "crée une vue", "garde cette requête", "fais-moi un tableau de", "je veux voir ce que touche", "je veux revoir ça chaque semaine". Says which finished form draws which rows, how to try a draft before any review, and when a view is the wrong tool.
---

# A view, from one sentence

The consultant says what they want to see. You supply the rows; the hub draws them in one of a few finished forms. You
write no drawing. You try the query until its rows are right, and only then does a person review it.

## 1. Is it a view?

| The question | The tool |
|---|---|
| Asked once, or around one element | `traverse`, `find_elements`, `get_element`: no view |
| Already answered by a view of the hub | that view: `find_elements {graph_id: "views", type: "view", label_contains: "<word>"}` (each answer carries its whole query: 10 at a time) |
| Comes back, or is to be shown | a view |
| One picture for one document | a file you write from `run_view` rows |

A view works on any application of the hub: what changes is a parameter, never a name in the text.

## 2. Choose the form first

`references/forms.md` gives the columns of each form and a query to start from.

- From one thing a person picks, what can it touch: **reach**.
- Which applications are linked: **map**.
- Everything else: **table**, ten columns at most.

Tell the consultant in one sentence what they will see and in which form. If no form fits, say so and give the table: do
not bend the rows of a form to say something else.

## 3. Look at what the hub holds

`list_graphs {anchor_id}`, then `get_graph` (`counts.by_type`, `counts.by_class`) of the graphs the question touches, and
`get_ontology {name: "web_ui"}`, once for each of them (`batch`, `chain`...), for the names of their types, links and
attributes. A word of the consultant (« de nuit ») may have no attribute behind it: say so. One element, a view included:
`get_element {ref: {graph: "views", key: "view:<slug>"}}`. A type at zero is a reader that did not run, not a fact
about the code. What is missing goes in the view's description and in your answer.

## 4. Write it and try it, as often as needed

Read the plan rules in `references/cypher.md` first. Then run the draft; nothing is stored and nobody sees it:

```json
{"draft": {"cypher": "MATCH (g:Graph) WHERE g.id >= '' AND $application IN g.scope RETURN g.id AS graph, g.node_count AS elements ORDER BY graph LIMIT 100",
           "parameters": ["application:anchor"], "presentation": "table"},
 "parameters": {"application": "application:<app>"}, "limit": 20}
```

- A refusal says what to change (`details.refusal`, `hint`). Correct the draft and try again.
- Try it with every optional parameter absent, then given; on a big case, on a small one, on one that must answer nothing.
- Try it on the platform, not only on one of its applications: that is the value the screen gives an `anchor` parameter.
- Check numbers another way (an existing view, `get_element`, `list_gaps`), and the other columns with them, not only that
  a row is there. A number you cannot explain is not ready.
- The columns are those of the form, spelled the same.
- `draft_right`: your key only reads. Ask the consultant for a key that may propose; there is no way around it.

## 5. Submit it once

One delta on the graph `views`, with the ontology version `get_graph {graph_id: "views"}` gives:

```json
{"header": {"graph": "views", "ontology": "view@1.1.0", "title": "View: size of the graphs of an application",
  "evidence_catalog": {"ask": {"family": "inference", "target": {"uri": "kanopai-view:<slug>"},
    "note": "Asked by the consultant on <date>: <their sentence>."}}},
 "items": [{"op": "upsert_node", "key": "view:<slug>", "type": "view",
   "attributes": {"name": "Taille des graphes d'une application",
     "description": "Ce qui est lu pour une application, et sa taille. Un graphe absent est une source non lue.",
     "cypher": "<the draft, unchanged>", "parameters": ["application:anchor"],
     "presentation": "table", "scope": "anchor", "language": "fr"},
   "evidence": [{"ref": "ask"}]}]}
```

- `key` in English (`[a-z0-9_-]`); `name` and `description` in the consultant's language. The screen shows the first
  sentence of the description, the rest on demand: first what the view shows, then what it does not count, in a few
  sentences, with no column name. `scope`: `anchor`, `graph` or `hub`, after its main parameter.
- `validate_delta`, then `submit`, each with this object as its whole argument. To change a view, submit the same key whole; to retire it, a `remove` with a `reason`.
- Every view is reviewed by a person (`always_review`). Alone with the consultant (`solo_reviewer` in
  `config/principals.yaml`): say what the view shows and leaves out, ask for their go in one sentence, and only on an
  explicit go run `kanopai review <submission> approve --go "<their words, verbatim>"`. No go, no approval.
- Once applied, run it by its key (`run_view {view: "view:<slug>", parameters: {...}}`) and give the consultant the page: `/app/vues/<slug>` on the hub's address.

## 6. Limits

| Limit | What to do |
|---|---|
| 10 s (`timeout`), for each page: every page runs the whole query again | start from a narrower seek, bound each hop with `LIMIT`, walk once from the thing picked and never once per row found; past 5 s, tell the consultant a larger hub may be refused |
| memory of one read (`memory`) | return rows; do not carry a collected list on every row |
| 1,000 rows a page, 10,000 in all | the forms read every page; past that, aggregate or add a parameter |
| plan refused (`partition_scan`...) | the two plan rules of `references/cypher.md` |

A cut answer says it is cut. Never go around a limit, and never present stitched pages as complete.

## 7. Traps

- A twin of a view the hub ships: look first.
- « Peut écrire » is what the code allows, not what happens: the hub follows calls, not the conditions around them.
- An absence is what the hub does not see. Say it that way.
- Tried on one application only: try a second one when the hub has it.
- A view worth keeping elsewhere: its delta stays in `kanopai-runs/`, with one line in `JOURNAL-TERRAIN.md`.
