# KanopAI MVP — technical design (candidate: SIMPLICITY FIRST)

Tie-breaker used throughout: **fewest moving parts, smallest code that keeps every guarantee of VISION.md**. Where something is deferred, the deferral is named in section 13 and never weakens a guarantee. Section numbering follows the judging grid.

Three structural choices make most of the simplicity possible, and they come back in every section:

1. **Deterministic element ids.** The kernel assigns `id = hash(graph_id, natural_key)` (prefixed by kind and class). The kernel still attributes the id (VISION 4.2), but the id never needs a lookup table: links resolve their endpoints without a query, export/import between local and hub is idempotent, and a symbol that disappears then reappears revives the same element.
2. **Tombstones, never deletes.** A removed element is marked `retired = true`, never physically deleted. A Neo4j relationship cannot outlive its endpoint node, so physical deletion would silently delete other graphs' links (VISION 3.3, 4.3). With tombstones, an `orphaned` link physically survives, pointing to the retired node.
3. **One writer, one queue, a plan on disk.** All instruction and apply jobs run serially in a single in-process FIFO. Instruction is a read-only computation that writes a *plan* (NDJSON files); apply executes the plan in idempotent batches. That gives concurrency semantics (VISION 5.3), crash recovery, and bounded memory for 600k elements with no distributed locking.

Measured volume used to size everything (pilot, CodeGraph index 1.6.0): 150k KanopAI nodes (120,826 symbols + 76 file rows without a node + 29,056 unresolved-reference gaps) and 464k links (339,524 deduplicated edges + 124,835 unresolved-reference gap links), about **614k elements**.

---

## 1. Repository layout and tooling

```
/                         pnpm workspace root (owned by the scaffold, see 11)
├── package.json          scripts: lint, typecheck, test, test:unit, test:integration, smoke
├── pnpm-workspace.yaml   packages: [server, producers/*]
├── tsconfig.base.json
├── biome.json
├── vitest.workspace.ts
├── catalog/              ontology YAML: <ontology>/<version>.yaml
│   ├── anchors/1.0.0.yaml
│   ├── technical/1.0.0.yaml
│   └── governance/1.0.0.yaml
├── server/               @kanopai/server — kernel, MCP, CLI, read-layer docs
│   ├── src/{core,ontology,store,submission,read,mcp,cli}/
│   ├── src/main.ts
│   └── test/             Neo4j global setup + helpers (owned by M3)
├── producers/codegraph/  @kanopai/producer-codegraph
├── compose/              podman-compose.yml, *.Containerfile, config/
├── scripts/smoke.ts      end-to-end smoke test over MCP
└── docs/                 DESIGN.md, DECISIONS.md (French), READ-LAYER.md, measurements/
```

Tooling, chosen to minimise moving parts:

| Concern | Choice | Why it is the simplest |
|---|---|---|
| Runtime | Node 24 LTS, ESM, **native TypeScript type stripping** (no build step) | `node server/src/main.ts` runs as is; no `dist/`, no source maps, the same files run in tests and in the container |
| Type checking | `tsc --noEmit` with `strict`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `allowImportingTsExtensions`, `noUncheckedIndexedAccess` | `erasableSyntaxOnly` forbids enums, namespaces and parameter properties, which type stripping cannot run |
| Lint + format | Biome (one binary, one config) | replaces ESLint + Prettier + typescript-eslint |
| Tests | Vitest (unit and integration projects) | native TS, workspace projects |
| Package manager | pnpm, `--frozen-lockfile` in containers | brief |
| Runtime deps (server) | `neo4j-driver` 5.28.x, `@modelcontextprotocol/sdk` 1.x, `zod` 3.x, `yaml` 2.x | four deps, all pinned exactly in the lockfile |
| Runtime deps (producer) | `@modelcontextprotocol/sdk` (client); SQLite via **built-in `node:sqlite`** | CodeGraph itself reads its DB with `node:sqlite`; no native module to compile |

`tsconfig.base.json`:

```json
{ "compilerOptions": {
    "target": "es2024", "module": "nodenext", "moduleResolution": "nodenext",
    "strict": true, "noUncheckedIndexedAccess": true, "exactOptionalPropertyTypes": false,
    "erasableSyntaxOnly": true, "verbatimModuleSyntax": true,
    "allowImportingTsExtensions": true, "noEmit": true,
    "types": ["node"], "skipLibCheck": true } }
```

Relative imports carry the `.ts` extension. The producer imports the delta contract with `import type { ... } from "@kanopai/server/contract"` (`exports` entry pointing at `server/src/core/types.ts`); type-only imports are erased at runtime, so the producer never loads server code.

Root scripts:

```json
{ "lint": "biome check . && pnpm -r exec tsc --noEmit -p .",
  "test:unit": "vitest run --project unit",
  "test:integration": "vitest run --project integration",
  "test": "vitest run",
  "smoke": "node scripts/smoke.ts" }
```

Images are built by podman-compose from the repo root as build context (`context: ..`, `dockerfile: compose/<name>.Containerfile`), see section 10.

---

## 2. Neo4j physical schema

The physical schema **is** the logical model. Labels: `Graph`, `Node`, `Anchor` (an extra label on anchor nodes), `Evidence`, `Event`, `Submission`. The one internal label is `_Hub`. Relationship types: exactly the ten relation classes. No other label or relationship type exists.

### 2.1 Mapping

| Concept (VISION) | Neo4j | Notes |
|---|---|---|
| `graph` | `(:Graph)` node | `scope` is a string array of anchor ids; no relationship (the only relationship types allowed are the ten classes) |
| `node` | `(:Node)` | `type` = ontology node type, `ontology`, `ontology_version` |
| `anchor` | `(:Node:Anchor)` in graph `anchors` | `anchor_id` = natural key, e.g. `application:pilot` |
| `link` | `[:<CLASS>]` relationship, direction source→target | `link_type` = ontology link type; all meta fields are relationship properties |
| `evidence` | `(:Evidence)` | referenced from elements by `evidence_ids` (string array); same mechanism for nodes and links, because a relationship cannot point to a node |
| history event | `(:Event)` | `element_id` property, indexed |
| `submission` | `(:Submission)` | carries the instruction result (`diff_json`) |
| `proposal` | `(:Node {type:'proposal'})` in graph `governance` | proposals are elements of the governance graph (VISION 7.4), not internal records |
| hub sequence | `(:_Hub {id:'hub', seq})` | internal, underscore-prefixed |

`Submission` and `Event` are deliberately **not** underscore-prefixed. The brief gives `:_Submission` and `:_Event` as examples of internal labels, but VISION 6.5 and 5.2 make history and submissions part of the model the read layer must expose (see section 13, decision D04).

### 2.2 Element properties (identical on `:Node` and on relationships)

| Property | Type | Meaning |
|---|---|---|
| `id` | string | `n-<24 hex>` for nodes, `l-<class>-<24 hex>` for links (the class is in the id so that a lookup by id hits a per-type index) |
| `graph_id` | string | partition key |
| `natural_key` | string | producer key |
| `type` / `link_type` | string | ontology type (nodes: `type`; links: `link_type`) |
| `ontology`, `ontology_version` | string | |
| `label` | string | human-readable label (defaults to `natural_key`) |
| `confidence` | `hypothesis`\|`asserted`\|`confirmed` | derived (6.3) |
| `status` | `gap`\|`contradiction`\|`to_confirm`\|`asserted`\|`hypothesis` | derived (6.4) |
| `last_confirmed_level` | string or absent | level at the last time the element was `confirmed` |
| `declared_gap` | boolean | producer-declared gap |
| `gap_reason`, `gap_detail` | string | `unresolved_target`, `missing_source`, `unsupported_format`, `external_dependency`, `ambiguity`, `unresolved_anchor`, `below_threshold`, `other` |
| `link_state` | `intact`\|`derived`\|`orphaned` | links only |
| `link_state_cause` | string | `removed`, `fingerprint_changed`, `derivation_declared` |
| `overruled` | boolean | links of class `contradicts` only (section 4.6) |
| `evidence_ids` | string[] | accumulated, never shrunk |
| `anchor_ref` | string | nodes only, anchor id |
| `anchor_id`, `anchor_type` | string | anchors only |
| `origin_submission`, `origin_principal`, `created_at` | string | origin (6.1); team, tool, tool version, launcher and graph version are on the referenced `Submission` |
| `updated_in_submission`, `updated_at` | string | |
| `retired`, `retired_in_submission`, `retired_at` | boolean / string | tombstone |
| ontology attributes | scalars or homogeneous arrays | stored as top-level properties (reserved names forbidden, see 3.1) |
| `_hash`, `_fingerprint` | string | internal, underscore-prefixed: content hash (change detection) and form hash (derived detection) |

Other labels:

- `(:Graph {id, name, ontology, ontology_version, owner, contributors[], scope[], perimeter_covers, perimeter_excludes[], perimeter_depth, coverage: 'complete'|'partial', version, version_date, created_at, created_in_submission, applying})`
- `(:Evidence {id, family, declared_family, polarity: 'supports'|'contradicts', target_ref, target_element_id?, target_uri?, section?, citation?, note?, resolution: 'resolved'|'unresolved'|'not_applicable', overrules[]?, overruled_by?, submission_id, principal, created_at})`
- `(:Event {id, element_id, graph_id, submission_id, at, kind, from_status?, to_status?, from_confidence?, to_confidence?, from_link_state?, to_link_state?, reason, principal, before_json?})` with `kind` ∈ `updated|status_changed|level_changed|link_state_changed|retired|revived|evidence_added|evidence_reresolved`
- `(:Submission {id, graph_id, status, principal, principal_kind, team, tool, tool_version, launched_by, title, ontology, ontology_version, replace_scope[], created_at, closed_at, instructed_at, instructed_at_seq, review_mode: 'auto'|'human', decided_by, decided_at, decision_comment, applied_at, graph_version_after, item_count, error_count, impacted_graphs[], diff_json})`

### 2.3 Constraints and indexes (Neo4j 5.26 Community)

```cypher
CREATE CONSTRAINT graph_id      IF NOT EXISTS FOR (g:Graph)      REQUIRE g.id IS UNIQUE;
CREATE CONSTRAINT node_id       IF NOT EXISTS FOR (n:Node)       REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT anchor_id     IF NOT EXISTS FOR (a:Anchor)     REQUIRE a.anchor_id IS UNIQUE;
CREATE CONSTRAINT evidence_id   IF NOT EXISTS FOR (e:Evidence)   REQUIRE e.id IS UNIQUE;
CREATE CONSTRAINT event_id      IF NOT EXISTS FOR (e:Event)      REQUIRE e.id IS UNIQUE;
CREATE CONSTRAINT submission_id IF NOT EXISTS FOR (s:Submission) REQUIRE s.id IS UNIQUE;
CREATE CONSTRAINT hub_id        IF NOT EXISTS FOR (h:_Hub)       REQUIRE h.id IS UNIQUE;

CREATE INDEX node_graph_type   IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.type);
CREATE INDEX node_graph_status IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.status);
CREATE INDEX node_graph_key    IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.natural_key);
CREATE INDEX node_anchor_ref   IF NOT EXISTS FOR (n:Node) ON (n.anchor_ref);
CREATE TEXT INDEX node_label   IF NOT EXISTS FOR (n:Node) ON (n.label);
CREATE INDEX evidence_target   IF NOT EXISTS FOR (e:Evidence) ON (e.target_element_id);
CREATE INDEX event_element     IF NOT EXISTS FOR (e:Event) ON (e.element_id, e.at);
CREATE INDEX submission_graph  IF NOT EXISTS FOR (s:Submission) ON (s.graph_id, s.status);
```

For each `R` in `CONTAINS, PRECEDES, DEPENDS_ON, IMPLEMENTS, CONCERNS, DECIDES, CONTRADICTS, SAME_AS, DERIVES_FROM, DENOTES` (generated in a loop by `ensureSchema`):

