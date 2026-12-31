package com.toyfront.gateway;

import org.springframework.cloud.openfeign.FeignClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;

/** A declarative client of the customer resource of the order application. */
@FeignClient(name = "customers", url = "${customers.base-url}")
public interface CustomersClient {

    @GetMapping("/ws/rest/customers/{id}")
    String card(@PathVariable("id") String id);
}
