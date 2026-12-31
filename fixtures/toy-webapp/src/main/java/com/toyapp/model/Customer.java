package com.toyapp.model;

/** A customer, mapped by hibernate/Customer.hbm.xml. */
public class Customer {

    private String id;
    private String name;
    private boolean active;
    private int creditLimit;

    public String getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public void setName(String name) {
        this.name = name;
    }

    public boolean isActive() {
        return active;
    }

    public int getCreditLimit() {
        return creditLimit;
    }
}
