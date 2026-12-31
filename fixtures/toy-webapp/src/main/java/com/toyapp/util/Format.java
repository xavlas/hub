package com.toyapp.util;

import java.math.BigDecimal;
import java.text.SimpleDateFormat;
import java.util.Date;

/** Formatting helpers called from the JSP scriptlets. */
public final class Format {

    private Format() {
    }

    public static String amount(BigDecimal value) {
        return value == null ? "" : value.setScale(2).toPlainString();
    }

    public static String date(Date value) {
        return new SimpleDateFormat("yyyy-MM-dd").format(value);
    }
}
