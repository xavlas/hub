# KanopAI MVP — technical design (candidate "scale and ingestion first")

Status: candidate, to be judged. Contract: `VISION.md`; decisions already taken: `docs/MVP-BRIEF.md`.
Tie-breaker used throughout: a ~600k-element submission (pilot) must stage, be instructed, diffed and applied inside a 5 CPU / 3.7 GB podman VM, and every MCP read must stay bounded on a multi-million-element hub.

Measured inputs that drive the sizing (pilot index, CodeGraph 1.6.0, read with `sqlite3 -readonly`):

| Fact | Value | Consequence |
|---|---|---|
| `nodes` | 120,826 (7,216 `file`, 29,719 `import`, 60,418 `method`) | ~121k technical nodes |
| `edges` rows | 504,001 | but only **339,524 distinct `(source, target, kind)`**: rows differ only by call site (`line`, `col`) |
| `unresolved_refs` rows | 299,485 | **29,318 distinct `(reference_kind, reference_name)`**, **125,095 distinct `(from_node_id, reference_name, reference_kind)`** |
| `(kind, qualified_name, file_path)` | not unique: 2,909 groups / 7,482 rows (overloads, `<anonymous>`) | compound natural key needs a disambiguator |
| CodeGraph id | `generateNodeId(filePath, kind, name, line)` = `kind:` + sha256(`file:kind:name:line`)[0..32] (`dist/extraction/tree-sitter-helpers.js`) | the id **contains the start line**: it changes on any line shift above the symbol |
| `edges.provenance = 'heuristic'` | 500 (`calls`, `metadata.synthesizedBy = cpp-override`) | weak evidence |
| `metadata.confidence` | 0.3 (fuzzy) … 0.95; 31k edges ≤ 0.5 | weak evidence |
| files without a `file` node | 76 | create the `file` node from `files` |

After aggregation (section 8) the pilot submission is **~150k nodes + ~465k links ≈ 615k elements**. Every number below is sized for that.

---

## 1. Repository layout and tooling

```
kanopai-hub/
├── package.json              # root, private, scripts only, "packageManager": "pnpm@<pinned 10.x>"
├── pnpm-workspace.yaml       # packages: [packages/*, server, producers/*]
├── pnpm-lock.yaml
├── tsconfig.base.json        # strict, ES2023, module/moduleResolution NodeNext, verbatimModuleSyntax
├── eslint.config.js          # flat config, typescript-eslint strictTypeChecked, no-floating-promises
├── vitest.workspace.ts       # projects: unit, integration
├── packages/contracts/       # @kanopai/contracts — shared types, zod schemas, limits (M1)
├── server/                   # @kanopai/server — kernel, MCP, CLI, read-layer docs
│   ├── src/{catalog,store,meta,submission,query,mcp,auth,cli,jobs,smoke}/
│   └── test/{unit,integration,harness}/
├── catalog/{anchors,technical,governance}/1.0.0.yaml
├── producers/codegraph/      # @kanopai/producer-codegraph (M7)
├── compose/                  # podman-compose.yml, Containerfile.*, principals.demo.yaml, .env.example, smoke.sh
├── docs/                     # DESIGN.md, DECISIONS.md (fr), READ-LAYER.md, measurements/
└── codebasetest/             # git-ignored, never committed
```

- **pnpm workspace**: yes. Three packages, each `"type": "module"`, built with `tsc -b` (project references). No bundler. `server` and `producer-codegraph` depend on `@kanopai/contracts` via `workspace:*`.
- **Node 24 LTS**, pinned in `.node-version` / `mise.toml` (`node = "24"`) and `engines.node: ">=24 <25"`. The producer also runs on Node 24 (CodeGraph 1.6.0 declares `>=20 <25`; Node 24 ships `node:sqlite` which both CodeGraph and the adapter use).
- **Runtime deps** (exact versions, declared once by M1): `neo4j-driver@5.x`, `@modelcontextprotocol/sdk@1.x`, `zod@3.x` (the SDK peer), `yaml@2.x`, `commander@14.x`. UUIDv7 is a 20-line local function (no dependency).
- **Dev deps**: `typescript@5.x`, `vitest@3.x`, `eslint@9.x`, `typescript-eslint@8.x`, `@types/node@24`.
- **Root scripts**:
  - `pnpm build` = `tsc -b packages/contracts server producers/codegraph`
  - `pnpm lint` = `eslint . && tsc -b --noEmit`
  - `pnpm test` = `vitest run --project unit --project integration` (section 12)
  - `pnpm test:unit`, `pnpm test:integration`, `pnpm smoke` (runs `server/dist/smoke/run.js` against `KANOPAI_URL`).
- **Images**: `compose/Containerfile.server` and `compose/Containerfile.producer-codegraph`, both multi-stage from `docker.io/library/node:24-bookworm-slim` (pinned by tag + digest). Build stage: `corepack enable && pnpm install --frozen-lockfile && pnpm build && pnpm --filter <pkg> deploy --prod /out`. Runtime stage copies `/out` and `catalog/`. `podman-compose` builds them with `build: { context: .., dockerfile: compose/Containerfile.server }`. `.containerignore` excludes `codebasetest/`, `node_modules/`, `.git/`, `**/.codegraph/`: the codebase is mounted at run time, never copied into an image.

---

## 2. Neo4j physical schema

The physical schema **is** the logical model. Names below are the names of VISION chapters 4 and 6. Everything internal starts with `_` (labels `:_Submission`, `:_Staged`, `:_Chunk`, `:_Event`, `:_Meta`; property `_fingerprint`), and the read-layer doc says "ignore anything that starts with `_`".

### 2.1 Labels and relationship types

| Logical notion | Neo4j | Notes |
|---|---|---|
| `graph` | `(:Graph)` | partition; never linked by relationships to elements (elements carry `graph_id`) |
| `node` (element) | `(:Node)` | ontology node type in property `node_type`, **not a label** (types are per ontology; labels would collide across ontologies and multiply indexes) |
| `anchor` | `(:Node:Anchor)` | a node of the graph `anchors`; extra `anchor_type`, `anchor_key` |
| retired node kept as link target | `(:Node:Retired)` | only kept when a link of **another** graph still points at it (section 4.5) |
| `link` (element) | relationship whose **type is the relation class**: `CONTAINS`, `PRECEDES`, `DEPENDS_ON`, `IMPLEMENTS`, `CONCERNS`, `DECIDES`, `CONTRADICTS`, `SAME_AS`, `DERIVES_FROM`, `DENOTES` | ontology link type in property `link_type`; these ten are the **only** relationship types in the database |
| `evidence` | `(:Evidence)` | referenced by id from elements (`evidence_ids`), so links can reference them too (a relationship cannot point at a node) |
| ontology (catalog entry) | `(:Ontology)` | written at startup from `catalog/` so the read layer sees the catalog |
| history event | `(:_Event)` | event log, one node per event, `element_id` indexed |
| submission | `(:_Submission)` | state machine, diff summary (JSON string) |
| staged delta | `(:_Staged)`, `(:_Chunk)` | temporary, deleted after apply/reject |
| proposal | `(:Node {node_type:'proposal'})` in graph `governance` | proposals are elements (VISION 7.4), not internal objects |

No bookkeeping relationship exists. Evidence, graph membership and submissions are joined by indexed id properties. This keeps "traversal by class = one native hop" exact: `-[:DEPENDS_ON]->` never meets anything but links.

### 2.2 Properties

Reserved meta-ontology property names (ontology attributes may not use them; the catalog loader rejects a clash). Neo4j cannot store maps, so origin is flattened; lists are primitive arrays; ontology `json` attributes are JSON strings.

`(:Graph)`:
```
graph_id: string (UUIDv7)        name: string (unique, e.g. "technical/pilot")
ontology: string                 ontology_version: string (semver)
owner_team: string               contributors: string[] (principal ids)
scope_anchor_ids: string[]       scope_anchor_keys: string[] (e.g. ["application:pilot","repository:pilot"])
scope_global: boolean            version: integer (incremented per applied submission)
version_at: datetime             perimeter_covers: string   perimeter_excludes: string[]   perimeter_depth: string
coverage: "complete"|"partial"   state: "live"|"applying"   applying_submission_id: string|null
created_at: datetime             created_submission_id: string
```

`(:Node)` (every node, all graphs):
```
element_id: string (UUIDv7, kernel-attributed)   graph_id: string        natural_key: string
node_type: string                label: string            anchor_refs: string[] (anchor element_ids)
anchor_ids: string[]             # effective anchors = anchor_refs, else graph scope (denormalised, for replace_scope)
evidence_ids: string[]           confidence: "hypothesis"|"asserted"|"confirmed"
status: "gap"|"contradiction"|"to_confirm"|"asserted"|"hypothesis"
declared_gap: boolean            gap_reason: string|null      gap_detail: string|null
confirmation_level: string|null  # confidence when human evidence was last attached
fragile: boolean                 # relies on a derived/orphaned link or a partially covered graph
contradicted: boolean            # contrary evidence or incoming CONTRADICTS
origin_submission_id, origin_principal, origin_team, origin_tool, origin_on_behalf_of: string
origin_at: datetime              origin_graph_version: integer
created_submission_id: string    created_at: datetime
lifecycle: "live"|"retired"      retired_at: datetime|null    retired_submission_id: string|null
_fingerprint: string             # sha1 of non-volatile attributes + evidence keys (internal, diff only)
_form: string                    # sha1 of the ontology "form_attributes" (internal, intact/derived)
<ontology attributes>            # e.g. qualified_name, file_path, start_line, signature …
```
`(:Node:Anchor)` adds `anchor_type` (`application|repository|external_system|project|workshop|team`) and `anchor_key` (= its natural key, `<anchor_type>:<slug>`).

Relationship (every link):
```
element_id, graph_id, natural_key, link_type: string
relation_class: string (redundant with type, kept for uniform projections)
evidence_ids, confidence, status, declared_gap, gap_reason, gap_detail, confirmation_level, fragile, contradicted
origin_*, created_submission_id, created_at, _fingerprint
link_state: "intact"|"derived"|"orphaned"            # meaningful for cross-graph links, "intact" otherwise
link_state_since: datetime|null   link_state_reason: string|null
cross_graph_source: string|null   # = source node graph_id when it differs from link graph_id, else null
cross_graph_target: string|null   # = target node graph_id when it differs, else null (nulls are not indexed)
<ontology attributes>             # e.g. occurrences, sites, cg_confidence
```

`(:Evidence)`:
```
evidence_id: string (UUIDv7)     submission_id: string    graph_id: string (graph of the submission)
family: EvidenceFamily (effective, after resolution)    declared_family: EvidenceFamily
stance: "supports"|"contradicts"  designates_kind: "element"|"symbol"|"file"|"tool_run"|"document"|"session"|"free"
designates: string (canonical JSON of the designation)  citation: string|null (e.g. "line 42", never identity)
resolution: "resolved"|"demoted"|"not_required"|"accepted_as_declared"
resolved_element_id: string|null  excerpt: string|null  note: string|null
origin_principal, origin_team, origin_tool, origin_on_behalf_of: string   created_at: datetime
shared: boolean                   # true = one evidence cited by many elements (tool runs)
```

`(:_Event)`:
```
event_id, at, kind: "created_bulk"|"updated"|"status_changed"|"evidence_added"|"link_state_changed"|"retired"|"revived"|"submission_state"|"notification"
graph_id, element_id|null, element_kind|null, submission_id|null, principal
before: string|null (JSON)  after: string|null (JSON)  reason: string
target_team: string|null    # notifications ("what moved in your graph")
```

`(:_Submission)`: `submission_id, graph_name, graph_id|null, state, principal, on_behalf_of, team, tool, tool_version, ontology, ontology_version, scope_anchor_keys[], replace_scope[], base_version, chunks, element_count, opened_at, sealed_at, instructed_at, decided_at, decided_by, decision_reason, diff (JSON string ≤ 256 KB), diff_hash, auto_approvable, auto_reasons[], apply_phase, apply_cursor, error`.

`(:_Staged)`: `submission_id, ord (int), element_kind, natural_key, op ("upsert"|"remove"), node_type|link_type, relation_class, payload (JSON string), payload_hash, element_id (assigned at staging if new), live_element_id, from_nk, to_nk, from_element_id, to_element_id, from_graph_id, to_graph_id, change ("added"|"updated"|"unchanged"|"removed"), status_before, status_after, confidence_after, sk1, sk2, sk3, errors (JSON)|null`.

### 2.3 Constraints and indexes (bootstrap, idempotent)

