package com.toyapp.service;

import com.toyapp.engine.Engine;
import com.toyapp.model.Invoice;
import com.toyapp.model.Order;

public class InvoiceService {

    private final Engine engine = Engine.instance();

    public Invoice issue(Order order) {
        Invoice invoice = new Invoice(order);
        engine.run("INVOICE_ISSUE", invoice);
        return invoice;
    }

    public String totalText(Invoice invoice) {
        return invoice.getTotal().toPlainString();
    }
}
