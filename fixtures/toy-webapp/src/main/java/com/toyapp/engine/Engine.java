package com.toyapp.engine;

import java.util.Map;

/** Runs the transactions of engine/*.xml, by bean id or by code. */
public final class Engine {

    private static final Engine INSTANCE = new Engine();

    private Map<String, Transaction> transactions;

    public static Engine instance() {
        return INSTANCE;
    }

    public void execute(String transactionId, Object request) {
        transactions.get(transactionId).run(request);
    }

    public void run(String code, Object request) {
        for (Transaction t : transactions.values()) {
            if (code.equals(t.getCode())) {
                t.run(request);
                return;
            }
        }
        throw new IllegalArgumentException("unknown transaction " + code);
    }
}