Neo4j 5.26 LTS Community. All statements use `IF NOT EXISTS` and are applied by `store.bootstrapSchema()` at server start, then `CALL db.awaitIndexes(300)`.

```cypher
// partitions and elements
CREATE CONSTRAINT graph_id_unique   IF NOT EXISTS FOR (g:Graph) REQUIRE g.graph_id IS UNIQUE;
CREATE CONSTRAINT graph_name_unique IF NOT EXISTS FOR (g:Graph) REQUIRE g.name IS UNIQUE;
CREATE CONSTRAINT node_id_unique    IF NOT EXISTS FOR (n:Node) REQUIRE n.element_id IS UNIQUE;
CREATE CONSTRAINT node_nk_unique    IF NOT EXISTS FOR (n:Node) REQUIRE (n.graph_id, n.natural_key) IS UNIQUE;
CREATE CONSTRAINT anchor_key_unique IF NOT EXISTS FOR (a:Anchor) REQUIRE a.anchor_key IS UNIQUE;
CREATE CONSTRAINT evidence_id_unique IF NOT EXISTS FOR (e:Evidence) REQUIRE e.evidence_id IS UNIQUE;
CREATE CONSTRAINT ontology_unique   IF NOT EXISTS FOR (o:Ontology) REQUIRE (o.name, o.version) IS UNIQUE;

CREATE INDEX node_type_page   IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.node_type, n.natural_key); // ordered paging
CREATE INDEX node_status      IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.status);
CREATE INDEX node_lifecycle   IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.lifecycle);
CREATE INDEX anchor_type      IF NOT EXISTS FOR (a:Anchor) ON (a.anchor_type);
CREATE FULLTEXT INDEX node_search IF NOT EXISTS FOR (n:Node) ON EACH [n.label, n.natural_key];
CREATE INDEX evidence_sub     IF NOT EXISTS FOR (e:Evidence) ON (e.submission_id);
CREATE INDEX evidence_target  IF NOT EXISTS FOR (e:Evidence) ON (e.resolved_element_id);

// internal
CREATE CONSTRAINT submission_id IF NOT EXISTS FOR (s:_Submission) REQUIRE s.submission_id IS UNIQUE;
CREATE INDEX submission_graph   IF NOT EXISTS FOR (s:_Submission) ON (s.graph_name, s.state);
CREATE CONSTRAINT event_id      IF NOT EXISTS FOR (e:_Event) REQUIRE e.event_id IS UNIQUE;
CREATE INDEX event_element      IF NOT EXISTS FOR (e:_Event) ON (e.element_id, e.at);
CREATE INDEX event_graph        IF NOT EXISTS FOR (e:_Event) ON (e.graph_id, e.at);
CREATE INDEX event_team         IF NOT EXISTS FOR (e:_Event) ON (e.target_team, e.at);
CREATE CONSTRAINT staged_key    IF NOT EXISTS FOR (s:_Staged) REQUIRE (s.submission_id, s.element_kind, s.natural_key) IS UNIQUE;
CREATE INDEX staged_ord         IF NOT EXISTS FOR (s:_Staged) ON (s.submission_id, s.ord);
CREATE INDEX staged_change      IF NOT EXISTS FOR (s:_Staged) ON (s.submission_id, s.change);
CREATE INDEX staged_from        IF NOT EXISTS FOR (s:_Staged) ON (s.submission_id, s.from_nk);
CREATE INDEX staged_to          IF NOT EXISTS FOR (s:_Staged) ON (s.submission_id, s.to_nk);
CREATE INDEX staged_sk1         IF NOT EXISTS FOR (s:_Staged) ON (s.submission_id, s.sk1);
CREATE INDEX staged_sk2         IF NOT EXISTS FOR (s:_Staged) ON (s.submission_id, s.sk2);
CREATE INDEX staged_sk3         IF NOT EXISTS FOR (s:_Staged) ON (s.submission_id, s.sk3);
CREATE CONSTRAINT chunk_key     IF NOT EXISTS FOR (c:_Chunk) REQUIRE (c.submission_id, c.seq) IS UNIQUE;
```

Generated for each of the ten types `T` (`t` = lower-case):

```cypher
CREATE CONSTRAINT rel_<t>_id IF NOT EXISTS FOR ()-[r:T]-() REQUIRE r.element_id IS UNIQUE;
CREATE INDEX rel_<t>_nk     IF NOT EXISTS FOR ()-[r:T]-() ON (r.graph_id, r.natural_key);
CREATE INDEX rel_<t>_type   IF NOT EXISTS FOR ()-[r:T]-() ON (r.graph_id, r.link_type);
CREATE INDEX rel_<t>_status IF NOT EXISTS FOR ()-[r:T]-() ON (r.graph_id, r.status);
CREATE INDEX rel_<t>_xsrc   IF NOT EXISTS FOR ()-[r:T]-() ON (r.cross_graph_source);
CREATE INDEX rel_<t>_xtgt   IF NOT EXISTS FOR ()-[r:T]-() ON (r.cross_graph_target);
```

If relationship uniqueness constraints turn out to be refused by the pinned Community build, the bootstrap falls back to a range index on `r.element_id` and the uniqueness is guaranteed by the kernel (single writer, section 5.9); the fallback is logged and recorded in `docs/DECISIONS.md`.

### 2.4 Size budget (pilot, measured counts, estimated bytes)

| Item | Count | Estimate on disk |
|---|---|---|
| `:Node` | ~150k | ~120 MB (records + ~25 props each, docstrings capped at 4 KB) |
| relationships | ~465k | ~280 MB (records + ~20 props, `sites` capped at 8) |
| indexes (nodes + 10 × rel) | | ~250 MB (link natural keys average ~150 B) |
| `:Evidence` | 2 per CodeGraph run | negligible |
| `:_Staged` during a submission | ~615k | ~250 MB, deleted after apply |
| total peak | | ~0.9–1.2 GB on the `neo4j-data` volume |

The page cache (768 MB) is smaller than the peak store: bulk phases are sequential scans by index ranges, which tolerate that; interactive reads touch small neighbourhoods.

### 2.5 Element addresses and identifiers

- `element_id`: UUIDv7 attributed by the kernel at staging time for new elements (time-ordered → B-tree-friendly inserts), kept for updated elements.
- **Address** (VISION 4.2): `{ graph: "<graph name>", element_id }`, printed `kp://<graph name>/<element_id>`. A natural-key address `{ graph, natural_key }` is accepted everywhere as input and resolved by the `node_nk_unique` index.
- `natural_key`: opaque string, producer-owned, unique per graph and element kind. Link default: `<link_type>|<from natural key or address>|<to natural key or address>` (computed by the kernel when the producer omits it).
- Anchor key: `<anchor_type>:<slug>`, slug `^[a-z0-9][a-z0-9._-]{0,62}$`.

---

## 3. Ontology YAML format

### 3.1 Grammar

One file per ontology and version: `catalog/<name>/<semver>.yaml`. Loaded at startup, validated, written as `(:Ontology {name, version, yaml, sha256})`, exposed by `get_catalog` / `get_ontology`.

```yaml
ontology: <name>                 # ^[a-z][a-z0-9_]*$, unique in the catalog
version: <semver>                # MAJOR = breaking (graphs must migrate/re-submit); MINOR = additive enrichment; PATCH = docs
meta_ontology: 1                 # version of the kernel meta-ontology (classes, families, statuses) it targets
description: <text>
supersedes: <semver>|null        # previous version of the same ontology
proposal: <natural key>|null     # governance proposal it comes from (VISION 7.3)
graph:
  cardinality: one_per_anchor | one_global | many   # e.g. technical = one_per_anchor(application)
  scope:
    anchor_types: [<anchor_type>...]     # anchor types a graph scope must contain (graph-level anchoring)
    required: true|false                 # false only for one_global graphs (scope_global = true)
  replace_scope_anchor_types: [<anchor_type>...]   # anchor types allowed in replace_scope
  evidence_carrier: [code|configuration|contract|document]   # families whose evidence resolves against this ontology's nodes
  enrichment: open | closed      # open (default): extra attributes accepted (primitive types, non-reserved names)
attribute_sets: {}               # YAML-anchor holders (as any top-level x_* key); YAML merge keys `<<:` are expanded, then these keys are dropped
type_groups:                     # named sets of node types (may include group:<g>), usable in link endpoints
  <group>: [<node_type>...]
node_types:
  <node_type>:
    description: <text>
    attributes:
      <attr>: { type: string|text|integer|number|boolean|datetime|string_list|integer_list|json|enum,
                values: [..] (enum only), required: bool, volatile: bool, max_length: int }
    label: <attr>                # attribute used as element label (default natural_key)
    anchor_ref: { mode: none|optional|required, anchor_types: [<anchor_type>...], max: int }
    anchor: true|false           # only in the anchors ontology: the node is an anchor of type <node_type>
    form_attributes: [<attr>...] # a change of these makes inbound cross-graph links `derived` (4.5)
    secondary_keys: [[<attr>...], ...]   # ≤ 3; a unique match across a replacement ⇒ `derived`, never `intact`
    gap_allowed: true|false      # the producer may declare this node as a gap
link_types:
  <link_type>:
    description: <text>
    relation_class: contains|precedes|depends_on|implements|concerns|decides|contradicts|same_as|derives_from|denotes
    from: [<endpoint>...]        # <node_type> | group:<group> | <ontology>:<node_type> | <ontology>:group:<group> | anchors:<anchor_type>
    to:   [<endpoint>...]
    attributes: { ... same as node attributes ... }
    gap_allowed: true|false
completeness:                    # fixed vocabulary (VISION 7.1); nothing else is accepted
  - id: <kebab id>
    rule: node_has_link_of_class
    node_type: <node_type>
    relation_class: <class>
    direction: out|in|any
  - id: <kebab id>
    rule: node_has_anchor_ref
    node_type: <node_type>
    anchor_type: <anchor_type>
  - id: <kebab id>
    rule: link_target_resolved_or_gap
    link_type: <link_type>
  - id: <kebab id>
    rule: node_has_attribute
    node_type: <node_type>
    attribute: <attr>
```

Loader rules (all errors abort startup with a precise message): unknown keys refused; names `^[a-z][a-z0-9_]*$`; attribute names must not be reserved (section 2.2); every link type has exactly one valid relation class; every endpoint resolves to a type in this ontology, in another loaded ontology, or in `anchors`; `form_attributes` and `secondary_keys` refer to declared attributes; at most 3 secondary keys; completeness rules only use the four forms and declared types.

Validation at submission time (strict validation, open enrichment): unknown node/link type → error; missing required attribute → error; wrong primitive type → error; extra attribute → accepted if `enrichment: open`, name not reserved, value primitive or primitive list; endpoint type not allowed → error; `anchor_ref.mode: required` without ref → error; a gap declaration on a type with `gap_allowed: false` → error; a link whose endpoint is the link itself is impossible by construction (endpoints are node refs only).

Versioning: a graph pins `ontology_version`. A submission may declare a higher version of the same ontology: it is validated against the new version and, when applied, moves the graph pin (that is the "re-submission" migration of VISION 7.1). A MAJOR bump on a graph with cross-graph inbound links goes through the normal intact/derived/orphaned computation.

### 3.2 `catalog/anchors/1.0.0.yaml`

```yaml
ontology: anchors
version: 1.0.0
meta_ontology: 1
description: Anchor registry. Pivot objects shared by every graph. Every submission is reviewed by a catalog steward.
supersedes: null
proposal: null
graph:
  cardinality: one_global
  scope: { anchor_types: [], required: false }
  replace_scope_anchor_types: []
  evidence_carrier: []
  enrichment: open
type_groups:
  any_anchor: [application, repository, external_system, project, workshop, team]
x_anchor: &anchor { anchor: true, anchor_ref: { mode: none }, gap_allowed: false, secondary_keys: [], label: name }
node_types:
  application:     { <<: *anchor, description: An application of the information system., form_attributes: [name],
                     attributes: { name: { type: string, required: true, max_length: 200 }, aliases: { type: string_list }, description: { type: text } } }
  repository:      { <<: *anchor, description: A source repository., form_attributes: [url], secondary_keys: [[url]],
                     attributes: { name: { type: string, required: true }, url: { type: string }, default_branch: { type: string } } }
  external_system: { <<: *anchor, description: An external system or software package not analysed as code., form_attributes: [name],
                     attributes: { name: { type: string, required: true }, vendor: { type: string } } }
  project:         { <<: *anchor, description: A transformation project or mission., form_attributes: [name],
                     attributes: { name: { type: string, required: true }, starts_on: { type: datetime }, ends_on: { type: datetime } } }
  workshop:        { <<: *anchor, description: A dated workshop session., form_attributes: [held_on],
                     attributes: { name: { type: string, required: true }, held_on: { type: datetime, required: true }, participants: { type: string_list } } }
  team:            { <<: *anchor, description: A team that owns graphs or produces content., form_attributes: [name],
                     attributes: { name: { type: string, required: true } } }
link_types:
  has_repository:            { relation_class: contains, from: [application], to: [repository], attributes: {}, gap_allowed: false, description: The application's code lives in this repository. }
  project_concerns:          { relation_class: concerns, from: [project], to: [application, external_system, repository], attributes: {}, gap_allowed: false, description: The project is about this anchor. }
  project_contains_workshop: { relation_class: contains, from: [project], to: [workshop], attributes: {}, gap_allowed: false, description: The workshop belongs to the project. }
  same_anchor:               { relation_class: same_as, from: [group:any_anchor], to: [group:any_anchor], attributes: { reason: { type: text } }, gap_allowed: false,
                               description: Two anchors designate one object (merge); the older one stays addressable. }
completeness:
  - { id: application-has-repository, rule: node_has_link_of_class, node_type: application, relation_class: contains, direction: out }
  - { id: application-has-name, rule: node_has_attribute, node_type: application, attribute: name }
```

