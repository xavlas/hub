# Test book: Cancel only an open order that is not invoiced

Scope: change of the rule `rule:order-details:cancel-only-an-open-order-that-is-not-invoiced` on `application:toyapp`; graphs read: `functional/toyapp` v1, `process/toyapp` v1, `web_ui/toyapp` v1, `transaction_engine/toyapp` v1, `data_access/toyapp` v1, `database/toyapp` v1, `database/toyapp-audit` v1, `technical/toyapp` v1. Each test is **to replay** after the change; the expected effect is what the cited requirement says.

## 1. By screen

### Order details (`screen:order-details`)

| # | Test to replay | Data needed | Expected effect of the rule | Acceptance criteria | Source |
|---|---|---|---|---|---|
| S1 | Open the details of an order whose status is OPEN and press Cancel | one row of ORDERS with STATUS = OPEN, its CUSTOMER row with IS_ACTIVE = 1 | the cancellation runs; the status leaves OPEN | the order is no longer listed on « Open orders » | TOY-CAN-010, §3.1.1 |
| S2 | Open the details of an order whose status is not OPEN and press Cancel | one row of ORDERS with STATUS = CLOSED | the cancellation is refused with the rule's message | the status is unchanged | TOY-CAN-010, §3.1.1 |
| S3 | Open the details of an invoiced order and press Cancel | an invoiced order (the invoiced date is a gap: ORDERS.INVOICED_AT is not in the schema read) | the cancellation is refused | the status is unchanged | TOY-CAN-020, §3.1.2 (not testable yet, see section 5) |
| S4 | Open the details of an order of an inactive customer and press Cancel | CUSTOMER.IS_ACTIVE = 0 | the validation step refuses (CustomerActiveCheck) | the status is unchanged | TOY-CAN-030, §3.1.3 |

## 2. By entry point

### POST /ws/orders/{id}/cancel (`entry_point:POST:/ws/orders/{id}/cancel`)

| # | Test to replay | Data needed | Expected effect of the rule | Acceptance criteria | Source |
|---|---|---|---|---|---|
| E1 | Call the cancellation route with the id of an OPEN order | as S1 | HTTP 200, the status leaves OPEN | the order is no longer listed by `GET /ws/orders/{id}/status` as OPEN | TOY-CAN-010 |
| E2 | Call it with the id of a CLOSED order | as S2 | the rule's refusal in the response | the status is unchanged | TOY-CAN-010 |

## 3. By transaction (engine)

### cancelOrderTransaction, step validateOrderStep (`check:validateOrderStep/CustomerActiveCheck`)

| # | Test to replay | Data needed | Expected effect of the rule | Acceptance criteria | Source |
|---|---|---|---|---|---|
| T1 | Run the cancel transaction on an order of an active customer | CUSTOMER.IS_ACTIVE = 1 | the check passes, the Cancel step runs and notifies the customer | the notification is sent | TOY-CAN-030 |
| T2 | Run it on an order of an inactive customer | CUSTOMER.IS_ACTIVE = 0 | the check refuses before the Cancel step | no notification | TOY-CAN-030 |

## 4. Rules that share the data

| # | Rule or element | Column shared | Test to replay |
|---|---|---|---|
| D18 | Only open orders are listed (`rule:open-orders:only-open-orders-are-listed`) | `column:ORDERS.STATUS` | replay the element after the change: the list of open orders and the creation treatment still read the status the same way |
| D19 | ORDER_CREATE (`treatment:ORDER_CREATE`) | `column:ORDERS.STATUS` | replay the element after the change: the list of open orders and the creation treatment still read the status the same way |

## 5. Not testable yet

- S3: the invoiced condition cannot be prepared: `ORDERS.INVOICED_AT` is absent from the schema read (gap `unresolved:column:ORDERS.INVOICED_AT`); ask the DBA or the team where the invoice date lives.
- The check `OrderOpenCheck` the specification names does not exist in the code (gap `unresolved:class:OrderOpenCheck`): the open-status condition is enforced nowhere the hub can see; S2 and E2 may fail today.
