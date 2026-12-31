package com.toyapp.service;

import java.util.List;
import java.util.Map;

import com.toyapp.dao.OrderDao;
import com.toyapp.engine.Engine;
import com.toyapp.model.Invoice;
import com.toyapp.model.Order;

public class OrderService {

    private static final String CANCEL = "cancelOrderTransaction";

    private final OrderDao dao = new OrderDao();
    private final Engine engine = Engine.instance();

    public List<Order> findOpen() {
        return dao.findOpen();
    }

    public Order find(String id) {
        return dao.find(id);
    }

    public Order create(String customer, String amount) {
        Order order = new Order(customer, amount);
        engine.execute("createOrderTransaction", order);
        return order;
    }

    public void cancel(Order order) {
        engine.execute(CANCEL, order);
    }

    public Invoice invoice(String id) {
        return new InvoiceService().issue(dao.find(id));
    }

    public Map<String, String> status(String id) {
        return Map.of("id", id, "status", dao.find(id).getStatus());
    }

    public int recalculate(String id) {
        return dao.recalculate(id);
    }
}
