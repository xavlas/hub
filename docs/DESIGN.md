# KanopAI MVP — technical design

Status: final design for the MVP build, synthesized from three candidates (`docs/design-candidates/`), two judges and one measurement (`docs/measurements/codegraph-natural-keys.md`). The base is the "simplicity" candidate; the grafts and every overridden point are listed in section 13.4.

**Who reads this.** The scaffold agent and the seven implementation agents read only `VISION.md`, `docs/MVP-BRIEF.md`, this file and `docs/MODULES.json`. This file is self-contained: every type, Cypher statement, YAML file, MCP shape and container file an implementer needs is here. Where this file and `MODULES.json` disagree, this file wins and the disagreement is a defect to report.

**Rules for every implementer.**

- English everywhere (code, comments, docs) except `docs/DECISIONS.md`.
- Never edit files outside your module's `path` and `shared_files` (`MODULES.json`). The shared contract (`server/src/contract/`) and the root tooling files are frozen after the scaffold; a needed change goes through the orchestrator.
- Keep exported names and signatures exactly as written in section 11 and `MODULES.json`. Internal structure is yours.
- Do not run state-changing git commands; the orchestrator commits. Never modify or commit `codebasetest/`.
- Report decisions in your structured output as the brief (section 5) asks.

**Three structural choices** come back in every section:

1. **Deterministic element ids.** The kernel assigns `id = hash(graph_id, natural_key)`, prefixed by kind and, for links, by relation class. The kernel still attributes the id (VISION 4.2), but no lookup table is needed: links resolve their endpoints without a query, export/import between local and hub is idempotent, and a symbol that disappears then reappears revives the same element.
2. **Tombstones, never deletes.** A removed element is marked `retired = true`, never physically deleted. A Neo4j relationship cannot outlive its endpoint node, so physical deletion would silently delete other graphs' links (VISION 3.3, 4.3). With tombstones, an `orphaned` link physically survives, pointing to the retired node.
3. **One writer, one queue, a plan on disk.** Instruction and apply jobs run serially in one in-process FIFO. Instruction is a read-only computation that writes a *plan* (NDJSON files); apply executes the plan in idempotent, resumable batches. That gives the concurrency semantics of VISION 5.3, crash recovery, and bounded memory for 660k elements without locks.

**Measured volume** (pilot, CodeGraph 1.6.2, measured while writing this design on `codebasetest`): 7,241 files, 115,873 other symbols, 331,393 distinct `(source, target, kind)` edges out of 478,511 edge rows, 365,395 unresolved references that collapse into 40,273 distinct names and 166,648 distinct `(symbol, name, kind)` triples. The `technical/pilot` submission is therefore **163,387 nodes and 498,041 links, about 661k elements**, of which about 207k are declared gaps and about 12,300 links carry only weak (`inference`) evidence. A full `codegraph index` takes 80 to 115 s on the host and peaks at 2.6 GB RSS with default settings, 1.8 GB with `NODE_OPTIONS=--max-old-space-size=1024` and two parse workers (same output). Neo4j 5.26.30 Community writes about 11k nodes/s and 13 to 17k relationships/s in 5000-row `UNWIND` batches on a 512 MB heap.

---

## 1. Repository layout and tooling

```
/                                   pnpm workspace root (files marked S are created by the scaffold only)
├── package.json                    S  scripts, root devDependencies, "packageManager": "pnpm@9.15.9"
├── pnpm-workspace.yaml             S  packages: [server, producers/codegraph]
├── pnpm-lock.yaml                  S  committed; containers install with --frozen-lockfile
├── mise.toml                       S  node = "24.18.0", pnpm = "9.15.9"
├── tsconfig.json                   S  one type-check over the whole monorepo
├── biome.json                      S  lint + format
├── vitest.config.ts                S  projects unit, integration, scale
├── .gitignore, .containerignore    S
├── catalog/                           ontology YAML: <ontology>/<version>.yaml (written with this design)
│   ├── anchors/1.0.0.yaml
│   ├── technical/1.0.0.yaml
│   ├── governance/1.0.0.yaml
│   └── governance/1.1.0.yaml
├── server/                            @kanopai/server — kernel, MCP, CLI, read-layer docs
│   ├── package.json                S  every dependency pre-declared; "exports": {"./contract": "./src/contract/index.ts"}
│   ├── src/contract/               S  SHARED contract types and vocabulary (section 11.1), frozen
│   ├── src/core/                      M1 ids, hashing, meta-ontology engine, principals, errors
│   ├── src/ontology/                  M2 YAML grammar, catalog, item validation, completeness
│   ├── src/store/                     M3 Neo4j drivers, schema, rows, writes and instruction lookups
│   ├── src/submission/                M4 staging, instruction, diff, review, apply, queue, governance
│   ├── src/read/                      M5 bounded read operations
│   ├── src/mcp/, src/cli/, src/main.ts M6 HTTP + MCP, auth, CLI, export/import, startup
│   └── test/                          per-module fixtures; test/neo4j/ harness (M3); test/catalog/ fixture ontologies (M4)
├── producers/codegraph/               @kanopai/producer-codegraph — adapter, smoke test (M7)
│   └── package.json                S
├── compose/                           podman-compose.yml, *.Containerfile, config/ (M7)
└── docs/                              DESIGN.md, MODULES.json, READ-LAYER.md (M5), DECISIONS.md (fr, final), measurements/
```

Tooling, chosen for the fewest moving parts. All versions are exact pins that were checked on the npm registry and Docker Hub on 2026-10-13 and are at least two weeks old, except where noted.

| Concern | Choice | Why |
|---|---|---|
| Runtime | Node **24.18.0** (host version, image `node:24.18.0-bookworm-slim`), ESM, **native type stripping, no build step** | `node server/src/main.ts` runs as is (verified on 24.18.0: no flag, no warning); the same files run in tests and containers; no `dist/` |
| Package manager | pnpm **9.15.9** (host version) via corepack | brief |
| Type checking | `typescript` **5.9.3**, `tsc --noEmit -p tsconfig.json` | `erasableSyntaxOnly` (5.8+) forbids enums, namespaces and parameter properties, which type stripping cannot run. 6.x and 7.x (native port) are avoided as too recent for a one-shot build |
| Lint + format | `@biomejs/biome` **2.5.14** | one binary, one config, replaces ESLint + Prettier |
| Tests | `vitest` **4.1.11**, `@vitest/coverage-v8` **4.1.11** | native TS; `test.projects` (the `vitest.workspace.ts` file is gone in Vitest 4) |
| Types | `@types/node` **24.19.0** | |
| Server runtime deps | `neo4j-driver` **5.28.3**, `@modelcontextprotocol/sdk` **1.30.1**, `zod` **4.6.5**, `yaml` **2.9.1** | four deps. Driver 5.28 is the line built for Neo4j 5.26 LTS. SDK 1.30.1 accepts zod 3.25 or 4 schemas in `registerTool` (checked in its `.d.ts`) |
| Producer runtime deps | `@kanopai/server` (workspace, contract only), `@modelcontextprotocol/sdk` **1.30.1**, `neo4j-driver` **5.28.3** (smoke test only); SQLite via built-in **`node:sqlite`** | CodeGraph reads its own DB with `node:sqlite`; no native module to compile |
| Neo4j | image `docker.io/library/neo4j:5.26.30-community` (arm64 available) | 5.26 LTS; DDL of section 2.3 verified on this exact image |
| CodeGraph | `@colbymchenry/codegraph@1.6.2` (published 2026-10-03, 10 days old: the exception, see section 8.1) | measurement recommendation; the version the user calls "the web version" |

`tsconfig.json` (scaffold):

```json
{
  "compilerOptions": {
    "target": "es2024",
    "lib": ["es2024"],
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "allowImportingTsExtensions": true,
    "noEmit": true,
    "resolveJsonModule": true,
    "isolatedModules": true,
    "skipLibCheck": true,
    "types": ["node"]
  },
  "include": ["server/src", "server/test", "producers/codegraph/src", "producers/codegraph/test", "vitest.config.ts"]
}
```

Conventions that follow from type stripping: relative imports carry the `.ts` extension (`import { nodeId } from "./ids.ts"`); type-only imports use `import type`; no `enum`, `namespace`, parameter properties or decorators; JSON imports use `with { type: "json" }`. The producer imports the contract as `@kanopai/server/contract`; pnpm links the workspace package and Node resolves the symlink to its real path outside `node_modules`, so stripping applies.

Root `package.json` scripts (scaffold):

```json
{
  "lint": "biome check . && tsc --noEmit -p tsconfig.json",
  "format": "biome check --write .",
  "test": "vitest run --project unit --project integration",
  "test:unit": "vitest run --project unit",
  "test:integration": "vitest run --project integration",
  "test:scale": "vitest run --project scale",
  "test:coverage-meta": "vitest run --project unit --coverage.enabled --coverage.include=server/src/core/meta.ts --coverage.thresholds.branches=100 --coverage.thresholds.lines=100",
  "smoke": "node producers/codegraph/src/smoke.ts",
  "kanopai": "node server/src/cli/main.ts"
}
```

Root `devDependencies`: `typescript`, `@biomejs/biome`, `vitest`, `@vitest/coverage-v8`, `@types/node`. `server/package.json`: `"name": "@kanopai/server"`, `"type": "module"`, `"private": true`, `"exports": {"./contract": "./src/contract/index.ts"}`, `"bin": {"kanopai": "./src/cli/main.ts"}`, dependencies as in the table. `producers/codegraph/package.json`: `"name": "@kanopai/producer-codegraph"`, `"type": "module"`, `"private": true`, a `bin` entry for `./src/main.ts`, dependencies `@kanopai/server: "workspace:*"`, the SDK and the driver.

`biome.json` (scaffold): recommended rules, `formatter.indentStyle: "space"`, `indentWidth: 2`, `lineWidth: 120`, `javascript.formatter.quoteStyle: "double"`, `vcs: {enabled: true, clientKind: "git", useIgnoreFile: true}`, and `files.includes: ["**", "!!**/codebasetest", "!!**/node_modules", "!!**/.codegraph", "!!docs/design-candidates"]`. **`codebasetest/` must never be linted, type-checked or tested**: it contains thousands of JS, TS and JSON files. The scaffold verifies it (`biome check . --verbose` lists no file under `codebasetest/`), since both the negated globs and the `.gitignore` integration exclude it.

`vitest.config.ts` (scaffold):

```ts
import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    passWithNoTests: true,
    projects: [
      { test: { name: "unit", include: ["server/src/**/*.test.ts", "server/test/**/*.test.ts", "producers/codegraph/src/**/*.test.ts", "producers/codegraph/test/**/*.test.ts"], environment: "node" } },
      { test: { name: "integration", include: ["server/**/*.itest.ts", "producers/**/*.itest.ts"], globalSetup: ["server/test/neo4j/global-setup.ts"], fileParallelism: false, testTimeout: 120_000, hookTimeout: 300_000 } },
      { test: { name: "scale", include: ["server/test/scale/**/*.stest.ts"], globalSetup: ["server/test/neo4j/global-setup.ts"], fileParallelism: false, testTimeout: 3_600_000, hookTimeout: 300_000 } },
    ],
  },
});
```

`.gitignore` adds `codebasetest/`, `node_modules/`, `.codegraph/`, `*.log`, `.env`, `server/test/.tmp/`. `.containerignore`: `codebasetest/`, `**/node_modules/`, `**/.codegraph/`, `.git/`, `docs/design-candidates/`, `server/test/`, `producers/codegraph/test/`.

**Module stubs (scaffold).** For each module of `MODULES.json`, the scaffold writes the module's `index.ts` with every exported type copied verbatim from the module's `interface` and every exported function or class implemented as `throw new Error("not implemented: <module id>")`. All modules then type-check from day one against each other's real signatures, and each implementer replaces only its own stub. A module agent's acceptance is `pnpm lint` and `pnpm test:unit` green in its worktree; integration tests that need other modules are run by the integration agent after merging in the order of `MODULES.json`.

---

## 2. Neo4j physical schema

The physical schema **is** the logical model (VISION 11.2, brief). Node labels: `Graph`, `Node`, `Anchor` (an extra label on anchor nodes), `Evidence`, `Event`, `Submission`. The only internal label is `_Hub`; internal properties start with `_`. Relationship types: exactly the ten relation classes. Nothing else exists in the database.

### 2.1 Mapping

| Concept (VISION) | Neo4j | Notes |
|---|---|---|
| `graph` | `(:Graph)` | `scope` is a list of anchor ids; no relationship (the only relationship types allowed are the ten classes) |
| `node` | `(:Node)` | `type` = ontology node type; `ontology`, `ontology_version` |
| `anchor` | `(:Node:Anchor)` in graph `anchors` | `natural_key` = anchor id, e.g. `application:pilot`; `anchor_type` = node type |
| `link` | relationship `[:<CLASS>]`, direction source → target | `link_type` = ontology link type; every meta field is a relationship property |
| `evidence` | `(:Evidence)` | referenced from elements by `evidence_ids` (string list), the same mechanism for nodes and links, because a relationship cannot point to a node |
| history event | `(:Event)` | `element_id` property, indexed |
| `submission` and its `graph diff` | `(:Submission)` | the diff is `diff_json`; the staged delta and the plan live on disk |
| `proposal`, catalog releases | `(:Node {type: 'proposal' \| 'ontology_release' ...})` in graph `governance` | the system describes itself with its own means (VISION 7.4); the catalog is visible in the read layer as `ontology_release` nodes |
| hub sequence | `(:_Hub {id: 'hub', seq})` | internal |

`Submission` and `Event` are **not** underscore-prefixed. The brief gives `:_Submission` and `:_Event` as examples of internal labels, but VISION 6.5 puts history in the meta-ontology and VISION 5.2 makes the graph diff a first-class object; the read layer must expose both (decision D04).

### 2.2 Properties

Element properties, identical on `:Node` and on relationships unless marked. All are written by the kernel only; producers set ontology attributes, which are stored as top-level properties next to these and may not use these names (`RESERVED_PROPERTIES`, section 11.1).

