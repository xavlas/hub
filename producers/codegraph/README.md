# @kanopai/producer-codegraph

The CodeGraph producer (`docs/DESIGN.md` section 8): it copies the codebase into the work volume, indexes the copy with CodeGraph 1.6.2 and submits the index as `technical/<app>` (`catalog/technical/1.0.0.yaml`). The commands, variables and exit codes are in `docs/DEV-STACK.md` ("The CodeGraph producer outside the compose"). This file describes what the `index` command changes in the work copy: the blanking of export macros, and the Pro*C bridge (`docs/PROC-BRIEF.md`), which lets the technical graph hold the functions of the `.pc` files.

## Export macros (`EXPORT_MACROS`)

CodeGraph 1.6.2 loses a class or struct declared with an export macro (`class _XYZEXPORT CItem : public CBase {`), and with it its inheritance and the calls through it. After the copy, the `index` command blanks what stands between `class` or `struct` and the name in the C and C++ files of the work copy (`src/export-macros.ts`): identifiers matching the pattern (with their arguments), `__declspec(...)` and `__attribute__((...))`. Spaces replace the bytes one for one, so lines, columns, size, encoding and CRLF are those of the client's file, which is only read.

| Variable | Default | Meaning |
|---|---|---|
| `EXPORT_MACROS` | `1` | `0` restores the originals in the work copy. |
| `EXPORT_MACRO_PATTERN` | `[A-Z0-9_]*[A-Z][A-Z0-9_]*\|\w*(?:EXPORT\|Export)` | Regular expression a whole identifier must match to count as a macro. |

The same pass blanks a condition written inside the head of a class (`#ifndef LIGHT`, then `: public CBase`, then `#endif`, before the `{`): CodeGraph loses such a class too, and every class that inherits from it loses its base. The base inside the condition is kept. A condition with an `#else` is left as it is, since the class then has two heads.

Only definitions are touched (the name is followed by `{` or `:`): not forward or variable declarations, comments or strings. The blanked file keeps the original's modification time and mode, so the next copy leaves it alone and an unchanged codebase is not indexed again. `WORKDIR/<APP>.export-macros.json` lists the files and the declarations blanked, and the `run` evidence note says it. A code excerpt read from the work copy (CodeGraph's own tools) shows spaces where the macro was; the original is in `CODEBASE` at the same lines and columns. With `ADOPT_INDEX=1` nothing is blanked, since the adopted index was built on the files as they are. With `REUSE_INDEX=1`, an index built before is kept: run once without it.

Limits: the Pro\*C shadow files are not treated; CodeGraph 1.6.2 gives no node to C++ data members, with or without a macro.

## The Pro*C bridge

CodeGraph 1.6.2 does not read Pro*C. On pilot this left 357 `.pc` files (the generated data-access functions `PC<TABLE><Verb>` and hand-written ones) without nodes, and the calls from C and C++ to those functions as unresolved references. The bridge makes CodeGraph read them without a fork of CodeGraph and without a new ontology: Pro*C functions become `function` nodes of `technical@1.0.0`, in a `file` node keyed by the `.pc` path.

### What the index command does

After the rsync of the codebase into `WORKDIR/<APP>`, and before `codegraph init` or `codegraph index`, `src/proc-bridge.ts` writes next to every `X.pc` of the copy a shadow file `X.pc.kanopai.cxx`:

