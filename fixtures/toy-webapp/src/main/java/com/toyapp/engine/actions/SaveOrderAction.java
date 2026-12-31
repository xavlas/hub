package com.toyapp.engine.actions;

import com.toyapp.dao.OrderDao;
import com.toyapp.engine.Action;

public class SaveOrderAction implements Action {

    private OrderDao dao;

    public void setDao(OrderDao dao) {
        this.dao = dao;
    }

    @Override
    public void perform(Object request) {
        dao.audit(String.valueOf(request));
    }
}
