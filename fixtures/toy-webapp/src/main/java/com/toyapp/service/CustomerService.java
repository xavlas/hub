package com.toyapp.service;

import java.util.List;

import com.toyapp.dao.CustomerDao;
import com.toyapp.model.Customer;

public class CustomerService {

    private final CustomerDao dao = new CustomerDao();

    public List<Customer> all() {
        return dao.all();
    }

    public List<Customer> search(String q) {
        return dao.search(q);
    }

    public Customer find(String id) {
        return dao.find(id);
    }

    public void save(String id, String name) {
        dao.save(id, name);
    }

    public void delete(String id) {
        dao.delete(id);
    }

    public boolean isActive(String id) {
        return dao.find(id).isActive();
    }
}
