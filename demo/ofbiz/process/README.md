# The order-to-cash service map of OFBiz (demo only)

`order-to-cash.ndjson` is the as-is **order to cash** of Apache OFBiz (`release24.09`) as one process of the graph
`process/ofbiz-order`, in `process@1.2.0` (since `docs/PROCESS-GATEWAYS-BRIEF.md`: only the header changed, the hub
starts the graph fresh), written by one agent run with `skills/kanopai-process` from the OFBiz
documentation and the graphs the demo readers loaded (`docs/OFBIZ-DEMO-BRIEF.md`, decision 7; `docs/DECISIONS.md`
22.7). It is a delta, not a reader: nothing here runs. It lives under `demo/`, so it never enters the field zip.

The file is NDJSON: the header on the first line (`graph`, `ontology`, `title`, `scope: ["application:ofbiz-order"]`,
the `perimeter`, `replace_scope: "graph"`, `on_behalf_of: {person: "operator"}`, `tool: kanopai-process`), then one item
per line. `validate_delta` as the principal `process` answers valid, 0 errors, 0 warnings, and the offline checks of
`producers/process` find nothing either.

## What the map holds

A sales order entered by a customer service representative (CSR) in the order manager, its payment authorized and the
order approved or rejected, picked, packed and shipped in the Facility Manager, invoiced when the shipment is packed,
its payment captured, or received and applied by the accounting.

| Element | Count |
|---|---|
| Lanes | 5: customer or order taker (CSR), order manager, warehouse (Facility Manager), accounting (actors), OFBiz (system) |
| Tasks | 19: 5 for the order taker, 2 for the order manager, 3 for the warehouse, 2 for the accounting, 7 for the system |
| Events | 3: start "Customer order received", ends "Order rejected" and "Order shipped and paid" |
| Gateways | 6: exclusive "Is payment term preauthorized?", "Is payment authorized?", "Payment received?" and the merge "Payment settled"; parallel "Shipment packed" (split) and "Shipped and paid" (join) |
| Sequence flows | 30, the conditions on the outgoing flows of the exclusive gateways |
| Other structure | 5 `process_contains`, 28 `lane_member`, 1 `starts_with`, 2 `ends`, 1 `message_flow` (the confirmation mail) |

The links to the other graphs (246 links in all, 282 items with the 36 nodes):

| Link | Count | To |
|---|---|---|
| `ui_realizes` | 61 | 41 in `web_ui/ofbiz-order` (order entry screens, Order View, the controller requests), 13 in `web_ui/ofbiz-product` (picking, packing, shipment), 7 in `web_ui/ofbiz-accounting` (authorize transaction, payment applications) |
| `engine_realizes` | 25 | services and SECA actions: 10 in `transaction_engine/ofbiz-order`, 8 in `-product`, 7 in `-accounting` |
| `implemented_by` | 32 | 30 Java methods and minilang files of `technical/ofbiz`, 2 declared gaps |
| `uses_data` | 61 | 40 entities of `database/ofbiz` (21 read, 30 write, 10 read and write) |

Every task has at least one incoming `implements` link. The user tasks are realized by their screens and requests; the
system tasks (store, reject, complete the order, create the invoice, capture the payment) have no screen and are
realized by the services and the ECA rules that run them (the invoice on `SHIPMENT_PACKED`, the capture on
`INVOICE_READY`, the completion on `ITEM_COMPLETED`). The five order entry tasks call no service of their own: they fill
the session cart, so they have no `engine_realizes`. "Review and create the order" has no `uses_data`: the order is
written by the next task, "Store the order".

### Gaps

Two `unresolved_reference` nodes, each with its `implemented_by` link declared as a gap of reason `unsupported_format`:
the Groovy files `applications/product/src/main/groovy/org/apache/ofbiz/product/shipment/ShipmentServices.groovy`
(`updateShipment`, so "Ship the shipment") and
`applications/accounting/src/main/groovy/org/apache/ofbiz/accounting/payment/PaymentServices.groovy`
(`createPaymentApplication`, so "Apply the payment to the invoice"). CodeGraph did not index the Groovy of OFBiz:
`technical/ofbiz` has no node for them and `data_access/ofbiz` lists them as `unindexed_file`. Both tasks keep their
screens and services.

