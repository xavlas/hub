package shop.web;

import java.util.List;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.bind.annotation.*;
import shop.entity.Order;
import shop.service.OrderService;

@RestController
@RequestMapping("/orders")
public class OrderController {

    @Autowired
    private OrderService orderService;

    @GetMapping("/{id}")
    public Order get(@PathVariable String id) {
        return orderService.find(id);
    }

    @PostMapping
    public Order create(@RequestBody Order order) {
        return orderService.create(order);
    }

    @GetMapping("/account/{accountId}")
    public List<Order> byAccount(@PathVariable String accountId) {
        return orderService.byAccount(accountId);
    }

    @DeleteMapping("/{id}")
    public void cancel(@PathVariable String id) {
        orderService.cancel(id);
    }
}
