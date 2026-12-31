# @kanopai/mermaid

A Mermaid `flowchart LR` of a view result, as one pure function shared by the frontend (the "Mermaid" action of the
Views screen) and written down in `skills/kanopai-answer`: `toMermaid(result, options)`.

`toMermaidDiagram(rows)` does the same for a `diagram` view (rows `source`, `target`, `label`, `count`, `kind`): one node
per distinct name (same slug rule), one edge per row labelled `label (count)`, in a fixed order; a row with an empty
`target` only names its node and puts its count in the node label.

The conversion rule of `toMermaid`, which the skill repeats:

- one node per element, `id` = `n_` + the natural key slugged (lowercase, runs of other characters as `_`; a
  collision gets `_2`, `_3`), label `"type: label"` with `#`, `"`, `<`, `>`, `&` and line breaks escaped as Mermaid
  entity codes;
- one class per element type (`rule`, `screen`, `entry_point`, `transaction`, `step`, `check`, `code`, `table`,
  `column`, `other`) with a `classDef` line each, and a `class` line per class listing its nodes;
- one edge per link, labelled with the link type; a link whose endpoints are not both among the nodes is left out;
- an optional highlighted key (a natural key or a kernel id) gets the class `highlight`;
- the order is fixed (nodes, then edges, by natural key, then by endpoints and type), so the same result gives the same
  text.

The input is a `paths` result (its rows, whose cells hold element references) or a `map` result (its nodes and
links), or both: the elements are the union, without duplicates.
