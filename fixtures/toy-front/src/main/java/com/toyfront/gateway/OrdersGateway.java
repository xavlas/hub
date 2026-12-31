package com.toyfront.gateway;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpMethod;
import org.springframework.web.client.RestTemplate;

/** The front's back end calls the order application over HTTP. */
public class OrdersGateway {

    private static final String SAVE = "/order.do?task=save";

    private final RestTemplate restTemplate = new RestTemplate();

    @Value("${orders.base-url}")
    private String ordersBase;

    public String status(String id) {
        return restTemplate.getForObject(ordersBase + "/ws/orders/" + id + "/status", String.class);
    }

    public void cancel(String id) {
        restTemplate.exchange(ordersBase + "/ws/orders/{id}/cancel", HttpMethod.POST, HttpEntity.EMPTY, Void.class, id);
    }

    public String save(Object form) {
        return restTemplate.postForObject(ordersBase + SAVE, form, String.class);
    }

    public String quote(Object envelope) {
        return restTemplate.postForObject(ordersBase + "/ws/shipping", envelope, String.class);
    }

    public String invoice(String id) {
        return restTemplate.getForObject(ordersBase + "/ws/orders/" + id + "/invoice", String.class);
    }

    public void forget(String id) {
        restTemplate.delete(ordersBase + "/ws/orders/" + id + "/status");
    }
}