```cypher
CREATE CONSTRAINT link_id_<r>          IF NOT EXISTS FOR ()-[x:<R>]-() REQUIRE x.id IS UNIQUE;
CREATE INDEX      link_graph_type_<r>  IF NOT EXISTS FOR ()-[x:<R>]-() ON (x.graph_id, x.link_type);
CREATE INDEX      link_graph_status_<r> IF NOT EXISTS FOR ()-[x:<R>]-() ON (x.graph_id, x.status);
```

Relationship property uniqueness constraints have been available in Community since 5.7. If the pinned image refuses them, `ensureSchema` falls back to a range index on `x.id` and logs it; uniqueness then still holds because ids are deterministic and every link write is a `MERGE` on `id`. The integration tests check which of the two paths was taken.

Invariants enforced by the kernel (not by Neo4j): a relationship always joins two `:Node`; links never target links (impossible by construction); every element has ≥ 1 evidence id; `status` and `confidence` are written only by the kernel.

---

## 3. Ontology YAML format

### 3.1 Grammar

One file per ontology and version: `catalog/<ontology>/<version>.yaml`. It is parsed with `yaml` (aliases allowed, merge keys off) and validated by a zod schema (M2).

```yaml
ontology: <name>                 # ^[a-z][a-z0-9_]*$, equals the directory name
version: <semver>                # equals the file name
description: <text>
status: published | deprecated
graph:
  scope_anchor_types: [<anchor_type>...]  # anchor types that a graph's scope must contain, exactly one of each; [] = global scope
  cardinality: single | one_per_scope | many  # single: one graph hub-wide (id = ontology name)
  id_pattern: <template>         # e.g. "technical/{application}"; {x} = slug of the scope anchor of type x
  default_owner: submitter_team | role:steward
  always_review: <bool>          # true for anchors
node_types:
  <type>:                        # ^[a-z][a-z0-9_]*$
    description: <text>
    label_attribute: <attr>      # optional; label = this attribute when the item has no label
    anchor: inherit | required | optional | self
    anchor_types: [<anchor_type>...]   # for required/optional (type of anchor_ref) and self (anchor types this node type is)
    gap: never | allowed | always      # whether items of this type may or must declare a gap
    resolves_evidence: [<family>...]   # evidence families that resolve when they target this type (VISION 6.2)
    writers: [role:steward]            # optional restriction, beyond graph write rights
    attributes:
      <attr>: { type: string|integer|number|boolean|string[]|integer[]|enum, values: [...], required: <bool>, volatile: <bool>, description: <text> }
link_types:
  <type>:
    class: contains|precedes|depends_on|implements|concerns|decides|contradicts|same_as|derives_from|denotes
    description: <text>
    source: [<endpoint>...]      # "<type>" (this ontology), "<ontology>/<type>", "<ontology>/*", "*" (any non-gap-only type of this ontology)
    target: [<endpoint>...]
    gap: never | allowed | always
    attributes: { ... }          # same grammar as node attributes
constraints:                     # fixed vocabulary of VISION 7.1, nothing else
  - { id: <id>, kind: node_has_link_of_class, node_types: [<type>...], class: <class>, direction: out|in|any, description: <text> }
  - { id: <id>, kind: node_has_anchor_ref,    node_types: [<type>...], anchor_type: <anchor_type>, description: <text> }
  - { id: <id>, kind: link_target_resolved_or_gap, link_types: [<type>...], description: <text> }
  - { id: <id>, kind: node_has_attribute,     node_types: [<type>...], attribute: <attr>, description: <text> }
```

Rules the loader and the validator enforce:

- **Strict validation**: unknown node or link type → error; declared attribute with the wrong type → error; missing `required` attribute → error.
- **Free enrichment**: an undeclared attribute is accepted when its name matches `^[a-z][a-z0-9_]*$`, it is not reserved, and its value is a scalar or a homogeneous array. Reserved names are every property of section 2.2 plus anything starting with `_`.
- **Built-in type `unresolved_anchor`**, injected into every ontology by the kernel (`gap: always`, attributes `anchor_type` (required, enum of the six types), `name` (required), `hint`). Wherever an endpoint list accepts an `anchors/<x>` type, an `unresolved_anchor` node of the submitting graph is accepted instead. This is how "an object without an anchor is declared `unresolved`" (VISION 4.4) works in any ontology without extra declarations.
- **Fingerprint** = hash of `type` + non-`volatile` attributes + `anchor_ref`. **Content hash** = hash of everything, including volatile attributes, label and the evidence specs.
- **Versioning**: changing a file means publishing a new version (new file). A graph records `ontology_version`. A submission must declare the graph's version or a newer published one; a newer version is accepted only with `replace_scope: graph` (a re-submission), and the graph then moves to that version. Deprecated versions stay loadable.
- **Family resolvability**: family F is *resolvable* when at least one loaded node type lists F in `resolves_evidence`. In this MVP `code` and `configuration` are resolvable (technical ontology); `contract` and `document` are not yet, so they are accepted as declared (VISION 6.2: "dès qu'un graphe porte ces objets").

### 3.2 `catalog/anchors/1.0.0.yaml`

```yaml
ontology: anchors
version: 1.0.0
description: Anchor registry. Pivot objects shared by all teams; every submission is reviewed.
status: published
graph: { scope_anchor_types: [], cardinality: single, id_pattern: "anchors", default_owner: "role:steward", always_review: true }
x-anchor-attributes: &anchor_attributes
  name:         { type: string, required: true, description: Display name }
  description:  { type: string }
  aliases:      { type: "string[]", description: Other names in use (search before create) }
  external_ids: { type: "string[]", description: Identifiers in enterprise repositories (CMDB, etc.) }
node_types:
  application:     { description: An application of the IS,             anchor: self, anchor_types: [application],     gap: never, label_attribute: name, attributes: *anchor_attributes }
  repository:      { description: A source repository,                  anchor: self, anchor_types: [repository],      gap: never, label_attribute: name, attributes: *anchor_attributes }
  external_system: { description: External system or software package, anchor: self, anchor_types: [external_system], gap: never, label_attribute: name, attributes: *anchor_attributes }
  project:         { description: A transformation project,             anchor: self, anchor_types: [project],         gap: never, label_attribute: name, attributes: *anchor_attributes }
  workshop:        { description: A workshop (dated session or series), anchor: self, anchor_types: [workshop],        gap: never, label_attribute: name, attributes: *anchor_attributes }
  team:            { description: A team,                               anchor: self, anchor_types: [team],            gap: never, label_attribute: name, attributes: *anchor_attributes }
link_types:
  application_has_repository: { class: contains, description: The application's code lives in this repository, source: [application], target: [repository], gap: never }
  project_has_workshop:       { class: contains, description: The workshop belongs to the project, source: [project], target: [workshop], gap: never }
  project_concerns:           { class: concerns, description: The project is about this object, source: [project, workshop], target: [application, repository, external_system], gap: never }
  same_anchor:                { class: same_as,  description: Two anchors designate one object (merge, VISION 14), source: ["*"], target: ["*"], gap: never }
constraints:
  - { id: application_named, kind: node_has_attribute, node_types: [application, repository, external_system, project, workshop, team], attribute: name, description: Every anchor has a name }
```

`x-` top-level keys are ignored by the grammar (they exist only to hold YAML aliases). Anchor natural keys must match `^<anchor_type>:[a-z0-9][a-z0-9._-]*$`, where the prefix equals the node type.

### 3.3 `catalog/technical/1.0.0.yaml` (frozen from CodeGraph schema 9)

One node type per CodeGraph `NODE_KINDS` value (23) plus a gap type; one link type per `EDGE_KINDS` value (12) plus a gap link type.

```yaml
ontology: technical
version: 1.0.0
description: >
  Technical graph of one application and one repository, produced by CodeGraph (schema version 9)
  and frozen as is. One node type per CodeGraph node kind, one link type per CodeGraph edge kind.
status: published
graph: { scope_anchor_types: [application, repository], cardinality: one_per_scope, id_pattern: "technical/{application}", default_owner: submitter_team, always_review: false }
x-symbol: &symbol
  name:            { type: string, required: true }
  qualified_name:  { type: string, required: true }
  file_path:       { type: string, required: true }
  language:        { type: string, required: true }
  signature:       { type: string }
  return_type:     { type: string }
  visibility:      { type: string, description: "public | private | protected | ... as given by CodeGraph" }
  is_exported:     { type: boolean }
  is_async:        { type: boolean }
  is_static:       { type: boolean }
  is_abstract:     { type: boolean }
  decorators:      { type: "string[]" }
  type_parameters: { type: "string[]" }
  docstring:       { type: string, volatile: true, description: Truncated to 4000 characters }
  start_line:      { type: integer, volatile: true, description: Citation only; never part of identity }
  end_line:        { type: integer, volatile: true }
  start_column:    { type: integer, volatile: true }
  end_column:      { type: integer, volatile: true }
  codegraph_id:    { type: string, volatile: true, description: CodeGraph node id (kind:sha256(file:kind:name:line)) }
x-edge: &edge
  occurrences:        { type: integer, volatile: true, description: Number of CodeGraph edges collapsed into this link }
  strong_occurrences: { type: integer, volatile: true, description: Occurrences that are neither heuristic, fuzzy nor below threshold }
  max_confidence:     { type: number, volatile: true }
  resolved_by:        { type: "string[]", volatile: true }
  first_line:         { type: integer, volatile: true }
x-sym: &sym { anchor: inherit, gap: never, label_attribute: qualified_name, resolves_evidence: [code], attributes: *symbol }
node_types:
  file:
    description: A source file indexed (or not) by CodeGraph
    anchor: inherit
    gap: allowed               # declared gap when CodeGraph reports errors (e.g. size_exceeded)
    label_attribute: path
    resolves_evidence: [code, configuration]
    attributes:
      path:         { type: string, required: true }
      language:     { type: string, required: true }
      content_hash: { type: string, volatile: true }
      size:         { type: integer, volatile: true }
      node_count:   { type: integer, volatile: true }
      generated:    { type: boolean }
      index_errors: { type: "string[]", volatile: true }
  module:      { description: Module,                <<: *sym }
  class:       { description: Class,                 <<: *sym }
  struct:      { description: Struct,                <<: *sym }
  interface:   { description: Interface,             <<: *sym }
  trait:       { description: Trait,                 <<: *sym }
  protocol:    { description: Protocol,              <<: *sym }
  function:    { description: Free function,         <<: *sym }
  method:      { description: Method,                <<: *sym }
  property:    { description: Property,              <<: *sym }
  field:       { description: Field,                 <<: *sym }
  variable:    { description: Variable,              <<: *sym }
  constant:    { description: Constant,              <<: *sym }
  enum:        { description: Enumeration,           <<: *sym }
  enum_member: { description: Enumeration member,    <<: *sym }
  type_alias:  { description: Type alias,            <<: *sym }
  namespace:   { description: Namespace or package,  <<: *sym }
  parameter:   { description: Parameter,             <<: *sym }
  import:      { description: Import statement,      <<: *sym }
  export:      { description: Export statement,      <<: *sym }
  route:       { description: HTTP route,            <<: *sym }
  component:   { description: UI component,          <<: *sym }
  union:       { description: Union,                 <<: *sym }
  unresolved_reference:
    description: A name CodeGraph saw referenced but could not resolve (one node per distinct name)
    anchor: inherit
    gap: always
    label_attribute: reference_name
    attributes:
      reference_name:  { type: string, required: true }
      reference_kinds: { type: "string[]", required: true }
      occurrences:     { type: integer, volatile: true }
link_types:
  contains:     { class: contains,    description: "CodeGraph contains",     source: ["*"], target: ["*"], gap: never, attributes: *edge }
  calls:        { class: depends_on,  description: "CodeGraph calls",        source: ["*"], target: ["*"], gap: never, attributes: *edge }
  imports:      { class: depends_on,  description: "CodeGraph imports",      source: ["*"], target: ["*"], gap: never, attributes: *edge }
  exports:      { class: depends_on,  description: "CodeGraph exports (a module needs what it exports)", source: ["*"], target: ["*"], gap: never, attributes: *edge }
  extends:      { class: depends_on,  description: "CodeGraph extends (a subtype does not work without its base)", source: ["*"], target: ["*"], gap: never, attributes: *edge }
  implements:   { class: implements,  description: "CodeGraph implements",   source: ["*"], target: ["*"], gap: never, attributes: *edge }
  references:   { class: depends_on,  description: "CodeGraph references",   source: ["*"], target: ["*"], gap: never, attributes: *edge }
  type_of:      { class: depends_on,  description: "CodeGraph type_of",      source: ["*"], target: ["*"], gap: never, attributes: *edge }
  returns:      { class: depends_on,  description: "CodeGraph returns",      source: ["*"], target: ["*"], gap: never, attributes: *edge }
  instantiates: { class: depends_on,  description: "CodeGraph instantiates", source: ["*"], target: ["*"], gap: never, attributes: *edge }
  overrides:    { class: implements,  description: "CodeGraph overrides (realises the overridden member)", source: ["*"], target: ["*"], gap: never, attributes: *edge }
  decorates:    { class: depends_on,  description: "CodeGraph decorates; source = decorated element, target = decorator", source: ["*"], target: ["*"], gap: never, attributes: *edge }
  unresolved:
    class: depends_on
    description: The source refers to a name that CodeGraph could not resolve
    source: ["*"]
    target: [unresolved_reference]
    gap: always
    attributes:
      reference_kinds: { type: "string[]", required: true }
      occurrences:     { type: integer, volatile: true }
      first_line:      { type: integer, volatile: true }
      candidates:      { type: "string[]" }
constraints:
  - { id: symbol_is_contained, kind: node_has_link_of_class, node_types: [class, struct, interface, enum, function, method, field], class: contains, direction: in, description: Every symbol sits in a file or a container }
  - { id: file_has_language,   kind: node_has_attribute,     node_types: [file], attribute: language, description: Every file has a language }
  - { id: calls_resolved,      kind: link_target_resolved_or_gap, link_types: [calls, imports, references, instantiates], description: Outgoing references are resolved or declared unresolved }
```

