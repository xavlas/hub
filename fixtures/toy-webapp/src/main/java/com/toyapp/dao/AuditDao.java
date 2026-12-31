package com.toyapp.dao;

import javax.persistence.EntityManager;

import com.toyapp.model.AuditEntry;

/** JPA access to the audit entity: a class literal for the read, an instance for the write. */
public class AuditDao {

    private final EntityManager em;

    public AuditDao(EntityManager em) {
        this.em = em;
    }

    public AuditEntry find(long id) {
        return em.find(AuditEntry.class, id);
    }

    public void record(String orderId) {
        em.persist(new AuditEntry(orderId));
    }
}
