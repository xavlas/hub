package com.pilot.payables.params.xml;

import javax.xml.bind.annotation.XmlAccessType;
import javax.xml.bind.annotation.XmlAccessorType;
import javax.xml.bind.annotation.XmlAttribute;
import javax.xml.bind.annotation.XmlElement;
import javax.xml.bind.annotation.XmlRootElement;

/** The input of a payable computation, as the caller writes it in XML. */
@XmlRootElement(name = "entry")
@XmlAccessorType(XmlAccessType.FIELD)
public class ParamEntry {

    @XmlAttribute(name = "branch")
    private String branch;

    @XmlElement(name = "nature")
    private String nature;

    @XmlElement(name = "base")
    private double base;

    @XmlElement(name = "date")
    private String date;

    public String getBranch() {
        return branch;
    }

    public void setBranch(String branch) {
        this.branch = branch;
    }

    public String getNature() {
        return nature;
    }

    public void setNature(String nature) {
        this.nature = nature;
    }

    public double getBase() {
        return base;
    }

    public void setBase(double base) {
        this.base = base;
    }

    public String getDate() {
        return date;
    }

    public void setDate(String date) {
        this.date = date;
    }

    public boolean isComplete() {
        return branch != null && nature != null && base > 0;
    }
}
