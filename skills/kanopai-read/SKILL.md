---
name: kanopai-read
description: Make a KanopAI hub read a source - choose a reader and tune its settings, know what each shipped reader reads and does not, adapt one to the client's habits (folders, base classes, helpers, tags, an engine's profile), bridge a language almost supported, write a small reader or a delta when nothing fits, reuse a tool the client already has, read documents as sources, keep corrections across a re-read, measure what was read against what exists, and declare a gap rather than guess. Use when a consultant says "the hub does not read this", "this framework is not read", "the routes, the queues, the screens are missing", "why are there so many unresolved references", "write a reader for this", "the client has a tool that does this", "le hub ne lit pas ça", "ce langage n'est pas lu", "écrire un lecteur", "brancher l'outil du client", "pourquoi tant de références non résolues", "qu'est-ce qui n'a pas été lu".
---

# Make the hub read a source

You are the consultant's agent. A reader is a deterministic program that reads one kind of source into one graph,
with no AI and no tokens. A client's technology always has a corner no reader covers. This skill says how to close it
with the least change, and how to say honestly what stays unread.

The one rule no adaptation relaxes: **a reader deposits evidence, never a confidence and never an invention; what it
cannot settle is a gap that keeps the name as written.** Reading more is the goal; guessing more is not.

`references/readers.md`: what each shipped reader reads, does not read and leaves as a gap, its variables, the
survey's technology ids with their verdicts, and the rows of `view:unread_material` with what reads them.

## 1. Before changing anything

1. **State the need** in the consultant's words, with the technology, its version, the counts and one example: "the
   messages between the order and stock services do not show", not "add a reader".
2. **Is it already read?** `list_graphs` on the application, `run_view {view: "view:unread_material", parameters:
   {application: "application:<app>"}}`, `list_pending_decisions` (its triage `reader_to_add` and
   `reader_to_improve`), the reader's README. A variable often answers.
3. **Measure what exists** before reading anything new: count the files by extension, and the constructs by a search
   (`git grep -c` of the annotation, the tag, the call). That count is what the reader's result is compared with.
4. **Say what the need is not**: a question for a person (a workshop), a document to obtain (DDL, a delivery
   configuration), a code index to redo, a stored view (`kanopai-view`), a new ontology (`kanopai-ontology`).

## 2. The ladder, cheapest first

| # | Recourse | When | Cost | Where it lives |
|---|---|---|---|---|
| 1 | **A reader's variable** | the technology is covered but laid out otherwise: other folders, suffixes, base classes, dialect, tag | minutes, a re-run | `config/kanopai.env` or the terminal for one command; never the package's code |
| 2 | **A small reader or a delta** | a source no reader reads, and an existing ontology can hold what it says | hours to a day | the project's `kanopai-runs/`, its own principal and graph |
| 3 | **A bridge** | a language CodeGraph almost parses: a supported language plus a few foreign constructs | a day, measured first | the work copy under `data/work/<app>`, never the client's tree |
| 4 | **The client's tool** | a tool of the client already reads it, and rewriting it is more than adapting it | days; asks before building | the client's environment |
| - | **The gaps file** | a need on the kernel, a screen, the package, or a reader every client of this technology would need | an entry | `KANOPAI-MANQUES.md` |

A remedy is offered only once its row in `references/readers.md` section 2 says it applies: `needs_new_reader` means no
variable and no re-run will close it. Stop at the first rung that answers, measure it (section 7), and note it in the field journal. Do not jump to a
reader because it is more interesting; do not propose an ontology before an attribute on an existing type was tried.

| Symptom | Try first |
|---|---|
| a folder, a suffix, a base class, a dispatch parameter, a tag the reader does not know | 1 |
| DDL in a dialect the database reader reads (Oracle; T-SQL with `DIALECT=tsql`), a layout of release scripts | 1; other dialects (MySQL, PostgreSQL) need 2 first |
| generated classes absent from the checkout | 1: `kanopai index --adopt` with an index built where the build ran, or the build output |
| HTTP calls not linked between parts | 1: `REMOTE_GRAPHS` for parts in other repositories (the launcher sets it on a shared one); a URL built at run time stays a gap; a delta for a home-made address helper |
| plain `.html` pages, Angular or React component templates | 2: no variable reads them (`RENDER_TAGS` is for custom tags in templates already read) |
| a configuration format no reader reads (routes of another gateway, an XML workflow, a job table) | 2 if an existing type holds it, else `kanopai-ontology` |
| a language or file type with no grammar, and only a few foreign constructs | 3, else 2 for what matters in it |
| the client's own analyser does it | 4, after reading its output (it may be 2) |
| a status, a level or a queue rule that is wrong; a missing operation | the gaps file |

