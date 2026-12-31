package com.toyapp.dao;

import java.sql.Types;
import javax.sql.DataSource;

import org.springframework.jdbc.core.SqlParameter;
import org.springframework.jdbc.object.StoredProcedure;

/** Calls PKG_ORDER.CLOSE_ORDER, which the DDL does not define, through Spring's StoredProcedure: setSql and a constant. */
public class CloseOrderProcedure extends StoredProcedure {

    private static final String PROCEDURE = "PKG_ORDER.CLOSE_ORDER";

    public CloseOrderProcedure(DataSource ds) {
        super(ds);
        setSql(PROCEDURE);
        declareParameter(new SqlParameter("P_ORDER_ID", Types.VARCHAR));
        compile();
    }
}
