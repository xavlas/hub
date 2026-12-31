package com.toyapp.web;

import org.springframework.stereotype.Controller;
import org.springframework.ui.Model;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;

import com.toyapp.service.CustomerService;

@Controller
@RequestMapping("/customers")
public class CustomerController {

    private final CustomerService customers = new CustomerService();

    @GetMapping("/search")
    public String search(@RequestParam("q") String q, Model model) {
        model.addAttribute("customers", customers.search(q));
        return "customer/list";
    }

    @GetMapping("/{id}")
    public String card(@PathVariable("id") String id, Model model) {
        model.addAttribute("customer", customers.find(id));
        return "customer/card";
    }

    @PostMapping(value = "/{id}/delete")
    public String delete(@PathVariable("id") String id) {
        customers.delete(id);
        return "redirect:/customers/search?q=";
    }
}
