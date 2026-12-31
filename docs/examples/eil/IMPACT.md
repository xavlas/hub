# Impact analysis: Cancel only an open order that is not invoiced

| | |
|---|---|
| Question | I must change the rule « Cancel only an open order that is not invoiced »: where does it apply, what must be changed or retested? |
| Rule | Cancel only an open order that is not invoiced (`rule:order-details:cancel-only-an-open-order-that-is-not-invoiced`), graph `functional/toyapp`, status `hypothesis` |
| Application | `application:toyapp` |
| Date | 2026-10-21 |
| Written by | the orchestrator answering an impact question (`skills/kanopai-answer`) on the toy (rehearsal) |

## 1. The rule and its sources

The specification says an order is cancelled only while its status is OPEN and it has not been invoiced; the cancellation runs the validation step of the order as the creation does (SPEC-TOY §3.1).

| Source | Section | Requirement | What it says |
|---|---|---|---|
| `document:SPEC-TOY` (Toyapp order handling, version 1.0) | §3.1.1 | `TOY-CAN-010` | An order can be cancelled only while its status is OPEN. |
| `document:SPEC-TOY` (Toyapp order handling, version 1.0) | §3.1.2 | `TOY-CAN-020` | An order that has been invoiced cannot be cancelled. An order is invoiced from the moment ORDERS.INVOICED_AT is filled. |
| `document:SPEC-TOY` (Toyapp order handling, version 1.0) | §3.1.3 | `TOY-CAN-030` | The cancellation runs the validation step of the order, as the creation does, so the customer of the order must be active (CUSTOMER.IS_ACTIVE). |

## 2. What to change

| Graph | Type | Element (`key`) | Why (via) | Status |
|---|---|---|---|---|
| functional | screen | Order details (`screen:order-details`) | applies the rule (`realizes_rule`, 1 hop) | hypothesis |
| functional | treatment | ORDER_CANCEL (`treatment:ORDER_CANCEL`) | applies the rule (`realizes_rule`, 1 hop) | hypothesis |
| technical | class | com.toyapp.engine.checks::CustomerActiveCheck (`class:src/main/java/com/toyapp/engine/checks/CustomerActiveCheck.java#com.toyapp.engine...`) | implements it (`code_implements`, 1 hop) | asserted |
| technical | method | com.toyapp.service::OrderService::cancel (`method:src/main/java/com/toyapp/service/OrderService.java#com.toyapp.service::OrderServ...`) | implements it (`code_implements`, 1 hop) | asserted |
| technical | method | com.toyapp.web::OrderResource::cancel (`method:src/main/java/com/toyapp/web/OrderResource.java#com.toyapp.web::OrderResource::c...`) | implements it (`code_implements`, 1 hop) | asserted |
| technical | component | src/main/webapp/js/components/OrderStatus.vue::OrderStatus (`component:src/main/webapp/js/components/OrderStatus.vue#src/main/webapp/js/components/O...`) | implements it (`code_implements`, 2 hops) | asserted |
| transaction_engine | check | CustomerActiveCheck (`check:validateOrderStep/CustomerActiveCheck`) | implements it (`code_implements`, 2 hops) | asserted |
| web_ui | entry_point | POST /ws/orders/{id}/cancel (`entry_point:POST:/ws/orders/{id}/cancel`) | implements it (`code_implements`, 2 hops) | asserted |

## 3. What is only reached (to retest)