| Topic | Rule |
|---|---|
| Line fidelity | The shadow has exactly the lines of the `.pc`. Every embedded statement, `EXEC SQL ... ;`, `EXEC ORACLE ... ;` (also `EXEC TOOLS`, `EXEC IAF`), on one or several lines, is blanked character by character: each character becomes a space and line breaks are kept, so every line keeps its number and every character outside a statement keeps its column. Inside braces the first character of the statement becomes `;`, an empty C++ statement, so `if (x) EXEC SQL COMMIT; else ...` still parses; at file scope (`BEGIN DECLARE SECTION`, `DECLARE ... CURSOR`, `WHENEVER`) the statement becomes blank space. A citation `file:line` read in the shadow is therefore true in the `.pc`. |
| Statement end | The `;` outside SQL string literals, quoted identifiers and comments (`/* */`, `--`, `//`); a quote closes on its line, as in `producers/data-access`, so a stray apostrophe cannot swallow the file. A PL/SQL block (`EXEC SQL EXECUTE BEGIN` or `DECLARE`) ends at the `;` after `END-EXEC`; `EXEC SQL EXECUTE IMMEDIATE` ends at its own `;`. A statement the end of the file interrupts is blanked to the end and counted as unterminated. |
| What is kept | C comments, C strings and preprocessor lines (an `EXEC SQL` inside them is not a statement), the host variable declarations between `BEGIN` and `END DECLARE SECTION`, `#include <sqlca.h>`, and the uses of `sqlca`, `oraca` and `sqlstm` in C code: they are valid C++ over the structures `<sqlca.h>` declares, so they need no rewriting. |
| VARCHAR | When the file declares `VARCHAR` (or `varchar`) host variables, a prelude `typedef struct { unsigned short len; unsigned char arr[1]; } VARCHAR;` is put at the start of the first line that begins at file scope outside comments and preprocessor directives (line 1, unless line 1 is a directive), on that same line, so no line is added. No pilot `.pc` declares one today. |
| Grammar | The shadow is C++ (`.cxx`): pilot's Pro*C is Pro*C++ (351 of the 357 files use `Class::member`, and parameters are references). The suffix is not `.cpp` because pilot's `.gitignore` ignores `*PC[a-zA-Z0-9]*.cpp` (the files `proc` generates) and CodeGraph honours it. |
| The `.pc` itself | Never edited. The shadow files live only in the work volume, never in `codebasetest/`: rsync excludes `*.kanopai.cxx`, so `--delete` spares them, and the bridge rewrites a shadow only when its text changes. It removes the shadow of a `.pc` that is gone. |
| Manifest | `WORKDIR/<APP>.proc-bridge.json`: the bridge version and, per `.pc`, the statements blanked, the PL/SQL blocks, the unterminated statements, the VARCHAR declarations and the shadow's CodeGraph content hash. |

The shadow files written or removed count as changes of the copy, so a new bridge version, or `PROC_BRIDGE` switched either way, re-indexes even when the codebase did not change.

### What the submit command does

When the adapter reads the SQLite index, every path `X.pc.kanopai.cxx` of the `files` and `nodes` rows (paths, and the names of file nodes) is read as `X.pc`; the joins stay on the raw columns, so the indexes of the CodeGraph database still serve them. Edges carry no path in schema 11 (they join node ids) and the adapter reads no path from `unresolved_refs`: both follow their nodes. So:

- natural keys and `file_path` use the `.pc` path: `file:Libraries/LibCatDll/Catdll/PCNatu.pc`, `function:Libraries/LibCatDll/Catdll/PCNatu.pc#PCNATUFetch`; `start_line` and `end_line` are lines of the `.pc`;
- the `file` node of a `.pc` carries `proc_bridge: true` and `proc_sql_statements` (the statements blanked, from the manifest, given only when the manifest describes the very shadow CodeGraph indexed: same content hash). Both are free-enrichment attributes (`docs/DESIGN.md` 4.4); `technical@1.0.0` is unchanged. `language` is `cpp`, the grammar CodeGraph used, and `content_hash`, `size` and `node_count` are the shadow's. `codegraph_id` stays CodeGraph's own id, which names the shadow;
- an index that holds both `X.pc` and its shadow is refused (key collision, exit 4).

### Evidence

