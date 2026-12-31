# KanopAI producer guide

This guide is for whoever, or whatever, wants to write into a KanopAI hub: an indexer, an analysis skill, an LLM agent, an
import tool, a person at a workshop. It is written from what the four pilot producers of the pilot taught
(CodeGraph, the DDL reader `producers/database`, the code scanner `producers/data-access`, the functional agent run
`producers/functional`, and the evidence-only `producers/elevation`). The rules are in `VISION.md`; the technical design is
`docs/DESIGN.md`. An agent that has never seen the server code should be able to work from this guide and from the hub's own
answers (`describe_contract`, `get_catalog`, `get_ontology`). `skills/kanopai-read/SKILL.md` and `skills/kanopai-write/SKILL.md` are the same content
shaped as skills for agents.

The rule that holds everything together (VISION 6.3): **a producer deposits evidence, never a confidence, and attaches every
link to a relation class. The hub derives the level and makes the link traversable, the same way for everyone.**

Contents: 1. Before you start. 2. Read the contract. 3. The nine questions. 4. Natural keys. 5. Search before create.
6. Evidence. 7. Gaps. 8. The delta file and the submission. 9. The diff and the review. 10. Proposing an ontology.
11. Getting a principal. 12. Known limits. 13. A complete minimal producer. 14. Checklist.

---

## 1. Before you start

What a hub is, in five lines:

- Knowledge lives in **graphs**. A graph is the unit of production, submission and replacement. It has one ontology, one
  owner, a scope made of **anchors** (application, repository, external system, project, workshop, team), a version.
- Everything in a graph is a **node** or a **link**. A link relates two nodes, never a link. A link may leave its graph and
  point to a node of another graph; it then lives in the graph of the producer that found it.
- Nothing enters directly. You send a **submission** (a header plus a delta). The hub validates it, computes a **graph
  diff**, and either applies it at once (nothing breaks) or waits for a person (section 9).
- You never write to Neo4j. The read layer is read-only by convention only: a write through it is a breach.
- The hub speaks MCP over HTTP at `http://localhost:3000/mcp` in the dev compose. One tool call is one JSON-RPC POST with
  `Authorization: Bearer <key>`; stateless, no `initialize` needed. The result is in `result.structuredContent`; a refused
  call has `result.isError` and a JSON `{ error: { code, message, hint } }` in `result.content[0].text`. Read the `hint`.

```sh
curl -s http://localhost:3000/mcp -H "Authorization: Bearer dev-agent-key" \
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"whoami","arguments":{}}}'
```

Start the dev stack with `podman-compose -f compose/podman-compose.yml up -d` (Podman only), and see `docs/DEV-STACK.md` for
the dev keys. The keys committed in `compose/` are dev-only.

## 2. Read the contract

Three calls tell a producer everything it needs; make them first, every run, because the catalog changes.

| Call | Gives you | Use it to |
|---|---|---|
| `describe_contract` | the relation classes, evidence families with their caps and how each is verified, levels, statuses, link states, gap reasons, the completeness vocabulary, the nine write-contract questions with the operation that answers each, limits, error codes with hints, conventions | learn the rules without reading code |
| `get_catalog` | every ontology with its node types (name, description, natural key template and example) and link types (name, class, description) | choose the ontology, see the shape of keys |
| `get_ontology` (`name`, `version?`, `format?: "yaml"`) | the full expanded ontology: attributes with types and `required`, endpoints of every link type, `gap` rules, `resolves_evidence`, `form`, `fallback_keys`, `locator`, `writers`, completeness constraints | write items that validate |
| `whoami` | your principal: kind, team, roles, evidence families you may declare, graphs and anchors you may write, whom you may act for | know what you are allowed to say |
| `list_graphs` (`anchor_id?`, `ontology?`) and `get_graph` | which graphs exist, their ontology version, owner, scope, version, coverage and recent submissions | know whether you create a graph or add to one |

Read the `description` of the ontology you will write in: it is written for agents and says how to write to that graph
(`catalog/functional/1.0.0.yaml` states, for example, that document evidence must target the document node, and that facts
which belong to one document never go on shared nodes). If the ontology you need does not exist, section 10.

Anything unknown in an item is refused (`unknown_type`): validation is strict. Anything you add beyond the declared attributes
is accepted if its name matches `^[a-z][a-z0-9_]*$` and its value is a scalar or a list of scalars (free enrichment); a name
close to a declared one produces the warning `possible_typo`. A singular thing of a client (an exotic exchange mechanism) is
a value, not a new type.

## 3. The nine questions of the write contract

VISION 8.1: a producer that cannot answer these nine questions is not ready to write. Each question has a call that answers
it (`describe_contract` lists them). The table gives the answers of the pilot producers, then each question is explained.