Merge keys (`<<:`) are the one YAML feature the loader enables (`merge: true`), so the technical file stays readable. Without them the file is 23 identical blocks.

### 3.4 `catalog/governance/1.0.0.yaml`

```yaml
ontology: governance
version: 1.0.0
description: Proposals for new graph types, their instruction, decisions and production commitments (VISION 7.3, 7.4)
status: published
graph: { scope_anchor_types: [], cardinality: single, id_pattern: "governance", default_owner: "role:steward", always_review: false }
node_types:
  proposal:
    description: A request for an ontology that does not exist yet
    anchor: inherit
    gap: never
    label_attribute: title
    attributes:
      title:           { type: string, required: true }
      why:             { type: string, required: true, description: Why a new graph is needed, what is missing today }
      ontology_draft:  { type: string, required: true, description: Draft ontology YAML (node types, link types, relation class of each link) }
      anchor_types:    { type: "string[]", required: true }
      interfaces:      { type: string, required: true, description: Existing graphs it would link to, and through which links }
      producers:       { type: string, required: true, description: Who would fill it, with which evidence families }
      state:           { type: enum, values: [open, instructed, approved, rejected, converted_to_enrichment], required: true }
  proposal_instruction:
    description: Result of the instruction skill
    anchor: inherit
    gap: never
    attributes:
      verdict: { type: enum, values: [new_graph_type, enrichment_of_existing, duplicate], required: true }
      summary: { type: string, required: true }
      suggested_ontology: { type: string }
  decision:
    description: Human decision of the catalog steward
    anchor: inherit
    gap: never
    writers: ["role:steward"]
    attributes:
      outcome:   { type: enum, values: [approved, rejected, converted_to_enrichment], required: true }
      rationale: { type: string, required: true }
  production_commitment:
    description: A producer commits to fill graphs of the approved ontology
    anchor: inherit
    gap: never
    attributes:
      producer: { type: string, required: true }
      team:     { type: string, required: true }
      evidence_families: { type: "string[]", required: true }
  ontology_release:
    description: An ontology version published to the catalog (manual YAML step in the MVP)
    anchor: inherit
    gap: never
    writers: ["role:steward"]
    attributes:
      ontology: { type: string, required: true }
      version:  { type: string, required: true }
link_types:
  instructs:         { class: concerns,     description: Instruction of a proposal,    source: [proposal_instruction],  target: [proposal], gap: never }
  decides_proposal:  { class: decides,      description: Decision on a proposal,       source: [decision],              target: [proposal], gap: never }
  commits_to:        { class: concerns,     description: Commitment to fill,           source: [production_commitment], target: [proposal], gap: never }
  released_from:     { class: derives_from, description: Release produced from a proposal, source: [ontology_release],  target: [proposal], gap: never }
  proposal_concerns: { class: concerns,     description: Anchors the proposed graph would attach to, source: [proposal], target: ["anchors/*"], gap: never }
constraints:
  - { id: decided_has_commitment, kind: node_has_link_of_class, node_types: [proposal], class: concerns, direction: in, description: A proposal is instructed or committed to before it matters }
```

---

## 4. Meta-ontology engine

All rules are **pure functions** in `server/src/core/meta.ts` (M1), called by instruction (to predict) and by apply (to commit). The same function runs both times, which keeps the diff and the stored state consistent.

### 4.1 Evidence model

```ts
type EvidenceSpec = {
  family: EvidenceFamily;                       // declared
  polarity?: "supports" | "contradicts";        // default supports
  target: { element: Ref } | { uri: string; section?: string };
  citation?: string;                            // e.g. "src/X.cpp:120"; a citation, never identity
  note?: string;
  overrules?: string[];                         // evidence ids; honoured only if the effective family is human
};
type EvidenceInput = EvidenceSpec | { ref: string };  // ref → header.evidence_catalog[ref], one shared Evidence node per submission
```

Each inline spec becomes one `:Evidence` node; each catalog entry becomes one shared `:Evidence` node per submission. Elements reference them by id in `evidence_ids`. Evidence nodes are never updated except for `family`, `resolution` and `overruled_by` (re-resolution, arbitration), each change recorded as an `Event` on the holders.

### 4.2 Resolution rule (VISION 6.2)

```ts
function effectiveFamily(e: {
  declared: EvidenceFamily;
  allowedForPrincipal: boolean;         // declared ∈ principal.evidence_families
  resolvable: boolean;                  // catalog: some node type resolves this family
  resolution: "resolved" | "unresolved" | "not_applicable";
}): EvidenceFamily {
  if (!e.allowedForPrincipal) return "inference";
  if (e.resolvable && e.resolution !== "resolved") return "inference";
  return e.declared;
}
```

- `resolution` for a target `{element: Ref}`: compute the deterministic id; `resolved` if a non-retired element with that id exists (or is created by the same submission) and its node type lists the family in `resolves_evidence`; otherwise `unresolved`. For a target `{uri}` the result is `unresolved` when the family is resolvable, `not_applicable` otherwise.
- `target_element_id` is stored **even when unresolved** (it is deterministic). When an element with that id appears later, the evidence is re-resolved (upgrade). When it is retired, the evidence is re-resolved too (downgrade). Both cases are found through the `evidence_target` index.
- `human` and `tool` are verified through the principal: the principals file says which families each principal may declare (a `tool` principal cannot declare `human`; an LLM agent registered with `[inference, code, document]` cannot declare `tool`).

### 4.3 Level (VISION 6.3)

```ts
const CAP = { document: "hypothesis", inference: "hypothesis", code: "asserted",
              configuration: "asserted", contract: "asserted", tool: "asserted", human: "confirmed" } as const;

function computeConfidence(i: { supports: EvidenceFamily[]; contradicted: boolean; fragileFloor: boolean }): Confidence {
  let lvl = max(i.supports.map(f => CAP[f]), "hypothesis");
  if (i.contradicted) lvl = down(lvl);                         // one level, once
  if (i.fragileFloor) lvl = min(lvl, "asserted");              // relies on derived/orphaned link or partial graph
  return lvl;
}
```

`contradicted` = at least one non-overruled evidence with polarity `contradicts`. `fragileFloor` = the element is the source of at least one active outgoing link whose `link_state ≠ intact`, or the target of one of its outgoing links lies in a graph with `coverage = partial`. For a link, also its own `link_state = derived`.

### 4.4 Status (VISION 6.4, in this priority order)

```ts
function deriveStatus(i: StateInput, confidence: Confidence): Status {
  if (i.declared_gap || i.link_state === "orphaned") return "gap";
  if (i.contradicted || i.contradictedByLink) return "contradiction";
  if (i.link_state === "derived" || i.fragileDependency
      || (i.last_confirmed_level && rank(confidence) < rank(i.last_confirmed_level))) return "to_confirm";
  if (rank(confidence) >= rank("asserted")) return "asserted";
  return "hypothesis";
}
// last_confirmed_level := "confirmed" whenever confidence === "confirmed"; never cleared.
```

`contradictedByLink`: the element is an endpoint (either end, since contradiction is symmetric) of an active, non-overruled `CONTRADICTS` relationship. `fragileDependency`: the element is the source of an active outgoing link in state `derived` or `orphaned`. The propagation is **one hop**, with no transitive cascade (decision D11).

### 4.5 History events

An `Event` is written for every change to an **existing** element: `updated` (with `before_json` holding the previous attributes, at most 8 KB), `status_changed`, `level_changed`, `link_state_changed`, `retired`, `revived`, `evidence_added`, `evidence_reresolved`. Creation does not emit an event: the creation record is the element's `origin_submission`, `created_at`, and the `Submission` node. Without this, 614k "created" events would be written on the first CodeGraph run. `get_history` shows creation as the first entry, built from the origin.

### 4.6 Arbitration (VISION 5.3)

- An evidence is excluded from computation when it is listed in the `overrules` of an evidence whose effective family is `human`. The overruled evidence stays, with `overruled_by` set.
- A `CONTRADICTS` link stops contaminating its endpoints when it carries a verified `human` evidence with polarity `contradicts`. This is the arbitration "these two claims are compatible", and it sets `overruled = true`.

### 4.7 Link state after a replacement (intact / derived / orphaned)

Inputs from the instruction (section 5): `R` = ids retired by the submission, `C` = ids of updated nodes whose `_fingerprint` changed, `D` = map retiredId → newId for each staged `derives_from`-class link whose target is in `R` and whose source is a staged node (a derivation declared by the producer, never guessed).

```
impacted = active links L, not part of this submission, with an endpoint in R ∪ C          (Cypher, batches of 5k ids)
for L in impacted:
  e = endpoint of L in R ∪ C
  if e ∈ R and D.has(e):        L.link_state = derived,  cause = derivation_declared, derived_to = D[e]
  else if e ∈ R:                L.link_state = orphaned, cause = removed
  else:                         L.link_state = derived,  cause = fingerprint_changed
also: active links in state derived|orphaned whose retired endpoint is revived by this submission → intact (cause: revived)
dependents = sources of every L whose state changed → recompute (status to_confirm / confidence floor)
evidence: Evidence where target_element_id ∈ R → resolution unresolved; ∈ created/revived ids → resolved; holders recomputed
```

`linkStateAfter({endpoint_retired, derivation_declared, fingerprint_changed})` is the pure part. A link that its own producer re-submits is always reset to `intact`: the producer reaffirms it against the current target. Links are never re-pointed: `derived_to` is information for the link's owner, who decides by submitting.

---

## 5. Submission pipeline

### 5.1 Delta format

