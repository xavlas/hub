# Native C++ applications: from the screen to the table

Approved by the product owner on 2026-12-22. Generic readers for back offices written in C++ with a Windows (MFC)
client and an Oracle schema. Everything here is synthetic: no name, path, figure or excerpt of a client's code enters
the repository, its tests, its commits or its documents.

## 1. Why

Three things are missing for an impact analysis on such an application:

1. a class declared with an export macro (`class _CATEXPORT CItem : public CBase {`) is lost by CodeGraph, and with it
   its inheritance, its fields and the calls through it;
2. the SQL is assembled at run time in a shared template, so no literal names the table. The class that gives access to
   it does: a method (`GetTable`) returns the table name as a literal;
3. the screens (`.rc` dialogs, message maps) and the job queue table that links a screen to a batch are not read.

## 2. Decisions

| Topic | Decision |
|---|---|
| CodeGraph | No fork. The macro is blanked in the work copy, never in the client's tree, as the Pro*C bridge does: same line numbers, same byte length when possible |
| Ontologies | Reuse the published ones (`data_access`, `batch`, `web_ui`). A new minor version only when no existing type or attribute can carry the fact; the reason is recorded |
| Kernel | Unchanged. No new mechanism in `server/` |
| Conventions | Method names, macro patterns, table and column names of the job queue are settings with documented defaults; nothing is specific to one application |
| Several candidates | Kept as hypotheses, never one picked silently. What cannot be read is a gap that keeps its name |
| Uncompiled Pro*C | `PROC_BRIDGE=0` keeps `.pc` files out of the code graph; the data access reader needs the same switch |

## 3. Pieces, one directory each

| Piece | Directory |
|---|---|
| A. Export macros | `producers/codegraph` |
| B. Class to table, Pro*C switch | `producers/data-access` |
| C. Screens to batches through a job queue table | `producers/batch` |
| D. Windows screens | `producers/web-ui` |

## 4. What done means

- Each piece has unit tests on synthetic fixtures, its README section, and `pnpm lint` and `pnpm test:unit` green.
- Links are checked by hand on a random sample, with the number of wrong links said.
- On a real application, held outside the repository, a question that starts from a table gives the methods, the screens
  and the batches that reach it, each step with its file and line.
