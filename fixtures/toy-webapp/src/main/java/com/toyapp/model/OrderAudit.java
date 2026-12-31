package com.toyapp.model;

import java.util.Date;

/** An audit row of an order, mapped by hibernate/OrderAudit.hbm.xml (second schema, listed by hibernate-audit.cfg.xml). */
public class OrderAudit {

    private long id;
    private String orderId;
    private Date at;

    public OrderAudit() {
    }

    public OrderAudit(String orderId) {
        this.orderId = orderId;
        this.at = new Date();
    }

    public long getId() {
        return id;
    }

    public String getOrderId() {
        return orderId;
    }

    public Date getAt() {
        return at;
    }
}
