package com.toyapp.engine.actions;

import com.toyapp.backend.BillingClient;
import com.toyapp.engine.Action;

/** Calls an operation of the billing back end (SOAP). */
public class CallBillingAction implements Action {

    private BillingClient client;
    private String operation;

    public void setClient(BillingClient client) {
        this.client = client;
    }

    public void setOperation(String operation) {
        this.operation = operation;
    }

    @Override
    public void perform(Object request) {
        client.call(operation, request);
    }
}
