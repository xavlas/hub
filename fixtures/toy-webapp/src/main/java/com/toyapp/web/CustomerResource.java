package com.toyapp.web;

import javax.ws.rs.GET;
import javax.ws.rs.Path;
import javax.ws.rs.PathParam;

/** REST resource of the customers, served by a jaxrs:server of WEB-INF/cxf-beans.xml (its address prefixes the path). */
@Path("/customers")
public class CustomerResource {

    @GET
    @Path("/{id}")
    public String card(@PathParam("id") String id) {
        return id;
    }
}