| # | Question | CodeGraph | DDL reader | Code scanner | Functional agent |
|---|---|---|---|---|---|
| 1 | Graph and ontology | `technical/pilot`, `technical@1.0.0` | `database/pilot`, `database@1.0.0` | `data_access/pilot`, `data_access@1.1.0` | `functional/pilot`, `functional@1.0.0` |
| 2 | Anchors | `application:pilot`, `repository:pilot` | same | same | `application:pilot` |
| 3 | Consumes | nothing | nothing (reads DDL files) | the technical and database graphs (both must exist, else it stops) | database and technical graphs, by `search_existing`, `find_elements`, `get_element`; a miss becomes a gap |
| 4 | Types and classes | `calls`, `references`, `imports` as `depends_on`; `contains` as `contains`; `implements` as `implements` | `contains` and `defines` as `contains`; `references`, `touches`, `trigger_on` as `depends_on`; `synonym_for` as `denotes`; `derived_column` as `derives_from` | `embedded_sql`, `header_constant`, `row_mapping`, `declares` as `depends_on` | `document_part` (contains), `concerns`, `uses_data` and `launches` (depends_on), `code_implements` (implements) |
| 5 | Evidence families | `tool`; `inference` for weak edges | `tool`; `inference` for names found in code | `code`, `tool`, `inference` | `document`, `inference` |
| 6 | When it does not know | a gap node per unresolved name, classed by reason | `unsupported_format`, `parse_failure`, `missing_source` gaps | `unresolved_object` gaps with the name kept | `unresolved_reference` gaps, and the link to them declared a gap |
| 7 | What it replaces | its whole graph (`replace_scope: "graph"`) | its whole graph | its whole graph | nothing: pure deltas and `remove` items |
| 8 | On behalf of | `operator`, the person who ran it | same | same | same |
| 9 | Finding what exists | its own keys | its own keys | resolves both ends by natural key through the MCP | `search_existing`, then `find_elements`, reuses and re-submits |

The elevation writes no graph: it deposits `code` and `configuration` evidence on links of the functional graph with
evidence-only submissions (open to every principal; the family must still be in its list).

**1. Which graph, which ontology.** Run `get_catalog`, then `list_graphs` for your anchor. A graph is created by its first
submission: `header.scope` must then hold exactly one anchor of each type in the ontology's `graph.scope_anchor_types`, and
`header.graph` must equal the ontology's `id_pattern` filled from the scope (`technical/pilot` for application
`pilot`). Afterwards `scope` must equal the graph's scope and `ontology` its version, or a newer published version of the
same ontology (which needs `replace_scope: "graph"` and is always reviewed). `cardinality: one_per_scope` allows one graph
of that ontology per scope; `many_per_scope` allows several, named by the id the scope gives with an optional
`-<suffix>` (`database@1.1.0`: `database/toyapp` and `database/toyapp-audit`, one per schema); the graph's owner is by default the team of the first submitter (`default_owner`).

**2. Which anchors.** `find_anchors` (`anchor_type`, `text`) and `anchor_neighbourhood`. Anchors are nodes of graph `anchors`.
A node that stands for a pivot object carries it as `anchor_ref` when its type is `anchor: required` or `optional`; otherwise
it inherits the anchor of the graph's scope. When the pivot object has no anchor yet, you do not invent one: you declare an
`unresolved_anchor` gap (section 7). Creating anchors is a reviewed act reserved to those whose principal may write under
them; the list of unresolved anchors is the list of anchors to create.

**3. What you consume, and what happens when it is missing.** Reading is bounded by a partition: every read names a graph, an
anchor or an element (`PARTITION_REQUIRED` otherwise). Read with `find_elements` (one graph, filter by type, status,
label), `get_element`, `traverse`, `list_gaps`. Decide in advance what a miss means: in the pilot it never meant "guess",
it meant "declare a gap with the name kept" (sections 5 and 7). Check `applying_graphs` in read results: a graph being applied
is half-visible.

**4. Types and classes.** `get_ontology` gives every link type's class, its allowed endpoint types and its attributes.
Every link type belongs to exactly one of the ten classes: `contains`, `precedes`, `depends_on`, `implements`, `concerns`,
`decides`, `contradicts`, `same_as`, `derives_from`, `denotes`. A producer does not choose the class per link; the type
decides. Queries cross graphs by class ("what depends on X" follows every `depends_on` whatever its type). Endpoints written
with a bare type name are in the same graph; `database/column` style endpoints are cross-graph links; a technical link can
never leave its graph.

**5. Which families, hence which ceiling.** `whoami` gives the families your principal may declare; section 6 gives the
ceiling of each. If your claims are mostly inference, say so: they will sit at `hypothesis`, and that is the right place for
them until someone confirms.

**6. When you do not know.** Deposit a gap, never an invention (section 7).

**7. What you replace.** Two modes. A producer that sees its whole subject (an indexer, a DDL reader) submits with
`replace_scope: "graph"`: everything of the graph not in the submission is retired, and the hub classifies the links other
graphs placed on what changed (`intact`, `derived`, `orphaned`). Some ontologies allow a bounded replace by anchors
(`replace: anchors`). A producer that adds over time (an agent per document, a workshop) submits a pure delta, with no
`replace_scope`, and retires with `remove` items. Never use `replace_scope: "graph"` on a graph other contributors write to.

**8. On behalf of whom.** A `person` principal is its own origin. A `tool` or `team` principal puts the person or team in
`header.on_behalf_of: { person?, team? }`, accepted only for ids in its `acts_for` (otherwise `FORBIDDEN`). Everything else
in the origin (tool name, version, run id) comes from the authenticated principal and `header.tool`, never from the item.
Fill `header.tool` with a name, a version, and a `run_id`: it is what a reviewer sees.

