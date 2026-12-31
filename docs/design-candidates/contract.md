# KanopAI MVP — technical design (candidate "contract first")

Status: candidate, to be judged. Conforms to `VISION.md` (contract) and `docs/MVP-BRIEF.md` (decisions). Where this design deviates from the brief, the deviation is listed in section 13 with `attention: true`.

Tie-breaker used throughout: **what a producer or an agent sees (MCP operations, ontology YAML, delta format, error shapes) must be self-describing, hard to misuse, and sufficient for an onboarding skill to adapt a tool without reading server code.** Concretely this means: every operation returns an `explanation` of derived values, every error carries a machine code and a `hint`, every ontology is retrievable as YAML through the MCP, a `describe_contract` operation returns the whole meta-ontology, and a `validate_delta` dry run exists so a producer can iterate without creating submissions.

Facts measured on the pilot index while writing this design (sqlite3, read-only) and used below:

| Fact | Value | Consequence |
|---|---|---|
| CodeGraph node id | `kind:` + `sha256("{filePath}:{kind}:{name}:{line}")[0:32]` (`dist/extraction/tree-sitter-helpers.js`, `generateNodeId`) | The id contains the start line: any line shift above a symbol changes its id. Preferred natural key is composite (section 8.3). |
| Duplicate `(kind, qualified_name, file_path)` | 2,683 groups, 7,482 nodes (6.2 %), mostly C++ overload / out-of-line definitions; `signature` is empty for them | Composite key needs an ordinal suffix. |
| Distinct `(source, target, kind)` edges | 339,524 out of 504,001 rows | One KanopAI link per triple, occurrences aggregated. |
| `unresolved_refs` | 299,485 rows, 125,095 distinct `(from_node, name, kind)`, 29,318 distinct `(name, kind)` | One gap node per unresolved name, one gap link per distinct triple. |
| Edge confidence | `exact-match` at 0.4: 30,424 edges; `fuzzy`: 107; `heuristic` provenance: 500 (C++ override synthesis) | ~31k links get evidence family `inference` (section 8.5). |
| Element total for pilot | ≈ 150k nodes (120,826 + 29,318 gap nodes + 3 error gaps) + ≈ 465k links (339,524 + 125,095) ≈ **615k elements** | Batching design of 5.9. |
| Telemetry | CodeGraph sends telemetry by default; `DO_NOT_TRACK=1` disables it | Producer container sets it. |
| Native kernel | npm optional deps include `@colbymchenry/codegraph-linux-arm64` | Works in the arm64 podman VM. |

---

## 1. Repository layout and tooling

pnpm workspace (pnpm 9.15.9 via corepack, Node 24.18.0 pinned in `.mise.toml` and `package.json#engines`).

```
/
├── package.json              # private root: scripts lint/test/build/smoke, devDeps (owner M1)
├── pnpm-workspace.yaml       # packages: contract, server, producers/*   (owner M1)
├── pnpm-lock.yaml            # committed
├── tsconfig.base.json        # strict ESM settings (owner M1)
├── eslint.config.js          # flat config, typescript-eslint (owner M1)
├── vitest.workspace.ts       # projects: unit, integration (owner M1)
├── .mise.toml                # node = "24.18.0", pnpm = "9.15.9"
├── contract/                 # @kanopai/contract — shared types, zod schemas, op registry, typed client (M1)
├── server/                   # @kanopai/server — kernel, MCP, read-layer docs, CLI (M2..M6)
│   └── src/{catalog,store,meta,submission,governance,auth,mcp,http,cli}/
├── catalog/                  # ontology YAML: <name>/<version>.yaml (M2)
├── producers/codegraph/      # @kanopai/producer-codegraph (M7)
├── compose/                  # podman-compose.yml, *.Containerfile, config/, seed/ (M7)
├── scripts/                  # test-neo4j.sh, smoke.sh (M7)
├── docs/                     # DESIGN.md, DECISIONS.md (fr), READ-LAYER.md, measurements/
└── codebasetest/             # git-ignored, never committed
```

- **TypeScript 6.0.3** (latest accepted by typescript-eslint 8.71.x: `>=4.8.4 <6.1.0`), `"module": "NodeNext"`, `"target": "ES2024"`, `"strict": true`, `"noUncheckedIndexedAccess": true`, `"exactOptionalPropertyTypes": true`, `"verbatimModuleSyntax": true`. Each package has `tsconfig.json` extending the base, `outDir: dist`, project references `server → contract`, `producers/codegraph → contract`.
- **Lint**: eslint 10.x flat config + typescript-eslint 8.71.x `strictTypeChecked`; `pnpm lint` = `eslint . && pnpm -r exec tsc --noEmit`.
- **Tests**: vitest 5.0.4, workspace with two projects: `unit` (`**/*.test.ts`, parallel) and `integration` (`**/*.itest.ts`, `fileParallelism: false`, global setup starting Neo4j, see 12).
- **Build**: `pnpm -r build` = `tsc -b`. No bundler. Runtime deps pinned exactly (no caret) in each package.json:
  - contract: `zod@4.6.7`, `@modelcontextprotocol/sdk@1.32.1`.
  - server: `@kanopai/contract@workspace:*`, `@modelcontextprotocol/sdk@1.32.1`, `neo4j-driver@6.2.0`, `yaml@2.9.1`, `express@5.2.1`, `zod@4.6.7`, `commander@14.0.2`, `ulid@3.0.1`.
  - producer: `@kanopai/contract@workspace:*`, `commander@14.0.2`; uses Node's built-in `node:sqlite` (`DatabaseSync`, `StatementSync.iterate()`), the same driver CodeGraph uses, so no native addon.
- **Images**: built by compose from the repo root as context (`build: { context: .., dockerfile: compose/server.Containerfile }`), multi-stage: `pnpm install --frozen-lockfile`, `pnpm -r build`, `pnpm deploy --filter <pkg> --prod /out`. Root `.containerignore` excludes `codebasetest/`, `node_modules/`, `.codegraph/`, `**/dist`.

---

## 2. Neo4j physical schema

Neo4j **5.26 LTS Community**, image pinned `docker.io/library/neo4j:5.26.12-community` (M7 verifies the tag with `podman pull` and pins the newest 5.26.x patch if this one is absent). One database (`neo4j`).

### 2.1 Mapping of the model

| Logical object (VISION) | Physical form |
|---|---|
| `graph` | node `:Graph` |
| `node` (element) | node `:Node` |
| `anchor` | node `:Node:Anchor` (a node of the graph `anchors`) |
| `link` (element) | relationship whose **type is the relation class**: `CONTAINS`, `PRECEDES`, `DEPENDS_ON`, `IMPLEMENTS`, `CONCERNS`, `DECIDES`, `CONTRADICTS`, `SAME_AS`, `DERIVES_FROM`, `DENOTES`. The ontology link type is the property `link_type`. |
| `evidence` | node `:Evidence`, joined to its element by `subject_id` (a relationship cannot be the endpoint of a relationship, and only the ten class types are allowed) |
| history | node `:Event`, joined by `subject_id` |
| `submission` (+ its `graph diff`) | node `:Submission`; the staged delta lives on the data volume, not in Neo4j |
| `proposal` | a `:Node` of type `proposal` in the graph `governance` (the system describes itself, VISION 7.4) |
| internal bookkeeping | `:_Meta` (schema version), nothing else |

No other label and no other relationship type exist. A link never targets a link because a relationship can only join two `:Node`s. A graph's scope is a property (`scope`), not a relationship, so that the only relationships in the base are links.

### 2.2 Properties

Reserved element properties (identical on `:Node` and on link relationships, unless marked). Producers never set them directly; any attribute name colliding with them is rejected.

| Property | Type | Meaning |
|---|---|---|
| `id` | string (ULID) | kernel identifier, globally unique in the instance |
| `graph_id` | string | owning graph (partition) |
| `type` | string | node type or link type within the ontology (`link_type` on links, `type` on nodes) |
| `link_type` | string | links only |
| `ontology` | string | `name@version` of the owning graph at write time |
| `natural_key` | string | producer key, unique per `(graph_id, natural_key)` |
| `label` | string | display label |
| `anchor_ref` | string \| null | nodes only, `type:slug` of the anchor |
| `gap_kind`, `gap_detail` | string \| null | declared gap (VISION 3.2) |
| `confidence` | `hypothesis` \| `asserted` \| `confirmed` | derived (6.3) |
| `status` | `gap` \| `contradiction` \| `to_confirm` \| `asserted` \| `hypothesis` | derived (6.4) |
| `source_state`, `target_state`, `endpoint_state` | `intact` \| `derived` \| `orphaned` | links only; `endpoint_state` = worst of both |
| `fragile` | boolean | nodes: relies on a derived/orphaned link (4.4) |
| `support_family` | family \| null | strongest effective supporting family |
| `evidence_count`, `contrary_count` | int | materialized evidence counters |
| `was_confirmed` | boolean | has ever been `confirmed` (for `to_confirm`) |
| `fingerprint` | string | sha256 of the ontology's fingerprint attributes |
| `content_hash` | string | sha256 of attributes + anchor_ref + gap (detects updates) |
| `lifecycle` | `active` \| `retracted` | elements are tombstoned, never deleted |
| `retracted_in`, `retracted_at` | string | submission id, ISO date |
| `origin_principal`, `origin_person`, `origin_team`, `origin_tool`, `origin_tool_version`, `origin_submission`, `origin_graph_version`, `origin_at` | | origin at creation (6.1), immutable |
| `updated_in`, `updated_at`, `revision` | string, string, int | last change |

Ontology attributes are **plain properties** with their declared names (`qualified_name`, `signature`…), so that read-layer Cypher reads naturally. Free enrichment uses the `x_` prefix (section 3.1). Values are scalars or homogeneous scalar lists (Neo4j constraint); JSON objects are rejected at validation.

`:Graph` properties: `id`, `name` (= id), `ontology`, `ontology_name`, `ontology_version`, `owner` (team id), `contributors` (principal ids), `scope` (anchor keys), `scope_global` (bool), `version` (int, 0 before first approval), `version_at`, `created_at`, `created_by`, `perimeter_covers`, `perimeter_excludes` (list), `perimeter_depth`, `coverage` (`complete` \| `partial`), `state` (`active` \| `applying`), `applying_submission`.

`:Evidence`: `id`, `identity` (sha256 of subject, polarity, declared family, canonical target — dedup key), `subject_id`, `subject_graph_id`, `subject_kind` (`node`\|`link`), `polarity` (`supports`\|`contradicts`), `declared_family`, `family` (effective), `resolution` (`resolved`\|`unresolved`\|`unverifiable`\|`accepted`), `target_kind`, `target` (canonical JSON string), `target_ref` (resolved element id or null), `citation`, `note`, `observed_at`, origin fields as above, `first_seen_in`, `last_seen_in`, `seen_count`.

`:Event`: `id`, `subject_id` (element id, graph id or submission id), `subject_graph_id`, `kind`, `at`, `submission_id`, `principal`, `reason`, `before` (JSON string), `after` (JSON string), `audience` (team/principal ids to notify). Kinds: `status_changed`, `confidence_changed`, `endpoint_state_changed`, `attributes_updated`, `evidence_added`, `evidence_reresolved`, `retracted`, `revived`, `graph_created`, `graph_version_changed`, `submission_sealed`, `submission_instructed`, `submission_approved`, `submission_auto_approved`, `submission_rejected`, `submission_reinstructed`. Element creation is **not** an event: it is read from the origin fields (keeps 615k creation events out of the base; `get_history` synthesizes the `created` entry).

`:Submission`: `id`, `graph_id`, `state` (`open`\|`sealed`\|`instructing`\|`invalid`\|`pending_review`\|`approved`\|`applying`\|`applied`\|`rejected`\|`withdrawn`\|`failed`), `mode` (`delta`\|`replace`\|`import`), `replace_scope` (anchor keys or `["*graph*"]`), `creates_graph` (bool), `create_spec` (JSON), `principal`, `on_behalf_of`, `team`, `producer_tool`, `producer_version`, `producer_run`, `base_version`, `applied_version`, `item_count`, `staging_path`, `diff` (JSON string, summary part), `auto_approval` (JSON), `reviewer`, `review_comment`, `created_at`, `sealed_at`, `decided_at`, `applied_at`, `reinstructed_count`.

### 2.3 Constraints and indexes (Cypher, run by `store.migrate()`, idempotent)

