package com.toyapp.ws;

import javax.jws.WebService;

import com.toyapp.service.OrderService;

@WebService(endpointInterface = "com.toyapp.ws.ShippingService")
public class ShippingServiceImpl implements ShippingService {

    private final OrderService orders = new OrderService();

    @Override
    public String quote(String orderId) {
        return orders.status(orderId).get("status");
    }

    @Override
    public String track(String parcelId) {
        return parcelId;
    }
}
