package com.pilot.payables.jna;

import java.io.File;
import java.util.logging.Level;
import java.util.logging.Logger;

/** Loads the native library once and hands the same interface to every request. */
public final class SingletonDll {

    private static final Logger LOG = Logger.getLogger(SingletonDll.class.getName());
    private static SingletonDll instance;

    private final TaxdllInterface dll;
    private boolean ready;

    private SingletonDll() {
        this.dll = TaxdllInterface.INSTANCE;
    }

    public static synchronized SingletonDll getInstance() {
        if (instance == null) {
            instance = new SingletonDll();
        }
        return instance;
    }

    public synchronized boolean init(String configPath) {
        if (ready) {
            return true;
        }
        File config = new File(configPath);
        if (!config.exists()) {
            LOG.log(Level.SEVERE, "missing configuration {0}", configPath);
            return false;
        }
        ready = dll.TaxInit(configPath) == 0;
        return ready;
    }

    public synchronized void shutdown() {
        if (ready) {
            dll.TaxShutdown();
            ready = false;
        }
    }

    public TaxdllInterface get() {
        return dll;
    }
}
