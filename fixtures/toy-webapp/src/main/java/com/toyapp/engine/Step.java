package com.toyapp.engine;

import java.util.List;

public class Step {

    private String name;
    private List<Check> checks;
    private List<Action> actions;

    public void setName(String name) {
        this.name = name;
    }

    public void setChecks(List<Check> checks) {
        this.checks = checks;
    }

    public void setActions(List<Action> actions) {
        this.actions = actions;
    }

    public void run(Object request) {
        for (Check c : checks) {
            c.verify(request);
        }
        for (Action a : actions) {
            a.perform(request);
        }
    }
}