```ts
type Ref = { key: string; graph?: string } | { anchor: string } | { id: string };
type DeltaItem =
  | { op: "upsert_node"; key: string; type: string; label?: string; anchor_ref?: string;
      attributes?: Record<string, AttrValue>; gap?: { reason: GapReason; detail?: string }; evidence: EvidenceInput[] }
  | { op: "upsert_link"; key?: string; type: string; source: Ref; target: Ref;
      attributes?: Record<string, AttrValue>; gap?: { reason: GapReason; detail?: string }; evidence: EvidenceInput[] }
  | { op: "remove"; ref: Ref }
  | { op: "add_evidence"; ref: Ref; evidence: EvidenceInput[] };

interface SubmissionHeader {
  graph: string;                       // ^[a-z][a-z0-9_-]*(\/[a-z0-9][a-z0-9._-]*)?$
  ontology: string;                    // "technical@1.0.0"
  title: string;
  scope?: string[];                    // required when the graph does not exist yet
  perimeter?: { covers: string; excludes?: string[]; depth?: string; coverage: "complete" | "partial" };
  replace_scope?: "graph" | string[];  // anchor ids; absent = pure delta
  launched_by?: { person?: string; team?: string };
  tool?: { name: string; version: string };
  evidence_catalog?: Record<string, EvidenceSpec>;
}
```

- `{key}` alone refers to the submission's graph; `{key, graph}` to another graph; `{anchor}` to the anchor node `nodeId("anchors", anchorId)`.
- Default link key: `<type>(<canon(source)>-><canon(target)>)`, where `canon` gives `key` for the same graph, `<graph>::<key>` for another graph, and `@<anchor>` for an anchor.
- Ids: `nodeId(g,k) = "n-" + sha256(g+"\0"+k)[0..24]`, `linkId(g,cls,k) = "l-" + cls + "-" + sha256(g+"\0"+k)[0..24]`.
- An element is **under the replace scope** when it belongs to the graph and either (a) `replace_scope = "graph"`, or (b) its `anchor_ref` ∈ scope, or (c) it has no `anchor_ref` and the graph's `scope` intersects the replace scope.

### 5.2 Lifecycle

```
open ─append*─> close ─> instructing ─┬─> invalid                       (validation errors; terminal)
                                     ├─> pending_review ─approve─> approved ─> applying ─> applied
                                     │                  └reject──> rejected
                                     └─> approved (review_mode = auto) ─> applying ─> applied
applying ─crash─> (on restart) applying again from the plan (idempotent) ; unrecoverable error ─> failed
```

Staging lives on disk under `KANOPAI_DATA/submissions/<id>/`: `header.json`, `part-<seq>.ndjson` (re-appending a seq overwrites it, so retries are safe), `errors.ndjson`, then the plan written by instruction: `plan-evidence.ndjson`, `plan-nodes.ndjson`, `plan-links.ndjson`, `plan-retire.ndjson`, `plan-post.json`, `impacts.ndjson`.

`append` validates each item **locally** (M2 `validateItem`: type, attributes, gap rule, evidence present, key syntax, anchor key syntax) and returns errors immediately. Any error makes `close` produce `invalid`. Validation is strict: one bad element blocks the submission (VISION 7.1).

### 5.3 Graph creation on first submission

If `graph` does not exist: `scope` is required and must contain exactly one anchor of each `scope_anchor_types`; `id_pattern` is checked; for `cardinality: single`, the id must be the ontology name. The principal needs write rights (section 6.2). The graph is created at apply time with `owner = principal.team` (or `role:steward` per `default_owner`) and `version = 1`. Missing scope anchors are reported as unknown anchors.

### 5.4 Instruction (one queue job, three streaming passes, read-only on Neo4j)

```
pass 0  scan link items only: collect contradictsTargets (ids hit by staged contradicts links)
        and derivations (staged derives_from links: target id → source id)                         small maps
pass 1  nodes and removes, streamed, batches of 5000:
          id, fingerprint, hash; lookupElements(ids) unless the graph is new (fast path: all creates)
          action = create | update | unchanged | revive ; evidence → resolve targets (batched lookups)
          deriveState(...) → confidence, status ; per-type/anchor/status counters ; completeness.observe()
          keep stagedIds: Set<string> (~80 MB for 614k ids; hard limit 2M items per submission)
          write plan-evidence / plan-nodes (unchanged rows are counted and not written)
pass 2  links and add_evidence, streamed: endpoints → ids; endpoint must be in stagedIds or exist active
          (batched lookup returning type/ontology for endpoint-type checking); missing anchor → unknownAnchors;
          missing element → validation error unknown_endpoint ; same per-item work as pass 1 → plan-links
pass 3  if replace_scope: streamScopeIds(graph, scope) (driver streaming, constant memory);
          every active id ∉ stagedIds → plan-retire ; count removals of other contributors
        explicit remove items → plan-retire
        impacts (4.7) for R ∪ C, evidence re-resolution, dependents' recomputed states → impacts.ndjson, plan-post.json
        completeness.finish() (form-1 constraints probe existing links for still-unsatisfied keys)
        diff → Submission.diff_json ; review decision (5.6)
```

What the instruction checks, mapped to VISION 5.2:

| VISION 5.2 item | Where |
|---|---|
| validation against the ontology | append (local) + pass 2 (endpoint types and existence) |
| completeness constraints | `CompletenessEvaluator` (forms 2–4 local per item; form 1 via staged links + existing-link probe) |
| links elsewhere made derived/orphaned | pass 3, algorithm 4.7 |
| gaps, hypotheses, contradictions introduced/resolved | status transitions old→new for staged and impacted elements |
| unknown anchors | pass 2 + scope check |

### 5.5 Structural graph diff

```json
{
  "submission_id": "sub-01JA...", "graph_id": "technical/pilot", "graph_created": false,
  "graph_version_before": 1, "graph_version_after": 2, "instructed_at_seq": 7,
  "totals": { "items": 614231, "created": 210, "updated": 1530, "unchanged": 612380, "revived": 3, "removed": 108, "evidence_added": 1743 },
  "by_type":   { "method": { "created": 120, "updated": 900, "removed": 60 }, "calls": { "created": 80, "removed": 40 } },
  "by_class":  { "depends_on": { "created": 80, "updated": 300, "removed": 40 } },
  "by_anchor": { "application:pilot": { "created": 210, "updated": 1530, "removed": 108 } },
  "status_transitions": { "asserted->gap": 2, "new->gap": 15, "gap->asserted": 4 },
  "introduced": { "gap": 17, "contradiction": 0, "to_confirm": 3, "hypothesis": 5 },
  "resolved":   { "gap": 4, "contradiction": 0 },
  "link_states_elsewhere": { "intact": 41, "derived": 2, "orphaned": 1 },
  "breaks_elsewhere": { "total": 4, "by_graph": { "functional/billing": { "derived": 2, "orphaned": 1, "evidence_unresolved": 1 } }, "sample": [ /* ≤ 50 Impact */ ] },
  "removes_other_contributors": 0,
  "unknown_anchors": [],
  "completeness": [ { "constraint": "symbol_is_contained", "violations": 0, "sample": [] } ],
  "validation": { "errors": 0, "sample": [] },
  "review": { "required": true, "reasons": ["breaks_elsewhere"] }
}
```

```ts
interface Impact { link_id: string; link_graph_id: string; link_type: string; class: RelationClass;
  from_state: LinkState; to_state: LinkState; cause: "removed" | "fingerprint_changed" | "derivation_declared" | "revived";
  endpoint_id: string; endpoint_key: string; dependent_id: string; dependent_status_before: Status; dependent_status_after: Status }
```

`link_states_elsewhere.intact` is the measurement VISION 12 asks for: how many links from other graphs survive a real re-index.

### 5.6 Auto-approval rule (VISION 5.2)

`review.required = false` exactly when **all** of these hold: `validation.errors = 0`; `ontology.graph.always_review = false` (so never for `anchors`); `unknown_anchors = []`; `breaks_elsewhere.total = 0` (derived/orphaned links in other graphs **and** evidence in other graphs that stops resolving); `introduced.contradiction = 0`; `removes_other_contributors = 0`. Otherwise the reasons are listed. An auto-approved submission is visible to the owner afterwards through `list_submissions(graph_id)`. Owners of impacted graphs see it through `list_submissions(impacting_graph)`, which filters on `Submission.impacted_graphs`. This listing is the MVP notification inbox.

### 5.7 Review

`review_submission(id, approve|reject, comment)`. Allowed for the graph owner (principal id or team equals `owner`) and for stewards. For `owner = role:steward`, stewards only. When `_Hub.seq` has moved since `instructed_at_seq`, approval re-instructs first. If the new diff (stable JSON of everything except ids and timestamps) hashes identically, the submission is applied; otherwise it goes back to `pending_review` with `reinstructed: true` and the new diff, so the approver approves what will actually be applied (VISION 5.3: the second submission is instructed against the state that includes the first).

### 5.8 Apply (idempotent, batched)

Batches of 2000 rows, one transaction each: `plan-evidence` → nodes (`MERGE (n:Node {id}) SET n += props`, anchors add `:Anchor`) → links per class (`MATCH (s:Node {id:row.s}),(t:Node {id:row.t}) MERGE (s)-[r:<CLASS> {id:row.id}]->(t) SET r += row.props`) → retire (`SET retired = true, ...`) → `plan-post` (link states, re-resolved evidence, recomputed dependents, events) → graph `version+1`, `contributors`, `coverage` → `_Hub.seq+1` → `Submission.status = applied`. During apply `Graph.applying = true` and every MCP read result on that graph carries `warnings: ["graph_applying"]`. On restart, submissions in `applying` are re-applied from their plan; `MERGE`/`SET` make this safe.

### 5.9 Concurrency

One kernel process per hub (documented). One FIFO job queue for `instruct` and `apply`. `open` and `append` are concurrent (staging only). Reads are never blocked. The second submission on a graph is instructed after the first is applied (FIFO), and re-instructed on approval when anything was applied in between (5.7). Pending submissions do not block other submissions.

### 5.10 Volume and memory (5 CPU / 3.7 GB VM)

- The producer streams 5000-item chunks of about 2.5 MB through MCP; the server writes them to disk without keeping them.
- Instruction holds `stagedIds` (≈ 80 MB at 614k) plus small maps; everything else is streamed. Server heap is capped at `--max-old-space-size=768`.
- Neo4j transactions hold ≤ 2000 rows (`db.memory.transaction.total.max=512m`).
- Fast path for a new graph: no existence lookups in pass 1 (deterministic ids cannot collide with another graph).
- Expected first load on pilot: a few minutes; measured and recorded in `docs/measurements/`.

---

## 6. MCP server

### 6.1 Transport

Node `http` server (no Express) on `:3000`. `POST /mcp` uses `StreamableHTTPServerTransport` from `@modelcontextprotocol/sdk` in **stateless mode** (`sessionIdGenerator: undefined`, `enableJsonResponse: true`). Each request creates a fresh `McpServer`, registers the tools with the authenticated principal in a closure, connects, then `transport.handleRequest(req, res, parsedBody)`. `GET`/`DELETE /mcp` → 405. `GET /health` → `{ok, neo4j, queue_length}`. Body limit 16 MB. Stateless mode removes the session store and makes restarts invisible to clients.

### 6.2 Authentication and rights

`Authorization: Bearer <key>`; an unknown key gets HTTP 401 before MCP. Principals file (`KANOPAI_PRINCIPALS`):

```yaml
principals:
  - id: steward
    kind: person
    team: platform
    roles: [steward, importer]
    api_key_env: KANOPAI_KEY_STEWARD          # or api_key_sha256: <hex>
    evidence_families: [human, inference, document, code, configuration, contract]
    write: { graphs: ["*"], anchors: ["*"] }
  - id: codegraph
    kind: tool
    team: team-pilot
    roles: []
    api_key_env: KANOPAI_KEY_CODEGRAPH
    evidence_families: [tool, inference]
    write: { graphs: ["technical/*"], anchors: ["application:pilot", "repository:pilot"] }
  - id: reader
    kind: tool
    team: platform
    roles: []
    api_key_env: KANOPAI_KEY_READER
    evidence_families: [inference]
    write: { graphs: [], anchors: [] }
```

