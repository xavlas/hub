---
name: kanopai-ontology
description: Decide whether a KanopAI hub needs a new ontology or a new version of one, and if so design a small one that lasts and take it through the proposal, the decision and the publication. Use when the hub has no type for what the consultant wants to store, when a free attribute keeps coming back, or when a consultant says "we need a new graph type", "add this to the catalog", "create an ontology for X", "new version of the ontology", "il faut une ontologie pour ça", "on n'a pas de type pour ça", "ajouter un type au catalogue", "nouvelle version de l'ontologie", "où ranger cette information dans le hub". Covers when an existing type, an attribute or a note is enough, keys, relation classes, evidence ceilings, versions, who decides, and the traps met in the field.
---

# A new ontology, or not

An ontology is a contract other people and readers will rely on for years: every graph of its type, every view and every
skill that names it. A wrong one is expensive to undo (a published file is frozen, a graph changes version only by a
reviewed replace, some graphs never can). So the first job is to avoid one.

The hub describes itself: `get_catalog`, `get_ontology {name, format: "yaml"}` (the grammar and live examples),
`describe_contract`. This skill gives the decision rules, not the grammar.

## 1. Most needs are not an ontology

Go down this list and stop at the first line that does the job:

| The need | Enough | How |
|---|---|---|
| A thing the hub already types under another name | the existing type | `get_catalog`, then `get_ontology` of the near candidates, `search_existing {anchor_id, text}` for an element of it |
| One more fact about elements that exist | a free attribute on them | any `^[a-z][a-z0-9_]*$` name with a scalar or list value is stored; `validate_delta` warns `possible_typo` near a declared name |
| A client term for something the hub types | an attribute value, or an anchor alias for an application name | never a type per client word: that is where duplicates come from |
| A remark, an open question, a context | the `description` of the element, or a workshop note | |
| One answer to give today | a view or a `traverse` | `kanopai-view` |
| The content of a document | `functional` (its `document` node and `document` evidence) | `kanopai-write` |
| A way two parts talk that no reader reads | `talks_to` of `landscape`, written by the agent | already in the catalog |

What a free attribute does not give: `find_elements {attributes}` filters only on **declared** attributes
(`INVALID_ARGUMENT` otherwise), and nothing makes it required. A view reads it all the same. The day the attribute is
filtered on every session, required for the answer to be right, or used on many nodes to stand for a link to another
thing, it is time for a declared attribute in a new version, or for a type.

A new ontology is justified only when all of these hold:

- things with their **own identity and lifecycle** (several sources name them, they live longer than one run);
- **links no type holds**, that traversals and views must follow by relation class;
- **a filler**: a reader, a producer or the agent, named, that will keep the graph alive. The decision requires it;
- **two or three requests** a person will ask again, that the graph answers and nothing else does.

Ask the consultant's go before writing a draft, with the cost: the draft and its checks (one to two hours of agent work),
the filler to write or run, the restart of the hub at publication. A new ontology is never decided alone.

## 2. Design small

Start from the two or three example requests and keep only the types and links they need. Read a recent small
ontology for the form: `app/catalog/landscape/1.0.0.yaml`, `app/catalog/batch/1.0.0.yaml`, and the drafts of
`docs/examples/ontology-drafts/` (one of them holds only pseudonyms, a model for personal data).

- **Keys** come from stable identifiers: a qualified name, a reference, a slug. Never a position (line, section number,
  ordinal), never a free-text choice two runs would write differently. Give every node type a `template`, an `example`
  and a `pattern`; normalise as the catalog does (`norm`: no diacritics, lower case, other runs become `-`).
- **Relation classes**: every link type has exactly one of the ten (`contains`, `precedes`, `depends_on`, `implements`,
  `concerns`, `decides`, `contradicts`, `same_as`, `derives_from`, `denotes`). Choose the class the existing views and
  `traverse` already follow for that meaning: `implements` stored from the implementing thing to what it realises (one
  incoming hop answers "what realises X"), `depends_on` for uses and calls, `contains` for parts. A new link type in a
  rare class is a link nobody reaches.
- **Link to what exists** rather than copy it: a cross-graph endpoint `technical/@code`, `database/table`, an anchor.
  The new graph points at the code, it never restates it.
- **Gaps**: a type for what the filler cannot resolve (`unresolved:<kind>:<name>`, `gap: always`, the name kept as
  written), and `gap: allowed` on the links that may point to it. Without it, a filler can only invent or drop.
