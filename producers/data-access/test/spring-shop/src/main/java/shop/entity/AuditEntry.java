package shop.entity;

import javax.persistence.Entity;
import javax.persistence.GeneratedValue;
import javax.persistence.Id;

@Entity
public class AuditEntry {

    @Id
    @GeneratedValue
    private Long id;

    private String text;

    public AuditEntry(String text) {
        this.text = text;
    }
}
