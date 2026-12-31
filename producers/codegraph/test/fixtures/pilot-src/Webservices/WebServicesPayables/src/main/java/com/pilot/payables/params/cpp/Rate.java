package com.pilot.payables.params.cpp;

import com.sun.jna.Structure;
import java.util.Arrays;
import java.util.List;

/** A tax rate row as the native library fills it. */
public class Rate extends Structure {

    public byte[] branch = new byte[8];
    public byte[] nature = new byte[16];
    public double rate;
    public double allowance;
    public int year;

    public Rate() {
        super();
    }

    public Rate(String branch, String nature, double rate) {
        this();
        setText(this.branch, branch);
        setText(this.nature, nature);
        this.rate = rate;
    }

    private static void setText(byte[] target, String value) {
        byte[] bytes = value.getBytes();
        System.arraycopy(bytes, 0, target, 0, Math.min(bytes.length, target.length - 1));
    }

    public String getBranch() {
        return new String(branch).trim();
    }

    public String getNature() {
        return new String(nature).trim();
    }

    public double net(double base) {
        return base * (1.0 - rate) + allowance;
    }

    @Override
    protected List<String> getFieldOrder() {
        return Arrays.asList("branch", "nature", "rate", "allowance", "year");
    }
}