**9. Finding what exists.** Your own identifiers as natural keys if you have them; otherwise `search_existing` (section 5).

## 4. Natural keys

The hub assigns element ids. You supply the **natural key**: the identity of the thing from your point of view. A new
submission finds the element it updates by that key instead of creating a second one, and the key decides, after a
replacement, whether a link placed by another graph stays `intact`. Its stability is your responsibility.

- The hub's id is `sha256(graph + key)`: a key is unique **per graph**, and the same key in two graphs is two elements.
- Read the template and the enforced `pattern` of each type in `get_catalog` / `get_ontology` (`file:{path}`,
  `document:{reference}`, `screen:{norm(title)}`, `column:{table}.{column}`). A key that does not match the pattern is an
  error. A key is at most 2048 characters.
- **A key never holds a position.** Not a line number, not a section number, not an ordinal that moves. CodeGraph's own id
  hashes the start line: only 92.27 % of its ids survived a real revision, against 99.81 % for the composed key
  `<kind>:<file_path>#<qualified_name>` (see `docs/measurements/codegraph-natural-keys.md`). The functional graph keys a
  change by its document and subject (`change:SPEC600:treatment:XPILCA05`), and a section number is an attribute (a locator).
- Normalization used by several ontologies: `norm(x)` = NFKD, diacritics removed, lower case, every run of characters outside
  `[a-z0-9]` replaced by `-`, leading and trailing `-` removed. Apply it in one place, in code, never by hand.
- Attributes that move (a line shift, a file hash) are declared `volatile` in the ontology: changing them rewrites the
  element but is not a change of content, and no history event is emitted.
- A thing you know was renamed: put the old key in `previous_keys` of the new node. Links of other graphs then become
  `derived` with `derived_to` pointing to it, instead of `orphaned`. Without it, the ontology's `fallback_keys` may still flag
  a likely successor. Nothing is ever re-attached silently.
- A link may omit its `key`: the default is `<type>(<source key>-><target key>)` (with `<graph>::<key>` for another graph and
  `@<anchor id>` for an anchor), so repeated call sites merge. A reference to a link by key needs `link_type`.
- The endpoints of an existing link never change: another source or target is `link_endpoints_changed`; use another key or
  remove the old link.
- **An upsert carries the complete state.** Attributes you omit on a re-submission are removed. To change one attribute of a
  shared element, read it, merge, and send it whole.
- Known approximation: C++ overloads of the same name in one file are told apart by order in the file (`~1`, `~2`). Inserting
  one before another shifts the ordinal and a link of another graph can stay `intact` while pointing to the sibling
  (0.008 % of nodes measured on pilot).

### 4.1 The client's language

What a producer writes for people is in the **client's language**: labels, descriptions, titles, notes and the texts of
workshop questions and answers (French for pilot). What machines read stays in **English**: identifiers, natural
keys, node and link types, attribute names, enum values and code. A task is `task:settlement-stock-order/book-settlement`
with the title "Valider la commande"; a workshop note has `reason: free_answer` and a French `text`. Decide the
language in the producer itself (its prompt or its code), not in a later delta: a graph replaced by its producer would
undo the translation. System objects written for every client (seed views, ontology descriptions) stay in English.

## 5. Search before create

A producer without identifiers of its own (a skill reading documents, a workshop) must not invent elements that already exist
under another name. Three skills must not produce three "tariff rule" nodes (VISION 4.2). Before creating:

1. `search_existing` with `anchor_id` (required), optionally `ontology`, `type`, `text`. It returns active nodes anchored on
   the anchor or in a graph scoped on it, with `natural_key`, `label`, `aliases`, `status`. `text` is a fulltext search.
2. For exact lists of one type in one graph, page `find_elements` (`graph_id`, `type`, `label_contains`, 200 per page).
   The functional agent and the code scanner read every database node they could link to once, and matched by natural key.
3. If something matches: **reuse its key**, merge your attributes into its current ones, add your evidence, send it whole.
   If several match: the choice is yours; if you cannot decide, declare the ambiguity (`gap.reason: "ambiguity"`) rather than
   pick. If nothing matches: create it, and let the instruction's `duplicate_check` tell you if a probable twin exists (it
   compares normalized labels only; it reports, it never blocks).
4. Put facts that belong to one source on source-specific nodes (a change, a requirement), never on shared nodes. Shared
   nodes (module, screen, business rule) are written by many.

## 6. Evidence

Every upsert carries at least one evidence. An evidence says what it designates, which family it belongs to, and whether it
supports (default) or contradicts the claim:

```json
{ "family": "code", "target": { "element": { "key": "method:src/a.cpp#X::f", "graph": "technical/pilot" } },
  "citation": "src/a.cpp:120", "note": "reads BRANCH_FLAG_TRGT2" }
```

`target` is an element (`{element: Ref}`) or a URI (`{uri, section?}`). A `citation` locates, it never identifies.
**A family is verified, it is not declared**: the hub computes the effective family, and the level follows.

