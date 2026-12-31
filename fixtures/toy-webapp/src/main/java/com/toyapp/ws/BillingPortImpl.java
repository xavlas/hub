package com.toyapp.ws;

import javax.jws.WebService;

import com.toyapp.service.OrderService;

@WebService(endpointInterface = "com.toyapp.ws.BillingPort")
public class BillingPortImpl implements BillingPort {

    private final OrderService orders = new OrderService();

    @Override
    public boolean notifyOrderCancelled(String orderId) {
        orders.cancel(orders.find(orderId));
        return true;
    }
}
