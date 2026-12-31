package com.toyapp.engine.actions;

import com.toyapp.engine.Action;

public class NotifyCustomerAction implements Action {

    private String template;

    public void setTemplate(String template) {
        this.template = template;
    }

    @Override
    public void perform(Object request) {
        System.out.println(template + " " + request);
    }
}
