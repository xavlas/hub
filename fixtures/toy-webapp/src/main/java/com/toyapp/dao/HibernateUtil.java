package com.toyapp.dao;

import org.hibernate.Session;
import org.hibernate.SessionFactory;
import org.hibernate.cfg.Configuration;

public final class HibernateUtil {

    private static final SessionFactory FACTORY = new Configuration()
            .addResource("hibernate/Order.hbm.xml")
            .addResource("hibernate/Customer.hbm.xml")
            .buildSessionFactory();

    private HibernateUtil() {
    }

    public static Session currentSession() {
        return FACTORY.getCurrentSession();
    }
}