```cypher
// nodes
CREATE CONSTRAINT graph_id        IF NOT EXISTS FOR (g:Graph)      REQUIRE g.id IS UNIQUE;
CREATE CONSTRAINT node_id         IF NOT EXISTS FOR (n:Node)       REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT node_key        IF NOT EXISTS FOR (n:Node)       REQUIRE (n.graph_id, n.natural_key) IS UNIQUE;
CREATE CONSTRAINT evidence_id     IF NOT EXISTS FOR (e:Evidence)   REQUIRE e.id IS UNIQUE;
CREATE CONSTRAINT evidence_ident  IF NOT EXISTS FOR (e:Evidence)   REQUIRE e.identity IS UNIQUE;
CREATE CONSTRAINT event_id        IF NOT EXISTS FOR (e:Event)      REQUIRE e.id IS UNIQUE;
CREATE CONSTRAINT submission_id   IF NOT EXISTS FOR (s:Submission) REQUIRE s.id IS UNIQUE;
CREATE CONSTRAINT meta_key        IF NOT EXISTS FOR (m:_Meta)      REQUIRE m.key IS UNIQUE;

CREATE INDEX node_graph          IF NOT EXISTS FOR (n:Node) ON (n.graph_id);
CREATE INDEX node_graph_type     IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.type);
CREATE INDEX node_graph_status   IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.status);
CREATE INDEX node_anchor_ref     IF NOT EXISTS FOR (n:Node) ON (n.anchor_ref);
CREATE INDEX node_gap            IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.gap_kind);
CREATE TEXT INDEX node_label_txt IF NOT EXISTS FOR (n:Node) ON (n.label);
CREATE INDEX evidence_subject    IF NOT EXISTS FOR (e:Evidence) ON (e.subject_id);
CREATE INDEX evidence_target_ref IF NOT EXISTS FOR (e:Evidence) ON (e.target_ref);
CREATE INDEX event_subject       IF NOT EXISTS FOR (e:Event) ON (e.subject_id, e.at);
CREATE INDEX event_audience_at   IF NOT EXISTS FOR (e:Event) ON (e.at);
CREATE INDEX submission_graph    IF NOT EXISTS FOR (s:Submission) ON (s.graph_id, s.state);

// relationships: generated for each of the ten classes, shown for DEPENDS_ON
CREATE CONSTRAINT depends_on_id  IF NOT EXISTS FOR ()-[r:DEPENDS_ON]-() REQUIRE r.id IS UNIQUE;
CREATE CONSTRAINT depends_on_key IF NOT EXISTS FOR ()-[r:DEPENDS_ON]-() REQUIRE (r.graph_id, r.natural_key) IS UNIQUE;
CREATE INDEX depends_on_graph    IF NOT EXISTS FOR ()-[r:DEPENDS_ON]-() ON (r.graph_id);
CREATE INDEX depends_on_type     IF NOT EXISTS FOR ()-[r:DEPENDS_ON]-() ON (r.graph_id, r.link_type);
CREATE INDEX depends_on_status   IF NOT EXISTS FOR ()-[r:DEPENDS_ON]-() ON (r.graph_id, r.status);
CREATE INDEX depends_on_endpoint IF NOT EXISTS FOR ()-[r:DEPENDS_ON]-() ON (r.endpoint_state);

MERGE (m:_Meta {key: 'schema_version'}) SET m.value = 1;
```

Property uniqueness constraints (node and relationship, single and composite) are available in Community 5.26; existence, key and type constraints are Enterprise-only, so "every element has `graph_id`, `status`…" is enforced by the kernel write path and verified by an integration test (`MATCH (n:Node) WHERE n.status IS NULL RETURN count(n) = 0`).

---

## 3. Ontology YAML format

### 3.1 Grammar

One file per ontology version: `catalog/<name>/<semver>.yaml`. Loaded at startup, validated against a zod schema exported by `@kanopai/contract` (`OntologyDocumentSchema`). A malformed catalog file aborts startup with a precise path (`catalog/technical/1.0.0.yaml: node_types.method.attributes.signature.type: expected one of string|integer|number|boolean|string[]|...`).

```yaml
kanopai_ontology: 1                 # grammar version (this document)
name: <slug>                        # ^[a-z][a-z0-9_]{1,40}$
version: <semver>                   # MAJOR: breaking; MINOR: new optional types/attributes; PATCH: docs
title: <text>
description: <text>                 # written for agents: what a graph of this ontology contains
proposal: <governance element id>   # optional: the approved proposal it comes from
imports:                            # ontologies whose types may be used as link endpoints
  anchors: "^1"                     # semver range
graph:
  id_template: "technical.{application}"   # graph id must match; {x} = slug of the scope anchor of type x
  scope:                            # anchors a graph of this ontology declares
    global: false
    anchors:
      - { type: application, min: 1, max: 1 }
      - { type: repository,  min: 1, max: 1 }
  replace: graph | anchor | none    # what replace_scope may cover
  evidence_families: [tool, inference]     # families producers of this ontology are expected to deposit (documentation + diff warning)
provides_evidence:                  # which of this ontology's nodes make evidence of a family "resolve" (VISION 6.2)
  - family: code
    node_types: ["@symbol", file]
  - family: configuration
    node_types: [file]
    where: { language: [yaml, xml, properties, json, terraform] }
type_groups:                        # named sets, referenced as "@name"
  symbol: [module, class, ...]
node_types:
  <type>:
    description: <text>
    natural_key: { template: "<doc-only template>", example: "<example>" }
    label_attribute: <attr>         # default label
    anchor_ref: { required: false } | { required: true, anchor_types: [application] }
    gap: false                      # true: every element of this type is a declared gap (gap_kind required)
    fingerprint: [<attr>, ...]      # attributes whose change means "changed form" -> inbound foreign links become derived
    attributes:
      <attr>: { type: string|integer|number|boolean|datetime|string[]|integer[], required: <bool>, enum: [...], description: <text> }
    extensible: true                # default true: x_* attributes accepted (free enrichment, VISION 7.1)
link_types:
  <type>:
    description: <text>
    relation_class: contains|precedes|depends_on|implements|concerns|decides|contradicts|same_as|derives_from|denotes
    from: [<endpoint type ref>, ...]
    to:   [<endpoint type ref>, ...]
    gap: false
    attributes: { ... }             # same grammar as node attributes
    fingerprint: [ ... ]
completeness:                       # fixed vocabulary, VISION 7.1 (no other rule names are accepted)
  - id: <slug>
    description: <text>
    rule: node_has_link             # node_types, relation_class, direction: in|out|any, min (default 1)
  - rule: node_has_anchor_ref       # node_types, anchor_type
  - rule: link_target_resolved_or_gap   # link_types
  - rule: node_has_attribute        # node_types, attribute
```

Endpoint type references: `<type>` (same ontology), `@group`, `<ontology>/<type>`, `<ontology>/@group`, `<ontology>/*`, `*` (any node type of any ontology; only allowed in `governance` and future `landscape`-like ontologies, flagged by the loader as a warning). A cross-ontology reference must name an ontology listed in `imports`.

Rules enforced by the loader: every link type has exactly one `relation_class` from the closed list; no node type named like a reserved property; `fingerprint` attributes exist; group references resolve; `id_template` placeholders are scope anchor types; versions of one ontology are monotonic; a MAJOR change keeps old files (graphs pin `ontology_version` and keep validating against their version until migrated by a new replace submission declaring the new version, which always goes to review).

Free enrichment: undeclared attributes are accepted only with the prefix `x_` (`x_sector: banking`). A typo of a declared attribute (`qualifed_name`) is therefore rejected with hint `did you mean "qualified_name"?` instead of silently creating a new field. Adding a declared attribute is a MINOR version.

### 3.2 `catalog/anchors/1.0.0.yaml`

```yaml
kanopai_ontology: 1
name: anchors
version: 1.0.0
title: Anchor registry
description: >
  The pivot objects of the information system, with identifiers shared by all teams.
  Every submission to this graph is reviewed by a catalog steward (no auto-approval).
  Natural key of an anchor is "<type>:<slug>", e.g. "application:pilot".
graph:
  id_template: "anchors"
  scope: { global: true, anchors: [] }
  replace: none
  evidence_families: [human, document, tool]
provides_evidence:
  - family: human
    node_types: [workshop]
type_groups:
  any_anchor: [application, repository, external_system, project, workshop, team]
node_types:
  application:
    description: An application of the information system (a deployable, owned software system).
    natural_key: { template: "application:{slug}", example: "application:pilot" }
    label_attribute: name
    fingerprint: []
    attributes:
      name: { type: string, required: true }
      description: { type: string }
      aliases: { type: "string[]", description: "Other names used for it (trigram, legacy names)" }
      lifecycle: { type: string, enum: [planned, active, decommissioning, retired] }
  repository:
    description: A source code repository.
    natural_key: { template: "repository:{slug}", example: "repository:pilot" }
    label_attribute: name
    attributes:
      name: { type: string, required: true }
      url: { type: string }
      default_branch: { type: string }
  external_system:
    description: A system outside the analysed estate (vendor package, partner, SaaS).
    natural_key: { template: "external_system:{slug}", example: "external_system:swift-network" }
    label_attribute: name
    attributes:
      name: { type: string, required: true }
      vendor: { type: string }
  project:
    description: A transformation project (migration, decommissioning, takeover).
    natural_key: { template: "project:{slug}", example: "project:pilot-migration" }
    label_attribute: name
    attributes:
      name: { type: string, required: true }
      starts_on: { type: datetime }
      ends_on: { type: datetime }
  workshop:
    description: A dated workshop session; the target of "human" evidence.
    natural_key: { template: "workshop:{slug}", example: "workshop:2026-10-13-pilot-scoping" }
    label_attribute: name
    attributes:
      name: { type: string, required: true }
      held_on: { type: datetime, required: true }
      participants: { type: "string[]" }
  team:
    description: A team of the client or of the delivery organisation.
    natural_key: { template: "team:{slug}", example: "team:pilot-dev" }
    label_attribute: name
    attributes:
      name: { type: string, required: true }
link_types:
  has_repository:
    description: The application's code lives in this repository.
    relation_class: contains
    from: [application]
    to: [repository]
  project_concerns:
    description: The project is about this application or external system.
    relation_class: concerns
    from: [project]
    to: [application, external_system]
  project_contains_workshop:
    relation_class: contains
    from: [project]
    to: [workshop]
  workshop_concerns:
    relation_class: concerns
    from: [workshop]
    to: [application, external_system, repository]
  team_responsible_for:
    description: The team answers for this application (informative; write rights live in principals.yaml).
    relation_class: concerns
    from: [team]
    to: [application, repository]
  same_anchor:
    description: Two anchors designate one object (merge, VISION 14). Both remain addressable.
    relation_class: same_as
    from: ["@any_anchor"]
    to: ["@any_anchor"]
completeness:
  - id: application_has_repository
    description: Every application is linked to at least one repository.
    rule: node_has_link
    node_types: [application]
    relation_class: contains
    direction: out
  - id: workshop_dated
    rule: node_has_attribute
    node_types: [workshop]
    attribute: held_on
```

### 3.3 `catalog/technical/1.0.0.yaml` (frozen mirror of CodeGraph 1.6.x, schema 9, extraction 25)

