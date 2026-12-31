package com.toyapp.engine;

import java.util.List;

public class Transaction {

    private String code;
    private List<Step> steps;

    public String getCode() {
        return code;
    }

    public void setCode(String code) {
        this.code = code;
    }

    public void setSteps(List<Step> steps) {
        this.steps = steps;
    }

    public void run(Object request) {
        for (Step s : steps) {
            s.run(request);
        }
    }
}
