package com.toyapp.ws;

import javax.jws.WebMethod;
import javax.jws.WebParam;
import javax.jws.WebService;

/** SOAP service of the billing back end (JAX-WS): the interface says the operations, the implementation serves them. */
@WebService(name = "BillingPort")
public interface BillingPort {

    @WebMethod(operationName = "notifyCancellation")
    boolean notifyOrderCancelled(@WebParam(name = "orderId") String orderId);
}
