# KanopAI MVP — brief for the build workflow

This file is the single source of decisions that are **not** in `VISION.md`. Every agent working on the MVP reads `VISION.md` first (it is the contract), then this brief. When the two disagree, say so in your decisions log and follow this brief: it is more recent.

The system is designed in English: identifiers, ontologies, code, README, design docs. Only `docs/DECISIONS.md` is written in French, because it is addressed to the product owner.

## 1. Scope of this MVP

Build the **whole platform at contract level** as defined in `VISION.md` chapter 12, with exactly these simplifications declared there:

- `graph diff` is structural (counts by anchor, type, relation class, status, plus the list of what breaks elsewhere);
- `local` and `hub` are the same software, synchronized by export/import of graphs selected by anchor (no live sync);
- link status after replacement (`intact` / `derived` / `orphaned`) is computed on the producer's natural keys, and measured.

Producers in scope: **CodeGraph only**. The catalog ships with the `anchors` ontology, the `technical` ontology (derived from CodeGraph's schema, frozen), and a minimal `governance` ontology so that proposals can be recorded. `landscape`, `functional` and the others are **not** built now, but nothing in the kernel may assume there is only one ontology.

No frontend. Neo4j Browser (shipped with the image) is the minimal visual access to the read layer.

## 2. Decisions already taken

| Topic | Decision |
|---|---|
| Server language | TypeScript on Node 24 (LTS), package manager `pnpm`. Strict TypeScript, ESM. |
| Storage | Neo4j 5 **Community**, run in the compose. One database for the hub. |
| Physical schema | **The physical schema is the logical model** (VISION 11.2, 11.5). Node labels and relationship types are the model of chapters 4 and 6, nothing else. No internal bookkeeping mixed with elements unless clearly labelled as internal (e.g. `:_Submission`, `:_Event`). |
| Relation classes | The ten relation classes of VISION 6.6 are the **relationship types** of Neo4j (`CONTAINS`, `PRECEDES`, `DEPENDS_ON`, `IMPLEMENTS`, `CONCERNS`, `DECIDES`, `CONTRADICTS`, `SAME_AS`, `DERIVES_FROM`, `DENOTES`). The ontology's link type is a property of the relationship. |
| Links | A link relates two nodes; an anchor is a node; a link never targets a link. All meta-ontology fields of a link are properties of the relationship. |
| Graph partition | A graph is a node (`:Graph`); every element carries `graph_id` as an indexed property. |
| History | An event log modelled as nodes (Neo4j has no native versioning). Evidence are separate nodes referenced by elements; they accumulate, never overwrite. |
| MCP | Streamable HTTP transport, using the official TypeScript MCP SDK. A **fixed, bounded set of operations** (VISION 11.2). No open query language through the MCP. |
| Read layer | Direct Cypher access to Neo4j with **dedicated credentials**, read-only **by convention** (Community has no role-based access control). This convention must be documented in README and `docs/DECISIONS.md`. |
| Auth | Static API keys mapped to **principals** in a configuration file: a principal has a kind (`person`, `team`, `tool`), a team, and write rights per graph and per anchor. Roles: graph `owner`, catalog `steward` (the "rôle habilité"). Every write records the principal in the element's origin. |
| Ontologies | YAML files in `catalog/`, one file per ontology and version, loaded at startup, exposed through the MCP. An approved proposal becomes a new YAML file (manual step in the MVP). |
| Local / export-import | A CLI command of the server: export a graph (or all graphs under an anchor) to a file, import it into another instance as a submission. |
| Repo layout | Monorepo. `server/` (kernel, MCP, read-layer docs, CLI), `catalog/` (ontology YAML), `producers/codegraph/` (adapter), `compose/` (podman-compose and container files), `docs/` (DESIGN.md, DECISIONS.md, measurements). |
| Branch | All work on `feat/mvp-kernel`. Never commit on `main`. Never force-push. |
| Commits | Conventional, English (`feat:`, `fix:`, `chore:`, `docs:`, `test:`), small and frequent. End every commit message with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` (or the model that made it). |
| Test codebase | `codebasetest/` at the repo root is the **pilot** codebase: the pilot application, a C++/Oracle back-office system of a financial institution (C++, C, Java, SQL, TypeScript, Python). It is **git-ignored and must never be committed**. It may be read, indexed, and copied to the scratchpad. Do not modify it in place except for creating `codebasetest/.codegraph/` (ignored). |
| Containers | Podman only (`podman`, `podman-compose`), never Docker. The podman machine has 5 CPUs and 3.7 GB RAM: size Neo4j heap and page cache accordingly (heap ≤ 1 GB, page cache ≤ 768 MB). |

## 3. CodeGraph: facts measured on this machine

CodeGraph is the npm package `@colbymchenry/codegraph` (repository `github.com/colbymchenry/codegraph`). Installed version on the host: **1.6.0** at `~/.codegraph/versions/v1.6.0`, CLI on `PATH` as `codegraph`. The adapter must pin the version it supports and refuse an unknown schema version.

**We do not fork CodeGraph.** The producer is an adapter that runs `codegraph index` (in the compose container, on the mounted codebase) and reads the resulting SQLite database `.codegraph/codegraph.db`. Everything CodeGraph knows is in that database.

SQLite schema (relevant tables):

- `nodes(id TEXT PK, kind, name, qualified_name, file_path, language, start_line, end_line, start_column, end_column, docstring, signature, visibility, is_exported, is_async, is_static, is_abstract, decorators JSON, type_parameters JSON, return_type, updated_at)`. Node ids look like `method:<md5>`, `class:<md5>`, `import:<md5>`, and `file:<relative path>` for files.
- `edges(id, source, target, kind, metadata JSON, line, col, provenance)`. Kinds observed on pilot: `calls` (350k), `contains` (114k), `imports` (26k), `references` (5.8k), `instantiates` (5k), `extends` (2.2k), `implements` (343), `decorates` (66). `metadata` carries `{"confidence": 0.7..0.9, "resolvedBy": "exact-match", "refName": ...}`. `provenance` is `NULL` for most edges and `heuristic` for a few hundred.
- `files(path PK, content_hash, language, size, modified_at, indexed_at, node_count, errors JSON, generated)`.
- `unresolved_refs(id, from_node_id, reference_name, reference_kind, line, col, candidates JSON, file_path, language, status, name_tail)`. On pilot: 299,485 rows, all `status = 'failed'`. These are **gaps** in the sense of VISION 3.2 and must be represented as such.
- `project_metadata(key, value)` with `indexed_with_version = 1.6.0`, `indexed_with_extraction_version = 25`, `index_state`, `index_files_discovered`, `index_files_accounted`.
- `schema_versions(version, applied_at, description)`: current version 9.

Pilot index statistics (existing index at `~/workspace/git/pilot/.codegraph/codegraph.db`, 433 MB): 7,231 files, 120,826 nodes, 504,001 edges. Node kinds: method 60k, import 30k, enum_member 8k, file 7.2k, field 4.1k, function 2.4k, variable 2.4k, class 2.3k, struct 2k, enum 1k, namespace 540, property 247, constant 221, type_alias 207, interface 76, union 10. Languages: cpp, c, java, typescript, python, xml, yaml, javascript.

Open questions the workflow must answer and record:

- Is the CodeGraph node `id` stable across a full re-index of the same code, and across a `codegraph sync` after a line shift or a rename? This decides the natural key (`id` vs `kind + qualified_name + file_path`) used by the `technical` ontology. A measurement agent answers this.
- Which evidence family do `heuristic` edges and low-`confidence` edges get: `tool` (asserted) or `inference` (hypothesis)? Decide, justify, record.
- How each CodeGraph edge kind maps to a relation class (`calls`/`references`/`instantiates`/`imports` → `DEPENDS_ON` is the obvious reading; `contains` → `CONTAINS`; `implements` → `IMPLEMENTS`; `extends` and `decorates` need a decision).

## 4. What "done" means

1. `podman-compose -f compose/podman-compose.yml up` starts Neo4j, the KanopAI server (MCP on HTTP), and runs the CodeGraph producer on `codebasetest`, which indexes it and submits the `technical` graph for the `pilot` application anchor.
2. After that run, the MCP operations answer on the pilot data (anchor neighbourhood, traversal by class, gaps of the graph, evidence and history of an element), and Neo4j Browser shows the data under the documented schema.
3. Unit tests for every module, an integration test suite against a real Neo4j, and a smoke test script that exercises the MCP end to end.
4. `README.md` explains how to run, test, and connect an agent to the MCP; `docs/DESIGN.md` is the technical design; `docs/DECISIONS.md` (French) lists every decision taken by an agent that deserves the product owner's attention.
5. `pnpm lint` and `pnpm test` pass on `feat/mvp-kernel`.

## 5. How every agent reports decisions

Every agent returns, in its structured output, a `decisions` list. Each entry has: `title`, `decision`, `rationale`, `alternatives` (what was rejected and why), `attention` (true when the product owner should look at it: anything that deviates from VISION.md, trades off a guarantee, pins a version, or is a convention rather than an enforcement). These lists are compiled into `docs/DECISIONS.md` at the end of the build. Write them as you go; do not reconstruct them from memory at the end.
