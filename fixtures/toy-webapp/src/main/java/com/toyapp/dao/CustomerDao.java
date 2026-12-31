package com.toyapp.dao;

import java.util.List;

import org.hibernate.Session;

import com.toyapp.model.Customer;

public class CustomerDao {

    private final Session session = HibernateUtil.currentSession();

    @SuppressWarnings("unchecked")
    public List<Customer> all() {
        return session.createQuery("from Customer c order by c.name").list();
    }

    @SuppressWarnings("unchecked")
    public List<Customer> search(String q) {
        return session.createNativeQuery("SELECT * FROM CUSTOMER WHERE NAME LIKE :q", Customer.class)
                .setParameter("q", q + "%")
                .list();
    }

    public Customer find(String id) {
        return session.get(Customer.class, id);
    }

    public void save(String id, String name) {
        Customer c = find(id);
        c.setName(name);
        session.update(c);
    }

    public void delete(String id) {
        session.delete(find(id));
    }
}