### 3.3 `catalog/technical/1.0.0.yaml` (frozen copy of CodeGraph 1.6.x schema, extraction 25, SQLite schema 9)

```yaml
ontology: technical
version: 1.0.0
meta_ontology: 1
description: >
  One graph per application, produced by CodeGraph (schema 9, extraction 25). Node types are CodeGraph
  NODE_KINDS plus `unresolved_symbol` (gap targets). Link types are CodeGraph EDGE_KINDS. Frozen as is.
supersedes: null
proposal: null
graph:
  cardinality: one_per_anchor
  scope: { anchor_types: [application, repository], required: true }
  replace_scope_anchor_types: [application]
  evidence_carrier: [code]
  enrichment: open
type_groups:
  symbol: [module, class, struct, interface, trait, protocol, function, method, property, field, variable,
           constant, enum, enum_member, type_alias, namespace, parameter, export, route, component, union]
  code_unit: [file, import]
  any_code: [group:symbol, group:code_unit]      # groups may include groups
  target: [group:any_code, unresolved_symbol]
attribute_sets:                                  # YAML anchors, expanded by the loader
  symbol_attrs: &symbol_attrs
    codegraph_id:   { type: string, required: true }
    name:           { type: string, required: true }
    qualified_name: { type: string, required: true }
    file_path:      { type: string, required: true }
    language:       { type: string, required: true }
    start_line:     { type: integer, required: true, volatile: true }
    end_line:       { type: integer, required: true, volatile: true }
    start_column:   { type: integer, volatile: true }
    end_column:     { type: integer, volatile: true }
    docstring:      { type: text, max_length: 4096 }
    signature:      { type: string }
    visibility:     { type: string }
    is_exported:    { type: boolean }
    is_async:       { type: boolean }
    is_static:      { type: boolean }
    is_abstract:    { type: boolean }
    decorators:     { type: string_list }
    type_parameters: { type: string_list }
    return_type:    { type: string }
    key_ordinal:    { type: integer }   # 1..n when (kind, file_path, qualified_name) is shared, else absent
  symbol_type: &symbol_type
    attributes: *symbol_attrs
    label: qualified_name
    anchor_ref: { mode: none }          # anchored at graph level (scope)
    form_attributes: [signature, return_type, visibility, is_static, is_abstract]
    secondary_keys: [[file_path, start_line, start_column], [name, signature, file_path], [codegraph_id]]
    gap_allowed: false
node_types:
  file:
    description: A source file seen by CodeGraph.
    attributes:
      codegraph_id: { type: string }
      file_path:    { type: string, required: true }
      language:     { type: string, required: true }
      size:         { type: integer, volatile: true }
      content_hash: { type: string, volatile: true }
      node_count:   { type: integer, volatile: true }
      generated:    { type: boolean }
      parse_errors: { type: json }
    label: file_path
    anchor_ref: { mode: none }
    form_attributes: [language]
    secondary_keys: [[content_hash]]
    gap_allowed: true                  # files with parse errors may be declared `unsupported_format`
  import:
    <<: *symbol_type
    description: An import statement.
  module:      { <<: *symbol_type, description: A module. }
  class:       { <<: *symbol_type, description: A class. }
  struct:      { <<: *symbol_type, description: A struct. }
  interface:   { <<: *symbol_type, description: An interface. }
  trait:       { <<: *symbol_type, description: A trait. }
  protocol:    { <<: *symbol_type, description: A protocol. }
  function:    { <<: *symbol_type, description: A free function. }
  method:      { <<: *symbol_type, description: A method. }
  property:    { <<: *symbol_type, description: A property. }
  field:       { <<: *symbol_type, description: A field. }
  variable:    { <<: *symbol_type, description: A variable. }
  constant:    { <<: *symbol_type, description: A constant. }
  enum:        { <<: *symbol_type, description: An enum. }
  enum_member: { <<: *symbol_type, description: An enum member. }
  type_alias:  { <<: *symbol_type, description: A type alias. }
  namespace:   { <<: *symbol_type, description: A namespace or package. }
  parameter:   { <<: *symbol_type, description: A parameter. }
  export:      { <<: *symbol_type, description: An export statement. }
  route:       { <<: *symbol_type, description: A framework route. }
  component:   { <<: *symbol_type, description: A UI component. }
  union:       { <<: *symbol_type, description: A union. }
  unresolved_symbol:
    description: >
      A name CodeGraph saw but could not resolve (unresolved_refs, status failed). Always a gap.
      One node per (reference_kind, reference_name) per graph.
    attributes:
      reference_name: { type: string, required: true }
      reference_kind: { type: string, required: true }
      languages:      { type: string_list }
      occurrences:    { type: integer, volatile: true }
      candidates:     { type: string_list }
    label: reference_name
    anchor_ref: { mode: none }
    form_attributes: []
    secondary_keys: []
    gap_allowed: true
x_link_attrs: &link_attrs
  occurrences:    { type: integer, required: true, volatile: true }  # number of CodeGraph edge rows aggregated
  sites:          { type: string_list, volatile: true }              # up to 8 "line:col" citations of the source file
  cg_confidence:  { type: number }                                   # max metadata.confidence over aggregated rows
  cg_resolved_by: { type: string }
  cg_provenance:  { type: string }                                   # "heuristic" when any aggregated row is
  ref_name:       { type: string }
  reference_kind: { type: string }                                   # original kind for unresolved links (e.g. function_ref)
link_types:
  contains:     { relation_class: contains,   from: [group:any_code], to: [group:any_code], attributes: *link_attrs, gap_allowed: false, description: Structural containment. }
  calls:        { relation_class: depends_on, from: [group:any_code], to: [group:target], attributes: *link_attrs, gap_allowed: true, description: Call. }
  imports:      { relation_class: depends_on, from: [group:any_code], to: [group:target], attributes: *link_attrs, gap_allowed: true, description: Import. }
  exports:      { relation_class: depends_on, from: [group:any_code], to: [group:target], attributes: *link_attrs, gap_allowed: true, description: Export or re-export. }
  references:   { relation_class: depends_on, from: [group:any_code], to: [group:target], attributes: *link_attrs, gap_allowed: true, description: Value or function reference. }
  type_of:      { relation_class: depends_on, from: [group:any_code], to: [group:target], attributes: *link_attrs, gap_allowed: true, description: Declared type. }
  returns:      { relation_class: depends_on, from: [group:any_code], to: [group:target], attributes: *link_attrs, gap_allowed: true, description: Return type. }
  instantiates: { relation_class: depends_on, from: [group:any_code], to: [group:target], attributes: *link_attrs, gap_allowed: true, description: Instantiation. }
  extends:      { relation_class: depends_on, from: [group:any_code], to: [group:target], attributes: *link_attrs, gap_allowed: true, description: Inheritance (the subtype does not work without its base). }
  decorates:    { relation_class: depends_on, from: [group:any_code], to: [group:target], attributes: *link_attrs, gap_allowed: true, description: "Decorated element -> decorator/annotation (CodeGraph direction)." }
  implements:   { relation_class: implements, from: [group:any_code], to: [group:target], attributes: *link_attrs, gap_allowed: true, description: Realises an interface. }
  overrides:    { relation_class: implements, from: [group:any_code], to: [group:target], attributes: *link_attrs, gap_allowed: true, description: Realises a base declaration. }
completeness:
  - { id: calls-resolved-or-gap,        rule: link_target_resolved_or_gap, link_type: calls }
  - { id: imports-resolved-or-gap,      rule: link_target_resolved_or_gap, link_type: imports }
  - { id: references-resolved-or-gap,   rule: link_target_resolved_or_gap, link_type: references }
  - { id: method-is-contained,          rule: node_has_link_of_class, node_type: method, relation_class: contains, direction: in }
  - { id: class-is-contained,           rule: node_has_link_of_class, node_type: class, relation_class: contains, direction: in }
  - { id: file-has-language,            rule: node_has_attribute, node_type: file, attribute: language }
```

Endpoints are deliberately wide (`group:any_code`): the pilot index shows CodeGraph connecting almost every pair of kinds (e.g. `extends class→method` 870 rows, `calls file→method` 2,328 rows). Narrowing them would reject real CodeGraph output; the ontology is "CodeGraph frozen as is". `link_target_resolved_or_gap` is satisfied when the target is not an `unresolved_symbol`, or the link is a declared gap.

### 3.4 `catalog/governance/1.0.0.yaml`

```yaml
ontology: governance
version: 1.0.0
meta_ontology: 1
description: Proposals of new graph types, their instruction, decisions and production commitments (VISION 7.3, 7.4).
supersedes: null
proposal: null
graph:
  cardinality: one_global
  scope: { anchor_types: [], required: false }
  replace_scope_anchor_types: []
  evidence_carrier: []
  enrichment: open
type_groups: {}
x_gov: &gov { anchor_ref: { mode: none }, secondary_keys: [], gap_allowed: false }
node_types:
  proposal:
    <<: *gov
    description: A request for an ontology that does not exist yet.
    attributes:
      title:             { type: string, required: true }
      why:               { type: text, required: true }
      ontology_name:     { type: string, required: true }
      ontology_draft:    { type: text, required: true }    # YAML in the grammar of 3.1
      anchor_types:      { type: string_list, required: true }
      interfaces:        { type: text }                     # existing graphs and links it would connect to
      filled_by:         { type: string, required: true }   # producer that would fill it
      evidence_families: { type: string_list, required: true }
      state:             { type: enum, values: [open, instructed, approved, rejected, converted_to_enrichment], required: true }
    label: title
    anchor_ref: { mode: optional, anchor_types: [project, team, workshop], max: 5 }
    form_attributes: [ontology_draft]
  instruction_report: { <<: *gov, description: Output of the external instruction skill., label: verdict, form_attributes: [verdict],
    attributes: { verdict: { type: enum, values: [new_graph_type, enrichment_of_existing, insufficient], required: true },
                  summary: { type: text, required: true }, suggested_ontology: { type: string } } }
  decision: { <<: *gov, description: A steward's decision on a proposal., label: outcome, form_attributes: [outcome],
    attributes: { outcome: { type: enum, values: [approved, rejected, converted_to_enrichment], required: true }, reason: { type: text, required: true } } }
  production_commitment: { <<: *gov, description: A producer's commitment to fill the graph type., label: producer, form_attributes: [],
    anchor_ref: { mode: optional, anchor_types: [team], max: 1 },
    attributes: { producer: { type: string, required: true }, team: { type: string, required: true } } }
  ontology_release: { <<: *gov, description: Publication of an ontology version into the catalog., label: ontology, form_attributes: [sha256],
    attributes: { ontology: { type: string, required: true }, version: { type: string, required: true }, sha256: { type: string, required: true } } }
link_types:
  instructs:        { relation_class: concerns,     from: [instruction_report], to: [proposal], attributes: {}, gap_allowed: false, description: Report about a proposal. }
  decides_proposal: { relation_class: decides,      from: [decision], to: [proposal], attributes: {}, gap_allowed: false, description: Decision on a proposal. }
  commits_to:       { relation_class: concerns,     from: [production_commitment], to: [proposal], attributes: {}, gap_allowed: false, description: Commitment to fill. }
  released_from:    { relation_class: derives_from, from: [ontology_release], to: [proposal], attributes: {}, gap_allowed: false, description: Release born from a proposal. }
  proposal_concerns: { relation_class: concerns,    from: [proposal], to: [anchors:application, anchors:external_system, anchors:project], attributes: {}, gap_allowed: false, description: Anchors the proposed graph would attach to. }
completeness:
  - { id: decision-targets-proposal, rule: node_has_link_of_class, node_type: decision, relation_class: decides, direction: out }
```

