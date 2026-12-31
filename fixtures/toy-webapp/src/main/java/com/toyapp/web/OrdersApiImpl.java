package com.toyapp.web;

import com.toyapp.api.OrdersApi;

/** Implements the interface generated at build from webapp/openapi/orders.json (not in the repository). */
public class OrdersApiImpl implements OrdersApi {

    public String getOrder(String id) {
        return id;
    }
}
