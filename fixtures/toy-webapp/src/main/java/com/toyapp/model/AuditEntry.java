package com.toyapp.model;

import javax.persistence.Column;
import javax.persistence.Entity;
import javax.persistence.Id;
import javax.persistence.Table;

/** A JPA entity of the second schema: the persistence unit "audit" of META-INF/persistence.xml lists it. */
@Entity
@Table(name = "ORDER_AUDIT")
public class AuditEntry {

    @Id
    @Column(name = "AUDIT_ID")
    private long id;

    @Column(name = "ORDER_ID")
    private String orderId;

    public AuditEntry() {
    }

    public AuditEntry(String orderId) {
        this.orderId = orderId;
    }
}