---

## 4. Meta-ontology engine (`server/src/meta`, pure functions, no I/O)

### 4.1 Evidence model

A submission carries an `evidence` table; elements cite entries by local `key`. One entry may be cited by many elements (`shared: true` when cited more than once). This is the scale lever for tools: a CodeGraph run produces **two** evidence nodes (one `tool`, one `inference`, section 8.5), not 615k. What each element "designates" is the run plus the element's own location attributes (`file_path`, `start_line`, `sites`), which the technical ontology stores on the element; the read model joins them (`get_evidence` returns `{evidence, element_locator}`).

```ts
type Designation =
  | { kind: 'element'; address: ElementAddress }                         // any element of any graph
  | { kind: 'symbol'; application: string; natural_key?: string; file_path?: string; qualified_name?: string } // code
  | { kind: 'file'; application?: string; path: string; section?: string }
  | { kind: 'tool_run'; tool: string; tool_version: string; run_id: string; artifact_sha256?: string; source_revision?: string }
  | { kind: 'document'; uri: string; section?: string }
  | { kind: 'session'; anchor?: string; held_on: string; participants?: string[] }   // workshop / arbitration
  | { kind: 'free'; text: string };
interface EvidenceInput { key: string; family: EvidenceFamily; stance: 'supports' | 'contradicts';
  designates: Designation; citation?: string; excerpt?: string; note?: string }
```

Accumulation: applying a submission **appends** evidence ids to `evidence_ids` (deduplicated); nothing is ever removed from an element's evidence. A reindex therefore adds one id per element per run (~40 B × 615k ≈ 25 MB per reindex): accepted, compaction is a later concern (section 13).

Attaching evidence to an element of **another** graph (e.g. contrary evidence on a link, VISION 5.3) is a submission entry `{ kind: 'evidence_attachment', target: ElementAddress, evidence: [keys] }` routed to the target's graph (section 5.1).

### 4.2 Evidence resolution (VISION 6.2)

```ts
function resolveEvidence(ev: EvidenceInput, lookup: ResolutionResult, ctx: { principalKind: 'person'|'team'|'tool';
  carriers: Set<EvidenceFamily> }): ResolvedEvidence
// ResolutionResult is computed in batch by the submission pipeline (one Cypher round trip per 5000 evidence entries)
```

| Declared family | Rule | Effective family |
|---|---|---|
| `code` | designation (`symbol`, `file`, or `element`) must resolve to a **live** node of a graph whose ontology lists `code` in `evidence_carrier` (today: `technical`), via `natural_key`, `(file_path, qualified_name)` or address | `code` if resolved, else `inference` (`resolution: demoted`) |
| `configuration`, `contract`, `document` | same rule **if** at least one loaded ontology carries the family; otherwise accepted as declared | resolved/declared family, or `inference` |
| `tool` | `designates.kind` must be `tool_run` and the submitting principal must be kind `tool` | `tool`, else `inference` |
| `human` | principal kind `person`/`team`, **or** designation is a `session` whose `anchor` is an existing `workshop` anchor | `human`, else `inference` |
| `inference` | none | `inference` |

### 4.3 Level (VISION 6.3)

```ts
const CAP: Record<EvidenceFamily, Confidence> = { document: 'hypothesis', inference: 'hypothesis', code: 'asserted',
  configuration: 'asserted', contract: 'asserted', tool: 'asserted', human: 'confirmed' };
interface ConfidenceInput { supporting: EvidenceFamily[]; contradicting: EvidenceFamily[];
  fragile: boolean /* relies on derived/orphaned link or partially covered graph */ }
function computeConfidence(i: ConfidenceInput): Confidence {
  let level = max(i.supporting.map(f => CAP[f]), 'hypothesis');  // strongest effective family present
  if (i.contradicting.length > 0) level = down(level);           // one level, floor hypothesis
  if (i.fragile) level = min(level, 'hypothesis');               // "plafonné par ce sol incomplet"
  return level;
}
```
An element without supporting evidence is a validation error (everything is opposable), except a declared gap, which must still cite at least one evidence (the tool run that failed to resolve).

### 4.4 Status (VISION 6.4, priority order)

```ts
interface StatusInput { kind: 'node'|'link'; declaredGap: boolean; linkState?: LinkState;
  contradicted: boolean /* contrary evidence, or incoming CONTRADICTS for nodes */;
  fragile: boolean; confidence: Confidence; confirmationLevel: Confidence | null }
function deriveStatus(i: StatusInput): Status {
  if (i.declaredGap || i.linkState === 'orphaned') return 'gap';
  if (i.contradicted) return 'contradiction';
  if (i.fragile || i.linkState === 'derived' ||
      (i.confirmationLevel && rank(i.confidence) < rank(i.confirmationLevel))) return 'to_confirm';
  if (i.confidence !== 'hypothesis') return 'asserted';
  return 'hypothesis';
}
```
`fragile` for a node = it is the **source** of at least one outgoing link whose `link_state ∈ {derived, orphaned}`, or the source of a link into a graph with `coverage: partial` (one hop only, never transitive: bounded cost, and transitive fragility would make one rename paint the whole call graph `to_confirm`). `confirmation_level` is set to the computed confidence whenever an effective `human` evidence is attached.

### 4.5 Link state after a replacement (intact / derived / orphaned)

Only links that **live in another graph** H and touch a node T of the replaced graph G are classified (links of G are replaced with G). They are found through the indexes `cross_graph_target = G` / `cross_graph_source = G` (null for intra-graph links, so the index only holds cross-graph links).

```
for each live cross-graph link L (in graph H ≠ G) touching T ∈ G:
  S := staged upsert of G with natural_key = T.natural_key
  if S exists:
      state := (S._form == T._form) ? intact : derived            # same identity, form changed => derived
  else:
      C := staged nodes of G with changed='added' and
           (S.derived_from == T.natural_key                       # producer-declared rename
            or exactly one match on secondary key k, for the first k of T's type that matches uniquely)
      if C is a single node N:
           state := derived
           kernel adds in G: (N)-[:DERIVES_FROM {link_type:'kernel_derivation', evidence: kernel tool evidence,
                                                 natural_key:'kernel_derivation|'+N.nk+'|'+T.nk}]->(T)
      else state := orphaned
      T is retired as a tombstone (:Node:Retired, lifecycle='retired'), never deleted while L exists
  L.link_state := state; L is never re-hooked to N (VISION 4.3: "ni raccroché en silence")
  recompute L.status/confidence and its source node's `fragile` → status (4.4); emit events; notify H.owner_team
```
A retired T with no remaining cross-graph link is deleted (DETACH DELETE) and survives only in the event log, which is what keeps tombstones bounded on a reindex that drops 20k symbols. If a natural key reappears in a later submission, the tombstone is **revived** (same element, same id, label `Retired` removed), and links pointing at it are recomputed (`orphaned → intact` or `derived`), with events: identity by natural key is not "resemblance".

### 4.6 History events

Scale rule: one `created_bulk` event per applied submission per graph (counts by type) instead of 615k creation events; each element keeps `created_submission_id`/`created_at`, so its birth is still dated and attributable. Per-element events are written for: `status_changed` (before/after status and confidence, reason), `updated` (before/after of **non-volatile** attributes only: `start_line` shifts do not flood the log), `evidence_added` (when the adding submission is not the creating one and the family set changes), `link_state_changed`, `retired`, `revived`. `get_history(element)` merges: creation (from the element and its `_Submission`), events by `event_element` index, and the evidence list with their submissions.

---

## 5. Submission pipeline (`server/src/submission`)

### 5.1 Delta format

```ts
interface SubmissionHeader {
  graph: string;                       // graph name; created by the first applied submission
  ontology: string; ontology_version: string;
  scope?: string[];                    // anchor keys; required on graph creation if the ontology requires a scope
  replace_scope?: string[];            // anchor keys; "everything of this graph under these anchors is replaced"
  perimeter?: { covers: string; excludes?: string[]; depth?: string; coverage?: 'complete'|'partial' };
  producer: { tool: string; tool_version: string; run_id: string };
  on_behalf_of?: { person?: string; team?: string };   // must be allowed by the principal (6.2)
  base_version?: number;               // graph version the producer read; informative (5.8)
  idempotency_key?: string;            // re-opening with the same key returns the same submission
}
interface NodeInput { kind: 'node'; natural_key: string; node_type: string; label?: string;
  attributes: Record<string, AttributeValue>; anchor_refs?: string[] /* anchor keys */;
  evidence: string[] /* keys */; gap?: GapDeclaration; derived_from?: string /* previous natural key */ }
interface LinkInput { kind: 'link'; natural_key?: string; link_type: string; from: EndpointRef; to: EndpointRef;
  attributes: Record<string, AttributeValue>; evidence: string[]; gap?: GapDeclaration }
type EndpointRef = { natural_key: string } /* same graph */ | { address: ElementAddress } | { anchor: string };
interface GapDeclaration { reason: 'unresolved_endpoint'|'missing_source'|'unsupported_format'|'external_unanalysable'|'ambiguous'|'other'; detail?: string }
interface EvidenceAttachment { kind: 'evidence_attachment'; target: ElementAddress; evidence: string[] }
interface Removal { kind: 'node'|'link'; natural_key: string }
interface DeltaChunk { seq: number; evidence: EvidenceInput[]; elements: (NodeInput|LinkInput|EvidenceAttachment)[]; removals: Removal[] }
```
Limits (`@kanopai/contracts`): `MAX_CHUNK_ELEMENTS = 5000`, `MAX_CHUNK_BYTES = 4 MiB`, `MAX_CHUNKS = 1000` (5M elements), `MAX_EVIDENCE_PER_CHUNK = 5000`. Evidence keys are scoped to the submission (an evidence declared in chunk 1 can be cited in chunk 120).

### 5.2 Lifecycle and state machine

```
open ──append*──> open ──seal──> sealed ──job──> instructing ──> invalid (validation errors; terminal)
                                                    └──> instructed ──auto──> applying ──> applied
                                                              └─(review)─> awaiting_review ──approve(diff_hash)──> applying
                                                                                └──reject──> rejected
any non-terminal ──cancel──> cancelled            applying ──crash──> applying (resumed from apply_cursor)
instructed/awaiting_review ──graph version moved──> re-instructed automatically at approval time (5.8)
```

### 5.3 Staging (append)

`append(submission_id, chunk)` in one write transaction:
1. `_Chunk {submission_id, seq, sha256}`: same `seq` + same hash → no-op (idempotent retry); same `seq` + other hash → `CONFLICT`.
2. zod-validate the chunk shape; compute per element `natural_key` (default for links), `payload_hash`, `ord` (= seq × 10⁵ + index); assign a fresh UUIDv7 `element_id`.
3. `UNWIND $rows AS r MERGE (s:_Staged {submission_id:$sid, element_kind:r.kind, natural_key:r.nk}) ON CREATE SET s += r.props ON MATCH SET s.dup = (s.payload_hash <> r.hash)` — a duplicate natural key with a different payload marks the row (→ validation error at seal); with the same payload it is a no-op.

Nothing else is computed at append time: append is O(chunk) and never reads the live graph.

### 5.4 Graph creation on first submission