The nodes and links read from a shadow file are `tool` evidence like the rest of the index: the shadow is a deterministic transformation, a reading, not a judgment. The shared evidence note (`run`) says so and gives the bridge version, the number of `.pc` files and the statements blanked, for example: `Pro*C bridge 1 (producers/codegraph/src/proc-bridge.ts): 357 Pro*C files (.pc) were read through shadow C++ files with the same lines, their EXEC SQL and EXEC ORACLE statements blanked in place; their nodes carry the .pc path (8209 statements blanked).` When the manifest is missing or describes other shadow files (an index built elsewhere), the note says the version is unrecorded and no statement count is given.

### What is lost

The shadow has no `EXEC SQL` text, so CodeGraph sees neither the host variables a statement uses nor the `sqlerror` call that `WHENEVER SQLERROR DO` makes `proc` generate after each statement. The SQL itself is read by `producers/data-access` from the `.pc` sources, whose statements start on the same lines as the bridge's (a unit test checks it on the excerpt).

### Disabling it

`PROC_BRIDGE=0` (in `compose/.env` for the stack, or in the environment of the `index` command) removes the shadow files and the manifest from the work copy; the next index has no `.pc` files, as before the bridge.

### Measured on pilot's sources

On the 357 `.pc` files of `codebasetest` alone, indexed by CodeGraph 1.6.2 in a scratch directory: 8,209 statements blanked (8,006 `EXEC SQL`, 203 `EXEC ORACLE`), no unterminated statement, 357 shadow files indexed without a parse error, and CodeGraph found all 6,439 function definitions a regex counts outside comments (same name, same line), plus 7 the regex misses. The hub measurements are in `docs/measurements/proc-bridge.md` once the stack has run with the bridge.

### Tests

`test/proc-bridge.test.ts` runs on six synthetic `.pc` files of `Libraries/LibCatDll/Catdll` in `test/fixtures/proc` (92 KB), written in the shape of the pilot's Pro*C: line fidelity (same line count, every line outside a statement unchanged, every changed character a space or `;`, every statement's first line on its line, the shadow of a shadow holds no statement, every function definition keeps its name and line), agreement with the statement lines of `producers/data-access`, the shadow files of a copy, and the reading of shadow rows on a synthetic index. With `PROC_BRIDGE_CODEGRAPH_BIN` set to a CodeGraph 1.6.2 binary (`npm install @colbymchenry/codegraph@1.6.2` in a scratch directory), it also indexes the excerpt end to end and checks that CodeGraph finds the 87 function definitions of the six files, under their `.pc` path:

```sh
PROC_BRIDGE_CODEGRAPH_BIN=/path/to/node_modules/.bin/codegraph pnpm exec vitest run --project unit producers/codegraph/test/proc-bridge.test.ts
```

## Body fingerprints (`body_hash`, technical@1.1.0)

Every symbol carries `body_hash`, the fingerprint of its body (`src/fingerprint.ts`, `symbolFingerprint`): lines
`start_line`..`end_line` of the file CodeGraph read (the shadow for a `.pc`), `\r` removed, each line trimmed, blank lines
dropped, sha256, 24 hex characters. The file is read only when its UTF-8 sha256 equals CodeGraph's `content_hash`;
otherwise the symbols of that file have no `body_hash`. The run log says `fingerprints: <n> of <m> symbols`. The kernel
compares the stored and the new value and flags the links of other graphs "to review" (cause `code_changed`,
`docs/KERNEL-FRESHNESS-BRIEF.md`). A comment edit counts as a change; a line shift or a re-indentation does not.

## Adopting an index that already exists (`ADOPT_INDEX=1`)

When the codebase directory already holds a CodeGraph 1.6.2 index (`CODEBASE/.codegraph/`, for example built on the workstation where the code lives, 1.26 GB on the field application), re-indexing it in the work copy is time nobody has. With `ADOPT_INDEX=1`, or `kanopai index <dir> --adopt` in the zip, the index command copies the codebase as usual and then:

