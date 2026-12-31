package com.toyapp.engine.checks;

import java.math.BigDecimal;

import com.toyapp.engine.Check;
import com.toyapp.model.Order;

/** An order amount is strictly positive. */
public class AmountPositiveCheck implements Check {

    @Override
    public void verify(Object request) {
        Order order = (Order) request;
        if (order.getAmount().compareTo(BigDecimal.ZERO) <= 0) {
            throw new IllegalArgumentException("order.amount.positive");
        }
    }
}