If no `:Graph {name}` exists: the header must give `ontology`, `ontology_version`, and a `scope` satisfying `graph.scope`; the principal needs `create_graph` for that ontology and those anchors (6.2). The `:Graph` node is created **at apply time** (version 1, owner = principal's team, contributors = [principal]); until then the submission refers to the graph by name. `cardinality: one_per_anchor` is checked at instruction (a second `technical` graph for `application:pilot` is refused).

### 5.5 Instruction (job, batched, streaming)

All phases iterate `_Staged` by `(submission_id, ord)` ranges of `BATCH = 5000` (2000 for links) and write results back onto the staged rows. The server holds one batch plus bounded counters.

| Phase | Work | Cost (pilot) |
|---|---|---|
| I1 header | ontology exists, rights, cardinality, scope anchors exist? (missing → `unknown_anchors`) | 1 query |
| I2 evidence | resolve evidence table (4.2), batched lookups | 2 entries |
| I3 nodes | ontology validation; `_fingerprint`, `_form`, `sk1..sk3`; fetch live node by `(graph_id, natural_key)` (`UNWIND $nks`) → `change`, `live_element_id`, `status_before`; compute confidence/status (4.3, 4.4); anchor_refs exist? | 30 batches |
| I4 links | resolve endpoints: same-graph nk → staged node or live node (two `UNWIND` lookups, staged first), address → `node_id_unique`/`node_nk_unique`, anchor → `anchor_key_unique`; endpoint-type validation; relation class from link type; fetch live link by `(graph_id, natural_key)` on the class's rel index; change/status | 233 batches |
| I5 removals | explicit removals + live elements of G in `replace_scope` (`$anchor IN n.anchor_ids`, iterated by `node_lifecycle` index) with no staged row → staged rows `op:'remove'`; same for links per relation type via `rel_<t>_type` | `CALL {…} IN TRANSACTIONS OF 5000 ROWS` |
| I6 breaks elsewhere | for removed or `_form`-changed nodes: cross-graph links via `rel_<t>_xtgt/xsrc = G` → state (4.5, without writing); count by graph H and owner | index-bounded, usually small |
| I7 contradictions | new `CONTRADICTS` links, contrary evidence or attachments, statuses becoming `contradiction` | counters from I3/I4 |
| I8 completeness | each rule of the ontology on the **post-state of the submission**: replacement → staged rows (exact); delta → touched elements only (`scope: "touched"`); Cypher compiled by `meta.compileCompleteness` against `_Staged` with `staged_from/staged_to` indexes | 1 query per rule |
| I9 diff | assemble diff (5.6), `diff_hash = sha256(canonical diff)`; store on `_Submission` | — |
| I10 decision | auto-approval rule (5.7) → `applying` or `awaiting_review`; notify owner | — |

Validation errors make the submission `invalid` (strict validation): the diff then lists up to 200 error samples and per-code counts. Completeness violations are **reported, not blocking** (they are not in VISION 5.2's auto-approval criteria).

### 5.6 Structural graph diff (JSON stored on `_Submission.diff`, ≤ 256 KB; pilot figures from the measured counts, hypothesis count illustrative)

```jsonc
{
  "submission_id": "…", "graph": "technical/pilot", "graph_exists": false,
  "base_version": 0, "target_version": 1, "ontology": "technical@1.0.0", "replace_scope": ["application:pilot"],
  "totals": { "nodes": {"added":150220,"updated":0,"unchanged":0,"removed":0},
              "links": {"added":464619,"updated":0,"unchanged":0,"removed":0} },
  "by_anchor":         [ {"anchor":"application:pilot","added":614839,"updated":0,"removed":0} ],
  "by_node_type":      { "method": {"added":60418,"updated":0,"removed":0}, "unresolved_symbol": {"added":29318} },
  "by_link_type":      { "calls": {"added":…}, … },
  "by_relation_class": { "depends_on": {"added":…}, "contains": {"added":114174} },
  "by_status_after":   { "asserted": 428614, "hypothesis": 31000, "gap": 154413 },
  "status_transitions":[ {"from":null,"to":"gap","count":154413}, {"from":"asserted","to":"to_confirm","count":0} ],
  "gaps":           { "introduced": 154413, "resolved": 0 },
  "contradictions": { "introduced": 0, "resolved": 0 },
  "hypotheses":     { "introduced": 31812, "resolved": 0 },
  "breaks_elsewhere": { "derived": 0, "orphaned": 0,
                        "graphs": [ {"graph":"functional/x","owner_team":"…","derived":0,"orphaned":0} ],
                        "samples": [ {"link": "kp://…", "target_natural_key": "…", "state": "orphaned"} ] },
  "unknown_anchors": ["application:pilot", "repository:pilot"],
  "touches_anchor_registry": false,
  "validation": { "errors": 0, "by_code": {}, "samples": [] },
  "completeness": [ {"id":"calls-resolved-or-gap","scope":"submission","violations":0,"samples":[]} ],
  "auto_approval": { "eligible": false, "reasons": ["unknown_anchors"] }
}
```
Detail beyond the samples is paginated through `get_submission_diff(section, cursor)`, which pages `_Staged` by `staged_change` index; nothing is materialised in memory.

### 5.7 Auto-approval (VISION 5.2)

`eligible = validation.errors == 0 && breaks_elsewhere.derived == 0 && breaks_elsewhere.orphaned == 0 && contradictions.introduced == 0 && !touches_anchor_registry && unknown_anchors.length == 0 && graph != 'anchors'`. Eligible → applied, owner notified after the fact (`_Event {kind:'notification'}`). Otherwise `awaiting_review`. `unknown_anchors` must be empty **at apply time** too: approval of a submission referencing missing anchors is refused with `UNKNOWN_ANCHORS` (the reviewer creates them first, VISION 10).

### 5.8 Review API and concurrency

- `approve_submission(submission_id, diff_hash, reason?)`: caller must be owner of the target graph (team member of kind `person`/`team`) or steward; for graph `anchors`, steward only. If the graph version moved since instruction, or any anchor/graph read by the instruction changed version, the job **re-instructs** first; if the new `diff_hash` differs, approval fails with `STALE_DIFF` and returns the new diff (the second submission is instructed against the state that includes the first, VISION 5.3). Approval is idempotent.
- `reject_submission(submission_id, reason)`: owner or steward; staged rows deleted in batches.
- Many submissions may be open/instructed concurrently on one graph. **Apply is serialised per graph** by a conditional lock: `MATCH (g:Graph {name:$n}) WHERE g.applying_submission_id IS NULL SET g.applying_submission_id=$sid, g.state='applying'` (for a new graph, the unique `name` constraint plays that role).
- **Heavy jobs are serialised server-wide** (`JOB_CONCURRENCY = 1`, configurable): instruction and apply of a 600k submission must not run twice in 3.7 GB. Reads keep running; queued jobs are visible in `get_submission` (`queue_position`).

### 5.9 Apply (job, batched, resumable)

`apply_phase`/`apply_cursor` are persisted after every batch; every write is idempotent (MERGE on `element_id` or `(graph_id, natural_key)`), so a crash resumes where it stopped.

| Phase | Cypher shape |
|---|---|
| A1 graph | create `:Graph` or bump `ontology_version`; lock |
| A2 evidence | `UNWIND $ev AS e MERGE (x:Evidence {evidence_id:e.id}) SET x += e` |
| A3 nodes (5000/tx) | `UNWIND $rows AS r MERGE (n:Node {graph_id:$g, natural_key:r.nk}) ON CREATE SET n.element_id=r.id, n.created_at=$now, n.created_submission_id=$sid SET n += r.props, n.evidence_ids = coalesce(n.evidence_ids,[]) + [x IN r.ev WHERE NOT x IN coalesce(n.evidence_ids,[])], n.lifecycle='live' REMOVE n:Retired` (no APOC) |
| A4 links (2000/tx) | per relation class: `UNWIND $rows AS r MATCH (a:Node {element_id:r.from}) MATCH (b:Node {element_id:r.to}) MERGE (a)-[l:DEPENDS_ON {element_id:r.id}]->(b) SET l += r.props` (endpoints changed for a kept natural key → delete + create with the same `element_id`) |
| A5 removals | links: `DELETE`; nodes: tombstone (`:Retired`) if `EXISTS { (n)-[r]-() WHERE r.graph_id <> n.graph_id }`, else `DETACH DELETE`; `retired` events |
| A6 elsewhere | write 4.5 results: link states, kernel `DERIVES_FROM`, `fragile`/status of sources in other graphs, events, notifications to their owners |
| A7 events | `created_bulk`; per-element `status_changed`/`updated` from staged `change` rows |
| A8 finish | `g.version += 1`, `version_at`, contributors, perimeter; unlock; `state='applied'`; staged rows deleted with `CALL { … } IN TRANSACTIONS OF 10000 ROWS` |

**Atomicity**: a 600k apply cannot be one transaction in a 1 GB heap. During A3–A6 the graph is `state: 'applying'` and every MCP read on it returns `"partial": true`. This is a declared trade-off (section 13).

### 5.10 Memory and time budget (pilot, 615k elements)

| Phase | Process | Peak memory | Estimated duration |
|---|---|---|---|
| `codegraph index` | producer | ~1 GB (to be measured; workers capped) | 5–15 min |
| SQLite read + map | producer | SQLite cache 64 MB + 1 chunk (~10 MB) | streaming |
| append (123 chunks) | server / neo4j | ~40 MB JS / tx ≤ 5000 rows | ~1–2 min |
| instruction | server | 1 batch + counters + ≤ 200 samples/category (< 80 MB) | ~2–4 min |
| apply | server / neo4j | 1 batch; Neo4j tx memory ≤ 256 MB | ~4–8 min |

---

## 6. MCP server (`server/src/mcp`, `server/src/auth`)

### 6.1 Transport

`@modelcontextprotocol/sdk` (exact 1.x pin) `McpServer` + `StreamableHTTPServerTransport` in **stateless mode** (`sessionIdGenerator: undefined`, a fresh server/transport per POST on `/mcp`, `enableJsonResponse: true`). Stateless keeps memory flat and lets long jobs be polled rather than streamed. Plain `node:http`; body limit 6 MiB (one chunk + envelope); `/healthz` (process up, Neo4j reachable, catalog loaded, schema bootstrapped). Every tool declares an `inputSchema` and `outputSchema` (zod, from `@kanopai/contracts`), returns `structuredContent` plus a JSON text copy. Errors: `isError: true`, `structuredContent: { error: { code, message, details? } }`, codes `UNAUTHENTICATED | FORBIDDEN | NOT_FOUND | INVALID_ARGUMENT | LIMIT_EXCEEDED | CONFLICT | STALE_DIFF | SUBMISSION_STATE | VALIDATION_FAILED | UNKNOWN_ANCHORS | BUSY | INTERNAL`.

### 6.2 Authentication and rights

`Authorization: Bearer <api key>`. `KANOPAI_PRINCIPALS` points to a YAML file; keys are stored as SHA-256 (CLI `kanopai hash-key`).

```yaml
principals:
  - id: steward-demo
    kind: person                  # person | team | tool
    team: kanopai-core
    display_name: Demo steward
    api_key_sha256: "…"
    roles: [steward]              # steward = "rôle habilité" (catalog, anchors graph)
    write: { graphs: ["*"], anchors: ["*"] }
    create_graphs: [{ ontology: "*", anchors: ["*"] }]
  - id: codegraph-pilot
    kind: tool
    team: pilot-team
    api_key_sha256: "…"
    may_act_for: { persons: ["ronan"], teams: ["pilot-team"] }
    write: { graphs: ["technical/pilot", "anchors"], anchors: ["application:pilot", "repository:pilot"] }
    create_graphs: [{ ontology: technical, anchors: ["application:pilot", "repository:pilot"] }]
```
Write check: graph name matches a `write.graphs` glob **and** every anchor of the graph scope / element `anchor_refs` / `replace_scope` matches `write.anchors`. Graph owner = `owner_team`; owner principals = members of that team of kind `person` or `team` (a tool never approves). Every write stamps `origin_principal`, `origin_team`, `origin_tool` (from the header), `origin_on_behalf_of` (validated against `may_act_for`). Reads are open to every authenticated principal (VISION 5.4).

### 6.3 Operations

Common bounds: `limit` default 100, max 1000; `cursor` is an opaque base64 of the last `(sort key, element_id)` (keyset pagination on indexed ordering, never `SKIP`); every list result is `{ items, next_cursor|null, truncated: boolean, partial: boolean }` (`partial` = a graph involved is `applying`). An element in results is `ElementView = { address, kind, graph, natural_key, type, relation_class?, label, status, confidence, link_state?, anchor_refs, attributes, origin, evidence_count, from?, to? }`.

Read:

| Tool | Parameters | Result | Bounds / notes |
|---|---|---|---|
| `whoami` | — | principal, team, roles, writable graphs | |
| `get_catalog` | — | `[{ontology, versions[], description, node_types[], link_types[{name, relation_class}]}]` | |
| `get_ontology` | `name, version?` | parsed ontology + raw YAML | |
| `list_graphs` | `anchor?, ontology?, limit, cursor` | `[{graph, ontology@v, owner_team, scope, version, version_at, coverage, state, counts}]` | |
| `get_graph` | `graph` | graph + counts by type/status (from indexes) + open submissions | counts use `node_status` / `rel_*_status` |
| `find_anchors` | `anchor_type?, text?, limit, cursor` | anchors | fulltext `node_search` restricted to `:Anchor` |
| `get_anchor_neighbourhood` | `anchor, relation_classes?, graphs?, limit` | `{anchor, graphs_scoped[], direct_links_by_class{class:[ElementView]}, anchored_elements_by_graph[{graph, by_type{}}], gaps_count, contradictions_count}` | direct links ≤ `limit` per class; anchored elements are counts only |
| `traverse` | `start: address, relation_class, direction: out|in|both, depth (1..4), graphs?: string[], link_types?, statuses?, limit` | `{nodes[], links[], boundary[{graph, count}], truncated}` | BFS in TS, one query per hop, frontier and total capped at `limit`; enters only the start graph, `anchors` and `graphs` (VISION 4.5); links leading out are reported as `boundary` counts |
| `list_elements` | `graph, kind: node|link, type?, status?, limit, cursor` | `ElementView[]` | ordered by `node_type_page` / `rel_*_type` |
| `get_element` | `address` | `ElementView` + full attributes + evidence summary by family/stance | |
| `get_evidence` | `address, limit, cursor` | `[{evidence, element_locator}]` | locator = element location attributes |
| `get_history` | `address, limit, cursor` | events, newest first, plus creation | `event_element` index |
| `list_gaps` | `graph? xor anchor?, type?, limit, cursor` | `ElementView[]` with `gap_reason`, counts by type | status `gap`; for `anchor`, iterates the graphs scoped on it |
| `list_contradictions` | `graph? xor anchor?, limit, cursor` | `ElementView[]` + contradicting evidence / `CONTRADICTS` sources | |
| `search_existing` | `anchor, type, text?, limit, cursor` | `[{address, natural_key, label, type, graph}]` | "search before create" (VISION 4.2): graphs scoped on the anchor + elements whose `anchor_refs` contain it; fulltext when `text` |
| `check_completeness` | `graph, constraint_id?` | `[{id, violations, samples[≤20]}]` | runs on live graph, one batched query per rule |
| `list_notifications` | `team?, since?, limit, cursor` | events of kind `notification` | |

Write:

| Tool | Parameters | Result | Notes |
|---|---|---|---|
| `open_submission` | `SubmissionHeader` | `{submission_id, state:'open', limits}` | idempotent on `idempotency_key` |
| `append_submission_chunk` | `submission_id, chunk: DeltaChunk` | `{accepted, duplicates, staged_total}` | ≤ 5000 elements / 4 MiB; idempotent per `seq` |
| `seal_submission` | `submission_id, expected_chunks` | `{state:'sealed', queue_position}` | starts instruction job |
| `submit` | `header, chunk` | as `get_submission` | single-shot for ≤ 5000 elements |
| `get_submission` | `submission_id` | `{state, progress{phase, done, total}, diff_summary?, auto_approval?, queue_position?, error?}` | |
| `get_submission_diff` | `submission_id, section: added|updated|removed|status_changes|breaks_elsewhere|validation|completeness, limit, cursor` | paged rows | |
| `list_submissions` | `graph?, state?, limit, cursor` | headers + states | |
| `approve_submission` | `submission_id, diff_hash, reason?` | `{state:'applying'}` or `STALE_DIFF` with new diff | owner / steward |
| `reject_submission` | `submission_id, reason` | `{state:'rejected'}` | owner / steward |
| `cancel_submission` | `submission_id` | `{state:'cancelled'}` | author |
| `propose` | `{title, why, ontology_name, ontology_draft, anchor_types[], interfaces?, filled_by, evidence_families[], anchors?[]}` | `{proposal: address, submission_id}` | a submission to graph `governance` (created on first use, owner = steward team); YAML draft is parsed with the catalog loader, errors returned as warnings |
| `decide_proposal` | `proposal: address, outcome, reason` | `{decision: address}` | steward only; writes `decision` + `decides_proposal` with `human` evidence; publishing the YAML stays manual (brief) |

---

## 7. Read layer

- Neo4j user `reader` (password `NEO4J_READER_PASSWORD`), created at server bootstrap with `CREATE USER reader IF NOT EXISTS SET PASSWORD $p CHANGE NOT REQUIRED` on `system`. Neo4j Community has no role-based privileges, so **`reader` can technically write: the read-only property is a convention**. Two mitigations, both documented: the kernel itself writes with a separate user `kanopai`; client tools are told to open sessions with `defaultAccessMode: READ` / `:auto` off in Browser and to use `EXPLAIN` before heavy queries. A read-only Bolt proxy is the next step if the convention is not enough.
- The documented schema (`docs/READ-LAYER.md`, generated from section 2 by M6) states: labels `Graph`, `Node`, `Anchor`, `Retired`, `Evidence`, `Ontology`; the ten relationship types and that each is a relation class; the property lists; "anything prefixed `_` is internal and may change without notice"; "filter `WHERE NOT n:Retired` unless you want tombstones"; "always bound a query by `graph_id` or an anchor" (partition rule, advisory here).

Examples:

```cypher
// 1. What depends on a symbol, across all graphs, one native hop by class
MATCH (g:Graph {name:'technical/pilot'})
MATCH (t:Node {graph_id:g.graph_id, natural_key:$nk})<-[r:DEPENDS_ON]-(s:Node)
RETURN s.graph_id, s.node_type, s.label, r.link_type, r.status, r.confidence, r.link_state
ORDER BY r.status LIMIT 200;

// 2. Gap work-list of a graph by type (nodes and links)
MATCH (g:Graph {name:'technical/pilot'})
CALL { WITH g MATCH (n:Node {graph_id:g.graph_id, status:'gap'}) RETURN n.node_type AS type, count(*) AS c
       UNION ALL WITH g MATCH ()-[r:DEPENDS_ON]->() WHERE r.graph_id = g.graph_id AND r.status = 'gap'
       RETURN r.link_type AS type, count(*) AS c }
RETURN type, c ORDER BY c DESC;

// 3. Everything said about an application: graphs in scope and links that land on its anchor
MATCH (a:Anchor {anchor_key:'application:pilot'})
OPTIONAL MATCH (g:Graph) WHERE a.element_id IN g.scope_anchor_ids
OPTIONAL MATCH (a)-[r]-(x:Node) WHERE NOT x:Retired
RETURN a.label, collect(DISTINCT g.name) AS graphs, type(r) AS class, r.link_type, x.label, x.graph_id LIMIT 100;
```

---

## 8. CodeGraph producer adapter (`producers/codegraph`)

### 8.1 Run

Container `producer-codegraph` (Node 24, `npm install -g @colbymchenry/codegraph@1.6.0 --ignore-scripts=false`, version pinned in the Containerfile and in `SUPPORTED = { package: '1.6.0', schema_version: 9, extraction_version: 25 }`). Pinned to 1.6.0 because that is the version whose schema was measured here; 1.6.2 is adopted by changing the pin after re-measuring.

```
kanopai-codegraph run --src /src --application pilot --repository pilot \
   --server $KANOPAI_URL --key $KANOPAI_API_KEY [--reuse-index] [--key-mode compound|id] [--dry-run out.ndjson]
```
1. `codegraph init -y /src` if `/src/.codegraph` is absent, else `codegraph index -q /src` (unless `--reuse-index` and `project_metadata.indexed_with_version` equals the pin). Env: `DO_NOT_TRACK=1`, `CODEGRAPH_NO_DAEMON=1`, `CODEGRAPH_NO_WATCH=1`, `CODEGRAPH_PARSE_WORKERS=2`, `CODEGRAPH_RESOLVE_WORKERS=1`, `NODE_OPTIONS=--max-old-space-size=1024`. The native kernel is a macOS/Linux optional addon; CodeGraph falls back to wasm when it is missing.
2. Open `/src/.codegraph/codegraph.db` with `node:sqlite` `DatabaseSync(path, { readOnly: true })`; check `schema_versions` max = 9, `project_metadata.indexed_with_version` = pin, `indexed_with_extraction_version` = 25, `index_state = complete`; anything else → exit 3 with a clear message (refuse unknown schema).
3. Ensure anchors: `search_existing`/`find_anchors` for `application:pilot` and `repository:pilot`; if missing, submit to graph `anchors` (two nodes + `has_repository`), which waits for steward review.
4. Stream the technical submission (8.4), seal, poll `get_submission` until `applied`, `awaiting_review` or `invalid`; exit 0 on the first two.

### 8.2 Mapping

| CodeGraph | KanopAI `technical` |
|---|---|
| `nodes.kind` (23 kinds) | node type of the same name |
| `nodes` columns | attributes of 3.3 (`id` → `codegraph_id`; booleans from 0/1; JSON arrays → `string_list`) |
| `files` row | `file` node (merged with the `file:<path>` node when present; 76 pilot files have none and are created); `errors` non-empty → `gap: unsupported_format` only if `node_count = 0` |
| `edges.kind` | link type of the same name; class: `contains`→CONTAINS; `calls, imports, exports, references, type_of, returns, instantiates, extends, decorates`→DEPENDS_ON; `implements, overrides`→IMPLEMENTS |
| edges with same `(source, target, kind)` | **one** link: `occurrences = count(*)`, `sites` = first 8 `line:col`, `cg_confidence = max`, `cg_resolved_by` of the max, `cg_provenance = 'heuristic'` if any row is (504,001 rows → 339,524 links) |
| `unresolved_refs` (`status='failed'`) | one `unresolved_symbol` node per `(reference_kind, reference_name)` (29,318), declared gap `unresolved_endpoint`; one link per `(from_node_id, reference_name, reference_kind)` (125,095) of the link type of `reference_kind` (`function_ref` → `references`), target the `unresolved_symbol`, declared gap, `occurrences`, `sites` |
| `project_metadata` | graph perimeter: `covers = "files discovered by codegraph 1.6.0"`, `coverage = complete` iff `index_files_accounted = index_files_discovered` |

### 8.3 Natural keys (open point, both designed)

- **compound (preferred, default)**: `<kind>:<file_path>::<qualified_name>` plus `#<n>` when the triple is shared (`n` = rank by `(start_line, start_column)` inside the group, computed in SQL with `ROW_NUMBER() OVER (PARTITION BY kind, file_path, qualified_name ORDER BY start_line, start_column)`); files keep `file:<path>` (equal to CodeGraph's id); gap nodes `unresolved:<reference_kind>:<reference_name>`.
- **id**: `natural_key = nodes.id`.
- Preference and reason: CodeGraph 1.6.0 computes the id from `filePath:kind:name:line` (source read in `tree-sitter-helpers.js`), so an inserted line above a symbol changes its id: every reindex would turn moved symbols into removals + additions, hence `derived`/`orphaned` cross-graph links. The compound key survives line shifts; its weaknesses are the ordinal for ~6% of nodes (overloads, `<anonymous>`) and renames, which the `secondary_keys` of 3.3 turn into `derived` rather than `orphaned`. The measurement agent confirms (full reindex, `sync` after a line shift, after a rename); `--key-mode id` exists so the measurement can compare `intact` rates on both. Changing the key mode of an existing graph is refused unless `--allow-key-mode-change` (it would replace every element).

### 8.4 Streaming without loading the index in memory

All joins and aggregations run inside SQLite; the adapter only iterates cursors (`StatementSync.iterate()`), buffering one chunk.

```sql
-- temp mapping table (in an attached temporary database, ~15 MB for pilot)
ATTACH DATABASE '' AS tmp;
CREATE TABLE tmp.nk AS
  SELECT id, kind, CASE WHEN kind='file' THEN id
         ELSE kind||':'||file_path||'::'||qualified_name ||
              CASE WHEN COUNT(*) OVER w > 1 THEN '#'||ROW_NUMBER() OVER (w ORDER BY start_line, start_column) ELSE '' END
         END AS nk
  FROM nodes WINDOW w AS (PARTITION BY kind, file_path, qualified_name);
CREATE UNIQUE INDEX tmp.nk_id ON nk(id);

-- links, aggregated and streamed
SELECT e.kind, s.nk AS from_nk, t.nk AS to_nk, COUNT(*) AS occurrences,
       MAX(json_extract(e.metadata,'$.confidence')) AS cg_confidence,
       MAX(e.provenance) AS cg_provenance, GROUP_CONCAT(e.line||':'||e.col) AS sites_all,
       MIN(json_extract(e.metadata,'$.refName')) AS ref_name, MIN(json_extract(e.metadata,'$.resolvedBy')) AS cg_resolved_by
FROM edges e JOIN tmp.nk s ON s.id = e.source JOIN tmp.nk t ON t.id = e.target
GROUP BY e.source, e.target, e.kind ORDER BY e.source;
```
Order of emission: evidence (chunk 1) → `file` nodes → other nodes (`ORDER BY rowid`) → `unresolved_symbol` nodes → links → unresolved links. Chunks are flushed at 5000 elements or 3.5 MiB of JSON; each chunk is retried with the same `seq` on network error (idempotent append). `--dry-run` writes NDJSON instead of submitting (used by tests). Peak adapter memory: SQLite page cache (`PRAGMA cache_size=-65536`) + temp b-trees for `GROUP BY` (spill to disk via `PRAGMA temp_store=FILE`) + one chunk.

### 8.5 Evidence and the weak-edge decision

Two shared evidence entries per run:
- `run` — `{family: tool, stance: supports, designates: {kind:'tool_run', tool:'codegraph', tool_version:'1.6.0', run_id, artifact_sha256: sha256(codegraph.db), source_revision: git HEAD of /src if any}}` cited by every node, every resolved link, every gap.
- `run-weak` — same designation, `family: inference`, `note: "CodeGraph resolver match below confidence threshold or heuristic synthesis"`, cited **instead of** `run` by links where `cg_provenance = 'heuristic'` or `cg_confidence < 0.6` (env `KANOPAI_CG_WEAK_THRESHOLD`).

Justification: VISION gives `tool` its ceiling because "a deterministic tool reads, it does not judge". A `fuzzy` (0.3) or bare name-match (0.4–0.5) resolution, or a synthesised `cpp-override` edge, is CodeGraph judging; carrying it as `tool` would assert ~33k links nobody observed. Downgrading them to `inference` keeps them (nothing is lost) at `hypothesis`, which is what they are. The threshold 0.6 separates the observed clusters (0.3/0.4/0.5 vs 0.65+); the raw value stays in `cg_confidence` so a later version can move the line without re-indexing.

---

## 9. Export / import CLI (local ↔ hub)

```
kanopai export --graph <name>... | --anchor <anchor key>  --out <file.kpx.ndjson.gz>   # reads Neo4j directly (writer creds)
kanopai import --file <file> --server <mcp url> --key <api key> [--graph-rename old=new]  # goes through MCP submissions
```
- Format `kpx` v1, gzip NDJSON, streamed both ways (keyset pagination on `node_type_page` / `rel_*_type`, 5000 rows per page): line 1 `{format:"kanopai-export", version:1, exported_at, source_instance, graphs:[…]}`; per graph a `graph` line (name, ontology@version, scope keys, perimeter, version), then `evidence`, `node`, `link` lines in the delta format of 5.1 (endpoints by same-graph natural key, or `{graph, natural_key}` for cross-graph ones — never by element id, which is instance-local). Each element line also carries `origin` and `history_digest` (status and evidence count) as attributes of provenance.
- `--anchor A` exports every graph whose scope contains A, plus the anchor nodes they reference (as an `anchors` graph section).
- Import opens **one submission per graph** with `replace_scope` = the graph scope (or no replace scope for `one_global` graphs such as `anchors`/`governance`), so everything is instructed, diffed and reviewed like any other submission; anchors sections are reviewed by a steward. Imported evidence keeps its family and designation; its `note` records `imported_from: <source_instance>`, and the importing principal is the origin of the import (the original origin stays readable in the evidence). Element ids are re-attributed by the target instance; identity across instances is the natural key.

---

## 10. Compose topology (`compose/podman-compose.yml`)

```yaml
name: kanopai
services:
  neo4j:
    image: docker.io/library/neo4j:5.26-community        # pin exact 5.26.x patch tag + digest at implementation time
    environment:
      NEO4J_AUTH: neo4j/${NEO4J_ADMIN_PASSWORD:-kanopai-admin-pw}
      NEO4J_server_memory_heap_initial__size: 512m
      NEO4J_server_memory_heap_max__size: 1g
      NEO4J_server_memory_pagecache_size: 768m
      NEO4J_db_memory_transaction_total_max: 384m
      NEO4J_db_memory_transaction_max: 256m
      NEO4J_db_tx__log_rotation_retention__policy: "2 files"
      NEO4J_db_tx__log_rotation_size: 128m
      NEO4J_server_jvm_additional: "-XX:+ExitOnOutOfMemoryError"
      NEO4J_dbms_usage__report_enabled: "false"
    ports: ["7474:7474", "7687:7687"]                    # Browser = minimal visual access to the read layer
    volumes: [neo4j-data:/data, neo4j-logs:/logs]
    mem_limit: 2g
    healthcheck:
      test: ["CMD-SHELL", "cypher-shell -u neo4j -p \"$${NEO4J_AUTH#neo4j/}\" 'RETURN 1' >/dev/null"]
      interval: 10s
      timeout: 10s
      retries: 30
      start_period: 40s
  kanopai-server:
    build: { context: .., dockerfile: compose/Containerfile.server }
    environment:
      NEO4J_URI: bolt://neo4j:7687
      NEO4J_ADMIN_PASSWORD: ${NEO4J_ADMIN_PASSWORD:-kanopai-admin-pw}      # bootstrap only: creates users kanopai, reader
      NEO4J_PASSWORD: ${NEO4J_KANOPAI_PASSWORD:-kanopai-writer-pw}
      NEO4J_READER_PASSWORD: ${NEO4J_READER_PASSWORD:-kanopai-reader-pw}
      KANOPAI_PRINCIPALS: /etc/kanopai/principals.yaml
      KANOPAI_CATALOG: /app/catalog
      KANOPAI_JOB_CONCURRENCY: "1"
      PORT: "8080"
      NODE_OPTIONS: --max-old-space-size=384
    volumes: ["./principals.demo.yaml:/etc/kanopai/principals.yaml:ro,Z"]
    ports: ["8080:8080"]
    depends_on: { neo4j: { condition: service_healthy } }
    mem_limit: 512m
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://localhost:8080/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
      interval: 5s
      retries: 60
  producer-codegraph:
    build: { context: .., dockerfile: compose/Containerfile.producer-codegraph }
    environment:
      KANOPAI_URL: http://kanopai-server:8080/mcp
      KANOPAI_API_KEY: ${KANOPAI_PRODUCER_KEY:-demo-producer-key}
      CG_APPLICATION: pilot
      CG_REPOSITORY: pilot
      CODEGRAPH_PARSE_WORKERS: "2"
      CODEGRAPH_RESOLVE_WORKERS: "1"
      DO_NOT_TRACK: "1"
      NODE_OPTIONS: --max-old-space-size=1024
    volumes: ["../codebasetest:/src:Z"]                   # read-write only so CodeGraph can create /src/.codegraph (git-ignored)
    depends_on: { kanopai-server: { condition: service_healthy } }
    restart: "no"
    mem_limit: 1300m
  smoke:                                                  # demo reviewer + end-to-end checks; exits when done
    build: { context: .., dockerfile: compose/Containerfile.server }
    command: ["node", "server/dist/smoke/run.js", "--approve-as-steward", "--wait-producer"]
    environment:
      KANOPAI_URL: http://kanopai-server:8080/mcp
      KANOPAI_STEWARD_KEY: ${KANOPAI_STEWARD_KEY:-demo-steward-key}
      KANOPAI_READER_KEY: ${KANOPAI_READER_KEY:-demo-reader-key}
    depends_on: { kanopai-server: { condition: service_healthy } }
    restart: "no"
volumes: { neo4j-data: {}, neo4j-logs: {} }
```

- **Memory**: limits sum to ~4.8 GB but peaks do not overlap: CodeGraph indexing (~1 GB) happens before the submission while Neo4j is idle (~0.7 GB resident); during staging/instruction/apply the producer is at ~150 MB and Neo4j grows to heap 1 GB + page cache 768 MB + ~250 MB native. Expected peak resident ~2.6 GB in a 3.7 GB VM.
- **Startup order**: neo4j healthy → server (bootstraps users, schema, catalog, `(:Ontology)` nodes, resumes `applying` jobs) healthy → producer and smoke. Every client also retries its first connection for 5 minutes, so the stack works even with a podman-compose that ignores `condition:`.
- **Smoke test** (`server/src/smoke/run.ts`, also `pnpm smoke` from the host): wait for the anchors submission → approve as steward → wait for the technical submission (`awaiting_review` because of the anchors at instruction time) → approve with its `diff_hash` (re-instruction if needed) → wait `applied` → check `get_anchor_neighbourhood(application:pilot)`, `traverse(DEPENDS_ON, depth 2)` from a known method, `list_gaps(technical/pilot)` > 0, `get_evidence` and `get_history` of an element, `check_completeness`, and a read-layer Cypher count with the `reader` user → print a report and exit 0/1. The demo steward approving in the compose is a **demo shortcut**, stated in the README.
- **User flow**: `cp compose/.env.example compose/.env` → `podman-compose -f compose/podman-compose.yml up --build` → watch `smoke` logs → open `http://localhost:7474` (user `reader`) and connect an agent to `http://localhost:8080/mcp` with a key from `principals.demo.yaml`.

---

## 11. Module breakdown (seven agents, separate worktrees)

Shared files, all owned by **M1** and written first (others never edit them; they request changes through the orchestrator): root `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tsconfig.base.json`, `eslint.config.js`, `vitest.workspace.ts`, `server/package.json`, `producers/codegraph/package.json` (all dependencies declared upfront), `packages/contracts/**`. `server/src/main.ts` (composition root) is owned by **M6**. Directories are disjoint otherwise.

**M1 — contracts & scaffold** · `packages/contracts`, root files. Depends on nothing.
```ts
export type RelationClass = 'contains'|'precedes'|'depends_on'|'implements'|'concerns'|'decides'|'contradicts'|'same_as'|'derives_from'|'denotes';
export const REL_TYPE: Readonly<Record<RelationClass, 'CONTAINS'|'PRECEDES'|'DEPENDS_ON'|'IMPLEMENTS'|'CONCERNS'|'DECIDES'|'CONTRADICTS'|'SAME_AS'|'DERIVES_FROM'|'DENOTES'>>;
export type EvidenceFamily = 'code'|'configuration'|'contract'|'document'|'human'|'inference'|'tool';
export type Confidence = 'hypothesis'|'asserted'|'confirmed';
export type Status = 'gap'|'contradiction'|'to_confirm'|'asserted'|'hypothesis';
export type LinkState = 'intact'|'derived'|'orphaned';
export type AnchorType = 'application'|'repository'|'external_system'|'project'|'workshop'|'team';
export type AttributeValue = string|number|boolean|string[]|number[]|null;
export type ElementAddress = { graph: string; element_id: string } | { graph: string; natural_key: string };
export type { Designation, EvidenceInput, NodeInput, LinkInput, EndpointRef, GapDeclaration, EvidenceAttachment,
  Removal, DeltaChunk, SubmissionHeader, SubmissionState, GraphDiff, ElementView, Page, KanopaiErrorCode } ; // shapes of §4–§6
export const LIMITS: { MAX_CHUNK_ELEMENTS: 5000; MAX_CHUNK_BYTES: 4194304; MAX_CHUNKS: 1000; MAX_LIMIT: 1000; DEFAULT_LIMIT: 100; MAX_DEPTH: 4 };
export const schemas: { deltaChunk: z.ZodType<DeltaChunk>; header: z.ZodType<SubmissionHeader>; tools: Record<ToolName, { input: z.ZodTypeAny; output: z.ZodTypeAny }> };
export function uuidv7(): string;
export function defaultLinkKey(l: Pick<LinkInput,'link_type'|'from'|'to'>): string;
```
Tests: schema round-trips, `uuidv7` ordering, limits. Acceptance: `pnpm install && pnpm build && pnpm lint` green on an empty skeleton; every tool of §6.3 has input/output schemas.

**M2 — catalog** · `server/src/catalog`, `catalog/*.yaml`. Depends on M1.
```ts
export interface Ontology { name: string; version: string; graph: GraphRules; nodeTypes: Map<string, NodeTypeDef>;
  linkTypes: Map<string, LinkTypeDef>; completeness: CompletenessRule[]; raw: string; sha256: string }
export interface Catalog { list(): OntologySummary[]; get(name: string, version?: string): Ontology | undefined;
  resolveEndpoint(o: Ontology, ref: string): { ontology: string; nodeType: string }[]; carriers(): Set<EvidenceFamily> }
export function loadCatalog(dir: string): Promise<Catalog>;                              // throws CatalogLoadError(issues[])
export function parseOntology(yaml: string, others: Catalog | null): { ontology?: Ontology; issues: Issue[] }; // reused by `propose`
export function validateNode(o: Ontology, n: NodeInput): Issue[];
export function validateLink(o: Ontology, l: LinkInput, from: { ontology: string; nodeType: string }, to: { ontology: string; nodeType: string }): Issue[];
export function fingerprints(o: Ontology, n: NodeInput | LinkInput): { content: string; form: string; secondary: (string|null)[] };
export const RESERVED_PROPERTIES: ReadonlySet<string>;
```
Tests: the three YAMLs load; each loader rule has a failing fixture; volatile attributes excluded from `content`. Acceptance: technical ontology accepts a 1,000-element sample emitted by M7's `--dry-run` fixture.

**M3 — store** · `server/src/store`, `server/test/harness`. Depends on M1.
```ts
export interface StoreConfig { uri: string; user: string; password: string; adminPassword?: string; readerPassword?: string }
export interface Store {
  bootstrap(): Promise<void>;                                       // users, constraints, indexes (§2.3), awaitIndexes
  read<T>(cypher: string, params: object): Promise<T[]>; write<T>(cypher: string, params: object): Promise<T[]>;
  autoCommit(cypher: string, params: object): Promise<void>;        // for CALL { } IN TRANSACTIONS
  graphs: { byName(n: string): Promise<GraphRow | null>; create(g: NewGraph): Promise<GraphRow>; lock(n: string, sid: string): Promise<boolean>;
            unlock(n: string, sid: string, bump: boolean): Promise<void> };
  nodes: { byNaturalKeys(graphId: string, nks: string[]): Promise<Map<string, NodeRow>>; byIds(ids: string[]): Promise<Map<string, NodeRow>>;
           upsertBatch(graphId: string, rows: NodeWrite[]): Promise<void>; retireOrDelete(graphId: string, ids: string[]): Promise<{ retired: string[]; deleted: string[] }> };
  links: { byNaturalKeys(graphId: string, cls: RelationClass, nks: string[]): Promise<Map<string, LinkRow>>; upsertBatch(cls: RelationClass, rows: LinkWrite[]): Promise<void>;
           deleteBatch(cls: RelationClass, ids: string[]): Promise<void>; crossGraphTouching(graphId: string, cursor?: string, limit?: number): Promise<Page<LinkRow>> };
  evidence: { upsert(rows: EvidenceWrite[]): Promise<void>; byIds(ids: string[]): Promise<EvidenceRow[]> };
  events: { append(rows: EventWrite[]): Promise<void>; byElement(id: string, page: PageReq): Promise<Page<EventRow>> };
  staging: { stageChunk(sid: string, seq: number, sha: string, rows: StagedWrite[]): Promise<{ accepted: number; duplicates: number; replay: boolean }>;
             scan(sid: string, kind: 'node'|'link', fromOrd: number, limit: number): Promise<StagedRow[]>; update(sid: string, rows: StagedPatch[]): Promise<void>;
             purge(sid: string): Promise<void> };
  submissions: { create(s: NewSubmission): Promise<SubmissionRow>; get(id: string): Promise<SubmissionRow | null>; patch(id: string, p: Partial<SubmissionRow>): Promise<void>;
                 list(f: { graph?: string; state?: string }, page: PageReq): Promise<Page<SubmissionRow>> };
  close(): Promise<void>;
}
export function openStore(c: StoreConfig): Promise<Store>;
export function startTestNeo4j(): Promise<StoreConfig>;            // harness, §12
```
Tests: integration only (real Neo4j): bootstrap idempotent twice; staging replay/conflict; upsert 50k nodes in < 30 s; `crossGraphTouching` ignores intra-graph links. Acceptance: all repository methods covered; no method returns unbounded rows.

**M4 — meta-ontology engine** · `server/src/meta`. Depends on M1 (types only).
```ts
export function resolveEvidence(ev: EvidenceInput, r: ResolutionResult, ctx: ResolutionContext): ResolvedEvidence;
export function computeConfidence(i: ConfidenceInput): Confidence;
export function deriveStatus(i: StatusInput): Status;
export function classifyLinkTarget(i: { stagedSameKey: { form: string } | null; liveForm: string;
  derivedCandidates: number; declaredRename: boolean }): LinkState;
export function compileCompleteness(rule: CompletenessRule, target: { kind: 'staged'; submissionId: string } | { kind: 'live'; graphId: string },
  sampleLimit: number): { cypher: string; params: Record<string, unknown> };
export function buildEvents(input: EventInput): EventWrite[];        // volatile filtering, bulk creation event
```
Tests: one unit test per row of the tables in 6.2–6.4 and per branch of 4.5 (table-driven, ≥ 60 cases); completeness Cypher executed by M3 harness in one integration test. Acceptance: 100% branch coverage on `meta/`.

**M5 — submission pipeline** · `server/src/submission`, `server/src/jobs`. Depends on M1–M4.
```ts
export interface SubmissionService {
  open(p: Principal, h: SubmissionHeader): Promise<SubmissionView>;
  append(p: Principal, sid: string, c: DeltaChunk): Promise<AppendResult>;
  seal(p: Principal, sid: string, expectedChunks: number): Promise<SubmissionView>;
  get(sid: string): Promise<SubmissionView>; diffSection(sid: string, s: DiffSection, page: PageReq): Promise<Page<DiffRow>>;
  approve(p: Principal, sid: string, diffHash: string, reason?: string): Promise<SubmissionView>;   // STALE_DIFF, UNKNOWN_ANCHORS
  reject(p: Principal, sid: string, reason: string): Promise<SubmissionView>; cancel(p: Principal, sid: string): Promise<SubmissionView>;
}
export function createSubmissionService(d: { store: Store; catalog: Catalog; jobs: JobRunner; clock?: () => Date }): SubmissionService;
export interface JobRunner { enqueue(job: { kind: 'instruct'|'apply'; submissionId: string }): void; position(sid: string): number | null; resume(): Promise<void> }
export function createJobRunner(store: Store, concurrency: number, handlers: JobHandlers): JobRunner;
```
Tests: unit (auto-approval matrix, diff assembly, state machine); integration: create graph, replace with a renamed + a removed + a moved symbol and a cross-graph link from a test ontology fixture → `intact`/`derived`/`orphaned`, `DERIVES_FROM` written, events and notification; concurrent submissions → second re-instructed, `STALE_DIFF`; crash during apply (kill after batch 3) → resume to the same end state; 600k synthetic elements applied with server heap ≤ 384 MB (`--max-old-space-size`). Acceptance: the reference scenario's reindex step (VISION 10) passes as an integration test.

**M6 — interfaces: query service, MCP, auth, CLI, export/import, read-layer docs** · `server/src/{query,mcp,auth,cli}`, `server/src/main.ts`, `docs/READ-LAYER.md`. Depends on M1–M5.
```ts
export interface QueryService { neighbourhood(a: string, o: NeighbourhoodOpts): Promise<Neighbourhood>; traverse(o: TraverseOpts): Promise<TraverseResult>;
  listElements(o: ListOpts): Promise<Page<ElementView>>; element(a: ElementAddress): Promise<ElementDetail>; evidence(a: ElementAddress, p: PageReq): Promise<Page<EvidenceView>>;
  history(a: ElementAddress, p: PageReq): Promise<Page<HistoryItem>>; gaps(o: IssueOpts): Promise<Page<ElementView>>; contradictions(o: IssueOpts): Promise<Page<ElementView>>;
  searchExisting(o: SearchOpts): Promise<Page<ExistingItem>>; completeness(graph: string, id?: string): Promise<CompletenessResult[]>; }
export function loadPrincipals(file: string): PrincipalRegistry;  // authenticate(bearer): Principal | null; canWrite(p, graph, anchors): boolean; isOwner(p, graph): boolean
export function createMcpHttpServer(d: { query: QueryService; submissions: SubmissionService; catalog: Catalog; principals: PrincipalRegistry; port: number }): http.Server;
// CLI (commander): kanopai serve | export | import | hash-key | bootstrap
```
Tests: unit per tool (schemas, bounds, errors); integration: every tool against a seeded Neo4j, pagination stable under concurrent writes, `traverse` never exceeds `limit`, partition respected; export → import round trip yields an identical diff of zero changes on a second import. Acceptance: MCP Inspector lists every tool; `docs/READ-LAYER.md` examples run.

**M7 — CodeGraph producer, compose, smoke** · `producers/codegraph`, `compose/`, `server/src/smoke`. Depends on M1 (contracts), talks to M6 only through MCP.
```ts
export interface CodegraphRunOptions { src: string; application: string; repository: string; server: string; apiKey: string;
  keyMode: 'compound'|'id'; reuseIndex: boolean; weakThreshold: number; dryRun?: string }
export function checkIndex(dbPath: string): IndexInfo;                     // refuses unknown schema / version
export function streamSubmission(dbPath: string, o: CodegraphRunOptions): AsyncGenerator<DeltaChunk>;
export function run(o: CodegraphRunOptions): Promise<RunReport>;
```
Tests: unit on a small SQLite fixture generated by CodeGraph on a 20-file sample repo committed under `producers/codegraph/test/fixture-src` (not pilot): mapping table of 8.2, ordinal keys, aggregation, gaps, weak-edge evidence; streaming test on the real pilot db asserting adapter RSS < 300 MB (skipped when the db is absent). Acceptance: `podman-compose up` ends with `smoke` exit 0 on pilot.

---

## 12. Test strategy

- **Unit** (`vitest --project unit`): pure modules (M2, M4), schemas (M1), mapping (M7), MCP tool handlers with fake services (M6), state machine (M5). No network.
- **Integration** (`vitest --project integration`, `fileParallelism: false`): a vitest `globalSetup` (M3 `startTestNeo4j`) uses `NEO4J_TEST_URI` when set; otherwise it runs `podman run -d --rm --name kanopai-neo4j-test -p 17687:7687 -e NEO4J_AUTH=neo4j/test-pw -e NEO4J_server_memory_heap_max__size=512m neo4j:<same pin>` (reused if already running), waits for Bolt, bootstraps the schema. Community has one user database, so each test file wipes it (`MATCH (n) CALL { WITH n DETACH DELETE n } IN TRANSACTIONS`) and uses unique graph names.
- **Scale test** (`pnpm test:scale`, not in `pnpm test`): 600k synthetic elements, measures heap and duration, writes `docs/measurements/ingestion.md`.
- **End-to-end**: `podman-compose up` → `smoke` service; or `pnpm smoke` against a running stack. A second run with a line shifted in a copy of one pilot file measures the `intact` rate (`docs/measurements/codegraph-natural-key.md`).
- **`pnpm test`** = unit + integration. It requires podman (or `NEO4J_TEST_URI`); if neither is available the integration project fails with an explicit message rather than skipping silently.

---

## 13. Risks, open points, decisions

| Risk / open point | Mitigation |
|---|---|
| Non-atomic apply of 600k elements: readers can see a half-applied graph | `state: applying` + `partial: true` on reads; resumable idempotent batches; revisit with a shadow version if real use shows harm |
| Relationship uniqueness constraints or composite node uniqueness refused by the pinned Community build | fallback to range indexes + single-writer guarantee (5.8), logged |
| CodeGraph indexing memory inside the container is unmeasured | worker caps, `--reuse-index`, mem limit 1.3 GB; measure first |
| Natural key: compound key ordinals shift when an overload is inserted (≈6% of nodes) | `secondary_keys` → `derived` instead of `orphaned`; measured |
| `anchor_refs` is a list property: "elements under an anchor" in a global-scope graph scans that graph by type | bounded by `limit`; materialise later if a global graph grows large |
| Evidence ids accumulate per reindex (~25 MB per pilot reindex) | acceptable for the MVP; compaction rule to define with the product owner |
| Read layer is read-only by convention only | separate writer user, documented; proxy later |
| podman-compose versions differ on `depends_on.condition` | clients retry their first connection |

Decisions taken are listed in the structured output of this candidate (with `attention` flags) and are summarised here: per-run shared evidence; CodeGraph edge aggregation per `(source, target, kind)`; unresolved refs as one gap node per name plus one gap link per referencing symbol; compound natural key with ordinal (pending measurement); weak edges as `inference`; `extends`/`decorates` → `DEPENDS_ON`, `overrides` → `IMPLEMENTS`; staging inside Neo4j; server-wide job serialisation; non-atomic resumable apply; tombstones only for nodes still targeted by another graph; kernel-written `DERIVES_FROM` on derivation; bulk creation events; volatile attributes; completeness non-blocking; approval bound to `diff_hash`; human evidence acceptance rule; fragility one hop and capped at `hypothesis`; only the ten relationship types exist in the database; node types as properties; stateless MCP transport; demo steward approval in compose; export/import as submissions with re-attributed ids; CodeGraph pinned to 1.6.0.
