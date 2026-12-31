package com.toyapp.model;

import java.math.BigDecimal;

/** An order, mapped by hibernate/Order.hbm.xml. */
public class Order {

    private String id;
    private String customerId;
    private BigDecimal amount;
    private String status;
    private String note;

    public Order() {
    }

    public Order(String customerId, String amount) {
        this.customerId = customerId;
        this.amount = new BigDecimal(amount);
        this.status = "OPEN";
    }

    public String getId() {
        return id;
    }

    public String getCustomerId() {
        return customerId;
    }

    public BigDecimal getAmount() {
        return amount;
    }

    public String getStatus() {
        return status;
    }

    public String getNote() {
        return note;
    }
}