- Write on graph G: G's id matches a `write.graphs` glob, **or** every anchor of G's scope matches a `write.anchors` glob. A node type with `writers` also requires that role.
- Evidence-only submissions (only `add_evidence` items) are open to any principal, because contradicting someone else's link must be possible (VISION 4.2, 5.3). They go through instruction like any other submission, so a contradiction always triggers review.
- Review: the graph owner, or a steward.
- Every applied write records the principal in `origin_principal` and on `Submission`.

### 6.3 Conventions

Every result is `{ content: [{ type: "text", text: JSON }], structuredContent: result }`. Errors: `isError: true`, `structuredContent: { error: { code, message, details? } }` with `code` ∈ `unauthorized | forbidden | not_found | invalid_argument | limit_exceeded | invalid_state | validation_failed | conflict`. Pages: `{ items, next_cursor: string | null, total?: number }`; the cursor is opaque base64 of the last id (results ordered by id). Retired elements are never returned unless `include_retired: true`.

```ts
interface ElementView { id: string; kind: "node" | "link"; graph_id: string; type: string; class?: RelationClass;
  natural_key: string; label: string; status: Status; confidence: Confidence; link_state?: LinkState;
  anchor_ref?: string; source_id?: string; target_id?: string; gap?: { reason: GapReason; detail?: string };
  attributes: Record<string, AttrValue>; origin: { submission_id: string; principal: string; team: string; tool?: string;
  tool_version?: string; launched_by?: string; graph_version: number; at: string }; retired: boolean }
```

### 6.4 Read operations

| Tool | Parameters | Result | Bounds |
|---|---|---|---|
| `whoami` | — | principal (id, kind, team, roles, write) | — |
| `get_catalog` | — | `{ontologies:[{name,version,status,description,node_types,link_types}], relation_classes, evidence_families, anchor_types, statuses, confidence_levels}` | — |
| `get_ontology` | `name`, `version?` | parsed ontology + `yaml` source | — |
| `list_graphs` | `anchor_id?`, `ontology?`, `cursor?`, `limit≤100` | `Page<GraphView>` | 100 |
| `get_graph` | `graph_id` | `GraphView` + counts by type, by status, by class | — |
| `anchor_neighbourhood` | `anchor_id`, `classes?`, `direction?: in\|out\|both`, `graphs?`, `cursor?`, `limit≤200` | `{anchor: ElementView, graphs_in_scope: GraphView[], anchored_elements: Page<ElementView>, links: Page<{link, other_end}>}` one hop | 200, one hop |
| `traverse` | `start_id`, `classes: RelationClass[]` (≥1), `direction`, `depth 1..4`, `graphs?: string[]`, `limit≤500` | `{nodes, links, frontier: [{link, target_id, target_graph}], truncated}` | depth ≤ 4, 500 elements; graphs not listed (default: start's graph + `anchors`) are not entered, their boundary links are returned as `frontier` (VISION 4.5) |
| `find_elements` | `graph_id`, `type?`, `status?`, `confidence?`, `label_contains?`, `cursor?`, `limit≤200` | `Page<ElementView>` | one graph |
| `get_element` | `id` | `ElementView` | — |
| `get_evidence` | `element_id` | `{supports: EvidenceView[], contradicts: EvidenceView[], overruled: EvidenceView[]}` | ≤ 500 |
| `get_history` | `element_id`, `cursor?`, `limit≤100` | `Page<HistoryEntry>` (creation first, from origin) | 100 |
| `list_gaps` | exactly one of `graph_id`, `anchor_id`; `statuses?` (default `[gap, contradiction, to_confirm]`), `type?`, `cursor?`, `limit≤200` | `{items: Page<ElementView>, counts_by_status, completeness?: CompletenessResult[]}` | one graph or one anchor |
| `get_completeness` | `graph_id` | `CompletenessResult[]` (on-demand Cypher, sample ≤ 20 keys) | — |
| `search_existing` | `anchor_id`, `ontology?`, `type?`, `text?`, `cursor?`, `limit≤200` | `Page<{id, graph_id, type, natural_key, label, aliases?}>` | under one anchor: elements with `anchor_ref = anchor` or in graphs scoped on it (the "search before create" rule, VISION 4.2, 8.1 q9) |

### 6.5 Write operations

| Tool | Parameters | Result | Errors |
|---|---|---|---|
| `submit` | `header`, `items ≤ 5000` | `SubmissionSummary` (status `instructing`) | `validation_failed` (with errors), `forbidden`, `limit_exceeded` |
| `submission_open` | `header` | `{submission_id}` | `forbidden`, `invalid_argument` |
| `submission_append` | `submission_id`, `seq ≥ 0`, `items ≤ 5000` | `{accepted, errors: ValidationError[≤100], error_count}` | `invalid_state`, `limit_exceeded` |
| `submission_close` | `submission_id` | `SubmissionSummary` | `invalid_state` |
| `get_submission` | `submission_id` | `SubmissionSummary & {diff?: GraphDiff}` | `not_found` |
| `list_submission_impacts` | `submission_id`, `cursor?`, `limit≤500` | `Page<Impact>` | — |
| `list_submission_errors` | `submission_id`, `cursor?`, `limit≤500` | `Page<ValidationError>` | — |
| `list_submissions` | `graph_id?`, `impacting_graph?`, `status?`, `since?`, `cursor?`, `limit≤100` | `Page<SubmissionSummary>` | — |
| `review_submission` | `submission_id`, `decision: approve\|reject`, `comment` | `SubmissionSummary` | `forbidden`, `invalid_state` |
| `propose` | `{title, why, ontology_draft, anchor_types, interfaces, producers, anchors?: string[]}` | `{proposal_id, submission_id}`, recorded in `governance` with evidence `inference` (or `human` for persons) | `invalid_argument` |
| `decide_proposal` | `proposal_id`, `outcome`, `rationale`, `commitment?: {producer, team, evidence_families}` | `{decision_id, submission_id}` | `forbidden` (steward only) |

`SubmissionSummary = { id, graph_id, status, title, principal, created_at, closed_at?, review: {required, reasons, mode?}, error_count, item_count, graph_version_after? }`.

`propose` and `decide_proposal` are thin wrappers that build a governance submission. The proposal's instruction is written by an external skill through `submit` on `governance` (a `proposal_instruction` node plus an `instructs` link). Publishing the YAML file to `catalog/` is a manual step, recorded with an `ontology_release` node (brief).

---

## 7. Read layer

- Neo4j user `kanopai_reader` (password `KANOPAI_READER_PASSWORD`), created at startup by the server: `CREATE USER kanopai_reader IF NOT EXISTS SET PLAINTEXT PASSWORD $pw CHANGE NOT REQUIRED` on the `system` database. User management works in Community; role management does not.
- **Read-only by convention**: Community has no RBAC, so `kanopai_reader` can technically write. README, `docs/READ-LAYER.md` and DECISIONS state it: *"The read layer is read-only by contract, not by enforcement. Any write through it is a breach: everything that enters KanopAI goes through a submission."* Two cheap mitigations: (1) the bounded MCP reads themselves run through the `kanopai_reader` driver in `READ` access mode, so the MCP is built on the read layer (VISION 11.2); (2) `kanopai doctor` reports nodes and links whose `updated_in_submission` is not an applied `Submission`, and the count of `Node` without `evidence_ids`, which detects writes that bypassed the kernel.
- Neo4j Browser at `http://localhost:7474`, logged in as `kanopai_reader`.
- `docs/READ-LAYER.md` (M5) documents section 2 verbatim: labels, properties, relationship types, the `retired = false` rule, and the fact that `_`-prefixed labels and properties are internal and unstable.

Example queries:

```cypher
// 1. What, in any other graph, depends on something in pilot's technical graph
MATCH (g:Graph) WHERE 'application:pilot' IN g.scope
MATCH (x:Node)-[r:DEPENDS_ON]->(t:Node {graph_id: g.id})
WHERE r.graph_id <> g.id AND r.retired = false
RETURN r.graph_id AS from_graph, r.link_type, r.status, r.link_state, x.label, t.label LIMIT 100;

// 2. Gaps of the pilot technical graph, by type (nodes and links)
MATCH (n:Node {graph_id: 'technical/pilot', status: 'gap'}) WHERE n.retired = false
RETURN 'node' AS kind, n.type AS type, count(*) AS n
UNION ALL
MATCH ()-[r:DEPENDS_ON]->() WHERE r.graph_id = 'technical/pilot' AND r.status = 'gap' AND r.retired = false
RETURN 'link' AS kind, r.link_type AS type, count(*) AS n;

// 3. Evidence, origin and history of one element
MATCH (n:Node {id: $id})
OPTIONAL MATCH (s:Submission {id: n.origin_submission})
OPTIONAL MATCH (e:Evidence) WHERE e.id IN n.evidence_ids
WITH n, s, collect(e {.family, .declared_family, .polarity, .target_ref, .resolution, .overruled_by}) AS evidence
OPTIONAL MATCH (ev:Event {element_id: n.id})
WITH n, s, evidence, ev ORDER BY ev.at
RETURN n {.id, .label, .status, .confidence}, s {.principal, .team, .tool, .tool_version, .created_at}, evidence,
       collect(ev {.at, .kind, .from_status, .to_status, .reason}) AS history;
```

---

## 8. CodeGraph producer adapter

`producers/codegraph/`, one container, run once by the compose (`restart: "no"`). It is an ordinary producer: it writes only through the MCP, with its own API key.

### 8.1 Steps

1. **Copy** `/codebase` (read-only bind of `codebasetest/`) to the named volume `/work/<app>` with `rsync -a --delete --exclude .codegraph`. The host tree is never written, and SQLite WAL runs on the VM's disk instead of a virtiofs bind (CodeGraph's `CODEGRAPH_DIR` must be a plain name inside the project, so the index cannot be moved elsewhere).
2. **Index**: `codegraph init -y /work/<app>` if not initialized (init indexes), else `codegraph index -q /work/<app>`. `REUSE_INDEX=1` skips this step when `index_state = complete`. Env: `DO_NOT_TRACK=1`, `CODEGRAPH_NO_UPDATE_CHECK=1`; the child runs with `NODE_OPTIONS=--max-old-space-size=1536`.
3. **Check** (`openIndex`): open a scratch SQLite file and `ATTACH 'file:<db>?mode=ro' AS cg`. Require `MAX(cg.schema_versions.version) = 9`, `indexed_with_version ∈ SUPPORTED_VERSIONS` (`["1.6.2", "1.6.0"]`) and `index_state = complete`, otherwise exit 2 with a clear message. Record `indexed_with_extraction_version` in the header.
4. **Snapshot id** = sha256 over `SELECT path || ':' || content_hash FROM cg.files ORDER BY path`. This serves as the evidence target, because `codebasetest` has no `.git`.
5. **Keys in SQL** (constant JS memory). `CREATE TABLE k AS SELECT id, <key_expr> AS key FROM (...)`, with window functions:

```sql
CREATE TABLE k AS
SELECT id,
  CASE WHEN kind = 'file' THEN 'file:' || file_path
       WHEN :strategy = 'codegraph_id' THEN id
       ELSE file_path || '#' || kind || ':' || qualified_name
            || CASE WHEN c1 > 1 THEN '(' || COALESCE(signature, '') || ')' ELSE '' END
            || CASE WHEN c2 > 1 THEN '@' || ord ELSE '' END END AS key
FROM (SELECT n.*,
        COUNT(*) OVER (PARTITION BY kind, file_path, qualified_name) AS c1,
        COUNT(*) OVER (PARTITION BY kind, file_path, qualified_name, COALESCE(signature, '')) AS c2,
        ROW_NUMBER() OVER (PARTITION BY kind, file_path, qualified_name, COALESCE(signature, '') ORDER BY start_line, start_column) AS ord
      FROM cg.nodes n);
CREATE UNIQUE INDEX k_id ON k(id);
```

