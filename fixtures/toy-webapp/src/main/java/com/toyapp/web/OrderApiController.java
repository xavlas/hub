package com.toyapp.web;

import java.util.Map;

import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.toyapp.service.OrderService;

/** JSON for the Vue components. */
@RestController
@RequestMapping("/api/orders")
public class OrderApiController {

    private final OrderService orders = new OrderService();

    @RequestMapping(value = "/status", method = RequestMethod.GET)
    public Map<String, String> status(@RequestParam("id") String id) {
        return orders.status(id);
    }
}