| Family | Ceiling | Verified by | What it needs to be honoured |
|---|---|---|---|
| `tool` | `asserted` | the principal | principal allowed `tool` (default for kind `tool`); the target is typically the tool run, a `{uri}` |
| `code` | `asserted` | resolution | target is an **existing element** whose type lists `code` in `resolves_evidence` (technical symbols and files, database code objects, the Pro*C header-declared file of `data_access@1.1.0`); not a gap of reason `missing_source` |
| `configuration` | `asserted` | resolution | same, for types that list it (technical files) |
| `contract` | `asserted` | declared (no ontology carries such objects yet) | accepted as declared until an ontology resolves it |
| `document` | `hypothesis` | resolution, where the ontology makes it resolvable | in `functional@1.0.0`, target the **document node** (`{element: {key: "document:SPEC600"}}`) with the section and requirement id in `citation`; a `{uri}` target is demoted |
| `inference` | `hypothesis` | the principal | always accepted; this is where demoted evidence lands |
| `human` | `confirmed` | the principal | principal of kind `person` or `team` (workshop, arbitration); a tool cannot claim it |

What happens when it does not hold:

- **Not allowed for your principal** (you declare `human` as a tool): the evidence counts as `inference`.
- **Resolvable but not resolved** (a `code` evidence whose target does not exist, or whose target type does not list the
  family): demoted to `inference`, and the claim caps at `hypothesis`. What you deposited stays; it is just at the level that
  is honestly yours until someone confirms. `validate_delta` returns, per evidence, `declared`, `effective` and `resolution`:
  run it and read it. If a family you expected comes back `inference`, fix the target, not the family.
- **Re-resolution**: when a later submission retires or creates the target, the evidence is re-resolved and the holder
  recomputed. Retiring a code node in a re-index downgrades the evidence other graphs hold on it, which counts as a break
  elsewhere (section 9).

The level is the highest ceiling among the effective supporting families, then: one contrary evidence (or a `contradicts`
link on either end) lowers it one level, once; an element that relies on a `derived` or `orphaned` link is capped at
`hypothesis`; an element relying on a partially covered other graph is capped at `asserted`. The status is derived:
`gap` > `refuted` > `contradiction` > `to_confirm` > `asserted` > `hypothesis`. `get_evidence` on any element answers "what do you rely
on", with the locator, the families, the explanation and a `next_step`.

Practical rules the pilot produced:

- **Share evidence that is shared.** A run of an indexer is one `evidence_catalog` entry (`{family: "tool", target:
  {uri: "kanopai-ddl:<run>?rev=<commit>"}}`) cited by `{ "ref": "run" }` from every item. Catalog entries must target a URI;
  evidence that targets an element goes inline. Put the code revision in the URI or in `header.tool.run_id`: the diff does
  not name it.
- **Evidence accumulates and is idempotent.** Redepositing the same inline evidence on the same element is a no-op.
- **A re-statement withdraws your earlier evidence.** When you re-submit an element under your replace scope, what you
  deposited before stops counting unless you cite it again. Evidence from other principals keeps accumulating. A scanner that
  reclassifies a statement from `code` to `inference` therefore lowers the link, as it should.
- **Judge weak matches as inference.** CodeGraph edges that are heuristic, fuzzy or below confidence 0.6 are cited with
  `inference` (12,280 links on pilot). A bounded text search is `code` only when it targets the node that holds the match.
- **Add evidence to what others wrote** with `add_evidence` items (target `ref`): an evidence-only submission is open to
  every principal on every graph, but must stay within your families. Contrary evidence always triggers review. An arbitration
  is `human` evidence with `overrules: [<evidence ids>]`; only inline evidence of the same submission's graph can be
  overruled. Polarity `supports` settles the claim as true; polarity `contradicts` settles it as false, and the element
  becomes `refuted`. The element then carries `arbitration {evidence_id, polarity, by, at}`; two non-overruled human
  evidence of opposite polarities settle nothing.
- **A contradiction is a judgment, not a rule.** The elevation deposits a contrary `code` evidence only for a candidate an
  agent has read and judged for the same purpose. An absence of match is not a contradiction.

## 7. Declaring gaps

Silence is an answer (VISION 3.2). When you do not know, say what you do not know; a gap is a first-class element, queryable
with `list_gaps`, and the work list of the client.

- Put `gap: { reason, detail? }` on a node or link whose type has `gap: allowed` or `always`. A type with `gap: never` refuses
  one; a type with `gap: always` requires one. Status becomes `gap`, whatever the evidence.
- Reasons: `unresolved_target` (a name that resolves to nothing, or to several things), `external_dependency` (outside the
  indexed perimeter: libc, a third-party library, another owner's schema), `missing_source` (the source is declared absent: a
  file that was cited and does not exist), `unsupported_format` (a file you cannot read), `parse_failure` (a file you read
  badly: what was read stays), `ambiguity`, `unresolved_anchor`, `below_threshold`, `other`.
- **Keep the name.** An `unresolved_reference` (functional) or `unresolved_object` (data access) node holds the name as
  written; a link that would have pointed to the real thing points to it and is declared a gap too. A cited table, column or
  executable is never invented, and a misspelt column is never attached to its neighbour. This produced the client's work list
  of the pilot: 24 columns to correct in the SPECs, a missing trigger, five shells nobody indexes.