1. copies `CODEBASE/.codegraph/` (without `codegraph.lock`, `rebuild.pid`, `writer.pid`, `daemon.pid`) to `WORKDIR/<APP>.adopt`;
2. validates it: CodeGraph 1.6.2, schema 11, extraction 27, `index_state` complete, kinds declared by `technical@1.1.0` (the checks of every read of an index);
3. compares its `files` table with the copy: every indexed file must exist in the copy with the same size and the same sha256 as its `content_hash`; with the Pro\*C bridge on, every `.pc` of the bridge manifest must have its shadow file in the index (an index built without the bridge has no `.pc` functions);
4. when all pass, moves it to `WORKDIR/<APP>/.codegraph`, writes the run facts (`command: "adopted"`) and does not run CodeGraph. Otherwise it deletes the staging copy, leaves the work copy's own index untouched, prints the reason (up to five differences) on stderr and exits 4, without running CodeGraph: a silent re-index of a large index takes hours.

Files of the copy that have an extension of an indexed language and are missing from the index give a warning only (CodeGraph ignores some files on purpose, and the field generates classes at build). To re-index instead, run the command without `ADOPT_INDEX` (without `--adopt` in the zip). The work volume needs room for one more index while the copy is validated.

`test/workdir.test.ts` (`ADOPT_INDEX`) covers a valid index, a changed file, a file missing from the copy, an unsupported version, a missing index, the warning, a missing shadow file and the index command with and without adoption, on the excerpt index and its sources.

## Leaving directories out of the submission (`SUBMIT_EXCLUDE_DIRS`)

| Variable | Default | Meaning |
|---|---|---|
| `SUBMIT_EXCLUDE_DIRS` | empty | Comma-separated directory names or paths relative to `CODEBASE`. A bare name (`test`) matches a directory of that name at any depth; an entry with a slash (`tools/gen`) matches the files under that path from the root. The launcher passes it from `KANOPAI_SUBMIT_EXCLUDE_DIRS` in `config/kanopai.env`. An entry with a slash also matches the same run of directories anywhere deeper in the tree (`src/test` under every module of a monorepo). |

The index of a large codebase often holds tests, tools and delivery scripts that the graph should not carry, and a CodeGraph index adopted whole (`kanopai index --adopt`) cannot be trimmed, since the adoption compares its file list with the copy. The exclusion is therefore applied by the `submit` command, on the index as it is; the `index` command ignores it.

A file with such a directory in its path is dropped with its symbols, their edges and their unresolved references. An edge from a kept symbol to a dropped one is not lost silently: it becomes an unresolved reference of the type `unresolved_<edge kind>`, with the gap reason `missing_source`, towards one gap node per dropped file (`unresolved:excluded:<path>`). The dropped path is in the `hint` attribute of the link and of the node and in the gap detail. The counts of dropped files, symbols and edges (and how many edges became references) are written to the log of the submit command, to the note of the `run` evidence and to the perimeter (`excludes`, `covers`) of the submission header. The snapshot of the header covers the kept files only, so a run with another exclusion has another run id.

`test/mapping.test.ts` (`SUBMIT_EXCLUDE_DIRS`) covers the entry syntax, name and path matching, the dropped nodes and edges, the converted references with their hint, the unresolved references of dropped symbols and the header, on a small synthetic index.

## Calls and inheritance in C and C++

CodeGraph 1.6.2 resolves by names over the whole repository, which gives wrong targets in C++, often with a high confidence:

- a class of the same name in another executable (every program has its own `CLoader`);
- a namesake in the project for a method of a framework whose sources are not there;
- a namesake anywhere for a method the class of the object inherits;
- as `extends`, the type of every data member: a class "inherits" from an enum or a typedef.

The `submit` command checks these links (`src/programs.ts`, with the reading of the C++ text in `src/cpp.ts`); the index itself is not changed.

**The facts used.** None is a name of an application or a folder:

