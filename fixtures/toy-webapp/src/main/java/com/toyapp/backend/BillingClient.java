package com.toyapp.backend;

/** SOAP client of the billing back end. */
public class BillingClient {

    private String endpoint;

    public void setEndpoint(String endpoint) {
        this.endpoint = endpoint;
    }

    public Object call(String operation, Object payload) {
        return endpoint + "#" + operation + ":" + payload;
    }
}