- **A pivot object without an anchor**: add a node of the built-in type `unresolved_anchor` (key
  `unresolved_anchor:<anchor_type>:<slug>`, attributes `anchor_type`, `name`, `hint`); links may use it where an anchor is
  expected. A `node_has_anchor_ref` constraint still reports it as a violation, on purpose.
- **Aggregate noisy gaps.** CodeGraph leaves 300k unresolved references on pilot; the adapter writes one gap node per name,
  one gap link per referencing symbol, and classifies each mechanically (`external_dependency` if no symbol of the repository
  has that short name, `unresolved_target` otherwise). Classify by a rule you can state, in your own data.
- **Declare what you did not read.** `header.perimeter: { covers, excludes?, depth?, coverage: "complete" | "partial" }`.
  A graph that never declares a perimeter counts as `complete`, which is why the technical graph claimed completeness while
  shells were not indexed. If you skip file types or directories, say `partial` and list them in `excludes`; partial coverage
  caps what other graphs assert on top of yours at `asserted`, honestly.
- A negative search ("looked, found nothing, down to this depth") has no home yet; do not store it as a contradiction. Keep it
  in your run report and say it in the submission title or notes (section 12).

## 8. The delta file and the submission

### Delta file

A producer should write its result to a file before sending it: the file is the record of the run and can be re-submitted.
The format of all four pilot producers is NDJSON: the first line is `{"header": SubmissionHeader}`, then one `DeltaItem` per
line.

```json
{"header":{"graph":"functional/pilot","ontology":"functional@1.0.0","title":"SPEC900 read by an agent","scope":["application:pilot"],"on_behalf_of":{"person":"operator"},"tool":{"name":"kanopai-functional","version":"0.1.0","run_id":"r-42"}}}
{"op":"upsert_node","key":"document:SPEC900","type":"document","attributes":{"reference":"SPEC900","title":"A test","version":"1.0","file_name":"SPEC900.docx"},"evidence":[{"family":"document","target":{"element":{"key":"document:SPEC900"}},"citation":"SPEC900.docx"}]}
{"op":"upsert_link","type":"document_part","source":{"key":"document:SPEC900"},"target":{"key":"requirement:S_TEST_900_010"},"evidence":[{"family":"document","target":{"element":{"key":"document:SPEC900"}},"citation":"§2.1"}]}
```

Items:

| `op` | Fields | Meaning |
|---|---|---|
| `upsert_node` | `key`, `type`, `label?`, `anchor_ref?`, `attributes?`, `gap?`, `previous_keys?`, `evidence` | create or update (full state) |
| `upsert_link` | `key?`, `type`, `source`, `target`, `attributes?`, `gap?`, `evidence` | create or update; endpoints are refs |
| `remove` | `ref`, `reason?` | retire an element (it must exist and be active) |
| `add_evidence` | `ref`, `evidence` | evidence only; open to everyone |

Refs: `{key}` an element of this graph; `{key, graph}` an element of another graph; `{key, link_type?}` for a link;
`{anchor: "application:pilot"}` an anchor; `{id}` a kernel id (not portable between instances). A link endpoint must exist
in the submission or in the hub, or be an anchor; an anchor that does not exist is reported in `unknown_anchors`.

Header fields: `graph`, `ontology`, `title`, `scope` (anchor ids, required when the graph does not exist yet), `perimeter`,
`replace_scope`, `on_behalf_of`, `tool`, `evidence_catalog`, `expected_base_version` (fails fast with `CONFLICT` if the graph
moved: use it when you built your delta from a read).

Limits: 5000 items and 8 MB per append; 2,000,000 items per submission; at least one evidence per upsert; a JSON object is not
a valid attribute value; `null` is not accepted for an attribute (omit it).

### Validate first

`validate_delta` (`header`, up to 5000 items) creates nothing and returns errors with item index and key, warnings,
`unknown_anchors`, whether each link endpoint exists, and the effective family of each evidence. It checks each call alone: a
link whose endpoint is in another call is reported unknown. The functional producer repeats all node items in every
validation batch for that reason; do the same, or validate small deltas whole. Fix errors and re-run until the evidence
resolutions are what you intended.

### Submit

- **Small delta (up to 5000 items):** `submit` (`header`, `items`). It validates, instructs and, if nothing needs a person,
  applies, waiting up to 30 s. After that the status is `instructing`; poll `get_submission`.
- **Chunked (large or streamed):** `submission_open` (`header`) returns `submission_id`; `submission_append` (`submission_id`,
  `seq` starting at 0, `items`) once per chunk of at most 5000 items and about 2.5 to 8 MB; `submission_close`; then poll
  `get_submission` until the status is settled. Re-sending the same `seq` with the same items is a no-op, so retry freely;
  the same `seq` with different items is `CONFLICT`. Each append validates its items at once and returns up to 100 errors
  and 100 warnings with the totals. Any error makes the submission `invalid` at close: one bad element blocks everything.
- **Poll until** `applied`, `pending_review`, `invalid`, `rejected`, `withdrawn` or `failed`. Pending submissions do not block
  others; there is one FIFO queue and one kernel process. A submission can be withdrawn by its author until it is applying.
- The pilot producers' exit codes: `0` valid or applied, `2` validation errors, `3` pending review, `4` input unreadable or a
  prerequisite graph missing, `1` anything else. Reuse them; a pipeline can then tell "wait for a person" from "broken".

