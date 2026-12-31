package com.toyapp.engine;

/** A business rule of a step: throws when the request is refused. */
public interface Check {

    void verify(Object request);
}
