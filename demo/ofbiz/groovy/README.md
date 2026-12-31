# `@kanopai/demo-ofbiz-groovy` (demo only)

CodeGraph 1.6.2 indexes no Groovy. Apache OFBiz holds 418 Groovy files under its components (outside `src/test`): the
scripts that its screens run and the scripts that 535 of its services point at. Without this reader, `technical/ofbiz` has no
node for them, and every `<script location>` of a screen and every Groovy service is a gap `unsupported_format`.

This reader adds them: a light reader (it blanks comments and strings, counts braces, reads a declaration from the
statement in front of a `{`), not a Groovy parser. Nothing here ships in the field zip.

| Reads | Writes (`technical@1.2.0`, in `technical/ofbiz`) |
|---|---|
| every `.groovy` file of a component, not `src/test` | a `file` node `file:<path>`, `language` `groovy`, `content_hash`, `size`, `node_count` |
| `class X`, `interface`, `enum`, `trait` | a `class` (or `interface`, `enum`, `trait`) node `class:<path>#<package>::<X>`, with `start_line` and `end_line` |
| a method of a class: `def name(`, `static def`, a typed `String name(` | a `method` node `method:<path>#<package>::<X>::<name>`, with its lines |
| a top-level def of a script | a `function` node `function:<path>#<package>::<name>`, with its lines |
| the nesting | `contains` links: file to class or function, class to method or nested class |

Every item cites the tool run (`kanopai-demo-ofbiz-groovy:<run id>?rev=<commit>`) with the path and the line it was read at, as
the citation of its tool evidence (level asserted: a deterministic reading). A name that repeats in a file (an overload) gets
`~n` on its key, as CodeGraph does. `codegraph_id`, which `technical@1.2.0` requires of a symbol, is an id in CodeGraph's own
format (`<kind>:<sha256 of file:kind:name:start line>`) so that the node validates; it is not a CodeGraph id.

What is not read, and not guessed: a closure bound to a name (`def f = { ... }`), a method with no body (an interface's), the members
of an anonymous class, fields, the calls inside a body. The log counts the files that hold no class and no def (331 of the 418
OFBiz files are scripts of statements only: they stay `file` nodes, which is what a screen's `<script location>` links to) and the
files whose braces do not balance.

## A pure delta: a re-submit of the index retires these nodes

The delta has no `replace_scope` and no `perimeter`: it adds to the graph CodeGraph wrote and leaves its perimeter as it is. It is
submitted under the CodeGraph principal (`KANOPAI_KEY_CODEGRAPH`), the one that writes `technical/ofbiz`.

`kanopai submit` replaces the whole graph (`replace_scope: graph`) with what CodeGraph read, and CodeGraph read no Groovy: **a
re-submit of the index retires these nodes until this reader runs again.** `demo/ofbiz/load/load.sh` runs it right after
`kanopai submit` for that reason, and before the readers that link to the nodes (`data-access`, `screens`, `services`). After a
re-index by hand, run it again:

```sh
APP=ofbiz KANOPAI_API_KEY=<the CodeGraph key> KANOPAI_MCP_URL=http://127.0.0.1:3000/mcp CODEBASE=codebases/ofbiz \
  node --disable-warning=ExperimentalWarning demo/ofbiz/groovy/src/main.ts run
```

`parse` writes the delta (`DELTA_FILE`, default `<WORKDIR>/ofbiz-groovy-<APP>.ndjson`) and prints the counts after checking that the
graph exists; `submit` sends a delta file; `run` does both. Exit codes: 0 applied, 3 pending review, 4 unreadable input (codebase,
graph, delta file), 5 anchors missing, 1 anything else. Variables: `APP` (required, `ofbiz`), `REPO` (`ofbiz`), `CODEBASE`
(`codebases/ofbiz`), `TECHNICAL_GRAPH` (`technical/<APP>`), `EXCLUDE_DIRS`, `KANOPAI_MCP_URL`, `KANOPAI_API_KEY`, `WORKDIR`,
`DELTA_FILE`, `CHUNK_SIZE`, `ON_BEHALF_OF`, `ANCHOR_WAIT_SECONDS`, `SUBMISSION_TIMEOUT_SECONDS`, `POLL_SECONDS`.

## What links to these nodes

- `demo/ofbiz/screens`: a `<script location>` ends on the `file` node (`calls_code` to `technical/file`); a service whose engine is
  `groovy` ends on the `method` of its class, else on the file of its script (a `function` is no `calls_code` target).
- `demo/ofbiz/services`: a Groovy service whose script defines a class named like the file is linked from that `class`
  (`code_implements`); a script of defs stays a gap `unsupported_format` (that ontology links classes only), with the script's path in the
  attribute `script_file` of the service and of its link, and is counted apart (`groovy_script_service`).
- `demo/ofbiz/data-access`: a Groovy access starts from the `file` node when the graph has it.
