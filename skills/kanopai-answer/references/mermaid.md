# From a view result to Mermaid

Open this when a picture of under about 50 nodes is asked. The text is built from the result of one view or one walk
and nothing else; the same result must give the same text. It is the rule the views pages apply for their Mermaid
export: when the two differ, the export wins.

## The rule

1. First line `flowchart LR`.
2. **One node per element** of kind `node`, by kernel `id`, no duplicate. Its id is `n_` and the natural key in lower
   case with every run of characters outside `a-z0-9` replaced by one `_`, leading and trailing `_` removed; two
   elements that give the same id get `_2`, `_3` in the order of rule 6. Its label is `"type: label"` in double quotes,
   with `#`, `"`, `<`, `>`, `&` replaced by `#35;`, `#quot;`, `#lt;`, `#gt;`, `#amp;` (`#` first) and a line break by
   a space: `  n_id["type: label"]`.
3. **One edge per link** whose two ends are among the nodes (a link with a missing end is left out), in the direction
   it is stored, labelled with its link type: `  n_from -->|"link type"| n_to`. The level of a link is not drawn:
   say under the picture which links are hypotheses.
4. **One class per kind of element**: `rule` (`business_rule`, `rule`), `screen`, `entry_point`, `transaction`,
   `step`, `check`, `code` (`class`, `method`, `function`, `file`, `module`, `procedure`, `package`, `package_body`,
   `trigger`, `sql_file`), `table` (`table`, `materialized_view`), `column`, `other` (every other type, `template`,
   `route`, `start_point`, `unresolved_object` included). One `  class n_a,n_b <class>` line per class that has members.
5. **The element the question is about** gets a last `  class <id> highlight`.
6. **Order**: nodes by natural key; edges by source id, target id, link type; then every `classDef` line in the order
   below, used or not; then the `class` lines in the same order, the `highlight` line last.
7. The one addition to the export: on a chain, a break (`no_code`, `no_data`) is a last node
   `n_break["break: no_data"]` linked from the last element reached. A map cut at 200 nodes says so in the sentence under the picture: it is not complete.

```
classDef rule fill:#fff4d6,stroke:#b7791f,color:#1a1a1a
classDef screen fill:#e0f0ff,stroke:#2b6cb0,color:#1a1a1a
classDef entry_point fill:#e6ffed,stroke:#2f855a,color:#1a1a1a
classDef transaction fill:#f3e8ff,stroke:#6b46c1,color:#1a1a1a
classDef step fill:#f3e8ff,stroke:#6b46c1,color:#1a1a1a
classDef check fill:#ffe9e0,stroke:#c05621,color:#1a1a1a
classDef code fill:#edf2f7,stroke:#4a5568,color:#1a1a1a
classDef table fill:#e2f7f5,stroke:#2c7a7b,color:#1a1a1a
classDef column fill:#f0fbfa,stroke:#2c7a7b,color:#1a1a1a
classDef other fill:#ffffff,stroke:#718096,color:#1a1a1a
classDef highlight stroke:#e53e3e,stroke-width:4px
```

## Example (toy application)

A rule applied by a screen, implemented by a method that reads a column:

```mermaid
flowchart LR
  n_column_orders_status["column: ORDERS.STATUS"]
  n_method_src_orderservice_java_orderservice_cancel["method: OrderService::cancel"]
  n_rule_order_details_cancel_only_an_open_order["business_rule: Cancel only an open order"]
  n_screen_order_details["screen: Order details"]
  n_method_src_orderservice_java_orderservice_cancel -->|"code_implements"| n_rule_order_details_cancel_only_an_open_order
  n_rule_order_details_cancel_only_an_open_order -->|"uses_data"| n_column_orders_status
  n_screen_order_details -->|"realizes_rule"| n_rule_order_details_cancel_only_an_open_order
  classDef rule fill:#fff4d6,stroke:#b7791f,color:#1a1a1a
  classDef screen fill:#e0f0ff,stroke:#2b6cb0,color:#1a1a1a
  classDef code fill:#edf2f7,stroke:#4a5568,color:#1a1a1a
  classDef column fill:#f0fbfa,stroke:#2c7a7b,color:#1a1a1a
  classDef highlight stroke:#e53e3e,stroke-width:4px
  class n_rule_order_details_cancel_only_an_open_order rule
  class n_screen_order_details screen
  class n_method_src_orderservice_java_orderservice_cancel code
  class n_column_orders_status column
  class n_rule_order_details_cancel_only_an_open_order highlight
```

(Keys shortened for reading; write the full natural keys as rule 2 says. The example keeps only the `classDef` lines
it uses; the rule writes all eleven.)

## In practice

- Above about thirty nodes, write a throwaway script (Node comes with the launcher) that reads the saved `run_view`
  result and prints the text, instead of typing it.
- Check the text renders (a Markdown preview with Mermaid) before handing it over.
- Above about 50 nodes nobody reads a Mermaid picture: narrow the question, group by part or layer, or write a
  standalone HTML page that opens without network.
- Never add an element the result does not hold, from memory or from the code; what the hub misses is written under
  the picture.
