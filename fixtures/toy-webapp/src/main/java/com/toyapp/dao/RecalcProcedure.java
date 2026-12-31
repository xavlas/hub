package com.toyapp.dao;

import java.sql.Types;
import javax.sql.DataSource;

import org.springframework.jdbc.core.SqlOutParameter;
import org.springframework.jdbc.core.SqlParameter;

/** Calls PKG_ORDER.RECALC through the helper base class: the name is the second argument of super(). */
public class RecalcProcedure extends ProcedureBase {

    public RecalcProcedure(DataSource ds) {
        super(ds, "PKG_ORDER.RECALC");
        declareParameter(new SqlParameter("P_ORDER_ID", Types.VARCHAR));
        declareParameter(new SqlOutParameter("P_LINES", Types.INTEGER));
        compile();
    }
}
