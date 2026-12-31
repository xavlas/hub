package com.toyapp.engine.planned;

import com.toyapp.engine.Action;

/** Run by a batch job after a transaction, never by the engine itself. */
public class ArchiveOrderJob implements Action {

    @Override
    public void perform(Object request) {
    }
}