```yaml
kanopai_ontology: 1
name: technical
version: 1.0.0
title: Technical graph of one application (CodeGraph)
description: >
  Symbols, files and code relations of one repository of one application, as produced by CodeGraph
  (frozen mirror of CodeGraph 1.6 NODE_KINDS / EDGE_KINDS). Replaced as a whole on every re-index.
  Unresolved references are gap nodes of type unresolved_symbol. Natural keys:
  "<kind>|<file_path>|<qualified_name>[#<n>]" for symbols, "file|<path>" for files.
imports: { anchors: "^1" }
graph:
  id_template: "technical.{application}"
  scope:
    global: false
    anchors: [ { type: application, min: 1, max: 1 }, { type: repository, min: 1, max: 1 } ]
  replace: graph
  evidence_families: [tool, inference]
provides_evidence:
  - family: code
    node_types: ["@symbol", file]
  - family: configuration
    node_types: [file]
    where: { language: [yaml, xml, properties, terraform] }
type_groups:
  symbol: [module, class, struct, interface, trait, protocol, function, method, property, field,
           variable, constant, enum, enum_member, type_alias, namespace, parameter, import, export,
           route, component, union]
  code: ["@symbol", file]
  callable: [function, method, route, component]
node_types:
  file:
    description: A source file of the repository.
    natural_key: { template: "file|{path}", example: "file|Executables/YPlVersion/YPlVersion/DynamicSql.h" }
    label_attribute: path
    fingerprint: [content_hash]
    attributes:
      path: { type: string, required: true }
      language: { type: string, required: true }
      content_hash: { type: string, required: true }
      size: { type: integer }
      node_count: { type: integer }
      generated: { type: boolean }
      cg_id: { type: string, description: "CodeGraph node id (citation only)" }
  # Every symbol kind shares the same attribute set; written once with a YAML anchor.
  class: &symbol
    description: A CodeGraph symbol of the kind named by the type.
    natural_key: { template: "{kind}|{file_path}|{qualified_name}[#n]", example: "class|Executables/YPlVersion/YPlVersion/DynamicSql.h|DynamicSql" }
    label_attribute: qualified_name
    fingerprint: [signature, return_type, visibility, is_static, is_abstract, is_async, type_parameters]
    attributes:
      name: { type: string, required: true }
      qualified_name: { type: string, required: true }
      file_path: { type: string, required: true }
      language: { type: string, required: true }
      start_line: { type: integer, required: true }
      end_line: { type: integer, required: true }
      signature: { type: string }
      docstring: { type: string }
      visibility: { type: string }
      return_type: { type: string }
      is_exported: { type: boolean }
      is_async: { type: boolean }
      is_static: { type: boolean }
      is_abstract: { type: boolean }
      decorators: { type: "string[]" }
      type_parameters: { type: "string[]" }
      cg_id: { type: string, description: "CodeGraph node id (line-dependent, citation only)" }
  module: *symbol
  struct: *symbol
  interface: *symbol
  trait: *symbol
  protocol: *symbol
  function: *symbol
  method: *symbol
  property: *symbol
  field: *symbol
  variable: *symbol
  constant: *symbol
  enum: *symbol
  enum_member: *symbol
  type_alias: *symbol
  namespace: *symbol
  parameter: *symbol
  import: *symbol
  export: *symbol
  route: *symbol
  component: *symbol
  union: *symbol
  unresolved_symbol:
    description: >
      A name the code refers to that CodeGraph could not resolve (external library, generated code,
      macro, missing source). Always a gap (gap_kind unresolved_endpoint).
    natural_key: { template: "unresolved|{reference_name}", example: "unresolved|strcmp" }
    label_attribute: reference_name
    gap: true
    attributes:
      reference_name: { type: string, required: true }
      name_tail: { type: string }
      languages: { type: "string[]" }
      occurrences: { type: integer, required: true }
  extraction_error:
    description: A file CodeGraph read with errors; its content is only partially represented.
    natural_key: { template: "extraction_error|{path}", example: "extraction_error|src/x.cpp" }
    label_attribute: path
    gap: true
    attributes:
      path: { type: string, required: true }
      errors: { type: "string[]", required: true }
link_types:
  # Shared link attributes, from aggregated CodeGraph edges (one link per source,target,kind).
  calls: &edge
    description: CodeGraph edge of the kind named by the type.
    relation_class: depends_on
    from: ["@code"]
    to: ["@code"]
    attributes:
      occurrences: { type: integer, required: true }
      first_line: { type: integer }
      cg_confidence_max: { type: number }
      cg_confidence_min: { type: number }
      cg_resolved_by: { type: "string[]" }
      cg_provenance: { type: string }
  imports: *edge
  exports: *edge
  references: *edge
  type_of: *edge
  returns: *edge
  instantiates: *edge
  extends: *edge                       # decision D-08: inheritance is a dependency
  contains:
    <<: *edge
    relation_class: contains
  implements:
    <<: *edge
    relation_class: implements
  overrides:
    <<: *edge
    relation_class: implements         # decision D-08: an override realises the base contract
  decorates:
    <<: *edge
    relation_class: concerns           # decision D-08: decorator/annotation is metadata about the target
  unresolved_calls: &unresolved
    description: A reference from a symbol to a name CodeGraph could not resolve. Always a gap.
    relation_class: depends_on
    from: ["@code"]
    to: [unresolved_symbol]
    gap: true
    attributes:
      occurrences: { type: integer, required: true }
      first_line: { type: integer }
      candidates: { type: "string[]", description: "CodeGraph candidates, at most 10" }
  unresolved_imports: *unresolved
  unresolved_references: *unresolved
  unresolved_instantiates: *unresolved
  unresolved_extends: *unresolved
  unresolved_function_ref: *unresolved
  unresolved_type_of: *unresolved
  unresolved_returns: *unresolved
  unresolved_exports: *unresolved
  unresolved_implements:
    <<: *unresolved
    relation_class: implements
  unresolved_decorates:
    <<: *unresolved
    relation_class: concerns
  error_affects_file:
    relation_class: concerns
    from: [extraction_error]
    to: [file]
completeness:
  - id: symbols_are_contained
    description: Every symbol is contained in a file or in another symbol.
    rule: node_has_link
    node_types: ["@symbol"]
    relation_class: contains
    direction: in
  - id: files_have_language
    rule: node_has_attribute
    node_types: [file]
    attribute: language
  - id: unresolved_refs_are_gaps
    description: Every unresolved reference has a resolved target or is a gap.
    rule: link_target_resolved_or_gap
    link_types: [unresolved_calls, unresolved_imports, unresolved_references, unresolved_instantiates,
                 unresolved_extends, unresolved_implements, unresolved_decorates, unresolved_function_ref,
                 unresolved_type_of, unresolved_returns, unresolved_exports]
```

The loader expands YAML anchors/merge keys (`yaml` package, `merge: true`) before schema validation, and `get_ontology` serves the **expanded** form so agents never need to know YAML merge semantics.

### 3.4 `catalog/governance/1.0.0.yaml`

```yaml
kanopai_ontology: 1
name: governance
version: 1.0.0
title: Catalog governance
description: >
  Proposals of new ontologies, their instruction by a skill, the steward's decision and the producers'
  commitments. Written by the kernel on behalf of the caller of propose_ontology / record_proposal_instruction
  / decide_proposal; never submitted to directly.
imports: { anchors: "^1" }
graph:
  id_template: "governance"
  scope: { global: true, anchors: [] }
  replace: none
  evidence_families: [human, inference, document]
node_types:
  proposal:
    natural_key: { template: "proposal:{ulid}", example: "proposal:01JA..." }
    label_attribute: title
    attributes:
      title: { type: string, required: true }
      why: { type: string, required: true }
      missing_today: { type: string, required: true }
      proposed_name: { type: string, required: true }
      ontology_draft: { type: string, required: true, description: "YAML text in the grammar of section 3.1" }
      attaches_to_anchor_types: { type: "string[]", required: true }
      interfaces: { type: string, required: true, description: "Existing graphs and the links to them" }
      producers: { type: string, required: true, description: "Who fills it, with which evidence families" }
      state: { type: string, required: true, enum: [open, instructed, approved, rejected, withdrawn] }
  instruction:
    natural_key: { template: "instruction:{ulid}" }
    label_attribute: verdict
    attributes:
      verdict: { type: string, required: true, enum: [enrichment, new_ontology, reject] }
      summary: { type: string, required: true }
      enrichment_target: { type: string, description: "ontology name if verdict = enrichment" }
  decision:
    natural_key: { template: "decision:{ulid}" }
    label_attribute: outcome
    attributes:
      outcome: { type: string, required: true, enum: [approve, reject] }
      rationale: { type: string, required: true }
  commitment:
    natural_key: { template: "commitment:{ulid}" }
    label_attribute: team
    attributes:
      team: { type: string, required: true }
      principal: { type: string, required: true }
      evidence_families: { type: "string[]", required: true }
  catalog_entry:
    description: An ontology version published in the catalog (written at startup for every loaded file).
    natural_key: { template: "ontology:{name}@{version}", example: "ontology:technical@1.0.0" }
    label_attribute: ref
    attributes:
      ref: { type: string, required: true }
link_types:
  instructs: { relation_class: concerns, from: [instruction], to: [proposal] }
  decides_proposal: { relation_class: decides, from: [decision], to: [proposal] }
  commits_to: { relation_class: concerns, from: [commitment], to: [proposal] }
  published_from: { relation_class: derives_from, from: [catalog_entry], to: [proposal] }
  enriches: { relation_class: concerns, from: [proposal], to: [catalog_entry] }
  attaches_to: { relation_class: concerns, from: [proposal], to: ["anchors/*"] }
completeness:
  - id: proposals_are_instructed
    description: Every proposal has at least one instruction (or commitment) pointing to it.
    rule: node_has_link
    node_types: [proposal]
    relation_class: concerns
    direction: in
```

---

## 4. Meta-ontology engine

Pure module (`server/src/meta`), no I/O; the store feeds it facts. Every derived value comes with an `Explanation` returned by the MCP, so an agent can read *why* an element is at its level.

### 4.1 Evidence model

```ts
type EvidenceFamily = 'code'|'configuration'|'contract'|'document'|'human'|'inference'|'tool';
type EvidenceTarget =
  | { kind: 'element'; graph: string; key: string }                 // any element by natural key
  | { kind: 'element_id'; id: string }
  | { kind: 'source'; repository: AnchorKey; path: string; symbol?: string } // code/configuration by path (+ qualified name)
  | { kind: 'document'; uri: string; section?: string }
  | { kind: 'workshop'; anchor: AnchorKey; decision?: string }
  | { kind: 'tool_output'; tool: string; tool_version: string; ref: string }
  | { kind: 'reasoning'; summary: string; based_on?: ElementRef[] };
interface EvidenceInput {
  family: EvidenceFamily; polarity?: 'supports'|'contradicts';  // default supports
  target: EvidenceTarget; citation?: string; note?: string; observed_at?: string;
}
```

A line number is only a `citation` (VISION 3.1); designation is by `target`. Evidence identity = `sha256(subject_id, polarity, declared_family, canonicalJson(target))`: re-depositing the same evidence (every re-index of an unchanged symbol) increments `seen_count` and `last_seen_in` instead of creating a node. Distinct evidence always accumulates.

### 4.2 Resolution rule (VISION 6.2)

| Declared family | Resolves when | Otherwise |
|---|---|---|
| `code` | target (`element`, `element_id` or `source`) designates an **active** node of a graph whose ontology lists `code` in `provides_evidence` for that node type (`source`: repository anchor → technical graphs scoped on it → `file|path`, then symbol by `qualified_name` in that file) | effective family `inference`, `resolution: unresolved` |
| `configuration`, `contract`, `document` | if some loaded ontology `provides_evidence` for the family: same rule as `code` (honouring `where`) | if none provides it: kept, `resolution: unverifiable` (VISION: the rule applies "dès qu'un graphe porte ces objets"); if one provides it but no match: `inference` |
| `human` | the depositing principal has `kind: person`, **or** target is `workshop` resolving to an existing workshop anchor | `inference` |
| `tool` | target is `tool_output` and `tool_version` is non-empty | `inference` |
| `inference` | always `accepted` | — |

Re-resolution: when a replacement retracts nodes, every `:Evidence` with `target_ref` in the retracted set is re-resolved (index `evidence_target_ref`), emits `evidence_reresolved`, and its subject's level is recomputed. When a retracted node is revived, evidence pointing to its natural key resolves again.

### 4.3 Level (VISION 6.3)

```ts
const FAMILY_CAP = { document:'hypothesis', inference:'hypothesis', code:'asserted', configuration:'asserted',
                     contract:'asserted', tool:'asserted', human:'confirmed' } as const;
function computeLevel(i: { supporting: EvidenceFamily[]; contraryCount: number; fragile: boolean;
                           graphCoverage: 'complete'|'partial' }): { level: Level; explanation: Explanation } {
  // 1. base = max(FAMILY_CAP[f]) over effective supporting families; no supporting evidence -> hypothesis
  // 2. contraryCount > 0 -> one level down (floor hypothesis), once, whatever the count (no calibration, VISION 6.3)
  // 3. fragile (relies on derived/orphaned link) -> min(level, hypothesis)
  // 4. graphCoverage = partial -> min(level, asserted)
}
```

### 4.4 Status (VISION 6.4, first match wins)

| Status | Condition evaluated by `deriveStatus` |
|---|---|
| `gap` | `gap_kind != null` (declared gap or gap type), or link with `endpoint_state = orphaned` |
| `contradiction` | `contrary_count > 0`, or the element is an endpoint (either side) of an active `CONTRADICTS` link |
| `to_confirm` | link with `endpoint_state = derived`; node with `fragile = true`; or `was_confirmed && level < confirmed` |
| `asserted` | `level ∈ {asserted, confirmed}` |
| `hypothesis` | otherwise |

`Explanation = { level_basis: EvidenceFamily|null, caps: Array<'contrary'|'fragile'|'partial_coverage'>, status_rule: string, next_step: string|null }`. `next_step` is a fixed sentence per case, e.g. hypothesis from `inference` → "add evidence of family code, tool, configuration or contract that resolves, or human confirmation"; orphaned link → "re-target the link with a new submission or retract it".

### 4.5 History

Every change of `status`, `confidence`, `endpoint_state`, attributes (`before`/`after` of changed keys only), evidence additions and lifecycle produces one `:Event` with `submission_id` and `reason` (fixed codes: `submission_applied`, `replacement_verdict`, `evidence_reresolved`, `contradiction_link_added`, …). Nothing is ever updated in place without an event except `last_seen_in`/`seen_count` on evidence.

### 4.6 Replacement verdict: intact / derived / orphaned

Input: graph `G`, the set of its active nodes under `replace_scope` before apply (`old`: key → {id, fingerprint}), the delta's nodes (`new`: key → {fingerprint, previous_keys}).

