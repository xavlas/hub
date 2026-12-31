# CodeGraph node identity: is the id a usable natural key?

Measured on 2026-10-13 on the pilot codebase (`codebasetest/`, 7,241 files) with CodeGraph 1.6.0 (host install) and 1.6.2 (npm, installed in a scratchpad). This report decides the natural key of the `technical` ontology (VISION 4.2) and what it means for the `intact` / `derived` / `orphaned` statuses of VISION 4.3.

## 1. Answer in five lines

1. The CodeGraph id is `kind + ":" + sha256("<file_path>:<kind>:<name>:<start_line>")[0:32]`. **The start line is part of the hash.** File nodes are the exception: `file:<relative path>`.
2. Two full indexes of the same code give the same ids, edges and unresolved refs, byte for byte (121,036 / 121,036 nodes, 505,831 / 505,831 edges).
3. One inserted line at the top of a file changes the id of **every symbol in that file** (35 of 36). Over a real revision of pilot (369 changed files), **only 51.3% of the nodes in changed files keep their id**, and 7.7% of all nodes lose it, almost all of them because their line moved.
4. The composite key `(kind, file_path, qualified_name)` plus an occurrence ordinal to separate C++ overloads finds **99.81%** of the nodes again over that revision; what it loses is real removals, renames and moves.
5. Recommendation: the `technical` natural key is **composed by the adapter** from those fields; the CodeGraph id is kept as an attribute (a citation, like a line number), never as the key. Pin **CodeGraph 1.6.2** (schema 11, extraction 27) in the producer container.

## 2. The id formula (from the source)

`lib/dist/extraction/tree-sitter-helpers.js` in 1.6.0 and 1.6.2:

```js
function generateNodeId(filePath, kind, name, line) {
  const hash = crypto.createHash('sha256')
    .update(`${filePath}:${kind}:${name}:${line}`)
    .digest('hex').substring(0, 32);
  return `${kind}:${hash}`;
}
```

- `filePath` is the path relative to the project root, with `/` separators. Where the project sits on disk does not matter (the 6,849 files identical between `~/workspace/git/pilot` and `codebasetest` have 100% identical ids).
- `name` is the short name, not the qualified name. The class or namespace does not enter the hash.
- `line` is `startPosition.row + 1` of the declaration node.
- The hash is SHA-256 truncated to 128 bits, not MD5 as the brief suggests (same length, 32 hex characters).
- File nodes: `id = "file:" + filePath`, `qualified_name = filePath`, `name = basename`. This one does not depend on lines.
- The native Rust kernel (`kernel/codegraph-kernel.node`, used by default for C, C++, Java, Python, TypeScript, JavaScript, Go, Rust) is declared byte-identical to the wasm path; the measurements below agree.
- 1.6.0 inserts nodes with `INSERT OR REPLACE`: two symbols with the same `(file, kind, name, line)` silently overwrite each other. 1.6.2 adds a `NodeIdAllocator` that appends `:<column>` to the id of the second one. On pilot no collision occurs (0 ids with a column suffix under 1.6.2).

CodeGraph itself knows that its ids are not stable: in `storeExtractionResult` (sync), it snapshots the incoming cross-file edges of a changed file and re-attaches them by `(filePath, kind, name)`, with the comment that "any line shift in the callee file changes every target id".

File content hash (`files.content_hash`): `sha256` of the file read as UTF-8 (`fs.readFile(path, 'utf-8')`), so invalid bytes are replaced by U+FFFD before hashing.

## 3. Method

| Step | What | Data |
|---|---|---|
| A | Check that `codebasetest` is the indexed pilot | Recomputed `content_hash` of all 7,231 files of the existing pilot index, against `codebasetest` and against `~/workspace/git/pilot` |
| B | Same code, two full indexes | `codegraph init` then `codegraph index` on `codebasetest` (1.6.0), compare the two SQLite databases |
| C | Real revision | Existing pilot index (Sept 11) vs fresh index of `codebasetest` (a newer revision), both 1.6.0 |
| D | Incremental on a copy | `Libraries/LibTaxDll` (381 files, 7,479 nodes, 19,563 edges) copied to the scratchpad; `init`, then three edits each followed by `codegraph sync`; then a full `index` of the final state |
| E | Version change | Same `codebasetest` content indexed by 1.6.2 (copy in the scratchpad), compared with 1.6.0 |

