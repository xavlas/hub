package com.toyapp.dao;

import javax.sql.DataSource;

/** Returns a literal, through two classes of the application: OrderProcedureBase, then ProcedureBase. */
public class ReopenOrderProcedure extends OrderProcedureBase {

    public ReopenOrderProcedure(DataSource ds) {
        super(ds);
    }

    @Override
    protected String procedureName() {
        return "PKG_ORDER.RECALC";
    }
}
