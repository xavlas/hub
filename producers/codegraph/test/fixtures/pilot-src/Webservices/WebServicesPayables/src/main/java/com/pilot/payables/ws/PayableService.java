package com.pilot.payables.ws;

import com.pilot.payables.jna.SingletonDll;
import com.pilot.payables.jna.TaxdllInterface;
import com.pilot.payables.params.cpp.Rate;
import com.pilot.payables.params.xml.AnswerXml;
import com.pilot.payables.params.xml.ParamEntry;
import com.sun.jna.ptr.DoubleByReference;
import java.io.IOException;
import java.io.InputStream;
import java.time.Instant;
import java.time.format.DateTimeFormatter;
import java.util.Properties;
import java.util.UUID;
import java.util.logging.Level;
import java.util.logging.Logger;
import javax.jws.WebMethod;
import javax.jws.WebParam;
import javax.jws.WebService;
import javax.xml.bind.JAXBException;

/** The web service that computes the amounts to be paid back to a holder. */
@WebService(serviceName = "PayableService")
public class PayableService {

    private final SingletonDll dll = SingletonDll.getInstance();

    @WebMethod
    public String computeDue(@WebParam(name = "entry") String xml) {
        try {
            ParamEntry entry = parse(xml);
            if (!entry.isComplete()) {
                return AnswerXml.error("incomplete entry").toXml();
            }
            return computeDue(entry).toXml();
        } catch (JAXBException e) {
            return "<answer><status>-2</status></answer>";
        }
    }

    public AnswerXml computeDue(ParamEntry entry) {
        TaxdllInterface tax = dll.get();
        DoubleByReference rate = new DoubleByReference();
        int status = entry.getDate() == null
                ? tax.TaxComputeRate(entry.getBranch(), entry.getNature(), rate)
                : tax.TaxComputeRate(entry.getBranch(), entry.getNature(), entry.getDate(), rate);
        if (status != 0) {
            return AnswerXml.error("no rate for " + entry.getNature());
        }
        Rate row = new Rate(entry.getBranch(), entry.getNature(), rate.getValue());
        return new AnswerXml(0, row.net(entry.getBase()), "ok");
    }

    @WebMethod
    public int version() {
        return 14;
    }

    @WebMethod
    public String describe() {
        Logger log = Logger.getLogger(PayableService.class.getName());
        Properties build = new Properties();
        try (InputStream in = getClass().getResourceAsStream("/build.properties")) {
            build.load(in);
        } catch (IOException e) {
            log.log(Level.WARNING, "no build information", e);
        }
        Instant now = Instant.now();
        log.info("describe called at " + DateTimeFormatter.ISO_INSTANT.format(now));
        return String.join(";", build.getProperty("name", "payables"), build.getProperty("date", "n/a"),
                UUID.randomUUID().toString());
    }

    private ParamEntry parse(String xml) throws JAXBException {
        AnswerXml wrapper = AnswerXml.fromXml(xml);
        ParamEntry entry = new ParamEntry();
        entry.setBranch("0");
        entry.setNature(wrapper.getMessage());
        return entry;
    }
}