6. **Stream items** with `stmt.iterate()` (generators), in this order: header → file nodes → symbol nodes → gap nodes → links → gap links. Chunks of 5000 go to `submission_append`; then `submission_close`; then poll `get_submission` every 5 s until `applied | pending_review | invalid | rejected | failed` (exit code 0 for `applied`, 3 for `pending_review`, 1 otherwise; the diff summary is printed).

### 8.2 Mapping

| CodeGraph | KanopAI |
|---|---|
| `files` row (LEFT JOIN `nodes` on `kind='file' AND file_path = path`) | `file` node, key `file:<path>`; `errors` non-empty → `gap: {reason: unsupported_format, detail: <codes>}` (3 files on pilot: `size_exceeded`) |
| `nodes` (kind ≠ file) | node type = `kind`; attributes per 3.3; `docstring` truncated to 4000 characters; `codegraph_id` = id |
| `edges` grouped by `(kind, source key, target key)` | link type = `kind`, class per the 3.3 table; `occurrences`, `strong_occurrences`, `max_confidence`, `resolved_by`, `first_line` |
| `unresolved_refs` grouped by `reference_name` | `unresolved_reference` gap node, key `unresolved:<reference_name>` (29,056 on pilot) |
| `unresolved_refs` grouped by `(from_node_id, reference_name)` | `unresolved` gap link source→gap node (124,835), `reference_kinds`, `occurrences`, `first_line`, `candidates` |
| index run | header `evidence_catalog`: `run = {family: tool, target: {uri: "codegraph://<app>?version=<v>&schema=9&extraction=<x>&snapshot=<sha>"}}`, `run_inference = {family: inference, same target, note: "heuristic, fuzzy or low-confidence resolution"}` |
| graph | `technical/<app>`, scope `[application:<app>, repository:<app>]`, `replace_scope: graph`, `perimeter.coverage = partial` when any file has errors or `index_files_accounted < index_files_discovered` |

Edge grouping query (streamed):

```sql
SELECT e.kind, ks.key AS src, kt.key AS tgt, COUNT(*) AS occurrences, MIN(e.line) AS first_line,
  SUM(CASE WHEN e.provenance IS NOT 'heuristic'
            AND COALESCE(json_extract(e.metadata, '$.resolvedBy'), '') <> 'fuzzy'
            AND COALESCE(json_extract(e.metadata, '$.confidence'), 1.0) >= :threshold THEN 1 ELSE 0 END) AS strong,
  MAX(json_extract(e.metadata, '$.confidence')) AS max_conf,
  group_concat(DISTINCT json_extract(e.metadata, '$.resolvedBy')) AS resolved_by
FROM cg.edges e JOIN k ks ON ks.id = e.source JOIN k kt ON kt.id = e.target
GROUP BY e.kind, ks.key, kt.key;
```

### 8.3 Evidence family of heuristic and low-confidence edges (decision D09)

A link gets `{ref: "run"}` (`tool` → `asserted`) when `strong ≥ 1`, otherwise `{ref: "run_inference"}` (`inference` → `hypothesis`). An edge is *not strong* when `provenance = 'heuristic'` (500 synthesized C++ override calls), when `resolvedBy = 'fuzzy'` (≈ 160), or when `confidence < 0.6` (≈ 33k, mainly `exact-match` at 0.4 = ambiguous name match). The threshold is the adapter setting `LOW_CONFIDENCE_THRESHOLD` (default 0.6), recorded in the header note. Justification: VISION 6.3 grants `tool` its cap because "a deterministic tool reads, it does not judge"; a fuzzy or heuristic resolution is a judgement made by the tool, so it is an inference. Structural edges with null confidence (`contains`, about 115k) are reads and stay `tool`.

### 8.4 Natural key (open point, decision D08)

Both strategies are implemented (`KEY_STRATEGY=symbolic|codegraph_id`). **Preferred pending measurement: `symbolic`.** The reason comes from CodeGraph's source: `generateNodeId(filePath, kind, name, line)` = `kind:sha256(file:kind:name:startLine)`. The CodeGraph id is stable across a full re-index of identical code, but **changes whenever a line above the symbol shifts**, which would make every inter-graph link pointing into a modified file `orphaned`. The symbolic key survives line shifts. It changes on rename or move, which is then visible as `orphaned` and never re-attached silently. On pilot, 2,909 `(kind, file, qualified_name)` groups collide (overloads, `<anonymous>`): the signature separates most of them, and an ordinal by position separates the remaining 2,683. The measurement agent re-indexes after a line shift and after a rename, and compares `link_states_elsewhere.intact` for both strategies.

---

## 9. Export / import CLI

`kanopai` is `node server/src/cli/main.ts <command>` (also `pnpm kanopai`), with direct kernel access (no MCP):

```
kanopai export (--graph <id> | --anchor <anchor_id>) --out <file.ndjson.gz>
kanopai import <file.ndjson.gz> --principal <id> [--dry-run]
kanopai seed <anchors.yaml> --principal <steward-id>
kanopai doctor
kanopai schema           # ensure constraints and indexes, print them
```

Export format (gzip NDJSON, streamed both ways):

```
{"kind":"export","format":"kanopai-export/1","source":"<instance name>","exported_at":"...","selection":{"anchor":"application:pilot"}}
{"kind":"anchors","items":[DeltaItem...]}                    // anchors of the selection (submitted to `anchors`, therefore reviewed)
{"kind":"graph","header":SubmissionHeader,"graph":{owner,version,contributors}}
{"kind":"item","graph":"technical/pilot","item":DeltaItem,"origin":{principal,principal_kind,team,tool,tool_version,launched_by,submission_id,at}}
...
```

