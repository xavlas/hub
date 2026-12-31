# Reader replay chantier: brief

Status: approved by the product owner on 2026-12-22. Branch `fix/reader-replay`, from v0.29. Two independent points.

## 1. Removals in the database reader

**The defect.** The Oracle dialect of `producers/database` reads `DROP`, `RENAME` and `ALTER TABLE ... DROP` as
`touches` links only. A table that a script creates and a later script drops is therefore in the hub as if it were in
the base; a dropped column too, and the old name of a renamed one.

**What exists.** The T-SQL dialect replays in release order: a later `CREATE` wins, columns are folded through `ADD`,
`DROP` and `MODIFY`, `sp_rename` is applied. It does not remove an object dropped and never created again.

| | Oracle before | T-SQL before | after, both |
| --- | --- | --- | --- |
| object dropped (table, view, materialized view, sequence, synonym, index, trigger, procedure, function, package, type) | stays | stays | removed when the order is known |
| index, trigger of a dropped table | stay | stay | removed with it |
| column dropped or renamed | stays | applied | applied when the order is known |
| object renamed | old name stays | applied | applied when the order is known |
| constraint dropped | stays | stays | applied when the order is known |

T-SQL already has an order for every file (its contract); Oracle has none, only a path order that means nothing: the
work is in the order.

**The order rule.** For two statements, the first line that answers wins:

1. same file: the line;
2. a file that runs both (`START`, `@`, `@@`), directly or not: the order in which it runs them; two such files that
   disagree answer nothing;
3. a version number in both names, compared as numbers (`V9` before `V10_1`; `V9_to_V10` counts as `V10`): at the start
   of the file name, with at least two parts elsewhere in it, or else in the nearest folder that carries one;
4. a number at the start of two files of the same folder (`001_`, `002_`), or a series in one version's folder;
5. T-SQL only: the delivery order;
6. otherwise **the order is not known**. The path is never used to remove something.

**The removal rule.** An object leaves the graph when every statement that creates it is known to come before a drop.
It stays, with no remark, when a creation is known to follow the drops. In every other case it stays and the drop is a
**doubt**: a gap of reason `ambiguity` on the `touches` link of the script, which names both places. The gap is on
the link and not on the object: the object is defined, and what is uncertain is that the script applies to it.

**A definition file against a script.** A file named after the object (or in the folder of its kind) states what the
object is today; a script states what was done one day. When only another file drops it, the object stays and the drop
is a doubt, whatever the versions say. Rejected: the script wins (an old script would erase a maintained object); the
file wins silently (nobody would learn that a script disagrees). Likewise for a file with no version that another
installation script runs without the drop.

**What is not a certain removal.** `EXECUTE IMMEDIATE 'DROP ...'` with a literal, in a block a script runs, and a
T-SQL `DROP` under an `IF` that does not test existence: a doubt at most. SQL built from variables is not read, as
before. `IF EXISTS` is a certain removal: after it the object is not there.

**A removed object that code still names.** The ontology already says how: a table, view, materialized view, sequence
or package keeps its own key as a gap `missing_source`; any other kind is an `undefined_object`. The detail says which
script dropped it. The statements of scripts are history and do not keep a removed object alive.

## 2. Names other graphs keep after a re-read

When the code was read before the DDL, its links end on a name the hub does not know. Once the DDL is read, the name is
a table, and the links of the other graphs do not move. The producer says which graphs to read again, at the end of
`submit` and `run`, and on its own with `check` (it writes nothing). It compares what the delta defines with the names
the hub keeps as unknown: the `unresolved_object` nodes of the code graphs, and the `undefined_object` nodes of the
schema graph that other graphs point at. A name counts only when it is what the code looked for: a type or a function
does not answer a query on a table. Nothing in the kernel or in an ontology.

## 3. Done means

- invented tests for every line of the table, both sides of the order rule, and the doubts;
- the other fixtures give the same delta, except where a removal explains the difference;
- a dry run on a large real schema, 30 removals judged by hand in the scripts, none wrong;
- lint, unit and integration suites green; `producers/database/README.md` and `docs/DECISIONS.md` say the rules.

## 4. State (2026-12-22)

Built, with a dry run on a large schema: every removal checked in the scripts, none wrong. Most of the doubts are scripts
that empty a set of temporary copies which another script creates, with nothing that says which runs last.
