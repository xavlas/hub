package com.toyapp.dao;

import java.util.List;

import org.hibernate.Session;
import org.hibernate.criterion.Restrictions;

import com.toyapp.model.Customer;
import com.toyapp.model.Invoice;
import com.toyapp.model.Order;
import com.toyapp.model.OrderAudit;

/** Entity accesses through a Hibernate session, with no SQL: the entities are mapped by hibernate/*.hbm.xml. */
public class OrderSearchDao {

    private final Session session = HibernateUtil.currentSession();

    @SuppressWarnings("unchecked")
    public List<Order> byStatus(String status) {
        return session.createCriteria(Order.class).add(Restrictions.eq("status", status)).list();
    }

    public Customer owner(String id) {
        return (Customer) session.get(Customer.class, id);
    }

    @SuppressWarnings("unchecked")
    public List<Order> openOf(String customerId) {
        return session.createQuery("from Order o where o.customerId = :c and o.status = 'OPEN'")
                .setParameter("c", customerId)
                .list();
    }

    public int closeAll(String customerId) {
        return session.createQuery("update Order set status = 'CLOSED' where customerId = :c")
                .setParameter("c", customerId)
                .executeUpdate();
    }

    public void audit(String orderId) {
        session.save(new OrderAudit(orderId));
    }

    public int purgeAudit() {
        return session.createQuery("delete from OrderAudit").executeUpdate();
    }

    /** Invoice is a plain class: no mapping covers it, so the access is a gap. */
    public Object invoiceOf(String id) {
        return session.get(Invoice.class, id);
    }
}