`--anchor A` selects the graphs whose `scope` contains A, plus A itself. Retired elements and history are not exported (MVP; the hub keeps its own history). Evidence is exported inline (catalog-shared evidence becomes a header `evidence_catalog` entry). Import creates one submission per graph with `replace_scope: graph`, through the normal pipeline (instruction, auto-approval or review). The importing principal needs role `importer`. Original origin is preserved on the element (`origin_imported_from` holds the export's source; `origin_principal` holds the original principal), and families are re-verified against the **recorded origin kind** (a `tool` origin may carry `tool`, a `person` origin may carry `human`). Deterministic ids make a second import of the same file a no-op (`unchanged`).

---

## 10. Compose topology

`compose/podman-compose.yml`:

```yaml
name: kanopai
services:
  neo4j:
    image: docker.io/library/neo4j:5.26.10-community       # exact 5.26 LTS patch, verified with podman pull
    environment:
      NEO4J_AUTH: neo4j/${NEO4J_PASSWORD:-kanopai-dev-neo4j}
      NEO4J_server_memory_heap_initial__size: 512m
      NEO4J_server_memory_heap_max__size: 1g
      NEO4J_server_memory_pagecache_size: 640m
      NEO4J_db_memory_transaction_total_max: 512m
      NEO4J_server_jvm_additional: "-XX:+ExitOnOutOfMemoryError"
    ports: ["7474:7474", "7687:7687"]
    volumes: ["neo4j-data:/data"]
    healthcheck:
      test: ["CMD-SHELL", "cypher-shell -u neo4j -p \"$${NEO4J_AUTH#neo4j/}\" 'RETURN 1' >/dev/null 2>&1"]
      interval: 10s
      timeout: 10s
      retries: 30
      start_period: 30s
  kanopai-server:
    build: { context: .., dockerfile: compose/server.Containerfile }
    environment:
      NEO4J_URI: bolt://neo4j:7687
      NEO4J_USER: neo4j
      NEO4J_PASSWORD: ${NEO4J_PASSWORD:-kanopai-dev-neo4j}
      KANOPAI_READER_PASSWORD: ${KANOPAI_READER_PASSWORD:-kanopai-dev-reader}
      KANOPAI_PRINCIPALS: /config/principals.yaml
      KANOPAI_SEED: /config/seed-anchors.yaml
      KANOPAI_CATALOG: /app/catalog
      KANOPAI_DATA: /data
      KANOPAI_KEY_STEWARD: ${KANOPAI_KEY_STEWARD:-dev-steward-key}
      KANOPAI_KEY_CODEGRAPH: ${KANOPAI_KEY_CODEGRAPH:-dev-codegraph-key}
      KANOPAI_KEY_READER: ${KANOPAI_KEY_READER:-dev-reader-key}
      NODE_OPTIONS: --max-old-space-size=768
    ports: ["3000:3000"]
    volumes: ["kanopai-data:/data", "./config:/config:ro"]
    depends_on: { neo4j: { condition: service_healthy } }
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://localhost:3000/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
      interval: 10s
      retries: 30
      start_period: 20s
  producer-codegraph:
    build: { context: .., dockerfile: compose/producer-codegraph.Containerfile, args: { CODEGRAPH_VERSION: "1.6.2" } }
    environment:
      KANOPAI_MCP_URL: http://kanopai-server:3000/mcp
      KANOPAI_API_KEY: ${KANOPAI_KEY_CODEGRAPH:-dev-codegraph-key}
      APP: pilot
      KEY_STRATEGY: symbolic
      LOW_CONFIDENCE_THRESHOLD: "0.6"
      REUSE_INDEX: ${REUSE_INDEX:-0}
      DO_NOT_TRACK: "1"
      CODEGRAPH_NO_UPDATE_CHECK: "1"
    volumes: ["../codebasetest:/codebase:ro", "codebase-work:/work"]
    restart: "no"
volumes: { neo4j-data: {}, kanopai-data: {}, codebase-work: {} }
```

- The producer deliberately has **no `depends_on`**. It copies and indexes first (CodeGraph's memory peak, while Neo4j is idle), then polls `/health` until the server is ready before submitting (Neo4j's memory peak, after CodeGraph has exited). The two peaks never overlap. Approximate budget: Neo4j ≈ 1.9 GB at worst, server ≤ 0.8 GB, CodeGraph child ≤ 1.5 GB, but only during the phase when Neo4j is idle.
- Startup of `kanopai-server` (`main.ts`): load principals and catalog → connect with retry → `ensureSchema` → ensure `kanopai_reader` → ensure `_Hub` → resume `applying` submissions → `seed` (idempotent: submits missing anchors as `steward`, then approves as `steward` with comment `"operator seed file /config/seed-anchors.yaml"`) → listen.
- `compose/config/seed-anchors.yaml`: `application:pilot`, `repository:pilot`, and the link `application_has_repository`.

`compose/server.Containerfile`:

```dockerfile
FROM docker.io/library/node:24-bookworm-slim
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/
COPY producers/codegraph/package.json producers/codegraph/
RUN pnpm install --frozen-lockfile --prod --filter @kanopai/server...
COPY server server
COPY catalog catalog
EXPOSE 3000
CMD ["node", "server/src/main.ts", "serve"]
```

`compose/producer-codegraph.Containerfile`:

```dockerfile
FROM docker.io/library/node:24-bookworm-slim
ARG CODEGRAPH_VERSION=1.6.2
RUN apt-get update && apt-get install -y --no-install-recommends rsync && rm -rf /var/lib/apt/lists/* \
 && npm install -g @colbymchenry/codegraph@${CODEGRAPH_VERSION} && corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/
COPY producers/codegraph/package.json producers/codegraph/
RUN pnpm install --frozen-lockfile --prod --filter @kanopai/producer-codegraph...
COPY producers/codegraph producers/codegraph
CMD ["node", "producers/codegraph/src/main.ts"]
```

Running the smoke test:

```
podman-compose -f compose/podman-compose.yml up -d --build
podman-compose -f compose/podman-compose.yml logs -f producer-codegraph   # ends with "applied" and the diff summary
KANOPAI_MCP_URL=http://localhost:3000/mcp KANOPAI_API_KEY=dev-reader-key pnpm smoke
```

---

## 11. Module breakdown (seven parallel agents)

**Scaffold before fan-out** (orchestrator, one commit): root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `biome.json`, `vitest.workspace.ts`, `server/package.json` and `producers/codegraph/package.json` **with every dependency pre-declared**, `pnpm-lock.yaml`, `.gitignore` (`codebasetest/`, `node_modules/`, `.codegraph/`). After fan-out nobody edits these files; a missing dependency goes through the orchestrator.

**The one shared source file**: `server/src/core/types.ts` (contract types: everything in sections 4.1, 5.1, 5.5, 6.3, plus `Principal`, `RelationClass`, `EvidenceFamily`, `Confidence`, `Status`, `LinkState`, `AnchorType`, `GapReason`, `AttrValue`, `Page<T>`, `ValidationError`, `GraphDiff`, `Impact`, `SubmissionSummary`, `ElementView`, `EvidenceView`, `HistoryEntry`, `GraphView`, `CompletenessResult`). It is owned by **M1** and written verbatim from this document in M1's first commit, which the others rebase on. `export` entry `@kanopai/server/contract` → this file.

### M1 — core (`server/src/core/`)

- **Responsibility**: contract types; ids and hashing; meta-ontology engine; principals and rights; errors.
- **Depends on**: nothing.
- **Interface**:

```ts
// ids.ts
export function stableHash(value: unknown): string;                       // sha256 of canonical JSON, 24 hex
export function nodeId(graphId: string, key: string): string;             // "n-<24hex>"
export function linkId(graphId: string, cls: RelationClass, key: string): string; // "l-<class>-<24hex>"
export function classOfLinkId(id: string): RelationClass | null;
export function refToId(ref: Ref, currentGraph: string): string;
export function defaultLinkKey(type: string, source: Ref, target: Ref, currentGraph: string): string;
export function newSubmissionId(now?: Date): string;                      // "sub-<time-sortable>"
export function evidenceId(submissionId: string, local: string): string;
// meta.ts
export const CAP: Readonly<Record<EvidenceFamily, Confidence>>;
export function rank(c: Confidence): 0 | 1 | 2;
export function effectiveFamily(e: { declared: EvidenceFamily; allowedForPrincipal: boolean; resolvable: boolean;
  resolution: "resolved" | "unresolved" | "not_applicable" }): EvidenceFamily;
export interface StateInput { kind: "node" | "link"; evidence: { family: EvidenceFamily; polarity: "supports" | "contradicts"; overruled: boolean }[];
  declared_gap: boolean; link_state?: LinkState; contradicted_by_link: boolean; fragile_dependency: boolean;
  partial_floor: boolean; last_confirmed_level: Confidence | null }
export interface DerivedState { confidence: Confidence; status: Status; last_confirmed_level: Confidence | null }
export function deriveState(i: StateInput): DerivedState;
export function linkStateAfter(i: { endpoint_retired: boolean; derivation_declared: boolean; fingerprint_changed: boolean }): LinkState;
// principals.ts
export interface PrincipalRegistry { authenticate(apiKey: string): Principal | null; get(id: string): Principal | undefined; all(): Principal[] }
export function loadPrincipals(path: string, env: Record<string, string | undefined>): PrincipalRegistry;
export function canWriteGraph(p: Principal, g: { id: string; scope: string[] }): boolean;
export function canReview(p: Principal, g: { owner: string }): boolean;
export function hasRole(p: Principal, role: "steward" | "importer"): boolean;
export function familyAllowed(p: Pick<Principal, "evidence_families">, f: EvidenceFamily): boolean;
// errors.ts
export type ErrorCode = "unauthorized" | "forbidden" | "not_found" | "invalid_argument" | "limit_exceeded" | "invalid_state" | "validation_failed" | "conflict";
export class KanopaiError extends Error { readonly code: ErrorCode; readonly details?: unknown; constructor(code: ErrorCode, message: string, details?: unknown) }
```

- **Tests**: table tests for every row of 6.3 and 6.4, the priority order, one-level drop, floor cap, `last_confirmed_level`, overruled evidence; id determinism and prefixes; glob rights.
- **Acceptance**: 100% branch coverage of `meta.ts`; no I/O.

### M2 — ontology (`server/src/ontology/`, `catalog/`)

- **Responsibility**: YAML grammar and loader; catalog; local item validation; endpoint checks; fingerprint and content hash; completeness evaluator and Cypher; the three catalog files.
- **Depends on**: M1.
- **Interface**:

```ts
export interface Ontology { name: string; version: string; description: string; status: "published" | "deprecated";
  graph: { scope_anchor_types: AnchorType[]; cardinality: "single" | "one_per_scope" | "many"; id_pattern: string;
           default_owner: "submitter_team" | "role:steward"; always_review: boolean };
  node_types: Record<string, NodeTypeDef>; link_types: Record<string, LinkTypeDef>; constraints: Constraint[] }
export interface Catalog {
  list(): Ontology[]; get(name: string, version?: string): Ontology;      // throws KanopaiError not_found
  parseRef(ref: string): { name: string; version: string };              // "technical@1.0.0"
  isResolvable(f: EvidenceFamily): boolean;
  typeResolves(ontology: string, nodeType: string, f: EvidenceFamily): boolean;
  source(name: string, version: string): string }                        // raw YAML
export function loadCatalog(dir: string): Catalog;
export function parseOntology(yamlText: string, file: string): Ontology;
export function validateItem(item: DeltaItem, o: Ontology, graphId: string, index: number,
  evidenceCatalog: Record<string, EvidenceSpec>): ValidationError[];
export function linkClass(o: Ontology, linkType: string): RelationClass;
export function checkEndpoint(o: Ontology, linkType: string, end: "source" | "target",
  ep: { ontology: string; type: string; graph_id: string }, submittingGraph: string): ValidationError | null;
export function fingerprintOf(o: Ontology, item: UpsertNodeItem): string;
export function contentHashOf(item: UpsertNodeItem | UpsertLinkItem, evidenceIds: string[]): string;
export class CompletenessEvaluator {
  constructor(o: Ontology, graphId: string, fullReplace: boolean);
  observe(item: DeltaItem, id: string, endpoints?: { source_id: string; target_id: string }): void;
  finish(probe: (constraintId: string, nodeIds: string[]) => Promise<Set<string>>): Promise<CompletenessResult[]> }
export function completenessCypher(c: Constraint, graphId: string): { query: string; params: Record<string, unknown> };
```

- **Tests**: the three catalog files load; every grammar error has a precise message; strict vs free attributes; `unresolved_anchor` injection; `<<:` merge; fingerprint ignores volatile fields; completeness on fixtures.
- **Acceptance**: `technical/1.0.0.yaml` covers every value of CodeGraph's `NODE_KINDS` and `EDGE_KINDS` (a test reads the lists from a fixture copied from CodeGraph's `types.d.ts`).

### M3 — store (`server/src/store/`, `server/test/`)

- **Responsibility**: Neo4j drivers, schema, reader user, every write used by apply, every lookup used by instruction, submission records, hub seq; integration-test harness.
- **Depends on**: M1.
- **Interface**:

```ts
export interface Store { writer: Driver; reader: Driver; close(): Promise<void> }
export function connect(c: { uri: string; user: string; password: string; readerUser: string; readerPassword: string; retries?: number }): Promise<Store>;
export function ensureSchema(s: Store): Promise<{ relUniqueness: boolean }>;
export function ensureReaderUser(s: Store, user: string, password: string): Promise<"created" | "exists" | "unsupported">;
export interface ExistingElement { id: string; kind: "node" | "link"; graph_id: string; ontology: string; type: string;
  hash: string; fingerprint: string | null; status: Status; confidence: Confidence; retired: boolean; origin_principal: string;
  last_confirmed_level: Confidence | null; evidence: { id: string; family: EvidenceFamily; polarity: "supports" | "contradicts"; overruled: boolean }[];
  contradicted_by_link: boolean; fragile_dependency: boolean; partial_floor: boolean }
export function lookupElements(s: Store, ids: string[]): Promise<Map<string, ExistingElement>>;   // ≤ 5000
export function streamScopeIds(s: Store, graphId: string, scope: "graph" | string[], graphScope: string[]):
  AsyncIterable<{ id: string; kind: "node" | "link"; origin_principal: string }>;
export interface ImpactedLink { id: string; graph_id: string; link_type: string; class: RelationClass; source_id: string;
  target_id: string; link_state: LinkState }
export function findImpactedLinks(s: Store, endpointIds: string[], excludeSubmissionIds: Set<string>): Promise<ImpactedLink[]>;
export function findEvidenceTargeting(s: Store, elementIds: string[]): Promise<{ evidence_id: string; target_element_id: string; holder_ids: string[] }[]>;
export function loadStateInputs(s: Store, ids: string[]): Promise<Map<string, ExistingElement>>;
export function getGraph(s: Store, id: string): Promise<GraphRecord | null>;
export function upsertGraph(s: Store, g: GraphRecord): Promise<void>;
export function writeEvidence(s: Store, rows: EvidenceRow[]): Promise<void>;            // ≤ 2000 per call
export function writeNodes(s: Store, rows: NodeRow[]): Promise<void>;
export function writeLinks(s: Store, cls: RelationClass, rows: LinkRow[]): Promise<void>;
export function retire(s: Store, rows: { id: string; submission_id: string; at: string }[]): Promise<void>;
export function setStates(s: Store, rows: { id: string; confidence: Confidence; status: Status; link_state?: LinkState;
  link_state_cause?: string; last_confirmed_level: Confidence | null; evidence_ids_add?: string[] }[]): Promise<void>;
export function updateEvidence(s: Store, rows: { id: string; family: EvidenceFamily; resolution: string; overruled_by?: string }[]): Promise<void>;
export function writeEvents(s: Store, rows: EventRow[]): Promise<void>;
export function saveSubmission(s: Store, r: SubmissionRecord): Promise<void>;
export function getSubmission(s: Store, id: string): Promise<SubmissionRecord | null>;
export function listSubmissions(s: Store, f: { graph_id?: string; impacting_graph?: string; status?: string; since?: string; after?: string; limit: number }): Promise<SubmissionRecord[]>;
export function hubSeq(s: Store): Promise<number>;
export function bumpHubSeq(s: Store): Promise<number>;
// rows.ts exports NodeRow, LinkRow, EvidenceRow, EventRow, GraphRecord, SubmissionRecord (property maps of section 2)
// test/neo4j.ts
export function testStore(): Promise<Store>;  export function resetDb(s: Store): Promise<void>;
```

- **Tests**: integration only (real Neo4j): schema idempotent; MERGE idempotence; tombstone keeps incoming relationships; streaming 100k scope ids under 50 MB of heap; reader user works.
- **Acceptance**: writes 600k synthetic elements in under 10 minutes on the compose VM (measured, recorded).

### M4 — submission (`server/src/submission/`)

- **Responsibility**: staging, three-pass instruction, diff, auto-approval, review, apply, queue, resume, proposals.
- **Depends on**: M1, M2, M3.
- **Interface**:

```ts
export interface SubmissionService {
  open(p: Principal, h: SubmissionHeader): Promise<{ submission_id: string }>;
  append(p: Principal, id: string, seq: number, items: DeltaItem[]): Promise<{ accepted: number; errors: ValidationError[]; error_count: number }>;
  close(p: Principal, id: string): Promise<SubmissionSummary>;
  submit(p: Principal, h: SubmissionHeader, items: DeltaItem[]): Promise<SubmissionSummary>;
  get(id: string): Promise<SubmissionSummary & { diff?: GraphDiff }>;
  impacts(id: string, cursor?: string, limit?: number): Promise<Page<Impact>>;
  errors(id: string, cursor?: string, limit?: number): Promise<Page<ValidationError>>;
  list(f: { graph_id?: string; impacting_graph?: string; status?: string; since?: string; cursor?: string; limit?: number }): Promise<Page<SubmissionSummary>>;
  review(p: Principal, id: string, decision: "approve" | "reject", comment: string): Promise<SubmissionSummary>;
  propose(p: Principal, input: ProposalInput): Promise<{ proposal_id: string; submission_id: string }>;
  decideProposal(p: Principal, input: DecisionInput): Promise<{ decision_id: string; submission_id: string }>;
  resume(): Promise<void>;
  idle(): Promise<void>;           // resolves when the queue is empty (tests, CLI)
}
export function createSubmissionService(d: { store: Store; catalog: Catalog; principals: PrincipalRegistry; dataDir: string;
  now?: () => Date; batchSize?: number /* 2000 */; lookupBatch?: number /* 5000 */ }): SubmissionService;
```