- A **program** is a directory that holds a project file which says what it builds: `CMakeLists.txt` (`add_executable`, `add_library`), `.vcxproj`, `.vcproj` or `.dsp`. It is a library when one of its project files builds a static or dynamic library, an executable otherwise.
- A file belongs to every program whose project files list it; a file none lists belongs to the closest directory above it that is a program; a file a program includes belongs to it too, wherever it lies. A source two projects compile and a header several programs include are therefore shared.
- The **declaration of a class** says its bases, its members and what its methods return.
- The **declaration of a variable** says the class of an object: in the function, a parameter (of the function or of a lambda), a member of the class or of its bases, a global of the file or of a header it includes. For an `auto`, its first value says it: a call whose method declares what it returns, a constructor, a cast, `make_shared`, another variable. The elements of a loop or of an iterator have the type the container declares.

**The project rule** finds the class a name means: the same file, then the programs of the file, then the libraries, then the files no project file covers. Among several at one level, the one the file includes; otherwise the name stays unresolved.

**Inheritance.** The bases of a class are those of its declaration, each resolved by the project rule. One class: an `extends` link. None or several: `unresolved_extends`. An `extends` of CodeGraph that the declaration does not name becomes `references`: the class uses that type, so the dependency stays.

**Calls.**

| Case | Result |
|---|---|
| The class of the object defines the method, or its nearest base that does | asserted (evidence `run`), on that method, also when CodeGraph had left the call unresolved |
| A class declares the method, and its body is not in the sources | not replaced by the method of a farther base; the choice of CodeGraph stays as a hypothesis (`run_weak`) |
| Class of the object unknown, method not found, or several candidates | the choice of CodeGraph stays, as a hypothesis (`run_weak`) |
| The choice of CodeGraph is in another executable, or a call without a receiver leads to a class that is no base of the caller's | `unresolved_calls`, gap reason `unresolved_target` or `external_dependency`, whose detail says why (`another_program`, `not_a_base_class`) and what CodeGraph chose |

A call without a receiver (`Name(...)`, `this->Name(...)`) starts from the caller's class, `Name::Method(...)` from the class `Name`; `p->Method()` follows a smart pointer or the `operator->` of a class. A call to a constructor or to a free function is not concerned. The note of the `run` evidence gives the counts.

**The limits.** An `auto` declared in the condition of an `if` or a `while`, an `auto` set by a function whose declaration is not in the sources, an object made by a macro, a `weak_ptr` and a method of a framework stay hypotheses. When a method is noted both in a header and in a source, the link goes to the source, which holds the body. A virtual call goes to the method of the declared class, not to those of the classes that derive from it. Overloads of one name in one class are not told apart: the choice of CodeGraph among them is kept. Several executables built in one directory count as one program. A project file at the root of the repository is ignored (it would own every file), and makefiles are not read. The files are read from the work copy, and only when their content is the one CodeGraph indexed. A repository without C or C++ gives exactly the same items as before.

`test/programs.test.ts` covers each case with invented programs.

## The parts of a shared repository (`APPLICATION_PATHS`, technical@1.2.0)

A repository that holds several applications (46 services and a common library in Train Ticket) is read once, under its platform (decision 32.13). `APPLICATION_PATHS` is the map of its parts, a JSON object the launcher computes from the platform's `landscape` graph; its format is in the header of `server/src/contract/applications.ts`. With it, the `submit` command:

- writes `application` (or `library`) on every file node and symbol node, from the path of the file (longest prefix); a file under no part gets neither;
- turns an edge between two parts that do not depend on each other (two applications not nested in one another, or a library reaching into an application) into the unresolved reference a build of the source's part alone would have had: a link `unresolved_<edge kind>` to `unresolved:<target's short name>`, merged with the references CodeGraph itself left unresolved, the symbol CodeGraph chose cited in `resolved_elsewhere`. Anything may reach a library;
- says in the note of the `run` evidence how many parts, files in parts and cut edges there were.

Without the variable, or with `{}`, the items are exactly those of a read without parts (`test/parts.test.ts`). An unreadable map stops the command with a configuration error, before anything is read or submitted (exit 1).