## 9. What the diff shows, and when a review is required

`get_submission` returns the **graph diff**: the object a reviewer reads, at the level of anchors and statuses, not nodes.

| Block | What it tells |
|---|---|
| `totals` | items, nodes and links created / updated / unchanged / reaffirmed / revived / retired; evidence created and re-resolved |
| `by_type`, `by_class`, `by_anchor` | where the change is |
| `status_transitions`, `introduced`, `resolved`, `gaps_by_reason` | gaps, contradictions, `to_confirm` introduced or resolved, here and elsewhere |
| `link_states_elsewhere` | links of **other graphs** that touch this one: how many were examined, and how many are `intact`, `derived`, `orphaned` after this submission |
| `breaks_elsewhere` | links of other graphs that become `derived` or `orphaned`, plus evidence they hold that stops resolving, by graph and owner; sample of 50, full list with `get_submission_diff` (`impacts`) |
| `removes_other_contributors` | retired elements that someone else deposited |
| `unknown_anchors`, `probable_duplicates`, `atypical_endpoints` | anchors to create; likely twins; link shapes the ontology did not list as typical (counted, never blocking) |
| `completeness` | constraint violations of the projected graph, before and after (they measure, they never block) |
| `validation` | errors and warnings |
| `review` | `required` and the `reasons` |
| `diff_hash` | what a reviewer approves |

`get_submission_diff` pages the long lists: `impacts`, `validation_errors`, `warnings`, `probable_duplicates`,
`atypical_endpoints`, `retired`, `status_transitions`.

**A submission that breaks nothing enters without review.** A review is required when any of these holds (reason codes in
the diff): `breaks_elsewhere` (a link of another graph becomes `derived` or `orphaned`, or evidence elsewhere stops
resolving), `introduces_contradiction` (contrary evidence, a `contradicts` link, an element turning `contradiction`, here or
elsewhere), `unknown_anchors`, `removes_other_contributors`, `ontology_version_change`, `always_review` (anything that touches
the anchor registry, with no exception). An auto-approved submission notifies the owner afterwards (`list_notifications`).
Owners of graphs your submission breaks are notified `impacted_by`.

When review is required:

- Status is `pending_review`; a person of the owner team, or a steward, calls `review_submission` (`decision`, `comment`,
  `diff_hash`). **Tools never review.** Approval needs the `diff_hash` the reviewer saw (`STALE_DIFF` otherwise), and is
  refused if `unknown_anchors` is not empty (`UNKNOWN_ANCHORS`): the anchors are created first, then the submission approved.
  If the hub moved between approval and apply, the submission is re-instructed; a changed diff returns it to review.
- As the producer you owe the reviewer a title, a `tool.run_id`, the code revision, and the answers to "what breaks and
  why": say in the submission title what you changed on purpose (a CodeGraph upgrade changes content: 1.6.0 to 1.6.2 on
  identical code was +2,061 nodes and -27,320 edges).
- **No self-approval.** The kernel refuses (`FORBIDDEN`) a review by the submitting principal, by the person named in
  `on_behalf_of.person`, or by a member of the team in `on_behalf_of.team`; stewards included. Another person of the owner
  team, or another steward, decides.
- What the diff does not show yet, so you cannot rely on it: the evidence added on an evidence-only submission (cite them in
  the title or attach your delta file), the evidence of other graphs that stops resolving (use `impacts`), the other end of
  each touched link, the `derived_to` before the apply, the code revision. The first human review of a real `graph diff` is
  in progress (pilot exit criterion E1); expect these gaps to close.

## 10. Proposing an ontology

The catalog does not grow by decree. Before anything, ask the question the instruction asks first: *is this really a new
type of graph, or an enrichment of an ontology that exists?* Most of the time it is an enrichment: extra attributes, a
qualification specific to the client, an unusual mechanism value. Enrichment needs no proposal: add the attribute to your
items (section 2). Only a need the existing types cannot represent justifies a proposal.

A proposal is made with `propose`:

```
title, why, missing_today, proposed_name, ontology_draft (YAML, grammar of DESIGN 3.1),
anchor_types, interfaces (existing graphs and the links to them), producers (who would fill it),
evidence_families (which they would deposit), enriches? (the ontology it really enriches), anchors?
```

It returns `proposal_id`, `proposal_key` and `draft_issues`, the problems the real ontology loader found in your draft. The
proposal is recorded even with issues, but fix them: `propose` checks the draft against the **loaded** catalog, so a draft
that refers to an ontology not yet published reports false issues; publish dependencies first, restart, then propose.

The sequence, with who does what:

1. **Any principal** calls `propose`. Write the draft with the checks below in mind. The draft declares its `audience`
   (DESIGN 3.1): `business`, `technical` or `governance`, or a list of two of them, for who can unblock what stays
   pending in its graphs (an expert's answer, a code reading, a steward's decision).
2. **Anyone** (in the pilot, an instruction skill) calls `record_proposal_instruction` with a verdict
   (`new_graph_type`, `enrichment_of_existing`, `duplicate`, `insufficient`) and a summary; an `enrichment_target` if applicable.
