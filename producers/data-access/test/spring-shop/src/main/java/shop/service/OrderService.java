package shop.service;

import java.util.List;
import shop.entity.Order;

public interface OrderService {
    Order find(String id);

    Order create(Order order);

    List<Order> byAccount(String accountId);

    void cancel(String id);
}
