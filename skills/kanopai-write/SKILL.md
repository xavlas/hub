---
name: kanopai-write
description: Write knowledge into a KanopAI hub - business rules read from the code, business processes and user journeys, what a document says, what an expert answered in a workshop or told the consultant, and the second pass on the gaps and hypotheses the readers left - as small deltas with evidence, checked before they are sent, reviewed by another person or approved on the consultant's own words. Use when a consultant says "write the business rules of this journey", "model the process of", "put what the expert said in the hub", "close the workshop", "handle the workshop notes", "settle this lot of the queue", "écris les règles métier", "modélise le processus", "mets dans le hub ce que l'expert a dit", "prépare l'atelier", "traite les notes de l'atelier", "relance un agent sur ce lot", or after a re-read of the code to check what became stale.
---

# Write knowledge into the hub

The one rule: **deposit evidence, never a confidence, never an invention. When you do not know, deposit a gap.** You say
where you read a thing; the hub derives its level and status. A gap is a result: the list of gaps is the client's list
of names to find, and a person reads it.

Writing is the expensive part and the part others rely on. Count before writing (the files, the journeys, the
elements), give the consultant a range in hours and tokens, and ask his go above ten minutes of work (the instruction
file's thresholds). `references/rules-process-workshop.md` holds what each kind of writing needs: rules from the code,
processes, workshops, the second pass on the queue.

## 1. Before the first item

- `whoami` with the key of your terminal (`KANOPAI_API_KEY`, the agent's): your families and the graphs you may write.
  The agent is a **tool**: it may deposit `code`, `configuration`, `contract`, `document` and `inference`, never
  `human`. Never read another key to get around a missing right.
- `get_ontology` of the graph you write, at the version of that graph (`get_graph`): types, keys, which families each
  type resolves, where a gap is allowed.
- Which graph: rules, requirements and documents in `functional/<app>`; journeys and processes in `process/<app>`;
  sessions and notes in `workshop/<app>`. A document you read (a specification, a procedure) is first a
  `document:<reference>` node of `functional/<app>`, so that its `document` evidence resolves. The readers' graphs
  (`technical`, `web_ui`, `data_access`...) belong to the readers: a correction posted there is overwritten at their
  next run. Write beside them, link to them.
- Where the sources are, in the hub's mission folder: documents in `mission/docs/`, DDL in `mission/database/`,
  workshop notes in `mission/workshops/`, each listed in `mission/survey/mission-inventory.tsv`; read them in place,
  never move them.
- On a repository shared by several applications the readers' graphs carry the platform's name; your graphs stay per
  application, and link across.

## 2. Search before create

Every name you will link to or create is looked up first, as written:

- `search_existing {anchor_id: "application:<app>", text, ontology?, type?}` across the application's graphs;
  `find_elements {graph_id, type, label_contains | natural_key_prefix | file_path_prefix}` for an exhaustive list;
  `get_element` on the candidate to check its key, type and status.
- **One match**: reuse its key. To change an element, read it, merge, and send it whole (an upsert carries the complete
  state: an omitted attribute is removed).
- **Several you cannot choose between**: a gap of reason `ambiguity`, the candidates in its detail. Never pick.
- **None**: an `unresolved_reference` with the name **as written** (`unresolved:<kind>:<name>`, its `expected_kind`,
  `searched_graphs`, a `hint`), and the link that cites it declared a gap (`unresolved_target`). Never the nearest name.

"Searched and not found" has no place in the hub: never a `contradicts` for an absence. Say it in your report.

## 3. Evidence and the confidence scale

Three levels, fixed: `hypothesis` < `asserted` < `confirmed`. Each family has a ceiling, and the hub checks the family:

| Family | Ceiling | Honoured when |
|---|---|---|
| `code`, `configuration` | asserted | `target.element` is a node whose type resolves that family (a file, method or class; a configuration node); otherwise demoted to `inference` |
| `contract`, `tool` | asserted | as declared (a tool's run, a contract) |
| `document` | hypothesis | the target is the `document:<reference>` node of `functional/<app>`; a `{uri}` is demoted |
| `inference` | hypothesis | always: a search, a reading of screens, an interpretation |
| `human` | confirmed | only a person or team key; from a tool key it is demoted to `inference` |

- A citation locates (`src/a/Order.java:120`, `§4.2`), it never identifies: a rule cites the line of its condition.
- Demotion is silent until you look: `validate_delta` returns, per evidence, the declared and the effective family.
  Fix the target of every one that came back `inference` when you meant more.
- One contrary evidence (`polarity: "contradicts"`) lowers a level and puts the element in `contradiction`: only for
  something you read and judged, never for "not found".
- The statuses a person sees: `gap`, `refuted`, `contradiction`, `to_confirm`, `asserted`, `hypothesis`. `asserted` is
  "the code or the configuration says so", not "true in production"; `confirmed` needs a person.
- An element at `asserted` whose `explanation.level_basis` is `realized_unverified` is realised only by guessed links:
  say it is unverified.

## 4. Small deltas, checked before they are sent

A delta is a header and items. Keep it small: one journey, one document, one lot of 50; a header per graph.

```json
{"header": {"graph": "functional/<app>", "ontology": "functional@1.1.0", "title": "Rules of the journey create an order, pass 1",
  "on_behalf_of": {"person": "operator"}, "tool": {"name": "kanopai-write", "version": "1", "run_id": "2026-12-17-create-order"}},
 "items": [
  {"op": "upsert_node", "key": "rule:orderservice-checkamount:le-montant-d-une-commande-est-strictement-positif", "type": "business_rule",
   "attributes": {"title": "Le montant d'une commande est strictement positif", "scope": "OrderService.checkAmount",
     "condition": "le montant est nul ou négatif", "effect": "la commande est refusée avec le message order.amount.positive"},
   "evidence": [{"family": "code", "target": {"element": {"key": "<method key, from find_elements>", "graph": "technical/<app>"}},
     "citation": "src/main/java/com/acme/order/OrderService.java:88"}]},
  {"op": "upsert_node", "key": "unresolved:method:PricingRules.apply", "type": "unresolved_reference",
   "attributes": {"name": "PricingRules.apply", "expected_kind": "method", "searched_graphs": ["technical/<app>"],
     "hint": "called by name from a configuration file"},
   "gap": {"reason": "unresolved_target", "detail": "no method of that name in the technical graph"},
   "evidence": [{"family": "inference", "target": {"uri": "kanopai-write:2026-12-17-create-order"},
     "note": "search_existing and find_elements on technical/<app>: no match"}]}]}
```

- `validate_delta {header, items}` first: it creates nothing and checks each call alone (repeat the nodes of the links
  in each batch). Read the errors, `unknown_anchors`, the effective families, `possible_typo`. Then `submit`.
- Above 5,000 items: `submission_open`, `submission_append` (`seq` from 0), `submission_close`. Keep the delta file in
  the project's `kanopai-runs/`: it is the record of the run and it holds client text.
- Read the diff of `get_submission`: created, gaps and contradictions introduced, `probable_duplicates`, `completeness`,
  `review.reasons`. A pure delta (no `replace_scope`) never removes what others wrote; retire your own with `remove`
  and a `reason`.
- Labels, titles, conditions, notes: the client's language. Keys, types, attribute names, enum values: English.

## 5. Review: another person, or the consultant's own words

What waits (`pending_review`) waits for a person: a contradiction introduced, another contributor's element touched,
anchors unknown, a version change, a graph that always reviews. **Tools never review, and nobody approves their own
submission.**

- With several people: tell the consultant what waits and why (`get_submission_diff {submission_id, section:
  "impacts"}`); a steward or the graph's owner other than the submitter decides.
- **Alone with the consultant** (`solo_reviewer` in `config/principals.yaml`): show him the counts, the reasons and what
  changes in three or four sentences, ask in one sentence ("Submission <id> on <graph> waits for <reasons>: <what it
  changes>. Do I approve it?"), and only on his explicit go run
  `kanopai review <submission> approve --go "<his words, verbatim>"` (or `reject`). The hub records his name and his words
  (`review_mode: "delegated_go"`). His words are copied, never written for him, shortened or translated; "go on" said
  about something else, or a general instruction earlier in the session, is not a go for this submission. If the
  command says the diff changed, show the new one and ask again.

## 6. What a person said

- **In a workshop**: the consultant asks, the expert answers, the session records it; closing the session deposits
  `human` evidence for a yes and a `contradicts` link for a no (`references/rules-process-workshop.md`). An expert's
  "no" is a claim to check, never an arbitration: a `human` evidence that contradicts would refute the element at once.
- **Outside a session** (the consultant tells you "the expert said..."): you may write it, as `inference`, with a `note`
  that quotes the words verbatim, who said them and when ("Selon <role>, le 12/12 : « ... »"). It stays a hypothesis.
  To make it `human`, it becomes a workshop question the consultant closes. Never rephrase a person's words inside the
  quote; your reading of them goes outside it, as yours.
- `human` evidence needs a person's key: `kanopai producer workshop close` and `handle` sign as the key they run with.
  From your terminal they sign as the agent and every `human` falls to `inference`. The consultant runs them in his own
  terminal, where `KANOPAI_API_KEY` is not set (the launcher then uses his key). Never swap or unset the variable to sign
  in his name.

## 7. What becomes stale after a re-read of the code

When the readers ran on a newer version of the code, start from the hub:

- `run_view {view: "view:to_review", parameters: {graph: "functional/<app>"}}` (then `process/<app>`): the links whose
  code changed while its key stayed. The link is `derived` (`state_causes`: `code_changed`), the rule or step
  `to_confirm`. Re-read the code at the citation; if it still holds, re-submit the link with fresh `code` evidence read
  in this session; otherwise correct or retire the rule. Re-submitting without re-reading clears the flag on a lie.
- A method removed from the code leaves its links `orphaned` (cause `removed`): the re-read waited on
  `breaks_elsewhere`, and its diff names each one. Link the rule to where it lives now, or retire it.
- Not flagged: new behaviour in new code (measure coverage again), a rule that cites code only by evidence without a
  link. A verdict of the second pass is cleared when its element changes: that element is agent work again.

## 8. Traps

- A rule written from a method's name or a constant: read the line of the condition.
- A gap removed to clean the queue: a reader's gap goes away when the reader replays, or with evidence; never by a
  `remove`, never by re-sending the node without its `gap`.
- Agent work that is not: `reader_to_improve`, `reader_to_add` and `out_of_perimeter` lots need a reader rule or
  nothing, `human` lots a person (`references/rules-process-workshop.md`, the second pass).
- Reading is the cost; the machine steps take seconds. Read the whole document first and annotate it, then build the
  delta mechanically, resolving each name through the hub before writing a link. A long document is read in several
  passes, never skimmed, and the unresolved names are the client's work list: never fixed silently.
- The client's vocabulary is where duplicates start. A client term for something the hub types is an anchor alias
  (`find_anchors` matches aliases; adding one is a reviewed anchors submission, list them for the consultant) or an
  attribute value, never a new type. Write what you learned (the regular expression of the client's requirement
  identifiers, how its documents become text, look-alike words) in the project's own notes or `CLAUDE.md`, never in a
  skill folder of the package, and never reuse another client's.
- When the ontology and a note of yours disagree, the ontology wins; fix the note.
- A whole application in one pass: a journey or a module at a time, with a budget, and stop when it is spent.
- A new kind of source run on the whole corpus at once: try it on one short document first, run it twice, and check
  that the keys are the same (a key that changed holds a position or a free choice) and that three of its gaps really
  are absent from the hub.
- A delta file, a session file or a report outside the client's machine: they hold client text.