```
removed   = keys(old) − keys(new) − ⋃ previous_keys(new)
changed   = { k ∈ keys(old) ∩ keys(new) | old[k].fingerprint ≠ new[k].fingerprint }
rekeyed   = { (p → k) | k ∈ new, p ∈ previous_keys(k), p ∈ old }      // producer-declared rename only
revived   = keys(new) ∩ retracted keys of G
for each foreign link L (L.graph_id ≠ G) with an endpoint n:      // query by node ids, batches of 5,000
  verdict(n) = orphaned  if n.key ∈ removed
             = derived   if n.key ∈ changed, or n.key is p of a rekey (p → k)
             = intact    if n.key ∈ revived (endpoint comes back) or otherwise
  set L.source_state / L.target_state, L.endpoint_state = worst(intact < derived < orphaned)
  emit endpoint_state_changed if it changed; recompute L.level/status
  the node S at the other end of L, if S.graph_id = L.graph_id (S's producer asserted L):
      S.fragile = exists active outgoing link of S in S.graph_id with endpoint_state ≠ intact; recompute S
for each rekey (p → k): kernel writes link  new(k) -[DERIVES_FROM {link_type:'kernel_rekey', graph_id:G}]-> old(p)
      with evidence {family: tool, target: tool_output(kanopai, version, submission id)}; the foreign link stays on old(p)
nodes in removed: lifecycle = retracted (tombstone keeps foreign relationships physically attached)
links of G not in the delta and under scope: lifecycle = retracted
```

Nothing is re-attached silently (VISION 4.3): a foreign link is never moved from `old(p)` to `new(k)`; the `DERIVES_FROM` path makes the derivation traversable, and the link's owner re-targets it by a submission. A derived/orphaned state is cleared only by (a) revival of the endpoint, or (b) the link's own producer re-submitting the link (new endpoints) or a `human` supporting evidence on it (`endpoint_state` stays, status drops to `asserted` only once re-targeted; this is deliberate). Counts of intact/derived/orphaned per replacement are stored in the submission diff and are the measurement asked by VISION 12.

---

## 5. Submission pipeline

### 5.1 Delta format

```ts
type AnchorKey = `${AnchorType}:${string}`;                    // "application:pilot"
type EndpointRef = { key: string }                           // same graph
                 | { graph: string; key: string }            // other graph, by natural key (portable)
                 | { anchor: AnchorKey }                     // an anchor node
                 | { id: string };                           // by kernel id (not portable across instances)
type DeltaItem =
  | { op: 'upsert'; kind: 'node'; type: string; key: string; label?: string;
      attributes?: Record<string, AttrValue>; anchor_ref?: AnchorKey;
      gap?: { kind: GapKind; detail: string }; previous_keys?: string[]; evidence: EvidenceInput[] }
  | { op: 'upsert'; kind: 'link'; type: string; key?: string; source: EndpointRef; target: EndpointRef;
      attributes?: Record<string, AttrValue>; gap?: { kind: GapKind; detail: string }; evidence: EvidenceInput[] }
  | { op: 'retract'; kind: 'node'|'link'; key: string; reason: string }
  | { op: 'add_evidence'; kind: 'node'|'link'; ref: EndpointRef; evidence: EvidenceInput[] };
type AttrValue = string|number|boolean|null|string[]|number[];
type GapKind = 'unresolved_endpoint'|'missing_source'|'unsupported_format'|'external_dependency'
             |'ambiguity'|'below_threshold'|'parse_error';
```

- `upsert` carries the **complete** asserted state of the element: omitted attributes are removed (idempotent re-submission). Every upsert carries ≥ 1 evidence (no evidence → `ONTOLOGY_VIOLATION/evidence_required`).
- Default link key (when `key` is omitted) is computed by `defaultLinkKey(type, source, target)` exported by the contract: `` `${type}:${base64url(sha256(canon(source)+'\u0000'+canon(target))).slice(0,27)}` `` with `canon({key})=".|"+key`, `canon({graph,key})=graph+"|"+key`, `canon({anchor})="@"+anchor`. Short keys keep the 465k link keys of pilot small in the index.
- Keys: NFC string, 1..1024 chars, no control characters, case-sensitive.
- `add_evidence` may target an element of the submission's graph only (to contradict a link of graph `X`, submit to `X`); contrary evidence never auto-approves.
- Limits: `append_to_submission` ≤ 5,000 items and ≤ 8 MB per call; a submission ≤ 2,000,000 items.

### 5.2 Lifecycle and operations

`begin_submission` → `open`; `append_to_submission` (n times, `seq` strictly increasing, retried calls with the same `seq` are idempotent); `seal_submission` → `sealed` → `instructing` (async job) → `invalid` | `pending_review` | `approved` → `applying` → `applied` (or `failed`, resumable). `submit` = begin + one append + seal for ≤ 5,000 items, and waits up to 30 s for the instruction. `validate_delta` runs steps 1–2 below on ≤ 5,000 items without creating anything.

Graph creation: `begin_submission({ graph: 'technical.pilot', create: { ontology: 'technical@1.0.0', scope: ['application:pilot','repository:pilot'], perimeter: {...}, owner?: 'team-pilot' } })`. `create` is required iff the graph does not exist and forbidden otherwise; the graph id must match the ontology's `id_template`; the `:Graph` node is written only when the submission is applied (a rejected first submission leaves nothing).

### 5.3 Instruction (streamed over the staged NDJSON chunks)

1. **Schema**: each item against `DeltaItemSchema` (zod).
2. **Ontology**: type known; required attributes; attribute types/enums; `x_` rule; `anchor_ref` required/allowed and of the declared type; link endpoints types allowed (resolving `{graph,key}` and `{anchor}` endpoints against the store in batches); `gap` mandatory on gap types; duplicate keys in the delta; evidence present; write rights per anchor (section 6.2).
3. **Projection**: load `old` = key → `{id, fingerprint, content_hash, lifecycle}` for the graph (stream, ≈ 100 bytes per element, ≈ 60 MB for pilot) and classify items `created | updated | unchanged | revived`; compute `removed` from `replace_scope`.
4. **Evidence resolution** (4.2) and **level/status** of every created/updated element; status deltas.
5. **What breaks elsewhere**: verdicts of 4.6 for `removed ∪ changed ∪ rekeyed` (no writes).
6. **Contradictions**: new `CONTRADICTS` links, new contrary evidence, and elements becoming `contradiction`.
7. **Gaps**: introduced / resolved, by `gap_kind`.
8. **Unknown anchors**: scope anchors, `anchor_ref`s and `{anchor}` endpoints not present (active) in `anchors`.
9. **Completeness**: each constraint evaluated on the projected graph (old − removed + delta); `violations_before` (from the store) and `violations_after`, 20 samples each. Completeness never blocks (it measures; VISION 9).

Validation errors are all-or-nothing: any error → state `invalid`, with `errors` (first 1,000, each `{seq, index, key, code, path, message, hint}`) and `error_counts` by code.

### 5.4 Graph diff (structural, VISION 12)

```ts
interface GraphDiff {
  submission_id: string; graph: string; base_version: number; creates_graph: boolean;
  totals: { nodes: Counts; links: Counts; evidence: { added: number; reaffirmed: number; reresolved: number } };
  // Counts = { created, updated, unchanged, retracted, revived }
  by_anchor: Array<{ anchor: AnchorKey | '(graph scope)'; nodes: Counts; links: Counts }>;
  by_type: Array<{ kind: 'node'|'link'; type: string; relation_class?: RelationClass } & Counts>;
  by_relation_class: Array<{ relation_class: RelationClass } & Counts>;
  status_changes: Array<{ scope: 'this_graph'|'elsewhere'; from: Status|null; to: Status; count: number }>;
  breaks_elsewhere: { count: number; by_graph: Array<{ graph: string; owner: string; derived: number; orphaned: number }>;
                      sample: BrokenLink[] /* first 200; full list via get_submission_diff */ };
  replacement_measure?: { foreign_links: number; intact: number; derived: number; orphaned: number };
  contradictions: { introduced: number; resolved: number; sample: ElementRef[] };
  gaps: { introduced: number; resolved: number; by_kind: Record<GapKind, number> };
  unknown_anchors: Array<{ anchor: AnchorKey; referenced_by: number }>;
  completeness: Array<{ id: string; rule: string; description: string; violations_before: number;
                        violations_after: number; sample_after: string[] }>;
  validation: { error_count: number; errors: ValidationIssue[]; error_counts: Record<string, number> };
  auto_approval: { eligible: boolean; reasons: string[] };   // reasons why NOT eligible, fixed codes
}
```

### 5.5 Auto-approval (VISION 5.2)

`eligible = validation.error_count = 0 ∧ breaks_elsewhere.count = 0 ∧ contradictions.introduced = 0 ∧ graph ≠ 'anchors' ∧ unknown_anchors = ∅ ∧ ontology_version unchanged`. Reason codes: `validation_errors`, `breaks_elsewhere`, `introduces_contradiction`, `anchor_registry`, `unknown_anchors`, `ontology_version_change`. When eligible the submission is applied immediately and an `Event{kind: submission_auto_approved, audience: [graph owner]}` informs the owner after the fact (`list_notifications`).

### 5.6 Review API

`review_submission({ submission_id, decision: 'approve'|'reject', comment })`. Allowed: a `person` principal of the graph's owner team, or a `steward`; for `anchors` and `governance`: steward only. Tools never review. Approval of a submission with `unknown_anchors` is refused (`UNKNOWN_ANCHORS`, hint: create the anchors first, or declare `unresolved_endpoint` gaps instead): the scenario of VISION 10 is "the owner creates the anchors, then approves". Rejection keeps the submission and its diff (history).

### 5.7 Concurrency (VISION 5.3)

- One server process (documented; no multi-replica in the MVP). A per-graph FIFO queue serializes `instruct` and `apply`.
- Each instruction records `base_version`. At approval/apply, if `graph.version ≠ base_version`, the submission is **re-instructed** against the current state (`submission_reinstructed` event); if it is no longer eligible for auto-approval it returns to `pending_review` with `reinstructed_count+1`, and its author sees what no longer passes.
- `begin_submission({ expected_base_version })` lets a producer fail fast (`CONFLICT`) instead.
- Apply crash safety: `:Graph.state = 'applying'`, `applying_submission = id`; all writes are MERGE by `(graph_id, natural_key)` and stamped `updated_in = id`, so on restart an `applying` submission is resumed from the start idempotently. Readers during apply see `graph.state = applying` in every result (`graph_states` field) rather than a silent half-state.

### 5.8 Batching for 600k elements in a 3.7 GB VM

- Producer → server: NDJSON chunks of 5,000 items appended to `/var/lib/kanopai/submissions/<id>/chunk-<seq>.ndjson` (gzip). Server memory per call is bounded by one chunk.
- Instruction streams the chunks twice (pass 1: validation + key set; pass 2: projection). In memory: `old` map and `new` key set (≈ 615k entries, < 150 MB with `--max-old-space-size=640`).
- Apply, in this order, each batch one transaction of 5,000 rows via `UNWIND $rows AS row`: (1) nodes `MERGE (n:Node {graph_id:$g, natural_key:row.key}) ON CREATE SET … SET …`; (2) links grouped by relation class (ten static query strings; Cypher cannot parameterize a relationship type) `MATCH (s:Node {id:row.sid}), (t:Node {id:row.tid}) MERGE (s)-[r:DEPENDS_ON {graph_id:$g, natural_key:row.key}]->(t) …` with endpoint ids resolved from the projection map; (3) evidence `MERGE (e:Evidence {identity: row.identity}) ON CREATE SET … ON MATCH SET e.seen_count = e.seen_count + 1, e.last_seen_in = $sid`; (4) retractions; (5) verdicts and events; (6) graph version bump and submission `applied` in one final transaction.
- `db.memory.transaction.max = 256m` guards each transaction; measured target ≥ 3,000 elements/s (≈ 4 min for pilot), recorded in `docs/measurements/ingest-pilot.md`.

---

## 6. MCP server

### 6.1 Transport

`@modelcontextprotocol/sdk@1.32.1`, `McpServer` + `StreamableHTTPServerTransport` in **stateless** mode (`sessionIdGenerator: undefined`), mounted by express 5 at `POST /mcp` (port 8080; `GET /mcp` and `DELETE /mcp` → 405). A fresh `McpServer` is created per request (SDK stateless pattern), tools registered from the contract's `OPERATIONS` registry with `registerTool(name, { title, description, inputSchema, outputSchema, annotations: { readOnlyHint } }, handler)`. Results are returned both as `structuredContent` and as a JSON text block. `GET /healthz` returns `{ ok, neo4j, catalog: [refs] }`.

### 6.2 Authentication and rights

`Authorization: Bearer <key>`; middleware hashes the key (sha256) and looks it up in `KANOPAI_PRINCIPALS_FILE` (default `/etc/kanopai/principals.yaml`, reloaded on SIGHUP), then passes `req.auth = { token, clientId: principal.id, scopes: [], extra: { principal } }`; handlers read it from `extra.authInfo`. Missing/unknown key → HTTP 401 with JSON-RPC error `UNAUTHENTICATED`.

