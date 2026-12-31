# Toyapp order handling: functional specification

| Field | Value |
|---|---|
| Reference | SPEC-TOY |
| Version | 1.0 |
| State | Approved |
| Issued on | 2026-10-01 |
| Application | toyapp (orders, customers, invoices) |

This document is invented for the demonstrator. It describes the order handling of the toy web application in
`fixtures/toy-webapp`, and it holds no client material. Section numbers are stable: other documents cite them
("§3.2"). Requirement identifiers have the form `TOY-<area>-<number>`.

## 1. Introduction

### 1.1 Purpose

This specification states what a user sees and what the application refuses when orders are listed, created and
cancelled. It is the functional source of the four business rules of section 3.

### 1.2 Vocabulary

An order belongs to one customer and has an amount and a status. The status is `OPEN` from creation until the order
is cancelled or archived. A customer has a credit limit and an active flag. All screens belong to the module
Orders.

## 2. Screens and treatments

### 2.1 Screen "Open orders"

| ID | Short description | Description |
|---|---|---|
| TOY-SCR-010 | List of open orders | The screen "Open orders" shows one line per open order with its amount, and a link to edit it and a link to its details. The count of open orders is shown under the table. |

### 2.2 Screen "Order details"

| ID | Short description | Description |
|---|---|---|
| TOY-SCR-020 | Details and actions | The screen "Order details" shows the status of one order and offers two actions: Print, which produces the invoice, and Cancel, which runs the treatment ORDER_CANCEL (§2.5). Cancel is subject to the rule of §3.1. |

### 2.3 Screen "Edit an order"

| ID | Short description | Description |
|---|---|---|
| TOY-SCR-030 | Create or edit an order | The screen "Edit an order" has a customer field and an amount field. Save runs the treatment ORDER_CREATE (§2.4). Save is subject to the rules of §3.2 and §3.3. |

### 2.4 Treatment ORDER_CREATE

| ID | Short description | Description |
|---|---|---|
| TOY-TRT-010 | Create an order | The treatment ORDER_CREATE validates the order, saves it with the status `OPEN`, and asks billing to create the invoice. Validation applies the rules of §3.2 and §3.3: when a check fails, nothing is saved. |

### 2.5 Treatment ORDER_CANCEL

| ID | Short description | Description |
|---|---|---|
| TOY-TRT-020 | Cancel an order | The treatment ORDER_CANCEL validates the cancellation (§3.1), sets the status of the order to `CANCELLED`, notifies the customer with the message "order.cancelled", and notifies billing. |

## 3. Business rules

### 3.1 Cancel only an open order that is not invoiced

#### 3.1.1 Only an open order

| ID | Short description | Description |
|---|---|---|
| TOY-CAN-010 | Only an open order | An order can be cancelled only while its status is `OPEN`. A cancelled or archived order is never cancelled again. |

#### 3.1.2 Only a not invoiced order

| ID | Short description | Description |
|---|---|---|
| TOY-CAN-020 | Only a not invoiced order | An order that has been invoiced cannot be cancelled. An order is invoiced from the moment its invoice date `ORDERS.INVOICED_AT` is filled. |

#### 3.1.3 The customer is still active

| ID | Short description | Description |
|---|---|---|
| TOY-CAN-030 | The customer is still active | The cancellation runs the validation step of the order, as the creation does, so the customer of the order must be active (`CUSTOMER.IS_ACTIVE`). |

When one of these three conditions fails, the cancellation is refused with a message and the order is unchanged. The
rule is applied by the screen "Order details" and by the treatment ORDER_CANCEL.

### 3.2 Refuse a customer over its credit limit

#### 3.2.1 Credit limit

| ID | Short description | Description |
|---|---|---|
| TOY-CRD-010 | Credit limit | An order is refused when its amount is above the credit limit of its customer (`CUSTOMER.CREDIT_LIMIT`). The message is "customer.credit.limit". |

The rule is applied by the screen "Edit an order" and by the treatment ORDER_CREATE.

### 3.3 The amount of an order is strictly positive

#### 3.3.1 Positive amount

| ID | Short description | Description |
|---|---|---|
| TOY-AMT-010 | Positive amount | An order whose amount (`ORDERS.AMOUNT`) is zero or negative is refused. The message is "order.amount.positive". |

The rule is applied by the screen "Edit an order" and by the treatment ORDER_CREATE.

### 3.4 Only open orders are listed

#### 3.4.1 Open orders only

| ID | Short description | Description |
|---|---|---|
| TOY-OPN-010 | Open orders only | The screen "Open orders" lists the orders whose status (`ORDERS.STATUS`) is `OPEN`, and no other. |

## 4. Data

### 4.1 Orders

The table ORDERS holds `ORDER_ID`, `CUSTOMER_ID`, `AMOUNT` and `STATUS`. Section 3.1 also relies on an invoice date
`INVOICED_AT`, which the table must hold (open point 5.1).

### 4.2 Customers

The table CUSTOMER holds `CUSTOMER_ID`, `NAME`, `IS_ACTIVE` and `CREDIT_LIMIT`.

## 5. Open points

### 5.1 The invoice date

The column `ORDERS.INVOICED_AT`, needed by requirement TOY-CAN-020, is to be added to the table ORDERS by the next
database delivery. Until then the rule of §3.1 cannot check that an order is not invoiced.

### 5.2 A check dedicated to the status

Requirements TOY-CAN-010 and TOY-CAN-020 are to be enforced by a check class named `OrderOpenCheck`, run by the
validation step of the cancellation. It does not exist yet.
