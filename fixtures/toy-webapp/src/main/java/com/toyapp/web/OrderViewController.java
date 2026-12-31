package com.toyapp.web;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;

/** Views returned as the constants of another class, and as the branches of a conditional expression. */
@Controller
public class OrderViewController {

    @GetMapping("/orders/open")
    public String open() {
        return Views.ORDER_LIST;
    }

    @GetMapping("/orders/form")
    public String form(@RequestParam("id") String id) {
        return id.isEmpty() ? Views.ORDER_EDIT : Views.ORDER_LIST;
    }

    @GetMapping("/orders/other")
    public String other(@RequestParam("view") String view) {
        String name = view.trim();
        return name;
    }
}
