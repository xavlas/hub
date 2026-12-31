package com.toyapp.dao;

import javax.sql.DataSource;

/** The name is a prefix and a step chosen at run time: only "PKG_ORDER." is known. */
public class StepOrderProcedure extends OrderProcedureBase {

    private final String step;

    public StepOrderProcedure(DataSource ds, String step) {
        super(ds);
        this.step = step;
    }

    @Override
    protected String procedureName() {
        return "PKG_ORDER." + step;
    }
}
