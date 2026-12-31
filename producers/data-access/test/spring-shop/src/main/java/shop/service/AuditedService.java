package shop.service;

import org.springframework.beans.factory.annotation.Autowired;
import shop.repository.AuditRepository;

public abstract class AuditedService {

    @Autowired
    protected AuditRepository auditRepository;
}
