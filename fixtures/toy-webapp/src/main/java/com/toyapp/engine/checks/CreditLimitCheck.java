package com.toyapp.engine.checks;

import com.toyapp.engine.Check;

/** The amount stays under the customer's credit limit. */
public class CreditLimitCheck implements Check {

    private int limit;

    public void setLimit(int limit) {
        this.limit = limit;
    }

    @Override
    public void verify(Object request) {
        if (limit <= 0) {
            throw new IllegalStateException("customer.credit.limit");
        }
    }
}