- **Ceilings**: `resolves_evidence` decides how high an element can ever rise. A type no family resolves stays at
  `hypothesis` until a person confirms it. Give `code` or `configuration` only to types whose target holds code.
- **Graph header**: `scope_anchor_types`, `cardinality`, `id_pattern`, `replace` (`graph` if one filler restates the whole
  graph, `anchors` or `none` if several write it), `always_review`, `default_owner`, `audience` (who unblocks what stays
  pending: `business`, `technical`, `governance`).
- **Constraints**: only the four kinds (`node_has_link_of_class`, `node_has_anchor_ref`, `link_target_resolved_or_gap`,
  `node_has_attribute`). What they cannot say is an analysis for a view, not a constraint.
- **Language**: type, attribute and key names in English, neutral (no client term: the file must be able to leave the
  client); labels and descriptions written in the graph are in the client's language.
- **The example requests**: the catalog grammar has no field for them yet (the control tower adds them). Write them in
  the comment at the top of the file and in the proposal's `why`, as a person would ask them.

## 3. Propose, decide, publish

| Step | Who | How |
|---|---|---|
| Proposal | any principal, the agent included | `propose {title, why, missing_today, proposed_name, ontology_draft, anchor_types, interfaces, producers, evidence_families, enriches?, anchors?}`; read `draft_issues` and fix the draft |
| Instruction (optional) | anyone | `record_proposal_instruction {proposal, verdict, summary, enrichment_target?, suggested_ontology?, supersedes?}`; a second one names the current in `supersedes` |
| Decision | a steward only | alone with the consultant: show him the draft, the issues and the filler, ask his go in one sentence, then `kanopai decide <proposal_key> approve --go "<his words, verbatim>"` (`--families`, `--producer`, `--principals` change the commitment; by default the agent fills it with the families the proposal names) |
| Publication | the consultant | the decision's `next_step`: the draft saved as `app/catalog/<name>/1.0.0.yaml` with the line `proposal: <proposal key>` added, then `kanopai stop` and `kanopai start` |

- `draft_issues` checks the draft against the **loaded** catalog: a draft that names an ontology not yet published
  reports false issues. Publish dependencies first.
- No go, no decision. A general instruction ("do what is needed") is not a go for an ontology.
- The first graph is born from the filler's first submission (`scope` required in its header). Check it with
  `get_completeness` and one view before calling it done.

## 4. Versions

- A published file is frozen. A change is a new file: a **minor** version adds optional attributes, types or link types;
  a **major** version changes what fillers must write. A new version goes through `propose` too, with
  `enriches: "<ontology>"` and the whole new file as the draft. An approval's `next_step` always names `1.0.0`: publish
  it as the next version file of that ontology instead (`app/catalog/<ontology>/<next version>.yaml`).
- A graph changes version only by a `replace_scope: "graph"` submission, always reviewed (`ontology_version_change`).
  An ontology with `replace: none` can never move its graphs: the `views` graph and `anchors` stay on the version they
  were created in. That is why a need on anchors became a new ontology (`landscape`), not an `anchors` version.
- Write a new graph at the latest version; keep the version of an existing graph for a delta (`get_graph` says which).

## 5. Bring it back

An ontology made at a client stays on that client's hub unless its file comes back. In the field two ontologies were
made on site and never brought back; months later they had to be rewritten from their description.

- Write a line in the field journal (`JOURNAL-TERRAIN.md`, nature "Ontology"), and put the reviewed `.yaml` in
  `kanopai-retour/`, any type or attribute named after a client term renamed to a neutral name, the line saying so.
- Describe it as well: the example requests, the filler, what was measured (elements, time to fill).
- If the need is generic (a technology, a format), write it in `KANOPAI-MANQUES.md` too: it may belong in the product.

## 6. Traps

- An enrichment disguised as a new ontology: if the new types mostly carry attributes of existing elements, it is a
  version of the existing ontology, or free attributes.
- An ontology without a filler: the decision refuses it, and rightly; a graph nobody refills is wrong after the next
  release of the code.
- Editing a published file in place (it happened once with `functional@1.0.0`, and a version was once published without
  a proposal): both are recorded as defects. Always a new file, always through a proposal.
- A key built from a title or a section number: two runs give two keys, the graph fills with twins.
- One ontology for everything a mission needs: one graph per kind of source and lifecycle keeps replaces safe.
- Personal data: pseudonyms only in keys and attributes, never a name or an e-mail; say it in the file's header.
