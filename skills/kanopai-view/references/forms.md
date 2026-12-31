# The finished forms: which rows give which drawing

The hub draws a view from the **columns it returns**, never from its name. Return the columns of a form, with these
names, and the view opens in that drawing, with its search, its sheets and its sentence. Anything else is a table.

| Form | It answers | What the view returns |
|---|---|---|
| **Reach** | From one thing a person picks, what can it touch? (a screen, a job, an entry point, down to the tables) | `presentation: table`, the columns below, one optional `string` parameter |
| **Map** | Which applications are linked, and how strongly? | `presentation: diagram`, rows `source`, `target`, `label`, `count`, `kind` where source and target are applications of the platform |
| **Table** | A list to read, sort and export | `presentation: table`, named scalar columns, ten at most |

The other showcase drawings (the sequence of a journey, a process, what a change touches) read the hub's own views: link to
them, do not copy them. A `diagram` between anything but applications is a plain drawing nobody should be shown: return
a table.

## Reach

One view, read twice by the screen:

- **the parameter is null**: one row per thing that can be picked, `layer` = `choice`;
- **the parameter is the `id` of the thing picked**: one row per way from it to a table, `layer` = `action` or `job`.

Both answers have the same columns; a column that does not apply is `null`.

| Column | Holds | |
|---|---|---|
| `layer` | `choice`, `action` or `job` | required |
| `element` | the node: the thing to pick, then the entry point or the job the way starts from | required |
| `data` | the node of the table or view reached; null on a choice | required |
| `confirmed` | false when the way is only possible: set apart, « à confirmer », in no count. Always false on a choice | required |
| `writes` | true when it can write, false when it only reads | required |
| `path` | list of natural keys from `element` to `data`: it gives the code and its domains | required |
| `count` | on a choice, how many distinct tables all its ways reach, confirmed or not: the order of the list, shown as « jusqu'à N tables » | useful |
| `title`, `class`, `widget`, `file` | names of a screen: its title, its class, `menu` for a window's menu, its file | useful |
| `button`, `kind`, `part` | the label of an action, its kind, its application | useful |
| `level` | `hypothesis` when a link of the way is one, else `asserted` | useful |
| `operations`, `code`, `place`, `launchers`, `may_write`, `program`, `through` | details of the sheet; `launchers`: how many jobs share the program of the way | optional |

A short view of this form (screens to tables), to start from:

```cypher
OPTIONAL MATCH (a:Node)-[c:CONTAINS]->(b:Node) USING INDEX SEEK a:Node(graph_id, natural_key)
WHERE a.graph_id = 'anchors' AND a.natural_key = $application AND c.link_type = 'application_contains' AND NOT c.retired AND NOT b.retired
WITH collect(b.natural_key) + [$application] AS anchors
MATCH (g:Graph) WHERE g.id >= '' AND any(s IN anchors WHERE s IN g.scope) AND g.ontology IN ['web_ui', 'database']
WITH collect(CASE g.ontology WHEN 'web_ui' THEN g.id END) AS ui, collect(CASE g.ontology WHEN 'database' THEN g.id END) AS bases
CALL (ui, bases) {
  WITH ui, bases WHERE $subject IS NULL
  MATCH (s:Node) USING INDEX SEEK s:Node(graph_id, type, retired)
  WHERE s.graph_id IN ui AND s.type = 'template' AND s.retired = false
  CALL (s, bases) {
    MATCH (s)-[q:DEPENDS_ON]->(e:Node)-[r:DEPENDS_ON]->(d:Node)
    WHERE q.link_type IN ['submits_to', 'calls_ajax', 'navigates'] AND NOT q.retired AND NOT e.retired
      AND r.link_type = 'reaches_data' AND NOT r.retired AND d.graph_id IN bases AND NOT d.retired
    RETURN count(DISTINCT d) AS count
  }
  RETURN 'choice' AS layer, s AS element, null AS data, null AS operations, null AS path, null AS level, count
  UNION ALL
  WITH ui, bases WHERE $subject IS NOT NULL
  MATCH (s:Node) USING INDEX SEEK s:Node(id) WHERE s.id = $subject AND s.graph_id IN ui
  MATCH (s)-[q:DEPENDS_ON]->(e:Node)-[r:DEPENDS_ON]->(d:Node)
  WHERE q.link_type IN ['submits_to', 'calls_ajax', 'navigates'] AND NOT q.retired AND NOT e.retired
    AND r.link_type = 'reaches_data' AND NOT r.retired AND d.graph_id IN bases AND NOT d.retired
  RETURN DISTINCT 'action' AS layer, e AS element, d AS data, r.operations AS operations, r.path AS path,
    CASE WHEN 'hypothesis' IN [q.confidence, r.confidence] THEN 'hypothesis' ELSE 'asserted' END AS level, null AS count
}
RETURN layer, element, data, data IS NOT NULL AS confirmed, operations,
  any(o IN coalesce(operations, []) WHERE NOT o IN ['select', 'lock', 'nextval']) AS writes, path, level, count,
  coalesce(element.title, head(element.code_titles)) AS title, head(element.classes) AS class, element.widget_kind AS widget,
  coalesce(element.declared_in, element.path) AS file, head(element.control_labels) AS button, element.kind AS kind,
  element.application AS part
ORDER BY layer, element.natural_key, data.natural_key
LIMIT 10001
```

Parameters: `application:anchor`, `subject:string?`. The first four lines matter: the screen gives the **platform**, whose graphs
are often those of the applications it contains. What this query leaves out, and `view:screen_reach`, the hub's own view of
this form, holds:

- **The jobs**: nodes `start_point` of the `batch` graphs, picked like a screen. `reaches_data` starts from the job itself,
  so `element` is the job on its own rows, `layer` = `job`. Its programs: `(code)-[:IMPLEMENTS]->(job)`, `code_implements`.
- **The programs many jobs share.** A program launched by at least ten jobs, and by one job in ten, chooses what it does
  from the job: a `path` through it proves nothing for one job. That way is not `confirmed`, unless another program of the
  same job, not shared, reaches the table by its calls (eight at most), then `data_access`. Walk forward once from the
  job's own programs and keep the tables found. Only the rows of the job picked need it, not the list of choices.
- **The entry points no screen leads to**, and the tables the code names without a definition read (gaps of `data_access`):
  neither is in the query above. Say it in the description, or add them.

Read `view:screen_reach` with `get_element` before you go beyond the short query; `view:table_use` holds the same rule from
the table.

**A view that keeps some of the tables only** (those a screen also writes, those of one domain) is still this form: the
screen says « Dans cette vue ». Its first sentence says which tables are kept. A row that needs two ways, the job's and a
screen's, is `confirmed` when both are. The form has no place for that other side: name in the description the view that
gives it.

**Check the numbers.** A way read from the screen must be found from the table: pick two or three, a job among them, and
compare `operations`, `writes` and `confirmed` with `view:table_use` on that table.