All comparisons are SQL joins between attached databases; scripts were kept in the session scratchpad (not committed). Counts below are exact.

## 4. Results

### A. `codebasetest` vs the existing pilot index

- Against `~/workspace/git/pilot`: 7,231 / 7,231 hashes match. The existing index is faithful to that working tree.
- Against `codebasetest`: 6,851 match, 369 differ, 11 missing. `codebasetest` is **a later revision** of pilot (diffs are real code changes: removed `#include <sqlca.h>`, edited conditions, a CI workflow with a new schedule). It also has 23 new files and two case-only renames (`DBVsales2acct.cpp/.h` → `DBVSALES2ACCT.cpp/.h`, invisible on the case-insensitive macOS filesystem).

This was turned into an advantage: step B uses identical code, step C measures a real revision.

### B. Same code, two full indexes (1.6.0)

| Table | Run 1 | Run 2 | Identical |
|---|---|---|---|
| files | 7,241 | 7,241 | 7,241 (same hash) |
| nodes | 121,036 | 121,036 | 121,036 ids |
| edges | 505,831 | 505,831 | 505,831 on `(source, target, kind, line, col)`, also same metadata, provenance and even the same integer `id` |
| unresolved_refs | 301,431 | 301,431 | all |

Indexing is deterministic. Full index time: 17 s (`init`) to 43 s (`index`) on this machine.

### C. Real revision (existing index → `codebasetest`, both 1.6.0)

| Scope | Nodes before | Same CodeGraph id | Found by `(kind, qualified_name, file_path)` | Found by composite key with ordinal |
|---|---|---|---|---|
| 6,849 unchanged files | 101,782 | 101,782 (100%) | 100% | 100% |
| 369 changed files | 18,933 | 9,709 (51.28%) | 18,815 (99.38%) | 18,813 (99.37%) |
| All files | 120,826 | 111,491 (92.27%) | 120,597 (99.81%) | 120,595 (99.81%) |

- Of the 9,224 nodes of changed files that lost their id, **9,105 (98.7%) exist in the new index with the same `(kind, qualified_name, file_path)` and a different `start_line`**: pure line shifts. By kind: method 8,167, enum_member 340, import 263, variable 262.
- The 229 nodes not found by `(kind, qualified_name, file_path)` are real changes: 116 removed `#include` (mostly `sqlca.h` / `oraca.h`), 44 methods, 24 structs, 14 type aliases, 13 files (11 deleted, 2 case-renamed), etc. Among them, 9 have a unique match with the same `(kind, qualified_name)` in another file (move candidates, here the case renames) and 4 have a node of the same kind at the same line in the same file under another name (rename candidates).
- The ordinal key was wrong on **9 nodes** out of 111,482 whose id survived: an overload was added or removed before them in the same file, so the ordinal shifted and the key pointed to a sibling overload. That is 0.008%.

### D. Incremental `sync` on `LibTaxDll` (copy, 1.6.0)

Target file: `Taxdll/CTaxRate.cpp` (1 file node, 3 imports, 32 methods; 63 incoming cross-file edges).

| Edit | Ids kept in the edited file | Ids kept in the other 380 files | Composite key | Edges |
|---|---|---|---|---|
| (a) one comment line inserted at the top | 1 / 36 (only the file node) | 7,443 / 7,443 | 35 / 35 found again | the 63 incoming cross-file edges are re-attached by sync; 125 edge tuples change (new target ids, new lines) |
| (b) rename `CTaxRate::SetRate` → `SetAppliedRate` (same line) | 35 / 36 (all except the renamed one) | 7,443 / 7,443 | renamed node lost, siblings kept | the 2 callers' edges are dropped and become unresolved refs (+3) |
| (c) move the file to `Taxdll/moved/` | 0 / 36 | 7,443 / 7,443 | 0 found under the old path; 35 found by `(kind, qualified_name)` in the new file | the 61 incoming edges point to the new ids |

After (c), a full `codegraph index` of the same state gives exactly the same nodes (7,479), edges (19,560) and unresolved refs (36,530) as the incremental state: `sync` and `index` agree.

