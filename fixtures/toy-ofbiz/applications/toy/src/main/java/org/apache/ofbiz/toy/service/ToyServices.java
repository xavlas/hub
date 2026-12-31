package org.apache.ofbiz.toy.service;

import java.util.Map;

/** Java implementation of the toy services of servicedef/services.xml. */
public class ToyServices {

    public static Map<String, Object> createToyOrder(Object dctx, Map<String, ? extends Object> context) {
        return Map.of("toyOrderId", "T1");
    }

    public static Map<String, Object> toyPermission(Object dctx, Map<String, ? extends Object> context) {
        return Map.of("hasPermission", Boolean.TRUE);
    }
}
