package shop.service;

import java.util.List;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import shop.entity.AuditEntry;
import shop.entity.Order;
import shop.repository.OrderRepository;

@Service
public class OrderServiceImpl extends AuditedService implements OrderService {

    @Autowired
    private OrderRepository orderRepository;

    @Override
    public Order find(String id) {
        return orderRepository.findById(id).orElse(null);
    }

    @Override
    public Order create(Order order) {
        return orderRepository.save(order);
    }

    @Override
    public List<Order> byAccount(String accountId) {
        return orderRepository.findByAccountId(accountId);
    }

    @Override
    public void cancel(String id) {
        orderRepository.deleteById(id);
        auditRepository.save(new AuditEntry("cancel " + id));
    }
}
