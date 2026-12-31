package com.toyapp.web;

import java.io.IOException;
import javax.servlet.ServletException;
import javax.servlet.http.HttpServlet;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

import com.toyapp.service.CustomerService;

/** Customers: the request parameter "command" selects the method. */
public class CustomerServlet extends HttpServlet {

    private final CustomerService customers = new CustomerService();

    @Override
    protected void service(HttpServletRequest req, HttpServletResponse resp) throws ServletException, IOException {
        String command = req.getParameter("command");
        if (command == null) {
            command = "list";
        }
        switch (command) {
            case "list":
                showList(req, resp);
                break;
            case "edit":
                showEdit(req, resp);
                break;
            case "save":
                saveCustomer(req, resp);
                break;
            default:
                resp.sendError(400);
        }
    }

    private void showList(HttpServletRequest req, HttpServletResponse resp) throws ServletException, IOException {
        req.setAttribute("customers", customers.all());
        req.getRequestDispatcher("/WEB-INF/jsp/customer/list.jsp").forward(req, resp);
    }

    private void showEdit(HttpServletRequest req, HttpServletResponse resp) throws ServletException, IOException {
        req.setAttribute("customer", customers.find(req.getParameter("id")));
        req.getRequestDispatcher("/WEB-INF/jsp/customer/edit.jsp").forward(req, resp);
    }

    private void saveCustomer(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        customers.save(req.getParameter("id"), req.getParameter("name"));
        resp.sendRedirect("customer.do?command=list");
    }
}
