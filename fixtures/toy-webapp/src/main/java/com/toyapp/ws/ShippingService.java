package com.toyapp.ws;

import javax.jws.WebService;

/** SOAP service of the carrier gateway, declared in Spring XML (WEB-INF/cxf-beans.xml): the interface says the operations. */
@WebService(name = "ShippingService")
public interface ShippingService {

    String quote(String orderId);

    String track(String parcelId);
}
