package com.toyapp.dao;

import javax.sql.DataSource;

/** Calls PKG_ORDER.ARCHIVE_ORDER (the DDL does not define it): the name is a constant returned by the override. */
public class ArchiveOrderProcedure extends OrderProcedureBase {

    private static final String PROCEDURE = "PKG_ORDER.ARCHIVE_ORDER";

    public ArchiveOrderProcedure(DataSource ds) {
        super(ds);
    }

    @Override
    protected String procedureName() {
        return PROCEDURE;
    }
}