### E. 1.6.0 → 1.6.2 on identical code

| | 1.6.0 | 1.6.2 |
|---|---|---|
| `schema_versions` max | 9 | 11 (adds table `synthesis_inputs`, changes two indexes; columns of `nodes`, `edges`, `files`, `unresolved_refs` unchanged) |
| `indexed_with_extraction_version` | 25 | 27 |
| nodes | 121,036 | 123,097 (+759 property, +382 constant, +933 method, a few others) |
| edges | 505,831 | 478,511 (calls −27,848, extends 2,216 → 1,425, implements 343 → 15, decorates 66 → 1) |
| unresolved_refs | 301,431 | 365,395 |
| ids of 1.6.0 nodes present in 1.6.2 | | 121,018 / 121,036 (99.985%) |

The id formula is unchanged; a version change mostly adds nodes and changes edges. Examples: 1.6.0 had 871 `extends` edges from a class to a method (wrong) and 314 `implements` edges from anonymous Java classes; 1.6.2 has neither. A CodeGraph upgrade is therefore a content change of the `technical` graph in its own right and will show in the graph diff.

## 5. What survives what

| Change | CodeGraph id | `(kind, file_path, qualified_name)` + ordinal |
|---|---|---|
| Full re-index, same code | survives | survives |
| Index from another location on disk | survives | survives |
| Line shift above the symbol (comment, reformat, added code) | **breaks** for every symbol below the edit | survives |
| Edit inside the symbol body that does not move its first line | survives | survives |
| Overload added or removed before the symbol (C++, no signature) | survives if its line did not move | **may point to the sibling overload** (9 cases in a real revision) |
| Rename of the symbol | breaks | breaks (rename candidate: same file, kind and line) |
| Rename of the enclosing class / namespace | survives if the line did not move | breaks |
| Move or case-rename of the file | breaks | breaks (move candidate: same kind and qualified name elsewhere) |
| CodeGraph upgrade 1.6.0 → 1.6.2 | 99.985% survive | same |

## 6. Recommended natural key for `technical`

```
natural_key = "<kind>:<file_path>#<qualified_name>"           (first occurrence)
natural_key = "<kind>:<file_path>#<qualified_name>~<n>"       (n-th further occurrence, n >= 1)
natural_key = "file:<file_path>"                              (file nodes, same as the CodeGraph id)
```

- The ordinal `n` counts nodes with the same `(kind, file_path, qualified_name)` ordered by `(start_line, start_column)`. It is needed because 7,518 nodes (6.2%) share that triple with another node, mostly C++ overloads (`method` 5,940, `function` 1,004) and repeated `#include` of the same header (`import` 368). The `signature` column cannot separate them: it is empty for **all** C and C++ methods and functions (54,164 nodes), and filled for Java, Python and TypeScript.
- The CodeGraph id, `start_line` and `end_line` are stored as attributes of the node and used as the citation of the `tool` evidence. They change at every line shift and say nothing about identity.
- Edges have no stable id in CodeGraph (`edges.id` is an autoincrement; the unique identity includes `line` and `col`). A `technical` link is keyed by `(source natural key, target natural key, CodeGraph edge kind)`. That merges repeated calls between the same pair: 505,831 edges become 340,519 links (`calls` 351,900 → 188,038). The call lines can be kept as a list attribute or as citations.

## 7. Consequence for `intact` / `derived` / `orphaned` (VISION 4.3)

With the CodeGraph id as key, a re-index after one real revision would mark **7.7% of the nodes** (9,335) as gone, and every link another graph placed on a method below an edited line would become `orphaned`, although the method is still there. With the composite key, the same revision leaves **99.81%** `intact`.

Proposed rule, all on natural keys:

- `intact`: the target's natural key exists in the new submission.
- `derived`: the key is gone and exactly one new node matches a fallback key declared in the `technical` ontology: same `(kind, qualified_name)` in another file (move), or same `(kind, file_path, start_line)` under another name (rename). Over the real revision this gives 13 candidates out of 229 lost nodes. It is never attached silently: the link is flagged, as VISION requires.
- `orphaned`: no match.