```yaml
principals:
  - id: ronan                       # ^[a-z][a-z0-9_-]+$
    kind: person                    # person | team | tool
    team: kanopai-core
    display_name: Ronan Thiebaut
    key_sha256: "<hex>"             # `kanopai principals hash-key` prints it
    roles: [steward]                # steward = "rôle habilité"
    grants:
      - { graphs: ["*"], anchors: ["*"], rights: [add_evidence] }
  - id: codegraph-pilot
    kind: tool
    team: team-pilot
    key_sha256: "<hex>"
    acts_for: [ronan]               # may set on_behalf_of to these persons
    grants:
      - graphs: ["technical.pilot"]           # glob on graph id
        anchors: ["application:pilot", "repository:pilot"]
        rights: [create_graph, submit, replace]   # + add_evidence, propose
```

A write is allowed iff a grant matches the graph id, the right, and every anchor touched (graph scope, `anchor_ref`s, `{anchor}` endpoints; `"*"` matches all). In multi-contributor graphs, `upsert`/`retract` of an element whose `origin_team` differs from the caller's team requires the owner team or steward (others use `add_evidence`). Graph owner = `create.owner` or the caller's team. Every write stores `origin_principal`, `origin_team`, `origin_person` (= `on_behalf_of` or the caller if a person), `origin_tool`/`origin_tool_version` (from `producer`).

### 6.3 Common conventions

- `ElementRef = { id } | { graph, key } | { anchor }`; every operation that takes one accepts the three forms.
- Pagination: `limit` (default 50) and opaque `cursor`; results carry `next_cursor: string|null` and `truncated: boolean`.
- Every result carries `graph_states: Record<graphId, 'active'|'applying'>` for the graphs it read.
- Errors: tool result `isError: true`, `structuredContent = { error: { code, message, hint, details? } }`. Codes: `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `INVALID_ARGUMENT`, `ONTOLOGY_VIOLATION`, `LIMIT_EXCEEDED`, `PARTITION_REQUIRED`, `CONFLICT`, `SUBMISSION_STATE`, `UNKNOWN_ANCHORS`, `INTERNAL`.
- `ElementView`:

```ts
interface ElementView {
  id: string; graph: string; kind: 'node'|'link'; type: string; ontology: string; natural_key: string; label: string;
  relation_class?: RelationClass; source?: EndpointView; target?: EndpointView;      // links
  endpoint_state?: EndpointState; anchor_ref?: AnchorKey;
  attributes: Record<string, AttrValue>;
  confidence: Level; status: Status; gap?: { kind: GapKind; detail: string }; lifecycle: 'active'|'retracted';
  evidence_summary: { count: number; contrary: number; support_family: EvidenceFamily|null };
  explanation: Explanation; origin: Origin; updated_at: string; revision: number;
}
interface EndpointView { id: string; graph: string; type: string; natural_key: string; label: string; state: EndpointState }
```

### 6.4 Operations

Read operations (`readOnlyHint: true`):

| Name | Parameters | Result | Bounds / errors |
|---|---|---|---|
| `describe_contract` | — | relation classes with definitions and Neo4j types, evidence families + caps + resolution rules, levels, statuses with conditions, gap kinds, completeness vocabulary, the nine write-contract questions, limits of every op, error codes with hints, link to read layer docs | — |
| `whoami` | — | principal, kind, team, roles, grants, `acts_for` | — |
| `list_catalog` | — | `[{ name, versions, latest, title, description, node_types: n, link_types: n, graphs: n }]` | — |
| `get_ontology` | `name`, `version?`, `format?: 'json'\|'yaml'` | expanded ontology document (3.1) | `NOT_FOUND` |
| `list_graphs` | `anchor?`, `ontology?`, `cursor?`, `limit?≤100` | `GraphView[]` (id, ontology, owner, contributors, scope, version, version_at, perimeter, coverage, state, counts by status) | — |
| `get_graph` | `graph` | `GraphView` + `counts.by_type`, `counts.by_status`, last 10 submissions | `NOT_FOUND` |
| `find_anchors` | `type?`, `query?` (prefix on key, name, aliases), `limit?≤100` | anchor `ElementView[]` | — |
| `get_anchor_neighbourhood` | `anchor`, `graphs?: string[]`, `relation_classes?`, `limit_per_graph?≤100` | `{ anchor, scoped_graphs: GraphView[], anchored_nodes: [{graph, type, count, sample: ElementView[]}], links: ElementView[] (links touching the anchor node), unresolved_mentions: number }` | only graphs scoped on the anchor or holding anchored nodes are entered |
| `traverse` | `from: ElementRef`, `relation_classes: RelationClass[]` (≥1), `direction: 'out'\|'in'\|'both'`, `depth: 1..4`, `graphs?: string[]` (default `[graph of from]`, ≤ 20), `link_types?`, `statuses?`, `include_retracted?`, `limit?≤500`, `cursor?` | `{ nodes: ElementView[], links: ElementView[], frontier: [{ graph, links_not_followed, reason: 'graph_not_requested' }] , truncated }` | a link is followed only if its `graph_id` and its far endpoint's graph are in `graphs` (partition, VISION 4.5); `frontier` says what exists beyond, so silence stays an answer |
| `list_elements` | `graph`, `kind: 'node'\|'link'`, `type?`, `relation_class?`, `statuses?`, `confidence?`, `anchor?`, `query?` (prefix on label / key), `include_retracted?`, `cursor?`, `limit?≤200` | `ElementView[]` | `graph` required (`PARTITION_REQUIRED`) |
| `find_existing_elements` | `anchor`, `ontology?`, `type?`, `query?`, `limit?≤200`, `cursor?` | `[{ graph, type, natural_key, label, id, status }]` — the "search before create" rule (VISION 4.2) over nodes with `anchor_ref = anchor` and nodes of graphs scoped on `anchor` | — |
| `get_element` | `ref: ElementRef`, `include?: ('evidence'\|'history'\|'links')[]` | `ElementView` (+ first 20 evidence, 20 events, link counts by class/direction/graph) | `NOT_FOUND` |
| `get_evidence` | `ref`, `cursor?`, `limit?≤200` | `EvidenceView[]` (polarity, declared/effective family, resolution, target, resolved element, citation, origin, first/last seen) | — |
| `get_history` | `ref`, `cursor?`, `limit?≤200` | `HistoryEntry[]` ordered by time, first entry `created` synthesized from origin | — |
| `list_gaps_and_contradictions` | exactly one of `graph` / `anchor`, `statuses?` (default `['gap','contradiction']`, may add `to_confirm`,`hypothesis`), `gap_kind?`, `type?`, `cursor?`, `limit?≤200` | `{ counts: by status × gap_kind, items: ElementView[] }` (each with `explanation.next_step`) | `PARTITION_REQUIRED` if neither |
| `get_completeness` | `graph` | constraint results `{ id, rule, description, violations, sample }` | — |
| `list_submissions` | `graph?`, `states?`, `mine?`, `cursor?`, `limit?≤100` | `SubmissionView[]` | — |
| `get_submission` | `submission_id` | `SubmissionView` (state, base/applied version, item count, producer, `auto_approval`, `diff` summary, `reinstructed_count`) | — |
| `get_submission_diff` | `submission_id`, `section: 'breaks_elsewhere'\|'validation_errors'\|'status_changes'\|'unknown_anchors'`, `cursor?`, `limit?≤500` | paginated detail of one section | — |
| `list_notifications` | `since?`, `cursor?`, `limit?≤100` | events whose `audience` includes the caller or its team | — |

Write operations:

| Name | Parameters | Result | Errors |
|---|---|---|---|
| `validate_delta` | `graph`, `create?`, `items: DeltaItem[] ≤ 5,000` | `{ valid, errors: ValidationIssue[], resolved_endpoints, unknown_anchors, evidence_resolution: [{index, declared, effective, resolution}] }` | — |
| `begin_submission` | `graph`, `create?: CreateGraphSpec`, `replace_scope?: AnchorKey[] \| 'graph'`, `producer: { tool, version, run_id }`, `on_behalf_of?`, `expected_base_version?`, `expected_items?` | `{ submission_id, limits: { max_items_per_append, max_bytes_per_append } }` | `FORBIDDEN`, `CONFLICT`, `INVALID_ARGUMENT` (create rules) |
| `append_to_submission` | `submission_id`, `seq`, `items: DeltaItem[] ≤ 5,000` | `{ seq, accepted, total_items, schema_errors: ValidationIssue[] }` (schema-only check, early feedback) | `SUBMISSION_STATE`, `LIMIT_EXCEEDED` |
| `seal_submission` | `submission_id` | `{ state: 'instructing' }` | `SUBMISSION_STATE` |
| `submit` | `begin_submission` params + `items ≤ 5,000` | `SubmissionView` after instruction (or `instructing` after 30 s) | as above |
| `withdraw_submission` | `submission_id` | `SubmissionView` | only author, before `applying` |
| `review_submission` | `submission_id`, `decision`, `comment` | `SubmissionView` | `FORBIDDEN`, `UNKNOWN_ANCHORS`, `SUBMISSION_STATE` |
| `propose_ontology` | `title`, `why`, `missing_today`, `proposed_name`, `ontology_draft` (YAML), `attaches_to_anchor_types`, `interfaces`, `producers`, `enriches?` (ontology name), `evidence: EvidenceInput[]` | `{ proposal: ElementView, draft_check: ValidationIssue[] }` (the draft is parsed with the catalog loader; errors returned, proposal still recorded) | `FORBIDDEN` (right `propose`) |
| `record_proposal_instruction` | `proposal: ElementRef`, `verdict`, `summary`, `enrichment_target?`, `evidence` | `ElementView` (instruction) | — |
| `decide_proposal` | `proposal`, `outcome`, `rationale`, `commitment?: { team, principal, evidence_families }` | `ElementView` (decision); `approve` requires a commitment (VISION 7.3) and returns the manual step: "add catalog/<name>/<version>.yaml with `proposal: <id>` and restart" | steward only |

Governance writes are kernel-built submissions to `governance` (auto-approved: they only record facts; the decision itself is the steward's human act, evidence family `human` resolving through `kind: person`).

---

## 7. Read layer

- Neo4j user `kanopai_reader` created at server startup through the `system` database (`CREATE USER kanopai_reader IF NOT EXISTS SET PASSWORD $p CHANGE NOT REQUIRED`), password from `KANOPAI_READER_PASSWORD`. The server itself uses `kanopai_kernel` (created by the Neo4j entrypoint `NEO4J_AUTH=neo4j/<admin>`; the server creates `kanopai_kernel` likewise and uses it). Bolt `7687`, Browser `7474`.
- **Read-only is a convention**: Neo4j Community has no role-based access control; every user can write. Stated in three places: README "Read layer" section, `docs/READ-LAYER.md` header, `docs/DECISIONS.md`. Recommended client setting `defaultAccessMode: READ` / Browser `:param` none; it is a routing hint, not an enforcement. Anything written outside a submission violates the contract and may be overwritten by the next apply. Future enforcement options (bolt proxy filtering write clauses, or Enterprise RBAC) are listed in 13.
- `docs/READ-LAYER.md` (owned by M3) is the schema an agent needs: the tables of section 2.2, the ten relationship types, the meaning of `endpoint_state`, `lifecycle` (always filter `lifecycle = 'active'` unless history is wanted), joins `Evidence.subject_id = element.id`, `Event.subject_id`, and the rule "start from an anchor or a graph id" (partition by convention).

Example queries:

```cypher
// 1. What depends (any graph) on the symbols of pilot's technical graph matching a name, with origin and level
MATCH (t:Node {graph_id: 'technical.pilot'}) WHERE t.qualified_name STARTS WITH 'CExeQuerier'
MATCH (s:Node)-[r:DEPENDS_ON]->(t) WHERE r.lifecycle = 'active'
RETURN r.graph_id, r.link_type, s.label, t.label, r.confidence, r.status, r.origin_tool LIMIT 100;

// 2. Gaps of a graph by kind, with what is missing (unresolved names most referenced)
MATCH (g:Node {graph_id: 'technical.pilot', type: 'unresolved_symbol'})
RETURN g.reference_name, g.occurrences ORDER BY g.occurrences DESC LIMIT 20;

