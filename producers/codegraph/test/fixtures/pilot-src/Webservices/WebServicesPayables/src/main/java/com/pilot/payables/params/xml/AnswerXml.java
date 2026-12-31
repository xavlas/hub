package com.pilot.payables.params.xml;

import java.io.StringReader;
import java.io.StringWriter;
import javax.xml.bind.JAXBContext;
import javax.xml.bind.JAXBException;
import javax.xml.bind.Marshaller;
import javax.xml.bind.Unmarshaller;
import javax.xml.bind.annotation.XmlRootElement;
import javax.xml.bind.annotation.XmlElement;

/** The answer of a payable computation and its XML form. */
@XmlRootElement(name = "answer")
public class AnswerXml {

    @XmlElement(name = "status")
    private int status;

    @XmlElement(name = "due")
    private double due;

    @XmlElement(name = "message")
    private String message;

    public AnswerXml() {
    }

    public AnswerXml(int status, double due, String message) {
        this.status = status;
        this.due = due;
        this.message = message;
    }

    public int getStatus() {
        return status;
    }

    public double getDue() {
        return due;
    }

    public String getMessage() {
        return message;
    }

    public static AnswerXml error(String message) {
        return new AnswerXml(-1, 0.0, message);
    }

    public String toXml() throws JAXBException {
        JAXBContext context = JAXBContext.newInstance(AnswerXml.class);
        Marshaller marshaller = context.createMarshaller();
        marshaller.setProperty(Marshaller.JAXB_FORMATTED_OUTPUT, Boolean.TRUE);
        StringWriter writer = new StringWriter();
        marshaller.marshal(this, writer);
        return writer.toString();
    }

    public static AnswerXml fromXml(String xml) throws JAXBException {
        JAXBContext context = JAXBContext.newInstance(AnswerXml.class);
        Unmarshaller unmarshaller = context.createUnmarshaller();
        return (AnswerXml) unmarshaller.unmarshal(new StringReader(xml));
    }
}
