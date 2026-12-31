package com.toyapp.engine;

/** What a step does once its checks pass. */
public interface Action {

    void perform(Object request);
}