// 3. Everything anchored on an application across graphs, with evidence families
MATCH (a:Anchor {natural_key: 'application:pilot'})
OPTIONAL MATCH (gr:Graph) WHERE a.natural_key IN gr.scope
OPTIONAL MATCH (n:Node {anchor_ref: a.natural_key, lifecycle: 'active'})
OPTIONAL MATCH (e:Evidence {subject_id: n.id})
RETURN collect(DISTINCT gr.id) AS graphs, n.graph_id, n.type, n.label, collect(e.family) AS families;
```

The MCP is built on the same base and the same schema (VISION 11.2): `server/src/store/queries/*.cypher` are plain Cypher files over exactly the documented labels and properties, and an integration test asserts that every property the store writes is listed in `READ-LAYER.md` (prevents drift).

---

## 8. CodeGraph producer adapter (`producers/codegraph`)

### 8.1 Run

Container `producer-codegraph` (one-shot). Image: Node 24.18.0 slim + `npm install -g @colbymchenry/codegraph@${CODEGRAPH_VERSION}` with `ARG CODEGRAPH_VERSION=1.6.0` (pinned; host-measured version) + the adapter. Env `DO_NOT_TRACK=1`, `CODEGRAPH_TELEMETRY=0`.

```
kanopai-codegraph run \
  --codebase /workspace/codebase --application pilot --repository pilot \
  --server http://kanopai-server:8080/mcp --key-env KANOPAI_KEY \
  [--on-behalf-of ronan] [--index auto|always|reuse] [--db <path>] [--key-strategy composite|cg_id] \
  [--weak-confidence 0.5] [--batch 5000] [--wait-anchors 300] [--dry-run]
```

Steps: (1) wait for `/healthz`; wait until `find_anchors` returns both scope anchors (max `--wait-anchors` s; else exit 3 with message "ask a steward to create application:pilot"); (2) index: `auto` = `codegraph index -q` if `.codegraph/` exists else `codegraph init -y`; `reuse` = no index; (3) open the DB **read-only** (`new DatabaseSync(path, { readOnly: true })`); (4) check compatibility: `schema_versions` max = 9, `project_metadata.indexed_with_version ∈ {1.6.0}`, `indexed_with_extraction_version = 25`, else exit 4 ("unsupported CodeGraph schema; adapter supports …"); (5) `begin_submission` with `create` if `get_graph` returns `NOT_FOUND`, `replace_scope: 'graph'`, `producer: { tool: 'codegraph', version: <indexed_with_version>, run_id: <ulid> }`; (6) stream items, `append_to_submission` per 5,000; (7) `seal`, poll `get_submission` every 2 s, print the diff summary, exit 0 if `applied`, 10 if `pending_review`, 11 if `invalid`/`rejected`.

Perimeter: `covers: "repository <name> as indexed by CodeGraph <version>"`, `excludes`: CodeGraph ignore patterns, `depth: "symbols and code relations"`, `coverage: partial` iff `index_state ≠ complete` or `index_files_discovered ≠ index_files_accounted`.

### 8.2 Mapping

| CodeGraph | KanopAI |
|---|---|
| `nodes` kind `file` + `files` row | node type `file`, attributes from both tables |
| `nodes` other kinds (22) | node type = kind |
| `edges` grouped by `(source, target, kind)` | link type = kind, class per 3.3: `contains`→`contains`; `calls`,`imports`,`exports`,`references`,`type_of`,`returns`,`instantiates`,`extends`→`depends_on`; `implements`,`overrides`→`implements`; `decorates`→`concerns` |
| `unresolved_refs` grouped by `reference_name` | node `unresolved_symbol` (gap `unresolved_endpoint`, `occurrences`, `languages`) |
| `unresolved_refs` grouped by `(from_node_id, reference_name, reference_kind)` | link `unresolved_<reference_kind>` (`function_ref` → `unresolved_function_ref`) from the symbol to the gap node, gap `unresolved_endpoint`, `candidates` ≤ 10. A `reference_kind` with no declared link type makes the adapter exit 4 (unsupported schema), never guess |
| `files.errors` non-empty | node `extraction_error` (gap `parse_error`) + link `error_affects_file` |
| `project_metadata` | graph perimeter + coverage + producer version |

Evidence for every item: `{ family, target: { kind: 'tool_output', tool: 'codegraph', tool_version, ref: <natural key> }, citation: "<file_path>:<start_line>" (nodes) or "<file>:<first_line>" (links) }`. `ref` is the natural key, not the CodeGraph id, so that evidence identity survives line shifts (4.1).

### 8.3 Natural key: both candidates

| | `cg_id` | `composite` (preferred) |
|---|---|---|
| node | CodeGraph `id` (`method:<32 hex>`, `file:<path>`) | `` `${kind}|${file_path}|${qualified_name}` `` + `#n` for the n-th (n ≥ 2) duplicate ordered by `(start_line, start_column, id)`; file: `` `file|${path}` `` |
| stable under line shift | no (id hashes the start line) | yes |
| stable under rename / move | no | no (→ orphaned; VISION accepts it for the MVP) |
| stable under overload insertion before an existing duplicate | yes | no for the 6.2 % duplicates (ordinal shift → `derived`/`orphaned`) |
| unique | yes | yes (ordinal) |

Preferred: **composite**, pending the measurement agent's result (`docs/measurements/natural-key-stability.md`): full re-index of unchanged code, then a line shift, then a rename, counting intact/derived/orphaned per strategy. The strategy in use is written in the graph perimeter (`perimeter_depth: "symbols and code relations; keys=composite"`). Switching strategy is a replace submission that changes every key and therefore orphans every foreign link: the diff shows it and it goes to review, which is the intended cost. Ordinals are computed in SQL: `ROW_NUMBER() OVER (PARTITION BY kind, file_path, qualified_name ORDER BY start_line, start_column, id)`.

### 8.4 Streaming

- Pass A: `SELECT id, kind, file_path, qualified_name, …, ROW_NUMBER() OVER (…) AS ord FROM nodes LEFT JOIN files …` iterated with `StatementSync.iterate()`; emits node items and fills `idToKey: Map<string,string>` (120k entries, ≈ 25 MB — the only in-memory table).
- Pass B: `SELECT source, target, kind, COUNT(*) occ, MIN(line) first_line, MAX(json_extract(metadata,'$.confidence')) cmax, MIN(...) cmin, group_concat(DISTINCT json_extract(metadata,'$.resolvedBy')) rb, MAX(provenance) prov FROM edges GROUP BY source, target, kind` iterated (SQLite sorts on disk).
- Pass C: unresolved names (`GROUP BY reference_name`), then pass D: unresolved triples (`GROUP BY from_node_id, reference_name, reference_kind`).
- Items are buffered to 5,000 and sent; the adapter never holds more than one batch plus `idToKey`. Back-pressure: one append in flight.

### 8.5 Heuristic and low-confidence edges (decision)

A link's evidence family is `tool` iff at least one aggregated occurrence is a deterministic resolution: `provenance IS NULL` and `resolvedBy ≠ 'fuzzy'` and (`confidence IS NULL` or `confidence ≥ 0.5`). Otherwise `inference` (→ `hypothesis`). Rationale: VISION 6.3 grants `tool` its cap because "a deterministic tool reads, it does not judge"; `fuzzy` matching, synthesized override calls (`provenance = heuristic`, `synthesizedBy: cpp-override`) and name-only matches at 0.3–0.4 are the tool judging. On pilot this is ≈ 31k links (30,424 exact-match at 0.4, 107 fuzzy, 500 heuristic). Raw values stay visible as `cg_confidence_*`, `cg_resolved_by`, `cg_provenance`. Threshold `--weak-confidence` defaults to 0.5 and is recorded in the producer `run_id` metadata.

---

## 9. Export / import CLI

`kanopai` CLI is the server package's bin (`server/src/cli`), commander-based.

```
kanopai export (--graph <id>... | --anchor <key>...) --out <file.kpx.ndjson.gz> [--include-retracted]
kanopai import --file <file> --server <url> --key-env <VAR> [--as-new-graphs] [--wait]
kanopai anchors create --file <anchors.yaml> --server <url> --key-env <VAR> [--approve]
kanopai principals hash-key <key>
kanopai migrate            # constraints/indexes
kanopai serve              # MCP server
```

Export reads Neo4j directly (it is the read layer) and streams: line 1 header `{ format: 'kanopai-export', format_version: 1, source_instance, exported_at, catalog: [refs], graphs: [{ id, ontology, scope, owner, perimeter, version }], anchors: [anchor upsert items referenced] }`, then per graph `{ graph }` marker lines followed by `DeltaItem`s with **natural-key endpoints only** (`{graph,key}` / `{anchor}`, never ids) and all evidence; evidence keeps its original origin in `note` prefix `imported-origin:` JSON (the target instance records the importer as origin and the source origin as data). History is not transported; the target records `imported_from: source_instance@version` in the submission.

Import is a client of the target MCP (same contract as any producer): first anchors (submission to `anchors`, reviewed, or `--approve` if the key is a steward's), then one submission per graph in dependency order (graphs whose foreign endpoints point to other exported graphs last), `create` when the graph does not exist, `replace_scope: 'graph'` otherwise. Selection by anchor = graphs scoped on the anchor + graphs holding nodes anchored on it. The local is the same image started with the same compose file.

---

## 10. Compose topology

`compose/podman-compose.yml` (run from the repo root: `podman-compose -f compose/podman-compose.yml up --build`).

```yaml
name: kanopai
services:
  neo4j:
    image: docker.io/library/neo4j:5.26.12-community
    environment:
      NEO4J_AUTH: neo4j/${NEO4J_ADMIN_PASSWORD:-kanopai-admin-dev}
      NEO4J_server_memory_heap_initial__size: 512m
      NEO4J_server_memory_heap_max__size: 1g
      NEO4J_server_memory_pagecache_size: 512m
      NEO4J_db_memory_transaction_total_max: 384m
      NEO4J_db_memory_transaction_max: 256m
      NEO4J_server_jvm_additional: "-XX:+ExitOnOutOfMemoryError"
    ports: ["7474:7474", "7687:7687"]
    volumes: ["neo4j-data:/data", "neo4j-logs:/logs"]
    healthcheck:
      test: ["CMD-SHELL", "cypher-shell -u neo4j -p \"$${NEO4J_AUTH#neo4j/}\" 'RETURN 1' >/dev/null 2>&1"]
      interval: 5s
      timeout: 5s
      retries: 60
    mem_limit: 2g
  kanopai-server:
    build: { context: .., dockerfile: compose/server.Containerfile }
    command: ["kanopai", "serve"]
    environment:
      NEO4J_URI: bolt://neo4j:7687
      NEO4J_ADMIN_PASSWORD: ${NEO4J_ADMIN_PASSWORD:-kanopai-admin-dev}
      KANOPAI_KERNEL_PASSWORD: ${KANOPAI_KERNEL_PASSWORD:-kanopai-kernel-dev}
      KANOPAI_READER_PASSWORD: ${KANOPAI_READER_PASSWORD:-kanopai-reader-dev}
      KANOPAI_PRINCIPALS_FILE: /etc/kanopai/principals.yaml
      KANOPAI_CATALOG_DIR: /opt/kanopai/catalog
      KANOPAI_DATA_DIR: /var/lib/kanopai
      NODE_OPTIONS: --max-old-space-size=640
    ports: ["8080:8080"]
    volumes: ["./config/principals.dev.yaml:/etc/kanopai/principals.yaml:ro", "kanopai-data:/var/lib/kanopai"]
    depends_on: { neo4j: { condition: service_healthy } }
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://localhost:8080/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
      interval: 5s
      retries: 60
  bootstrap:
    build: { context: .., dockerfile: compose/server.Containerfile }
    command: ["kanopai", "anchors", "create", "--file", "/seed/anchors.yaml", "--server", "http://kanopai-server:8080/mcp", "--key-env", "KANOPAI_KEY", "--approve", "--wait"]
    environment: { KANOPAI_KEY: "${KANOPAI_KEY_STEWARD:-dev-steward-key}" }
    volumes: ["./seed:/seed:ro"]
    depends_on: { kanopai-server: { condition: service_healthy } }
    restart: "no"
  producer-codegraph:
    build: { context: .., dockerfile: compose/producer-codegraph.Containerfile, args: { CODEGRAPH_VERSION: "1.6.0" } }
    command: ["kanopai-codegraph", "run", "--codebase", "/workspace/codebase", "--application", "pilot",
              "--repository", "pilot", "--server", "http://kanopai-server:8080/mcp", "--key-env", "KANOPAI_KEY",
              "--on-behalf-of", "ronan", "--index", "${CODEGRAPH_INDEX_MODE:-auto}"]
    environment:
      KANOPAI_KEY: "${KANOPAI_KEY_CODEGRAPH:-dev-codegraph-key}"
      DO_NOT_TRACK: "1"
      CODEGRAPH_TELEMETRY: "0"
      NODE_OPTIONS: --max-old-space-size=1024
    volumes: ["../codebasetest:/workspace/codebase"]     # read-write: codegraph writes codebasetest/.codegraph (git-ignored)
    depends_on: { kanopai-server: { condition: service_healthy } }
    restart: "no"
volumes: { neo4j-data: {}, neo4j-logs: {}, kanopai-data: {} }
```

- Startup order: neo4j (healthy) → kanopai-server (`migrate` then serve; healthy) → bootstrap and producer in parallel; the producer waits for the anchors itself (8.1), so it does not depend on podman-compose supporting `service_completed_successfully`.
- Memory budget in a 3.7 GB VM: Neo4j ≈ 1.8 GB worst case (1 GB heap + 512 MB page cache + JVM overhead, capped at 2 GB), server ≤ 0.75 GB, producer ≤ 1.2 GB while `codegraph index` runs (Neo4j idle then). The producer's peak (indexing) and the server's peak (instruction/apply) do not overlap. `--index reuse` with `CODEGRAPH_INDEX_MODE=reuse` skips indexing when `codebasetest/.codegraph/codegraph.db` already exists.
- `compose/config/principals.dev.yaml` holds the sha256 of the three dev keys (`dev-steward-key`, `dev-codegraph-key`, `dev-reader-agent-key`); README states they are dev-only. `compose/seed/anchors.yaml`: `application:pilot` (+ `has_repository` → `repository:pilot`), each with evidence `{ family: human, target: { kind: reasoning, summary: "seeded by the steward for the MVP smoke test" } }` (resolves `human` because the steward is a person).
- Containerfiles: `server.Containerfile` (stages `build` on `node:24.18.0-bookworm-slim` with corepack pnpm 9.15.9, `pnpm install --frozen-lockfile`, `pnpm -r build`, `pnpm deploy --filter @kanopai/server --prod /out`; runtime same base, `COPY --from=build /out /opt/kanopai/server`, `COPY catalog /opt/kanopai/catalog`, `USER node`, bin symlink `kanopai`). `producer-codegraph.Containerfile` likewise for `@kanopai/producer-codegraph` plus `npm install -g @colbymchenry/codegraph@${CODEGRAPH_VERSION}`.
- Smoke test for a user: `scripts/smoke.sh` = `podman-compose -f compose/podman-compose.yml up -d --build` → wait for the producer container to exit (`podman wait kanopai_producer-codegraph_1`), assert exit code 0 → `pnpm --filter @kanopai/producer-codegraph smoke` (an MCP client script, 12.3) → prints a summary and the Neo4j Browser URL `http://localhost:7474` (user `kanopai_reader`).

---

## 11. Module breakdown (seven parallel agents)

Shared files and owners: root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `eslint.config.js`, `vitest.workspace.ts`, `.mise.toml`, `.containerignore` → **M1**. `server/package.json` and `server/tsconfig.json` → **M6**, created by M1 on day 0 with the full dependency list of section 1 so no other module edits it. `producers/codegraph/package.json` → **M7**. Each module only writes inside its directory; cross-module imports go through the directory's `index.ts`. Every module writes its decisions in its structured output.

### M1 — contract and tooling (`contract/`, root files)

Responsibility: the vocabulary, zod schemas, operation registry and typed client that every other module and every producer uses. Depends on nothing.

```ts
// contract/src/vocabulary.ts
export const RELATION_CLASSES = ['contains','precedes','depends_on','implements','concerns','decides',
  'contradicts','same_as','derives_from','denotes'] as const;
export type RelationClass = typeof RELATION_CLASSES[number];
export const relTypeOf: (c: RelationClass) => Uppercase<RelationClass>;          // 'depends_on' -> 'DEPENDS_ON'
export const EVIDENCE_FAMILIES = ['code','configuration','contract','document','human','inference','tool'] as const;
export const LEVELS = ['hypothesis','asserted','confirmed'] as const;
export const STATUSES = ['gap','contradiction','to_confirm','asserted','hypothesis'] as const;
export const ENDPOINT_STATES = ['intact','derived','orphaned'] as const;
export const ANCHOR_TYPES = ['application','repository','external_system','project','workshop','team'] as const;
export const GAP_KINDS = [...] as const;  export const COMPLETENESS_RULES = ['node_has_link','node_has_anchor_ref',
  'link_target_resolved_or_gap','node_has_attribute'] as const;
export const FAMILY_CAP: Record<EvidenceFamily, Level>;
export const RESERVED_PROPERTIES: readonly string[];       // section 2.2
export const LIMITS: { appendItems: 5000; appendBytes: 8_388_608; traverseDepth: 4; traverseLimit: 500; ... };
// contract/src/keys.ts
export function parseAnchorKey(s: string): { type: AnchorType; slug: string };   // throws KanopaiError INVALID_ARGUMENT
export function defaultLinkKey(type: string, source: EndpointRef, target: EndpointRef): string;
export function canonicalJson(v: unknown): string;
export function evidenceIdentity(subjectId: string, e: EvidenceInput): string;
// contract/src/schemas.ts — zod 4 schemas and inferred types
export const EvidenceInputSchema, EndpointRefSchema, DeltaItemSchema, CreateGraphSpecSchema, OntologyDocumentSchema,
  ElementViewSchema, GraphViewSchema, SubmissionViewSchema, GraphDiffSchema, ValidationIssueSchema, ExplanationSchema;
export type DeltaItem = z.infer<typeof DeltaItemSchema>; /* … one type per schema … */
// contract/src/operations.ts
export interface OperationSpec<I extends z.ZodType, O extends z.ZodType> {
  name: string; title: string; description: string; readOnly: boolean; input: I; output: O; }
