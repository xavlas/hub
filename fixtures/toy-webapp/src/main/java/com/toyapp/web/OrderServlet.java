package com.toyapp.web;

import java.io.IOException;
import javax.servlet.ServletException;
import javax.servlet.http.HttpServlet;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

import com.toyapp.service.OrderService;

/** Orders: one servlet, the request parameter "task" selects what it does. */
public class OrderServlet extends HttpServlet {

    private static final String VIEW_EDIT = "/WEB-INF/jsp/order/edit.jsp";

    private final OrderService orders = new OrderService();

    @Override
    protected void doGet(HttpServletRequest request, HttpServletResponse response)
            throws ServletException, IOException {
        doPost(request, response);
    }

    @Override
    protected void doPost(HttpServletRequest request, HttpServletResponse response)
            throws ServletException, IOException {
        String task = request.getParameter("task");
        if ("list".equals(task)) {
            list(request, response);
        } else if ("edit".equals(task)) {
            edit(request, response);
        } else if ("save".equals(task)) {
            save(request, response);
        } else if ("count".equals(task)) {
            count(request, response);
        } else if ("print".equals(task)) {
            print(request, response);
        } else {
            list(request, response);
        }
    }

    private void list(HttpServletRequest request, HttpServletResponse response)
            throws ServletException, IOException {
        request.setAttribute("orders", orders.findOpen());
        request.getRequestDispatcher("/WEB-INF/jsp/order/list.jsp").forward(request, response);
    }

    private void edit(HttpServletRequest request, HttpServletResponse response)
            throws ServletException, IOException {
        request.setAttribute("order", orders.find(request.getParameter("id")));
        request.getRequestDispatcher(VIEW_EDIT).forward(request, response);
    }

    private void save(HttpServletRequest request, HttpServletResponse response) throws IOException {
        orders.create(request.getParameter("customer"), request.getParameter("amount"));
        response.sendRedirect("order.do?task=list");
    }

    private void count(HttpServletRequest request, HttpServletResponse response) throws IOException {
        response.setContentType("application/json");
        response.getWriter().write("{\"open\":" + orders.findOpen().size() + "}");
    }

    private void print(HttpServletRequest request, HttpServletResponse response)
            throws ServletException, IOException {
        request.setAttribute("invoice", orders.invoice(request.getParameter("id")));
        request.getRequestDispatcher("/WEB-INF/jsp/invoice/print.jsp").forward(request, response);
    }
}