## 3. Choose and tune a reader

- Read the README's variables before the first run. Run the dry run (`parse`, or `scan` for data access) and compare
  its counts with what you measured. Only then `run`.
- One reader writes one graph, replaced as a whole at each run. A wrong setting is repaired by the next run; a run that
  removes what someone else placed waits for a person's review.
- Each variable you set is written down with its reason in the project notes: the next agent starts from them.
- A variable added after a graph was loaded changes nothing until the reader runs again, then measure again.

**Adapting to the client's habits** is mostly rung 1: their template roots, custom render tags, a helper base class
of procedures, the dispatch parameter of their servlets, the persistence units of their entities, the profile of
their engine of transactions. Find the habit in the code (one witness and its count), set the variable, measure.

## 4. When nothing fits: a small reader or a delta

Ask the consultant first, with the cost: a new principal changes the hub's configuration.

- **Its own principal and graph**: an entry in `config/principals.yaml` (kind `tool`, `write` limited to its graph,
  `evidence_families` limited to what it honestly reads), its key generated into `config/kanopai.env` without being
  shown, a restart. Never the agent's key, never a steward's.
- **Natural keys** from what names the thing in the source (a qualified name, a path), never a position. **Search
  before create** (`search_existing`, `find_elements`): reuse the key of what exists.
- **Evidence**: `tool` for a deterministic read of the source, `code` or `configuration` when it points at a node of
  the code graph that holds it, `inference` for anything guessed. `validate_delta` before `submit`, and read
  `evidence_resolution`: a family that comes back `inference` has a target that does not resolve.
- **Gaps and perimeter**: what it recognises and cannot read is an `unresolved_reference` with the name as written;
  the header's `perimeter` says what it covers and `excludes`, `coverage: "partial"` when it does. A partial limit you
  declare with a delta survives the reader's re-runs; lift it with a delta that declares the new perimeter.
  `declared_by` in `get_graph` says whose limit it is.
