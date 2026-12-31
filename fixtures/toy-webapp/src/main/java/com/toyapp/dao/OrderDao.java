package com.toyapp.dao;

import java.sql.CallableStatement;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Types;
import java.util.List;

import org.hibernate.Session;

import com.toyapp.model.Order;

/** Orders: Hibernate for the entity, JDBC for the stored procedure and the counts. */
public class OrderDao {

    private final Session session = HibernateUtil.currentSession();

    @SuppressWarnings("unchecked")
    public List<Order> findOpen() {
        return session.createSQLQuery("SELECT o.ORDER_ID, o.CUSTOMER_ID, o.AMOUNT FROM ORDERS o WHERE o.STATUS = 'OPEN'")
                .addEntity(Order.class)
                .list();
    }

    public Order find(String id) {
        return (Order) session.get(Order.class, id);
    }

    public int recalculate(String id) {
        Connection c = session.connection();
        try (CallableStatement cs = c.prepareCall("{call PKG_ORDER.RECALC(?, ?)}")) {
            cs.setString(1, id);
            cs.registerOutParameter(2, Types.INTEGER);
            cs.execute();
            return cs.getInt(2);
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    public int countLines(String id) {
        Connection c = session.connection();
        try (PreparedStatement ps = c.prepareStatement("SELECT COUNT(*) FROM ORDER_LINE WHERE ORDER_ID = ?")) {
            ps.setString(1, id);
            return ps.executeQuery().getInt(1);
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }

    public void audit(String id) {
        Connection c = session.connection();
        try (PreparedStatement ps = c.prepareStatement("INSERT INTO ORDER_AUDIT (ORDER_ID, AT) VALUES (?, SYSDATE)")) {
            ps.setString(1, id);
            ps.executeUpdate();
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }
}