Known limit, to be shown in the measurement of the MVP: an overload inserted before another overload can make a link stay `intact` while pointing to the sibling (0.008% here). A future disambiguator would hash the parameter list read from the source text, since CodeGraph does not give C++ signatures.

## 8. Version to pin

**Pin `@colbymchenry/codegraph@1.6.2` exactly** in the producer container, and have the adapter refuse any database whose `schema_versions` max is not 11 or whose `indexed_with_extraction_version` is not 27.

- It is the current npm release (published 2026-10-03; 1.6.1 on 2026-09-29, 1.6.0 on 2026-08-26).
- It fixes the silent overwrite of colliding ids present in 1.6.0.
- Its schema change is additive for the tables the adapter reads.
- Keys are compatible with 1.6.0 at 99.985%, so accepting 1.6.0 databases (schema 9, extraction 25) later is a small, measured extension. The host, its MCP server and the existing pilot index are still on 1.6.0.
- Packaging: the npm package `@colbymchenry/codegraph` is a shim; the code and a bundled Node runtime come from the optional dependency `@colbymchenry/codegraph-linux-arm64` (about 290 MB unpacked) on the Apple Silicon podman machine. Install without `--omit=optional`, otherwise the shim tries to download the bundle from GitHub Releases at run time. Use a glibc base image (Debian slim), not Alpine. Engines: Node `>=20 <25`. Set `DO_NOT_TRACK=1` (disables telemetry and the update check) and use `codegraph init -y` for a non-interactive first index (`index` requires an initialised project).

## 9. Other CodeGraph facts the adapter must handle

- **77% of C++ methods have no class node.** Pilot declares its classes as `class _TAXEXPORT CTaxRate : public CBusiness`; the export macro defeats the C++ grammar, so the class and its in-class declarations are not extracted (764 headers use this pattern). 40,277 of 52,170 C++ methods have an owner type with no node, and 50,136 methods are `contains` children of a file node. The qualified name (`CTaxRate::Read`) still carries the class. The adapter must not invent the class node; this is a coverage gap to declare.
- **Import nodes** are one per `#include` / `import` occurrence (`name` = the header text, `qualified_name` = the same), contained by the file. `imports` edges go file → file (20,457, resolved includes) or file → import node (4,049); the adapter should not assume one shape.
- **File nodes** use the path as id and qualified name; a case-only rename is a move.
- **Unresolved refs**: 301,431 rows (1.6.0), all `status = 'failed'`, `candidates` always empty. 29,381 distinct names; the top ones are the C library and MFC (`strcmp` 25,143, `strcpy` 22,855, `sprintf` 12,045, `DDX_Control` 9,853, `_T` 5,932). Most are external dependencies, not holes in pilot's own code. One gap node per row would add 300k gaps; the adapter should aggregate (for example one gap per `(from_node, reference_name, reference_kind)` or per distinct external name).
- **Edge metadata**: `{confidence, resolvedBy, refName}` on 390,431 edges; `NULL` on 115,400 extraction edges (`contains` and others). `confidence` takes values from 0.3 to 0.95 (0.4: 30,543 edges; 0.3: 61). `resolvedBy` is `instance-method`, `exact-match`, `qualified-name`, `import`, `file-path`, `function-ref` or `fuzzy` (108). 500 `calls` edges have `provenance = 'heuristic'` with `synthesizedBy` / `via` / `registeredAt`.
- **Odd endpoints** in 1.6.0: `extends` class → method (871), `calls` method → type_alias (1,842). The ontology's endpoint constraints will reject or flag them; 1.6.2 removes the first kind.
- **Encoding**: 3,280 of 7,135 source files are not valid UTF-8 (Latin-1). Names are unaffected (0 nodes with U+FFFD in `name` or `qualified_name`), but 5,811 docstrings and 22 signatures contain U+FFFD.
- **Skipped files**: files over 1 MB are recorded with zero nodes and an `errors` entry `size_exceeded` (3 on pilot); 17 files have zero nodes. These are "format not read" gaps (VISION 3.2). 97 files are flagged `generated = 1`.
- **Not a git checkout**: `codebasetest` has no `.git`; discovery gave the same file set as the git checkout for unchanged files. 1.6.2 also writes `indexed_at_commit` and `indexed_dirty_paths` to `project_metadata` (empty here).
