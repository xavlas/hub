package com.toyapp.web;

import javax.ws.rs.GET;
import javax.ws.rs.POST;
import javax.ws.rs.Path;
import javax.ws.rs.PathParam;
import javax.ws.rs.Produces;

import com.toyapp.service.OrderService;

/** REST resource of the orders, mounted by the CXF servlet of web.xml (JAX-RS). */
@Path("/orders")
public class OrderResource {

    private final OrderService orders = new OrderService();

    @GET
    @Path("/{id}/status")
    @Produces("application/json")
    public String status(@PathParam("id") String id) {
        return orders.status(id).get("status");
    }

    @POST
    @Path("/{id}/cancel")
    public void cancel(@PathParam("id") String id) {
        orders.cancel(orders.find(id));
    }
}