| Graph | Type | Element (`key`) | Reached through (via, hops) | Status |
|---|---|---|---|---|
| database | table | CUSTOMER (`table:CUSTOMER`) | `contains`, 2 | asserted |
| database | table | ORDERS (`table:ORDERS`) | `contains`, 2 | asserted |
| functional | business_rule | Only open orders are listed (`rule:open-orders:only-open-orders-are-listed`) | `uses_data`, 2 | hypothesis |
| functional | treatment | ORDER_CREATE (`treatment:ORDER_CREATE`) | `uses_data`, 2 | hypothesis |
| technical | class | com.toyapp.service::OrderService (`class:src/main/java/com/toyapp/service/OrderService.java#com.toyapp.service::OrderService`) | `contains`, 2 | asserted |
| technical | class | com.toyapp.web::OrderResource (`class:src/main/java/com/toyapp/web/OrderResource.java#com.toyapp.web::OrderResource`) | `contains`, 2 | asserted |
| technical | field | com.toyapp.engine.checks::CustomerActiveCheck::customers (`field:src/main/java/com/toyapp/engine/checks/CustomerActiveCheck.java#com.toyapp.engine...`) | `contains`, 2 | asserted |
| technical | field | com.toyapp.model::Customer::active (`field:src/main/java/com/toyapp/model/Customer.java#com.toyapp.model::Customer::active`) | `row_mapping`, 2 | asserted |
| technical | field | com.toyapp.model::Order::status (`field:src/main/java/com/toyapp/model/Order.java#com.toyapp.model::Order::status`) | `row_mapping`, 2 | asserted |
| technical | method | com.toyapp.dao::OrderDao::findOpen (`method:src/main/java/com/toyapp/dao/OrderDao.java#com.toyapp.dao::OrderDao::findOpen`) | `embedded_sql`, 2 | asserted |
| technical | method | com.toyapp.engine.checks::CustomerActiveCheck::setCustomers (`method:src/main/java/com/toyapp/engine/checks/CustomerActiveCheck.java#com.toyapp.engin...`) | `contains`, 2 | asserted |
| technical | method | com.toyapp.engine.checks::CustomerActiveCheck::verify (`method:src/main/java/com/toyapp/engine/checks/CustomerActiveCheck.java#com.toyapp.engin...`) | `contains`, 2 | asserted |
| technical | namespace | com.toyapp.engine.checks (`namespace:src/main/java/com/toyapp/engine/checks/CustomerActiveCheck.java#com.toyapp.en...`) | `contains`, 2 | asserted |

## 4. Data

| Column or table | Access | Used by | Also used by (other rules, treatments, screens to retest) |
|---|---|---|---|
| `column:CUSTOMER.IS_ACTIVE` | read (`uses_data`) | the rule, through `treatment:ORDER_CANCEL` and `screen:order-details` | Only open orders are listed (`rule:open-orders:only-open-orders-are-listed`), ORDER_CREATE (`treatment:ORDER_CREATE`) |
| `column:ORDERS.STATUS` | read (`uses_data`) | the rule, through `treatment:ORDER_CANCEL` and `screen:order-details` | Only open orders are listed (`rule:open-orders:only-open-orders-are-listed`), ORDER_CREATE (`treatment:ORDER_CREATE`) |

## 5. Gaps

| What is missing | Where it comes from | What to do |
|---|---|---|
| `unresolved:class:OrderOpenCheck` (unresolved_reference, via `code_implements`) | the specification names it; no graph of the application holds it | ask the team whether it exists outside the repository, else record it as work to do; it stays a declared gap until then |
| `unresolved:column:ORDERS.INVOICED_AT` (unresolved_reference, via `uses_data`) | the specification names it; no graph of the application holds it | ask the team whether it exists outside the repository, else record it as work to do; it stays a declared gap until then |

## 6. Questions for the experts

- The rule, its screen and its treatment are `hypothesis` (stated by the specification, not yet confirmed in a workshop): confirm them with the business before the change.
- `OrderOpenCheck` (the check the specification names for the open status) and `ORDERS.INVOICED_AT` (the invoiced date) exist nowhere in the code or the schema read: is the rule enforced today, and where?
- The code implementing the rule is `CustomerActiveCheck` and `OrderService.cancel` (asserted, from the code): does the architect agree that the invoiced condition is absent from the code?

## 7. What this analysis read

| Graph | Version | Read on |
|---|---|---|
| `functional/toyapp` | functional@1.0.0 v1 | 2026-10-21 |
| `process/toyapp` | process@1.0.0 v1 | 2026-10-21 |
| `web_ui/toyapp` | web_ui@1.1.0 v1 | 2026-10-21 |
| `transaction_engine/toyapp` | transaction_engine@1.0.0 v1 | 2026-10-21 |
| `data_access/toyapp` | data_access@1.3.0 v1 | 2026-10-21 |
| `database/toyapp` | database@1.1.0 v1 | 2026-10-21 |
| `database/toyapp-audit` | database@1.1.0 v1 | 2026-10-21 |
| `technical/toyapp` | technical@1.0.0 v1 | 2026-10-21 |

Views run: `view:rule_perimeter` and `view:rule_map` with `application = application:toyapp`, `rule = rule:order-details:cancel-only-an-open-order-that-is-not-invoiced`; rows: 31; truncated: no. Graphs missing: none.
