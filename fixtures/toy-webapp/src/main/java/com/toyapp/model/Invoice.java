package com.toyapp.model;

import java.math.BigDecimal;

public class Invoice {

    private final Order order;
    private BigDecimal total;

    public Invoice(Order order) {
        this.order = order;
        this.total = order.getAmount();
    }

    public Order getOrder() {
        return order;
    }

    public BigDecimal getTotal() {
        return total;
    }
}