export const OPERATIONS: { describe_contract: OperationSpec<…>; whoami: …; /* every op of 6.4 */ };
export type OpName = keyof typeof OPERATIONS;
export type OpInput<N extends OpName> = z.input<(typeof OPERATIONS)[N]['input']>;
export type OpOutput<N extends OpName> = z.output<(typeof OPERATIONS)[N]['output']>;
// contract/src/errors.ts
export type ErrorCode = 'UNAUTHENTICATED'|'FORBIDDEN'|'NOT_FOUND'|'INVALID_ARGUMENT'|'ONTOLOGY_VIOLATION'
  |'LIMIT_EXCEEDED'|'PARTITION_REQUIRED'|'CONFLICT'|'SUBMISSION_STATE'|'UNKNOWN_ANCHORS'|'INTERNAL';
export class KanopaiError extends Error { constructor(code: ErrorCode, message: string, hint: string, details?: unknown); }
// contract/src/client.ts
export class KanopaiClient {
  static connect(url: string, apiKey: string): Promise<KanopaiClient>;     // SDK Client + StreamableHTTPClientTransport
  call<N extends OpName>(name: N, input: OpInput<N>): Promise<OpOutput<N>>; // throws KanopaiError on isError
  submitStream(begin: OpInput<'begin_submission'>, items: AsyncIterable<DeltaItem>,
               opts?: { batch?: number; onProgress?: (n: number) => void }): Promise<OpOutput<'get_submission'>>;
  close(): Promise<void>;
}
```

Tests: schema round-trips, `defaultLinkKey` golden values, every op has description ≥ 1 sentence and output schema, `relTypeOf` exhaustive. Acceptance: `pnpm lint` and `pnpm test` pass at root with M1 alone; `OPERATIONS` contains exactly the 30 operations of 6.4 (20 read, 10 write).

### M2 — catalog (`server/src/catalog/`, `catalog/`)

Responsibility: load, expand and validate ontology YAML; type checks of delta items; completeness constraint compilation. Depends on M1.

```ts
export interface Catalog {
  list(): OntologySummary[];
  get(name: string, version?: string): Ontology;                     // throws NOT_FOUND
  resolveEndpoint(from: Ontology, ref: string): Set<QualifiedType>;  // 'anchors/application' -> Set
  providersOf(family: EvidenceFamily): Array<{ ontology: string; nodeTypes: Set<string>; where?: Record<string, AttrValue[]> }>;
  asYaml(name: string, version: string): string;                     // expanded
}
export type QualifiedType = `${string}/${string}`;                   // 'technical/method'
export function loadCatalog(dir: string): Promise<Catalog>;          // throws CatalogError with file + path
export function parseOntologyDraft(yamlText: string, catalog: Catalog): { ontology?: Ontology; issues: ValidationIssue[] };
export function validateNodeItem(o: Ontology, item: DeltaNodeUpsert): ValidationIssue[];
export function validateLinkItem(o: Ontology, item: DeltaLinkUpsert, srcType: QualifiedType, tgtType: QualifiedType): ValidationIssue[];
export function fingerprintOf(o: Ontology, kind: 'node'|'link', type: string, attrs: Record<string, AttrValue>): string;
export function contentHashOf(item: DeltaNodeUpsert | DeltaLinkUpsert): string;
export function graphIdFor(o: Ontology, scope: AnchorKey[]): string;  // from id_template
export interface CompiledConstraint { id: string; rule: CompletenessRule; description: string;
  cypherCount: string; cypherSample: string;                           // params: $graph
  evaluateProjected(p: ProjectedGraphFacts): { violations: number; sample: string[] }; }