### Levels

Every item is at `hypothesis`. The process principal declares `document` and `inference`; there is no
`functional/ofbiz-order` graph, so the `document` evidence targets the AsciiDoc file by `uri` (with the section and lines
as citation) and the hub counts it as `inference`. Each link to another graph carries a second `inference` evidence
targeting the element it points to, with the search that found it (`find_elements`, `traverse`, the `code_implements` of
an entry point, the `class` of a service, the data access of a method). The workshop of the product owner confirms or
corrects the steps; the elevation producer can then raise the `implemented_by` and `uses_data` links with code evidence.

In `process@1.2.0` a gateway or an event may also be realised by the code (`implemented_by` from a method) or by the
transaction engine (`engine_realizes` from a service or an action). The first run links none: the gateways and the
events carry what it found in their `description` (« Is payment term preauthorized? » names
`CheckOutHelper.processPayment`). The second agentic pass (`skills/kanopai-resolve`, family « Éléments de processus non
réalisés ») does it as the principal `agent`, which writes `process/*` since that chantier: for a gateway the method
that holds the condition, for an event the method or the service that changes the state, with `code` evidence on the
technical node citing the file and the line; the link is then `asserted` and the gateway or the event asserted by its
realisation. The lanes and the process are not code: the pass leaves a verdict `unresolvable` whose note says what a
person must confirm.

## Sources

- The order documentation, `applications/order/src/docs/asciidoc/order.adoc` and its `_include/` files: the create order
  diagrams (backend levels 1 to 3), the order status diagram (`manage-order-status.png`: the two payment decisions and
  the end states), the payment terms and credit card diagrams, the help of Order Entry Init, Add Item(s) to cart, the
  shipping, option and payment settings, Order confirmation and Order View (payment, shipment, warehouse fulfillment).
- The accounting documentation, `applications/accounting/src/docs/asciidoc/_include/`: invoices (created when the
  shipment is Packed), payments ([Receive Payment] from Order View), payment gateway, authorize and capture
  transactions, payment applications. The product documentation: `applications/product/src/docs/asciidoc/facility.adoc`.
- The graphs of the demo hub: `web_ui/ofbiz-order`, `web_ui/ofbiz-product`, `web_ui/ofbiz-accounting`,
  `transaction_engine/ofbiz-order`, `-product`, `-accounting`, `technical/ofbiz`, `data_access/ofbiz`, `database/ofbiz`;
  and, to settle three points, the code itself: `CheckOutHelper.processPayment` (authorize, then approve or reject),
  the request chain of `processorder` in the order manager's `controller.xml`, the approve form of `OrderInfo.ftl`.

What the map leaves out is in the header's `perimeter.excludes`: the eCommerce storefront, purchase orders, quotes,
requests and returns, order update, hold and cancellation, the quick ship and quick finalize shortcuts, drop shipments
and digital goods, billing and financial accounts, the general ledger postings, the party manager steps and coupon
codes.

## Submit it

The orchestrator submits; an agent run only validates. From the unzipped hub folder, with the launcher (the key of the
principal `process` comes from `config/kanopai.env`):

```sh
./kanopai.sh producer process validate <repo>/demo/ofbiz/process/order-to-cash.ndjson
ON_BEHALF_OF=operator ./kanopai.sh producer process submit <repo>/demo/ofbiz/process/order-to-cash.ndjson
```

or with the demo helper, which reads the key itself:

```sh
node demo/ofbiz/load/mcp.ts <hub dir> process submit demo/ofbiz/process/order-to-cash.ndjson
```

The graph is new and the delta adds only, so the submission should be applied without review. The process then shows in
`/app` (route `/app/processus/process%2Fofbiz-order/order-to-cash`) and its tasks, at `hypothesis`, come as questions
in the queue of `application:ofbiz-order`. A later run restates the whole process (`replace_scope: "graph"`).