3. **A steward only** calls `decide_proposal` (`approved`, `rejected`, `converted_to_enrichment`, with a rationale). An
   approval requires a **production commitment**: `{producer, team, principal?, principals?, evidence_families}`. No
   ontology enters the catalog without a producer committed to fill it. A second instruction corrects the first: it must
   name the current one in `supersedes`, otherwise `INVALID_STATE`.
4. **Manual step**: the approved draft is published as `catalog/<name>/1.0.0.yaml` with `proposal: <key>` added, and the
   server is restarted (`GET /health` then lists it, and graph `governance` holds an `ontology_release` node linked to the
   proposal by `released_from`). The first graph is born from the producer's first submission.

What the steward checks:

- the instruction's verdict, and above all whether the proposal is an enrichment in disguise;
- every node type has a natural key template with an example and a `pattern`, and the key holds no position;
- every link type has exactly one valid relation class, and endpoints that exist (own types, or `ontology/type`
  cross-graph); a graph made almost only of cross-graph links is acceptable (`data_access` is one) but must be justified by
  who replaces what;
- the constraints use only the four kinds of the fixed vocabulary (`node_has_link_of_class`, `node_has_anchor_ref`,
  `link_target_resolved_or_gap`, `node_has_attribute`); what cannot be said there is an analysis for a skill, not a constraint;
- the scope anchor types, the `id_pattern`, `cardinality`, `replace` mode, `default_owner` and `audience`;
- which types list which families in `resolves_evidence`, hence what can ever rise above `hypothesis`;
- gaps: which types may or must declare one, and a type for what the producer cannot resolve;
- the commitment: a named producer and principals that exist, with families they may actually declare. The kernel refuses
  a principal missing from the principals file or not allowed a committed family; the steward checks the rest;
- the interfaces: with which existing graphs, through which links, so that traversals by class continue to work.

Rules for versions: a published file is never edited. A change is a new version file, and a graph on an older version
migrates by a `replace_scope: "graph"` submission that is always reviewed. In the pilot `functional@1.0.0` was edited in place
and `data_access@1.1.0` was published without a proposal; both are recorded as defects. Until the kernel enforces it, a new
version of an ontology that changes what producers must write goes through `propose` (with `enriches`) as well.

## 11. Getting a principal

Every write is attributed to a **principal**: an identity with a kind (`person`, `team`, `tool`), a team, optional roles
(`steward`, the catalog's authorized role; `importer`), the evidence families it may declare, the graphs and anchors it may
write, and the persons or teams it may act for.

- **In the dev compose**: `compose/config/principals.yaml` reads each key from an environment variable with a committed
  default (see the table in `docs/DEV-STACK.md`: `agent` / `dev-agent-key` writes every graph but `anchors`, `governance`
  and `batch/*`; the pilot tools write one pilot graph each; `reader` reads only). These keys are dev-only.
- **For a new producer**: ask the person who administers the hub (a steward) for a principal. Say: its id, kind and team, the
  graph glob and the anchors it writes under, the families it deposits (and why those, since they decide the ceiling), whom it
  acts for. Defaults: `person` and `team` may declare every family except `tool`; `tool` only `tool` and `inference`. A
  principal may be narrowed or extended: an LLM agent registered as a tool with `[inference, document, code]` cannot claim
  `tool` or `human`. Outside a demo the principal has `api_key_sha256` (from `kanopai hash-key <key>`) instead of
  `api_key_env`, and the server is restarted.
- **To write under an anchor** your principal's `write.anchors` must match the anchors the submission touches (the scope,
  `replace_scope`, the `anchor_ref` values). Linking to an anchor is not writing under it.
- A direct submission to `governance` needs the `steward` role: use `propose`, `record_proposal_instruction` and
  `decide_proposal` instead. A type with `writers: ["role:steward"]` (the anchor registry's types, `decision`) needs it too.
- Check with `whoami`; a refused write says which rule refused it (`FORBIDDEN` with a hint).

## 12. Known limits

Read these before you build on the hub; none is a surprise to the project.

- **`traverse` is a bounded breadth-first search** (depth at most 4, at most 100 graphs). Its `limit` counts nodes (default
  500, at most 2000), and a second budget caps the link rows read at 5000 over all hops; `include_link_types` and
  `exclude_link_types` filter the links followed, and `hops` reports each hop. It still does not close a large subgraph: the
  elevation walked one hop at a time (8 hops, 20,000 nodes). Report what you could not reach; `frontier` and `truncated` say
  what was left out, and counts of frontier links are lower bounds. A bounded closure operation is not built yet.
- **`find_elements` filters** by type, class, status, confidence, `anchor_ref`, `label_contains`, `natural_key_prefix`
  (index-backed: `method:<path>#` lists the methods of a file), `file_path_prefix` and `attributes` (equality on declared
  scalar attributes).
- **Pro*C is not indexed.** CodeGraph 1.6 reads no `.pc` file (nor shells, nor build files), yet the technical graph declares
  `coverage: complete`. The code scanner puts `unindexed_file` gap nodes for the Pro*C files it reads and hangs its links
  on them; `data_access@1.1.0` lets the header-declared file resolve `code` evidence. Anything you read in those files is
  evidence at the level of your own principal, not of the indexer. 61 % of functional links examined by the elevation could
  not be searched (screens and webservices have no `code_implements` yet), and 493 of 537 mounted links rest on a bounded text
  search whose precision is not quantified.
- **An import keeps the depositor of each evidence and the owner of each graph (hardening H1).** The export writes, with
  each evidence, the principal that deposited it (`deposited_by`), and with each graph its owner. The target verifies the
  declared family against the rights that principal has **on the target** (its `evidence_families` in the principals
  file); a principal the target does not know is capped at `inference`, so an import never deposits what that principal
  could not have deposited there. A graph the import creates keeps the owner declared by the source, not the importer's
  team. Two limits remain: both instances need the same principals (same ids, same families) for the levels to
  survive, and re-importing a pure delta (such as `governance`) still duplicates shared evidence.
- **A graph with no declared perimeter counts as `complete`.** Declare it (section 7).
- **`validate_delta` and `import --dry-run` validate each batch alone**, so a link whose endpoint is in another batch is
  reported unknown; `validate_delta` also accepts an `add_evidence` aimed at a missing element and only the instruction
  refuses it (the whole submission turns `invalid`). Take your references from the same run. No offline validator is exported to
  producers: validate through the MCP, or import the kernel's `validateItem` in your tests, as the pilot producers do.
- **A `null` attribute is refused by the schema before validation**, with no key or line. Omit the attribute.
- **`link_target_resolved_or_gap` counts a link to a `parse_failure` node as unresolved**, although the node exists;
  declare such links as gaps. **`duplicate_check`** compares normalized labels without the key's scope (22 false twins on
  generic rule titles).