- **Replace and others' work**: `replace_scope: "graph"` when it sees its whole subject, with `keep_contributions:
  true` if others may complete it; else a pure delta, retiring with `remove`.
- Test on a sample, then the whole. Two runs give the same keys and counts. `docs/examples/minimal-producer.ts` is a
  model; `docs/PRODUCER-GUIDE.md` the full guide. The reader is client material: it stays in the project.

**Documents are sources too**: specifications, process documents, an export of the client's wiki. They go to
`functional` or `process` with `document` evidence whose target is the document node (section in the citation), at
most `hypothesis`; the code wins when they disagree (`kanopai-write`).

## 5. A bridge for a language almost supported

For each file `X.ext`, a shadow `X.ext.kanopai.<supported ext>` in the work copy that CodeGraph parses; the symbols are
reported under the original path. Its rules: **line fidelity** (every foreign construct blanked character by
character, so a citation `file:line` stays true; tested: same line count, every changed character a space or `;`);
**never in the client's tree**; deterministic and declared in the evidence note; it says what the blanked text loses;
it never adds a call a name convention would suggest; switchable (as `PROC_BRIDGE=0`) and measured before and after.
Measured lesson: the Pro*C bridge made every embedded-SQL function appear, but resolved about 39 calls where 1,800
were hoped, because the callers did not call those functions by name. Measure what a bridge resolves on a sample
before promising it.

## 6. A tool the client already has

An unknown tool is untrusted code. Its own folder in the project, outside the hub and the client's tree; listed before
it is extracted; its licence read first (none, copyleft binding the client's code, or proprietary: stop and ask); its
README, manifest, install scripts, network calls and writes read before anything runs; then run on a sample the client
allows, without network and without any hub key in its environment. A tool that downloads code or phones home is not
run on a client's machine.

Then three ways: **import** its output through a small reader (hours; its silent skips stay invisible), **fork** it
to write deltas (days; a fork to maintain), **rewrite** its logic as a reader (most work; the only way every skip is
declared). A tool that is not deterministic gives `inference` at best. Two writers never share a graph. Write the
comparison and a recommendation, then stop: nothing is built before the consultant's go. A test graph goes on a
sandbox application (`kanopai app add sandbox-<tool>`), never on the real one, and is retired afterwards; a fork stays
in the client's environment and names the upstream revision it follows.

## 7. Measure what was read against what exists

| Before and after | With |
|---|---|
| what exists | your count of files and constructs (section 1) |
| what was read | the reader's dry-run counts, `get_graph` (counts, `perimeter`), `find_elements` by type |
| what is left | `list_gaps {graph_id, gap_reasons}`, `view:unread_material`: the row must shrink |
| the queue | `list_pending_decisions`: `counts.by_triage` |
| by hand | the check against the source below; `traverse` from an entry point along `depends_on`, depth 3 to 4, reaches the code you know it uses (where it stops at a call you know exists, look that name up in `list_gaps`) |
| stability | two runs give the same keys and counts |

Counts say how much was read, never whether it is true. **Check against the source after every load and re-read,
before a screen, a view or an answer rests on it.** For each type of link the reader writes (calls, inheritance, access
to tables...), in the code graph too:

1. **Draw 20 files at random** among those that hold it, over the whole tree, never the ones you know.
2. **From the hub to the source**: one link per file (`find_elements` by `file_path_prefix`, `traverse` at depth 1),
   its lines opened. Is it what the link says? A valid locator is not enough: the line may say something else.
3. **From the source to the hub**: one fact of that kind read in the same file. The hub must hold it, as a link or a gap.
4. **Suspicious zeros**: ten elements the hub shows with no link where one is expected (a table nobody accesses, a
   program nobody starts). Search their name in the source: a use the hub does not hold is a miss.

Write per type "wrong n of 20, missed n of 20, zeros n of 10" in the field journal and tell the consultant. One error:
find its cause and draw 20 more. Two or more, or a cause that repeats: **the type is not reliable**. Fix the setting and
read again; if no setting fixes it, declare it at once, even when your own work can avoid that type: a delta that makes
the graph's perimeter `partial` and names the type and the rate in `excludes`, an entry in the gaps file, and "assumed"
on every answer that uses it. The hub does not lower the level of a whole type by itself: its screens go on showing
those links as established, so say it to whoever opens them. Twenty links show a massive error, not a rare one: an
error on 2 or 3 links in a hundred escapes more often than not.

A reader whose result was compared neither with a count nor with the source is not done.

## 8. Corrections across a re-read

- A reader's element **edited or removed** by someone else is revived or overwritten at its next run. Correct by
  evidence instead: an `add_evidence` with `polarity: "contradicts"` survives; a missing fact goes as your own
  contribution (a pure delta with the agent's key), which the reader's replace keeps (`kept_contributions`).
- Keep every correction as a delta file in `kanopai-runs/`. After each re-read, read the diff: `kept_contributions`
  falling without a code change, or contributions retired with `endpoint_removed` (the code they pointed to moved),
  are corrections to replay: adapt the delta to the new keys and submit it again.
- A correction many sites will need is a reading rule: write it in the gaps file with a test on a synthetic example.

## 9. A gap, not a guess

`external_dependency` says the callee is outside the indexed perimeter (a library, the platform): rarely worth reading.
`unresolved_target` says a symbol of that name exists and the reader could not tell which: look there first, and judge
a code graph by that list and by the files not read, not by the raw count of gaps (on a large measured code base the two
reasons were about half each).

A name the reader cannot resolve keeps its name on an `unresolved_reference`; several candidates make an
`ambiguity`; a guess (a name convention, a default) is `inference` and says so. Never attach a name to its nearest
neighbour, never fill a link from what "must" be there. "Searched and not found" has no representation in the hub:
report it in your run, never as a contradiction.

## 10. Stop and ask

Two rungs would answer at very different costs (write both, recommend one); the change replaces a graph others rely
on or moves it to a new ontology version; it needs a new principal, a steward's decision or the client's agreement; a
submission waits for a person's review; the source holds more client material than the mission may read; a day
passed without a measured gain.

## 11. Traps

- A `reader_to_improve` lot of the queue is not agent work element by element: it needs a reading rule in the reader.
- "complete" on a graph means the reader read all it was told to, not every file: count by extension.
- A reader of yours that replaces its graph without `keep_contributions` retires the agent's contributions at each run.
- With the map of parts, a link between two parts that do not depend on each other is an unresolved reference: a
  library missing from the survey's list turns real calls into gaps. A sudden rise of a part's gaps is that sign.
- A shared repository is read once; never one run per part.
- Never patch the server, the catalog or the frontend of the package on site: the gaps file.
