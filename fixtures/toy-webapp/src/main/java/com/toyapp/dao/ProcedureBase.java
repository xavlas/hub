package com.toyapp.dao;

import javax.sql.DataSource;

import org.springframework.jdbc.object.StoredProcedure;

/** The toy's own helper over Spring's StoredProcedure: the procedure name is a parameter, so nothing is linked here. */
public abstract class ProcedureBase extends StoredProcedure {

    protected ProcedureBase(DataSource ds, String name) {
        super(ds, name);
    }
}