- **Absences cannot be stored.** "Searched, not found, down to depth N" is not a contradiction and has no representation
  yet; the elevation deposits nothing for it, and the hub cannot tell 240 links searched without result from 1,593 never
  searched. Keep it in the run report.
- **Apply is not atomic for readers.** While a graph is being applied it is half visible; read results list it in
  `applying_graphs`.
- **CodeGraph limits that reach you.** Calls through a member variable, local or parameter stay unresolved in 1.6.2 (5,826
  met, 1,737 bridged by the elevation); technical methods carry no signature, so two overloads are indistinguishable.
- **Dev only.** The keys (in `compose/.env`, copied from `compose/.env.example`) and the Neo4j credentials in `compose/` are
  conventions of the dev compose; the seeded anchors wait for a steward other than the seed principal. The read layer needs a read-only proxy before a hub is shared beyond the delivery team. A VM below 6 GB cannot hold
  Neo4j and a CodeGraph index together.

## 13. A complete minimal producer

`docs/examples/minimal-producer.ts` is a producer that makes three nodes (a document, a module, a screen) and two links
(`module_member`, `concerns`), each with `document` evidence that targets the document node, into `functional/pilot`.
It asks `search_existing`, runs `validate_delta`, then `submit`. It has no dependency: Node 24 and `fetch`.

**It submits for real.** Run it against the dev compose, or any hub you may write to; with the dev keys it writes as `agent`
on behalf of `operator` into the pilot functional graph, and it applies at once since nothing breaks. The five elements
stay in the graph until removed:

```sh
KANOPAI_API_KEY=dev-agent-key node docs/examples/minimal-producer.ts
```

Expected output: the list of already declared screens (empty the first time), then a submission id, `applied`, and
`review required: false []`. To remove it, submit `remove` items for the three nodes (the links of a removed endpoint are
retired with it):

```json
{"header":{"graph":"functional/pilot","ontology":"functional@1.0.0","title":"Remove the example","scope":["application:pilot"],"on_behalf_of":{"person":"operator"}}}
{"op":"remove","ref":{"key":"screen:example-list"}}
{"op":"remove","ref":{"key":"module:example"}}
{"op":"remove","ref":{"key":"document:EXAMPLE1"}}
```

Look at what it does right, because each line is a rule of this guide: it reads before it writes; the keys are fixed and
follow the ontology's templates (`document:EXAMPLE1`, `module:example`, `screen:example-list`); every item carries
evidence; the document evidence targets the document node (so it resolves and is not demoted); the document cites itself;
`on_behalf_of` names the person; nothing claims a confidence. After the run, ask the hub what it thinks:
`find_elements` on `functional/pilot` shows the three nodes at `hypothesis` (document evidence caps there), and
`get_completeness` reports that the screen has no implementing code (`screens_and_webservices_are_implemented`), a
violation the hub counts and does not block.

A test (`server/test/docs/minimal-producer.test.ts`) keeps the example honest: it validates its items against the published
ontology and runs it against the MCP HTTP server with a fake backend.

## 14. Checklist

Before the first submission:

1. `whoami`, `describe_contract`, `get_catalog`, `get_ontology`: do I know my ontology, my families and my rights?
2. Can I answer the nine questions in writing?
3. Is every natural key stable, free of positions, and matching the pattern?
4. Did I search before creating, and merge into what exists?
5. Does each upsert carry evidence of a family I may declare and that will resolve? Did `validate_delta` agree?
6. What do I do when I do not know: is there a gap with the name kept, and an honest `perimeter`?
7. Is my replace scope the right size, and is the delta file saved?
8. After the submission: status, `review.reasons`, `breaks_elsewhere`, `link_states_elsewhere`. If a person must decide, did
   I give them what they need to decide?