- **Tests**: unit (diff assembly, review rule, re-instruction comparison) with a fake store; integration covering the whole reindex scenario of VISION 10 on a fixture: a test-only ontology `fixture_functional` (in `server/test/catalog/`) whose rule nodes have `implements` links to a technical fixture graph. Re-submitting the technical graph with one symbol unchanged, one with a changed signature, and one removed must give `intact`, `derived` (rule → `to_confirm`) and `orphaned` (link → `gap`), with review required and no element deleted; plus concurrency (two submissions, the second re-instructed), anchors always reviewed, `invalid` on an unknown type, and resume after a simulated crash mid-apply.
- **Acceptance**: the VISION 10 reindex scenario passes end to end; peak heap under 400 MB for a 600k synthetic submission.

### M5 — read (`server/src/read/`, `docs/READ-LAYER.md`)

- **Responsibility**: every bounded read operation as Cypher on the reader driver; views; read-layer documentation.
- **Depends on**: M1, M2 (catalog, `completenessCypher`), M3 (driver type only).
- **Interface**:

```ts
export interface ReadApi {
  catalog(): CatalogView; ontology(name: string, version?: string): OntologyView;
  listGraphs(a: { anchor_id?: string; ontology?: string; cursor?: string; limit?: number }): Promise<Page<GraphView>>;
  getGraph(id: string): Promise<GraphView & { counts: GraphCounts }>;
  anchorNeighbourhood(a: { anchor_id: string; classes?: RelationClass[]; direction?: "in" | "out" | "both"; graphs?: string[]; cursor?: string; limit?: number }): Promise<AnchorNeighbourhood>;
  traverse(a: { start_id: string; classes: RelationClass[]; direction: "in" | "out" | "both"; depth: number; graphs?: string[]; limit?: number }): Promise<Traversal>;
  findElements(a: { graph_id: string; type?: string; status?: Status; confidence?: Confidence; label_contains?: string; cursor?: string; limit?: number }): Promise<Page<ElementView>>;
  getElement(id: string): Promise<ElementView>;
  getEvidence(elementId: string): Promise<{ supports: EvidenceView[]; contradicts: EvidenceView[]; overruled: EvidenceView[] }>;
  getHistory(elementId: string, cursor?: string, limit?: number): Promise<Page<HistoryEntry>>;
  listGaps(a: { graph_id?: string; anchor_id?: string; statuses?: Status[]; type?: string; cursor?: string; limit?: number }): Promise<GapsResult>;
  completeness(graphId: string): Promise<CompletenessResult[]>;
  searchExisting(a: { anchor_id: string; ontology?: string; type?: string; text?: string; cursor?: string; limit?: number }): Promise<Page<ExistingView>>;
}
export function createReadApi(d: { reader: Driver; catalog: Catalog }): ReadApi;
export const LIMITS: { readonly page: 200; readonly traverseNodes: 500; readonly depth: 4; readonly graphs: 100 };
```

- **Tests**: integration against fixtures written through raw Cypher (no dependency on M4 at test time): bounds enforced (`limit_exceeded`), partition respected (frontier, never entered), retired hidden, pagination stable, all queries run in `READ` mode.
- **Acceptance**: every query of section 6.4 uses an index (checked with `EXPLAIN` in tests: no `AllNodesScan`).

### M6 — mcp and cli (`server/src/mcp/`, `server/src/cli/`, `server/src/main.ts`)

- **Responsibility**: HTTP server, auth, tool registry (zod schemas), error mapping, startup sequence, CLI (`serve`, `seed`, `export`, `import`, `doctor`, `schema`).
- **Depends on**: M1–M5 interfaces.
- **Interface**:

```ts
export function createHttpServer(d: { principals: PrincipalRegistry; read: ReadApi; submissions: SubmissionService; catalog: Catalog; version: string }): import("node:http").Server;
export const TOOL_NAMES: readonly string[];   // exactly the 25 tools of 6.4 and 6.5
export function runCli(argv: string[], env: Record<string, string | undefined>): Promise<number>;
export function exportGraphs(d: { store: Store; read: ReadApi }, sel: { graph?: string; anchor?: string }, out: string): Promise<{ graphs: number; items: number }>;
export function importFile(d: { submissions: SubmissionService; principals: PrincipalRegistry }, file: string, principalId: string, dryRun: boolean): Promise<SubmissionSummary[]>;
```

- **Tests**: unit tests of tool schemas and error mapping (fakes); integration: SDK client over real HTTP (401 without a key, `forbidden` on write, a full `submit` → `get_submission`), export → reset → import round trip with identical ids, and `seed` idempotent.
- **Acceptance**: `tools/list` returns the 25 tools with descriptions an agent can act on.

### M7 — producer, compose, smoke (`producers/codegraph/`, `compose/`, `scripts/smoke.ts`, `README.md`)

- **Responsibility**: CodeGraph adapter, Containerfiles, compose, config files, smoke test, README run/test/connect sections.
- **Depends on**: M1 types (type-only), the MCP tool contract of section 6.
- **Interface**:

```ts
export interface AdapterConfig { app: string; codebase: string; workdir: string; keyStrategy: "symbolic" | "codegraph_id";
  lowConfidenceThreshold: number; reuseIndex: boolean; mcpUrl: string; apiKey: string; chunkSize: number /* 5000 */ }
export function prepareWorkdir(c: AdapterConfig): Promise<void>;                     // rsync
export function runCodegraph(c: AdapterConfig): Promise<void>;                       // init or index
export interface CodegraphIndex { meta: { version: string; schema: number; extraction: string; snapshot: string; coverage: "complete" | "partial"; errored_files: string[] };
  close(): void }
export function openIndex(dbPath: string, scratchPath: string, strategy: AdapterConfig["keyStrategy"]): CodegraphIndex;  // checks schema, builds k
export function buildHeader(idx: CodegraphIndex, c: AdapterConfig): SubmissionHeader;
export function items(idx: CodegraphIndex, c: AdapterConfig): Generator<DeltaItem>;   // files, nodes, gap nodes, links, gap links
export function submitStream(client: McpCallClient, h: SubmissionHeader, it: Iterable<DeltaItem>, chunk: number): Promise<SubmissionSummary>;
export interface McpCallClient { call<T>(tool: string, args: Record<string, unknown>): Promise<T> }
export function createClient(url: string, apiKey: string): Promise<McpCallClient>;
```

- **Tests**: unit tests on a small SQLite fixture built in the test (same schema 9 DDL): key collisions (overloads, anonymous), edge grouping, inference vs tool, gap mapping, refusal of schema ≠ 9; a constant-memory check streaming the real pilot DB when `PILOT_DB` is set.
- **Acceptance**: `podman-compose up` ends with the producer log `applied` and the smoke test green.

---

## 12. Test strategy

- **Unit** (`*.test.ts`, Vitest project `unit`): pure modules (M1, M2, diff/review logic of M4, M6 schemas, M7 mapping). Run in under 30 s with no external dependency.
- **Integration** (`*.itest.ts`, project `integration`, `fileParallelism: false`): a Vitest `globalSetup` (M3, `server/test/neo4j-global-setup.ts`) uses `NEO4J_TEST_URI` if set; otherwise it runs `podman run -d --rm --name kanopai-test-neo4j -p 17687:7687 -e NEO4J_AUTH=neo4j/test-password-1 neo4j:5.26.10-community`, waits for Bolt, and stops the container in teardown. Each file calls `resetDb()` (`MATCH (n) CALL { WITH n DETACH DELETE n } IN TRANSACTIONS` + `ensureSchema`). If podman is not available, the run **fails** with an explicit message and is never skipped.
- **End-to-end smoke** (`scripts/smoke.ts`, `pnpm smoke`): MCP client with the reader key against the running compose. It waits for the `technical/pilot` submission to reach `applied`, then asserts: `get_catalog` lists 3 ontologies; `anchor_neighbourhood(application:pilot)` returns the graph in scope; `find_elements(type=class, limit=5)` returns 5 elements with `confidence = asserted`; `traverse(depends_on, depth 2)` from a method returns ≥ 1 link; `list_gaps(graph)` returns `unresolved_reference` gaps and the 3 errored files; `get_evidence` returns the `tool` run evidence; `get_history` returns the creation entry; a Bolt query as `kanopai_reader` counts > 100k nodes. Exit code ≠ 0 on any failure.
- **`pnpm test`** = unit + integration. `pnpm test:unit` exists for fast loops. The smoke test is separate because it needs the compose and pilot.

---

## 13. Risks, open points, decisions

### Risks

| Risk | Mitigation |
|---|---|
| Neo4j apply time for 614k elements in the VM | Batches of 2000, `MERGE` on unique ids, fast path for new graphs; measured by M3 and the smoke run |
| Relationship uniqueness constraint unavailable in the pinned Community version | Fallback to a range index; ids are deterministic and every write is a `MERGE` |
| CodeGraph 1.6.2 schema differs from 1.6.0 | Adapter refuses schema ≠ 9; fallback build arg `CODEGRAPH_VERSION=1.6.0` |
| podman-compose `depends_on: service_healthy` support | The producer polls `/health` itself; the server retries Neo4j |
| Node type stripping edge cases | `erasableSyntaxOnly` in tsc; fallback is a `tsc` emit step (cheap to add) |
| Tombstones grow on churn | Only changed elements produce tombstones; a garbage-collection command for tombstones with no inbound cross-graph link is deferred |
| One kernel process per hub | Documented; enough for the MVP |

### Open points

- The natural-key measurement (D08) decides the default `KEY_STRATEGY`.
- Whether 0.6 is the right low-confidence threshold (D09): to recalibrate once the pilot diff is reviewed.
- Read-only read layer by convention (VISION 14): proxy or Enterprise later.

### Decisions

D01–D22, also returned in the structured output.

- **D01** Deterministic element ids `hash(graph_id, natural_key)`.
- **D02** Tombstones, never physical deletion.
- **D03** Single in-process FIFO for instruction and apply; plan files on disk; idempotent apply.
- **D04** `Submission` and `Event` are model labels, not underscore-prefixed.
- **D05** Evidence referenced by `evidence_ids` arrays; one shared evidence per tool run.
- **D06** Unchanged elements are not rewritten on re-submission.
- **D07** No per-element "created" event.
- **D08** Symbolic natural key preferred.
- **D09** Heuristic, fuzzy and low-confidence edges get `inference`.
- **D10** Mapping of `extends`, `decorates`, `overrides`, `exports`.
- **D11** One-hop propagation; floor cap = `asserted`.
- **D12** `contract` and `document` accepted as declared until an ontology resolves them.
- **D13** Family verification by principal.
- **D14** Evidence-only submissions open to any principal.
- **D15** Breaks also include evidence that stops resolving, and removal of other contributors' elements.
- **D16** Anchors seeded at startup and approved by the steward through the pipeline.
- **D17** Unresolved references grouped by name.
- **D18** Read layer read-only by convention, with MCP reads on the reader account and `kanopai doctor`.
- **D19** Stateless MCP transport.
- **D20** CodeGraph pinned to 1.6.2 with a schema guard.
- **D21** Codebase copied to a volume before indexing.
- **D22** No build step (Node type stripping), Biome.