export function compileCompleteness(o: Ontology): CompiledConstraint[];
```

Tests: the three shipped YAML files load; 25 negative fixtures (unknown class, bad endpoint, reserved attribute, missing import, bad id_template…) each yield the expected path; `x_` enrichment accepted, typo rejected with "did you mean". Acceptance: `catalog/*/1.0.0.yaml` exactly as section 3, expanded technical has 25 node types and 24 link types.

### M3 — store (`server/src/store/`, `docs/READ-LAYER.md`)

Responsibility: Neo4j driver, migrations, all Cypher (writes and MCP reads), read-layer user, read-layer documentation. Depends on M1.

```ts
export interface StoreConfig { uri: string; user: string; password: string; database?: string }
export class Store {
  static connect(c: StoreConfig): Promise<Store>; close(): Promise<void>;
  migrate(): Promise<void>;                                            // section 2.3
  ensureUsers(kernel: { user: string; password: string }, reader: { user: string; password: string }): Promise<void>;
  // graphs & submissions
  getGraph(id: string): Promise<GraphRecord | null>;  listGraphs(f: GraphFilter, page: Page): Promise<Paged<GraphRecord>>;
  upsertGraph(g: GraphRecord): Promise<void>;  setGraphState(id: string, s: 'active'|'applying', sub?: string): Promise<void>;
  putSubmission(s: SubmissionRecord): Promise<void>;  getSubmission(id: string): Promise<SubmissionRecord | null>;
  listSubmissions(f: SubmissionFilter, page: Page): Promise<Paged<SubmissionRecord>>;
  // instruction support (streaming)
  streamGraphKeys(graphId: string): AsyncIterable<KeyRow>;            // {kind,id,key,type,fingerprint,content_hash,lifecycle,relation_class?}
  resolveRefs(refs: EndpointRef[], defaultGraph: string): Promise<Array<ResolvedRef | null>>;   // ≤ 5000
  foreignLinksTouching(nodeIds: string[], graphId: string): Promise<ForeignLinkRow[]>;          // ≤ 5000
  evidenceTargeting(elementIds: string[]): Promise<EvidenceRow[]>;
  findCodeTarget(t: EvidenceTarget, providers: ReturnType<Catalog['providersOf']>): Promise<string | null>;
  anchorsExist(keys: AnchorKey[]): Promise<Set<AnchorKey>>;
  countCompleteness(c: CompiledConstraint, graphId: string): Promise<{ violations: number; sample: string[] }>;
  // apply (each call = one transaction)
  writeNodes(graphId: string, rows: NodeWriteRow[]): Promise<void>;
  writeLinks(graphId: string, cls: RelationClass, rows: LinkWriteRow[]): Promise<void>;
  writeEvidence(rows: EvidenceWriteRow[]): Promise<{ created: number; reaffirmed: number }>;
  setDerived(rows: DerivedUpdateRow[]): Promise<void>;                // confidence/status/endpoint_state/fragile/counters
  retract(graphId: string, kind: 'node'|'link', keys: string[], submissionId: string): Promise<void>;
  writeEvents(rows: EventRow[]): Promise<void>;
  // MCP reads
  getElement(ref: ElementRef): Promise<ElementRecord | null>;
  listElements(q: ListElementsQuery, page: Page): Promise<Paged<ElementRecord>>;
  traverse(q: TraverseQuery): Promise<TraverseRecord>;
  neighbourhood(q: NeighbourhoodQuery): Promise<NeighbourhoodRecord>;
  findExisting(q: FindExistingQuery, page: Page): Promise<Paged<ExistingRow>>;
  listEvidence(id: string, page: Page): Promise<Paged<EvidenceRecord>>;
  listEvents(subjectId: string, page: Page): Promise<Paged<EventRecord>>;
  listIssues(q: IssuesQuery, page: Page): Promise<IssuesRecord>;
  listNotifications(audience: string[], since: string | undefined, page: Page): Promise<Paged<EventRecord>>;
  exportGraph(graphId: string, includeRetracted: boolean): AsyncIterable<DeltaItem>;
}
```

The `*Row`/`*Record` types are exported from `server/src/store/types.ts` (owned by M3, written first from section 2.2). Tests: integration only (`*.itest.ts`): migrations idempotent; write/read round trip of every reserved property; 50k-node batch under 30 s; traversal respects `graphs`; drift test against `READ-LAYER.md`. Acceptance: all MCP read queries implemented with `LIMIT` and indexes (`EXPLAIN` shows index seeks in a test).

### M4 — meta-ontology engine (`server/src/meta/`)

Responsibility: pure derivation logic (section 4). Depends on M1 only.

```ts
export interface ResolutionContext {
  principalKind: 'person'|'team'|'tool';
  providers: (f: EvidenceFamily) => Array<{ ontology: string; nodeTypes: Set<string> }>;
  lookup: (t: EvidenceTarget) => { elementId: string } | null;       // pre-fetched by caller
  workshopExists: (a: AnchorKey) => boolean;
}
export function resolveEvidence(e: EvidenceInput, ctx: ResolutionContext): ResolvedEvidence;
  // { declared_family, family, resolution: 'resolved'|'unresolved'|'unverifiable'|'accepted', target_ref }
export function computeLevel(i: LevelInput): { level: Level; explanation: Pick<Explanation,'level_basis'|'caps'> };
export function deriveStatus(i: StatusInput): { status: Status; rule: string; next_step: string | null };
export function derive(i: LevelInput & StatusInput): Derived;          // level + status + full Explanation
export function endpointVerdict(key: string, sets: ReplacementSets): EndpointState;
export function worstState(a: EndpointState, b: EndpointState): EndpointState;
export function replacementSets(old: Map<string, { fingerprint: string }>, incoming: Map<string, { fingerprint: string; previousKeys: string[] }>,
                                retractedKeys: Set<string>): ReplacementSets;  // {removed, changed, rekeyed, revived}
export function eventsForChange(before: Derived & { attrs?: Record<string, AttrValue> }, after: …, ctx: EventContext): EventRow[];
export function nextStepFor(d: Derived, kind: 'node'|'link'): string | null;
```

Tests: table-driven over VISION 6.3/6.4 (every row and both extra rules), resolution matrix of 4.2, replacement scenarios of VISION 10 (renamed method → derived, deleted → orphaned, unchanged → intact, revived). Acceptance: 100 % branch coverage on `meta/` (vitest coverage threshold for this directory).

### M5 — submission pipeline and governance (`server/src/submission/`, `server/src/governance/`)

Responsibility: section 5 and the governance writes of 6.4. Depends on M1, M2, M3, M4.

```ts
export interface SubmissionDeps { store: Store; catalog: Catalog; dataDir: string; clock?: () => Date; }
export class SubmissionService {
  constructor(d: SubmissionDeps);
  begin(p: Principal, i: OpInput<'begin_submission'>): Promise<{ submission_id: string; limits: Limits }>;
  append(p: Principal, i: OpInput<'append_to_submission'>): Promise<OpOutput<'append_to_submission'>>;
  seal(p: Principal, id: string): Promise<{ state: 'instructing' }>;
  submit(p: Principal, i: OpInput<'submit'>): Promise<SubmissionView>;
  validateDelta(p: Principal, i: OpInput<'validate_delta'>): Promise<OpOutput<'validate_delta'>>;
  get(id: string): Promise<SubmissionView>;  list(f: SubmissionFilter, page: Page): Promise<Paged<SubmissionView>>;
  diffSection(i: OpInput<'get_submission_diff'>): Promise<OpOutput<'get_submission_diff'>>;
  review(p: Principal, i: OpInput<'review_submission'>): Promise<SubmissionView>;
  withdraw(p: Principal, id: string): Promise<SubmissionView>;
  resumeInterrupted(): Promise<void>;                                  // called at startup
  internalSubmit(asPrincipal: Principal, graph: string, items: DeltaItem[], create?: CreateGraphSpec): Promise<SubmissionView>;
}
export function checkWrite(p: Principal, right: Right, graphId: string, anchors: AnchorKey[]): void;   // throws FORBIDDEN
export class GovernanceService {
  constructor(d: { submissions: SubmissionService; catalog: Catalog; store: Store });
  propose(p: Principal, i: OpInput<'propose_ontology'>): Promise<OpOutput<'propose_ontology'>>;
  recordInstruction(p: Principal, i: OpInput<'record_proposal_instruction'>): Promise<ElementView>;
  decide(p: Principal, i: OpInput<'decide_proposal'>): Promise<ElementView>;
  syncCatalogEntries(): Promise<void>;                                 // catalog_entry nodes at startup
}
```

`Principal` and `Right` types live in `contract` (M1). Tests: unit (diff computation on in-memory fakes of `Store` — M5 provides `test/fake-store.ts` implementing the instruction-support subset), integration (end-to-end submission of a 10k-element synthetic technical graph; replacement scenario producing intact/derived/orphaned on a foreign `landscape-test` ontology fixture; concurrency: two submissions, second re-instructed; crash-resume). Acceptance: VISION 10 "réindexation" paragraph reproduced as an integration test.

### M6 — MCP server, auth, HTTP, CLI (`server/src/{auth,mcp,http,cli}/`, `server/src/main.ts`, `compose/server.Containerfile`)

Responsibility: wiring; one handler per operation mapping to M3/M5 calls and building `ElementView` (with `explanation` from M4); principal loading; export/import CLI. Depends on M1–M5 (against the interfaces above; uses fakes until they land).

```ts
export function loadPrincipals(file: string): PrincipalDirectory;      // { byKeyHash(h): Principal | undefined; byId(id) }
export function authMiddleware(dir: PrincipalDirectory): express.RequestHandler;
export function buildMcpServer(ctx: AppContext, principal: Principal): McpServer;  // registers every OPERATIONS entry
export function createApp(ctx: AppContext): express.Express;           // /mcp, /healthz
export interface AppContext { store: Store; catalog: Catalog; submissions: SubmissionService; governance: GovernanceService; principals: PrincipalDirectory; }
export function main(argv: string[]): Promise<void>;                   // commander: serve|migrate|export|import|anchors|principals
```

Tests: unit (auth, each handler with fakes, error mapping to `{code,hint}`), integration (`KanopaiClient` against a real server on a random port + test Neo4j: every operation called at least once). Acceptance: `tools/list` returns exactly `OPERATIONS`; every tool's input and output schema is present in `tools/list`.

### M7 — CodeGraph producer, compose, smoke (`producers/codegraph/`, `compose/`, `scripts/`)

Responsibility: section 8, section 10, smoke test. Depends on M1 (client, schemas) only.

```ts
export interface AdapterOptions { codebase: string; dbPath?: string; application: string; repository: string;
  keyStrategy: 'composite'|'cg_id'; weakConfidence: number; batch: number; }
export function checkCompatibility(db: DatabaseSync): { version: string; extraction: number; schema: number; coverage: 'complete'|'partial' };
export function readItems(db: DatabaseSync, o: AdapterOptions): AsyncGenerator<DeltaItem>;   // streaming passes A–D
export function nodeKey(row: CgNodeRow, ordinal: number, s: AdapterOptions['keyStrategy']): string;
export function edgeFamily(agg: CgEdgeAggregate, weak: number): 'tool'|'inference';
export function runIndex(codebase: string, mode: 'auto'|'always'|'reuse'): Promise<void>;
export function run(o: AdapterOptions & { server: string; apiKey: string; onBehalfOf?: string; index: 'auto'|'always'|'reuse' }): Promise<number>; // exit code
```

Tests: unit on a small fixture SQLite DB built in the test from the schema of section "facts" (both key strategies, ordinals, weak edges, unresolved grouping, error files); integration: adapter → real server → Neo4j on a 200-file excerpt copied from `codebasetest/` to a temp dir (never modified in place); smoke (12.3). Acceptance: brief "done" items 1 and 2 on pilot.

---

## 12. Test strategy

### 12.1 Unit

Vitest project `unit`: `**/*.test.ts`, no network, no Neo4j. M4 has coverage thresholds 100 % branches; others 80 % lines.

### 12.2 Integration against a real Neo4j

Vitest project `integration`: `**/*.itest.ts`, `fileParallelism: false`, `globalSetup: scripts/vitest-neo4j.ts`:

- if `KANOPAI_TEST_NEO4J_URI` is set, use it; otherwise run `podman run -d --rm --name kanopai-test-neo4j -p 17687:7687 -e NEO4J_AUTH=neo4j/test-password -e NEO4J_server_memory_heap_max__size=512m -e NEO4J_server_memory_pagecache_size=256m <same pinned image>`, wait until bolt answers (max 90 s), run `migrate()`; teardown stops the container (unless `KANOPAI_TEST_KEEP_NEO4J=1`).
- Community has a single user database, so isolation is by graph id prefix: each test file uses `testGraphPrefix()` (`t<ulid>.`) and cleans with `MATCH (n) WHERE n.graph_id STARTS WITH $p DETACH DELETE n` (+ Evidence/Event by `subject_graph_id`).
- If podman is unavailable the setup fails with a clear message (never silently skips); `KANOPAI_SKIP_INTEGRATION=1` is the explicit opt-out, and it prints a warning.

### 12.3 End-to-end smoke on pilot

`scripts/smoke.sh` (10) then `producers/codegraph/src/smoke.ts` with `KanopaiClient` as the dev reader-agent principal, asserting:

1. `get_graph('technical.pilot')`: version ≥ 1, node count within 2 % of `SELECT count(*) FROM nodes` + gap nodes.
2. `get_anchor_neighbourhood('application:pilot')`: lists `technical.pilot` in `scoped_graphs` and the `has_repository` link.
3. `traverse` from a known method (first `method` with most `calls`) by `depends_on`, depth 2: non-empty, every link `relation_class = depends_on`, `frontier` present.
4. `list_gaps_and_contradictions({graph})`: `gap` count = unresolved_symbol + unresolved links + error gaps.
5. `get_evidence` / `get_history` on that method: family `tool`, `created` entry from origin with `origin_tool = codegraph`, `origin_person = ronan`.
6. A second producer run with `--index reuse`: auto-approved, diff `unchanged` = all, `evidence.reaffirmed` = all, no new Evidence nodes (dedup).
7. Read layer: bolt login as `kanopai_reader`, example query 1 of section 7 returns rows.

Results go to `docs/measurements/smoke-pilot.md` (durations, counts).

### 12.4 `pnpm test`

Root script: `vitest run --project unit && vitest run --project integration`. `pnpm smoke` runs 12.3 (not part of `pnpm test`: it needs the full compose and several minutes). `pnpm lint`: eslint + `tsc -b --noEmit` on all packages.

---

## 13. Risks, open points, decisions

### 13.1 Risks

| Risk | Mitigation |
|---|---|
| Ingest of 615k elements + 615k evidence nodes too slow or too big for 512 MB page cache | batches of 5,000, indexes before load, measured; fallback: raise page cache to 768 MB (brief ceiling) and lower heap |
| `codegraph index` on 488 MB codebase OOM in the VM | Neo4j idle during indexing; `--index reuse`; `CODEGRAPH_RESOLVE_WORKERS=2` |
| SDK stateless mode + 8 MB request bodies | express `json({ limit: '9mb' })`; chunk size configurable |
| Relationship uniqueness constraints on 465k rels slow writes | measured in M3 acceptance; fallback: keep `id` uniqueness only, enforce `(graph_id, natural_key)` by MERGE |
| Read layer writable by convention | documented in three places; bolt proxy listed as follow-up |
| Composite keys orphan foreign links on rename/move | declared MVP simplification (VISION 12), measured; `previous_keys` lets a smarter producer declare renames |

### 13.2 Open points

1. Natural key strategy confirmed by the measurement agent (composite expected, since the id hashes the start line).
2. Whether 1.6.2 keeps schema version 9 / extraction 25 (upgrade = new adapter release).
3. Whether `CONTRADICTS` marks both endpoints (chosen) or only the target.
4. Notification channel beyond `list_notifications` (mail, webhook) — not in the MVP.
5. Anchor merge semantics (`same_anchor` link only; no registry operation).
6. Compaction of retracted elements after many re-indexes.

### 13.3 Decisions (also in structured output)

D-01 contract package; D-02 `Event`/`Submission` labels without underscore; D-03 evidence and events joined by `subject_id`; D-04 no creation events; D-05 evidence dedup by identity; D-06 tombstones; D-07 composite natural key preferred; D-08 edge-kind to class mapping; D-09 weak edges → inference; D-10 unresolved refs grouping; D-11 chunked submissions through the MCP; D-12 staged delta on disk, applied in batches (non-atomic, resumable); D-13 `x_` enrichment prefix; D-14 approval refused with unknown anchors; D-15 completeness never blocks; D-16 human evidence requires a person principal or a workshop anchor; D-17 unverifiable families kept as declared; D-18 contrary evidence lowers one level once; partial coverage caps at asserted; D-19 both endpoints of CONTRADICTS are contradictions; D-20 CodeGraph pinned 1.6.0 with telemetry disabled; D-21 Neo4j 5.26 LTS memory settings; D-22 dev API keys in the repo; D-23 bootstrap steward self-approves the seed anchors; D-24 TypeScript 6.0.3; D-25 export keeps evidence origin as data, no history transport; D-26 graph id template; D-27 one server process.