| Property | Type | Meaning |
|---|---|---|
| `id` | string | nodes `n-<24 hex>`; links `l-<class>-<24 hex>` (the class in the id lets a lookup by id hit the per-type unique index) |
| `graph_id` | string | partition key |
| `natural_key` | string | producer key, unique per graph and kind |
| `type` (nodes) / `link_type` (links) | string | ontology type |
| `ontology`, `ontology_version` | string | ontology of the graph at write time |
| `label` | string | display label: `label` of the item, else the `label_attribute`, else `natural_key` |
| `label_key` | string or absent | normalized label (NFKC, lower case, trimmed, single spaces); only on node types with `duplicate_check: true` |
| `anchor_ref` | string or absent | nodes only, anchor id |
| `anchor_type` | string | anchor nodes only |
| `confidence` | `hypothesis` \| `asserted` \| `confirmed` | derived (4.3) |
| `status` | `gap` \| `refuted` \| `contradiction` \| `to_confirm` \| `asserted` \| `hypothesis` | derived (4.4) |
| `support_family` | family or absent | strongest effective supporting family (explains the level) |
| `contradicted` | boolean | non-overruled contrary evidence, or endpoint of an active non-overruled `CONTRADICTS` link |
| `fragile` | boolean | nodes: endpoint of an active link **of its own graph** whose `link_state` is not `intact` |
| `partial_floor` | boolean | relies on a graph whose coverage is `partial` (4.3) |
| `contrary_evidence` | boolean | at least one non-overruled evidence with polarity `contradicts` (stored so dependents can be recomputed without loading their evidence) |
| `was_confirmed` | boolean | has been `confirmed` at least once; never cleared |
| `realized_by` | string or absent | nodes only: `<graph>::<natural key>` of the element that realises the node and lifts it to `asserted` (4.3, realisation); absent when nothing realises it |
| `realized_link_level` | `hypothesis` \| `asserted` \| `confirmed` or absent | nodes only, with `realized_by`: the best level among the realising links (4.3). `hypothesis`: every realising link is a guess, the realisation is unverified (`level_basis: "realized_unverified"`, a queue item); absent on a node stored before FRONTEND-ROUND4-BRIEF decision 1, read as verified until instruction re-derives it |
| `agent_verdict`, `agent_verdict_note`, `agent_verdict_at`, `agent_verdict_by` | `unresolvable` \| `resolved`, string, string, string; all absent without a verdict | the newest verdict of a second agentic pass (4.1): what, why, when, which tool principal; cleared when the element changes (an upsert that rewrites it) or a later supporting evidence arrives. Named `agent_verdict` because `verdict` is an attribute of the governance and workshop ontologies |
| `arbitrated`, `arbitrated_by`, `arbitrated_at`, `arbitration_evidence_id`, `arbitration_polarity` | `true`, string, string, string, `supports` \| `contradicts`; all absent without an arbitration | the human arbitration that settles the element (4.6): who deposited the arbitrating evidence, when, its id and polarity |
| `declared_gap` | boolean | the producer declared this element a gap |
| `gap_reason`, `gap_detail` | string or absent | `GAP_REASONS` (11.1) |
| `link_state` | `intact` \| `derived` \| `orphaned` | links only, worst of `source_state` and `target_state` |
| `source_state`, `target_state` | `intact` \| `derived` \| `orphaned` | links only, per endpoint |
| `source_state_cause`, `target_state_cause` | string | `LINK_STATE_CAUSES` |
| `link_state_since`, `link_state_since_version` | string, integer, or absent | submission id and replaced graph's version after it since which the link is not intact (section 4.7); absent when intact |
| `source_derived_to`, `target_derived_to` | string or absent | id of the likely successor of a retired endpoint (information for the link's owner; the link is never re-pointed) |
| `cross_graph_source`, `cross_graph_target` | string or absent | links only: the endpoint's graph id when it differs from the link's graph, else absent. Absent values are not indexed, so the indexes hold only cross-graph links |
| `overruled` | boolean | `CONTRADICTS` links only (4.6) |
| `evidence_ids` | string list | accumulated, never shrunk |
| `previous_keys` | string list or absent | nodes only: renames declared by the producer (4.7) |
| `origin_submission`, `origin_principal`, `origin_team`, `origin_person`, `origin_tool`, `origin_tool_version`, `origin_graph_version`, `created_at` | | origin (VISION 6.1), per element, immutable |
| `origin_imported_from`, `origin_imported_by` | string or absent | set when the element entered through an import (section 9) |
| `updated_in_submission`, `updated_by`, `updated_at` | string | last change |
| `retired`, `retired_in_submission`, `retired_at` | boolean, string, string | tombstone; `retired = false` is written explicitly on every active element so composite indexes can use equality |
| `retired_cause` | string | on a tombstone, why it was retired (`RETIRED_CAUSES`): `replace_scope` (a replace did not re-submit it), `removed` (an explicit remove), `endpoint_removed` (it followed a retired endpoint); absent on tombstones written before it existed; a revival rewrites the property map, so it goes |
| ontology attributes | scalars or homogeneous lists | top-level properties |
| `_content_hash`, `_form_hash` | string | internal: change detection and form detection (4.7) |

Other labels:

- `(:Graph {id, name, ontology, ontology_version, owner, contributors[], scope[], perimeter_covers, perimeter_excludes[], perimeter_depth, perimeter_by?, coverage: 'complete'|'partial', version, version_at, created_at, created_in_submission, state: 'active'|'applying', applying_submission, last_replace_submission, last_replace_at, node_count, link_count, counts_json})`. `counts_json` holds `GraphCounts` (11.1) recomputed at the end of every apply, so reads never count large graphs. `perimeter_by` is the principal whose submission declared the current perimeter (absent on a graph from before it was recorded); the read layer shows it as `perimeter.declared_by`.
- `(:Evidence {id, graph_id, family, declared_family, polarity: 'supports'|'contradicts', target_kind: 'element'|'uri', target_ref, target_element_id?, target_uri?, section?, citation?, note?, resolution: 'resolved'|'unresolved'|'not_applicable', overrules[], overruled_by?, verdict?, verdict_note?, shared, holder_id?, holder_kind?, submission_id, principal, team, created_at})`. `target_ref` is the canonical JSON of the declared target. `shared = true` for catalog evidence cited by many elements (one per submission and catalog key; its target is always a URI); `holder_id` is set for inline evidence (exactly one holder).
- `(:Event {id, element_id, element_kind, graph_id, submission_id, at, kind, from_status?, to_status?, from_confidence?, to_confidence?, from_link_state?, to_link_state?, derived_to?, reason, principal, before_json?, after_json?, audience?, topic?})`. `kind` ∈ `EVENT_KINDS`. A `notification` event has `audience` (one principal id, one team id, or `role:<role>` when the graph's owner is a role, such as `role:steward` for graphs `anchors` and `governance`), `topic`, and its message in `reason` (`Notification.message`); there is one notification event per audience.
- `(:Submission {id, graph_id, status, principal, principal_kind, team, on_behalf_of_person?, on_behalf_of_team?, tool?, tool_version?, tool_run_id?, title, ontology, ontology_version, replace_mode: 'graph'|'anchors'|'none', replace_scope[], creates_graph, keep_contributions, expected_base_version?, base_version?, imported_from?, created_at, closed_at?, instructed_at?, instructed_at_seq?, review_required?, review_reasons[], review_mode?, decided_by?, decided_at?, decision_comment?, approved_diff_hash?, applied_at?, graph_version_after?, item_count, error_count, warning_count, impacted_graphs[], shared_evidence_ids[], diff_json?, diff_hash?, reinstructed_count, apply_step?, apply_offset?, failure?})`.

Invariants enforced by the kernel (Community has no existence or type constraints): a relationship always joins two `:Node`; links never target links (impossible by construction); every element has at least one evidence id; `status`, `confidence` and every derived property are written only by the kernel; every active element has `retired = false`.

### 2.3 Constraints and indexes

Run by `ensureSchema` (M3) at every startup, idempotent, then `CALL db.awaitIndexes(300)`. Every statement below was executed on `neo4j:5.26.30-community`: node uniqueness, composite node uniqueness and relationship uniqueness constraints are all available in Community.

```cypher
CREATE CONSTRAINT graph_id      IF NOT EXISTS FOR (g:Graph)      REQUIRE g.id IS UNIQUE;
CREATE CONSTRAINT node_id       IF NOT EXISTS FOR (n:Node)       REQUIRE n.id IS UNIQUE;
CREATE CONSTRAINT node_key      IF NOT EXISTS FOR (n:Node)       REQUIRE (n.graph_id, n.natural_key) IS UNIQUE;
CREATE CONSTRAINT evidence_id   IF NOT EXISTS FOR (e:Evidence)   REQUIRE e.id IS UNIQUE;
CREATE CONSTRAINT event_id      IF NOT EXISTS FOR (e:Event)      REQUIRE e.id IS UNIQUE;
CREATE CONSTRAINT submission_id IF NOT EXISTS FOR (s:Submission) REQUIRE s.id IS UNIQUE;
CREATE CONSTRAINT hub_id        IF NOT EXISTS FOR (h:_Hub)       REQUIRE h.id IS UNIQUE;

CREATE INDEX node_scope         IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.retired);
CREATE INDEX node_graph_type    IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.type, n.retired);
CREATE INDEX node_graph_status  IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.status, n.retired);
CREATE INDEX node_anchor_ref    IF NOT EXISTS FOR (n:Node) ON (n.anchor_ref, n.retired);
CREATE INDEX node_scope_id        IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.retired, n.id);
CREATE INDEX node_graph_type_id   IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.type, n.retired, n.id);
CREATE INDEX node_graph_status_id IF NOT EXISTS FOR (n:Node) ON (n.graph_id, n.status, n.retired, n.id);
CREATE INDEX node_anchor_ref_id   IF NOT EXISTS FOR (n:Node) ON (n.anchor_ref, n.retired, n.id);
CREATE INDEX node_label_key     IF NOT EXISTS FOR (n:Node) ON (n.label_key);
CREATE TEXT INDEX node_label_text IF NOT EXISTS FOR (n:Node) ON (n.label);
CREATE FULLTEXT INDEX node_scoped_search IF NOT EXISTS FOR (n:Node) ON EACH [n.label, n.natural_key, n.graph_id, n.anchor_ref];
CREATE FULLTEXT INDEX anchor_search IF NOT EXISTS FOR (n:Anchor) ON EACH [n.label, n.natural_key];
CREATE INDEX evidence_target    IF NOT EXISTS FOR (e:Evidence) ON (e.target_element_id);
CREATE INDEX evidence_holder    IF NOT EXISTS FOR (e:Evidence) ON (e.holder_id);
CREATE INDEX event_element      IF NOT EXISTS FOR (e:Event) ON (e.element_id, e.at);
CREATE INDEX event_audience     IF NOT EXISTS FOR (e:Event) ON (e.audience, e.at);
CREATE INDEX event_submission   IF NOT EXISTS FOR (e:Event) ON (e.submission_id);
CREATE INDEX submission_graph   IF NOT EXISTS FOR (s:Submission) ON (s.graph_id, s.status);
CREATE INDEX submission_status  IF NOT EXISTS FOR (s:Submission) ON (s.status);
```

For each relation class `c` with relationship type `R` (`ensureSchema` loops over `RELATION_CLASSES`):

```cypher
CREATE CONSTRAINT link_id_<c>          IF NOT EXISTS FOR ()-[r:<R>]-() REQUIRE r.id IS UNIQUE;
CREATE INDEX      link_scope_<c>       IF NOT EXISTS FOR ()-[r:<R>]-() ON (r.graph_id, r.retired);
CREATE INDEX      link_graph_type_<c>  IF NOT EXISTS FOR ()-[r:<R>]-() ON (r.graph_id, r.link_type, r.retired);
CREATE INDEX      link_graph_status_<c> IF NOT EXISTS FOR ()-[r:<R>]-() ON (r.graph_id, r.status, r.retired);
CREATE INDEX      link_scope_id_<c>    IF NOT EXISTS FOR ()-[r:<R>]-() ON (r.graph_id, r.retired, r.id);
CREATE INDEX      link_graph_type_id_<c> IF NOT EXISTS FOR ()-[r:<R>]-() ON (r.graph_id, r.link_type, r.retired, r.id);
CREATE INDEX      link_graph_status_id_<c> IF NOT EXISTS FOR ()-[r:<R>]-() ON (r.graph_id, r.status, r.retired, r.id);
CREATE INDEX      link_xsrc_<c>        IF NOT EXISTS FOR ()-[r:<R>]-() ON (r.cross_graph_source);
CREATE INDEX      link_xtgt_<c>        IF NOT EXISTS FOR ()-[r:<R>]-() ON (r.cross_graph_target);
```

Observed planner behaviour on 5.26.30, which the queries must respect: a composite index is used only when the query has a predicate on **every** indexed property (a predicate on `graph_id` alone falls back to a label scan, hence `node_scope` and `link_scope_<c>`); `MATCH ()-[r:DEPENDS_ON {id: $id}]->()` uses `DirectedRelationshipUniqueIndexSeek`; `WHERE n.id IN $ids` uses `NodeUniqueIndexSeek`; keyset pages run on the `_id` indexes, which end with `id`: with an equality on every other property of the index, `AND n.id > $after ... ORDER BY n.graph_id, n.retired, n.id LIMIT k` (every property of the index, in its order) is planned as an index seek followed by a plain `Limit`, so a page reads only its own rows. `ORDER BY n.id` alone is planned as a `Top` over the whole rest of the partition, which every page would pay again (about 166k gap links of class `depends_on` on pilot, over 800 pages of 200): the read-layer EXPLAIN test refuses a `Top` or a `Sort` on a keyset query. The same holds for the natural-key pages of `find_elements` (`natural_key_prefix`): an equality on `graph_id` and a range on `natural_key`, ordered by both, on the index of the constraint `node_key`; the EXPLAIN test treats them as keyset queries. A predicate `IN` on a property before `id` breaks the id order, so `list_gaps` runs one keyset segment per status and `find_elements` with `include_retired` one per value of `retired`. The `_id` indexes do not replace the shorter ones: a composite index needs a predicate on every property, and the kernel's partition counts and lookups, the completeness queries and the export's anchor lookup have none on `id`. Every query of section 6 must show an index seek, never `AllNodesScan` or `NodeByLabelScan` (tested with `EXPLAIN`, section 12). Plans flip to index scans or label scans while index statistics are stale (right after a bulk write, or on an empty index), so the kernel and the read layer name the index in a `USING INDEX SEEK` hint, and relationship patterns leave their endpoints unlabelled (`(a)-[r:R]->(b)`). An `EXISTS { MATCH (n)-[r:R]-() WHERE r.graph_id = ... AND r.retired = false }` subquery was planned, on stale statistics, as a relationship index seek per outer row (about 2000 times the db hits of an expansion on 20k nodes and 15k links), so the completeness queries test a node's links with a pattern comprehension without predicates, `none(r IN [(n)<-[x:R]-() | x] WHERE ...)`, which can only expand from the node. Two store lookups are exempt: `graphsScopedOn` and `graphsWithScope` test list membership in `g.scope`, which no index serves, and scan the `Graph` label (one node per graph).

The fulltext indexes never serve a hub-wide search: `find_anchors` queries `anchor_search`, which holds the anchors only, and `search_existing` puts its partitions into the Lucene query of `node_scoped_search` (`(label:(t t*) OR natural_key:(t t*)) AND (anchor_ref:"<anchor>" OR graph_id:"<scoped graph>" ...)`), so the index returns the hits of those partitions only; the exact Cypher predicates stay, since a tokenized phrase can also match a longer value. `ensureSchema` first drops `node_search`, the earlier fulltext index without partition fields (`IF NOT EXISTS` never redefines an index).

Link natural keys are not indexed: the deterministic id is the lookup path. Relationship uniqueness on `(graph_id, natural_key)` is therefore unnecessary.

---

## 3. Ontology YAML format

### 3.1 Grammar

One file per ontology and version: `catalog/<ontology>/<version>.yaml`, loaded at startup (M2). The loader parses with `yaml` 2.9.1 `parse(text, { merge: true, uniqueKeys: true })`, so YAML anchors, aliases and merge keys (`<<:`) are allowed and expanded; top-level keys starting with `x-` only hold YAML anchors and are dropped after expansion. The expanded document is then validated by a zod schema. A malformed file aborts startup with every issue listed as `<file>: <path>: <message>`. `get_ontology` serves the **expanded** document, so agents never need to know merge semantics.

`audience` (optional, one value or a list of two distinct values) says who can unblock what is pending in the graphs of
the ontology. The loader exposes it as a list (`Ontology.audience`, empty when absent); an ontology without the key takes
its entry in the server's default table (`compose/config/audiences.yaml`, `KANOPAI_AUDIENCES`, an absent file is an empty
table), resolved by `audienceOf`. `get_catalog` and `get_ontology` return the resolved list.

```yaml
kanopai_ontology: 1                    # grammar version (this section)
ontology: <name>                       # ^[a-z][a-z0-9_]*$, equals the directory name
version: <semver>                      # equals the file name without .yaml
status: published | deprecated
description: <text>                    # written for agents: what a graph of this ontology contains, how to write to it
proposal: <natural key>                # optional: governance proposal it comes from (proposal:...)
audience: business | technical | governance | [<audience>, <audience>]   # optional: who unblocks what is pending in its graphs
graph:
  scope_anchor_types: [<anchor_type>...]   # a graph's scope holds exactly one anchor of each listed type; [] = global scope
  cardinality: single | one_per_scope | many_per_scope | many   # single: one graph hub-wide, id = id_pattern; one_per_scope: one graph per scope; many_per_scope: several, the scope's id with an optional "-<suffix>"
  id_pattern: <template>               # "{x}" = slug (part after ':') of the scope anchor of type x, e.g. "technical/{application}"; many_per_scope ends with "[-{<name>}]", e.g. "database/{application}[-{schema}]"
  default_owner: submitter_team | "role:steward"
  always_review: <bool>                # true: never auto-approved (anchors)
  replace: graph | anchors | none      # what replace_scope may be: "graph" only, anchors or "graph", or nothing (deltas only)
type_groups:                           # optional named sets, referenced as "@<group>"; groups may contain groups
  <group>: [<node_type> | "@<group>", ...]
node_types:
  <type>:                              # ^[a-z][a-z0-9_]*$
    description: <text>                # required
    natural_key: { template: <text>, example: <text>, pattern: <regex>? }   # template and example document the key for agents; pattern is enforced
    label_attribute: <attr>            # optional: label when the item has none
    anchor: inherit | required | optional | self   # inherit: anchored by the graph scope; required/optional: anchor_ref; self: the node is an anchor
    anchor_types: [<anchor_type>...]   # for required/optional: allowed anchor_ref types; for self: the anchor type this node is
    gap: never | allowed | always      # whether items of this type may (allowed) or must (always) declare a gap
    resolves_evidence: [<family>...]   # evidence of these families resolves when it targets a node of this type (VISION 6.2)
    writers: ["role:steward"]          # optional: only principals with this role may upsert this type
    duplicate_check: <bool>            # default false: the instruction reports created nodes whose normalized label matches an existing node
    form: [<attr>...]                  # default []: a change of these attributes is a change of form; links of other graphs to the node become derived
    fingerprint: <attr>                # optional: a declared string attribute holding a fingerprint of the element's body; a changed value flags links of other graphs "to review" (4.7, cause code_changed)
    fallback_keys: [[<attr>...], ...]  # default [], at most 3: a retired node with exactly one created node of the same type sharing these values makes links of other graphs derived (4.7)
    locator: [<attr>...]               # default []: attributes that locate the element (returned with shared evidence)
    attributes:
      <attr>: { type: string|text|integer|number|boolean|date|enum|"string[]"|"integer[]", required: <bool>, volatile: <bool>,
                values: [...] (enum only), max_length: <int>, description: <text> }
link_types:
  <type>:
    class: contains|precedes|depends_on|implements|concerns|decides|contradicts|same_as|derives_from|denotes   # required, exactly one
    description: <text>
    source: [<endpoint>...]
    target: [<endpoint>...]
    gap: never | allowed | always
    typical: ["<endpoint>-><endpoint>", ...]   # optional, non-blocking: other shapes are counted in the diff as atypical_endpoints
    writers: ["role:steward"]
    locator: [<attr>...]
    attributes: { ... }                # same grammar as node attributes
constraints:                           # the fixed vocabulary of VISION 7.1; any other kind is a load error
  - { id: <id>, kind: node_has_link_of_class, node_types: [<type>|"@group"...], class: <class>, direction: out|in|any, description: <text> }
  - { id: <id>, kind: node_has_anchor_ref,    node_types: [...], anchor_type: <anchor_type>, description: <text> }
  - { id: <id>, kind: link_target_resolved_or_gap, link_types: [<type>...], description: <text> }
  - { id: <id>, kind: node_has_attribute,     node_types: [...], attribute: <attr>, description: <text> }
```

**Endpoints.** `<type>` and `@<group>` designate node types of **this ontology in the same graph**; `*` designates any node type of this ontology in the same graph. `<ontology>/<type>`, `<ontology>/@<group>` and `<ontology>/*` designate node types of another (or the same) ontology **in any graph**: this is how a cross-graph link is declared. Anchors are `anchors/<anchor_type>` or `anchors/*`. A technical link can therefore never leave its graph: all technical endpoints are bare names (VISION 4.3).

**Rules the loader enforces.** Names match `^[a-z][a-z0-9_]*$`; attribute names are not in `RESERVED_PROPERTIES` and do not start with `_`; every link type has exactly one valid class; every endpoint, group, `form`, `fallback_keys`, `locator`, `label_attribute` and constraint reference resolves; `fingerprint` names a declared attribute of the type whose type is `string`; a cross-ontology endpoint names a loaded ontology (load order is alphabetical; references are checked after all files are parsed); `id_pattern` placeholders are scope anchor types; `cardinality: single` implies `scope_anchor_types: []` and an `id_pattern` without placeholders; `cardinality: many_per_scope` requires an `id_pattern` ending with the documented suffix `[-{<name>}]` (`<name>` matches `^[a-z][a-z0-9_]*$` and is not a scope anchor type: it names what the suffix stands for), and no other cardinality may end with one; `anchor: self` only in the `anchors` ontology; at most 3 fallback keys.

**Graph ids of a scope** (`graphIdFor`, `graphIdFits`): the scope gives one id, `id_pattern` filled with the slugs of its
anchors, without the suffix part. For `one_per_scope` the graph id must be that id. For `many_per_scope` it is that id or
that id followed by `-` and a suffix matching `^[a-z0-9][a-z0-9-]*$`: with `database@1.1.0` and the scope
`application:toyapp`, `repository:toyapp`, both `database/toyapp` and `database/toyapp-audit` are valid, and
`database/toyapp_audit` or `database/other-audit` are `graph_id_mismatch`. Every graph is otherwise on its own: its
scope, owner, `write.graphs` glob, replacement and version are per graph, and the views select graphs by ontology and
scope. `many` (no shipped ontology uses it) checks the id syntax only (DECISIONS 2.2).

**Rules the validator enforces on items (strict validation, free enrichment, VISION 7.1).**

- Unknown node or link type: error `unknown_type`. Declared attribute with the wrong type, a value outside `values`, a string over `max_length`: error. Missing `required` attribute: error. A gap declaration on a type with `gap: never`, or no gap on `gap: always`: error. `anchor: required` without `anchor_ref`, or an `anchor_ref` of a type not listed: error. A `natural_key.pattern` mismatch: error. An item of a type with `writers` from a principal without the role: error `forbidden_type`.
- **Free enrichment**: an undeclared attribute is accepted when its name matches `^[a-z][a-z0-9_]*$`, is not reserved, and its value is a scalar or a homogeneous list of scalars. When the name is within Damerau-Levenshtein distance 2 of a declared attribute of the type (for example `qualifed_name`), a **warning** `possible_typo` is returned with the hint `did you mean "qualified_name"?`. Warnings never block; they appear in `submission_append`, `validate_delta` and the diff.
- Attribute values: `date` is an ISO 8601 date or date-time string; `text` is a string up to 100,000 characters unless `max_length` says otherwise; JSON objects are rejected (Neo4j cannot store maps).

**Hashes** (M2, used by instruction and apply):

- `formHash(type, attributes, anchor_ref)` = `stableHash({type, form: {a: attributes[a] for a in form}, anchor_ref})`. For a type with `form: []` the form hash depends only on the type and the anchor: renaming an anchor's display name, or editing a file's content, never makes other graphs' links `derived`.
- `contentHash(item)` = `stableHash` of the type, label, anchor_ref, gap, previous_keys, every attribute (volatile ones included) and, for links, the endpoint ids. Evidence is not part of the content hash; it is handled separately (5.4).
- The **fingerprint** is not a hash of the kernel: the producer computes it from the source (technical@1.1.0 declares `fingerprint: body_hash` on symbols and `fingerprint: content_hash` on files, 8.4) and the kernel only compares the stored and the new value at instruction (5.4). It is meant to be `volatile`, so a change rewrites the element without an event, and kept out of `form`, so it never makes a link `derived` by `form_changed`.
- `fallbackKeyHashes(type, attributes)` = one `stableHash({type, key_index, values})` per declared fallback key, or `""` when one of its attributes is absent.

**Versioning.** Changing a file means publishing a new version (a new file). A graph records its `ontology_version`. A submission declares `ontology: "<name>@<version>"`; it must equal the graph's version, or be a newer published version of the same ontology, in which case it requires `replace_scope: "graph"` (a re-submission migrates the graph) and is never auto-approved (reason `ontology_version_change`). Deprecated versions stay loadable so existing graphs keep validating.

**Family resolvability.** A family F is *resolvable* when at least one loaded node type lists F in `resolves_evidence`. With this catalog, `code` (technical symbols and files) and `configuration` (technical files) are resolvable; `contract` and `document` are not yet, so they are accepted as declared until an ontology carries such objects (VISION 6.2, "dès qu'un graphe porte ces objets"). `human`, `tool` and `inference` are verified through the principal, not through resolution (4.2).

### 3.2 Built-in node type `unresolved_anchor`

The kernel injects this node type into **every** ontology except `anchors` (it is not written in the YAML files):

```yaml
unresolved_anchor:
  description: A pivot object that has no anchor yet (VISION 4.4). Always a gap; the list of these gaps is the list of anchors to create.
  anchor: inherit
  gap: always
  label_attribute: name
  natural_key: { template: "unresolved_anchor:{anchor_type}:{slug}", example: "unresolved_anchor:application:billing", pattern: "^unresolved_anchor:(application|repository|external_system|project|workshop|team):[a-z0-9][a-z0-9._-]{0,62}$" }
  form: []
  fallback_keys: []
  locator: []
  attributes:
    anchor_type: { type: enum, values: [application, repository, external_system, project, workshop, team], required: true }
    name:        { type: string, required: true }
    hint:        { type: text, description: "What the producer knows about the object." }
```

Wherever an endpoint list accepts an `anchors/<x>` type, an `unresolved_anchor` node **of the submitting graph** whose `anchor_type` is `x` is accepted instead. A `node_has_anchor_ref` constraint is satisfied by neither: such a node shows up as a violation and as a gap. This makes "an object without an anchor is declared unresolved" work in any ontology without extra declarations.

### 3.3 `catalog/anchors/1.0.0.yaml`

```yaml
# KanopAI catalog: anchor registry (VISION 4.4). Grammar: docs/DESIGN.md section 3.1.
kanopai_ontology: 1
ontology: anchors
version: 1.0.0
status: published
description: >
  The anchor registry: the pivot objects of the information system, with identifiers shared
  by every team (VISION 4.4). Exactly one graph of this ontology exists, with id "anchors".
  Every submission to it is reviewed by a catalog steward; it is never auto-approved.
  The natural key of an anchor is "<anchor_type>:<slug>", where slug uses lowercase letters,
  digits, ".", "_" and "-" (for example "application:pilot").
  Before proposing an anchor, call find_anchors with its name and aliases: the instruction
  reports probable duplicates by name, but only a human can decide that two names are one object.
  An object that has no anchor yet is declared by producers as an unresolved_anchor gap in their
  own graph; the list of those gaps is the list of anchors to create.

graph:
  scope_anchor_types: []
  cardinality: single
  id_pattern: anchors
  default_owner: "role:steward"
  always_review: true
  replace: none

# YAML anchors below are holders for merge keys; top-level keys starting with "x-" are ignored by the loader.
x-anchor-attributes: &anchor_attributes
  name:         { type: string, required: true, max_length: 200, description: "Display name, as people say it." }
  description:  { type: text, description: "What the object is, in one or two sentences." }
  aliases:      { type: "string[]", description: "Other names in use (acronyms, trigrams, legacy names). Used by search before create." }
  external_ids: { type: "string[]", description: "Identifiers in enterprise repositories, written 'system:id' (for example 'cmdb:APP-0042')." }

x-anchor-type: &anchor_type
  anchor: self
  gap: never
  label_attribute: name
  duplicate_check: true
  form: []
  fallback_keys: []
  locator: []

node_types:
  application:
    <<: *anchor_type
    description: An application of the information system, a deployable software system that someone answers for.
    anchor_types: [application]
    natural_key: { template: "application:{slug}", example: "application:pilot", pattern: "^application:[a-z0-9][a-z0-9._-]{0,62}$" }
    attributes:
      <<: *anchor_attributes
      lifecycle: { type: enum, values: [planned, active, decommissioning, retired], description: "Lifecycle stage, when known." }

  repository:
    <<: *anchor_type
    description: A source code repository. A technical graph is scoped on one application and one repository.
    anchor_types: [repository]
    natural_key: { template: "repository:{slug}", example: "repository:pilot", pattern: "^repository:[a-z0-9][a-z0-9._-]{0,62}$" }
    attributes:
      <<: *anchor_attributes
      url:            { type: string, description: "Clone URL, when there is one." }
      default_branch: { type: string }

  external_system:
    <<: *anchor_type
    description: A system outside the analysed estate (vendor package, partner system, SaaS) that applications exchange with.
    anchor_types: [external_system]
    natural_key: { template: "external_system:{slug}", example: "external_system:swift-network", pattern: "^external_system:[a-z0-9][a-z0-9._-]{0,62}$" }
    attributes:
      <<: *anchor_attributes
      vendor: { type: string }

  project:
    <<: *anchor_type
    description: A transformation project or mission (migration, decommissioning, takeover, scoping).
    anchor_types: [project]
    natural_key: { template: "project:{slug}", example: "project:pilot-migration", pattern: "^project:[a-z0-9][a-z0-9._-]{0,62}$" }
    attributes:
      <<: *anchor_attributes
      starts_on: { type: date, description: "ISO 8601 date." }
      ends_on:   { type: date, description: "ISO 8601 date." }

  workshop:
    <<: *anchor_type
    description: A dated workshop session or series. Human evidence (family human) usually cites a workshop.
    anchor_types: [workshop]
    natural_key: { template: "workshop:{slug}", example: "workshop:2026-10-13-pilot-scoping", pattern: "^workshop:[a-z0-9][a-z0-9._-]{0,62}$" }
    attributes:
      <<: *anchor_attributes
      held_on:      { type: date, required: true, description: "ISO 8601 date of the (first) session." }
      participants: { type: "string[]", description: "Names or team ids of the participants." }

  team:
    <<: *anchor_type
    description: A team of the client or of the delivery organisation that owns graphs or produces content.
    anchor_types: [team]
    natural_key: { template: "team:{slug}", example: "team:pilot-dev", pattern: "^team:[a-z0-9][a-z0-9._-]{0,62}$" }
    attributes:
      <<: *anchor_attributes

link_types:
  application_has_repository:
    class: contains
    description: The application's code lives in this repository.
    source: [application]
    target: [repository]
    gap: never

  project_has_workshop:
    class: contains
    description: The workshop belongs to the project.
    source: [project]
    target: [workshop]
    gap: never

  project_concerns:
    class: concerns
    description: The project is about this application, repository or external system.
    source: [project]
    target: [application, repository, external_system]
    gap: never

  workshop_concerns:
    class: concerns
    description: The workshop is about this application, repository or external system.
    source: [workshop]
    target: [application, repository, external_system]
    gap: never

  team_responsible_for:
    class: concerns
    description: The team answers for this application or repository (informative; write rights live in the principals file).
    source: [team]
    target: [application, repository]
    gap: never

  same_anchor:
    class: same_as
    description: >
      Two anchors designate one object (a merge, VISION 14). Both anchors stay addressable and
      everything that points to either keeps working; nothing is re-pointed.
    source: ["*"]
    target: ["*"]
    gap: never
    attributes:
      reason: { type: text, required: true, description: "Why the two anchors are the same object." }

constraints:
  - id: application_has_repository
    kind: node_has_link_of_class
    node_types: [application]
    class: contains
    direction: out
    description: Every application is linked to at least one repository.
  - id: anchors_are_named
    kind: node_has_attribute
    node_types: [application, repository, external_system, project, workshop, team]
    attribute: name
    description: Every anchor has a display name.
  - id: workshops_are_dated
    kind: node_has_attribute
    node_types: [workshop]
    attribute: held_on
    description: Every workshop has a date.
```

### 3.4 `catalog/technical/1.0.0.yaml` (frozen from CodeGraph 1.6.2)

CodeGraph 1.6.2 declares 23 `NODE_KINDS` and 13 `EDGE_KINDS` (1.6.2 adds `navigates`), and `ReferenceKind = EdgeKind | "function_ref"`. The file has one node type per node kind plus `unresolved_reference`, one link type per edge kind plus one `unresolved_<kind>` gap link type per reference kind: 24 node types, 27 link types. An M2 test reads the kind lists from a fixture copied from CodeGraph 1.6.2 `dist/types.d.ts` (npm package `@colbymchenry/codegraph`) and asserts this coverage.

**`catalog/technical/1.1.0.yaml`** is a copy of the file below that adds only the symbol attribute `body_hash` (string, optional, volatile), `fingerprint: body_hash` on the shared symbol definition and `fingerprint: content_hash` on `file` (3.1, 4.7, 8.4). The code reader and the demo Groovy reader emit 1.1.0; the VISION 10 scenario stays on 1.0.0. A 1.0.0 graph migrates at its next reader run, reviewed once for `ontology_version_change`, and no link is flagged by that run.

```yaml
# KanopAI catalog: technical graph of one application, frozen from CodeGraph 1.6.2.
# Grammar: docs/DESIGN.md section 3.1. Mapping from the CodeGraph SQLite schema: section 8.
kanopai_ontology: 1
ontology: technical
version: 1.0.0
status: published
description: >
  Technical graph of one application and one repository, produced by CodeGraph 1.6.2
  (SQLite schema 11, extraction 27) and frozen as is: one node type per CodeGraph node kind,
  one link type per CodeGraph edge kind, plus gap types for what CodeGraph could not resolve
  or read. A graph of this ontology is replaced as a whole on every re-index
  (replace_scope "graph"). Every link of this ontology joins two nodes of the same graph:
  a technical graph never contains a link to another application (VISION 4.3).
  Natural keys are composed by the producer: "<kind>:<file_path>#<qualified_name>" for symbols,
  with "~<n>" appended for the n-th further symbol that shares kind, file and qualified name
  (C++ overloads), ordered by position in the file; "file:<path>" for files;
  "unresolved:<reference_name>" for names CodeGraph saw but could not resolve.
  Line numbers and the CodeGraph id are citations stored as attributes, never identity.
  Evidence: CodeGraph's run is "tool" evidence (level asserted); references resolved by name
  matching below confidence 0.6, fuzzy matching or heuristic synthesis are "inference"
  (level hypothesis).

graph:
  scope_anchor_types: [application, repository]
  cardinality: one_per_scope
  id_pattern: "technical/{application}"
  default_owner: submitter_team
  always_review: false
  replace: graph

type_groups:
  symbol: [module, class, struct, interface, trait, protocol, function, method, property, field, variable,
           constant, enum, enum_member, type_alias, namespace, parameter, import, export, route, component, union]
  code: ["@symbol", file]
  type_like: [class, struct, interface, trait, protocol, enum, union, type_alias]
  callable: [function, method, route, component]
  container: [file, module, namespace, class, struct, interface, trait, protocol, enum, union, function, method, component]

# Holders for YAML merge keys; top-level keys starting with "x-" are ignored by the loader.
x-symbol-attributes: &symbol_attributes
  name:            { type: string, required: true, description: "Short name as CodeGraph gives it." }
  qualified_name:  { type: string, required: true, description: "Qualified name (Class::member, package.Class.member)." }
  file_path:       { type: string, required: true, description: "Path of the declaring file, relative to the repository root, with '/' separators." }
  language:        { type: string, required: true, description: "cpp, c, java, typescript, javascript, python, ... as CodeGraph gives it." }
  key_ordinal:     { type: integer, description: "n of the '~n' natural-key suffix; absent for the first symbol of its (kind, file, qualified name)." }
  signature:       { type: string, description: "Empty for most C and C++ symbols in CodeGraph 1.6.2." }
  return_type:     { type: string }
  visibility:      { type: string, description: "public, protected, private, or absent." }
  is_exported:     { type: boolean }
  is_async:        { type: boolean }
  is_static:       { type: boolean }
  is_abstract:     { type: boolean }
  decorators:      { type: "string[]" }
  type_parameters: { type: "string[]" }
  docstring:       { type: text, max_length: 4000, description: "Truncated to 4000 characters. Latin-1 sources show U+FFFD here." }
  start_line:      { type: integer, required: true, volatile: true, description: "First line of the declaration. A citation, never identity." }
  end_line:        { type: integer, required: true, volatile: true }
  start_column:    { type: integer, volatile: true }
  end_column:      { type: integer, volatile: true }
  codegraph_id:    { type: string, required: true, volatile: true, description: "CodeGraph node id, kind:sha256(file:kind:name:start_line); changes on every line shift." }

x-symbol: &symbol
  anchor: inherit
  gap: never
  label_attribute: qualified_name
  resolves_evidence: [code]
  natural_key:
    template: "{kind}:{file_path}#{qualified_name}[~{n}]"
    example: "method:Libraries/LibTaxDll/Taxdll/CTaxRate.cpp#CTaxRate::Read"
  form: [signature, return_type, visibility, is_static, is_abstract, is_async, type_parameters]
  fallback_keys:
    - [qualified_name]
    - [file_path, start_line]
  locator: [file_path, start_line, end_line]
  attributes: *symbol_attributes

x-edge-attributes: &edge_attributes
  occurrences:        { type: integer, required: true, volatile: true, description: "Number of CodeGraph edge rows (call sites) merged into this link." }
  strong_occurrences: { type: integer, required: true, volatile: true, description: "Occurrences resolved deterministically: provenance not heuristic, resolvedBy not fuzzy, and confidence absent or >= 0.6." }
  max_confidence:     { type: number, description: "Highest CodeGraph metadata.confidence among the occurrences; absent for structural edges." }
  min_confidence:     { type: number }
  resolved_by:        { type: "string[]", description: "Distinct CodeGraph metadata.resolvedBy values among the occurrences." }
  provenance:         { type: string, description: "'heuristic' when at least one occurrence was synthesized by CodeGraph." }
  first_line:         { type: integer, volatile: true, description: "First occurrence line in the source file (citation)." }
  sites:              { type: "string[]", volatile: true, description: "Up to 8 occurrences 'line:col' in the source file (citations)." }

x-edge: &edge
  source: ["@code"]
  target: ["@code"]
  gap: never
  locator: [first_line, sites]
  attributes: *edge_attributes

x-unresolved-attributes: &unresolved_attributes
  reference_kind: { type: string, required: true, description: "CodeGraph unresolved_refs.reference_kind." }
  occurrences:    { type: integer, required: true, volatile: true, description: "Number of unresolved_refs rows merged into this link." }
  first_line:     { type: integer, volatile: true }
  sites:          { type: "string[]", volatile: true, description: "Up to 8 occurrences 'line:col' (citations)." }
  candidates:     { type: "string[]", description: "CodeGraph candidates, at most 10 (always empty in 1.6.2 on pilot)." }

x-unresolved: &unresolved
  source: ["@code"]
  target: [unresolved_reference]
  gap: always
  locator: [first_line, sites]
  attributes: *unresolved_attributes

node_types:
  file:
    description: >
      A source file seen by CodeGraph. A file CodeGraph could not read (size_exceeded, parse_error)
      is a declared gap of reason unsupported_format or parse_failure: it exists, its content is not represented.
    anchor: inherit
    gap: allowed
    label_attribute: path
    resolves_evidence: [code, configuration]
    natural_key: { template: "file:{path}", example: "file:Libraries/LibTaxDll/Taxdll/CTaxRate.cpp" }
    form: []
    fallback_keys:
      - [content_hash]
    locator: [path]
    attributes:
      path:         { type: string, required: true, description: "Path relative to the repository root." }
      language:     { type: string, required: true }
      content_hash: { type: string, required: true, volatile: true, description: "sha256 of the file read as UTF-8 by CodeGraph." }
      size:         { type: integer, volatile: true }
      node_count:   { type: integer, volatile: true }
      generated:    { type: boolean, description: "CodeGraph flags the file as generated code." }
      index_errors: { type: "string[]", description: "CodeGraph error codes for this file (size_exceeded, parse_error)." }
      codegraph_id: { type: string, volatile: true, description: "CodeGraph file id ('file:' + path); absent when CodeGraph produced no file node." }

  module:      { <<: *symbol, description: "A module." }
  class:       { <<: *symbol, description: "A class. Many pilot C++ classes have no class node: their export macro defeats the C++ grammar; their methods are contained by the file." }
  struct:      { <<: *symbol, description: "A struct." }
  interface:   { <<: *symbol, description: "An interface." }
  trait:       { <<: *symbol, description: "A trait." }
  protocol:    { <<: *symbol, description: "A protocol." }
  function:    { <<: *symbol, description: "A free function." }
  method:      { <<: *symbol, description: "A method, including out-of-line C++ definitions (qualified name Class::method)." }
  property:    { <<: *symbol, description: "A property." }
  field:       { <<: *symbol, description: "A field." }
  variable:    { <<: *symbol, description: "A variable." }
  constant:    { <<: *symbol, description: "A constant." }
  enum:        { <<: *symbol, description: "An enumeration." }
  enum_member: { <<: *symbol, description: "An enumeration member." }
  type_alias:  { <<: *symbol, description: "A type alias (typedef, using)." }
  namespace:   { <<: *symbol, description: "A namespace or package." }
  parameter:   { <<: *symbol, description: "A parameter." }
  import:      { <<: *symbol, description: "One import or #include statement; name and qualified name are the imported text." }
  export:      { <<: *symbol, description: "An export statement." }
  route:       { <<: *symbol, description: "A framework route (HTTP or UI)." }
  component:   { <<: *symbol, description: "A UI component." }
  union:       { <<: *symbol, description: "A union." }

  unresolved_reference:
    description: >
      A name the code refers to that CodeGraph could not resolve to a symbol of this repository.
      Always a gap. Reason external_dependency when no symbol of the repository has this short name
      (C library, MFC, JDK, third-party code: outside the indexed perimeter); reason unresolved_target
      when a symbol with this short name exists but CodeGraph could not tell which one is meant.
    anchor: inherit
    gap: always
    label_attribute: reference_name
    natural_key: { template: "unresolved:{reference_name}", example: "unresolved:strcmp" }
    form: []
    fallback_keys: []
    locator: []
    attributes:
      reference_name:         { type: string, required: true, description: "The unresolved name as written (may be qualified)." }
      name_tail:              { type: string, description: "Last segment of the name." }
      reference_kinds:        { type: "string[]", required: true, description: "Distinct reference kinds under which the name was seen." }
      languages:              { type: "string[]" }
      declared_in_repository: { type: boolean, required: true, description: "True when some symbol of the repository has name_tail as its short name." }
      occurrences:            { type: integer, required: true, volatile: true, description: "Number of unresolved_refs rows with this name." }
      referencing_symbols:    { type: integer, required: true, volatile: true, description: "Number of distinct symbols that refer to this name." }

link_types:
  contains:
    <<: *edge
    class: contains
    description: "CodeGraph 'contains': structural containment (file contains class, class contains method)."
    typical: ["@container->@symbol"]
  calls:
    <<: *edge
    class: depends_on
    description: "CodeGraph 'calls': the source calls the target."
    typical: ["@callable->@callable", "file->@callable", "variable->@callable", "field->@callable", "property->@callable"]
  imports:
    <<: *edge
    class: depends_on
    description: "CodeGraph 'imports': the source imports or includes the target."
    typical: ["file->@code", "namespace->@code", "module->@code"]
  exports:
    <<: *edge
    class: depends_on
    description: "CodeGraph 'exports': a module needs what it exports."
    typical: ["file->@code", "module->@code"]
  extends:
    <<: *edge
    class: depends_on
    description: "CodeGraph 'extends': inheritance. A subtype does not work without its base, so the class is depends_on."
    typical: ["@type_like->@type_like"]
  implements:
    <<: *edge
    class: implements
    description: "CodeGraph 'implements': the source realises the target interface."
    typical: ["@type_like->@type_like"]
  references:
    <<: *edge
    class: depends_on
    description: "CodeGraph 'references': the source refers to the target (value, type or function reference)."
  type_of:
    <<: *edge
    class: depends_on
    description: "CodeGraph 'type_of': the declared type of the source is the target."
    typical: ["@symbol->@type_like"]
  returns:
    <<: *edge
    class: depends_on
    description: "CodeGraph 'returns': the source returns the target type."
    typical: ["@callable->@type_like"]
  instantiates:
    <<: *edge
    class: depends_on
    description: "CodeGraph 'instantiates': the source creates an instance of the target."
    typical: ["@code->@type_like", "@code->method"]
  overrides:
    <<: *edge
    class: implements
    description: "CodeGraph 'overrides': the source realises the member it overrides."
    typical: ["@callable->@callable", "property->property", "field->field"]
  decorates:
    <<: *edge
    class: depends_on
    description: "CodeGraph 'decorates': source = decorated element, target = decorator or annotation; the decorated element depends on it."
  navigates:
    <<: *edge
    class: depends_on
    description: "CodeGraph 'navigates': a screen transition from the code that pushes a route to the route or screen."
    typical: ["@callable->route", "@callable->component", "component->route"]

  unresolved_calls:        { <<: *unresolved, class: depends_on, description: "An unresolved 'calls' reference. Always a gap." }
  unresolved_imports:      { <<: *unresolved, class: depends_on, description: "An unresolved 'imports' reference (for example an #include of a header outside the repository). Always a gap." }
  unresolved_exports:      { <<: *unresolved, class: depends_on, description: "An unresolved 'exports' reference. Always a gap." }
  unresolved_extends:      { <<: *unresolved, class: depends_on, description: "An unresolved base type. Always a gap." }
  unresolved_implements:   { <<: *unresolved, class: implements, description: "An unresolved implemented interface. Always a gap." }
  unresolved_references:   { <<: *unresolved, class: depends_on, description: "An unresolved 'references' reference. Always a gap." }
  unresolved_type_of:      { <<: *unresolved, class: depends_on, description: "An unresolved declared type. Always a gap." }
  unresolved_returns:      { <<: *unresolved, class: depends_on, description: "An unresolved return type. Always a gap." }
  unresolved_instantiates: { <<: *unresolved, class: depends_on, description: "An unresolved instantiated type. Always a gap." }
  unresolved_overrides:    { <<: *unresolved, class: implements, description: "An unresolved overridden member. Always a gap." }
  unresolved_decorates:    { <<: *unresolved, class: depends_on, description: "An unresolved decorator or annotation (for example a JPA annotation). Always a gap." }
  unresolved_navigates:    { <<: *unresolved, class: depends_on, description: "An unresolved navigation target. Always a gap." }
  unresolved_function_ref: { <<: *unresolved, class: depends_on, description: "An unresolved function reference (CodeGraph reference kind function_ref). Always a gap." }
  unresolved_contains:     { <<: *unresolved, class: contains, description: "An unresolved container reference. Always a gap." }

constraints:
  - id: symbols_are_contained
    kind: node_has_link_of_class
    node_types: ["@symbol"]
    class: contains
    direction: in
    description: Every symbol sits in a file or in another symbol.
  - id: files_have_language
    kind: node_has_attribute
    node_types: [file]
    attribute: language
    description: Every file has a language.
  - id: references_resolved_or_gap
    kind: link_target_resolved_or_gap
    link_types: [calls, imports, exports, extends, implements, references, type_of, returns, instantiates, overrides, decorates, navigates,
                 unresolved_calls, unresolved_imports, unresolved_exports, unresolved_extends, unresolved_implements, unresolved_references,
                 unresolved_type_of, unresolved_returns, unresolved_instantiates, unresolved_overrides, unresolved_decorates,
                 unresolved_navigates, unresolved_function_ref, unresolved_contains]
    description: Every outgoing reference has a resolved target or is a declared gap.
```

Edge kind to relation class, the decision the brief asked for: `contains` → `contains`; `calls`, `imports`, `exports`, `references`, `type_of`, `returns`, `instantiates` → `depends_on`; `extends` → `depends_on` (a subtype does not work without its base; it is neither "realises" nor "is a version of"); `implements`, `overrides` → `implements` (both realise a declared contract); `decorates` → `depends_on` (CodeGraph direction is decorated element → decorator, verified in the data: `field cpteIden → field Id`; the decorated element depends on what the decorator does); `navigates` → `depends_on` (the code that pushes a route needs the route). Each `unresolved_<kind>` keeps the class of its kind (decision D10).

### 3.5 `catalog/governance/1.0.0.yaml` and `1.1.0.yaml`

```yaml
# KanopAI catalog: governance graph (VISION 7.3, 7.4). Grammar: docs/DESIGN.md section 3.1.
kanopai_ontology: 1
ontology: governance
version: 1.0.0
status: published
description: >
  The system described with its own means (VISION 7.4): proposals of new ontologies, their
  instruction by an external skill, the steward's decision, the producers' commitments to fill
  an approved ontology, and the ontology versions published in the catalog. Exactly one graph of
  this ontology exists, with id "governance". It is written through the operations propose,
  record_proposal_instruction and decide_proposal, and by the kernel at startup for catalog
  releases; producers do not submit to it directly. A question such as "why does this graph type
  exist, who proposed it, who approved it, who committed to fill it" is answered by traversing
  this graph from an ontology_release node.

graph:
  scope_anchor_types: []
  cardinality: single
  id_pattern: governance
  default_owner: "role:steward"
  always_review: false
  replace: none

x-governance-type: &governance_type
  anchor: inherit
  gap: never
  form: []
  fallback_keys: []
  locator: []

node_types:
  proposal:
    <<: *governance_type
    description: A request for an ontology that does not exist yet, pushed by an agent or a person (VISION 7.3).
    label_attribute: title
    duplicate_check: true
    natural_key: { template: "proposal:{id}", example: "proposal:20261013T153012Z-3f9a" }
    attributes:
      title:             { type: string, required: true, max_length: 200 }
      why:               { type: text, required: true, description: "Why a new graph type is needed." }
      missing_today:     { type: text, required: true, description: "What the system cannot represent today." }
      proposed_name:     { type: string, required: true, description: "Proposed ontology name, ^[a-z][a-z0-9_]*$." }
      ontology_draft:    { type: text, required: true, description: "Draft ontology YAML in the grammar of DESIGN.md 3.1 (node types, link types, relation class of each link)." }
      anchor_types:      { type: "string[]", required: true, description: "Anchor types the proposed graphs would attach to." }
      interfaces:        { type: text, required: true, description: "Existing graphs it would interface with, and through which links." }
      producers:         { type: text, required: true, description: "Who would fill it." }
      evidence_families: { type: "string[]", required: true, description: "Evidence families the producers would deposit." }
      enriches:          { type: string, description: "Name of an existing ontology, when the proposal is really an enrichment of it." }
      draft_issues:      { type: "string[]", description: "Problems the catalog loader found in ontology_draft when the proposal was recorded." }
      state:             { type: enum, values: [open, instructed, approved, rejected, converted_to_enrichment, withdrawn], required: true }

  proposal_instruction:
    <<: *governance_type
    description: The result of the external instruction skill. Its first question is whether the proposal is really a new graph type or an enrichment of an existing ontology.
    label_attribute: verdict
    natural_key: { template: "instruction:{id}", example: "instruction:20261014T091500Z-77c1" }
    attributes:
      verdict:            { type: enum, values: [new_graph_type, enrichment_of_existing, duplicate, insufficient], required: true }
      summary:            { type: text, required: true }
      enrichment_target:  { type: string, description: "Ontology to enrich, when verdict is enrichment_of_existing." }
      suggested_ontology: { type: text, description: "Revised ontology YAML suggested by the skill." }

  decision:
    <<: *governance_type
    description: The decision of a catalog steward on a proposal. Only stewards write decisions.
    label_attribute: outcome
    writers: ["role:steward"]
    natural_key: { template: "decision:{id}", example: "decision:20261015T100000Z-a01b" }
    attributes:
      outcome:   { type: enum, values: [approved, rejected, converted_to_enrichment], required: true }
      rationale: { type: text, required: true }
      next_step: { type: text, description: "The manual step that follows (publishing a YAML file in catalog/)." }

  production_commitment:
    <<: *governance_type
    description: A producer's commitment to fill graphs of an approved ontology. No ontology enters the catalog without one (VISION 7.3).
    label_attribute: producer
    natural_key: { template: "commitment:{id}", example: "commitment:20261015T100000Z-c3d4" }
    attributes:
      producer:          { type: string, required: true, description: "Tool, skill or person that will fill the graphs." }
      team:              { type: string, required: true }
      principal:         { type: string, description: "Principal id that will submit." }
      evidence_families: { type: "string[]", required: true }

  ontology_release:
    <<: *governance_type
    description: An ontology version present in the catalog. Written by the kernel at startup for every loaded catalog file.
    label_attribute: ref
    writers: ["role:steward"]
    natural_key: { template: "ontology:{name}@{version}", example: "ontology:technical@1.0.0" }
    attributes:
      ref:     { type: string, required: true, description: "name@version." }
      name:    { type: string, required: true }
      version: { type: string, required: true }
      release_status: { type: enum, values: [published, deprecated], required: true, description: "Catalog status of the version (the attribute name status is reserved for the derived status)." }
      sha256:  { type: string, required: true, description: "sha256 of the YAML file as loaded." }
      file:    { type: string, required: true, description: "Path of the file in catalog/." }
      yaml:    { type: text, required: true, description: "Source of the YAML file." }

link_types:
  instructs:
    class: concerns
    description: The instruction is about this proposal.
    source: [proposal_instruction]
    target: [proposal]
    gap: never
  decides_proposal:
    class: decides
    description: The decision settles this proposal.
    source: [decision]
    target: [proposal]
    gap: never
  commits_to:
    class: concerns
    description: The commitment answers this proposal.
    source: [production_commitment]
    target: [proposal]
    gap: never
  released_from:
    class: derives_from
    description: The catalog release was born from this proposal.
    source: [ontology_release]
    target: [proposal]
    gap: never
  enriches:
    class: concerns
    description: The proposal turned into an enrichment of this catalog release.
    source: [proposal]
    target: [ontology_release]
    gap: never
  proposal_concerns:
    class: concerns
    description: Anchors the proposed graphs would attach to, or the project or workshop where the need appeared.
    source: [proposal]
    target: ["anchors/*"]
    gap: never

constraints:
  - id: proposals_are_instructed
    kind: node_has_link_of_class
    node_types: [proposal]
    class: concerns
    direction: in
    description: Every proposal has an instruction or a commitment pointing to it.
  - id: decisions_settle_a_proposal
    kind: node_has_link_of_class
    node_types: [decision]
    class: decides
    direction: out
    description: Every decision settles a proposal.
```

**`catalog/governance/1.1.0.yaml`** is a new version file (1.0.0 stays as published: the grammar's rule is that changing an ontology means publishing a new version, section 3.1). It revises 1.0.0 after the pilot (`docs/PILOT-REPORT.md` section 4.2) and differs from the file above in four places:

- link type `supersedes` (class `derives_from`, from `proposal_instruction` to `proposal_instruction`): the new instruction replaces the earlier one it points to;
- attribute `current` (`boolean`, optional) on `proposal_instruction`: `false` once a newer instruction supersedes it; absent means `true`, so that the instructions recorded under 1.0.0 stay valid unchanged. A proposal has exactly one current instruction, and `decide_proposal` considers that one only (5.11);
- attribute `principals` (`string[]`, optional) on `production_commitment`: every principal id that will submit, next to the existing `principal`;
- `graph.replace: graph` instead of `none`. A graph moves to a newer ontology version by a replace submission (3.1), so a governance graph created under 1.0.0 can only migrate if its new ontology allows one. The kernel itself is the only writer of that replace (the catalog sync, 5.11); a steward could also submit one, which is why the migration is reviewed.

### 3.6 The field ontologies: `web_ui@1.0.0`, `transaction_engine@1.0.0`, `initiative@1.0.0`, `process@1.1.0` and `1.2.0`, `data_access@1.3.0`

Decided for the first field test, a server-rendered Java web application with a SOAP back end (`docs/FIELD-BRIEF.md`).
No kernel change: five catalog files, each a copy of its draft in `docs/proposals/` until the proposal path runs on a
hub (`docs/proposals/README.md`, proposals 7 to 11). The files are the reference; this section says what each one is
for and how the graphs meet. A path that crosses them, from a screen to a table:

```
web_ui/template -[submits_to | navigates | calls_ajax: depends_on]-> web_ui/entry_point
   <-[code_implements: implements]- technical/method -[calls ...: depends_on]-> technical/method
   -[runs_transaction: depends_on]-> transaction_engine/transaction -[has_step, has_check: contains]-> check
   <-[code_implements: implements]- technical/class -[... depends_on]-> -[embedded_sql | row_mapping]-> database/column
```

**`web_ui@1.0.0`** (`catalog/web_ui/1.0.0.yaml`, graph `web_ui/{application}`, scope application and repository,
replaced by `producers/web-ui`, audience technical). What CodeGraph 1.6.2 does not read in such an application, and
nothing it reads:

| Node type | Key | What it is |
|---|---|---|
| `template` | `template:{path}` | a JSP, JSPF or tag file, a FreeMarker or Velocity template, a Vue single-file component the technical graph has no node for; `engine`, `role` (`page` or `fragment`), `title`, `encoding`, `line_endings`; resolves `code` evidence |
| `entry_point` | `entry_point:{http method}:{url}[?{parameter}={value}]` | a servlet mapping of `web.xml`, one value of the request parameter a servlet dispatches on, a Spring MVC route CodeGraph made no route node for; `kind`, `handler`, `declared_in` |
| `unresolved_reference` | `unresolved:{kind}:{name}` | a URL, class, method, template, view or component that resolves to nothing; always a gap |

| Link type | Class | From -> to |
|---|---|---|
| `includes` | contains | template -> template, `technical/component`, gap |
| `navigates`, `submits_to`, `calls_ajax` | depends_on | template (or `technical/component`, `function`, `method`, `file`) -> entry point, template, `technical/route`, gap |
| `calls_code` | depends_on | template -> `technical/class`, `interface`, `enum`, `method`, gap |
| `renders` | depends_on | entry point or `technical/route` -> template, gap |
| `dispatches` | contains | servlet entry point -> dispatch entry point |
| `code_implements` | implements | `technical/class` or `method` -> entry point or `technical/route` |

A Spring route CodeGraph read is the target `technical/route`, never a second node; a Vue component it read is
`technical/component`. Evidence: the reader's shared `tool` evidence for what it reads exactly (asserted), its
`inference` evidence for a guess (a class found by simple name without an import, a view resolved through the
configured prefixes). What it cannot resolve is a gap with the name kept: the pilot measured that a reader resolves
about 60 % of template calls, and the rest must show in the queue.

**`transaction_engine@1.0.0`** (`catalog/transaction_engine/1.0.0.yaml`, graph `transaction_engine/{application}`,
replaced by `producers/transaction-engine`, audience technical and business). The transactions configured in Spring
XML: `transaction`, `step`, `check` (a business rule that accepts or refuses the request), `action` (a call to a
back-end service, a write), keyed by bean id (an inner bean by its owner's key and class name, `~n` for repeats);
`has_step`, `has_check`, `has_action` (contains, with the `order` of the list), `next_step` (precedes, per
transaction), `code_implements` (implements, from the bean's `technical/class`), `uses_code` (depends_on, to the
classes a property refers to), `runs_transaction` (depends_on, from the technical method whose string literal names
the transaction). Its four bean types resolve `configuration` evidence. Evidence: `tool` for the XML read, `inference`
for a call site found by a literal alone.

**`initiative@1.0.0`** (`catalog/initiative/1.0.0.yaml`, graph `initiative/{project}`, scope a `project` anchor,
written by deltas, audience business and governance). An initiative of a transformation project: `initiative` (one per
graph, its `state`), `brief` (the business brief; resolves `document` evidence, so what it states is verified, not
declared), `need`, `impact` (a change to an existing element, a hypothesis until a workshop confirms it; optional
`application` anchor_ref; `change_kind`, `layer`), `gate` (scoping, feasibility, design, build, acceptance, release;
its `outcome`), `unresolved_reference`. Links: `contains`, `serves` (implements, impact -> need), `impact_on`
(concerns, impact -> any node of seven ontologies, an application or external system anchor, or a gap), `examines`
(concerns, gate -> need, impact, brief), `gate_order` (precedes), `targets` (concerns, -> a target `process/process`),
`discussed_in` (concerns, -> workshop sessions, questions and answers). The brief is a node here, not a
`functional/document`: a functional graph is one application's knowledge written per specification, a brief belongs
to a project that may touch several applications. `workshop@1.0.0` cannot point a question to an initiative, web_ui or
transaction_engine element (its endpoints list five ontologies): `discussed_in` records the link from this side, and
the confirmation is the consultant's human evidence on the element (`docs/DECISIONS.md` part 14). `workshop@1.1.0`
(below) lifts that limit for the workshop graphs it creates.

**`workshop@1.1.0`** (`catalog/workshop/1.1.0.yaml`, `docs/PRE-FIELD-BRIEF.md` decision 1): 1.0.0 whose `concerns`,
`decides` and `contradicts` also target `web_ui/*`, `transaction_engine/*` and `initiative/*`, with the typical shapes
of a question or a note on a gateway, a template, an entry point, a check and an impact. Every node type is unchanged.
A `workshop/<app>` graph created in 1.0.0 cannot migrate (`replace: none`, and a graph changes version only by a
replace): `packages/workshop-session` writes each graph in its own version (`get_graph`), a new graph starts at 1.1.0.
`list_pending_decisions` lists an impact at `hypothesis` or `to_confirm` as a business `question_to_ask` (in its
initiative graph, and in the queue of the application of its `anchor_ref`) and a gate at `hypothesis` as a
`governance_decision`.

**`database@1.1.0`** (`catalog/database/1.1.0.yaml`, `docs/PRE-FIELD-BRIEF.md` decision 3, `docs/DECISIONS.md` 16.5): 1.0.0
with `cardinality: many_per_scope` and the id pattern `database/{application}[-{schema}]`, so that an application with
several Oracle schemas has one graph per schema, `database/<app>` for the first and `database/<app>-<schema>` for the
others (the schema owner in lower case), each replaced by its own run of `producers/database`. Every node type, link
type and constraint is unchanged (a unit test compares them). The producer writes 1.1.0; a 1.0.0 graph migrates at its
next run by a reviewed replace. The code scanner and the elevation read every database graph of the application.

**`process@1.1.0`** (`catalog/process/1.1.0.yaml`): 1.0.0 plus the flag `target` on `process` (a to-be process, its own
process id) and three link types, all toward this graph: `ui_realizes` (implements, from `web_ui/template`,
`web_ui/entry_point`, `technical/route`, `technical/component` to a task), `engine_realizes` (implements, from the four
`transaction_engine` bean types to a task or gateway), `derives_from` (derives_from, a flow node of a target process to
a flow node of an as-is one, with `change`: unchanged, modified, replaced). Every 1.0.0 type and constraint is
unchanged (a unit test compares them); a 1.0.0 graph migrates by a reviewed replace.

**`process@1.2.0`** (`catalog/process/1.2.0.yaml`, `docs/PROCESS-GATEWAYS-BRIEF.md`, DECISIONS 26.1): 1.1.0 with a wider
target for two links, `implemented_by` (code to step: `technical/@code`, `database/@program`, `unresolved_reference`) and
`engine_realizes` (the four `transaction_engine` bean types): both go to a `task`, a `gateway` or an `event`. A gateway is
a condition in a method (the test that chooses the outgoing flow), an event a state change the code makes (an order set
to Rejected); the code evidence cites the file and the line. Lanes stay actors a person confirms and `ui_realizes` stays
on tasks; every other type, attribute and constraint is unchanged (a unit test compares them). The realisation rule
(4.3) applies to a gateway or an event as to a task. A new process graph starts at 1.2.0; a 1.1.0 graph migrates by a
reviewed replace.

**`data_access@1.3.0`** (`catalog/data_access/1.3.0.yaml`): 1.2.0 plus the Java profile of the code scanner: a
`descriptor` may be a Hibernate `.hbm.xml` file (`format` `hibernate_mapping`, `classes`, `mappings`; `bindings` no
longer required), `row_mapping` gains the mechanism `hibernate_mapping` (class to table, field or class to column, the
scanner's `tool` evidence), `embedded_sql` gains the host `hibernate`. A stored-procedure call (`{call PKG.PROC(?)}`)
was already `embedded_sql` of operation `call` to the routine. The pilot profile and `producers/descriptors` keep
writing 1.2.0.

---

## 4. Meta-ontology engine

Every rule is a **pure function** in `server/src/core/meta.ts` (M1), called by instruction to predict and by the read side to explain. The same function computes the diff and the stored state, so they cannot disagree. Signatures are in section 11.2 (M1).

### 4.1 Evidence model

```ts
type EvidenceTarget = { element: Ref } | { uri: string; section?: string };
interface EvidenceSpec {
  family: EvidenceFamily;                 // declared by the producer
  polarity?: "supports" | "contradicts";  // default supports
  target: EvidenceTarget;                 // what the evidence designates (VISION 3.1): an element, or a URI (document, tool run, workshop record)
  citation?: string;                      // e.g. "src/X.cpp:120": a citation, never identity
  note?: string;
  overrules?: string[];                   // evidence ids; honoured only when the effective family is human (4.6)
  verdict?: "unresolvable" | "resolved";  // second agentic pass only (below)
  verdict_note?: string;
}
type EvidenceInput = EvidenceSpec | { ref: string };   // ref: key of header.evidence_catalog
```

- **Verdicts of a second agentic pass** (docs/TRIAGE-MAPS-BRIEF.md decision 3, DECISIONS 24.1). An agent that searched an element of the queue and could not settle it says so once, so the queue stops asking: an `add_evidence` item of a **tool** principal may carry, in an inline evidence of family `inference`, `verdict: "unresolvable"` (nothing settles it without a person) or `"resolved"` (settled; the agent deposits the settling evidence too) and `verdict_note` (what was searched, what was found). Validation refuses it anywhere else (an upsert, the evidence catalog, another family, a person). The evidence keeps `verdict` and `verdict_note`; the element keeps the newest verdict as the kernel properties `agent_verdict*` (2.2). A later fresh supporting evidence without a verdict clears them, and so does any upsert that rewrites the element (`SET n = props`): a stored verdict is always younger than the element's last change. `get_evidence` returns it as `verdict {verdict, note, at, by}`. In `list_pending_decisions` (FRONTEND-ROUND4-BRIEF decision 1a) a verdict, `unresolvable` or `resolved`, takes out of the queue **agent work only**: a per-element item of nature `agent_work` whose triage is not `human`; and `GraphCounts.unresolvable` (by status and gap reason, recounted at apply) takes the unresolvable elements out of the lots. An item of nature `question_to_ask` or `governance_decision`, or whose triage is `human` (a contradiction, an initiative impact or gate), is listed whatever its verdict, with the verdict in the item (`PendingDecision.verdict`): a verdict never hides what only a person can answer (VISION 3.2). The nature follows the triage (DECISIONS 25.10): every `agent_resolvable` item (a process element at `hypothesis`, task and gateway included, a realisation to verify, the hypotheses of a functional or initiative graph) is `agent_work`, so a verdict takes it out; an element of a process, functional or initiative graph whose verdict is `unresolvable` (at `hypothesis`, or a realisation to verify) then comes back as a `question_to_ask`, triage `human`, audience business, its reason the verdict's note (« L'agent a cherché : <note>. À demander à une personne. »), its suggested action an interview; above 50 in a graph and status, one lot `lot:<graph>:question_to_ask:<status>:unresolvable` unfolded with `verdict: "unresolvable"`; read only when the graph's `counts.unresolvable` holds that status. `resolved` keeps it out. The verdict changes neither the level nor the status.

- **Shared evidence**: each entry of `header.evidence_catalog` that at least one item cites becomes **one** `:Evidence` node per submission, with id `evidenceId({submissionId, ref})` and `shared = true`. Its target must be a `{uri}`; an element target in the catalog is a validation error `shared_evidence_element_target` (hint: put element-targeted evidence inline), so that every element-targeted evidence has exactly one holder and can be re-resolved cheaply. A CodeGraph run is two shared evidence nodes, not 661k.
- **Inline evidence**: each inline spec becomes one `:Evidence` with the **deterministic** id `evidenceId({holderId, spec})` (hash of the holder id and the canonical spec) and `holder_id`. Re-depositing the same inline evidence on the same element is a no-op; different evidence accumulates (VISION 3.3).
- **Withdrawn by a re-statement**: when a principal re-submits an element under its replace scope, the evidence it deposited on that element earlier (the shared evidence of its previous runs and the inline evidence it does not cite again) stays held but stops counting: the level is computed from what the producer says now plus the evidence of other principals (human, elevation, contrary), which still accumulates. A scanner that reclassifies a statement from code to inference therefore lowers the link to `hypothesis` (decision D09, generalized to inline evidence by the pilot).
- Evidence nodes are never updated except `family`, `resolution` (re-resolution) and `overruled_by` (arbitration), each change recorded as an `evidence_reresolved` event on the holder.
- **Locator**: shared evidence does not say which line of which file supports a given element. `get_evidence` therefore returns, next to the evidence, the element's own `locator` attributes (ontology `locator`, for technical symbols `file_path`, `start_line`, `end_line`), so the answer to "sur quoi vous vous basez ?" stays localized (VISION 3.1).
- **Reaffirmation**: a replace submission that re-submits an element unchanged does not rewrite it (no 661k writes per re-index). It reaffirms it: the diff counts `reaffirmed`, and `get_evidence` returns `last_reaffirmed` = the latest applied replace submission of the element's graph whose scope covers the element, with its shared evidence ids, tool and date. Every element active in a replaced scope when that submission was applied was re-submitted by it (anything not re-submitted is retired), so this is exact and costs two indexed queries (VISION 14, freshness of evidence); an element created after it (`origin_graph_version` above its `graph_version_after`, by a later pure delta) or revived after it (a `revived` event later than its `applied_at`) was never seen by it, and `last_reaffirmed` is `null`.

### 4.2 Resolution rule (VISION 6.2: a family is verified, not declared)

```ts
function effectiveFamily(e: { declared: EvidenceFamily; allowed: boolean; resolvable: boolean; resolution: Resolution }): EvidenceFamily {
  if (!e.allowed) return "inference";                               // the principal may not declare this family
  if (e.resolvable && e.resolution !== "resolved") return "inference"; // e.g. code that does not resolve to a technical node
  return e.declared;
}
```

- `allowed` = the declared family is in the principal's `evidence_families`. Defaults by kind (`DEFAULT_FAMILIES_BY_KIND`): `person` → every family except `tool`; `team` → every family except `tool`; `tool` → `tool`, `inference`. The principals file may narrow or extend the list (an LLM agent registered as a tool with `[inference, code, document]` cannot claim `tool` or `human`). This is how `human` and `tool` are verified.
- `resolution` for `{element: Ref}`: compute the deterministic id; `resolved` when an active element with that id exists (or is created by the same submission), its node type lists the family in `resolves_evidence`, and it is not a declared gap of reason `missing_source` (its source is declared absent, so nothing can have been read there; a `parse_failure` or `unsupported_format` gap names a file that exists and stays resolvable); otherwise `unresolved`. Known limit: a node updated from or to a `missing_source` gap does not re-resolve the evidence already held on it. For `{uri}`: `unresolved` when the family is resolvable (a code citation by path that names no element), `not_applicable` otherwise. `target_element_id` is stored **even when unresolved** (it is deterministic).
- **Re-resolution** (instruction pass 3): evidence whose `target_element_id` is retired by the submission becomes `unresolved` (downgrade); evidence whose `target_element_id` is created or revived becomes `resolved` (upgrade). Both are found through the `evidence_target` index; the holder (one per element-targeted evidence) is recomputed. A downgrade of evidence held by **another** graph is a break elsewhere (5.6).

### 4.3 Level (VISION 6.3)

```ts
const FAMILY_CAP = { document: "hypothesis", inference: "hypothesis", code: "asserted", configuration: "asserted",
                     contract: "asserted", tool: "asserted", human: "confirmed" } as const;

function computeConfidence(i: { supports: EvidenceFamily[]; contradicted: boolean; fragile: boolean;
                                derived_or_orphaned: boolean; partial_floor: boolean }): Confidence {
  let lvl = max(i.supports.map(f => FAMILY_CAP[f]), "hypothesis");   // strongest effective supporting family; none -> hypothesis
  if (i.contradicted) lvl = down(lvl);                               // one level, once, whatever the number of contrary items
  if (i.fragile || i.derived_or_orphaned) lvl = min(lvl, "hypothesis");
  if (i.partial_floor) lvl = min(lvl, "asserted");
  return lvl;
}
```

The sketches of 4.3 and 4.4 use descriptive input names; the implemented signature is `StateInput` (11.2, M1): `supports` is summarized by `support_family`, `contradicted` is `contrary_evidence || contradicted_by_link`, `derived_or_orphaned` is `link_state` (links only), and `fragile` applies to nodes only.

`supports` are the effective families of non-overruled supporting evidence. `contradicted` = at least one non-overruled evidence with polarity `contradicts`, **or** the element is an endpoint (either end, contradiction is symmetric) of an active, non-overruled `CONTRADICTS` link.

**The fragile and partial floors (one rule, decision D11).** VISION 6.3 says an element "qui s'appuie sur un lien derived ou orphaned, ou sur un graphe partiellement couvert, est plafonné par ce sol incomplet". This design reads it as two caps:

- **Fragile → `hypothesis`.** A link whose own `link_state` is `derived` or `orphaned` (its endpoint in another graph changed form, was replaced or disappeared), and a node that is an endpoint of an active link **of its own graph** in that state. We no longer know that the claim designates the right thing, so it is a question, and status says `to_confirm` (4.4). "Its own graph" is what "s'appuie sur" means: the functional rule `R` and the link `method -[implements]-> R` live in the functional graph; when the method is renamed, `R` relies on that link. The technical method, at the other end, does not rely on a link someone else placed on it.
- **Partial coverage → `asserted`.** A link with an endpoint in **another** graph whose `coverage` is `partial`, and a node that is an endpoint of such a link of its own graph. The ground is incomplete, not wrong: a workshop can confirm a decision about a module, but that decision cannot be `confirmed` while the code graph under it is incomplete. Intra-graph links never count, so a partially covered technical graph never caps its own elements. Partial coverage never produces `to_confirm`.
- Propagation is **one hop**, never transitive (bounded cost; a transitive rule would paint the whole call graph `to_confirm` after one rename).

**Realisation: the code may assert, only a person confirms** (docs/TRIAGE-MAPS-BRIEF.md decision 1, DECISIONS 24.1). A node whose `support_family` is `document` or `inference` (its cap is `hypothesis`) and that is not a declared gap starts from `asserted` instead, with `level_basis: "realized"` and `realized_by: "<graph>::<natural key>"` in its explanation, when at least one link of class `implements` goes **to** it ("A realises B": the source realises the target, the direction of every `implements` link type of the catalog: `implemented_by`, `ui_realizes`, `engine_realizes`, `realizes` of process, `realizes_rule` and `code_implements` of functional, `code_implements` of web_ui and transaction_engine, `implements_package`, `implements` and `overrides` of technical, `serves` and `delivers` of initiative) that is active, neither a gap (declared or orphaned) nor `refuted`, from an active element at `asserted` or `confirmed` whose `support_family` is `tool` or `code` (a deterministic reader's element, or a node whose code evidence resolved). In a process graph that is a task, and since `process@1.2.0` a gateway or an event (`implemented_by`, `engine_realizes`: the method that takes the decision, the service that changes the state); a lane or a process is never realised, a person confirms it. The link's own level does not lift or lower the node, but it says which realisation it is (FRONTEND-ROUND4-BRIEF decision 1b): `level_basis: "realized"` when at least one realising link is `asserted` or better, `level_basis: "realized_unverified"` when every realising link is at `hypothesis` (an agent's inference: the screen or the method exists, but nothing but a guess says it does this step). Both start from `asserted`; an unverified realisation is listed by `list_pending_decisions` as `agent_work` with triage `agent_resolvable` (DECISIONS 25.10) and a `resolve` that unfolds the class of its graph's realisations to verify (`find_elements {graph_id, kind: "node", level_basis: "realized_unverified"}`, the same for every item of the class, DECISIONS 25.7), and code, configuration or tool evidence on the link verifies it. The guessed link itself stays a hypothesis and stays in the queue's lots. The caps apply after the lift as to any level: contrary evidence, a fragile link (`to_confirm`), partial coverage. A realisation never reaches `confirmed`; a human evidence does, as before (its family outranks the realisation). Instruction stores the realiser in `realized_by` and the best level of its realising links in `realized_link_level` (2.2; one hop; the realiser is chosen among the links of that best level, the one already named kept while it holds, else the first by name) and re-derives them in pass 3 when one of their facts moves: the node itself is upserted, an `implements` link to it is created, revived, retired, changes between realising and not (a gap, a refutation, an orphaning) or between `hypothesis` and `asserted` or better, or its source is retired or changes between realiser and not (a level, a support family). Links are computed before nodes in pass 3, and the nodes a realisation can lift after the others, so that a realisation reads the states this submission gives; a realiser whose own level changes in pass 3 gets its targets one more round. Falling back is the same derivation: `realized_by` and `realized_link_level` are cleared and the level returns to what the evidence makes it.

### 4.4 Status (VISION 6.4, in this priority order) and explanation

```ts
function deriveStatus(i: StatusInput, confidence: Confidence): Status {
  if (i.declared_gap || i.link_state === "orphaned") return "gap";
  if (i.arbitration?.polarity === "contradicts") return "refuted";   // contradicted and settled by a human (4.6)
  if (i.contradicted) return "contradiction";
  if (i.link_state === "derived" || i.fragile || (i.was_confirmed && confidence !== "confirmed")) return "to_confirm";
  if (confidence === "asserted" || confidence === "confirmed") return "asserted";
  return "hypothesis";
}
// was_confirmed := was_confirmed || confidence === "confirmed"; never cleared.
```

Every `ElementView` carries an `explanation`, built by the pure `explain()` (M1) from stored facts. For a link, `StateInput.code_changed` is `codeChangedOnly(props)`: every end that is not intact is `derived` with cause `code_changed`. The element it relies on is `to_confirm` through `fragile` (case fragile node), as for any derived link; a `to_confirm` implements link still realises its target (4.3), so a rule's level does not drop.

```ts
interface Explanation {
  level_basis: EvidenceFamily | "realized" | "realized_unverified" | null; // support_family, or a realisation (4.3)
  realized_by?: string;                                     // with a realisation: the realising element, <graph>::<key>
  realized_link_level?: Confidence;                         // with realized_by: the best level of the realising links
  caps: Array<"contrary" | "fragile" | "partial_coverage">; // which caps lowered or bound the level
  status_rule: string;                                      // the matched row of the status table, e.g. "gap: orphaned link"
  case?: ExplanationCase;                                   // the row of the table below that matched (the key of the sentences)
  reason?: GapReason;                                       // with the case declared gap: the reason the sentences name
  next_step: string | null;                                 // one fixed sentence per case, below
}
```

| Case (first match) | `status_rule` | `next_step` |
|---|---|---|
| declared gap | `gap: declared by the producer (<reason>)` | `This is a declared gap (<reason>). Submit the missing element or evidence to resolve it, or keep it as a known limit.` |
| orphaned link | `gap: orphaned link` | `The endpoint of this link disappeared. The link's owner re-targets it with a new submission or removes it.` |
| refuted (a human arbitration of polarity `contradicts`, 4.6) | `refuted: contradicted and settled by a human arbitration` | `A human arbitration settled the contradiction against this claim: it is false for this revision. Its owner corrects or retires it; only a human evidence that disagrees with the arbitration (it supports the claim, with or without overrules) reopens the contradiction.` |
| contradiction, after an arbitration of polarity `supports` | `contradiction: contrary evidence or contradicts link left by the arbitration` | `A human arbitration sided with this claim, but contrary evidence it does not overrule, or a contradicts link, remains. Overrule that evidence too, or arbitrate the contradicts link.` |
| contradiction | `contradiction: contrary evidence or contradicts link` | `Contrary evidence or a contradicts link exists. An arbitration (human evidence with overrules) settles it.` |
| code changed link (a derived link whose every non-intact end has cause `code_changed`, 4.7) | `to_confirm: the code under this link changed` | `The body of the code at one end of this link changed in a later reading while its key stayed the same. Re-read that code: if the claim still holds, re-submit the link with fresh code evidence; otherwise correct or retire it.` |
| derived link | `to_confirm: derived link` | `An endpoint changed form or was replaced by a likely successor (see derived_to). The link's owner confirms it by re-submitting the link, re-targeted if needed.` |
| fragile node | `to_confirm: relies on a derived or orphaned link` | `This element relies on a link whose endpoint changed. Confirm or re-target that link.` |
| lost confirmation | `to_confirm: level dropped since last confirmation` | `The level dropped below confirmed since the last confirmation. Add human evidence to confirm it again.` |
| asserted, capped by partial coverage | `asserted` | `The graph it relies on is partially covered. Completing that graph's coverage lifts the cap.` |
| asserted by a realisation (4.3), not capped by partial coverage | `asserted: realized by <realizer>` | `The code realises this element: <realizer>, through an implements link. Its level rests on that element and that link, and falls back when either is retired or refuted. Human confirmation (a workshop or an arbitration) would raise it to confirmed.` |
| asserted by an unverified realisation (every realising link at `hypothesis`), not capped by partial coverage | `asserted: realized by <realizer> through a hypothesis link (to verify)` | `An element of the code, <realizer>, realises this element through an implements link that is only a hypothesis (an agent's inference): the realisation is to verify. An agent checks the link in the code (the skill kanopai-write) and deposits code or configuration evidence on it, which makes the realisation verified; a refuted or retired link lowers the element back. Human confirmation (a workshop or an arbitration) would raise it to confirmed.` |
| asserted, not confirmed | `asserted` | `Human confirmation (a workshop or an arbitration) would raise this element to confirmed.` |
| confirmed | `asserted` | `null` |
| hypothesis | `hypothesis` | `Add supporting evidence of family code, configuration, contract or tool that resolves to an existing element, or human confirmation. A code citation counts only when it resolves to a node whose type lists code in resolves_evidence (technical symbols and files, database code objects).` |

The sentences are written in the hub's language (`KANOPAI_LANGUAGE`, `en` or `fr`, default `en`): `explain()` derives the case (`explanation.case`, one of `EXPLANATION_CASES`) with its parameters (`reason`, `realized_by`), and the read layer renders `status_rule` and `next_step` from them at read time in every view that returns an element (`get_element`, `find_elements`, `traverse`, `anchor_neighbourhood`), through the table `server/src/read/explanation-messages.ts`. `<realizer>` is the realising element named by its label and its graph's readable name (« « Order entry » dans les écrans d'OFBiz Order », "\"Order entry\" in the screens of OFBiz Order"; DECISIONS 25.10): the read layer reads the realisers of a page by id and their graphs' anchors (`server/src/read/realizers.ts`, one read each), and the key `<graph>::<key>` stays in `explanation.realized_by` for clients; `explain()` itself, which reads nothing, writes the key, and so does the read layer when the realiser cannot be read. English is the text of the table above (`NEXT_STEPS`, `STATUS_RULES` of `meta.ts`, `<name>` written `{name}`), French is written in the table, system terms stay in English, and `server/test/read/explanation-messages.test.ts` checks every case in both languages. Nothing is stored: the language is a read-time choice, and the case is what a client keys on.

### 4.5 History events

An `Event` is written for every change to an **existing** element, with `submission_id`, `principal` and a fixed `reason` code: `updated` (before/after of changed **non-volatile** attributes only, at most 8 KB each; a change of volatile attributes only, such as a line shift, rewrites the element but emits no event), `status_changed`, `level_changed`, `link_state_changed` (with `derived_to`), `retired`, `revived`, `evidence_added`, `evidence_reresolved`, and `notification` (5.10). Event ids are deterministic (`eventId(submission, element, kind)`), so a resumed apply never duplicates them. **Creation emits no event**: the creation record is the element's origin and its `Submission`; `get_history` synthesizes the first entry `created` from them. Without this rule the first CodeGraph run would write 661k events.

### 4.6 Arbitration (VISION 5.3)

- An evidence is excluded from every computation when it is listed in the `overrules` of an evidence whose **effective** family is `human`. The overruled evidence stays, with `overruled_by` set, and `get_evidence` lists it under `overruled`.
- A `CONTRADICTS` link stops contaminating its endpoints when it carries a non-overruled effective `human` evidence with polarity `contradicts` ("these two claims are compatible"); the link then has `overruled = true`. It stays in the graph as the record of the arbitration, with status `refuted` (below).
- **The arbitration is recorded on the element it settles** (`arbitrationOf`, M1). An *arbiter* is a non-overruled evidence of effective family `human`, held by the element, that either has polarity `contradicts` (a human verdict against the claim) or lists evidence in `overrules` (overrules count on inline evidence only, 4.1). The element's arbitration is the last arbiter in deposit order, stored as `arbitrated = true`, `arbitrated_by` (the evidence's principal), `arbitrated_at` (its date), `arbitration_evidence_id` and `arbitration_polarity` (2.2), and served as `ElementView.arbitration`. Two humans who disagree (non-overruled `human` evidence of both polarities on the element) settle nothing: there is no arbitration and the element stays `contradiction` until one overrules the other.
- **Polarity `contradicts`: the human sides with the contrary evidence**, usually overruling the supporting evidence. The status becomes `refuted`, just above `contradiction` (4.4): contradicted and settled by a human, the claim is false for this revision. `contradicted` stays true and the level keeps its contrary cap (the claim is not raised by being refuted). Supporting evidence of a family other than `human` does not reopen it. A non-overruled `human` evidence of the opposite polarity does, with or without `overrules`: two humans who disagree settle nothing (`arbitrationOf`), so the element is `contradiction` again until one overrules the other.
- **Polarity `supports`: the human sides with the claim**, overruling the contrary evidence. Once no non-overruled contrary evidence and no contradicts link remains, `contradicted` is false and the status follows the level (`asserted`, at level `confirmed` from the `human` cap). If contrary evidence that it does not overrule, or a contradicts link, remains, the status stays `contradiction` with its own explanation (4.4).
- `refuted` is settled: it is not in the default statuses of `list_gaps` (6.4), which can list it on request (`statuses: ["refuted"]`), and a transition from `contradiction` to `refuted` counts as a resolved contradiction in the graph diff.
- **Known limit**: the arbitration is recorded on the holder of the arbitrating evidence. An arbitration that overrules evidence held by another element of the same graph changes that element's level and status through the overruled evidence, but records no arbitration on it. Elements arbitrated before this rule existed keep their stored status until a new `human` evidence or an overrule reaches them: only those make instruction recompute the arbitration from every held evidence (pass 3); other new evidence keeps the stored arbitration.

### 4.7 Link state after a replacement (intact / derived / orphaned)

Only links **of other graphs** that touch the replaced graph G are classified; links of G are replaced with G. They are found through the `link_xsrc_<c>` / `link_xtgt_<c>` indexes (`cross_graph_source = G` or `cross_graph_target = G`), which hold only cross-graph links. When G has no cross-graph link at all (checked first with one indexed `count` per class), pass 3 skips this step entirely, which is the common case for technical graphs.

Inputs from the instruction (5.4): `R` = node ids of G retired by the submission, `F` = node ids of G updated with a changed `_form_hash`, `V` = node ids of G revived, `declared` = map old id → new id from `previous_keys`, `created_fallback` = map fallback-key hash → new id (or `AMBIGUOUS`) over the nodes **created** by the submission, `C` = node ids of G updated whose type declares a `fingerprint` (3.1) when the stored and the new value are both non-empty strings and differ (a value absent before, as in a graph read at technical@1.0.0, or absent now, a file the producer could not read, never counts).

```
for each active link L with L.graph_id ≠ G and an endpoint e in R ∪ F ∪ V ∪ C:  (batches of 5000 endpoint ids)
  if e ∈ R:
      if declared has e:                                state = derived,  cause = derivation_declared, derived_to = declared[e]
      else if one fallback key of e (in declaration order) maps to exactly one created node n:
                                                        state = derived,  cause = fallback_key_match,  derived_to = n
      else:                                             state = orphaned, cause = removed
  else if e ∈ F:                                        state = derived,  cause = form_changed
  else if e ∈ V:                                        state = intact if e's form hash equals its tombstone's, else derived (form_changed); cause = revived
  else (e ∈ C only):                                    state = derived,  cause = code_changed   (skipped when L.<end>_state is not intact)
  set L.<end>_state, <end>_state_cause, <end>_derived_to; L.link_state = worst(L.source_state, L.target_state)
  when L.link_state changes: L.link_state_since = this submission, L.link_state_since_version = G's version after it
      (both cleared when it goes back to intact)
  emit link_state_changed if L.link_state changed; recompute L (status, confidence)
  for each endpoint N of L with N.graph_id = L.graph_id: recompute N.fragile and N's state (one hop)
evidence: target_element_id ∈ R → unresolved; ∈ created ∪ V → resolved; holders recomputed (4.2)
coverage: if G's coverage changes, every cross-graph link touching G recomputes partial_floor, then its own-graph endpoints
```

- The pure part is `endpointStateAfter({retired, revived, form_changed, code_changed, derivation})` (M1), precedence retired, revived, form changed, code changed.
- **Code changed** ("to review", `docs/KERNEL-FRESHNESS-BRIEF.md` point 1): a body changed under the same key. The link is `derived` with cause `code_changed`, but it is **not a break**: it is counted in the diff's `to_review_elsewhere` (5.5), not in `breaks_elsewhere`, and never makes the submission reviewed (5.6); its `Impact` rows (cause `code_changed`) still go to `report/impacts.ndjson`. An end already derived or orphaned keeps its stronger cause and its `since`, so a second body change before the owner looks again keeps the earliest unreviewed reading. The owner clears the flag by re-submitting the link (reset to intact, as below), after re-reading the code. `view:to_review` lists, per functional or process graph, the elements with such a link (READ-LAYER).
- **Since.** `link_state_since` and `link_state_since_version` (2.2) say from which submission and which version of the replaced graph the link stopped being intact; links classified before they existed have none (unknown). The owner's re-submission writes the full property map without them.
- **Fallback keys** implement the measurement's `derived` rule as an ontology declaration, not a kernel discovery: the technical ontology declares `[qualified_name]` (same kind and qualified name in another file: a move or a case-only rename) and `[file_path, start_line]` (same kind, file and line under another name: a rename); files declare `[content_hash]` (same content elsewhere: a move). The link is **flagged**, never re-attached: `derived_to` tells the link's owner where the successor probably is, and the owner decides by submitting (VISION 4.3, "ni raccroché en silence"). The kernel writes no `DERIVES_FROM` link and creates no element. On the real pilot revision this rule found 13 candidates among 229 lost nodes.
- `previous_keys` lets a producer that knows its renames declare them; it takes precedence over fallback keys.
- A link that its own producer re-submits is reset to `intact` on both ends (cause `reaffirmed`): the producer reaffirms it against the current targets, which validation requires to be active.
- **Known limit, measured**: an overload inserted before another overload of the same name in the same file shifts the `~n` ordinal; a link of another graph then stays `intact` but points to the sibling overload (9 of 111,482 nodes, 0.008 %, on the real revision). The fix (hashing the parameter list read from the source) is deferred (section 13).

---

## 5. Submission pipeline

All of section 5 is M4 (`server/src/submission/`) on top of M2 (validation, hashes) and M3 (lookups, writes). The types are in section 11.1.

### 5.1 Delta format

```ts
type Ref = { key: string; graph?: string; link_type?: string } | { anchor: string } | { id: string };
type DeltaItem =
  | { op: "upsert_node"; key: string; type: string; label?: string; anchor_ref?: string; attributes?: Record<string, AttrValue>;
      gap?: GapDeclaration; previous_keys?: string[]; evidence: EvidenceInput[]; origin?: ImportedOrigin }
  | { op: "upsert_link"; key?: string; type: string; source: Ref; target: Ref; attributes?: Record<string, AttrValue>;
      gap?: GapDeclaration; evidence: EvidenceInput[]; origin?: ImportedOrigin }
  | { op: "remove"; ref: Ref; reason?: string }
  | { op: "add_evidence"; ref: Ref; evidence: EvidenceInput[] };
```

- **Refs.** `{key}` designates an element of the submission's graph; `{key, graph}` an element of another graph; `{anchor: "application:pilot"}` the anchor node (`nodeId("anchors", anchorId)`); `{id}` a kernel id (not portable across instances). A ref to a **link** by key also needs `link_type` (the id contains the class).
- **Ids.** `nodeId(g, k) = "n-" + sha256(g + "\u0000" + k)[0..24]`; `linkId(g, cls, k) = "l-" + cls + "-" + sha256(g + "\u0000" + k)[0..24]` (96 bits).
- **Default link key** when `key` is omitted: `<type>(<canon(source)>-><canon(target)>)`, where `canon` gives the key for the same graph, `<graph>::<key>` for another graph and `@<anchor id>` for an anchor. Example: `calls(method:a.cpp#X::f->method:b.cpp#Y::g)`.
- **Upsert carries the complete asserted state**: attributes omitted by a re-submission are removed from the element (the apply writes the full property map).
- **The endpoints of an existing link never change**: an `upsert_link` whose id exists with other endpoints is an error `link_endpoints_changed` (hint: use another key, or remove the old link).
- **Under the replace scope**: an element of the graph is under the scope when `replace_scope = "graph"`, or its `anchor_ref` is in the scope, or it has no `anchor_ref` and the graph's scope intersects the replace scope; a link is under the scope when its source node in this graph is.
- **Contributions kept by a replace** (`keep_contributions: true`, set by the five code readers): a contribution is an active element of the graph whose `origin_principal` differs from the submitting principal. Under the flag the replace never retires a contribution (counted in the diff's `kept_contributions`, 5.5) and never treats it as retired when evidence and endpoints resolve. A link of the graph whose endpoint is retired still follows it (`endpoint_removed`): a contribution on code that disappeared goes with the code, and counts in `removes_other_contributors`. The flag is stored on the `Submission` node. Corrections of the reader's own elements are evidence (`add_evidence`, polarity `contradicts`), which survives a re-run; a reader element removed or re-upserted by someone else is revived or overwritten by the reader's next run.
- **A declared perimeter survives re-reads** (DECISIONS 32.21): when a replace under `keep_contributions` declares a perimeter and the graph is `partial`, the graph keeps its perimeter whole (covers, excludes, depth, coverage, `perimeter_by`) if another principal declared it and is still a contributor, or if the declarer is unknown and the graph has a contributor other than the submitter; the instruction says so in a warning `ignored` on `header.perimeter`, and the partial caps on links do not flip. Otherwise, and for any submission without replace, the header's perimeter applies and `perimeter_by` becomes the submitter. An evidence-only submission never touches it.
- **Evidence-only submissions** (only `add_evidence` items) are open to every principal on every graph, because contradicting someone else's link must be possible (VISION 4.2, 5.3). Contrary evidence always triggers review (5.6).
- **Limits** (`LIMITS`): at most 5000 items and 8 MB per append, 2,000,000 items per submission, natural keys of at most 2048 characters, at least one evidence per upsert.

```ts
interface SubmissionHeader {
  graph: string;                         // ^[a-z][a-z0-9_-]*(\/[a-z0-9][a-z0-9._-]*)?$, e.g. "technical/pilot"
  ontology: string;                      // "technical@1.0.0"
  title: string;
  scope?: string[];                      // anchor ids; required when the graph does not exist, must equal the graph scope otherwise
  perimeter?: Perimeter;                 // { covers, excludes?, depth?, coverage: "complete" | "partial" }
  replace_scope?: "graph" | string[];    // absent: pure delta
  keep_contributions?: boolean;          // with replace_scope only (else INVALID_ARGUMENT): never retire another principal's element
  on_behalf_of?: { person?: string; team?: string };   // must be allowed by the principal's acts_for
  tool?: { name: string; version: string; run_id?: string };
  evidence_catalog?: Record<string, EvidenceSpec>;     // shared evidence; targets must be {uri}
  expected_base_version?: number;        // fail fast with CONFLICT when the graph version differs
  imported_from?: { instance: string; exported_at: string; owner?: string };   // principals with role importer only (section 9)
}
```

### 5.2 Lifecycle

```
open ─append*─> close ─> instructing ─┬─> invalid                                         (validation errors; terminal)
                                      ├─> pending_review ──approve(diff_hash)─> approved ─> applying ─> applied
                                      │                  ├─reject──> rejected
                                      │                  └─withdraw─> withdrawn
                                      └─> (review not required) ─> applying ─> applied   (same queue job, 5.9)
approved ─(hub moved since instruction)─> re-instruct: same diff_hash → applying; other → pending_review (reinstructed_count + 1)
applying ─crash─> on restart: resume from apply_step/apply_offset ; unrecoverable error ─> failed
open/instructing/pending_review/approved ─withdraw (author)─> withdrawn   (refused only while applying or terminal, 6.5)
```

Staging lives on disk under `$KANOPAI_DATA/submissions/<id>/`: `header.json`; `parts/<seq>.ndjson` and `parts/<seq>.sha256` (one per append); `errors.ndjson`, `warnings.ndjson`; then the plan written by instruction under `plan/` (`evidence.ndjson`, `nodes.ndjson`, `links-<class>.ndjson`, `retire.ndjson`, `post-nodes.ndjson`, `post-links-<class>.ndjson`, `evidence-updates.ndjson`, `events.ndjson`, `graph.json`) and the reviewer's detail under `report/` (`impacts.ndjson`, `duplicates.ndjson`, `atypical.ndjson`, `retired.ndjson`, `status-transitions.ndjson`). When a submission reaches a terminal state, `parts/` and `plan/` are deleted; `header.json`, `errors.ndjson`, `warnings.ndjson` and `report/` are kept for `get_submission_diff`.

`append(seq, items)`: `seq` starts at 0; the same `seq` with the same sha256 of the canonical items is a no-op (safe retry); the same `seq` with another hash is `CONFLICT`. Each item is validated **locally** at once (M2 `validateItem`: type, attributes, gap rule, evidence present, key syntax and pattern, anchor id syntax, writers, catalog refs exist); errors and warnings are returned immediately (at most 100 of each per call, with the totals) and written to the files. Any error makes the submission `invalid` at close: validation is strict, one bad element blocks the submission (VISION 7.1). The submission's `principal` must be the one appending and closing.

### 5.3 Graph creation on first submission

When `graph` does not exist: `scope` is required and holds exactly one anchor of each `scope_anchor_types`; the graph id must equal `id_pattern` filled from the scope (`graphIdFor`), or for `cardinality: many_per_scope` that id followed by `-<suffix>` (`graphIdFits`, 3.1); for `cardinality: one_per_scope`, no other graph of the ontology may have the same scope, while `many_per_scope` allows several graphs of the same scope (`database/toyapp` and `database/toyapp-audit`, one per schema); for `single`, the id is the pattern. The principal needs write rights (6.2). The `:Graph` node is created **at apply** with `owner` = the principal's team (or `role:steward` per `default_owner`), `contributors = [principal]`, and the finish step of its first apply gives it `version = 1` (5.8): a rejected first submission leaves nothing. Scope anchors that do not exist are reported in `unknown_anchors`.

### 5.4 Instruction

One queue job, read-only on Neo4j, streaming over the parts. `stagedIds` and the node type map are the only structures proportional to the submission (about 70 MB of strings for 661k ids, plus 165k node types); everything else is streamed or bounded. Lookups use the writer driver in READ mode, in batches of 5000 ids.

```
pass 0  scan all items once: declared derivations (previous_keys: old id → new id); ids hit by remove items;
        endpoints of contradicts links (for 4.6 recomputation)                                                   small maps
pass 1  upsert_node items, batches of 5000:
          id, content hash, form hash; lookupElements(ids) unless the graph is new (fast path: everything is created)
          action = create | update | unchanged | revive; an update whose fingerprint changed (3.1) joins C (4.7) next to F
          evidence: resolve every input (4.2, batched endpoint lookups); evidence already held is skipped;
            under a replace scope, an unchanged element citing only shared evidence is reaffirmed, not rewritten
          state: deriveState() from the element's stored facts (existing) or from scratch (new) → confidence, status, explanation
          counters by type, anchor, class, status transition; completeness.observeNode(); stagedIds.add(id); nodeTypes.set(id, type)
          created nodes: fallback-key hashes into created_fallback (skipped when the graph is new); duplicate_check types:
            findProbableDuplicates (batched)
          write plan/evidence and plan/nodes (rows for create, update, revive only; unchanged rows are counted, not written)
pass 2  upsert_link and add_evidence items, batches of 5000:
          endpoints → ids; an endpoint must be in stagedIds or exist active (lookupNodeTypes, batched);
          an {anchor} endpoint that does not exist goes to unknown_anchors; any other missing endpoint is an error unknown_endpoint
          checkEndpoint() against the ontology; endpointShape() → atypical_endpoints counters (non-blocking)
          cross_graph_source/target; partial_floor = an endpoint in another graph with coverage partial
          own links are written intact on both ends (cause created or reaffirmed)
          same per-item work as pass 1 → plan/links-<class>; add_evidence → plan/post rows for the target element
          own-graph endpoints of links with partial_floor or of contradicts links → dependents
pass 3  replace scope: streamScopeIds(graph, scope) (constant memory); every active id not in stagedIds → plan/retire;
          count retired elements whose origin_principal differs from the submitting principal (removes_other_contributors);
          under keep_contributions such an element is skipped and counted in kept_contributions instead (minus those
          retired later in the pass because their endpoint went)
        explicit remove items → plan/retire (the element must exist and be active, else error not_found)
        cross-graph links touching the graph (4.7): skipped when the graph has none; otherwise stream them once,
          keep those whose endpoint in this graph is in R ∪ F ∪ V ∪ C, compute endpoint states, impacts, dependents;
          a link newly derived by code_changed only counts in to_review_elsewhere, not in breaks_elsewhere
        evidence re-resolution (4.2); holders become dependents
        dependents: fragileFacts / contradictsFacts (batched), deriveState() → plan/post rows, status transitions
        unknown anchors: scope anchors, anchor_ref values and {anchor} endpoints not active in graph anchors
        completeness.finish(): constraints evaluated on the projected graph (5.5); form 1 probes existing links for unsatisfied nodes
        events and notifications → plan/events; graph record after apply → plan/graph.json
        diff → Submission.diff_json, diff_hash; review decision (5.6)
```

What the instruction checks, mapped to VISION 5.2:

| VISION 5.2 item | Where |
|---|---|
| validation against the ontology | append (local) and pass 2 (endpoint existence and types) |
| completeness constraints of the ontology | `CompletenessEvaluator` (4 forms; form 1 uses staged links plus a probe of existing links) |
| links of other graphs made `derived` or `orphaned` | pass 3, algorithm 4.7 |
| gaps, hypotheses and contradictions introduced or resolved | status transitions old → new of staged and dependent elements |
| referenced anchors that do not exist | passes 2 and 3 |

### 5.5 Structural graph diff

The diff is the object the owner reviews (VISION 5.2, structural version of VISION 12). Example for a re-index of pilot after one revision (numbers illustrative except where measured):

```json
{
  "submission_id": "s-20261013T153012Z-3f9a", "graph_id": "technical/pilot", "graph_created": false,
  "ontology": "technical@1.0.0", "ontology_version_change": false, "replace_scope": "graph",
  "graph_version_before": 1, "graph_version_after": 2, "instructed_at_seq": 7,
  "totals": { "items": 661428, "nodes": { "created": 210, "updated": 19100, "unchanged": 0, "reaffirmed": 143850, "revived": 3, "retired": 229 },
              "links": { "created": 1900, "updated": 2400, "unchanged": 0, "reaffirmed": 493500, "revived": 0, "retired": 1650 },
              "evidence": { "created": 2, "reresolved": 1 } },
  "by_type":   { "method": { "created": 120, "updated": 8200, "retired": 44 }, "calls": { "created": 900, "retired": 700 } },
  "by_class":  { "depends_on": { "created": 1500, "updated": 2000, "retired": 1300 }, "contains": { "created": 400, "retired": 350 } },
  "by_anchor": { "@scope": { "created": 2110, "updated": 21500, "retired": 1879 } },
  "status_transitions": { "this_graph": { "new->gap": 40, "asserted->gap": 2 }, "elsewhere": { "asserted->to_confirm": 1, "asserted->gap": 1 } },
  "introduced": { "gap": 42, "refuted": 0, "contradiction": 0, "to_confirm": 1, "hypothesis": 5 },
  "resolved":   { "gap": 4, "contradiction": 0, "to_confirm": 0 },
  "gaps_by_reason": { "external_dependency": 30, "unresolved_target": 10, "parse_failure": 2 },
  "link_states_elsewhere": { "examined": 41, "intact": 39, "derived": 1, "orphaned": 1 },
  "breaks_elsewhere": { "total": 3, "by_graph": { "functional/billing": { "owner": "team-billing", "derived": 1, "orphaned": 1, "evidence_unresolved": 1 } },
                        "sample": [ /* at most 50 Impact, full list via get_submission_diff(section "impacts") */ ] },
  "to_review_elsewhere": { "total": 1, "by_graph": { "functional/billing": { "owner": "team-billing", "links": 1 } } },
  "removes_other_contributors": 0,
  "kept_contributions": 0,
  "unknown_anchors": [],
  "probable_duplicates": { "count": 0, "sample": [] },
  "atypical_endpoints": { "count": 2400, "by_link_type": { "calls": { "method->type_alias": 509 }, "extends": { "class->method": 0 } } },
  "completeness": [ { "constraint": "symbols_are_contained", "kind": "node_has_link_of_class", "violations": 0, "violations_before": 0, "sample": [] } ],
  "validation": { "errors": 0, "warnings": 0, "sample": [] },
  "review": { "required": true, "reasons": ["breaks_elsewhere"] }
}
```

- `link_states_elsewhere` is the measurement VISION 12 asks for: `examined` counts every active link of another graph that touches this graph (all of them are streamed in pass 3), and `intact`, `derived`, `orphaned` give their states after this submission. `breaks_elsewhere` counts only the changes this submission causes.
- `to_review_elsewhere` counts the links of other graphs newly derived only because the body of their code changed (cause `code_changed`, 4.7), by graph with its owner; they are not in `breaks_elsewhere` and its sample. `kept_contributions` counts, under `keep_contributions`, the elements of other principals the replace kept and that are still active after it (5.1); it is 0 otherwise.
- `introduced.refuted` counts the elements whose status becomes `refuted` (a human arbitration against the claim, 4.6). `introduced.contradiction` counts the elements that receive contrary evidence or a contradicts link or become `contradiction`, minus those whose final status is `refuted`: an arbitration is a verdict to read, not a contradiction left open. Both count toward the `introduces_contradiction` review reason (5.6).
- `diff_hash` = sha256 of the canonical JSON of the diff without `submission_id`, `instructed_at_seq` and `review`. Samples are sorted by id, so the hash is deterministic.
- `Impact = { link_id, link_graph_id, link_type, class, endpoint: "source"|"target", from_state, to_state, cause, endpoint_id, endpoint_key, derived_to, dependent_ids }`.

### 5.6 Breaks elsewhere and the auto-approval rule (VISION 5.2)

`breaks_elsewhere.total` counts links of **other** graphs that become `derived` or `orphaned`, plus evidence held by elements of other graphs that stops resolving. `review.required = false` exactly when **all** of these hold, otherwise the failing reasons are listed with the codes of `REVIEW_REASONS`:

| Condition | Reason code |
|---|---|
| `validation.errors = 0` (otherwise the submission is `invalid`, not reviewed) | `validation_errors` |
| the ontology does not say `always_review` (so never for `anchors`) | `always_review` |
| `unknown_anchors` is empty | `unknown_anchors` |
| `breaks_elsewhere.total = 0` | `breaks_elsewhere` |
| `introduced.contradiction + introduced.refuted = 0` (contrary evidence, contradicts links, elements becoming `contradiction` or `refuted`, here or elsewhere) | `introduces_contradiction` |
| `removes_other_contributors = 0` | `removes_other_contributors` |
| no ontology version change on an existing graph | `ontology_version_change` |

A link derived only by `code_changed` is not a break (4.7): `to_review_elsewhere` and `kept_contributions` are reported and are not review reasons, so a re-read whose only effect elsewhere is a changed body is auto-approved. Completeness violations, warnings, atypical endpoints and probable duplicates are reported and never block (they measure; VISION 9). An auto-approved submission notifies the graph owner after the fact (5.10).

### 5.7 Review

`review_submission({submission_id, decision, comment, diff_hash})`:

- Allowed for a principal of kind `person` or `team` whose id or team equals the graph `owner`, and for stewards; for a graph owned by `role:steward`, stewards only. **Tools never review** (`FORBIDDEN`). For a graph being created, the would-be owner (the submitter's team) reviews.
- **No self-approval** (hardening H2): `review_submission` is `FORBIDDEN` when the reviewer is the submitting principal, the person in `on_behalf_of.person`, a member of the team in `on_behalf_of.team`, or a person or team listed in the `acts_for` of a submitting tool or team principal (a tool that leaves `on_behalf_of` out still speaks for the persons it may act for); stewards are subject to the same rule for their own submissions. The hint says another person who can review the graph (its owner or a steward) must decide. The dev compose keeps two persons (`operator`, `steward`) so the other one can always review. The dev seed (D16) is subject to it too: the seed steward submits the anchors, which then wait for the review of another steward (a second steward must be configured for the seed to complete).
- **Solo review mode** (v0.26, a consultant alone on one workstation). Off unless the principals file declares `solo_reviewer: <person id>` at its top level (the loader refuses an id that is not a person principal of the file). The declared person may approve or reject a submission that the no-self-approval rule would refuse him (made by him, on his behalf, or by a tool or team whose `acts_for` names him or his team): the review is then recorded with `review_mode: "delegated_go"`, `decided_by: <that person>` and the words of his explicit go as `decision_comment`, which is mandatory (`INVALID_ARGUMENT` when empty or blank). The owner and steward rights above still apply, and a tool still never reviews; anyone else keeps the rule unchanged, and a review the rule allowed anyway stays `human`. When that person decides a proposal (5.11) the rationale holds the words of the go, is mandatory, and the decision's submission is recorded `delegated_go` with his name and words instead of `auto`. The agent never holds his key: the field launcher's `kanopai review <submission> approve|reject --go "<words>"` and `kanopai decide <proposal> approve|reject --go "<words>"` read it from `config/kanopai.env`, refuse to run without `--go`, and the agent runs them only after the consultant's explicit go (`skills/kanopai-write`, section 5). In that mode the launcher's own writes (`app add`, the seed views) are submitted and approved by that person too, instead of `steward` and `steward-2`. The field zip's principals declare `solo_reviewer: operator` (with the steward role); a hub run by several people deletes the line. In the control tower, « Accorder » on Hub clicked by that person is such a go, recorded with the words « Accordé depuis la tour » (« Refusé depuis la tour » for « Refuser »).
- `approve` requires the `diff_hash` the reviewer saw; a different current hash is `STALE_DIFF` with the current summary. Approval of a submission whose `unknown_anchors` is not empty is refused with `UNKNOWN_ANCHORS` (hint: create the anchors in graph `anchors` first, or declare unresolved_anchor gaps); this is the VISION 10 sequence "the owner creates the anchors, then approves".
- An approved submission is queued for apply. When `_Hub.seq` has moved since `instructed_at_seq`, the job **re-instructs first** against the current state (VISION 5.3); if the new `diff_hash` equals the approved one the submission is applied, otherwise it returns to `pending_review` with `reinstructed_count + 1`, the new diff, and a `reinstructed` notification to the reviewer and the submitter.
- `reject` keeps the submission, its diff and its report (history); `withdraw` (the submitter, before `applying`) likewise.

### 5.8 Apply

Batches of 2000 rows, one write transaction each. Every transaction also records progress (`apply_step`, `apply_offset`) on the `Submission` node, and every write is idempotent (MERGE on deterministic ids, full property maps), so a restart resumes at the first unfinished batch and a replayed batch changes nothing. Order:

1. **start**: `MERGE (g:Graph {id: $g}) ON CREATE SET g = $create SET g.state = 'applying', g.applying_submission = $sid`; `Submission.status = 'applying'`.
2. **evidence**: `UNWIND $rows AS row MERGE (e:Evidence {id: row.id}) ON CREATE SET e = row.props`.
3. **nodes**: `UNWIND $rows AS row MERGE (n:Node {id: row.id}) SET n = row.props WITH n, row WHERE row.anchor SET n:Anchor`.
4. **links**, one static query per class (Cypher cannot parameterize a relationship type; the class comes from `RELATION_CLASSES`, never from input):
   `UNWIND $rows AS row MATCH (s:Node {id: row.source_id}) MATCH (t:Node {id: row.target_id}) MERGE (s)-[r:DEPENDS_ON {id: row.id}]->(t) SET r = row.props`.
5. **retire**: `UNWIND $rows AS row MATCH (n:Node {id: row.id}) SET n.retired = true, n.retired_in_submission = $sid, n.retired_at = $at, n.retired_cause = row.cause`, and per class `MATCH ()-[r:<R> {id: row.id}]->() SET r.retired = true, ...` (the plan line carries the cause; a plan written before it existed writes none).
6. **post**: derived state of dependents, endpoint states of foreign links, evidence re-resolution: `UNWIND $rows AS row MATCH (n:Node {id: row.id}) SET n += row.set` (per class for links), `MATCH (e:Evidence {id: row.id}) SET e.family = row.family, e.resolution = row.resolution`.
7. **events**: `UNWIND $rows AS row MERGE (e:Event {id: row.id}) ON CREATE SET e = row.props`.
8. **finish**, one transaction: graph properties from `plan/graph.json` (`contributors`, `coverage`, `perimeter_*` with `perimeter_by`, `ontology_version`, `last_replace_*`), `g.version = g.version + 1` (1 for a new graph), `g.version_at`, `g.state = 'active'`, `g.counts_json` (recounted by M3 `recountGraph`, index-backed), `_Hub.seq + 1`, `Submission.status = 'applied'`, `applied_at`, `graph_version_after`.

During apply, `Graph.state = 'applying'` and every MCP read touching that graph lists it in `applying_graphs` (6.3). A 661k-element apply cannot be one transaction in a 1 GB heap, so **apply is not atomic for readers**: they see a flagged half-applied graph rather than nothing (decision D12, attention). Measured write rates put the pilot apply at one to two minutes.

### 5.9 Queue and concurrency

One kernel process per hub (documented; the MVP has no replicas). One in-process FIFO job queue for `instruct` and `apply`, concurrency 1. `open`, `append`, `validate_delta` and every read run outside the queue and are never blocked. A submission whose review is not required is **instructed and applied in the same job**, so nothing can be applied between its instruction and its apply; a human-approved submission is re-instructed when the hub moved in between (5.7). The second submission on a graph is therefore always instructed against a state that includes the first (VISION 5.3). Pending submissions do not block others. `get_submission` reports `queue_position`.

### 5.10 Notifications

The MVP inbox is `list_notifications` (6.4), reading `notification` events (one per audience). Written at apply: `auto_approved` to the owner of the graph; `applied` to the submitter; `impacted_by` to the owner of every graph in `impacted_graphs` (this is the VISION 10 "le responsable du graphe fonctionnel est notifié"). Written at instruction: `review_requested` to the owner. Written at review: `rejected` and `reinstructed` to the submitter. No mail or webhook in the MVP.

### 5.11 Governance operations, catalog releases, seed

- `propose` builds a submission to graph `governance` (created on first use, owner `role:steward`) with a `proposal` node (natural key `proposal:<time-sortable id>`, `state: open`, `draft_issues` from `checkDraft`, which parses the draft with the catalog loader) and `proposal_concerns` links to the given anchors. Evidence: `human` when the caller is a person, else `inference`, target `{uri: "kanopai://proposal/<submission id>"}`. Any authenticated principal may propose.
- `record_proposal_instruction` (the external instruction skill) adds a `proposal_instruction` node with `current: true`, an `instructs` link, and re-submits the proposal with `state: instructed`. Any authenticated principal. **An instruction is corrected, not added to**: when the proposal already has a current instruction, the call needs `supersedes` (a `Ref` of that instruction) and refuses with `INVALID_STATE` and a hint naming it otherwise; a `supersedes` that is not an instruction of this proposal, or not its current one, is `INVALID_ARGUMENT` (`NOT_FOUND` when it is no instruction at all). The new instruction gets a `supersedes` link to the old one, and the old one is re-submitted with `current: false` (like the proposal's state, in the same submission); nothing is retired, so the history keeps both. An instruction counts when it is active, is not `current: false` and is the target of no `supersedes` link; instructions recorded under 1.0.0 (no `current`) count, and several of them are read through the latest, which the correction then supersedes together with the others.
- `decide_proposal` (stewards only) adds a `decision` node and a `decides_proposal` link and sets the proposal `state`. It rests on the proposal's **current instruction only**: for `converted_to_enrichment`, the ontology to enrich is the `enrichment_target` of the current instruction, else the `enriches` of the proposal, so a superseded instruction no longer steers the next step or the `enriches` link. `outcome: approved` **requires** a `commitment` (VISION 7.3: no ontology enters the catalog without a producer committed to fill it), which adds a `production_commitment` node and a `commits_to` link. A commitment names its producers with `principal` and `principals` (merged without duplicates; stored in `principals`, `principal` kept as given); **each must exist in the principals file and be allowed to deposit every family of `evidence_families`** (`familyAllowed`), otherwise `INVALID_ARGUMENT` with a hint and nothing is written. A commitment with no principal is accepted as before. The result returns the manual next step: *publish `catalog/<proposed_name>/1.0.0.yaml` with `proposal: <proposal key>` and restart the server*.
- These three operations are kernel-built submissions with the **caller as principal** (origin is the caller), exempt from graph write rights but not from `writers` rules; a direct submission to `governance` needs role `steward` (6.2); `governance` is not `always_review`, so they auto-approve when nothing breaks.
- **Catalog sync** at startup: for every loaded ontology without an active `ontology_release` node of the same `sha256`, the kernel submits one to `governance` as the built-in `SYSTEM_PRINCIPAL` (`kanopai`, kind tool, role steward, never authenticatable), with a `released_from` link when the file names a `proposal`, and the evidence `{family: tool, target: {uri: "catalog:<file>?sha256=<sha256>"}}`. The catalog is thereby visible in the read layer as part of the governance graph. Unchanged files submit nothing.
- **Migration of the governance graph** (VISION 7.1: a graph that follows an ontology migrates). A graph keeps the ontology version it was created at, and the three operations above write at that version. When the latest published `governance` is newer than the graph's version, the catalog sync, instead of the plain delta, submits **one replace submission** (`replace_scope: "graph"`, ontology = the latest version) as `SYSTEM_PRINCIPAL`: every active node and link of the graph re-stated as it is (links by their key, endpoints by id) under one shared `tool` evidence `migration` targeting the new ontology file, plus the `ontology_release` nodes the sync had to write anyway. Re-stated elements do not change, so the diff counts them `reaffirmed`, retires nothing and rewrites nothing. A version change is never auto-approved (`ontology_version_change`): the submission waits in `pending_review` for a **steward** (`review_submission`; the kernel cannot approve its own), and the log at startup says so. While it waits, `propose`, `record_proposal_instruction` and `decide_proposal` answer `INVALID_STATE` naming the submission (a write made in the meantime would be retired by the approval, which replaces the graph), and a further sync submits nothing. A rejected migration is submitted again at the next startup. A graph created after 1.1.0 is created at the latest version and never migrates. The replace goes through `submit`, so it is bounded by 5000 items (13.2).
- **Seed** (dev compose only): when `KANOPAI_SEED_FILE` is set, after the server listens, the anchors of the file that do not exist yet are submitted to `anchors` by the principal `KANOPAI_SEED_PRINCIPAL` (a steward), then approved with the comment `operator seed file <path>` by the steward `KANOPAI_SEED_REVIEWER` (the dev compose sets `steward-2`; a lone developer holds both keys). The seed principal cannot approve its own submission (no self-approval, 5.7 and hardening H2): without `KANOPAI_SEED_REVIEWER`, or with a reviewer who is not another steward, the submission stays `pending_review` for another steward and a log line says so, and the producers that wait for the anchors stop. Anchors are always reviewed (VISION 4.4); the former convention of a steward approving its own seed (decision D16) is withdrawn.

### 5.12 Volume and memory (5 CPU, 3.7 GB VM)

- The producer streams 5000-item chunks (about 2.5 MB of JSON) through `submission_append`; the server writes them to disk without keeping them.
- Instruction holds `stagedIds` and `nodeTypes` (about 90 MB at 661k) plus bounded maps; server heap capped at `--max-old-space-size=768`.
- Neo4j transactions hold at most 2000 rows; `db.memory.transaction.max = 256m`. A single 100k-row transaction exceeded 358 MB of transaction memory on a 512 MB heap during this design's measurements, so the 2000-row bound is not optional.
- Fast path for a new graph: no existence lookups in pass 1 and no fallback map (deterministic ids cannot collide with another graph).
- Expected first load of pilot: instruction under a minute, apply one to two minutes; measured and recorded by the smoke test (12.4).

---

## 6. MCP server

### 6.1 Transport

Node `http` server (no Express) on `KANOPAI_PORT` (default 3000) and `KANOPAI_HOST` (default every interface; the field zip sets its loopback address), owned by M6:

```ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

// POST /mcp
const principal = principals.authenticate(bearerOf(req));            // null -> HTTP 401 before MCP
if (!principal) return sendJson(res, 401, { error: { code: "UNAUTHENTICATED", message: "unknown or missing API key", hint: "Send Authorization: Bearer <key> with a key from the principals file." } });
const body = await readJsonBody(req, LIMITS.httpBodyBytes);           // 413 when larger, 400 when not JSON
const mcp = buildMcpServer(ctx, principal);                           // a fresh server per request, tools close over the principal
const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
res.on("close", () => { void transport.close(); void mcp.close(); });
await mcp.connect(transport);
await transport.handleRequest(req, res, body);
```

- **Stateless mode** (`sessionIdGenerator: undefined`): no session store; a restart is invisible to clients; long operations are polled (`get_submission`), never streamed.
- `GET /mcp` and `DELETE /mcp` → 405 with `Allow: POST`. `GET /health` → `{ ok, neo4j: boolean, queue_length, catalog: ["anchors@1.0.0", ...], version }`, HTTP 200 when Neo4j answers, 503 otherwise. Any other path → 404.
- **Frontend routes** (`server/src/mcp/app.ts`, docs/FRONTEND-BUILD-BRIEF.md), `GET`/`HEAD` only (405 otherwise) except the kit below:
  - `/app` and `/app/<route>`: the static build of `KANOPAI_FRONTEND_DIR` (default `frontend/dist`, `/app/frontend/dist` in the image). A path whose last segment has no extension answers `index.html` (client-side routes, `cache-control: no-cache`); `assets/*` answers with its content type and `public, max-age=31536000, immutable`; a missing file, a `..` or a symlink out of the build → 404. No build → 503 with one text line.
  - `GET /app/source?file=<path>&from=<n>&to=<n>`: authenticated like `/mcp` (401 before anything else); 404 when `KANOPAI_SOURCE_ROOT` is unset. `file` must be a plain relative path (no `..`, `.`, empty segment, leading `/`, backslash or drive: 400), a non-retired node `file:<path>` of type `file` in a `technical/*` graph scoped on an application (one read on the read layer: 404 otherwise), and resolve inside the root once symlinks are followed (403). Answers `{ file, from, to, lines }`, at most 60 lines (`to` clamped to `from + 59`, then to the end of file); a line that is not UTF-8 is decoded as Latin-1. One log line per call (principal, file, status).
  - The run kit for a client's teams (its two routes under `/app/` and the launcher command) was removed with the team kit: the zip is the only package, and `kanopai skills install` is the only way skills reach a project.
  - `GET /app/keys`, `POST /app/keys`, `POST /app/keys/<name>/replace`, `DELETE /app/keys/<name>`: keys managed at run time (`server/src/mcp/keys.ts`, 6.2), authenticated like `/mcp` (401 first).
  - **Control tower** (`server/src/mcp/tower.ts`, AGENTIC-BRIEF section 8), under `/app/api/` so that no route takes the name of a screen of the single-page app; authenticated like `/mcp` (401 first); a coded error of the read layer or the submission service keeps its `{ error }` shape with its HTTP status (404 `NOT_FOUND`, 403 `FORBIDDEN`, 409 `CONFLICT`/`INVALID_STATE`/`STALE_DIFF`, 413 `LIMIT_EXCEEDED`, 400 for the argument codes, 500 `INTERNAL`); a wrong method → 405 with `Allow`.
    - `GET /app/api/hub` → `{ version, neo4j, queue_length, last_backup_at: null, code_read_at, graphs, parts_read_in_part, parts_read_in_part_error, pending, recent_submissions }`. `code_read_at` is the latest reading of the `technical` graphs (`last_replace.at`, else `version_at`), null without one; each graph is `{ id, ontology, ontology_version, coverage, covers, excludes, declared_by, last_write_at, nodes, links }` from `list_graphs`; `parts_read_in_part` runs `view:parts_status` on each platform that has a `landscape/<slug>` graph and keeps the parts with no file in a technical graph (`not_loaded`) and the parts of kind service, server, function, batch or worker whose code is read but which have neither an entry point nor a start point (`no_entry_point`: their calls are not read); null with `parts_read_in_part_error` when the view cannot run. `pending` is `{ total, by_nature, items }` of `list_pending_decisions` (100 items at most); `recent_submissions` the last ten of `list_submissions`. The hub records no backup: `last_backup_at` is always null.
    - `GET /app/api/catalog` → `{ ontologies: [{ name, version, status, versions, description, audience, node_types: [{ name, description, natural_key_example }], link_types: [{ name, class, description, sources, targets }], graphs: [{ id, coverage, last_write_at }], examples: [{ request, needs, answerable, missing }] }] }`, one entry per ontology name at its latest published version; an end in another ontology is written `<ontology>/<type>`. The examples come from `examples.yaml` next to `KANOPAI_AUDIENCES` (`compose/config/examples.yaml`, `config/examples.yaml` in the zip), read at every call: `{ kanopai_examples: 1, examples: { <ontology>: [{ request, needs: [<ontology>...] }] } }`; a request is answerable when every ontology of `needs` has a graph here, `missing` names the others. Absent file → no example; invalid file → 500.
    - `GET /app/api/views` → `{ mission: TowerView[], shipped: TowerView[] }`, `TowerView = { key, name, description, presentation, scope, parameters, language, author, on_behalf_of, created_at, updated_at, shipped }`; shipped means its key is in `seed-views.ndjson` next to `KANOPAI_AUDIENCES` (the launcher's file); mission views newest first. No views graph → both empty.
    - `DELETE /app/api/views/<slug>` → a submission of the caller that removes `view:<slug>` (`op: remove`). A read key → 403; a shipped view → 409 `INVALID_STATE` (the launcher would put it back at the next start); unknown → 404. The views graph is always reviewed (view@1.1.0): when the caller is the solo reviewer (5.7), the route approves at once with the go « Suppression de la vue demandée depuis la tour de contrôle » and answers `200 { deleted: true, submission }`; otherwise the removal waits for another person in the queue and the route answers `202 { deleted: false, submission }`.
    - `GET /app/api/views/<slug>/export?<parameter>=<value>...` → the view run with its declared parameters taken from the query string (typed from its `parameters`), as one standalone HTML file (`content-disposition: attachment; filename="<slug>.html"`, no script, no external resource): name, key, form, author and date, the parameters, the description, the first page of rows as a table (1,000 at most, the file says when more rows exist).
  - **The screens** (`frontend/src/tower/`, AGENTIC-BRIEF section 8). `/app` is a single-page app, the control tower, behind a key gate (the person key, checked with `whoami`, kept in the tab's `sessionStorage`). One frame on every screen: the 4 px gradient bar, the header (KanopAI, the platform's name, one pill per top-level application: the platform the screens read, kept in `localStorage`), an icon rail and its drawer with the four entries, the breadcrumb line with the status line (code freshness, applications read in part, pending count, « hub injoignable » when the hub or Neo4j does not answer; `GET /app/api/hub` read every minute and after a write; the whole line opens Hub), the provenance line naming what was read. Any application name opens the Explorer centred on it (`/?application=<slug>`).
    - **Explorer** (`/`, landing; `docs/EXPLORER-BRIEF.md`): one SVG map of every graph of the platform, from its applications or components down to a method, a column or a screen zone. It reads six stored views, `view:map_elements`, `view:map_links` (one read per graph, two for the code: `links` = `calls`, then `others`) `view:map_members` (on opening), `view:map_search` (on a pause in typing) `view:map_thread` (a member at the centre of the thread) and `view:map_points` (the names behind « Tout voir », one read per graph, on opening it), plus `view:parts_map` and `view:parts_status` for the applications. Families, levels, loops and kinds are computed by the screen (`structure.ts`, `level.ts`), on every element of the level before « Largeur » reduces it; a level is a row, the members of a loop are ringed on theirs, and nothing of it is shown while a read of links is missing. What was read is kept in the page while the graphs' `last_write_at` stay the same. The address keeps the whole state: `dans` (repeated: what is open), `choix`, `application`, `component`, `depth`, `largeur`, `liens`, `certitude`, `regrouper`, `masque` (repeated: hidden graphs), `cherche` (the search), `fil` (repeated: the trail of the thread, its centre last), `voir=tout` and `point` (« Tout voir » and what is chosen there). « Tout voir » (`points.ts`, `EverythingMap.tsx`) draws one point per element on a canvas, circles, lines and names in SVG over it; the places come from the counts of `view:map_elements` alone, so they are the same at each opening and do not wait for the names; above 200,000 elements a point stands for several. The circles show before the links; a read of links that fails is retried once, then said and can be retried. The placement is the screen's own code (no d3-force), seeded, run outside React.
    - **Views** (`/vues`, `/vues/<slug>?<parameter>=<value>`): the gallery of `GET /app/api/views` (mission views as cards, shipped views as rows with French titles); an opened view runs through `run_view` (1,000 rows) with the values of the address, an application parameter left out taking the current platform. A diagram whose rows all join two applications of the platform is drawn as floors with its loops; otherwise by its form (table, paths, map, diagram, process through the lazily loaded BPMN viewer). « Exporter » calls the export route; « Supprimer » (mission views only, confirmed by a second click) the delete route.
    - **Catalog** (`/catalogue?ontologie=<name>`): read only, from `GET /app/api/catalog`: the ontology cards (those with a graph first), the chosen ontology's schema drawn as a layered graph of its node and link types, its graphs in this hub with coverage and freshness, a chosen type's natural key and attributes (`get_ontology`), and the example requests with « Copier ».
    - **Hub** (`/hub`, docs/HUB-TAB-BRIEF.md): the filled graphs with what their reader says it read, out of what, and what it set aside (the numbers of the perimeter's sentences, else « non communiqué »), the internal graphs folded, the writes of the day; what waits: « Accorder » and « Refuser » with a second click on a submission under review (`review_submission` on the current `diff_hash`) or a proposal (`decide_proposal`), then the questions to ask or the request that has the agent sort the reading; folded, the state of the server and the keys (`/app/keys`), which the referent alone lists, creates (value shown once), replaces and revokes.
  - `GET /app/source` above and `GET /app/branding` below were read by the previous screens; the tower reads neither. They stay while the launcher, the package layout and the install skill carry their settings (`KANOPAI_BRANDING`, `KANOPAI_SOURCE_ROOT`).
  - `GET /app/branding`: `KANOPAI_BRANDING` (`compose/config/branding.yaml`, format in `branding.yaml.example`) as `{ client_name, accent, logo_url }`, read at every call; absent file → all three null; invalid file → 500. `GET /app/branding/logo` serves the logo file named in the YAML (a bare file name next to it). Not authenticated: the page shows it before the key is typed.
- Tools are registered with `mcp.registerTool(name, { title, description, inputSchema, outputSchema, annotations: { readOnlyHint, destructiveHint: false, idempotentHint, openWorldHint: false } }, handler)`, using zod 4 object schemas (`z.strictObject` at the top level, so a misspelt argument is refused; SDK 1.30.1 accepts them as well as raw shapes). Descriptions are written for agents: what the operation answers, its bounds, and which operation to call next.
- Results: `{ content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result }`. Errors: `{ isError: true, content: [{ type: "text", text: JSON.stringify({ error }) }] }` with `error: ToolError = { code, message, hint, details? }`, and no `structuredContent`: the SDK 1.30.1 server skips output-schema validation for `isError` results, but its client validates `structuredContent` against the tool's output schema even then, so a `{ error }` object would fail on the client. Clients read the error from `content[0].text`. Input that fails the zod schema is rejected by the SDK itself with an `isError` text result.
- MCP reads run on the **reader** driver in READ access mode: the bounded MCP is built on the read layer, not next to it (VISION 11.2).

### 6.2 Authentication and rights

`Authorization: Bearer <key>`. The principals file (`KANOPAI_PRINCIPALS`, YAML, M1 `loadPrincipals`):

```yaml
principals:
  - id: codegraph-pilot               # ^[a-z][a-z0-9_-]*$
    kind: tool                            # person | team | tool
    team: team-pilot
    display_name: CodeGraph producer for pilot
    roles: []                             # steward (the catalog "rôle habilité"), importer (section 9)
    api_key_env: KANOPAI_KEY_CODEGRAPH    # exactly one of api_key_env (dev) or api_key_sha256 (64 hex)
    evidence_families: [tool, inference]  # optional; default by kind (4.2)
    write: { graphs: ["technical/pilot"], anchors: ["application:pilot", "repository:pilot"] }
    acts_for: [operator, team-pilot]  # persons or teams it may write on behalf of
```

- Keys are compared by sha256 with `timingSafeEqual`. A principal whose `api_key_env` variable is unset is loaded but cannot authenticate (logged at startup, one line per principal); with `KANOPAI_REQUIRE_KEYS=1` (set in the dev compose) the server refuses to start instead. There is no default key anywhere: `compose/config/principals.yaml` and `compose/podman-compose.yml` carry no key value, and the dev values come from `compose/.env`, copied once from `compose/.env.example` (hardening H2).
- **Write on graph G** requires both: a `write.graphs` glob matches G's id, **and** every anchor touched matches a `write.anchors` glob, where the anchors touched are G's scope, the `replace_scope` anchors, the `anchor_ref` values of the items and, for graph `anchors`, the anchor ids being written. Linking **to** an anchor is not writing under it. Globs support `*` only. A node or link type with `writers` also requires that role. A direct submission to graph `governance` (outside the operations of 5.11) also requires role `steward`: those operations check the proposal state and the caller in code, and a `write.graphs` glob alone must not rewrite a proposal's `state`; any other principal may only add evidence to it.
- Evidence-only submissions are open to every principal (5.1). Governance operations follow 5.11.
- **On behalf of** (VISION 8.1 question 8): a `person` principal is its own `origin_person`; a `tool` or `team` principal may set `header.on_behalf_of`, accepted only for ids in its `acts_for` (otherwise `FORBIDDEN`); the accepted person or team is recorded as `origin_person` / on the submission. Everything else in the origin comes from the authenticated principal, never from the request.
- Review rights: 5.7. Reads are open to every authenticated principal (VISION 5.4).
- **Referent and keys managed at run time** (AGENTIC-BRIEF section 8). The file's top-level `referent: <id>` names a person principal of the file (default: its `solo_reviewer`; neither: nobody manages keys). The referent's key alone lists, creates, replaces and revokes keys; nothing restarts. A created key is stored in `<KANOPAI_DATA>/keys.json` (mode 600, written by rename) as `{ name, rights, sha256, created_at, created_by, revoked_at }`, next to `last_used: { <name>: <ISO time> }` for every key, file keys included (written at most once a minute, and at stop). The clear value (`kp_` and 43 base64url characters) is returned once, by `POST`. A created key authenticates as a principal `{ id: name, kind: tool, team: <the referent's team>, roles: [], acts_for: [] }`: as a tool it never reviews (5.7), so it never grants. Its `rights`:
  - `read`: `write.graphs: []`, families `[inference]`, and every tool with `readOnlyHint: false` answers `FORBIDDEN` (checked in `runTool`, so evidence-only submissions and `propose` are refused too);
  - `read_propose`: `write: { graphs: ["*"], anchors: ["*"] }`, families `[inference, document, code, configuration, contract]`; `governance` stays closed (role steward).
  A revoked key no longer authenticates from the response on, still resolves by `get(id)` so that its submissions and reviews keep its name, and its name is never given again. Names follow `^[a-z][a-z0-9_-]*$`, at most 40 characters, and differ from every file principal and from `kanopai`; a file principal added later under a created key's name stops the server at start.
  - `GET /app/keys` (referent) → `200 { keys: KeyView[] }`, `cache-control: no-store`; 403 for any other key, `details.referent` naming who manages the keys, `KeyView = { name, source: "file" | "hub", rights: "read" | "read_propose" | "grant", referent, display_name, created_at, created_by, last_used_at, revoked_at, replaced_at, replaced_by }` (file keys: `grant` when the principal may review, else by its write globs; no value ever).
  - `POST /app/keys` `{ name, rights: "read" | "read_propose" }` (referent) → `201 { key: KeyView, value }`, `cache-control: no-store`; 400 bad name or rights, 403 not the referent, 409 `CONFLICT` name taken.
  - `POST /app/keys/<name>/replace` (referent) → `200 { key: KeyView, value }`, `cache-control: no-store`: a new value for a created key; the old one stops at once, `keys-replaced.json`, beside `keys.json`, keeps `{ <name>: [{ at, by }] }` (apart, so that the previous version still opens `keys.json`); 403, 404 unknown, 409 `INVALID_STATE` for a revoked key or a key of the file.
  - `DELETE /app/keys/<name>` (referent) → `200 { key: KeyView }`, idempotent; 403, 404 unknown, 409 `INVALID_STATE` for a key of the file (edit the file and restart).

### 6.3 Conventions

- **Refs** are `{id}`, `{key, graph, link_type?}` or `{anchor}` (5.1); every operation that takes an element accepts the three.
- **Pages**: `{ items, next_cursor: string | null }`. The cursor is opaque (base64url of the last sort key and id); results are ordered by id (keyset, never `SKIP`), except fulltext searches, which are ordered by score and paged by offset up to 1000, and `find_elements` with `natural_key_prefix`, ordered and paged by natural key.
- **Every read result** carries `applying_graphs: string[]`: the graphs touched by the result that are being applied (5.8). Silence stays an answer.
- **Retired elements** are never returned unless `include_retired: true`, except as the far end of an `orphaned` link, shown as an `EndpointView` with `retired: true` and never expanded.
- **Partition** (VISION 4.5): every operation is bounded by a graph, an anchor or an element; `find_elements` without `graph_id`, and `list_gaps` or `list_pending_decisions` without `graph_id` or `anchor_id`, return `PARTITION_REQUIRED`.
- **Errors** (`ERROR_CODES`, each with a default hint in `DEFAULT_HINTS`): `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `INVALID_ARGUMENT`, `VALIDATION_FAILED`, `LIMIT_EXCEEDED`, `PARTITION_REQUIRED`, `CONFLICT`, `STALE_DIFF`, `INVALID_STATE`, `UNKNOWN_ANCHORS`, `INTERNAL`.
- **`ElementView`** (section 11.1) carries id, kind, graph, ontology, type, class, natural key, label, status, confidence, `explanation`, link and endpoint states, `derived_to`, anchor_ref, endpoints, gap, attributes, evidence count, origin, `updated_at`, `retired`.

### 6.4 Read operations (`readOnlyHint: true`)

| Tool | Input | Result | Bounds |
|---|---|---|---|
| `describe_contract` | — | `ContractDescription` (6.6): relation classes with Neo4j types and definitions, evidence families with caps and how each is verified, levels, statuses with conditions, link states, gap reasons, completeness vocabulary, the nine write-contract questions with the operation answering each, limits, error codes with hints, conventions, read-layer access | — |
| `whoami` | — | `{ principal: PrincipalView }` (no key material) | — |
| `get_catalog` | — | `{ ontologies: OntologySummary[], relation_classes, evidence_families, anchor_types, statuses, confidence_levels }`; each summary lists node types (name, description, natural key template and example) and link types (name, class, description) | — |
| `get_ontology` | `name`, `version?`, `format?: "json" \| "yaml"` | `{ ref, sha256, status, document? (expanded JSON), yaml? (expanded YAML text) }` | — |
| `list_graphs` | `anchor_id?`, `ontology?`, `cursor?`, `limit? ≤ 100` | `Page<GraphView>` | 100 |
| `get_graph` | `graph_id` | `GraphView & { recent_submissions: SubmissionSummary[] (≤ 10) }` | — |
| `find_anchors` | `anchor_type?`, `text?` (fulltext index `anchor_search` on label and natural key, plus exact case-insensitive match on `aliases`, over graph `anchors`, which is small), `cursor?`, `limit? ≤ 100` | `Page<ElementView>` (graph `anchors` only) | 100 |
| `anchor_neighbourhood` | `anchor_id`, `classes?`, `direction?: "in" \| "out" \| "both"` (default both), `graphs?`, `cursor?`, `limit? ≤ 200` | `{ anchor: ElementView, graphs_in_scope: GraphView[], anchored: { graph_id, type, count }[], links: Page<NeighbourLink> }`; `NeighbourLink = { link: ElementView, other_end: EndpointView, direction }` | one hop; links filtered by `graphs` when given |
| `traverse` | `start: Ref`, `classes: RelationClass[]` (≥ 1), `direction`, `depth: 1..4`, `graphs?: string[]` (≤ 20, default the start's graph and `anchors`), `include_link_types?`, `exclude_link_types?` (both may be given; `link_types` is the former name of `include_link_types`, and giving both of those is `INVALID_ARGUMENT`), `limit? ≤ 2000` (nodes, default 500) | `{ start: ElementView, nodes: ElementView[], links: ElementView[], frontier: { graph_id, links }[], hops: { hop, nodes, links, frontier_links }[], truncated }` | depth ≤ 4; `limit` new nodes; at most 5000 link rows read over all hops (`LIMITS.traverseLinks`); links whose own graph or far end is outside `graphs` are not followed and are counted in `frontier` (VISION 4.5) |
| `find_elements` | `graph_id` (required), `kind?: "node" \| "link"` (default node), `type?`, `class?` (links: `type` or `class` required), `status?`, `confidence?`, `anchor_ref?`, `label_contains?`, `natural_key_prefix?` (nodes), `file_path_prefix?` (nodes), `attributes?: { name: value }` (≤ 8, equality on scalar ontology attributes), `verdict?: "none" \| "unresolvable" \| "resolved" \| "any"`, `level_basis?: "realized" \| "realized_unverified"` (nodes), `include_retired?`, `cursor?`, `limit? ≤ 200` | `Page<ElementView>` | one graph; see "Filters of `find_elements`" below for which filters are index-backed |
| `get_element` | `ref`, `include_links_summary?` | `ElementView & { links_summary?: { class, direction, graph_id, count }[] }` | summary capped at 10,000 links counted |
| `get_evidence` | `ref`, `cursor?`, `limit? ≤ 500` | `EvidenceResult`: `{ element_id, locator, supports, contradicts, overruled, last_reaffirmed, next_cursor }` | 500 |
| `get_history` | `ref`, `cursor?`, `limit? ≤ 100` | `Page<HistoryEntry>`, oldest first, first entry `created` synthesized from the origin | 100 |
| `list_gaps` | exactly one of `graph_id`, `anchor_id`; `statuses?` (default `["gap", "contradiction", "to_confirm"]`; `refuted` is settled and listed only on request), `gap_reasons?`, `type?`, `kind?: "node" \| "link" \| "both"` (default both: nodes first, then links class by class; within each, graph by graph and status by status), `verdict?: "none" \| "unresolvable" \| "resolved" \| "any"` (default any: the elements by their verdict of a second agentic pass; `none` is what a run starts on; each `ElementView` carries its `verdict {verdict, note, at, by}` when it has one), `cursor?`, `limit? ≤ 200` | `{ items: Page<ElementView>, counts: { by_status, by_gap_reason } }` (counts from `Graph.counts_json`, summed over the graphs scoped on an anchor; nodes anchored on the anchor in graphs not scoped on it are listed in `items` but not counted) | one graph or one anchor (graphs scoped on it and nodes anchored on it) |
| `list_pending_decisions` | exactly one of `graph_id`, `anchor_id`; `natures?: ("question_to_ask" \| "material_to_provide" \| "agent_work" \| "governance_decision")[]`, `audiences?: ("business" \| "technical" \| "governance")[]`, `triage?: ("human" \| "agent_resolvable" \| "reader_to_improve" \| "reader_to_add" \| "out_of_perimeter")[]` (without it the `out_of_perimeter` items are hidden), `cursor?`, `limit? ≤ 100` | `Page<PendingDecision> & { counts: { total, by_nature, by_audience, by_triage } }` (counts of the whole queue, before the filters, the hidden `out_of_perimeter` items included) `& { groups: { triage, count, text }[] }` (one per triage class of the whole queue, in the order of `PENDING_TRIAGES`, its count and the class's sentence, said once per group; DECISIONS 25.7). `PendingDecision = { id, nature, audience (one or two), triage, triage_text (the triage's sentence for the item, null on a `human` item; for `reader_to_improve`, the rule the reader lacks; never appended to the reason), resolve (null, or on an `agent_resolvable` item `{ skill: "kanopai-write", arguments: { operation, arguments, cursor: null, family: { key, label, ontology, status, gap_reason, kind }, triage } }`: the lot's `unfold` verbatim, or for an element that is not in a lot the class it belongs to, the same for every item of the class so that a group never makes one target per element: a node's graph, status and type (one unfold per type: the gateways, the events, the lanes of a process), a link's graph, status and kind, a realisation to verify's `find_elements {graph_id, kind: "node", level_basis: "realized_unverified"}`; with the family the batch second pass groups lots by, `<ontology>:<status>:<gap reason or ->:<kind>`, the `data_access` graphs sharing the family of the `technical` ones; `natural_key` is no longer set), score: { total, direct_dependants, chain_dependants, path_bonus, truncated, explanation }, element, concerns, lot, submission, proposal, reason, suggested_action, verdict }` (`verdict`: on a per-element item, the element's verdict of a second agentic pass `{ verdict, note, at, by }`, else null; 4.1); a lot is `{ graph_id, kind, type, status, gap_reason, state, count (net of the elements a second pass judged), judged: { unresolvable, resolved }, samples (≤ 20 element references), unfold: { operation: "list_gaps" \| "find_elements", arguments, cursor } }`. Ordered by nature, then per-element items before lots, then score descending, then id; paged by offset over that order. On `technical` and `data_access` graphs the `unresolved_target` and `external_dependency` gaps are agent work, not material to provide. The `triage` (docs/TRIAGE-MAPS-BRIEF.md decision 2, DECISIONS 25.7, rules tabled in the header of `pending.ts`) says what an item is worth: `out_of_perimeter` (`external_dependency` of a code graph: libraries and platform code, nothing to do), `reader_to_add` (`unsupported_format` of a code graph, `unresolved_target` of a `web_ui` or `transaction_engine` graph), `reader_to_improve` (`unresolved_target` of a `technical` or `data_access` graph and the hypotheses of a code graph: what a deterministic reader guessed or could not resolve although it reads the source, such as CodeGraph's inferred calls and the screens reader's decorators and menus; a reading rule settles the whole lot, not an agent; `triage_text` names the rule, chosen from the graph's ontology and the elements' attributes: for `technical` "type the receiver of the call", for `web_ui` elements whose `mechanisms` hold `decorator_screen` or `include_menu` "a location given by a context parameter: one link per web application", else a sentence that names the reader), `agent_resolvable` (what needs judgment: the hypotheses of a process, functional or initiative graph, a realisation to verify: a second agentic pass can settle them from the code and the documents), `human` (the rest). The suggested action of the classes other than `human` is the triage's, except a realisation to verify, whose texts say what to check. A realisation to verify (4.3) is a node at `asserted` whose `realized_link_level` is `hypothesis`, in a graph that is not a code graph, read per element up to 50 per graph and one lot above (`lot:<graph>:agent_work:asserted:node:realized_unverified`, unfolded by `find_elements` with `level_basis`): nature `agent_work`, audience technical, triage `agent_resolvable`. The nature follows the triage: every `agent_resolvable` item is `agent_work` (DECISIONS 25.10). A verdict takes agent work out of the queue, never a question, a governance decision or a human item; what an agent judged `unresolvable` in a process, functional or initiative graph comes back as a `question_to_ask`, triage `human`, audience business, its reason the verdict's note (4.1). The sources, natures, audience rules and the score are tabled in the header of `server/src/read/pending.ts` (FOUNDATIONS-BRIEF F2). `reason`, `suggested_action`, `triage_text`, the groups' `text` and `score.explanation` are written for a client in the server's language (`KANOPAI_LANGUAGE`, `en` or `fr`, default `en`; the table is `server/src/read/pending-messages.ts`, and `server/src/read/explanation-messages.ts` for the `status_rule` and `next_step` of every element view, 4.4): one sentence per idea with its full stop, element types, statuses, gap reasons, workshop states and review reasons in words (« passerelle », « couloir », « hypothèse », « trou »), a graph by its readable name (its ontology and the `name` of its scope's anchor, an application first: « le processus d'OFBiz Order »; else its id in quotes), numbers formatted per language (« 63 965 », "63,965"), no operation, tool or skill name; agents read the machine fields (`lot`, `unfold`, `resolve`), and a workshop question's own text is returned as written | the graphs of the partition and their counters; per-element sources capped at 50 (`LIMITS.pendingElementsPerSource`, above that a source becomes a lot); the score of the per-element items in three batched hop reads of at most 5000 rows each (`LIMITS.pendingScoreLinks`), two hops (`pendingScoreDepth`); samples read for the lots of the returned page only |
| `run_view` | `view` (kernel id or `view:<slug>` of graph `views`, ontology `view@1.1.0`) or `draft: { cypher, parameters?, presentation? }` (exactly one of the two), `parameters?: { name: string \| number \| boolean }`, `cursor?`, `limit? ≤ 1000` (default 1000) | `{ view: { id, natural_key, name, presentation, scope, parameters: { name, type, optional }[] }, columns, rows (cells: JSON scalars, lists, maps, element references { id, kind, graph_id, type, natural_key, label, status, source_id, target_id }; a path is a list of references), elements?: { nodes, links } (presentations paths and map), process_ids? (presentation bpmn), truncated, next_cursor, elapsed_ms }`. Refusals, in order, each with `details.refusal`: `view_not_found`, `view_retired` (NOT_FOUND), `views_applying` (CONFLICT), `invalid_declaration` (INVALID_STATE), `missing_parameter`, `undeclared_parameter`, `parameter_type` (INVALID_ARGUMENT), `plan_unavailable` (INVALID_STATE), `writing_operator`, `load_csv`, `procedure_call` (FORBIDDEN), `partition_scan` (PARTITION_REQUIRED), `timeout` (LIMIT_EXCEEDED), `write_refused` (FORBIDDEN), `memory` (LIMIT_EXCEEDED); a draft adds `draft_right` and `beyond_read_layer` (FORBIDDEN). Implemented in `server/src/read/run-view.ts` (FOUNDATIONS-BRIEF F3) | one read transaction on the reader driver, timeout 10 s (`LIMITS.viewTimeoutMs`), 1,000 rows per page (`viewRows`), offset paging up to 9,000 (`viewOffsetMax`), 200 nodes in `elements` (`viewNodes`); the plan check of section 7 runs first |
| `get_completeness` | `graph_id` | `{ graph_id, results: CompletenessResult[] }` evaluated live with `completenessCypher` (at most 20 sample keys; the sample query asks for 21, and the count query runs only when it returns 21, so a constraint with few violations is evaluated once) | one graph |
| `search_existing` | `anchor_id`, `ontology?`, `type?`, `types?: string[]` (≤ 20; `type` is added to the list), `text?`, `cursor?`, `limit? ≤ 200` | `Page<{ id, graph_id, type, natural_key, label, aliases?, status }>` over active nodes with `anchor_ref = anchor_id` or in a graph scoped on it; `text` uses the fulltext index `node_scoped_search`, restricted to those partitions in the Lucene query | the "search before create" obligation (VISION 4.2, 8.1 question 9) |
| `list_submissions` | `graph_id?`, `impacting_graph?`, `status?`, `mine?`, `since?`, `cursor?`, `limit? ≤ 100` | `Page<SubmissionSummary>`, newest first (descending id; ids sort by creation time) | 100 |
| `get_submission` | `submission_id` | `SubmissionSummary & { diff: GraphDiff \| null }` | — |
| `get_submission_diff` | `submission_id`, `section: "impacts" \| "validation_errors" \| "warnings" \| "probable_duplicates" \| "atypical_endpoints" \| "retired" \| "status_transitions"`, `cursor?`, `limit? ≤ 500` | `Page<row of that section>` read from the submission's files | 500 |
| `list_notifications` | `since?`, `cursor?`, `limit? ≤ 100` | `Page<Notification>`: notification events whose audience is the caller's id, its team, or `role:<r>` for each of its roles, newest first | 100 |

`traverse` is a breadth-first search in TypeScript with **one indexed query per hop**, never a variable-length pattern (`[:DEPENDS_ON*1..4]` on 350k links can blow up):

```cypher
UNWIND $frontier AS fid
MATCH (a:Node {id: fid})-[r:DEPENDS_ON|IMPLEMENTS]->(b) USING INDEX SEEK a:Node(id)   // classes from the validated enum; <-[]- for "in", -[]- for "both"
WHERE r.retired = false AND ($include IS NULL OR r.link_type IN $include)
  AND ($exclude IS NULL OR NOT r.link_type IN $exclude)
RETURN a.id AS from_id, properties(r) AS link, type(r) AS rel, startNode(r).id AS source_id,
       endNode(r).id AS target_id, properties(b) AS other
LIMIT $budget                                                       // remaining link rows + 1, to detect truncation
```

Rows whose `r.graph_id` or `b.graph_id` is outside `graphs` go to `frontier` (count by graph) and are not followed; retired `b` (an orphaned link) is returned but not expanded; visited ids are skipped. Two budgets bound a traversal. `limit` counts the **nodes** reached for the first time (default 500, at most 2000): a link to a node already reached costs nothing against it, so a traversal of 2000 nodes returns those nodes and every link between them that it read. `LIMITS.traverseLinks` (5000) counts the link rows read over all hops, whatever becomes of them (returned, counted in `frontier`, or skipped as already seen), and is the per-hop `LIMIT`: it bounds hub nodes (the `unresolved:strcmp` gap node has 25k incoming links) and the size of the answer. Either budget sets `truncated`; `frontier` counts are then lower bounds. `hops` lists, for every hop run, the nodes reached for the first time, the links returned and the links counted in `frontier`: the hop where the budget went is the last one, and a caller sees which hop fans out before choosing `exclude_link_types` (on pilot, the `imports` and `unresolved_*` links of a technical graph) or a smaller depth. The pilot measured the need (docs/measurements/pilot-database.md section 4): from `XPilca05.cpp`, depth 4 under the former budget of 500 elements (two per new node) stopped at hop 3 with 217 nodes and 283 links, before any table.

**Filters of `find_elements`.** Every query seeks an index of the graph's partition (section 2.3); the filters differ in what that index narrows:

| Filter | Evaluation | Index |
|---|---|---|
| `type`, `status` (nodes and links), `anchor_ref` | equality on the partition | `node_graph_type_id`, `node_graph_status_id`, `node_scope_id` (and the `link_*_id` indexes for links): keyset pages in id order |
| `natural_key_prefix` (nodes) | range `[prefix, bound)` on `natural_key`, `bound` the prefix with its last UTF-16 unit incremented; `STARTS WITH` instead when that unit is a surrogate or U+D7FF, where code-unit and code-point orders could disagree | the composite range index of the constraint `node_key (graph_id, natural_key)`, named in the hint: an equality on `graph_id` and a range on `natural_key`, pages ordered and keyset by natural key (`ORDER BY n.graph_id, n.natural_key LIMIT k`, no `Sort`); `retired` is a filter, so `include_retired` needs no second segment |
| `label_contains`, `confidence` | filter | none: scanned within the partition seek |
| `file_path_prefix` (nodes) | `STARTS WITH` on `file_path` (symbols) or `path` (files; `coalesce(n.file_path, n.path)` when the candidate types have both); a type declaring neither is `INVALID_ARGUMENT` | none: scanned within the partition seek |
| `level_basis` (nodes; DECISIONS 25.7) | the stored realisation (2.2): `realized_unverified` is `coalesce(n.realized_by, '') <> '' AND n.realized_link_level = 'hypothesis'`, `realized` the same with any other level or none (a node stored before `realized_link_level` existed reads as verified, as its explanation does); the support families are not filtered; on links `INVALID_ARGUMENT` | none: scanned within the partition seek; a realised node is `asserted`, so `status: "asserted"` reads it through `node_graph_status_id` on a large graph |
| `attributes` | `n[$attrK] = $valueK`, names and values as parameters; each name must be a scalar attribute declared by a type the read can return (`type`, or every node type; for links, `type` or every link type of `class`), so a typo is `INVALID_ARGUMENT`, not an empty page | none: no ontology attribute is indexed |

A scanned filter costs the rows of the partition it is evaluated on, read in id order until the page is full: on a technical graph, give `type` with it (60k methods on pilot rather than 120k nodes). For a technical graph, whose symbol keys are `<kind>:<file_path>#<qualified name>` (section 3.4), "the methods of this file" is one index-backed call: `type: "method", natural_key_prefix: "method:<path>#"`; "the files of this directory" is `type: "file", file_path_prefix: "<dir>/"`, scanned over the files only. The kernel never derives a key prefix from a natural key template: templates document keys, only `pattern` is enforced (section 3.1), so a derived prefix could silently miss elements.

`search_existing` with `types` (or `type`) runs one keyset segment per scoped graph and type on `node_graph_type_id`, then the anchored segment on `node_anchor_ref_id` with a filter `n.type IN $types` (an `IN` on `type` would break the id order of the type index); a text search filters the fulltext hits with `n.type IN $types`.

### 6.5 Write operations

| Tool | Input | Result | Errors |
|---|---|---|---|
| `validate_delta` (`readOnlyHint: true`) | `header`, `items ≤ 5000` | `ValidationReport`: `{ valid, errors, warnings, unknown_anchors, endpoint_resolution: { index, source_id, target_id, exists }[], evidence_resolution: { index, declared, effective, resolution }[] }`; runs append validation, endpoint existence and evidence resolution, creates nothing | `FORBIDDEN`, `LIMIT_EXCEEDED` |
| `submit` | `header`, `items ≤ 5000` | `SubmissionSummary & { diff }` once instructed, or status `instructing` after 30 s | `VALIDATION_FAILED` (with the first 100 errors), `FORBIDDEN`, `LIMIT_EXCEEDED`, `CONFLICT` |
| `submission_open` | `header` | `{ submission_id, limits: { append_items, append_bytes, submission_items } }` | `FORBIDDEN`, `INVALID_ARGUMENT`, `CONFLICT` (`expected_base_version`) |
| `submission_append` | `submission_id`, `seq ≥ 0`, `items ≤ 5000` | `{ seq, accepted, total_items, errors: ValidationError[≤ 100], error_count, warnings: ValidationWarning[≤ 100], warning_count }` | `INVALID_STATE`, `LIMIT_EXCEEDED`, `CONFLICT` (same seq, other content), `FORBIDDEN` (not the submitter) |
| `submission_close` | `submission_id` | `SubmissionSummary` (status `instructing`, `queue_position`) | `INVALID_STATE` |
| `withdraw_submission` | `submission_id` | `SubmissionSummary` | `FORBIDDEN` (not the submitter), `INVALID_STATE` (applying or terminal) |
| `review_submission` | `submission_id`, `decision: "approve" \| "reject"`, `comment`, `diff_hash` (required to approve) | `SubmissionSummary` | `FORBIDDEN`, `INVALID_STATE`, `STALE_DIFF`, `UNKNOWN_ANCHORS` |
| `propose` | `{ title, why, missing_today, proposed_name, ontology_draft, anchor_types, interfaces, producers, evidence_families, enriches?, anchors?: string[] }` | `{ proposal_id, proposal_key, submission_id, draft_issues: string[] }` (the proposal is recorded even when the draft has issues) | `INVALID_ARGUMENT`, `INVALID_STATE` (governance graph migrating) |
| `record_proposal_instruction` | `{ proposal: Ref, verdict, summary, enrichment_target?, suggested_ontology?, supersedes?: Ref }` | `{ instruction_id, submission_id }` | `NOT_FOUND` (proposal or `supersedes` unknown), `INVALID_STATE` (proposal decided; proposal already has a current instruction and `supersedes` is missing; governance graph migrating), `INVALID_ARGUMENT` (`supersedes` is not the current instruction of this proposal) |
| `decide_proposal` | `{ proposal: Ref, outcome: "approved" \| "rejected" \| "converted_to_enrichment", rationale, commitment?: { producer, team, principal?, principals?: string[], evidence_families } }` | `{ decision_id, submission_id, next_step }` | `FORBIDDEN` (stewards only), `INVALID_ARGUMENT` (approval without commitment; a committed principal absent from the principals file or not allowed to deposit a committed family), `INVALID_STATE` (proposal already decided; governance graph migrating) |

`SubmissionSummary = { id, graph_id, status, title, principal, team, on_behalf_of, tool, created_at, closed_at, instructed_at, applied_at, item_count, error_count, warning_count, review: { required, reasons, mode, decided_by, decided_at, comment }, diff_hash, graph_version_after, reinstructed_count, queue_position, failure }`.

### 6.6 `describe_contract`

Built by M6 from `server/src/contract/vocabulary.ts` only (no I/O except the read-layer URL from configuration). It is what lets the onboarding skill (VISION 8.2) adapt a tool without reading server code:

```json
{
  "meta_ontology_version": 1,
  "relation_classes": [ { "name": "depends_on", "neo4j_type": "DEPENDS_ON", "definition": "A does not work without B" } ],
  "evidence_families": [ { "name": "code", "cap": "asserted", "verified_by": "resolution to a node whose type resolves code evidence; otherwise demoted to inference" } ],
  "confidence_levels": ["hypothesis", "asserted", "confirmed"],
  "statuses": [ { "name": "gap", "when": "declared gap, or link whose endpoint disappeared (orphaned)" } ],
  "link_states": [ { "name": "derived", "when": "an endpoint in another graph changed form or was replaced by a likely successor" } ],
  "gap_reasons": ["unresolved_target", "external_dependency", "missing_source", "unsupported_format", "parse_failure", "ambiguity", "unresolved_anchor", "below_threshold", "other"],
  "completeness_kinds": [ { "kind": "node_has_link_of_class", "parameters": ["node_types", "class", "direction"], "meaning": "every node of these types has at least one link of this class" } ],
  "write_contract": [ { "question": "In which graph do you write, with which ontology?", "answered_by": ["get_catalog", "get_ontology", "list_graphs"] } ],
  "pending_natures": [ { "name": "question_to_ask", "meaning": "a person must answer: a workshop question, a contradiction to arbitrate, an initiative's impact, or what an agent judged unresolvable" } ],
  "pending_triages": [ { "name": "reader_to_improve", "meaning": "a deterministic reader of the code wrote these elements on a guess (a hypothesis) or could not resolve them (unresolved_target of a technical or data_access graph), although it reads the source: a reading rule to add to that reader (triage_text names it), which settles the whole lot at once; not a pass of an agent" } ],
  "limits": { "append_items": 5000, "traverse_depth": 4 },
  "errors": [ { "code": "PARTITION_REQUIRED", "hint": "Give graph_id or anchor_id: reads never scan the whole hub." } ],
  "conventions": { "refs": "...", "pagination": "...", "retired": "...", "applying_graphs": "...", "proposals": "..." },
  "read_layer": { "bolt_url": "bolt://localhost:7687", "user": "kanopai_reader", "documentation": "docs/READ-LAYER.md", "read_only": "by convention only (Neo4j Community has no role-based access control)" }
}
```

---

## 7. Read layer

- Neo4j user **`kanopai_reader`** (password `KANOPAI_READER_PASSWORD`), created at server startup on the `system` database: `CREATE USER kanopai_reader IF NOT EXISTS SET PLAINTEXT PASSWORD $pw CHANGE NOT REQUIRED` (user management works in Community; verified). The kernel writes with the admin user `neo4j`.
- **Read-only by convention only.** Neo4j Community has no role-based access control: every user, `kanopai_reader` included, can write, delete, and drop constraints (verified on 5.26.30: `kanopai_reader` created a node). README, `docs/READ-LAYER.md` and `docs/DECISIONS.md` say it in these words: *"The read layer is read-only by contract, not by enforcement. Any write through it is a breach: everything that enters KanopAI goes through a submission, and the next apply may overwrite what was written outside one."* The exit criterion is a read-only Bolt proxy (or Enterprise RBAC) before a hub is shared beyond the delivery team (VISION 14).
- Two cheap mitigations: (1) the bounded MCP reads run on the `kanopai_reader` driver in READ access mode, so the MCP is built on the read layer (VISION 11.2); (2) `kanopai doctor` (CLI) reports elements whose `updated_in_submission` (or `origin_submission`) is not an applied `Submission`, elements without `evidence_ids`, and any label or relationship type outside section 2, which detects writes that bypassed the kernel.
- Neo4j Browser at `http://localhost:7474`, login `kanopai_reader`; Bolt at `bolt://localhost:7687`.
- **`docs/READ-LAYER.md`** (M5) documents section 2 as the logical model: labels, relationship types and their definitions, every property with its meaning, the rule "filter `retired = false` unless you want tombstones", the rule "start from a graph id, an anchor or an element id" (the partition is advisory here), that `_`-prefixed labels and properties are internal and unstable, and that `Graph`, `Node`, `Anchor`, `Evidence`, `Event`, `Submission` and the ten relationship types are the stable public schema. An integration test (M5) asserts that every property key present in the database after a full scenario is documented there.

**Stored views and the plan check (FOUNDATIONS-BRIEF F3).** The graph `views` (ontology `view@1.1.0`, single, `always_review`; 1.1.0 adds the presentation `diagram`, rows `source`, `target`, `label`, `count`, `kind` that the frontend draws, which `run_view` returns as a table) holds read-only Cypher queries that a person reviewed; `run_view` (6.4) runs them on the reader driver, in READ access mode, in one read transaction with a 10 s timeout and 1,000 rows per page. Parameters are declared `"name:type"` (`string`, `integer`, `boolean`, `anchor`, `graph`; `"name:type?"` optional) and bound as `$name`, never interpolated. Before running, `run_view` asks Neo4j for the plan (`EXPLAIN` on the reader driver) and walks every operator: it refuses a writing operator (Neo4j 5 names starting with `Create`, `Merge`, `LockingMerge`, `Delete`, `DetachDelete`, `Set`, `Remove`, `Foreach`, `SubqueryForeach`, `Transaction`, `Drop`, `DoNothingIfExists`, and the administration commands), `LoadCSV`, a `ProcedureCall` outside an allow list (empty), and a leaf that does not start from the partition: a leaf must be an id seek, an `Argument`, an index seek with an equality (or `IN`) on a partition property (`graph_id`, `anchor_ref`, `id` and the other `*_id` keys, `cross_graph_source`, `cross_graph_target`), or a seek or label scan of the `Graph` label alone; `AllNodesScan`, `AllRelationshipsScan`, every index scan, a range or prefix seek on a partition property (`graph_id STARTS WITH ''` reads the whole index), a label scan of `Node` even under a `Filter` on `graph_id`, count-store reads and any operator whose details hold a nested plan (its leaves are not shown) are refused. The check reads the plan, not the text: there is no Cypher parser in the kernel, and READ access mode remains the second barrier (a write that reached Neo4j fails as `write_refused`). Seed views: `compose/config/seed-views.ndjson`; how an agent writes one: `skills/kanopai-view/SKILL.md`; the schema they address: `docs/READ-LAYER.md`, "Stored views".

**A draft of a view (views, lot 2).** `run_view` also takes `draft`, a query not submitted yet, so that an agent sees its rows before a person reviews it. The checks, the 10 s and the page are those of a stored view; nothing is stored. As nobody has read the query, two checks are added: the key may propose to graph `views` (a key that only reads is refused), and every leaf of the plan is an index seek on `Node`, `Graph`, `Evidence`, `Event` or a link, so that a draft never reads the submissions.

Example queries (also in READ-LAYER.md, and run by its tests):

```cypher
// 1. What, in other graphs, depends on something of pilot's technical graph (index-bounded: cross-graph links only)
MATCH (s:Node)-[r:DEPENDS_ON]->(t:Node)
WHERE r.cross_graph_target = 'technical/pilot' AND r.retired = false
RETURN r.graph_id AS from_graph, r.link_type, r.status, r.link_state, s.label AS from, t.label AS to
LIMIT 100;

// 2. Gap work list of pilot by type and reason
MATCH (n:Node) WHERE n.graph_id = 'technical/pilot' AND n.status = 'gap' AND n.retired = false
RETURN n.type AS type, n.gap_reason AS reason, count(*) AS n ORDER BY n DESC;

// 3. The names pilot uses but does not declare, most referenced first
MATCH (n:Node) WHERE n.graph_id = 'technical/pilot' AND n.type = 'unresolved_reference' AND n.retired = false
RETURN n.reference_name, n.gap_reason, n.occurrences, n.referencing_symbols ORDER BY n.occurrences DESC LIMIT 20;

// 4. Evidence, origin and history of one element
MATCH (n:Node {id: $id})
OPTIONAL MATCH (e:Evidence) WHERE e.id IN n.evidence_ids
WITH n, collect(e {.family, .declared_family, .polarity, .target_ref, .resolution, .overruled_by}) AS evidence
OPTIONAL MATCH (ev:Event {element_id: n.id})
WITH n, evidence, ev ORDER BY ev.at
RETURN n {.id, .label, .status, .confidence, .origin_principal, .origin_tool, .origin_tool_version, .created_at}, evidence,
       collect(ev {.at, .kind, .from_status, .to_status, .reason}) AS history;

// 5. The catalog, as part of the governance graph
MATCH (o:Node) WHERE o.graph_id = 'governance' AND o.type = 'ontology_release' AND o.retired = false
RETURN o.ref, o.release_status, o.sha256 ORDER BY o.ref;
```

---

## 8. CodeGraph producer adapter

`producers/codegraph/` (M7). An ordinary producer: it writes only through the MCP, with its own API key. One image, two commands run as two compose services (section 10): `index` (copy and index) and `submit` (read the index, submit, wait).

### 8.1 Version pin and packaging

- **`@colbymchenry/codegraph@1.6.2` exactly** (decision D20, attention). The adapter accepts an index only when `MAX(schema_versions.version) = 11`, `project_metadata.indexed_with_version = '1.6.2'`, `indexed_with_extraction_version = '27'` and `index_state = 'complete'`; anything else exits with code 4 and a message naming the supported values. 1.6.2 keeps 1.6.0's id formula (99.985 % of ids preserved), fixes 1.6.0's silent `INSERT OR REPLACE` on colliding ids, and its schema change is additive for the tables the adapter reads. It is 10 days old at design time; the alternative 1.6.0 (host install, measured) is kept as the documented fallback build argument.
- The npm package is a shim; the code and a bundled Node runtime come from the optional dependency `@colbymchenry/codegraph-linux-arm64` (about 290 MB). Install **with** optional dependencies, on a glibc base image (`node:24.18.0-bookworm-slim`), never Alpine.
- Environment for every CodeGraph run: `DO_NOT_TRACK=1` (telemetry and update check off), `CODEGRAPH_NO_DAEMON=1`, `CODEGRAPH_NO_WATCH=1`, `CODEGRAPH_PARSE_WORKERS=2`, `CODEGRAPH_RESOLVE_WORKERS=1`, `NODE_OPTIONS=--max-old-space-size=1024`. Measured on the host for a full index of `codebasetest`: default settings peak at 2.6 to 3.8 GB RSS; these settings peak at **1.8 GB** with the same output (123,097 nodes, 478,511 edges) in about 115 s.
- First index: `codegraph init -y <dir>` (non-interactive, indexes); later: `codegraph index -q <dir>` (full rebuild, same result as `sync`, deterministic).

### 8.2 Commands

`index` (service `codegraph-index`, before Neo4j starts):

1. `rsync -a --delete --exclude .codegraph --exclude .git /codebase/ /work/<app>/`: `/codebase` is the read-only bind of `codebasetest/`; `/work` is a named volume. The host tree is never written, and SQLite runs on the VM's disk instead of a virtiofs share.
2. If `REUSE_INDEX=1` and `/work/<app>/.codegraph/codegraph.db` passes the 8.1 checks, stop. Also stop when rsync changed nothing in the copy (it runs with `--itemize-changes`; directory attribute updates alone do not count), the run facts of the last index (`/work/<app>.index.json`) are there and the index passes the 8.1 checks: CodeGraph is deterministic, so it would rebuild the same index. The copy is marked pending (`/work/<app>.copy-pending`) from before rsync until an index of it completes, so an interrupted copy or index always leads to a re-index; the run facts stay in place meanwhile, because the submit command may be reading them for its evidence note. Otherwise `codegraph init -y` (no `.codegraph/` yet) or `codegraph index -q`. This skip exists because podman-compose re-runs this command during one `up` (10.1).
3. Check the index (8.1), print node, edge and unresolved counts, exit 0 (or 4). This check uses its own scratch file (`/work/<app>.index-check.db`, deleted afterwards), never the submit command's.

`submit` (service `producer-codegraph`, after the server is healthy):

1. Wait for `GET /health` (every 5 s, at most `ANCHOR_WAIT_SECONDS`), then until `find_anchors` returns both `application:<app>` and `repository:<repo>` (exit 5 with "ask a steward to create the anchors" on timeout).
2. `openIndex`: create the scratch database `/work/<app>.kanopai.db` (deleted and recreated each run), `PRAGMA temp_store = FILE`, `PRAGMA cache_size = -65536`, then `ATTACH DATABASE 'file:/work/<app>/.codegraph/codegraph.db?mode=ro' AS cg` (verified with `node:sqlite` on a 1.6.2 index). Check versions; build the key table (8.3).
3. Snapshot id = sha256 over `path || ':' || content_hash` of `cg.files` ordered by path (codebasetest has no `.git`).
4. Stream items (8.4) in chunks of 5000 through `submission_open`, `submission_append` (retry the same `seq` on network errors), `submission_close`; then poll `get_submission` every 5 s until a terminal or reviewable status; print the diff summary (totals, breaks elsewhere, review reasons, `link_states_elsewhere`).
5. Exit codes: `0` applied, `3` pending_review (reasons printed), `4` unsupported index or key collision, `5` anchors missing, `1` anything else.

`run` = `index` then `submit`, for use outside the compose. Configuration by environment: `KANOPAI_MCP_URL`, `KANOPAI_API_KEY`, `APP` (default `pilot`), `REPO` (default `APP`), `CODEBASE` (`/codebase`), `WORKDIR` (`/work`), `REUSE_INDEX` (`0`), `ADOPT_INDEX` (`0`: take a valid `CODEBASE/.codegraph/` whose files match the copy instead of indexing; see `producers/codegraph/README.md`), `LOW_CONFIDENCE_THRESHOLD` (`0.6`), `CHUNK_SIZE` (`5000`), `ON_BEHALF_OF` (person id, optional), `ANCHOR_WAIT_SECONDS` (`600`), `SUBMISSION_TIMEOUT_SECONDS` (`3600`).

### 8.3 Natural key (decision D08, from the measurement)

```sql
CREATE TABLE k AS
SELECT id, kind,
  CASE WHEN kind = 'file' THEN 'file:' || file_path
       ELSE kind || ':' || file_path || '#' || qualified_name || CASE WHEN rn > 1 THEN '~' || (rn - 1) ELSE '' END
  END AS key,
  CASE WHEN kind <> 'file' AND rn > 1 THEN rn - 1 END AS ordinal
FROM (SELECT id, kind, file_path, qualified_name,
             ROW_NUMBER() OVER (PARTITION BY kind, file_path, qualified_name ORDER BY start_line, start_column, id) AS rn
      FROM cg.nodes);
CREATE UNIQUE INDEX k_id ON k(id);
CREATE UNIQUE INDEX k_key ON k(key);   -- if two symbols ever compose the same key, this fails and the adapter exits 4
```

- `<kind>:<file_path>#<qualified_name>` for the first symbol of a `(kind, file, qualified name)` group, `~<n>` for the n-th further one by position; `file:<path>` for files (equal to the CodeGraph file id). Measured: 99.81 % of nodes keep their key over a real revision of pilot, against 92.27 % for the CodeGraph id, which hashes the start line; the key table is unique on the 1.6.2 index (123,097 keys) and builds in 0.25 s. The `signature` column cannot separate overloads: it is empty for most C and C++ symbols (48,649 of 54,942 C++ methods and functions in 1.6.2, all of them in 1.6.0).
- The CodeGraph id, `start_line`, `end_line` and columns are attributes and citations (`codegraph_id`, volatile), never identity (VISION 3.1).
- Unresolved names: `unresolved:<reference_name>`; names longer than 512 characters (the longest on pilot is 1,879) use `unresolved:` + the first 480 characters + `…#` + the first 16 hex of sha256(name).
- Links: the default link key (5.1) over `(type, source key, target key)`, so repeated call sites merge: 478,511 edge rows become 331,393 links.

### 8.4 Mapping and streaming

Everything is computed inside SQLite and iterated with `StatementSync.iterate()`; the adapter holds one chunk at a time (measured: grouping all 331,393 links takes 0.7 s at 79 MB RSS). Emission order: file nodes, symbol nodes, unresolved-name gap nodes, links, gap links (the server instructs nodes before links whatever the order).

| CodeGraph | KanopAI `technical` item |
|---|---|
| `files` row, LEFT JOIN `nodes` on `kind = 'file' AND file_path = path` (17 files have no file node) | `upsert_node` type `file`, key `file:<path>`, attributes `path`, `language`, `content_hash`, `size`, `node_count`, `generated`, `index_errors` (error codes), `codegraph_id`. `errors` with code `size_exceeded` → `gap: {reason: unsupported_format, detail}`; `parse_error` → `gap: {reason: parse_failure, detail: <message>}` (369 files on pilot: 366 parse errors, 3 over 1 MB); other codes → `gap: {reason: other}` |
| `nodes` with `kind <> 'file'` | `upsert_node` type = kind, key from `k`, attributes of section 3.4: booleans from 0/1, `decorators` and `type_parameters` parsed from JSON (non-string elements stringified), `docstring` truncated to 4000 characters, empty strings and NULL omitted, `key_ordinal` when the key has a suffix, `body_hash` (technical@1.1.0) when the file is readable (below) |
| `edges` grouped by `(kind, source key, target key)` | `upsert_link` type = kind with `occurrences`, `strong_occurrences`, `max_confidence`, `min_confidence`, `resolved_by`, `provenance`, `first_line`, `sites` (first 8 `line:col`) |
| `unresolved_refs` with `status = 'failed'` grouped by `reference_name` | `upsert_node` type `unresolved_reference` (40,273 on pilot), gap reason by 8.6 |
| `unresolved_refs` with `status = 'failed'` grouped by `(from_node_id, reference_name, reference_kind)` | `upsert_link` type `unresolved_<reference_kind>` from the symbol to the gap node (166,648), `gap` with the same reason as the name, `reference_kind`, `occurrences`, `first_line`, `sites`, `candidates` (at most 10). A `reference_kind` with no declared link type makes the adapter exit 4: it never guesses |
| `project_metadata` | header: tool version, run id, `perimeter.coverage = complete` iff `index_state = 'complete'` and `index_files_accounted = index_files_discovered`, else `partial`. Per-file failures are gaps on the file nodes, not graph-level partiality |
| the run | header `evidence_catalog`: `run` = `{family: tool, target: {uri: "codegraph://<app>?version=1.6.2&schema=11&extraction=27&snapshot=<sha>"}, note}` and `run_weak` = same target, `family: inference` |

**Body fingerprint** (technical@1.1.0, `docs/KERNEL-FRESHNESS-BRIEF.md` point 1). Symbols are iterated ordered by file path then key, one file in memory at a time. For each file the adapter reads the file CodeGraph read (the raw `cg.files.path`, the shadow for a Pro*C file) and uses it only when its UTF-8 sha256 equals `cg.files.content_hash`; otherwise `body_hash` is omitted for every symbol of that file, never guessed. `body_hash = symbolFingerprint(text, start_line, end_line)` (`producers/codegraph/src/fingerprint.ts`): the lines `start_line`..`end_line` (1-based, inclusive), `\r` removed, each line trimmed, blank lines dropped, joined by `\n`, sha256, first 24 hex characters. A re-indentation or a line shift keeps it; any other character, comments included, changes it. The run log says `fingerprints: <n> of <m> symbols`. A graph read at technical@1.0.0 moves to 1.1.0 at its next run (reviewed once, `ontology_version_change`): every symbol is rewritten once without an event and no link is flagged, since nothing was stored before.

Edge grouping (the threshold is bound as `:threshold`):

```sql
SELECT e.kind, ks.key AS source_key, kt.key AS target_key,
       COUNT(*) AS occurrences,
       SUM(CASE WHEN e.provenance IS NULL
                 AND COALESCE(json_extract(e.metadata, '$.resolvedBy'), '') <> 'fuzzy'
                 AND COALESCE(json_extract(e.metadata, '$.confidence'), 1.0) >= :threshold THEN 1 ELSE 0 END) AS strong_occurrences,
       MAX(json_extract(e.metadata, '$.confidence')) AS max_confidence,
       MIN(json_extract(e.metadata, '$.confidence')) AS min_confidence,
       group_concat(DISTINCT json_extract(e.metadata, '$.resolvedBy')) AS resolved_by,
       MAX(e.provenance) AS provenance,
       MIN(e.line) AS first_line,
       group_concat(e.line || ':' || e.col, ',' ORDER BY e.line, e.col) AS sites_all
FROM cg.edges e JOIN k ks ON ks.id = e.source JOIN k kt ON kt.id = e.target
GROUP BY e.kind, ks.key, kt.key;
```

Unresolved names and gap links:

```sql
CREATE TABLE declared AS SELECT DISTINCT name FROM cg.nodes;
CREATE UNIQUE INDEX declared_name ON declared(name);

SELECT g.reference_name, g.name_tail, g.kinds, g.languages, g.occurrences, g.referencing_symbols,
       EXISTS (SELECT 1 FROM declared d WHERE d.name = g.name_tail) AS declared_in_repository
FROM (SELECT reference_name, MIN(name_tail) AS name_tail, group_concat(DISTINCT reference_kind) AS kinds,
             group_concat(DISTINCT language) AS languages, COUNT(*) AS occurrences,
             COUNT(DISTINCT from_node_id) AS referencing_symbols
      FROM cg.unresolved_refs WHERE status = 'failed' GROUP BY reference_name) AS g;

SELECT k.key AS source_key, u.reference_name, u.reference_kind, COUNT(*) AS occurrences, MIN(u.line) AS first_line,
       group_concat(u.line || ':' || u.col, ',' ORDER BY u.line, u.col) AS sites_all, MAX(u.candidates) AS candidates
FROM cg.unresolved_refs u JOIN k ON k.id = u.from_node_id
WHERE u.status = 'failed'
GROUP BY k.key, u.reference_name, u.reference_kind;
```

### 8.5 Evidence family of heuristic and low-confidence edges (decision D09)

A link cites `{ref: "run"}` (`tool` → `asserted`) when `strong_occurrences ≥ 1`, otherwise `{ref: "run_weak"}` (`inference` → `hypothesis`). An occurrence is not strong when `provenance = 'heuristic'` (218 synthesized C++ override calls in 1.6.2), `resolvedBy = 'fuzzy'` (11), or `confidence < 0.6` (about 32k `exact-match` rows at 0.4 or 0.5, that is ambiguous name matches). On pilot 1.6.2 this gives **12,280 links** at `hypothesis`. Structural edges without confidence (`contains`, 116k) are reads and stay `tool`. Gap links and nodes cite `run`: CodeGraph's failure to resolve is itself a deterministic observation. Justification: VISION 6.3 grants `tool` its cap because a deterministic tool reads and does not judge; a fuzzy, heuristic or name-only resolution is the tool judging. The threshold is the adapter setting `LOW_CONFIDENCE_THRESHOLD`, written in the note of `run_weak`; it separates the observed clusters (0.3/0.4/0.5 against 0.65 and above). Raw values stay visible in `max_confidence`, `resolved_by` and `provenance`, so a later version can move the line without re-indexing.

### 8.6 Gap reasons of unresolved references (decision D17)

301k to 365k unresolved rows would drown the useful gaps, and most are external dependencies (the C library and MFC: `strcmp` 25,143, `strcpy` 22,851, `sprintf` 12,043, `DDX_Control` 9,853). The adapter therefore aggregates (one gap node per name, one gap link per referencing symbol, name and kind) and classifies each name mechanically:

- `external_dependency` when **no** symbol of the repository has the name's tail as its short name (`declared_in_repository = false`): the referenced code is outside the indexed perimeter (15,603 names, 90,506 gap links on pilot);
- `unresolved_target` when a symbol with that short name exists but CodeGraph could not tell which one is meant (24,670 names, 76,142 gap links): these are the gaps worth reviewing first.

This is a producer judgment, made by the producer, from its own data (VISION 9: the kernel discovers nothing). `list_gaps` filters by `gap_reasons` and returns counts by reason, so the work list can start from `unresolved_target`.

### 8.7 Facts the adapter must not hide

- Most pilot C++ methods have no class node (`class _TAXEXPORT X` export macros defeat the grammar): the adapter keeps qualified names as given and never invents class nodes (VISION 3.2); the `symbols_are_contained` constraint still holds because those methods are contained by their file.
- 3,280 source files are Latin-1; names are unaffected, docstrings carry U+FFFD. Accepted as is.
- A CodeGraph upgrade is a content change of the graph (1.6.0 → 1.6.2 on identical code: +2,061 nodes, −27,320 edges, `implements` 343 → 15): the tool version is in the origin and the diff shows its effect (decision D21).

---

## 9. Export / import CLI

`kanopai` is `node server/src/cli/main.ts <command>` (also `pnpm kanopai`), M6:

```
kanopai serve                                                   # the MCP server (compose entrypoint)
kanopai schema                                                  # ensure constraints, indexes, reader user; print them
kanopai doctor                                                  # read-layer integrity report (section 7)
kanopai export (--graph <id>... | --anchor <anchor_id>) --out <file.ndjson.gz>
kanopai import <file.ndjson.gz> --url <mcp url> --key-env <VAR> [--dry-run] [--accept-link-state-loss]
kanopai hash-key <key>                                          # prints the sha256 for api_key_sha256
```

- **Export** reads Neo4j directly with the reader driver (it is a read-layer consumer) and streams gzip NDJSON with keyset pages of 5000:

```
{"kind":"export","format":"kanopai-export/1","instance":"<KANOPAI_INSTANCE>","exported_at":"…","selection":{"anchor":"application:pilot"},"catalog":["anchors@1.0.0","technical@1.0.0"]}
{"kind":"graph","graph":{"id":"technical/pilot","ontology":"technical@1.0.0","owner":"team-pilot","scope":[…],"perimeter":{…},"version":3},"evidence_catalog":{"e-…":{…}}}
{"kind":"item","graph":"technical/pilot","item":{DeltaItem with origin}}
{"kind":"link_state","graph":"functional/pilot","link":{"key":"…","type":"…","source":{…},"target":{…}},"link_state":"derived","source_state":"derived","target_state":"intact","source_state_cause":"form_changed","target_state_cause":"created","replayed":true}
{"kind":"end","graphs":2,"items":661431,"link_states":1}
```

  `--anchor A` selects the graphs whose scope contains A, the graphs holding nodes with `anchor_ref = A`, and the anchors those graphs reference (as items of graph `anchors`). Endpoints are written by natural key (`{key, graph}` / `{anchor}`), never by id. Shared evidence becomes `evidence_catalog` entries of its graph section; inline evidence stays inline. Every item carries `origin` (principal, kind, team, person, tool, tool version, submission id, date, source instance). Retired elements and history are not exported (decision D25, attention). **Link states** cannot travel as submissions: an import replays a link as a new assertion, which the target writes `intact`, and a link whose endpoint is retired cannot be replayed at all. So every link that is `derived` or `orphaned`, or has a retired endpoint, gets a `link_state` line in its graph section (link key, type and endpoints by key, both endpoint states and causes, `derived_to` by key, and `replayed`: `true` when the link is also an item, `false` when its retired endpoint keeps it out of the file); the end line counts them in `link_states`.
- **Import** is an MCP client of the target instance (local and hub are the same software, VISION 5.1): one submission per graph, anchors first (graph `anchors`, therefore reviewed), then graphs in dependency order (graphs whose items point to other exported graphs last). Header: `imported_from`, `replace_scope: "graph"` for ontologies with `replace: graph`, a pure delta otherwise. The importing principal needs role `importer`; with it, items may carry `origin`, which is stored as the element's origin (with `origin_imported_from` and `origin_imported_by`). Evidence families are verified against the rights of the principal that **deposited each evidence** (hardening H1), not against the importer's: the export writes it as `deposited_by: {principal, team}` on the evidence (inline and in `evidence_catalog`; it is not part of the evidence id), the item's `origin.principal` is used when an evidence carries none, and the target checks the family against that principal's `evidence_families` in its own principals file. A principal the target does not know is capped at `inference`, so an import never deposits a family its depositor could not have deposited there; the depositor's id and team are still recorded on the evidence. `deposited_by` is a validation error without the importer role and `header.imported_from`. The owner of the graph travels in `header.imported_from.owner` (the `owner` of the export's `graph` line): when the import creates the graph, that is its owner instead of the importer's team; an existing graph keeps its owner. Without the role, `origin` is a validation error. An import is not exempt from `writers` (3.1): the importing principal itself needs the role of every type with `writers` it writes or retires, since an export carries no roles. When the file holds `link_state` lines, the import lists them and stops before submitting anything, unless the operator passes `--accept-link-state-loss` (VISION 4.3: a derived or orphaned link is neither dropped nor re-attached in silence); `--dry-run` lists them without stopping. Deterministic ids make a second import of the same file a no-op (`reaffirmed`/`unchanged` only) for graphs whose ontology replaces (`replace: graph` or `anchors`), and the importer submits only the anchors the target lacks. A pure-delta graph (`replace: none`, such as `governance`) is not a strict no-op: shared evidence ids depend on the submission id, so the second import deposits one new shared evidence per catalog entry, and its elements count as `updated` (evidence added), with nothing created, retired or revived.
- VISION 11.5 says local export and import "passent par les outils de la base". This design uses its own format replayed as submissions, because the brief requires import as a submission and Neo4j dump/load would bypass instruction (decision D24, attention).

---

## 10. Compose topology

Everything in this section is M7. Files: `compose/podman-compose.yml`, `compose/server.Containerfile`, `compose/producer-codegraph.Containerfile`, `compose/config/principals.yaml`, `compose/config/seed-anchors.yaml`, `compose/.env.example`. Images are built from the repository root (`context: ..`); `.containerignore` keeps `codebasetest/` out of the build context.

### 10.1 `compose/podman-compose.yml`

```yaml
name: kanopai

services:
  codegraph-index:                      # one-shot: copies codebasetest into a volume and indexes it, before Neo4j starts
    build: { context: .., dockerfile: compose/producer-codegraph.Containerfile }
    command: ["node", "producers/codegraph/src/main.ts", "index"]
    environment:
      APP: pilot
      REUSE_INDEX: ${REUSE_INDEX:-0}
      DO_NOT_TRACK: "1"
      CODEGRAPH_NO_DAEMON: "1"
      CODEGRAPH_NO_WATCH: "1"
      CODEGRAPH_PARSE_WORKERS: "2"
      CODEGRAPH_RESOLVE_WORKERS: "1"
      NODE_OPTIONS: --max-old-space-size=1024
    volumes:
      - ../codebasetest:/codebase:ro
      - codebase-work:/work
    restart: "no"

  neo4j:
    image: docker.io/library/neo4j:5.26.30-community
    depends_on:
      codegraph-index: { condition: service_completed_successfully }   # the two memory peaks never overlap
    environment:
      NEO4J_AUTH: neo4j/${NEO4J_PASSWORD:-kanopai-dev-neo4j}
      NEO4J_server_memory_heap_initial__size: 512m
      NEO4J_server_memory_heap_max__size: 1g
      NEO4J_server_memory_pagecache_size: 512m
      NEO4J_db_memory_transaction_total_max: 512m
      NEO4J_db_memory_transaction_max: 256m
      NEO4J_db_tx__log_rotation_retention__policy: "2 files"
      NEO4J_db_tx__log_rotation_size: 128m
      NEO4J_dbms_usage__report_enabled: "false"
      NEO4J_server_jvm_additional: "-XX:+ExitOnOutOfMemoryError"
    ports: ["${KANOPAI_BIND_ADDRESS:-127.0.0.1}:7474:7474", "${KANOPAI_BIND_ADDRESS:-127.0.0.1}:7687:7687"]
    volumes: ["neo4j-data:/data", "neo4j-logs:/logs"]
    healthcheck:
      test: ["CMD-SHELL", "cypher-shell -u neo4j -p \"$${NEO4J_AUTH#neo4j/}\" 'RETURN 1' >/dev/null 2>&1"]
      interval: 10s
      timeout: 10s
      retries: 30
      start_period: 30s

  kanopai-server:
    build: { context: .., dockerfile: compose/server.Containerfile }
    depends_on:
      neo4j: { condition: service_healthy }
    environment:
      NEO4J_URI: bolt://neo4j:7687
      NEO4J_USER: neo4j
      NEO4J_PASSWORD: ${NEO4J_PASSWORD:-kanopai-dev-neo4j}
      KANOPAI_READER_USER: kanopai_reader
      KANOPAI_READER_PASSWORD: ${KANOPAI_READER_PASSWORD:-kanopai-dev-reader}
      KANOPAI_READ_LAYER_URL: bolt://localhost:7687
      KANOPAI_PRINCIPALS: /config/principals.yaml
      KANOPAI_SEED_FILE: /config/seed-anchors.yaml
      KANOPAI_SEED_PRINCIPAL: steward
      KANOPAI_SEED_REVIEWER: steward-2
      KANOPAI_CATALOG: /app/catalog
      KANOPAI_DATA: /data
      KANOPAI_PORT: "3000"
      KANOPAI_INSTANCE: hub-dev
      KANOPAI_KEY_STEWARD: ${KANOPAI_KEY_STEWARD:-dev-steward-key}
      KANOPAI_KEY_STEWARD2: ${KANOPAI_KEY_STEWARD2}
      KANOPAI_KEY_OPERATOR: ${KANOPAI_KEY_OPERATOR:-dev-operator-key}
      KANOPAI_KEY_CODEGRAPH: ${KANOPAI_KEY_CODEGRAPH:-dev-codegraph-key}
      KANOPAI_KEY_AGENT: ${KANOPAI_KEY_AGENT:-dev-agent-key}
      KANOPAI_KEY_READER: ${KANOPAI_KEY_READER:-dev-reader-key}
      NODE_OPTIONS: --max-old-space-size=768
    ports: ["${KANOPAI_BIND_ADDRESS:-127.0.0.1}:3000:3000"]
    volumes: ["kanopai-data:/data", "./config:/config:ro", "../catalog:/app/catalog:ro"]   # catalog mounted: a new YAML needs a restart, not a rebuild
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://localhost:3000/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
      interval: 10s
      timeout: 5s
      retries: 30
      start_period: 20s

  producer-codegraph:                   # one-shot: reads the index from the volume and submits technical/pilot
    build: { context: .., dockerfile: compose/producer-codegraph.Containerfile }
    command: ["node", "producers/codegraph/src/main.ts", "submit"]
    depends_on:
      kanopai-server: { condition: service_healthy }
    environment:
      KANOPAI_MCP_URL: http://kanopai-server:3000/mcp
      KANOPAI_API_KEY: ${KANOPAI_KEY_CODEGRAPH:-dev-codegraph-key}
      APP: pilot
      ON_BEHALF_OF: operator
      LOW_CONFIDENCE_THRESHOLD: "0.6"
      DO_NOT_TRACK: "1"
    volumes: ["codebase-work:/work"]
    restart: "no"

volumes:
  neo4j-data: {}
  neo4j-logs: {}
  kanopai-data: {}
  codebase-work: {}
```

- **Ordering is enforced, not hoped for.** podman-compose 1.6.0 (the host version) waits for `service_completed_successfully` (a "stopped" wait: it does not check the exit code; the producer then refuses an invalid index itself) and `service_healthy` before starting a dependent container (checked in its source, `check_dep_conditions` before each start). CodeGraph's peak (about 1.8 GB) happens while Neo4j is not running; Neo4j's peak (heap 1 GB, page cache 512 MB, JVM native memory, about 2 GB resident) happens after CodeGraph has exited. With the server (heap ≤ 768 MB, idle at about 150 MB), the worst simultaneous load is about 3 GB of the VM's 3.7 GB.
- **podman-compose re-runs `codegraph-index` within one `up`.** It creates every container with `--requires` on all its transitive dependencies, and `podman start` restarts a required container that is not running, including an exited one-shot. The starts of `neo4j`, `kanopai-server` and `producer-codegraph` therefore each start `codegraph-index` again, next to Neo4j, and the last one at the same time as the producer. Observed on the first end-to-end run: four full indexes in one `up`; the fourth rebuilt the index while the producer read it and stalled the 3.7 GB VM for several minutes until CodeGraph's watchdog killed it. The `index` command therefore stops when the copy is unchanged since its last complete index (8.2 step 2): the extra runs cost an rsync pass and an index check, no CodeGraph, and never write the index the producer reads.
- **Published ports bind to loopback.** The Neo4j admin password, the reader password and the principal keys default to committed values, so `7474`, `7687` and `3000` are published on `127.0.0.1` only: on `0.0.0.0` anyone on the demo machine's network would get Neo4j admin over Bolt (bypassing submissions) and steward rights on the MCP. `KANOPAI_BIND_ADDRESS=0.0.0.0` (or one interface address) exposes them deliberately, after changing every password and key in `compose/.env`.
- **No `mem_limit`** on any service: a cgroup limit near Neo4j's real footprint invites an OOM kill during apply (judges' concern); the JVM settings plus `ExitOnOutOfMemoryError` bound it instead.
- Restarting the stack re-runs `codegraph-index`, which re-indexes only when the codebase changed since the last complete index; `REUSE_INDEX=1 podman-compose ... up` skips the re-index whenever the volume already holds a valid 1.6.2 index, changed code or not.
- **Server startup** (`main.ts serve`, M6): load principals and catalog (fail fast) → connect writer and reader drivers with retry (60 attempts, 2 s apart) → `ensureSchema` → `ensureReaderUser` → `ensureHub` → resume submissions (`instructing` → re-instruct; `approved`/`applying` → apply from the cursor) → listen → catalog sync (5.11) → seed (5.11), both through the queue.

### 10.2 `compose/server.Containerfile`

```dockerfile
FROM docker.io/library/node:24.18.0-bookworm-slim
ENV NODE_ENV=production
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/
COPY producers/codegraph/package.json producers/codegraph/
RUN pnpm install --frozen-lockfile --prod --filter @kanopai/server...
COPY server/src server/src
COPY catalog catalog
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
CMD ["node", "server/src/main.ts"]
```

### 10.3 `compose/producer-codegraph.Containerfile`

```dockerfile
FROM docker.io/library/node:24.18.0-bookworm-slim
ARG CODEGRAPH_VERSION=1.6.2
ENV DO_NOT_TRACK=1 CODEGRAPH_NO_DAEMON=1 CODEGRAPH_NO_WATCH=1
RUN apt-get update && apt-get install -y --no-install-recommends rsync ca-certificates && rm -rf /var/lib/apt/lists/*
# Optional dependencies are required: they carry the linux-arm64 bundle with CodeGraph's own runtime.
RUN npm install -g "@colbymchenry/codegraph@${CODEGRAPH_VERSION}" && codegraph --version
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/
COPY producers/codegraph/package.json producers/codegraph/
RUN pnpm install --frozen-lockfile --prod --filter @kanopai/producer-codegraph...
COPY server/src/contract server/src/contract
COPY producers/codegraph/src producers/codegraph/src
CMD ["node", "producers/codegraph/src/main.ts", "submit"]
```

The producer depends on `@kanopai/server` only for `server/src/contract` (types and constants); installing the server's few production dependencies in this image is accepted to keep a single shared contract.

### 10.4 `compose/config/principals.yaml` (dev keys, dev only)

```yaml
# DEV ONLY. These principals read their keys from environment variables (api_key_env); no value is committed here or defaulted in
# compose/podman-compose.yml. Never reuse these keys outside a local demo.
principals:
  - id: steward
    kind: person
    team: platform
    display_name: Dev catalog steward
    roles: [steward, importer]
    api_key_env: KANOPAI_KEY_STEWARD
    write: { graphs: ["*"], anchors: ["*"] }
  - id: steward-2
    kind: person
    team: platform
    display_name: Second dev catalog steward (reviews what steward submits; a lone developer holds both keys)
    roles: [steward]
    api_key_env: KANOPAI_KEY_STEWARD2
    write: { graphs: ["*"], anchors: ["*"] }
  - id: operator
    kind: person
    team: team-pilot
    display_name: Dev operator of the pilot team (owner of technical/pilot)
    roles: []
    api_key_env: KANOPAI_KEY_OPERATOR
    write: { graphs: ["*"], anchors: ["application:pilot", "repository:pilot"] }
  - id: codegraph-pilot
    kind: tool
    team: team-pilot
    display_name: CodeGraph producer for pilot
    roles: []
    api_key_env: KANOPAI_KEY_CODEGRAPH
    evidence_families: [tool, inference]
    write: { graphs: ["technical/pilot"], anchors: ["application:pilot", "repository:pilot"] }
    acts_for: [operator, team-pilot]
  - id: agent
    kind: tool
    team: platform
    display_name: Dev analysis agent (LLM skills)
    roles: []
    api_key_env: KANOPAI_KEY_AGENT
    evidence_families: [inference, document, code, configuration, contract]
    write: { graphs: ["landscape/*", "functional/*", "process/*", "vocabulary/*", "workshop/*", "migration/*", "initiative/*", "views"], anchors: ["*"] }
    acts_for: [operator]
  - id: reader
    kind: tool
    team: platform
    display_name: Read-only agent
    roles: []
    api_key_env: KANOPAI_KEY_READER
    evidence_families: [inference]
    write: { graphs: [], anchors: [] }
```

### 10.5 `compose/config/seed-anchors.yaml`

```yaml
# Operator seed of the dev compose (decision D16): submitted to graph "anchors" by KANOPAI_SEED_PRINCIPAL and
# approved by the same steward at startup. Only anchors that do not exist yet are submitted.
title: Operator seed of the pilot anchors (dev compose)
evidence_catalog:
  seed:
    family: human
    target: { uri: "file:///config/seed-anchors.yaml" }
    note: Anchors seeded by the operator for the dev compose.
items:
  - op: upsert_node
    key: "application:pilot"
    type: application
    attributes: { name: Pilot, aliases: [pilot], description: "Pilot application (test codebase of the MVP)." }
    evidence: [{ ref: seed }]
  - op: upsert_node
    key: "repository:pilot"
    type: repository
    attributes: { name: pilot }
    evidence: [{ ref: seed }]
  - op: upsert_link
    type: application_has_repository
    source: { key: "application:pilot" }
    target: { key: "repository:pilot" }
    evidence: [{ ref: seed }]
```

### 10.6 Running it

```
podman machine start                                   # 5 CPU, 3.7 GB in this environment
podman-compose -f compose/podman-compose.yml up -d --build
podman-compose -f compose/podman-compose.yml logs -f producer-codegraph    # ends with "applied" and the diff summary
KANOPAI_MCP_URL=http://localhost:3000/mcp KANOPAI_API_KEY=dev-reader-key pnpm smoke
open http://localhost:7474                             # Neo4j Browser, user kanopai_reader / kanopai-dev-reader
```

An agent connects to `http://localhost:3000/mcp` (Streamable HTTP) with header `Authorization: Bearer dev-agent-key` (or `dev-reader-key` to read only). `compose/.env.example` lists every variable with its dev default.

---

## 11. Module breakdown (seven parallel agents)

### 11.0 Scaffold before fan-out

The scaffold agent (the orchestrator, one commit) creates, and is the only one to create or edit:

- root `package.json` (`"type": "module"`, `"private": true`, `"packageManager": "pnpm@9.15.9"`, `"engines": {"node": ">=24.18 <25"}`, scripts and devDependencies of section 1), `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `mise.toml`, `tsconfig.json`, `biome.json`, `vitest.config.ts`, `.gitignore`, `.containerignore`;
- `server/package.json` and `producers/codegraph/package.json` **with every dependency pre-declared** (section 1);
- `server/src/contract/vocabulary.ts`, `types.ts`, `index.ts`, **verbatim** from 11.1;
- one stub `index.ts` per module (paths in 11.2) containing the module's interface verbatim with every `declare` turned into a stub: `export declare function f(a: A): R;` → `export function f(_a: A): R { throw new Error("not implemented: M<n>"); }`; `export declare const X: T;` → `export const X: T = undefined as never;`; `export declare class C ... { constructor(...) }` → a class with the same fields whose constructor calls `super(...)` when it extends a class and then throws. Interfaces and type aliases are copied as they are. (Type stripping erases `declare` statements, so a module with only declarations would fail at import time; the stubs must have bodies.) Also `server/src/cli/main.ts` (`process.exitCode = await runCli(process.argv.slice(2), process.env)`), `server/src/main.ts` (`process.exitCode = await runCli(["serve"], process.env)`), `producers/codegraph/src/main.ts` (`process.exitCode = await runProducer(process.argv.slice(2), process.env)`) and `producers/codegraph/src/smoke.ts` (calls `runSmoke` with the environment of 12.4);
- `catalog/` as written with this design (already in the repository).

Then `pnpm install`, `pnpm lint` and `pnpm test:unit` must pass on the scaffold (there are no tests yet; `passWithNoTests` is set in `vitest.config.ts`). After fan-out nobody edits these files; a missing dependency or a contract change goes through the orchestrator, who applies it on the integration branch.

### 11.1 Shared contract (`server/src/contract/`, verbatim)

`server/src/contract/vocabulary.ts`:

```ts
// Shared vocabulary of the KanopAI meta-ontology (VISION chapter 6). Written by the scaffold verbatim from
// docs/DESIGN.md section 11.1 and frozen: a change goes through the orchestrator.

export const RELATION_CLASSES = [
  "contains",
  "precedes",
  "depends_on",
  "implements",
  "concerns",
  "decides",
  "contradicts",
  "same_as",
  "derives_from",
  "denotes",
] as const;
export type RelationClass = (typeof RELATION_CLASSES)[number];

/** Neo4j relationship type of each relation class: the only relationship types in the database. */
export const REL_TYPE = {
  contains: "CONTAINS",
  precedes: "PRECEDES",
  depends_on: "DEPENDS_ON",
  implements: "IMPLEMENTS",
  concerns: "CONCERNS",
  decides: "DECIDES",
  contradicts: "CONTRADICTS",
  same_as: "SAME_AS",
  derives_from: "DERIVES_FROM",
  denotes: "DENOTES",
} as const satisfies Record<RelationClass, string>;
export type RelType = (typeof REL_TYPE)[RelationClass];

export const RELATION_CLASS_DEFINITIONS: Readonly<Record<RelationClass, string>> = {
  contains: "A is composed of B",
  precedes: "A comes before B",
  depends_on: "A does not work without B",
  implements: "A realises B",
  concerns: "A talks about B without changing it",
  decides: "A settles the fate of B",
  contradicts: "A and B cannot both be true",
  same_as: "A and B designate one object",
  derives_from: "A is a version or a transformation of B",
  denotes: "A is a name for B",
};

export const EVIDENCE_FAMILIES = ["code", "configuration", "contract", "document", "human", "inference", "tool"] as const;
export type EvidenceFamily = (typeof EVIDENCE_FAMILIES)[number];

/** Ordered from lowest to highest. */
export const CONFIDENCE_LEVELS = ["hypothesis", "asserted", "confirmed"] as const;
export type Confidence = (typeof CONFIDENCE_LEVELS)[number];

/** VISION 6.3: the level is capped by the strongest effective family present. */
export const FAMILY_CAP = {
  document: "hypothesis",
  inference: "hypothesis",
  code: "asserted",
  configuration: "asserted",
  contract: "asserted",
  tool: "asserted",
  human: "confirmed",
} as const satisfies Record<EvidenceFamily, Confidence>;

/** How each family is verified (VISION 6.2), as served by describe_contract. */
export const FAMILY_VERIFICATION: Readonly<Record<EvidenceFamily, string>> = {
  code: "must resolve to a node whose type resolves code evidence (technical symbols and files, and every type listing code in resolves_evidence) and that is not a missing_source gap; otherwise demoted to inference",
  configuration: "must resolve to a node whose type resolves configuration evidence; otherwise demoted to inference",
  contract: "accepted as declared until an ontology resolves contract evidence; then must resolve",
  document: "accepted as declared until an ontology resolves document evidence; then must resolve",
  human: "allowed only for principals whose evidence_families include human (persons and teams by default)",
  inference: "always accepted",
  tool: "allowed only for principals whose evidence_families include tool (tool principals by default)",
};

/** In priority order (VISION 6.4). */
export const STATUSES = ["gap", "refuted", "contradiction", "to_confirm", "asserted", "hypothesis"] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_CONDITIONS: Readonly<Record<Status, string>> = {
  gap: "declared gap (unresolved endpoint, missing source, format not read, ...), or link whose endpoint disappeared (orphaned)",
  refuted: "contradicted and settled by a human: a non-overruled human evidence contradicts the claim (usually overruling its supporting evidence) and no non-overruled human evidence supports it; the claim is false for this revision",
  contradiction: "non-overruled contrary evidence, or endpoint of an active non-overruled contradicts link, not settled against the claim by a human arbitration",
  to_confirm: "link in state derived, node relying on a derived or orphaned link of its own graph, or level below confirmed after a confirmation",
  asserted: "level asserted or confirmed, without contradiction or fragile dependency",
  hypothesis: "every other case",
};

/** Ordered from best to worst. */
export const LINK_STATES = ["intact", "derived", "orphaned"] as const;
export type LinkState = (typeof LINK_STATES)[number];

export const LINK_STATE_CONDITIONS: Readonly<Record<LinkState, string>> = {
  intact: "both endpoints exist with the form the link was asserted against",
  derived: "an endpoint in another graph changed form, or was retired with a likely successor (derived_to); never re-pointed",
  orphaned: "an endpoint in another graph was retired without a successor; the link is a gap",
};

export const LINK_STATE_CAUSES = [
  "created",
  "reaffirmed",
  "removed",
  "form_changed",
  "derivation_declared",
  "fallback_key_match",
  "revived",
] as const;
export type LinkStateCause = (typeof LINK_STATE_CAUSES)[number];

export const ANCHOR_TYPES = ["application", "repository", "external_system", "project", "workshop", "team"] as const;
export type AnchorType = (typeof ANCHOR_TYPES)[number];

export const GAP_REASONS = [
  "unresolved_target",
  "external_dependency",
  "missing_source",
  "unsupported_format",
  "parse_failure",
  "ambiguity",
  "unresolved_anchor",
  "below_threshold",
  "other",
] as const;
export type GapReason = (typeof GAP_REASONS)[number];

export const COMPLETENESS_KINDS = [
  "node_has_link_of_class",
  "node_has_anchor_ref",
  "link_target_resolved_or_gap",
  "node_has_attribute",
] as const;
export type CompletenessKind = (typeof COMPLETENESS_KINDS)[number];

export const COMPLETENESS_MEANINGS: Readonly<Record<CompletenessKind, { parameters: readonly string[]; meaning: string }>> = {
  node_has_link_of_class: {
    parameters: ["node_types", "class", "direction"],
    meaning: "every node of these types has at least one active link of this class in this direction",
  },
  node_has_anchor_ref: {
    parameters: ["node_types", "anchor_type"],
    meaning: "every node of these types carries an anchor_ref to an existing anchor of this type",
  },
  link_target_resolved_or_gap: {
    parameters: ["link_types"],
    meaning: "every link of these types targets an active non-gap node, or is itself a declared gap",
  },
  node_has_attribute: {
    parameters: ["node_types", "attribute"],
    meaning: "every node of these types has this attribute set",
  },
};

export const PRINCIPAL_KINDS = ["person", "team", "tool"] as const;
export type PrincipalKind = (typeof PRINCIPAL_KINDS)[number];

export const ROLES = ["steward", "importer"] as const;
export type Role = (typeof ROLES)[number];

/** Evidence families a principal may declare when the principals file does not list them (VISION 6.2). */
export const DEFAULT_FAMILIES_BY_KIND = {
  person: ["code", "configuration", "contract", "document", "human", "inference"],
  team: ["code", "configuration", "contract", "document", "human", "inference"],
  tool: ["tool", "inference"],
} as const satisfies Record<PrincipalKind, readonly EvidenceFamily[]>;

export const SUBMISSION_STATUSES = [
  "open",
  "instructing",
  "invalid",
  "pending_review",
  "approved",
  "applying",
  "applied",
  "rejected",
  "withdrawn",
  "failed",
] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const REVIEW_REASONS = [
  "validation_errors",
  "always_review",
  "unknown_anchors",
  "breaks_elsewhere",
  "introduces_contradiction",
  "removes_other_contributors",
  "ontology_version_change",
] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

export const EVENT_KINDS = [
  "updated",
  "status_changed",
  "level_changed",
  "link_state_changed",
  "retired",
  "revived",
  "evidence_added",
  "evidence_reresolved",
  "notification",
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export const NOTIFICATION_TOPICS = ["auto_approved", "review_requested", "applied", "rejected", "impacted_by", "reinstructed"] as const;
export type NotificationTopic = (typeof NOTIFICATION_TOPICS)[number];

export const DIFF_SECTIONS = [
  "impacts",
  "validation_errors",
  "warnings",
  "probable_duplicates",
  "atypical_endpoints",
  "retired",
  "status_transitions",
] as const;
export type DiffSection = (typeof DIFF_SECTIONS)[number];

export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "FORBIDDEN",
  "NOT_FOUND",
  "INVALID_ARGUMENT",
  "VALIDATION_FAILED",
  "LIMIT_EXCEEDED",
  "PARTITION_REQUIRED",
  "CONFLICT",
  "STALE_DIFF",
  "INVALID_STATE",
  "UNKNOWN_ANCHORS",
  "INTERNAL",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const DEFAULT_HINTS: Readonly<Record<ErrorCode, string>> = {
  UNAUTHENTICATED: "Send Authorization: Bearer <key> with a key from the principals file.",
  FORBIDDEN: "Call whoami to see your write rights and roles; ask the graph owner or a steward.",
  NOT_FOUND: "Check the id or natural key; find_elements and search_existing list what exists.",
  INVALID_ARGUMENT: "Check the operation's input schema in tools/list and describe_contract.",
  VALIDATION_FAILED: "Fix the listed items; validate_delta checks a batch without creating anything.",
  LIMIT_EXCEEDED: "Split the request: describe_contract lists the limits of every operation.",
  PARTITION_REQUIRED: "Give graph_id or anchor_id: reads never scan the whole hub.",
  CONFLICT: "The state changed since you read it; read it again and retry.",
  STALE_DIFF: "The diff changed since you reviewed it; read get_submission again and review the new diff_hash.",
  INVALID_STATE: "The submission is not in a state that allows this; get_submission shows its status.",
  UNKNOWN_ANCHORS: "Create the missing anchors in graph anchors first, or declare unresolved_anchor gaps.",
  INTERNAL: "Unexpected server error; the server log has the details.",
};

export const LIMITS = {
  appendItems: 5000,
  appendBytes: 8 * 1024 * 1024,
  httpBodyBytes: 16 * 1024 * 1024,
  submissionItems: 2_000_000,
  validateItems: 5000,
  naturalKeyLength: 2048,
  textLength: 100_000,
  pageDefault: 50,
  pageMax: 200,
  graphsPageMax: 100,
  submissionsPageMax: 100,
  notificationsPageMax: 100,
  historyPageMax: 100,
  diffSectionPageMax: 500,
  evidencePageMax: 500,
  traverseDepth: 4,
  traverseNodes: 2000,
  traverseNodesDefault: 500,
  traverseLinks: 5000,
  traverseGraphs: 100,
  attributeFilters: 8,
  searchTypes: 20,
  fulltextOffsetMax: 1000,
  diffSamples: 50,
  completenessSamples: 20,
  appendFeedback: 100,
  linksSummaryMax: 10_000,
  submitWaitMs: 30_000,
  lookupBatch: 5000,
  writeBatch: 2000,
} as const;

/** Property names written by the kernel; ontology attributes may not use them (nor names starting with "_"). */
export const RESERVED_PROPERTIES = [
  "id",
  "graph_id",
  "natural_key",
  "type",
  "link_type",
  "ontology",
  "ontology_version",
  "label",
  "label_key",
  "anchor_ref",
  "anchor_type",
  "confidence",
  "status",
  "support_family",
  "contrary_evidence",
  "contradicted",
  "fragile",
  "partial_floor",
  "was_confirmed",
  "realized_by",
  "realized_link_level",
  "agent_verdict",
  "agent_verdict_note",
  "agent_verdict_at",
  "agent_verdict_by",
  "arbitrated",
  "arbitrated_by",
  "arbitrated_at",
  "arbitration_evidence_id",
  "arbitration_polarity",
  "declared_gap",
  "gap_reason",
  "gap_detail",
  "link_state",
  "source_state",
  "target_state",
  "source_state_cause",
  "target_state_cause",
  "source_derived_to",
  "target_derived_to",
  "link_state_since",
  "link_state_since_version",
  "cross_graph_source",
  "cross_graph_target",
  "overruled",
  "evidence_ids",
  "previous_keys",
  "origin_submission",
  "origin_principal",
  "origin_team",
  "origin_person",
  "origin_tool",
  "origin_tool_version",
  "origin_graph_version",
  "origin_imported_from",
  "origin_imported_by",
  "created_at",
  "updated_in_submission",
  "updated_by",
  "updated_at",
  "retired",
  "retired_in_submission",
  "retired_at",
  "retired_cause",
] as const;

/** VISION 8.1, with the operations that answer each question (served by describe_contract). */
export const WRITE_CONTRACT_QUESTIONS: readonly { question: string; answered_by: readonly string[] }[] = [
  { question: "In which graph do you write, and with which ontology?", answered_by: ["get_catalog", "get_ontology", "list_graphs"] },
  { question: "Which anchors do you attach to?", answered_by: ["find_anchors", "anchor_neighbourhood"] },
  { question: "What do you consume from other graphs, and how do you react when it is missing?", answered_by: ["traverse", "find_elements", "list_gaps"] },
  { question: "Which node and link types do you produce, and to which relation class does each link belong?", answered_by: ["get_ontology", "describe_contract"] },
  { question: "Which evidence families do you deposit, and so how high can your claims go?", answered_by: ["whoami", "describe_contract"] },
  { question: "What do you do when you do not know? Deposit a gap, never an invention.", answered_by: ["describe_contract", "validate_delta"] },
  { question: "What do you replace when replayed: your whole graph, or a bounded part?", answered_by: ["get_ontology", "submission_open"] },
  { question: "On behalf of whom do you write?", answered_by: ["whoami", "submission_open"] },
  { question: "How do you find what already exists before creating it?", answered_by: ["search_existing", "find_anchors"] },
];

export const META_ONTOLOGY_VERSION = 1;
export const ANCHORS_GRAPH_ID = "anchors";
export const GOVERNANCE_GRAPH_ID = "governance";
```

`server/src/contract/types.ts`:

```ts
// Shared contract types of KanopAI: the delta format, the views returned by the MCP, and the input and output of
// every MCP tool. Written by the scaffold verbatim from docs/DESIGN.md section 11.1 and frozen.
import type {
  AnchorType,
  CompletenessKind,
  Confidence,
  DiffSection,
  ErrorCode,
  EventKind,
  EvidenceFamily,
  GapReason,
  LinkState,
  LinkStateCause,
  NotificationTopic,
  PrincipalKind,
  RelationClass,
  ReviewReason,
  Role,
  Status,
  SubmissionStatus,
} from "./vocabulary.ts";

// ---------------------------------------------------------------------------------------------------------------
// Values and references

/** Attribute values: scalars or homogeneous lists of scalars (Neo4j cannot store maps). */
export type AttrValue = string | number | boolean | string[] | number[];

/**
 * Reference to an element.
 * {key}: an element of the submission's graph (or of the graph given); a link by key also needs link_type.
 * {anchor}: the anchor node with this id ("application:pilot"). {id}: a kernel id (not portable across instances).
 */
export type Ref = { key: string; graph?: string; link_type?: string } | { anchor: string } | { id: string };

// ---------------------------------------------------------------------------------------------------------------
// Delta format (section 5.1)

export type EvidenceTarget = { element: Ref } | { uri: string; section?: string };

export interface EvidenceSpec {
  family: EvidenceFamily;
  polarity?: "supports" | "contradicts";
  target: EvidenceTarget;
  citation?: string;
  note?: string;
  /** Evidence ids overruled by this evidence; honoured only when its effective family is human. */
  overrules?: string[];
  /**
   * Imported evidence: the principal that deposited it on the source instance (section 9). Accepted only from a
   * principal with role importer and header.imported_from; not part of the evidence id.
   */
  deposited_by?: { principal: string; team: string };
  /** Second agentic pass only: on an add_evidence of family inference by a tool principal (4.1). */
  verdict?: AgentVerdict;
  verdict_note?: string;
}

/** Inline evidence, or a reference to an entry of header.evidence_catalog. */
export type EvidenceInput = EvidenceSpec | { ref: string };

export interface GapDeclaration {
  reason: GapReason;
  detail?: string;
}

/** Original origin of an imported item (section 9); accepted only from principals with role importer. */
export interface ImportedOrigin {
  principal: string;
  principal_kind: PrincipalKind;
  team: string;
  person?: string;
  tool?: string;
  tool_version?: string;
  submission_id: string;
  at: string;
  instance: string;
}

export interface UpsertNodeItem {
  op: "upsert_node";
  key: string;
  type: string;
  label?: string;
  anchor_ref?: string;
  attributes?: Record<string, AttrValue>;
  gap?: GapDeclaration;
  /** Natural keys this node had before a rename declared by the producer (section 4.7). */
  previous_keys?: string[];
  evidence: EvidenceInput[];
  origin?: ImportedOrigin;
}

export interface UpsertLinkItem {
  op: "upsert_link";
  /** Default: `<type>(<canon(source)>-><canon(target)>)` (section 5.1). */
  key?: string;
  type: string;
  source: Ref;
  target: Ref;
  attributes?: Record<string, AttrValue>;
  gap?: GapDeclaration;
  evidence: EvidenceInput[];
  origin?: ImportedOrigin;
}

export interface RemoveItem {
  op: "remove";
  ref: Ref;
  reason?: string;
}

export interface AddEvidenceItem {
  op: "add_evidence";
  ref: Ref;
  evidence: EvidenceInput[];
}

export type DeltaItem = UpsertNodeItem | UpsertLinkItem | RemoveItem | AddEvidenceItem;

export interface Perimeter {
  covers: string;
  excludes?: string[];
  depth?: string;
  coverage: "complete" | "partial";
}

export interface SubmissionHeader {
  graph: string;
  /** "<ontology>@<version>", e.g. "technical@1.0.0". */
  ontology: string;
  title: string;
  /** Anchor ids; required when the graph does not exist yet. */
  scope?: string[];
  perimeter?: Perimeter;
  /** Absent: pure delta. "graph": everything of the graph. List: everything of the graph under these anchors. */
  replace_scope?: "graph" | string[];
  on_behalf_of?: { person?: string; team?: string };
  tool?: { name: string; version: string; run_id?: string };
  /** Shared evidence; every target must be a {uri}. */
  evidence_catalog?: Record<string, EvidenceSpec>;
  expected_base_version?: number;
  /** Imports only; owner is the owner the graph has on the source instance, honoured when the import creates the graph. */
  imported_from?: { instance: string; exported_at: string; owner?: string };
}

// ---------------------------------------------------------------------------------------------------------------
// Validation, diff, impacts (sections 3.1, 5.4 to 5.6)

export interface ValidationError {
  seq: number | null;
  index: number | null;
  key: string | null;
  code: string;
  path: string;
  message: string;
  hint: string;
}

export interface ValidationWarning {
  seq: number | null;
  index: number | null;
  key: string | null;
  code: "possible_typo" | "atypical_endpoint" | "probable_duplicate" | "ignored";
  path: string;
  message: string;
  hint: string;
}

export interface Counts {
  created: number;
  updated: number;
  unchanged: number;
  reaffirmed: number;
  revived: number;
  retired: number;
}

export interface Impact {
  link_id: string;
  link_graph_id: string;
  link_type: string;
  class: RelationClass;
  endpoint: "source" | "target";
  from_state: LinkState;
  to_state: LinkState;
  cause: LinkStateCause;
  endpoint_id: string;
  endpoint_key: string;
  derived_to: string | null;
  dependent_ids: string[];
}

export interface ProbableDuplicate {
  key: string;
  type: string;
  label: string;
  existing_id: string;
  existing_graph_id: string;
  existing_key: string;
  existing_label: string;
}

export interface AtypicalEndpoint {
  link_type: string;
  shape: string;
  count: number;
  sample_keys: string[];
}

export interface StatusTransitionRow {
  element_id: string;
  graph_id: string;
  natural_key: string;
  from: Status | null;
  to: Status;
  elsewhere: boolean;
}

export interface RetiredRow {
  element_id: string;
  kind: "node" | "link";
  natural_key: string;
  type: string;
  origin_principal: string;
}

export interface CompletenessResult {
  constraint: string;
  kind: CompletenessKind;
  description: string;
  violations: number;
  violations_before: number | null;
  sample: string[];
}

export interface GraphDiff {
  submission_id: string;
  graph_id: string;
  graph_created: boolean;
  ontology: string;
  ontology_version_change: boolean;
  replace_scope: "graph" | string[] | null;
  graph_version_before: number;
  graph_version_after: number;
  instructed_at_seq: number;
  totals: { items: number; nodes: Counts; links: Counts; evidence: { created: number; reresolved: number } };
  by_type: Record<string, Partial<Counts>>;
  by_class: Partial<Record<RelationClass, Partial<Counts>>>;
  /** Key "@scope" for elements anchored only by the graph scope. */
  by_anchor: Record<string, Partial<Counts>>;
  status_transitions: { this_graph: Record<string, number>; elsewhere: Record<string, number> };
  introduced: Partial<Record<Status, number>>;
  resolved: Partial<Record<Status, number>>;
  gaps_by_reason: Partial<Record<GapReason, number>>;
  link_states_elsewhere: { examined: number; intact: number; derived: number; orphaned: number };
  breaks_elsewhere: {
    total: number;
    by_graph: Record<string, { owner: string; derived: number; orphaned: number; evidence_unresolved: number }>;
    sample: Impact[];
  };
  removes_other_contributors: number;
  unknown_anchors: string[];
  probable_duplicates: { count: number; sample: ProbableDuplicate[] };
  atypical_endpoints: { count: number; by_link_type: Record<string, Record<string, number>> };
  completeness: CompletenessResult[];
  validation: { errors: number; warnings: number; sample: ValidationError[] };
  review: { required: boolean; reasons: ReviewReason[] };
}

// ---------------------------------------------------------------------------------------------------------------
// Views (section 6.3)

export interface Explanation {
  level_basis: LevelBasis | null; // EvidenceFamily | "realized" | "realized_unverified" (4.3)
  realized_by?: string;
  realized_link_level?: Confidence;
  caps: Array<"contrary" | "fragile" | "partial_coverage">;
  case?: ExplanationCase; // the row of the status table that matched; with reason (a declared gap) and realized_by it renders the two sentences below
  reason?: GapReason;
  status_rule: string;
  next_step: string | null;
}

/** The human arbitration that settles an element (DESIGN.md 4.6, VISION 5.3); the human evidence is evidence_id. */
export interface Arbitration {
  evidence_id: string;
  polarity: "supports" | "contradicts";
  by: string;
  at: string;
}

export interface Origin {
  submission_id: string;
  principal: string;
  team: string;
  person: string | null;
  tool: string | null;
  tool_version: string | null;
  graph_version: number;
  at: string;
  imported_from: string | null;
}

export interface EndpointView {
  id: string;
  graph_id: string;
  type: string;
  natural_key: string;
  label: string;
  retired: boolean;
}

export interface ElementView {
  id: string;
  kind: "node" | "link";
  graph_id: string;
  ontology: string;
  type: string;
  class?: RelationClass;
  natural_key: string;
  label: string;
  status: Status;
  confidence: Confidence;
  explanation: Explanation;
  /** Present when a human arbitration settles the element (status refuted when its polarity is contradicts). */
  arbitration?: Arbitration;
  link_state?: LinkState;
  source_state?: LinkState;
  target_state?: LinkState;
  derived_to?: { source?: string; target?: string };
  anchor_ref?: string;
  source?: EndpointView;
  target?: EndpointView;
  gap?: GapDeclaration;
  attributes: Record<string, AttrValue>;
  evidence_count: number;
  origin: Origin;
  updated_at: string;
  retired: boolean;
}

export interface EvidenceView {
  id: string;
  family: EvidenceFamily;
  declared_family: EvidenceFamily;
  polarity: "supports" | "contradicts";
  resolution: "resolved" | "unresolved" | "not_applicable";
  target: EvidenceTarget;
  target_element_id: string | null;
  citation: string | null;
  note: string | null;
  overrules: string[];
  overruled_by: string | null;
  shared: boolean;
  origin: { submission_id: string; principal: string; team: string; at: string };
}

export interface EvidenceResult {
  element_id: string;
  /** The element's own locator attributes (ontology `locator`), e.g. file_path, start_line, end_line. */
  locator: Record<string, AttrValue>;
  supports: EvidenceView[];
  contradicts: EvidenceView[];
  overruled: EvidenceView[];
  last_reaffirmed: {
    submission_id: string;
    at: string;
    tool: string | null;
    tool_version: string | null;
    evidence_ids: string[];
  } | null;
  next_cursor: string | null;
}

export interface HistoryEntry {
  at: string;
  kind: "created" | EventKind;
  submission_id: string;
  principal: string;
  reason: string;
  from_status?: Status;
  to_status?: Status;
  from_confidence?: Confidence;
  to_confidence?: Confidence;
  from_link_state?: LinkState;
  to_link_state?: LinkState;
  derived_to?: string;
  before?: Record<string, AttrValue | null>;
  after?: Record<string, AttrValue | null>;
}

export interface GraphCounts {
  nodes: number;
  links: number;
  by_status: Partial<Record<Status, number>>;
  by_type: Record<string, number>;
  by_class: Partial<Record<RelationClass, number>>;
  by_gap_reason: Partial<Record<GapReason, number>>;
  /** Elements whose verdict is unresolvable (4.1), so the queue's lots leave them out; absent when none. */
  unresolvable?: { total: number; by_status: Partial<Record<Status, number>>; by_gap_reason: Partial<Record<GapReason, number>> };
}

export interface GraphView {
  id: string;
  ontology: string;
  ontology_version: string;
  owner: string;
  contributors: string[];
  scope: string[];
  perimeter: Perimeter | null;
  version: number;
  version_at: string;
  state: "active" | "applying";
  counts: GraphCounts;
  last_replace: { submission_id: string; at: string } | null;
}

export interface Page<T> {
  items: T[];
  next_cursor: string | null;
}

export interface SubmissionSummary {
  id: string;
  graph_id: string;
  status: SubmissionStatus;
  title: string;
  principal: string;
  team: string;
  on_behalf_of: { person?: string; team?: string } | null;
  tool: { name: string; version: string; run_id?: string } | null;
  created_at: string;
  closed_at: string | null;
  instructed_at: string | null;
  applied_at: string | null;
  item_count: number;
  error_count: number;
  warning_count: number;
  review: {
    required: boolean | null;
    reasons: ReviewReason[];
    mode: "auto" | "human" | null;
    decided_by: string | null;
    decided_at: string | null;
    comment: string | null;
  };
  diff_hash: string | null;
  graph_version_after: number | null;
  reinstructed_count: number;
  queue_position: number | null;
  failure: string | null;
}

export interface Notification {
  id: string;
  at: string;
  topic: NotificationTopic;
  /** A principal id, a team id, or "role:<role>" for graphs owned by a role (section 2.2). */
  audience: string;
  graph_id: string;
  submission_id: string;
  /** The `reason` property of the notification event (section 2.2). */
  message: string;
}

export interface Principal {
  id: string;
  kind: PrincipalKind;
  team: string;
  display_name?: string;
  roles: Role[];
  evidence_families: EvidenceFamily[];
  write: { graphs: string[]; anchors: string[] };
  acts_for: string[];
}

export type PrincipalView = Principal;

export interface ToolError {
  code: ErrorCode;
  message: string;
  hint: string;
  details?: unknown;
}

/** Every read result carries the graphs it touched that are being applied (section 5.8). */
export interface ReadMeta {
  applying_graphs: string[];
}

export interface OntologySummary {
  name: string;
  version: string;
  ref: string;
  status: "published" | "deprecated";
  description: string;
  node_types: { name: string; description: string; natural_key: { template: string; example: string } }[];
  link_types: { name: string; class: RelationClass; description: string }[];
}

export interface NeighbourLink {
  link: ElementView;
  other_end: EndpointView;
  direction: "in" | "out";
}

export interface ExistingElement {
  id: string;
  graph_id: string;
  type: string;
  natural_key: string;
  label: string;
  aliases?: string[];
  status: Status;
}

export interface ValidationReport {
  valid: boolean;
  errors: ValidationError[];
  warnings: ValidationWarning[];
  unknown_anchors: string[];
  endpoint_resolution: { index: number; source_id: string | null; target_id: string | null; exists: boolean }[];
  evidence_resolution: {
    index: number;
    declared: EvidenceFamily;
    effective: EvidenceFamily;
    resolution: "resolved" | "unresolved" | "not_applicable";
  }[];
}

export interface AppendResult {
  seq: number;
  accepted: number;
  total_items: number;
  errors: ValidationError[];
  error_count: number;
  warnings: ValidationWarning[];
  warning_count: number;
}

export interface ContractDescription {
  meta_ontology_version: number;
  relation_classes: { name: RelationClass; neo4j_type: string; definition: string }[];
  evidence_families: { name: EvidenceFamily; cap: Confidence; verified_by: string }[];
  confidence_levels: Confidence[];
  statuses: { name: Status; when: string }[];
  link_states: { name: LinkState; when: string }[];
  gap_reasons: GapReason[];
  anchor_types: AnchorType[];
  completeness_kinds: { kind: CompletenessKind; parameters: string[]; meaning: string }[];
  write_contract: { question: string; answered_by: string[] }[];
  limits: Record<string, number>;
  errors: { code: ErrorCode; hint: string }[];
  conventions: Record<string, string>;
  read_layer: { bolt_url: string; user: string; documentation: string; read_only: string };
}

export interface Traversal {
  start: ElementView;
  nodes: ElementView[];
  links: ElementView[];
  frontier: { graph_id: string; links: number }[];
  /** One entry per hop run: nodes reached for the first time, links returned, links counted in frontier. */
  hops: { hop: number; nodes: number; links: number; frontier_links: number }[];
  truncated: boolean;
}

// ---------------------------------------------------------------------------------------------------------------
// MCP tools: input and output of each of the 32 tools (sections 6.4, 6.5). Read outputs also carry ReadMeta.

export interface ToolInputs {
  describe_contract: Record<string, never>;
  whoami: Record<string, never>;
  get_catalog: Record<string, never>;
  get_ontology: { name: string; version?: string; format?: "json" | "yaml" };
  list_graphs: { anchor_id?: string; ontology?: string; cursor?: string; limit?: number };
  get_graph: { graph_id: string };
  find_anchors: { anchor_type?: AnchorType; text?: string; cursor?: string; limit?: number };
  anchor_neighbourhood: {
    anchor_id: string;
    classes?: RelationClass[];
    direction?: "in" | "out" | "both";
    graphs?: string[];
    cursor?: string;
    limit?: number;
  };
  traverse: {
    start: Ref;
    classes: RelationClass[];
    direction: "in" | "out" | "both";
    depth: number;
    graphs?: string[];
    include_link_types?: string[];
    exclude_link_types?: string[];
    /** Deprecated alias of include_link_types. */
    link_types?: string[];
    limit?: number;
  };
  find_elements: {
    graph_id: string;
    kind?: "node" | "link";
    type?: string;
    class?: RelationClass;
    status?: Status;
    confidence?: Confidence;
    anchor_ref?: string;
    label_contains?: string;
    natural_key_prefix?: string;
    file_path_prefix?: string;
    attributes?: Record<string, string | number | boolean>;
    include_retired?: boolean;
    cursor?: string;
    limit?: number;
  };
  get_element: { ref: Ref; include_links_summary?: boolean };
  get_evidence: { ref: Ref; cursor?: string; limit?: number };
  get_history: { ref: Ref; cursor?: string; limit?: number };
  list_gaps: {
    graph_id?: string;
    anchor_id?: string;
    statuses?: Status[];
    gap_reasons?: GapReason[];
    type?: string;
    kind?: "node" | "link" | "both";
    cursor?: string;
    limit?: number;
  };
  get_completeness: { graph_id: string };
  search_existing: {
    anchor_id: string;
    ontology?: string;
    type?: string;
    types?: string[];
    text?: string;
    cursor?: string;
    limit?: number;
  };
  list_submissions: {
    graph_id?: string;
    impacting_graph?: string;
    status?: SubmissionStatus;
    mine?: boolean;
    since?: string;
    cursor?: string;
    limit?: number;
  };
  get_submission: { submission_id: string };
  get_submission_diff: { submission_id: string; section: DiffSection; cursor?: string; limit?: number };
  list_notifications: { since?: string; cursor?: string; limit?: number };
  validate_delta: { header: SubmissionHeader; items: DeltaItem[] };
  submit: { header: SubmissionHeader; items: DeltaItem[] };
  submission_open: { header: SubmissionHeader };
  submission_append: { submission_id: string; seq: number; items: DeltaItem[] };
  submission_close: { submission_id: string };
  withdraw_submission: { submission_id: string };
  review_submission: { submission_id: string; decision: "approve" | "reject"; comment: string; diff_hash?: string };
  propose: {
    title: string;
    why: string;
    missing_today: string;
    proposed_name: string;
    ontology_draft: string;
    anchor_types: AnchorType[];
    interfaces: string;
    producers: string;
    evidence_families: EvidenceFamily[];
    enriches?: string;
    anchors?: string[];
  };
  record_proposal_instruction: {
    proposal: Ref;
    verdict: "new_graph_type" | "enrichment_of_existing" | "duplicate" | "insufficient";
    summary: string;
    enrichment_target?: string;
    suggested_ontology?: string;
    /** The earlier instruction of the same proposal this one replaces; required once the proposal has a current instruction. */
    supersedes?: Ref;
  };
  decide_proposal: {
    proposal: Ref;
    outcome: "approved" | "rejected" | "converted_to_enrichment";
    rationale: string;
    /** `principal` and `principals` together name the principals committed; each must exist and may deposit `evidence_families`. */
    commitment?: {
      producer: string;
      team: string;
      principal?: string;
      principals?: string[];
      evidence_families: EvidenceFamily[];
    };
  };
}

export interface ToolOutputs {
  describe_contract: ContractDescription;
  whoami: { principal: PrincipalView };
  get_catalog: {
    ontologies: OntologySummary[];
    relation_classes: RelationClass[];
    evidence_families: EvidenceFamily[];
    anchor_types: AnchorType[];
    statuses: Status[];
    confidence_levels: Confidence[];
  };
  get_ontology: { ref: string; sha256: string; status: "published" | "deprecated"; document?: unknown; yaml?: string };
  list_graphs: Page<GraphView> & ReadMeta;
  get_graph: GraphView & { recent_submissions: SubmissionSummary[] } & ReadMeta;
  find_anchors: Page<ElementView> & ReadMeta;
  anchor_neighbourhood: {
    anchor: ElementView;
    graphs_in_scope: GraphView[];
    anchored: { graph_id: string; type: string; count: number }[];
    links: Page<NeighbourLink>;
  } & ReadMeta;
  traverse: Traversal & ReadMeta;
  find_elements: Page<ElementView> & ReadMeta;
  get_element: ElementView & {
    links_summary?: { class: RelationClass; direction: "in" | "out"; graph_id: string; count: number }[];
  } & ReadMeta;
  get_evidence: EvidenceResult & ReadMeta;
  get_history: Page<HistoryEntry> & ReadMeta;
  list_gaps: {
    items: Page<ElementView>;
    counts: { by_status: Partial<Record<Status, number>>; by_gap_reason: Partial<Record<GapReason, number>> };
  } & ReadMeta;
  get_completeness: { graph_id: string; results: CompletenessResult[] } & ReadMeta;
  search_existing: Page<ExistingElement> & ReadMeta;
  list_submissions: Page<SubmissionSummary>;
  get_submission: SubmissionSummary & { diff: GraphDiff | null };
  get_submission_diff: Page<
    Impact | ValidationError | ValidationWarning | ProbableDuplicate | AtypicalEndpoint | RetiredRow | StatusTransitionRow
  >;
  list_notifications: Page<Notification>;
  validate_delta: ValidationReport;
  submit: SubmissionSummary & { diff: GraphDiff | null };
  submission_open: {
    submission_id: string;
    limits: { append_items: number; append_bytes: number; submission_items: number };
  };
  submission_append: AppendResult;
  submission_close: SubmissionSummary;
  withdraw_submission: SubmissionSummary;
  review_submission: SubmissionSummary;
  propose: { proposal_id: string; proposal_key: string; submission_id: string; draft_issues: string[] };
  record_proposal_instruction: { instruction_id: string; submission_id: string };
  decide_proposal: { decision_id: string; submission_id: string; next_step: string };
}

export type ToolName = keyof ToolInputs;
```

`server/src/contract/index.ts`:

```ts
// Public entry of the shared contract: `import type { DeltaItem } from "@kanopai/server/contract"`.
export * from "./types.ts";
export * from "./vocabulary.ts";
```

### 11.2 Modules

Merge order (dependencies first): M1, M2, M3, M4, M5, M6, M7. Each module writes only inside its path plus its `shared_files` (`MODULES.json`). Imports between modules go through the module's `index.ts` only.

| Id | Name | Path | Depends on | Owns |
|---|---|---|---|---|
| M1 | core | `server/src/core/` | contract | ids, canonical hashing, meta-ontology engine (section 4), principals and rights (6.2), errors |
| M2 | ontology | `server/src/ontology/` | M1 | YAML grammar and loader, catalog, item and header validation, endpoint checks, hashes, completeness (3, 5.4) |
| M3 | store | `server/src/store/`, `server/test/neo4j/` | M1 | drivers, schema (2.3), reader user, rows, apply writes, instruction lookups, submission records, test harness |
| M4 | submission | `server/src/submission/`, `server/test/catalog/`, `server/test/scale/` | M1, M2, M3 | staging, instruction, diff, review, apply, queue, resume, governance, catalog sync, seed (5) |
| M5 | read | `server/src/read/`, `docs/READ-LAYER.md` | M1, M2, M3 | bounded reads (6.4 except submissions), views, cursors, read-layer documentation (7) |
| M6 | mcp and cli | `server/src/mcp/`, `server/src/cli/`, `server/src/main.ts` | M1 to M5 | HTTP, auth, the 32 tools, describe_contract, startup, CLI, export/import, doctor (6, 9, 10.1) |
| M7 | producer, compose, smoke | `producers/codegraph/`, `compose/`, `README.md` | the contract in code; M6 at run time (MCP), hence merged last | CodeGraph adapter (8), containers and compose (10), smoke test (12.4), README |

The interfaces below are verbatim; they were type-checked together with TypeScript 5.9.3 under the `tsconfig.json` of section 1, with the producer importing `@kanopai/server/contract` through the package `exports`.

#### M1 core — `server/src/core/index.ts`

```ts
// M1 core: ids and hashing, meta-ontology engine, principals and rights, errors. Pure: no I/O except loadPrincipals.
import type {
  AnchorType,
  Arbitration,
  Confidence,
  ErrorCode,
  EventKind,
  EvidenceFamily,
  EvidenceSpec,
  Explanation,
  GapReason,
  LinkState,
  LinkStateCause,
  Principal,
  Ref,
  RelationClass,
  Role,
  Status,
  ToolError,
} from "../contract/index.ts";

// canonical.ts
/** JSON with object keys sorted, no whitespace, undefined dropped, arrays kept in order; throws on NaN, Infinity, cycles. */
export declare function canonicalJson(value: unknown): string;
export declare function sha256Hex(text: string): string;
/** sha256Hex(canonicalJson(value)).slice(0, hexChars), hexChars defaults to 24. */
export declare function stableHash(value: unknown, hexChars?: number): string;

// ids.ts
/** "n-" + first 24 hex of sha256(graphId + "\u0000" + key). */
export declare function nodeId(graphId: string, key: string): string;
/** "l-" + cls + "-" + first 24 hex of sha256(graphId + "\u0000" + key). */
export declare function linkId(graphId: string, cls: RelationClass, key: string): string;
/** nodeId("anchors", anchorId). */
export declare function anchorNodeId(anchorId: string): string;
export declare function isNodeId(id: string): boolean;
export declare function classOfLinkId(id: string): RelationClass | null;
/** "application:pilot" -> { type: "application", slug: "pilot" }; null when malformed. */
export declare function parseAnchorId(anchorId: string): { type: AnchorType; slug: string } | null;
/** Key for the same graph, "<graph>::<key>" for another graph, "@<anchor id>" for an anchor, "#<id>" for an id. */
export declare function canonRef(ref: Ref, submissionGraph: string): string;
/** `<type>(<canon(source)>-><canon(target)>)` (section 5.1). */
export declare function defaultLinkKey(type: string, source: Ref, target: Ref, submissionGraph: string): string;
/** Kernel id of a ref; a link ref by key needs link_type, whose class is given by linkClassOf. Throws KanopaiError INVALID_ARGUMENT. */
export declare function refToId(
  ref: Ref,
  submissionGraph: string,
  linkClassOf: (graphId: string, linkType: string) => RelationClass,
): string;
/** "e-" + 24 hex: shared evidence by (submission, catalog key); inline evidence by (holder id, canonical spec). */
export declare function evidenceId(scope: { submissionId: string; ref: string } | { holderId: string; spec: EvidenceSpec }): string;
/** "v-" + 24 hex of (submission, element, kind, discriminator). */
export declare function eventId(submissionId: string, elementId: string, kind: EventKind, discriminator?: string): string;
/** "s-YYYYMMDDTHHMMSSZ-<16 hex>", sortable by creation time. */
export declare function newSubmissionId(now?: Date): string;
/** "<prefix>:YYYYMMDDTHHMMSSZ-<16 hex>". */
export declare function newGovernanceKey(prefix: "proposal" | "instruction" | "decision" | "commitment", now?: Date): string;

// meta.ts (section 4)
export type Resolution = "resolved" | "unresolved" | "not_applicable";
export declare function rank(c: Confidence): 0 | 1 | 2;
export declare function minConfidence(a: Confidence, b: Confidence): Confidence;
export declare function maxConfidence(a: Confidence, b: Confidence): Confidence;
export declare function downOne(c: Confidence): Confidence;
export declare function effectiveFamily(e: {
  declared: EvidenceFamily;
  allowed: boolean;
  resolvable: boolean;
  resolution: Resolution;
}): EvidenceFamily;
export interface EvidenceFact {
  family: EvidenceFamily;
  polarity: "supports" | "contradicts";
  overruled: boolean;
  /** Needed to record an arbitration (arbitrationOf); a fact without an id never arbitrates. */
  id?: string;
  /** The evidence lists evidence it overrules (honoured for an effective human family only, 4.6). */
  overrules?: boolean;
  principal?: string;
  at?: string;
}
/** Strongest effective supporting family by FAMILY_CAP among non-overruled supporting facts; ties by EVIDENCE_FAMILIES order. */
export declare function supportFamily(evidence: readonly EvidenceFact[]): EvidenceFamily | null;
export declare function hasContraryEvidence(evidence: readonly EvidenceFact[]): boolean;
/** The settling human arbitration (4.6): the last non-overruled human evidence that contradicts or overrules; null when none or when humans disagree. */
export declare function arbitrationOf(evidence: readonly EvidenceFact[]): Arbitration | null;
/** Stored record of an arbitration: arbitrated, arbitrated_by, arbitrated_at, arbitration_evidence_id, arbitration_polarity (null without one). */
export declare function arbitrationProps(a: Arbitration | null): Record<string, string | true | null>;
/** Inverse of arbitrationProps. */
export declare function storedArbitration(p: Readonly<Record<string, unknown>>): Arbitration | null;
export interface StateInput {
  kind: "node" | "link";
  support_family: EvidenceFamily | null;
  contrary_evidence: boolean;
  contradicted_by_link: boolean;
  declared_gap: boolean;
  gap_reason?: GapReason | null;
  /** Links only: worst of source_state and target_state. */
  link_state?: LinkState;
  /** Nodes only: endpoint of an active link of its own graph whose link_state is not intact. */
  fragile: boolean;
  partial_floor: boolean;
  was_confirmed: boolean;
  /** arbitrationOf over the element's evidence; absent means none. */
  arbitration?: Arbitration | null;
}
export interface DerivedState {
  confidence: Confidence;
  status: Status;
  was_confirmed: boolean;
  contradicted: boolean;
  /** The input's arbitration, so it is stored with the state it settles. */
  arbitration: Arbitration | null;
  explanation: Explanation;
}
export declare function computeConfidence(i: StateInput): { confidence: Confidence; caps: Explanation["caps"] };
export declare function deriveStatus(i: StateInput, confidence: Confidence): { status: Status; status_rule: string };
export declare function deriveState(i: StateInput): DerivedState;
export declare function explain(i: StateInput & { confidence: Confidence; status: Status }): Explanation;
export declare function worstLinkState(a: LinkState, b: LinkState): LinkState;
export declare function endpointStateAfter(i: {
  retired: boolean;
  revived: boolean;
  form_changed: boolean;
  derivation: "declared" | "fallback" | null;
}): { state: LinkState; cause: LinkStateCause };
/** The fixed next_step sentences of section 4.4, by case id. */
export declare const NEXT_STEPS: Readonly<Record<string, string>>;

// principals.ts (section 6.2)
export interface PrincipalRegistry {
  authenticate(bearer: string | undefined): Principal | null;
  get(id: string): Principal | undefined;
  all(): readonly Principal[];
}
export declare function parsePrincipals(yamlText: string, env: Readonly<Record<string, string | undefined>>): PrincipalRegistry;
export declare function loadPrincipals(file: string, env: Readonly<Record<string, string | undefined>>): PrincipalRegistry;
/** Built-in principal "kanopai" (kind tool, team platform, role steward, families [tool]); never authenticatable. */
export declare const SYSTEM_PRINCIPAL: Principal;
/** "*" matches any run of characters; no other wildcard. */
export declare function globMatch(pattern: string, value: string): boolean;
export declare function canWriteGraph(
  p: Principal,
  graph: { id: string; scope: readonly string[] },
  touchedAnchors: readonly string[],
): boolean;
export declare function canReview(p: Principal, graph: { id: string; owner: string }): boolean;
export declare function hasRole(p: Principal, role: Role): boolean;
export declare function familyAllowed(p: Pick<Principal, "evidence_families">, f: EvidenceFamily): boolean;
export declare function mayActFor(p: Principal, onBehalfOf: { person?: string; team?: string } | undefined): boolean;

// errors.ts
export declare class KanopaiError extends Error {
  readonly code: ErrorCode;
  readonly hint: string;
  readonly details: unknown;
  constructor(code: ErrorCode, message: string, hint?: string, details?: unknown);
}
export declare function isKanopaiError(e: unknown): e is KanopaiError;
/** KanopaiError -> its fields (hint defaults to DEFAULT_HINTS[code]); anything else -> INTERNAL. */
export declare function toToolError(e: unknown): ToolError;
```

#### M2 ontology — `server/src/ontology/index.ts`

```ts
// M2 ontology: YAML grammar and loader, catalog, item validation, hashes, completeness.
import type {
  AnchorType,
  AttrValue,
  CompletenessKind,
  CompletenessResult,
  DeltaItem,
  EvidenceFamily,
  EvidenceSpec,
  Principal,
  RelationClass,
  SubmissionHeader,
  UpsertLinkItem,
  UpsertNodeItem,
  ValidationError,
  ValidationWarning,
} from "../contract/index.ts";

export type AttributeType = "string" | "text" | "integer" | "number" | "boolean" | "date" | "enum" | "string[]" | "integer[]";
export interface AttributeDef {
  type: AttributeType;
  required: boolean;
  volatile: boolean;
  values?: string[];
  max_length?: number;
  description?: string;
}
export type EndpointSpec =
  | { scope: "same_graph"; types: ReadonlySet<string> }
  | { scope: "any_graph"; ontology: string; types: ReadonlySet<string> | "*" };
export interface NodeTypeDef {
  name: string;
  description: string;
  natural_key: { template: string; example: string; pattern?: string };
  label_attribute?: string;
  anchor: "inherit" | "required" | "optional" | "self";
  anchor_types: AnchorType[];
  gap: "never" | "allowed" | "always";
  resolves_evidence: EvidenceFamily[];
  writers: string[];
  duplicate_check: boolean;
  form: string[];
  fallback_keys: string[][];
  locator: string[];
  attributes: Record<string, AttributeDef>;
  builtin: boolean;
}
export interface LinkTypeDef {
  name: string;
  description: string;
  class: RelationClass;
  source: EndpointSpec[];
  target: EndpointSpec[];
  gap: "never" | "allowed" | "always";
  /** Expanded "source->target" type pairs; empty means every shape is typical. */
  typical: ReadonlySet<string>;
  writers: string[];
  locator: string[];
  attributes: Record<string, AttributeDef>;
}
export interface ConstraintDef {
  id: string;
  kind: CompletenessKind;
  description: string;
  /** Groups expanded. */
  node_types: string[];
  link_types: string[];
  class?: RelationClass;
  direction?: "out" | "in" | "any";
  anchor_type?: AnchorType;
  attribute?: string;
}
export interface GraphRules {
  scope_anchor_types: AnchorType[];
  cardinality: "single" | "one_per_scope" | "many_per_scope" | "many";
  id_pattern: string;
  default_owner: "submitter_team" | "role:steward";
  always_review: boolean;
  replace: "graph" | "anchors" | "none";
}
export interface Ontology {
  name: string;
  version: string;
  /** "<name>@<version>". */
  ref: string;
  status: "published" | "deprecated";
  description: string;
  proposal: string | null;
  graph: GraphRules;
  type_groups: Record<string, string[]>;
  node_types: Record<string, NodeTypeDef>;
  link_types: Record<string, LinkTypeDef>;
  constraints: ConstraintDef[];
  file: string;
  source: string;
  sha256: string;
  /** The expanded document (merge keys resolved, x- keys dropped), served by get_ontology. */
  expanded: unknown;
}
export interface Catalog {
  list(): readonly Ontology[];
  /** Latest published version when version is omitted; throws KanopaiError NOT_FOUND. */
  get(name: string, version?: string): Ontology;
  has(name: string, version?: string): boolean;
  /** "technical@1.0.0" -> { name, version }; throws KanopaiError INVALID_ARGUMENT. */
  parseRef(ref: string): { name: string; version: string };
  isResolvable(f: EvidenceFamily): boolean;
  typeResolves(ontology: string, nodeType: string, f: EvidenceFamily): boolean;
  expandedYaml(name: string, version: string): string;
}
export declare class CatalogError extends Error {
  readonly issues: { file: string; path: string; message: string }[];
  constructor(issues: { file: string; path: string; message: string }[]);
}
/** Loads every catalog/<name>/<version>.yaml, checks cross-ontology references, injects unresolved_anchor. */
export declare function loadCatalog(dir: string): Catalog;
/** For tests and fixture catalogs (server/test/catalog). */
export declare function catalogFromFiles(files: readonly { file: string; text: string }[]): Catalog;
export declare function parseOntology(yamlText: string, file: string): Ontology;
/** Issues of a draft ontology YAML, checked against the catalog (used by propose). */
export declare function checkDraft(yamlText: string, catalog: Catalog): string[];
export declare const UNRESOLVED_ANCHOR_TYPE: NodeTypeDef;
export declare function graphIdFor(o: Ontology, scope: readonly string[]): string;
/** Throws KanopaiError VALIDATION_FAILED for an unknown link type. */
export declare function linkClass(o: Ontology, linkType: string): RelationClass;
export interface ItemContext {
  ontology: Ontology;
  catalog: Catalog;
  graphId: string;
  seq: number | null;
  index: number | null;
  evidenceCatalog: Readonly<Record<string, EvidenceSpec>>;
  principal: Principal;
  /** True when the principal has role importer and the header has imported_from. */
  importing: boolean;
}
/** Header checks that need no database: ontology exists, replace allowed, catalog targets are URIs, graph id syntax. */
export declare function validateHeader(h: SubmissionHeader, catalog: Catalog, principal: Principal): ValidationError[];
/** Local item checks of section 3.1 and 5.2 (no database). */
export declare function validateItem(item: DeltaItem, ctx: ItemContext): { errors: ValidationError[]; warnings: ValidationWarning[] };
export declare function checkEndpoint(
  o: Ontology,
  linkType: string,
  end: "source" | "target",
  endpoint: { graph_id: string; ontology: string; type: string; anchor_type?: string | null },
  submittingGraph: string,
): ValidationError | null;
export declare function endpointShape(o: Ontology, linkType: string, sourceType: string, targetType: string): { shape: string; typical: boolean };
export declare function labelOf(o: Ontology, item: UpsertNodeItem | UpsertLinkItem): string;
/** NFKC, lower case, trimmed, single spaces. */
export declare function labelKey(label: string): string;
export declare function formHash(
  o: Ontology,
  kind: "node" | "link",
  type: string,
  attributes: Readonly<Record<string, AttrValue>>,
  anchorRef?: string | null,
): string;
export declare function contentHash(item: UpsertNodeItem | UpsertLinkItem, endpoints?: { source_id: string; target_id: string }): string;
/** One hash per declared fallback key, in order; "" when one of its attributes is absent. */
export declare function fallbackKeyHashes(o: Ontology, type: string, attributes: Readonly<Record<string, AttrValue>>): string[];
export declare function volatileAttributes(o: Ontology, kind: "node" | "link", type: string): ReadonlySet<string>;
export declare function locatorOf(
  o: Ontology,
  kind: "node" | "link",
  type: string,
  attributes: Readonly<Record<string, unknown>>,
): Record<string, AttrValue>;
/** Did-you-mean: the closest known name within Damerau-Levenshtein distance 2, else null. */
export declare function suggestAttribute(name: string, known: readonly string[]): string | null;
/** Ids among nodeIds that satisfy the constraint through existing active links. */
export type CompletenessProbe = (constraint: ConstraintDef, nodeIds: readonly string[]) => Promise<Set<string>>;
export declare class CompletenessEvaluator {
  constructor(o: Ontology, graphId: string, fullReplace: boolean);
  observeNode(id: string, item: UpsertNodeItem): void;
  observeLink(id: string, item: UpsertLinkItem, endpoints: { source_id: string; target_id: string; target_status: string | null }): void;
  observeRetired(id: string): void;
  finish(probe: CompletenessProbe, sampleLimit: number): Promise<CompletenessResult[]>;
}
/** Cypher (parameter $graphId, $sampleLimit) counting and sampling the violations of a constraint on the live graph, with USING INDEX SEEK hints on node_graph_type and link_graph_type_<class> and unlabelled link endpoints (2.3). */
export declare function completenessCypher(
  c: ConstraintDef,
  graphId: string,
  sampleLimit: number,
): { count: string; sample: string; params: Record<string, unknown> };
```

#### M3 store — `server/src/store/index.ts` and `server/test/neo4j/harness.ts`

```ts
// M3 store: Neo4j drivers, schema, reader user, row types, apply writes, instruction lookups, submission records.
import type { Driver, ManagedTransaction } from "neo4j-driver";
import type {
  EvidenceFamily,
  GraphCounts,
  LinkState,
  Perimeter,
  PrincipalKind,
  ProbableDuplicate,
  RelationClass,
  ReviewReason,
  Status,
  SubmissionStatus,
  SubmissionSummary,
} from "../contract/index.ts";

export interface StoreConfig {
  uri: string;
  user: string;
  password: string;
  readerUser: string;
  readerPassword: string;
  database?: string;
  /** Default 60 attempts, 2000 ms apart. */
  connectRetries?: number;
  retryDelayMs?: number;
}
export interface Store {
  readonly writer: Driver;
  readonly reader: Driver;
  readonly database: string;
  close(): Promise<void>;
}
/** Connects both drivers (the reader driver only after ensureReaderUser has run once, lazily). */
export declare function connect(c: StoreConfig): Promise<Store>;
export interface SchemaReport {
  constraints: string[];
  indexes: string[];
}
/** Section 2.3, idempotent, then db.awaitIndexes(300). */
export declare function ensureSchema(s: Store): Promise<SchemaReport>;
export declare function ensureReaderUser(s: Store, user: string, password: string): Promise<"created" | "exists">;
export declare function ensureHub(s: Store): Promise<void>;
export declare function hubSeq(s: Store): Promise<number>;
/** Writer driver, READ access mode: the kernel's own lookups. */
export declare function readKernel<T>(s: Store, work: (tx: ManagedTransaction) => Promise<T>): Promise<T>;
/** Reader driver (kanopai_reader), READ access mode: every MCP read. */
export declare function readLayer<T>(s: Store, work: (tx: ManagedTransaction) => Promise<T>): Promise<T>;
export declare function writeTx<T>(s: Store, work: (tx: ManagedTransaction) => Promise<T>): Promise<T>;
/** Runs one query and returns plain records (neo4j Integer -> number, temporal -> ISO string). */
export declare function runRead(
  s: Store,
  mode: "kernel" | "layer",
  query: string,
  params?: Record<string, unknown>,
): Promise<Record<string, unknown>[]>;
/** Converts driver values recursively: Integer -> number, temporal -> ISO string, Node/Relationship -> properties. */
export declare function toPlain(value: unknown): unknown;

// Rows written by apply: property maps of section 2.2.
export interface NodeRow {
  id: string;
  anchor: boolean;
  props: Record<string, unknown>;
}
export interface LinkRow {
  id: string;
  source_id: string;
  target_id: string;
  props: Record<string, unknown>;
}
export interface EvidenceRow {
  id: string;
  props: Record<string, unknown>;
}
export interface EventRow {
  id: string;
  props: Record<string, unknown>;
}
export interface SetRow {
  id: string;
  set: Record<string, unknown>;
}
export interface EvidenceUpdateRow {
  id: string;
  family: EvidenceFamily;
  resolution: "resolved" | "unresolved" | "not_applicable";
  overruled_by?: string | null;
}
export interface GraphRecord {
  id: string;
  name: string;
  ontology: string;
  ontology_version: string;
  owner: string;
  contributors: string[];
  scope: string[];
  perimeter: Perimeter | null;
  coverage: "complete" | "partial";
  version: number;
  version_at: string | null;
  created_at: string;
  created_in_submission: string;
  state: "active" | "applying";
  applying_submission: string | null;
  last_replace_submission: string | null;
  last_replace_at: string | null;
  counts: GraphCounts;
}
export interface SubmissionRecord {
  id: string;
  graph_id: string;
  status: SubmissionStatus;
  principal: string;
  principal_kind: PrincipalKind;
  team: string;
  on_behalf_of_person: string | null;
  on_behalf_of_team: string | null;
  tool: string | null;
  tool_version: string | null;
  tool_run_id: string | null;
  title: string;
  ontology: string;
  ontology_version: string;
  replace_mode: "graph" | "anchors" | "none";
  replace_scope: string[];
  creates_graph: boolean;
  expected_base_version: number | null;
  base_version: number | null;
  imported_from: string | null;
  created_at: string;
  closed_at: string | null;
  instructed_at: string | null;
  instructed_at_seq: number | null;
  review_required: boolean | null;
  review_reasons: ReviewReason[];
  review_mode: "auto" | "human" | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_comment: string | null;
  approved_diff_hash: string | null;
  applied_at: string | null;
  graph_version_after: number | null;
  item_count: number;
  error_count: number;
  warning_count: number;
  impacted_graphs: string[];
  shared_evidence_ids: string[];
  diff_json: string | null;
  diff_hash: string | null;
  reinstructed_count: number;
  apply_step: string | null;
  apply_offset: number | null;
  failure: string | null;
}
/** Every property of the element as plain values; class, endpoints for links. */
export interface StoredElement {
  id: string;
  kind: "node" | "link";
  class: RelationClass | null;
  source_id: string | null;
  target_id: string | null;
  props: Record<string, unknown>;
}
export interface NodeBrief {
  id: string;
  graph_id: string;
  ontology: string;
  type: string;
  natural_key: string;
  retired: boolean;
  status: Status;
  anchor_type: string | null;
}
export interface ForeignLink {
  id: string;
  class: RelationClass;
  graph_id: string;
  link_type: string;
  source_id: string;
  target_id: string;
  /** Which endpoint lies in the graph being replaced. */
  end_in_graph: "source" | "target" | "both";
  props: Record<string, unknown>;
}

// Instruction lookups (at most LIMITS.lookupBatch ids per call).
export declare function lookupElements(s: Store, ids: readonly string[]): Promise<Map<string, StoredElement>>;
export declare function lookupNodeBriefs(s: Store, ids: readonly string[]): Promise<Map<string, NodeBrief>>;
/** Active elements of the graph under the replace scope (section 5.1), streamed in constant memory. */
export declare function streamScopeIds(
  s: Store,
  graphId: string,
  scope: "graph" | readonly string[],
  graphScope: readonly string[],
): AsyncIterable<{ id: string; kind: "node" | "link"; natural_key: string; type: string; origin_principal: string }>;
/** Number of active links of other graphs that touch this graph (cross_graph indexes). */
export declare function countForeignLinks(s: Store, graphId: string): Promise<number>;
export declare function streamForeignLinks(s: Store, graphId: string): AsyncIterable<ForeignLink>;
export declare function findEvidenceTargeting(
  s: Store,
  elementIds: readonly string[],
): Promise<
  {
    evidence_id: string;
    target_element_id: string;
    holder_id: string;
    holder_graph_id: string;
    declared_family: EvidenceFamily;
    family: EvidenceFamily;
    resolution: "resolved" | "unresolved" | "not_applicable";
  }[]
>;
export declare function loadEvidenceFacts(
  s: Store,
  evidenceIds: readonly string[],
): Promise<Map<string, { family: EvidenceFamily; polarity: "supports" | "contradicts"; overruled: boolean }>>;
export declare function findProbableDuplicates(
  s: Store,
  rows: readonly {
    id: string;
    key: string;
    type: string;
    ontology: string;
    label: string;
    label_keys: string[];
    anchor_ref: string | null;
    scope_graphs: string[];
  }[],
): Promise<ProbableDuplicate[]>;
/** For each node, the active links of its own graph that touch it and are not intact or carry partial_floor. */
export declare function fragileFacts(
  s: Store,
  nodeIds: readonly string[],
): Promise<Map<string, { id: string; link_state: LinkState; partial_floor: boolean }[]>>;
/** For each node: is it an endpoint of an active, non-overruled CONTRADICTS link? */
export declare function contradictsFacts(s: Store, nodeIds: readonly string[]): Promise<Map<string, boolean>>;
export declare function graphsScopedOn(s: Store, anchorId: string): Promise<string[]>;
export declare function graphsWithScope(s: Store, ontology: string, scope: readonly string[]): Promise<string[]>;
export declare function getGraph(s: Store, id: string): Promise<GraphRecord | null>;
export declare function getGraphs(s: Store, ids: readonly string[]): Promise<Map<string, GraphRecord>>;

// Apply (section 5.8): every function taking a transaction writes at most LIMITS.writeBatch rows.
export interface ApplyProgress {
  submissionId: string;
  step: string;
  offset: number;
}
/** Runs write() and records progress on the Submission node in the same transaction. */
export declare function applyBatch(s: Store, progress: ApplyProgress, write: (tx: ManagedTransaction) => Promise<void>): Promise<void>;
export declare function startApply(tx: ManagedTransaction, graph: GraphRecord, submissionId: string): Promise<void>;
export declare function writeEvidence(tx: ManagedTransaction, rows: readonly EvidenceRow[]): Promise<void>;
export declare function writeNodes(tx: ManagedTransaction, rows: readonly NodeRow[]): Promise<void>;
export declare function writeLinks(tx: ManagedTransaction, cls: RelationClass, rows: readonly LinkRow[]): Promise<void>;
export declare function retireNodes(tx: ManagedTransaction, ids: readonly string[], submissionId: string, at: string): Promise<void>;
export declare function retireLinks(
  tx: ManagedTransaction,
  cls: RelationClass,
  ids: readonly string[],
  submissionId: string,
  at: string,
): Promise<void>;
export declare function setNodeProps(tx: ManagedTransaction, rows: readonly SetRow[]): Promise<void>;
export declare function setLinkProps(tx: ManagedTransaction, cls: RelationClass, rows: readonly SetRow[]): Promise<void>;
export declare function updateEvidence(tx: ManagedTransaction, rows: readonly EvidenceUpdateRow[]): Promise<void>;
export declare function writeEvents(tx: ManagedTransaction, rows: readonly EventRow[]): Promise<void>;
/** Index-backed recount of nodes, links, statuses, types, classes and gap reasons of a graph. */
export declare function recountGraph(s: Store, graphId: string): Promise<GraphCounts>;
/** Graph version + 1, state active, counts, hub seq + 1, submission applied; one transaction. */
export declare function finishApply(
  tx: ManagedTransaction,
  f: { graphId: string; graphSet: Record<string, unknown>; counts: GraphCounts; submissionId: string; at: string },
): Promise<{ version: number; seq: number }>;

// Submission records.
export declare function saveSubmission(s: Store, r: SubmissionRecord): Promise<void>;
export declare function patchSubmission(s: Store, id: string, set: Partial<SubmissionRecord>): Promise<void>;
export declare function getSubmission(s: Store, id: string): Promise<SubmissionRecord | null>;
export declare function listSubmissionRecords(
  s: Store,
  f: { graph_id?: string; impacting_graph?: string; status?: string; principal?: string; since?: string; after?: string; limit: number },
): Promise<SubmissionRecord[]>;
export declare function submissionsByStatus(s: Store, statuses: readonly SubmissionStatus[]): Promise<SubmissionRecord[]>;
/** Latest applied submission of the graph whose replace scope covers one of these anchors (or the whole graph). */
export declare function lastReplaceSubmission(s: Store, graphId: string, anchors: readonly string[]): Promise<SubmissionRecord | null>;
export declare function toSubmissionSummary(r: SubmissionRecord, queuePosition: number | null): SubmissionSummary;
```

```ts
// M3 integration-test harness. global-setup.ts (default export, Vitest globalSetup) starts or reuses Neo4j and
// provides { uri, user, password } under the key "neo4j"; tests call testStore() and resetDb().
import type { Store, StoreConfig } from "../../src/store/index.ts";
export declare const TEST_NEO4J_IMAGE: "docker.io/library/neo4j:5.26.30-community";
export declare function testStoreConfig(): StoreConfig;
/** connect + ensureSchema + ensureReaderUser + ensureHub, once per test file. */
export declare function testStore(): Promise<Store>;
/** Deletes every node and relationship in batches (CALL { ... } IN TRANSACTIONS), keeps the schema, re-creates _Hub. */
export declare function resetDb(s: Store): Promise<void>;
```

#### M4 submission — `server/src/submission/index.ts`

```ts
// M4 submission: staging, instruction, diff, review, apply, queue, resume, governance, catalog sync, seed.
import type {
  AppendResult,
  DeltaItem,
  DiffSection,
  GraphDiff,
  Page,
  Principal,
  ReviewReason,
  SubmissionHeader,
  SubmissionSummary,
  ToolInputs,
  ToolOutputs,
  ValidationReport,
} from "../contract/index.ts";
import type { PrincipalRegistry } from "../core/index.ts";
import type { Catalog } from "../ontology/index.ts";
import type { Store } from "../store/index.ts";

export interface SubmissionServiceDeps {
  store: Store;
  catalog: Catalog;
  principals: PrincipalRegistry;
  /** $KANOPAI_DATA; submissions live under <dataDir>/submissions/<id>/. */
  dataDir: string;
  now?: () => Date;
  /** Rows per apply transaction, default LIMITS.writeBatch. */
  writeBatch?: number;
  /** Ids per lookup query, default LIMITS.lookupBatch. */
  lookupBatch?: number;
  log?: (message: string, data?: Record<string, unknown>) => void;
}
export interface SubmissionService {
  open(p: Principal, h: SubmissionHeader): Promise<ToolOutputs["submission_open"]>;
  append(p: Principal, submissionId: string, seq: number, items: DeltaItem[]): Promise<AppendResult>;
  close(p: Principal, submissionId: string): Promise<SubmissionSummary>;
  /** open + append + close; waits for the instruction up to waitMs (default LIMITS.submitWaitMs). */
  submit(p: Principal, h: SubmissionHeader, items: DeltaItem[], waitMs?: number): Promise<ToolOutputs["submit"]>;
  validateDelta(p: Principal, h: SubmissionHeader, items: DeltaItem[]): Promise<ValidationReport>;
  get(submissionId: string): Promise<ToolOutputs["get_submission"]>;
  list(f: ToolInputs["list_submissions"], caller: Principal): Promise<Page<SubmissionSummary>>;
  diffSection(submissionId: string, section: DiffSection, cursor?: string, limit?: number): Promise<ToolOutputs["get_submission_diff"]>;
  review(p: Principal, submissionId: string, decision: "approve" | "reject", comment: string, diffHash?: string): Promise<SubmissionSummary>;
  withdraw(p: Principal, submissionId: string): Promise<SubmissionSummary>;
  propose(p: Principal, i: ToolInputs["propose"]): Promise<ToolOutputs["propose"]>;
  recordInstruction(p: Principal, i: ToolInputs["record_proposal_instruction"]): Promise<ToolOutputs["record_proposal_instruction"]>;
  decideProposal(p: Principal, i: ToolInputs["decide_proposal"]): Promise<ToolOutputs["decide_proposal"]>;
  /** Startup: one ontology_release per loaded catalog file whose sha256 is not recorded yet (section 5.11). */
  syncCatalog(): Promise<{ submitted: number }>;
  /** Dev seed (section 5.11): submits the missing anchors of the file and approves as the same steward. */
  seed(file: string, principalId: string): Promise<{ submission_id: string | null; anchors: number }>;
  /** Startup: re-instructs instructing submissions, resumes approved and applying ones. */
  resume(): Promise<void>;
  /** Resolves when the queue is empty (tests, CLI). */
  idle(): Promise<void>;
  queueLength(): number;
}
export declare function createSubmissionService(d: SubmissionServiceDeps): SubmissionService;
/** The auto-approval rule of section 5.6, pure. */
export declare function computeReview(i: {
  validation_errors: number;
  always_review: boolean;
  unknown_anchors: number;
  breaks_elsewhere: number;
  introduced_contradictions: number;
  removes_other_contributors: number;
  ontology_version_change: boolean;
}): { required: boolean; reasons: ReviewReason[] };
/** sha256 of the canonical diff without submission_id, instructed_at_seq and review (section 5.5). */
export declare function diffHash(d: GraphDiff): string;
```

#### M5 read — `server/src/read/index.ts`

```ts
// M5 read: every bounded read operation of section 6.4 except the submission reads (M4), on the reader driver.
import type { ElementView, Principal, ToolInputs, ToolOutputs } from "../contract/index.ts";
import type { Catalog } from "../ontology/index.ts";
import type { Store, StoredElement } from "../store/index.ts";

export interface ReadApi {
  catalog(): ToolOutputs["get_catalog"];
  ontology(i: ToolInputs["get_ontology"]): ToolOutputs["get_ontology"];
  listGraphs(i: ToolInputs["list_graphs"]): Promise<ToolOutputs["list_graphs"]>;
  getGraph(i: ToolInputs["get_graph"]): Promise<ToolOutputs["get_graph"]>;
  findAnchors(i: ToolInputs["find_anchors"]): Promise<ToolOutputs["find_anchors"]>;
  anchorNeighbourhood(i: ToolInputs["anchor_neighbourhood"]): Promise<ToolOutputs["anchor_neighbourhood"]>;
  traverse(i: ToolInputs["traverse"]): Promise<ToolOutputs["traverse"]>;
  findElements(i: ToolInputs["find_elements"]): Promise<ToolOutputs["find_elements"]>;
  getElement(i: ToolInputs["get_element"]): Promise<ToolOutputs["get_element"]>;
  getEvidence(i: ToolInputs["get_evidence"]): Promise<ToolOutputs["get_evidence"]>;
  getHistory(i: ToolInputs["get_history"]): Promise<ToolOutputs["get_history"]>;
  listGaps(i: ToolInputs["list_gaps"]): Promise<ToolOutputs["list_gaps"]>;
  completeness(i: ToolInputs["get_completeness"]): Promise<ToolOutputs["get_completeness"]>;
  searchExisting(i: ToolInputs["search_existing"]): Promise<ToolOutputs["search_existing"]>;
  listNotifications(i: ToolInputs["list_notifications"], caller: Principal): Promise<ToolOutputs["list_notifications"]>;
}
export declare function createReadApi(d: { store: Store; catalog: Catalog }): ReadApi;
/** Builds the view of a stored element (explanation from core.explain, attributes = non-reserved properties). */
export declare function toElementView(
  e: StoredElement,
  catalog: Catalog,
  endpoints?: { source?: StoredElement; target?: StoredElement },
): ElementView;
/** Opaque keyset cursors: base64url of JSON. */
export declare function encodeCursor(value: unknown): string;
export declare function decodeCursor<T>(cursor: string | undefined): T | null;
```

#### M6 mcp and cli — `server/src/mcp/index.ts`

```ts
// M6 mcp and cli: HTTP server, auth, the 32 tools, describe_contract, startup, CLI, export/import, doctor.
import type { Server } from "node:http";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ContractDescription, Principal, SubmissionSummary, ToolName } from "../contract/index.ts";
import type { PrincipalRegistry } from "../core/index.ts";
import type { Catalog } from "../ontology/index.ts";
import type { ReadApi } from "../read/index.ts";
import type { Store, StoreConfig } from "../store/index.ts";
import type { SubmissionService } from "../submission/index.ts";

export interface ServerConfig {
  port: number;
  instance: string;
  readLayerUrl: string;
  readerUser: string;
  version: string;
  catalogDir: string;
  dataDir: string;
  principalsFile: string;
  seedFile: string | null;
  seedPrincipal: string | null;
  store: StoreConfig;
}
export interface AppContext {
  store: Store;
  catalog: Catalog;
  principals: PrincipalRegistry;
  read: ReadApi;
  submissions: SubmissionService;
  config: ServerConfig;
}
/** Exactly the 32 tools of sections 6.4 and 6.5, in that order. */
export declare const TOOL_NAMES: readonly ToolName[];
export declare function loadServerConfig(env: Readonly<Record<string, string | undefined>>): ServerConfig;
export declare function describeContract(cfg: Pick<ServerConfig, "readLayerUrl" | "readerUser">): ContractDescription;
export declare function buildMcpServer(ctx: AppContext, principal: Principal): McpServer;
export declare function createHttpServer(ctx: AppContext): Server;
/** Startup sequence of section 10.1; resolves with the listening server. */
export declare function serve(cfg: ServerConfig): Promise<{ server: Server; ctx: AppContext; stop(): Promise<void> }>;
export declare function exportGraphs(
  d: { store: Store; catalog: Catalog; instance: string },
  selection: { graphs?: readonly string[]; anchor?: string },
  outFile: string,
): Promise<{ graphs: number; items: number }>;
export declare function importFile(
  file: string,
  target: { url: string; apiKey: string },
  opts: { dryRun: boolean; acceptLinkStateLoss?: boolean; log?: (m: string) => void },
): Promise<SubmissionSummary[]>;
export declare function doctor(store: Store): Promise<{ ok: boolean; findings: string[] }>;
/** CLI entry (server/src/cli/main.ts calls it): serve | schema | doctor | export | import | hash-key. Returns the exit code. */
export declare function runCli(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number>;
```

#### M7 producer — `producers/codegraph/src/index.ts`

```ts
// M7 producer: CodeGraph adapter (section 8), MCP client, smoke test (section 12.4).
import type { DeltaItem, GapDeclaration, SubmissionHeader, SubmissionSummary, ToolInputs, ToolName, ToolOutputs } from "@kanopai/server/contract";

export interface AdapterConfig {
  app: string;
  repo: string;
  codebase: string;
  workdir: string;
  mcpUrl: string;
  apiKey: string;
  reuseIndex: boolean;
  lowConfidenceThreshold: number;
  chunkSize: number;
  onBehalfOf: string | null;
  anchorWaitSeconds: number;
  submissionTimeoutSeconds: number;
  pollSeconds: number;
}
export declare function configFromEnv(env: Readonly<Record<string, string | undefined>>): AdapterConfig;
export declare const SUPPORTED: { readonly version: "1.6.2"; readonly schema: 11; readonly extraction: "27" };
/** rsync of codebase into workdir/<app>, excluding .codegraph and .git; returns the number of paths it changed. */
export declare function prepareWorkdir(c: AdapterConfig): Promise<number>;
/**
 * codegraph init -y or index -q with the environment of section 8.1; "reused" when REUSE_INDEX applies, "unchanged"
 * when copyChanges is 0 and the last complete index passes the checks (8.2 step 2).
 */
export declare function runCodegraph(c: AdapterConfig, copyChanges?: number): Promise<"indexed" | "reused" | "unchanged">;
export interface IndexMeta {
  version: string;
  schema: number;
  extraction: string;
  index_state: string;
  files_discovered: number;
  files_accounted: number;
  snapshot: string;
  coverage: "complete" | "partial";
  counts: { files: number; nodes: number; edges: number; unresolved: number };
}
export interface CodegraphIndex {
  readonly meta: IndexMeta;
  close(): void;
}
export declare class UnsupportedIndexError extends Error {
  readonly found: { version: string | null; schema: number | null; extraction: string | null; index_state: string | null };
  constructor(message: string, found: UnsupportedIndexError["found"]);
}
/** Creates the scratch database, attaches the index read-only, checks SUPPORTED, builds the key tables of section 8.3. */
export declare function openIndex(dbPath: string, scratchPath: string): CodegraphIndex;
export declare function buildHeader(idx: CodegraphIndex, c: AdapterConfig): SubmissionHeader;
/** File nodes, symbol nodes, gap nodes, links, gap links (section 8.4), streamed. */
export declare function items(idx: CodegraphIndex, c: AdapterConfig): Generator<DeltaItem>;
export declare function unresolvedKey(referenceName: string): string;
export declare function edgeEvidenceRef(strongOccurrences: number): "run" | "run_weak";
export declare function fileGap(errorsJson: string | null): GapDeclaration | undefined;
export interface McpCallClient {
  call<N extends ToolName>(tool: N, args: ToolInputs[N]): Promise<ToolOutputs[N]>;
  close(): Promise<void>;
}
/** SDK Client + StreamableHTTPClientTransport with Authorization: Bearer; throws on isError with the ToolError. */
export declare function createClient(url: string, apiKey: string): Promise<McpCallClient>;
export declare function submitStream(
  client: McpCallClient,
  header: SubmissionHeader,
  stream: Iterable<DeltaItem>,
  chunkSize: number,
  log: (m: string) => void,
): Promise<SubmissionSummary>;
export declare function waitForSubmission(
  client: McpCallClient,
  submissionId: string,
  timeoutSeconds: number,
  pollSeconds: number,
): Promise<ToolOutputs["get_submission"]>;
/** CLI entry (src/main.ts): index | submit | run. Returns the exit code of section 8.2. */
export declare function runProducer(argv: readonly string[], env: Readonly<Record<string, string | undefined>>): Promise<number>;
export interface SmokeCheck {
  name: string;
  ok: boolean;
  detail: string;
}
export declare function runSmoke(opts: {
  mcpUrl: string;
  apiKey: string;
  boltUrl: string;
  boltUser: string;
  boltPassword: string;
  reindex: boolean;
  composeFile: string;
  out: string;
}): Promise<{ ok: boolean; checks: SmokeCheck[] }>;
```

---

## 12. Test strategy

### 12.1 Unit (`*.test.ts`, project `unit`)

No network, no Neo4j, under a minute in total. Every module ships unit tests for its pure parts: M1 (table tests for every row of 4.3 and 4.4, both caps, the priority order, one-level drop, `was_confirmed`, overruled evidence, `endpointStateAfter`, id determinism and prefixes, `canonicalJson` key order, glob rights, principals parsing; **100 % branch and line coverage of `meta.ts`**, checked by `pnpm test:coverage-meta`), M2 (the three catalog files load; every grammar rule has a failing fixture with the expected `path`; merge keys; strict vs free attributes; `possible_typo`; `unresolved_anchor` injection; endpoint scopes; hashes ignore what they must ignore; completeness on fixtures; technical coverage of CodeGraph 1.6.2 kinds), M4 (diff assembly, `computeReview` matrix, `diffHash` stability, re-instruction comparison, append idempotency and `CONFLICT`, with a fake store), M5 (cursor encoding, view building, explanation wiring), M6 (tool schemas, error mapping, auth, `describe_contract` completeness against the vocabulary), M7 (mapping on a small SQLite fixture built in the test with the 1.6.2 DDL of the tables the adapter reads: keys and ordinals, destructor names, long unresolved names, edge grouping, weak edges, gap reasons, file gaps, refusal of schema 9 or extraction 25).

### 12.2 Integration against a real Neo4j (`*.itest.ts`, project `integration`)

- `server/test/neo4j/global-setup.ts` (M3) uses `KANOPAI_TEST_NEO4J_URI` (with `KANOPAI_TEST_NEO4J_PASSWORD`) when set; otherwise it runs `podman run -d --rm --name kanopai-test-neo4j -p 17687:7687 -e NEO4J_AUTH=neo4j/kanopai-test-pw -e NEO4J_server_memory_heap_max__size=512m -e NEO4J_server_memory_pagecache_size=256m -e NEO4J_db_memory_transaction_total_max=300m docker.io/library/neo4j:5.26.30-community` (reusing a running container of that name), waits for Bolt (at most 120 s), and provides the connection to tests with Vitest `provide`/`inject`. Teardown stops the container unless `KANOPAI_TEST_KEEP_NEO4J=1`.
- Files run sequentially (`fileParallelism: false`); each file calls `resetDb()` in `beforeAll` (Community has one user database).
- When podman is not available and no URI is given, the run **fails** with an explicit message; integration tests are never skipped silently.
- Tests that need an ontology the catalog does not ship use fixture ontologies under `server/test/catalog/` (M4), loaded with `catalogFromFiles`; they never leak into `catalog/`.
- Query-plan tests (M5): every read query of section 6.4 is run under `EXPLAIN` on a seeded graph and must contain an index seek and no `AllNodesScan` or `NodeByLabelScan`; a keyset query (hint on an index ending with `id`, or on `(graph_id, natural_key)` for a natural-key page) must contain no `Top` or `Sort` (2.3). The test also checks that the filters of `find_elements` (`natural_key_prefix`, `file_path_prefix`, `attributes` on nodes and links), `exclude_link_types` of `traverse` and the `types` of `search_existing` are among the plans it checked.

### 12.3 The VISION 10 re-index scenario (M4 integration test, the acceptance test of the kernel)

Fixture ontology `server/test/catalog/fixture_functional/1.0.0.yaml`: node type `rule` (anchor `optional` on `application`), link type `implements_rule` (class `implements`, source `technical/@callable`, target `rule`). Steps:

1. Seed anchors `application:demo`, `repository:demo` (steward), submit `technical/demo` with methods `A::keep`, `A::rename_me` (line 10), `A::remove_me`, `B::move_me` in `b.cpp`, through `submit`: auto-approved.
2. Submit `functional/demo` (principal `agent`) with rules `R1..R4` and links `method -[implements_rule]-> rule` to the four methods, evidence `inference`: auto-approved; rules at `hypothesis`; add a `human` confirmation on R1 (steward): R1 `confirmed`.
3. Re-submit `technical/demo` with `replace_scope: "graph"`: `A::keep` unchanged (line shifted), `A::renamed` at line 10 (rename), no `A::remove_me`, `B::move_me` now in `c.cpp` (move).
4. Expect: `review.required` with reason `breaks_elsewhere`; `link_states_elsewhere = {examined: 4, intact: 1, derived: 2, orphaned: 1}`; after approval: the link to `A::keep` `intact` and R1 still `confirmed`; the links to the renamed and moved methods `derived` with `derived_to` pointing to the successors (causes `fallback_key_match`), their rules `to_confirm` at `hypothesis`; the link to the removed method `orphaned`, status `gap`; no node or relationship deleted (counts before and after); a `notification` with topic `impacted_by` for the owner of `functional/demo`; `get_history` of the derived link shows `link_state_changed`.
5. Re-submit the functional links re-targeted to the successors: the links are `intact` again and the rules return to their level.

Also in M4 integration: concurrency (two submissions on one graph, the second approved after the first applied is re-instructed, `STALE_DIFF` when its diff changed), anchors always reviewed, approval refused with unknown anchors, `invalid` on an unknown type, resume after a simulated crash in the middle of apply (the same end state as an uninterrupted run), evidence re-resolution when a cited symbol disappears and comes back, contradiction by contrary evidence and its arbitration.

### 12.4 End-to-end smoke test on pilot (`pnpm smoke`, M7)

`producers/codegraph/src/smoke.ts` against the running compose, configured by environment with these defaults: `KANOPAI_MCP_URL` (`http://localhost:3000/mcp`), `KANOPAI_API_KEY` (`dev-reader-key`), `KANOPAI_BOLT_URL` (`bolt://localhost:7687`), `KANOPAI_BOLT_USER` (`kanopai_reader`), `KANOPAI_BOLT_PASSWORD` (`kanopai-dev-reader`), `KANOPAI_SMOKE_REINDEX` (`0`; `1` runs step 12), `KANOPAI_COMPOSE_FILE` (`compose/podman-compose.yml`), `KANOPAI_SMOKE_OUT` (`docs/measurements/smoke-pilot.md`). Each check prints one line; any failure exits non-zero.

1. Wait (at most 30 min) for a submission of `technical/pilot` with status `applied` (`list_submissions`).
2. `get_catalog` lists `anchors`, `technical`, `governance`; `describe_contract` lists the ten relation classes.
3. `anchor_neighbourhood("application:pilot")`: `graphs_in_scope` contains `technical/pilot`; `links` contains `application_has_repository`.
4. `get_graph("technical/pilot")`: `counts.nodes` equals `totals.nodes.created` of the first applied submission's diff (163,387 on the design's measured index; 163,642 in the end-to-end run of `docs/measurements/smoke-pilot.md`, whose 1.6.2 index has 365,564 unresolved references and 255 more distinct unresolved names) and exceeds 100,000; `counts.by_gap_reason` has `external_dependency`, `unresolved_target` and `parse_failure`.
5. `find_elements(graph, type: "method", limit: 5)`: 5 items, `confidence = asserted`, `explanation.level_basis = tool`.
6. Pick the method with the most outgoing `DEPENDS_ON` links through the read layer (Bolt, reader account); `traverse(classes: [depends_on], direction: out, depth: 2)` returns at least one link, every link of class `depends_on`.
7. `list_gaps(graph, gap_reasons: ["unresolved_target"], limit: 20)`: non-empty; counts by reason present.
8. `get_evidence(method)`: a supporting evidence of family `tool`; `locator` has `file_path` and `start_line`.
9. `get_history(method)`: first entry `created`.
10. `get_completeness(graph)`: three results; `symbols_are_contained` has 0 violations.
11. `validate_delta` with one item of an unknown type: `valid = false`, error `unknown_type` with a hint.
12. Optional re-submission of the same index: `podman-compose -f <compose file> run --rm producer-codegraph` (the `submit` command re-reads the index kept in the volume); the new submission is `applied` with `review.mode = auto`, `totals.nodes.reaffirmed` equal to the node count, nothing created, updated or retired, and `breaks_elsewhere.total = 0`.
13. Read layer: a Bolt query as `kanopai_reader` counts more than 100,000 `Node` in `technical/pilot`.

Durations (index, instruction, apply), counts and the `link_states_elsewhere` of step 12 are written to `docs/measurements/smoke-pilot.md`.

### 12.5 Scale test (`pnpm test:scale`, M4, not part of `pnpm test`)

A synthetic 600k-element technical submission through `SubmissionService` against the test Neo4j: instruction and apply complete, the server heap stays under 768 MB, durations recorded in `docs/measurements/ingestion.md`.

### 12.6 What "green" means

`pnpm lint` (Biome and `tsc --noEmit` over the monorepo) and `pnpm test` (unit then integration; requires a running podman machine or `KANOPAI_TEST_NEO4J_URI`) pass on `feat/mvp-kernel`. `pnpm smoke` passes against `podman-compose -f compose/podman-compose.yml up`. Module agents run `pnpm lint` and `pnpm test:unit`; the integration agent runs everything after each merge, in the order of `MODULES.json`.

---

## 13. Risks, open points, decisions

### 13.1 Risks

| Risk | Mitigation |
|---|---|
| Memory in the 3.7 GB VM | Measured CodeGraph peak 1.8 GB with the settings of 8.1; compose ordering keeps it apart from Neo4j's; Neo4j heap 1 GB and page cache 512 MB; server heap 768 MB; 2000-row transactions (a 100k-row transaction was measured to exceed 358 MB of transaction memory) |
| Apply time for 661k elements | Measured 11k nodes/s and 13 to 17k links/s on a small heap: one to two minutes; fast path for new graphs; measured again by the smoke test |
| Neo4j planner choices | Every read query is checked with `EXPLAIN` in tests (12.2); composite indexes need predicates on all their properties, hence the `*_scope` indexes |
| CodeGraph 1.6.2 is ten days old | The adapter refuses any other schema or extraction; fallback build argument `CODEGRAPH_VERSION=1.6.0` with an adapter change to accept schema 9 / extraction 25 (keys measured compatible at 99.985 %) |
| podman-compose differences | Ordering relies on `service_completed_successfully` and `service_healthy`, verified in podman-compose 1.6.0's source; the producer also polls `/health` and waits for anchors itself |
| Node type stripping edge cases | `erasableSyntaxOnly` and `verbatimModuleSyntax` in `tsc`; verified on Node 24.18.0; fallback is a `tsc` emit step |
| Tombstones grow on churn | Only changed elements produce tombstones (about 1,900 per real pilot revision); compaction of tombstones with no inbound cross-graph link is deferred |
| One kernel process per hub | Documented; enough for the MVP |
| Read layer writable | Convention, documented in three places; `kanopai doctor`; read-only proxy is the exit criterion (section 7) |

### 13.2 Deferred and open points

- Overload ordinal shift (0.008 %): hashing the parameter list from the source text.
- Rename or move that also shifts lines and changes the qualified name stays `orphaned` (no fallback key matches).
- Tombstone compaction; incremental local/hub sync; notification channels beyond `list_notifications`; anchor merge operation beyond the `same_anchor` link; read-only Bolt proxy.
- Calibration of the 0.6 confidence threshold once a reviewer has seen a real pilot diff.
- Whether partial coverage should be declared per file (today per graph).
- Governance graph migration (5.11) in one submission of at most 5000 items: a governance graph of that size (about 600 proposals with their instructions, decisions and releases) would need `submission_open` and `submission_append`. The pilot hub holds a few dozen elements.

### 13.3 Decisions

The structured output of this design lists every decision with its rationale, alternatives and attention flag; `docs/DECISIONS.md` compiles them. Index: D01 deterministic ids · D02 tombstones · D03 one queue, plan on disk, one kernel process · D04 `Submission`/`Event` unprefixed · D05 shared run evidence plus locator · D06 reaffirmation instead of rewriting · D07 no creation events · D08 composed natural key · D09 weak edges are inference · D10 edge-kind to class mapping · D11 fragile and partial caps · D12 non-atomic apply · D13 contract/document accepted as declared · D14 families verified by principal · D15 evidence-only submissions open · D16 dev seed self-approved · D17 unresolved references aggregated and classified · D18 read layer by convention · D19 stateless MCP · D20 CodeGraph 1.6.2 · D21 CodeGraph upgrade is content · D22 tooling and version pins · D23 index before Neo4j, codebase copied, CodeGraph caps · D24 own export format · D25 export without history, trusted importer · D26 free enrichment with typo warnings · D27 fallback keys give `derived` · D28 `previous_keys` · D29 catalog as governance nodes · D30 probable duplicates reported · D31 atypical endpoints reported · D32 approval bound to `diff_hash`, refused with unknown anchors · D33 auto-approved submissions instructed and applied in one job · D34 technical coverage · D35 Neo4j memory, no `mem_limit` · D36 graph ids · D37 notifications as events · D38 governance operations · D39 dev principals committed · D40 symmetric contradiction · D41 immutable link endpoints · D42 replace scope of links · D43 upsert carries the complete state · D44 shared contract by the scaffold, with stubs.

### 13.4 How the judges' concerns were resolved

| Concern (judges) | Resolution in this design |
|---|---|
| CodeGraph version wrong in all three; simplicity refused its own pin's schema | Pin 1.6.2, accept schema 11 / extraction 27 only; ontology re-derived from 1.6.2 (`navigates`, `function_ref`) (8.1, 3.4) |
| Natural key; `signature` useless for C/C++ | Measured composed key with ordinal; no signature (8.3) |
| Rename gives `orphaned` instead of `derived` (VISION 10) | Ontology-declared fallback keys, plus producer `previous_keys`; no kernel-written link (4.7) |
| Kernel `DERIVES_FROM` (scale) violates "le noyau ne découvre rien" | Rejected: `derived_to` information only (4.7) |
| Fragile/partial caps inconsistent | One rule: fragile → hypothesis (own-graph links), partial → asserted (cross-graph only), one hop, in `meta.ts` tests (4.3) |
| Non-atomic apply | Declared, flagged with `applying_graphs` on every read, resumable (5.8, D12) |
| Neo4j Community features unverified | Verified on 5.26.30: node, composite and relationship uniqueness, `CREATE USER`, writability of the reader, query plans (2.3, 7) |
| Memory budget not credible; `mem_limit` OOM risk | CodeGraph peak measured and capped (1.8 GB); compose ordering; page cache 512 MB; no `mem_limit` (10.1) |
| SQLite on virtiofs; read-only open | Copy to a named volume; scratch DB plus `ATTACH ... ?mode=ro`, verified with `node:sqlite` on a 1.6.2 index (8.2) |
| Read layer is effectively admin | Stated bluntly; doctor; proxy as exit criterion (7) |
| Export/import deviates from VISION 11.5, drops history | Flagged (D24, D25) |
| Search before create is only an op | `duplicate_check` reports probable duplicates in the diff for anchors and proposals (5.4, D30) |
| Gap work list unusable (154k gaps) | Aggregation plus `external_dependency` / `unresolved_target` classification and `gap_reasons` filter (8.6) |
| Technical endpoints are wildcards | Endpoints restricted to the same graph (VISION 4.3) and to code types; `typical` shapes reported as `atypical_endpoints` (3.1, 3.4) |
| Anchor bootstrap is a convention | Flagged; seed only in the dev compose (D16) |
| Auto-approved submissions queued behind others | Instructed and applied in one queue job (5.9) |
| Edge-kind mapping and threshold differ | One mapping and 0.6, flagged (D09, D10) |
| Evidence freshness on re-index | `last_reaffirmed` from the latest replace submission (4.1) |
| Typos in free enrichment | `possible_typo` warnings (3.1, D26) |
| Retired filters in every index | `retired` in every composite index; `retired = false` written explicitly (2.3) |
| Per-hop fan-out on hubs | BFS with a per-hop `LIMIT`, `frontier` lower bounds, `truncated` (6.4) |
| VISION 10 scenario needs a fixture ontology | `server/test/catalog/fixture_functional` (12.3) |
| `pnpm test` needs podman | Fails loudly; the orchestrator keeps the podman machine running (12.2) |
