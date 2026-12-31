package com.toyapp.dao;

import javax.sql.DataSource;

/**
 * The application's second-level helper: it extends ProcedureBase, which extends Spring's StoredProcedure, and asks
 * each subclass for the procedure name by overriding procedureName() (PROCEDURE_NAME_METHODS=procedureName).
 */
public abstract class OrderProcedureBase extends ProcedureBase {

    protected OrderProcedureBase(DataSource ds) {
        super(ds, null);
    }

    protected abstract String procedureName();
}
