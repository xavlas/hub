package com.toyapp.engine.checks;

import com.toyapp.engine.Check;
import com.toyapp.model.Order;
import com.toyapp.service.CustomerService;

/** The customer of an order is active. */
public class CustomerActiveCheck implements Check {

    private CustomerService customers;

    public void setCustomers(CustomerService customers) {
        this.customers = customers;
    }

    @Override
    public void verify(Object request) {
        Order order = (Order) request;
        if (!customers.isActive(order.getCustomerId())) {
            throw new IllegalStateException("customer.inactive");
        }
    }
}
